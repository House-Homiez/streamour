// Posters an owner chose on the site: the rules (pure, shared by browser and server).
// lib/posters.ts stores them.

import { sniffImageType } from './profile';

/** What the browser crops a poster to: the widest size /api/img serves, 2:3. */
export const POSTER_WIDTH = 720;
export const POSTER_HEIGHT = 1080;

export const POSTER_MAX_BYTES = 2 * 1024 * 1024;

/** The type of an uploaded poster from its first bytes, or null if it is not a JPEG or PNG. */
export function posterImageType(data: Uint8Array): 'image/jpeg' | 'image/png' | null {
  const type = sniffImageType(data);
  return type === 'image/webp' ? null : type;
}

/**
 * The URL of an uploaded poster. It looks like a file in the show's folder, so image URLs,
 * guest access and the image cache treat it like one, but /api/img reads it from the
 * database. The version is in the name: a new picture is a new URL, never a stale copy.
 */
export function uploadedPosterUrl(showName: string, version: string): string {
  return `/api/media/${encodeURIComponent(showName)}/poster-${version}.jpg`;
}

/** The uploaded poster a media-relative path stands for, or null for a real file. */
export function parseUploadedPoster(relativePath: string): { showName: string; version: string } | null {
  const match = relativePath.match(/^([^/]+)\/poster-([0-9a-f]{12})\.jpg$/);
  return match ? { showName: match[1], version: match[2] } : null;
}

/**
 * uploaded: an owner's picture. original: the one from the media files. hidden: there is an
 * original, but an owner removed it. none: there is nothing to show.
 */
export type PosterState = 'uploaded' | 'original' | 'hidden' | 'none';

export function posterState(show: { thumbnail: string | null; originalPoster: string | null }): PosterState {
  if (show.thumbnail === null) return show.originalPoster === null ? 'none' : 'hidden';
  return show.thumbnail === show.originalPoster ? 'original' : 'uploaded';
}

/** The largest centred 2:3 part of a picture, in its own pixels. */
export function posterCrop(width: number, height: number): { x: number; y: number; width: number; height: number } {
  const cropWidth = Math.min(width, (height * POSTER_WIDTH) / POSTER_HEIGHT);
  const cropHeight = Math.min(height, (width * POSTER_HEIGHT) / POSTER_WIDTH);
  return { x: (width - cropWidth) / 2, y: (height - cropHeight) / 2, width: cropWidth, height: cropHeight };
}
