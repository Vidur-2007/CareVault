import { createReadStream, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join } from 'node:path';
import { loadEnv, type Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * Serves the on-device reader (Tesseract.js worker, engine, English data) from this app at /ocr, in
 * development and in the build, so no photo is ever read with code from another server.
 */
function ocrAssets(): Plugin {
  const require = createRequire(import.meta.url);
  const core = dirname(require.resolve('tesseract.js-core/package.json'));
  const files = [
    require.resolve('tesseract.js/dist/worker.min.js'),
    // One of the three is loaded, whichever the phone supports.
    ...['relaxedsimd-lstm', 'simd-lstm', 'lstm'].map((kind) => join(core, `tesseract-core-${kind}.wasm.js`)),
    join(dirname(require.resolve('@tesseract.js-data/eng/package.json')), '4.0.0_best_int/eng.traineddata.gz'),
  ];
  return {
    name: 'carevault-ocr-assets',
    configureServer(server) {
      server.middlewares.use('/ocr', (req, res, next) => {
        const file = files.find((f) => `/${basename(f)}` === (req.url ?? '').split('?')[0]);
        if (!file) return next();
        res.setHeader('content-type', file.endsWith('.js') ? 'text/javascript' : 'application/octet-stream');
        createReadStream(file).pipe(res);
      });
    },
    generateBundle() {
      for (const file of files) this.emitFile({ type: 'asset', fileName: `ocr/${basename(file)}`, source: readFileSync(file) });
    },
  };
}

// FROZEN after Phase 0. Request changes in docs/contract-requests-<side>.md.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const serverPort = env.PORT || '8787';

  return {
    plugins: [
      react(),
      tailwindcss(),
      ocrAssets(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon.svg', 'lakeside.webp'],
        manifest: {
          name: 'CareVault',
          short_name: 'CareVault',
          description: 'A family health passport for medicines and medical records.',
          theme_color: '#086C56',
          background_color: '#F6F8F5',
          display: 'standalone',
          start_url: '/',
          icons: [
            { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
            { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
            { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          // App shell only: the sample documents, the on-device reader (about 7 MB) and the on-device
          // model's code (WebLLM, about 12 MB, only after the user turns it on) load on demand.
          globPatterns: ['**/*.{js,mjs,css,html,svg,png,ico,woff2}'],
          globIgnores: ['ocr/**', 'assets/webllm-*.js', 'assets/localModelWorker-*.js'],
          navigateFallbackDenylist: [/^\/api\//, /^\/ocr\//],
          // Dose reminders by push (public/push-sw.js): the fixed words, and opening the app on a tap.
          importScripts: ['push-sw.js'],
          // Once the reader was loaded it stays on the device, so photos are read offline too.
          runtimeCaching: [
            {
              urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/ocr/'),
              handler: 'CacheFirst',
              options: { cacheName: 'carevault-ocr', expiration: { maxEntries: 8 } },
            },
            // The same for the on-device model's code (its weights are kept by WebLLM itself).
            {
              urlPattern: ({ url, sameOrigin }) => sameOrigin && /^\/assets\/(webllm|localModelWorker)-/.test(url.pathname),
              handler: 'CacheFirst',
              options: { cacheName: 'carevault-local-model', expiration: { maxEntries: 4 } },
            },
          ],
        },
      }),
    ],
    server: {
      proxy: {
        '/api': { target: `http://localhost:${serverPort}`, changeOrigin: true },
      },
    },
    test: {
      environment: 'jsdom',
      css: { include: [/ui\/styles\/index\.css/] },
      include: ['src/**/*.test.{ts,tsx}', 'server/**/*.test.ts'],
      setupFiles: ['./src/test/setup.ts'],
    },
  };
});
