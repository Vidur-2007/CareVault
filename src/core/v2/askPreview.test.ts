// @vitest-environment node
// "What the cloud sees" is what is sent: the request carries exactly the previewed question and
// records, and if they changed after the preview (a record added, a name edited) nothing is sent.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PREVIEW_STALE } from '../../contract/askCloud';
import { IDS } from '../../contract/fixtures/sampleCase';
import type { CareVaultServices } from '../../contract/services';
import { createRealServicesV2 } from './createRealServicesV2';
import { CareVaultDbV2 } from './db/schema';

let counter = 0;
let db: CareVaultDbV2;
let services: CareVaultServices;
let fetcher: ReturnType<typeof vi.fn>;

beforeEach(async () => {
  let ms = Date.parse('2026-11-14T09:00:00+05:30');
  let n = 0;
  db = new CareVaultDbV2(`ask-preview-${(counter += 1)}`);
  fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as { records?: { id: string }[] };
    if (String(url) === '/api/ask') return Response.json({ answer: 'The records list Amlodipine.', usedRecordIds: (body.records ?? []).slice(0, 1).map((r) => r.id) });
    if (String(url) === '/api/ask/general') return Response.json({ answer: 'A lipid profile measures fats in the blood. Ask a doctor.', sources: ['MedlinePlus'] });
    return new Response('', { status: 404 });
  });
  services = createRealServicesV2({ db, now: () => new Date((ms += 1000)), newId: () => `id-${(n += 1)}`, fetch: fetcher as unknown as typeof fetch });
  await services.profiles.loadSampleProfile();
  await services.settings.setAssistantAllowed(true);
});

afterEach(async () => {
  db.close();
  await db.delete();
});

const bodyOf = (url: string) => JSON.parse(String(fetcher.mock.calls.find(([u]) => u === url)![1].body)) as Record<string, unknown>;
const asks = () => fetcher.mock.calls.filter(([u]) => String(u).startsWith('/api/ask'));

describe('the preview is the payload', () => {
  it('a record question sends exactly the previewed question and records, and nothing else', async () => {
    const preview = await services.records.previewAssistant(IDS.ramesh, 'How is Amlodipine taken?');
    await services.records.askAssistant(IDS.ramesh, 'How is Amlodipine taken?', { approved: preview });
    expect(bodyOf('/api/ask')).toEqual({ question: preview.question, records: preview.records });
  });

  it('a general question sends exactly the previewed question, and nothing else', async () => {
    const preview = await services.records.previewGeneral(IDS.ramesh, 'What is a lipid profile for Ramesh?');
    await services.records.askGeneral(IDS.ramesh, 'What is a lipid profile for Ramesh?', { approved: preview });
    expect(bodyOf('/api/ask/general')).toEqual({ question: preview.question });
  });

  it('a record changed after the preview: nothing is sent, and the activity log has nothing', async () => {
    const preview = await services.records.previewAssistant(IDS.ramesh, 'How is Amlodipine taken?');
    await services.health.add(IDS.ramesh, { kind: 'allergy', text: 'Sulfa drugs', noneKnown: false, source: 'caregiver_reported', documentId: null });
    await expect(services.records.askAssistant(IDS.ramesh, 'How is Amlodipine taken?', { approved: preview })).rejects.toMatchObject({ code: 'stale', message: PREVIEW_STALE });
    expect(asks()).toEqual([]);
    expect(await services.activity.list()).toEqual([]);
  });

  it('a name changed after the preview of a general question: nothing is sent', async () => {
    const preview = await services.records.previewGeneral(IDS.ramesh, 'Ravi asked what a lipid profile is');
    await services.profiles.update(IDS.ramesh, { emergencyContact: 'Ravi, +91 98400 12345' });
    await expect(services.records.askGeneral(IDS.ramesh, 'Ravi asked what a lipid profile is', { approved: preview })).rejects.toMatchObject({ code: 'stale' });
    expect(asks()).toEqual([]);
  });

  it('a preview of another question, or for the other destination, is not approval', async () => {
    const other = await services.records.previewAssistant(IDS.ramesh, 'How is Metformin taken?');
    await expect(services.records.askAssistant(IDS.ramesh, 'How is Amlodipine taken?', { approved: other })).rejects.toMatchObject({ code: 'stale' });
    const general = await services.records.previewGeneral(IDS.ramesh, 'How is Amlodipine taken?');
    await expect(services.records.askAssistant(IDS.ramesh, 'How is Amlodipine taken?', { approved: general })).rejects.toMatchObject({ code: 'stale' });
    expect(asks()).toEqual([]);
  });
});
