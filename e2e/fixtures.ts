// Shared setup for the smoke tests: every test fails on a page error or a console error, and
// `samplePage` is a page with the sample family loaded and Ramesh open.
import { expect, test as base, type Page } from '@playwright/test';

/**
 * Console errors that are expected in this setup. No API server runs next to `vite preview`, so
 * each /api/... call (the app asks GET /api/health what the server can do) fails, and Chromium
 * logs "Failed to load resource" for it. The app handles that as "server not reachable".
 */
function expected(text: string, url: string): boolean {
  return text.startsWith('Failed to load resource') && new URL(url, 'http://localhost').pathname.startsWith('/api/');
}

/** Loads the sample family from the Welcome screen; the app then opens Ramesh's Home. */
export async function loadSample(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page).toHaveURL(/\/welcome$/);
  await page.getByRole('button', { name: 'Try the sample profiles' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Ramesh Iyer' })).toBeVisible();
}

export const test = base.extend<{ problems: string[]; samplePage: Page }>({
  problems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on('pageerror', (error) => problems.push(`page error at ${page.url()}: ${error.message}`));
      page.on('console', (message) => {
        if (message.type() !== 'error') return;
        const at = message.location().url;
        if (!expected(message.text(), at)) problems.push(`console error at ${page.url()}: ${message.text()} (${at})`);
      });
      await use(problems);
      expect(problems, 'no console errors or page errors').toEqual([]);
    },
    { auto: true },
  ],
  samplePage: async ({ page }, use) => {
    await loadSample(page);
    await use(page);
  },
});

export { expect };
