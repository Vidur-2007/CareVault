// A second look at a photo: shading removed, contrast stretched, the
// page straightened, small print enlarged and edges sharpened, so Tesseract has cleaner text to
// read. Pure code on pixels, on this device; no model and no network. The browser glue that decodes
// and encodes the image is at the end (enhanceImageBlob).

export interface Raster {
  width: number;
  height: number;
  /** RGBA, 4 bytes per pixel. */
  data: Uint8ClampedArray;
}

/** Longest side the enlarged image may have: bigger is slower and no clearer. */
export const MAX_SIDE = 3200;
/** Width small print is enlarged towards. A 1500-pixel-wide photo is read at twice its size. */
export const TARGET_WIDTH = 3000;
/** Tilt searched for, in degrees either way. */
export const MAX_SKEW = 8;

function grayOf(img: Raster): Float32Array {
  const g = new Float32Array(img.width * img.height);
  for (let i = 0; i < g.length; i++) {
    const alpha = img.data[i * 4 + 3] / 255;
    const v = 0.299 * img.data[i * 4] + 0.587 * img.data[i * 4 + 1] + 0.114 * img.data[i * 4 + 2];
    g[i] = v * alpha + 255 * (1 - alpha); // transparent counts as white paper
  }
  return g;
}

/** Mean of each pixel's (2r+1)² box, edges clamped. Linear time, from a summed-area table. */
export function boxBlur(g: Float32Array, width: number, height: number, r: number): Float32Array {
  const w1 = width + 1;
  const sums = new Float64Array(w1 * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += g[y * width + x];
      sums[(y + 1) * w1 + x + 1] = sums[y * w1 + x + 1] + row;
    }
  }
  const out = new Float32Array(g.length);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(height, y + r + 1);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(width, x + r + 1);
      const sum = sums[y1 * w1 + x1] - sums[y0 * w1 + x1] - sums[y1 * w1 + x0] + sums[y0 * w1 + x0];
      out[y * width + x] = sum / ((x1 - x0) * (y1 - y0));
    }
  }
  return out;
}

/**
 * Paper brightness everywhere, as the brightest nearby pixels: a dilation (max filter) then a blur.
 * Text is thin and dark, so it disappears from this estimate and shading remains.
 */
function background(g: Float32Array, width: number, height: number): Float32Array {
  const r = Math.max(4, Math.round(Math.min(width, height) / 60));
  // Separable max filter: rows, then columns.
  const rows = new Float32Array(g.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let m = 0;
      for (let k = Math.max(0, x - r); k <= Math.min(width - 1, x + r); k += 2) m = Math.max(m, g[y * width + k]);
      rows[y * width + x] = m;
    }
  }
  const both = new Float32Array(g.length);
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      let m = 0;
      for (let k = Math.max(0, y - r); k <= Math.min(height - 1, y + r); k += 2) m = Math.max(m, rows[k * width + x]);
      both[y * width + x] = m;
    }
  }
  return boxBlur(both, width, height, r);
}

/** Divides out the shading, then stretches so the darkest 1% is black and the paper white. */
export function flatten(g: Float32Array, width: number, height: number, clipLow = 0.01, shading = true): Float32Array {
  const bg = shading ? background(g, width, height) : null;
  const flat = bg ? g.map((v, i) => Math.min(255, (v / Math.max(1, bg[i])) * 255)) : g;
  const sorted = Float32Array.from(flat).sort();
  const lo = sorted[Math.floor(sorted.length * clipLow)];
  const hi = sorted[Math.floor(sorted.length * 0.995)];
  const span = Math.max(1, hi - lo);
  return flat.map((v) => Math.max(0, Math.min(255, ((v - lo) / span) * 255)));
}

/**
 * The tilt of the text lines, in degrees: the angle at which dark pixels fall into the fewest,
 * fullest rows (a projection profile). Looked for on a small copy, coarse then fine.
 */
export function skewAngle(g: Float32Array, width: number, height: number): number {
  const step = Math.max(1, Math.round(Math.max(width, height) / 900));
  const points: [number, number][] = [];
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) if (g[y * width + x] < 110) points.push([x, y]);
  }
  if (points.length < 50) return 0;
  const score = (deg: number) => {
    const r = (deg * Math.PI) / 180;
    const s = Math.sin(r);
    const c = Math.cos(r);
    const bins = new Map<number, number>();
    for (const [x, y] of points) {
      const b = Math.round((y * c - x * s) / step);
      bins.set(b, (bins.get(b) ?? 0) + 1);
    }
    let total = 0;
    bins.forEach((n) => (total += n * n));
    return total;
  };
  let best = 0;
  let bestScore = score(0);
  for (let deg = -MAX_SKEW; deg <= MAX_SKEW; deg += 0.5) {
    const s = score(deg);
    if (s > bestScore) [best, bestScore] = [deg, s];
  }
  for (let deg = best - 0.5; deg <= best + 0.5; deg += 0.1) {
    const s = score(deg);
    if (s > bestScore) [best, bestScore] = [deg, s];
  }
  return Math.round(best * 10) / 10;
}

/** Rotated by -angle (to straighten) and scaled, bilinear, with white where the page was not. */
function transform(g: Float32Array, width: number, height: number, angle: number, scale: number): { g: Float32Array; width: number; height: number } {
  const W = Math.round(width * scale);
  const H = Math.round(height * scale);
  const r = (angle * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const cx = width / 2;
  const cy = height / 2;
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const ux = x / scale - cx;
      const uy = y / scale - cy;
      const sx = cos * ux - sin * uy + cx;
      const sy = sin * ux + cos * uy + cy;
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      if (x0 < 0 || y0 < 0 || x0 >= width - 1 || y0 >= height - 1) {
        out[y * W + x] = 255;
        continue;
      }
      const fx = sx - x0;
      const fy = sy - y0;
      const i = y0 * width + x0;
      out[y * W + x] = (g[i] * (1 - fx) + g[i + 1] * fx) * (1 - fy) + (g[i + width] * (1 - fx) + g[i + width + 1] * fx) * fy;
    }
  }
  return { g: out, width: W, height: H };
}

/** Unsharp mask: edges of letters a little crisper after enlarging. */
function sharpen(g: Float32Array, width: number, height: number, amount = 0.8): Float32Array {
  const blur = boxBlur(g, width, height, 1);
  return g.map((v, i) => Math.max(0, Math.min(255, v + amount * (v - blur[i]))));
}

/** How much to enlarge: small print towards TARGET_WIDTH, never past MAX_SIDE, never smaller. */
export function scaleFor(width: number, height: number): number {
  const up = Math.min(2.5, TARGET_WIDTH / width);
  const cap = MAX_SIDE / Math.max(width, height);
  return Math.max(1, Math.min(up, cap));
}

export interface EnhanceOptions {
  /** Divide out shading. */
  shading?: boolean;
  /** Share of pixels stretched to black. */
  clipLow?: number;
  /** Unsharp-mask strength; 0 for none. */
  sharpen?: number;
  /** Enlarge small print. */
  enlarge?: boolean;
}

// Chosen on 29 test images (fictional reports, clean, photographed and poor): read in full, medicine
// lines went from 4 to 6 of 7 on clean scans and on photos. A stronger stretch or sharpening did worse.
export const ENHANCE_DEFAULTS: Required<EnhanceOptions> = { shading: true, clipLow: 0.001, sharpen: 0.3, enlarge: true };

/** The enhanced copy, as gray pixels in RGBA. */
export function enhanceForOcr(img: Raster, options: EnhanceOptions = {}): Raster & { skew: number; scale: number } {
  const o = { ...ENHANCE_DEFAULTS, ...options };
  const flat = flatten(grayOf(img), img.width, img.height, o.clipLow, o.shading);
  const skew = skewAngle(flat, img.width, img.height);
  const scale = o.enlarge ? scaleFor(img.width, img.height) : 1;
  const t = transform(flat, img.width, img.height, skew, scale);
  const g = o.sharpen > 0 ? sharpen(t.g, t.width, t.height, o.sharpen) : t.g;
  const data = new Uint8ClampedArray(t.width * t.height * 4);
  for (let i = 0; i < g.length; i++) {
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = g[i];
    data[i * 4 + 3] = 255;
  }
  return { width: t.width, height: t.height, data, skew, scale };
}

/**
 * The browser's half: decodes the photo, enhances it and encodes a PNG, all in this tab. null where
 * the browser cannot (no OffscreenCanvas), and the first read is then the only one.
 */
export async function enhanceImageBlob(image: Blob): Promise<Blob | null> {
  if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') return null;
  const bitmap = await createImageBitmap(image);
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0);
    const input = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    const out = enhanceForOcr({ width: input.width, height: input.height, data: input.data });
    const target = new OffscreenCanvas(out.width, out.height);
    const tctx = target.getContext('2d');
    if (!tctx) return null;
    tctx.putImageData(new ImageData(out.data as Uint8ClampedArray<ArrayBuffer>, out.width, out.height), 0, 0);
    return await target.convertToBlob({ type: 'image/png' });
  } finally {
    bitmap.close();
  }
}
