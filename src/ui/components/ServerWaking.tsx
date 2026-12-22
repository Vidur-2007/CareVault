// A notice while the site's server wakes up. On a free host the server sleeps when nobody uses it,
// and the installed app opens from its cache at once, before the server can answer. If the server
// has not answered within a few seconds, this says so, keeps asking, and goes away once it answers.
import { useEffect, useState } from 'react';
import { SERVER_WAKING } from './serverWake';


export interface ServerWakingProps {
  /** Resolves once the server answers; rejects if it did not. */
  check: () => Promise<void>;
  /** How long to wait before showing the notice. */
  delayMs?: number;
  /** How long to wait between tries after a failed one. */
  retryMs?: number;
  /** Tries before giving up quietly (the screens then show their own errors). */
  tries?: number;
}

export function ServerWaking({ check, delayMs = 3000, retryMs = 5000, tries = 40 }: ServerWakingProps) {
  const [waking, setWaking] = useState(false);

  useEffect(() => {
    let stopped = false;
    // Offline is a different problem, with its own messages.
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const timer = setTimeout(() => !stopped && setWaking(true), delayMs);
    void (async () => {
      for (let i = 0; i < tries && !stopped; i += 1) {
        try {
          await check();
          break;
        } catch {
          await new Promise((resolve) => setTimeout(resolve, retryMs));
        }
      }
      clearTimeout(timer);
      if (!stopped) setWaking(false);
    })();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [check, delayMs, retryMs, tries]);

  if (!waking) return null;
  return (
    <div role="status" className="fixed inset-x-0 top-0 z-[60] border-b border-amber-ink/30 bg-amber-tint px-4 py-3 text-center font-medium text-amber-ink shadow-card print:hidden">
      {SERVER_WAKING}
    </div>
  );
}
