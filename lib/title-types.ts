// What kinds of title the library holds, and what differs between them. Pure and tested;
// shared by the browser and the server.
//
// Pages ask what a type is like ("does it have seasons?"), never which one it is, so that a
// new type starts as a new entry here. On disk every title has the same layout
// ("<title>/Season <n>/<file>"), whatever its type.

import { guessLabel, titleKey } from './bulk-upload-rules';

export interface TitleTypeInfo {
  /** "Movie": on a card, a switch, a heading. */
  label: string;
  /** "Movies": on a filter. */
  plural: string;
  /** "movie": inside a sentence. */
  noun: string;
  /**
   * Its videos are episodes in seasons, each with its own ratings and comments. Without
   * seasons the title is one thing, rated and discussed as a whole.
   */
  hasSeasons: boolean;
  /** When a video ends, the next one starts. */
  playsOn: boolean;
}

export const TITLE_TYPES = {
  movie: { label: 'Movie', plural: 'Movies', noun: 'movie', hasSeasons: false, playsOn: false },
  tv: { label: 'TV show', plural: 'TV shows', noun: 'show', hasSeasons: true, playsOn: true },
} as const satisfies Record<string, TitleTypeInfo>;

export type TitleType = keyof typeof TITLE_TYPES;
export const TITLE_TYPE_KEYS = Object.keys(TITLE_TYPES) as TitleType[];

export function isTitleType(value: unknown): value is TitleType {
  return typeof value === 'string' && Object.hasOwn(TITLE_TYPES, value);
}

/** The parts of a title in the library that say what it is. */
export interface TitleContents {
  name: string;
  seasons: readonly { name: string; episodes: readonly { name: string }[] }[];
}

/**
 * What a title most likely is, for one nobody labelled: a movie when it is a single video
 * that isn't named like an episode. Owners can correct it.
 */
export function guessTitleType(title: TitleContents): TitleType {
  const videos = title.seasons.flatMap(season => season.episodes);
  if (videos.length !== 1) return 'tv';
  const { name } = videos[0];
  if (titleKey(name) === titleKey(title.name)) return 'movie';
  // The first episode of a later season, or "Episode 1" and "01" with nothing after it.
  if (Number(title.seasons[0].name.replace(/\D+/g, '')) !== 1) return 'tv';
  if (/^((e|ep|episode)[\s._-]*\d{1,3}|0\d{1,2})$/i.test(name.trim())) return 'tv';
  return guessLabel(`${name}.mkv`).kind;
}

/** The video a title without seasons is about: the one named after it, else the first. */
export function mainVideo<V extends { name: string }>(titleName: string, videos: readonly V[]): V | undefined {
  const key = titleKey(titleName);
  return (
    videos.find(video => titleKey(video.name) === key) ??
    videos.find(video => titleKey(video.name).startsWith(`${key} `)) ??
    videos[0]
  );
}

/** A title the library has, for the forms that add to it. */
export interface LibraryTitle {
  name: string;
  type: TitleType;
}

/** What is known about a title besides its name. */
export interface TitleFacts {
  type: TitleType;
  videoCount: number;
  /** For a title without seasons, the name of the video it is about. */
  mainVideo: string | null;
}

export function factsAbout(title: TitleContents, type: TitleType): TitleFacts {
  const videos = title.seasons.flatMap(season => season.episodes);
  return {
    type,
    videoCount: videos.length,
    mainVideo: TITLE_TYPES[type].hasSeasons ? null : (mainVideo(title.name, videos)?.name ?? null),
  };
}

/**
 * Which of a title's videos this is, for a line under the title's name:
 * "Season 1 · 01 - Pilot". Empty for the movie itself, whose name says it all; only its
 * other videos need naming.
 */
export function videoPlace(facts: TitleFacts | undefined, seasonName: string, videoName: string): string {
  if (!facts || TITLE_TYPES[facts.type].hasSeasons) return `${seasonName} · ${videoName}`;
  return facts.videoCount > 1 && videoName !== facts.mainVideo ? videoName : '';
}

/** "3 seasons", or for a title without seasons just what it is. */
export function sizeLabel(type: TitleType, seasonCount: number): string {
  if (!TITLE_TYPES[type].hasSeasons) return TITLE_TYPES[type].label;
  return `${seasonCount} season${seasonCount === 1 ? '' : 's'}`;
}

/** The types in a list, in the order of TITLE_TYPES: what is worth filtering by. */
export function typesAmong(items: readonly { type: TitleType }[]): TitleType[] {
  return TITLE_TYPE_KEYS.filter(type => items.some(item => item.type === type));
}

export interface ScoreRow {
  userId: string;
  targetKey: string;
  score: number;
  updatedAt: Date;
}

/**
 * One score per person for a title that is rated as a whole. Before it was, people could
 * rate the title, its "season" and its file separately: the title's score counts, else the
 * file's, else the season's, and among equals the latest.
 */
export function oneScoreEach<R extends ScoreRow>(rows: readonly R[]): R[] {
  // By how many parts the key has: 1 is the title, 2 a season, 3 a file.
  const RANK: Record<number, number> = { 1: 3, 3: 2, 2: 1 };
  const rank = (row: R) => RANK[row.targetKey.split('/').length] ?? 0;
  const best = new Map<string, R>();
  for (const row of rows) {
    const other = best.get(row.userId);
    const better = !other || rank(row) > rank(other) || (rank(row) === rank(other) && row.updatedAt > other.updatedAt);
    if (better) best.set(row.userId, row);
  }
  return [...best.values()];
}
