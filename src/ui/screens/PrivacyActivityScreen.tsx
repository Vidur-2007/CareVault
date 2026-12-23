// Privacy activity (/settings/activity): what left this device and when — Ask, cloud page reads,
// share links made and opened, and any Gmail imports from before Gmail import was removed. The log is
// kept on this device only, and holds no medical values, questions, record text, tokens or keys
// (contract/activity.ts).
import { ArrowLeft, Bot, FileScan, Link2, Mail, ScrollText, Trash2, Eye } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { activityText, type ActivityEntry, type ActivityKind } from '../../contract/activity';
import { Button } from '../components/Button';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { EmptyState } from '../components/EmptyState';
import { ErrorPanel } from '../components/ErrorPanel';
import { SkeletonList } from '../components/Skeleton';
import { useProfile } from '../hooks/useContexts';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useServiceAction } from '../hooks/useServiceAction';
import { useServiceQuery } from '../hooks/useServiceQuery';
import { formatLocalDateTime, formatLongDate, formatTime } from '../lib/format';

const ICONS: Record<ActivityKind, typeof Bot> = { ask: Bot, cloud_read: FileScan, share_created: Link2, share_opened: Eye, gmail_import: Mail };
const dayOf = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function PrivacyActivityScreen() {
  useDocumentTitle('Privacy activity');
  const { profiles } = useProfile();
  const log = useServiceQuery((s) => s.activity.list(), []);
  const clear = useServiceAction((s) => s.activity.clear(), { success: 'The activity log was cleared.' });
  const [asking, setAsking] = useState(false);
  const nameOf = (id: string | null) => (id ? profiles.find((p) => p.id === id)?.name ?? 'A person since deleted' : null);

  const days = new Map<string, ActivityEntry[]>();
  for (const e of log.data ?? []) days.set(dayOf(e.at), [...(days.get(dayOf(e.at)) ?? []), e]);

  return (
    <div className="mx-auto max-w-[820px] px-5 py-6 md:px-10 md:py-9">
      <Link to="/settings" className="inline-flex min-h-11 items-center gap-2 font-semibold text-teal hover:text-teal-ink">
        <ArrowLeft aria-hidden className="size-5" />
        Settings
      </Link>
      <h1 className="mt-2 section-title">What left this device</h1>
      <p className="mt-2 max-w-2xl text-ink-2">
        Each time something was sent off this device: questions to Ask, pages sent to the cloud reader, share links made and opened, and any earlier Gmail imports.
      </p>
      <p className="mt-1 max-w-2xl text-secondary text-ink-3">
        This list is kept on this device only. It holds the time, whose records and how many, never a medical value, a question, the text of a record, a link key, a token or a code.
      </p>

      <div className="mt-6">
        {log.loading ? <SkeletonList count={3} label="Loading the activity" />
          : log.error ? <ErrorPanel title="The activity could not be shown" message={log.error.message} onRetry={log.reload} />
          : days.size === 0 ? (
            <EmptyState icon={<ScrollText />} title="Nothing has left this device yet" level={2}>
              Everything has stayed on this device. Ask, cloud reading and share links are listed here when they are used.
            </EmptyState>
          ) : (
            <div className="flex flex-col gap-6">
              {[...days].map(([day, entries]) => (
                <section key={day} aria-labelledby={`day-${day}`}>
                  <h2 id={`day-${day}`} className="text-[length:calc(15px*var(--text-scale))] font-semibold uppercase tracking-wide text-ink-3">{formatLongDate(entries[0].at)}</h2>
                  <ul className="mt-2 flex flex-col gap-2">
                    {entries.map((e) => {
                      const { title, detail } = activityText(e, formatLocalDateTime);
                      const Icon = ICONS[e.kind];
                      const who = nameOf(e.profileId);
                      return (
                        <li key={e.id} className="flex gap-3 rounded-panel border border-line bg-surface px-4 py-3 shadow-card">
                          <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-ink-3" />
                          <div className="min-w-0">
                            <p className="font-semibold text-ink">
                              <time dateTime={e.at}>{formatTime(e.at)}</time> · {title}{who ? ` · ${who}` : ''}
                            </p>
                            <p className={e.ok ? 'text-ink-2' : 'text-red-ink'}>{detail}</p>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
              <Button variant="secondary" className="self-start" icon={<Trash2 aria-hidden className="size-5" />} onClick={() => setAsking(true)}>
                Clear the log
              </Button>
            </div>
          )}
      </div>

      <ConfirmDialog
        open={asking}
        title="Clear the activity log?"
        message="The list of what left this device is deleted from this device. Records, links and settings stay as they are."
        confirmLabel="Clear the log"
        tone="danger"
        pending={clear.pending}
        onCancel={() => setAsking(false)}
        onConfirm={async () => {
          await clear.run();
          setAsking(false);
          log.reload();
        }}
      />
    </div>
  );
}
