import fs from 'fs/promises';

/** How much of a file is held in memory at a time while it is being sent. */
export const FILE_STREAM_CHUNK = 256 * 1024;

/**
 * Bytes `start` to `end` (inclusive) of a file, read piece by piece as the client takes
 * them. Never read a whole video into a buffer: it costs that much memory per viewer, and
 * a single read over 2 GiB aborts the Node process (it cannot be caught).
 */
export function fileStream(filePath: string, start: number, end: number): ReadableStream<Uint8Array> {
  let handle: fs.FileHandle | null = null;
  let cancelled = false;
  let position = start;

  async function close() {
    const open = handle;
    handle = null;
    await open?.close();
  }

  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        try {
          handle ??= await fs.open(filePath, 'r');
          // The client may have left while the file was being opened.
          if (cancelled) return await close();

          const buffer = new Uint8Array(Math.min(FILE_STREAM_CHUNK, end - position + 1));
          const { bytesRead } = await handle.read(buffer, 0, buffer.length, position);
          if (cancelled) return;
          if (bytesRead === 0) throw new Error('File ended before the requested range');

          position += bytesRead;
          controller.enqueue(buffer.subarray(0, bytesRead));
          if (position > end) {
            await close();
            controller.close();
          }
        } catch (error) {
          await close().catch(() => {});
          if (!cancelled) throw error;
        }
      },
      async cancel() {
        cancelled = true;
        await close();
      },
    },
    // Nothing is opened or read until the client asks for it.
    { highWaterMark: 0 }
  );
}
