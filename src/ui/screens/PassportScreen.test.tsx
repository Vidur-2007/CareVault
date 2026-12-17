import '../test/configureTesting';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { expected, IDS } from '../../contract/fixtures/sampleCase';
import type { CareVaultServices } from '../../contract/services';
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

const week = () => screen.getByRole('region', { name: 'Medicines this week' });
const ready = () => screen.findByRole('region', { name: 'Medicines this week' });
/** Every medicine in the week section (grid, "only when needed" and "times not set"), by name. */
const currentNames = () => [...new Set(within(week()).getAllByRole('link')
  .filter((a) => a.getAttribute('href')?.startsWith('/passport/medicines/'))
  .map((a) => (a.getAttribute('aria-label') ?? a.textContent ?? '').split(/[,:·]/)[0].trim()))].sort();

afterEach(() => {
  localStorage.removeItem('cv.profileId');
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

    // Every medicine taken is in the week section; the grid comes first, before anything else.
    expect(currentNames()).toEqual([...expected.ramesh.passport.currentMedicineNames].sort());
    const amlodipine = within(week()).getByRole('link', { name: 'Amlodipine 10 mg, 1 tablet: after breakfast, every day' });
    expect(amlodipine).toHaveAttribute('href', `/passport/medicines/${M.amlodipine10}`);
    expect(within(week()).getByRole('list', { name: 'After breakfast' })).toContainElement(amlodipine);
    // The two packs have no times yet: a suggestion each, to confirm or change.
    const unset = within(week()).getByRole('list', { name: 'Times not set' });
    expect(within(unset).getByRole('button', { name: /^Dolo 650: yes, after breakfast, after lunch and after dinner/i })).toBeInTheDocument();
    expect(within(unset).getByRole('link', { name: 'Crocin Advance 500: change the times' })).toHaveAttribute('href', `/passport/medicines/${M.crocinAdvance500}#when`);
    const first = screen.getAllByRole('heading', { level: 2 })[0];
    expect(first).toHaveTextContent('Medicines this week');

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

describe('Passport: the week first, the rest folded', () => {
  it('folds every other section below the grid, and a link to one opens it', async () => {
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

  it('"Yes" confirms the suggested times and puts the medicine on the grid', async () => {
    const { services } = renderPassport();
    await ready();
    const unset = within(week()).getByRole('list', { name: 'Times not set' });
    await userEvent.click(within(unset).getByRole('button', { name: /^Dolo 650: yes/ }));
    expect(await within(week()).findByRole('link', { name: 'Dolo 650, 1 tablet: after lunch, every day' })).toBeInTheDocument();
    expect((await services.routine.get(M.dolo650)).schedule).toMatchObject({ confirmed: true, slots: ['after_breakfast', 'after_lunch', 'after_dinner'] });
    await userEvent.click(within(within(week()).getByRole('list', { name: 'Times not set' })).getByRole('button', { name: /^Crocin Advance 500: yes/ }));
    await waitFor(() => expect(within(week()).queryByRole('list', { name: 'Times not set' })).toBeNull());
    expect((await services.routine.get(M.crocinAdvance500)).schedule?.confirmed).toBe(true);
  });
});

describe('Passport: the reported routine', () => {
  it('adds a medicine typed by hand, without a prescription, as taken', async () => {
    const { services } = renderPassport();
    await ready();
    await userEvent.click(within(week()).getByRole('button', { name: 'Add a medicine' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a medicine he takes' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add the medicine' }));
    expect(within(dialog).getByLabelText('Medicine name')).toHaveFocus();
    expect(within(dialog).getByLabelText('Medicine name')).toHaveAccessibleDescription(/Please enter the medicine name/);

    await userEvent.type(within(dialog).getByLabelText('Medicine name'), 'Pantocid 40');
    await userEvent.type(within(dialog).getByLabelText('Ingredient 1'), 'Pantoprazole');
    await userEvent.type(within(dialog).getByLabelText('Strength'), '40');
    await userEvent.type(within(dialog).getByLabelText('Doses a day (optional)'), '1');
    await userEvent.type(within(dialog).getByLabelText('How it is taken (optional)'), '1 tablet, before breakfast');
    await userEvent.click(within(dialog).getByRole('button', { name: 'At set times' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Before breakfast' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add the medicine' }));

    expect(await screen.findByText('Pantocid 40 added')).toBeInTheDocument();
    expect(await within(week()).findByRole('link', { name: 'Pantocid 40, 1 tablet: before breakfast, every day' })).toBeInTheDocument();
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
