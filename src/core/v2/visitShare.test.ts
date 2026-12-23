// @vitest-environment node
// A visit share through the real services: the chosen reports are frozen with the passport,
// encrypted on the device, measured exactly against the server's limit, and opened again.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDS } from '../../contract/fixtures/sampleCase';
import type { CareVaultServices } from '../../contract/services';
import type { ServiceError } from '../../contract/types';
import { defaultReportIds, MAX_SHARE_CHARS, shareableReports } from '../../contract/visitShare';
import { MAX_CIPHERTEXT_CHARS } from '../../../server/share';
import { createRealServicesV2 } from './createRealServicesV2';
import { CareVaultDbV2 } from './db/schema';

let counter = 0;
let db: CareVaultDbV2;
let services: CareVaultServices;
/** What the fake server received, by link id. */
let stored: Map<string, { ciphertext: string; iv: string; expiresAt: string }>;

const TODAY = '2026-11-14';

beforeEach(async () => {
  counter += 1;
  db = new CareVaultDbV2(`visit-share-test-${counter}`);
  stored = new Map();
  let ids = 0;
  // The share server: keeps ciphertext only, with the real size limit.
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    const path = String(url);
    if (path === '/api/share' && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as { ciphertext: string; iv: string; expiresAt: string };
      if (body.ciphertext.length > MAX_CIPHERTEXT_CHARS) return Response.json({ error: 'too large' }, { status: 413 });
      const id = `00000000-0000-4000-8000-${String((ids += 1)).padStart(12, '0')}`;
      stored.set(id, body);
      return Response.json({ id, revokeToken: 'token', expiresAt: body.expiresAt }, { status: 201 });
    }
    // GET for the page, POST .../open for View passport: an ordinary link answers both alike.
    const m = path.match(/^\/api\/share\/([^/]+)(\/open)?$/);
    if (m && (m[2] ? init?.method === 'POST' : !init?.method || init.method === 'GET')) {
      const row = stored.get(decodeURIComponent(m[1]));
      return row ? Response.json({ ciphertext: row.ciphertext, iv: row.iv }) : Response.json({ error: 'missing' }, { status: 404 });
    }
    return Response.json({ error: 'not found' }, { status: 404 });
  });
  let n = 0;
  services = createRealServicesV2({ db, now: () => new Date('2026-11-14T09:00:00+05:30'), newId: () => `id-${(n += 1)}`, fetch: fetcher as unknown as typeof fetch });
  await services.profiles.loadSampleProfile();
});

afterEach(async () => {
  db.close();
  await db.delete();
});

const keyOf = (url: string) => url.slice(url.indexOf('#') + 1);

describe('a visit share', () => {
  it('the server limit and the one checked on the device are the same', () => {
    expect(MAX_SHARE_CHARS).toBe(MAX_CIPHERTEXT_CHARS);
  });

  it('freezes the chosen reports with the passport, and opens them again', async () => {
    const documents = await services.documents.list(IDS.ramesh);
    const chosen = defaultReportIds(documents, TODAY);
    expect(chosen.length).toBeGreaterThan(0);
    const snap = await services.passport.snapshot(IDS.ramesh, 'share');
    const link = await services.sharing.create(snap.id, 24, chosen);

    const opened = await services.sharing.open(link.id, keyOf(link.url));
    expect(opened.passport.patientName).toBe('Ramesh Iyer');
    expect(opened.reports!.map((r) => r.documentId)).toEqual(shareableReports(documents).filter((d) => chosen.includes(d.id)).map((d) => d.id));
    // Each report as read: lab values that were checked, prescription lines; never the file.
    const lab = opened.reports!.find((r) => r.kind === 'lab_report' && r.results.length > 0);
    expect(lab).toBeDefined();
    expect(lab!.results[0]).toEqual(expect.objectContaining({ analyte: expect.any(String), value: expect.any(Number), unit: expect.any(String) }));
    const rx = opened.reports!.find((r) => r.kind === 'prescription');
    expect(rx?.medicines.length).toBeGreaterThan(0);
    expect(rx?.by).toMatch(/^Dr\./);
    expect(JSON.stringify(opened.reports)).not.toMatch(/sha256|mimeType|blob/);

    // Frozen: a result added afterwards is not in the link.
    await services.labs.add(IDS.ramesh, lab!.documentId, { analyte: 'Added later', value: 1, unit: 'mg/dL' });
    const again = await services.sharing.open(link.id, keyOf(link.url));
    expect(again.reports!.flatMap((r) => r.results.map((v) => v.analyte))).not.toContain('Added later');
  });

  it('a value printed as a limit reaches the doctor with its qualifier', async () => {
    const documents = await services.documents.list(IDS.ramesh);
    const chosen = defaultReportIds(documents, TODAY);
    const report = documents.find((d) => chosen.includes(d.id) && d.kind === 'lab_report')!;
    await services.labs.add(IDS.ramesh, report.id, { analyte: 'T3', value: 8, qualifier: '>', unit: 'ng/mL', referenceText: '0.60 - 1.81' });
    const snap = await services.passport.snapshot(IDS.ramesh, 'share');
    const link = await services.sharing.create(snap.id, 24, chosen);
    const opened = await services.sharing.open(link.id, keyOf(link.url));
    const results = opened.reports!.find((r) => r.documentId === report.id)!.results;
    expect(results.find((v) => v.analyte === 'T3')).toMatchObject({ value: 8, qualifier: '>' });
    expect(results.filter((v) => v.analyte !== 'T3').every((v) => v.qualifier === null)).toBe(true);
  });

  it('measures exactly the ciphertext the server receives', async () => {
    const documents = await services.documents.list(IDS.ramesh);
    const ids = shareableReports(documents).map((d) => d.id);
    const snap = await services.passport.snapshot(IDS.ramesh, 'share');
    const size = await services.sharing.measure(snap.id, ids);
    expect(size).toEqual({ chars: expect.any(Number), limit: MAX_SHARE_CHARS, reports: ids.length });
    const link = await services.sharing.create(snap.id, 24, ids);
    expect(stored.get(link.id)!.ciphertext.length).toBe(size.chars);
    // Fewer reports, a smaller link.
    expect((await services.sharing.measure(snap.id, ids.slice(1))).chars).toBeLessThan(size.chars);
  });

  it('a link too large for the server is refused on the device, before anything is sent', async () => {
    const documents = await services.documents.list(IDS.ramesh);
    const lab = shareableReports(documents).find((d) => d.kind === 'lab_report')!;
    const long = 'x'.repeat(400);
    for (let i = 0; i < 450; i += 1) await services.labs.add(IDS.ramesh, lab.id, { analyte: `Test ${i} ${long}`, value: i, unit: 'mg/dL' });
    const snap = await services.passport.snapshot(IDS.ramesh, 'share');
    const size = await services.sharing.measure(snap.id, [lab.id]);
    expect(size.chars).toBeGreaterThan(size.limit);
    const sent = stored.size;
    const error = await services.sharing.create(snap.id, 24, [lab.id]).catch((e: ServiceError) => e);
    expect((error as ServiceError).message).toMatch(/too large for one link.*Remove some reports/);
    expect(stored.size).toBe(sent);
    // Without that report it fits.
    await expect(services.sharing.create(snap.id, 24, [])).resolves.toMatchObject({ snapshotId: snap.id });
  }, 30_000);

  it('a share is recorded only once a link is made from the copy', async () => {
    const snap = await services.passport.snapshot(IDS.ramesh, 'share');
    expect(await services.passport.snapshots(IDS.ramesh)).toEqual([]);
    // The same passport printed: the unused copy becomes the printed one.
    expect(await services.passport.snapshot(IDS.ramesh, 'print')).toMatchObject({ id: snap.id, reason: 'print' });
    expect((await services.passport.snapshots(IDS.ramesh)).map((x) => x.reason)).toEqual(['print']);

    const shared = await services.passport.snapshot(IDS.ramesh, 'share');
    expect(shared.id).toBe(snap.id); // identical passport: the printed copy is reused, and stays printed
    await services.sharing.create(shared.id, 24, []);
    expect((await services.passport.snapshots(IDS.ramesh)).map((x) => x.id)).toEqual([snap.id]);
  });

  it('lasts at most 1 day', async () => {
    const snap = await services.passport.snapshot(IDS.ramesh, 'share');
    for (const hours of [1, 24]) {
      const link = await services.sharing.create(snap.id, hours, []);
      expect(Date.parse(link.expiresAt) - Date.parse('2026-11-14T09:00:00+05:30')).toBe(hours * 3_600_000);
    }
    for (const days of [3, 7]) {
      await expect(services.sharing.create(snap.id, days * 24, [])).rejects.toMatchObject({ code: 'unknown', message: 'A link can last from 10 minutes to 1 day.' });
    }
  });

  it('a link made without reports opens as the passport alone', async () => {
    const snap = await services.passport.snapshot(IDS.ramesh, 'share');
    const link = await services.sharing.create(snap.id, 24);
    expect((await services.sharing.open(link.id, keyOf(link.url))).reports).toBeNull();
    expect(await services.sharing.preview(link.id, keyOf(link.url))).toMatchObject({ kind: 'passport', shared: { id: snap.id, reports: null } });
  });
});
