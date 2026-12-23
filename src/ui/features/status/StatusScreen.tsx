// System status (/status): which parts of CareVault work right now, and what CareVault does instead
// when one does not. One request is made, the app's own health check, and again on "Check again".
import { ArrowLeft, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router';
import { Button } from '../../components/Button';
import { Pill } from '../../components/Pill';
import { useProfile } from '../../hooks/useContexts';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { getLocalModelState, localModelDownloaded, localModelEnabled, localModelName, subscribeLocalModel, webGpuAvailable } from '../../lib/localModel';
import { offline } from '../../lib/offline';
import { checkServer, formatClock, formatMs, recentChecks, type ServerCheck } from './health';
import { emergencyPart, localModelPart, readingPart, recordsPart, serverParts, type Part } from './parts';

const RESULT: Record<ServerCheck['kind'], string> = { up: 'Working', waking: 'Waking up', unreachable: 'Not reachable', offline: 'No connection' };

function controlled(): boolean {
  return typeof navigator !== 'undefined' && Boolean(navigator.serviceWorker?.controller);
}

function PartRow({ part }: { part: Part }) {
  const id = `status-${part.id}`;
  return (
    <li aria-labelledby={id} className="rounded-panel border border-line bg-surface-muted p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={id} className="font-sans text-[length:calc(18px*var(--text-scale))] font-semibold text-ink">{part.name}</h3>
        <Pill tone={part.tone}>{part.state}</Pill>
      </div>
      <p className="mt-1.5 text-ink-2">{part.meaning}</p>
      {part.instead && (
        <p className="mt-2 text-ink">
          <span className="font-semibold">What CareVault does instead: </span>
          {part.instead}
        </p>
      )}
    </li>
  );
}

function Group({ id, title, parts }: { id: string; title: string; parts: Part[] }) {
  return (
    <section aria-labelledby={id} className="mt-7">
      <h2 id={id} className="font-sans text-card-sm font-semibold md:text-card">{title}</h2>
      <ul aria-labelledby={id} className="mt-3 grid gap-3">
        {parts.map((p) => <PartRow key={p.id} part={p} />)}
      </ul>
    </section>
  );
}

export function StatusScreen() {
  useDocumentTitle('System status');
  const { profiles } = useProfile();
  const control = offline();
  const offlineStatus = useSyncExternalStore(control.subscribe, control.status);
  const modelState = useSyncExternalStore(subscribeLocalModel, getLocalModelState);
  const [modelOn] = useState(localModelEnabled);
  const [downloaded, setDownloaded] = useState(false);
  const [check, setCheck] = useState<ServerCheck | null>(null);
  const [checking, setChecking] = useState(true);
  const [history, setHistory] = useState(recentChecks);
  const live = useRef(true);
  const started = useRef(false);

  const run = useCallback(async () => {
    setChecking(true);
    const result = await checkServer();
    if (!live.current) return;
    setCheck(result);
    setHistory(recentChecks());
    setChecking(false);
  }, []);

  useEffect(() => {
    live.current = true;
    // Strict Mode runs this twice on the first visit: the server is asked once.
    if (!started.current) {
      started.current = true;
      void run();
    }
    void webGpuAvailable();
    void localModelDownloaded().then((d) => live.current && setDownloaded(d));
    return () => {
      live.current = false;
    };
  }, [run]);

  const device = [
    recordsPart(profiles.length),
    readingPart(),
    emergencyPart(offlineStatus, controlled()),
    localModelPart(modelState, modelOn, downloaded, localModelName),
  ];
  const server = serverParts(checking ? null : check);

  return (
    <div className="page-gutter py-6 md:py-12">
      <Link to="/" className="inline-flex min-h-11 items-center gap-2 font-semibold text-teal hover:text-teal-ink">
        <ArrowLeft aria-hidden className="size-5" />
        Home
      </Link>
      <div className="mt-4 flex max-w-2xl flex-col gap-3">
        <h1 className="text-page-sm md:text-page">System status</h1>
        <p className="text-ink-2">
          Which parts of CareVault are working right now, and what CareVault does when one is not. The records never depend on the server.
        </p>
        <p className="rounded-panel bg-surface-muted px-4 py-3 text-ink-2">
          <span className="font-semibold text-ink">What is checked: </span>
          this page asks CareVault’s own server one question, “what is working?”, and reads its yes-or-no answers. Nothing personal is sent: no records, names or questions.
          Passwords, access codes and the addresses of the models are never shown here.
        </p>
      </div>

      <Group id="status-group-device" title="On this device" parts={device} />
      <Group id="status-group-server" title="CareVault server and AI" parts={server} />

      <section aria-labelledby="status-checks" className="mt-7 max-w-2xl">
        <h2 id="status-checks" className="font-sans text-card-sm font-semibold md:text-card">Checks</h2>
        <p role="status" className="mt-2 text-ink-2">
          {checking || !check ? 'Checking the server…' : `Last check at ${formatClock(check.at)}: ${RESULT[check.kind].toLowerCase()}, in ${formatMs(check.ms)}.`}
        </p>
        <Button variant="secondary" className="mt-3" icon={<RefreshCw aria-hidden className="size-5" />} loading={checking} disabled={checking} onClick={() => void run()}>
          Check again
        </Button>
        {history.length > 0 && (
          <>
            <h3 id="status-history" className="mt-5 font-sans text-[length:calc(18px*var(--text-scale))] font-semibold text-ink">Recent checks in this tab</h3>
            <ol aria-labelledby="status-history" className="mt-2 grid gap-1 text-ink-2">
              {history.map((h, i) => (
                <li key={`${h.at}-${i}`}>
                  {formatClock(h.at)}: {RESULT[h.kind]}, {formatMs(h.ms)}
                </li>
              ))}
            </ol>
            <p className="mt-2 text-secondary text-ink-3">Kept only in this tab’s memory, and gone when the tab closes.</p>
          </>
        )}
      </section>
    </div>
  );
}
