// @vitest-environment node
// The safety findings of the review, as regressions: reading, ownership, ordering, recovery and
// deletion, through the real services on a real (fake-indexeddb) database. Synthetic data only.
import { unreachable } from './http';
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import type { ExtractedLine, FieldEvidence, Profile } from '../../contract/types';
import { createRealServicesV2 } from './createRealServicesV2';
import { createChangeNotifier } from '../db/events';
import { exportBackupV2 } from './backup/backup';
import { createReposV2 } from './db/repos';
import { CareVaultDbV2 } from './db/schema';
import type { ReadingDepsV2 } from './reading/read';
import { parsePages } from './reading/parse';
import { matchPatient } from './rules/patient';
import { firstRow, opened, patch } from './db/opened';

const NOW = new Date('2026-12-09T12:00:00Z');
const PASS = 'synthetic-passphrase';
let n = 0;
const dbs: CareVaultDbV2[] = [];
afterEach(async () => {
  for (const db of dbs.splice(0)) { db.close(); await db.delete(); }
});

function device(pages: string[] = [''], over: Partial<ReadingDepsV2> = {}, fetcher?: typeof fetch) {
  const db = new CareVaultDbV2(`safety-${(n += 1)}`);
  dbs.push(db);
  const reading: ReadingDepsV2 = {
    pdfPages: async () => ({ pageCount: pages.length, pages }),
    renderPdfPage: async () => new Blob(['x'], { type: 'image/png' }),
    engines: async () => [],
    cloud: async () => { throw new Error('no cloud'); },
    ...over,
  };
  const s = createRealServicesV2({ db, now: () => NOW, backupIterations: 1000, reading, fetch: fetcher ?? (async () => { throw new Error('offline'); }) });
  return { db, s };
}
const person = { name: 'Ramesh Iyer', relation: 'Father', birthYear: 1955, caregiverName: 'Anjali', caregiverRelation: 'daughter', emergencyContact: null };
const pdf = (text = 'one') => new File([`%PDF-1.4 ${text}`], 'rx.pdf', { type: 'application/pdf' });
const rx = (lines: string, patient = 'Ramesh Iyer') => `Prescription\nDr. Kavita Rao\nPatient: ${patient}\nDate: 01/12/2026\n${lines}`;
const line = (text: string) => parsePages([{ page: 1, text: `Rx\n${text}` }]).lines[0];
const manual = (productName: string, name: string, strength = 50, unit: 'mg' | 'mcg' = 'mg') =>
  ({ productName, ingredients: [{ name, strength, unit }], form: 'tablet' as const, dosesPerDay: 1, instruction: '1 tablet, morning' });
const taking = { status: 'taking' as const, source: 'caregiver_reported' as const, documentId: null };

/** Adds a prescription, reads it, confirms nothing. */
async function filed(d: ReturnType<typeof device>, p: Profile) {
  const { record } = await d.s.documents.add(p.id, pdf(), { source: 'upload' });
  const candidate = await d.s.reading.read(record.id, { allowCloud: false });
  const doctor = await d.s.profiles.addPrescriber(p.id, { name: 'Dr. Kavita Rao', specialty: '' });
  return { record, candidate, doctor, save: (lines: ExtractedLine[] = candidate.lines) => d.s.prescriptions.save(record.id, doctor.id, lines) };
}
const confirmAll = (fields: FieldEvidence[]) => fields.filter((f) => f.lineIndex !== null).map((f) => ({ evidenceId: f.id, action: 'confirm' as const }));

describe('N1 an unknown brand', () => {
  it.each(['Tab. Eltroxin 50 mcg 1-0-0', 'Cap. Zzbrand 20 mg', 'Tab Glycomet SR 500 mg 1-0-1'])('%s keeps its printed name and gets no ingredient', (text) => {
    const read = line(text);
    expect(read.ingredients).toEqual([]);
    expect(read.printedStrength?.raw).toMatch(/\d+ m/);
  });
  it('keeps an unknown ingredient that is printed as the composition', () => {
    expect(line('Tab. Zzbrand (Paracetamol 500 mg + Weirdolol 10 mg) 1-0-0').ingredients.map((i) => i.name)).toEqual(['paracetamol', 'weirdolol']);
  });
  it('can be checked, reported as taken, and says overlap could not be checked', async () => {
    const d = device([rx('Tab. Eltroxin 50 mcg 1-0-0')]);
    const p = await d.s.profiles.create(person);
    await d.s.routine.add(p.id, manual('Levothyroxine 50 mcg', 'levothyroxine', 50, 'mcg'), taking);
    const f = await filed(d, p);
    expect(f.candidate.lines[0]).toMatchObject({ productName: 'Eltroxin 50 mcg', ingredients: [] });
    expect(f.candidate.fields.some((e) => e.field === 'ingredient')).toBe(false);
    expect(f.candidate.fields.find((e) => e.field === 'strength')).toMatchObject({ raw: '50 mcg', value: '50', ingredientIndex: null });
    await d.s.documents.reviewFields(f.record.id, confirmAll(f.candidate.fields));
    const { proposal } = await f.save();
    const row = proposal!.rows.find((r) => r.line)!;
    expect(row).toMatchObject({ kind: 'new', blockedByVerification: false });
    expect(row.note).toMatch(/overlap could not be checked/i);
    await d.s.routine.decide(proposal!.id, [{ rowId: row.id, choice: 'started' }], proposal!.routineRevision);
    const live = await d.s.passport.live(p.id);
    expect(live.currentMedicines.find((m) => m.productName === 'Eltroxin 50 mcg')!.ingredientsText).toMatch(/not known: overlap could not be checked/);
    expect(live.flags.join()).toMatch(/Overlap could not be checked for Eltroxin 50 mcg/);
    expect(live.flags.join()).not.toMatch(/may contain the same/);
  });
  it('can be linked by the caregiver to a reported medicine, keeping the printed name', async () => {
    const d = device([rx('Tab. Eltroxin 50 mcg 1-0-0')]);
    const p = await d.s.profiles.create(person);
    const levo = await d.s.routine.add(p.id, manual('Levothyroxine 50 mcg', 'levothyroxine', 50, 'mcg'), taking);
    const f = await filed(d, p);
    const { proposal } = await f.save();
    const row = proposal!.rows.find((r) => r.line)!;
    await expect(d.s.routine.decide(proposal!.id, [{ rowId: row.id, choice: 'same_medicine' }], proposal!.routineRevision)).rejects.toThrow(/which medicine/i);
    const { proposal: linked } = await d.s.routine.decide(proposal!.id, [{ rowId: row.id, choice: 'same_medicine', medicineId: levo.id }], proposal!.routineRevision);
    expect(linked.rows.find((r) => r.line)).toMatchObject({ kind: 'same', line: { productName: 'Eltroxin 50 mcg' }, medicine: { id: levo.id } });
    expect(linked.rows.find((r) => r.line)!.note).toMatch(/linked by you/i);
  });
});

describe('N2 a combination that shares an ingredient', () => {
  it('is a reviewed case of its own, never a plain new medicine', async () => {
    const d = device([rx('Tab. Telma H 1-0-0')]);
    const p = await d.s.profiles.create(person);
    const telmi = await d.s.routine.add(p.id, manual('Telmisartan 40 mg', 'telmisartan', 40), taking);
    const { proposal } = await (await filed(d, p)).save();
    const row = proposal!.rows.find((r) => r.line)!;
    expect(row).toMatchObject({ kind: 'uncertain_match', overlap: ['telmisartan'], medicine: { id: telmi.id } });
  });
});

describe('N3 fractions and schedules', () => {
  it.each([
    ['1/2-0-1/2', 1, '½ morning, ½ night'], ['½-0-½', 1, '½ morning, ½ night'], ['0.5-0-0.5', 1, '½ morning, ½ night'],
    ['1-0-1/2', 1.5, '1 morning, ½ night'], ['1½-0-1', 2.5, '1½ morning, 1 night'], ['2-0-2', 4, '2 morning, 2 night'],
    ['1-0-1', 2, '1 tablet, twice a day'], ['0-0-1', 1, '1 tablet, night'], ['0-0-1/2', 0.5, '½ night'],
  ])('%s', (dose, perDay, words) => {
    expect(line(`Tab. Amlodipine 5 mg ${dose}`)).toMatchObject({ dosesPerDay: perDay, instruction: words, doseRaw: dose });
  });
  it.each(['1-0-0-1', '1-0-1 alternate days', 'OD alternate days', 'once a week', 'SOS', 'every 8 hours'])('%s keeps its wording and is checked', (dose) => {
    const read = line(`Tab. Amlodipine 5 mg ${dose}`);
    expect(read).toMatchObject({ dosesPerDay: null, instruction: dose, doseRaw: dose, scheduleUnclear: true });
  });
});

describe('N4 whose record it is', () => {
  it.each([
    ['Ramesh Iyer', 'match'], ['Mr. Iyer Ramesh', 'match'], ['Ramesh Venkat Iyer', 'match'],
    ['Iyer', 'uncertain'], ['Mr. Iyer', 'uncertain'], ['R. Iyer', 'uncertain'], ['Ramesh', 'uncertain'], ['Lakshmi R Iyer', 'uncertain'],
    ['Lakshmi Iyer', 'mismatch'], ['Suresh Menon', 'mismatch'], [null, 'not_found'],
    // OCR reads a capital I as a lowercase l; only that, and only into the profile's own word.
    ['Ramesh lyer', 'match'], ['Mr. lyer', 'uncertain'], ['Lakshmi lyer', 'mismatch'], ['Ramesh Lyer', 'mismatch'], ['Ramesh lyre', 'mismatch'],
  ] as const)('%s → %s', (read, match) => expect(matchPatient(read, 'Ramesh Iyer')).toBe(match));

  it('stays out of search, visits and the passport until it is answered, on the intake list', async () => {
    const d = device([rx('Tab. Amlodipine 5 mg 1-0-0', 'R. Iyer')]);
    const p = await d.s.profiles.create(person);
    const f = await filed(d, p);
    await f.save();
    expect((await d.s.documents.get(f.record.id)).ownerPending).toBe(true);
    expect(await d.s.records.search(p.id, {})).toEqual([]);
    expect((await d.s.attention.list(p.id)).map((i) => i.kind)).toContain('unassigned_import');
    expect((await d.s.passport.live(p.id)).unresolved).toEqual([]);
    const visit = await d.s.visits.save({ profileId: p.id, prescriberId: f.doctor.id, at: '2026-12-20T10:00:00Z', questions: [], sharedDocumentIds: [] });
    await expect(d.s.visits.setSharedDocuments(visit.id, [f.record.id])).rejects.toMatchObject({ code: 'not_found' });
    await expect(d.s.routine.decide((await d.s.routine.proposalFor(f.record.id))!.id, [], 0)).rejects.toThrow(/whose record/i);
    // Answering for the same profile is enough.
    await d.s.documents.assignProfile(f.record.id, p.id);
    expect((await d.s.documents.get(f.record.id)).ownerPending).toBeUndefined();
    expect(await d.s.records.search(p.id, {})).toHaveLength(1);
  });
});

describe('F7 corrections are checked by the service', () => {
  it.each([['strength', '75mg'], ['strength', '-5'], ['strength', '0'], ['strength', 'NaN'], ['frequency', 'often'], ['unit', 'spoon'], ['document_date', '2026-02-30'], ['document_date', '2027-01-01']])('%s "%s" changes nothing', async (field, value) => {
    const d = device([rx('Tab. Amlodipine 5 mg 1-0-0')]);
    const p = await d.s.profiles.create(person);
    const f = await filed(d, p);
    const before = await d.s.documents.fields(f.record.id);
    const target = before.find((e) => e.field === field)!;
    const other = before.find((e) => e.field === 'medicine_name')!;
    await expect(d.s.documents.reviewFields(f.record.id, [{ evidenceId: other.id, action: 'confirm' }, { evidenceId: target.id, action: 'correct', value }])).rejects.toMatchObject({ code: 'unknown' });
    expect(await d.s.documents.fields(f.record.id)).toEqual(before);
  });
  it('a value that could not be read cannot be confirmed', async () => {
    const d = device([rx('Tab. Aspirin 7? mg 0-1-0')]);
    const p = await d.s.profiles.create(person);
    const f = await filed(d, p);
    const strength = f.candidate.fields.find((e) => e.field === 'strength')!;
    await expect(d.s.documents.reviewFields(f.record.id, [{ evidenceId: strength.id, action: 'confirm' }])).rejects.toThrow(/could not be read/);
  });
});

describe('U1 and U2 saving does not check, and says so', () => {
  it('confirms nothing, blocks the routine, and lists the lines on the passport', async () => {
    const d = device([rx('Tab. Amlodipine 5 mg 1-0-0\nTab. Aspirin 7? mg 0-1-0')]);
    const p = await d.s.profiles.create(person);
    const f = await filed(d, p);
    const { proposal } = await f.save();
    expect((await d.s.documents.fields(f.record.id)).filter((e) => e.status === 'user_confirmed')).toEqual([]);
    const row = proposal!.rows.find((r) => r.line?.productName === 'Amlodipine 5 mg')!;
    expect(row.blockedByVerification).toBe(true);
    await expect(d.s.routine.decide(proposal!.id, [{ rowId: row.id, choice: 'started' }], 0)).rejects.toMatchObject({ code: 'verification_required' });
    const live = await d.s.passport.live(p.id);
    expect(live.currentMedicines).toEqual([]);
    expect(live.unresolved!.map((u) => `${u.label} · ${u.reason}`)).toEqual(['Amlodipine 5 mg · not checked against the paper', 'Aspirin · strength unclear']);
    expect((await d.s.passport.snapshot(p.id, 'print')).passport.unresolved).toEqual(live.unresolved);
  });
  it('a question kept without a visit joins the next visit, once', async () => {
    const d = device([rx('Tab. Amlodipine 5 mg 1-0-0')]);
    const p = await d.s.profiles.create(person);
    const f = await filed(d, p);
    await d.s.documents.reviewFields(f.record.id, confirmAll(f.candidate.fields));
    const { proposal } = await f.save();
    await d.s.routine.decide(proposal!.id, [{ rowId: proposal!.rows[0].id, choice: 'ask_doctor' }], 0);
    const visit = (at: string) => d.s.visits.save({ profileId: p.id, prescriberId: f.doctor.id, at, questions: [], sharedDocumentIds: [] });
    const first = await visit('2026-12-12T10:00:00+05:30');
    expect(first.questions).toHaveLength(1);
    expect(first.questions[0]).toMatchObject({ source: 'review', documentId: f.record.id });
    expect(first.questions[0].text).toMatch(/Amlodipine 5 mg/);
    expect((await visit('2026-12-20T10:00:00+05:30')).questions).toEqual([]);
  });
  it('a pack photo is not confirmed by adding it either', async () => {
    const d = device(['Dolo 650\nComposition: Paracetamol IP 650 mg']);
    const p = await d.s.profiles.create(person);
    const f = await filed(d, p);
    await expect(d.s.routine.add(p.id, manual('Dolo 650', 'paracetamol', 650), { ...taking, source: 'from_pack', documentId: f.record.id })).rejects.toMatchObject({ code: 'verification_required' });
  });
  it('a checked and reported medicine names its paper', async () => {
    const d = device([rx('Tab. Amlodipine 5 mg 1-0-0')]);
    const p = await d.s.profiles.create(person);
    const f = await filed(d, p);
    await d.s.documents.update(f.record.id, { clinicalDate: '2026-12-01', title: 'Heart prescription' });
    await d.s.documents.reviewFields(f.record.id, confirmAll(f.candidate.fields));
    const { proposal } = await f.save();
    await d.s.routine.decide(proposal!.id, [{ rowId: proposal!.rows[0].id, choice: 'started' }], 0);
    const live = await d.s.passport.live(p.id);
    expect(live.currentMedicines[0]).toMatchObject({ paperCheck: 'checked', sourceDocument: { title: 'Heart prescription', clinicalDate: '2026-12-01' } });
    expect(live.recentChanges[0]).toMatchObject({ text: 'Reported taking Amlodipine 5 mg', prescribedOn: '2026-12-01' });
    expect(live.unresolved).toEqual([]);
  });
});

describe('F2 a re-read never moves a decision to another line', () => {
  it('drops the decision from a line that now reads differently and asks again', async () => {
    const pages = [rx('Tab. Aspirin 7? mg 0-1-0\nTab. Amlodipine 5 mg 1-0-0')];
    const d = device(pages);
    const p = await d.s.profiles.create(person);
    const f = await filed(d, p);
    const strength = f.candidate.fields.find((e) => e.field === 'strength' && e.lineIndex === 0)!;
    await d.s.documents.reviewFields(f.record.id, [{ evidenceId: strength.id, action: 'correct', value: '75' }]);
    expect((await d.s.reading.read(f.record.id, { allowCloud: false })).lines[0].ingredients[0].strength).toBe(75);
    pages[0] = rx('Tab. Telmisartan 40 mg 1-0-0\nTab. Aspirin 7? mg 0-1-0');
    const again = await d.s.reading.read(f.record.id, { allowCloud: false });
    expect(again.lines[0].ingredients[0]).toMatchObject({ name: 'telmisartan', strength: 40 });
    expect(again.fields.find((e) => e.field === 'strength' && e.lineIndex === 0)).toMatchObject({ status: 'needs_verification', value: '40' });
  });
});

describe('F3 ownership while reading and after moving', () => {
  it('a read that ends after a move belongs to the new owner', async () => {
    let release!: () => void; let started!: () => void;
    const gate = new Promise<void>((r) => { release = r; }); const begun = new Promise<void>((r) => { started = r; });
    const d = device([], { pdfPages: async () => { started(); await gate; return { pageCount: 1, pages: [rx('Tab. Amlodipine 5 mg 1-0-0')] }; } });
    const a = await d.s.profiles.create(person); const b = await d.s.profiles.create({ ...person, name: 'Lakshmi Iyer' });
    const { record } = await d.s.documents.add(a.id, pdf(), { source: 'upload' });
    const reading = d.s.reading.read(record.id, { allowCloud: false });
    await begun; await d.s.documents.assignProfile(record.id, b.id); release(); await reading;
    expect((await d.s.documents.fields(record.id)).every((f) => f.profileId === b.id)).toBe(true);
    expect((await d.s.documents.get(record.id)).patientMatch).toBe('mismatch');
  });
  it('moves the Gmail receipt, flags medicines taken from it, and unlists it from the visit', async () => {
    const d = device([rx('Tab. Amlodipine 5 mg 1-0-0')]);
    const a = await d.s.profiles.create(person); const b = await d.s.profiles.create({ ...person, name: 'Lakshmi Iyer' });
    const f = await filed(d, a);
    await d.s.documents.reviewFields(f.record.id, confirmAll(f.candidate.fields));
    const { proposal } = await f.save();
    const { changed } = await d.s.routine.decide(proposal!.id, [{ rowId: proposal!.rows[0].id, choice: 'started' }], 0);
    const visit = await d.s.visits.save({ profileId: a.id, prescriberId: f.doctor.id, at: '2026-12-20T10:00:00Z', questions: [], sharedDocumentIds: [f.record.id] });
    await d.db.gmailImports.put({ profileId: a.id, messageId: 'm', attachmentId: '1', documentId: f.record.id, importedAt: NOW.toISOString() });
    await d.s.documents.assignProfile(f.record.id, b.id);
    expect(await opened(d.db).gmailImports.get([a.id, 'm', '1'])).toBeUndefined();
    expect(await opened(d.db).gmailImports.get([b.id, 'm', '1'])).toMatchObject({ documentId: f.record.id });
    expect(await d.s.routine.get(changed[0].id)).toMatchObject({ status: 'uncertain', sourceDocumentId: null });
    expect((await d.s.visits.next(a.id))).toMatchObject({ id: visit.id, sharedDocumentIds: [] });
    const backup = await d.s.backup.export(PASS);
    await d.s.backup.import(backup, PASS);
  });
});

describe('F4 and N6 coverage', () => {
  it('reads the scanned page of a mixed PDF', async () => {
    const d = device([rx('Tab. Amlodipine 5 mg 1-0-0'), ''], { engines: async () => [{ name: 'tesseract', dispose: async () => {}, recognize: async () => ({ text: 'Tab. Telmisartan 40 mg 1-0-0', confidence: 0.9, lines: [] }) }] });
    const p = await d.s.profiles.create(person);
    const c = (await filed(d, p)).candidate;
    expect(c).toMatchObject({ pageCount: 2, pagesRead: 2 });
    expect(c.lines.map((l) => l.productName)).toEqual(['Amlodipine 5 mg', 'Telmisartan 40 mg']);
    expect(c.fields.find((f) => f.lineIndex === 1 && f.field === 'strength')).toMatchObject({ source: 'ocr', page: 2, status: 'needs_verification' });
    expect(c.fields.find((f) => f.lineIndex === 0 && f.field === 'strength')).toMatchObject({ source: 'pdf_text', status: 'extracted' });
  });
  it('says one of two pages was read, and then asks about no missing medicine', async () => {
    const d = device([rx('Tab. Amlodipine 5 mg 1-0-0'), '']);
    const p = await d.s.profiles.create(person);
    const f = await filed(d, p);
    expect(f.candidate).toMatchObject({ pageCount: 2, pagesRead: 1 });
    const m = await d.s.routine.add(p.id, manual('Atorvastatin 10 mg', 'atorvastatin', 10), taking);
    await d.db.routine.put({ ...m, prescriberId: f.doctor.id });
    const { proposal } = await f.save();
    expect(proposal!.rows.map((r) => r.kind)).toEqual(['new']);
    expect((await f.save([])).proposal).toBeNull();
  });
});

describe('F5 undo follows the order of the changes, not the clock', () => {
  it('refuses at equal timestamps', async () => {
    const d = device();
    const p = await d.s.profiles.create(person);
    const m = await d.s.routine.add(p.id, manual('A 10 mg', 'aspirin', 10), taking);
    await d.s.routine.update(m.id, { instruction: 'First edit' });
    const [first] = await d.s.routine.history(m.id);
    await d.s.routine.update(m.id, { instruction: 'Newer edit' });
    await expect(d.s.routine.undo(first.id)).rejects.toMatchObject({ code: 'stale' });
    expect((await d.s.routine.get(m.id)).instruction).toBe('Newer edit');
    expect((await d.s.routine.history(m.id)).map((e) => e.seq)).toEqual([3, 2, 1]);
    await d.s.routine.undo((await d.s.routine.history(m.id))[0].id);
    expect((await d.s.routine.get(m.id)).instruction).toBe('First edit');
  });
});

describe('F1 and F6 recovery', () => {
  const dump = async (db: CareVaultDbV2) => ({ routine: await opened(db).routine.toArray(), events: await opened(db).routineEvents.toArray(), files: await Promise.all((await opened(db).files.toArray()).map((f) => f.blob.text())) });
  it('restores after undoing an addition, on another device', async () => {
    const d = device();
    const p = await d.s.profiles.create(person);
    await d.s.documents.add(p.id, pdf(), { source: 'upload' });
    const m = await d.s.routine.add(p.id, manual('A 10 mg', 'aspirin', 10), taking);
    await d.s.routine.undo((await d.s.routine.history(m.id))[0].id);
    const backup = await d.s.backup.export(PASS);
    const fresh = device();
    await fresh.s.backup.import(backup, PASS);
    expect(await dump(fresh.db)).toEqual(await dump(d.db));
    expect((await d.s.settings.get()).lastBackupAt).toBe(NOW.toISOString());
  });
  it.each([
    ['evidence of another profile', async (db: CareVaultDbV2, b: string, docId: string) => patch(db, 'fieldEvidence', (await firstRow(db, 'fieldEvidence', 'documentId', docId)).id, { profileId: b })],
    ['a history entry of another profile', async (db: CareVaultDbV2, b: string) => patch(db, 'routineEvents', (await firstRow(db, 'routineEvents')).id, { profileId: b })],
    ['a row of the wrong shape', async (db: CareVaultDbV2) => patch(db, 'routine', (await firstRow(db, 'routine')).id, { ingredients: 'aspirin' as never })],
  ])('refuses %s and leaves the device as it was', async (_, damage) => {
    const d = device([rx('Tab. Amlodipine 5 mg 1-0-0')]);
    const a = await d.s.profiles.create(person); const b = await d.s.profiles.create({ ...person, name: 'Lakshmi Iyer' });
    const f = await filed(d, a);
    await d.s.routine.add(a.id, manual('A 10 mg', 'aspirin', 10), taking);
    await damage(d.db, b.id, f.record.id);
    const backup = await d.s.backup.export(PASS);
    const target = device();
    const kept = await target.s.profiles.create(person);
    await expect(target.s.backup.import(backup, PASS)).rejects.toMatchObject({ code: 'unsupported_file' });
    expect(await target.s.profiles.list()).toEqual([kept]);
  });
});

describe('values read by an earlier version are looked at again', () => {
  it('on restore: lowers the status, keeps the value, and does nothing the second time', async () => {
    const d = device([rx('Tab. Amlodipine 5 mg 1-0-0')]);
    const p = await d.s.profiles.create(person);
    const f = await filed(d, p);
    await f.save();
    const ids = Object.fromEntries((await opened(d.db).fieldEvidence.toArray()).map((e) => [e.field, e.id]));
    // As version 1 of the reader stored "Tab Thyronorm 50 mcg 1/2-0-1/2".
    await patch(d.db, 'fieldEvidence', ids.medicine_name, { raw: 'Thyronorm 50 mcg', value: 'Thyronorm 50 mcg', status: 'user_confirmed' });
    await patch(d.db, 'fieldEvidence', ids.ingredient, { raw: 'Thyronorm', value: 'thyronorm', status: 'user_confirmed' });
    await patch(d.db, 'fieldEvidence', ids.frequency, { raw: '2-0-1', value: '3', status: 'user_confirmed' });
    await patch(d.db, 'fieldEvidence', ids.strength, { value: '-5', status: 'user_corrected' });
    const older = await exportBackupV2(createReposV2(d.db, createChangeNotifier()), PASS, { iterations: 1000, readingRules: 1 });
    await d.s.backup.import(older, PASS);
    const after = Object.fromEntries((await d.s.documents.fields(f.record.id)).map((e) => [e.field, e]));
    expect(after.ingredient).toMatchObject({ value: 'thyronorm', status: 'needs_verification' });
    expect(after.frequency).toMatchObject({ value: '3', status: 'needs_verification' });
    expect(after.strength).toMatchObject({ value: '-5', status: 'needs_verification' });
    expect(after.medicine_name.status).toBe('user_confirmed');
    // The user keeps the ingredient unknown; the same backup rules do not ask again.
    await d.s.documents.reviewFields(f.record.id, [{ evidenceId: after.ingredient.id, action: 'leave_unknown' }, { evidenceId: after.frequency.id, action: 'confirm' }]);
    await d.s.backup.import(await d.s.backup.export(PASS), PASS);
    const again = Object.fromEntries((await d.s.documents.fields(f.record.id)).map((e) => [e.field, e.status]));
    expect(again).toMatchObject({ ingredient: 'unknown', frequency: 'user_confirmed' });
  });
});

describe('N8 deleting, and N10 limits', () => {
  it('deletes a profile completely, and its rows are not in a later backup', async () => {
    const d = device([rx('Tab. Amlodipine 5 mg 1-0-0')]);
    const a = await d.s.profiles.create(person); const b = await d.s.profiles.create({ ...person, name: 'Lakshmi Iyer' });
    const f = await filed(d, a);
    await f.save();
    await d.s.routine.add(a.id, manual('A 10 mg', 'aspirin', 10), taking);
    await d.s.routine.add(b.id, manual('B 10 mg', 'aspirin', 10), taking);
    await d.s.passport.snapshot(a.id, 'manual');
    await d.s.profiles.remove(a.id);
    const backup = await d.s.backup.export(PASS);
    const fresh = device(); await fresh.s.backup.import(backup, PASS);
    for (const table of fresh.db.tables) expect(JSON.stringify(await table.toArray()), table.name).not.toContain(a.id);
    expect(await fresh.db.files.count()).toBe(0);
    expect(await d.s.routine.list(b.id)).toHaveLength(1);
  });
  it('keeps everything when a link cannot be turned off, unless told to leave it', async () => {
    const d = device();
    const a = await d.s.profiles.create(person);
    await d.db.shares.put({ id: 'link', profileId: a.id, snapshotId: 'x', url: 'u', createdAt: NOW.toISOString(), expiresAt: '2026-12-10T12:00:00Z', revoked: false, revokeToken: 't' });
    await expect(d.s.profiles.remove(a.id)).rejects.toMatchObject({ code: 'network' });
    expect(await d.s.profiles.list()).toHaveLength(1);
    await d.s.profiles.remove(a.id, { leaveLinks: true });
    expect(await d.s.profiles.list()).toEqual([]);
  });
  it('a link the server answered about is not blamed on the connection', async () => {
    const failed = (async () => new Response(JSON.stringify({ error: 'x' }), { status: 500, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch;
    const d = device([''], {}, failed);
    const a = await d.s.profiles.create(person);
    await d.db.shares.put({ id: 'link', profileId: a.id, snapshotId: 'x', url: 'u', createdAt: NOW.toISOString(), expiresAt: '2026-12-10T12:00:00Z', revoked: false, revokeToken: 't' });
    const error = (await d.s.profiles.remove(a.id).catch((e: Error) => e)) as Error;
    expect(error.message).toMatch(/server answered with an error/);
    expect(error.message).not.toMatch(/internet|connection/i);
    // With no answer at all, the connection is what to check.
    const offline = device();
    const b = await offline.s.profiles.create(person);
    await offline.db.shares.put({ id: 'link', profileId: b.id, snapshotId: 'x', url: 'u', createdAt: NOW.toISOString(), expiresAt: '2026-12-10T12:00:00Z', revoked: false, revokeToken: 't' });
    expect(((await offline.s.profiles.remove(b.id).catch((e: Error) => e)) as Error).message).toContain(unreachable().message);
  });
  it('erases the device', async () => {
    const d = device();
    await d.s.profiles.create(person);
    await d.s.device.eraseAll();
    for (const table of d.db.tables) expect(await table.count(), table.name).toBe(0);
  });
  it('refuses a future birth year, a very long name, a future date and a file that is not what it says', async () => {
    const d = device();
    await expect(d.s.profiles.create({ ...person, birthYear: 2027 })).rejects.toThrow(/between 1900 and 2026/);
    await expect(d.s.profiles.create({ ...person, name: 'x'.repeat(61) })).rejects.toThrow(/too long/);
    const p = await d.s.profiles.create(person);
    await expect(d.s.profiles.update(p.id, { birthYear: 1500 })).rejects.toThrow(/between/);
    const { record } = await d.s.documents.add(p.id, pdf(), { source: 'upload' });
    await expect(d.s.documents.update(record.id, { clinicalDate: '2026-12-11' })).rejects.toThrow(/future/);
    await expect(d.s.documents.add(p.id, new File(['<script>'], 'x.png', { type: 'image/png' }), { source: 'upload' })).rejects.toMatchObject({ code: 'unsupported_file' });
    await expect(d.s.documents.add(p.id, new File(['<svg/>'], 'x.svg', { type: 'image/svg+xml' }), { source: 'upload' })).rejects.toMatchObject({ code: 'unsupported_file' });
    const spoofed = await d.s.documents.add(p.id, new File(['%PDF-1.4 two'], 'x.png', { type: 'image/png' }), { source: 'upload' });
    expect(spoofed.record.mimeType).toBe('application/pdf');
  });
});

describe('discharge summary: the medicines on discharge are saved like a prescription', () => {
  const summary = [
    'Lake View Hospital', 'Discharge Summary', 'Patient: Ramesh Iyer, 71 M Admitted: 18/11/2026', 'Discharged: 24/11/2026',
    'Medicines on discharge:', 'Tab. Glycomet 500 1-0-1 after food', 'Tab. Atorva 10 0-0-1 at bedtime',
    'Follow-up: Review after 2 weeks', 'Consultant: Dr. Anita Varghese, DM (Cardiology)',
  ].join('\n');

  it('reads them, saves them on the discharge summary, and offers them for the medicine list', async () => {
    const d = device([summary]);
    const p = await d.s.profiles.create(person);
    const { record } = await d.s.documents.add(p.id, pdf(), { source: 'upload' });
    const candidate = await d.s.reading.read(record.id, { allowCloud: false });
    expect(candidate).toMatchObject({ kind: 'discharge_summary', prescriberName: 'Dr. Anita Varghese', clinicalDate: '2026-11-24' });
    expect(candidate.lines.map((l) => l.productName)).toEqual(['Glycomet 500', 'Atorva 10']);

    const doctor = await d.s.profiles.addPrescriber(p.id, { name: 'Dr. Anita Varghese', specialty: 'Cardiology' });
    await d.s.documents.update(record.id, { kind: 'discharge_summary', prescriberId: doctor.id, clinicalDate: '2026-11-24' });
    await d.s.documents.fileRecord(record.id);
    const snap = await d.s.passport.snapshot(p.id, 'share');
    const before = await d.s.sharing.measure(snap.id, [record.id]);
    expect(before.reports).toBe(1);
    await d.s.documents.reviewFields(record.id, confirmAll(candidate.fields));
    const { lines, proposal } = await d.s.prescriptions.save(record.id, doctor.id, candidate.lines);

    expect((await d.s.documents.get(record.id)).kind).toBe('discharge_summary');
    expect(lines.map((l) => [l.productName, l.verified])).toEqual([['Glycomet 500', true], ['Atorva 10', true]]);
    expect(proposal!.rows.filter((r) => r.line).map((r) => [r.line!.productName, r.kind])).toEqual([['Glycomet 500', 'new'], ['Atorva 10', 'new']]);
    expect(await d.s.prescriptions.lines(record.id)).toHaveLength(2);
    // A visit share of the summary now carries its medicines too.
    expect((await d.s.sharing.measure(snap.id, [record.id])).chars).toBeGreaterThan(before.chars);
  });
});
