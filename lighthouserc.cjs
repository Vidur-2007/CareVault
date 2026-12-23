// Lighthouse scores of the production build (npm run lighthouse, and the lighthouse job in CI).
// The build is served by `vite preview` on port 4174 (the e2e tests use 4173). Three pages that
// render without any data on the device are audited, each three times on Lighthouse's mobile
// emulation; the assertions below apply to the median run. The reports are written to
// .lighthouseci/ and nothing is uploaded anywhere.
const { existsSync } = require('node:fs');

const PORT = 4174;
const BASE = `http://localhost:${PORT}`;

/** CHROME_PATH if set, else the Chromium that Playwright installed, else whatever Chrome LHCI finds. */
function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  try {
    const path = require('playwright-core').chromium.executablePath();
    if (path && existsSync(path)) return path;
  } catch {
    // Playwright is not installed: LHCI looks for Chrome itself.
  }
  return undefined;
}

/**
 * The category scores a page must reach; only performance differs between the pages. `perfLevel`
 * 'warn' reports a miss in the log without failing the run.
 */
function budgets(performance, perfLevel = 'error') {
  return {
    'categories:performance': [perfLevel, { minScore: performance }],
    'categories:accessibility': ['error', { minScore: 0.95 }],
    'categories:best-practices': ['error', { minScore: 0.9 }],
    'categories:seo': ['error', { minScore: 0.8 }],
  };
}

module.exports = {
  ci: {
    collect: {
      // Calls to /api/... reach the preview server's proxy and fail, as in the e2e tests (no API
      // server runs here); its stderr is dropped so they do not flood the log.
      startServerCommand: `npx vite build && npx vite preview --port ${PORT} --strictPort 2>/dev/null`,
      startServerReadyPattern: 'Local',
      startServerReadyTimeout: 180000,
      url: [
        // The first screen on a new device (/ goes here while there is no profile).
        `${BASE}/welcome`,
        // The form that adds the first profile.
        `${BASE}/welcome?new=profile`,
        // A shared passport opened without its key: the page a doctor sees, in its error state.
        `${BASE}/share/lighthouse`,
      ],
      numberOfRuns: 3,
      chromePath: chromePath(),
      settings: {
        // Lighthouse's default mobile emulation and throttling.
        formFactor: 'mobile',
        chromeFlags: '--no-sandbox --headless=new',
      },
    },
    // Budgets on the median run of each page. Performance is set a little below what was measured
    // (Welcome 0.86, its LCP being the lakeside picture; the other two 1.00). Welcome's performance
    // only warns: on shared CI runners it measured anywhere from 0.72 to 0.86 for the same build, so
    // an error there would fail CI at random. Lighthouse 12 removed
    // the PWA category and its installable-manifest and service-worker audits, so none is asserted.
    assert: {
      assertMatrix: [
        { matchingUrlPattern: '/welcome$', aggregationMethod: 'median-run', assertions: budgets(0.8, 'warn') },
        { matchingUrlPattern: '/welcome\\?new=profile$', aggregationMethod: 'median-run', assertions: budgets(0.9) },
        { matchingUrlPattern: '/share/', aggregationMethod: 'median-run', assertions: budgets(0.9) },
      ],
    },
    upload: {
      target: 'filesystem',
      outputDir: '.lighthouseci/reports',
    },
  },
};
