// Emergency card (/passport/emergency): the essentials on one small printable card: name, age,
// blood group, allergies, the emergency numbers (112, 108, 911) and the emergency contact as large
// call rows (tel: links: the phone offers the call, nothing dials by itself), then medicines taken
// and not confirmed, conditions and doctors. Built on this device from the live passport, so it
// opens without a connection.
// The QR is only ever that of an active link to the latest saved passport, and says which one.
import { ArrowLeft, Phone, Printer, QrCode as QrIcon, WifiOff } from 'lucide-react';
import { Link } from 'react-router';
import { EMERGENCY_NUMBERS } from '../../contract/askSafety';
import { Button } from '../components/Button';
import { ErrorPanel } from '../components/ErrorPanel';
import { Logo } from '../components/Logo';
import { QrCode } from '../components/QrCode';
import { SkeletonList } from '../components/Skeleton';
import { useProfile } from '../hooks/useContexts';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useServiceQuery } from '../hooks/useServiceQuery';
import { unresolvedText } from '../lib/changes';
import { cx } from '../lib/cx';
import { ageFrom, formatDate, formatLocalDateTime } from '../lib/format';
import { telHref } from './ask/askText';
import { allergiesText, allergyFindings, passportFindings } from '../../contract/safetyFindings';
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
  const allergies = !passport ? '' : allergiesText(passport.allergies);
  // Allergy conflicts in full; the other findings are counted, and listed on the passport.
  const findings = passport ? passportFindings(passport) : [];
  const allergyConflicts = allergyFindings(findings);
  const others = findings.length - allergyConflicts.length;

  const contact = p.emergencyContact?.trim() || null;
  const contactHref = telHref(contact);

  // The heading stays the same element while the card loads, so it is never swapped out.
  // On screen the card is two parts with Print and QR between them: what is needed first (who,
  // allergies, the numbers to call, the emergency contact), then the medicines and the rest. In
  // print the two parts are one small card and the controls are hidden.
  return (
    <div className="page-gutter py-6 md:py-12 print:p-0">
      <div data-print-hide className="flex flex-col gap-4 print:hidden">
        {back}
        <div className="max-w-2xl">
          <h1 className="text-page-sm md:text-page">Emergency card</h1>
          {ready && (
            <p className="mt-2 flex items-start gap-2 text-ink-2">
              <WifiOff aria-hidden className="mt-1 size-5 shrink-0 text-ink-3" />
              Built on this device from the passport as it is now, so it also opens without a connection. Print it, or keep it open on the phone.
            </p>
          )}
        </div>
      </div>

      {live.loading ? <div className="mt-4"><SkeletonList count={2} label="Preparing the card" /></div>
        : !passport || live.error ? <ErrorPanel className="mt-6" title="The card could not be prepared" message={live.error?.message} onRetry={live.reload} />
        : (
      <article aria-label={`Emergency card for ${p.name}`} className="mx-auto mt-6 flex max-w-[560px] flex-col gap-4 print:mt-0 print:block print:max-w-[120mm] print:rounded-[4mm] print:border-2 print:border-red-line print:bg-surface print:p-[5mm] print:text-[8.5pt]">
        <div className="rounded-card border-2 border-red-line bg-surface p-5 shadow-card print:rounded-none print:border-0 print:p-0 print:shadow-none">
          <header className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-secondary font-semibold uppercase tracking-wide text-red-ink">Emergency health card</p>
              <p className="mt-1 text-[length:calc(24px*var(--text-scale))] font-semibold leading-tight text-ink print:text-[14pt]">{p.name}{age !== null ? `, ${age}` : ''}</p>
            </div>
            <Logo small withName={false} />
          </header>

          <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 print:mt-2 print:gap-y-1.5">
            <div className="col-span-2">
              <dt className="text-secondary font-semibold text-ink-3">Blood group</dt>
              <dd className="font-semibold text-ink">{p.bloodGroup || 'Not recorded'}</dd>
            </div>
            <div className="col-span-2 rounded-panel bg-red-tint px-3 py-2">
              <dt className="text-secondary font-semibold text-red-ink">Allergies</dt>
              <dd className="font-semibold text-ink">{allergies}</dd>
            </div>
            {allergyConflicts.length > 0 && (
              <div className="col-span-2 rounded-panel border-2 border-red-line px-3 py-2">
                <dt className="text-secondary font-semibold text-red-ink">Medicines and a recorded allergy</dt>
                {allergyConflicts.map((f) => (
                  <dd key={f.title} className="mt-1 text-ink"><span className="font-semibold">{f.title}.</span> {f.body}</dd>
                ))}
              </div>
            )}
            {others > 0 && (
              <div className="col-span-2">
                <dt className="sr-only">Other safety findings</dt>
                <dd className="text-ink">
                  {others === 1 ? '1 other safety finding' : `${others} other safety findings`}{' '}
                  <span className="text-ink-2">(listed on the passport).</span>
                </dd>
              </div>
            )}
          </dl>

          <section aria-labelledby="numbers-title" className="mt-4 print:mt-1.5">
            <h2 id="numbers-title" className="text-secondary font-semibold text-ink-3">Emergency numbers</h2>
            <ul aria-labelledby="numbers-title" className="mt-2 flex flex-col gap-2 print:mt-0 print:flex-row print:flex-wrap print:gap-x-4 print:gap-y-0">
              {EMERGENCY_NUMBERS.map((n, i) => (
                <li key={n.number}>
                  {/* The whole row is the link; tapping it only offers the call, it never dials by itself. */}
                  <a
                    href={`tel:${n.number}`}
                    className={cx(
                      'flex min-h-12 w-full items-center justify-between gap-3 rounded-button border-2 px-4 py-2',
                      'print:min-h-0 print:w-auto print:justify-start print:gap-1 print:rounded-none print:border-0 print:bg-transparent print:p-0',
                      i === 0 ? 'border-red-ink bg-red-ink text-white hover:brightness-110' : 'border-red-line bg-surface text-red-ink hover:bg-red-tint',
                    )}
                  >
                    <span className="flex shrink-0 items-center gap-2 text-[length:calc(19px*var(--text-scale))] font-semibold print:text-[length:inherit] print:text-red-ink">
                      <Phone aria-hidden className="size-5 shrink-0 print:hidden" />
                      <span><span className="print:hidden">Call </span>{n.number}</span>
                    </span>{' '}
                    <span className={cx('min-w-0 text-right text-secondary print:text-left print:text-[length:inherit] print:text-ink-2', i === 0 ? 'text-white' : 'text-red-ink')}>{n.label}</span>
                  </a>
                </li>
              ))}
            </ul>
          </section>

          <div className="mt-4 border-t border-line pt-3 print:mt-1.5 print:border-0 print:pt-0">
            {contactHref ? (
              <a
                href={contactHref}
                aria-label={`Call the emergency contact, ${contact}`}
                className="flex min-h-12 w-full items-center justify-between gap-3 rounded-button border-2 border-red-line bg-surface px-4 py-2 hover:bg-red-tint print:min-h-0 print:rounded-none print:border-0 print:p-0"
              >
                <span className="min-w-0">
                  <span className="block text-secondary font-semibold text-ink-3">Emergency contact</span>
                  <span className="block break-words font-semibold text-ink">{contact}</span>
                </span>
                <span aria-hidden className="flex shrink-0 items-center gap-1.5 font-semibold text-red-ink print:hidden">
                  <Phone className="size-5" />
                  Call
                </span>
              </a>
            ) : (
              <p>
                <span className="block text-secondary font-semibold text-ink-3">Emergency contact</span>
                <span className="block break-words font-semibold text-ink">{contact ?? 'Not added'}</span>
              </p>
            )}
          </div>
        </div>

        <div data-print-hide className="grid gap-2 min-[360px]:grid-flow-col min-[360px]:auto-cols-fr print:hidden">
          <Button variant="secondary" icon={<Printer aria-hidden className="size-5" />} onClick={() => window.print()}>Print the card</Button>
          {!qr && <Button variant="secondary" icon={<QrIcon aria-hidden className="size-5" />} onClick={() => void outputs.share()}>Add a QR code</Button>}
        </div>

        <div className="rounded-card border border-line bg-surface p-5 shadow-card print:mt-2 print:rounded-none print:border-0 print:p-0 print:shadow-none">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 print:gap-y-1.5">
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
        </div>
      </article>
        )}
      {outputs.dialog}
    </div>
  );
}
