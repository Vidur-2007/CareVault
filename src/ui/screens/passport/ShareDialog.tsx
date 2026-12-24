// Share with a QR code (UI spec 4.11), bound to one snapshot: a visit share for a doctor. The patient
// chooses the reports (the last 12 months to start with) and sees the encrypted size against the
// server's limit, then how long the link lasts (10 minutes to 1 day, none chosen for them) and
// whether it opens once only; then the QR of the link just made, its expiry, when it was opened,
// Copy link, Turn off, and printing with that QR. The QR shown is the link chosen by id; the other
// links listed are those of the same snapshot only.
import { Copy, Link2, Printer, QrCode as QrIcon, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import type { ID, PassportSnapshot } from '../../../contract/types';
import { initialReportIds, reportsForVisit, SHARE_DURATIONS, shareableReports } from '../../../contract/visitShare';
import { Button } from '../../components/Button';
import { Checkbox } from '../../components/Checkbox';
import { CloudNotice } from '../../components/CloudNotice';
import { Dialog } from '../../components/Dialog';
import { QrCode } from '../../components/QrCode';
import { SegmentedControl } from '../../components/SegmentedControl';
import { toServiceError } from '../../hooks/toServiceError';
import { useCloudNotice, useProfile, useServices, useToast } from '../../hooks/useContexts';
import { useServiceAction } from '../../hooks/useServiceAction';
import { useServiceQuery } from '../../hooks/useServiceQuery';
import { cx } from '../../lib/cx';
import { formatLocalDateTime } from '../../lib/format';
import {
  copyText, linksOfSnapshot, openedText, REVOKE_LIMIT, sharedContents, SHARE_EXPLANATION, SHARE_UPLOAD_MESSAGE, snapshotTitle,
} from './shareLinks';
import { ReportPicker } from './ReportPicker';

/** Two columns on a short screen (at most 600 px tall) when the dialog is at least 28rem wide. */
const SIDE_BY_SIDE_WHEN_SHORT = '[@media(max-height:37.5rem)]:@md:grid-cols-2 [@media(max-height:37.5rem)]:@md:items-start';

export interface ShareDialogProps {
  open: boolean;
  onClose: () => void;
  /** The snapshot to share; null while it is being prepared. */
  snapshot: PassportSnapshot | null;
  /** Print this snapshot with the QR of this link. */
  onPrint: (linkId: string) => void;
}

export function ShareDialog({ open, onClose, snapshot, onPrint }: ShareDialogProps) {
  const services = useServices();
  const cloud = useCloudNotice();
  const toast = useToast();
  const { today } = useProfile();
  // How long the link lasts, in minutes: nothing is chosen until the patient chooses.
  const [minutes, setMinutes] = useState<string | null>(null);
  // Opens once only unless the person unticks it: a link sent on can then not be opened again.
  const [once, setOnce] = useState(true);
  const settings = useServiceQuery((s) => s.settings.get(), [], { enabled: open });
  const onceAvailable = settings.data?.shareOpenOnce === true;
  /** The reports chosen by the patient; null until they change the default choice. */
  const [chosen, setChosen] = useState<ID[] | null>(null);
  const [shownId, setShownId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const linkInputId = useId();
  const profileId = snapshot?.profileId ?? '';
  const links = useServiceQuery((s) => s.sharing.list(profileId), [profileId], { enabled: open && snapshot !== null });
  const documents = useServiceQuery((s) => s.documents.list(profileId), [profileId], { enabled: open && snapshot !== null });
  const visit = useServiceQuery((s) => s.visits.next(profileId), [profileId], { enabled: open && snapshot !== null });
  const reports = shareableReports(documents.data ?? []);
  // Until the patient changes it: the reports chosen for the planned visit, or else the last twelve months.
  // A visit that cannot be loaded counts as none planned, so the choice never waits forever.
  const loaded = documents.data !== undefined && (visit.data !== undefined || visit.error !== null);
  const picked = chosen ?? (loaded ? initialReportIds(documents.data!, today, visit.data ?? null) : null);
  const ids = picked ?? [];
  const size = useServiceQuery((s) => s.sharing.measure(snapshot!.id, ids), [snapshot?.id, ids.join(',')], { enabled: open && snapshot !== null && picked !== null });
  const tooLarge = !!size.data && size.data.chars > size.data.limit;
  const revoke = useServiceAction((s, id: string) => s.sharing.revoke(id), { success: 'The link is turned off' });

  const all = links.data ?? [];
  const shown = shownId ? all.find((l) => l.id === shownId) ?? null : null;
  const others = snapshot ? linksOfSnapshot(all, snapshot.id).filter((l) => l.id !== shownId) : [];

  const create = async () => {
    if (!snapshot) return;
    setUploading(true);
    setError(null);
    try {
      if (minutes === null) return;
      const link = await cloud.run(SHARE_UPLOAD_MESSAGE, () => services.sharing.create(snapshot.id, Number(minutes) / 60, ids, { once: onceAvailable && once }));
      setShownId(link.id);
      links.reload();
    } catch (err) {
      setError(toServiceError(err).message);
    } finally {
      setUploading(false);
    }
  };

  const copy = async (url: string) => {
    if (await copyText(url)) {
      toast.show({ message: 'Link copied', tone: 'success' });
    } else {
      (document.getElementById(linkInputId) as HTMLInputElement | null)?.select();
      toast.show({ message: 'Select the link and copy it.', tone: 'info' });
    }
  };

  const close = () => {
    setShownId(null);
    setError(null);
    setChosen(null);
    setMinutes(null);
    setOnce(true);
    onClose();
  };

  // Only the title row and the Create link action stay fixed; the explanation scrolls with the
  // choices, so a small screen with larger text still has room to make them.
  const footer = shown ? undefined : (
    <div className="flex w-full flex-col gap-3">
      {uploading && <CloudNotice message={SHARE_UPLOAD_MESSAGE} className="rounded-panel" />}
      {error && (
        <p role="alert" className="rounded-panel bg-red-tint px-4 py-3 text-red-ink">
          The link could not be created. {error}
        </p>
      )}
      <Button icon={<Link2 aria-hidden className="size-5" />} onClick={() => void create()} loading={uploading} disabled={!snapshot || picked === null || tooLarge || minutes === null} className="w-full sm:w-auto sm:self-end">
        Create link
      </Button>
    </div>
  );

  return (
    <Dialog open={open} onClose={uploading ? () => {} : close} title="Share with a QR code" description={SHARE_EXPLANATION} size="md" footer={footer} scrollDescription>
      <div className="flex flex-col gap-6 pb-1">
        <p className="font-semibold text-ink">{snapshot ? snapshotTitle(snapshot) : 'Preparing the passport…'}</p>

        {!shown ? (
          <>
            {snapshot && (
              <section aria-labelledby="share-contents-title">
                <h3 id="share-contents-title" className="text-[length:calc(17px*var(--text-scale))]">What the link shows</h3>
                <dl className="mt-2 max-h-[min(18rem,45dvh)] overflow-y-auto rounded-panel border border-line px-4 py-2" tabIndex={0} aria-labelledby="share-contents-title">
                  {sharedContents(snapshot.passport, ids.length).map((c) => (
                    <div key={c.label} className="border-b border-line py-2 last:border-0 sm:grid sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-3">
                      <dt className="text-secondary font-semibold text-ink-3">{c.label}</dt>
                      <dd className="text-ink [overflow-wrap:anywhere]">{c.value}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-2 text-secondary text-ink-3">Something should not be there? Change it on the passport first, then share again.</p>
              </section>
            )}
            {snapshot && picked !== null && (
              <ReportPicker reports={reports} chosen={picked} onChange={setChosen} visitAt={visit.data && reportsForVisit(documents.data ?? [], visit.data).length > 0 ? visit.data.at : null} size={size.loading ? null : size.data ?? null} />
            )}
            {/* On a short screen, as a phone in landscape, expiry and open-once sit side by side when the dialog is wide enough. */}
            <div className="@container">
              <div data-share-expiry className={cx('grid gap-6', onceAvailable && SIDE_BY_SIDE_WHEN_SHORT)}>
                <div>
                  <p className="mb-2 font-semibold text-ink">The link expires after</p>
                  <SegmentedControl
                    label="The link expires after"
                    value={minutes}
                    onChange={setMinutes}
                    options={SHARE_DURATIONS.map((d) => ({ value: `${d.minutes}`, label: d.label }))}
                  />
                  {minutes === null && <p className="mt-2 text-secondary text-ink-3">Choose how long the link can be opened.</p>}
                </div>
                {onceAvailable && (
                  <Checkbox
                    label="Can be opened only once"
                    description="The first person to press View passport on the link's page sees the passport. After that the link no longer opens, even before it expires. A preview of the link in a chat app does not use it up."
                    checked={once}
                    onChange={(e) => setOnce(e.target.checked)}
                  />
                )}
              </div>
            </div>
          </>
        ) : shown.revoked ? (
          <p role="status" className="rounded-panel bg-grey-tint px-4 py-3 text-ink-2">
            This link is turned off. Anyone who opens it now is told so. {REVOKE_LIMIT}
          </p>
        ) : (
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <div data-link-id={shown.id} className="shrink-0">
              <QrCode value={shown.url} label={`QR code for the link to ${snapshot ? snapshotTitle(snapshot) : 'the passport'}`} className="size-44 rounded-panel border border-line p-1" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-ink">Expires {formatLocalDateTime(shown.expiresAt)}</p>
              {openedText(shown, formatLocalDateTime, onceAvailable) && (
                <p className="mt-1 text-ink-2">{openedText(shown, formatLocalDateTime, onceAvailable)}.</p>
              )}
              <label htmlFor={linkInputId} className="mt-3 block text-secondary text-ink-3">Link</label>
              <input
                id={linkInputId}
                readOnly
                value={shown.url}
                onFocus={(e) => e.target.select()}
                className="mt-1 min-h-11 w-full rounded-button border border-line bg-surface-muted px-3 text-secondary text-ink"
              />
              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" icon={<Copy aria-hidden className="size-4" />} onClick={() => void copy(shown.url)}>Copy link</Button>
                <Button variant="secondary" size="sm" icon={<Printer aria-hidden className="size-4" />} onClick={() => onPrint(shown.id)}>Print with this QR code</Button>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Trash2 aria-hidden className="size-4" />}
                  onClick={() => void revoke.run(shown.id).then(() => links.reload())}
                  loading={revoke.pending}
                  className="!border-red-line !text-red-ink hover:!bg-red-tint"
                >
                  Turn off
                </Button>
              </div>
              <p className="mt-3 text-secondary text-ink-3">{REVOKE_LIMIT} Find this link again under Active links on the Passport page.</p>
            </div>
          </div>
        )}

        {others.length > 0 && (
          <section aria-labelledby="snapshot-links-title" className="border-t border-line pt-5">
            <h3 id="snapshot-links-title" className="text-[length:calc(17px*var(--text-scale))]">Other active links to this passport</h3>
            <ul className="mt-3 flex flex-col gap-2">
              {others.map((l) => (
                <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 rounded-panel bg-surface-muted px-4 py-2">
                  <span className="text-ink">
                    Expires {formatLocalDateTime(l.expiresAt)}
                    {openedText(l, formatLocalDateTime, onceAvailable) && <span className="block text-secondary text-ink-3">{openedText(l, formatLocalDateTime, onceAvailable)}.</span>}
                  </span>
                  <Button size="sm" variant="quiet" icon={<QrIcon aria-hidden className="size-4" />} onClick={() => setShownId(l.id)}>
                    Show its QR code
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Dialog>
  );
}
