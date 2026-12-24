// Shared Vitest setup (jsdom). Frozen with vite.config.ts.
// Core tests that need IndexedDB import 'fake-indexeddb/auto' themselves.
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// npm run test:encrypted: every row the core stores is sealed with a key of its database's own
// (vault/vault.ts), so the core tests also run with the records encrypted.
if (process.env.CAREVAULT_TEST_ENCRYPTED === '1') globalThis.__carevaultSealAll = true;

afterEach(() => {
  cleanup();
});
