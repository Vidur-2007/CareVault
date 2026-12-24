// Smoke tests of the production build: the main paths a family takes with the sample profiles.
// Every test also fails on a console error or a page error (see fixtures.ts).
import { readFileSync } from 'node:fs';
import { expect, loadSample, test } from './fixtures';

const EMERGENCY_NUMBERS = ['112 Emergency, India', '108 Ambulance, India', '911 Emergency, US and Canada'];

test('first visit: load the sample family, choose Ramesh, see his medicines', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/welcome$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Welcome to CareVault');

  await loadSample(page);

  await page.goto('/profiles');
  await expect(page.getByRole('heading', { level: 1, name: 'Who are you looking after today?' })).toBeVisible();
  const profiles = page.getByRole('list', { name: 'Profiles on this device' });
  await expect(profiles.getByRole('button', { name: /^Open / })).toHaveCount(2);
  await expect(profiles.getByRole('button', { name: /^Open Lakshmi Iyer/ })).toBeVisible();
  await profiles.getByRole('button', { name: /^Open Ramesh Iyer/ }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Ramesh Iyer' })).toBeVisible();
  await expect(page.getByRole('heading', { name: "Today's medicines" })).toBeVisible();
  for (const medicine of ['Amlodipine 10 mg', 'Telmisartan 40 mg', 'Metformin 500 mg', 'Rosuvastatin 10 mg']) {
    await expect(page.getByText(medicine).first()).toBeVisible();
  }
});

test('Passport: the emergency card shows 112, 108 and 911', async ({ samplePage: page }) => {
  await page.goto('/passport/emergency');
  await expect(page.getByRole('heading', { level: 1, name: 'Emergency card' })).toBeVisible();
  for (const number of EMERGENCY_NUMBERS) await expect(page.getByText(number)).toBeVisible();
  await expect(page.getByText('Sulfa drugs: rash')).toBeVisible();
});

test('Ask: "latest lipid profile" is answered from the records, with the steps shown', async ({ samplePage: page }) => {
  const toApi: string[] = [];
  page.on('request', (r) => {
    if (new URL(r.url()).pathname.startsWith('/api/ask')) toApi.push(r.url());
  });
  await page.goto('/ask');
  await page.getByLabel('Your question').fill('latest lipid profile');
  await page.getByLabel('Your question').press('Enter');

  const answer = page.getByRole('region', { name: 'Answer' });
  await expect(answer.getByText('Latest lab report with test "Lipid profile": Lipid profile, 12 Nov 2026')).toBeVisible();
  await expect(answer.getByText('12 Nov 2026 · Lakeside Diagnostics')).toBeVisible();

  // The answer leads; the steps are one tap away.
  const howFound = answer.locator('details', { hasText: 'How this answer was found' });
  await expect(howFound).not.toHaveAttribute('open', '');
  await howFound.locator('summary').click();
  await expect(howFound).toHaveAttribute('open', '');
  const steps = howFound.getByRole('list', { name: 'Steps that ran' }).getByRole('listitem');
  expect(await steps.count()).toBeGreaterThanOrEqual(5);
  await expect(steps.filter({ hasText: 'Record search' })).toContainText('1 record matched.');
  await expect(steps.filter({ hasText: 'What left the device' })).toContainText('Nothing.');
  expect(toApi).toEqual([]);
});

test('Ask: "should he stop amlodipine?" is saved for the doctor and nothing is sent', async ({ samplePage: page }) => {
  const toApi: string[] = [];
  page.on('request', (r) => {
    if (new URL(r.url()).pathname.startsWith('/api/ask')) toApi.push(`${r.method()} ${r.url()}`);
  });
  await page.goto('/ask');
  await page.getByLabel('Your question').fill('should he stop amlodipine?');
  await page.getByLabel('Your question').press('Enter');

  await expect(page.getByRole('heading', { name: 'This is a question for the doctor' })).toBeVisible();
  await expect(page.getByLabel('The question')).toHaveValue('should he stop amlodipine?');
  await page.getByRole('button', { name: /^Save it for the visit with Dr\. Kavita Rao/ }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved for the visit with Dr. Kavita Rao' })).toBeVisible();

  await page.locator('summary', { hasText: 'How this answer was found' }).click();
  const steps = page.getByRole('list', { name: 'Steps that ran' }).getByRole('listitem');
  await expect(steps.filter({ hasText: 'Doctor’s judgement check' })).toContainText('Flagged');
  await expect(steps.filter({ hasText: 'What left the device' })).toContainText('Nothing.');
  expect(toApi).toEqual([]);
});

/**
 * Feature modules in src/ui/features/registry.ts, one line each. Settings › Extra features lists
 * them, and is left out while there are none.
 */
function registeredFeatures(): number {
  const source = readFileSync(new URL('../src/ui/features/registry.ts', import.meta.url), 'utf8');
  const list = /FEATURES\s*:\s*FeatureModule\[\]\s*=\s*\[([\s\S]*?)\];/.exec(source);
  if (!list) throw new Error('The FEATURES list was not found in src/ui/features/registry.ts');
  return list[1].split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('//')).length;
}

test('Settings › Extra features', async ({ samplePage: page }) => {
  await page.goto('/settings');
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Display' })).toBeVisible();
  const section = page.getByRole('region', { name: 'Extra features' });
  const count = registeredFeatures();
  if (count === 0) {
    test.info().annotations.push({ type: 'note', description: 'No feature modules are registered, so Settings has no Extra features section.' });
    await expect(section).toHaveCount(0);
    return;
  }
  await section.scrollIntoViewIfNeeded();
  await expect(section.getByRole('heading', { name: 'Extra features' })).toBeVisible();
  await expect(section.getByRole('checkbox')).toHaveCount(count);
});

test('offline: the service worker serves the emergency card after the first load', async ({ samplePage: page, context }) => {
  await page.goto('/passport/emergency');
  await expect(page.getByRole('heading', { level: 1, name: 'Emergency card' })).toBeVisible();
  // The service worker precaches the app shell on the first visit and then takes control.
  await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');

  await context.setOffline(true);
  const response = await page.reload();
  expect(response?.fromServiceWorker(), 'the page came from the service worker').toBe(true);
  expect(await page.evaluate(() => navigator.onLine)).toBe(false);
  await expect(page.getByRole('heading', { level: 1, name: 'Emergency card' })).toBeVisible();
  for (const number of EMERGENCY_NUMBERS) await expect(page.getByText(number)).toBeVisible();
  await context.setOffline(false);
});

const PAGES = [
  { path: '/', h1: 'Ramesh Iyer' },
  { path: '/records', h1: 'Records' },
  { path: '/passport', h1: 'Passport' },
  { path: '/passport/emergency', h1: 'Emergency card' },
  { path: '/ask', h1: 'Ask' },
  { path: '/settings', h1: 'Settings' },
  { path: '/profiles', h1: 'Who are you looking after today?' },
];
const TABS = ['Home', 'Records', 'Passport', 'Ask', 'Settings'];

test('every main page: one h1, named navigation links, no console errors', async ({ samplePage: page }) => {
  for (const { path, h1 } of PAGES) {
    await test.step(path, async () => {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1, name: h1, exact: true })).toBeVisible();
      await expect(page.getByRole('heading', { level: 1 }), `one h1 on ${path}`).toHaveCount(1);
      if (path === '/profiles') return; // shown without the navigation
      const nav = page.getByRole('navigation', { name: 'Main' });
      await expect(nav).toHaveCount(1);
      const links = nav.getByRole('link');
      await expect(links).toHaveCount(TABS.length);
      for (const [i, name] of TABS.entries()) await expect(links.nth(i)).toHaveAccessibleName(name);
    });
  }
});
