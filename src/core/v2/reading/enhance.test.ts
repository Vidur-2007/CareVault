// The second look at a photo (enhance.ts): pure pixel steps, checked on drawn test images.
import { describe, expect, it } from 'vitest';
import { boxBlur, enhanceForOcr, flatten, scaleFor, skewAngle, type Raster } from './enhance';

/** A page of dark "text lines" on paper, tilted by `deg`, with paper `shade` darkening to the right. */
function page(width: number, height: number, deg: number, shade = 0): Raster {
  const data = new Uint8ClampedArray(width * height * 4);
  const r = (deg * Math.PI) / 180;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // Undo the tilt to find where this pixel sits on the straight page.
      const sy = Math.sin(r) * (x - width / 2) + Math.cos(r) * (y - height / 2) + height / 2;
      const sx = Math.cos(r) * (x - width / 2) - Math.sin(r) * (y - height / 2) + width / 2;
      const inLine = sy > 40 && sy < height - 40 && Math.floor(sy) % 24 < 8 && sx > 40 && sx < width - 40 && Math.floor(sx / 6) % 3 !== 0;
      const paper = 235 - shade * (x / width);
      const v = inLine ? 40 : paper;
      data.set([v, v, v, 255], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}
const gray = (img: Raster) => Float32Array.from({ length: img.width * img.height }, (_, i) => img.data[i * 4]);

describe('enhance', () => {
  it('finds the tilt of the lines and straightens them', () => {
    const tilted = page(600, 500, 3);
    expect(Math.abs(skewAngle(gray(tilted), 600, 500))).toBeGreaterThan(2.5);
    expect(Math.abs(skewAngle(gray(page(600, 500, 0)), 600, 500))).toBeLessThan(0.3);
    const out = enhanceForOcr(tilted, { enlarge: false });
    expect(Math.abs(out.skew)).toBeGreaterThan(2.5);
    expect(Math.abs(skewAngle(gray(out), out.width, out.height))).toBeLessThan(0.5);
  });

  it('evens out shading so the paper is white on both sides', () => {
    const img = page(600, 500, 0, 120);
    const g = gray(img);
    const flat = flatten(g, 600, 500);
    const paperAt = (a: Float32Array, x: number) => a[30 * 600 + x]; // row 30 is above the text
    expect(paperAt(g, 20) - paperAt(g, 580)).toBeGreaterThan(80);
    expect(Math.abs(paperAt(flat, 20) - paperAt(flat, 580))).toBeLessThan(25);
    // Text stays dark.
    expect(flat[50 * 600 + 100]).toBeLessThan(80);
  });

  it('enlarges small print, within limits', () => {
    expect(scaleFor(1500, 1875)).toBeCloseTo(3200 / 1875, 2);
    expect(scaleFor(1000, 800)).toBe(2.5);
    expect(scaleFor(4000, 3000)).toBe(1);
    const out = enhanceForOcr(page(300, 200, 0));
    expect([out.width, out.height]).toEqual([750, 500]);
    expect(out.data.length).toBe(750 * 500 * 4);
  });

  it('box blur averages, and leaves a flat image flat', () => {
    const flat = new Float32Array(25).fill(100);
    expect([...boxBlur(flat, 5, 5, 2)].every((v) => Math.abs(v - 100) < 1e-4)).toBe(true);
    const dot = new Float32Array(9);
    dot[4] = 9;
    expect(boxBlur(dot, 3, 3, 1)[4]).toBeCloseTo(1);
  });
});
