// Runs the core tests with every stored row sealed (src/test/setup.ts): npm run test:encrypted.
import { spawnSync } from 'node:child_process';

const result = spawnSync('npx', ['vitest', 'run', 'src/core', ...process.argv.slice(2)], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, CAREVAULT_TEST_ENCRYPTED: '1' },
});
process.exit(result.status ?? 1);
