import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { extractZipBufferToDir, extractZipFromCrx } from './CrxUnpacker';

function buildMinimalZip(entries: Array<{ name: string; content: Buffer; deflate?: boolean }>): Buffer {
  const localParts: Buffer[] = [];
  const cdParts: Buffer[] = [];
  let offset = 0;

  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, 'utf-8');
    const method = e.deflate ? 8 : 0;
    const data = e.deflate ? deflateRawSync(e.content) : e.content;

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt32LE(data.byteLength, 18);
    lfh.writeUInt32LE(e.content.byteLength, 22);
    lfh.writeUInt16LE(nameBuf.byteLength, 26);

    const localChunk = Buffer.concat([lfh, nameBuf, data]);
    localParts.push(localChunk);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt32LE(data.byteLength, 20);
    cd.writeUInt32LE(e.content.byteLength, 24);
    cd.writeUInt16LE(nameBuf.byteLength, 28);
    cd.writeUInt32LE(offset, 42);

    cdParts.push(Buffer.concat([cd, nameBuf]));
    offset += localChunk.byteLength;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.byteLength, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

function wrapCrx3(zipBuf: Buffer): Buffer {
  const fakeProtoHeader = Buffer.from([0x0a, 0x04, 0x74, 0x65, 0x73, 0x74]);
  const header = Buffer.alloc(12);
  header.write('Cr24', 0, 'ascii');
  header.writeUInt32LE(3, 4);
  header.writeUInt32LE(fakeProtoHeader.byteLength, 8);
  return Buffer.concat([header, fakeProtoHeader, zipBuf]);
}

describe('CrxUnpacker', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const d of dirs.splice(0)) {
      rmSync(d, { recursive: true, force: true });
    }
  });

  it('extracts valid CRX3 packages with deflated manifest.json', () => {
    const manifest = JSON.stringify({ manifest_version: 3, name: 'Test Ext', version: '1.2.3' });
    const zip = buildMinimalZip([
      { name: 'manifest.json', content: Buffer.from(manifest, 'utf-8'), deflate: true },
      { name: 'popup/index.html', content: Buffer.from('<h1>Hi</h1>', 'utf-8'), deflate: false },
    ]);
    const crx3 = wrapCrx3(zip);

    const strippedZip = extractZipFromCrx(crx3);
    const outDir = mkdtempSync(join(tmpdir(), 'min-crx-'));
    dirs.push(outDir);

    const files = extractZipBufferToDir(strippedZip, outDir);
    expect(files.length).toBe(2);
    expect(JSON.parse(readFileSync(join(outDir, 'manifest.json'), 'utf-8')).name).toBe('Test Ext');
    expect(readFileSync(join(outDir, 'popup', 'index.html'), 'utf-8')).toBe('<h1>Hi</h1>');
  });

  it('rejects Zip Slip path traversal entries and drive letters, while allowing valid filenames containing double dots', () => {
    const maliciousZip = buildMinimalZip([
      { name: '../evil.txt', content: Buffer.from('nope', 'utf-8') },
    ]);
    const driveLetterZip = buildMinimalZip([
      { name: 'C:/Windows/evil.txt', content: Buffer.from('nope', 'utf-8') },
    ]);
    const safeDotsZip = buildMinimalZip([
      { name: 'chunks/foo..bar.js', content: Buffer.from('console.log(1);', 'utf-8') },
    ]);
    const outDir = mkdtempSync(join(tmpdir(), 'min-crx-slip-'));
    dirs.push(outDir);

    expect(() => extractZipBufferToDir(maliciousZip, outDir)).toThrow(/unsafe archive path/i);
    expect(() => extractZipBufferToDir(driveLetterZip, outDir)).toThrow(/unsafe archive path/i);

    const extracted = extractZipBufferToDir(safeDotsZip, outDir);
    expect(extracted.length).toBe(1);
    expect(readFileSync(join(outDir, 'chunks', 'foo..bar.js'), 'utf-8')).toBe('console.log(1);');
  });
});
