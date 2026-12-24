import '../test/configureTesting';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CareVaultServices } from '../../contract/services';
import { App } from '../app/App';
import { routes } from '../app/routes';
import { createMockServicesV2 } from '../mock/v2/createMockServicesV2';

const make = () => createMockServicesV2({ delayMs: 0, fail: () => null });
function renderAt(path: string, services: CareVaultServices = make()) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App services={services} router={router} />);
  return router;
}

/** A stand-in for the browser's speech: records what is said, and ends when told. */
function stubSpeech() {
  const said: SpeechSynthesisUtterance[] = [];
  class Utterance { text: string; lang = ''; rate = 1; onend: (() => void) | null = null; onerror: (() => void) | null = null; constructor(t: string) { this.text = t; } }
  const synth = { speak: vi.fn((u: SpeechSynthesisUtterance) => said.push(u)), cancel: vi.fn() };
  vi.stubGlobal('SpeechSynthesisUtterance', Utterance);
  vi.stubGlobal('speechSynthesis', synth);
  return { said, synth };
}

afterEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.textSize;
  vi.unstubAllGlobals();
});

describe('display', () => {
  it('Settings › Display sets the text size for every page and keeps it', async () => {
    renderAt('/settings');
    const section = await screen.findByRole('region', { name: 'Display' });
    const sizes = within(section).getByRole('radiogroup', { name: 'Text size' });
    expect(within(sizes).getByRole('radio', { name: 'Standard' })).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(within(sizes).getByRole('radio', { name: 'Larger' }));
    expect(within(sizes).getByRole('radio', { name: 'Larger' })).toHaveAttribute('aria-checked', 'true');
    expect(document.documentElement.dataset.textSize).toBe('larger');
    expect(localStorage.getItem('cv.textSize')).toBe('larger');
    await userEvent.click(within(sizes).getByRole('radio', { name: 'Standard' }));
    expect(document.documentElement.dataset.textSize).toBeUndefined();
  });

  it('says so when the browser cannot read aloud, and shows no Read aloud button', async () => {
    vi.stubGlobal('speechSynthesis', undefined);
    renderAt('/settings');
    expect(await screen.findByText('This browser cannot read aloud.')).toBeInTheDocument();
    renderAt('/');
    expect(await screen.findByRole('heading', { name: "Today's medicines" })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Read aloud' })).toBeNull();
  });

  it("Home reads today's medicines aloud, and pressed again it stops", async () => {
    const { said, synth } = stubSpeech();
    renderAt('/');
    const button = await screen.findByRole('button', { name: 'Read aloud' });
    await userEvent.click(button);
    expect(said[0].text).toBe("Today's medicines.");
    expect(said.map((u) => u.text)).toContain('After breakfast.');
    expect(said.map((u) => u.text)).toContain('Metformin 500 mg, 1 tablet.');
    // As on screen, a time that was only suggested is read as one.
    expect(said.map((u) => u.text)).toContain('Dolo 650, 1 tablet, suggested time.');
    await userEvent.click(screen.getByRole('button', { name: 'Stop reading' }));
    expect(synth.cancel).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Read aloud' })).toBeInTheDocument();
  });

  it('the Doses page reads the day with what was logged, and the button comes back when reading ends', async () => {
    const { said } = stubSpeech();
    renderAt('/doses');
    const metformin = await screen.findByRole('group', { name: 'Metformin 500 mg, after breakfast' });
    await userEvent.click(within(metformin).getByRole('button', { name: 'Skipped' }));
    await waitFor(() => expect(within(metformin).getByRole('button', { name: 'Skipped' })).toHaveAttribute('aria-pressed', 'true'));
    await userEvent.click(screen.getByRole('button', { name: 'Read aloud' }));
    expect(said[0].text).toBe('Today.');
    expect(said.map((u) => u.text)).toContain('Metformin 500 mg, 1 tablet, skipped.');
    // A time that was only suggested is read as one.
    expect(said.map((u) => u.text)).toContain('Dolo 650, 1 tablet, suggested time, not logged yet.');
    expect(said.some((u) => u.text.endsWith('not logged yet.'))).toBe(true);
    said[said.length - 1].onend?.(new Event('end') as SpeechSynthesisEvent);
    expect(await screen.findByRole('button', { name: 'Read aloud' })).toBeInTheDocument();
  });
});
