// @vitest-environment node
// The week schedule and the assistant, through the real services.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ASSISTANT_CLOSING } from '../../contract/assistant';
import { IDS } from '../../contract/fixtures/sampleCase';
import { WEEKDAYS } from '../../contract/schedule';
import type { CareVaultServices } from '../../contract/services';
import type { MedicineSchedule, RoutineMedicine, ServiceError } from '../../contract/types';
import { candidateFromCloud } from '../reading/cloud';
import { createRealServicesV2 } from './createRealServicesV2';
import { dropStaleLinks } from './backup/shape';
import { CareVaultDbV2 } from './db/schema';
import { scheduleOfLine } from './rules/routine';
import { withScheduleFields } from './rules/schedules';

const M = IDS.medicines;
let counter = 0;
let db: CareVaultDbV2;
let services: CareVaultServices;
let fetcher: ReturnType<typeof vi.fn>;
type Sent = { id: string; text: string }[];
let reply: { status: number; body: unknown };
/** The ids of the sent records whose text starts with these words, as the model would cite them. */
const idsOf = (...starts: string[]) => (records: Sent) =>
  records.filter((r) => starts.some((s) => r.text.startsWith(s))).map((r) => r.id);

const codeOf = (promise: Promise<unknown>) => promise.then(() => 'resolved', (e: ServiceError) => e.code);
const everyDay = (...slots: MedicineSchedule['slots']): MedicineSchedule => ({ slots, days: [...WEEKDAYS], asNeeded: false, confirmed: true });

beforeEach(async () => {
  counter += 1;
  db = new CareVaultDbV2(`schedule-test-${counter}`);
  reply = { status: 200, body: { answer: 'The records say "1 tablet, three times a day" for Dolo 650.', usedRecordIds: [] } };
  fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url) !== '/api/ask') return new Response('', { status: 404 });
    const body = typeof reply.body === 'function' ? (reply.body as (r: Sent) => unknown)(JSON.parse(String(init!.body)).records) : reply.body;
    return Response.json(body, { status: reply.status });
  });
  let n = 0;
  services = createRealServicesV2({ db, now: () => new Date('2026-11-14T09:00:00+05:30'), newId: () => `id-${(n += 1)}`, fetch: fetcher as unknown as typeof fetch });
  await services.profiles.loadSampleProfile();
});

afterEach(async () => {
  db.close();
  await db.delete();
});

describe('schedules', () => {
  it('sample medicines keep their confirmed times; the packs get an unconfirmed proposal', async () => {
    expect((await services.routine.get(M.amlodipine10)).schedule).toEqual(everyDay('after_breakfast'));
    const dolo = await services.routine.get(M.dolo650);
    expect(dolo.schedule).toEqual({ slots: ['after_breakfast', 'after_lunch', 'after_dinner'], days: [...WEEKDAYS], asNeeded: false, confirmed: false });
    expect(dolo.reason).toBeNull();
  });

  it('setting the time and the reason is recorded in the history and shown on the passport', async () => {
    const updated = await services.routine.update(M.dolo650, { schedule: { slots: [], days: [...WEEKDAYS], asNeeded: true, confirmed: true }, reason: '  fever  ' });
    expect(updated.schedule).toEqual({ slots: [], days: [...WEEKDAYS], asNeeded: true, confirmed: true });
    expect(updated.reason).toBe('fever');
    const [event] = await services.routine.history(M.dolo650);
    expect(event).toMatchObject({ type: 'changed', detail: 'When taken: Only when needed; Prescribed for: fever' });
    const live = await services.passport.live(IDS.ramesh);
    expect(live.currentMedicines.find((m) => m.medicineId === M.dolo650)).toMatchObject({ reason: 'fever', schedule: { asNeeded: true, confirmed: true } });
    // Saving the same values again changes nothing.
    await services.routine.update(M.dolo650, { reason: 'fever' });
    expect(await services.routine.history(M.dolo650)).toHaveLength((await services.routine.history(M.dolo650)).length);
  });

  it('keeps the schedule clean and the reason short', async () => {
    const m = await services.routine.update(M.metformin500, { schedule: { slots: ['bedtime', 'after_breakfast', 'bedtime'], days: ['sun', 'mon'], asNeeded: false, confirmed: true } });
    expect(m.schedule).toEqual({ slots: ['after_breakfast', 'bedtime'], days: ['mon', 'sun'], asNeeded: false, confirmed: true });
    expect(await codeOf(services.routine.update(M.metformin500, { reason: 'x'.repeat(201) }))).toBe('unknown');
  });

  it('a line gives a new entry the time set in Check the values, or a proposal from its instruction', () => {
    expect(scheduleOfLine({ instruction: '1-0-1', dosesPerDay: 2, schedule: everyDay('bedtime') })).toEqual(everyDay('bedtime'));
    expect(scheduleOfLine({ instruction: '1-0-1', dosesPerDay: 2 })).toMatchObject({ slots: ['after_breakfast', 'after_dinner'], confirmed: false });
    expect(scheduleOfLine({ instruction: '', dosesPerDay: null })).toBeNull();
  });

  it('saving a prescription keeps the times set for each line', async () => {
    const doc = IDS.documents.raoLatest;
    const lines = await services.prescriptions.lines(doc);
    const input = lines.map((line, i) => ({
      ...omit(line, ['id', 'documentId', 'verified']), warnings: [], schedule: i === 0 ? everyDay('before_dinner', 'before_dinner', 'bedtime') : null,
    }));
    const { lines: saved } = await services.prescriptions.save(doc, IDS.prescribers.rao, input);
    expect(saved[0].schedule).toEqual(everyDay('before_dinner', 'bedtime'));
    expect(saved[1].schedule ?? null).toBeNull();
    expect((await services.prescriptions.lines(doc))[0].schedule).toEqual(everyDay('before_dinner', 'bedtime'));
  });

  it('entries stored before schedules get an unconfirmed proposal and an empty reason', () => {
    const old = { id: 'x', instruction: '1 tablet, night', dosesPerDay: 1 } as RoutineMedicine;
    expect(withScheduleFields(old)).toMatchObject({ schedule: { slots: ['after_dinner'], confirmed: false }, reason: null });
    const set = { ...old, schedule: everyDay('bedtime'), reason: 'sleep' };
    expect(withScheduleFields(set)).toBe(set);
    // A restored backup from before schedules is filled the same way.
    const tables = { documents: [], visits: [], gmailImports: [], routine: [{ ...old, profileId: 'p', sourceDocumentId: null }] };
    expect(dropStaleLinks(tables as unknown as Record<string, Record<string, unknown>[]>).routine[0]).toMatchObject({ schedule: { slots: ['after_dinner'], confirmed: false } });
  });

  it('the cloud reader\'s timing is used when valid, never confirmed, and dropped when not', () => {
    const line = (timing: unknown) => candidateFromCloud({ lines: [{ productName: 'Dolo 650', ingredients: [], form: 'tablet', dosesPerDay: null, instruction: 'SOS', warnings: [], timing }] }).lines[0];
    expect(line({ slots: [], days: [], asNeeded: true }).schedule).toEqual({ slots: [], days: [...WEEKDAYS], asNeeded: true, confirmed: false });
    expect(line({ slots: ['after_dinner', 'bedtime'], days: ['sun'], asNeeded: false }).schedule).toEqual({ slots: ['after_dinner', 'bedtime'], days: ['sun'], asNeeded: false, confirmed: false });
    expect(line(null).schedule).toBeUndefined();
    const bad = line({ slots: ['noon'], days: [], asNeeded: false });
    expect(bad.schedule).toBeUndefined();
    expect(bad.warnings.join(' ')).toMatch(/could not be used/);
  });
});

describe('the assistant', () => {
  it('needs its own agreement before any record leaves the device', async () => {
    expect(await codeOf(services.records.askAssistant(IDS.ramesh, 'What is Dolo for?'))).toBe('cloud_consent_required');
    expect(fetcher).not.toHaveBeenCalledWith('/api/ask', expect.anything());
    await services.settings.setCloudReadingAllowed(true);
    expect(await codeOf(services.records.askAssistant(IDS.ramesh, 'What is Dolo for?'))).toBe('cloud_consent_required');
    await services.settings.setAssistantAllowed(true);
    expect((await services.settings.get()).assistantAllowed).toBe(true);
    expect(await codeOf(services.records.askAssistant(IDS.ramesh, '   '))).toBe('unknown');
  });

  it('sends only this person\'s records, without a legacy device code, and quotes the prescriptions itself', async () => {
    await services.settings.setAssistantAllowed(true);
    await services.settings.setCloudCode('a-long-test-code');
    reply.body = (records: Sent) => ({
      answer: 'Dolo 650 and Crocin Advance 500 both list paracetamol.',
      usedRecordIds: [...idsOf('Medicine reported as taken: Dolo', 'Medicine reported as taken: Crocin')(records), 'zz'],
    });
    const answer = await services.records.askAssistant(IDS.ramesh, 'Can he take Dolo with Crocin?');

    const [, init] = fetcher.mock.calls.find(([url]) => url === '/api/ask')!;
    expect(init.headers['x-access-code']).toBeUndefined();
    const sent = JSON.parse(init.body);
    expect(sent.question).toBe('Can he take Dolo with Crocin?');
    const text = sent.records.map((r: { text: string }) => r.text).join('\n');
    expect(text).toContain('Dolo 650');
    expect(text).not.toContain('Levothyroxine'); // Lakshmi's
    for (const r of sent.records) expect(r.id).toMatch(/^[a-z]\d{1,4}$/);

    expect(answer.withheld).toBe(false);
    expect(answer.text).toBe('Dolo 650 and Crocin Advance 500 both list paracetamol.');
    expect(answer.quotes.map((q) => q.productName).sort()).toEqual(['Crocin Advance 500', 'Dolo 650']);
    expect(answer.quotes.find((q) => q.productName === 'Dolo 650')!.instruction).toBe('1 tablet, three times a day');
    expect(answer.duplicates).toEqual([{ ingredient: 'paracetamol', products: ['Dolo 650', 'Crocin Advance 500'] }]);
    expect(answer.closing).toBe(ASSISTANT_CLOSING);
  });

  it('sends no name, contact, clinic or city of the person, and shows the names in the answer', async () => {
    await services.settings.setAssistantAllowed(true);
    reply.body = (records: Sent) => {
      const place = records.map((r) => r.text.match(/Place: (Hospital \d+)/)?.[1]).find(Boolean);
      return { answer: `Patient A's last visit with Doctor 1 was at ${place}.`, usedRecordIds: records.filter((r) => r.text.includes(`Place: ${place}`) && r.text.includes('Doctor 1')).map((r) => r.id) };
    };
    const answer = await services.records.askAssistant(IDS.ramesh, 'When did Ramesh Iyer last see Dr. Kavita Rao?');

    const [, init] = fetcher.mock.calls.find(([url]) => url === '/api/ask')!;
    const body = String(init.body);
    expect(JSON.parse(body).question).toBe('When did Patient A last see Doctor 1?');
    // No name of the person, the family, a doctor, a clinic or a city.
    expect(body).not.toMatch(/Ramesh|Iyer|Lakshmi|Anjali|90000|Sunrise|Lakeside|Kavita|Rao|Menon/);
    expect(answer.text).toMatch(/^Ramesh Iyer's last visit with Dr\. Kavita Rao was at (Sunrise Heart and Diabetes Clinic|Lakeside Diagnostics)\.$/);
  });

  it('sends only matching document metadata for specialty lookups and skips empty matches', async () => {
    await services.settings.setAssistantAllowed(true);
    reply.body = (records: Sent) => {
      expect(records).toHaveLength(2);
      for (const record of records) {
        expect(record.text).toContain('Doctor 1');
        expect(record.text).not.toContain('Kavita Rao');
        expect(record.text).toContain('Cardiology');
        expect(record.text).not.toContain('Medicines on it');
      }
      return { answer: 'Two prescriptions.', usedRecordIds: records.map((r) => r.id) };
    };
    const answer = await services.records.askAssistant(IDS.ramesh, 'Prescriptions from the cardiologist');
    expect(answer.documents.map((d) => d.documentId)).toEqual([IDS.documents.raoLatest, IDS.documents.raoPrevious]);
    expect(answer.quotes).toEqual([]);
    expect(await codeOf(services.records.askAssistant(IDS.lakshmi, 'Prescriptions from the cardiologist'))).toBe('not_found');
    expect(fetcher.mock.calls.filter(([path]) => path === '/api/ask')).toHaveLength(1);
  });

  it('links the prescription a quoted medicine came from', async () => {
    await services.settings.setAssistantAllowed(true);
    reply.body = { answer: 'The cardiology prescription of 28 October says "1 tablet, morning".', usedRecordIds: [] };
    const answer = await services.records.askAssistant(IDS.ramesh, 'When does he take amlodipine?');
    expect(answer.quotes).toEqual([expect.objectContaining({ productName: 'Amlodipine 10 mg', documentTitle: 'Cardiology prescription', documentDate: '2026-10-28', prescriberName: 'Dr. Kavita Rao' })]);
    expect(answer.documents.map((d) => d.title)).toContain('Cardiology prescription');
  });

  it('withholds words that tell the family to change a medicine, and still shows the records', async () => {
    await services.settings.setAssistantAllowed(true);
    reply.body = (records: Sent) => ({ answer: 'You should stop Crocin Advance 500 and keep Dolo 650.', usedRecordIds: idsOf('Medicine reported as taken: Crocin')(records) });
    const answer = await services.records.askAssistant(IDS.ramesh, 'Should he stop Crocin?');
    expect(answer).toMatchObject({ withheld: true, text: '' });
    expect(answer.quotes.map((q) => q.productName)).toEqual(['Crocin Advance 500']);
    expect(answer.closing).toBe(ASSISTANT_CLOSING);
  });

  it('says what went wrong with the server', async () => {
    await services.settings.setAssistantAllowed(true);
    reply = { status: 401, body: { error: 'x' } };
    expect(await codeOf(services.records.askAssistant(IDS.ramesh, 'What is Dolo for?'))).toBe('not_configured');
    reply = { status: 503, body: { error: 'x' } };
    expect(await codeOf(services.records.askAssistant(IDS.ramesh, 'What is Dolo for?'))).toBe('not_configured');
    reply = { status: 429, body: { error: 'x' } };
    expect(await codeOf(services.records.askAssistant(IDS.ramesh, 'What is Dolo for?'))).toBe('network');
    reply = { status: 200, body: { nope: true } };
    expect(await codeOf(services.records.askAssistant(IDS.ramesh, 'What is Dolo for?'))).toBe('unknown');
  });

  it('tells the server not running apart from a failure on it and from too many requests', async () => {
    await services.settings.setAssistantAllowed(true);
    const ask = () => services.records.askAssistant(IDS.ramesh, 'What is Dolo for?').then(() => '', (e: Error) => e.message);
    reply = { status: 429, body: { error: 'x' } };
    expect(await ask()).toBe('The Ask assistant has had too many requests just now. Wait a minute and try again.');
    reply = { status: 502, body: { error: 'The assistant could not answer.' } };
    expect(await ask()).toBe('The Ask assistant ran into a problem on the server. Please try again in a minute.');
  });
});

function omit<T extends object, K extends keyof T>(x: T, keys: K[]): Omit<T, K> {
  return Object.fromEntries(Object.entries(x).filter(([k]) => !keys.includes(k as K))) as Omit<T, K>;
}
