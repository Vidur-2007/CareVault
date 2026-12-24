// The image sent to the cloud reader, made on this device from the person's photo: cropped to what
// they chose, every box they drew painted solid black, made smaller, and saved again as a JPEG. A
// fresh JPEG from a canvas carries no metadata from the camera (place, time, device). Nothing here
// leaves the device: the person sees this exact image before agreeing to send it.

/** A part of the photo, as fractions of its width and height (0 to 1). */
export interface PhotoRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const WHOLE: PhotoRect = { x: 0, y: 0, width: 1, height: 1 };
/** The longest side of the image sent; enough for handwriting, small enough to send quickly. */
export const MAX_SIDE = 1600;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** The rectangle kept inside the photo, at least a small size. */
export function clampRect(r: PhotoRect, min = 0.02): PhotoRect {
  const x = clamp01(r.x);
  const y = clamp01(r.y);
  return { x, y, width: Math.max(min, Math.min(1 - x, r.width)), height: Math.max(min, Math.min(1 - y, r.height)) };
}

/** The part of `box` inside `crop`, in the crop's own fractions; null when they do not meet. */
export function insideCrop(box: PhotoRect, crop: PhotoRect): PhotoRect | null {
  const left = Math.max(box.x, crop.x);
  const top = Math.max(box.y, crop.y);
  const right = Math.min(box.x + box.width, crop.x + crop.width);
  const bottom = Math.min(box.y + box.height, crop.y + crop.height);
  if (right <= left || bottom <= top) return null;
  return { x: (left - crop.x) / crop.width, y: (top - crop.y) / crop.height, width: (right - left) / crop.width, height: (bottom - top) / crop.height };
}

/** This browser can make the image (a canvas and image decoding). */
export function canPreparePhoto(): boolean {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return false;
  try {
    return document.createElement('canvas').getContext('2d') !== null;
  } catch {
    return false;
  }
}

/** The image to send: cropped, covered, at most MAX_SIDE pixels on its longest side, as a new JPEG. */
export async function preparePhoto(photo: Blob, crop: PhotoRect, covers: readonly PhotoRect[]): Promise<Blob> {
  const image = await createImageBitmap(photo, { imageOrientation: 'from-image' });
  try {
    const sx = Math.round(crop.x * image.width);
    const sy = Math.round(crop.y * image.height);
    const sw = Math.max(1, Math.round(crop.width * image.width));
    const sh = Math.max(1, Math.round(crop.height * image.height));
    const scale = Math.min(1, MAX_SIDE / Math.max(sw, sh));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(sw * scale));
    canvas.height = Math.max(1, Math.round(sh * scale));
    const draw = canvas.getContext('2d');
    if (!draw) throw new Error('This browser cannot prepare the photo.');
    draw.drawImage(image, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    // Covers are painted over the pixels: what is under them is not in the image at all.
    draw.fillStyle = '#000';
    for (const cover of covers) {
      const part = insideCrop(cover, crop);
      if (!part) continue;
      // A pixel more on each side, so no edge of the writing shows through rounding.
      draw.fillRect(Math.floor(part.x * canvas.width) - 1, Math.floor(part.y * canvas.height) - 1, Math.ceil(part.width * canvas.width) + 2, Math.ceil(part.height * canvas.height) + 2);
    }
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    if (!blob) throw new Error('This browser cannot prepare the photo.');
    return blob;
  } finally {
    image.close();
  }
}
