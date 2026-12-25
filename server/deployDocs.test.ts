// @vitest-environment node
// DEPLOY.md says what turns on each answer of /api/health. This keeps that table complete: a field
// added to health without a row here fails, and so does a setting the table names that no server
// file reads.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createApp } from './index.ts';

const deploy = readFileSync('DEPLOY.md', 'utf8');
const table = deploy.split('## What each /api/health answer needs')[1]?.split('\n## ')[0] ?? '';
const serverSource = readdirSync('server').filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
  .map((f) => readFileSync(`server/${f}`, 'utf8')).join('\n');

describe('DEPLOY.md: what each health answer needs', () => {
  it('has a row for every field /api/health returns', async () => {
    expect(table).not.toBe('');
    const app = createApp({ extractor: null, shareStore: null, staticRoot: null });
    const fields = Object.keys(await (await app.request('/api/health')).json()).filter((k) => k !== 'ok');
    for (const field of fields) expect(table, field).toContain(`\`${field}\``);
  });

  it('names only settings the server reads', () => {
    const settings = [...table.matchAll(/`([A-Z][A-Z0-9_]{3,})(?:=[^`]*)?`/g)].map((m) => m[1]);
    expect(settings.length).toBeGreaterThan(5);
    for (const name of new Set(settings)) expect(serverSource, name).toMatch(new RegExp(`\\b${name}\\b`));
  });

  it('gives the grant that the live delete needed', () => {
    expect(table).toContain('grant select, insert, update, delete on table shares to service_role;');
  });
});
