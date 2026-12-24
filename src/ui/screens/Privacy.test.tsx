import '../test/configureTesting';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { App } from '../app/App';
import { routes } from '../app/routes';
import { createMockServicesV2 } from '../mock/v2/createMockServicesV2';
import { NOT_CONFIRMED, PRIVACY_SECTIONS } from './privacy/privacyFacts';

function renderAt(path: string, seeded = false) {
  const services = createMockServicesV2({ delayMs: 0, seeded, fail: () => null });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App services={services} router={router} />);
  return { services, router };
}

describe('the privacy page', () => {
  it('takes every statement from a file of the code that exists', () => {
    const root = resolve(__dirname, '../../..');
    const files = PRIVACY_SECTIONS.flatMap((s) => s.facts.flatMap((f) => f.from));
    expect(files.length).toBeGreaterThan(10);
    expect(files.filter((f) => !existsSync(resolve(root, f)))).toEqual([]);
    for (const s of PRIVACY_SECTIONS) for (const f of s.facts) expect(f.from.length, f.text).toBeGreaterThan(0);
  });

  it('does not say the records have no copy anywhere, when backups and share links are copies', () => {
    const device = PRIVACY_SECTIONS.find((s) => s.id === 'device')!.facts[0].text;
    expect(device).not.toMatch(/no copy/i);
    expect(device).toMatch(/backup file/);
    expect(device).toMatch(/share link/);
  });

  it('covers the device, Render, Modal, Hugging Face and deleting, and says what is not confirmed', async () => {
    renderAt('/privacy');
    expect(await screen.findByRole('heading', { level: 1, name: 'Privacy' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    for (const name of ['What stays on this device', 'What goes to the CareVault server (Render)', 'What goes to Modal', 'What goes to Hugging Face', 'How to delete it', 'Not confirmed by the code']) {
      expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument();
    }
    const unconfirmed = screen.getByRole('region', { name: 'Not confirmed by the code' });
    expect(within(unconfirmed).getAllByRole('listitem')).toHaveLength(NOT_CONFIRMED.length);
    expect(screen.queryByText('This page does not exist')).not.toBeInTheDocument();
    // Outside the lock and the navigation: no profile is needed to read it.
    expect(screen.getByText(/Without it, anyone who can use this browser, or copy its files, can read the records/)).toBeInTheDocument();
  });

  it('is linked from Welcome, Settings and a shared passport', async () => {
    renderAt('/welcome');
    expect((await screen.findByRole('link', { name: 'Privacy' })).getAttribute('href')).toBe('/privacy');
  });

  it('is linked from Settings', async () => {
    renderAt('/settings', true);
    expect((await screen.findByRole('link', { name: /^Privacy: what is kept and sent/ })).getAttribute('href')).toBe('/privacy');
  });

  it('is linked from a shared passport page', async () => {
    renderAt('/share/abc');
    expect((await screen.findByRole('link', { name: /^Privacy: what CareVault keeps and sends/ })).getAttribute('href')).toBe('/privacy');
  });
});
