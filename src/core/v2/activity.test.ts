// @vitest-environment node
// The privacy activity log in the core: each request that sends something off the device is listed,
// also when it fails, with counts only: never the question, record text or a value.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { activityEntry, activityText, addActivity, MAX_ACTIVITY, readActivity } from '../../contract/activity';
import { IDS } from '../../contract/fixtures/sampleCase';
import type { CareVaultServices } from '../../contract/services';
import type { OcrEngineV2 } from './reading/ocr';
import type { ReadingDepsV2 } from './reading/read';
import { createRealServicesV2 } from './createRealServicesV2';
import { CareVaultDbV2 } from './db/schema';
import { opened } from './db/opened';

let counter = 0;
let db: CareVaultDbV2;
let services: CareVaultServices;
let fetcher: ReturnType<typeof vi.fn>;
let cloud: ReturnType<typeof vi.fn>;
let askFails = false;
const QUESTION = 'Is my sugar of 182 mg/dL after Metformin 500 mg too high?';

beforeEach(async () => {
  let ms = Date.parse('2026-11-14T09:00:00+05:30');
  let n = 0;
  askFails = false;
  db = new CareVaultDbV2(`activity-${(counter += 1)}`);
  fetcher = vi.fn(async (url: string) => {
    if (url === '/api/health') return Response.json({ ok: true, assistant: true, cloudReading: true, assistantModel: 'qwen' });
    if (url === '/api/ask') return askFails ? new Response('', { status: 502 }) : Response.json({ answer: 'The records list Metformin.', usedRecordIds: [] });
    return new Response('', { status: 404 });
  });
  cloud = vi.fn(async () => ({ documentType: 'other', documentDate: null, prescriberName: null, lines: [], engine: 'cloud', rawText: 'Blood sugar 182 mg/dL', needsCloud: false }));
  const engine: OcrEngineV2 = { name: 'tesseract', recognize: async () => ({ text: '~~', confidence: 0.1, lines: [] }), dispose: async () => undefined };
  const reading: ReadingDepsV2 = {
    pdfPages: async () => ({ pageCount: 1, pages: [''] }),
    renderPdfPage: async () => new Blob(['page'], { type: 'image/png' }),
    engines: async () => [engine],
    cloud: cloud as never,
  };
  services = createRealServicesV2({ db, now: () => new Date((ms += 1000)), newId: () => `id-${(n += 1)}`, fetch: fetcher as unknown as typeof fetch, reading });
  await services.profiles.loadSampleProfile();
  await services.settings.setAssistantAllowed(true);
});

afterEach(async () => {
  db.close();
  await db.delete();
});

const photo = () => new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])], { type: 'image/png' });

describe('what the log records', () => {
  it('starts empty: nothing has left the device', async () => {
    expect(await services.activity.list()).toEqual([]);
  });

  it('Ask: how many records went to which model, also when it failed; never the question', async () => {
    await services.settings.get(); // as the app does: the server says which model answers
    await services.records.askAssistant(IDS.ramesh, QUESTION);
    askFails = true;
    await expect(services.records.askAssistant(IDS.ramesh, QUESTION)).rejects.toBeTruthy();
    const log = await services.activity.list();
    expect(log.map((e) => [e.kind, e.profileId, e.model, e.ok])).toEqual([['ask', IDS.ramesh, 'qwen', false], ['ask', IDS.ramesh, 'qwen', true]]);
    const sent = JSON.parse(String(fetcher.mock.calls.find(([u]) => u === '/api/ask')![1].body)) as { records: unknown[] };
    expect(log[1].count).toBe(sent.records.length);
    const stored = JSON.stringify((await opened(db).settings.get('activityLog'))?.value);
    for (const secret of ['sugar', '182', 'Metformin', 'Ramesh', 'Patient A']) expect(stored).not.toContain(secret);
  });

  it('cloud reading: one line per page image sent, also when the reading fails; never what was read', async () => {
    const { record } = await services.documents.add(IDS.ramesh, photo(), { source: 'upload' });
    await services.reading.read(record.id, { allowCloud: true });
    cloud.mockRejectedValueOnce(new Error('offline'));
    await expect(services.reading.read(record.id, { allowCloud: true })).rejects.toBeTruthy();
    // Without permission nothing is sent, and nothing is logged.
    await expect(services.reading.read(record.id, { allowCloud: false })).rejects.toMatchObject({ code: 'cloud_consent_required' });
    const log = await services.activity.list();
    expect(log.map((e) => [e.kind, e.count, e.ok])).toEqual([['cloud_read', 1, false], ['cloud_read', 1, true]]);
    expect(JSON.stringify(log)).not.toMatch(/182|sugar/i);
  });

  it('deleting a person deletes their lines; clear deletes the rest', async () => {
    await services.records.askAssistant(IDS.ramesh, QUESTION);
    await services.records.askAssistant(IDS.lakshmi, 'What does the thyroid report say?');
    await services.profiles.remove(IDS.ramesh, { leaveLinks: true });
    expect((await services.activity.list()).map((e) => e.profileId)).toEqual([IDS.lakshmi]);
    await services.activity.clear();
    expect(await services.activity.list()).toEqual([]);
  });

  it('erasing the device erases the log; the answer and the general question are never in it', async () => {
    fetcher.mockImplementation(async (url: string) => {
      if (url === '/api/ask/general') return Response.json({ answer: 'Ramesh: metformin lowers sugar. Ask a doctor.', sources: ['NHS'] });
      return Response.json({ answer: 'Patient A takes Metformin 500 mg, sugar 182.', usedRecordIds: [] });
    });
    await services.records.askAssistant(IDS.ramesh, QUESTION);
    await services.records.askGeneral(IDS.ramesh, 'What is metformin for Ramesh?');
    const stored = JSON.stringify((await opened(db).settings.get('activityLog'))?.value);
    for (const secret of ['sugar', '182', 'Metformin', 'metformin', 'Ramesh', 'Patient A', 'NHS']) expect(stored).not.toContain(secret);
    expect(await services.activity.list()).toHaveLength(2);
    await services.device.eraseAll({ leaveLinks: true });
    expect(await opened(db).settings.get('activityLog')).toBeUndefined();
    expect(await services.activity.list()).toEqual([]);
  });
});

describe('the entries themselves', () => {
  it('keep only the known fields, whatever is passed in', () => {
    const sneaky = { kind: 'ask', profileId: 'p1', count: 2.6, model: 'qwen', ok: true, question: QUESTION, token: 'ya29.secret', revokeToken: 'r', key: 'k' } as never;
    expect(activityEntry(sneaky, 'a1', '2026-11-14T10:00:00.000Z')).toEqual({ id: 'a1', at: '2026-11-14T10:00:00.000Z', kind: 'ask', profileId: 'p1', count: 3, model: 'qwen', ok: true });
    const share = activityEntry({ kind: 'share_created', profileId: 'p1', count: 1, expiresAt: '2026-11-14T10:10:00Z', once: true, ok: true, url: 'https://x/share/1#key' } as never, 'a2', '2026-11-14T10:00:00.000Z');
    expect(share).toEqual({ id: 'a2', at: '2026-11-14T10:00:00.000Z', kind: 'share_created', profileId: 'p1', count: 1, expiresAt: '2026-11-14T10:10:00.000Z', once: true, ok: true });
    expect(readActivity([{ kind: 'unknown', id: 'x', at: 'y' }, 'junk', null])).toEqual([]);
    expect(readActivity('junk')).toEqual([]);
  });

  it('newest first, at most 500', () => {
    let log: unknown = [];
    for (let i = 0; i < MAX_ACTIVITY + 5; i += 1) {
      log = addActivity(log, activityEntry({ kind: 'gmail_import', profileId: null, count: 1, ok: true }, `g${String(i).padStart(4, '0')}`, new Date(Date.UTC(2026, 10, 14, 0, 0, i)).toISOString()));
    }
    const list = readActivity(log);
    expect(list).toHaveLength(MAX_ACTIVITY);
    expect(list[0].id).toBe(`g${String(MAX_ACTIVITY + 4).padStart(4, '0')}`);
  });

  it('read in plain words', () => {
    const at = '2026-11-14T10:00:00.000Z';
    const fmt = () => '14 Nov, 3:40 pm';
    expect(activityText(activityEntry({ kind: 'ask', profileId: null, count: 1, model: 'qwen', ok: true }, 'a', at), fmt).detail)
      .toBe('1 record sent to the assistant (Qwen, the open model on Modal), with names, contact details and record numbers taken out first.');
    expect(activityText(activityEntry({ kind: 'share_created', profileId: null, count: 2, expiresAt: at, once: true, ok: true }, 'a', at), fmt).detail)
      .toBe('The passport and 2 reports, encrypted on this device, uploaded to the server until 14 Nov, 3:40 pm, to open once only.');
    expect(activityText(activityEntry({ kind: 'cloud_read', profileId: null, count: 1, ok: false }, 'a', at), fmt).detail)
      .toMatch(/^1 page image sent .* It did not complete; what was sent may still have reached the server\.$/);
    expect(activityText(activityEntry({ kind: 'gmail_import', profileId: null, count: 1, ok: true }, 'a', at), fmt).title).toBe('Gmail import');
  });
});
