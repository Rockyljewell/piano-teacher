import assert from 'node:assert/strict';
import { crc32 } from 'node:zlib';

// Read the archive from its central directory, checking both sets of headers
// and using Node's independent CRC-32 implementation on the stored bytes.
export function unzip(zip) {
  const end = zip.length - 22;
  assert.equal(zip.readUInt32LE(end), 0x06054b50);
  const count = zip.readUInt16LE(end + 10);
  let pos = zip.readUInt32LE(end + 16);
  assert.equal(pos + zip.readUInt32LE(end + 12), end);
  const entries = new Map();
  for (let i = 0; i < count; i++) {
    assert.equal(zip.readUInt32LE(pos), 0x02014b50);
    assert.equal(zip.readUInt16LE(pos + 8), 0x800);
    assert.equal(zip.readUInt16LE(pos + 10), 0);
    const length = zip.readUInt16LE(pos + 28);
    const name = zip.toString('utf8', pos + 46, pos + 46 + length);
    const offset = zip.readUInt32LE(pos + 42);
    assert.equal(zip.readUInt32LE(offset), 0x04034b50);
    assert.deepEqual(zip.subarray(offset + 4, offset + 30), zip.subarray(pos + 6, pos + 32));
    const start = offset + 30 + length;
    assert.equal(zip.toString('utf8', offset + 30, start), name);
    const data = zip.subarray(start, start + zip.readUInt32LE(pos + 24));
    assert.equal(data.length, zip.readUInt32LE(pos + 20));
    assert.equal(crc32(data), zip.readUInt32LE(pos + 16));
    entries.set(name, data);
    pos += 46 + length;
  }
  assert.equal(pos, end);
  assert.equal(entries.size, count);
  return entries;
}
