// Emergency card (/passport/emergency): the essentials on one small printable card: name, age,
// blood group, emergency contact, allergies, the emergency numbers (112, 108, 911), medicines taken and not confirmed, conditions and
// doctors. Built on this device from the live passport, so it opens without a connection.
// The QR is only ever that of an active link to the latest saved passport, and says which one.
import { ArrowLeft, Printer, QrCode as QrIcon, WifiOff } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '../components/Button';
import { EmergencyNumbers } from '../components/EmergencyNumbers';
import { ErrorPanel } from '../components/ErrorPanel';
import { Logo } from '../components/Logo';
import { QrCode } from '../components/QrCode';
import { SkeletonList } from '../components/Skeleton';
import { useProfile } from '../hooks/useContexts';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useServiceQuery } from '../hooks/useServiceQuery';
import { unresolvedText } from '../lib/changes';
import { ageFrom, formatDate, formatLocalDateTime } from '../lib/format';
import { qrLinkFor } from './passport/shareLinks';
import { usePassportOutputs } from './passport/usePassportOutputs';

export function EmergencyCardScreen() {
  useDocumentTitle('Emergency card');
  const { profile, prescribers, today } = useProfile();
  const p = profile!;
  const pid = p.id;
  const live = useServiceQuery((s) => s.passport.live(pid), [pid]);
  const snapshots = useServiceQuery((s) => s.passport.snapshots(pid), [pid]);
  const links = useServiceQuery((s) => s.sharing.list(pid), [pid]);
  const outputs = usePassportOutputs({ profileId: pid });

  const back = (
    <Link to="/passport" className="inline-flex min-h-11 items-center gap-2 font-semibold text-teal hover:text-teal-ink">
      <ArrowLeft aria-hidden className="size-5" />
      Passport
    </Link>
  );
  const passport = live.data;
  const ready = !live.loading && !live.error && !!passport;
  const latest = snapshots.data?.[0] ?? null;
  const qr = latest && links.data ? qrLinkFor(links.data, latest.id, null) : null;
  const age = ageFrom(p.birthYear, today);
  const allergies = !passport ? '' : passport.allergies.state === 'listed' ? passport.allergies.items.join('; ')
    : passport.allergies.state === 'none_known' ? 'No known allergies' : 'Not recorded';

  // The heading stays the same element while the card loads, so it is never swapped out.
  return (
    <div className="page-gutter py-6 md:py-12 print:p-0">
      <div data-print-hide className="flex flex-col gap-4 print:hidden">
        {back}
        <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
          <div className="max-w-2xl">
            <h1 className="text-page-sm md:text-page">Emergency card</h1>
            {ready && (
              <p className="mt-2 flex items-start gap-2 text-ink-2">
                <WifiOff aria-hidden className="mt-1 size-5 shrink-0 text-ink-3" />
                Built on this device from the passport as it is now, so it also opens without a connection. Print it, or keep it open on the phone.
              </p>
            )}
          </div>
          {ready && (
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button icon={<Printer aria-hidden className="size-5" />} onClick={() => window.print()}>Print the card</Button>
              {!qr && <Button variant="secondary" icon={<QrIcon aria-hidden className="size-5" />} onClick={() => void outputs.share()}>Add a QR code</Button>}
            </div>
          )}
        </div>
      </div>

      {live.loading ? <div className="mt-4"><SkeletonList count={2} label="Preparing the card" /></div>
        : !passport || live.error ? <ErrorPanel className="mt-6" title="The card could not be prepared" message={live.error?.message} onRetry={live.reload} />
        : (
      <article aria-label={`Emergency card for ${p.name}`} className="mx-auto mt-6 max-w-[560px] rounded-card border-2 border-red-line bg-surface p-5 shadow-card print:mt-0 print:max-w-[120mm] print:rounded-[4mm] print:p-[5mm] print:text-[8.5pt] print:shadow-none">
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-secondary font-semibold uppercase tracking-wide text-red-ink">Emergency health card</p>
            <p className="mt-1 text-[length:calc(24px*var(--text-scale))] font-semibold leading-tight text-ink print:text-[14pt]">{p.name}{age !== null ? `, ${age}` : ''}</p>
          </div>
          <Logo small withName={false} />
        </header>

        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 print:mt-2 print:gap-y-1.5">
          <div>
            <dt className="text-secondary font-semibold text-ink-3">Blood group</dt>
            <dd className="font-semibold text-ink">{p.bloodGroup || 'Not recorded'}</dd>
          </div>
          <div>
            <dt className="text-secondary font-semibold text-ink-3">Emergency contact</dt>
            <dd className="font-semibold text-ink">{p.emergencyContact || 'Not added'}</dd>
          </div>
          <div className="col-span-2 rounded-panel bg-red-tint px-3 py-2">
            <dt className="text-secondary font-semibold text-red-ink">Allergies</dt>
            <dd className="font-semibold text-ink">{allergies}</dd>
          </div>
          <div className="col-span-2">
            <dt className="text-secondary font-semibold text-ink-3">Emergency numbers</dt>
            <dd><EmergencyNumbers /></dd>
          </div>
          <div className="col-span-2">
            <dt className="text-secondary font-semibold text-ink-3">Medicines reported as taken</dt>
            <dd className="text-ink">
              {passport.currentMedicines.length ? (
                <ul>{passport.currentMedicines.map((m) => <li key={`${m.productName}-${m.instruction}`}><span className="font-semibold">{m.productName}</span>{m.instruction ? `: ${m.instruction}` : ''}</li>)}</ul>
              ) : 'None recorded'}
            </dd>
          </div>
          {(passport.unresolved ?? []).length > 0 && (
            <div className="col-span-2">
              <dt className="text-secondary font-semibold text-ink-3">On a prescription, not settled</dt>
              <dd className="text-ink">{passport.unresolved!.map(unresolvedText).join('; ')}</dd>
            </div>
          )}
          {passport.unconfirmed.length > 0 && (
            <div className="col-span-2">
              <dt className="text-secondary font-semibold text-ink-3">Current use not confirmed</dt>
              <dd className="text-ink">{passport.unconfirmed.map((u) => u.productName).join(', ')}</dd>
            </div>
          )}
          <div className="col-span-2">
            <dt className="text-secondary font-semibold text-ink-3">Conditions</dt>
            <dd className="text-ink">{passport.conditions.length ? passport.conditions.join(', ') : 'None recorded'}</dd>
          </div>
          <div className="col-span-2">
            <dt className="text-secondary font-semibold text-ink-3">Doctors</dt>
            <dd className="text-ink">{prescribers.length ? prescribers.map((d) => [d.name, d.specialty].filter(Boolean).join(', ')).join('; ') : 'None recorded'}</dd>
          </div>
        </dl>

        {qr && latest && (
          <div data-link-id={qr.id} className="mt-4 flex items-center gap-3 border-t border-line pt-3">
            <QrCode value={qr.url} label={`QR code for the link to passport ${latest.revision}`} className="size-24 shrink-0 print:size-[24mm]" />
            <p className="text-secondary text-ink-2">
              Scan for the full passport {latest.revision}, saved {formatDate(latest.passport.preparedOn)}. The link works until {formatLocalDateTime(qr.expiresAt)}.
            </p>
          </div>
        )}

        <footer className="mt-4 border-t border-line pt-2 text-[length:calc(12px*var(--text-scale))] text-ink-3 print:text-[7pt]">
          Prepared {formatDate(today)} from what was entered and confirmed. Not a clinical record.
        </footer>
      </article>
        )}
      {outputs.dialog}
    </div>
  );
}
