import '../test/configureTesting';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IDS } from '../../contract/fixtures/sampleCase';
import type { CareVaultServices } from '../../contract/services';
import { App } from '../app/App';
import { routes } from '../app/routes';
import { checkPassphrase, DEFAULT_OPTIONS, LOCK_KEY, LOCK_STATE_KEY, makeLock, PBKDF2_ITERATIONS, readLock, writeLock, type LockOptions } from '../lib/appLock';
import { createMockServicesV2 } from '../mock/v2/createMockServicesV2';

const make = () => createMockServicesV2({ delayMs: 0, fail: () => null });
const PASS = 'blue river stone';

function renderAt(path: string, services: CareVaultServices) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App services={services} router={router} lockIterations={1000} />);
  return router;
}
async function lockedWith(options: Partial<LockOptions> = {}) {
  writeLock(await makeLock(PASS, { ...DEFAULT_OPTIONS, ...options }, 1000));
}
const lockScreen = () => screen.findByRole('heading', { name: 'CareVault is locked' });
async function unlock(passphrase = PASS) {
  const lock = within(screen.getByRole('main', { name: 'CareVault is locked' }));
  await userEvent.type(lock.getByLabelText('Passphrase'), passphrase);
  await userEvent.click(lock.getByRole('button', { name: 'Unlock' }));
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.removeItem('cv.profileId');
  localStorage.removeItem(LOCK_KEY);
  localStorage.removeItem(LOCK_STATE_KEY);
});

describe('setting the lock', () => {
  it('a passphrase set in Settings locks the app with Lock now; the right passphrase opens it where it was', async () => {
    renderAt('/settings', make());
    const section = await screen.findByRole('region', { name: 'App lock' });
    expect(within(section).getByText(/^Off\./)).toBeInTheDocument();
    expect(within(section).getByText(/does not encrypt the records/)).toBeInTheDocument();
    await userEvent.click(within(section).getByRole('button', { name: 'Set a passphrase' }));
    const form = within(section).getByRole('form', { name: 'Set a passphrase' });
    await userEvent.type(within(form).getByLabelText('Passphrase'), 'short');
    await userEvent.type(within(form).getByLabelText('The same passphrase again'), 'short');
    await userEvent.click(within(form).getByRole('button', { name: 'Turn the lock on' }));
    expect(within(form).getByRole('alert')).toHaveTextContent('Use at least 6 characters.');
    await userEvent.clear(within(form).getByLabelText('Passphrase'));
    await userEvent.clear(within(form).getByLabelText('The same passphrase again'));
    await userEvent.type(within(form).getByLabelText('Passphrase'), PASS);
    await userEvent.type(within(form).getByLabelText('The same passphrase again'), PASS);
    await userEvent.click(within(form).getByRole('radio', { name: '15 minutes' }));
    await userEvent.click(within(form).getByRole('button', { name: 'Turn the lock on' }));
    await within(section).findByText(/^On\. The app locks after 15 minutes without use, or after 1 minute in the background\./);
    expect(readLock()).toMatchObject({ idleMinutes: 15, hiddenMinutes: 1, showEmergency: true });
    expect(localStorage.getItem(LOCK_KEY)).not.toContain(PASS);

    await userEvent.click(within(section).getByRole('button', { name: 'Lock now' }));
    await lockScreen();
    expect(document.title).toBe('Locked · CareVault');
    expect(screen.queryByRole('heading', { name: 'Settings' })).toBeNull();

    await unlock('wrong one');
    expect(await screen.findByText('That passphrase is not right. Try again.')).toBeInTheDocument();
    await unlock();
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'CareVault is locked' })).toBeNull());
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeVisible();
    expect(document.title).toBe('Settings · CareVault');
  });

  it('no toast is shown over the lock screen; one still running is shown again once unlocked', async () => {
    renderAt('/settings', make());
    const section = await screen.findByRole('region', { name: 'App lock' });
    await userEvent.click(within(section).getByRole('button', { name: 'Set a passphrase' }));
    const form = within(section).getByRole('form', { name: 'Set a passphrase' });
    await userEvent.type(within(form).getByLabelText('Passphrase'), PASS);
    await userEvent.type(within(form).getByLabelText('The same passphrase again'), PASS);
    await userEvent.click(within(form).getByRole('button', { name: 'Turn the lock on' }));
    expect(await screen.findByText('The app lock is on.')).toBeVisible();

    await userEvent.click(within(section).getByRole('button', { name: 'Lock now' }));
    await lockScreen();
    expect(screen.queryByText('The app lock is on.')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();

    await unlock();
    expect(await screen.findByText('The app lock is on.')).toBeVisible();
  });

  it('turning it off needs the passphrase', async () => {
    await lockedWith();
    renderAt('/settings', make());
    await lockScreen();
    await unlock();
    const section = await screen.findByRole('region', { name: 'App lock' });
    await userEvent.click(within(section).getByRole('button', { name: 'Turn the lock off' }));
    const form = within(section).getByRole('form', { name: 'Turn the lock off' });
    await userEvent.type(within(form).getByLabelText('Current passphrase'), 'not it');
    await userEvent.click(within(form).getByRole('button', { name: 'Turn the lock off' }));
    expect(await within(form).findByRole('alert')).toHaveTextContent('That passphrase is not right.');
    expect(readLock()).not.toBeNull();
    await userEvent.clear(within(form).getByLabelText('Current passphrase'));
    await userEvent.type(within(form).getByLabelText('Current passphrase'), PASS);
    await userEvent.click(within(form).getByRole('button', { name: 'Turn the lock off' }));
    await within(section).findByText(/^Off\./);
    expect(readLock()).toBeNull();
  });
});

describe('the lock screen', () => {
  it('the app opens locked; nothing of the records shows, except the emergency card', async () => {
    await lockedWith();
    renderAt('/passport', make());
    await lockScreen();
    const card = await screen.findByRole('region', { name: 'Emergency information' });
    await within(card).findByText(/Sulfa/);
    expect(within(card).getByText('Anjali Iyer, +91 90000 00000')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Passport/ })).toBeNull();
    expect(screen.queryByRole('navigation')).toBeNull();
    await unlock();
    expect(await screen.findByRole('heading', { level: 1, name: /passport/i })).toBeInTheDocument();
  });

  it('a lock made with fewer rounds is made again at full strength when it is opened', async () => {
    writeLock(await makeLock(PASS, { ...DEFAULT_OPTIONS, idleMinutes: 15 }, 500));
    const before = readLock()!;
    renderAt('/', make());
    await lockScreen();
    await unlock();
    await waitFor(() => expect(readLock()!.iterations).toBe(1000));
    expect(readLock()).toMatchObject({ idleMinutes: 15 });
    expect(readLock()!.salt).not.toBe(before.salt);
    expect(await checkPassphrase(readLock()!, PASS)).toBe(true);
  });

  it('new locks use the OWASP iteration count', () => {
    expect(PBKDF2_ITERATIONS).toBe(600_000);
  });

  it('the emergency card can be left off the lock screen', async () => {
    await lockedWith({ showEmergency: false });
    renderAt('/', make());
    await lockScreen();
    expect(screen.queryByRole('region', { name: 'Emergency information' })).toBeNull();
  });

  it('after 5 wrong tries the next one waits', async () => {
    await lockedWith();
    renderAt('/', make());
    await lockScreen();
    for (let i = 0; i < 5; i += 1) await unlock(`wrong ${i}`);
    expect(await screen.findByText(/Too many wrong tries/)).toHaveTextContent(/^Too many wrong tries\. Try again in (30|29) seconds\.$/);
    expect(screen.getByRole('button', { name: 'Unlock' })).toBeDisabled();
    expect(document.getElementById('lock-passphrase')).toBeDisabled();
  });

  it('a shared passport link is never behind the lock', async () => {
    await lockedWith();
    const s = make();
    const snap = await s.passport.snapshot(IDS.ramesh, 'share');
    const link = await s.sharing.create(snap.id, 1, []);
    const u = new URL(link.url);
    renderAt(`${u.pathname}${u.hash}`, s);
    expect((await screen.findAllByText(/Ramesh Iyer/)).length).toBeGreaterThan(0);
    expect(screen.queryByRole('heading', { name: 'CareVault is locked' })).toBeNull();
  });
});

describe('forgot the passphrase', () => {
  it('says plainly it is a reset, keeps every record, and Settings then says the lock was reset', async () => {
    await lockedWith();
    const s = make();
    const before = (await s.documents.list(IDS.ramesh)).length;
    renderAt('/settings', s);
    await lockScreen();
    await userEvent.click(screen.getByRole('button', { name: 'Forgot the passphrase?' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reset the app lock?' });
    expect(dialog).toHaveTextContent('This is a reset of the app lock.');
    expect(dialog).toHaveTextContent('Your records are not deleted or changed.');
    // Going back changes nothing.
    await userEvent.click(within(dialog).getByRole('button', { name: 'Go back' }));
    expect(readLock()).not.toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Forgot the passphrase?' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Reset the app lock?' })).getByRole('button', { name: 'Reset the lock' }));

    expect(await screen.findByText(/The app lock was reset\. Your records are unchanged\./)).toBeInTheDocument();
    const section = await screen.findByRole('region', { name: 'App lock' });
    expect(within(section).getByRole('note')).toHaveTextContent(/The app lock was reset on .* from the lock screen/);
    expect(readLock()).toBeNull();
    expect(await s.documents.list(IDS.ramesh)).toHaveLength(before);
  });
});

describe('locking by itself', () => {
  it('after the idle minutes without use', async () => {
    await lockedWith({ idleMinutes: 1 });
    renderAt('/', make());
    await lockScreen();
    await unlock();
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'CareVault is locked' })).toBeNull());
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
  });

  it('after a while in the background', async () => {
    await lockedWith({ hiddenMinutes: 0.5 });
    renderAt('/', make());
    await lockScreen();
    await unlock();
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'CareVault is locked' })).toBeNull());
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
