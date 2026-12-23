// Browser: sends files to /api/uploads. Shared by the two upload forms.

import type { TitleType } from './title-types';

/** The server said no, with a reason to show. */
export class Refused extends Error {}

async function readError(response: Response): Promise<string> {
  try {
    return (await response.json()).error ?? `The server answered ${response.status}`;
  } catch {
    return `The server answered ${response.status}`;
  }
}

/**
 * Sends one file in chunks. A failed chunk is retried, a chunk the web server
 * finds too large is halved, and after any hiccup the browser asks the server
 * how much it has and carries on from there.
 */
export async function sendFile(
  file: File,
  target: { showName: string; type: TitleType; season: number; fileName: string },
  signal: AbortSignal,
  onProgress: (sent: number) => void
): Promise<void> {
  const open = await fetch('/api/uploads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...target, size: file.size }),
    signal,
  });
  if (!open.ok) throw new Refused(await readError(open));
  const { id } = (await open.json()) as { id: string };
  const url = `/api/uploads/${id}`;

  try {
    let chunkSize = 4 * 1024 * 1024;
    let offset = 0;
    let failures = 0;
    while (offset < file.size) {
      let response: Response | null = null;
      try {
        response = await fetch(`${url}?offset=${offset}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: file.slice(offset, offset + chunkSize),
          signal,
        });
      } catch (error) {
        if (signal.aborted) throw error;
      }
      if (response?.ok) {
        offset = ((await response.json()) as { received: number }).received;
        failures = 0;
        onProgress(offset);
        continue;
      }
      if (response?.status === 413 && chunkSize > 256 * 1024) {
        chunkSize = Math.floor(chunkSize / 2);
        continue;
      }
      if (response && [401, 403, 404].includes(response.status)) {
        throw new Refused(await readError(response));
      }
      failures += 1;
      if (failures > 6) {
        throw new Refused(response ? await readError(response) : 'The connection keeps dropping');
      }
      await new Promise(resolve => setTimeout(resolve, 1000 * failures));
      // Find out where the server is before trying again.
      const status = await fetch(url, { signal }).catch(() => null);
      if (status?.ok) {
        offset = ((await status.json()) as { received: number }).received;
        onProgress(offset);
      } else if (status?.status === 404) {
        throw new Refused(await readError(status));
      }
    }
    const finish = await fetch(url, { method: 'POST', signal });
    if (!finish.ok) throw new Refused(await readError(finish));
  } catch (error) {
    // Don't leave half a file on the server.
    void fetch(url, { method: 'DELETE' }).catch(() => {});
    throw error;
  }
}
