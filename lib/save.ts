// The files behind "Download" on a show's page: original videos (and subtitle files next
// to them) for saving to the viewer's device. Only files the library lists can be saved.

import fs from 'fs/promises';
import path from 'path';
import { episodeKeyFromVideoPath, parseEpisodeKey } from './episode-key';
import { findShow, type Episode, type Season, type Show } from './library';
import { getMediaDir } from './media-path';
import { episodeFileName } from './save-rules';
import { TITLE_TYPES } from './title-types';
import { factsOf } from './titles';
import type { ZipEntry } from './zip-stream';

/** `Show/Season 1/01.mkv` for a media URL of the library, and where that is on disk. */
function located(mediaUrl: string): { key: string; filePath: string } | null {
  const key = episodeKeyFromVideoPath(mediaUrl);
  return key ? { key, filePath: path.join(getMediaDir(), ...key.split('/')) } : null;
}

async function sizeOf(mediaUrl: string): Promise<number> {
  const file = located(mediaUrl);
  try {
    return file ? (await fs.stat(file.filePath)).size : 0;
  } catch {
    return 0; // removed since the last scan
  }
}

/** The size of every episode of a season, in the season's order. */
export function episodeSizes(season: Season): Promise<number[]> {
  return Promise.all(season.episodes.map(episode => sizeOf(episode.path)));
}

export interface SavableFile {
  filePath: string;
  fileName: string;
  size: number;
  modified: Date;
}

/** The original file of an episode, or null when the library has no such episode. */
export async function savableEpisode(episodeKey: unknown): Promise<SavableFile | null> {
  const info = parseEpisodeKey(episodeKey);
  const show = info && (await findShow(info.showName));
  const season = show?.seasons.find(candidate => candidate.name === info?.seasonName);
  const file = season?.episodes.map(episode => located(episode.path)).find(entry => entry?.key === info?.episodeKey);
  if (!show || !season || !file) return null;
  const stat = await fs.stat(file.filePath).catch(() => null);
  if (!stat?.isFile()) return null;
  const onlyEpisode = show.seasons.length === 1 && season.episodes.length === 1;
  const facts = await factsOf(show.name);
  const seasonName = facts && !TITLE_TYPES[facts.type].hasSeasons ? null : season.name;
  return {
    filePath: file.filePath,
    fileName: episodeFileName(show.name, seasonName, path.basename(file.filePath), onlyEpisode),
    size: stat.size,
    modified: stat.mtime,
  };
}

async function zipEntriesOf(episode: Episode): Promise<ZipEntry[]> {
  const files = [episode.path, episode.subtitles].flatMap(url => (url ? (located(url) ?? []) : []));
  const entries = await Promise.all(
    files.map(async ({ key, filePath }) => {
      const stat = await fs.stat(filePath).catch(() => null);
      return stat?.isFile() ? [{ filePath, name: key, size: stat.size, modified: stat.mtime }] : [];
    })
  );
  return entries.flat();
}

/** Everything in these seasons, as `Show/Season 1/01 - Name.mkv` and so on. */
export async function zipEntries(show: Show, seasonNames: readonly string[]): Promise<ZipEntry[]> {
  const episodes = show.seasons.filter(season => seasonNames.includes(season.name)).flatMap(season => season.episodes);
  return (await Promise.all(episodes.map(zipEntriesOf))).flat();
}
