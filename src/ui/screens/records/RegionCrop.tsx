// The part of a photo a value was read from, beside the value. Shown only when the reader said
// where it was; nothing is drawn otherwise.
import { useEffect, useRef, useState } from 'react';
import type { FieldEvidence } from '../../../contract/types';

export function RegionCrop({ file, region, label }: { file: Blob; region: NonNullable<FieldEvidence['region']>; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (typeof createImageBitmap !== 'function') return;
    let cancelled = false;
    createImageBitmap(file).then((image) => {
      const target = canvas.current;
      const draw = target?.getContext('2d');
      if (cancelled || !target || !draw) return;
      // Some room around the words, so they can be read in their place.
      const x = Math.max(0, region.x - region.height * 4);
      const y = Math.max(0, region.y - region.height * 0.8);
      const width = Math.min(image.width - x, region.width + region.height * 8);
      const height = Math.min(image.height - y, region.height * 2.6);
      if (width <= 0 || height <= 0) return;
      target.width = Math.round(width);
      target.height = Math.round(height);
      draw.drawImage(image, x, y, width, height, 0, 0, target.width, target.height);
      image.close();
      setReady(true);
    }).catch(() => {
      // The whole original is shown beside the values; the crop is only a help.
    });
    return () => {
      cancelled = true;
    };
  }, [file, region]);
  return <canvas ref={canvas} role="img" aria-label={label} className={ready ? 'mt-2 block max-h-28 w-full max-w-full rounded-[10px] border border-line bg-white object-contain' : 'hidden'} />;
}
