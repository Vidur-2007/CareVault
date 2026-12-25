// This device: whether the browser keeps the records, and deleting one person or everything. A
// deletion turns the share links off first; when that cannot be done, the user chooses what to do.
import { forgetFeatureData } from '../../features/forget';
import { forgetLocalData } from './forgetLocal';
import { loadReminders, saveReminders } from '../../lib/doseReminders';
import { forgetPush } from '../../lib/push';
import { HardDrive, Trash2 } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router';
import type { Profile } from '../../../contract/types';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { toServiceError } from '../../hooks/toServiceError';
import { useProfile, useServices, useToast } from '../../hooks/useContexts';
import { useServiceAction } from '../../hooks/useServiceAction';
import { useServiceQuery } from '../../hooks/useServiceQuery';
import { isIosTab } from '../../lib/device';
import { offline, OFFLINE_TEXT } from '../../lib/offline';

type Target = { who: Profile } | { who: 'everyone' };

export function DeviceSection() {
  const services = useServices();
  const toast = useToast();
  const navigate = useNavigate();
  const { profiles, profile } = useProfile();
  const storage = useServiceQuery((s) => s.device.storage(), []);
  const keep = useServiceAction((s) => s.device.keepStorage(), {
    success: (r) => (r.persisted ? 'This browser will keep the records.' : null),
    errorPrefix: 'The browser could not be asked',
  });
  const [refused, setRefused] = useState(false);

  const [target, setTarget] = useState<Target | null>(null);
  const [linksLeft, setLinksLeft] = useState(false); // the links could not be turned off
  // What went wrong, as the services said it: the connection only when nothing answered.
  const [linksWhy, setLinksWhy] = useState('');
  const [deleting, setDeleting] = useState(false);

  const ask = (t: Target) => {
    setLinksLeft(false);
    setTarget(t);
  };

  const remove = async () => {
    if (!target) return;
    setDeleting(true);
    const person = target.who === 'everyone' ? null : target.who;
    try {
      const opts = { leaveLinks: linksLeft };
      // Their records' ids, read first: what was kept in this tab about them is found by them.
      const documentIds = person ? await services.documents.list(person.id).then((ds) => ds.map((d) => d.id), () => []) : [];
      if (person) await services.profiles.remove(person.id, opts);
      else {
        await services.device.eraseAll(opts);
        // Push reminders: the server's copy goes too (tried again later when offline).
        void forgetPush();
        saveReminders({ ...loadReminders(), on: false });
      }
      forgetFeatureData(person ? person.id : null);
      forgetLocalData(person ? person.id : null, documentIds);
      setTarget(null);
      toast.show({ message: person ? `${person.name} and their records were deleted from this device.` : 'Everything was deleted from this device.', tone: 'success' });
      // Never slide silently onto another person's records: the next one is chosen.
      if (!person || profiles.length <= 1) void navigate('/welcome');
      else if (person.id === profile?.id) void navigate('/profiles');
    } catch (err) {
      const e = toServiceError(err);
      if (e.code === 'network' && !linksLeft) { setLinksWhy(e.message); setLinksLeft(true); }
      else {
        setTarget(null);
        toast.show({ message: `Nothing was deleted. ${e.message}`, tone: 'error' });
      }
    } finally {
      setDeleting(false);
    }
  };

  const name = target && target.who !== 'everyone' ? target.who.name : null;
  const persisted = storage.data?.persisted;

  return (
    <section aria-labelledby="device-title">
      <h2 id="device-title" className="flex items-center gap-2 font-sans text-card-sm font-semibold md:text-card">
        <HardDrive aria-hidden className="size-6 shrink-0 text-ink-3" />
        This device
      </h2>

      <h3 className="mt-4 text-[length:calc(18px*var(--text-scale))]">Keeping the records</h3>
      <p className="mt-2 text-ink-2" role="status">
        {storage.loading
          ? 'Asking the browser…'
          : persisted
            ? 'This browser keeps the records when space runs low.'
            : persisted === false
              ? 'This browser may clear the records when space runs low.'
              : 'This browser does not say if it keeps the records.'}{' '}
        {!storage.loading && 'Only a backup survives a lost phone.'}
      </p>
      {persisted === false && (
        <>
          <Button
            variant="secondary"
            className="mt-3"
            loading={keep.pending}
            onClick={async () => {
              const r = await keep.run();
              if (r) setRefused(r.persisted !== true);
              storage.reload();
            }}
          >
            Ask the browser to keep them
          </Button>
          {refused && <p role="status" className="mt-2 text-secondary text-ink-2">The browser said no for now. Save a backup.</p>}
        </>
      )}
      {isIosTab() && (
        <p className="mt-3 rounded-panel bg-amber-tint p-4 text-ink">
          Safari can clear sites left unopened. Save a backup, then Share › Add to Home Screen and restore it there.
        </p>
      )}

      <OfflineUse />

      <h3 className="mt-6 text-[length:calc(18px*var(--text-scale))]">Delete from this device</h3>
      <p className="mt-2 text-ink-2">
        Also turns off share links. Backups kept elsewhere are not touched.
      </p>
      <ul aria-label="People on this device" className="mt-3 flex flex-col gap-2">
        {profiles.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-panel bg-surface-muted px-4 py-3">
            <span className="min-w-0 break-words text-ink">{p.name}</span>
            <Button size="sm" variant="secondary" className="!border-red-line !text-red-ink hover:!bg-red-tint" aria-label={`Delete ${p.name}`} onClick={() => ask({ who: p })}>
              Delete
            </Button>
          </li>
        ))}
      </ul>
      <Button variant="secondary" className="mt-4 !border-red-line !text-red-ink hover:!bg-red-tint" icon={<Trash2 aria-hidden className="size-5" />} onClick={() => ask({ who: 'everyone' })}>
        Delete everything
      </Button>

      <ConfirmDialog
        open={target !== null}
        title={linksLeft ? 'The share links are still on' : name ? `Delete ${name}?` : 'Delete everything on this device?'}
        message={
          linksLeft
            ? `${linksWhy} Try again, or delete now: a link then keeps working until it expires.`
            : `${name ? `Every record, medicine and saved passport of ${name}` : 'Every person, record, medicine and saved passport'} will be deleted from this device. This cannot be undone. If you may need them again, save a backup first.`
        }
        confirmLabel={linksLeft ? 'Delete and leave the links' : name ? `Delete ${name}` : 'Delete everything'}
        cancelLabel="Keep"
        tone="danger"
        pending={deleting}
        onCancel={() => setTarget(null)}
        onConfirm={() => void remove()}
      />
    </section>
  );
}


/** Whether the app is kept on this device for use without a connection (src/ui/lib/offline.ts). */
function OfflineUse() {
  const control = offline();
  const status = useSyncExternalStore(control.subscribe, control.status);
  return (
    <>
      <h3 className="mt-6 text-[length:calc(18px*var(--text-scale))]">Offline use</h3>
      <p className="mt-2 text-ink-2" role="status">{OFFLINE_TEXT[status]}</p>
      {status === 'failed' && (
        <Button variant="secondary" className="mt-3" onClick={() => control.retry()}>Try again now</Button>
      )}
    </>
  );
}
