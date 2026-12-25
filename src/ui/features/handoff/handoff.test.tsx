import '../../test/configureTesting';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IDS, SAMPLE_TODAY } from '../../../contract/fixtures/sampleCase';
import type { CareVaultServices } from '../../../contract/services';
import { App } from '../../app/App';
import { routes } from '../../app/routes';
import { createMockServicesV2 } from '../../mock/v2/createMockServicesV2';
import { setFeatureOn } from '../flags';
import { notesKey } from './notes';
import { OTHER_PERSON, withoutOtherNames } from './handoffText';

const M = IDS.medicines;
const make = () => createMockServicesV2({ delayMs: 0, fail: () => null });

function renderAt(path: string, services: CareVaultServices) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App services={services} router={router} />);
  return router;
}
const page = () => screen.findByRole('heading', { level: 1, name: 'Hand over care' });
const note = async () => screen.findByRole('article', { name: /Handover note/ });

function stubClipboard() {
  const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  return writeText;
}

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('Hand over care', () => {
  it('Home links to it under More', async () => {
    const router = renderAt('/', make());
    const more = await screen.findByRole('region', { name: 'More' });
    await userEvent.click(within(more).getByRole('link', { name: /Hand over care/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/passport/handoff'));
    expect(await page()).toBeInTheDocument();
    expect(document.title).toBe('Hand over care · CareVault');
  });

  it('shows who, the routine by time of day with today, recent changes, open items and the emergency numbers', async () => {
    const s = make();
    await s.doses.log(M.amlodipine10, { day: SAMPLE_TODAY, slot: 'after_breakfast', status: 'taken' });
    await s.doses.log(M.metformin500, { day: SAMPLE_TODAY, slot: 'after_breakfast', status: 'skipped' });
    await s.doses.setSupply(M.metformin500, { unitsLeft: 6, countedOn: SAMPLE_TODAY, expiresOn: null });
    renderAt('/passport/handoff', s);
    await page();
    const article = await note();
    expect(within(article).getByRole('heading', { level: 2 })).toHaveTextContent('Handover note: Ramesh Iyer, 71');

    const who = within(article).getByRole('region', { name: 'Who' });
    expect(who).toHaveTextContent('B+');
    expect(who).toHaveTextContent('Sulfa drugs: rash');
    expect(who).toHaveTextContent('High blood pressure, Type 2 diabetes');
    expect(who).toHaveTextContent('Anjali Iyer, +91 90000 00000');
    expect(who).toHaveTextContent('Dr. Kavita Rao, Cardiology; Dr. Suresh Menon, Diabetology');
    const numbers = within(who).getByRole('list', { name: 'Emergency numbers' });
    expect(within(numbers).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['tel:112', 'tel:108', 'tel:911']);

    const table = within(article).getByRole('table', { name: 'Medicines by time of day' });
    expect(within(table).getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['Morning', 'Afternoon', 'Evening']);
    const row = (name: string, when: string) => within(table).getAllByRole('row').find((r) => r.textContent?.includes(name) && r.textContent.includes(when))!;
    expect(row('Amlodipine 10 mg', 'After breakfast')).toHaveTextContent('1 tablet, morning');
    expect(row('Amlodipine 10 mg', 'After breakfast')).toHaveTextContent('Taken today');
    expect(row('Metformin 500 mg', 'After breakfast')).toHaveTextContent('Skipped today');
    expect(row('Metformin 500 mg', 'After dinner')).toHaveTextContent('Due today, not logged yet');
    expect(row('Rosuvastatin 10 mg', 'After dinner')).toHaveTextContent('Due today, not logged yet');
    // Dolo's time was read from "three times a day": shown, and said to be unconfirmed.
    expect(row('Dolo 650', 'After lunch')).toHaveTextContent('Time read from the instruction, not confirmed');
    // Atorvastatin's use is not confirmed: not on the routine, listed as open.
    expect(table).not.toHaveTextContent('Atorvastatin');
    const today = within(article).getByRole('region', { name: 'Today and the next days' });
    expect(today).toHaveTextContent('Logged as taken: 1. Skipped: 1.');
    expect(within(today).getByRole('list', { name: 'Running out' })).toHaveTextContent('Metformin 500 mg: About 6 left today');

    const changes = within(article).getByRole('list', { name: 'Medicine changes' });
    expect(changes).toHaveTextContent('Reported taking: Dolo 650 · 10 Nov 2026');
    expect(changes).toHaveTextContent('Crocin Advance 500');
    expect(changes).not.toHaveTextContent('Amlodipine'); // 30 Oct: more than 14 days ago
    expect(within(article).getByRole('list', { name: 'Recent records' })).toHaveTextContent('Lipid profile');
    expect(within(article).getByRole('region', { name: 'What changed recently' })).toHaveTextContent('with Dr. Kavita Rao, Cardiology');

    expect(within(article).getByRole('list', { name: 'Current use not confirmed' })).toHaveTextContent('Atorvastatin 10 mg');
    expect(within(article).getByRole('list', { name: 'Safety findings' })).toHaveTextContent('Paracetamol in Dolo 650 and Crocin Advance 500');
    expect(within(article).getByRole('list', { name: 'Questions saved for the doctor' })).toHaveTextContent('Does Rosuvastatin replace Atorvastatin');
    // No advice: only what is recorded.
    expect(article).not.toHaveTextContent(/\b(should take|you must|give him|increase|reduce the dose)\b/i);
  });

  it('keeps the notes in this browser, one per profile', async () => {
    const s = make();
    renderAt('/passport/handoff', s);
    await page();
    const box = await screen.findByLabelText('Notes from me');
    expect(box).toHaveAccessibleDescription(/Kept in this browser, on this device, .*Saved in backups; not in the records or links\./);
    expect(box).not.toHaveAccessibleDescription(/Not in the records, backups/);
    await userEvent.type(box, 'Walks after lunch.');
    expect(localStorage.getItem(notesKey(IDS.ramesh))).toBe('Walks after lunch.');
    cleanup();

    renderAt('/passport/handoff', s);
    expect(await screen.findByLabelText('Notes from me')).toHaveValue('Walks after lunch.');
    cleanup();

    localStorage.setItem('cv.profileId', IDS.lakshmi);
    renderAt('/passport/handoff', s);
    expect(await screen.findByRole('heading', { level: 2, name: /Lakshmi Iyer/ })).toBeInTheDocument();
    expect(await screen.findByLabelText('Notes from me')).toHaveValue('');
    expect(localStorage.getItem(notesKey(IDS.lakshmi))).toBeNull();
    expect(localStorage.getItem(notesKey(IDS.ramesh))).toBe('Walks after lunch.');
  });

  it('copies the note as plain text, without the other profile, and says what copying does', async () => {
    renderAt('/passport/handoff', make());
    await page();
    await note();
    const copy = screen.getByRole('button', { name: 'Copy as text' });
    expect(copy).toHaveAccessibleDescription(/health details on this device's clipboard/);
    await userEvent.type(screen.getByLabelText('Handed over by'), 'Anjali');
    await userEvent.type(screen.getByLabelText('Handed over to'), 'Vikram');
    await userEvent.type(screen.getByLabelText('Notes from me'), 'Lakshmi Iyer also needs her tablet at 7.');
    // userEvent puts its own clipboard in place: the stub goes in just before copying.
    const writeText = stubClipboard();
    await userEvent.click(copy);
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const text = writeText.mock.calls[0][0];
    expect(text).toContain('Handover note: Ramesh Iyer, 71');
    expect(text).toContain('Handed over by: Anjali · To: Vikram');
    expect(text).toContain('Allergies: Sulfa drugs: rash');
    expect(text).toContain('Morning:\n- Amlodipine 10 mg: 1 tablet, morning (After breakfast · due today, not logged yet)');
    expect(text).toContain('112 (Emergency, India), 108 (Ambulance, India), 911 (Emergency, US and Canada)');
    expect(text).toContain('Current use not confirmed: Atorvastatin 10 mg');
    expect(text).toContain('Reported taking: Dolo 650');
    expect(text).toContain(`${OTHER_PERSON} also needs her tablet at 7.`);
    expect(text).not.toMatch(/Lakshmi/);
    expect(text).not.toContain('Levothyroxine');
    expect(text).not.toContain('Farah Khan');
    expect(text).not.toMatch(/<[a-z]/i);
    expect(await screen.findByText('Copied. Paste it only where you mean to send it.')).toBeInTheDocument();
  });

  it('the print button prints the page', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    renderAt('/passport/handoff', make());
    await page();
    await note();
    await userEvent.click(screen.getByRole('button', { name: 'Print the note' }));
    expect(print).toHaveBeenCalledTimes(1);
  });

  it('turned off: the page says so and Home has no link', async () => {
    setFeatureOn('handoff', false);
    renderAt('/passport/handoff', make());
    expect(await screen.findByRole('heading', { level: 1, name: 'Hand over care is turned off' })).toBeInTheDocument();
    expect(screen.queryByRole('article', { name: /Handover note/ })).toBeNull();
    cleanup();
    renderAt('/', make());
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('link', { name: /Hand over care/ })).toBeNull();
  });
});

describe('withoutOtherNames', () => {
  const self = { id: 'a', name: 'Ramesh Iyer' };
  const others = [self, { id: 'b', name: 'Lakshmi Iyer' }];
  it('takes out full and first names of the other profiles, keeps the shared surname and this person', () => {
    expect(withoutOtherNames('Lakshmi Iyer and lakshmi; Ramesh Iyer; Iyer family; Lakshmiji', self, others))
      .toBe(`${OTHER_PERSON} and ${OTHER_PERSON}; Ramesh Iyer; Iyer family; Lakshmiji`);
  });
});

describe('forgetting the notes', () => {
  it('removes one profile’s notes, or every profile’s, and nothing else', async () => {
    const { forgetNotes, notesKey, writeNotes } = await import('./notes');
    const { forgetFeatureData } = await import('../forget');
    localStorage.setItem('carevault.other', 'keep');
    writeNotes('a', 'note a');
    writeNotes('b', 'note b');
    forgetNotes('a');
    expect(localStorage.getItem(notesKey('a'))).toBeNull();
    expect(localStorage.getItem(notesKey('b'))).toBe('note b');
    forgetFeatureData(null);
    expect(localStorage.getItem(notesKey('b'))).toBeNull();
    expect(localStorage.getItem('carevault.other')).toBe('keep');
  });
});
