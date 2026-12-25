import '../../test/configureTesting';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IDS } from '../../../contract/fixtures/sampleCase';
import type { CareVaultServices } from '../../../contract/services';
import { App } from '../../app/App';
import { routes } from '../../app/routes';
import { deviceToday } from '../../lib/today';
import { createMockServicesV2 } from '../../mock/v2/createMockServicesV2';
import { setFeatureOn } from '../flags';
import { forgetFeatureData } from '../forget';
import type { Reading } from './readings';
import { addDays, localIso, readingsKey } from './readings';

const make = () => createMockServicesV2({ delayMs: 0, fail: () => null });

function renderAt(path: string, services: CareVaultServices = make()) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App services={services} router={router} />);
  return router;
}
const page = () => screen.findByRole('heading', { level: 1, name: 'Home readings' });
const stored = (pid: string): Reading[] => JSON.parse(localStorage.getItem(readingsKey(pid)) ?? '[]') as Reading[];
const daysAgo = (n: number, time = '08:00') => localIso(addDays(deviceToday(), -n), time);
const seed = (pid: string, readings: Reading[]) => localStorage.setItem(readingsKey(pid), JSON.stringify(readings));

async function addReading(fields: { upper?: string; lower?: string; pulse?: string; sugar?: string; when?: RegExp }) {
  const form = await screen.findByRole('form', { name: 'Add a reading' });
  if (fields.upper) await userEvent.type(within(form).getByLabelText('Upper number'), fields.upper);
  if (fields.lower) await userEvent.type(within(form).getByLabelText('Lower number'), fields.lower);
  if (fields.pulse) await userEvent.type(within(form).getByLabelText('Pulse (optional)'), fields.pulse);
  if (fields.sugar) await userEvent.type(within(form).getByLabelText('Sugar'), fields.sugar);
  if (fields.when) await userEvent.click(within(form).getByRole('radio', { name: fields.when }));
  await userEvent.click(within(form).getByRole('button', { name: 'Save the reading' }));
}

function stubClipboard() {
  const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  return writeText;
}

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('Home readings', () => {
  it('Home links to it under More', async () => {
    const router = renderAt('/');
    const more = await screen.findByRole('region', { name: 'More' });
    await userEvent.click(within(more).getByRole('link', { name: /Log BP and sugar at home/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/passport/readings'));
    expect(await page()).toBeInTheDocument();
    expect(document.title).toBe('Home readings · CareVault');
    expect(screen.getByText(/Kept in this browser and saved in backups\./)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/not in backups/);
  });

  it('adds, changes and deletes a reading, listed under its day', async () => {
    renderAt('/passport/readings');
    await page();
    expect(await screen.findByRole('heading', { name: 'No reading yet' })).toBeInTheDocument();
    await addReading({ upper: '138', lower: '86', pulse: '72', sugar: '118', when: /^Fasting$/ });
    expect(await screen.findByText('The reading is saved.')).toBeInTheDocument();
    const saved = stored(IDS.ramesh);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ bp: { systolic: 138, diastolic: 86, pulse: 72 }, sugar: { value: 118, context: 'fasting' } });

    const day = screen.getByRole('region', { name: new RegExp(`${new Date().getFullYear()}$`) });
    const item = within(day).getByRole('list', { name: /^Reading at / });
    expect(item).toHaveTextContent('Blood pressure 138/86 mmHg, pulse 72');
    expect(item).toHaveTextContent('Sugar 118 mg/dL, fasting');
    // The form is empty again, for the next reading.
    expect(screen.getByLabelText('Upper number')).toHaveValue('');

    await userEvent.click(within(day).getByRole('button', { name: /^Change the reading of / }));
    const form = await screen.findByRole('form', { name: 'Change the reading' });
    const upper = within(form).getByLabelText('Upper number');
    expect(upper).toHaveValue('138');
    await userEvent.clear(upper);
    await userEvent.type(upper, '142');
    await userEvent.type(within(form).getByLabelText('Note (optional)'), 'after a walk');
    await userEvent.click(within(form).getByRole('button', { name: 'Save the change' }));
    expect(await screen.findByText('The reading is changed.')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: /^Reading at / })).toHaveTextContent('Blood pressure 142/86 mmHg');
    expect(screen.getByRole('list', { name: /^Reading at / })).toHaveTextContent('Note: after a walk');
    expect(stored(IDS.ramesh)).toHaveLength(1);
    expect(stored(IDS.ramesh)[0]).toMatchObject({ id: saved[0].id, bp: { systolic: 142 }, note: 'after a walk' });

    await userEvent.click(screen.getByRole('button', { name: /^Delete the reading of / }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete this reading?' });
    expect(dialog).toHaveTextContent('BP 142/86 mmHg, pulse 72; Sugar 118 mg/dL (fasting)');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByRole('heading', { name: 'No reading yet' })).toBeInTheDocument();
    expect(localStorage.getItem(readingsKey(IDS.ramesh))).toBeNull();
  });

  it('checks the numbers with plain messages and saves nothing until they are right', async () => {
    renderAt('/passport/readings');
    await page();
    await addReading({});
    expect(await screen.findByText('Add at least one number: blood pressure, sugar, weight or temperature.')).toBeInTheDocument();
    await addReading({ upper: '400', lower: '80', sugar: '95' });
    expect(screen.getByLabelText('Upper number')).toHaveAccessibleDescription(/should be between 50 and 300/);
    expect(screen.getByLabelText('Upper number')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Choose when the sugar was taken.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Upper number')).toHaveFocus());
    expect(localStorage.getItem(readingsKey(IDS.ramesh))).toBeNull();
    // Nothing is called high or low.
    expect(document.body).not.toHaveTextContent(/\b(too high|too low|normal)\b/i);
  });

  it('a clearly dangerous number brings up the emergency numbers, without saying what it means', async () => {
    renderAt('/passport/readings');
    await page();
    await addReading({ sugar: '45', when: /^Fasting$/ });
    const panel = await screen.findByRole('alert', { name: 'If he feels unwell, call 112 or 108' });
    await waitFor(() => expect(within(panel).getByRole('heading', { level: 2 })).toHaveFocus());
    expect(panel).toHaveTextContent('You recorded blood sugar 45 mg/dL.');
    const numbers = within(panel).getByRole('list', { name: 'Emergency numbers' });
    expect(within(numbers).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['tel:112', 'tel:108', 'tel:911']);
    expect(panel).not.toHaveTextContent(/\b(high|low|hypo|hyper|diabet)/i);
    await userEvent.click(within(panel).getByRole('button', { name: 'Close this message' }));
    expect(screen.queryByRole('alert', { name: /feels unwell/ })).toBeNull();

    // An ordinary number shows no panel.
    await addReading({ upper: '150', lower: '95' });
    await screen.findAllByRole('list', { name: /^Reading at / });
    expect(screen.queryByRole('alert', { name: /feels unwell/ })).toBeNull();
    await addReading({ upper: '185', lower: '100' });
    expect(await screen.findByRole('alert', { name: /feels unwell/ })).toHaveTextContent('You recorded blood pressure 185/100 mmHg.');
  });

  it('keeps the readings of each person apart, in this browser, and forgets them with the profile', async () => {
    renderAt('/passport/readings');
    await page();
    await addReading({ sugar: '110', when: /^Bedtime$/ });
    await screen.findByText('The reading is saved.');
    cleanup();

    renderAt('/passport/readings');
    await page();
    expect(await screen.findByRole('list', { name: /^Reading at / })).toHaveTextContent('Sugar 110 mg/dL, bedtime');
    cleanup();

    localStorage.setItem('cv.profileId', IDS.lakshmi);
    renderAt('/passport/readings');
    await page();
    expect(await screen.findByText(/for Lakshmi only/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'No reading yet' })).toBeInTheDocument();
    expect(stored(IDS.ramesh)).toHaveLength(1);
    expect(localStorage.getItem(readingsKey(IDS.lakshmi))).toBeNull();

    seed(IDS.lakshmi, [{ id: 'l1', at: daysAgo(1), weightKg: 60 }]);
    forgetFeatureData(IDS.ramesh);
    expect(localStorage.getItem(readingsKey(IDS.ramesh))).toBeNull();
    expect(stored(IDS.lakshmi)).toHaveLength(1);
    forgetFeatureData(null);
    expect(localStorage.getItem(readingsKey(IDS.lakshmi))).toBeNull();
  });

  it('charts each kind over 7, 30 or 90 days, with a table of the numbers and no target', async () => {
    seed(IDS.ramesh, [
      { id: 'a', at: daysAgo(0), bp: { systolic: 150, diastolic: 90, pulse: 70 }, sugar: { value: 120, context: 'fasting' } },
      { id: 'b', at: daysAgo(2, '21:00'), bp: { systolic: 140, diastolic: 85 }, sugar: { value: 170, context: 'after_meal' } },
      { id: 'c', at: daysAgo(5), bp: { systolic: 130, diastolic: 80 }, sugar: { value: 100, context: 'fasting' } },
      { id: 'd', at: daysAgo(20), bp: { systolic: 160, diastolic: 95 } },
      { id: 'e', at: daysAgo(60), bp: { systolic: 120, diastolic: 75 } },
    ]);
    renderAt('/passport/readings');
    await page();
    await userEvent.click(await screen.findByRole('radio', { name: 'Charts' }));
    const charts = await screen.findByRole('region', { name: 'Charts, last 30 days' });
    const bp = within(charts).getByRole('figure', { name: /^Blood pressure/ });
    expect(within(bp).getByRole('img')).toHaveAccessibleName(/Upper \(systolic\): 4 readings, from 130 to 160, average 145 mmHg\. Lower \(diastolic\): 4 readings, from 80 to 95, average 88 mmHg/);
    const lines = within(bp).getByRole('list', { name: 'Blood pressure: the lines' });
    expect(within(lines).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Upper (systolic) (solid line, round dots): 4 readings, from 130 to 160, average 145 mmHg',
      'Lower (diastolic) (dashed line, square dots): 4 readings, from 80 to 95, average 88 mmHg',
    ]);
    // Values are written on the chart.
    expect(within(bp).getByRole('img')).toHaveTextContent('160');
    const table = within(bp).getByRole('table');
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Date', 'Time', 'Upper (systolic)', 'Lower (diastolic)']);
    expect(within(table).getAllByRole('row')).toHaveLength(5);

    const sugar = within(charts).getByRole('figure', { name: /^Blood sugar/ });
    const sugarLines = within(sugar).getByRole('list', { name: 'Blood sugar: the lines' });
    expect(sugarLines).toHaveTextContent('Fasting (solid line, round dots): 2 readings, from 100 to 120, average 110 mg/dL');
    expect(sugarLines).toHaveTextContent('After a meal (2 h) (dotted line, triangles): 1 reading, 170 mg/dL');
    expect(within(sugar).getByRole('table')).toHaveTextContent('After a meal (2 h)170');
    expect(within(charts).getByRole('figure', { name: /^Pulse/ })).toBeInTheDocument();
    expect(charts).not.toHaveTextContent(/\b(high|low|normal|target range)\b/i);

    await userEvent.click(within(charts).getByRole('radio', { name: '7 days' }));
    const week = await screen.findByRole('region', { name: 'Charts, last 7 days' });
    expect(within(within(week).getByRole('figure', { name: /^Blood pressure/ })).getByRole('table')).toSatisfy((t: HTMLElement) => within(t).getAllByRole('row').length === 4);
    await userEvent.click(within(week).getByRole('radio', { name: '90 days' }));
    const quarter = await screen.findByRole('region', { name: 'Charts, last 90 days' });
    expect(within(within(quarter).getByRole('figure', { name: /^Blood pressure/ })).getAllByRole('row')).toHaveLength(6);
  });

  it('for the visit: a page with the last 30 days that prints, and the same as text', async () => {
    seed(IDS.ramesh, [
      { id: 'a', at: daysAgo(0, '08:10'), bp: { systolic: 150, diastolic: 90 }, sugar: { value: 120, context: 'fasting' }, note: 'felt fine' },
      { id: 'b', at: daysAgo(3), bp: { systolic: 130, diastolic: 80 } },
      { id: 'c', at: daysAgo(45), bp: { systolic: 190, diastolic: 100 } },
    ]);
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    renderAt('/passport/readings');
    await page();
    await userEvent.click(await screen.findByRole('radio', { name: 'For the visit' }));
    const article = await screen.findByRole('article', { name: 'Home readings: Ramesh Iyer, 71' });
    const summary = within(article).getByRole('table', { name: 'Summary of the last 30 days' });
    expect(within(summary).getByRole('row', { name: /Blood pressure, upper \(systolic\)/ })).toHaveTextContent('2130 to 150 mmHg140 mmHg');
    expect(within(summary).getByRole('row', { name: /Blood sugar, fasting/ })).toHaveTextContent('1120 mg/dL120 mg/dL');
    expect(within(article).getAllByRole('figure').length).toBe(2);
    const each = within(article).getByRole('table', { name: 'Each reading' });
    expect(within(each).getAllByRole('row')).toHaveLength(3);
    expect(each).toHaveTextContent('felt fine');
    expect(each).not.toHaveTextContent('190/100');

    await userEvent.click(screen.getByRole('button', { name: 'Print the page' }));
    expect(print).toHaveBeenCalledTimes(1);

    const copy = screen.getByRole('button', { name: 'Copy as text' });
    expect(copy).toHaveAccessibleDescription(/ready to paste into WhatsApp/);
    const writeText = stubClipboard();
    await userEvent.click(copy);
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const text = writeText.mock.calls[0][0];
    expect(text).toContain('Home readings: Ramesh Iyer\nLast 30 days');
    expect(text).toContain('Blood pressure, upper (systolic): 2 readings, from 130 to 150, average 140 mmHg');
    expect(text).toContain('- 8:10 am: BP 150/90 mmHg; Sugar 120 mg/dL (fasting) (felt fine)');
    expect(text).not.toContain('190');
    expect(await screen.findByText('Copied. Paste it only where you mean to send it.')).toBeInTheDocument();
  });

  it('downloads a CSV for the doctor and a copy that can be added back', async () => {
    seed(IDS.ramesh, [{ id: 'a', at: '2026-12-01T08:10:00+05:30', bp: { systolic: 150, diastolic: 90, pulse: 66 }, sugar: { value: 120, context: 'fasting' } }]);
    const blobs: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
      blobs.push(b as Blob);
      return 'blob:test/readings';
    });
    renderAt('/passport/readings');
    await page();
    await userEvent.click(await screen.findByRole('button', { name: 'Download for the doctor (CSV)' }));
    expect(blobs[0].type).toBe('text/csv;charset=utf-8');
    const csv = (await blobs[0].text()).replace(/^\uFEFF/, '').split('\r\n');
    expect(csv[0]).toMatch(/^Date,Time,Upper BP \(systolic\) mmHg,Lower BP \(diastolic\) mmHg,Pulse per minute,Sugar mg\/dL,Sugar taken/);
    expect(csv[1]).toBe('2026-12-01,08:10,150,90,66,120,Fasting,,,,');

    await userEvent.click(screen.getByRole('button', { name: 'Save a copy (file to add back)' }));
    const json = await blobs[1].text();
    cleanup();

    localStorage.setItem('cv.profileId', IDS.lakshmi);
    renderAt('/passport/readings');
    await page();
    const input = await screen.findByLabelText('Add from a saved copy');
    await userEvent.upload(input, new File([json], 'copy.json', { type: 'application/json' }));
    expect(await screen.findByText('1 reading added.')).toBeInTheDocument();
    expect(stored(IDS.lakshmi)).toHaveLength(1);
    await userEvent.upload(input, new File([json], 'copy.json', { type: 'application/json' }));
    expect(await screen.findByText('No new reading added; 1 already here.')).toBeInTheDocument();
    await userEvent.upload(input, new File(['hello'], 'x.json', { type: 'application/json' }));
    expect(await screen.findByText(/not a file of home readings/)).toBeInTheDocument();
  });

  it('turned off: the page says so and Home has no link', async () => {
    setFeatureOn('readings', false);
    renderAt('/passport/readings');
    expect(await screen.findByRole('heading', { level: 1, name: 'Home readings is turned off' })).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'Add a reading' })).toBeNull();
    cleanup();
    renderAt('/');
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('link', { name: /Log BP and sugar at home/ })).toBeNull();
  });
});
