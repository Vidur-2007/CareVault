// Before a photo goes to the cloud reader: the person crops it to the medicines, covers the
// patient's name, phone number and address with black boxes, sees the exact image that will be
// sent, and agrees. Nothing leaves the device until "Send this image" is pressed, and what is
// sent is the image shown, never the original (src/ui/lib/photoPrep.ts).
import { Eye, Plus, Send, Trash2 } from 'lucide-react';
import { useEffect, useId, useRef, useState, type PointerEvent } from 'react';
import { canPreparePhoto, clampRect, preparePhoto, WHOLE, type PhotoRect } from '../lib/photoPrep';
import { Button } from './Button';
import { Checkbox } from './Checkbox';

const MAX_COVERS = 8;
const pct = (v: number) => `${(v * 100).toFixed(2)}%`;

/** An image of a Blob; its object URL lives as long as the image shows that Blob. */
function BlobImage({ blob, alt, className }: { blob: Blob; alt: string; className: string }) {
  const img = useRef<HTMLImageElement>(null);
  useEffect(() => {
    if (!img.current || typeof URL.createObjectURL !== 'function') return;
    const url = URL.createObjectURL(blob);
    img.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  return <img ref={img} alt={alt} className={className} draggable={false} />;
}

function Slider({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col">
      <label htmlFor={id} className="text-secondary font-semibold text-ink-2">{label}: {Math.round(value * 100)}%</label>
      <input id={id} type="range" min={0} max={100} step={1} value={Math.round(value * 100)} onChange={(e) => onChange(Number(e.target.value) / 100)} className="min-h-11 w-full accent-teal" />
    </div>
  );
}

export interface PreparePhotoProps {
  photo: Blob;
  sending: boolean;
  /** Called with the exact image the person saw and agreed to send. */
  onSend: (image: Blob) => void;
}

export function PreparePhoto({ photo, sending, onSend }: PreparePhotoProps) {
  const [crop, setCrop] = useState<PhotoRect>(WHOLE);
  const [covers, setCovers] = useState<PhotoRect[]>([]);
  const [prepared, setPrepared] = useState<Blob | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drawing, setDrawing] = useState<{ from: { x: number; y: number }; box: PhotoRect } | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const supported = canPreparePhoto();

  // Any change after the image was shown means it is no longer the image that would be sent.
  const changed = () => {
    setPrepared(null);
    setAgreed(false);
  };
  const setEdge = (edge: 'left' | 'right' | 'top' | 'bottom', v: number) => {
    const right = crop.x + crop.width;
    const bottom = crop.y + crop.height;
    const next = edge === 'left' ? { ...crop, x: Math.min(v, right - 0.05), width: right - Math.min(v, right - 0.05) }
      : edge === 'right' ? { ...crop, width: Math.max(v, crop.x + 0.05) - crop.x }
        : edge === 'top' ? { ...crop, y: Math.min(v, bottom - 0.05), height: bottom - Math.min(v, bottom - 0.05) }
          : { ...crop, height: Math.max(v, crop.y + 0.05) - crop.y };
    setCrop(clampRect(next, 0.05));
    changed();
  };
  const setCover = (i: number, patch: Partial<PhotoRect>) => {
    setCovers((all) => all.map((c, j) => (j === i ? clampRect({ ...c, ...patch }) : c)));
    changed();
  };
  const addCover = (box: PhotoRect) => {
    setCovers((all) => (all.length >= MAX_COVERS ? all : [...all, clampRect(box)]));
    changed();
  };

  const at = (e: PointerEvent) => {
    const r = frame.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / (r.width || 1))), y: Math.min(1, Math.max(0, (e.clientY - r.top) / (r.height || 1))) };
  };
  const boxFrom = (a: { x: number; y: number }, b: { x: number; y: number }): PhotoRect =>
    ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) });

  const show = async () => {
    setBusy(true);
    setError(null);
    try {
      setPrepared(await preparePhoto(photo, crop, covers));
      setAgreed(false);
    } catch {
      setError('This browser could not prepare the image, so nothing can be sent. Type the values beside the photo instead.');
    } finally {
      setBusy(false);
    }
  };

  if (!supported) {
    return (
      <p role="status" className="mt-4 rounded-panel bg-amber-tint px-4 py-3 text-amber-ink">
        This browser cannot crop or cover the photo, so it is not sent. Type the values beside the photo instead.
      </p>
    );
  }

  return (
    <div className="mt-5 flex flex-col gap-5">
      <section aria-labelledby="prep-crop" className="flex flex-col gap-3">
        <h3 id="prep-crop" className="font-semibold text-ink">1. Crop the page to the medicines</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <Slider label="Left edge" value={crop.x} onChange={(v) => setEdge('left', v)} />
          <Slider label="Right edge" value={crop.x + crop.width} onChange={(v) => setEdge('right', v)} />
          <Slider label="Top edge" value={crop.y} onChange={(v) => setEdge('top', v)} />
          <Slider label="Bottom edge" value={crop.y + crop.height} onChange={(v) => setEdge('bottom', v)} />
        </div>
      </section>

      <section aria-labelledby="prep-cover" className="flex flex-col gap-3">
        <h3 id="prep-cover" className="font-semibold text-ink">2. Cover the name, phone number and address</h3>
        <p className="text-secondary text-ink-2">Drag across the photo to draw a black box over each one, or add a box and move it with its sliders. What is under a box is not sent.</p>
        <div
          ref={frame}
          className="relative max-w-xl touch-none select-none overflow-hidden rounded-panel border border-line"
          onPointerDown={(e) => {
            const p = at(e);
            frame.current?.setPointerCapture?.(e.pointerId);
            setDrawing({ from: p, box: boxFrom(p, p) });
          }}
          onPointerMove={(e) => drawing && setDrawing({ ...drawing, box: boxFrom(drawing.from, at(e)) })}
          onPointerUp={() => {
            if (drawing && drawing.box.width > 0.01 && drawing.box.height > 0.01) addCover(drawing.box);
            setDrawing(null);
          }}
        >
          <BlobImage blob={photo} alt="Your photo, with the crop and the boxes you drew" className="block w-full" />
          {/* Outside the crop: dimmed, not sent. */}
          <div aria-hidden className="absolute inset-x-0 top-0 bg-ink/50" style={{ height: pct(crop.y) }} />
          <div aria-hidden className="absolute inset-x-0 bottom-0 bg-ink/50" style={{ height: pct(1 - crop.y - crop.height) }} />
          <div aria-hidden className="absolute left-0 bg-ink/50" style={{ top: pct(crop.y), height: pct(crop.height), width: pct(crop.x) }} />
          <div aria-hidden className="absolute right-0 bg-ink/50" style={{ top: pct(crop.y), height: pct(crop.height), width: pct(1 - crop.x - crop.width) }} />
          {[...covers, ...(drawing ? [drawing.box] : [])].map((c, i) => (
            <div key={i} aria-hidden className="absolute bg-black" style={{ left: pct(c.x), top: pct(c.y), width: pct(c.width), height: pct(c.height) }} />
          ))}
        </div>
        {covers.length > 0 && (
          <ul aria-label="Boxes covering the photo" className="flex flex-col gap-3">
            {covers.map((c, i) => (
              <li key={i} className="rounded-panel border border-line p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-ink">Box {i + 1}</span>
                  <Button size="sm" variant="quiet" icon={<Trash2 aria-hidden className="size-4" />} aria-label={`Remove box ${i + 1}`} onClick={() => {
                    setCovers((all) => all.filter((_, j) => j !== i));
                    changed();
                  }}>Remove</Button>
                </div>
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  <Slider label={`Box ${i + 1} left`} value={c.x} onChange={(v) => setCover(i, { x: v })} />
                  <Slider label={`Box ${i + 1} top`} value={c.y} onChange={(v) => setCover(i, { y: v })} />
                  <Slider label={`Box ${i + 1} width`} value={c.width} onChange={(v) => setCover(i, { width: v })} />
                  <Slider label={`Box ${i + 1} height`} value={c.height} onChange={(v) => setCover(i, { height: v })} />
                </div>
              </li>
            ))}
          </ul>
        )}
        {covers.length < MAX_COVERS && (
          <Button size="sm" variant="secondary" className="self-start" icon={<Plus aria-hidden className="size-4" />} onClick={() => addCover({ x: 0.05, y: 0.05, width: 0.4, height: 0.08 })}>
            Add a box
          </Button>
        )}
      </section>

      <section aria-labelledby="prep-check" className="flex flex-col gap-3">
        <h3 id="prep-check" className="font-semibold text-ink">3. See exactly what will be sent</h3>
        <Button variant="secondary" className="self-start" icon={<Eye aria-hidden className="size-4" />} loading={busy} onClick={() => void show()}>
          Show the image that will be sent
        </Button>
        {error && <p role="alert" className="text-red-ink">{error}</p>}
        {prepared && (
          <>
            <BlobImage blob={prepared} alt="The exact image that will be sent" className="block max-w-xl rounded-panel border border-line" />
            <p className="text-secondary text-ink-2">
              Only this image is sent, to the cloud reader, and only once you press Send. The original photo stays on this device.
            </p>
            <Checkbox
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              label="The name, phone number and address are covered, and I agree to send this image."
            />
            <Button className="self-start" icon={<Send aria-hidden className="size-4" />} disabled={!agreed} loading={sending} onClick={() => onSend(prepared)}>
              Send this image
            </Button>
          </>
        )}
      </section>
    </div>
  );
}
