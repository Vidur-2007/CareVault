import '../../test/configureTesting';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IDS } from '../../../contract/fixtures/sampleCase';
import type { CareVaultServices } from '../../../contract/services';
import { App } from '../../app/App';
import { routes } from '../../app/routes';
import { createMockServicesV2 } from '../../mock/v2/createMockServicesV2';
import { runPlan } from './executor';
import { visitPrepPlan } from './plan';

const D = IDS.documents;
const M = IDS.medicines;
const make = () => createMockServicesV2({ delayMs: 0, fail: () => null });

function renderAt(path: string, services: CareVaultServices = make()) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App services={services} router={router} />);
  return router;
}

const stepRow = (name: string) => within(screen.getByRole('list', { name: 'Steps of the plan' })).getByRole('listitem', { name });
const run = async () => {
  await userEvent.click(await screen.findByRole('button', { name: 'Get ready for the visit' }));
  return screen.findByRole('list', { name: 'Checklist for the visit' }, { timeout: 5000 });
};

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('Get ready for the visit', () => {
  it('is linked from Home under More', async () => {
    renderAt('/');
    const more = await screen.findByRole('region', { name: 'More' });
    expect(within(more).getByRole('link', { name: /Get ready for the visit/ })).toHaveAttribute('href', '/passport/visit-prep');
  });

  it('shows the plan by stage before it runs, and says it stays on the device', async () => {
    renderAt('/passport/visit-prep');
    expect(await screen.findByRole('heading', { level: 1, name: 'Get ready for the visit' })).toBeInTheDocument();
    expect(document.title).toBe('Get ready for the visit · CareVault');
    expect(screen.getByText(/Everything runs on this device\. Nothing is sent anywhere/)).toBeInTheDocument();
    expect(screen.getByText('Not run yet. 16 steps are ready to run.')).toBeInTheDocument();
    const stages = screen.getByRole('list', { name: 'Steps of the plan' });
    expect(within(stages).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'Stage 1: Gather7 steps, at the same time', 'Stage 2: Check7 steps, at the same time', 'Stage 3: Put in order1 step', 'Stage 4: Get the brief ready1 step',
    ]);
    expect(within(screen.getByRole('list', { name: 'Stage 2: Check' })).getAllByRole('listitem').map((li) => li.getAttribute('aria-label'))).toEqual([
      'Medicines not confirmed', 'Duplicate ingredients', 'Possible conflicts', 'Prescription reviews', 'Recent results', 'Record completeness', 'Visit questions',
    ]);
    expect(stepRow('Medicines not confirmed')).toHaveTextContent('WaitingFinds medicines whose use is not confirmedNeeds: Medicine list, Passport');
    expect(screen.getByText('Run the plan to make the checklist.')).toBeInTheDocument();
  });

  it('runs every step with the sample data and makes the checklist in order, each line with its link', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    renderAt('/passport/visit-prep');
    const list = await run();
    const lines = within(list).getAllByRole('listitem').map((li) => li.querySelector('p')!.textContent);
    expect(lines).toEqual([
      'Ask about: Atorvastatin 10 mg and Rosuvastatin 10 mg: two statins',
      'Ask about: Paracetamol in Dolo 650 and Crocin Advance 500',
      'Ask about: Atorvastatin 10 mg: use not confirmed',
      'Ask: Does Rosuvastatin replace Atorvastatin, or should he take both?',
      'Ask: Can he use Dolo 650 and Crocin Advance on the same day? Both contain paracetamol.',
      'Bring: Lipid profile, 12 Nov 2026',
      'Bring: ECG report, 15 Sep 2026',
      "Finish: The review of Dr. Kavita Rao's prescription of 28 Oct 2026",
      'Check: HbA1c report: 1 value read automatically',
      'Fill in: 1 record has no date',
      'Fill in: 1 record is not added yet',
    ]);
    expect(within(list).getByRole('link', { name: 'Open the medicine: Atorvastatin 10 mg: use not confirmed' })).toHaveAttribute('href', `/passport/medicines/${M.atorvastatin10}`);
    expect(within(list).getByRole('link', { name: 'Open the report: Lipid profile, 12 Nov 2026' })).toHaveAttribute('href', `/records/${D.lipidProfile}`);
    expect(within(list).getByRole('link', { name: /^Review changes: / })).toHaveAttribute('href', `/records/${D.raoLatest}/review`);
    expect(within(list).getByRole('link', { name: 'Check the values: HbA1c report: 1 value read automatically' })).toHaveAttribute('href', `/records/${D.hba1c}#results`);
    expect(within(list).getByRole('link', { name: 'Add the date to HbA1c report: 1 record has no date' })).toHaveAttribute('href', `/records/${D.hba1c}#date`);
    expect(within(list).getByRole('link', { name: 'Add HbA1c report to the records: 1 record is not added yet' })).toHaveAttribute('href', `/records/${D.hba1c}#filing`);

    // Each step: its status, what it found, and when it ran.
    expect(stepRow('Medicine list')).toHaveTextContent(/Done · [\d.]+ ms9 medicines on the list, 6 taken now/);
    expect(stepRow('Medicines not confirmed')).toHaveTextContent(/Found 1 · [\d.]+ ms1 medicine to ask about/);
    expect(stepRow('Prescription reviews')).toHaveTextContent('1 review not finished');
    expect(stepRow('Checklist')).toHaveTextContent('11 things: 3 ask about, 2 ask, 2 bring, 1 finish, 1 check, 2 fill in');
    expect(stepRow('Visit brief')).toHaveTextContent('Ready for the visit with Dr. Kavita Rao on 18 Nov 2026, in 4 days');
    expect(stepRow('Checklist')).toHaveTextContent(/Started at [\d.]+ ms, ended at [\d.]+ ms/);
    expect(screen.getByText(/^Ready\. 16 steps, up to \d+ at the same time, \d+ ms, 7 found something\. 11 things on the checklist\.$/)).toBeInTheDocument();
    expect(screen.getByText(/This run:/).closest('p')).toHaveTextContent(/16 steps, up to \d+ at the same time/);

    expect(screen.getByRole('link', { name: 'Open the visit brief' })).toHaveAttribute('href', '/passport/visit-brief');
    await userEvent.click(screen.getByRole('button', { name: 'Print' }));
    expect(print).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Run again' })).toBeEnabled();
  });

  it('when a step fails twice, skips only what needs it and still makes the checklist from the rest', async () => {
    renderAt('/passport/visit-prep');
    await screen.findByRole('heading', { level: 1, name: 'Get ready for the visit' });
    await userEvent.click(screen.getByRole('radio', { name: 'Fails every time' }));
    const list = await run();
    expect(stepRow('Test results')).toHaveTextContent('Failed');
    expect(stepRow('Test results')).toHaveTextContent('Practice failure: the test results were not read on purpose. Tried 2 times.');
    for (const name of ['Possible conflicts', 'Recent results', 'Record completeness']) {
      expect(stepRow(name)).toHaveTextContent('Skipped: it needs Test results, which did not finish.');
    }
    expect(stepRow('Medicines not confirmed')).toHaveTextContent('Found 1');
    expect(stepRow('Checklist')).toHaveTextContent('Done');
    // What the other checks found is still there.
    expect(list).toHaveTextContent('Ask about: Atorvastatin 10 mg: use not confirmed');
    expect(list).toHaveTextContent("Finish: The review of Dr. Kavita Rao's prescription of 28 Oct 2026");
    expect(list).not.toHaveTextContent('Bring: Lipid profile');
    const notChecked = screen.getByRole('group', { name: 'Not checked this time' });
    expect(notChecked).toHaveTextContent('Test results did not finish after 2 tries');
    expect(notChecked).toHaveTextContent('Record completeness was skipped: it needs Test results.');
    expect(screen.getByText(/1 failed, 3 skipped/, { selector: '[role="status"]' })).toBeInTheDocument();
  });

  it('when a step fails once, tries it again and the run is complete', async () => {
    renderAt('/passport/visit-prep');
    await screen.findByRole('heading', { level: 1, name: 'Get ready for the visit' });
    await userEvent.click(screen.getByRole('radio', { name: 'Fails once' }));
    const list = await run();
    expect(stepRow('Test results')).toHaveTextContent('The first try failed, so it was tried again.');
    expect(stepRow('Test results')).toHaveTextContent('Done');
    expect(list).toHaveTextContent('Bring: Lipid profile, 12 Nov 2026');
    expect(screen.queryByRole('group', { name: 'Not checked this time' })).toBeNull();
    expect(screen.getByText(/1 tried again/, { selector: '[role="status"]' })).toBeInTheDocument();
  });

  it('the plan reaches the records through the services only, and runs the check steps at the same time', async () => {
    const s = make();
    const calls: string[] = [];
    const watched = new Proxy(s, {
      get: (target, area: string) => {
        const value = target[area as keyof CareVaultServices];
        if (typeof value !== 'object' || value === null) return value;
        return new Proxy(value, { get: (t, fn: string) => { const f = (t as Record<string, unknown>)[fn]; return typeof f === 'function' ? (...a: unknown[]) => { calls.push(`${area}.${fn}`); return (f as (...x: unknown[]) => unknown).apply(t, a); } : f; } });
      },
    });
    const report = await runPlan(visitPrepPlan(watched, { profileId: IDS.ramesh, today: '2026-11-14' }));
    expect(report.failed + report.skipped).toBe(0);
    expect(new Set(calls)).toEqual(new Set([
      'profiles.list', 'profiles.prescribers', 'routine.list', 'documents.list', 'labs.list', 'visits.next', 'passport.live', 'attention.list',
      'routine.ingredientTotals', 'prescriptions.lines', 'routine.proposalFor',
    ]));
    // Each check started only after the steps it needs had ended.
    const by = Object.fromEntries(report.steps.map((x) => [x.id, x]));
    for (const st of report.steps) for (const d of [...st.needs, ...st.after]) expect(st.startedAt!).toBeGreaterThanOrEqual(by[d].endedAt!);
    expect(report.maxParallel).toBeGreaterThanOrEqual(7);
    expect(report.outputs.checklist?.items).toHaveLength(11);
  });
});
