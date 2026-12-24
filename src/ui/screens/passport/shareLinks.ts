// Share links and the QR (UI spec 4.11, overview 9.7). The QR printed or shown for a passport is
// always the QR of a link to that exact snapshot. A link is never picked from a list by expiry (the
// v1 privacy bug): it is chosen by id, or among the links of that snapshot by when it was made.
import { passportFindings } from '../../../contract/safetyFindings';
import { asNeededOnly, onGrid } from '../../../contract/schedule';
import type { PassportSnapshot, ShareLink } from '../../../contract/types';
import { formatDate } from '../../lib/format';

export const SHARE_EXPLANATION = 'The passport and the reports you choose are encrypted on this device, and only that encrypted copy is kept on the CareVault server until the link expires. Original photos and PDFs stay on this phone. Anyone who has the link can read it, including anyone it is forwarded to.';
/** What turning a link off can and cannot do. */
export const REVOKE_LIMIT = 'Turning a link off cannot take back what someone already saw or saved.';

/** What the link shows, item by item, in the order of the page: read before the link is made. */
export function sharedContents(p: PassportSnapshot['passport'], reports: number | null = null): { label: string; value: string }[] {
  const out: { label: string; value: string }[] = [
    { label: 'Patient', value: `${p.patientName}${p.patientAge !== null ? `, ${p.patientAge}` : ''}` },
    { label: 'Emergency contact', value: p.emergencyContact ?? 'Not added' },
    { label: 'Prepared by', value: p.preparedBy },
  ];
  const add = (label: string, items: string[]) => {
    if (items.length) out.push({ label, value: items.join(', ') });
  };
  if (p.visit) add('Next visit', [`${p.visit.prescriberName}, ${formatDate(p.visit.at)}`]);
  out.push({ label: 'Allergies', value: p.allergies.state === 'listed' ? p.allergies.items.join(', ') : p.allergies.state === 'none_known' ? 'No known allergies' : 'Not recorded' });
  out.push({ label: 'Medicines reported as taken', value: p.currentMedicines.map((m) => m.productName).join(', ') || 'None' });
  if (p.currentMedicines.length > 0) {
    const onWeek = p.currentMedicines.filter((m) => onGrid(m.schedule)).length;
    const whenNeeded = p.currentMedicines.filter((m) => asNeededOnly(m.schedule)).map((m) => m.productName);
    const notConfirmed = p.currentMedicines.filter((m) => !onGrid(m.schedule) && !asNeededOnly(m.schedule)).map((m) => m.productName);
    out.push({
      label: 'Week schedule',
      value: [
        `${onWeek} ${onWeek === 1 ? 'medicine' : 'medicines'} on the week`,
        `only when needed: ${whenNeeded.join(', ') || 'none'}`,
        ...(notConfirmed.length ? [`times not confirmed: ${notConfirmed.join(', ')}`] : []),
      ].join('; '),
    });
  }
  add('On a prescription, not settled', (p.unresolved ?? []).map((u) => `${u.label} (${u.reason})`));
  add('Current use not confirmed', p.unconfirmed.map((u) => u.productName));
  add('Conditions', p.conditions);
  add('Procedures', p.procedures);
  // Every safety finding, allergy conflicts first: the same list the shared page shows.
  const findings = passportFindings(p);
  if (findings.length) out.push({ label: 'Safety findings', value: findings.map((f) => (f.kind === 'not_checked' ? `${f.title}: not checked` : f.title)).join('; ') });
  add('Recent changes', p.recentChanges.length ? [`${p.recentChanges.length} in the last 90 days`] : []);
  add('Questions for the doctor', p.questions);
  if (reports === null) {
    add('Report names', p.documents.map((d) => d.title));
    out.push({ label: 'Original files', value: 'Not included. Only the names of the reports are listed.' });
    return out;
  }
  out.push({ label: 'Visit brief', value: 'Questions, changes in the last 90 days and the latest test results' });
  out.push({
    label: 'Reports',
    value: reports === 0 ? 'None chosen' : `${reports === 1 ? '1 report' : `${reports} reports`}, with the values read from them and checked, and test results over time`,
  });
  out.push({ label: 'Original files', value: 'Not included. Photos and PDFs stay on this phone.' });
  return out;
}
export const SHARE_UPLOAD_MESSAGE = 'Uploading the encrypted passport';

/** "Opened 14 Nov 2026, 10:32", "Not opened yet", or nothing when the server does not say. */
export function openedText(link: Pick<ShareLink, 'openedAt' | 'once'>, format: (iso: string) => string, tracked: boolean): string | null {
  if (link.openedAt) return `Opened ${format(link.openedAt)}${link.once ? '. It no longer opens' : ''}`;
  return tracked ? (link.once ? 'Not opened yet. It opens once only' : 'Not opened yet') : null;
}

export const isActive = (link: ShareLink, now: number = Date.now()) => !link.revoked && Date.parse(link.expiresAt) > now;

/** The active links of one snapshot, newest first. Links of other snapshots never appear. */
export function linksOfSnapshot(links: ShareLink[], snapshotId: string, now: number = Date.now()): ShareLink[] {
  return links
    .filter((l) => l.snapshotId === snapshotId && isActive(l, now))
    .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}

/**
 * The link whose QR goes on this snapshot: the one asked for by id when it belongs to this snapshot
 * and is active, otherwise the newest active link of this snapshot, otherwise none.
 */
export function qrLinkFor(links: ShareLink[], snapshotId: string, preferredId: string | null, now: number = Date.now()): ShareLink | null {
  const own = linksOfSnapshot(links, snapshotId, now);
  return (preferredId ? own.find((l) => l.id === preferredId) : undefined) ?? own[0] ?? null;
}

/** "Passport 3 · prepared 14 Nov 2026". */
export const snapshotTitle = (s: Pick<PassportSnapshot, 'revision' | 'passport'>) =>
  `${s.revision ? `Passport ${s.revision}` : 'Passport'} · prepared ${formatDate(s.passport.preparedOn)}`;

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
