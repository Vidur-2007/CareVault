// Dose reminders by Web Push, for when CareVault is closed. The server keeps, per device, only:
//   a hash of a random device id (the device keeps the id itself),
//   the push subscription (the push service's address for this browser, and its two keys),
//   the time zone, and the reminder times: which meal times, at what clock time, on which weekdays,
//   and for each day, which of those times were sent or were already logged.
// Never a name, a medicine, a record or a profile. The sender (pushRun.ts, every minute on Modal)
// sends the same words to every device: "A dose is due. Open CareVault to see which."
//
//   GET    /api/push/key      the server's public VAPID key and whether the sender is running, or 503
//   PUT    /api/push/device   save this device: subscription, time zone, times
//   PUT    /api/push/day      the times already logged today (each cancels that time's reminder)
//   POST   /api/push/claim    the app reminds by itself (the sender has stopped): claims that time,
//                            so it is reminded once, by the app or the sender, never both
//   DELETE /api/push/device   forget this device and its days
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Hono, type Context } from 'hono';
import { z } from 'zod';

export const PUSH_SLOTS = ['before_breakfast', 'after_breakfast', 'before_lunch', 'after_lunch', 'before_dinner', 'after_dinner', 'bedtime'] as const;
export const PUSH_WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type PushSlot = (typeof PUSH_SLOTS)[number];
export type PushWeekday = (typeof PUSH_WEEKDAYS)[number];

/** A reminder sent later than this after its time is not sent: the same window as the app's own (LATE_MINUTES). */
export const PUSH_LATE_MINUTES = 30;
/** A device the app has not updated for this long is deleted (the app updates it each time it opens). */
export const PUSH_STALE_DAYS = 60;
/** Days are kept this long, then deleted. */
export const PUSH_KEEP_DAYS = 3;
/** The sender counts as running when its last run was this recent (it runs every minute). */
export const PUSH_SENDER_FRESH_MS = 10 * 60_000;

export interface PushReminder { slot: PushSlot; time: string; days: PushWeekday[] }

export interface PushDevice {
  /** sha256 of the device id, hex. */
  deviceHash: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  timeZone: string;
  reminders: PushReminder[];
  /** ISO time of the last update from the app. */
  updatedAt: string;
}

export type MarkKind = 'sent' | 'logged';
export interface PushMark { deviceHash: string; day: string; slot: PushSlot; kind: MarkKind }

export interface PushStore {
  kind: 'supabase' | 'local' | 'memory';
  /** Whether the device is known. */
  has(deviceHash: string): Promise<boolean>;
  save(device: PushDevice): Promise<void>;
  /** Deletes the device and all its days. */
  remove(deviceHash: string): Promise<void>;
  /** Marks these times of `day` logged, and takes the mark off every other logged time of that day. */
  setLogged(deviceHash: string, day: string, slots: readonly PushSlot[]): Promise<void>;
  devices(): Promise<PushDevice[]>;
  /**
   * Claims (device, day, time) for sending, in one step: true only for the first claim. A time
   * already logged, or already claimed by another run, answers false. This is what stops a second
   * run from sending again.
   */
  claim(deviceHash: string, day: string, slot: PushSlot): Promise<boolean>;
  /** Deletes days before `day`, and devices not updated since `staleBefore`. */
  prune(beforeDay: string, staleBefore: string): Promise<void>;
  /** When the sender last finished a run (ISO), so the app knows reminders are being sent. */
  lastRun(): Promise<string | null>;
  markRun(at: string): Promise<void>;
}

export const hashDeviceId = (id: string) => createHash('sha256').update(id).digest('hex');

// ---------------------------------------------------------------------------------------------
// Stores

interface StoreData { devices: PushDevice[]; marks: PushMark[]; lastRun?: string | null }

/** In memory, or in one local file when `path` is given (SHARE_STORE=local, for your own machine). */
export function createLocalPushStore(path: string | null = null): PushStore & { data(): StoreData } {
  let memory: StoreData = { devices: [], marks: [] };
  const load = (): StoreData => {
    if (!path) return memory;
    try {
      const raw = JSON.parse(readFileSync(path, 'utf8')) as Partial<StoreData>;
      return { devices: Array.isArray(raw.devices) ? raw.devices : [], marks: Array.isArray(raw.marks) ? raw.marks : [], lastRun: typeof raw.lastRun === 'string' ? raw.lastRun : null };
    } catch {
      return { devices: [], marks: [] };
    }
  };
  const save = (data: StoreData) => {
    if (!path) {
      memory = data;
      return;
    }
    mkdirSync(dirname(path), { recursive: true });
    const temp = `${path}.tmp`;
    writeFileSync(temp, JSON.stringify(data, null, 2), { mode: 0o600 });
    renameSync(temp, path);
  };
  // One process; each change reads and writes the whole data with no await in between.
  const change = (fn: (data: StoreData) => StoreData) => save(fn(load()));
  return {
    kind: path ? 'local' : 'memory',
    data: () => structuredClone(load()),
    async has(hash) {
      return load().devices.some((d) => d.deviceHash === hash);
    },
    async save(device) {
      change((d) => ({ ...d, devices: [...d.devices.filter((x) => x.deviceHash !== device.deviceHash), device] }));
    },
    async remove(hash) {
      change((d) => ({ ...d, devices: d.devices.filter((x) => x.deviceHash !== hash), marks: d.marks.filter((m) => m.deviceHash !== hash) }));
    },
    async setLogged(hash, day, slots) {
      change((d) => {
        const kept = d.marks.filter((m) => !(m.deviceHash === hash && m.day === day && m.kind === 'logged' && !slots.includes(m.slot)));
        const added = slots
          .filter((slot) => !kept.some((m) => m.deviceHash === hash && m.day === day && m.slot === slot))
          .map((slot) => ({ deviceHash: hash, day, slot, kind: 'logged' as const }));
        return { ...d, marks: [...kept, ...added] };
      });
    },
    async devices() {
      return load().devices;
    },
    async claim(hash, day, slot) {
      const data = load();
      if (!data.devices.some((x) => x.deviceHash === hash)) return false;
      if (data.marks.some((m) => m.deviceHash === hash && m.day === day && m.slot === slot)) return false;
      save({ ...data, marks: [...data.marks, { deviceHash: hash, day, slot, kind: 'sent' }] });
      return true;
    },
    async prune(beforeDay, staleBefore) {
      change((d) => {
        const devices = d.devices.filter((x) => x.updatedAt >= staleBefore);
        return { ...d, devices, marks: d.marks.filter((m) => m.day >= beforeDay && devices.some((x) => x.deviceHash === m.deviceHash)) };
      });
    },
    async lastRun() {
      return load().lastRun ?? null;
    },
    async markRun(at) {
      change((d) => ({ ...d, lastRun: at }));
    },
  };
}

export type SupabaseFromLike = Pick<SupabaseClient, 'from'>;

interface DeviceRow { device_hash: string; endpoint: string; p256dh: string; auth: string; time_zone: string; reminders: PushReminder[]; updated_at: string }

/** The push_devices and push_marks tables (server/schema.sql). */
export function createSupabasePushStore(client: SupabaseFromLike): PushStore {
  const fail = (what: string) => {
    throw new Error(`Push reminders: ${what} failed.`);
  };
  return {
    kind: 'supabase',
    async has(hash) {
      const { data, error } = await client.from('push_devices').select('device_hash').eq('device_hash', hash).maybeSingle();
      if (error) fail('reading the device');
      return Boolean(data);
    },
    async save(d) {
      const row: DeviceRow = {
        device_hash: d.deviceHash, endpoint: d.endpoint, p256dh: d.p256dh, auth: d.auth,
        time_zone: d.timeZone, reminders: d.reminders, updated_at: d.updatedAt,
      };
      const { error } = await client.from('push_devices').upsert(row, { onConflict: 'device_hash' });
      if (error) fail('saving the device');
    },
    async remove(hash) {
      // The device's days go with it (on delete cascade); deleted here too for a table made without it.
      const marks = await client.from('push_marks').delete().eq('device_hash', hash);
      if (marks.error) fail('deleting the days');
      const { error } = await client.from('push_devices').delete().eq('device_hash', hash);
      if (error) fail('deleting the device');
    },
    async setLogged(hash, day, slots) {
      let undo = client.from('push_marks').delete().eq('device_hash', hash).eq('day', day).eq('kind', 'logged');
      if (slots.length) undo = undo.not('slot', 'in', `(${slots.join(',')})`);
      const removed = await undo;
      if (removed.error) fail('updating the day');
      if (!slots.length) return;
      const rows = slots.map((slot) => ({ device_hash: hash, day, slot, kind: 'logged' }));
      // A time already sent stays sent.
      const { error } = await client.from('push_marks').upsert(rows, { onConflict: 'device_hash,day,slot', ignoreDuplicates: true });
      if (error) fail('updating the day');
    },
    async devices() {
      const all: PushDevice[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await client.from('push_devices')
          .select('device_hash, endpoint, p256dh, auth, time_zone, reminders, updated_at')
          .order('device_hash').range(from, from + 999);
        if (error) fail('listing the devices');
        const rows = (data ?? []) as DeviceRow[];
        for (const r of rows) {
          all.push({ deviceHash: r.device_hash, endpoint: r.endpoint, p256dh: r.p256dh, auth: r.auth, timeZone: r.time_zone, reminders: r.reminders, updatedAt: r.updated_at });
        }
        if (rows.length < 1000) return all;
      }
    },
    async claim(hash, day, slot) {
      // insert ... on conflict do nothing returning: a row comes back only for the first claim.
      const { data, error } = await client.from('push_marks')
        .upsert({ device_hash: hash, day, slot, kind: 'sent' }, { onConflict: 'device_hash,day,slot', ignoreDuplicates: true })
        .select('slot');
      if (error) fail('claiming a reminder');
      return ((data as unknown[] | null) ?? []).length === 1;
    },
    async prune(beforeDay, staleBefore) {
      const marks = await client.from('push_marks').delete().lt('day', beforeDay);
      if (marks.error) fail('deleting old days');
      const { error } = await client.from('push_devices').delete().lt('updated_at', staleBefore);
      if (error) fail('deleting old devices');
    },
    async lastRun() {
      const { data, error } = await client.from('push_sender').select('last_run_at').eq('id', 1).maybeSingle();
      if (error) fail('reading the sender\'s last run');
      return (data as { last_run_at?: string } | null)?.last_run_at ?? null;
    },
    async markRun(at) {
      const { error } = await client.from('push_sender').upsert({ id: 1, last_run_at: at }, { onConflict: 'id' });
      if (error) fail('noting the run');
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Time zones

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: string) {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

export function validTimeZone(timeZone: string): boolean {
  if (!timeZone || timeZone.length > 64) return false;
  try {
    formatter(timeZone);
    return true;
  } catch {
    return false;
  }
}

/** The wall clock in `timeZone` at `instant`: the date, the weekday and minutes since midnight. */
export function zonedClock(instant: Date, timeZone: string): { day: string; weekday: PushWeekday; minutes: number } {
  const parts = Object.fromEntries(formatter(timeZone).formatToParts(instant).map((p) => [p.type, p.value]));
  return {
    day: `${parts.year}-${parts.month}-${parts.day}`,
    weekday: parts.weekday.toLowerCase().slice(0, 3) as PushWeekday,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

/** The offset of `timeZone` from UTC at `instant`, in minutes. */
function offsetAt(instant: number, timeZone: string): number {
  const c = zonedClock(new Date(instant), timeZone);
  const [y, m, d] = c.day.split('-').map(Number);
  const wall = Date.UTC(y, m - 1, d, Math.floor(c.minutes / 60), c.minutes % 60);
  return Math.round((wall - Math.floor(instant / 60_000) * 60_000) / 60_000);
}

/**
 * The moment the clock in `timeZone` shows `time` on `day`. A time that happens twice (the clocks
 * go back) is the first; one that does not happen (the clocks go forward) is just after the gap.
 */
export function zonedInstant(day: string, time: string, timeZone: string): number {
  const [y, m, d] = day.split('-').map(Number);
  const wall = Date.UTC(y, m - 1, d, Number(time.slice(0, 2)), Number(time.slice(3, 5)));
  const offsets = new Set([offsetAt(wall - 86_400_000, timeZone), offsetAt(wall, timeZone), offsetAt(wall + 86_400_000, timeZone)]);
  const candidates = [...offsets].map((o) => wall - o * 60_000);
  const real = candidates.filter((t) => offsetAt(t, timeZone) === (wall - t) / 60_000);
  return real.length ? Math.min(...real) : Math.max(...candidates);
}

const dayBefore = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
};
const weekdayOfDay = (day: string): PushWeekday => {
  const [y, m, d] = day.split('-').map(Number);
  return PUSH_WEEKDAYS[(new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7];
};

/** The reminders of `device` due at `now`: their time came less than PUSH_LATE_MINUTES ago, on one of their weekdays. */
export function dueReminders(device: Pick<PushDevice, 'timeZone' | 'reminders'>, now: Date): { day: string; slot: PushSlot }[] {
  const today = zonedClock(now, device.timeZone).day;
  const due: { day: string; slot: PushSlot }[] = [];
  // Yesterday too: a time just before midnight is still due just after it.
  for (const day of [dayBefore(today), today]) {
    for (const r of device.reminders) {
      if (!r.days.includes(weekdayOfDay(day))) continue;
      const at = zonedInstant(day, r.time, device.timeZone);
      const late = now.getTime() - at;
      if (late >= 0 && late < PUSH_LATE_MINUTES * 60_000) due.push({ day, slot: r.slot });
    }
  }
  return due;
}

// ---------------------------------------------------------------------------------------------
// One run of the sender

export interface RunResult { devices: number; sent: number; gone: number; failed: number }

/**
 * Sends the reminders due now. Each is claimed first (PushStore.claim), so two runs at once, or a
 * run repeated, send it once. A subscription the push service says has ended is deleted with its
 * device. A failed send is not tried again: a reminder may be missed, never doubled.
 */
export async function runReminders(options: {
  store: PushStore;
  send: (device: PushDevice) => Promise<'sent' | 'gone' | 'failed'>;
  now?: Date;
}): Promise<RunResult> {
  const now = options.now ?? new Date();
  const result: RunResult = { devices: 0, sent: 0, gone: 0, failed: 0 };
  const devices = await options.store.devices();
  result.devices = devices.length;
  for (const device of devices) {
    let due: { day: string; slot: PushSlot }[];
    try {
      due = dueReminders(device, now);
    } catch {
      continue; // A time zone this runtime no longer knows: skipped, never sent at a wrong hour.
    }
    try {
      for (const { day, slot } of due) {
        if (!(await options.store.claim(device.deviceHash, day, slot))) continue;
        const outcome = await options.send(device);
        result[outcome] += 1;
        if (outcome === 'gone') {
          await options.store.remove(device.deviceHash);
          break;
        }
      }
    } catch {
      // The store could not be reached for this device (or it was deleted just now): the next run tries again.
      result.failed += 1;
    }
  }
  const keepFrom = new Date(now.getTime() - PUSH_KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
  const staleBefore = new Date(now.getTime() - PUSH_STALE_DAYS * 86_400_000).toISOString();
  await options.store.prune(keepFrom, staleBefore);
  await options.store.markRun(now.toISOString());
  return result;
}

// ---------------------------------------------------------------------------------------------
// Routes

/** Push services browsers use. The sender only ever calls these, so a saved address cannot point it anywhere else. */
export const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/, /^([a-z0-9-]+\.)*push\.apple\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/];

export function allowedEndpoint(endpoint: string, hosts: readonly RegExp[] = PUSH_HOSTS): boolean {
  try {
    const url = new URL(endpoint);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port && hosts.some((h) => h.test(url.hostname));
  } catch {
    return false;
  }
}

const deviceId = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const deviceBody = z.object({
  deviceId,
  subscription: z.object({
    endpoint: z.string().max(1024),
    keys: z.object({ p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}$/), auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/) }).strict(),
  }).strict(),
  timeZone: z.string().max(64),
  reminders: z.array(z.object({
    slot: z.enum(PUSH_SLOTS),
    time,
    days: z.array(z.enum(PUSH_WEEKDAYS)).min(1).max(7),
  }).strict()).max(PUSH_SLOTS.length),
}).strict();
const dayBody = z.object({ deviceId, day: isoDay, logged: z.array(z.enum(PUSH_SLOTS)).max(PUSH_SLOTS.length) }).strict();
const removeBody = z.object({ deviceId }).strict();
const claimBody = z.object({ deviceId, day: isoDay, slot: z.enum(PUSH_SLOTS) }).strict();

/** Whether the sender finished a run in the last ten minutes. Never rejects. */
export async function senderRunning(store: PushStore, now: Date): Promise<boolean> {
  const last = await store.lastRun().catch(() => null);
  const at = last ? Date.parse(last) : Number.NaN;
  return Number.isFinite(at) && now.getTime() - at < PUSH_SENDER_FRESH_MS;
}

export interface PushRouteOptions {
  store: PushStore | null;
  /** The VAPID public key the browser subscribes with. Null: push is not set up. */
  publicKey: string | null;
  now?: () => Date;
  /** Null when this caller may add one more device; else the seconds to wait. Absent: no limit. */
  newDeviceBudget?: (c: Context) => Promise<number | null>;
  hosts?: readonly RegExp[];
}

const json = async (c: Context) => {
  // JSON only: a browser asks this server first (CORS) before sending JSON for another site, and this server never says yes.
  if (c.req.header('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return null;
  return c.req.json().catch(() => null);
};

/** A day as the device's own calendar has it: within a day of the server's UTC date. */
function nearToday(day: string, now: Date): boolean {
  const t = Date.parse(`${day}T00:00:00Z`);
  return Number.isFinite(t) && Math.abs(t - Date.parse(`${now.toISOString().slice(0, 10)}T00:00:00Z`)) <= 86_400_000;
}

export function pushRoutes({ store, publicKey, now = () => new Date(), newDeviceBudget = async () => null, hosts }: PushRouteOptions): Hono {
  const app = new Hono();
  app.use('*', async (c, next) => {
    if (!store || !publicKey) return c.json({ error: 'Reminders by push are not set up on this server.' }, 503);
    await next();
  });

  app.get('/key', async (c) => c.json({ publicKey, sending: await senderRunning(store!, now()) }));

  app.put('/device', async (c) => {
    const parsed = deviceBody.safeParse(await json(c));
    if (!parsed.success) return c.json({ error: 'The reminder request is not valid.' }, 400);
    const { deviceId: id, subscription, timeZone, reminders } = parsed.data;
    if (!allowedEndpoint(subscription.endpoint, hosts)) return c.json({ error: 'This browser\'s push service is not one CareVault knows.' }, 400);
    if (!validTimeZone(timeZone)) return c.json({ error: 'The time zone is not known.' }, 400);
    if (new Set(reminders.map((r) => r.slot)).size !== reminders.length) return c.json({ error: 'The reminder request is not valid.' }, 400);
    const deviceHash = hashDeviceId(id);
    if (!(await store!.has(deviceHash))) {
      const wait = await newDeviceBudget(c);
      if (wait !== null) {
        c.header('retry-after', String(wait));
        return c.json({ error: 'Too many devices were set up from here today. Please try again later.' }, 429);
      }
    }
    await store!.save({
      deviceHash, endpoint: subscription.endpoint, p256dh: subscription.keys.p256dh, auth: subscription.keys.auth,
      timeZone, reminders: reminders.map((r) => ({ slot: r.slot, time: r.time, days: PUSH_WEEKDAYS.filter((d) => r.days.includes(d)) })),
      updatedAt: now().toISOString(),
    });
    return c.body(null, 204);
  });

  app.put('/day', async (c) => {
    const parsed = dayBody.safeParse(await json(c));
    if (!parsed.success || !nearToday(parsed.data.day, now())) return c.json({ error: 'The reminder request is not valid.' }, 400);
    const deviceHash = hashDeviceId(parsed.data.deviceId);
    if (!(await store!.has(deviceHash))) return c.json({ error: 'This device has no reminders here.', reason: 'unknown_device' }, 404);
    await store!.setLogged(deviceHash, parsed.data.day, [...new Set(parsed.data.logged)]);
    return c.body(null, 204);
  });

  app.post('/claim', async (c) => {
    const parsed = claimBody.safeParse(await json(c));
    if (!parsed.success || !nearToday(parsed.data.day, now())) return c.json({ error: 'The reminder request is not valid.' }, 400);
    const deviceHash = hashDeviceId(parsed.data.deviceId);
    if (!(await store!.has(deviceHash))) return c.json({ error: 'This device has no reminders here.', reason: 'unknown_device' }, 404);
    return c.json({ claimed: await store!.claim(deviceHash, parsed.data.day, parsed.data.slot) });
  });

  app.delete('/device', async (c) => {
    const parsed = removeBody.safeParse(await json(c));
    if (!parsed.success) return c.json({ error: 'The reminder request is not valid.' }, 400);
    await store!.remove(hashDeviceId(parsed.data.deviceId));
    return c.body(null, 204);
  });

  return app;
}
