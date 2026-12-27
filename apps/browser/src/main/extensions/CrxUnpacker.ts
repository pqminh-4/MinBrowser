import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { inflateRawSync } from 'node:zlib';

const CRX_MAGIC = 'Cr24';
const ZIP_EOCD_SIG = 0x06054b50;
const ZIP_CD_SIG = 0x02014b50;
const ZIP_LFH_SIG = 0x04034b50;

export const MAX_CRX_ENTRIES = 5_000;
export const MAX_CRX_SINGLE_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_CRX_TOTAL_BYTES = 150 * 1024 * 1024;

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

function sanitizeZipEntryPath(rawName: string): { safeRel: string; isDir: boolean } {
  if (!rawName || rawName.includes('\0')) {
    throw new Error(`Rejected unsafe archive path: ${rawName}`);
  }
  const isDir = rawName.endsWith('/') || rawName.endsWith('\\');
  const trimmed = rawName.replace(/^([/\\])+/, '').replace(/([/\\])+$/, '');
  if (!trimmed) {
    return { safeRel: '', isDir: true };
  }
  if (isAbsolute(rawName) || /^[a-zA-Z]:/.test(trimmed)) {
    throw new Error(`Rejected unsafe archive path: ${rawName}`);
  }

  const segments = trimmed.split(/[/\\]+/);
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..' || /^[a-zA-Z]:/.test(seg)) {
      throw new Error(`Rejected unsafe archive path: ${rawName}`);
    }
  }

  return { safeRel: segments.join(sep), isDir };
}

/**
 * Minimal, zero-dependency, path-traversal-safe and zip-bomb-safe ZIP extractor
 * supporting Stored (method 0) and Deflate (method 8) entries used by Chrome CRX packages.
 */
export function extractZipBufferToDir(
  zipBuf: Buffer,
  targetDir: string,
  limits?: { maxSingleFileBytes?: number; maxTotalBytes?: number; maxEntries?: number },
): string[] {
  const maxSingleFile = limits?.maxSingleFileBytes ?? MAX_CRX_SINGLE_FILE_BYTES;
  const maxTotal = limits?.maxTotalBytes ?? MAX_CRX_TOTAL_BYTES;
  const maxEntries = limits?.maxEntries ?? MAX_CRX_ENTRIES;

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
  if (totalEntries > maxEntries) {
    throw new Error(`Archive exceeds maximum entry limit (${maxEntries})`);
  }
  const cdOffset = zipBuf.readUInt32LE(eocdOffset + 16);

  const rootAbs = resolve(targetDir);
  mkdirSync(rootAbs, { recursive: true });

  const extractedFiles: string[] = [];
  let cursor = cdOffset;
  let totalUnpackedBytes = 0;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (cursor + 46 > zipBuf.byteLength || zipBuf.readUInt32LE(cursor) !== ZIP_CD_SIG) {
      throw new Error('Invalid ZIP Central Directory entry');
    }

    const compressionMethod = zipBuf.readUInt16LE(cursor + 10);
    const compressedSize = zipBuf.readUInt32LE(cursor + 20);
    const uncompressedSize = zipBuf.readUInt32LE(cursor + 24);
    const nameLen = zipBuf.readUInt16LE(cursor + 28);
    const extraLen = zipBuf.readUInt16LE(cursor + 30);
    const commentLen = zipBuf.readUInt16LE(cursor + 32);
    const localHeaderOffset = zipBuf.readUInt32LE(cursor + 42);

    if (cursor + 46 + nameLen > zipBuf.byteLength) {
      throw new Error('Truncated ZIP Central Directory entry');
    }

    const rawName = zipBuf.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf-8');
    cursor += 46 + nameLen + extraLen + commentLen;

    const { safeRel, isDir } = sanitizeZipEntryPath(rawName);
    if (!safeRel) continue;

    const destPath = resolve(join(rootAbs, safeRel));
    if (!destPath.startsWith(rootAbs + sep)) {
      throw new Error(`Rejected archive path escaping destination: ${rawName}`);
    }

    if (isDir) {
      mkdirSync(destPath, { recursive: true });
      continue;
    }

    if (uncompressedSize > maxSingleFile) {
      throw new Error(`Archive entry exceeds size limit: ${rawName}`);
    }

    if (localHeaderOffset + 30 > zipBuf.byteLength || zipBuf.readUInt32LE(localHeaderOffset) !== ZIP_LFH_SIG) {
      throw new Error(`Invalid local file header for ${rawName}`);
    }

    const lfhNameLen = zipBuf.readUInt16LE(localHeaderOffset + 26);
    const lfhExtraLen = zipBuf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataStart < 0 || dataEnd > zipBuf.byteLength) {
      throw new Error(`Corrupt ZIP entry bounds for ${rawName}`);
    }

    const rawData = zipBuf.subarray(dataStart, dataEnd);

    let fileData: Buffer;
    if (compressionMethod === 0) {
      if (rawData.byteLength > maxSingleFile) {
        throw new Error(`Archive entry exceeds size limit: ${rawName}`);
      }
      fileData = rawData;
    } else if (compressionMethod === 8) {
      try {
        fileData = inflateRawSync(rawData, { maxOutputLength: maxSingleFile });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/maxOutputLength|length|buffer/i.test(msg)) {
          throw new Error(`Archive entry exceeds decompressed size limit: ${rawName}`);
        }
        throw err;
      }
    } else {
      throw new Error(`Unsupported ZIP compression method ${compressionMethod} in ${rawName}`);
    }

    totalUnpackedBytes += fileData.byteLength;
    if (totalUnpackedBytes > maxTotal) {
      throw new Error(`Archive exceeds total decompressed size limit (${maxTotal} bytes)`);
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
