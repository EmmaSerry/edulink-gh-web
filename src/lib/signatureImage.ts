/**
 * Turns a photo / scan of a signature into a neat report-card signature.
 *
 * It copes with real-life photos: grey or bluish paper, uneven light, shadows, tightly cropped pictures,
 * blue or black pen. Steps:
 *   1. Work out how bright the PAPER is around each spot of the picture (so shadows and a tinted
 *      background are measured against their own local paper, not against pure white).
 *   2. How much DARKER than its local paper is each pixel? That is the ink.
 *   3. An automatic threshold (Otsu) splits ink from paper; the edge is softened so strokes look smooth.
 *   4. Tiny specks of dust/noise are deleted.
 *   5. The ink is repainted in one clean dark colour (blue pens stay blue-black), the paper becomes fully
 *      transparent, the picture is trimmed to the signature and scaled to a small rectangle (max 360 x 120).
 * Returns a transparent PNG data URL.
 */
/** Every signature is stored in this clean "pen blue" ink. */
export const SIGNATURE_BLUE: [number, number, number] = [14, 50, 200];
const MAX_W = 360;
const MAX_H = 120;
const WORK = 1000;

export interface ExtractResult {
  /** 0..1 ink strength per pixel (0 = paper). */
  alpha: Float32Array;
  /** One clean ink colour. */
  ink: [number, number, number];
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function smoothstep(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}

/** Local paper brightness for every pixel (bilinear from a coarse grid of "bright" values). */
function paperBrightness(gray: Float32Array, w: number, h: number): Float32Array {
  const cell = Math.max(8, Math.round(Math.max(w, h) / 50));
  const gw = Math.ceil(w / cell);
  const gh = Math.ceil(h / cell);
  const grid = new Float32Array(gw * gh);
  const buf: number[] = [];
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      buf.length = 0;
      const x1 = Math.min(w, (gx + 1) * cell);
      const y1 = Math.min(h, (gy + 1) * cell);
      for (let y = gy * cell; y < y1; y++) for (let x = gx * cell; x < x1; x++) buf.push(gray[y * w + x]);
      buf.sort((a, b) => a - b);
      grid[gy * gw + gx] = buf[Math.floor(buf.length * 0.85)] ?? 255; // bright end = paper, ignores ink
    }
  }
  // Cells swamped by thick ink would read too dark: lift each cell to the brightest of its neighbours
  // (within 2 cells) minus a small allowance, then smooth.
  const lifted = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      let best = 0;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const x = gx + dx;
          const y = gy + dy;
          if (x < 0 || y < 0 || x >= gw || y >= gh) continue;
          best = Math.max(best, grid[y * gw + x]);
        }
      }
      // keep local variation (shadow gradients) but never darker than 12% below the neighbourhood's paper
      lifted[gy * gw + gx] = Math.max(grid[gy * gw + gx], best * 0.88);
    }
  }
  const smooth = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      let sum = 0;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const x = gx + dx;
          const y = gy + dy;
          if (x < 0 || y < 0 || x >= gw || y >= gh) continue;
          sum += lifted[y * gw + x];
          n++;
        }
      }
      smooth[gy * gw + gx] = sum / n;
    }
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const fy = Math.max(0, Math.min(gh - 1, (y + 0.5) / cell - 0.5));
    const y0 = Math.floor(fy);
    const y1 = Math.min(gh - 1, y0 + 1);
    const ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.max(0, Math.min(gw - 1, (x + 0.5) / cell - 0.5));
      const x0 = Math.floor(fx);
      const x1 = Math.min(gw - 1, x0 + 1);
      const tx = fx - x0;
      const a = smooth[y0 * gw + x0] * (1 - tx) + smooth[y0 * gw + x1] * tx;
      const b = smooth[y1 * gw + x0] * (1 - tx) + smooth[y1 * gw + x1] * tx;
      out[y * w + x] = a * (1 - ty) + b * ty;
    }
  }
  return out;
}

function otsu(values: Float32Array, bins = 128): number {
  const hist = new Float64Array(bins);
  for (let i = 0; i < values.length; i++) hist[Math.min(bins - 1, Math.floor(values[i] * bins))]++;
  const total = values.length;
  let sumAll = 0;
  for (let i = 0; i < bins; i++) sumAll += i * hist[i];
  let wB = 0;
  let sumB = 0;
  let best = 0;
  let bestT = 0;
  for (let t = 0; t < bins; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sumAll - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) {
      best = between;
      bestT = t;
    }
  }
  return (bestT + 1) / bins;
}

/** Pure pixel work (no canvas) so it can be tested. rgba = RGBA bytes, already on white. */
export function extractSignature(rgba: Uint8ClampedArray, w: number, h: number): ExtractResult {
  const n = w * h;
  const gray = new Float32Array(n);
  for (let i = 0; i < n; i++) gray[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];

  const paper = paperBrightness(gray, w, h);
  const dark = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = Math.max(paper[i], 40);
    dark[i] = Math.max(0, Math.min(1, 1 - gray[i] / p));
  }

  // Automatic threshold between paper noise and ink, kept within sensible limits.
  const t = Math.max(0.12, Math.min(0.4, otsu(dark)));
  const lo = t * 0.6;
  const hi = Math.max(lo + 0.08, t * 1.5);
  const alpha = new Float32Array(n);
  for (let i = 0; i < n; i++) alpha[i] = smoothstep((dark[i] - lo) / (hi - lo));

  // Too much "ink"? Then the paper was not found (very dark or patterned photo).
  let inkCount = 0;
  for (let i = 0; i < n; i++) if (alpha[i] > 0.5) inkCount++;
  if (inkCount === 0 || inkCount / n > 0.45) {
    throw new Error(
      "Could not separate the signature from the paper. Take the photo in good light, with the signature in dark ink on plain paper, and crop close to it."
    );
  }

  // Delete specks (dust / noise): any separate blob far smaller than the signature itself.
  const label = new Int32Array(n);
  const stack: number[] = [];
  const blobs: number[][] = [];
  for (let s = 0; s < n; s++) {
    if (alpha[s] <= 0.35 || label[s] !== 0) continue;
    const members: number[] = [];
    const id = blobs.length + 1;
    stack.push(s);
    label[s] = id;
    while (stack.length) {
      const p = stack.pop() as number;
      members.push(p);
      const x = p % w;
      const y = (p - x) / w;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const q = ny * w + nx;
          if (alpha[q] > 0.35 && label[q] === 0) {
            label[q] = id;
            stack.push(q);
          }
        }
      }
    }
    blobs.push(members);
  }
  const largest = blobs.reduce((m, b) => Math.max(m, b.length), 0);
  const minArea = Math.max(12, Math.round(largest * 0.004), Math.round(n * 0.00004));
  for (const members of blobs) if (members.length < minArea) for (const m of members) alpha[m] = 0;
  // soft leftovers around deleted specks
  for (let i = 0; i < n; i++) if (alpha[i] < 0.04) alpha[i] = 0;

  // One clean ink colour: average of the solid ink pixels, made dark.
  let r = 0;
  let g = 0;
  let b = 0;
  let c = 0;
  for (let i = 0; i < n; i++) {
    if (alpha[i] > 0.85) {
      r += rgba[i * 4];
      g += rgba[i * 4 + 1];
      b += rgba[i * 4 + 2];
      c++;
    }
  }
  if (c === 0) throw new Error("No signature could be found in that picture. Use dark ink on plain paper.");
  r /= c;
  g /= c;
  b /= c;
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  const k = lum > 70 ? 70 / lum : 1; // darken light pens, keep the hue
  const ink: [number, number, number] = [
    Math.round(Math.min(255, r * k * 0.9)),
    Math.round(Math.min(255, g * k * 0.9)),
    Math.round(Math.min(255, b * k * 0.9 + 6)),
  ];

  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (alpha[y * w + x] > 0.5) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) throw new Error("No signature could be found in that picture. Use dark ink on plain paper.");
  return { alpha, ink, minX, minY, maxX, maxY };
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read the selected file."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("That file doesn't look like a valid image."));
      img.onload = () => resolve(img);
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

function processImage(img: HTMLImageElement): string {
  const scale = Math.min(1, WORK / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));

  const work = document.createElement("canvas");
  work.width = w;
  work.height = h;
  const ctx = work.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas not supported.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h);

  const res = extractSignature(data.data, w, h);
  const px = data.data;
  for (let i = 0; i < w * h; i++) {
    px[i * 4] = SIGNATURE_BLUE[0];
    px[i * 4 + 1] = SIGNATURE_BLUE[1];
    px[i * 4 + 2] = SIGNATURE_BLUE[2];
    px[i * 4 + 3] = Math.round(res.alpha[i] * 255);
  }
  ctx.putImageData(data, 0, 0);

  const pad = 5;
  const sx = Math.max(0, res.minX - pad);
  const sy = Math.max(0, res.minY - pad);
  const sw = Math.min(w - sx, res.maxX - res.minX + 1 + pad * 2);
  const sh = Math.min(h - sy, res.maxY - res.minY + 1 + pad * 2);

  const fit = Math.min(MAX_W / sw, MAX_H / sh, 1);
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(sw * fit));
  out.height = Math.max(1, Math.round(sh * fit));
  const octx = out.getContext("2d");
  if (!octx) throw new Error("Canvas not supported.");
  octx.imageSmoothingQuality = "high";
  octx.drawImage(work, sx, sy, sw, sh, 0, 0, out.width, out.height);
  return out.toDataURL("image/png");
}

/** A photo / scan chosen by the user -> clean transparent signature (PNG data URL). */
export async function formatSignatureImage(file: File): Promise<string> {
  return processImage(await loadImage(file));
}

function loadFromUrl(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = () => reject(new Error("Could not read the saved signature."));
    img.onload = () => resolve(img);
    img.src = url;
  });
}

/**
 * Re-cleans a signature that was saved by the OLD clean-up (grey / tinted box behind the ink).
 * Returns the new picture, or null when the saved one is already clean (mostly transparent) and
 * should be left alone. Throws if the ink cannot be separated - then it must be uploaded again.
 */
export async function cleanSavedSignature(dataUrl: string): Promise<string | null> {
  const img = await loadFromUrl(dataUrl);
  const probe = document.createElement("canvas");
  probe.width = Math.max(1, Math.min(img.width, 400));
  probe.height = Math.max(1, Math.round((probe.width / img.width) * img.height));
  const pctx = probe.getContext("2d", { willReadFrequently: true });
  if (!pctx) throw new Error("Canvas not supported.");
  pctx.drawImage(img, 0, 0, probe.width, probe.height);
  const d = pctx.getImageData(0, 0, probe.width, probe.height).data;
  let clear = 0;
  const total = probe.width * probe.height;
  for (let i = 0; i < total; i++) if (d[i * 4 + 3] < 12) clear++;
  if (clear / total > 0.5) {
    // Already clean and transparent: leave it alone only if it is already blue.
    let blue = 0;
    let inked = 0;
    for (let i = 0; i < total; i++) {
      if (d[i * 4 + 3] > 128) {
        inked++;
        if (d[i * 4 + 2] > d[i * 4] + 60) blue++;
      }
    }
    if (inked === 0 || blue / inked > 0.8) return null;
    return tintSignatureBlue(dataUrl);
  }
  return processImage(img);
}

/** Repaints every inked pixel of a transparent signature in the standard blue (keeps its softness). */
export async function tintSignatureBlue(dataUrl: string): Promise<string> {
  const img = await loadFromUrl(dataUrl);
  const c = document.createElement("canvas");
  c.width = img.naturalWidth || img.width;
  c.height = img.naturalHeight || img.height;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas not supported.");
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, c.width, c.height);
  const px = data.data;
  for (let i = 0; i < c.width * c.height; i++) {
    px[i * 4] = SIGNATURE_BLUE[0];
    px[i * 4 + 1] = SIGNATURE_BLUE[1];
    px[i * 4 + 2] = SIGNATURE_BLUE[2];
  }
  ctx.putImageData(data, 0, 0);
  return c.toDataURL("image/png");
}
