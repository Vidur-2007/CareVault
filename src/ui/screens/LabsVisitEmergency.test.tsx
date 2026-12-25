import '../test/configureTesting';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { IDS } from '../../contract/fixtures/sampleCase';
import type { CareVaultServices } from '../../contract/services';
import { App } from '../app/App';
import { routes } from '../app/routes';
import { placeholderPdf } from '../mock/placeholderPdf';
import { createMockServicesV2 } from '../mock/v2/createMockServicesV2';

const D = IDS.documents;
const make = () => createMockServicesV2({ delayMs: 0, fail: () => null });

function renderAt(path: string, services: CareVaultServices) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App services={services} router={router} />);
  return router;
}
const h1 = (name: string | RegExp) => screen.findByRole('heading', { level: 1, name });

afterEach(() => {
  localStorage.removeItem('cv.profileId');
});

describe('Test results', () => {
  it('shows one card per checked test with its values, change and printed range, and links what waits for a check', async () => {
    renderAt('/passport/results', make());
    expect(await h1('Test results')).toBeInTheDocument();
    expect(document.title).toBe('Test results · CareVault');
    const tests = await screen.findByRole('list', { name: 'Tests' });
    expect(within(tests).getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'HbA1c', 'HDL cholesterol', 'LDL cholesterol', 'Total cholesterol', 'Triglycerides',
    ]);
    const ldl = screen.getByRole('article', { name: 'LDL cholesterol' });
    expect(ldl).toHaveTextContent('112 mg/dL');
    expect(ldl).toHaveTextContent('Last measured 12 Nov 2026, 2 days ago');
    expect(ldl).toHaveTextContent('Down 16 mg/dL since 20 Apr 2026');
    expect(ldl).toHaveTextContent('Range printed on the report: Below 100 mg/dL');
    expect(within(ldl).getByText('Above printed range')).toBeInTheDocument();
    expect(within(ldl).getByRole('img')).toHaveAccessibleName('LDL cholesterol in mg/dL: 128 on 20 Apr, 112 on 12 Nov.');
    expect(within(ldl).getByRole('link', { name: 'Lipid profile' })).toHaveAttribute('href', `/records/${D.lipidProfile}`);
    expect(within(ldl).getByText('Typed from a paper report')).toBeInTheDocument();
    // The emailed HbA1c is not drawn until it is checked.
    const waiting = screen.getByRole('region', { name: '1 result waits for a check' });
    expect(within(waiting).getByRole('link', { name: 'Check HbA1c report' })).toHaveAttribute('href', `/records/${D.hba1c}#results`);
    expect(screen.getByRole('article', { name: 'HbA1c' })).not.toHaveTextContent('7.1');
  });

  it('shows checked results without a date in their own group, with a link to add the date', async () => {
    const services = make();
    await services.documents.update(D.lipidProfile, { clinicalDate: null });
    renderAt('/passport/results', services);
    const undated = await screen.findByRole('region', { name: 'Checked results without a date' });
    expect(undated).toHaveTextContent('LDL cholesterol');
    expect(undated).toHaveTextContent('112 mg/dL');
    expect(within(undated).getByRole('link', { name: 'Add the date of Lipid profile' })).toHaveAttribute('href', `/records/${D.lipidProfile}#date`);
    // Not drawn on a chart without a date: the LDL card keeps only the dated paper result.
    expect(screen.getByRole('article', { name: 'LDL cholesterol' })).not.toHaveTextContent('112');
  });

  it('adds a result from a paper report, which needs its date', async () => {
    const s = make();
    renderAt('/passport/results', s);
    await userEvent.click(await screen.findByRole('button', { name: 'Add a result' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a result' });
    await userEvent.type(within(dialog).getByLabelText('Test'), 'HbA1c');
    await userEvent.type(within(dialog).getByLabelText('Result'), '6,9');
    await userEvent.type(within(dialog).getByLabelText('Unit'), '%');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add the result' }));
    expect(within(dialog).getByLabelText('Date on the report')).toHaveAccessibleDescription(/Please enter the date printed on the report/);
    await userEvent.type(within(dialog).getByLabelText('Date on the report'), '2026-09-20');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add the result' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(screen.getByRole('article', { name: 'HbA1c' })).toHaveTextContent('Down 0.4 % since 5 Jun 2026'));
    expect((await s.labs.list(IDS.ramesh)).find((r) => r.takenOn === '2026-09-20')).toMatchObject({ value: 6.9, unit: '%', status: 'checked', documentId: null });
  });

  it('adds a result typed as a limit: shown as printed, no change or average claimed', async () => {
    const s = make();
    renderAt('/passport/results', s);
    await userEvent.click(await screen.findByRole('button', { name: 'Add a result' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a result' });
    await userEvent.type(within(dialog).getByLabelText('Test'), 'HbA1c');
    await userEvent.type(within(dialog).getByLabelText('Result'), '>14');
    await userEvent.type(within(dialog).getByLabelText('Unit'), '%');
    await userEvent.type(within(dialog).getByLabelText('Date on the report'), '2026-09-20');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add the result' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const card = await screen.findByRole('article', { name: 'HbA1c' });
    await waitFor(() => expect(card).toHaveTextContent('>14 %'));
    expect(card).not.toHaveTextContent(/since/);
    expect(card).toHaveTextContent('Not compared with earlier results: some are printed as a limit');
    expect(card).toHaveTextContent('A result printed as a limit, such as >8, is drawn at the limit with a dashed ring.');
    expect((await s.labs.list(IDS.ramesh)).find((r) => r.takenOn === '2026-09-20')).toMatchObject({ value: 14, qualifier: '>', unit: '%' });
  });

  it('says what to do when nothing is checked yet', async () => {
    const s = make();
    await s.profiles.create({ name: 'Meera Nair', relation: 'Myself', birthYear: null, caregiverName: '', caregiverRelation: '', emergencyContact: null });
    localStorage.setItem('cv.profileId', (await s.profiles.list()).at(-1)!.id);
    renderAt('/passport/results', s);
    expect(await screen.findByRole('heading', { name: 'No checked results yet' })).toBeInTheDocument();
  });
});

describe('results on a report', () => {
  it('the emailed HbA1c is checked against the report, then counts in Test results', async () => {
    const s = make();
    renderAt(`/records/${D.hba1c}`, s);
    const section = await screen.findByRole('region', { name: 'Results on this report' });
    const results = await within(section).findByRole('list', { name: 'Results on this report' });
    expect(results).toHaveTextContent('HbA1c7.1 %Check this value');
    expect(results).toHaveTextContent('Printed range: Below 5.7 % · Above the range printed on the report');
    expect(results).toHaveTextContent('Read as: HbA1c 7.1 % Below 5.7 %');
    await userEvent.click(within(section).getByRole('button', { name: 'HbA1c: it is right' }));
    await waitFor(() => expect(results).toHaveTextContent('Checked'));
    expect((await s.labs.forDocument(D.hba1c))[0].status).toBe('checked');
  });

  it('reads an uploaded report, confirms all at once, corrects and removes', async () => {
    const s = make();
    const { record } = await s.documents.add(IDS.ramesh, new File([placeholderPdf(['x'])], 'lipid-profile-2026-11-20.pdf', { type: 'application/pdf' }), { source: 'upload' });
    await s.documents.update(record.id, { kind: 'lab_report', clinicalDate: '2026-11-13' });
    renderAt(`/records/${record.id}`, s);
    const section = await screen.findByRole('region', { name: 'Results on this report' });
    expect(await within(section).findByText('No results are recorded for this report yet.')).toBeInTheDocument();
    await userEvent.click(within(section).getByRole('button', { name: 'Read the values from the report' }));
    const list = await within(section).findByRole('list', { name: 'Results on this report' });
    expect(within(list).getAllByText('Check this value')).toHaveLength(4);
    expect(within(section).getByText('Values read automatically are not used in Test results until you check them.')).toBeInTheDocument();

    await userEvent.click(within(section).getByRole('button', { name: 'Correct LDL cholesterol' }));
    const form = within(section).getByRole('form', { name: 'Correct LDL cholesterol' });
    await userEvent.clear(within(form).getByLabelText('Correct result'));
    await userEvent.type(within(form).getByLabelText('Correct result'), '113');
    await userEvent.click(within(form).getByRole('button', { name: 'Save the correction' }));
    await waitFor(() => expect(within(list).getByText('Corrected')).toBeInTheDocument());
    await userEvent.click(within(section).getByRole('button', { name: 'Remove Triglycerides' }));
    await userEvent.click(await within(section).findByRole('button', { name: 'These 2 match the report' }));
    await waitFor(() => expect(within(list).queryByText('Check this value')).toBeNull());
    expect((await s.labs.forDocument(record.id)).map((r) => `${r.analyte} ${r.value} ${r.status}`)).toEqual([
      'HDL cholesterol 46 checked', 'LDL cholesterol 113 corrected', 'Total cholesterol 186 checked',
    ]);
  });

  it('a correction typed as a limit (<5) is saved with its qualifier and shown as printed', async () => {
    const s = make();
    renderAt(`/records/${D.hba1c}`, s);
    const section = await screen.findByRole('region', { name: 'Results on this report' });
    const results = await within(section).findByRole('list', { name: 'Results on this report' });
    await userEvent.click(within(section).getByRole('button', { name: 'Correct HbA1c' }));
    const form = within(section).getByRole('form', { name: 'Correct HbA1c' });
    const field = within(form).getByLabelText('Correct result');
    expect(field).toHaveAccessibleDescription('As printed, for example 7.1 or >8');
    await userEvent.clear(field);
    await userEvent.type(field, 'high');
    await userEvent.click(within(form).getByRole('button', { name: 'Save the correction' }));
    expect(await within(form).findByRole('alert')).toHaveTextContent('with > or < before it');
    await userEvent.clear(field);
    await userEvent.type(field, '<5');
    await userEvent.click(within(form).getByRole('button', { name: 'Save the correction' }));
    await waitFor(() => expect(results).toHaveTextContent('HbA1c<5 %Corrected'));
    // '<5' against 'Below 5.7 %' is certainly within.
    expect(results).toHaveTextContent('Printed range: Below 5.7 % · Within the range printed on the report');
    expect((await s.labs.forDocument(D.hba1c))[0]).toMatchObject({ value: 5, qualifier: '<', status: 'corrected' });
  });

  it('a prescription has no results section; a photo report says its values are typed in', async () => {
    const s = make();
    renderAt(`/records/${D.raoLatest}`, s);
    await h1('Cardiology prescription');
    expect(screen.queryByRole('region', { name: 'Results on this report' })).toBeNull();
    const { record } = await s.documents.add(IDS.ramesh, new File([new Uint8Array([1, 2])], 'cbc.jpg', { type: 'image/jpeg' }), { source: 'camera' });
    await s.documents.update(record.id, { kind: 'lab_report', title: 'Blood count' });
    renderAt(`/records/${record.id}`, s);
    expect(await screen.findByText('No results are recorded. Values are read from PDF reports; for a photo, type them in.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Read the values from the report' })).toBeNull();
  });
});

describe('Visit brief', () => {
  it('gathers questions, what to discuss, medicines, results, reports and what is missing', async () => {
    const s = make();
    renderAt('/passport/visit-brief', s);
    expect(await h1('Visit brief')).toBeInTheDocument();
    expect(await screen.findByText(/For the visit with Dr\. Kavita Rao, cardiology, Wednesday, 18 November 2026 at 10:30 am/)).toBeInTheDocument();
    const questions = screen.getByRole('region', { name: 'Questions for the doctor' });
    expect(within(questions).getAllByRole('listitem')).toHaveLength(2);
    const discuss = screen.getByRole('region', { name: 'To discuss' });
    expect(discuss).toHaveTextContent('Current use not confirmed: Atorvastatin 10 mg');
    // The safety findings have their own section near the top, allergy conflicts first.
    expect(screen.getByRole('region', { name: 'Safety findings' })).toHaveTextContent(/Same ingredient: Paracetamol in Dolo 650 and Crocin Advance 500/);
    expect(screen.getByRole('region', { name: 'Allergies' })).toHaveTextContent('Sulfa drugs: rash');
    expect(await within(discuss).findByText(/1 medicine on the prescription of 28 Oct 2026 not answered yet\./)).toBeInTheDocument();
    expect(within(discuss).getByRole('link', { name: 'Review changes' })).toHaveAttribute('href', `/records/${D.raoLatest}/review`);
    const results = screen.getByRole('region', { name: 'Test results, last 12 months' });
    expect(within(results).getByRole('row', { name: /^LDL cholesterol 112 mg\/dL, 12 Nov 2026/ })).toHaveTextContent('Down 16 mg/dL since 20 Apr 2026');
    expect(results).toHaveTextContent('1 result was read automatically and is not checked yet.');
    const reports = screen.getByRole('region', { name: 'Reports to bring' });
    expect(reports).toHaveTextContent('Lipid profile, Lab report, 12 Nov 2026');
    expect(reports).toHaveTextContent('ECG report, Test, 15 Sep 2026');
    const missing = screen.getByRole('region', { name: 'Missing from the record' });
    expect(within(missing).getByRole('link', { name: 'Add the date to HbA1c report' })).toHaveAttribute('href', `/records/${D.hba1c}#date`);
    expect(screen.getByRole('button', { name: 'Print the brief' })).toBeInTheDocument();
  });

  it('suggests a recent report not chosen yet, and adds it to the visit', async () => {
    const s = make();
    const visit = (await s.visits.next(IDS.ramesh))!;
    await s.visits.setSharedDocuments(visit.id, [D.lipidProfile]);
    renderAt('/passport/visit-brief', s);
    const suggestions = await screen.findByRole('list', { name: 'Recent reports not chosen yet' });
    await userEvent.click(within(suggestions).getByRole('button', { name: 'Add ECG report to the visit' }));
    await waitFor(() => expect(screen.getByRole('region', { name: 'Reports to bring' })).toHaveTextContent('ECG report, Test, 15 Sep 2026'));
    expect((await s.visits.next(IDS.ramesh))!.sharedDocumentIds).toEqual([D.lipidProfile, D.ecg]);
  });

  it('without a visit, says so and still gathers the rest', async () => {
    localStorage.setItem('cv.profileId', IDS.lakshmi);
    renderAt('/passport/visit-brief', make());
    expect(await screen.findByText(/No visit is planned\./)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Test results, last 12 months' })).toHaveTextContent('TSH');
    expect(screen.getByRole('region', { name: 'Reports to bring' })).toHaveTextContent('No reports are chosen for this visit.');
  });
});

describe('Emergency card', () => {
  it('shows the essentials, and a QR only for an active link to the latest saved passport', async () => {
    const s = make();
    renderAt('/passport/emergency', s);
    expect(await h1('Emergency card')).toBeInTheDocument();
    const card = await screen.findByRole('article', { name: 'Emergency card for Ramesh Iyer' });
    expect(card).toHaveTextContent('Ramesh Iyer, 71');
    expect(card).toHaveTextContent('Blood groupB+');
    expect(card).toHaveTextContent('Emergency contactAnjali Iyer, +91 90000 00000');
    expect(card).toHaveTextContent('AllergiesSulfa drugs: rash');
    expect(card).toHaveTextContent('Amlodipine 10 mg: 1 tablet, morning');
    expect(card).toHaveTextContent('Current use not confirmedAtorvastatin 10 mg');
    expect(card).toHaveTextContent('Dr. Kavita Rao, Cardiology; Dr. Suresh Menon, Diabetology');
    expect(document.querySelector('[data-link-id]')).toBeNull();
    expect(screen.getByRole('button', { name: 'Add a QR code' })).toBeInTheDocument();

    // A link to an older passport is not used: only the latest saved passport's link.
    const older = await s.passport.snapshot(IDS.ramesh, 'share');
    await s.sharing.create(older.id, 24);
    await s.routine.setStatus(IDS.medicines.dolo650, 'stopped');
    const latest = await s.passport.snapshot(IDS.ramesh, 'share');
    await waitFor(() => expect(document.querySelector('[data-link-id]')).toBeNull());
    const link = await s.sharing.create(latest.id, 8);
    await waitFor(() => expect(document.querySelector('[data-link-id]')?.getAttribute('data-link-id')).toBe(link.id));
    expect(card).toHaveTextContent('Scan for the full passport 2');
  });

  it('puts the numbers and the emergency contact first, as whole-row call links above Print and QR', async () => {
    renderAt('/passport/emergency', make());
    const card = await screen.findByRole('article', { name: 'Emergency card for Ramesh Iyer' });
    const numbers = within(card).getByRole('list', { name: 'Emergency numbers' });
    const calls = within(numbers).getAllByRole('link');
    expect(calls.map((a) => a.getAttribute('href'))).toEqual(['tel:112', 'tel:108', 'tel:911']);
    expect(calls.map((a) => a.textContent)).toEqual(['Call 112 Emergency, India', 'Call 108 Ambulance, India', 'Call 911 Emergency, US and Canada']);
    // Each row is one link (the whole row), never a button that dials by itself.
    for (const a of calls) expect(a.closest('li')?.children).toHaveLength(1);
    expect(within(card).queryByRole('button', { name: /^Call/ })).toBeNull();

    const contact = within(card).getByRole('link', { name: 'Call the emergency contact, Anjali Iyer, +91 90000 00000' });
    expect(contact).toHaveAttribute('href', 'tel:+919000000000');
    expect(contact).toHaveTextContent('Emergency contactAnjali Iyer, +91 90000 00000');

    const before = (a: Element, b: Element) => expect(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const print = screen.getByRole('button', { name: 'Print the card' });
    const qr = screen.getByRole('button', { name: 'Add a QR code' });
    before(within(card).getByText('Allergies'), calls[0]);
    before(calls[2], contact);
    before(contact, print);
    before(contact, qr);
    before(print, within(card).getByText('Medicines reported as taken'));
    // Print and QR are not part of the printed card.
    expect(print.closest('[data-print-hide]')).not.toBeNull();
  });

  it('shows an emergency contact without a phone number as text, not a link', async () => {
    const s = make();
    await s.profiles.update(IDS.ramesh, { emergencyContact: 'Anjali Iyer (daughter)' });
    renderAt('/passport/emergency', s);
    const card = await screen.findByRole('article', { name: 'Emergency card for Ramesh Iyer' });
    expect(card).toHaveTextContent('Emergency contactAnjali Iyer (daughter)');
    expect(within(card).queryByRole('link', { name: /emergency contact/ })).toBeNull();
    expect(within(card).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['tel:112', 'tel:108', 'tel:911']);
  });

  it('says what is not recorded', async () => {
    localStorage.setItem('cv.profileId', IDS.lakshmi);
    renderAt('/passport/emergency', make());
    const card = await screen.findByRole('article', { name: 'Emergency card for Lakshmi Iyer' });
    expect(card).toHaveTextContent('Blood groupNot recorded');
    expect(card).toHaveTextContent('AllergiesNo known allergies');
  });

  it('says when no emergency contact is added', async () => {
    const s = make();
    await s.profiles.update(IDS.ramesh, { emergencyContact: null });
    renderAt('/passport/emergency', s);
    const card = await screen.findByRole('article', { name: 'Emergency card for Ramesh Iyer' });
    expect(card).toHaveTextContent('Emergency contactNot added');
  });
});

describe('Passport: completeness and tools', () => {
  it('shows what is recorded and links each gap, and links the passport tools', async () => {
    renderAt('/passport', make());
    const card = await screen.findByRole('region', { name: /^How complete it is/ });
    await waitFor(() => expect(card).toHaveTextContent('6 of 10 complete (60%)'));
    expect(within(card).getByRole('link', { name: 'Review Atorvastatin 10 mg' })).toHaveAttribute('href', `/passport/medicines/${IDS.medicines.atorvastatin10}`);
    expect(within(card).getByRole('link', { name: 'Check HbA1c report' })).toHaveAttribute('href', `/records/${D.hba1c}#results`);
    const tools = screen.getByRole('navigation', { name: 'Passport tools' });
    expect(within(tools).getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual(['/passport/visit-brief', '/passport/emergency', '/passport/results', '/passport/conflicts', '/passport/journey', '/passport/second-opinion']);
  });

  it('the blood group is set in Settings and counts', async () => {
    const s = make();
    renderAt('/settings', s);
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Lakshmi Iyer' }));
    const sheet = await screen.findByRole('dialog', { name: 'Edit the profile' });
    await userEvent.selectOptions(within(sheet).getByLabelText('Blood group (optional)'), 'O+');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save the changes' }));
    await waitFor(async () => expect((await s.profiles.list()).find((p) => p.id === IDS.lakshmi)?.bloodGroup).toBe('O+'));
  });
});
