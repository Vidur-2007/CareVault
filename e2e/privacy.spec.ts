// The privacy page in a real browser: reached from Welcome, Settings and a shared passport page,
// readable without a profile, one h1, no axe violations, and every link a 44 px tap target.
import { createRequire } from 'node:module';
import type { Page } from '@playwright/test';
import { expect, loadSample, test } from './fixtures';

const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js');

/** Every axe violation on the page, as "rule: how many elements". */
async function axeViolations(page: Page): Promise<string[]> {
  await page.addScriptTag({ path: AXE });
  const result = await page.evaluate(async () => {
    const axe = (window as unknown as { axe: { run(context: Document): Promise<{ violations: { id: string; nodes: unknown[] }[] }> } }).axe;
    return axe.run(document);
  });
  return result.violations.map((v) => `${v.id}: ${v.nodes.length}`);
}

async function checkPrivacyPage(page: Page) {
  await expect(page).toHaveURL(/\/privacy$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Privacy', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  for (const name of ['What stays on this device', 'What goes to the CareVault server (Render)', 'What goes to Modal', 'What goes to Hugging Face', 'How to delete it', 'Not confirmed by the code']) {
    await expect(page.getByRole('heading', { level: 2, name, exact: true })).toBeVisible();
  }
  expect(await axeViolations(page)).toEqual([]);
  for (const target of await page.locator('main a, main button').all()) {
    const box = await target.boundingBox();
    expect(box?.height ?? 0, `tap target "${await target.textContent()}"`).toBeGreaterThanOrEqual(44);
  }
}

test('Privacy from the Welcome screen, with no profile', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/welcome$/);
  await page.getByRole('link', { name: 'Privacy', exact: true }).click();
  await checkPrivacyPage(page);
  await page.getByRole('button', { name: 'Back' }).click({ timeout: 5000 });
  await expect(page).toHaveURL(/\/welcome$/);
});

test('Privacy from Settings', async ({ samplePage: page }) => {
  await page.goto('/settings');
  await page.getByRole('link', { name: /^Privacy: what is kept and sent/ }).click();
  await checkPrivacyPage(page);
});

test('Privacy from a shared passport page', async ({ page }) => {
  // No server runs here, so the link cannot open; the page around it still links to Privacy.
  await page.goto('/share/abc');
  await page.getByRole('link', { name: /^Privacy: what CareVault keeps and sends/ }).click();
  await checkPrivacyPage(page);
});

test('Privacy opened directly, after loading the sample', async ({ page }) => {
  await loadSample(page);
  await page.goto('/privacy');
  await checkPrivacyPage(page);
});
