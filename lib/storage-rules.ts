// Rules for the storage panel and for deleting videos. Pure and tested; shared by the
// browser and the server.

/** Never filled by uploads: the database and other apps live on the same drive. */
export const RESERVED_BYTES = 2 * 1024 ** 3;

export interface DriveSpace {
  total: number;
  /** What new files can use. */
  free: number;
}

export interface StorageEpisode {
  /** `Show/Season 1/01 - Name.mkv`: what to ask the server to delete. */
  key: string;
  name: string;
  /** The video with its subtitles and picture. */
  bytes: number;
  /** The converted copy made for playing it in a browser. */
  copyBytes: number;
}

export interface StorageSeason {
  key: string;
  name: string;
  bytes: number;
  copyBytes: number;
  episodes: StorageEpisode[];
}

export interface StorageShow {
  key: string;
  bytes: number;
  copyBytes: number;
  seasons: StorageSeason[];
}

export interface StorageReport {
  /** Null when the drive can't be read. */
  drive: DriveSpace | null;
  /** Largest first. */
  shows: StorageShow[];
  /** Everything in the shows' folders. */
  videoBytes: number;
  /** Everything the site generated: converted copies, thumbnails, resized pictures. */
  copyBytes: number;
}

/** Room for an upload of `size` bytes, keeping the reserve. */
export function hasRoomFor(size: number, free: number): boolean {
  return size + RESERVED_BYTES <= free;
}

/** What uploads can still use. */
export function usableBytes(free: number): number {
  return Math.max(0, free - RESERVED_BYTES);
}

/** `12%`, with "less than 1%" instead of a misleading 0. */
export function percentLabel(part: number, whole: number): string {
  if (whole <= 0 || part <= 0) return '0%';
  const percent = (part / whole) * 100;
  return percent < 1 ? 'less than 1%' : `${Math.min(100, Math.round(percent))}%`;
}

/** Whether `key` is the target or something inside it. */
export function isInside(key: string, target: string): boolean {
  return key === target || key.startsWith(`${target}/`);
}

const VIDEO = /\.(mkv|mp4)$/i;
const baseOf = (name: string) => name.replace(/\.[^.]+$/, '');

/** The subtitles and picture that belong to a video, among the files of its folder. */
export function companionsOf(videoName: string, files: readonly string[]): string[] {
  const base = baseOf(videoName);
  // "01.mp4" next to "01.mkv": both use the same subtitles.
  if (files.some(file => file !== videoName && VIDEO.test(file) && baseOf(file) === base)) return [];
  return files.filter(file => /\.(srt|vtt|jpg)$/i.test(file) && baseOf(file) === base);
}

/**
 * Whether a folder without videos can go too: only when nothing but subtitles and
 * pictures is left in it. Anything unexpected stays.
 */
export function isDisposable(entries: readonly { name: string; isFile: boolean }[]): boolean {
  return entries.every(entry => entry.isFile && /\.(srt|vtt|jpe?g|png)$/i.test(entry.name));
}
