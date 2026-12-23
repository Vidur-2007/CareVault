// Settings › Answer on this device: opt in to a small model that answers record questions in this
// browser (src/ui/lib/localModel.ts). Nothing is downloaded until the user turns it on here.
import { Cpu, Trash2 } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Button } from '../../components/Button';
import { Checkbox } from '../../components/Checkbox';
import {
  getLocalModelState, loadLocalModel, localModelDownloaded, localModelEnabled, localModelName, removeLocalModel,
  setLocalModelEnabled, subscribeLocalModel, webGpuAvailable,
} from '../../lib/localModel';

export function OnDeviceModelSection() {
  const state = useSyncExternalStore(subscribeLocalModel, getLocalModelState);
  const [enabled, setEnabled] = useState(localModelEnabled);
  const [downloaded, setDownloaded] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [removed, setRemoved] = useState(false);

  useEffect(() => {
    let live = true;
    void webGpuAvailable();
    void localModelDownloaded().then((d) => live && setDownloaded(d));
    return () => {
      live = false;
    };
  }, []);

  // Errors show in the state; the promise is only awaited here so none goes unhandled.
  const load = () => void loadLocalModel().catch(() => undefined);

  const turn = (on: boolean) => {
    setLocalModelEnabled(on);
    setEnabled(on);
    setRemoved(false);
    if (on) load();
  };

  const remove = async () => {
    setRemoving(true);
    try {
      await removeLocalModel();
      setEnabled(false);
      setDownloaded(false);
      setRemoved(true);
    } finally {
      setRemoving(false);
    }
  };

  return (
    <section id="on-device-model" aria-labelledby="on-device-model-title" className="scroll-mt-24">
      <h2 id="on-device-model-title" className="flex items-center gap-2.5 font-sans text-card-sm font-semibold md:text-card">
        <Cpu aria-hidden className="size-[22px] text-teal" />
        Answer on this device
      </h2>
      <p className="mt-2 text-ink-2">
        Ask can answer questions about the records with a small model (Qwen) that runs in this browser. When it answers here,
        the question and the records never leave this device.
      </p>
      <ul className="mt-2 list-disc space-y-1 pl-6 text-ink-2">
        <li>About 1 GB is downloaded once, from Hugging Face, and kept in this browser. Nothing is downloaded until you turn this on.</li>
        <li>It needs a browser with WebGPU: a current Chrome or Edge on a laptop or desktop computer. Phones and older laptops may be slow or unable to run it.</li>
        <li>The first load takes a few minutes. Later it loads from this browser in seconds.</li>
      </ul>

      {state.kind === 'unsupported' ? (
        <div role="status" className="mt-4">
          <p className="font-semibold text-ink">This browser cannot answer on this device.</p>
          <p className="mt-1 text-ink-2">{state.reason}</p>
        </div>
      ) : (
        <>
          <Checkbox className="mt-3" label="Answer record questions on this device" checked={enabled} onChange={(e) => turn(e.target.checked)} />
          <LocalModelStatus state={state} enabled={enabled} onLoad={load} />
        </>
      )}

      {(downloaded || enabled || state.kind === 'ready') && (
        <Button
          variant="secondary"
          className="mt-4 !border-red-line !text-red-ink hover:!bg-red-tint"
          icon={<Trash2 aria-hidden className="size-5" />}
          loading={removing}
          onClick={() => void remove()}
        >
          Remove the downloaded model
        </Button>
      )}
      {removed && <p role="status" className="mt-2 text-ink-2">The model was removed from this browser. Answering on this device is off.</p>}
    </section>
  );
}

function LocalModelStatus({ state, enabled, onLoad }: { state: ReturnType<typeof getLocalModelState>; enabled: boolean; onLoad: () => void }) {
  if (state.kind === 'downloading') {
    const percent = Math.round(state.progress * 100);
    return (
      <div className="mt-3">
        <p role="status" aria-live="polite" className="text-ink-2">{state.text}</p>
        <div
          role="progressbar"
          aria-label="Getting the model ready"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className="mt-2 h-2.5 overflow-hidden rounded-full bg-surface-muted"
        >
          <div className="h-full rounded-full bg-teal transition-[width]" style={{ width: `${percent}%` }} />
        </div>
        <p className="mt-2 text-secondary text-ink-3">You can keep using CareVault meanwhile. Keep this tab open until it finishes.</p>
      </div>
    );
  }
  if (state.kind === 'ready') {
    return (
      <p role="status" className="mt-2 font-semibold text-ink">
        Ready: {localModelName(state.model)} answers on this device.
      </p>
    );
  }
  if (state.kind === 'error') {
    return (
      <div className="mt-2">
        <p role="alert" className="text-amber-ink">{state.message}</p>
        <Button size="sm" variant="secondary" className="mt-2" onClick={onLoad}>Try again</Button>
      </div>
    );
  }
  if (state.kind === 'off' && enabled) {
    return (
      <div className="mt-2">
        <p role="status" className="text-ink-2">On. The model loads when a question is asked.</p>
        <Button size="sm" variant="secondary" className="mt-2" onClick={onLoad}>Load it now</Button>
      </div>
    );
  }
  return null;
}
