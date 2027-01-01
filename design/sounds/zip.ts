/** Writes a small .zip (a handful of files, no folders) with nothing but Node's own zlib. */
import { crc32, deflateRawSync } from "node:zlib";

// Every file gets the same date (December 9, 2026), so the same files always make the same zip.
const DATE = ((2026 - 1980) << 9) | (12 << 5) | 9;

export function zip(files: { name: string; data: Buffer }[]): Buffer {
  const body: Buffer[] = [];
  const directory: Buffer[] = [];
  let at = 0;
  for (const { name, data } of files) {
    const packed = deflateRawSync(data);
    const label = Buffer.from(name);
    // The fields the file's own header and its entry in the directory share.
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0); // needs zip 2.0
    common.writeUInt16LE(8, 4); // deflate
    common.writeUInt16LE(DATE, 8);
    common.writeUInt32LE(crc32(data), 10);
    common.writeUInt32LE(packed.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(label.length, 22);

    const offset = Buffer.alloc(14);
    offset.writeUInt32LE(at, 10);
    directory.push(Buffer.from("PK\x01\x02\x14\x00", "latin1"), common, offset, label);

    const header = Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), common, label]);
    body.push(header, packed);
    at += header.length + packed.length;
  }
  const list = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", 0, "latin1");
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(list.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...body, list, end]);
}
