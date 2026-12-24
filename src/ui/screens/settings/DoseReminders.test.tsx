import '../../test/configureTesting';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../app/App';
import { routes } from '../../app/routes';
import { createMockServicesV2 } from '../../mock/v2/createMockServicesV2';
import { PUSH_LIMITS } from '../../lib/push';

const KEY = `B${'A'.repeat(86)}`;
const requests: { method: string; url: string; body: unknown }[] = [];
let requestPermission: ReturnType<typeof vi.fn>;

function stubBrowser({ ios = false, push = true }: { ios?: boolean; push?: boolean } = {}) {
  requests.length = 0;
  const notification = Object.assign(function Notification() {}, { permission: 'default' as NotificationPermission, requestPermission: vi.fn() });
  requestPermission = notification.requestPermission.mockImplementation(async () => {
    notification.permission = 'granted';
    return 'granted';
  });
  if (ios) {
    vi.stubGlobal('Notification', undefined);
    Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Version/18.2 Mobile/15E148 Safari/604.1' });
  } else {
    vi.stubGlobal('Notification', notification);
  }
  vi.stubGlobal('PushManager', function PushManager() {});
  let sub: object | null = null;
  const fake = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/x',
    options: { applicationServerKey: null },
    toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys: { p256dh: KEY, auth: 'A'.repeat(22) } }),
    unsubscribe: async () => { sub = null; return true; },
  };
  const registration = { pushManager: { getSubscription: async () => sub, subscribe: async () => (sub = fake) } };
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { ready: Promise.resolve(registration), getRegistration: async () => registration } });
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    requests.push({ method: init?.method ?? 'GET', url, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (url === '/api/health') return Response.json({ ok: true, push });
    if (url === '/api/push/key') return push ? Response.json({ publicKey: KEY, sending: true }) : Response.json({ error: 'off' }, { status: 503 });
    if (url.startsWith('/api/push/')) return new Response(null, { status: 204 });
    return new Response(null, { status: 404 });
  }));
}

const section = async () => (await screen.findByRole('heading', { name: 'Dose reminders' })).closest('section')!;
function renderSettings() {
  render(<App services={createMockServicesV2({ delayMs: 0, fail: () => null })} router={createMemoryRouter(routes, { initialEntries: ['/settings'] })} />);
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  delete (navigator as { serviceWorker?: unknown }).serviceWorker;
  delete (navigator as { userAgent?: unknown }).userAgent;
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('Settings › Dose reminders by push', () => {
  it('says what the server keeps and that reminders can be late or fail; asks for permission only after the tap', async () => {
    stubBrowser();
    renderSettings();
    const s = await section();
    await waitFor(() => expect(s).toHaveTextContent('Reminders come even while CareVault is closed.'));
    expect(s).toHaveTextContent('A dose is due. Open CareVault to see which.');
    expect(s).toHaveTextContent("CareVault's server keeps this device's push address, its time zone and the reminder times");
    expect(s).toHaveTextContent(PUSH_LIMITS);
    expect(requestPermission).not.toHaveBeenCalled();

    await userEvent.click(within(s).getByRole('checkbox', { name: 'Remind me when a dose is due' }));
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(await within(s).findByText('Reminders come by push, also while CareVault is closed.')).toBeInTheDocument();
    const saved = requests.find((r) => r.method === 'PUT' && r.url === '/api/push/device')!;
    expect(Object.keys(saved.body as object).sort()).toEqual(['deviceId', 'reminders', 'subscription', 'timeZone']);
    const text = JSON.stringify(requests.map((r) => r.body));
    for (const word of ['Ramesh', 'Lakshmi', 'Amlodipine', 'Metformin', 'Sulfa', 'sample-']) expect(text).not.toContain(word);

    await userEvent.click(within(s).getByRole('checkbox', { name: 'Remind me when a dose is due' }));
    await waitFor(() => expect(requests.some((r) => r.method === 'DELETE' && r.url === '/api/push/device')).toBe(true));
    expect(JSON.parse(localStorage.getItem('cv.doseReminders')!)).toMatchObject({ on: false, push: false });
  });

  it('on an iPhone in Safari, shows how to add CareVault to the Home Screen first, and asks for nothing', async () => {
    stubBrowser({ ios: true });
    renderSettings();
    const s = await section();
    const steps = within(s).getByRole('note', { name: 'Reminders on iPhone and iPad' });
    expect(steps).toHaveTextContent('reminders come only once CareVault is on the Home Screen');
    expect(within(steps).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'In Safari, tap the Share button (the square with an arrow).',
      'Choose Add to Home Screen, then Add.',
      'Open CareVault from the Home Screen, and turn reminders on there, in Settings.',
    ]);
    expect(steps).toHaveTextContent('Save a backup here first');
    expect(within(s).queryByRole('checkbox')).toBeNull();
  });

  it('without push on the server, reminders come only while the app is open, and nothing is sent', async () => {
    stubBrowser({ push: false });
    renderSettings();
    const s = await section();
    await waitFor(() => expect(requests.some((r) => r.url === '/api/health')).toBe(true));
    expect(s).toHaveTextContent('Reminders come only while CareVault is open');
    await userEvent.click(within(s).getByRole('checkbox', { name: 'Remind me when a dose is due' }));
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(requests.filter((r) => r.url.startsWith('/api/push'))).toEqual([]);
  });
});
