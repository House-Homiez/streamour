// Saving videos to the viewer's own device: names, links and byte ranges.
// (Downloads, in contrast, are about fetching new shows onto the server.)
// Pure functions, shared by the browser and the server.

/** The link that saves one episode as its original file. */
export function saveEpisodeUrl(episodeKey: string): string {
  return `/api/save/episode?${new URLSearchParams({ key: episodeKey })}`;
}

/** The link that saves whole seasons as one ZIP. */
export function saveSeasonsUrl(showName: string, seasonNames: readonly string[]): string {
  return `/api/save/seasons?${new URLSearchParams([
    ['show', showName],
    ...seasonNames.map(name => ['season', name]),
  ])}`;
}

/**
 * What an episode's file is called on the viewer's device. Episode files are often just
 * "01 - Pilot.mkv", so the show and season go in front; a film's own name is enough.
 * `seasonName` is null for a title without seasons.
 */
export function episodeFileName(showName: string, seasonName: string | null, fileName: string, onlyEpisode: boolean): string {
  if (onlyEpisode || (seasonName === null && fileName.startsWith(showName))) return fileName;
  return [showName, seasonName, fileName].filter(Boolean).join(' - ');
}

/** `Show.zip` for everything, otherwise with the seasons in it. */
export function zipFileName(showName: string, seasonNames: readonly string[], allSeasons: boolean): string {
  if (allSeasons) return `${showName}.zip`;
  if (seasonNames.length === 1) return `${showName} - ${seasonNames[0]}.zip`;
  const numbers = seasonNames.map(name => name.replace(/^season\s+/i, ''));
  return `${showName} - Seasons ${numbers.join(', ')}.zip`;
}

/** A Content-Disposition header that saves the response under `fileName`, in any language. */
export function attachment(fileName: string): string {
  const ascii = fileName.replace(/[^\x20-\x7e]|["\\%]/g, '_');
  const encoded = encodeURIComponent(fileName).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

/**
 * The bytes a Range header asks for. Null: send the whole file (no header, or a form we
 * don't support, which the standard says to ignore). 'invalid': nothing to send (416).
 */
export function parseRange(header: string | null, size: number): { start: number; end: number } | 'invalid' | null {
  const match = header?.match(/^bytes=(\d*)-(\d*)$/);
  if (!match || (!match[1] && !match[2])) return null;
  if (!match[1]) {
    // "bytes=-500": the last 500 bytes.
    const length = Math.min(Number(match[2]), size);
    return length > 0 ? { start: size - length, end: size - 1 } : 'invalid';
  }
  const start = Number(match[1]);
  const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return start < size && start <= end ? { start, end } : 'invalid';
}
