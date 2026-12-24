// @vitest-environment node
// Node's Blob survives IndexedDB's structured clone; jsdom's does not.
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IDS, SAMPLE_TODAY, sampleCase } from '../../../contract/fixtures/sampleCase';
import { IDS as V1_IDS, sampleDocuments as v1Documents, sampleMedicines as v1Medicines } from '../db/v1SampleCase';
import type { ServiceError } from '../../../contract/types';
import { createChangeNotifier } from '../../db/events';
import { createReposV2, type ReposV2 } from '../db/repos';
import { CareVaultDbV2, TABLE_NAMES_V2 } from '../db/schema';
import { loadSampleProfiles } from '../db/seed';
import { BACKUP_MIME_TYPE, exportBackupV2, importBackupV2, MAX_PBKDF2_ITERATIONS, payloadToV2, PBKDF2_ITERATIONS, sealBackupV2 } from './backup';
import { findBrokenReference } from './shape';

const FAST = { iterations: 1000 };
let counter = 0;
const open: { close(): void; delete(): Promise<void> }[] = [];

function freshV2(): ReposV2 {
  const db = new CareVaultDbV2(`backup-v2-test-${(counter += 1)}`);
  open.push(db);
  return createReposV2(db, createChangeNotifier());
}

afterEach(async () => {
  for (const db of open.splice(0)) {
    db.close();
    await db.delete();
  }
});

/** Every table and file, for comparing two databases. */
async function dump(repos: ReposV2) {
  const tables: Record<string, unknown[]> = {};
  // As put: sealed rows differ on every write (a fresh IV), so they are opened first.
  const all = await repos.snapshot();
  for (const name of TABLE_NAMES_V2) {
    if (name === 'files') continue;
    tables[name] = all[name].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  }
  const files = await Promise.all(
    (await repos.files.all()).map(async (f) => [f.id, f.blob.type, await f.blob.text()]),
  );
  return { tables, files: files.sort() };
}

async function populated(): Promise<ReposV2> {
  const repos = freshV2();
  await loadSampleProfiles(repos, SAMPLE_TODAY);
  await repos.files.put(IDS.documents.ecg, new Blob(['%PDF-1.4 ecg'], { type: 'application/pdf' }));
  await repos.fieldEvidence.put({
    id: 'f1', profileId: IDS.ramesh, documentId: IDS.documents.lipidProfile, field: 'document_date', lineIndex: null,
    ingredientIndex: null, page: 1, raw: '12/11/2026', value: '2026-11-12', status: 'user_confirmed', reasons: [],
    source: 'ocr', confidence: 0.93, region: null, reviewedAt: '2026-11-13T09:00:00+05:30',
  });
  await repos.snapshots.put({ id: 's1', profileId: IDS.ramesh, createdAt: '2026-11-14T09:00:00+05:30', reason: 'print', passport: { profileId: IDS.ramesh, patientName: 'Ramesh Iyer' } as never, revision: 1 });
  await repos.shares.bulkPut([
    { id: 'share-1', profileId: IDS.ramesh, snapshotId: 's1', url: 'https://x/share/share-1#k', createdAt: '2026-11-14T09:00:00+05:30', expiresAt: '2026-11-14T11:00:00+05:30', revoked: false, revokeToken: 'token-1' },
    { id: 'share-v1', profileId: null, snapshotId: null, url: 'https://x/share/share-v1#k', createdAt: null, expiresAt: '2026-11-15T00:00:00Z', revoked: false, revokeToken: 'token-v1' },
  ]);
  await repos.gmailImports.put({ profileId: IDS.ramesh, messageId: 'm', attachmentId: 'a', documentId: IDS.documents.hba1c, importedAt: '2026-11-12T20:06:00+05:30' });
  await repos.routineRevision.bump(IDS.ramesh);
  await repos.settings.set('cloudReadingAllowed', true);
  return repos;
}

const codeOf = (promise: Promise<unknown>) => promise.then(() => 'resolved', (e: ServiceError) => e.code);

describe('backup v2', () => {
  it('round trip: a clean device ends up with exactly the same tables and files', async () => {
    const source = await populated();
    const backup = await exportBackupV2(source, 'correct horse 42', FAST);
    expect(backup.type).toBe(BACKUP_MIME_TYPE);
    const header = JSON.parse((await backup.text()).split('\n')[0]);
    expect(header).toMatchObject({ format: 'carevault-backup', version: 3, kdf: 'PBKDF2-HMAC-SHA256', iterations: 1000 });
    expect(await backup.text()).not.toContain('Ramesh');

    const target = freshV2();
    await target.profiles.put({ ...sampleCase.profiles[1], id: 'someone-else', name: 'To be replaced' });
    await importBackupV2(target, backup, 'correct horse 42', FAST);
    // The file itself is now the last backup; everything else is the same.
    expect(await target.settings.get('lastBackupAt')).toEqual(expect.any(String));
    await target.settings.delete('lastBackupAt');
    expect(await dump(target)).toEqual(await dump(source));
    expect(await target.routineRevision.get(IDS.ramesh)).toBe(1);
    expect((await target.shares.get('share-1'))!.revokeToken).toBe('token-1');
  });

  it('a restored original is typed by its bytes: a crafted file cannot bring back a page that runs in the app', async () => {
    const source = await populated();
    // Written past the repos, as a crafted backup would hold them.
    await source.files.put(IDS.documents.hba1c, new Blob(['<script>steal()</script>'], { type: 'text/html' }));
    await source.files.put(IDS.documents.lipidProfile, new Blob(['<svg onload="steal()"/>'], { type: 'image/svg+xml' }));
    await source.files.put(IDS.documents.ecg, new Blob(['%PDF-1.4 ecg'], { type: 'text/html' }));
    const backup = await exportBackupV2(source, 'a long passphrase', FAST);

    const target = freshV2();
    await importBackupV2(target, backup, 'a long passphrase', FAST);
    expect((await target.files.get(IDS.documents.hba1c))!.type).toBe('application/octet-stream');
    expect((await target.files.get(IDS.documents.lipidProfile))!.type).toBe('application/octet-stream');
    expect((await target.files.get(IDS.documents.ecg))!.type).toBe('application/pdf');
    // The bytes themselves are kept as they were.
    expect(await (await target.files.get(IDS.documents.hba1c))!.text()).toBe('<script>steal()</script>');
  });

  it('reads the default iteration count from OWASP guidance', () => {
    expect(PBKDF2_ITERATIONS).toBe(600_000);
  });

  it('a header asking for other rounds is refused before any key is derived: a crafted file cannot freeze the tab', async () => {
    const backup = await exportBackupV2(await populated(), 'a long passphrase', FAST);
    const bytes = new Uint8Array(await backup.arrayBuffer());
    const newline = bytes.indexOf(0x0a);
    const header = JSON.parse(new TextDecoder().decode(bytes.subarray(0, newline)));
    const body = bytes.subarray(newline + 1);
    const asking = (iterations: number) => new Blob([JSON.stringify({ ...header, iterations }), '\n', body]);
    const derive = vi.spyOn(crypto.subtle, 'deriveKey');
    try {
      for (const rounds of [10_000_000, MAX_PBKDF2_ITERATIONS + 1, 1000, 1, PBKDF2_ITERATIONS - 1]) {
        expect(await codeOf(importBackupV2(freshV2(), asking(rounds), 'a long passphrase'))).toBe('unsupported_file');
      }
      expect(derive).not.toHaveBeenCalled();
    } finally {
      derive.mockRestore();
    }
    // The rounds every version of the app has written, and a later raise up to twice them, are tried.
    expect(MAX_PBKDF2_ITERATIONS).toBe(1_200_000);
    expect(await codeOf(importBackupV2(freshV2(), asking(PBKDF2_ITERATIONS), 'a long passphrase'))).toBe('bad_passphrase');
  });

  it('the header is bound to the ciphertext: a backup whose header was changed does not open', async () => {
    const backup = await exportBackupV2(await populated(), 'a long passphrase', FAST);
    const bytes = new Uint8Array(await backup.arrayBuffer());
    const newline = bytes.indexOf(0x0a);
    const header = JSON.parse(new TextDecoder().decode(bytes.subarray(0, newline)));
    const body = bytes.subarray(newline + 1);
    expect(header.version).toBe(3);
    // The same fields, written differently; and the version lowered to one that was not bound.
    const respaced = new Blob([JSON.stringify(header, null, 1).replace(/\n/g, ''), '\n', body]);
    const lowered = new Blob([JSON.stringify({ ...header, version: 2 }), '\n', body]);
    expect(await codeOf(importBackupV2(freshV2(), respaced, 'a long passphrase', FAST))).toBe('bad_passphrase');
    expect(await codeOf(importBackupV2(freshV2(), lowered, 'a long passphrase', FAST))).toBe('bad_passphrase');
    expect(await codeOf(importBackupV2(freshV2(), new Blob([bytes]), 'a long passphrase', FAST))).toBe('resolved');
  });

  it('rejects an empty passphrase on export', async () => {
    expect(await codeOf(exportBackupV2(freshV2(), ''))).toBe('unknown');
  });

  it('a new backup needs a passphrase of 12 characters; one made before with a shorter one still opens', async () => {
    const source = await populated();
    expect(await codeOf(exportBackupV2(source, 'elevenchars', FAST))).toBe('bad_passphrase');
    expect(await codeOf(exportBackupV2(source, 'twelve chars', FAST))).toBe('resolved');
    // As the app wrote it when 8 characters were enough.
    const older = await sealBackupV2(source, 'eight ch', FAST);
    const target = freshV2();
    await importBackupV2(target, older, 'eight ch', FAST);
    await target.settings.delete('lastBackupAt');
    expect(await dump(target)).toEqual(await dump(source));
  });

  it('keeps the features’ own data (readings, handover notes) and gives it back; an older backup has none', async () => {
    const source = await populated();
    const extras = { readings: { 'carevault.readings.v1.p1': '[{"kind":"bp"}]' }, handoff: { 'carevault.handoff.notes.v1.p1': 'Keys with the neighbour' } };
    const backup = await exportBackupV2(source, 'a long passphrase', { ...FAST, extras });
    // Encrypted with the records: not readable in the file.
    expect(await backup.text()).not.toContain('neighbour');
    expect(await importBackupV2(freshV2(), backup, 'a long passphrase', FAST)).toEqual({ extras });
    expect(await importBackupV2(freshV2(), await exportBackupV2(source, 'a long passphrase', FAST), 'a long passphrase', FAST)).toEqual({ extras: {} });
    const { extras: none } = payloadToV2(2, { exportedAt: '2026-11-14T00:00:00Z', tables: Object.fromEntries(TABLE_NAMES_V2.filter((t) => t !== 'files').map((t) => [t, []])), files: [] });
    expect(none).toBeNull();
  });
});

describe('restoring a v1 backup', () => {
  it('a backup made by the v1 app restores into a clean v2 database, migrated, with nothing lost', async () => {
    // Exported by the v1 app itself (its sample profile, plus an ECG file and a share link), with
    // the passphrase 'old passphrase'. The v1 code is gone; its backups must still restore.
    const fs = (globalThis as unknown as { process: { getBuiltinModule(m: string): { readFileSync(p: string): Uint8Array } } }).process.getBuiltinModule('node:fs');
    const backup = new Blob([fs.readFileSync('src/core/v2/backup/fixtures/v1-app-backup.cvbackup') as BlobPart]);
    expect(JSON.parse((await backup.text()).split('\n')[0]).version).toBe(1);

    const target = freshV2();
    let n = 0;
    await importBackupV2(target, backup, 'old passphrase', { ...FAST, now: () => new Date('2026-11-20T10:00:00Z'), newId: () => `migrated-${(n += 1)}` });

    expect((await target.routine.all()).map((m) => m.id).sort()).toEqual(v1Medicines.map((m) => m.id).sort());
    expect(await target.routine.get(V1_IDS.medicines.atorvastatin10)).toMatchObject({ status: 'uncertain', source: 'legacy', legacyReviewPending: true });
    expect(await target.routine.get(V1_IDS.medicines.pantoprazole40)).toMatchObject({ status: 'stopped', source: 'caregiver_reported' });
    expect((await target.routineEvents.all()).filter((e) => e.type === 'migrated')).toHaveLength(v1Medicines.length);
    expect((await target.documents.all()).map((d) => d.id).sort()).toEqual(v1Documents.map((d) => d.id).sort());
    expect(await (await target.files.get(V1_IDS.documents.ecg))!.text()).toBe('%PDF-1.4 v1 ecg');
    expect(await target.shares.get('v1-share')).toMatchObject({ profileId: null, revokeToken: 'v1-token' });
    expect((await target.visits.get(V1_IDS.visit))!.questions).toHaveLength(2);
    // The v2-only tables are empty, not missing.
    expect(await target.healthEntries.all()).toEqual([]);
  });

  it('a backup made by the v2 app before its header was bound still restores', async () => {
    // Version 2, exported by the app before this change (the sample profiles, an ECG file and a
    // share link), with the passphrase 'old passphrase'.
    const fs = (globalThis as unknown as { process: { getBuiltinModule(m: string): { readFileSync(p: string): Uint8Array } } }).process.getBuiltinModule('node:fs');
    const backup = new Blob([fs.readFileSync('src/core/v2/backup/fixtures/v2-app-backup.cvbackup') as BlobPart]);
    expect(JSON.parse((await backup.text()).split('\n')[0]).version).toBe(2);
    const target = freshV2();
    await importBackupV2(target, backup, 'old passphrase', FAST);
    expect((await target.profiles.all()).map((p) => p.id)).toContain(IDS.ramesh);
    expect(await (await target.files.get(IDS.documents.ecg))!.text()).toBe('%PDF-1.4 v2 ecg');
    expect(await target.shares.get('v2-share')).toMatchObject({ profileId: IDS.ramesh, revokeToken: 'v2-token' });
    expect(await target.settings.get('lastBackupAt')).toBe('2026-12-20T10:00:00.000Z');
  });

  it('lab results in a backup made before qualifiers were recorded restore as ordinary values', () => {
    const tables = Object.fromEntries(TABLE_NAMES_V2.filter((n) => n !== 'files').map((n) => [n, [] as unknown[]]));
    const row = { id: 'l', profileId: IDS.ramesh, documentId: null, analyte: 'HbA1c', analyteKey: 'hba1c', value: 7.3, unit: '%', takenOn: '2026-11-12', status: 'checked' };
    const restored = payloadToV2(2, { exportedAt: 'x', tables: { ...tables, labResults: [row, { ...row, id: 'm', qualifier: '>' }] }, files: [] });
    expect(restored.tables.labResults).toEqual([{ ...row, qualifier: null }, { ...row, id: 'm', qualifier: '>' }]);
  });

  it('a v1 payload missing a table is rejected', () => {
    expect(() => payloadToV2(1, { exportedAt: 'x', tables: { profiles: [] }, files: [] })).toThrow('could not be read');
    expect(() => payloadToV2(2, { exportedAt: 'x', tables: {}, files: [] })).toThrow('could not be read');
  });
});

describe('refusals leave the device untouched', () => {
  async function deviceWithData() {
    const repos = await populated();
    return { repos, before: await dump(repos) };
  }

  it('wrong passphrase → bad_passphrase', async () => {
    const backup = await exportBackupV2(await populated(), 'the right passphrase', FAST);
    const { repos, before } = await deviceWithData();
    await repos.profiles.put({ ...sampleCase.profiles[0], id: 'extra', name: 'Extra' });
    const withExtra = await dump(repos);
    expect(await codeOf(importBackupV2(repos, backup, 'the wrong passphrase', FAST))).toBe('bad_passphrase');
    expect(await codeOf(importBackupV2(repos, backup, '', FAST))).toBe('bad_passphrase');
    expect(await dump(repos)).toEqual(withExtra);
    expect(withExtra).not.toEqual(before);
  });

  it('a damaged file → bad_passphrase (AES-GCM cannot tell the two apart)', async () => {
    const backup = await exportBackupV2(await populated(), 'a long passphrase', FAST);
    const bytes = new Uint8Array(await backup.arrayBuffer());
    bytes[bytes.length - 5] ^= 1;
    const { repos, before } = await deviceWithData();
    expect(await codeOf(importBackupV2(repos, new Blob([bytes]), 'a long passphrase', FAST))).toBe('bad_passphrase');
    expect(await dump(repos)).toEqual(before);
  });

  it('not a backup, or an unknown version → unsupported_file', async () => {
    const { repos, before } = await deviceWithData();
    expect(await codeOf(importBackupV2(repos, new Blob(['%PDF-1.4 not a backup']), 'a long passphrase'))).toBe('unsupported_file');
    expect(await codeOf(importBackupV2(repos, new Blob([]), 'a long passphrase'))).toBe('unsupported_file');
    const future = JSON.stringify({ format: 'carevault-backup', version: 4, kdf: 'PBKDF2-HMAC-SHA256', iterations: 1000, salt: 'a'.repeat(22), iv: 'b'.repeat(16) });
    expect(await codeOf(importBackupV2(repos, new Blob([future, '\n', 'xyz']), 'a long passphrase', FAST))).toBe('unsupported_file');
    expect(await dump(repos)).toEqual(before);
  });

  it('a file over 2 GB is refused by its size, before any of it is read', async () => {
    const { repos, before } = await deviceWithData();
    let read = false;
    const huge = { size: 2 * 1024 ** 3 + 1, slice: () => { read = true; return new Blob([]); }, arrayBuffer: async () => { read = true; return new ArrayBuffer(0); } } as unknown as Blob;
    const error = await importBackupV2(repos, huge, 'a long passphrase').catch((e: ServiceError) => e);
    expect(error).toMatchObject({ code: 'unsupported_file', message: expect.stringContaining('over 2 GB') });
    expect(read).toBe(false);
    expect(await dump(repos)).toEqual(before);
  });

  it('a backup whose references do not resolve → unsupported_file', async () => {
    const source = await populated();
    // A prescription line pointing at a document that is not there, written past the repos.
    await source.db.prescriptionLines.put({ ...sampleCase.prescriptionLines[0], id: 'orphan', documentId: 'gone' });
    const backup = await exportBackupV2(source, 'a long passphrase', FAST);
    const { repos, before } = await deviceWithData();
    const error = await importBackupV2(repos, backup, 'a long passphrase', FAST).catch((e: ServiceError) => e);
    expect(error).toMatchObject({ code: 'unsupported_file', message: 'This backup could not be read: a prescription line has no document.' });
    expect(await dump(repos)).toEqual(before);
  });
});

describe('findBrokenReference', () => {
  const empty = () => ({
    profiles: [{ id: 'p' }], prescribers: [], documents: [{ id: 'd', profileId: 'p' }], prescriptionLines: [], fieldEvidence: [],
    routine: [{ id: 'm', profileId: 'p' }], routineEvents: [], healthEntries: [], proposals: [], snapshots: [], visits: [],
    shares: [], gmailImports: [], settings: [], labResults: [] as Record<string, unknown>[],
  });
  it('accepts a consistent set, and names each kind of break', () => {
    expect(findBrokenReference(empty(), ['d'])).toBeNull();
    expect(findBrokenReference({ ...empty(), healthEntries: [{ id: 'h', profileId: 'x' }] }, [])).toContain('healthEntries');
    expect(findBrokenReference({ ...empty(), shares: [{ id: 's', profileId: 'x' }] }, [])).toContain('share link');
    expect(findBrokenReference({ ...empty(), shares: [{ id: 's', profileId: null }] }, [])).toBeNull();
    expect(findBrokenReference({ ...empty(), fieldEvidence: [{ id: 'f', profileId: 'p', documentId: 'x' }] }, [])).toContain('checked value');
    expect(findBrokenReference({ ...empty(), routineEvents: [{ id: 'e', profileId: 'p', medicineId: 'x' }] }, [])).toContain('history entry');
    expect(findBrokenReference(empty(), ['x'])).toContain('stored file');
    expect(findBrokenReference({ ...empty(), labResults: [{ id: 'l', profileId: 'p', documentId: 'x' }] }, [])).toContain('lab result');
    expect(findBrokenReference({ ...empty(), labResults: [{ id: 'l', profileId: 'p', documentId: null }] }, [])).toBeNull();
    expect(findBrokenReference({ ...empty(), labResults: [{ id: 'l', profileId: 'x', documentId: null }] }, [])).toContain('labResults');
    // Doses and supply counts: one person's, about that person's medicines.
    expect(findBrokenReference({ ...empty(), doseLogs: [{ id: 'd1', profileId: 'x', medicineId: 'm' }] }, [])).toContain('doseLogs');
    const withMedicine = { ...empty(), profiles: [{ id: 'p' }, { id: 'q' }], routine: [{ id: 'm', profileId: 'q', prescriberId: null }] };
    expect(findBrokenReference({ ...withMedicine, doseLogs: [{ id: 'd1', profileId: 'p', medicineId: 'm' }] }, [])).toContain("another person's medicine");
    expect(findBrokenReference({ ...withMedicine, supplies: [{ id: 'other', profileId: 'q', medicineId: 'm' }] }, [])).toContain('not stored under its medicine');
    expect(findBrokenReference({ ...withMedicine, doseLogs: [{ id: 'd1', profileId: 'q', medicineId: 'm' }], supplies: [{ id: 'm', profileId: 'q', medicineId: 'm' }] }, [])).toBeNull();
  });
});
