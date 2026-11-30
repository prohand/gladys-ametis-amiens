// -----------------------------------------------------------------------------
// Minimal ZIP reader.
//
// The Ametis timetable is published as a GTFS archive (a ZIP of CSV files).
// The SDK must stay the only runtime dependency, and Node ships the DEFLATE
// decoder (zlib): this module only walks the ZIP central directory and
// inflates the entries asked for, so the 13 MB `stop_times.txt` is never
// inflated when it is not needed.
// -----------------------------------------------------------------------------

import { inflateRawSync } from 'node:zlib';

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const METHOD_STORED = 0;
const METHOD_DEFLATE = 8;

function findEndOfCentralDirectory(buffer) {
  // The record is 22 bytes, followed by a comment of at most 65535 bytes.
  const lowest = Math.max(0, buffer.length - 22 - 0xffff);
  for (let pos = buffer.length - 22; pos >= lowest; pos -= 1) {
    if (buffer.readUInt32LE(pos) === EOCD_SIGNATURE) {
      return pos;
    }
  }
  throw new Error('Not a ZIP archive');
}

/**
 * List the entries of a ZIP archive.
 * @param {Buffer} buffer the whole archive
 * @returns {Map<string, { method: number, compressedSize: number, localOffset: number }>}
 */
export function listZipEntries(buffer) {
  const eocd = findEndOfCentralDirectory(buffer);
  const count = buffer.readUInt16LE(eocd + 10);
  let pos = buffer.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let i = 0; i < count; i += 1) {
    if (buffer.readUInt32LE(pos) !== CENTRAL_SIGNATURE) {
      throw new Error('Corrupted ZIP central directory');
    }
    const method = buffer.readUInt16LE(pos + 10);
    const compressedSize = buffer.readUInt32LE(pos + 20);
    const nameLength = buffer.readUInt16LE(pos + 28);
    const extraLength = buffer.readUInt16LE(pos + 30);
    const commentLength = buffer.readUInt16LE(pos + 32);
    const localOffset = buffer.readUInt32LE(pos + 42);
    const name = buffer.toString('utf8', pos + 46, pos + 46 + nameLength);
    // GTFS files sit at the root, but some producers zip a folder: keep the
    // base name so `stops.txt` is found either way.
    entries.set(name.split('/').pop(), { method, compressedSize, localOffset });
    pos += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

/**
 * Read one entry of a ZIP archive as UTF-8 text, or `undefined` when absent.
 * @param {Buffer} buffer the whole archive
 * @param {string} name entry name (base name)
 * @param {ReturnType<typeof listZipEntries>} [entries] a listing to reuse
 */
export function readZipText(buffer, name, entries = listZipEntries(buffer)) {
  const entry = entries.get(name);
  if (!entry) return undefined;
  const pos = entry.localOffset;
  if (buffer.readUInt32LE(pos) !== LOCAL_SIGNATURE) {
    throw new Error(`Corrupted ZIP entry ${name}`);
  }
  const start = pos + 30 + buffer.readUInt16LE(pos + 26) + buffer.readUInt16LE(pos + 28);
  const data = buffer.subarray(start, start + entry.compressedSize);
  if (entry.method === METHOD_STORED) return data.toString('utf8');
  if (entry.method === METHOD_DEFLATE) return inflateRawSync(data).toString('utf8');
  throw new Error(`Unsupported ZIP compression method ${entry.method} for ${name}`);
}
