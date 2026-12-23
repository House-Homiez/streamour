import fs from 'fs/promises';
import { crc32 } from 'zlib';
import { FILE_STREAM_CHUNK } from './file-stream';

export interface ZipEntry {
  /** Where the file is on disk. */
  filePath: string;
  /** Its path inside the ZIP, with forward slashes. */
  name: string;
  size: number;
  modified: Date;
}

// A ZIP is: for each file a header, its bytes and a descriptor (checksum, sizes), then a
// directory of everything. Files are stored, not compressed: video doesn't shrink, and it
// makes the total size known before the first byte. Sizes and offsets that don't fit in 32
// bits go in "ZIP64" fields.
const MAX_32 = 0xffffffff;
const VERSION = 45; // the first version with ZIP64
const FLAGS = 0x0808; // checksum follows the data; names are UTF-8

const LOCAL_HEADER = 30 + 20;
const DESCRIPTOR = 24;
const CENTRAL_HEADER = 46 + 28;
const END = 56 + 20 + 22;

const nameBytes = (entry: ZipEntry) => Buffer.from(entry.name, 'utf8');

/** The exact length of the ZIP `zipStream()` makes of these entries. */
export function zipSize(entries: readonly ZipEntry[]): number {
  return entries.reduce(
    (total, entry) => total + LOCAL_HEADER + DESCRIPTOR + CENTRAL_HEADER + 2 * nameBytes(entry).length + entry.size,
    END
  );
}

function dosDateTime(date: Date): { date: number; time: number } {
  const year = Math.min(2107, Math.max(1980, date.getFullYear()));
  return {
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
  };
}

function localHeader(entry: ZipEntry): Buffer {
  const name = nameBytes(entry);
  const { date, time } = dosDateTime(entry.modified);
  const header = Buffer.alloc(LOCAL_HEADER);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(VERSION, 4);
  header.writeUInt16LE(FLAGS, 6);
  header.writeUInt16LE(time, 10);
  header.writeUInt16LE(date, 12);
  header.writeUInt32LE(MAX_32, 18);
  header.writeUInt32LE(MAX_32, 22);
  header.writeUInt16LE(name.length, 26);
  header.writeUInt16LE(20, 28);
  header.writeUInt16LE(1, 30); // the ZIP64 field: both sizes
  header.writeUInt16LE(16, 32);
  header.writeBigUInt64LE(BigInt(entry.size), 34);
  header.writeBigUInt64LE(BigInt(entry.size), 42);
  return Buffer.concat([header.subarray(0, 30), name, header.subarray(30)]);
}

function descriptor(entry: ZipEntry, crc: number): Buffer {
  const buffer = Buffer.alloc(DESCRIPTOR);
  buffer.writeUInt32LE(0x08074b50, 0);
  buffer.writeUInt32LE(crc, 4);
  buffer.writeBigUInt64LE(BigInt(entry.size), 8);
  buffer.writeBigUInt64LE(BigInt(entry.size), 16);
  return buffer;
}

function centralHeader(entry: ZipEntry, crc: number, offset: number): Buffer {
  const name = nameBytes(entry);
  const { date, time } = dosDateTime(entry.modified);
  const header = Buffer.alloc(CENTRAL_HEADER);
  header.writeUInt32LE(0x02014b50, 0);
  header.writeUInt16LE(VERSION, 4);
  header.writeUInt16LE(VERSION, 6);
  header.writeUInt16LE(FLAGS, 8);
  header.writeUInt16LE(time, 12);
  header.writeUInt16LE(date, 14);
  header.writeUInt32LE(crc, 16);
  header.writeUInt32LE(MAX_32, 20);
  header.writeUInt32LE(MAX_32, 24);
  header.writeUInt16LE(name.length, 28);
  header.writeUInt16LE(28, 30);
  header.writeUInt32LE(MAX_32, 42);
  header.writeUInt16LE(1, 46); // the ZIP64 field: both sizes and the offset
  header.writeUInt16LE(24, 48);
  header.writeBigUInt64LE(BigInt(entry.size), 50);
  header.writeBigUInt64LE(BigInt(entry.size), 58);
  header.writeBigUInt64LE(BigInt(offset), 66);
  return Buffer.concat([header.subarray(0, 46), name, header.subarray(46)]);
}

function endOfZip(count: number, directorySize: number, directoryOffset: number): Buffer {
  const end = Buffer.alloc(END);
  // ZIP64 end record
  end.writeUInt32LE(0x06064b50, 0);
  end.writeBigUInt64LE(BigInt(44), 4);
  end.writeUInt16LE(VERSION, 12);
  end.writeUInt16LE(VERSION, 14);
  end.writeBigUInt64LE(BigInt(count), 24);
  end.writeBigUInt64LE(BigInt(count), 32);
  end.writeBigUInt64LE(BigInt(directorySize), 40);
  end.writeBigUInt64LE(BigInt(directoryOffset), 48);
  // Where that record is
  end.writeUInt32LE(0x07064b50, 56);
  end.writeBigUInt64LE(BigInt(directoryOffset + directorySize), 64);
  end.writeUInt32LE(1, 72);
  // The original end record, pointing to the one above
  end.writeUInt32LE(0x06054b50, 76);
  end.writeUInt16LE(0xffff, 84);
  end.writeUInt16LE(0xffff, 86);
  end.writeUInt32LE(MAX_32, 88);
  end.writeUInt32LE(MAX_32, 92);
  return end;
}

async function* zipParts(entries: readonly ZipEntry[]): AsyncGenerator<Uint8Array<ArrayBuffer>> {
  const directory: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const header = localHeader(entry);
    yield new Uint8Array(header);

    let crc = 0;
    const handle = await fs.open(entry.filePath, 'r');
    try {
      for (let position = 0; position < entry.size; ) {
        const buffer = new Uint8Array(Math.min(FILE_STREAM_CHUNK, entry.size - position));
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, position);
        // The sizes are already promised, so a file that shrank can't be sent.
        if (bytesRead === 0) throw new Error(`File ended early: ${entry.name}`);
        const part = buffer.subarray(0, bytesRead);
        crc = crc32(part, crc);
        position += bytesRead;
        yield part;
      }
    } finally {
      await handle.close();
    }

    yield new Uint8Array(descriptor(entry, crc));
    directory.push(centralHeader(entry, crc, offset));
    offset += header.length + entry.size + DESCRIPTOR;
  }

  const central = Buffer.concat(directory);
  yield new Uint8Array(central);
  yield new Uint8Array(endOfZip(entries.length, central.length, offset));
}

/** A ZIP of these files, made while it is sent: nothing is written to disk or held in memory. */
export function zipStream(entries: readonly ZipEntry[]): ReadableStream<Uint8Array> {
  const parts = zipParts(entries);
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        const { done, value } = await parts.next();
        if (done) controller.close();
        else controller.enqueue(value);
      },
      // Runs the `finally` above, so the open file is closed when the client leaves.
      async cancel() {
        await parts.return(undefined);
      },
    },
    { highWaterMark: 0 }
  );
}
