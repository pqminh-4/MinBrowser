/**
 * Lightweight, dependency-free QR Code generator (Byte mode, ECC Level M, Versions 1..15)
 * for generating crisp offline SVG QR codes directly in the browser UI.
 */

// GF(256) with primitive polynomial 0x11d (x^8 + x^4 + x^3 + x^2 + 1)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly: Uint8Array<ArrayBufferLike> = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEcc(data: Uint8Array, eccLen: number): Uint8Array {
  const gen = rsGeneratorPoly(eccLen);
  const res = new Uint8Array(eccLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ res[0];
    res.copyWithin(0, 1);
    res[eccLen - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < eccLen; j++) {
        res[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return res;
}

interface VersionSpec {
  version: number;
  totalDataBytes: number;
  eccPerBlock: number;
  blocksGroup1: number;
  dataPerBlock1: number;
  blocksGroup2: number;
  dataPerBlock2: number;
  alignCenters: number[];
}

// ISO/IEC 18004 Level M specs for Versions 1..15 (supports up to 412 UTF-8 bytes)
const VERSION_SPECS_M: VersionSpec[] = [
  { version: 1, totalDataBytes: 16, eccPerBlock: 10, blocksGroup1: 1, dataPerBlock1: 16, blocksGroup2: 0, dataPerBlock2: 0, alignCenters: [] },
  { version: 2, totalDataBytes: 28, eccPerBlock: 16, blocksGroup1: 1, dataPerBlock1: 28, blocksGroup2: 0, dataPerBlock2: 0, alignCenters: [6, 18] },
  { version: 3, totalDataBytes: 44, eccPerBlock: 26, blocksGroup1: 1, dataPerBlock1: 44, blocksGroup2: 0, dataPerBlock2: 0, alignCenters: [6, 22] },
  { version: 4, totalDataBytes: 64, eccPerBlock: 18, blocksGroup1: 2, dataPerBlock1: 32, blocksGroup2: 0, dataPerBlock2: 0, alignCenters: [6, 26] },
  { version: 5, totalDataBytes: 86, eccPerBlock: 24, blocksGroup1: 2, dataPerBlock1: 43, blocksGroup2: 0, dataPerBlock2: 0, alignCenters: [6, 30] },
  { version: 6, totalDataBytes: 108, eccPerBlock: 16, blocksGroup1: 4, dataPerBlock1: 27, blocksGroup2: 0, dataPerBlock2: 0, alignCenters: [6, 34] },
  { version: 7, totalDataBytes: 124, eccPerBlock: 18, blocksGroup1: 4, dataPerBlock1: 31, blocksGroup2: 0, dataPerBlock2: 0, alignCenters: [6, 22, 38] },
  { version: 8, totalDataBytes: 154, eccPerBlock: 22, blocksGroup1: 2, dataPerBlock1: 38, blocksGroup2: 2, dataPerBlock2: 39, alignCenters: [6, 24, 42] },
  { version: 9, totalDataBytes: 182, eccPerBlock: 22, blocksGroup1: 3, dataPerBlock1: 36, blocksGroup2: 2, dataPerBlock2: 37, alignCenters: [6, 26, 46] },
  { version: 10, totalDataBytes: 216, eccPerBlock: 26, blocksGroup1: 4, dataPerBlock1: 43, blocksGroup2: 1, dataPerBlock2: 44, alignCenters: [6, 28, 50] },
  { version: 11, totalDataBytes: 254, eccPerBlock: 30, blocksGroup1: 1, dataPerBlock1: 50, blocksGroup2: 4, dataPerBlock2: 51, alignCenters: [6, 30, 54] },
  { version: 12, totalDataBytes: 290, eccPerBlock: 22, blocksGroup1: 6, dataPerBlock1: 36, blocksGroup2: 2, dataPerBlock2: 37, alignCenters: [6, 32, 58] },
  { version: 13, totalDataBytes: 334, eccPerBlock: 22, blocksGroup1: 8, dataPerBlock1: 37, blocksGroup2: 1, dataPerBlock2: 38, alignCenters: [6, 34, 62] },
  { version: 14, totalDataBytes: 365, eccPerBlock: 24, blocksGroup1: 4, dataPerBlock1: 40, blocksGroup2: 5, dataPerBlock2: 41, alignCenters: [6, 26, 46, 66] },
  { version: 15, totalDataBytes: 415, eccPerBlock: 24, blocksGroup1: 5, dataPerBlock1: 41, blocksGroup2: 5, dataPerBlock2: 42, alignCenters: [6, 26, 48, 70] },
];

// Format info bits for ECC Level M (00) + mask 0..7 (pre-masked with 0x5412)
const FORMAT_BITS_M = [0x5412, 0x5125, 0x5e7c, 0x5b4b, 0x45f9, 0x40ce, 0x4f97, 0x4aa0];

// Version info bits for versions 7..15
const VERSION_BITS: Record<number, number> = {
  7: 0x07c94,
  8: 0x085bc,
  9: 0x09a99,
  10: 0x0a4d3,
  11: 0x0bbf6,
  12: 0x0c762,
  13: 0x0d847,
  14: 0x0e60d,
  15: 0x0f928,
};

function encodeBytePayload(bytes: Uint8Array, spec: VersionSpec): Uint8Array {
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };

  // Mode indicator: Byte mode = 0100
  pushBits(0b0100, 4);
  // Character count indicator: 8 bits for v1..9, 16 bits for v10..26
  pushBits(bytes.length, spec.version <= 9 ? 8 : 16);
  for (const b of bytes) pushBits(b, 8);

  const totalBits = spec.totalDataBytes * 8;
  // Terminator (up to 4 zeros)
  pushBits(0, Math.min(4, totalBits - bits.length));
  // Byte-align
  while (bits.length % 8 !== 0) bits.push(0);

  const dataBytes = new Uint8Array(spec.totalDataBytes);
  let idx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
    dataBytes[idx++] = v;
  }

  let padToggle = true;
  while (idx < spec.totalDataBytes) {
    dataBytes[idx++] = padToggle ? 0xec : 0x11;
    padToggle = !padToggle;
  }

  // Split into RS blocks and interleave
  const dataBlocks: Uint8Array[] = [];
  const eccBlocks: Uint8Array[] = [];
  let offset = 0;
  for (let b = 0; b < spec.blocksGroup1; b++) {
    const slice = dataBytes.subarray(offset, offset + spec.dataPerBlock1);
    offset += spec.dataPerBlock1;
    dataBlocks.push(slice);
    eccBlocks.push(rsComputeEcc(slice, spec.eccPerBlock));
  }
  for (let b = 0; b < spec.blocksGroup2; b++) {
    const slice = dataBytes.subarray(offset, offset + spec.dataPerBlock2);
    offset += spec.dataPerBlock2;
    dataBlocks.push(slice);
    eccBlocks.push(rsComputeEcc(slice, spec.eccPerBlock));
  }

  const maxDataLen = Math.max(spec.dataPerBlock1, spec.dataPerBlock2);
  const interleaved: number[] = [];
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of dataBlocks) {
      if (i < blk.length) interleaved.push(blk[i]);
    }
  }
  for (let i = 0; i < spec.eccPerBlock; i++) {
    for (const blk of eccBlocks) {
      interleaved.push(blk[i]);
    }
  }
  return new Uint8Array(interleaved);
}

function buildMatrix(codewords: Uint8Array, spec: VersionSpec): { size: number; modules: Uint8Array } {
  const size = spec.version * 4 + 17;
  const modules = new Uint8Array(size * size); // 0 = white, 1 = black
  const isFunction = new Uint8Array(size * size);

  const setFn = (x: number, y: number, dark: boolean) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const p = y * size + x;
    modules[p] = dark ? 1 : 0;
    isFunction[p] = 1;
  };

  const drawFinder = (cx: number, cy: number) => {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        setFn(x, y, dist !== 2 && dist !== 4);
      }
    }
  };

  drawFinder(3, 3);
  drawFinder(size - 4, 3);
  drawFinder(3, size - 4);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFn(i, 6, i % 2 === 0);
    setFn(6, i, i % 2 === 0);
  }

  // Alignment patterns
  const centers = spec.alignCenters;
  for (let i = 0; i < centers.length; i++) {
    for (let j = 0; j < centers.length; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === centers.length - 1) || (i === centers.length - 1 && j === 0)) {
        continue;
      }
      const cx = centers[i];
      const cy = centers[j];
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const dist = Math.max(Math.abs(dx), Math.abs(dy));
          setFn(cx + dx, cy + dy, dist !== 1);
        }
      }
    }
  }

  // Reserve format info areas + dark module
  for (let i = 0; i < 9; i++) {
    setFn(8, i, false);
    setFn(i, 8, false);
  }
  for (let i = 0; i < 8; i++) {
    setFn(size - 1 - i, 8, false);
    setFn(8, size - 1 - i, false);
  }
  setFn(8, size - 8, true);

  // Version info (v >= 7)
  if (spec.version >= 7) {
    const vBits = VERSION_BITS[spec.version] ?? 0;
    for (let i = 0; i < 18; i++) {
      const dark = ((vBits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFn(a, b, dark);
      setFn(b, a, dark);
    }
  }

  // Place data bits in zig-zag columns
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        const pos = y * size + x;
        if (!isFunction[pos]) {
          let dark = false;
          if (bitIdx < totalBits) {
            dark = ((codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) === 1;
            bitIdx++;
          }
          // Apply mask 0: (x + y) % 2 === 0
          if ((x + y) % 2 === 0) dark = !dark;
          modules[pos] = dark ? 1 : 0;
        }
      }
    }
  }

  // Write format info for Level M + mask 0
  const fmt = FORMAT_BITS_M[0];
  for (let i = 0; i <= 5; i++) setFn(8, i, ((fmt >>> i) & 1) === 1);
  setFn(8, 7, ((fmt >>> 6) & 1) === 1);
  setFn(8, 8, ((fmt >>> 7) & 1) === 1);
  setFn(7, 8, ((fmt >>> 8) & 1) === 1);
  for (let i = 9; i < 15; i++) setFn(14 - i, 8, ((fmt >>> i) & 1) === 1);

  for (let i = 0; i < 8; i++) setFn(size - 1 - i, 8, ((fmt >>> i) & 1) === 1);
  for (let i = 8; i < 15; i++) setFn(8, size - 15 + i, ((fmt >>> i) & 1) === 1);
  setFn(8, size - 8, true);

  return { size, modules };
}

export interface QrCodeResult {
  size: number;
  version: number;
  svg: string;
  truncated: boolean;
}

export function generateQrCodeSvg(text: string, fgColor = '#11161C', bgColor = '#FFFFFF'): QrCodeResult {
  const encoder = new TextEncoder();
  let bytes = encoder.encode(text);
  let truncated = false;

  // Max capacity of Version 15 Level M is 412 bytes (415 - 3 header bytes)
  if (bytes.length > 410) {
    bytes = bytes.subarray(0, 410);
    truncated = true;
  }

  const spec =
    VERSION_SPECS_M.find((s) => {
      const headerBytes = s.version <= 9 ? 2 : 3;
      return bytes.length + headerBytes <= s.totalDataBytes;
    }) ?? VERSION_SPECS_M[VERSION_SPECS_M.length - 1];

  const codewords = encodeBytePayload(bytes, spec);
  const { size, modules } = buildMatrix(codewords, spec);

  const quiet = 4;
  const viewSize = size + quiet * 2;
  const rects: string[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (modules[y * size + x]) {
        rects.push(`M${x + quiet},${y + quiet}h1v1h-1z`);
      }
    }
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewSize} ${viewSize}" shape-rendering="crispEdges"><rect width="${viewSize}" height="${viewSize}" fill="${bgColor}"/><path d="${rects.join('')}" fill="${fgColor}"/></svg>`;

  return { size, version: spec.version, svg, truncated };
}
