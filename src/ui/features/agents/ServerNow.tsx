// What this site's server said it has, asked when the page opens (GET /api/health). The page shows
// the server's own answer, never what a deployment is expected to have.
import type { ServerState } from '../../lib/serverFeatures';

const yes = (on: boolean, what = 'On') => (on ? what : 'Off');

export function ServerNow({ state }: { state: ServerState }) {
  if (state.kind === 'checking') return <p role="status" className="text-ink-2">Asking this site’s server what it has…</p>;
  if (state.kind === 'down') {
    return (
      <p role="status" className="text-ink-2">
        The server did not answer (it may be starting up, or this device is offline), so what it has is not known. The examples in Try it
        below are only examples.
      </p>
    );
  }
  const f = state.features;
  const rows: [string, string][] = [
    ['Questions about the records', f.assistant ? `On, ${f.assistantModel === 'qwen' ? 'Qwen 7B on Modal' : f.assistantModel === 'gemini' ? 'Gemini' : 'a model'}${f.assistantBackup ? ', with a backup copy' : ''}` : 'Off: answered from the records on this device'],
    ['General health questions (Gemini)', yes(f.general, 'On')],
    ['Reading a hard photo in the cloud', f.cloudReading
      ? f.cloudReader === 'modal' ? 'On, Qwen3-VL 8B on Modal, only for a photo the family covers and agrees to send'
        : `On${f.cloudReader === 'gemini' ? ', Gemini' : ''}, only for a page the family agrees to send`
      : 'Off'],
    ['Share links', yes(f.shareStore)],
    ['Links that open only once', yes(f.shareOpenOnce)],
    ['AI access code', f.aiSignInNeeded ? 'Asked for before AI is used' : 'Not asked for'],
  ];
  return (
    <dl aria-label="This server now" className="grid gap-x-6 gap-y-2 sm:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="font-semibold text-ink">{label}</dt>
          <dd className="text-ink-2">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
