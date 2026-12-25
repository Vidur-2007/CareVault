import '../test/configureTesting';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IDS } from '../../contract/fixtures/sampleCase';
import type { CareVaultServices } from '../../contract/services';
import { App } from '../app/App';
import { routes } from '../app/routes';
import { placeholderPdf } from '../mock/placeholderPdf';
import { createMockServicesV2 } from '../mock/v2/createMockServicesV2';
import { medicinesOn } from '../lib/medicinesOn';

const pdf = (name: string, text = name) => new File([placeholderPdf([text])], name, { type: 'application/pdf' });
const photo = (name: string, bytes = [1, 2, 3]) => new File([new Uint8Array(bytes)], name, { type: 'image/jpeg' });

function renderAdd(opts: { fail?: string | null; services?: CareVaultServices; path?: string } = {}) {
  const services = opts.services ?? createMockServicesV2({ delayMs: 0, fail: () => opts.fail ?? null });
  const router = createMemoryRouter(routes, { initialEntries: [opts.path ?? '/records/add'] });
  render(<App services={services} router={router} />);
  return { services, router };
}

async function choose(file: File) {
  await userEvent.upload(await screen.findByLabelText('Choose a photo or PDF'), file);
}

const h1 = (name: string | RegExp) => screen.findByRole('heading', { level: 1, name });
const card = (name: string) => screen.getByRole('article', { name });

afterEach(() => {
  localStorage.removeItem('cv.profileId');
});

describe('add a record: saved first, duplicates', () => {
  async function withExisting() {
    const services = createMockServicesV2({ delayMs: 0, fail: () => null });
    const { record } = await services.documents.add(IDS.ramesh, pdf('first.pdf', 'same bytes'), { source: 'upload' });
    return { services, existing: record, count: (await services.documents.list(IDS.ramesh)).length };
  }

  it('"Use the existing record" removes the new copy and opens the existing one', async () => {
    const { services, existing, count } = await withExisting();
    const { router } = renderAdd({ services });
    await choose(pdf('again.pdf', 'same bytes'));
    expect(await screen.findByText(/This file is already in the records \(added \d+ \w+ \d{4}\)/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Use the existing record' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/records/${existing.id}`));
    expect(await services.documents.list(IDS.ramesh)).toHaveLength(count);
  });

  it('"Keep both" keeps the new copy and reads it', async () => {
    const { services, count } = await withExisting();
    renderAdd({ services });
    await choose(pdf('again.pdf', 'same bytes'));
    await userEvent.click(await screen.findByRole('button', { name: 'Keep both' }));
    expect(await h1('The details')).toBeInTheDocument();
    expect(await services.documents.list(IDS.ramesh)).toHaveLength(count + 1);
  });

  it('"Cancel" removes the new copy and goes back to the start', async () => {
    const { services, count } = await withExisting();
    renderAdd({ services });
    await choose(pdf('again.pdf', 'same bytes'));
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('button', { name: 'Take a photo' })).toBeInTheDocument();
    expect(await services.documents.list(IDS.ramesh)).toHaveLength(count);
  });

  it('leaving the flow keeps the original as "Not added yet"', async () => {
    const { services } = renderAdd();
    await choose(pdf('lipid-profile-2026-11-20.pdf'));
    expect(await h1('The details')).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('link', { name: 'Records' }).at(-1)!);
    expect(await h1('Records')).toBeInTheDocument();
    const left = (await services.documents.list(IDS.ramesh)).find((d) => d.title === 'lipid profile 2026 11 20')!;
    expect(left.state).toBe('pending_review');
    expect(await screen.findByRole('link', { name: 'lipid profile 2026 11 20' })).toBeInTheDocument();
    expect(screen.getAllByText('Not added yet').length).toBeGreaterThanOrEqual(2);
  });
});

describe('add a record: reading', () => {
  // A photo is prepared before it is sent: AddHandwritten.test.tsx. A PDF page is sent as it is.
  it('shows the consent panel for a PDF, and reads with the cloud only after "Send this page"', async () => {
    const services = createMockServicesV2({ delayMs: 0, fail: () => 'cloud_consent' });
    const read = vi.spyOn(services.reading, 'read');
    renderAdd({ services });
    await choose(pdf('scan.pdf'));
    expect(await screen.findByRole('heading', { name: 'This page is hard to read on the device. Send this one page to the cloud reader?' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retake the photo' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enter by hand' })).toBeInTheDocument();
    expect(read.mock.calls.map((c) => c[1])).toEqual([{ allowCloud: false }]);
    await userEvent.click(screen.getByRole('button', { name: 'Send this page' }));
    expect(await h1('The details')).toBeInTheDocument();
    expect(read.mock.calls.map((c) => c[1])).toEqual([{ allowCloud: false }, { allowCloud: true, cloudImage: undefined }]);
    expect(screen.queryByRole('note', { name: /printed English only/ })).toBeNull();
  });

  it('offers no cloud reading when the server has none, and sends nothing', async () => {
    const services = createMockServicesV2({ delayMs: 0, fail: () => 'cloud_consent' });
    const real = services.settings.get.bind(services.settings);
    vi.spyOn(services.settings, 'get').mockImplementation(async () => ({ ...(await real()), cloudReadingAvailable: false }));
    const read = vi.spyOn(services.reading, 'read');
    renderAdd({ services });
    await choose(photo('pack.jpg'));
    expect(await screen.findByRole('heading', { name: 'This page is hard to read on the device.' })).toBeInTheDocument();
    expect(screen.getByText(/Cloud reading is not set up on this server, so nothing was sent/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send this page' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retake the photo' })).toBeInTheDocument();
    expect(read.mock.calls.map((c) => c[1])).toEqual([{ allowCloud: false }]);
    expect(screen.getByText(/The reader on this device reads printed English only/)).toBeInTheDocument();
  });

  it('a photo read on the device says plainly it was read by the English-only reader', async () => {
    const services = createMockServicesV2({ delayMs: 0, fail: () => null });
    const real = services.settings.get.bind(services.settings);
    vi.spyOn(services.settings, 'get').mockImplementation(async () => ({ ...(await real()), cloudReadingAvailable: false }));
    renderAdd({ services });
    await choose(photo('pack.jpg'));
    expect(await h1('The details')).toBeInTheDocument();
    const note = await screen.findByRole('note', { name: 'Read on this device, by a reader for printed English only' });
    expect(note).toHaveTextContent('Handwriting, and words in Hindi, Tamil or other languages, may be missed or misread.');
    expect(await within(note).findByText(/Cloud reading is not available on this server/)).toBeInTheDocument();
  });

  it('a PDF read from its text, or a page read by the cloud reader, has no such note', async () => {
    renderAdd();
    await choose(pdf('report.pdf'));
    expect(await h1('The details')).toBeInTheDocument();
    expect(screen.queryByRole('note', { name: /printed English only/ })).toBeNull();
  });

  it('"Enter by hand" from the consent panel goes to an empty details step', async () => {
    renderAdd({ fail: 'cloud_consent' });
    await choose(pdf('report.pdf'));
    await userEvent.click(await screen.findByRole('button', { name: 'Enter by hand' }));
    expect(await h1('The details')).toBeInTheDocument();
    expect(screen.getByText('Type the details from the document.')).toBeInTheDocument();
  });

  it('a locked PDF is kept, with the message to fill in the details by hand', async () => {
    const { services } = renderAdd();
    await choose(pdf('bank-locked.pdf'));
    expect(await screen.findByText('This PDF is password-protected. It is saved; fill in the details by hand.')).toBeInTheDocument();
    expect((await services.documents.list(IDS.ramesh)).some((d) => d.title === 'bank locked')).toBe(true);
  });

  it('says how many pages were read when not all were', async () => {
    renderAdd();
    await choose(pdf('lipid-scan-5-pages-2026-11-01.pdf'));
    expect(await screen.findByText(/Read 2 of 5 pages/)).toBeInTheDocument();
    expect(screen.getByText(/The other pages were not read/)).toBeInTheDocument();
  });
});

describe('add a record: the demo prescription and Check the values', () => {
  async function toCheckStep() {
    const ctx = renderAdd();
    await choose(pdf('rx-rao-2026-11-13.pdf'));
    expect(await h1('The details')).toBeInTheDocument();
    expect(screen.getByLabelText('Type of record')).toHaveValue('prescription');
    expect(screen.getByLabelText('Doctor')).toHaveValue(IDS.prescribers.rao);
    expect(screen.getByLabelText('Date on the document')).toHaveValue('2026-11-13');
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await h1('Check the values')).toBeInTheDocument();
    return ctx;
  }

  it('corrects "7? mg" to 75 mg, then saves the prescription with "Aspirin 75 mg"', async () => {
    const { services, router } = await toCheckStep();
    const aspirin = screen.getByRole('article', { name: /^Aspirin/ });
    const contains = within(aspirin).getByRole('group', { name: 'Contains' });
    expect(within(contains).getByText('7? mg', { selector: 'code' })).toBeInTheDocument();
    expect(within(contains).getByText('Unclear digit')).toBeInTheDocument();
    expect(within(contains).queryByRole('button', { name: 'It is right' })).toBeNull(); // nothing was read to confirm
    await userEvent.click(within(aspirin).getByRole('button', { name: 'Show the original (page 1)' }));

    // The three clear lines take one comparison each.
    for (const name of ['Amlodipine 10 mg', 'Telmisartan 80 mg', 'Rosuvastatin 10 mg']) {
      await userEvent.click(within(card(name)).getByRole('button', { name: 'This line matches the paper' }));
      expect(within(card(name)).getByText('Checked')).toBeInTheDocument();
    }
    await userEvent.click(within(contains).getByRole('button', { name: 'Edit the value' }));
    await userEvent.click(within(contains).getByRole('button', { name: 'Use this' }));
    expect(within(contains).getByLabelText('Strength')).toHaveAccessibleDescription(/Type it from the paper/);
    await userEvent.type(within(contains).getByLabelText('Strength'), '75');
    await userEvent.click(within(contains).getByRole('button', { name: 'Use this' }));
    expect(within(card('Aspirin 75 mg')).getByText('Aspirin 75 mg', { selector: 'span' })).toBeInTheDocument();
    await userEvent.click(within(card('Aspirin 75 mg')).getByRole('button', { name: 'This line matches the paper' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save the checks and continue' }));

    expect(await h1('Save the prescription')).toBeInTheDocument();
    expect(screen.getByText('Aspirin 75 mg')).toBeInTheDocument();
    expect(screen.getByText('4 checked')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save as current prescription' }));
    expect(await screen.findByText('Prescription saved in Records.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '1 new medicine added to the current routine. Which earlier medicines should stay on the list?' })).toBeInTheDocument();

    const id = router.state.location.pathname === '/records/add'
      ? (await services.documents.list(IDS.ramesh)).find((d) => d.clinicalDate === '2026-11-13')!.id : '';
    expect(screen.getByRole('link', { name: 'Review changes' })).toHaveAttribute('href', `/records/${id}/review`);
    const fields = await services.documents.fields(id);
    expect(fields.find((f) => f.lineIndex === 3 && f.field === 'strength')).toMatchObject({ status: 'user_corrected', value: '75', raw: '7? mg' });
    const lines = await services.prescriptions.lines(id);
    expect(lines.map((l) => [l.productName, l.verified])).toEqual([
      ['Amlodipine 10 mg', true], ['Telmisartan 80 mg', true], ['Rosuvastatin 10 mg', true], ['Aspirin 75 mg', true],
    ]);
    expect((await services.documents.get(id)).state).toBe('filed');
    const routine = await services.routine.list(IDS.ramesh);
    expect(routine.filter((m) => m.productName === 'Aspirin 75 mg')).toMatchObject([
      { status: 'taking', sourceDocumentId: id, source: 'from_prescription' },
    ]);
    expect(routine.find((m) => m.id === IDS.medicines.telmisartan40)?.status).toBe('taking');
    expect(routine.some((m) => m.productName === 'Telmisartan 80 mg')).toBe(false);
    const review = await services.routine.proposalFor(id);
    expect(review?.rows.find((r) => r.line?.productName === 'Aspirin 75 mg')?.decision).toBe('started');
    expect(review?.rows.find((r) => r.kind === 'not_mentioned')?.decision).toBeNull();

    // "Not now" puts the review off; it stays reopenable from the record page.
    const dismiss = vi.spyOn(services.routine, 'dismiss');
    await userEvent.click(screen.getByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/records/${id}`));
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('link', { name: 'Review changes to the current medicine list' })).toHaveAttribute('href', `/records/${id}/review`);
  });

  it('"Keep as unknown" keeps the line unverified', async () => {
    const { services } = await toCheckStep();
    const aspirin = screen.getByRole('article', { name: /^Aspirin/ });
    // The clear values are confirmed together; the one that is not clear is left for its own answer.
    await userEvent.click(within(aspirin).getByRole('button', { name: 'The rest matches the paper' }));
    expect(within(aspirin).getByText('1 value not clear')).toBeInTheDocument();
    await userEvent.click(within(aspirin).getByRole('button', { name: 'Keep as unknown' }));
    expect(within(aspirin).getByText('Kept as unknown')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save the checks and continue' }));
    expect(await h1('Save the prescription')).toBeInTheDocument();
    expect(screen.getByText('Aspirin 7? mg')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save as current prescription' }));
    await screen.findByText(/Prescription saved/);
    const doc = (await services.documents.list(IDS.ramesh)).find((d) => d.clinicalDate === '2026-11-13')!;
    expect((await services.documents.fields(doc.id)).find((f) => f.lineIndex === 3 && f.field === 'strength')?.status).toBe('unknown');
    expect((await services.prescriptions.lines(doc.id)).find((l) => l.lineIndex === 3)?.verified).toBe(false);
    expect((await services.routine.list(IDS.ramesh)).some((m) => m.productName.startsWith('Aspirin'))).toBe(false);
  });

  it('a strength kept as unknown is counted apart from the checked ones on every screen, and stays off the list', async () => {
    const { services } = await toCheckStep();
    for (const name of ['Amlodipine 10 mg', 'Telmisartan 80 mg', 'Rosuvastatin 10 mg']) {
      await userEvent.click(within(card(name)).getByRole('button', { name: 'This line matches the paper' }));
    }
    const aspirin = screen.getByRole('article', { name: /^Aspirin/ });
    await userEvent.click(within(aspirin).getByRole('button', { name: 'Keep as unknown' }));
    await userEvent.click(within(aspirin).getByRole('button', { name: 'This line matches the paper' }));

    // Check the values: every value has an answer, but the unknown strength is not counted as checked.
    expect(within(aspirin).getByText('Kept as unknown')).toBeInTheDocument();
    expect(within(aspirin).getByText(/^Strength unknown: this medicine is not checked/)).toBeInTheDocument();
    expect(screen.getByText('3 checked')).toBeInTheDocument();
    expect(screen.getByText('1 strength unknown')).toBeInTheDocument();
    expect(screen.queryByText('4 checked')).toBeNull();
    expect(screen.queryByText(/medicines checked/)).toBeNull();
    expect(screen.getByText(/stays off the medicine list and the calendar until someone reads it/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save the checks and continue' }));

    // Save the prescription: the same counts, and the line says what is unknown, not "Not checked yet".
    expect(await h1('Save the prescription')).toBeInTheDocument();
    expect(screen.getByText('3 checked')).toBeInTheDocument();
    expect(screen.getByText('1 strength unknown')).toBeInTheDocument();
    expect(screen.queryByText('Not checked yet')).toBeNull();
    expect(screen.getAllByText('Checked')).toHaveLength(3);
    expect(screen.getByText('Strength unknown')).toBeInTheDocument();
    expect(screen.getByText('One medicine has a value kept as unknown. Kept, but not added to any list until someone reads it.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save as current prescription' }));

    // Done: the saved document apart from the changes that wait, each named, with the review first.
    expect(await screen.findByText('Prescription saved in Records.')).toBeInTheDocument();
    expect(screen.getByText('3 checked')).toBeInTheDocument();
    expect(screen.getByText('1 strength unknown')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'The current medicine list is unchanged. Which earlier medicines should stay on the list?' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Waiting for your review' })).toBeInTheDocument();
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(expect.arrayContaining([
      'Telmisartan: 40 mg on the list, 80 mg on this prescription.',
      'Aspirin: strength unknown. It stays off the medicine list and the calendar until it is checked.',
      'Atorvastatin: on the list, not on this prescription.',
    ]));
    const doc = (await services.documents.list(IDS.ramesh)).find((d) => d.clinicalDate === '2026-11-13')!;
    const actions = screen.getByRole('link', { name: 'Review changes' });
    expect(actions).toHaveAttribute('href', `/records/${doc.id}/review`);
    // The review is the first action of the step.
    expect(actions.parentElement?.firstElementChild).toBe(actions);
    expect(screen.getByRole('button', { name: 'Not now' })).toBeInTheDocument();

    // The unknown strength stays unknown and off the routine, so off the calendar too.
    expect((await services.documents.fields(doc.id)).find((f) => f.lineIndex === 3 && f.field === 'strength')?.status).toBe('unknown');
    expect((await services.prescriptions.lines(doc.id)).map((l) => [l.productName, l.verified])).toEqual([
      ['Amlodipine 10 mg', true], ['Telmisartan 80 mg', true], ['Rosuvastatin 10 mg', true], ['Aspirin 7? mg', false],
    ]);
    const routine = await services.routine.list(IDS.ramesh);
    expect(routine.some((m) => m.productName.startsWith('Aspirin'))).toBe(false);
    const day = medicinesOn(routine, '2026-11-14');
    expect([...day.slots.flatMap((x) => x.medicines), ...day.asNeeded, ...day.unset].some((m) => m.productName.startsWith('Aspirin'))).toBe(false);
    expect(routine.find((m) => m.id === IDS.medicines.telmisartan40)?.status).toBe('taking');

    // Reopened, the record says the same: three checked, the strength unknown.
    await userEvent.click(screen.getByRole('button', { name: 'Not now' }));
    const saved = await screen.findByRole('region', { name: 'Medicines on this prescription' });
    expect(await within(saved).findAllByText('Checked')).toHaveLength(3);
    expect(within(saved).getByText('Strength unknown')).toBeInTheDocument();
    expect(within(saved).queryByText('Not checked yet')).toBeNull();
  });

  it('each medicine on the prescription gets its times: suggested from the paper, set here, and saved with the line', async () => {
    const { services } = await toCheckStep();
    for (const name of ['Amlodipine 10 mg', 'Telmisartan 80 mg', 'Rosuvastatin 10 mg']) {
      await userEvent.click(within(card(name)).getByRole('button', { name: 'This line matches the paper' }));
    }
    await userEvent.click(within(screen.getByRole('article', { name: /^Aspirin/ })).getByRole('button', { name: 'The rest matches the paper' }));
    await userEvent.click(within(screen.getByRole('article', { name: /^Aspirin/ })).getByRole('button', { name: 'Keep as unknown' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save the checks and continue' }));
    expect(await h1('Save the prescription')).toBeInTheDocument();

    const rows = screen.getAllByText('When taken:');
    expect(rows).toHaveLength(4);
    await userEvent.click(screen.getByRole('button', { name: 'Set the times for Amlodipine 10 mg' }));
    const editor = screen.getByRole('group', { name: 'When is Amlodipine 10 mg taken?' });
    await userEvent.click(within(editor).getByRole('button', { name: 'At set times' }));
    for (const b of within(editor).queryAllByRole('button', { pressed: true })) if (!['At set times', 'Every day'].includes(b.textContent ?? '')) await userEvent.click(b);
    // A times choice needs a time.
    await userEvent.click(screen.getByRole('button', { name: 'Use these times' }));
    expect(within(editor).getByRole('alert')).toHaveTextContent('Choose at least one time');
    await userEvent.click(within(editor).getByRole('button', { name: 'Before breakfast' }));
    await userEvent.click(within(editor).getByRole('button', { name: 'Bedtime' }));
    await userEvent.click(screen.getByRole('button', { name: 'Use these times' }));
    expect(screen.getByText('Before breakfast and bedtime, every day')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Save as current prescription' }));
    await screen.findByText(/Prescription saved/);
    const doc = (await services.documents.list(IDS.ramesh)).find((d) => d.clinicalDate === '2026-11-13')!;
    const lines = await services.prescriptions.lines(doc.id);
    expect(lines.find((l) => l.productName === 'Amlodipine 10 mg')?.schedule).toEqual({ slots: ['before_breakfast', 'bedtime'], days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], asNeeded: false, confirmed: true });
    // The others keep only a suggestion: nothing the user did not set is marked as confirmed.
    expect(lines.filter((l) => l.productName !== 'Amlodipine 10 mg').every((l) => !l.schedule?.confirmed)).toBe(true);
  });

  it('"Check later" keeps the answers given, and the record page takes the user back to finish', async () => {
    const { services, router } = await toCheckStep();
    await userEvent.click(within(card('Amlodipine 10 mg')).getByRole('button', { name: 'This line matches the paper' }));
    await userEvent.click(screen.getByRole('button', { name: 'Check later' }));
    expect(await screen.findByRole('heading', { name: 'One value is not clear' })).toBeInTheDocument();
    expect(screen.getAllByText('Not added yet').length).toBeGreaterThan(0);
    const id = router.state.location.pathname.split('/').at(-1)!;
    expect((await services.documents.fields(id)).filter((f) => f.lineIndex === 0).every((f) => f.status === 'user_confirmed')).toBe(true);

    await userEvent.click(screen.getByRole('link', { name: 'Finish adding it' }));
    expect(await h1('The details')).toBeInTheDocument();
    expect(screen.getByLabelText('Doctor')).toHaveValue(IDS.prescribers.rao);
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await h1('Check the values')).toBeInTheDocument();
    expect(screen.getByText('1 checked')).toBeInTheDocument();
    expect(screen.getByText('3 not checked yet')).toBeInTheDocument();
  });

  it('a record left before its details were saved can be finished too', async () => {
    const { services, router } = renderAdd();
    const { record } = await services.documents.add(IDS.ramesh, pdf('something-new.pdf'), { source: 'upload' });
    expect(record.kind).toBe('other');
    await router.navigate(`/records/${record.id}`);
    expect(await screen.findByRole('link', { name: 'Finish adding it' })).toHaveAttribute('href', `/records/add?resume=${record.id}`);
    expect(screen.queryByRole('button', { name: 'Add to the records' })).toBeNull();
  });
});

describe('add a record: pack photos and retaking', () => {
  async function packAtCheck() {
    const ctx = renderAdd();
    await choose(photo('pack.jpg'));
    expect(await h1('The details')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await h1('Check the values')).toBeInTheDocument();
    return ctx;
  }

  it('ends with "Add it to the medicine list?" and adds the pack as taken after the checks', async () => {
    const { services } = await packAtCheck();
    await userEvent.click(within(card('Dolo 650')).getByRole('button', { name: 'This line matches the paper' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save the checks and continue' }));
    expect(await h1('Add it to the medicine list?')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Doses a day (optional)'), '3');
    await userEvent.click(screen.getByRole('button', { name: 'He takes it' }));
    expect(await screen.findByText('Dolo 650 is now in the medicine list.')).toBeInTheDocument();
    const added = (await services.routine.list(IDS.ramesh)).filter((m) => m.productName === 'Dolo 650');
    expect(added.map((m) => [m.source, m.status, m.dosesPerDay])).toEqual([['from_pack', 'taking', 3], ['from_pack', 'taking', 3]]);
  });

  it('the save panel on Check the values is small: one short line and the buttons', async () => {
    await packAtCheck();
    const panel = screen.getByRole('region', { name: 'Save the checks' });
    const note = within(panel).getByText(/check the rest later/);
    expect(note.textContent!.length).toBeLessThanOrEqual(110);
    expect(within(panel).getAllByRole('paragraph')).toHaveLength(1);
    expect(panel).toHaveClass('p-3');
    for (const b of within(panel).getAllByRole('button')) expect(b).toHaveClass('min-h-11', 'px-4');
  });

  it('a pack that makes a serious interaction with the list says so, with its source, before it is added', async () => {
    const services = createMockServicesV2({ delayMs: 0, fail: () => null });
    await services.routine.add(IDS.ramesh, {
      productName: 'Warfarin 2 mg', ingredients: [{ name: 'warfarin', strength: 2, unit: 'mg' }], form: 'tablet', dosesPerDay: 1, instruction: '',
    }, { status: 'taking', source: 'caregiver_reported', documentId: null });
    renderAdd({ services });
    await choose(photo('brufen-pack.jpg'));
    expect(await h1('The details')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await h1('Check the values')).toBeInTheDocument();
    await userEvent.click(within(card('Brufen 400')).getByRole('button', { name: 'This line matches the paper' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save the checks and continue' }));
    expect(await h1('Add it to the medicine list?')).toBeInTheDocument();
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('A serious interaction with a medicine on the list')).toBeInTheDocument();
    const list = within(alert).getByRole('list', { name: 'Serious interactions' });
    expect(list.textContent).toMatch(/warfarin/i);
    expect(list.textContent).toMatch(/Brufen 400|ibuprofen/i);
    expect(within(alert).getByRole('link', { name: /US FDA label for warfarin/ })).toBeInTheDocument();
    // Still the person's choice: the buttons stay.
    expect(screen.getByRole('button', { name: 'He takes it' })).toBeEnabled();
  });

  it('the gate sends an unchecked pack back to Check the values', async () => {
    await packAtCheck();
    await userEvent.click(screen.getByRole('button', { name: 'Save the checks and continue' }));
    // Nothing decided: the save is not offered yet.
    expect(screen.getByRole('button', { name: 'Save the checks and continue' })).toBeDisabled();
  });

  it('"Retake the photo" keeps the earlier decisions on the new photo', async () => {
    const { services } = await packAtCheck();
    const contains = within(card('Dolo 650')).getByRole('group', { name: 'Contains' });
    await userEvent.click(within(contains).getByRole('button', { name: /^Edit/ }));
    // The box starts with the value read, so a small fix is quick.
    expect(within(contains).getByLabelText('Strength')).toHaveValue('650');
    await userEvent.clear(within(contains).getByLabelText('Strength'));
    await userEvent.type(within(contains).getByLabelText('Strength'), '500');
    await userEvent.click(within(contains).getByRole('button', { name: 'Use this' }));
    await userEvent.click(screen.getByRole('button', { name: 'Retake the photo' }));

    expect(await screen.findByRole('heading', { name: /Retake the photo of/ })).toBeInTheDocument();
    const earlier = (await services.documents.list(IDS.ramesh)).find((d) => d.mimeType === 'image/jpeg')!;
    expect((await services.documents.fields(earlier.id)).find((f) => f.field === 'strength')).toMatchObject({ status: 'user_corrected', value: '500' });

    await choose(photo('pack-again.jpg', [4, 5, 6]));
    expect(await h1('The details')).toBeInTheDocument();
    expect(screen.getByText(/with your earlier checks applied/)).toBeInTheDocument();
    const fresh = (await services.documents.list(IDS.ramesh)).find((d) => d.mimeType === 'image/jpeg' && d.id !== earlier.id)!;
    const fields = await services.documents.fields(fresh.id);
    expect(fields.find((f) => f.field === 'strength')).toMatchObject({ status: 'user_corrected', value: '500' });
    // "It is right" carries over because the new photo reads the same unit.
    expect(fields.find((f) => f.field === 'unit')).toMatchObject({ status: 'user_confirmed', value: 'mg' });
    // The name was not decided before, so it still waits for a look.
    expect(fields.find((f) => f.field === 'medicine_name')?.status).toBe('extracted');

    await userEvent.click(screen.getByRole('button', { name: 'Remove the earlier photo' }));
    await screen.findByText('The earlier photo was removed');
    await expect(services.documents.get(earlier.id)).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('add a record: patient and doctor', () => {
  it('a mismatch must be answered; "Yes" confirms the name and goes on', async () => {
    const { services } = renderAdd();
    await choose(pdf('ecg-mismatch-2026-11-01.pdf'));
    expect(await screen.findByRole('heading', { name: 'The name on it is Sunita Rao. Is it Ramesh Iyer’s record?' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('Please say whose record this is first.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Yes, it is Ramesh’s even so' }));
    expect(await screen.findByText(/Noted: it is Ramesh Iyer/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await h1('Add it to the records?')).toBeInTheDocument();
    const doc = (await services.documents.list(IDS.ramesh)).find((d) => d.patientNameRead === 'Sunita Rao')!;
    expect((await services.documents.fields(doc.id)).find((f) => f.field === 'patient_name')?.status).toBe('user_confirmed');
    await userEvent.click(screen.getByRole('button', { name: 'Add it' }));
    expect(await screen.findByText(/is in the records\./)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Open the record' }));
    expect(await screen.findByText("Sunita Rao · does not match Ramesh Iyer · you confirmed it is Ramesh Iyer's record")).toBeInTheDocument();
    expect(screen.queryByText('Whose record?')).toBeNull();
  });

  it('"It is someone else’s here" moves the record', async () => {
    const { services, router } = renderAdd();
    await choose(pdf('ecg-mismatch-2026-11-01.pdf'));
    await userEvent.click(await screen.findByRole('button', { name: 'It is someone else’s here' }));
    await userEvent.selectOptions(screen.getByLabelText('Whose record is it?'), 'Lakshmi Iyer (Mother)');
    await userEvent.click(screen.getByRole('button', { name: 'Move it' }));
    expect(await screen.findByText(/^Moved to Lakshmi Iyer's records/)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/records');
    expect((await services.documents.list(IDS.lakshmi)).some((d) => d.patientNameRead === 'Sunita Rao')).toBe(true);
    expect((await services.documents.list(IDS.ramesh)).some((d) => d.patientNameRead === 'Sunita Rao')).toBe(false);
  });

  it('"Not ours" removes the record', async () => {
    const { services } = renderAdd();
    await choose(pdf('ecg-mismatch-2026-11-01.pdf'));
    await userEvent.click(await screen.findByRole('button', { name: 'Not ours: remove it' }));
    expect(await screen.findByText(/^Removed /)).toBeInTheDocument();
    expect((await services.documents.list(IDS.ramesh)).some((d) => d.patientNameRead === 'Sunita Rao')).toBe(false);
  });

  it('"Add this doctor" adds the doctor read on the prescription and selects them', async () => {
    localStorage.setItem('cv.profileId', IDS.lakshmi);
    const { services } = renderAdd();
    await choose(pdf('rx-rao-2026-11-13.pdf'));
    expect(await screen.findByText(/“Dr. Kavita Rao” was read from the document but is not one of Lakshmi’s doctors/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add this doctor' }));
    expect(screen.getByLabelText("Doctor's name")).toHaveValue('Dr. Kavita Rao');
    await userEvent.type(screen.getByLabelText('Specialty (optional)'), 'Cardiology');
    await userEvent.click(screen.getByRole('button', { name: 'Save the doctor' }));
    const added = (await services.profiles.prescribers(IDS.lakshmi)).find((p) => p.name === 'Dr. Kavita Rao')!;
    await waitFor(() => expect(screen.getByLabelText('Doctor')).toHaveValue(added.id));
    expect(added.specialty).toBe('Cardiology');
  });
});

describe('add a record: a doctor typed but not saved', () => {
  it('Continue saves the doctor too', async () => {
    localStorage.setItem('cv.profileId', IDS.lakshmi);
    const { services } = renderAdd();
    await choose(pdf('rx-rao-2026-11-13.pdf'));
    await userEvent.click(await screen.findByRole('button', { name: 'Add this doctor' }));
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(async () => expect((await services.profiles.prescribers(IDS.lakshmi)).map((p) => p.name)).toContain('Dr. Kavita Rao'));
    expect(screen.queryByText(/Please choose the doctor/)).toBeNull();
  });
});

describe('add a record: no Gmail import', () => {
  it('offers only a photo or a file, even from an old ?from=gmail link', async () => {
    renderAdd({ path: '/records/add?from=gmail' });
    expect(await screen.findByRole('button', { name: 'Take a photo' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Choose a photo or PDF' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Gmail/ })).toBeNull();
    expect(screen.queryByText(/Gmail/)).toBeNull();
  });
});

describe('Check the values page', () => {
  async function packRecord() {
    const services = createMockServicesV2({ delayMs: 0, fail: () => null });
    const { record } = await services.documents.add(IDS.ramesh, photo('pack.jpg'), { source: 'camera' });
    await services.reading.read(record.id, { allowCloud: false });
    return { services, record };
  }

  it('saves the checks at once and returns to the record', async () => {
    const { services, record } = await packRecord();
    const review = vi.spyOn(services.documents, 'reviewFields');
    const { router } = renderAdd({ services, path: `/records/${record.id}/verify` });
    expect(await h1('Check the values')).toBeInTheDocument();
    expect(document.title).toBe('Check the values · CareVault');
    await userEvent.click(within(await screen.findByRole('article', { name: 'Dolo 650' })).getByRole('button', { name: 'This line matches the paper' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save the checks' }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/records/${record.id}`));
    // One call with every decision.
    expect(review).toHaveBeenCalledTimes(1);
    expect(new Set(review.mock.calls[0][1].map((d) => d.action))).toEqual(new Set(['confirm']));
    expect(await screen.findByText('Checks saved')).toBeInTheDocument();
  });

  it('"Retake the photo" opens the add flow for that record', async () => {
    const { services, record } = await packRecord();
    const { router } = renderAdd({ services, path: `/records/${record.id}/verify` });
    await userEvent.click(await screen.findByRole('button', { name: 'Retake the photo' }));
    await waitFor(() => expect(router.state.location.search).toBe(`?retake=${record.id}`));
    expect(await screen.findByRole('heading', { name: /Retake the photo of pack/ })).toBeInTheDocument();
  });
});

describe('add a record: a discharge summary with medicines on discharge', () => {
  it('asks for the doctor, then saves the medicines like a prescription and keeps the kind', async () => {
    const services = createMockServicesV2({ delayMs: 0, fail: () => null });
    const original = services.reading.read.bind(services.reading);
    vi.spyOn(services.reading, 'read').mockImplementation(async (id, opts) => ({
      ...(await original(id, opts)),
      kind: 'discharge_summary',
      title: 'Discharge summary',
      clinicalDate: '2026-11-10',
      prescriberName: 'Dr. Anita Varghese',
      fields: [],
      lines: [
        { lineIndex: 0, productName: 'Glycomet 500', ingredients: [{ name: 'metformin', strength: 500, unit: 'mg' }], form: 'tablet', dosesPerDay: 2, instruction: '1 tablet, twice a day, after food', warnings: [] },
        { lineIndex: 1, productName: 'Atorva 10', ingredients: [], form: 'tablet', dosesPerDay: 1, instruction: '1 tablet, night', warnings: [] },
      ],
    }));
    const { router } = renderAdd({ services });
    await choose(pdf('discharge.pdf'));
    expect(await h1('The details')).toBeInTheDocument();
    expect(screen.getByLabelText('Type of record')).toHaveValue('discharge_summary');
    expect(screen.getByLabelText('Doctor')).toHaveValue('');
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText(/Medicines were read from this discharge summary\. Please choose the doctor named on it/)).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('Doctor'), IDS.prescribers.rao);
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await h1('Save the medicines on discharge')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Medicines on discharge' })).toBeInTheDocument();
    expect(screen.getByText('Glycomet 500')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save as current medicines' }));
    expect(await screen.findByText('Medicines on discharge saved in Records.')).toBeInTheDocument();

    const doc = (await services.documents.list(IDS.ramesh)).find((d) => d.clinicalDate === '2026-11-10' && d.kind === 'discharge_summary');
    expect(doc).toMatchObject({ prescriberId: IDS.prescribers.rao, state: 'filed' });
    expect((await services.prescriptions.lines(doc!.id)).map((l) => l.productName)).toEqual(['Glycomet 500', 'Atorva 10']);
    expect(router.state.location.pathname).toBe('/records/add');
  });
});
