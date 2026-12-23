import { existsSync } from 'fs';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { deleteFiles, driveSpace, forgetStorageReport, isBeingConverted, libraryTarget, storageReport } from './storage';
import { companionsOf, hasRoomFor, isDisposable, isInside, percentLabel, RESERVED_BYTES } from './storage-rules';

let dir: string;
let media: string;
let cache: string;
const saved = { ...process.env };

async function put(root: string, name: string, bytes: number) {
  const file = path.join(root, name);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, Buffer.alloc(bytes));
}

async function tree(root: string): Promise<string[]> {
  const entries = await fs.readdir(root, { recursive: true, withFileTypes: true });
  return entries.filter(entry => !entry.isDirectory()).map(entry => path.relative(root, path.join(entry.parentPath, entry.name))).sort();
}

async function remove(key: string) {
  const target = await libraryTarget(key);
  if (!target) throw new Error(`not in the library: ${key}`);
  return deleteFiles(target);
}

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'streamour-storage-'));
  media = path.join(dir, 'media');
  cache = path.join(dir, 'cache');
  Object.assign(process.env, { MEDIA_DIR: media, UPLOAD_DIR: media, CACHE_DIR: cache });
  await put(media, 'Show/thumbnail.jpg', 5);
  await put(media, 'Show/Season 1/01.mkv', 1000);
  await put(media, 'Show/Season 1/01.srt', 10);
  await put(media, 'Show/Season 1/01.jpg', 20);
  await put(media, 'Show/Season 1/010.mkv', 500);
  await put(media, 'Show/Season 2/01.mp4', 300);
  await put(media, 'Show Two/Season 1/01.mkv', 7);
  await put(media, 'Film/Season 1/Film.mp4', 3000);
  await put(cache, 'hls/Show/Season 1/01.mkv/playlist.m3u8', 1);
  await put(cache, 'hls/Show/Season 1/01.mkv/a1/segment000.ts', 899);
  await put(cache, 'hls/Show/Season 1/010.mkv/segment000.ts', 400);
  await put(cache, 'thumbnails/Show/Season 1/01.jpg', 3);
  await put(cache, 'img/320/Show/Season 1/01.jpg.jpg', 2);
  await put(cache, 'img/320/Show/thumbnail.jpg.jpg', 2);
  forgetStorageReport();
});

afterEach(async () => {
  process.env = { ...saved };
  forgetStorageReport();
  await fs.rm(dir, { recursive: true, force: true });
});

describe('storageReport', () => {
  it('measures every show, season and episode, largest first', async () => {
    const report = await storageReport();
    expect(report.shows.map(show => [show.key, show.bytes, show.copyBytes])).toEqual([
      ['Show', 1835, 1300],
      ['Film', 3000, 0],
      ['Show Two', 7, 0],
    ]);
    const season = report.shows[0].seasons[0];
    expect([season.key, season.bytes, season.copyBytes]).toEqual(['Show/Season 1', 1530, 1300]);
    expect(season.episodes.map(episode => [episode.key, episode.bytes, episode.copyBytes])).toEqual([
      ['Show/Season 1/01.mkv', 1030, 900],
      ['Show/Season 1/010.mkv', 500, 400],
    ]);
    expect(report.videoBytes).toBe(4842);
    expect(report.copyBytes).toBe(1307);
    expect(report.drive!.free).toBeLessThanOrEqual(report.drive!.total);
  });

  it('copes with a missing folder', async () => {
    process.env.MEDIA_DIR = path.join(dir, 'nowhere');
    expect(await driveSpace()).toBeNull();
    expect((await storageReport()).shows).toEqual([]);
  });
});

describe('deleteFiles', () => {
  it('deletes one episode with everything made from it, and nothing else', async () => {
    expect(await remove('Show/Season 1/01.mkv')).toBe(1930);
    expect(await tree(media)).toEqual([
      'Film/Season 1/Film.mp4', 'Show Two/Season 1/01.mkv', 'Show/Season 1/010.mkv', 'Show/Season 2/01.mp4', 'Show/thumbnail.jpg',
    ]);
    expect(await tree(cache)).toEqual(['hls/Show/Season 1/010.mkv/segment000.ts', 'img/320/Show/thumbnail.jpg.jpg']);
  });

  it('deletes a season but not the others', async () => {
    await remove('Show/Season 1');
    expect(await tree(path.join(media, 'Show'))).toEqual(['Season 2/01.mp4', 'thumbnail.jpg']);
    expect(await tree(cache)).toEqual(['img/320/Show/thumbnail.jpg.jpg']);
  });

  it('deletes a show but not one with a similar name', async () => {
    await remove('Show');
    expect(await tree(media)).toEqual(['Film/Season 1/Film.mp4', 'Show Two/Season 1/01.mkv']);
    expect(await tree(cache)).toEqual([]);
    expect((await storageReport()).shows.map(show => show.key)).toEqual(['Film', 'Show Two']);
  });

  it('takes the empty folders along with the last video', async () => {
    await remove('Show/Season 2/01.mp4');
    expect(existsSync(path.join(media, 'Show/Season 2'))).toBe(false);
    await remove('Show/Season 1');
    expect(existsSync(path.join(media, 'Show'))).toBe(false);
  });

  it('keeps a folder with something unexpected in it', async () => {
    await put(media, 'Film/notes.txt', 4);
    await remove('Film/Season 1/Film.mp4');
    expect(await tree(path.join(media, 'Film'))).toEqual(['notes.txt']);
  });

  it('only accepts what is in the library', async () => {
    await put(media, 'Loose/file.txt', 1);
    for (const bad of ['', '.', '..', '../media', 'Show/..', 'Show/../Film', '/Show', 'Loose', 'Nope', 'Show/Season 9', 'Show/Season 1/99.mkv', 'Show/Season 1/01.srt', 'show', '.uploads', null, 5]) {
      expect(await libraryTarget(bad), String(bad)).toBeNull();
    }
  });

  it('does not follow a link out of the media folder', async () => {
    await put(dir, 'outside/Season 1/01.mkv', 9);
    await fs.rm(path.join(media, 'Show/Season 2'), { recursive: true });
    await fs.symlink(path.join(dir, 'outside/Season 1'), path.join(media, 'Show/Season 2'));
    await expect(
      deleteFiles({ targetKey: 'Show/Season 2/01.mkv', type: 'episode', showName: 'Show', showId: 'show', seasonName: 'Season 2', episodeName: '01', label: '' })
    ).rejects.toThrow(/link/);
    expect(existsSync(path.join(dir, 'outside/Season 1/01.mkv'))).toBe(true);
  });

  it('notices a copy that is being made', async () => {
    const target = (await libraryTarget('Show/Season 1'))!;
    expect(await isBeingConverted(target)).toBe(true);
    const old = new Date(Date.now() - 3600_000);
    for (const folder of ['', '/01.mkv', '/01.mkv/a1', '/010.mkv']) await fs.utimes(path.join(cache, `hls/Show/Season 1${folder}`), old, old);
    expect(await isBeingConverted(target)).toBe(false);
    expect(await isBeingConverted((await libraryTarget('Film'))!)).toBe(false);
  });
});

describe('rules', () => {
  it('finds the files that belong to a video', () => {
    const files = ['01.mkv', '01.srt', '01.vtt', '01.jpg', '010.srt', '01.txt'];
    expect(companionsOf('01.mkv', files)).toEqual(['01.srt', '01.vtt', '01.jpg']);
    expect(companionsOf('01.mkv', [...files, '01.mp4'])).toEqual([]);
  });

  it('knows what is inside a target', () => {
    expect(isInside('Show/Season 1/01.mkv', 'Show')).toBe(true);
    expect(isInside('Show/Season 1', 'Show/Season 1')).toBe(true);
    expect(isInside('Show Two/Season 1', 'Show')).toBe(false);
    expect(isInside('Show/Season 10/01.mkv', 'Show/Season 1')).toBe(false);
  });

  it('keeps the reserve and words small shares honestly', () => {
    expect(hasRoomFor(100, RESERVED_BYTES + 100)).toBe(true);
    expect(hasRoomFor(101, RESERVED_BYTES + 100)).toBe(false);
    expect([percentLabel(0, 100), percentLabel(1, 1000), percentLabel(255, 1000), percentLabel(1, 0)]).toEqual(['0%', 'less than 1%', '26%', '0%']);
    expect(isDisposable([{ name: 'thumbnail.png', isFile: true }])).toBe(true);
    expect(isDisposable([{ name: 'Extras', isFile: false }])).toBe(false);
  });
});
