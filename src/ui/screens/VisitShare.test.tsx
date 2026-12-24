import '../test/configureTesting';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IDS } from '../../contract/fixtures/sampleCase';
import type { CareVaultServices } from '../../contract/services';
import { ServiceError, type DocumentRecord, type LabResult, type Prescriber, type PrescriptionLine, type ShareLink } from '../../contract/types';
import { buildSharedReports, defaultReportIds, initialReportIds, LINK_USED_MESSAGE, sealedChars, shareableReports, sizeText } from '../../contract/visitShare';
import { App } from '../app/App';
import { routes } from '../app/routes';
import { createMockServicesV2 } from '../mock/v2/createMockServicesV2';
import { sharedContents, SHARE_EXPLANATION } from './passport/shareLinks';
import { reportSummary, resultsOf } from './share/visitShareText';

const make = () => createMockServicesV2({ delayMs: 0, fail: () => null });
function renderAt(path: string, services: CareVaultServices) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App services={services} router={router} />);
  return router;
}
const sharePath = (link: ShareLink) => { const u = new URL(link.url); return `${u.pathname}${u.hash}`; };
const TODAY = '2026-11-14';

afterEach(() => {
  localStorage.removeItem('cv.profileId');
});

async function openDialog(s: CareVaultServices) {
  renderAt('/passport', s);
  await userEvent.click(await screen.findByRole('button', { name: 'Share with QR' }));
  const dialog = await screen.findByRole('dialog', { name: 'Share with a QR code' });
  await within(dialog).findByText(/KB of 200 KB/);
  return dialog;
}

describe('choosing the reports', () => {
  it('starts with the reports chosen for the planned visit, newest first, and the link takes exactly the ones left ticked', async () => {
    const s = make();
    const create = vi.spyOn(s.sharing, 'create');
    const dialog = await openDialog(s);
    const documents = await s.documents.list(IDS.ramesh);
    const all = shareableReports(documents);
    const visit = (await s.visits.next(IDS.ramesh))!;
    const defaults = initialReportIds(documents, TODAY, visit);
    // The sample visit has the lipid profile and the ECG chosen, newest first.
    expect(defaults).toEqual(all.filter((d) => visit.sharedDocumentIds.includes(d.id)).map((d) => d.id));
    expect(defaults.map((id) => all.find((d) => d.id === id)!.title)).toEqual(['Lipid profile', 'ECG report']);
    expect(within(dialog).getByText(/^The reports chosen for the visit on 18 Nov 2026 are ticked\./)).toBeInTheDocument();

    const group = within(dialog).getByRole('group', { name: 'Reports to include' });
    const boxes = within(group).getAllByRole('checkbox');
    expect(boxes.map((b) => b.closest('div')!.textContent)).toEqual(all.map((d) => expect.stringContaining(d.title)));
    expect(boxes.filter((b) => (b as HTMLInputElement).checked)).toHaveLength(defaults.length);
    expect(within(dialog).getByText(new RegExp(`^${defaults.length} reports? chosen`))).toBeInTheDocument();

    // Remove the first chosen report: one fewer, and the size goes down.
    const before = await s.sharing.measure((await s.passport.snapshot(IDS.ramesh, 'share')).id, defaults);
    const first = all.find((d) => d.id === defaults[0])!;
    await userEvent.click(within(group).getByRole('checkbox', { name: first.title }));
    await within(dialog).findByText(new RegExp(`^${defaults.length - 1} reports? chosen`));
    const after = await s.sharing.measure((await s.passport.snapshot(IDS.ramesh, 'share')).id, defaults.slice(1));
    expect(after.chars).toBeLessThan(before.chars);
    await within(dialog).findByText(new RegExp(sizeText(after.chars)));

    // "What the link shows" counts them too.
    expect(within(dialog).getByText(/^\d+ reports?, with the values read from them/)).toHaveTextContent(new RegExp(`^${defaults.length - 1} report`));

    await userEvent.click(within(dialog).getByRole('radio', { name: '1 day' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create link' }));
    await waitFor(() => expect(create).toHaveBeenCalledWith(expect.any(String), 24, defaults.slice(1), { once: true }));
  });

  it('with no visit planned, the last 12 months are ticked', async () => {
    localStorage.setItem('cv.profileId', IDS.lakshmi);
    const s = make();
    expect(await s.visits.next(IDS.lakshmi)).toBeNull();
    const dialog = await openDialog(s);
    const documents = await s.documents.list(IDS.lakshmi);
    const defaults = defaultReportIds(documents, TODAY);
    expect(initialReportIds(documents, TODAY, null)).toEqual(defaults);
    expect(within(dialog).getByText(/^The last 12 months are ticked\./)).toBeInTheDocument();
    const group = within(dialog).getByRole('group', { name: 'Reports to include' });
    const ticked = within(group).getAllByRole('checkbox').filter((b) => (b as HTMLInputElement).checked);
    expect(ticked.map((b) => b.getAttribute('aria-label') ?? b.closest('div')!.textContent)).toEqual(
      defaults.map((id) => expect.stringContaining(documents.find((d) => d.id === id)!.title)),
    );
  });

  it('with a visit planned but no reports chosen for it, the last 12 months are ticked', async () => {
    const s = make();
    const visit = (await s.visits.next(IDS.ramesh))!;
    await s.visits.setSharedDocuments(visit.id, []);
    const dialog = await openDialog(s);
    const defaults = defaultReportIds(await s.documents.list(IDS.ramesh), TODAY);
    expect(within(dialog).getByText(/^The last 12 months are ticked\./)).toBeInTheDocument();
    expect(within(dialog).getByText(new RegExp(`^${defaults.length} reports? chosen`))).toBeInTheDocument();
  });

  it('None leaves the passport and the visit brief only; All takes every report', async () => {
    const s = make();
    const dialog = await openDialog(s);
    await userEvent.click(within(dialog).getByRole('button', { name: 'None' }));
    await within(dialog).findByText(/^0 reports chosen/);
    expect(within(dialog).getByText('None chosen')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'All' }));
    const all = shareableReports(await s.documents.list(IDS.ramesh));
    await within(dialog).findByText(new RegExp(`^${all.length} reports chosen`));
  });
});

describe('the size check', () => {
  it('over the limit, the patient is told before the link is made and cannot make it', async () => {
    const s = make();
    const create = vi.spyOn(s.sharing, 'create');
    vi.spyOn(s.sharing, 'measure').mockImplementation(async (_id, ids) => ({ chars: ids.length > 1 ? 300 * 1024 : 50 * 1024, limit: 200 * 1024, reports: ids.length }));
    const dialog = await openDialog(s);
    const status = await within(dialog).findByText(/Too large for one link: remove some reports/);
    expect(status).toHaveTextContent('300 KB of 200 KB');
    expect(within(dialog).getByRole('button', { name: 'Create link' })).toBeDisabled();

    // Removing reports until it fits makes the link possible again.
    await userEvent.click(within(dialog).getByRole('button', { name: 'None' }));
    await within(dialog).findByText(/50 KB of 200 KB/);
    expect(within(dialog).queryByText(/Too large/)).toBeNull();
    await userEvent.click(within(dialog).getByRole('radio', { name: '1 day' }));
    expect(within(dialog).getByRole('button', { name: 'Create link' })).toBeEnabled();
    expect(create).not.toHaveBeenCalled();
  });

  it('the size is the exact length of the encrypted text: JSON in UTF-8, the 16-byte tag, base64url', () => {
    expect(sealedChars('')).toBe(Math.ceil(((2 + 16) * 4) / 3));
    expect(sealedChars({ a: 'é' })).toBe(Math.ceil(((new TextEncoder().encode('{"a":"é"}').length + 16) * 4) / 3));
    expect(sizeText(84 * 1024)).toBe('84 KB of 200 KB');
  });
});

describe('the layout on small screens', () => {
  it('only the title row and Create link stay fixed; the explanation scrolls with every choice', async () => {
    const s = make();
    const create = vi.spyOn(s.sharing, 'create');
    const dialog = await openDialog(s);
    const header = dialog.querySelector<HTMLElement>('[data-dialog-header]')!;
    const body = dialog.querySelector<HTMLElement>('[data-dialog-body]')!;
    const footer = dialog.querySelector<HTMLElement>('[data-dialog-footer]')!;

    // The fixed header is short: the title and the close button, nothing else.
    expect(within(header).getByRole('heading', { name: 'Share with a QR code' })).toBeInTheDocument();
    expect(within(header).getByRole('button', { name: 'Close' })).toBeInTheDocument();
    expect(header).not.toHaveTextContent(SHARE_EXPLANATION);

    // One scrolling body holds the explanation, the patient, what is shared, the reports, the expiry and open-once.
    expect(body).toHaveClass('overflow-y-auto', 'min-h-0', 'flex-1');
    expect(body).toHaveTextContent(SHARE_EXPLANATION);
    expect(dialog).toHaveAccessibleDescription(SHARE_EXPLANATION);
    expect(within(body).getByText('Passport 1 · prepared 14 Nov 2026')).toBeInTheDocument();
    const contents = within(body).getByRole('region', { name: 'What the link shows' });
    expect(within(contents).getByText('Patient')).toBeInTheDocument();
    expect(within(body).getByRole('group', { name: 'Reports to include' })).toBeInTheDocument();
    expect(within(body).getByRole('radiogroup', { name: 'The link expires after' })).toBeInTheDocument();
    expect(within(body).getByRole('checkbox', { name: /Can be opened only once/ })).toBeInTheDocument();
    // On a short screen, as in landscape, expiry and open-once can sit side by side when the dialog is wide enough.
    expect(body.querySelector('[data-share-expiry]')).toHaveClass('[@media(max-height:37.5rem)]:@md:grid-cols-2');

    // The footer holds Create link, out of the scrolling body, and it waits for a duration.
    const button = within(footer).getByRole('button', { name: 'Create link' });
    expect(body).not.toContainElement(button);
    for (const r of within(body).getAllByRole('radio')) expect(r).not.toBeChecked();
    expect(button).toBeDisabled();
    expect(create).not.toHaveBeenCalled();
    await userEvent.click(within(body).getByRole('radio', { name: '30 minutes' }));
    expect(button).toBeEnabled();
    expect(create).not.toHaveBeenCalled();
  });
});

describe('the expiry', () => {
  it('offers 10 minutes to 1 day, with none chosen until the patient chooses', async () => {
    const s = make();
    const create = vi.spyOn(s.sharing, 'create');
    const dialog = await openDialog(s);
    expect(within(dialog).getAllByRole('radio').map((r) => r.textContent)).toEqual(['10 minutes', '30 minutes', '1 hour', '1 day']);
    // Never longer than a day.
    expect(within(dialog).queryByRole('radio', { name: '3 days' })).toBeNull();
    expect(within(dialog).queryByRole('radio', { name: '7 days' })).toBeNull();
    for (const r of within(dialog).getAllByRole('radio')) expect(r).not.toBeChecked();
    // The first choice can still be reached with Tab.
    expect(within(dialog).getByRole('radio', { name: '10 minutes' })).toHaveAttribute('tabindex', '0');
    expect(within(dialog).getByText('Choose how long the link can be opened.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Create link' })).toBeDisabled();
    // Opens once only to start with, where the server can do it.
    expect(within(dialog).getByRole('checkbox', { name: /Can be opened only once/ })).toBeChecked();
    await userEvent.click(within(dialog).getByRole('radio', { name: '1 day' }));
    expect(within(dialog).queryByText('Choose how long the link can be opened.')).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create link' }));
    await waitFor(() => expect(create).toHaveBeenCalledWith(expect.any(String), 24, expect.any(Array), { once: true }));
    const link = await create.mock.results[0].value;
    expect(Date.parse(link.expiresAt) - Date.now()).toBeGreaterThan(23 * 3_600_000);
    expect(Date.parse(link.expiresAt) - Date.now()).toBeLessThanOrEqual(24 * 3_600_000);
    // Turning the link off is unchanged.
    expect(within(dialog).getByRole('button', { name: 'Turn off' })).toBeInTheDocument();
    expect(within(dialog).getByText('Not opened yet. It opens once only.')).toBeInTheDocument();
  });

  it('10 minutes makes a link that lasts 10 minutes', async () => {
    const s = make();
    const create = vi.spyOn(s.sharing, 'create');
    const dialog = await openDialog(s);
    await userEvent.click(within(dialog).getByRole('radio', { name: '10 minutes' }));
    // Unticked, the link opens as often as it is used until it expires.
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /Can be opened only once/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create link' }));
    await waitFor(() => expect(create).toHaveBeenCalledWith(expect.any(String), 1 / 6, expect.any(Array), { once: false }));
    const link = await create.mock.results[0].value;
    expect(Date.parse(link.expiresAt) - Date.parse(link.createdAt)).toBe(10 * 60_000);
  });

  it('an open-once link opens the first time only, and the dialog then says when it was opened', async () => {
    const s = make();
    const create = vi.spyOn(s.sharing, 'create');
    const dialog = await openDialog(s);
    await userEvent.click(within(dialog).getByRole('radio', { name: '30 minutes' }));
    expect(within(dialog).getByRole('checkbox', { name: /Can be opened only once/ })).toBeChecked();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create link' }));
    await waitFor(() => expect(create).toHaveBeenCalledWith(expect.any(String), 0.5, expect.any(Array), { once: true }));
    const link: ShareLink = await create.mock.results[0].value;
    expect(link.once).toBe(true);
    expect(await within(dialog).findByText('Not opened yet. It opens once only.')).toBeInTheDocument();

    const u = new URL(link.url);
    const key = u.hash.slice(1);
    await s.sharing.open(link.id, key);
    const [listed] = await s.sharing.list(IDS.ramesh);
    expect(listed.openedAt).toEqual(expect.any(String));
    await expect(s.sharing.open(link.id, key)).rejects.toMatchObject({ code: 'expired', message: LINK_USED_MESSAGE });
  });

  it('the page of an open-once link waits for View passport, and a preview of the page uses nothing up', async () => {
    const s = make();
    const snap = await s.passport.snapshot(IDS.ramesh, 'share');
    const link = await s.sharing.create(snap.id, 1, [], { once: true });
    const open = vi.spyOn(s.sharing, 'open');
    renderAt(sharePath(link), s);
    expect(await screen.findByText('This link can be opened once. Press View passport when you are ready.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: 'Health passport' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Medicines this week' })).toBeNull();
    expect(open).not.toHaveBeenCalled();
    expect((await s.sharing.list(IDS.ramesh))[0].openedAt).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'View passport' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Health passport' })).toBeInTheDocument();
    expect(open).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'View passport' })).toBeNull();
    expect((await s.sharing.list(IDS.ramesh))[0].openedAt).toEqual(expect.any(String));
  });

  it('View passport on an open-once link someone else opened first says it was used', async () => {
    const s = make();
    const snap = await s.passport.snapshot(IDS.ramesh, 'share');
    const link = await s.sharing.create(snap.id, 1, [], { once: true });
    renderAt(sharePath(link), s);
    const button = await screen.findByRole('button', { name: 'View passport' });
    // Opened elsewhere while this page waited.
    await s.sharing.open(link.id, new URL(link.url).hash.slice(1));
    await userEvent.click(button);
    expect(await screen.findByRole('heading', { name: 'This link has already been opened' })).toBeInTheDocument();
  });

  it('View passport on an open-once link that was turned off or ended in the meantime says so', async () => {
    const s = make();
    const snap = await s.passport.snapshot(IDS.ramesh, 'share');
    const link = await s.sharing.create(snap.id, 1, [], { once: true });
    renderAt(sharePath(link), s);
    const button = await screen.findByRole('button', { name: 'View passport' });
    await s.sharing.revoke(link.id);
    await userEvent.click(button);
    expect(await screen.findByRole('heading', { name: 'This link was turned off' })).toBeInTheDocument();
  });

  it('a network failure on View passport offers Try again, which opens it', async () => {
    const s = make();
    const snap = await s.passport.snapshot(IDS.ramesh, 'share');
    const link = await s.sharing.create(snap.id, 1, [], { once: true });
    const real = s.sharing.open.bind(s.sharing);
    const open = vi.spyOn(s.sharing, 'open').mockRejectedValueOnce(new ServiceError('network', 'CareVault could not reach its server.')).mockImplementation(real);
    renderAt(sharePath(link), s);
    await userEvent.click(await screen.findByRole('button', { name: 'View passport' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Health passport' })).toBeInTheDocument();
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('the page of an open-once link that was opened says so', async () => {
    const s = make();
    const snap = await s.passport.snapshot(IDS.ramesh, 'share');
    const link = await s.sharing.create(snap.id, 1, [], { once: true });
    await s.sharing.open(link.id, new URL(link.url).hash.slice(1));
    renderAt(sharePath(link), s);
    expect(await screen.findByRole('heading', { name: 'This link has already been opened' })).toBeInTheDocument();
  });

  it('without open-once on the server, the option is not offered', async () => {
    const s = make();
    const real = s.settings.get.bind(s.settings);
    vi.spyOn(s.settings, 'get').mockImplementation(async () => ({ ...(await real()), shareOpenOnce: false }));
    const dialog = await openDialog(s);
    expect(within(dialog).queryByRole('checkbox', { name: /Can be opened only once/ })).toBeNull();
  });
});

describe('the shared page of a visit share', () => {
  it('shows the passport, the visit brief, the reports and the trends, in that order', async () => {
    const s = make();
    const documents = await s.documents.list(IDS.ramesh);
    const ids = shareableReports(documents).map((d) => d.id);
    const snap = await s.passport.snapshot(IDS.ramesh, 'share');
    const link = await s.sharing.create(snap.id, 24, ids);
    renderAt(sharePath(link), s);

    const passport = await screen.findByRole('article', { name: 'Health passport' });
    const brief = screen.getByRole('region', { name: 'Visit brief' });
    const reports = screen.getByRole('region', { name: 'Reports' });
    const trends = screen.getByRole('region', { name: 'Test results over time' });
    const follows = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    expect(follows(passport, brief) && follows(brief, reports) && follows(reports, trends)).toBe(true);

    // 1. The passport, with the week; questions and changes move to the brief instead of repeating.
    expect(within(passport).getByRole('region', { name: 'Allergies' })).toHaveTextContent('Sulfa drugs');
    expect(within(passport).getByRole('region', { name: 'Medicines this week' })).toHaveTextContent(/Only when needed.*Times not confirmed/);
    expect(within(passport).queryByRole('region', { name: 'Questions for the doctor' })).toBeNull();
    expect(within(passport).queryByRole('region', { name: 'Reports included' })).toBeNull();
    // 2. The brief: what to ask and what changed.
    expect(brief).toHaveTextContent(/Questions for the doctor.*Does Rosuvastatin replace Atorvastatin/);
    expect(brief).toHaveTextContent(/Changes in the last 90 days/);
    // 3. Reports, newest first; each opens to its values. Originals stay on the phone.
    expect(reports).toHaveTextContent('Original photos and PDFs are not in this link. They are kept on the patient’s phone.');
    const rows = within(within(reports).getByRole('list', { name: 'Reports' })).getAllByRole('button');
    expect(rows.map((b) => b.textContent)).toEqual(shareableReports(documents).map((d) => expect.stringContaining(d.title)));
    const lipid = within(reports).getByRole('button', { name: /^Lipid profile/ });
    expect(lipid).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(lipid);
    expect(lipid).toHaveAttribute('aria-expanded', 'true');
    const values = within(reports).getByRole('table', { name: 'Values read from Lipid profile' });
    expect(within(values).getAllByRole('row').length).toBeGreaterThan(1);
    // 4. Trends: one chart per test, from those reports.
    expect(within(within(trends).getByRole('list', { name: 'Tests' })).getAllByRole('article').length).toBeGreaterThan(0);
  });

  it('a link made before reports could be shared shows the passport as before', async () => {
    const s = make();
    const snap = await s.passport.snapshot(IDS.ramesh, 'share');
    const link = await s.sharing.create(snap.id, 24);
    renderAt(sharePath(link), s);
    const passport = await screen.findByRole('article', { name: 'Health passport' });
    expect(within(passport).getByRole('region', { name: 'Reports included' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Visit brief' })).toBeNull();
  });
});

describe('what goes into a report', () => {
  const doc = (id: string, over: Partial<DocumentRecord> = {}) => ({
    id, profileId: 'p', kind: 'lab_report', title: id, clinicalDate: '2026-10-01', dateSource: 'document', addedAt: '2026-10-02T00:00:00Z', receivedAt: null,
    source: 'upload', state: 'filed', starred: false, prescriberId: null, facility: 'City Lab', tags: [], testNames: [], patientNameRead: null, patientMatch: 'match',
    mimeType: 'application/pdf', sha256: 'h', pageCount: 1, pagesRead: 1, ...over,
  }) as unknown as DocumentRecord;
  const lab = (documentId: string, status: LabResult['status'], value: number) => ({
    id: `${documentId}-${value}`, profileId: 'p', documentId, analyte: 'HbA1c', analyteKey: 'hba1c', value, unit: '%', referenceText: 'Below 5.7 %', referenceLow: null, referenceHigh: 5.7,
    takenOn: '2026-10-01', raw: null, status, source: 'pdf_text', createdAt: '', updatedAt: '',
  }) as LabResult;

  it('only checked values, the rest counted; prescription lines; the doctor or the lab; nothing unsettled', () => {
    const documents = [
      doc('lab'), doc('rx', { kind: 'prescription', prescriberId: 'dr', facility: null, clinicalDate: '2026-11-01' }),
      doc('pending', { ownerPending: true } as Partial<DocumentRecord>), doc('pack', { kind: 'medicine_pack' }), doc('old', { clinicalDate: '2025-01-01' }), doc('undated', { clinicalDate: null }),
    ];
    const prescribers: Prescriber[] = [{ id: 'dr', profileId: 'p', name: 'Dr. Rao', specialty: 'Cardiology' }];
    const lines = [{ id: 'l', documentId: 'rx', lineIndex: 0, productName: 'Amlodipine 5 mg', ingredients: [], form: 'tablet', dosesPerDay: 1, instruction: '1 tablet morning', verified: false }] as unknown as PrescriptionLine[];
    expect(shareableReports(documents).map((d) => d.id)).toEqual(['rx', 'lab', 'old', 'undated']);
    expect(defaultReportIds(documents, TODAY)).toEqual(['rx', 'lab']);
    // A planned visit decides instead: its reports, in list order, only those that can be shared.
    expect(initialReportIds(documents, TODAY, { sharedDocumentIds: ['old', 'pending', 'lab'] })).toEqual(['lab', 'old']);
    // A visit with no reports chosen, or only ones that cannot be shared: the last 12 months.
    expect(initialReportIds(documents, TODAY, { sharedDocumentIds: [] })).toEqual(['rx', 'lab']);
    expect(initialReportIds(documents, TODAY, { sharedDocumentIds: ['pending', 'pack'] })).toEqual(['rx', 'lab']);

    const out = buildSharedReports({ documents, labs: [lab('lab', 'checked', 6.1), lab('lab', 'read', 6.4), lab('lab', 'corrected', 5.9)], lines, prescribers }, ['lab', 'rx', 'pending']);
    expect(out.map((r) => r.documentId)).toEqual(['rx', 'lab']);
    expect(out[0]).toMatchObject({ by: 'Dr. Rao, Cardiology', medicines: [{ productName: 'Amlodipine 5 mg', instruction: '1 tablet morning', checked: false }], results: [] });
    expect(out[1].by).toBe('City Lab');
    expect(out[1].results.map((r) => [r.value, r.corrected])).toEqual([[6.1, false], [5.9, true]]);
    expect(out[1].uncheckedResults).toBe(1);
    expect(reportSummary(out[1])).toBe('2 values');
    expect(resultsOf(out).map((r) => r.status)).toEqual(['checked', 'corrected']);
  });

  it('the dialog’s list says the link carries reports and not the originals', () => {
    const p = { patientName: 'A', patientAge: null, emergencyContact: null, preparedBy: 'A', visit: null, allergies: { state: 'not_recorded', items: [] }, currentMedicines: [], unresolved: [], unconfirmed: [], conditions: [], procedures: [], flags: [], recentChanges: [], questions: [], documents: [] } as never;
    const rows = Object.fromEntries(sharedContents(p, 2).map((r) => [r.label, r.value]));
    expect(rows.Reports).toMatch(/^2 reports, with the values read from them and checked/);
    expect(rows['Original files']).toBe('Not included. Photos and PDFs stay on this phone.');
  });
});
