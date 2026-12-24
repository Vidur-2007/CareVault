import '../test/configureTesting';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { IDS } from '../../contract/fixtures/sampleCase';
import type { CareVaultServices } from '../../contract/services';
import { App } from '../app/App';
import { routes } from '../app/routes';
import { createMockServicesV2 } from '../mock/v2/createMockServicesV2';

const D = IDS.documents;
const make = () => createMockServicesV2({ delayMs: 0, fail: () => null });

function renderAt(path: string, services: CareVaultServices) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App services={services} router={router} />);
  return router;
}
const h1 = (name: string | RegExp) => screen.findByRole('heading', { level: 1, name });
const missing = () => screen.findByRole('region', { name: 'Missing from the record' });
const gap = (label: string) => screen.queryByText(`${label}:`);

afterEach(() => {
  localStorage.removeItem('cv.profileId');
});

describe('Visit brief: what is missing, each with its own action', () => {
  it('names each task, and opens the one record or medicine that needs it', async () => {
    renderAt('/passport/visit-brief', make());
    const list = await missing();
    expect(within(list).queryByRole('link', { name: /^Fix/ })).toBeNull();
    expect(within(list).getByRole('link', { name: 'Check HbA1c report' })).toHaveAttribute('href', `/records/${D.hba1c}#results`);
    expect(within(list).getByRole('link', { name: 'Add the date to HbA1c report' })).toHaveAttribute('href', `/records/${D.hba1c}#date`);
    expect(within(list).getByRole('link', { name: 'Add HbA1c report to the records' })).toHaveAttribute('href', `/records/${D.hba1c}#filing`);
    expect(within(list).getByRole('link', { name: 'Review Atorvastatin 10 mg' })).toHaveAttribute('href', `/passport/medicines/${IDS.medicines.atorvastatin10}`);
    // The results waiting for a check stay apart from the checked ones.
    expect(screen.getByRole('region', { name: 'Test results, last 12 months' })).toHaveTextContent('1 result was read automatically and is not checked yet.');
  });

  it('Check HbA1c report lands on the waiting result; once checked, the brief no longer lists it', async () => {
    const s = make();
    renderAt('/passport/visit-brief', s);
    await userEvent.click(within(await missing()).getByRole('link', { name: 'Check HbA1c report' }));
    expect(await h1('HbA1c report')).toBeInTheDocument();
    const results = await screen.findByRole('region', { name: 'Results on this report' });
    await userEvent.click(await within(results).findByRole('button', { name: 'HbA1c: it is right' }));
    await waitFor(() => expect(results).toHaveTextContent('Checked'));

    await userEvent.click(screen.getByRole('link', { name: 'Visit brief' }));
    expect(await h1('Visit brief')).toBeInTheDocument();
    await missing();
    expect(gap('Every value read automatically checked')).toBeNull();
    expect(screen.getByRole('region', { name: 'Test results, last 12 months' })).not.toHaveTextContent('not checked yet');
    // The date and the filing are their own tasks and are still listed.
    expect(gap('Every record has a date')).toBeInTheDocument();
    expect(gap('Every record added')).toBeInTheDocument();
  });

  it('Add the date opens the details at the date, which is still checked, and the gap clears', async () => {
    const s = make();
    renderAt('/passport/visit-brief', s);
    await userEvent.click(within(await missing()).getByRole('link', { name: 'Add the date to HbA1c report' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit the details' });
    const date = within(dialog).getByLabelText('Date on the document');
    await waitFor(() => expect(date).toHaveFocus());
    // A date after today is still refused.
    await userEvent.type(date, '2030-01-01');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save the details' }));
    expect(date).toHaveAttribute('aria-invalid', 'true');
    await userEvent.clear(date);
    await userEvent.type(date, '2026-11-12');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save the details' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit the details' })).toBeNull());
    expect((await s.documents.get(D.hba1c)).clinicalDate).toBe('2026-11-12');

    await userEvent.click(screen.getByRole('link', { name: 'Visit brief' }));
    await missing();
    expect(gap('Every record has a date')).toBeNull();
  });

  it('Add to the records opens at the button that adds it, and the gap clears', async () => {
    const s = make();
    renderAt('/passport/visit-brief', s);
    await userEvent.click(within(await missing()).getByRole('link', { name: 'Add HbA1c report to the records' }));
    expect(await h1('HbA1c report')).toBeInTheDocument();
    const add = await screen.findByRole('button', { name: 'Add to the records' });
    await waitFor(() => expect(add).toHaveFocus());
    await userEvent.click(add);
    await waitFor(async () => expect((await s.documents.get(D.hba1c)).state).toBe('filed'));

    await userEvent.click(screen.getByRole('link', { name: 'Visit brief' }));
    await missing();
    expect(gap('Every record added')).toBeNull();
  });

  it('several records lead to a list of only those that need it', async () => {
    const s = make();
    const { record } = await s.documents.add(IDS.ramesh, new File([new Uint8Array([1, 2])], 'scan.jpg', { type: 'image/jpeg' }), { source: 'camera' });
    await s.documents.update(record.id, { kind: 'lab_report', title: 'Blood count' });
    renderAt('/passport/visit-brief', s);
    const link = within(await missing()).getByRole('link', { name: 'Show the 2 records with no date' });
    expect(link).toHaveAttribute('href', '/records?needs=date');
    await userEvent.click(link);

    expect(await screen.findByRole('heading', { name: 'Only the records that need a date' })).toBeInTheDocument();
    const shown = await screen.findByRole('list', { name: 'Records' });
    await waitFor(() => expect(within(shown).getAllByRole('heading', { level: 3 }).map((h) => h.textContent).sort()).toEqual(['Blood count', 'HbA1c report']));
    expect(screen.getByRole('link', { name: 'Back to the visit brief' })).toHaveAttribute('href', '/passport/visit-brief');
    await userEvent.click(screen.getByRole('button', { name: 'Show all records' }));
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Records' })).getAllByRole('heading', { level: 3 }).length).toBeGreaterThan(2));
    expect(screen.queryByRole('heading', { name: 'Only the records that need a date' })).toBeNull();
  });

  it('the Records list shows only the records with values to check', async () => {
    renderAt('/records?needs=check', make());
    expect(await screen.findByRole('heading', { name: 'Only the records that need values checked' })).toBeInTheDocument();
    const shown = await screen.findByRole('list', { name: 'Records' });
    await waitFor(() => expect(within(shown).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['HbA1c report']));
    // Not opened from the brief: no way back to it is offered.
    expect(screen.queryByRole('link', { name: 'Back to the visit brief' })).toBeNull();
  });

  it('a record opened from elsewhere still goes back to Records', async () => {
    renderAt(`/records/${D.hba1c}#results`, make());
    expect(await h1('HbA1c report')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Visit brief' })).toBeNull();
    expect(within(screen.getByRole('main')).getByRole('link', { name: 'Records' })).toHaveAttribute('href', '/records');
  });
});
