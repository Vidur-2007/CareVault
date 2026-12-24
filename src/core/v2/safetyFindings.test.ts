// @vitest-environment node
// The same safety findings through the real services: the live passport, a saved snapshot, and a
// share link encrypted, stored and opened again. An old link without findings still opens.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDS } from '../../contract/fixtures/sampleCase';
import type { CareVaultServices } from '../../contract/services';
import { passportFindings } from '../../contract/safetyFindings';
import { createRealServicesV2 } from './createRealServicesV2';
import { CareVaultDbV2 } from './db/schema';
import { encryptJson } from '../share/crypto';

const ALLERGY = 'Sulfamethoxazole 800 mg and a recorded allergy';
let counter = 0;
let db: CareVaultDbV2;
let services: CareVaultServices;
let stored: Map<string, { ciphertext: string; iv: string }>;

beforeEach(async () => {
  counter += 1;
  db = new CareVaultDbV2(`safety-findings-test-${counter}`);
  stored = new Map();
  let ids = 0;
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    const path = String(url);
    if (path === '/api/share' && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as { ciphertext: string; iv: string; expiresAt: string };
      const id = `00000000-0000-4000-8000-${String((ids += 1)).padStart(12, '0')}`;
      stored.set(id, body);
      return Response.json({ id, revokeToken: 'token', expiresAt: body.expiresAt }, { status: 201 });
    }
    const m = path.match(/^\/api\/share\/([^/]+)(\/open)?$/);
    if (m) {
      const row = stored.get(decodeURIComponent(m[1]));
      return row ? Response.json({ ciphertext: row.ciphertext, iv: row.iv }) : Response.json({ error: 'missing' }, { status: 404 });
    }
    return Response.json({ error: 'not found' }, { status: 404 });
  });
  let n = 0;
  services = createRealServicesV2({ db, now: () => new Date('2026-11-14T09:00:00+05:30'), newId: () => `id-${(n += 1)}`, fetch: fetcher as unknown as typeof fetch });
  await services.profiles.loadSampleProfile();
  await services.routine.add(IDS.ramesh, {
    productName: 'Sulfamethoxazole 800 mg', ingredients: [{ name: 'sulfamethoxazole', strength: 800, unit: 'mg' }],
    form: 'tablet', dosesPerDay: 2, instruction: '1 tablet, twice a day',
  }, { status: 'taking', source: 'caregiver_reported', documentId: null });
});

afterEach(async () => {
  db.close();
  await db.delete();
});

const keyOf = (url: string) => url.slice(url.indexOf('#') + 1);
const kinds = (titles: { kind: string; title: string }[]) => titles.map((f) => `${f.kind}: ${f.title}`);

describe('safety findings through the real services', () => {
  it('the live passport, Home and Possible conflicts have the same findings, the allergy conflict first', async () => {
    const live = await services.passport.live(IDS.ramesh);
    const findings = live.findings ?? [];
    expect(kinds(findings)).toEqual([
      `allergy: ${ALLERGY}`,
      expect.stringMatching(/^duplicate: Paracetamol in /),
      expect.stringMatching(/^caution: .*two statins$/),
    ]);
    const attention = (await services.attention.list(IDS.ramesh))
      .filter((a) => ['allergy_match', 'possible_duplicate_ingredient', 'medicine_caution'].includes(a.kind));
    expect(attention.map((a) => a.title)).toEqual(findings.map((f) => f.title));
    expect(findings[2].source?.name).toBe('WHO ATC classification');
  });

  it('a share link carries the findings to the shared page', async () => {
    const snap = await services.passport.snapshot(IDS.ramesh, 'share');
    const link = await services.sharing.create(snap.id, 2);
    const opened = await services.sharing.open(link.id, keyOf(link.url));
    expect(opened.passport.findings).toEqual(snap.passport.findings);
    expect(passportFindings(opened.passport)[0]).toMatchObject({ kind: 'allergy', title: ALLERGY });
  });

  it('an old link, frozen before findings were recorded, still opens and shows its flags', async () => {
    const snap = await services.passport.snapshot(IDS.ramesh, 'share');
    const old = { ...snap.passport };
    delete old.findings;
    const { key, ...sealed } = await encryptJson({ v: 2, snapshot: { ...snap, passport: old } });
    stored.set('00000000-0000-4000-8000-0000000000aa', sealed);
    const opened = await services.sharing.open('00000000-0000-4000-8000-0000000000aa', key);
    expect(opened.passport.findings).toBeUndefined();
    expect(passportFindings(opened.passport).map((f) => f.title)).toEqual(old.flags);
  });
});
