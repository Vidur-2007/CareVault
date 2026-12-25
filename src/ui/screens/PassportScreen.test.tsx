import '../test/configureTesting';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { expected, IDS } from '../../contract/fixtures/sampleCase';
import type { CareVaultServices } from '../../contract/services';
import { weekdayOf } from '../../contract/schedule';
import { addDays } from '../components/weekGridText';
import { formatWeekdayDate } from '../lib/format';
import { deviceToday } from '../lib/today';
import { App } from '../app/App';
import { routes } from '../app/routes';
import v1MockBackup from '../mock/v2/fixtures/v1-mock-backup.json';
import { createMockServicesV2 } from '../mock/v2/createMockServicesV2';

const M = IDS.medicines;

function renderPassport(services: CareVaultServices = createMockServicesV2({ delayMs: 0, fail: () => null }), path = '/passport') {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App services={services} router={router} />);
  return { services, router };
}

const schedule = () => screen.getByRole('region', { name: 'Medicine schedule' });
const ready = () => screen.findByRole('region', { name: 'Medicine schedule' });
/** Medicines on the selected day and in the as-needed and pending lists, by name. */
const currentNames = () => [...new Set(within(schedule()).getAllByRole('link')
  .filter((a) => a.getAttribute('href')?.startsWith('/passport/medicines/'))
  .map((a) => (a.getAttribute('aria-label') ?? a.textContent ?? '').split(/[,:·]/)[0].trim()))].sort();

afterEach(() => {
  localStorage.removeItem('cv.profileId');
});

describe('Passport: the emergency card from the top', () => {
  it('links the emergency card beside who it is and Print, before the schedule and outside More', async () => {
    renderPassport();
    await ready();
    const links = screen.getAllByRole('link', { name: 'Emergency card' });
    const top = links[0];
    expect(top).toHaveAttribute('href', '/passport/emergency');
    expect(top.closest('details')).toBeNull();
    expect(top.closest('header')).toContainElement(screen.getByRole('button', { name: 'Print' }));
    expect(top.compareDocumentPosition(schedule()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The one in More stays too.
    expect(links.slice(1).map((l) => l.closest('details')?.id)).toEqual(['more']);
  });

  it('opens the emergency card in one tap', async () => {
    const { router } = renderPassport();
    await ready();
    await userEvent.click(screen.getAllByRole('link', { name: 'Emergency card' })[0]);
    await waitFor(() => expect(router.state.location.pathname).toBe('/passport/emergency'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Emergency card' })).toBeInTheDocument();
  });
});

describe('Passport: the live passport', () => {
  it('shows the patient strip, the visit and every section from the sample case', async () => {
    renderPassport();
    expect(await screen.findByRole('heading', { level: 1, name: 'Passport' })).toBeInTheDocument();
    await ready();
    expect(document.title).toBe('Passport · CareVault');
    expect(screen.getByText(/· 71 years/).closest('p')).toHaveTextContent('Ramesh Iyer · 71 years · Father');
    expect(screen.getByText(/Emergency contact: Anjali Iyer, \+91 90000 00000/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Wednesday, 18 November' })).toBeInTheDocument();

    // All scheduled medicines in this sample are taken daily.
    expect(currentNames()).toEqual([...expected.ramesh.passport.currentMedicineNames].sort());
    const amlodipine = within(schedule()).getByRole('link', { name: 'Amlodipine 10 mg, 1 tablet: after breakfast, every day' });
    expect(amlodipine).toHaveAttribute('href', `/passport/medicines/${M.amlodipine10}`);
    expect(within(schedule()).getByRole('list', { name: 'After breakfast' })).toContainElement(amlodipine);
    expect(within(schedule()).getByRole('link', { name: /Dolo 650.*after lunch.*suggested time/ })).toHaveAttribute('href', `/passport/medicines/${M.dolo650}`);
    expect(within(schedule()).queryByText('Times not set')).toBeNull();
    expect(within(schedule()).queryByText('Yes')).toBeNull();
    const first = screen.getAllByRole('heading', { level: 2 })[0];
    expect(first).toHaveTextContent('Medicine schedule');

    // What needs an answer is on Home: one line here links to it (Atorvastatin, and the paracetamol duplicate).
    await waitFor(() => expect(screen.getByText('2 items need an answer.')).toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'See Needs attention on Home' })).toHaveAttribute('href', '/#attention');
    expect(screen.queryByRole('list', { name: 'Current use not confirmed' })).toBeNull();
    expect(screen.queryByTestId('duplicate-total')).toBeNull();
    // Allergies, conditions, questions, reports.
    expect(within(screen.getByRole('region', { name: 'Allergies' })).getByText('Sulfa drugs: rash')).toBeInTheDocument();
    expect(screen.getByText('High blood pressure')).toBeInTheDocument();
    expect(screen.getByText('Type 2 diabetes')).toBeInTheDocument();
    for (const q of expected.ramesh.passport.questions) expect(screen.getByText(q)).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Lipid profile/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /ECG report/ })).toBeChecked();
    expect(screen.getAllByRole('checkbox', { name: /Cardiology prescription/ }).every((c) => !(c as HTMLInputElement).checked)).toBe(true);
    expect(screen.queryByRole('checkbox', { name: /HbA1c/ })).toBeNull(); // not filed
    // The kind is the pill; the text does not repeat it ("Reported taking" + "Rosuvastatin 10 mg").
    const recent = screen.getByRole('list', { name: 'Recent changes' });
    const rosuvastatin = (await within(recent).findAllByRole('listitem')).find((li) => li.textContent?.includes('Rosuvastatin 10 mg'))!;
    expect(rosuvastatin).toHaveTextContent(/^Reported takingRosuvastatin 10 mg/);
    expect(screen.getByText(/None yet/)).toBeInTheDocument();
  });

  it('saves a snapshot, and reuses it when nothing changed', async () => {
    renderPassport();
    await ready();
    await userEvent.click(screen.getByRole('button', { name: 'Save a copy' }));
    expect(await screen.findByText('Saved as passport 1')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Passport 1 · 14 Nov 2026 · saved' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save a copy' }));
    expect(await screen.findByText('Nothing changed since passport 1. It is kept as it is.')).toBeInTheDocument();
  });
});

describe('Passport: the daily schedule first, the rest folded', () => {
  it('folds every other section below the schedule, and a link to one opens it', async () => {
    renderPassport(undefined, '/passport#questions');
    await ready();
    const folds = [...document.querySelectorAll('details')];
    expect(folds.map((d) => d.id)).toEqual(['health', 'visit', 'recent', 'more']);
    expect(folds.map((d) => d.querySelector('summary h2')!.firstChild!.textContent)).toEqual(['Allergies and history', 'Next visit and questions', 'Recent changes', 'More']);
    await waitFor(() => expect(folds.filter((d) => d.open).map((d) => d.id)).toEqual(['visit']));
  });

  it('"More" holds how complete it is, links and saved copies, and the other pages, and opens for a link into it', async () => {
    renderPassport(undefined, '/passport#copies');
    await ready();
    const more = document.getElementById('more') as HTMLDetailsElement;
    await waitFor(() => expect(more.open).toBe(true));
    expect(within(more).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      expect.stringMatching(/^How complete it is · \d+%$/), 'Links and saved copies', 'More pages from these records',
    ]);
    expect(within(more).getByRole('button', { name: 'Save a copy' })).toBeInTheDocument();
    expect(within(more).getByRole('navigation', { name: 'Passport tools' })).toBeInTheDocument();
  });

  it('no line about Home when nothing needs an answer', async () => {
    localStorage.setItem('cv.profileId', IDS.lakshmi);
    renderPassport();
    await ready();
    expect(screen.queryByRole('link', { name: 'See Needs attention on Home' })).toBeNull();
  });

  it('shows only the selected weekday’s medicines and returns to today', async () => {
    const services = createMockServicesV2({ delayMs: 0, fail: () => null });
    const today = deviceToday();
    const tomorrow = addDays(today, 1);
    const current = (await services.routine.list(IDS.ramesh)).filter((m) => m.status === 'taking');
    for (const m of current) {
      if (m.schedule) await services.routine.update(m.id, { schedule: { ...m.schedule, days: [weekdayOf(tomorrow)] } });
    }
    renderPassport(services);
    const calendar = within(await ready());
    const selected = () => calendar.getByRole('button', { pressed: true });
    const reset = calendar.getByRole('button', { name: 'Today' });
    expect(reset).toBeDisabled();
    expect(selected()).toHaveAttribute('aria-current', 'date');
    expect(calendar.getByText('No medicines at set times on this day.')).toBeInTheDocument();
    expect(calendar.queryByRole('link', { name: /Amlodipine/ })).toBeNull();
    expect(calendar.queryByRole('button', { name: 'All suggestions are right' })).toBeNull();
    await userEvent.click(calendar.getByRole('button', { name: 'Next day' }));
    expect(selected()).toHaveAccessibleName(`${formatWeekdayDate(tomorrow)} ${tomorrow.slice(0, 4)}`);
    expect(calendar.getByRole('link', { name: /Amlodipine/ })).toBeInTheDocument();
    await userEvent.click(calendar.getByRole('button', { name: 'Previous day' }));
    expect(selected()).toHaveAttribute('aria-current', 'date');
    await userEvent.click(selected());
    await userEvent.keyboard('{ArrowRight}{PageDown}');
    const nextWeek = addDays(today, 8);
    expect(selected()).toHaveAccessibleName(`${formatWeekdayDate(nextWeek)} ${nextWeek.slice(0, 4)}`);
    expect(selected()).toHaveFocus();
    expect(calendar.getByRole('list', { name: 'After breakfast' })).toBeInTheDocument();
    await userEvent.click(reset);
    expect(selected()).toHaveAttribute('aria-current', 'date');
    expect(calendar.queryByRole('list', { name: 'After breakfast' })).toBeNull();
  });

  it('puts available times directly on the calendar without a confirmation step or a data write', async () => {
    const services = createMockServicesV2({ delayMs: 0, fail: () => null });
    const current = (await services.routine.list(IDS.ramesh)).filter((m) => m.status === 'taking');
    for (const m of current) {
      if (m.schedule?.confirmed) await services.routine.update(m.id, { schedule: { ...m.schedule, confirmed: false } });
    }
    const before = await services.routine.revision(IDS.ramesh);
    renderPassport(services);
    const calendar = within(await ready());
    const days = within(calendar.getByRole('group', { name: 'Choose a date' }));
    expect(days.getAllByRole('button')).toHaveLength(7);
    expect(calendar.queryByText('No confirmed times yet')).toBeNull();
    expect(calendar.queryByText('All suggestions are right')).toBeNull();
    expect(calendar.queryByText('Yes')).toBeNull();
    const breakfast = within(calendar.getByRole('list', { name: 'After breakfast' }));
    expect(breakfast.getByRole('link', { name: /Amlodipine.*suggested time/ })).toBeInTheDocument();
    expect(breakfast.getAllByRole('link')).toHaveLength(5);
    const target = days.getAllByRole('button')[4];
    const chosen = target.getAttribute('aria-label');
    await userEvent.click(target);
    expect(days.getByRole('button', { pressed: true })).toHaveAttribute('aria-label', chosen);
    expect(await services.routine.revision(IDS.ramesh)).toBe(before);
  });

  it('keeps as-needed medicines separate and leaves missing times editable', async () => {
    const services = createMockServicesV2({ delayMs: 0, fail: () => null });
    await services.routine.update(M.crocinAdvance500, { schedule: { asNeeded: true, confirmed: true, slots: [], days: [] } });
    await services.routine.update(M.telmisartan40, { instruction: '', dosesPerDay: null, schedule: null });
    renderPassport(services);
    const calendar = within(await ready());
    const prn = within(calendar.getByRole('list', { name: 'Only when needed' }));
    expect(prn.getByRole('link', { name: /Crocin/ })).toBeInTheDocument();
    expect(within(calendar.getByRole('list', { name: 'After breakfast' })).queryByText(/Crocin/)).toBeNull();
    expect(calendar.getByRole('link', { name: /Telmisartan.*Set the times/ })).toHaveAttribute('href', `/passport/medicines/${M.telmisartan40}#when`);
  });
});

describe('Passport: the reported routine', () => {
  it('fills the chosen pack and leaves the dose and timing to the patient', async () => {
    const { services } = renderPassport();
    await userEvent.click(within(await ready()).getByRole('button', { name: 'Add a medicine' }));
    const form = within(await screen.findByRole('dialog'));
    const name = form.getByRole('combobox', { name: 'Medicine name' });
    expect(form.getByLabelText('Ingredient 1')).not.toBeVisible();
    await userEvent.type(name, 'Rosuvaz 10');
    expect(form.getByRole('option', { name: /Rosuvas 10/ })).toBeInTheDocument();
    expect(form.getByLabelText('Ingredient 1')).toHaveValue('');
    await userEvent.keyboard('{Escape}');
    expect(form.queryByRole('listbox')).toBeNull();
    expect(name).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}{Enter}');
    expect(name).toHaveValue('Rosuvas 10');
    await userEvent.click(form.getByText('Pack details'));
    expect(form.getByLabelText('Ingredient 1')).toHaveValue('rosuvastatin');
    expect(form.getByLabelText('Strength')).toHaveValue('10');
    expect(form.getByLabelText('Doses a day (optional)')).toHaveValue('');
    await userEvent.click(form.getByRole('button', { name: 'Add the medicine' }));
    await screen.findByText('Rosuvas 10 added');
    expect((await services.routine.list(IDS.ramesh)).find((m) => m.productName === 'Rosuvas 10')).toMatchObject({
      form: 'tablet', ingredients: [{ name: 'rosuvastatin', strength: 10, unit: 'mg' }], dosesPerDay: null, schedule: null,
    });
  });

  it('on a phone, an allergy conflict shows above the medicines of the day, and only once', async () => {
    const services = createMockServicesV2({ delayMs: 0, fail: () => null });
    await services.routine.add(IDS.ramesh, { productName: 'Sulfamethoxazole 400', ingredients: [{ name: 'sulfamethoxazole', strength: 400, unit: 'mg' }], form: 'tablet', dosesPerDay: 2, instruction: '' },
      { status: 'taking', source: 'caregiver_reported', documentId: null });
    renderPassport(services);
    const section = await ready();
    const top = await within(section).findByRole('region', { name: 'Matches a recorded allergy' });
    expect(top).toHaveTextContent('Sulfamethoxazole 400 and a recorded allergy');
    expect(within(top).getByRole('link', { name: 'See all in Possible conflicts' })).toHaveAttribute('href', '/passport/conflicts');
    // Before the date strip of the day's medicines in the page order, and shown only below the wide layout.
    const dates = within(section).getByRole('group', { name: 'Choose a date' });
    expect(top.compareDocumentPosition(dates) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(top).toHaveClass('lg:hidden');
    // The side list keeps it for the wide layout only, so a phone does not show it twice.
    const side = within(section).getByRole('list', { name: 'Safety findings' });
    const inSide = within(side).getByText('Sulfamethoxazole 400 and a recorded allergy').closest('li')!;
    expect(inSide).toHaveClass('max-lg:hidden');
  });

  it('holds a medicine that falls under a recorded allergy until the user says to add it anyway', async () => {
    const { services } = renderPassport();
    await userEvent.click(within(await ready()).getByRole('button', { name: 'Add a medicine' }));
    const dialog = within(await screen.findByRole('dialog'));
    await userEvent.type(dialog.getByLabelText('Medicine name'), 'Sulfamethoxazole 400');
    await userEvent.click(dialog.getByRole('button', { name: 'Add the medicine' }));
    const alert = await dialog.findByRole('alert');
    expect(alert).toHaveTextContent('This medicine matches a recorded allergy');
    expect(alert).toHaveTextContent('Recorded allergy: Sulfa drugs: rash.');
    expect(alert).toHaveTextContent('It is not on the schedule yet.');
    expect((await services.routine.list(IDS.ramesh)).some((m) => m.productName === 'Sulfamethoxazole 400')).toBe(false);

    await userEvent.click(dialog.getByRole('button', { name: 'Go back' }));
    expect(dialog.getByLabelText('Medicine name')).toHaveValue('Sulfamethoxazole 400');
    await userEvent.click(dialog.getByRole('button', { name: 'Add the medicine' }));
    await userEvent.click(await dialog.findByRole('button', { name: 'Add it anyway' }));
    await screen.findByText('Sulfamethoxazole 400 added');
    expect((await services.routine.list(IDS.ramesh)).some((m) => m.productName === 'Sulfamethoxazole 400')).toBe(true);
    expect((await services.attention.list(IDS.ramesh)).find((i) => i.kind === 'allergy_match')?.title).toBe('Sulfamethoxazole 400 and a recorded allergy');
  });

  it('shows a serious interaction before the medicine is saved: warfarin with the ibuprofen on the list', async () => {
    const mock = createMockServicesV2({ delayMs: 0, fail: () => null });
    await mock.routine.add(IDS.ramesh, { productName: 'Brufen 400', ingredients: [{ name: 'ibuprofen', strength: 400, unit: 'mg' }], form: 'tablet', dosesPerDay: 2, instruction: '1 tablet, twice a day' },
      { status: 'taking', source: 'caregiver_reported', documentId: null });
    const { services } = renderPassport(mock);
    await userEvent.click(within(await ready()).getByRole('button', { name: 'Add a medicine' }));
    const dialog = within(await screen.findByRole('dialog'));
    await userEvent.type(dialog.getByRole('combobox', { name: 'Medicine name' }), 'Warfarin 2');
    await userEvent.click(dialog.getByRole('option', { name: /Warfarin 2 mg/ }));
    await userEvent.click(dialog.getByRole('button', { name: 'Add the medicine' }));
    const alert = await dialog.findByRole('alert');
    expect(alert).toHaveTextContent('A serious interaction with a medicine on the list');
    expect(within(alert).getByRole('list', { name: 'Serious interactions' })).toHaveTextContent(/Warfarin 2 mg with Brufen 400|Brufen 400 with Warfarin 2 mg/);
    expect(alert).toHaveTextContent('Taken together they raise the risk of bleeding.');
    expect(within(alert).getByRole('link', { name: 'US FDA label for warfarin (section 7.3)' })).toHaveAttribute('href', expect.stringContaining('dailymed'));
    expect(alert).toHaveTextContent('It is not on the schedule yet.');
    expect((await services.routine.list(IDS.ramesh)).some((m) => m.productName === 'Warfarin 2 mg')).toBe(false);
    await userEvent.click(dialog.getByRole('button', { name: 'Add it anyway' }));
    await screen.findByText('Warfarin 2 mg added');
  });

  it('allows name-only entry without carrying over any ingredients from a previous selection', async () => {
    const { services } = renderPassport();
    await userEvent.click(within(await ready()).getByRole('button', { name: 'Add a medicine' }));
    const form = within(await screen.findByRole('dialog'));
    const name = form.getByLabelText('Medicine name');
    await userEvent.type(name, 'Combi');
    await userEvent.click(form.getByRole('option', { name: /^Combiflam ibuprofen/i }));
    expect(form.getByLabelText('Ingredient 2')).not.toHaveValue('');
    await userEvent.clear(name);
    await userEvent.type(name, 'Unknown pack');
    expect(form.getByRole('link', { name: 'Use a photo' })).toHaveAttribute('href', '/records/add');
    expect(form.getByText(/No match in the offline list/)).toBeInTheDocument();
    await userEvent.click(form.getByRole('button', { name: 'Add the medicine' }));
    await screen.findByText('Unknown pack added');
    expect((await services.routine.list(IDS.ramesh)).find((m) => m.productName === 'Unknown pack')).toMatchObject({
      ingredients: [], form: 'other', dosesPerDay: null, schedule: null,
    });
  });

  it('adds a medicine typed by hand, without a prescription, as taken', async () => {
    const { services } = renderPassport();
    await ready();
    await userEvent.click(within(schedule()).getByRole('button', { name: 'Add a medicine' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a medicine he takes' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add the medicine' }));
    expect(within(dialog).getByLabelText('Medicine name')).toHaveFocus();
    expect(within(dialog).getByLabelText('Medicine name')).toHaveAccessibleDescription(/Please enter the medicine name/);

    await userEvent.type(within(dialog).getByLabelText('Medicine name'), 'Pantocid 40');
    await userEvent.click(within(dialog).getByText('Pack details'));
    await userEvent.selectOptions(within(dialog).getByLabelText('Form'), 'tablet');
    await userEvent.type(within(dialog).getByLabelText('Ingredient 1'), 'Pantoprazole');
    await userEvent.type(within(dialog).getByLabelText('Strength'), '40');
    await userEvent.type(within(dialog).getByLabelText('Doses a day (optional)'), '1');
    await userEvent.type(within(dialog).getByLabelText('How it is taken (optional)'), '1 tablet, before breakfast');
    await userEvent.click(within(dialog).getByRole('button', { name: 'At set times' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Before breakfast' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add the medicine' }));

    expect(await screen.findByText('Pantocid 40 added')).toBeInTheDocument();
    expect(await within(schedule()).findByRole('link', { name: 'Pantocid 40, 1 tablet: before breakfast, every day' })).toBeInTheDocument();
    const added = (await services.routine.list(IDS.ramesh)).find((m) => m.productName === 'Pantocid 40')!;
    expect(added).toMatchObject({
      status: 'taking', source: 'caregiver_reported', sourceDocumentId: null, prescriberId: null, dosesPerDay: 1,
      ingredients: [{ name: 'pantoprazole', strength: 40, unit: 'mg' }],
      schedule: { slots: ['before_breakfast'], asNeeded: false, confirmed: true },
    });
  });

  it('earlier (v1) medicines never block a snapshot', async () => {
    const services = createMockServicesV2({ delayMs: 0, seeded: false, fail: () => null });
    await services.backup.import(new Blob([JSON.stringify(v1MockBackup)], { type: 'application/json' }), 'correct horse');
    const [profile] = await services.profiles.list();
    const pending = (await services.routine.list(profile.id)).filter((m) => m.legacyReviewPending);
    expect(pending.length).toBeGreaterThan(1);
    renderPassport(services);
    await ready();
    // Printing and sharing use snapshots: one can be saved while the review (on Home) is pending.
    await userEvent.click(screen.getByRole('button', { name: 'Save a copy' }));
    expect(await screen.findByText('Saved as passport 1')).toBeInTheDocument();
    const snapshot = (await services.passport.snapshots(profile.id))[0];
    expect(snapshot.passport.unconfirmed.map((u) => u.productName).sort()).toEqual(pending.map((m) => m.productName).sort());
  });
});

describe('Passport: allergies and history', () => {
  it('shows the three allergy states: listed, not recorded and no known allergies', async () => {
    const { services } = renderPassport();
    await ready();
    const card = () => screen.getByRole('region', { name: 'Allergies' });
    expect(within(card()).getByText('1 allergy')).toBeInTheDocument();

    await userEvent.click(within(card()).getByRole('button', { name: 'Remove Sulfa drugs: rash' }));
    expect(await within(card()).findByText('Not recorded')).toBeInTheDocument();
    expect((await services.passport.live(IDS.ramesh)).allergies.state).toBe('not_recorded');

    await userEvent.click(within(card()).getByRole('button', { name: 'No known allergies' }));
    expect(await within(card()).findByText('None known')).toBeInTheDocument();
    expect((await services.passport.live(IDS.ramesh)).allergies.state).toBe('none_known');

    await userEvent.click(within(card()).getByRole('button', { name: 'Add an allergy' }));
    await userEvent.type(within(card()).getByLabelText('New allergy'), 'Penicillin: rash');
    await userEvent.click(within(card()).getByRole('button', { name: 'Add' }));
    expect(await within(card()).findByText('Penicillin: rash')).toBeInTheDocument();
    expect(await services.passport.live(IDS.ramesh)).toMatchObject({ allergies: { state: 'listed', items: ['Penicillin: rash'] } });
  });

  it('the header shows the blood group and allergies without opening anything', async () => {
    renderPassport();
    await ready();
    const strip = within(screen.getByLabelText('Blood group and allergies'));
    expect(strip.getByText('Blood group').nextElementSibling).toHaveTextContent('B+');
    const allergies = strip.getByText('Allergies').nextElementSibling!;
    expect(allergies).toHaveTextContent('Sulfa drugs: rash');
    expect(allergies.firstElementChild).toHaveClass('text-red-ink');
    expect(strip.queryByText(/Not recorded/)).toBeNull();
    // Before any section is opened.
    expect([...document.querySelectorAll('details')].some((d) => d.open)).toBe(false);
  });

  it('the header says "Not recorded" with a link to add each one that is missing, and "None known" when said so', async () => {
    const services = createMockServicesV2({ delayMs: 0, fail: () => null });
    const p = await services.profiles.create({ name: 'Meera Nair', relation: 'Myself', birthYear: null, caregiverName: '', caregiverRelation: '', emergencyContact: null });
    localStorage.setItem('cv.profileId', p.id);
    renderPassport(services);
    await ready();
    const strip = within(screen.getByLabelText('Blood group and allergies'));
    await waitFor(() => expect(strip.getAllByText(/Not recorded/)).toHaveLength(2));
    expect(strip.getByRole('link', { name: 'Add the blood group' })).toHaveAttribute('href', '/settings#profiles-title');
    const addAllergies = strip.getByRole('link', { name: 'Add allergies' });
    expect(addAllergies).toHaveAttribute('href', '/passport#allergies-title');
    // The link opens the section where allergies are added.
    await userEvent.click(addAllergies);
    await waitFor(() => expect((document.getElementById('health') as HTMLDetailsElement).open).toBe(true));

    await userEvent.click(within(screen.getByRole('region', { name: 'Allergies' })).getByRole('button', { name: 'No known allergies' }));
    await waitFor(() => expect(strip.getByText('Allergies').nextElementSibling).toHaveTextContent('None known'));
    expect(strip.getAllByText(/Not recorded/)).toHaveLength(1);
  });

  it('adds and removes conditions and procedures', async () => {
    renderPassport();
    await ready();
    const procedures = screen.getByRole('region', { name: 'Procedures' });
    expect(within(procedures).getByText('None recorded.')).toBeInTheDocument();
    await userEvent.click(within(procedures).getByRole('button', { name: 'Add a procedure' }));
    await userEvent.type(within(procedures).getByLabelText('New procedure'), 'Cataract surgery, 2021');
    await userEvent.click(within(procedures).getByRole('button', { name: 'Add' }));
    expect(await within(procedures).findByText('Cataract surgery, 2021')).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole('region', { name: 'Conditions' })).getByRole('button', { name: 'Remove Type 2 diabetes' }));
    await waitFor(() => expect(screen.queryByText('Type 2 diabetes')).toBeNull());
  });
});

describe('Passport: visit, questions and reports', () => {
  it('adds and removes a question, and chooses the reports to share', async () => {
    const { services } = renderPassport();
    await ready();
    const questions = screen.getByRole('region', { name: 'Questions for the doctor' });
    await userEvent.type(within(questions).getByLabelText('New question'), 'Should the sugar test be repeated?');
    await userEvent.click(within(questions).getByRole('button', { name: 'Add' }));
    expect(await within(questions).findByText('Should the sugar test be repeated?')).toBeInTheDocument();
    await userEvent.click(within(questions).getByRole('button', { name: 'Remove the question: Should the sugar test be repeated?' }));
    await waitFor(() => expect(within(questions).queryByText('Should the sugar test be repeated?')).toBeNull());

    await userEvent.click(screen.getByRole('checkbox', { name: /Cardiology prescription/, description: /28 Oct 2026/ }));
    await waitFor(async () => expect((await services.visits.next(IDS.ramesh))?.sharedDocumentIds).toContain(IDS.documents.raoLatest));
  });

  it('adds the next visit for a profile with none', async () => {
    localStorage.setItem('cv.profileId', IDS.lakshmi);
    const { services } = renderPassport();
    await ready();
    expect(screen.getByRole('heading', { name: 'No visit planned' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add the next visit' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add the next visit' });
    await userEvent.type(within(dialog).getByLabelText('Date'), '2026-11-25');
    await userEvent.type(within(dialog).getByLabelText('Time'), '09:15');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save the visit' }));
    expect(await screen.findByRole('heading', { name: 'Wednesday, 25 November' })).toBeInTheDocument();
    expect((await services.visits.next(IDS.lakshmi))?.prescriberId).toBe(IDS.prescribers.khan);
  });
});
