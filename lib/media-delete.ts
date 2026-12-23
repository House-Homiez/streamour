// Deleting a show, season or episode from the server: checks that nobody is using it,
// deletes it, and tells the torrent client not to miss it.

import { WATCHING_NOW_MS } from './activity-rules';
import { db } from './db';
import { forgetDeletedDownloads, unfinishedDownloadIn } from './downloads';
import { findShow } from './library';
import { getWritableMediaDir } from './media-path';
import { resetPoster } from './posters';
import { deleteFiles, isBeingConverted, libraryTarget } from './storage';
import { isInside } from './storage-rules';
import { forgetTitle } from './titles';
import { hasOpenUploadIn } from './uploads';

export class MediaDeleteError extends Error {
  constructor(
    message: string,
    public status = 409
  ) {
    super(message);
    this.name = 'MediaDeleteError';
  }
}

export function deletingConfigured(): boolean {
  return getWritableMediaDir() !== null;
}

/** Deletes for good; there is no undo. Ratings, comments and progress stay in the database. */
export async function deleteMedia(targetKey: unknown, by: { id: string }): Promise<{ label: string; freedBytes: number }> {
  if (!deletingConfigured()) throw new MediaDeleteError('Deleting is not set up on this server', 503);
  const target = await libraryTarget(targetKey);
  if (!target) throw new MediaDeleteError('That is not in the library any more', 404);

  const watching = await db.showActivity.findMany({
    where: { showName: target.showName, lastWatchedAt: { gte: new Date(Date.now() - WATCHING_NOW_MS) } },
    select: { episodeKey: true },
  });
  if (watching.some(row => isInside(row.episodeKey, target.targetKey))) {
    throw new MediaDeleteError('Someone is watching this right now. Try again a few minutes after they stop.');
  }
  if (hasOpenUploadIn(target.targetKey)) {
    throw new MediaDeleteError('A file is being uploaded into this right now. Try again when it has finished.');
  }
  if (await unfinishedDownloadIn(target)) {
    throw new MediaDeleteError('This is still downloading. Cancel it on the Downloads page first.');
  }
  if (await isBeingConverted(target)) {
    throw new MediaDeleteError('This is being prepared for playing. Try again in a few minutes.');
  }

  const freedBytes = await deleteFiles(target);
  console.log(`Deleted from the library by user ${by.id}: ${target.targetKey} (${freedBytes} bytes)`);
  // An uploaded poster goes with its show, like the one in the show's folder.
  if (!(await findShow(target.showName))) {
    await resetPoster(target.showName).catch(error => console.error('Removing the poster failed:', error));
    await forgetTitle(target.showName).catch(error => console.error('Forgetting what the title was failed:', error));
  }
  await forgetDeletedDownloads(target).catch(error => console.error('Updating the torrent client failed:', error));
  return { label: target.label, freedBytes };
}
