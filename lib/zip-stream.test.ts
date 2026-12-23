import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { crc32 } from 'zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FILE_STREAM_CHUNK } from './file-stream';
import { zipSize, zipStream, type ZipEntry } from './zip-stream';

let dir: string;
let entries: ZipEntry[];
const contents = [
  Buffer.alloc(FILE_STREAM_CHUNK * 2 + 99, 0).map((_, i) => i % 251),
  Buffer.from('1\n00:00:01,000 --> 00:00:02,000\nHi\n'),
  Buffer.alloc(0),
];
const names = ['Pokémon/Season 1/01 - Pilot.mkv', 'Pokémon/Season 1/01 - Pilot.srt', 'Pokémon/Season 2/empty.mkv'];

beforeAll(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'streamour-zip-'));
  entries = await Promise.all(
    contents.map(async (data, i) => {
      const filePath = path.join(dir, String(i));
      await fs.writeFile(filePath, data);
      return { filePath, name: names[i], size: data.length, modified: new Date(2026, 11, 22, 10, 30, 20) };
    })
  );
});

afterAll(() => fs.rm(dir, { recursive: true, force: true }));

/** Reads a ZIP the way an unzip tool does: from the directory at its end. */
function unzip(zip: Buffer) {
  expect(zip.readUInt32LE(zip.length - 22)).toBe(0x06054b50);
  const end = Number(zip.readBigUInt64LE(zip.length - 42 + 8));
  expect(zip.readUInt32LE(end)).toBe(0x06064b50);
  let at = Number(zip.readBigUInt64LE(end + 48));
  return Array.from({ length: Number(zip.readBigUInt64LE(end + 32)) }, () => {
    expect(zip.readUInt32LE(at)).toBe(0x02014b50);
    const crc = zip.readUInt32LE(at + 16);
    const nameLength = zip.readUInt16LE(at + 28);
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength);
    const extra = at + 46 + nameLength;
    const size = Number(zip.readBigUInt64LE(extra + 4));
    const local = Number(zip.readBigUInt64LE(extra + 20));
    expect(zip.readUInt32LE(local)).toBe(0x04034b50);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = zip.subarray(start, start + size);
    expect(crc32(data)).toBe(crc);
    at = extra + zip.readUInt16LE(at + 30);
    return { name, data };
  });
}

describe('zipStream', () => {
  it('makes a ZIP of the promised size with every file intact', async () => {
    const zip = Buffer.from(await new Response(zipStream(entries)).arrayBuffer());
    expect(zip.length).toBe(zipSize(entries));
    const files = unzip(zip);
    expect(files.map(file => file.name)).toEqual(names);
    files.forEach((file, i) => expect(file.data.equals(contents[i])).toBe(true));
  });

  it('fails rather than sending a broken ZIP when a file has shrunk', async () => {
    const shrunk = [{ ...entries[1], size: entries[1].size + 5 }];
    await expect(new Response(zipStream(shrunk)).arrayBuffer()).rejects.toThrow('ended early');
  });

  it('stops when the client leaves', async () => {
    const reader = zipStream(entries).getReader();
    await reader.read();
    await reader.read();
    await reader.cancel();
    expect((await reader.read()).done).toBe(true);
  });
});
