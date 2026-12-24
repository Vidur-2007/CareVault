// Dose reminders by push, in Chromium: the built service worker shows only the fixed words for any
// push it receives (delivered through the DevTools protocol, as a push service would), and the
// Settings section, with push offered and on an iPhone, is axe clean with 44 px targets.
// No API server runs here: /api/health and /api/push/key are answered by a stand-in.
import { createECDH } from 'node:crypto';
import { createRequire } from 'node:module';
import type { BrowserContext, Page } from '@playwright/test';
import { expect, loadSample, test } from './fixtures';

const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
const KEY = (() => {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return ecdh.getPublicKey().toString('base64url');
})();

async function pushServer(context: BrowserContext) {
  await context.route('**/api/health', (route) => route.fulfill({ json: { ok: true, push: true } }));
  await context.route('**/api/push/key', (route) => route.fulfill({ json: { publicKey: KEY, sending: true } }));
}

async function checkSection(page: Page) {
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await page.addScriptTag({ path: AXE });
  const violations = await page.evaluate(async () => {
    type Result = { violations: { id: string; nodes: { target: string[] }[] }[] };
    const axe = (window as unknown as { axe: { run(context: { include: string[] }): Promise<Result> } }).axe;
    const result = await axe.run({ include: ['#dose-reminders'] });
    return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  });
  expect(violations).toEqual([]);
  for (const target of await page.locator('#dose-reminders button:visible, #dose-reminders label:has(input[type=checkbox]):visible').all()) {
    const box = await target.boundingBox();
    expect(box?.height ?? 0, `tap target "${await target.textContent()}"`).toBeGreaterThanOrEqual(44);
  }
}

test('the service worker shows only "A dose is due. Open CareVault to see which." for any push', async ({ samplePage: page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'The DevTools protocol delivers the push.');
  await context.grantPermissions(['notifications']);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  const cdp = await context.newCDPSession(page);
  const registered = new Promise<string>((resolve) => {
    cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
      const found = registrations.find((r: { scopeURL: string; isDeleted: boolean }) => !r.isDeleted && r.scopeURL.startsWith(new URL(page.url()).origin));
      if (found) resolve(found.registrationId);
    });
  });
  await cdp.send('ServiceWorker.enable');
  const registrationId = await registered;
  const origin = new URL(page.url()).origin;
  // What the worker asks to show is recorded in the worker itself (headless Chromium shows no notifications).
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  await worker.evaluate(() => {
    const shown: unknown[] = [];
    (self as unknown as { shown: unknown[] }).shown = shown;
    const registration = (self as unknown as { registration: ServiceWorkerRegistration }).registration;
    registration.showNotification = async (title: string, options?: NotificationOptions) => {
      shown.push({ title, body: options?.body, tag: options?.tag });
    };
  });
  // Whatever arrives (here, words that must never show), the same fixed words are shown.
  await cdp.send('ServiceWorker.deliverPushMessage', { origin, registrationId, data: '{"title":"Ramesh","body":"Amlodipine 10 mg"}' });
  await expect.poll(() => worker.evaluate(() => (self as unknown as { shown: unknown[] }).shown))
    .toEqual([{ title: 'CareVault', body: 'A dose is due. Open CareVault to see which.', tag: 'cv-dose' }]);
});

test('Settings › Dose reminders with push offered: what is kept, that it can fail; axe clean, 44 px', async ({ page, context }) => {
  await pushServer(context);
  await loadSample(page);
  await page.goto('/settings#dose-reminders');
  const section = page.locator('#dose-reminders');
  await expect(section).toContainText('Reminders come even while CareVault is closed.');
  await expect(section).toContainText('A reminder can come late, or not at all');
  await checkSection(page);
});

test.describe('on an iPhone in Safari', () => {
  test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1' });
  test('shows how to add CareVault to the Home Screen first, and nothing to turn on; axe clean', async ({ page, context }) => {
    await pushServer(context);
    await loadSample(page);
    await page.goto('/settings#dose-reminders');
    const steps = page.getByRole('note', { name: 'Reminders on iPhone and iPad' });
    await expect(steps).toContainText('Add to Home Screen');
    await expect(page.locator('#dose-reminders').getByRole('checkbox')).toHaveCount(0);
    await checkSection(page);
  });
});
