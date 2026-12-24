import '../test/configureTesting';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IDS } from '../../contract/fixtures/sampleCase';
import type { CareVaultServices } from '../../contract/services';
import { App } from '../app/App';
import { routes } from '../app/routes';
import { clearLock, DEFAULT_OPTIONS, LOCK_CARD_KEY, LOCK_KEY, readLegacyLock, readLockOptions, writeLockOptions, type LockOptions } from '../lib/appLock';
import * as store from '../lib/localStore';
import { createMockServicesV2 } from '../mock/v2/createMockServicesV2';
import { legacyLock } from '../test/legacyLock';

const make = () => createMockServicesV2({ delayMs: 0, fail: () => null });
const PASS = 'blue river stone';
const CODE = /^[0-9A-Z]{4}(-[0-9A-Z]{4}){7}$/;

function renderAt(path: string, services: CareVaultServices) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App services={services} router={router} />);
  return router;
}
/** Services whose records are encrypted with PASS, and locked; returns the recovery code too. */
async function encrypted(options: Partial<LockOptions> = {}) {
  const s = make();
  const { recoveryCode } = await s.vault.begin(PASS);
  await s.vault.convert();
  await s.vault.lock();
  writeLockOptions({ ...DEFAULT_OPTIONS, ...options });
  return { s, recoveryCode };
}
const lockScreen = () => screen.findByRole('heading', { name: 'CareVault is locked' });
const isOpen = () => waitFor(() => expect(screen.queryByRole('heading', { name: 'CareVault is locked' })).toBeNull());
async function unlock(passphrase = PASS) {
  const lock = within(screen.getByRole('main', { name: 'CareVault is locked' }));
  await userEvent.type(lock.getByLabelText('Passphrase'), passphrase);
  await userEvent.click(lock.getByRole('button', { name: 'Unlock' }));
}
async function typeIn(scope: ReturnType<typeof within>, label: string, text: string) {
  const field = scope.getByLabelText(label);
  await userEvent.clear(field);
  await userEvent.type(field, text);
}

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  clearLock();
  store.forgetSealed();
  await store.plainStore();
  localStorage.removeItem('cv.profileId');
});

describe('turning it on', () => {
  it('Settings says what happens without it; a backup is asked for first; the recovery code is typed back; then the app locks with Lock now', async () => {
    renderAt('/settings', make());
    const section = await screen.findByRole('region', { name: 'Lock and encrypt' });
    expect(within(section).getByText(/^Off\./)).toBeInTheDocument();
    expect(within(section).getByText(/Without encryption, anyone who can use this browser, or copy its files, can read every record\./)).toBeInTheDocument();

    await userEvent.click(within(section).getByRole('button', { name: 'Lock and encrypt the records' }));
    expect(within(section).getByRole('group', { name: 'First, a backup' })).toHaveTextContent(/Save a backup first/);
    await userEvent.click(within(section).getByRole('button', { name: 'Continue without a backup' }));
    expect(within(section).getByRole('alert')).toHaveTextContent(/every record is lost with them/);
    await userEvent.click(within(section).getByRole('button', { name: 'Continue without a backup' }));

    const form = within(within(section).getByRole('form', { name: 'Choose the passphrase' }));
    await typeIn(form, 'Passphrase', 'blue river');
    await typeIn(form, 'The same passphrase again', 'blue river');
    await userEvent.click(form.getByRole('button', { name: 'Next: the recovery code' }));
    expect(form.getByRole('alert')).toHaveTextContent('Use at least 12 characters.');
    await typeIn(form, 'Passphrase', PASS);
    await typeIn(form, 'The same passphrase again', PASS);
    await userEvent.click(form.getByRole('radio', { name: '15 minutes' }));
    // The emergency card is off unless turned on.
    expect(form.getByRole('checkbox', { name: /Show the emergency card/ })).not.toBeChecked();
    await userEvent.click(form.getByRole('button', { name: 'Next: the recovery code' }));

    const code = (await within(section).findByText(CODE)).textContent!;
    expect(within(section).getByText(/shown once/)).toBeInTheDocument();
    await typeIn(within(section), 'Type the recovery code back', 'AAAA-BBBB');
    await userEvent.click(within(section).getByRole('button', { name: 'It is written down' }));
    expect(await within(section).findByText('That is not the same code. Check each group of four.')).toBeInTheDocument();
    await typeIn(within(section), 'Type the recovery code back', code.toLowerCase().replace(/-/g, ' '));
    await userEvent.click(within(section).getByRole('button', { name: 'It is written down' }));

    await within(section).findByText(/^On\. The records are encrypted\. The app locks after 15 minutes without use, or after 1 minute in the background\./);
    expect(await screen.findByText(/The records are encrypted\. The app now asks for the passphrase\./)).toBeVisible();
    expect(readLockOptions()).toMatchObject({ idleMinutes: 15, showEmergency: false });
    expect(localStorage.getItem(LOCK_KEY)).not.toContain(PASS);
    expect(JSON.stringify(localStorage)).not.toContain(code);

    await userEvent.click(within(section).getByRole('button', { name: 'Lock now' }));
    await lockScreen();
    expect(document.title).toBe('Locked · CareVault');
    // The screens are unmounted, not hidden.
    expect(document.body.textContent).not.toContain('Lock and encrypt');
    expect(screen.queryByRole('heading', { name: 'Settings' })).toBeNull();

    await unlock('wrong one, wrong one');
    expect(await screen.findByText('That passphrase is not right. Try again.')).toBeInTheDocument();
    await unlock();
    await isOpen();
    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeVisible();
  });

  it('cancelling at the recovery code leaves the records as they were', async () => {
    const s = make();
    renderAt('/settings', s);
    const section = await screen.findByRole('region', { name: 'Lock and encrypt' });
    await userEvent.click(within(section).getByRole('button', { name: 'Lock and encrypt the records' }));
    await userEvent.click(within(section).getByRole('button', { name: 'I have a backup' }));
    const form = within(within(section).getByRole('form', { name: 'Choose the passphrase' }));
    await typeIn(form, 'Passphrase', PASS);
    await typeIn(form, 'The same passphrase again', PASS);
    await userEvent.click(form.getByRole('button', { name: 'Next: the recovery code' }));
    await within(section).findByText(CODE);
    await userEvent.click(within(section).getByRole('button', { name: 'Cancel, do not encrypt' }));
    await within(section).findByText(/^Off\./);
    expect((await s.vault.status()).state).toBe('off');
  });

  it('no toast is shown over the lock screen; one still running is shown again once unlocked', async () => {
    const { s } = await encrypted();
    await s.vault.unlock(PASS);
    renderAt('/settings', s);
    const section = await screen.findByRole('region', { name: 'Lock and encrypt' });
    await userEvent.click(within(section).getByRole('button', { name: 'Change the passphrase' }));
    const form = within(within(section).getByRole('form', { name: 'Change the passphrase' }));
    await typeIn(form, 'Current passphrase', PASS);
    await typeIn(form, 'New passphrase', 'green field morning');
    await typeIn(form, 'The same passphrase again', 'green field morning');
    await userEvent.click(form.getByRole('button', { name: 'Change the passphrase' }));
    expect(await screen.findByText(/The passphrase was changed\./)).toBeVisible();

    await userEvent.click(within(section).getByRole('button', { name: 'Lock now' }));
    await lockScreen();
    expect(screen.queryByText(/The passphrase was changed\./)).toBeNull();
    await unlock('green field morning');
    expect(await screen.findByText(/The passphrase was changed\./)).toBeVisible();
  });

  it('turning it off needs the passphrase, and decrypts the records', async () => {
    const { s } = await encrypted();
    renderAt('/settings', s);
    await lockScreen();
    await unlock();
    const section = await screen.findByRole('region', { name: 'Lock and encrypt' });
    await userEvent.click(within(section).getByRole('button', { name: 'Turn encryption off' }));
    const form = within(within(section).getByRole('form', { name: 'Turn encryption off' }));
    await typeIn(form, 'Passphrase', 'not it at all');
    await userEvent.click(form.getByRole('button', { name: 'Turn encryption off' }));
    expect(await within(section).findByRole('alert')).toHaveTextContent('That passphrase is not right.');
    expect((await s.vault.status()).state).toBe('on');
    const again = within(within(section).getByRole('form', { name: 'Turn encryption off' }));
    await typeIn(again, 'Passphrase', PASS);
    await userEvent.click(again.getByRole('button', { name: 'Turn encryption off' }));
    await within(section).findByText(/^Off\./);
    expect((await s.vault.status()).state).toBe('off');
  });

  it('a new recovery code is shown once and typed back; the old one stops working', async () => {
    const { s, recoveryCode } = await encrypted();
    await s.vault.unlock(PASS);
    renderAt('/settings', s);
    const section = await screen.findByRole('region', { name: 'Lock and encrypt' });
    await userEvent.click(within(section).getByRole('button', { name: 'Make a new recovery code' }));
    const form = within(within(section).getByRole('form', { name: 'Make a new recovery code' }));
    await typeIn(form, 'Passphrase', PASS);
    await userEvent.click(form.getByRole('button', { name: 'Make a new recovery code' }));
    const code = (await within(section).findByText(CODE)).textContent!;
    expect(code).not.toBe(recoveryCode);
    await typeIn(within(section), 'Type the recovery code back', code);
    await userEvent.click(within(section).getByRole('button', { name: 'It is written down' }));
    expect(await screen.findByText(/The old one no longer does\./)).toBeVisible();
    await s.vault.lock();
    expect(await s.vault.recover(recoveryCode, 'a new passphrase here')).toBe(false);
    expect(await s.vault.recover(code, 'a new passphrase here')).toBe(true);
  });
});

describe('the lock screen', () => {
  it('the app opens locked; nothing of the records shows, and no emergency card unless it was turned on', async () => {
    const { s } = await encrypted();
    renderAt('/passport', s);
    await lockScreen();
    expect(screen.getByText(/The records on this device are encrypted\./)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Emergency information' })).toBeNull();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(document.body.textContent).not.toMatch(/Ramesh|Amlodipine|Sulfa/);
    await unlock();
    expect(await screen.findByRole('heading', { level: 1, name: /passport/i })).toBeInTheDocument();
  });

  it('the emergency card, when turned on, is kept readable for the lock screen, with a warning', async () => {
    const { s } = await encrypted();
    localStorage.setItem('cv.profileId', IDS.ramesh);
    renderAt('/settings', s);
    await lockScreen();
    await unlock();
    const section = await screen.findByRole('region', { name: 'Lock and encrypt' });
    await userEvent.click(within(section).getByRole('checkbox', { name: /Show the emergency card/ }));
    expect(within(section).getByRole('note')).toHaveTextContent('Anyone holding this device can read the emergency card, without the passphrase.');
    await waitFor(() => expect(localStorage.getItem(LOCK_CARD_KEY)).toContain('Sulfa'));
    await userEvent.click(within(section).getByRole('button', { name: 'Lock now' }));
    await lockScreen();
    const card = await screen.findByRole('region', { name: 'Emergency information' });
    expect(card).toHaveTextContent(/Ramesh Iyer/);
    expect(card).toHaveTextContent(/Sulfa/);
    expect(card).toHaveTextContent('Kept readable on this device');
  });

  it('after 5 wrong tries the next one waits', async () => {
    const { s } = await encrypted();
    renderAt('/', s);
    await lockScreen();
    for (let i = 0; i < 5; i += 1) await unlock(`wrong passphrase ${i}`);
    expect(await screen.findByText(/Too many wrong tries/)).toHaveTextContent(/^Too many wrong tries\. Try again in (30|29) seconds\.$/);
    expect(screen.getByRole('button', { name: 'Unlock' })).toBeDisabled();
    expect(document.getElementById('lock-passphrase')).toBeDisabled();
  });

  it('a shared passport link is never behind the lock', async () => {
    const s = make();
    const snap = await s.passport.snapshot(IDS.ramesh, 'share');
    const link = await s.sharing.create(snap.id, 1, []);
    await s.vault.begin(PASS);
    await s.vault.convert();
    await s.vault.lock();
    const u = new URL(link.url);
    renderAt(`${u.pathname}${u.hash}`, s);
    expect((await screen.findAllByText(/Ramesh Iyer/)).length).toBeGreaterThan(0);
    expect(screen.queryByRole('heading', { name: 'CareVault is locked' })).toBeNull();
  });

  it('locking in another tab locks this one', async () => {
    const { s } = await encrypted();
    renderAt('/', s);
    await lockScreen();
    await unlock();
    await isOpen();
    await act(async () => { await s.vault.lock(); });
    await lockScreen();
  });
});

describe('forgot the passphrase', () => {
  it('there is no reset: the recovery code opens the records and sets a new passphrase', async () => {
    const { s, recoveryCode } = await encrypted();
    renderAt('/settings', s);
    await lockScreen();
    await userEvent.click(screen.getByRole('button', { name: 'Forgot the passphrase?' }));
    const forgot = within(screen.getByRole('region', { name: 'Forgot the passphrase?' }));
    expect(forgot.getByText(/Without either, only a backup can bring them back/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /reset/i })).toBeNull();
    await userEvent.click(forgot.getByRole('button', { name: 'Use the recovery code' }));

    const form = within(screen.getByRole('form', { name: 'Open with the recovery code' }));
    await typeIn(form, 'Recovery code', 'AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA');
    await typeIn(form, 'New passphrase', 'green field morning');
    await typeIn(form, 'The same passphrase again', 'green field morning');
    await userEvent.click(form.getByRole('button', { name: 'Open the records' }));
    expect(await form.findByRole('alert')).toHaveTextContent('That recovery code is not right.');
    await typeIn(form, 'Recovery code', recoveryCode);
    await userEvent.click(form.getByRole('button', { name: 'Open the records' }));
    await isOpen();
    expect(await screen.findByRole('heading', { name: 'Settings' })).toBeVisible();
    await s.vault.lock();
    expect(await s.vault.unlock(PASS)).toBe(false);
    expect(await s.vault.unlock('green field morning')).toBe(true);
  });

  it('without the code, the only choice is to erase; then a backup can be restored', async () => {
    const { s } = await encrypted();
    const router = renderAt('/', s);
    await lockScreen();
    await userEvent.click(screen.getByRole('button', { name: 'Forgot the passphrase?' }));
    await userEvent.click(screen.getByRole('button', { name: 'Erase, then restore a backup' }));
    const dialog = await screen.findByRole('dialog', { name: 'Erase everything on this device?' });
    expect(dialog).toHaveTextContent(/This cannot be undone/);
    // Keeping changes nothing.
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep' }));
    expect(await s.profiles.list()).not.toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'Erase, then restore a backup' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Erase everything on this device?' })).getByRole('button', { name: 'Erase everything' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/welcome'));
    // The restore form is open.
    expect(await screen.findByRole('heading', { name: /Restore/ })).toBeInTheDocument();
    expect(await s.profiles.list()).toHaveLength(0);
    expect((await s.vault.status()).state).toBe('off');
    expect(localStorage.getItem(LOCK_KEY)).toBeNull();
  });
});

describe('a lock of an earlier version', () => {
  it('opens with its passphrase only; then its owner chooses, and "No lock" removes it', async () => {
    localStorage.setItem(LOCK_KEY, JSON.stringify(await legacyLock('old pass')));
    renderAt('/', make());
    await lockScreen();
    // Its reset is gone: a forgotten passphrase means erasing.
    await userEvent.click(screen.getByRole('button', { name: 'Forgot the passphrase?' }));
    expect(screen.queryByRole('button', { name: 'Use the recovery code' })).toBeNull();
    expect(screen.queryByRole('button', { name: /reset/i })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Back to the passphrase' }));
    await unlock('not the old one');
    expect(await screen.findByText('That passphrase is not right. Try again.')).toBeInTheDocument();
    await unlock('old pass');
    const offer = await screen.findByRole('heading', { level: 1, name: 'The app lock has changed' });
    expect(offer).toBeInTheDocument();
    expect(screen.getByText(/shorter than 12 characters, so a new one is needed/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'No lock' }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'The app lock has changed' })).toBeNull());
    expect(readLegacyLock()).toBeNull();
  });

  it('"Lock and encrypt" keeps a long enough passphrase', async () => {
    localStorage.setItem(LOCK_KEY, JSON.stringify(await legacyLock(PASS)));
    const s = make();
    renderAt('/', s);
    await lockScreen();
    await unlock();
    await screen.findByRole('heading', { name: 'The app lock has changed' });
    expect(screen.getByText(/long enough to keep/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Lock and encrypt the records' }));
    const section = await screen.findByRole('region', { name: 'Lock and encrypt' });
    await userEvent.click(await within(section).findByRole('button', { name: 'I have a backup' }));
    const form = within(within(section).getByRole('form', { name: 'Choose the passphrase' }));
    expect(form.getByRole('checkbox', { name: 'Keep the passphrase of the lock set before' })).toBeChecked();
    expect(form.queryByLabelText('The same passphrase again')).toBeNull();
    await userEvent.click(form.getByRole('button', { name: 'Next: the recovery code' }));
    const code = (await within(section).findByText(CODE)).textContent!;
    await typeIn(within(section), 'Type the recovery code back', code);
    await userEvent.click(within(section).getByRole('button', { name: 'It is written down' }));
    await within(section).findByText(/^On\. The records are encrypted\./);
    expect(readLegacyLock()).toBeNull();
    await s.vault.lock();
    expect(await s.vault.unlock(PASS)).toBe(true);
  });
});

describe('what is kept outside the records', () => {
  it('readings and notes are sealed while encrypted, gone from memory when locked, and readable again when turned off', async () => {
    const sealer: store.Sealer = {
      seal: async (_p, t) => `cv1:${btoa(t)}`,
      open: async (_p, t) => atob(t.slice(4)),
    };
    localStorage.setItem('carevault.readings.v1.sample-profile-ramesh', '[{"id":"r1"}]');
    await store.openSealed(sealer);
    expect(localStorage.getItem('carevault.readings.v1.sample-profile-ramesh')).toBeNull();
    expect(localStorage.getItem(store.SEALED_KEY)).toMatch(/^cv1:/);
    expect(store.getItem('carevault.readings.v1.sample-profile-ramesh')).toBe('[{"id":"r1"}]');
    store.setItem('carevault.handoff.notes.v1.sample-profile-ramesh', 'Ask about the cough');
    await store.flushStore();
    expect(JSON.stringify(localStorage)).not.toMatch(/ramesh|cough/i);
    await store.lockStore();
    expect(store.getItem('carevault.handoff.notes.v1.sample-profile-ramesh')).toBeNull();
    await store.openSealed(sealer);
    expect(store.getItem('carevault.handoff.notes.v1.sample-profile-ramesh')).toBe('Ask about the cough');
    await store.plainStore();
    expect(localStorage.getItem('carevault.handoff.notes.v1.sample-profile-ramesh')).toBe('Ask about the cough');
    expect(localStorage.getItem(store.SEALED_KEY)).toBeNull();
    localStorage.removeItem('carevault.handoff.notes.v1.sample-profile-ramesh');
    localStorage.removeItem('carevault.readings.v1.sample-profile-ramesh');
  });
});

describe('locking by itself', () => {
  it('after the idle minutes without use', async () => {
    const { s } = await encrypted({ idleMinutes: 1 });
    renderAt('/', s);
    await lockScreen();
    await unlock();
    await isOpen();
    const start = Date.now();
    const now = vi.spyOn(Date, 'now').mockReturnValue(start + 50_000);
    // A tap counts as use.
    fireEvent.pointerDown(document.body);
    now.mockReturnValue(start + 100_000);
    fireEvent(document, new Event('visibilitychange'));
    expect(screen.queryByRole('heading', { name: 'CareVault is locked' })).toBeNull();
    now.mockReturnValue(start + 111_000);
    act(() => { fireEvent(document, new Event('visibilitychange')); });
    await lockScreen();
    expect((await s.vault.status()).unlocked).toBe(false);
  });

  it('after a while in the background', async () => {
    const { s } = await encrypted({ hiddenMinutes: 0.5 });
    renderAt('/', s);
    await lockScreen();
    await unlock();
    await isOpen();
    const start = Date.now();
    const now = vi.spyOn(Date, 'now').mockReturnValue(start);
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    fireEvent(document, new Event('visibilitychange'));
    // Back within 30 seconds: still open.
    now.mockReturnValue(start + 20_000);
    visibility.mockReturnValue('visible');
    fireEvent(document, new Event('visibilitychange'));
    expect(screen.queryByRole('heading', { name: 'CareVault is locked' })).toBeNull();
    visibility.mockReturnValue('hidden');
    fireEvent(document, new Event('visibilitychange'));
    now.mockReturnValue(start + 60_000);
    visibility.mockReturnValue('visible');
    act(() => { fireEvent(document, new Event('visibilitychange')); });
    await lockScreen();
  });
});
