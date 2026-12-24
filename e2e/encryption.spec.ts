// Lock and encrypt in a real browser, on the real on-device services: the sample family is
// encrypted from Settings, then IndexedDB, localStorage, sessionStorage and Cache Storage are read
// raw and must hold no "Ramesh", "Amlodipine" or "Sulfa". Then: locking, a wrong passphrase, the
// records after unlocking, a share link (a stand-in server, below), a dose reminder while locked
// (notifications stubbed), offline use, a backup restored after erasing, two tabs, turning it off.
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import type { BrowserContext, Page } from '@playwright/test';
import { expect, loadSample, test } from './fixtures';

const PASS = 'blue river stone';
const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
const CODE = /^[0-9A-Z]{4}(-[0-9A-Z]{4}){7}$/;

test.describe.configure({ timeout: 120_000 });

async function encrypt(page: Page): Promise<string> {
  await page.goto('/settings#app-lock');
  const section = page.getByRole('region', { name: 'Lock and encrypt' });
  await expect(section.getByText(/Without encryption, anyone who can use this browser, or copy its files, can read every record\./)).toBeVisible();
  await section.getByRole('button', { name: 'Lock and encrypt the records' }).click();
  await section.getByRole('button', { name: 'I have a backup' }).click();
  const form = section.getByRole('form', { name: 'Choose the passphrase' });
  await form.getByLabel('Passphrase', { exact: true }).fill(PASS);
  await form.getByLabel('The same passphrase again').fill(PASS);
  await form.getByRole('button', { name: 'Next: the recovery code' }).click();
  const code = (await section.getByText(CODE).textContent())!;
  await section.getByLabel('Type the recovery code back').fill(code);
  await section.getByRole('button', { name: 'It is written down' }).click();
  await expect(section.getByText(/^On\. The records are encrypted\./)).toBeVisible({ timeout: 90_000 });
  return code;
}

const lockHeading = (page: Page) => page.getByRole('heading', { name: 'CareVault is locked' });

async function unlock(page: Page, passphrase = PASS) {
  await expect(lockHeading(page)).toBeVisible();
  const main = page.getByRole('main', { name: 'CareVault is locked' });
  await main.getByLabel('Passphrase').fill(passphrase);
  await main.getByRole('button', { name: 'Unlock' }).click();
  await expect(lockHeading(page)).toHaveCount(0, { timeout: 30_000 });
}

/** Opens `path` as a new page load (the app starts locked when encrypted), unlocking if it is. */
async function visit(page: Page, path: string) {
  await page.goto('about:blank');
  await page.goto(path);
  const firstHeading = page.getByRole('heading', { level: 1 }).first();
  await expect(firstHeading).toBeVisible({ timeout: 30_000 });
  if ((await firstHeading.textContent())?.includes('CareVault is locked')) await unlock(page);
}

async function lockNow(page: Page) {
  await visit(page, '/settings#app-lock');
  await page.getByRole('region', { name: 'Lock and encrypt' }).getByRole('button', { name: 'Lock now' }).click();
  await expect(lockHeading(page)).toBeVisible();
}

interface Scan { found: string[]; rows: number; localKeys: number; caches: number }

/** Reads every store of every database, both web storages and the caches, as raw as a page can. */
function rawScan(page: Page): Promise<Scan> {
  return page.evaluate(async () => {
    const words = /ramesh|amlodipine|sulfa/i;
    const found: string[] = [];
    const latin = new TextDecoder('windows-1252');
    const text = async (v: unknown): Promise<string> => {
      if (v instanceof Blob) return latin.decode(await v.arrayBuffer());
      if (v instanceof ArrayBuffer) return latin.decode(v);
      if (ArrayBuffer.isView(v)) return latin.decode(new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
      if (Array.isArray(v)) return (await Promise.all(v.map(text))).join(' ');
      if (v && typeof v === 'object') return (await Promise.all(Object.entries(v).map(async ([k, x]) => `${k} ${await text(x)}`))).join(' ');
      return String(v);
    };
    const ask = <T,>(r: IDBRequest<T>) => new Promise<T>((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    let rows = 0;
    for (const info of await indexedDB.databases()) {
      const db = await ask(indexedDB.open(info.name!));
      for (const name of Array.from(db.objectStoreNames)) {
        const store = db.transaction(name, 'readonly').objectStore(name);
        const [values, keys] = await Promise.all([ask(store.getAll()), ask(store.getAllKeys())]);
        rows += values.length;
        const all = `${await text(values)} ${await text(keys)} ${Array.from(store.indexNames).join(' ')}`;
        if (words.test(all)) found.push(`indexedDB ${info.name}/${name}`);
      }
      db.close();
    }
    for (const [label, s] of [['localStorage', localStorage], ['sessionStorage', sessionStorage]] as const) {
      for (let i = 0; i < s.length; i += 1) {
        const k = s.key(i)!;
        if (words.test(`${k} ${s.getItem(k)}`)) found.push(`${label} ${k}`);
      }
    }
    // The app's own code (scripts, the reader's model) holds the invented sample by design; any
    // other response kept in a cache would be data, and is read.
    let caches = 0;
    for (const name of await globalThis.caches.keys()) {
      const cache = await globalThis.caches.open(name);
      for (const request of await cache.keys()) {
        if (/\.(js|mjs|wasm)(\?|$)|traineddata/.test(request.url)) continue;
        caches += 1;
        const response = await cache.match(request);
        if (response && words.test(latin.decode(await response.arrayBuffer()))) found.push(`cache ${request.url}`);
      }
    }
    return { found, rows, localKeys: localStorage.length, caches };
  });
}

/** A stand-in for the share server: it keeps the ciphertext it is given, as the real one does. */
async function shareServer(context: BrowserContext) {
  const links = new Map<string, unknown>();
  // The server is up, with no AI: the app then does not wait for it to wake.
  await context.route('**/api/health', (route) => route.fulfill({ json: { ok: true, assistant: false, cloudReading: false } }));
  await context.route('**/api/share**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === 'POST' && path === '/api/share') {
      const id = `link${links.size + 1}`;
      links.set(id, request.postDataJSON());
      return route.fulfill({ json: { id, revokeToken: `token-${id}` } });
    }
    const id = path.split('/')[3];
    if (!links.has(id)) return route.fulfill({ status: 404, json: {} });
    if (request.method() === 'DELETE') {
      links.delete(id);
      return route.fulfill({ json: {} });
    }
    if (path.endsWith('/status')) return route.fulfill({ json: { openedAt: null, once: false, tracked: false } });
    return route.fulfill({ json: links.get(id) });
  });
  return links;
}

test('encrypting the sample: nothing readable is left in the browser; the app still works after unlocking', async ({ samplePage: page, context }) => {
  const links = await shareServer(context);
  // A handover note, kept outside the records, is sealed too.
  await page.evaluate(() => localStorage.setItem('carevault.handoff.notes.v1.sample-profile-ramesh', 'Ramesh: ask about the Sulfa rash'));
  await page.goto('/');
  const before = await rawScan(page);
  expect(before.found.length, 'the scan finds the sample while it is readable').toBeGreaterThan(0);

  await encrypt(page);
  const after = await rawScan(page);
  expect(after.rows).toBeGreaterThan(50);
  expect(after.found, 'raw IndexedDB, localStorage, sessionStorage and caches').toEqual([]);

  // Locked: nothing of the records on screen, and a wrong passphrase does not open it.
  await lockNow(page);
  expect(await page.locator('body').innerText()).not.toMatch(/ramesh|amlodipine|sulfa/i);
  await page.getByRole('main', { name: 'CareVault is locked' }).getByLabel('Passphrase').fill('not the passphrase');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByText('That passphrase is not right. Try again.')).toBeVisible();
  await expect(lockHeading(page)).toBeVisible();
  await unlock(page);

  // The records, the medicine list and the allergy warning read as before.
  await visit(page, '/passport');
  await expect(page.getByRole('heading', { level: 1, name: 'Passport' })).toBeVisible();
  await expect(page.getByText(/Amlodipine/).first()).toBeVisible();
  await expect(page.getByText(/Sulfa/).first()).toBeVisible();

  // A share link is made from the encrypted records, and opens in another tab without the passphrase.
  await page.getByRole('button', { name: 'Share with QR' }).click();
  const dialog = page.getByRole('dialog', { name: 'Share with a QR code' });
  await dialog.getByRole('radio', { name: '1 day' }).click();
  await dialog.getByRole('button', { name: 'Create link' }).click();
  const url = await dialog.getByLabel('Link', { exact: true }).inputValue();
  expect(links.size).toBe(1);
  const reader = await context.newPage();
  await reader.goto(url);
  await expect(reader.getByText(/Ramesh Iyer/).first()).toBeVisible();
  await expect(lockHeading(reader)).toHaveCount(0);
  await reader.close();

  // The scan after all that use: still nothing readable.
  expect((await rawScan(page)).found).toEqual([]);

  // Turning it off brings every record, and the note, back readable.
  await visit(page, '/settings#app-lock');
  const section = page.getByRole('region', { name: 'Lock and encrypt' });
  await section.getByRole('button', { name: 'Turn encryption off' }).click();
  const form = section.getByRole('form', { name: 'Turn encryption off' });
  await form.getByLabel('Passphrase').fill(PASS);
  await form.getByRole('button', { name: 'Turn encryption off' }).click();
  await expect(section.getByText(/^Off\./)).toBeVisible({ timeout: 90_000 });
  expect(await page.evaluate(() => localStorage.getItem('carevault.handoff.notes.v1.sample-profile-ramesh'))).toBe('Ramesh: ask about the Sulfa rash');
  expect((await rawScan(page)).found.length).toBeGreaterThan(0);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
});

test('the recovery code opens the records when the passphrase is forgotten', async ({ samplePage: page }) => {
  const code = await encrypt(page);
  await lockNow(page);
  await page.getByRole('button', { name: 'Forgot the passphrase?' }).click();
  await expect(page.getByRole('button', { name: /reset/i })).toHaveCount(0);
  await page.getByRole('button', { name: 'Use the recovery code' }).click();
  const form = page.getByRole('form', { name: 'Open with the recovery code' });
  await form.getByLabel('Recovery code').fill(code.toLowerCase());
  await form.getByLabel('New passphrase').fill('green field morning');
  await form.getByLabel('The same passphrase again').fill('green field morning');
  await form.getByRole('button', { name: 'Open the records' }).click();
  await expect(lockHeading(page)).toHaveCount(0, { timeout: 30_000 });
  await page.reload();
  await unlock(page, 'green field morning');
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
});

test('a dose reminder comes while locked, by its meal time alone', async ({ page }) => {
  await page.addInitScript(() => {
    const shown: { title: string; body?: string }[] = [];
    (window as unknown as { __shown: typeof shown }).__shown = shown;
    class FakeNotification {
      static permission: NotificationPermission = 'granted';
      static requestPermission = async () => 'granted' as NotificationPermission;
      constructor(title: string, options?: NotificationOptions) { shown.push({ title, body: options?.body }); }
    }
    Object.defineProperty(window, 'Notification', { value: FakeNotification, configurable: true, writable: true });
    if (typeof ServiceWorkerRegistration === 'undefined') return; // about:blank
    ServiceWorkerRegistration.prototype.showNotification = async function (title: string, options?: NotificationOptions) {
      shown.push({ title, body: options?.body });
    };
  });
  await loadSample(page);
  // On, at times that are not now: the app notes which meal times have a medicine.
  const times = (t: string) => ({ before_breakfast: t, after_breakfast: t, before_lunch: t, after_lunch: t, before_dinner: t, after_dinner: t, bedtime: t });
  await page.evaluate((t) => localStorage.setItem('cv.doseReminders', JSON.stringify({ on: true, times: t })), times('03:33'));
  await encrypt(page);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('cv.doseRemindersPlan'))).toContain('slots');
  await lockNow(page);
  const now = await page.evaluate(() => `${String(new Date().getHours()).padStart(2, '0')}:${String(new Date().getMinutes()).padStart(2, '0')}`);
  await page.evaluate((t) => {
    localStorage.setItem('cv.doseReminders', JSON.stringify({ on: true, times: t }));
    localStorage.removeItem('cv.doseRemindersFired');
  }, times(now));
  await page.reload();
  await expect(lockHeading(page)).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __shown: unknown[] }).__shown.length), { timeout: 15_000 }).toBeGreaterThan(0);
  const shown = await page.evaluate(() => (window as unknown as { __shown: { title: string; body?: string }[] }).__shown);
  for (const n of shown) {
    expect(n.title).toBe('A dose is due');
    expect(`${n.title} ${n.body}`).not.toMatch(/ramesh|amlodipine|metformin|iyer/i);
  }
  expect(await page.evaluate(() => localStorage.getItem('cv.doseRemindersPlan'))).not.toMatch(/ramesh|amlodipine/i);
});

test('offline: the encrypted app opens from the service worker and unlocks', async ({ samplePage: page, context }) => {
  await encrypt(page);
  await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');
  await context.setOffline(true);
  await visit(page, '/passport/emergency');
  await expect(page.getByRole('heading', { level: 1, name: 'Emergency card' })).toBeVisible();
  await expect(page.getByText(/Sulfa/).first()).toBeVisible();
  await context.setOffline(false);
});

test('a backup made while encrypted restores after erasing from the lock screen', async ({ samplePage: page }, testInfo) => {
  await encrypt(page);
  await visit(page, '/settings#backup');
  const backup = page.getByRole('region', { name: 'Backup' });
  await backup.getByLabel('Passphrase', { exact: true }).fill('backup passphrase one');
  await backup.getByLabel('Passphrase again').fill('backup passphrase one');
  const downloading = page.waitForEvent('download');
  await backup.getByRole('button', { name: 'Save backup file' }).click();
  const file = testInfo.outputPath('encrypted.cvbackup');
  await (await downloading).saveAs(file);
  // The backup holds the records inside its own encryption, never readable in the file.
  expect((await readFile(file)).toString('latin1')).not.toMatch(/ramesh|amlodipine|sulfa/i);

  await lockNow(page);
  await page.getByRole('button', { name: 'Forgot the passphrase?' }).click();
  await page.getByRole('button', { name: 'Erase, then restore a backup' }).click();
  await page.getByRole('dialog', { name: 'Erase everything on this device?' }).getByRole('button', { name: 'Erase everything' }).click();
  await expect(page).toHaveURL(/\/welcome$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Restore a backup' })).toBeVisible();
  expect((await rawScan(page)).found).toEqual([]);

  await page.getByTestId('file-input').setInputFiles(file);
  await page.getByLabel('Passphrase of the backup').fill('backup passphrase one');
  await page.getByRole('button', { name: 'Restore backup' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Who are you looking after today?' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Ramesh Iyer').first()).toBeVisible();
});

test('two tabs: turning it on in one locks the other; locking either locks both; each unlocks on its own', async ({ samplePage: page, context }) => {
  const other = await context.newPage();
  // A new tab starts on the profile chooser.
  await other.goto('/profiles');
  await expect(other.getByRole('heading', { level: 1, name: 'Who are you looking after today?' })).toBeVisible();

  await encrypt(page);
  // The other tab learnt that the records are encrypted, and holds no key.
  await expect(lockHeading(other)).toBeVisible();
  await unlock(other);
  await expect(other.getByRole('heading', { level: 1, name: 'Who are you looking after today?' })).toBeVisible();

  await page.getByRole('region', { name: 'Lock and encrypt' }).getByRole('button', { name: 'Lock now' }).click();
  await expect(lockHeading(page)).toBeVisible();
  await expect(lockHeading(other)).toBeVisible();
  await unlock(other);
  await expect(lockHeading(page)).toBeVisible();
  await other.close();
});

/**
 * One h1, no axe violations in `scope`, and every button and link there at least 44 px tall. In
 * Settings the scope is the Lock and encrypt section: the shell around it is not changed here.
 */
async function checkScreen(page: Page, scope = 'main') {
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await page.addScriptTag({ path: AXE });
  const violations = await page.evaluate(async (selector) => {
    type Result = { violations: { id: string; nodes: { target: string[] }[] }[] };
    const axe = (window as unknown as { axe: { run(context: Document | { include: string[] }): Promise<Result> } }).axe;
    const result = await axe.run(selector === 'main' ? document : { include: [selector] });
    return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  }, scope);
  expect(violations).toEqual([]);
  // The emergency numbers (components/EmergencyNumbers.tsx, as on the Emergency card) are phone
  // links in a line of text, unchanged by Lock and encrypt; they are left out here.
  for (const target of await page.locator(`${scope} a:visible:not([href^="tel:"]), ${scope} button:visible`).all()) {
    const box = await target.boundingBox();
    expect(box?.height ?? 0, `tap target "${await target.textContent()}"`).toBeGreaterThanOrEqual(44);
  }
}

test('the lock screens and each step of turning it on: one h1, axe clean, 44 px targets', async ({ samplePage: page }) => {
  await visit(page, '/settings#app-lock');
  const section = page.getByRole('region', { name: 'Lock and encrypt' });
  await checkScreen(page, '#app-lock');
  await section.getByRole('button', { name: 'Lock and encrypt the records' }).click();
  await section.getByRole('button', { name: 'Continue without a backup' }).click();
  await checkScreen(page, '#app-lock');
  await section.getByRole('button', { name: 'Continue without a backup' }).click();
  const form = section.getByRole('form', { name: 'Choose the passphrase' });
  await form.getByRole('checkbox', { name: /Show the emergency card/ }).check();
  await checkScreen(page, '#app-lock');
  await form.getByLabel('Passphrase', { exact: true }).fill(PASS);
  await form.getByLabel('The same passphrase again').fill(PASS);
  await form.getByRole('button', { name: 'Next: the recovery code' }).click();
  const code = (await section.getByText(CODE).textContent())!;
  await checkScreen(page, '#app-lock');
  await section.getByLabel('Type the recovery code back').fill(code);
  await section.getByRole('button', { name: 'It is written down' }).click();
  await expect(section.getByText(/^On\. The records are encrypted\./)).toBeVisible({ timeout: 90_000 });
  await checkScreen(page, '#app-lock');

  await section.getByRole('button', { name: 'Lock now' }).click();
  await expect(lockHeading(page)).toBeVisible();
  // The emergency card was turned on: it shows, kept readable, with no other record.
  await expect(page.getByRole('region', { name: 'Emergency information' })).toContainText('Ramesh Iyer');
  await checkScreen(page);
  await page.getByRole('button', { name: 'Forgot the passphrase?' }).click();
  await checkScreen(page);
  await page.getByRole('button', { name: 'Use the recovery code' }).click();
  await checkScreen(page);
});

test('a lock of an earlier version opens with its passphrase, then offers encryption or no lock', async ({ samplePage: page }) => {
  // The lock as the earlier version stored it: a PBKDF2 hash of the passphrase (fewer rounds here).
  await page.evaluate(async () => {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const material = await crypto.subtle.importKey('raw', new TextEncoder().encode('old pass'), 'PBKDF2', false, ['deriveBits']);
    const hash = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 1000 }, material, 256));
    const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
    localStorage.setItem('cv.lock', JSON.stringify({ v: 1, salt: b64(salt), hash: b64(hash), iterations: 1000, idleMinutes: 5, hiddenMinutes: 1, showEmergency: false }));
  });
  await page.reload();
  await expect(lockHeading(page)).toBeVisible();
  await page.getByRole('button', { name: 'Forgot the passphrase?' }).click();
  await expect(page.getByRole('button', { name: /reset/i })).toHaveCount(0);
  await page.getByRole('button', { name: 'Back to the passphrase' }).click();
  await unlock(page, 'old pass');
  await expect(page.getByRole('heading', { level: 1, name: 'The app lock has changed' })).toBeVisible();
  await checkScreen(page);
  await page.getByRole('button', { name: 'No lock' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Ramesh Iyer' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('cv.lock'))).toBeNull();
});
