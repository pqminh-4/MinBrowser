import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize, resolve } from 'node:path';
import { inflateRawSync } from 'node:zlib';

const CRX_MAGIC = 'Cr24';
const ZIP_EOCD_SIG = 0x06054b50;
const ZIP_CD_SIG = 0x02014b50;
const ZIP_LFH_SIG = 0x04034b50;

/**
 * Strips CRX2 or CRX3 header bytes and returns the raw embedded ZIP buffer.
 * Also accepts plain `.zip` buffers directly for convenience.
 */
export function extractZipFromCrx(buf: Buffer): Buffer {
  if (buf.byteLength < 16) {
    throw new Error('Invalid CRX/ZIP file: too small');
  }

  // Already a raw ZIP (PK\x03\x04)
  if (buf.readUInt32LE(0) === ZIP_LFH_SIG) {
    return buf;
  }

  const magic = buf.subarray(0, 4).toString('ascii');
  if (magic !== CRX_MAGIC) {
    throw new Error(`Unsupported extension package magic: ${magic}`);
  }

  const version = buf.readUInt32LE(4);
  if (version === 3) {
    const headerSize = buf.readUInt32LE(8);
    const zipOffset = 12 + headerSize;
    if (zipOffset >= buf.byteLength) {
      throw new Error('Corrupt CRX3 header length');
    }
    return buf.subarray(zipOffset);
  }

  if (version === 2) {
    const pubKeyLen = buf.readUInt32LE(8);
    const sigLen = buf.readUInt32LE(12);
    const zipOffset = 16 + pubKeyLen + sigLen;
    if (zipOffset >= buf.byteLength) {
      throw new Error('Corrupt CRX2 header length');
    }
    return buf.subarray(zipOffset);
  }

  throw new Error(`Unsupported CRX version: ${version}`);
}

/**
 * Minimal, zero-dependency, path-traversal-safe ZIP extractor supporting
 * Stored (method 0) and Deflate (method 8) entries used by Chrome CRX packages.
 */
export function extractZipBufferToDir(zipBuf: Buffer, targetDir: string): string[] {
  // Locate End of Central Directory (search backward within last 65KB)
  const minOffset = Math.max(0, zipBuf.byteLength - 65557);
  let eocdOffset = -1;
  for (let i = zipBuf.byteLength - 22; i >= minOffset; i--) {
    if (zipBuf.readUInt32LE(i) === ZIP_EOCD_SIG) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid ZIP archive: End of Central Directory not found');
  }

  const totalEntries = zipBuf.readUInt16LE(eocdOffset + 10);
  const cdOffset = zipBuf.readUInt32LE(eocdOffset + 16);

  const rootAbs = resolve(targetDir);
  mkdirSync(rootAbs, { recursive: true });

  const extractedFiles: string[] = [];
  let cursor = cdOffset;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (cursor + 46 > zipBuf.byteLength || zipBuf.readUInt32LE(cursor) !== ZIP_CD_SIG) {
      throw new Error('Invalid ZIP Central Directory entry');
    }

    const compressionMethod = zipBuf.readUInt16LE(cursor + 10);
    const compressedSize = zipBuf.readUInt32LE(cursor + 20);
    const nameLen = zipBuf.readUInt16LE(cursor + 28);
    const extraLen = zipBuf.readUInt16LE(cursor + 30);
    const commentLen = zipBuf.readUInt16LE(cursor + 32);
    const localHeaderOffset = zipBuf.readUInt32LE(cursor + 42);

    const rawName = zipBuf.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf-8');
    cursor += 46 + nameLen + extraLen + commentLen;

    // Sanitize against Zip Slip / path traversal
    const safeRel = normalize(rawName).replace(/^([/\\])+/, '');
    if (!safeRel || safeRel.includes('..')) {
      throw new Error(`Rejected unsafe archive path: ${rawName}`);
    }

    const destPath = resolve(join(rootAbs, safeRel));
    if (!destPath.startsWith(rootAbs)) {
      throw new Error(`Rejected archive path escaping destination: ${rawName}`);
    }

    if (rawName.endsWith('/') || rawName.endsWith('\\')) {
      mkdirSync(destPath, { recursive: true });
      continue;
    }

    if (localHeaderOffset + 30 > zipBuf.byteLength || zipBuf.readUInt32LE(localHeaderOffset) !== ZIP_LFH_SIG) {
      throw new Error(`Invalid local file header for ${rawName}`);
    }

    const lfhNameLen = zipBuf.readUInt16LE(localHeaderOffset + 26);
    const lfhExtraLen = zipBuf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
    const rawData = zipBuf.subarray(dataStart, dataStart + compressedSize);

    let fileData: Buffer;
    if (compressionMethod === 0) {
      fileData = rawData;
    } else if (compressionMethod === 8) {
      fileData = inflateRawSync(rawData);
    } else {
      throw new Error(`Unsupported ZIP compression method ${compressionMethod} in ${rawName}`);
    }

    mkdirSync(dirname(destPath), { recursive: true });
    writeFileSync(destPath, fileData);
    extractedFiles.push(safeRel);
  }

  return extractedFiles;
}

export function unpackCrxFile(crxPath: string, targetDir: string): string[] {
  const raw = readFileSync(crxPath);
  const zipBuf = extractZipFromCrx(raw);
  return extractZipBufferToDir(zipBuf, targetDir);
}
