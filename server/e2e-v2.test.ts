// @vitest-environment node
// End to end, v2: the real v2 services on one "phone", the real server routes, and a second
// "browser" that only has the link. The share store is in memory, as in e2e.test.ts.
import { shareableReports } from '../src/contract/visitShare';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { IDS } from '../src/contract/fixtures/sampleCase.ts';
import type { Passport as PassportV1 } from '../src/contract/v1Data.ts';
import type { CareVaultServices } from '../src/contract/services.ts';
import type { PassportSnapshot, ServiceError } from '../src/contract/types.ts';
import { decryptJson, encryptJson } from '../src/core/share/crypto.ts';
import { createRealServicesV2 } from '../src/core/v2/createRealServicesV2.ts';
import { CareVaultDbV2 } from '../src/core/v2/db/schema.ts';
import { MESSAGES } from '../src/core/v2/share/client.ts';
import { createApp, type AppOptions } from './index.ts';
import type { ShareRow, ShareStore } from './share.ts';

function memoryStore(): ShareStore & { rows: ShareRow[] } {
  const rows: ShareRow[] = [];
  let n = 0;
  return {
    rows,
    async create(row) {
      const id = `00000000-0000-4000-8000-${String((n += 1)).padStart(12, '0')}`;
      rows.push({ ...row, id, revoked: false });
      return id;
    },
    get: async (id) => rows.find((r) => r.id === id) ?? null,
    async revoke(id) {
      const row = rows.find((r) => r.id === id);
      if (row) row.revoked = true;
    },
    ping: async () => true,
    openTracking: async () => true,
    async markOpened(id, at) {
      const row = rows.find((r) => r.id === id);
      if (!row || row.opened_at) return 'already_opened';
      row.opened_at = at;
      return 'marked';
    },
  };
}

let counter = 0;
let clock: Date;
let store: ReturnType<typeof memoryStore>;
let fetchVia: typeof fetch;
let phoneDb: CareVaultDbV2;
let otherDb: CareVaultDbV2;
let phone: CareVaultServices;
let doctor: CareVaultServices;

/** Makes a link exactly as the v1 app did: a bare v1 passport, encrypted on the device, posted as ciphertext. */
async function uploadAsV1(payload: unknown, expiresAt: string, fetcher: typeof fetch): Promise<{ id: string; key: string }> {
  const { key, ...sealed } = await encryptJson(payload);
  const response = await fetcher('/api/share', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...sealed, expiresAt }) });
  const { id } = (await response.json()) as { id: string };
  return { id, key };
}

const codeOf = (promise: Promise<unknown>) => promise.then(() => 'resolved', (e: ServiceError) => e.code);
const linkParts = (url: string) => {
  const parsed = new URL(url);
  return { id: parsed.pathname.split('/').pop()!, key: parsed.hash.slice(1) };
};

function servicesOn(db: CareVaultDbV2, shareStore: ShareStore | null = store, over: Partial<AppOptions> = {}) {
  const app = createApp({ extractor: null, shareStore, now: () => clock, rateLimit: 1000, staticRoot: null, ...over });
  fetchVia = async (input, init) => app.request(String(input), init);
  return createRealServicesV2({ db, now: () => clock, fetch: fetchVia, origin: () => 'https://carevault.example', backupIterations: 1000 });
}

beforeEach(async () => {
  counter += 1;
  clock = new Date('2026-11-14T10:00:00.000Z');
  store = memoryStore();
  phoneDb = new CareVaultDbV2(`e2e-v2-phone-${counter}`);
  otherDb = new CareVaultDbV2(`e2e-v2-other-${counter}`);
  phone = servicesOn(phoneDb);
  doctor = servicesOn(otherDb);
  await phone.profiles.loadSampleProfile();
});

afterEach(async () => {
  phoneDb.close();
  otherDb.close();
  await phoneDb.delete();
  await otherDb.delete();
});

describe('sharing a snapshot, end to end', () => {
  it('the doctor opens exactly the snapshot that was shared; the server only ever saw ciphertext', async () => {
    const snapshot = await phone.passport.snapshot(IDS.ramesh, 'share');
    const link = await phone.sharing.create(snapshot.id, 24);
    expect(link).toMatchObject({ profileId: IDS.ramesh, snapshotId: snapshot.id, revoked: false, createdAt: clock.toISOString(), expiresAt: '2026-11-15T10:00:00.000Z' });
    expect(link.url).toMatch(/^https:\/\/carevault\.example\/share\/[0-9a-f-]+#[A-Za-z0-9_-]{43}$/);
    expect(link).not.toHaveProperty('revokeToken');

    const { id, key } = linkParts(link.url);
    // An ordinary link: the page shows the passport straight away.
    expect(await doctor.sharing.preview(id, key)).toEqual({ kind: 'passport', shared: { ...snapshot, reports: null } });
    expect(await doctor.sharing.open(id, key)).toEqual({ ...snapshot, reports: null });
    // What the server stores is the versioned payload, encrypted.
    const row = store.rows[0];
    expect(row.ciphertext).not.toContain('Ramesh');
    expect(await decryptJson({ ciphertext: row.ciphertext, iv: row.iv }, key)).toEqual({ v: 2, snapshot });
  });

  it('a visit share carries the chosen reports, frozen and encrypted; the doctor opens them', async () => {
    const snapshot = await phone.passport.snapshot(IDS.ramesh, 'share');
    const reports = shareableReports(await phone.documents.list(IDS.ramesh)).map((d) => d.id);
    const link = await phone.sharing.create(snapshot.id, 24, reports);
    const { id, key } = linkParts(link.url);
    const opened = await doctor.sharing.open(id, key);
    expect(opened.passport).toEqual(snapshot.passport);
    expect(opened.reports!.map((r) => r.documentId)).toEqual(reports);
    const row = store.rows.at(-1)!;
    expect(row.ciphertext).not.toMatch(/Ramesh|Lipid/);
    expect(await decryptJson({ ciphertext: row.ciphertext, iv: row.iv }, key)).toMatchObject({ v: 3, snapshot, reports: opened.reports });
  });

  it('the doctor sees the lines of a prescription that nobody has checked yet', async () => {
    const { record } = await phone.documents.add(IDS.ramesh, new File(['%PDF-1.4 x'], 'rx.pdf', { type: 'application/pdf' }), { source: 'upload', title: 'Heart prescription' });
    await phone.documents.update(record.id, { kind: 'prescription', clinicalDate: '2026-11-13' });
    await phoneDb.fieldEvidence.put({
      id: 'ev', documentId: record.id, profileId: IDS.ramesh, lineIndex: 0, ingredientIndex: null, field: 'strength', value: null, raw: '7? mg',
      source: 'ocr', status: 'review_required', confidence: 0.4, page: 1, sourceBox: null, reason: 'unclear digits', normalised: false, correctedFrom: null, reviewedAt: null,
    } as never);
    await phone.prescriptions.save(record.id, IDS.prescribers.rao, [{ lineIndex: 0, productName: 'Aspirin 7? mg', ingredients: [], form: 'tablet', dosesPerDay: 1, instruction: '', warnings: [] }]);
    const snapshot = await phone.passport.snapshot(IDS.ramesh, 'share');
    expect(snapshot.passport.unresolved).toHaveLength(1);
    const { id, key } = linkParts((await phone.sharing.create(snapshot.id, 2)).url);
    expect((await doctor.sharing.open(id, key)).passport.unresolved).toEqual(snapshot.passport.unresolved);
  });

  it('a later routine change never alters what the link shows', async () => {
    const snapshot = await phone.passport.snapshot(IDS.ramesh, 'share');
    const link = await phone.sharing.create(snapshot.id, 1);
    await phone.routine.setStatus(IDS.medicines.amlodipine10, 'stopped');
    const { id, key } = linkParts(link.url);
    const opened = await doctor.sharing.open(id, key);
    expect(opened.passport.currentMedicines.map((m) => m.productName)).toContain('Amlodipine 10 mg');
  });

  it('expiry, revoke and a wrong key', async () => {
    const snapshot = await phone.passport.snapshot(IDS.ramesh, 'share');
    const link = await phone.sharing.create(snapshot.id, 2);
    const { id, key } = linkParts(link.url);

    expect(await codeOf(doctor.sharing.open(id, 'A'.repeat(43)))).toBe('unknown');
    expect((await doctor.sharing.open(id, 'A'.repeat(43)).catch((e: Error) => e)).message).toBe(MESSAGES.wrongKey);
    expect(await codeOf(doctor.sharing.open('00000000-0000-4000-8000-999999999999', key))).toBe('not_found');

    clock = new Date('2026-11-14T12:00:01.000Z');
    expect(await codeOf(doctor.sharing.open(id, key))).toBe('expired');

    clock = new Date('2026-11-14T10:30:00.000Z');
    await phone.sharing.revoke(link.id);
    expect(await codeOf(doctor.sharing.open(id, key))).toBe('revoked');
    expect((await phone.sharing.list(IDS.ramesh))[0].revoked).toBe(true);
    // Revoking twice is fine.
    await phone.sharing.revoke(link.id);
    expect(await codeOf(phone.sharing.revoke('nope'))).toBe('not_found');
  });

  it('an open-once link opens once; the phone then shows when it was opened', async () => {
    const snapshot = await phone.passport.snapshot(IDS.ramesh, 'share');
    const link = await phone.sharing.create(snapshot.id, 0.5, [], { once: true });
    expect(link).toMatchObject({ once: true, openedAt: null });
    expect((await phone.settings.get()).shareOpenOnce).toBe(true);
    const { id, key } = linkParts(link.url);
    clock = new Date('2026-11-14T10:01:00.000Z');
    // A chat app fetching the link for its preview card, and the doctor loading the page: neither uses it up.
    expect(await doctor.sharing.preview(id, key)).toEqual({ kind: 'open_once', expiresAt: '2026-11-14T10:30:00.000Z' });
    expect(await doctor.sharing.preview(id, key)).toEqual({ kind: 'open_once', expiresAt: '2026-11-14T10:30:00.000Z' });
    expect((await phone.sharing.list(IDS.ramesh))[0].openedAt).toBeNull();
    // View passport.
    clock = new Date('2026-11-14T10:03:00.000Z');
    expect((await doctor.sharing.open(id, key)).id).toBe(snapshot.id);
    expect(await codeOf(doctor.sharing.open(id, key))).toBe('expired');
    expect((await doctor.sharing.preview(id, key).catch((e: Error) => e)).message).toBe(MESSAGES.used);
    const [listed] = await phone.sharing.list(IDS.ramesh);
    expect(listed).toMatchObject({ id: link.id, once: true, openedAt: '2026-11-14T10:03:00.000Z' });
  });

  it('the activity log lists the link made and its first opening, without its key or revoke token', async () => {
    const snapshot = await phone.passport.snapshot(IDS.ramesh, 'share');
    const link = await phone.sharing.create(snapshot.id, 1, [], { once: true });
    const { id, key } = linkParts(link.url);
    await doctor.sharing.open(id, key);
    await phone.sharing.list(IDS.ramesh);
    await phone.sharing.list(IDS.ramesh);
    const log = await phone.activity.list();
    expect(log.map((e) => [e.kind, e.profileId, e.once, e.ok])).toEqual([['share_opened', IDS.ramesh, true, true], ['share_created', IDS.ramesh, true, true]]);
    const text = JSON.stringify(log);
    expect(text).not.toContain(key);
    expect(text).not.toContain(id);
    expect(text).not.toContain((await phoneDb.shares.get(link.id))!.revokeToken);
    // The doctor's device logs nothing: opening a link sends nothing of theirs.
    expect(await doctor.activity.list()).toEqual([]);
  });

  it('lifetimes from 10 minutes to 1 day only', async () => {
    const snapshot = await phone.passport.snapshot(IDS.ramesh, 'share');
    expect((await phone.sharing.create(snapshot.id, 10 / 60)).expiresAt).toBe('2026-11-14T10:10:00.000Z');
    for (const hours of [0, 0.1, 25, 24 * 3, 24 * 7, Number.NaN]) expect(await codeOf(phone.sharing.create(snapshot.id, hours)), String(hours)).toBe('unknown');
    expect((await phone.sharing.create(snapshot.id, 24)).expiresAt).toBe('2026-11-15T10:00:00.000Z');
    expect(await codeOf(phone.sharing.create('nope', 1))).toBe('not_found');
    expect(store.rows).toHaveLength(2);
  });

  it("two profiles with links: neither sees the other's, and v1 links are listed only as unowned", async () => {
    const ramesh = await phone.sharing.create((await phone.passport.snapshot(IDS.ramesh, 'share')).id, 1);
    clock = new Date('2026-11-14T10:05:00.000Z');
    const lakshmi = await phone.sharing.create((await phone.passport.snapshot(IDS.lakshmi, 'share')).id, 1);
    const ramesh2 = await phone.sharing.create((await phone.passport.snapshot(IDS.ramesh, 'share')).id, 3);
    await phoneDb.shares.put({ id: 'v1-link', profileId: null, snapshotId: null, url: 'https://carevault.example/share/v1-link#k', createdAt: null, expiresAt: '2026-11-16T10:00:00.000Z', revoked: false, revokeToken: 'secret' });

    expect((await phone.sharing.list(IDS.ramesh)).map((l) => l.id)).toEqual([ramesh2.id, ramesh.id]);
    expect((await phone.sharing.list(IDS.lakshmi)).map((l) => l.id)).toEqual([lakshmi.id]);
    const unowned = await phone.sharing.listUnowned();
    expect(unowned).toEqual([{ id: 'v1-link', profileId: null, snapshotId: null, url: 'https://carevault.example/share/v1-link#k', createdAt: null, expiresAt: '2026-11-16T10:00:00.000Z', revoked: false, once: false, openedAt: null }]);
    expect(await codeOf(phone.sharing.list('nope'))).toBe('not_found');
  });

  it('a link made by v1 still opens, wrapped as a snapshot', async () => {
    const v1: PassportV1 = {
      patientName: 'Ramesh Iyer', patientAge: 71, preparedBy: 'Anjali Iyer, daughter', preparedOn: '2026-11-10',
      visitAt: '2026-11-18T10:30:00+05:30', prescriberName: 'Dr. Kavita Rao', prescriberSpecialty: 'Cardiology',
      currentMedicines: [{ productName: 'Amlodipine 10 mg', instruction: '1 tablet, morning', prescriberName: 'Dr. Kavita Rao' }],
      changesSince: '2026-10-28',
      changes: [{ kind: 'added', text: 'Rosuvastatin 10 mg' }, { kind: 'changed', text: 'Amlodipine 5 mg to 10 mg' }, { kind: 'unconfirmed', text: 'Atorvastatin 10 mg' }],
      flags: ['Dolo 650 and Crocin Advance 500 both contain paracetamol.'],
      documents: [{ title: 'Lipid profile', documentDate: '2026-11-12' }],
      questions: ['Does Rosuvastatin replace Atorvastatin?'],
    };
    const made = await uploadAsV1(v1, '2026-11-15T10:00:00.000Z', fetchVia);
    const opened: PassportSnapshot = await doctor.sharing.open(made.id, made.key);
    expect(opened).toMatchObject({ id: made.id, profileId: '', reason: 'share', revision: 0 });
    expect(opened.passport).toMatchObject({
      patientName: 'Ramesh Iyer', preparedOn: '2026-11-10',
      visit: { at: '2026-11-18T10:30:00+05:30', prescriberName: 'Dr. Kavita Rao', specialty: 'Cardiology' },
      currentMedicines: [{ productName: 'Amlodipine 10 mg', instruction: '1 tablet, morning', prescriberName: 'Dr. Kavita Rao', ingredientsText: '', source: 'legacy', lastConfirmedOn: null }],
      unconfirmed: [{ productName: 'Atorvastatin 10 mg', reason: 'Not confirmed' }],
      recentChanges: [{ kind: 'started', text: 'Rosuvastatin 10 mg', on: '2026-10-28' }, { kind: 'changed', text: 'Amlodipine 5 mg to 10 mg', on: '2026-10-28' }],
      allergies: { state: 'not_recorded', items: [] },
      documents: [{ title: 'Lipid profile', clinicalDate: '2026-11-12', documentId: '', sha256: '', removedAt: null }],
      questions: ['Does Rosuvastatin replace Atorvastatin?'],
    });
  });

  it('a payload that is neither v2 nor v1 is refused', async () => {
    const made = await uploadAsV1({ hello: 'world' }, '2026-11-15T10:00:00.000Z', fetchVia);
    const error = await doctor.sharing.open(made.id, made.key).catch((e: ServiceError) => e);
    expect(error).toMatchObject({ code: 'unknown', message: MESSAGES.notPassport });
  });

  it('a server without sharing: not_configured, with a message for the caregiver', async () => {
    const off = servicesOn(phoneDb, null);
    const snapshot = await off.passport.snapshot(IDS.ramesh, 'share');
    const error = await off.sharing.create(snapshot.id, 1).catch((e: ServiceError) => e);
    expect(error).toMatchObject({ code: 'not_configured', message: MESSAGES.notConfigured });
    expect(await codeOf(off.sharing.open('00000000-0000-4000-8000-000000000001', 'k'))).toBe('not_configured');
    expect(await phoneDb.shares.count()).toBe(0);
  });

  it('no error message carries a status code', () => {
    for (const message of Object.values(MESSAGES)) expect(message).not.toMatch(/\d{3}/);
  });

  it('past the daily limit, the caregiver reads when to try again, in the server\'s words', async () => {
    const limited = servicesOn(phoneDb, store, { sharesPerDay: 1 });
    const snapshot = await limited.passport.snapshot(IDS.ramesh, 'share');
    await limited.sharing.create(snapshot.id, 1);
    const error = await limited.sharing.create(snapshot.id, 1).catch((e: ServiceError) => e);
    expect(error).toMatchObject({ code: 'network', message: 'Too many links were made today. Please try again tomorrow.' });
    expect(await phoneDb.shares.count()).toBe(1);
  });

  it('offline: a network error, and nothing is stored', async () => {
    const offline = createRealServicesV2({ db: phoneDb, now: () => clock, fetch: (async () => { throw new TypeError('Failed to fetch'); }) as typeof fetch });
    const snapshot = await offline.passport.snapshot(IDS.ramesh, 'share');
    expect(await codeOf(offline.sharing.create(snapshot.id, 1))).toBe('network');
    expect(await phoneDb.shares.count()).toBe(0);
  });
});
