/**
 * Small, dependency-free QR code generator (byte mode, error correction level M, versions 1-10 -
 * room for about 214 characters). Used to print the verification QR on report cards.
 * qrMatrix() returns the modules; qrToDataUrl() draws them to a PNG (a picture, so it prints and
 * exports to PDF exactly like any other image on the card).
 */

// ---- tables for error-correction level M, versions 1..10 -------------------------------------------
// [ecCodewordsPerBlock, blocksInGroup1, dataCodewordsPerBlockG1, blocksInGroup2, dataCodewordsPerBlockG2]
const M_TABLE: Record<number, [number, number, number, number, number]> = {
  1: [10, 1, 16, 0, 0],
  2: [16, 1, 28, 0, 0],
  3: [26, 1, 44, 0, 0],
  4: [18, 2, 32, 0, 0],
  5: [24, 2, 43, 0, 0],
  6: [16, 4, 27, 0, 0],
  7: [18, 4, 31, 0, 0],
  8: [22, 2, 38, 2, 39],
  9: [22, 3, 36, 2, 37],
  10: [26, 4, 43, 1, 44],
};
const ALIGN: Record<number, number[]> = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
};
const REMAINDER_BITS: Record<number, number> = { 1: 0, 2: 7, 3: 7, 4: 7, 5: 7, 6: 7, 7: 0, 8: 0, 9: 0, 10: 0 };

function dataCapacity(version: number): number {
  const t = M_TABLE[version];
  return t[1] * t[2] + t[3] * t[4];
}

// ---- Reed-Solomon over GF(256) ----------------------------------------------------------------
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
})();

function gfMul(a: number, b: number): number {
  return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]];
}

function rsGenerator(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], EXP[i]);
    }
    poly = next;
  }
  return poly; // highest degree first, leading coefficient 1
}

function rsRemainder(data: number[], ecLen: number): number[] {
  const gen = rsGenerator(ecLen);
  const rem = new Array(ecLen).fill(0);
  for (const d of data) {
    const factor = d ^ rem[0];
    rem.shift();
    rem.push(0);
    for (let i = 0; i < ecLen; i++) rem[i] ^= gfMul(gen[i + 1], factor);
  }
  return rem;
}

// ---- building the code ------------------------------------------------------------------------
function utf8Bytes(text: string): number[] {
  return Array.from(new TextEncoder().encode(text));
}

function buildCodewords(bytes: number[], version: number): number[] {
  const cap = dataCapacity(version);
  const bits: number[] = [];
  const put = (value: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  put(0b0100, 4); // byte mode
  put(bytes.length, version >= 10 ? 16 : 8);
  for (const b of bytes) put(b, 8);
  put(0, Math.min(4, cap * 8 - bits.length)); // terminator
  while (bits.length % 8 !== 0) bits.push(0);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
    data.push(v);
  }
  for (let pad = 0xec; data.length < cap; pad = pad === 0xec ? 0x11 : 0xec) data.push(pad);

  const [ecLen, b1, d1, b2, d2] = M_TABLE[version];
  const blocks: number[][] = [];
  const ecs: number[][] = [];
  let pos = 0;
  for (let i = 0; i < b1 + b2; i++) {
    const len = i < b1 ? d1 : d2;
    const block = data.slice(pos, pos + len);
    pos += len;
    blocks.push(block);
    ecs.push(rsRemainder(block, ecLen));
  }
  const out: number[] = [];
  const maxData = Math.max(d1, d2 || 0);
  for (let i = 0; i < maxData; i++) for (const block of blocks) if (i < block.length) out.push(block[i]);
  for (let i = 0; i < ecLen; i++) for (const ec of ecs) out.push(ec[i]);
  return out;
}

class Grid {
  size: number;
  mod: boolean[][];
  fn: boolean[][];
  constructor(size: number) {
    this.size = size;
    this.mod = Array.from({ length: size }, () => new Array(size).fill(false));
    this.fn = Array.from({ length: size }, () => new Array(size).fill(false));
  }
  setFn(x: number, y: number, dark: boolean) {
    this.mod[y][x] = dark;
    this.fn[y][x] = true;
  }
}

function bit(value: number, i: number): boolean {
  return ((value >>> i) & 1) !== 0;
}

function drawFunctionPatterns(g: Grid, version: number) {
  const size = g.size;
  for (let i = 0; i < size; i++) {
    g.setFn(6, i, i % 2 === 0);
    g.setFn(i, 6, i % 2 === 0);
  }
  const finder = (cx: number, cy: number) => {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        const x = cx + dx;
        const y = cy + dy;
        if (x >= 0 && x < size && y >= 0 && y < size) g.setFn(x, y, dist !== 2 && dist !== 4);
      }
    }
  };
  finder(3, 3);
  finder(size - 4, 3);
  finder(3, size - 4);
  const pos = ALIGN[version];
  const last = pos.length - 1;
  for (let i = 0; i < pos.length; i++) {
    for (let j = 0; j < pos.length; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) continue;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) g.setFn(pos[i] + dx, pos[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  }
  drawFormat(g, 0); // reserve the format area (real mask written later)
  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      g.setFn(a, b, bit(bits, i));
      g.setFn(b, a, bit(bits, i));
    }
  }
}

function drawFormat(g: Grid, mask: number) {
  const size = g.size;
  const data = (0 << 3) | mask; // error correction level M = 00
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const bits = ((data << 10) | rem) ^ 0x5412;
  for (let i = 0; i <= 5; i++) g.setFn(8, i, bit(bits, i));
  g.setFn(8, 7, bit(bits, 6));
  g.setFn(8, 8, bit(bits, 7));
  g.setFn(7, 8, bit(bits, 8));
  for (let i = 9; i < 15; i++) g.setFn(14 - i, 8, bit(bits, i));
  for (let i = 0; i < 8; i++) g.setFn(size - 1 - i, 8, bit(bits, i));
  for (let i = 8; i < 15; i++) g.setFn(8, size - 15 + i, bit(bits, i));
  g.setFn(8, size - 8, true); // always-dark module
}

function placeData(g: Grid, codewords: number[], version: number) {
  const size = g.size;
  const totalBits = codewords.length * 8 + REMAINDER_BITS[version];
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (!g.fn[y][x] && i < totalBits) {
          g.mod[y][x] = i < codewords.length * 8 ? bit(codewords[i >>> 3], 7 - (i & 7)) : false;
          i++;
        }
      }
    }
  }
}

function maskBit(mask: number, x: number, y: number): boolean {
  switch (mask) {
    case 0: return (x + y) % 2 === 0;
    case 1: return y % 2 === 0;
    case 2: return x % 3 === 0;
    case 3: return (x + y) % 3 === 0;
    case 4: return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
    case 5: return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6: return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
    default: return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
  }
}

function applyMask(g: Grid, mask: number) {
  for (let y = 0; y < g.size; y++) for (let x = 0; x < g.size; x++) if (!g.fn[y][x] && maskBit(mask, x, y)) g.mod[y][x] = !g.mod[y][x];
}

function penalty(mod: boolean[][]): number {
  const n = mod.length;
  let score = 0;
  const lines: boolean[][] = [];
  for (let y = 0; y < n; y++) lines.push(mod[y]);
  for (let x = 0; x < n; x++) lines.push(mod.map((row) => row[x]));
  for (const line of lines) {
    let run = 1;
    for (let i = 1; i <= n; i++) {
      if (i < n && line[i] === line[i - 1]) run++;
      else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    // finder-like 1:1:3:1:1 with light margins
    for (let i = 0; i + 10 < n + 0; i++) {
      const w = (a: number) => !line[i + a];
      const d = (a: number) => line[i + a];
      if (d(0) === false && d(1) === false && d(2) === false && d(3) === false && d(4) && !d(5) && d(6) && d(7) && d(8) && !d(9) && d(10)) score += 40;
      if (d(0) && !d(1) && d(2) && d(3) && d(4) && !d(5) && d(6) && !d(7) && !d(8) && !d(9) && !d(10)) score += 40;
      void w;
    }
  }
  for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) {
    const c = mod[y][x];
    if (c === mod[y][x + 1] && c === mod[y + 1][x] && c === mod[y + 1][x + 1]) score += 3;
  }
  let dark = 0;
  for (const row of mod) for (const c of row) if (c) dark++;
  const pct = (dark * 100) / (n * n);
  score += 10 * Math.floor(Math.abs(pct - 50) / 5);
  return score;
}

/** The QR modules (true = dark), without the quiet border. */
export function qrMatrix(text: string): boolean[][] {
  const bytes = utf8Bytes(text);
  let version = 0;
  for (let v = 1; v <= 10; v++) {
    const countBits = v >= 10 ? 16 : 8;
    if (4 + countBits + bytes.length * 8 <= dataCapacity(v) * 8) {
      version = v;
      break;
    }
  }
  if (!version) throw new Error("That text is too long for the QR code.");
  const codewords = buildCodewords(bytes, version);
  const size = 17 + version * 4;
  let best: boolean[][] | null = null;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const g = new Grid(size);
    drawFunctionPatterns(g, version);
    placeData(g, codewords, version);
    applyMask(g, mask);
    drawFormat(g, mask);
    const s = penalty(g.mod);
    if (s < bestScore) {
      bestScore = s;
      best = g.mod.map((r) => r.slice());
    }
  }
  return best as boolean[][];
}

/** Draws the QR to a PNG data URL (with a 4-module quiet border, as the QR standard requires). */
export function qrToDataUrl(text: string, pixelsPerModule = 6): string {
  const m = qrMatrix(text);
  const border = 4;
  const size = m.length + border * 2;
  const canvas = document.createElement("canvas");
  canvas.width = size * pixelsPerModule;
  canvas.height = size * pixelsPerModule;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas not supported.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#000000";
  for (let y = 0; y < m.length; y++) for (let x = 0; x < m.length; x++) if (m[y][x]) ctx.fillRect((x + border) * pixelsPerModule, (y + border) * pixelsPerModule, pixelsPerModule, pixelsPerModule);
  return canvas.toDataURL("image/png");
}
