import '../test/configureTesting';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IDS } from '../../contract/fixtures/sampleCase';
import type { CareVaultServices } from '../../contract/services';
import { App } from '../app/App';
import { routes } from '../app/routes';
import { createMockServicesV2 } from '../mock/v2/createMockServicesV2';

const make = () => createMockServicesV2({ delayMs: 0, fail: () => null });
function renderAt(path: string, services: CareVaultServices) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App services={services} router={router} />);
  return router;
}

afterEach(() => {
  localStorage.removeItem('cv.profileId');
});

describe('privacy activity', () => {
  it('Settings links to it; with nothing sent yet it says so', async () => {
    const router = renderAt('/settings', make());
    await userEvent.click(await screen.findByRole('link', { name: 'See what left this device' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/settings/activity'));
    expect(await screen.findByRole('heading', { name: 'Nothing has left this device yet' })).toBeInTheDocument();
    expect(screen.getByText(/never a medical value, a question, the text of a record, a link key, a token or a code/)).toBeInTheDocument();
    expect(document.title).toBe('Privacy activity · CareVault');
  });

  it('shows each time and day in the local time of the device, not UTC', async () => {
    const tz = process.env.TZ;
    process.env.TZ = 'Asia/Kolkata';
    try {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-11-14T20:00:00.000Z')); // 1:30 am on 15 November in India
      const s = make();
      await s.settings.setAssistantAllowed(true);
      await s.records.askAssistant(IDS.ramesh, 'What changed?');
      vi.useRealTimers();
      renderAt('/settings/activity', s);
      await screen.findByRole('button', { name: 'Clear the log' });
      expect(screen.getByRole('heading', { level: 2, name: '15 November 2026' })).toBeInTheDocument();
      expect(within(screen.getByRole('main')).getAllByRole('listitem')[0]).toHaveTextContent(/^1:30 am · Ask/);
    } finally {
      vi.useRealTimers();
      process.env.TZ = tz;
    }
  });

  it('lists Ask, a share link made and opened, and a Gmail import, newest first, with whose records', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    await s.records.askAssistant(IDS.ramesh, 'Is my sugar of 182 too high on Metformin?');
    const snap = await s.passport.snapshot(IDS.ramesh, 'share');
    const link = await s.sharing.create(snap.id, 1 / 6, [], { once: true });
    await s.sharing.open(link.id, new URL(link.url).hash.slice(1));
    await s.gmail.connect();
    await s.gmail.importAttachment(IDS.ramesh, (await s.gmail.findCandidates(IDS.ramesh))[0].messageId, (await s.gmail.findCandidates(IDS.ramesh))[0].attachmentId);

    renderAt('/settings/activity', s);
    await screen.findByRole('button', { name: 'Clear the log' });
    const items = within(screen.getByRole('main')).getAllByRole('listitem');
    const texts = items.map((li) => li.textContent ?? '');
    expect(texts.map((t) => t.match(/· (Ask|Share link made|Share link opened|Gmail import|Cloud reading) ·/)?.[1])).toEqual(['Gmail import', 'Share link opened', 'Share link made', 'Ask']);
    for (const t of texts) expect(t).toContain('Ramesh Iyer');
    expect(texts[2]).toMatch(/encrypted on this device, uploaded to the server until .*, to open once only\./);
    expect(texts[3]).toMatch(/records? sent to the assistant \(Gemini\), with names, contact details and record numbers taken out first\./);
    // Nothing of the question or the link.
    const page = document.body.textContent ?? '';
    for (const secret of ['182', 'sugar', 'Metformin', link.id, link.url]) expect(page).not.toContain(secret);

    await userEvent.click(screen.getByRole('button', { name: 'Clear the log' }));
    const dialog = await screen.findByRole('dialog', { name: 'Clear the activity log?' });
    expect(dialog).toHaveTextContent('Records, links and settings stay as they are.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Clear the log' }));
    expect(await screen.findByRole('heading', { name: 'Nothing has left this device yet' })).toBeInTheDocument();
    expect(await s.activity.list()).toEqual([]);
  });
});
