// How full the media drive is and what fills it, and removing videos from it.
// lib/media-delete.ts decides whether something may be deleted; this only does it.

import type { Dirent } from 'fs';
import fs from 'fs/promises';
import path from 'path';
import { getCacheDir } from './cache';
import { episodeKeyFromVideoPath } from './episode-key';
import { findShow, forgetLibraryScan, scanLibrary, type Show } from './library';
import { getMediaDir, getWritableMediaDir } from './media-path';
import {
  companionsOf,
  isDisposable,
  type DriveSpace,
  type StorageEpisode,
  type StorageReport,
  type StorageSeason,
  type StorageShow,
} from './storage-rules';
import { parseTargetKey, type TargetInfo } from './targets';

/** Size of the drive the media folder is on, or null when it can't be read. */
export async function driveSpace(): Promise<DriveSpace | null> {
  try {
    const { blocks, bavail, bsize } = await fs.statfs(getMediaDir());
    return { total: blocks * bsize, free: bavail * bsize };
  } catch {
    return null;
  }
}

async function list(dir: string): Promise<Dirent[]> {
  return fs.readdir(dir, { withFileTypes: true }).catch(() => []);
}

async function fileSize(file: string): Promise<number> {
  // lstat: a link takes no space of its own.
  return fs.lstat(file).then(stat => stat.size, () => 0);
}

const sum = (numbers: number[]) => numbers.reduce((total, n) => total + n, 0);

async function folderSize(dir: string): Promise<number> {
  const entries = await list(dir);
  return sum(
    await Promise.all(
      entries.map(entry => (entry.isDirectory() ? folderSize(path.join(dir, entry.name)) : fileSize(path.join(dir, entry.name))))
    )
  );
}

// A film's converted copy is over a thousand small files that never change once made, so
// their sizes are remembered for as long as the folder's own modification time is the same.
const SETTLED_MS = 60_000;
interface MeasuredFolder {
  mtimeMs: number;
  files: number;
  folders: string[];
}
const globalForStorage = globalThis as unknown as {
  storageFolders?: Map<string, MeasuredFolder>;
  storageReport?: { at: number; report: Promise<StorageReport> };
};
const folders = (globalForStorage.storageFolders ??= new Map<string, MeasuredFolder>());

async function cacheFolderSize(dir: string): Promise<number> {
  const stat = await fs.stat(dir).catch(() => null);
  if (!stat?.isDirectory()) {
    folders.delete(dir);
    return 0;
  }
  let known = folders.get(dir);
  if (!known || known.mtimeMs !== stat.mtimeMs) {
    const entries = await list(dir);
    known = {
      mtimeMs: stat.mtimeMs,
      files: sum(await Promise.all(entries.filter(entry => !entry.isDirectory()).map(entry => fileSize(path.join(dir, entry.name))))),
      folders: entries.filter(entry => entry.isDirectory()).map(entry => entry.name),
    };
    if (Date.now() - stat.mtimeMs > SETTLED_MS) folders.set(dir, known);
  }
  return known.files + sum(await Promise.all(known.folders.map(name => cacheFolderSize(path.join(dir, name)))));
}

/** The converted copy of a show, season or episode. */
const hlsDirOf = (key: string) => path.join(getCacheDir(), 'hls', ...key.split('/'));

async function measureShow(show: Show): Promise<StorageShow> {
  const showDir = path.join(getMediaDir(), show.name);
  const seasons = await Promise.all(
    show.seasons.map(async (season): Promise<StorageSeason> => {
      const key = `${show.name}/${season.name}`;
      const dir = path.join(showDir, season.name);
      const names = (await list(dir)).filter(entry => entry.isFile()).map(entry => entry.name);
      const episodes = await Promise.all(
        season.episodes.map(async (episode): Promise<StorageEpisode> => {
          const episodeKey = episodeKeyFromVideoPath(episode.path)!;
          const file = path.basename(episodeKey);
          const own = [file, ...companionsOf(file, names)];
          return {
            key: episodeKey,
            name: episode.name,
            bytes: sum(await Promise.all(own.map(name => fileSize(path.join(dir, name))))),
            copyBytes: await cacheFolderSize(hlsDirOf(episodeKey)),
          };
        })
      );
      return { key, name: season.name, bytes: await folderSize(dir), copyBytes: await cacheFolderSize(hlsDirOf(key)), episodes };
    })
  );
  return { key: show.name, bytes: await folderSize(showDir), copyBytes: await cacheFolderSize(hlsDirOf(show.name)), seasons };
}

async function measure(): Promise<StorageReport> {
  const [drive, library, copyBytes] = await Promise.all([
    driveSpace(),
    scanLibrary(),
    cacheFolderSize(getCacheDir()),
  ]);
  const shows: StorageShow[] = [];
  // One show at a time: this runs while people are watching.
  for (const show of library) shows.push(await measureShow(show));
  shows.sort((a, b) => b.bytes + b.copyBytes - (a.bytes + a.copyBytes) || a.key.localeCompare(b.key));
  return { drive, shows, videoBytes: sum(shows.map(show => show.bytes)), copyBytes };
}

const REPORT_TTL_MS = 60_000;

/** What takes up space. Measured at most once a minute. */
export async function storageReport(): Promise<StorageReport> {
  const cached = globalForStorage.storageReport;
  if (cached && Date.now() - cached.at < REPORT_TTL_MS) return cached.report;
  const report = measure();
  globalForStorage.storageReport = { at: Date.now(), report };
  report.catch(() => (globalForStorage.storageReport = undefined));
  return report;
}

/** Call after adding or removing files. */
export function forgetStorageReport(): void {
  globalForStorage.storageReport = undefined;
  forgetLibraryScan();
}

/**
 * A show, season or episode that is in the library right now, or null. Only names the
 * scan itself found are accepted, so nothing else on the disk can be reached.
 */
export async function libraryTarget(targetKey: unknown): Promise<TargetInfo | null> {
  const target = parseTargetKey(targetKey);
  if (!target) return null;
  forgetLibraryScan();
  const show = await findShow(target.showName);
  if (!show) return null;
  if (target.type === 'show') return target;
  const season = show.seasons.find(candidate => candidate.name === target.seasonName);
  if (!season) return null;
  if (target.type === 'season') return target;
  return season.episodes.some(episode => episodeKeyFromVideoPath(episode.path) === target.targetKey) ? target : null;
}

const remove = (target: string) => fs.rm(target, { recursive: true, force: true, maxRetries: 3 });

/** Removes a folder that has no videos left, unless something unexpected is in it. */
async function removeIfLeftOver(dir: string): Promise<void> {
  const entries = await list(dir);
  if (isDisposable(entries.map(entry => ({ name: entry.name, isFile: entry.isFile() })))) await remove(dir);
}

/**
 * Deletes a target (from libraryTarget) for good: its files, then what the site generated
 * from them. Returns how many bytes that freed.
 */
export async function deleteFiles(target: TargetInfo): Promise<number> {
  const root = getWritableMediaDir();
  if (!root) throw new Error('The media folder is not writable');
  const location = path.join(root, ...target.targetKey.split('/'));
  // Refuse to follow a link out of the media folder.
  if ((await fs.realpath(location)) !== path.join(await fs.realpath(root), ...target.targetKey.split('/'))) {
    throw new Error(`Refusing to delete through a link: ${location}`);
  }

  const cache = getCacheDir();
  const generated = [hlsDirOf(target.targetKey)];
  const pictureRoots = [
    path.join(cache, 'thumbnails'),
    ...(await list(path.join(cache, 'img'))).map(width => path.join(cache, 'img', width.name)),
  ];
  let freed = await cacheFolderSize(hlsDirOf(target.targetKey));

  if (target.type === 'episode') {
    const dir = path.dirname(location);
    const video = path.basename(location);
    const own = companionsOf(video, (await list(dir)).filter(entry => entry.isFile()).map(entry => entry.name));
    const legacyCopy = `${location}.hls`;
    freed += sum(await Promise.all([video, ...own].map(name => fileSize(path.join(dir, name))))) + (await folderSize(legacyCopy));
    // The video first: without it the rest is harmless.
    await fs.unlink(location);
    await Promise.all([...own.map(name => remove(path.join(dir, name))), remove(legacyCopy)]);
    const picture = path.join(target.showName, target.seasonName!, `${target.episodeName}.jpg`);
    generated.push(...pictureRoots.flatMap(base => [path.join(base, picture), path.join(base, `${picture}.jpg`)]));
  } else {
    freed += await folderSize(location);
    await remove(location);
    generated.push(...pictureRoots.map(base => path.join(base, ...target.targetKey.split('/'))));
  }
  await Promise.all(generated.map(remove));

  // The last episode takes its season's folder with it, and the last season its show's.
  forgetLibraryScan();
  if (target.type !== 'show') {
    const show = await findShow(target.showName);
    if (target.type === 'episode' && !show?.seasons.some(season => season.name === target.seasonName)) {
      await removeIfLeftOver(path.dirname(location));
    }
    if (!show) await removeIfLeftOver(path.join(root, target.showName));
  }
  forgetStorageReport();
  return freed;
}

/** Whether a converted copy inside the target is being made at this moment. */
export async function isBeingConverted(target: TargetInfo): Promise<boolean> {
  const newest = async (dir: string): Promise<number> => {
    const stat = await fs.stat(dir).catch(() => null);
    if (!stat?.isDirectory()) return 0;
    const inside = (await list(dir)).filter(entry => entry.isDirectory());
    return Math.max(stat.mtimeMs, ...(await Promise.all(inside.map(entry => newest(path.join(dir, entry.name))))));
  };
  return Date.now() - (await newest(hlsDirOf(target.targetKey))) < SETTLED_MS;
}
