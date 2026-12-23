// Bulk upload: many files for many titles at once. Works out what each file is, which
// files belong together, and where they will go. Pure and tested; the Upload page uses it.
//
// The library has one layout for everything ("<title>/Season <n>/<file>"), so a movie
// is a title with one season holding one file named after the movie.

import { guessShowAndSeason, seasonError, showFolderError } from './download-rules';
import type { TitleType } from './title-types';
import { uploadFileNameError } from './upload-rules';

export interface TitleLabel {
  kind: TitleType;
  /** The movie's title, or the name of the show. */
  title: string;
  /** Only used for TV; as typed. */
  season: string;
}

const VIDEO = /\.(mkv|mp4)$/i;
const COMPANION = /\.(srt|vtt|jpg)$/i;
// "Movie.en.srt", "Movie.eng.forced.srt"
const LANGUAGE_SUFFIX = /\.[a-z]{2,3}(\.(forced|sdh|cc))?$/i;
// Where the title ends and the description of the release begins.
const RELEASE_WORDS =
  /[\s._([-]+(480p|576p|720p|1080p|1080i|2160p|4k|uhd|blu-?ray|b[dr]rip|web-?rip|web-?dl|hdtv|hdrip|dvdrip|remux|x26[45]|h\.?26[45]|hevc|av1|extended|unrated|remastered)(?![a-z0-9]).*$/i;

const withoutExtension = (name: string) => name.replace(/\.[^.]+$/, '');
const extensionOf = (name: string) => name.slice(withoutExtension(name).length).toLowerCase();

/** Titles that only differ in case, spacing or punctuation are the same title. */
export function titleKey(title: string): string {
  return title.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** The library's own name for a title it already has, or null. */
export function knownTitle(title: string, known: readonly string[]): string | null {
  const key = titleKey(title);
  return key ? (known.find(name => titleKey(name) === key) ?? null) : null;
}

function cleanTitle(raw: string): string {
  return raw
    .replace(/[._]+/g, ' ')
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-([]+|[\s\-([.]+$/g, '')
    .slice(0, 90)
    .trim();
}

/** What a video file most likely is, from its name. People can correct it. */
export function guessLabel(fileName: string, known: readonly string[] = []): TitleLabel {
  const name = withoutExtension(fileName);

  const crossed = name.match(/^(.*?)[\s._([-]+(\d{1,2})x\d{2,3}(?![a-z0-9])/i); // "Show 1x02"
  const episode = /(^|[\s._([-])(S\d{1,2}[\s._-]?E\d{1,3}|Season[\s._-]*\d{1,2})(?![a-z0-9])/i.test(name);
  if (crossed || episode) {
    const guess = crossed
      ? { showName: cleanTitle(crossed[1]), season: Number(crossed[2]) }
      : guessShowAndSeason(name.replace(/(S\d{1,2})[\s._-](E\d{1,3})/i, '$1$2'));
    // "S01E02 - Name": the season is known, the show isn't.
    const leading = name.match(/^(?:S|Season[\s._-]*)(\d{1,2})/i);
    const title = leading ? '' : cleanTitle(guess.showName);
    return {
      kind: 'tv',
      title: knownTitle(title, known) ?? title,
      season: String(leading ? Number(leading[1]) : guess.season),
    };
  }
  // "01 - Pilot": an episode, but of what? Left for the person to say.
  if (/^(e|ep|episode)?[\s._]*\d{1,3}\s*[-–.]\s*\D/i.test(name) && !/(19|20)\d{2}/.test(name)) {
    return { kind: 'tv', title: '', season: '1' };
  }

  // The last year in the name, so "Blade Runner 2049 2017" is from 2017.
  const dated = name.match(/^(.+)[\s._([-]+((?:19|20)\d{2})(?![a-z0-9])/i);
  const base = cleanTitle(dated ? dated[1] : name.replace(RELEASE_WORDS, ''));
  const title = dated && base ? `${base} (${dated[2]})` : base;
  return { kind: 'movie', title: knownTitle(title, known) ?? title, season: '1' };
}

/**
 * What a search result on the Downloads page most likely is. Unlike a file, a release can be
 * a whole season or show ("Show S02 1080p", "Show Seasons 1-4").
 */
export function guessRelease(release: string, known: readonly string[] = []): TitleLabel {
  // Release names have dots but no extension.
  const label = guessLabel(`${release}.mkv`, known);
  if (label.kind === 'tv') return label;
  if (!/(^|[\s._([-])(S\d{1,2}|Seasons?[\s._-]*\d{1,2}|Complete[\s._-]+Series)(?![a-z0-9])/i.test(release)) return label;
  const guess = guessShowAndSeason(release);
  const title = cleanTitle(guess.showName.replace(/[\s._([-]+(Seasons|Complete)\b.*$/i, ''));
  return { kind: 'tv', title: knownTitle(title, known) ?? title, season: String(guess.season) };
}

export interface FileGroup<F> {
  video: F;
  /** Subtitles and pictures named after the video. */
  companions: F[];
}

/** Puts subtitles and pictures with the video they are named after. */
export function groupFiles<F extends { name: string }>(files: readonly F[]): { groups: FileGroup<F>[]; leftOver: F[] } {
  const groups = files.filter(file => VIDEO.test(file.name)).map(video => ({ video, companions: [] as F[] }));
  const find = (base: string) => groups.find(group => withoutExtension(group.video.name).toLowerCase() === base.toLowerCase());
  const leftOver: F[] = [];
  for (const file of files) {
    if (VIDEO.test(file.name)) continue;
    const base = withoutExtension(file.name);
    const group = COMPANION.test(file.name) ? (find(base) ?? find(base.replace(LANGUAGE_SUFFIX, ''))) : undefined;
    // The player reads one subtitle file per type, so a second one has nowhere to go.
    if (group && !group.companions.some(other => extensionOf(other.name) === extensionOf(file.name))) {
      group.companions.push(file);
    } else {
      leftOver.push(file);
    }
  }
  return { groups, leftOver };
}

/**
 * The name a file gets in the library. A movie's files are named after the movie, since
 * that is what the site shows; an episode keeps its name, and its subtitles match it.
 */
export function targetFileName(label: TitleLabel, videoName: string, fileName: string): string {
  const base = label.kind === 'movie' ? label.title.trim() : withoutExtension(videoName);
  return `${base}${extensionOf(fileName)}`;
}

/** The season folder's number for a label. A movie is always season 1. */
export function seasonOf(label: TitleLabel): number {
  return label.kind === 'movie' ? 1 : label.season.trim() === '' ? NaN : Number(label.season);
}

/**
 * Why each video can't be uploaded yet (null when it can), in the same order.
 * `known` are the titles already in the library.
 */
export function labelProblems(
  items: readonly { label: TitleLabel; videoName: string }[],
  known: readonly string[]
): (string | null)[] {
  const taken = new Set<string>();
  const spellings = new Map<string, string>();
  return items.map(({ label, videoName }) => {
    const title = label.title.trim();
    if (!title) return label.kind === 'movie' ? 'Give the movie a title' : 'Say which show this is';
    const problem =
      showFolderError(title) ??
      seasonError(seasonOf(label)) ??
      uploadFileNameError(targetFileName(label, videoName, videoName));
    if (problem) return problem;
    const existing = knownTitle(title, known);
    if (label.kind === 'movie' && existing) return `Already in the library as "${existing}"`;
    if (label.kind === 'tv' && existing && existing !== title) return `The library calls this show "${existing}"`;
    // Two spellings would become two shows.
    const spelling = spellings.get(titleKey(title)) ?? title;
    if (label.kind === 'tv' && spelling !== title) return `Spelled "${spelling}" elsewhere in this list`;
    spellings.set(titleKey(title), spelling);
    // A movie takes the whole title; an episode takes one name in one season.
    const place =
      label.kind === 'movie'
        ? titleKey(title)
        : `${titleKey(title)}/${seasonOf(label)}/${withoutExtension(videoName).toLowerCase()}`;
    if (taken.has(place)) return 'Another file in this list has the same name';
    taken.add(place);
    return null;
  });
}
