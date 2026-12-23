// Posters owners chose on the site, on top of the ones that came with the media files.
// They live in the database, so the media folder stays read-only and the nightly backup
// covers them. Pages get shows from showsWithPosters(), not scanLibrary(), when they
// show a poster.

import { randomBytes } from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { getCacheDir } from './cache';
import { db } from './db';
import { scanLibrary, type Show } from './library';
import { parseUploadedPoster, uploadedPosterUrl } from './poster-rules';
import type { TitleType } from './title-types';
import { storedTypes, typeOf } from './titles';

export interface ShowWithPoster extends Show {
  type: TitleType;
  /** The poster from the media files, even when `thumbnail` is another one or none. */
  originalPoster: string | null;
}

/** The library, with what each title is and `thumbnail` being the poster to show. */
export async function showsWithPosters(): Promise<ShowWithPoster[]> {
  const [shows, rows, types] = await Promise.all([
    scanLibrary(),
    db.showPoster.findMany({ select: { showName: true, version: true } }),
    storedTypes(),
  ]);
  const chosen = new Map(rows.map(row => [row.showName, row.version]));
  return shows.map(show => {
    const version = chosen.get(show.name);
    return {
      ...show,
      type: typeOf(show, types),
      originalPoster: show.thumbnail,
      // No row: the original. A row without a version: an owner removed it.
      thumbnail: version === undefined ? show.thumbnail : version && uploadedPosterUrl(show.name, version),
    };
  });
}

/** An uploaded poster's bytes, or null when that version is no longer the one in use. */
export async function posterImage(showName: string, version: string): Promise<{ mime: string; data: Uint8Array } | null> {
  const row = await db.showPoster.findFirst({ where: { showName, version } });
  return row?.data && row.mime ? { mime: row.mime, data: row.data } : null;
}

/** Shows this picture as the show's poster everywhere. */
export async function uploadPoster(showName: string, mime: string, data: Uint8Array<ArrayBuffer>): Promise<void> {
  const row = { version: randomBytes(6).toString('hex'), mime, data, updatedAt: new Date() };
  await db.showPoster.upsert({ where: { showName }, update: row, create: { showName, ...row } });
  await forgetResized(showName);
}

/** Drops an uploaded poster: back to the original, or the placeholder when there is none. */
export async function resetPoster(showName: string): Promise<void> {
  await db.showPoster.deleteMany({ where: { showName } });
  await forgetResized(showName);
}

/** Shows the placeholder although the media files have a poster. The file is not touched. */
export async function hidePoster(showName: string): Promise<void> {
  const row = { version: null, mime: null, data: null, updatedAt: new Date() };
  await db.showPoster.upsert({ where: { showName }, update: row, create: { showName, ...row } });
  await forgetResized(showName);
}

/** Removes the resized copies of a show's earlier uploads; nothing links to them any more. */
async function forgetResized(showName: string): Promise<void> {
  const root = path.join(getCacheDir(), 'img');
  for (const width of await fs.readdir(root).catch(() => [])) {
    const dir = path.join(root, width, showName);
    for (const file of await fs.readdir(dir).catch(() => [])) {
      if (parseUploadedPoster(`${showName}/${file.replace(/\.jpg$/, '')}`)) {
        await fs.rm(path.join(dir, file), { force: true });
      }
    }
  }
}
