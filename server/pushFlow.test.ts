// Push reminders end to end: the real on-device services with the two sample people, the app's push
// client (src/ui/lib/push.ts), the real server routes and a stand-in browser push manager. What the
// server keeps is scanned for any name, medicine or record; logging a dose cancels its reminder; and
// turning reminders off or erasing deletes the server's copy, offline too.
import 'fake-indexeddb/auto';
import { createECDH } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CareVaultServices } from '../src/contract/services.ts';
import { createRealServicesV2 } from '../src/core/v2/createRealServicesV2.ts';
import { CareVaultDbV2 } from '../src/core/v2/db/schema.ts';
import { DEFAULT_TIMES, loadReminders, saveReminders } from '../src/ui/lib/doseReminders.ts';
import { claimReminder, forgetPush, PUSH_FORGET_KEY, pushPaused, pushPlan, retryForgetPush, syncPush, turnOnPush } from '../src/ui/lib/push.ts';
import { deviceToday } from '../src/ui/lib/today.ts';
import { createApp } from './index.ts';
import { createLocalPushStore, runReminders, zonedInstant, type PushSlot } from './push.ts';
import { generateVapidKeys } from './pushSend.ts';

const keys = generateVapidKeys();
const ua = createECDH('prime256v1');
ua.generateKeys();

let counter = 0;
let store: ReturnType<typeof createLocalPushStore>;
let services: CareVaultServices;
let online = true;
let subscribed: { endpoint: string } | null = null;
const permission = vi.fn(async () => 'granted' as NotificationPermission);

function fakeSubscription() {
  return {
    endpoint: 'https://fcm.googleapis.com/fcm/send/test-device',
    options: { applicationServerKey: Uint8Array.from(Buffer.from(keys.publicKey, 'base64url')).buffer },
    toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/test-device', keys: { p256dh: ua.getPublicKey().toString('base64url'), auth: Buffer.from('0123456789abcdef').toString('base64url') } }),
    unsubscribe: async () => fakeSubscriptionCalls.unsubscribe(),
  };
}
const fakeSubscriptionCalls = {
  unsubscribe() {
    subscribed = null;
    return true;
  },
};

beforeEach(async () => {
  counter += 1;
  online = true;
  subscribed = null;
  store = createLocalPushStore();
  // The sender on Modal ran just now.
  await store.markRun(new Date().toISOString());
  const app = createApp({ extractor: null, shareStore: null, pushStore: store, pushPublicKey: keys.publicKey, rateLimit: 1000, staticRoot: null });
  const fetchVia = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!online) throw new TypeError('Failed to fetch');
    return app.request(String(input), init);
  }) as typeof fetch;
  vi.stubGlobal('fetch', fetchVia);
  services = createRealServicesV2({ db: new CareVaultDbV2(`push-flow-${counter}`), fetch: fetchVia, origin: () => 'https://carevault.example' });
  await services.profiles.loadSampleProfile();

  const notification = Object.assign(function Notification() {}, { permission: 'default' as NotificationPermission, requestPermission: permission });
  permission.mockImplementation(async () => {
    notification.permission = 'granted';
    return 'granted';
  });
  vi.stubGlobal('Notification', notification);
  vi.stubGlobal('PushManager', function PushManager() {});
  const registration = {
    pushManager: {
      getSubscription: async () => (subscribed ? fakeSubscription() : null),
      subscribe: async () => {
        subscribed = fakeSubscription();
        return fakeSubscription();
      },
    },
  };
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true, value: { ready: Promise.resolve(registration), getRegistration: async () => registration },
  });
  saveReminders({ on: false, times: DEFAULT_TIMES });
});

afterEach(() => {
  delete (navigator as { serviceWorker?: unknown }).serviceWorker;
  vi.unstubAllGlobals();
  localStorage.clear();
});

/** Every name, medicine, ingredient, allergy, condition and id of the two sample people. */
async function privateWords(): Promise<string[]> {
  const words = new Set(['Ramesh', 'Amlodipine', 'Sulfa', 'Lakshmi', 'Metformin']);
  for (const p of await services.profiles.list()) {
    words.add(p.id);
    for (const part of p.name.split(/\s+/)) if (part.length > 2) words.add(part);
    for (const m of await services.routine.list(p.id)) {
      words.add(m.id);
      words.add(m.productName.split(' ')[0]);
      for (const i of m.ingredients) words.add(i.name);
    }
  }
  return [...words].filter((w) => w.length > 2);
}

const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
const sendsAt = async (slot: PushSlot, day = deviceToday()) => {
  const device = store.data().devices[0];
  const at = zonedInstant(day, device.reminders.find((r) => r.slot === slot)!.time, tz) + 60_000;
  const sent: string[] = [];
  await runReminders({ store, send: async (d) => { sent.push(d.deviceHash); return 'sent'; }, now: new Date(at) });
  return sent.length;
};

describe('push reminders, app and server together', () => {
  it('asks for permission only when turned on, and the server keeps no name, medicine, allergy or id', async () => {
    expect(permission).not.toHaveBeenCalled();
    expect(await turnOnPush(services)).toBe('on');
    expect(permission).toHaveBeenCalledTimes(1);
    expect(loadReminders()).toMatchObject({ on: true, push: true });

    const data = store.data();
    expect(data.devices).toHaveLength(1);
    const plan = await pushPlan(services, DEFAULT_TIMES);
    expect(data.devices[0]).toMatchObject({ timeZone: tz, reminders: plan.reminders, endpoint: 'https://fcm.googleapis.com/fcm/send/test-device' });
    expect(plan.reminders.length).toBeGreaterThan(0);
    const raw = JSON.stringify(data);
    for (const word of await privateWords()) expect(raw.toLowerCase()).not.toContain(word.toLowerCase());
    // Only meal-time names, clock times, weekdays, a zone, a hash and the subscription.
    const reminderWords = new Set(data.devices[0].reminders.flatMap((r) => [r.slot, r.time, ...r.days]));
    for (const w of reminderWords) expect(w).toMatch(/^([a-z_]+|\d\d:\d\d)$/);
  });

  it('logging every dose of a time cancels its reminder; taking one back brings it back', async () => {
    await turnOnPush(services);
    const today = deviceToday();
    const plan = await pushPlan(services, DEFAULT_TIMES);
    const slot = plan.reminders.find((r) => !plan.logged.includes(r.slot) && r.days.length === 7)!.slot;
    // Every medicine due then, for both people, logged as taken.
    const logged: string[] = [];
    for (const p of await services.profiles.list()) {
      for (const m of await services.routine.list(p.id)) {
        if (m.status !== 'taking' || !m.schedule?.slots.includes(slot)) continue;
        logged.push((await services.doses.log(m.id, { day: today, slot, status: 'taken' })).id);
      }
    }
    expect(logged.length).toBeGreaterThan(0);
    expect(await syncPush(services)).toBe(true);
    expect(store.data().marks).toContainEqual(expect.objectContaining({ day: today, slot, kind: 'logged' }));
    expect(await sendsAt(slot)).toBe(0);

    await services.doses.remove(logged[0]);
    expect(await syncPush(services)).toBe(true);
    expect(await sendsAt(slot)).toBe(1);
    // And once only, however often the sender runs.
    expect(await sendsAt(slot)).toBe(0);
  });

  it('when the sender stops, the app reminds by itself, claiming each time: the sender, back, does not send it again', async () => {
    await turnOnPush(services);
    expect(pushPaused()).toBe(false);
    const slot = store.data().devices[0].reminders[0].slot;
    // Ten minutes and more without a run.
    await store.markRun('2000-01-01T00:00:00.000Z');
    localStorage.removeItem('cv.pushSync');
    await syncPush(services);
    expect(pushPaused()).toBe(true);
    expect(await claimReminder(deviceToday(), slot)).toBe('claimed');
    expect(await sendsAt(slot)).toBe(0);
    expect(await claimReminder(deviceToday(), slot)).toBe('taken');
    // Back: the next sync says so, and the app stops reminding by itself.
    await store.markRun(new Date().toISOString());
    localStorage.removeItem('cv.pushSync');
    await syncPush(services);
    expect(pushPaused()).toBe(false);
  });

  it('a server whose sender is not running does not offer push: the app reminds while open', async () => {
    await store.markRun('2000-01-01T00:00:00.000Z');
    expect(await turnOnPush(services)).toBe('unavailable');
    expect(store.data().devices).toHaveLength(0);
  });

  it('turning reminders off deletes the server\'s copy and the browser\'s subscription', async () => {
    await turnOnPush(services);
    expect(store.data().devices).toHaveLength(1);
    await forgetPush();
    expect(store.data()).toMatchObject({ devices: [], marks: [] });
    expect(subscribed).toBeNull();
    expect(localStorage.getItem(PUSH_FORGET_KEY)).toBeNull();
    expect(loadReminders().push).toBe(false);
  });

  it('erasing while offline deletes the server\'s copy the next time the app opens', async () => {
    await turnOnPush(services);
    online = false;
    await services.device.eraseAll({ leaveLinks: true });
    await forgetPush();
    expect(store.data().devices).toHaveLength(1);
    expect(localStorage.getItem(PUSH_FORGET_KEY)).not.toBeNull();
    online = true;
    await retryForgetPush();
    expect(store.data()).toMatchObject({ devices: [], marks: [] });
    expect(localStorage.getItem(PUSH_FORGET_KEY)).toBeNull();
  });

  it('a subscription that ended is made again, with a new one, at the next day\'s sync', async () => {
    await turnOnPush(services);
    await runReminders({ store, send: async () => 'gone', now: new Date(zonedInstant(deviceToday(), store.data().devices[0].reminders[0].time, tz) + 60_000) });
    expect(store.data().devices).toHaveLength(0);
    // A new day: the app tells the server which times are logged, and learns it was forgotten.
    const state = JSON.parse(localStorage.getItem('cv.pushSync')!) as { day: string };
    localStorage.setItem('cv.pushSync', JSON.stringify({ ...state, day: '2000-01-01' }));
    const ended = vi.spyOn(fakeSubscriptionCalls, 'unsubscribe');
    expect(await syncPush(services)).toBe(true);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(store.data().devices).toHaveLength(1);
  });
});
