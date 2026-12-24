// @vitest-environment node
// A full backup and restore on the real services: every record and file, with the home readings
// and handover notes kept in the browser, made on one device and restored on a new one. Here, in
// src/test, because it joins src/core and src/ui, which never import each other.
// (Node's Blob survives IndexedDB's structured clone; jsdom's does not.)
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { IDS } from '../contract/fixtures/sampleCase';
import { createRealServicesV2 } from '../core/v2/createRealServicesV2';
import { CareVaultDbV2 } from '../core/v2/db/schema';
import { collectExtras, restoreExtras } from '../ui/features/backupExtras';
import { readNotes, writeNotes } from '../ui/features/handoff/notes';
import { handoff } from '../ui/features/handoff';
import { loadReadings, saveReadings, type Reading } from '../ui/features/readings/readings';
import { readings } from '../ui/features/readings';

/** The browser's localStorage, in memory, for Node. */
class MemoryStorage implements Storage {
  private items = new Map<string, string>();
  get length() { return this.items.size; }
  clear() { this.items.clear(); }
  getItem(key: string) { return this.items.get(key) ?? null; }
  key(i: number) { return [...this.items.keys()][i] ?? null; }
  removeItem(key: string) { this.items.delete(key); }
  setItem(key: string, value: string) { this.items.set(key, String(value)); }
}

const FEATURES = [readings, handoff];
const PASS = 'a long passphrase';
const open: CareVaultDbV2[] = [];
let counter = 0;
const device = () => {
  const db = new CareVaultDbV2(`backup-extras-${(counter += 1)}`);
  open.push(db);
  return { db, services: createRealServicesV2({ db, backupIterations: 1000 }) };
};
const rows = async (db: CareVaultDbV2) => {
  const out: Record<string, string[]> = {};
  for (const t of db.tables) out[t.name] = t.name === 'files' ? (await t.toCollection().primaryKeys()).map(String).sort() : (await t.toArray()).map((r) => JSON.stringify(r)).sort();
  delete out.settings; // lastBackupAt is set by the backup itself
  return out;
};

beforeEach(() => {
  Object.defineProperty(globalThis, 'localStorage', { value: new MemoryStorage(), configurable: true });
});
afterEach(async () => {
  for (const db of open.splice(0)) {
    db.close();
    await db.delete();
  }
});

const bp: Reading = { id: 'r1', at: '2026-12-20T08:10:00+05:30', bp: { systolic: 132, diastolic: 84, pulse: 72 } };
const sugar: Reading = { id: 'r2', at: '2026-12-21T07:30:00+05:30', sugar: { value: 118, context: 'fasting' } };

describe('a full backup and restore', () => {
  it('brings back every record and file, the home readings and the handover notes, on a new device', async () => {
    const a = device();
    await a.services.profiles.loadSampleProfile();
    await a.services.documents.add(IDS.ramesh, new Blob(['%PDF-1.4 discharge'], { type: 'application/pdf' }), { source: 'upload', title: 'Discharge note' });
    expect(saveReadings(IDS.ramesh, [bp, sugar])).toBe(true);
    expect(saveReadings(IDS.lakshmi, [bp])).toBe(true);
    expect(writeNotes(IDS.ramesh, 'Spare keys with the neighbour.')).toBe(true);
    localStorage.setItem('carevault.other.setting', 'not a feature’s');

    const file = await a.services.backup.export(PASS, collectExtras(FEATURES));
    // Encrypted: no record, reading or note can be read in the file.
    for (const text of ['Ramesh', 'neighbour', '132']) expect(await file.text()).not.toContain(text);

    // A new device: nothing in the browser, an empty database.
    localStorage.clear();
    const b = device();
    const { extras } = await b.services.backup.import(file, PASS);
    expect(restoreExtras(extras, FEATURES)).toBe(true);

    expect(await rows(b.db)).toEqual(await rows(a.db));
    expect(loadReadings(IDS.ramesh)).toEqual([bp, sugar]);
    expect(loadReadings(IDS.lakshmi)).toEqual([bp]);
    expect(readNotes(IDS.ramesh)).toBe('Spare keys with the neighbour.');
    // Only the features' own keys are saved and put back.
    expect(localStorage.getItem('carevault.other.setting')).toBeNull();
  });

  it('a restore replaces this browser’s readings and notes with the backup’s; an older backup without them leaves them', async () => {
    const a = device();
    await a.services.profiles.loadSampleProfile();
    const file = await a.services.backup.export(PASS, collectExtras(FEATURES)); // no readings or notes then
    saveReadings(IDS.ramesh, [bp]);
    writeNotes(IDS.ramesh, 'Written after the backup.');
    restoreExtras((await a.services.backup.import(file, PASS)).extras, FEATURES);
    expect(loadReadings(IDS.ramesh)).toEqual([]);
    expect(readNotes(IDS.ramesh)).toBe('');

    saveReadings(IDS.ramesh, [bp]);
    restoreExtras(null, FEATURES);
    expect(loadReadings(IDS.ramesh)).toEqual([bp]);
    // A key that is not the feature's own is never written.
    restoreExtras({ readings: { 'carevault.settings.evil': 'x', [`carevault.readings.v1.${IDS.ramesh}`]: JSON.stringify([sugar]) } }, FEATURES);
    expect(localStorage.getItem('carevault.settings.evil')).toBeNull();
    expect(loadReadings(IDS.ramesh)).toEqual([sugar]);
  });

  it('refuses a new backup with a passphrase under 12 characters', async () => {
    const a = device();
    await expect(a.services.backup.export('elevenchars', {})).rejects.toMatchObject({ code: 'bad_passphrase', message: expect.stringMatching(/at least 12 characters/) });
  });
});
