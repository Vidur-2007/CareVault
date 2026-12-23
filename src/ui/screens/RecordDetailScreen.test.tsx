import '../test/configureTesting';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { IDS } from '../../contract/fixtures/sampleCase';
import type { CareVaultServices } from '../../contract/services';
import { App } from '../app/App';
import { routes } from '../app/routes';
import { createMockServicesV2 } from '../mock/v2/createMockServicesV2';
import { placeholderPdf } from '../mock/placeholderPdf';
import { detailsPatch, groupByMonth, matchedText, toQuery, validateDetails, NO_FILTERS, detailsFrom } from './records/recordsText';
import { dateSourceText, pagesText } from '../lib/labels';

const D = IDS.documents;

function renderAt(path: string, services: CareVaultServices = createMockServicesV2({ delayMs: 0, fail: () => null })) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App services={services} router={router} />);
  return { services, router };
}

const details = () => screen.getByRole('region', { name: 'Details' });
const row = (label: string) => within(details()).getByText(label).nextElementSibling?.textContent;

afterEach(() => {
  localStorage.removeItem('cv.profileId');
});

describe('record detail: metadata and actions', () => {
  it('shows an undated email record, its date source, and files it', async () => {
    const { services } = renderAt(`/records/${D.hba1c}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'HbA1c report' })).toBeInTheDocument();
    expect(document.title).toBe('HbA1c report · CareVault');
    expect(row('Date on the document')).toBe('Date not known · received by email on 12 Nov 2026');
    expect(row('Patient on the document')).toBe('Ramesh Iyer · matches Ramesh Iyer');
    expect(row('Hospital or lab')).toBe('Lakeside Diagnostics');
    expect(row('Tests')).toBe('HbA1c');
    expect(row('Pages')).toBe('Read 1 of 1 page');
    expect(row('How it was added')).toBe('PDF from email, 12 Nov 2026');
    expect(screen.getAllByText('Not added yet').length).toBeGreaterThan(0);

    await userEvent.click(screen.getByRole('button', { name: 'Add to the records' }));
    expect(await screen.findByText('Added to the records')).toBeInTheDocument();
    expect((await services.documents.get(D.hba1c)).state).toBe('filed');
    await waitFor(() => expect(screen.queryByText('Not added yet')).toBeNull());
  });

  it('shows "Read 2 of 5 pages" and a mismatched patient name', async () => {
    const services = createMockServicesV2({ delayMs: 0, fail: () => null });
    const file = new File([placeholderPdf(['scan'])], 'scan-5-pages-mismatch.pdf', { type: 'application/pdf' });
    const { record } = await services.documents.add(IDS.ramesh, file, { source: 'upload' });
    await services.reading.read(record.id, { allowCloud: false });
    renderAt(`/records/${record.id}`, services);
    await screen.findByRole('heading', { level: 1 });
    expect(row('Pages')).toBe('Read 2 of 5 pages');
    expect(row('Patient on the document')).toBe('Sunita Rao · does not match Ramesh Iyer');
    expect(screen.getByText('Whose record?')).toBeInTheDocument();
  });

  it('edits the details; a typed date becomes "Date set by you"', async () => {
    const { services } = renderAt(`/records/${D.ecg}`);
    await screen.findByRole('heading', { level: 1, name: 'ECG report' });
    expect(row('Date on the document')).toBe('15 Sep 2026 · Date from the document');

    await userEvent.click(screen.getByRole('button', { name: 'Edit the details' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit the details' });
    const title = within(dialog).getByLabelText('Title');
    await userEvent.clear(title);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save the details' }));
    expect(title).toHaveFocus();
    expect(title).toHaveAccessibleDescription(/Please give the record a title/);

    await userEvent.type(title, 'Resting ECG');
    fireEvent.change(within(dialog).getByLabelText('Date on the document'), { target: { value: '2026-09-16' } });
    await userEvent.selectOptions(within(dialog).getByLabelText('Doctor'), 'Dr. Kavita Rao, Cardiology');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save the details' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Resting ECG' })).toBeInTheDocument();
    expect(row('Date on the document')).toBe('16 Sep 2026 · Date set by you');
    expect(row('Doctor')).toBe('Dr. Kavita Rao, Cardiology');
    expect(await services.documents.get(D.ecg)).toMatchObject({ title: 'Resting ECG', clinicalDate: '2026-09-16', dateSource: 'user', prescriberId: IDS.prescribers.rao });
  });

  it('stars a record', async () => {
    const { services } = renderAt(`/records/${D.lipidProfile}`);
    await screen.findByRole('heading', { level: 1, name: 'Lipid profile' });
    await userEvent.click(screen.getByRole('button', { name: 'Star' }));
    expect(await screen.findByRole('button', { name: 'Starred' })).toHaveAttribute('aria-pressed', 'true');
    expect((await services.documents.get(D.lipidProfile)).starred).toBe(true);
  });

  it('lists a prescription’s medicines with their verification state', async () => {
    renderAt(`/records/${D.raoLatest}`);
    const section = (await screen.findByRole('heading', { level: 2, name: 'Medicines on this prescription' })).closest('section')!;
    expect(await within(section).findByText('Amlodipine 10 mg')).toBeInTheDocument();
    expect(within(section).getAllByText('Checked')).toHaveLength(3);
  });

  it('lists the medicines on discharge of a discharge summary, and only when some were saved', async () => {
    const services = createMockServicesV2({ delayMs: 0, fail: () => null });
    const add = async () => (await services.documents.add(IDS.ramesh, new File([placeholderPdf(['Discharge Summary'])], 'discharge.pdf', { type: 'application/pdf' }), { source: 'upload' })).record;
    const withMedicines = await add();
    await services.documents.update(withMedicines.id, { kind: 'discharge_summary', title: 'Discharge summary', prescriberId: IDS.prescribers.rao, clinicalDate: '2026-11-10' });
    await services.prescriptions.save(withMedicines.id, IDS.prescribers.rao, [
      { lineIndex: 0, productName: 'Glycomet 500', ingredients: [{ name: 'metformin', strength: 500, unit: 'mg' }], form: 'tablet', dosesPerDay: 2, instruction: '1 tablet, twice a day', warnings: [] },
    ]);
    renderAt(`/records/${withMedicines.id}`, services);
    const section = (await screen.findByRole('heading', { level: 2, name: 'Medicines on discharge' })).closest('section')!;
    expect(await within(section).findByText('Glycomet 500')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Compare with/ })).toBeNull();
  });

  it('discharge mode: before, in hospital and after, without changing the medicine list', async () => {
    const services = createMockServicesV2({ delayMs: 0, fail: () => null });
    const add = async (title: string) => (await services.documents.add(IDS.ramesh, new File([placeholderPdf([title])], `${title}.pdf`, { type: 'application/pdf' }), { source: 'upload' })).record;
    const summary = await add('Discharge summary');
    await services.documents.update(summary.id, { kind: 'discharge_summary', title: 'Discharge summary', prescriberId: IDS.prescribers.rao, clinicalDate: '2026-11-10' });
    await services.prescriptions.save(summary.id, IDS.prescribers.rao, [
      { lineIndex: 0, productName: 'Glycomet 500', ingredients: [{ name: 'metformin', strength: 500, unit: 'mg' }], form: 'tablet', dosesPerDay: 2, instruction: '1 tablet, twice a day', warnings: [] },
      { lineIndex: 1, productName: 'Telma 80', ingredients: [{ name: 'telmisartan', strength: 80, unit: 'mg' }], form: 'tablet', dosesPerDay: 1, instruction: '1 tablet, morning', warnings: [] },
      { lineIndex: 2, productName: 'Pantocid 40', ingredients: [{ name: 'pantoprazole', strength: 40, unit: 'mg' }], form: 'tablet', dosesPerDay: 1, instruction: '1 tablet, before breakfast', warnings: [] },
    ]);
    const chart = await add('Medication chart');
    await services.documents.update(chart.id, { kind: 'prescription', title: 'Medication chart', prescriberId: IDS.prescribers.rao, clinicalDate: '2026-11-08' });
    await services.prescriptions.save(chart.id, IDS.prescribers.rao, [
      { lineIndex: 0, productName: 'Inj. Pantop 40', ingredients: [{ name: 'pantoprazole', strength: 40, unit: 'mg' }], form: 'other', dosesPerDay: 1, instruction: 'once a day', warnings: [] },
    ]);
    const routineBefore = await services.routine.list(IDS.ramesh);

    const { router } = renderAt(`/records/${summary.id}`, services);
    await userEvent.click(await screen.findByRole('link', { name: 'Compare before, in hospital and after' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Before, in hospital and after' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/records/${summary.id}/discharge`);
    expect(await screen.findByText(/It does not change the medicine list/)).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Started' })).getByText('Pantocid 40')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Changed' })).getByText('Strength: 40 mg → 80 mg')).toBeInTheDocument();
    const stopped = within(screen.getByRole('list', { name: 'Stopped' }));
    expect(stopped.getByText('Amlodipine 10 mg')).toBeInTheDocument();
    expect(stopped.getByText('Dolo 650')).toBeInTheDocument();
    expect(screen.getByRole('table')).toHaveTextContent('Glycomet 500');

    // In hospital: chosen from another record.
    await userEvent.selectOptions(screen.getByLabelText(/Medicines given in hospital/), chart.id);
    await waitFor(() => expect(screen.getByRole('table')).toHaveTextContent('Inj. Pantop 40'));
    expect(router.state.location.search).toBe(`?hospital=${chart.id}`);
    expect(screen.getByRole('link', { name: 'Review changes to the medicine list' })).toHaveAttribute('href', `/records/${summary.id}/review`);
    expect(await services.routine.list(IDS.ramesh)).toEqual(routineBefore);
  });

  it('shows no medicines section for a discharge summary without saved medicines', async () => {
    const services = createMockServicesV2({ delayMs: 0, fail: () => null });
    const { record } = await services.documents.add(IDS.ramesh, new File([placeholderPdf(['Discharge Summary'])], 'discharge.pdf', { type: 'application/pdf' }), { source: 'upload' });
    await services.documents.update(record.id, { kind: 'discharge_summary', title: 'Discharge summary', clinicalDate: '2026-11-10' });
    renderAt(`/records/${record.id}`, services);
    expect(await screen.findByRole('heading', { level: 1, name: 'Discharge summary' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /^Medicines on/ })).toBeNull();
  });

  it("never shows another profile's record", async () => {
    localStorage.setItem('cv.profileId', IDS.lakshmi);
    renderAt(`/records/${D.lipidProfile}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Record not found' })).toBeInTheDocument();
    expect(screen.queryByText('Lakeside Diagnostics')).toBeNull();
  });
});

describe('record detail: delete', () => {
  async function withSharedSnapshot() {
    const services = createMockServicesV2({ delayMs: 0, fail: () => null });
    const snapshot = await services.passport.snapshot(IDS.ramesh, 'share');
    const link = await services.sharing.create(snapshot.id, 24);
    return { services, snapshot, link };
  }

  it('lists the passports that mention it and turns off their links', async () => {
    const { services, snapshot, link } = await withSharedSnapshot();
    const { router } = renderAt(`/records/${D.lipidProfile}`, services);
    await screen.findByRole('heading', { level: 1, name: 'Lipid profile' });
    await userEvent.click(screen.getByRole('button', { name: 'Delete this record' }));

    const dialog = await screen.findByRole('dialog', { name: 'Delete Lipid profile?' });
    const list = await within(dialog).findByRole('list', { name: 'Saved passports that list this record' });
    expect(within(list).getByText(/^Passport revision 1, shared on \d+ \w{3} \d{4}$/)).toBeInTheDocument();
    const revoke = within(dialog).getByRole('checkbox', { name: 'Also turn off the active link to this passport' });
    expect(revoke).toBeChecked();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    expect(await screen.findByText('Deleted Lipid profile and turned off one link')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/records');
    await expect(services.documents.get(D.lipidProfile)).rejects.toMatchObject({ code: 'not_found' });
    expect((await services.sharing.list(IDS.ramesh)).find((l) => l.id === link.id)?.revoked).toBe(true);
    const kept = await services.passport.getSnapshot(snapshot.id);
    expect(kept.passport.documents.find((d) => d.documentId === D.lipidProfile)?.removedAt).not.toBeNull();
  });

  it('keeps the links active when the box is cleared', async () => {
    const { services, link } = await withSharedSnapshot();
    renderAt(`/records/${D.ecg}`, services);
    await screen.findByRole('heading', { level: 1, name: 'ECG report' });
    await userEvent.click(screen.getByRole('button', { name: 'Delete this record' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete ECG report?' });
    await userEvent.click(await within(dialog).findByRole('checkbox', { name: /Also turn off/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Deleted ECG report')).toBeInTheDocument();
    expect((await services.sharing.list(IDS.ramesh)).find((l) => l.id === link.id)?.revoked).toBe(false);
  });

  it('says so when no passport lists the record, and Cancel keeps it', async () => {
    const { services } = renderAt(`/records/${D.menon}`);
    await screen.findByRole('heading', { level: 1, name: 'Diabetes prescription' });
    await userEvent.click(screen.getByRole('button', { name: 'Delete this record' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete Diabetes prescription?' });
    expect(await within(dialog).findByText('No saved passport lists this record.')).toBeInTheDocument();
    expect(within(dialog).queryByRole('checkbox')).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect((await services.documents.get(D.menon)).id).toBe(D.menon);
  });
});

describe('records helpers', () => {
  it('groups undated records last, keeping the given order', () => {
    const doc = (id: string, clinicalDate: string | null) => ({ id, clinicalDate }) as never;
    const groups = groupByMonth([doc('a', null), doc('b', '2026-11-12'), doc('c', '2026-10-01'), doc('d', '2026-11-01')], (x) => x);
    expect(groups.map((g) => [g.label, g.items.map((i: { id: string }) => i.id)])).toEqual([
      ['November 2026', ['b', 'd']], ['October 2026', ['c']], ['Date not known', ['a']],
    ]);
  });

  it('builds the query, the matched text and question detection', () => {
    expect(toQuery({ ...NO_FILTERS, text: ' lipid ', kind: 'lab_report', facility: 'Lakeside Diagnostics', from: '2026-01-01' }))
      .toEqual({ sort: 'newest', text: 'lipid', kinds: ['lab_report'], facility: 'Lakeside Diagnostics', from: '2026-01-01' });
    expect(matchedText(['test name', 'doctor'])).toBe('Matched: test name, doctor');
    expect(matchedText([])).toBeNull();
  });

  it('validates and patches the details', async () => {
    const services = createMockServicesV2({ delayMs: 0, fail: () => null });
    const doc = await services.documents.get(D.hba1c);
    const values = detailsFrom(doc);
    expect(validateDetails({ ...values, clinicalDate: '2026-11-20' }, '2026-11-14').clinicalDate).toMatch(/future/);
    expect(detailsPatch(doc, values)).toEqual({});
    expect(detailsPatch(doc, { ...values, clinicalDate: '2026-11-10', tags: 'Blood test, Diabetes' }))
      .toEqual({ clinicalDate: '2026-11-10', tags: ['blood test', 'diabetes'] });
    expect(dateSourceText({ ...doc, clinicalDate: '2026-11-10', dateSource: 'user' })).toBe('Date set by you');
    expect(pagesText({ pageCount: null, pagesRead: null })).toBeNull();
    expect(pagesText({ pageCount: 3, pagesRead: 3 })).toBe('Read all 3 pages');
  });
});
