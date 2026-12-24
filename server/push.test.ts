import { createDecipheriv, createECDH, createHmac, createPublicKey, verify } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from './index.ts';
import {
  allowedEndpoint, createLocalPushStore, createSupabasePushStore, dueReminders, hashDeviceId, pushRoutes, runReminders, zonedClock, zonedInstant,
  PUSH_SLOTS, PUSH_WEEKDAYS, type PushDevice, type PushReminder, type SupabaseFromLike,
} from './push.ts';
import { createPushSender, encryptPayload, generateVapidKeys, PUSH_TEXT, vapidAuthorization, validPublicKey, validVapidKeys } from './pushSend.ts';
import { MEAL_SLOTS, WEEKDAYS } from '../src/contract/schedule.ts';

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url');
const unb64 = (text: string) => Buffer.from(text, 'base64url');
const hmac = (key: Uint8Array, data: Uint8Array) => createHmac('sha256', key).update(data).digest();

/** A browser's side: its keys, and decryption of what it receives (RFC 8291). */
function browser() {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = Buffer.from('0123456789abcdef');
  return {
    p256dh: b64(ecdh.getPublicKey()),
    auth: b64(auth),
    decrypt(body: Buffer): string {
      const salt = body.subarray(0, 16);
      const idLength = body[20];
      const asPublic = body.subarray(21, 21 + idLength);
      const secret = ecdh.computeSecret(asPublic);
      const prkKey = hmac(auth, secret);
      const ikm = hmac(prkKey, Buffer.concat([Buffer.from('WebPush: info\0'), ecdh.getPublicKey(), asPublic, Buffer.from([1])]));
      const prk = hmac(salt, ikm);
      const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01', 'binary')).subarray(0, 16);
      const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01', 'binary')).subarray(0, 12);
      const record = body.subarray(21 + idLength);
      const decipher = createDecipheriv('aes-128-gcm', cek, nonce);
      decipher.setAuthTag(record.subarray(record.length - 16));
      const plain = Buffer.concat([decipher.update(record.subarray(0, record.length - 16)), decipher.final()]);
      expect(plain[plain.length - 1]).toBe(2);
      return plain.subarray(0, plain.length - 1).toString('utf8');
    },
  };
}

describe('Web Push encryption and signing', () => {
  it('matches the example in RFC 8291 section 5', () => {
    const body = encryptPayload(
      unb64('V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24'),
      // The RFC's published example keys, not secrets. gitleaks:allow
      { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' }, // gitleaks:allow
      { serverPrivateKey: unb64('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'), salt: unb64('DGv6ra1nlYgDCS1FRnbzlw') },
    );
    const header = 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';
    const ciphertext = '8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ';
    expect(b64(body)).toBe(b64(Buffer.concat([unb64(header), unb64(ciphertext)])));
  });

  it('signs a VAPID token for the push service the browser uses, valid 12 hours', () => {
    const keys = { ...generateVapidKeys(), subject: 'mailto:reminders@example.org' };
    expect(validVapidKeys(keys.publicKey, keys.privateKey)).toBe(true);
    expect(validPublicKey(keys.publicKey)).toBe(true);
    expect(validVapidKeys(keys.publicKey, generateVapidKeys().privateKey)).toBe(false);
    const now = new Date('2026-12-25T10:00:00Z');
    const header = vapidAuthorization('https://fcm.googleapis.com/fcm/send/abc', keys, now);
    const [, token, k] = /^vapid t=([^,]+), k=(.+)$/.exec(header)!;
    expect(k).toBe(keys.publicKey);
    const [head, claims, signature] = token.split('.');
    expect(JSON.parse(unb64(claims).toString())).toEqual({ aud: 'https://fcm.googleapis.com', exp: now.getTime() / 1000 + 12 * 3600, sub: keys.subject });
    const pub = unb64(keys.publicKey);
    const key = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33)) }, format: 'jwk' });
    expect(verify('sha256', Buffer.from(`${head}.${claims}`), { key, dsaEncoding: 'ieee-p1363' }, unb64(signature))).toBe(true);
  });

  it('sends the fixed words only, encrypted for that browser, and reads what the push service answers', async () => {
    const ua = browser();
    const keys = { ...generateVapidKeys(), subject: 'mailto:reminders@example.org' };
    const answers = [201, 410, 404, 429, 500];
    const fetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect(init?.headers).toMatchObject({ 'content-encoding': 'aes128gcm', ttl: '1800', urgency: 'high' });
      expect(ua.decrypt(Buffer.from(init!.body as Uint8Array))).toBe(JSON.stringify(PUSH_TEXT));
      return new Response(null, { status: answers.shift() });
    });
    const send = createPushSender(keys, { fetch: fetch as typeof globalThis.fetch });
    const target = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p256dh: ua.p256dh, auth: ua.auth };
    expect([await send(target), await send(target), await send(target), await send(target), await send(target)]).toEqual(['sent', 'gone', 'gone', 'failed', 'failed']);
    const offline = createPushSender(keys, { fetch: (async () => { throw new TypeError('offline'); }) as typeof globalThis.fetch });
    expect(await offline(target)).toBe('failed');
    expect(PUSH_TEXT.body).toBe('A dose is due. Open CareVault to see which.');
  });
});

describe('time zones', () => {
  it('keeps the same names as the app for meal times and weekdays', () => {
    expect([...PUSH_SLOTS]).toEqual([...MEAL_SLOTS]);
    expect([...PUSH_WEEKDAYS]).toEqual([...WEEKDAYS]);
  });

  it('finds the moment a clock time comes in a zone', () => {
    expect(new Date(zonedInstant('2026-12-25', '08:30', 'Asia/Kolkata')).toISOString()).toBe('2026-12-25T03:00:00.000Z');
    expect(new Date(zonedInstant('2026-12-25', '08:30', 'Asia/Kathmandu')).toISOString()).toBe('2026-12-25T02:45:00.000Z');
    expect(new Date(zonedInstant('2026-07-01', '20:30', 'America/New_York')).toISOString()).toBe('2026-07-02T00:30:00.000Z');
    expect(new Date(zonedInstant('2026-12-25', '07:30', 'UTC')).toISOString()).toBe('2026-12-25T07:30:00.000Z');
  });

  it('when the clocks go forward, a time in the gap comes just after it; when they go back, the first time counts', () => {
    // New York, 8 March 2026: 02:00 becomes 03:00. 02:30 does not happen; the reminder comes at 03:30.
    expect(new Date(zonedInstant('2026-03-08', '02:30', 'America/New_York')).toISOString()).toBe('2026-03-08T07:30:00.000Z');
    // 1 November 2026: 01:30 happens twice; the first is in daylight time.
    expect(new Date(zonedInstant('2026-11-01', '01:30', 'America/New_York')).toISOString()).toBe('2026-11-01T05:30:00.000Z');
    // London, 29 March 2026.
    expect(new Date(zonedInstant('2026-03-29', '01:15', 'Europe/London')).toISOString()).toBe('2026-03-29T01:15:00.000Z');
  });

  it('the same moment is a different day and weekday on either side of the date line', () => {
    const now = new Date('2026-12-25T11:00:00Z');
    expect(zonedClock(now, 'Pacific/Kiritimati')).toEqual({ day: '2026-12-26', weekday: 'sat', minutes: 60 });
    expect(zonedClock(now, 'Pacific/Pago_Pago')).toEqual({ day: '2026-12-25', weekday: 'fri', minutes: 0 });
  });

  const device = (timeZone: string, reminders: PushReminder[]) => ({ timeZone, reminders });
  const every = [...PUSH_WEEKDAYS];

  it('a reminder is due from its time for 30 minutes, in the device\'s zone, on its weekdays only', () => {
    const d = device('Asia/Kolkata', [{ slot: 'after_breakfast', time: '08:30', days: every }, { slot: 'bedtime', time: '22:00', days: ['mon'] }]);
    expect(dueReminders(d, new Date('2026-12-25T02:59:00Z'))).toEqual([]);
    expect(dueReminders(d, new Date('2026-12-25T03:00:00Z'))).toEqual([{ day: '2026-12-25', slot: 'after_breakfast' }]);
    expect(dueReminders(d, new Date('2026-12-25T03:29:59Z'))).toEqual([{ day: '2026-12-25', slot: 'after_breakfast' }]);
    expect(dueReminders(d, new Date('2026-12-25T03:30:00Z'))).toEqual([]);
    // 22:00 on Friday 25 December in Kolkata: bedtime is only on Mondays.
    expect(dueReminders(d, new Date('2026-12-25T16:31:00Z'))).toEqual([]);
    expect(dueReminders(d, new Date('2026-12-28T16:31:00Z'))).toEqual([{ day: '2026-12-28', slot: 'bedtime' }]);
  });

  it('a time just before midnight is still due just after it, for the day it belonged to', () => {
    const d = device('Europe/Berlin', [{ slot: 'bedtime', time: '23:50', days: ['fri'] }]);
    // 00:05 on Saturday in Berlin.
    expect(dueReminders(d, new Date('2026-12-25T23:05:00Z'))).toEqual([{ day: '2026-12-25', slot: 'bedtime' }]);
  });

  it('the same reminder times come at each device\'s own clock', () => {
    const r: PushReminder[] = [{ slot: 'after_breakfast', time: '08:30', days: every }];
    const at = new Date('2026-12-25T13:30:00Z');
    expect(dueReminders(device('America/New_York', r), at)).toEqual([{ day: '2026-12-25', slot: 'after_breakfast' }]);
    expect(dueReminders(device('Asia/Kolkata', r), at)).toEqual([]);
  });
});

const endpoint = 'https://fcm.googleapis.com/fcm/send/device-a';
const ua = browser();
const ID_A = 'A'.repeat(43);
const ID_B = 'B'.repeat(43);
const reminders: PushReminder[] = [
  { slot: 'after_breakfast', time: '08:30', days: [...PUSH_WEEKDAYS] },
  { slot: 'after_dinner', time: '20:30', days: [...PUSH_WEEKDAYS] },
];
const deviceOf = (id: string, over: Partial<PushDevice> = {}): PushDevice => ({
  deviceHash: hashDeviceId(id), endpoint, p256dh: ua.p256dh, auth: ua.auth, timeZone: 'Asia/Kolkata', reminders, updatedAt: '2026-12-25T00:00:00.000Z', ...over,
});
// 08:35 in Kolkata on 25 December.
const AT = new Date('2026-12-25T03:05:00Z');

describe('the sender', () => {
  it('sends a due reminder once: a second run, or two runs at the same moment, send nothing more', async () => {
    const store = createLocalPushStore();
    await store.save(deviceOf(ID_A));
    const send = vi.fn(async () => 'sent' as const);
    expect(await runReminders({ store, send, now: AT })).toMatchObject({ sent: 1 });
    expect(await runReminders({ store, send, now: new Date(AT.getTime() + 60_000) })).toMatchObject({ sent: 0 });
    expect(send).toHaveBeenCalledTimes(1);

    const again = createLocalPushStore();
    await again.save(deviceOf(ID_A));
    const twice = vi.fn(async () => 'sent' as const);
    await Promise.all([runReminders({ store: again, send: twice, now: AT }), runReminders({ store: again, send: twice, now: AT })]);
    expect(twice).toHaveBeenCalledTimes(1);
  });

  it('a failed send is not tried again: missed, never doubled', async () => {
    const store = createLocalPushStore();
    await store.save(deviceOf(ID_A));
    const send = vi.fn(async () => 'failed' as const);
    expect(await runReminders({ store, send, now: AT })).toMatchObject({ failed: 1 });
    await runReminders({ store, send, now: new Date(AT.getTime() + 60_000) });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('a time already logged sends nothing, and taking the log back brings the reminder back', async () => {
    const store = createLocalPushStore();
    await store.save(deviceOf(ID_A));
    const send = vi.fn(async () => 'sent' as const);
    await store.setLogged(hashDeviceId(ID_A), '2026-12-25', ['after_breakfast']);
    expect(await runReminders({ store, send, now: AT })).toMatchObject({ sent: 0 });
    // The other device's reminder is not touched by this one's log.
    await store.save(deviceOf(ID_B));
    expect(await runReminders({ store, send, now: AT })).toMatchObject({ sent: 1 });
    await store.setLogged(hashDeviceId(ID_A), '2026-12-25', []);
    expect(await runReminders({ store, send, now: AT })).toMatchObject({ sent: 1 });
    // Logged after it was sent: still sent once, nothing more.
    await store.setLogged(hashDeviceId(ID_A), '2026-12-25', ['after_breakfast']);
    expect(await runReminders({ store, send, now: AT })).toMatchObject({ sent: 0 });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('a subscription that has ended deletes the device and its days', async () => {
    const store = createLocalPushStore();
    await store.save(deviceOf(ID_A));
    await store.setLogged(hashDeviceId(ID_A), '2026-12-25', ['after_dinner']);
    expect(await runReminders({ store, send: async () => 'gone', now: AT })).toMatchObject({ gone: 1 });
    expect(store.data()).toMatchObject({ devices: [], marks: [] });
  });

  it('deletes old days and devices the app has not updated for 60 days', async () => {
    const store = createLocalPushStore();
    await store.save(deviceOf(ID_A, { updatedAt: '2026-10-01T00:00:00.000Z' }));
    await store.save(deviceOf(ID_B));
    await store.setLogged(hashDeviceId(ID_B), '2026-12-20', ['after_breakfast']);
    await runReminders({ store, send: async () => 'sent', now: new Date('2026-12-25T00:00:00Z') });
    expect(store.data()).toEqual({ devices: [deviceOf(ID_B)], marks: [], lastRun: '2026-12-25T00:00:00.000Z' });
  });

  it('claims in Supabase with insert-on-conflict-do-nothing, and a row back means this run sends', async () => {
    const calls: unknown[] = [];
    const answers = [[{ slot: 'after_breakfast' }], []];
    const client = {
      from: (table: string) => ({
        upsert: (row: unknown, opts: unknown) => {
          calls.push({ table, row, opts });
          return { select: async () => ({ data: answers.shift(), error: null }) };
        },
      }),
    } as unknown as SupabaseFromLike;
    const store = createSupabasePushStore(client);
    expect(await store.claim('h', '2026-12-25', 'after_breakfast')).toBe(true);
    expect(await store.claim('h', '2026-12-25', 'after_breakfast')).toBe(false);
    expect(calls[0]).toEqual({
      table: 'push_marks',
      row: { device_hash: 'h', day: '2026-12-25', slot: 'after_breakfast', kind: 'sent' },
      opts: { onConflict: 'device_hash,day,slot', ignoreDuplicates: true },
    });
  });
});

describe('the push routes', () => {
  const NOW = new Date('2026-12-25T03:00:00Z');
  const setup = (over: Parameters<typeof pushRoutes>[0] | object = {}) => {
    const store = createLocalPushStore();
    const app = pushRoutes({ store, publicKey: generateVapidKeys().publicKey, now: () => NOW, ...over });
    const call = (method: string, path: string, body?: unknown, type = 'application/json') => app.request(path, {
      method, headers: { 'content-type': type }, body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { store, app, call };
  };
  const device = (over: Record<string, unknown> = {}) => ({
    deviceId: ID_A, subscription: { endpoint, keys: { p256dh: ua.p256dh, auth: ua.auth } }, timeZone: 'Asia/Kolkata', reminders, ...over,
  });

  it('keeps the subscription, the time zone and the times under a hash of the device id, and nothing else', async () => {
    const { store, call } = setup();
    expect((await call('PUT', '/device', device())).status).toBe(204);
    expect((await call('PUT', '/day', { deviceId: ID_A, day: '2026-12-25', logged: ['after_breakfast'] })).status).toBe(204);
    const data = store.data();
    expect(data.devices).toEqual([deviceOf(ID_A, { updatedAt: NOW.toISOString() })]);
    expect(Object.keys(data.devices[0]).sort()).toEqual(['auth', 'deviceHash', 'endpoint', 'p256dh', 'reminders', 'timeZone', 'updatedAt']);
    expect(data.marks).toEqual([{ deviceHash: hashDeviceId(ID_A), day: '2026-12-25', slot: 'after_breakfast', kind: 'logged' }]);
    expect(JSON.stringify(data)).not.toContain(ID_A);
  });

  it('turning reminders off deletes the device and its days', async () => {
    const { store, call } = setup();
    await call('PUT', '/device', device());
    await call('PUT', '/day', { deviceId: ID_A, day: '2026-12-25', logged: ['after_breakfast'] });
    expect((await call('DELETE', '/device', { deviceId: ID_A })).status).toBe(204);
    expect(store.data()).toMatchObject({ devices: [], marks: [] });
    expect((await call('PUT', '/day', { deviceId: ID_A, day: '2026-12-25', logged: [] })).status).toBe(404);
  });

  it('refuses anything more than it keeps, an unknown push service, a wrong zone, a far day, and non-JSON', async () => {
    const { call } = setup();
    for (const body of [
      device({ name: 'Ramesh' }),
      device({ reminders: [{ ...reminders[0], medicine: 'Amlodipine' }] }),
      device({ subscription: { endpoint: 'https://evil.example/push', keys: { p256dh: ua.p256dh, auth: ua.auth } } }),
      device({ subscription: { endpoint: 'http://fcm.googleapis.com/x', keys: { p256dh: ua.p256dh, auth: ua.auth } } }),
      device({ timeZone: 'Mars/Olympus' }),
      device({ reminders: [reminders[0], reminders[0]] }),
      device({ reminders: [{ slot: 'after_breakfast', time: '25:00', days: ['mon'] }] }),
      device({ deviceId: 'short' }),
    ]) expect((await call('PUT', '/device', body)).status).toBe(400);
    await call('PUT', '/device', device());
    expect((await call('PUT', '/day', { deviceId: ID_A, day: '2026-12-28', logged: [] })).status).toBe(400);
    expect((await call('PUT', '/day', { deviceId: ID_A, day: '2026-12-24', logged: [] })).status).toBe(204);
    expect((await call('PUT', '/device', device(), 'text/plain')).status).toBe(400);
  });

  it('limits new devices per caller, but not updates of a known one', async () => {
    const { call } = setup({ newDeviceBudget: async () => 3600 });
    expect((await call('PUT', '/device', device())).status).toBe(429);
    const open = setup();
    await open.call('PUT', '/device', device());
    const limited = pushRoutes({ store: open.store, publicKey: generateVapidKeys().publicKey, now: () => NOW, newDeviceBudget: async () => 3600 });
    const res = await limited.request('/device', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(device()) });
    expect(res.status).toBe(204);
  });

  it('is off, and says so, without a key or a store', async () => {
    expect((await setup({ publicKey: null }).call('GET', '/key')).status).toBe(503);
    expect((await setup({ store: null }).call('PUT', '/device', device())).status).toBe(503);
    expect(await (await setup({ publicKey: 'KEY' }).call('GET', '/key')).json()).toEqual({ publicKey: 'KEY', sending: false });
  });

  it('accepts the push services of Chrome, Firefox, Safari and Edge only', () => {
    for (const ok of ['https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/x', 'https://wns2-db5p.notify.windows.com/w/?token=x']) expect(allowedEndpoint(ok)).toBe(true);
    for (const bad of ['https://fcm.googleapis.com.evil.example/x', 'https://localhost/x', 'https://169.254.169.254/x', 'https://fcm.googleapis.com:8443/x', 'https://user@fcm.googleapis.com/x', 'not a url']) expect(allowedEndpoint(bad)).toBe(false);
  });

  it('the server offers push in its health answer only when it is set up and its sender ran in the last ten minutes', async () => {
    const health = async (app: ReturnType<typeof createApp>) => ((await (await app.request('/api/health')).json()) as { push: boolean }).push;
    expect(await health(createApp({ extractor: null, shareStore: null }))).toBe(false);
    const store = createLocalPushStore();
    let clock = new Date('2026-12-25T03:00:00Z');
    const on = createApp({ extractor: null, shareStore: null, pushStore: store, pushPublicKey: generateVapidKeys().publicKey, now: () => clock });
    expect(await health(on)).toBe(false);
    await runReminders({ store, send: async () => 'sent', now: clock });
    expect(await health(on)).toBe(true);
    expect(await (await on.request('/api/push/key')).json()).toMatchObject({ sending: true });
    clock = new Date(clock.getTime() + 11 * 60_000);
    expect(await health(on)).toBe(false);
    expect(await (await on.request('/api/push/key')).json()).toMatchObject({ sending: false });
    expect((await on.request('/api/push/key')).headers.get('cache-control')).toBe('no-store');
  });

  it('a claim by the app (its sender stopped) and the sender share one mark: the time is reminded once', async () => {
    const { store, call } = setup();
    await call('PUT', '/device', device());
    const claim = async (slot: string) => call('POST', '/claim', { deviceId: ID_A, day: '2026-12-25', slot });
    expect(await (await claim('after_breakfast')).json()).toEqual({ claimed: true });
    expect(await (await claim('after_breakfast')).json()).toEqual({ claimed: false });
    const send = vi.fn(async () => 'sent' as const);
    await runReminders({ store, send, now: AT });
    expect(send).not.toHaveBeenCalled();
    // The other way round: sent first, then the app's claim is refused.
    await runReminders({ store, send, now: new Date('2026-12-25T15:05:00Z') });
    expect(send).toHaveBeenCalledTimes(1);
    expect(await (await claim('after_dinner')).json()).toEqual({ claimed: false });
    expect((await call('POST', '/claim', { deviceId: ID_B, day: '2026-12-25', slot: 'after_dinner' })).status).toBe(404);
  });
});
