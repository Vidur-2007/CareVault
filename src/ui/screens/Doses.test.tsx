import '../test/configureTesting';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IDS, SAMPLE_TODAY } from '../../contract/fixtures/sampleCase';
import type { CareVaultServices } from '../../contract/services';
import { ServiceError } from '../../contract/types';
import { App } from '../app/App';
import { routes } from '../app/routes';
import { createMockServicesV2 } from '../mock/v2/createMockServicesV2';

const M = IDS.medicines;
const make = () => createMockServicesV2({ delayMs: 0, fail: () => null });
function renderAt(path: string, services: CareVaultServices) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App services={services} router={router} />);
  return router;
}
afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('doses', () => {
  it('Home links to it; a dose is logged as taken, late or skipped, and pressed again it is cleared', async () => {
    const s = make();
    const router = renderAt('/', s);
    await userEvent.click(await screen.findByRole('link', { name: /Log doses and see what is left/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/doses'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Doses' })).toBeInTheDocument();
    expect(screen.getByText(/it never changes the medicine list/)).toBeInTheDocument();
    const before = await s.routine.list(IDS.ramesh);

    const metformin = await screen.findByRole('group', { name: 'Metformin 500 mg, after breakfast' });
    await userEvent.click(within(metformin).getByRole('button', { name: 'Taken late' }));
    await waitFor(() => expect(within(metformin).getByRole('button', { name: 'Taken late' })).toHaveAttribute('aria-pressed', 'true'));
    expect(await s.doses.list(IDS.ramesh, SAMPLE_TODAY, SAMPLE_TODAY)).toEqual([expect.objectContaining({ medicineId: M.metformin500, slot: 'after_breakfast', status: 'late', day: SAMPLE_TODAY })]);

    await userEvent.click(within(metformin).getByRole('button', { name: 'Taken' }));
    await waitFor(() => expect(within(metformin).getByRole('button', { name: 'Taken' })).toHaveAttribute('aria-pressed', 'true'));
    expect(await s.doses.list(IDS.ramesh, SAMPLE_TODAY, SAMPLE_TODAY)).toHaveLength(1);
    await userEvent.click(within(metformin).getByRole('button', { name: 'Taken' }));
    await waitFor(() => expect(within(metformin).getByRole('button', { name: 'Taken' })).toHaveAttribute('aria-pressed', 'false'));
    expect(await s.doses.list(IDS.ramesh, SAMPLE_TODAY, SAMPLE_TODAY)).toEqual([]);
    expect(await s.routine.list(IDS.ramesh)).toEqual(before);
  });

  it('a suggested time keeps its label before and after logging and after a reload, with the shared ingredient said first', async () => {
    const s = make();
    const router = createMemoryRouter(routes, { initialEntries: ['/doses'] });
    const { unmount } = render(<App services={s} router={router} />);
    const crocin = await screen.findByRole('group', { name: 'Crocin Advance 500, after breakfast, suggested time' });
    const row = crocin.closest('li')!;
    expect(within(row).getByText('Suggested time')).toBeInTheDocument();
    // Metformin's time is confirmed, so it carries no label.
    const metformin = screen.getByRole('group', { name: 'Metformin 500 mg, after breakfast' });
    expect(within(metformin.closest('li')!).queryByText('Suggested time')).toBeNull();

    // The shared-ingredient notice comes before the first time of the day.
    const notice = screen.getByRole('group', { name: 'Shared ingredient' });
    expect(notice).toHaveTextContent('Dolo 650 and Crocin Advance 500 contain paracetamol.');
    const firstSlot = screen.getAllByRole('heading', { level: 3 }).find((h) => h.textContent === 'After breakfast')!;
    expect(notice.compareDocumentPosition(firstSlot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    await userEvent.click(within(crocin).getByRole('button', { name: 'Taken' }));
    const taken = () => within(screen.getByRole('group', { name: 'Crocin Advance 500, after breakfast, suggested time' })).getByRole('button', { name: 'Taken' });
    await waitFor(() => expect(taken()).toHaveAttribute('aria-pressed', 'true'));
    // Marked with a check as well as its words; the others have no check.
    expect(taken().querySelector('svg')).not.toBeNull();
    expect(within(crocin).getByRole('button', { name: 'Skipped' }).querySelector('svg')).toBeNull();
    expect(within(row).getByText('Suggested time')).toBeInTheDocument();

    unmount();
    renderAt('/doses', s);
    const again = await screen.findByRole('group', { name: 'Crocin Advance 500, after breakfast, suggested time' });
    expect(within(again).getByRole('button', { name: 'Taken' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(again.closest('li')!).getByText('Suggested time')).toBeInTheDocument();
  });

  it('when the shared ingredients cannot be checked it says so, offers a retry, and doses still log', async () => {
    const s = make();
    let failing = true;
    const totals = s.routine.ingredientTotals;
    const services: CareVaultServices = {
      ...s,
      routine: { ...s.routine, ingredientTotals: async (id) => { if (failing) throw new ServiceError('network', 'Offline'); return totals(id); } },
    };
    renderAt('/doses', services);
    const metformin = await screen.findByRole('group', { name: 'Metformin 500 mg, after breakfast' });
    const warning = await screen.findByRole('alert');
    expect(warning).toHaveTextContent('Shared ingredients could not be checked.');
    expect(screen.queryByRole('group', { name: 'Shared ingredient' })).toBeNull();
    const firstSlot = screen.getAllByRole('heading', { level: 3 }).find((h) => h.textContent === 'After breakfast')!;
    expect(warning.compareDocumentPosition(firstSlot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    await userEvent.click(within(metformin).getByRole('button', { name: 'Taken' }));
    await waitFor(() => expect(within(screen.getByRole('group', { name: 'Metformin 500 mg, after breakfast' })).getByRole('button', { name: 'Taken' })).toHaveAttribute('aria-pressed', 'true'));
    expect(await s.doses.list(IDS.ramesh, SAMPLE_TODAY, SAMPLE_TODAY)).toEqual([expect.objectContaining({ medicineId: M.metformin500, status: 'taken' })]);

    failing = false;
    await userEvent.click(within(warning).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('group', { name: 'Shared ingredient' })).toHaveTextContent('Dolo 650 and Crocin Advance 500 contain paracetamol.');
    expect(screen.queryByText('Shared ingredients could not be checked.')).toBeNull();
  });

  it('a second tap clears the mark and says so in that row; logging again takes the note away', async () => {
    const s = make();
    renderAt('/doses', s);
    const group = () => screen.getByRole('group', { name: 'Dolo 650, after breakfast, suggested time' });
    await screen.findByRole('group', { name: 'Dolo 650, after breakfast, suggested time' });
    await userEvent.click(within(group()).getByRole('button', { name: 'Taken late' }));
    await waitFor(() => expect(within(group()).getByRole('button', { name: 'Taken late' })).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.queryByText(/Log removed/)).toBeNull();

    await userEvent.click(within(group()).getByRole('button', { name: 'Taken late' }));
    const note = await within(group().closest('li')!).findByRole('status');
    expect(note).toHaveTextContent('Log removed for Dolo 650 after breakfast.');
    expect(within(group()).getByRole('button', { name: 'Taken late' })).toHaveAttribute('aria-pressed', 'false');
    expect(await s.doses.list(IDS.ramesh, SAMPLE_TODAY, SAMPLE_TODAY)).toEqual([]);
    // Only that row says so.
    expect(screen.getAllByText(/Log removed/)).toHaveLength(1);

    await userEvent.click(within(group()).getByRole('button', { name: 'Skipped' }));
    await waitFor(() => expect(within(group()).getByRole('button', { name: 'Skipped' })).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.queryByText(/Log removed/)).toBeNull();
  });

  it('logs an earlier day, and the week summary counts what was logged', async () => {
    const s = make();
    renderAt('/doses', s);
    const days = await screen.findByRole('group', { name: 'Day' });
    const buttons = within(days).getAllByRole('button');
    expect(buttons).toHaveLength(7);
    await userEvent.click(buttons[1]);
    const metformin = await screen.findByRole('group', { name: 'Metformin 500 mg, after dinner' });
    await userEvent.click(within(metformin).getByRole('button', { name: 'Skipped' }));
    await waitFor(async () => expect(await s.doses.list(IDS.ramesh, '2026-11-13', '2026-11-13')).toHaveLength(1));
    const week = await screen.findByRole('list', { name: 'The last 7 days' });
    await waitFor(() => expect(within(week).getByText('Metformin 500 mg').parentElement).toHaveTextContent('14 due · 0 taken, 0 late, 1 skipped, 13 not logged'));
  });

  it('the count at home: entered on the medicine, with the run-out date and refill and expiry notes', async () => {
    const s = make();
    renderAt(`/passport/medicines/${M.metformin500}`, s);
    const section = (await screen.findByRole('heading', { name: 'At home' })).closest('section')!;
    expect(within(section).getByText('How many are left has not been counted.')).toBeInTheDocument();
    await userEvent.click(within(section).getByRole('button', { name: 'Add a count' }));
    await userEvent.type(within(section).getByLabelText(/How many are left/), '10');
    await userEvent.type(within(section).getByLabelText(/Expiry date on the pack/), '2026-12-01');
    await userEvent.click(within(section).getByRole('button', { name: 'Save' }));
    const after = (await screen.findByRole('heading', { name: 'At home' })).closest('section')!;
    // 10 counted today, 2 a day: the last ones on the 18th, so a refill is due soon.
    expect(await within(after).findByText(/About 10 left today · the last one around 18 Nov 2026/)).toBeInTheDocument();
    expect(within(after).getByText('Refill soon')).toBeInTheDocument();
    expect(within(after).getByText('Expires soon')).toBeInTheDocument();
    expect((await s.doses.supplies(IDS.ramesh))[0]).toMatchObject({ unitsLeft: 10, countedOn: SAMPLE_TODAY, expiresOn: '2026-12-01' });
  });

  it('Settings › Dose reminders: asks the browser first, never shows a name, and needs the app open', async () => {
    const requestPermission = vi.fn(async () => 'granted' as const);
    vi.stubGlobal('Notification', Object.assign(function Notification() {}, { permission: 'default', requestPermission }));
    renderAt('/settings', make());
    const section = (await screen.findByRole('heading', { name: 'Dose reminders' })).closest('section')!;
    expect(section).toHaveTextContent("It never shows a medicine's name or the person's");
    expect(section).toHaveTextContent('only while CareVault is open');
    const box = within(section).getByRole('checkbox', { name: 'Remind me when a dose is due' });
    expect(box).not.toBeChecked();
    await userEvent.click(box);
    expect(requestPermission).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(box).toBeChecked());
    expect(within(section).getByLabelText('After breakfast')).toHaveValue('08:30');
    expect(JSON.parse(localStorage.getItem('cv.doseReminders')!)).toMatchObject({ on: true });
  });

  it('Settings › Dose reminders says so when the browser cannot show notifications', async () => {
    vi.stubGlobal('Notification', undefined);
    renderAt('/settings', make());
    const section = (await screen.findByRole('heading', { name: 'Dose reminders' })).closest('section')!;
    expect(section).toHaveTextContent('This browser cannot show notifications.');
  });
});
