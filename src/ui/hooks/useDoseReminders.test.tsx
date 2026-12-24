import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDS, SAMPLE_TODAY } from '../../contract/fixtures/sampleCase';
import { ServicesProvider } from '../app/providers/ServicesProvider';
import { DEFAULT_TIMES, saveLockedPlan, saveReminders } from '../lib/doseReminders';
import { PUSH_DEVICE_KEY, PUSH_PAUSED_KEY } from '../lib/push';
import { createMockServicesV2 } from '../mock/v2/createMockServicesV2';
import { useDoseReminders, useLockedReminders } from './useDoseReminders';

const services = createMockServicesV2({ delayMs: 0, fail: () => null });
const wrapper = ({ children }: { children: ReactNode }) => <ServicesProvider services={services}>{children}</ServicesProvider>;
let shown: ReturnType<typeof vi.fn>;

beforeEach(() => {
  // 08:40 on the sample's day: after breakfast (08:30) is due, and Metformin is not logged yet.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${SAMPLE_TODAY}T08:40:00`));
  vi.stubGlobal('Notification', Object.assign(function Notification() {}, { permission: 'granted' }));
  shown = vi.fn(async () => undefined);
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => ({ showNotification: shown }) } });
});
afterEach(() => {
  delete (navigator as { serviceWorker?: unknown }).serviceWorker;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('the app\'s own reminders', () => {
  it('remind while the app is open when push is off', async () => {
    saveReminders({ on: true, times: DEFAULT_TIMES });
    renderHook(() => useDoseReminders(IDS.ramesh, SAMPLE_TODAY), { wrapper });
    await waitFor(() => expect(shown).toHaveBeenCalledWith('A dose is due', expect.objectContaining({ body: 'After breakfast. Open CareVault to see which and log it.' })));
  });

  it('stay quiet when push is on, open or locked: the server sends that time, so it never comes twice', async () => {
    saveReminders({ on: true, times: DEFAULT_TIMES, push: true });
    saveLockedPlan(SAMPLE_TODAY, ['after_breakfast'], ['after_breakfast']);
    renderHook(() => { useDoseReminders(IDS.ramesh, SAMPLE_TODAY); useLockedReminders(); }, { wrapper });
    await new Promise((r) => setTimeout(r, 200));
    expect(shown).not.toHaveBeenCalled();
  });

  it('with push on but its sender stopped, remind by themselves, unless the server already sent or saw that time', async () => {
    saveReminders({ on: true, times: DEFAULT_TIMES, push: true });
    localStorage.setItem(PUSH_PAUSED_KEY, 'true');
    localStorage.setItem(PUSH_DEVICE_KEY, JSON.stringify({ id: 'A'.repeat(43) }));
    const claims: unknown[] = [];
    let claimed = false;
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      claims.push(JSON.parse(String(init.body)));
      return Response.json({ claimed });
    }));
    const first = renderHook(() => useDoseReminders(IDS.ramesh, SAMPLE_TODAY), { wrapper });
    await waitFor(() => expect(claims).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 50));
    expect(shown).not.toHaveBeenCalled();
    first.unmount();

    localStorage.removeItem('cv.doseRemindersFired');
    claimed = true;
    renderHook(() => useDoseReminders(IDS.ramesh, SAMPLE_TODAY), { wrapper });
    await waitFor(() => expect(shown).toHaveBeenCalledTimes(1));
    expect(claims[1]).toEqual({ deviceId: 'A'.repeat(43), day: SAMPLE_TODAY, slot: 'after_breakfast' });
  });
});
