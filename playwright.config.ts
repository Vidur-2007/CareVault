// End-to-end smoke tests: the production build, served by `vite preview`, in headless Chromium.
// No API server runs here, and none is needed: with VITE_USE_MOCK unset the build uses the real
// on-device services (IndexedDB), the sample family is loaded from the Welcome screen, and Ask
// answers from the records on this device until AI is allowed. Calls to /api/... reach the
// preview server's proxy and fail (502); the app treats that as "server not reachable".
import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;
const CI = !!process.env.CI;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  workers: CI ? 2 : undefined,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'on-first-retry',
    serviceWorkers: 'allow',
  },
  projects: [
    { name: 'phone', use: { ...devices['Pixel 7'] } },
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: {
    // The preview server's stderr is dropped: it logs every failed /api proxy call (no API server
    // runs here). The build's own errors still show.
    command: `npx vite build && npx vite preview --port ${PORT} --strictPort 2>/dev/null`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !CI,
    timeout: 180_000,
  },
});
