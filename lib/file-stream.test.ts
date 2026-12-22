import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FILE_STREAM_CHUNK, fileStream } from './file-stream';

const GIB = 1024 ** 3;
let dir: string;
let small: string;
let large: string;
const data = Buffer.alloc(FILE_STREAM_CHUNK * 2 + 123, 0).map((_, i) => i % 251);
const largeSize = 2.5 * GIB;

beforeAll(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'streamour-file-stream-'));
  small = path.join(dir, 'small.mp4');
  await fs.writeFile(small, data);

  // Sparse: 2.5 GiB long, but takes almost no disk space.
  large = path.join(dir, 'large.mp4');
  const handle = await fs.open(large, 'w');
  await handle.truncate(largeSize);
  await handle.write(Buffer.from('the end'), 0, 7, largeSize - 7);
  await handle.close();
});

afterAll(() => fs.rm(dir, { recursive: true, force: true }));

async function readAll(stream: ReadableStream<Uint8Array>) {
  return Buffer.from(await new Response(stream).arrayBuffer());
}

describe('fileStream', () => {
  it('returns exactly the requested bytes, both ends included', async () => {
    expect((await readAll(fileStream(small, 0, data.length - 1))).equals(data)).toBe(true);
    expect((await readAll(fileStream(small, 100, 100))).equals(data.subarray(100, 101))).toBe(true);
    const from = FILE_STREAM_CHUNK - 5;
    const to = FILE_STREAM_CHUNK * 2 + 5;
    expect((await readAll(fileStream(small, from, to))).equals(data.subarray(from, to + 1))).toBe(true);
  });

  it('serves a range over 2 GiB in small pieces, and lets the client leave', async () => {
    const reader = fileStream(large, 0, largeSize - 1).getReader();
    const { value } = await reader.read();
    expect(value?.length).toBe(FILE_STREAM_CHUNK);
    await reader.cancel();
  });

  it('reads past the 2 GiB mark', async () => {
    expect((await readAll(fileStream(large, largeSize - 7, largeSize - 1))).toString()).toBe('the end');
  });

  it('survives a client leaving in the middle of a read', async () => {
    const reader = fileStream(large, 0, largeSize - 1).getReader();
    const pending = reader.read();
    await reader.cancel();
    expect((await pending).done).toBe(true);
  });

  it('fails the stream when the file is missing or shorter than promised', async () => {
    await expect(readAll(fileStream(path.join(dir, 'gone.mp4'), 0, 10))).rejects.toThrow();
    await expect(readAll(fileStream(small, 0, data.length + 10))).rejects.toThrow('File ended');
  });
});
