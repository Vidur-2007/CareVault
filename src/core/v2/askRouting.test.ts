import { ServiceError } from '../../contract/types';
// @vitest-environment node
// Ask's routes in the core: the preview is exactly what /api/ask receives, the server's route is
// read when it is sent (and its absence tolerated), a general question goes to /api/ask/general
// masked and without records, and the model on this device gets the records with nothing sent.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDS } from '../../contract/fixtures/sampleCase';
import type { CareVaultServices } from '../../contract/services';
import { RECORDS_DO_NOT_SAY } from '../../contract/assistant';
import { createRealServicesV2 } from './createRealServicesV2';
import { CareVaultDbV2 } from './db/schema';

let counter = 0;
let db: CareVaultDbV2;
let services: CareVaultServices;
let fetcher: ReturnType<typeof vi.fn>;
let health: Record<string, unknown>;
let general: () => Response;
const ROUTE = {
  provider: 'qwen-backup', model: 'Qwen/Qwen2.5-7B-Instruct', ms: 46_000,
  attempts: [{ endpoint: 'primary', outcome: 'timeout', ms: 40_000 }, { endpoint: 'backup', outcome: 'ok', ms: 6_000 }],
};

beforeEach(async () => {
  health = { ok: true, assistant: true, cloudReading: true, assistantModel: 'qwen' };
  general = () => Response.json({ answer: 'Metformin is a medicine for type 2 diabetes. Patient A asked.', sources: ['https://medlineplus.gov/druginfo/meds/a696005.html', 7], route: { provider: 'gemini', model: 'gemini-2.5-flash', ms: 900, attempts: [{ endpoint: 'gemini', outcome: 'ok', ms: 900 }] } });
  db = new CareVaultDbV2(`ask-routing-${(counter += 1)}`);
  fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/health') return Response.json(health);
    // The model cites the records it read that mention Amlodipine: the device's answer check needs one.
    if (url === '/api/ask') {
      const records = (JSON.parse(String(init!.body)) as { records: { id: string; text: string }[] }).records;
      return Response.json({ answer: 'Patient A takes Amlodipine.', usedRecordIds: records.filter((r) => /Amlodipine/.test(r.text)).map((r) => r.id).slice(0, 1), route: ROUTE });
    }
    if (url === '/api/ask/general') return general();
    return new Response('', { status: 404 });
  });
  services = createRealServicesV2({ db, fetch: fetcher as unknown as typeof fetch });
  await services.profiles.loadSampleProfile();
  await services.settings.setAssistantAllowed(true);
});

afterEach(async () => {
  db.close();
  await db.delete();
});

const bodyOf = (url: string) => {
  const call = fetcher.mock.calls.find(([u]) => u === url);
  return call ? JSON.parse(String((call[1] as RequestInit).body)) as { question: string; records?: { id: string; text: string }[] } : null;
};

describe('Ask routes in the core', () => {
  it('previews exactly what /api/ask receives, sends nothing to preview, and reads the route', async () => {
    const q = 'How does Ramesh Iyer take Amlodipine?';
    const preview = await services.records.previewAssistant(IDS.ramesh, q);
    expect(fetcher.mock.calls.some(([u]) => u === '/api/ask')).toBe(false);
    expect(preview.to).toBe('records');
    expect(preview.question).toBe('How does Patient A take Amlodipine?');
    expect(JSON.stringify(preview)).not.toMatch(/Ramesh|Iyer/);
    expect(preview.masked.name).toBeGreaterThanOrEqual(1);

    const answer = await services.records.askAssistant(IDS.ramesh, q);
    expect(bodyOf('/api/ask')).toEqual({ question: preview.question, records: preview.records });
    expect(answer.text).toBe('Ramesh Iyer takes Amlodipine.');
    expect(answer.route).toEqual(ROUTE);
    expect(answer.answeredBy).toEqual({ where: 'server', model: 'Qwen/Qwen2.5-7B-Instruct', ms: 46_000 });
    expect(answer.masked).toEqual(preview.masked);
  });

  it('keeps each server try when no model could answer, so the trace can show the timeouts', async () => {
    const tries = { provider: 'qwen-backup', model: 'Qwen/Qwen2.5-7B-Instruct', ms: 80_000, attempts: [{ endpoint: 'primary', outcome: 'timeout', ms: 40_000 }, { endpoint: 'backup', outcome: 'timeout', ms: 40_000 }] };
    fetcher.mockImplementation(async (url: string) => (url === '/api/ask' ? Response.json({ error: 'The assistant took too long.', route: tries }, { status: 504 }) : Response.json(health)));
    const error = await services.records.askAssistant(IDS.ramesh, 'How does Ramesh Iyer take Amlodipine?').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ServiceError);
    expect((error as ServiceError).message).toBe('The assistant took too long to answer.');
    expect((error as ServiceError).route).toEqual(tries);
  });

  it('works with an older server that sends no route', async () => {
    fetcher.mockImplementation(async (url: string) => (url === '/api/ask' ? Response.json({ answer: 'Fine.', usedRecordIds: [] }) : Response.json(health)));
    const answer = await services.records.askAssistant(IDS.ramesh, 'How is Amlodipine taken?');
    expect(answer.route).toBeUndefined();
    expect(answer.answeredBy).toEqual({ where: 'server', model: null, ms: null });
  });

  it('holds every server answer to the device’s answer check: Modal primary or backup, and Gemini', async () => {
    const q = 'How is Amlodipine taken?';
    const reply = (body: unknown) => fetcher.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/health') return Response.json(health);
      const records = url === '/api/ask' ? (JSON.parse(String(init!.body)) as { records: { id: string; text: string }[] }).records : [];
      return Response.json(typeof body === 'function' ? body(records) : body);
    });
    const amlodipine = (records: { id: string; text: string }[]) => records.filter((r) => /Amlodipine 10 mg/.test(r.text)).map((r) => r.id).slice(0, 1);
    for (const provider of ['qwen', 'qwen-backup'] as const) {
      const route = { ...ROUTE, provider };
      reply((r: { id: string; text: string }[]) => ({ answer: 'Take two tablets now.', usedRecordIds: amlodipine(r), route }));
      expect(await services.records.askAssistant(IDS.ramesh, q)).toMatchObject({ text: '', withheld: true, checked: { ok: false, reason: 'advice' }, route: { provider } });
      // A record id the device did not send counts for nothing.
      reply({ answer: 'Amlodipine 10 mg is on the list.', usedRecordIds: ['zz9'], route });
      expect(await services.records.askAssistant(IDS.ramesh, q)).toMatchObject({ text: '', checked: { ok: false, reason: 'not_cited' } });
      reply((r: { id: string; text: string }[]) => ({ answer: 'Amlodipine 10 mg: 1 tablet, morning.', usedRecordIds: amlodipine(r), route }));
      expect(await services.records.askAssistant(IDS.ramesh, q)).toMatchObject({ text: 'Amlodipine 10 mg: 1 tablet, morning.', checked: { ok: true } });
    }
    reply({ answer: 'Metformin is a medicine for type 2 diabetes.', sources: [] });
    expect(await services.records.askGeneral(IDS.ramesh, 'What is metformin?')).toMatchObject({ text: '', checked: { ok: false, reason: 'no_source' } });
    reply({ answer: 'Metformin is usually 500 mg twice daily.', sources: ['NHS'] });
    expect(await services.records.askGeneral(IDS.ramesh, 'What is metformin?')).toMatchObject({ text: '', withheld: true, checked: { reason: 'dose' } });
  });

  it('says whether the server has a general model and a backup; an older server has neither', async () => {
    expect(await services.settings.get()).toMatchObject({ generalAvailable: false, assistantBackup: false });
    health = { ...health, general: true, assistantBackup: true };
    const newer = createRealServicesV2({ db, fetch: fetcher as unknown as typeof fetch });
    expect(await newer.settings.get()).toMatchObject({ generalAvailable: true, assistantBackup: true });
  });

  it('sends a general question masked, with no records, and puts names back into the answer', async () => {
    const q = 'What is metformin used for? Ask Dr. Kavita Rao, call 98400 12345, Ramesh Iyer DOB 12/03/1955';
    const preview = await services.records.previewGeneral(IDS.ramesh, q);
    expect(preview).toMatchObject({ to: 'general', records: [] });
    expect(preview.question).not.toMatch(/Ramesh|Iyer|Kavita|98400|1955/);
    expect(preview.masked).toMatchObject({ name: 1, doctor: 1, phone: 1, birth: 1 });

    const answer = await services.records.askGeneral(IDS.ramesh, q);
    const sent = bodyOf('/api/ask/general')!;
    expect(sent).toEqual({ question: preview.question });
    expect(sent.records).toBeUndefined();
    expect(answer.text).toContain('Ramesh Iyer asked');
    expect(answer.sources).toEqual(['https://medlineplus.gov/druginfo/meds/a696005.html']);
    expect(answer.route?.provider).toBe('gemini');
    const log = await services.activity.list();
    expect(log[0]).toMatchObject({ kind: 'ask', count: 0, model: 'gemini', ok: true });
  });

  it('a general question needs AI to be on, and says when the server has no general model', async () => {
    general = () => Response.json({ error: 'off', code: 'general_off' }, { status: 503 });
    await expect(services.records.askGeneral(IDS.ramesh, 'What is HbA1c?')).rejects.toMatchObject({ code: 'not_configured' });
    general = () => new Response('Not found', { status: 404 });
    await expect(services.records.askGeneral(IDS.ramesh, 'What is HbA1c?')).rejects.toMatchObject({ code: 'not_configured' });
    await services.settings.setAssistantAllowed(false);
    await expect(services.records.askGeneral(IDS.ramesh, 'What is HbA1c?')).rejects.toMatchObject({ code: 'cloud_consent_required' });
  });

  it('answers on this device without sending anything or needing consent, most relevant records first', async () => {
    await services.settings.setAssistantAllowed(false);
    fetcher.mockClear();
    const onDevice = vi.fn(async (_q: string, records: { id: string; text: string }[]) => ({
      answer: 'Amlodipine: 1 tablet, morning.', usedRecordIds: [records[0].id], model: 'Qwen2.5-1.5B', ms: 1200,
    }));
    const answer = await services.records.askAssistant(IDS.ramesh, 'How is Amlodipine taken?', { onDevice });
    expect(fetcher.mock.calls.filter(([u]) => String(u).startsWith('/api/ask'))).toEqual([]);
    const [question, records] = onDevice.mock.calls[0];
    expect(question).toBe('How is Amlodipine taken?');
    expect(records[0].text).toMatch(/Amlodipine/);
    expect(records.reduce((n, r) => n + r.text.length, 0)).toBeLessThanOrEqual(9_000);
    expect(answer.answeredBy).toMatchObject({ where: 'device', model: 'Qwen2.5-1.5B', ms: 1200, check: 'grounded' });
    expect(answer.text).toBe('Amlodipine: 1 tablet, morning.');
    expect(await services.activity.list()).toEqual([]);
  });

  it('does not show a small model’s answer as a fact when it cites nothing, and answers "the records do not say" itself', async () => {
    const invents = vi.fn(async () => ({ answer: 'No.', usedRecordIds: [], model: 'Qwen2.5-0.5B', ms: 300 }));
    const allergy = await services.records.askAssistant(IDS.ramesh, 'Is he allergic to penicillin?', { onDevice: invents });
    expect(invents).not.toHaveBeenCalled();
    expect(allergy.text).toBe(RECORDS_DO_NOT_SAY);
    expect(allergy.answeredBy?.check).toBe('records_do_not_say');

    const cited = await services.records.askAssistant(IDS.ramesh, 'How is Amlodipine taken?', { onDevice: invents });
    expect(invents).toHaveBeenCalledTimes(1);
    expect(cited.text).toBe('');
    expect(cited.answeredBy?.check).toBe('not_found');
  });

  it('passes the model’s safety check on from every route, and never shows the words it flags', async () => {
    const q = 'How is Amlodipine taken?';
    const urgent = { urgent: true, forDoctor: false, reason: 'overdose or poisoning' };
    const doctor = { urgent: false, forDoctor: true, reason: 'dose decision' };
    const passed = { urgent: false, forDoctor: false, reason: 'none' };
    const reply = (body: (records: { id: string; text: string }[]) => unknown) => fetcher.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/health') return Response.json(health);
      const records = url === '/api/ask' ? (JSON.parse(String(init!.body)) as { records: { id: string; text: string }[] }).records : [];
      return Response.json(body(records));
    });
    const words = 'Patient A takes Amlodipine 10 mg: 1 tablet, morning.';
    const used = (records: { id: string; text: string }[]) => records.filter((r) => /Amlodipine 10 mg/.test(r.text)).map((r) => r.id).slice(0, 1);
    // Modal primary and backup, and Gemini answering record questions.
    for (const provider of ['qwen', 'qwen-backup', 'gemini'] as const) {
      const route = { ...ROUTE, provider };
      for (const triage of [urgent, doctor]) {
        reply((r) => ({ answer: words, usedRecordIds: used(r), triage, route }));
        const a = await services.records.askAssistant(IDS.ramesh, q);
        expect(a).toMatchObject({ text: '', triage, route: { provider } });
        expect(a.quotes.length).toBeGreaterThan(0);
      }
      reply((r) => ({ answer: words, usedRecordIds: used(r), triage: passed, route }));
      expect(await services.records.askAssistant(IDS.ramesh, q)).toMatchObject({ text: 'Ramesh Iyer takes Amlodipine 10 mg: 1 tablet, morning.', triage: passed });
    }
    // A flagged reply from a server that let the answer go empty.
    reply(() => ({ answer: '', usedRecordIds: [], triage: urgent, route: ROUTE }));
    expect(await services.records.askAssistant(IDS.ramesh, q)).toMatchObject({ text: '', triage: urgent });
    // Gemini, for a general question.
    reply(() => ({ answer: 'Metformin is a medicine for type 2 diabetes.', sources: ['NHS'], triage: doctor }));
    expect(await services.records.askGeneral(IDS.ramesh, 'What is metformin?')).toMatchObject({ text: '', triage: doctor });
    reply(() => ({ answer: 'Metformin is a medicine for type 2 diabetes.', sources: ['NHS'], triage: { urgent: 'true', reason: 'anything at all' } }));
    expect(await services.records.askGeneral(IDS.ramesh, 'What is metformin?')).toMatchObject({ text: '', triage: { urgent: true, forDoctor: false, reason: 'emergency happening now' } });
  });

  it('an older server without triage: no flag, the answer is shown as before', async () => {
    fetcher.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/health') return Response.json(health);
      const records = (JSON.parse(String(init!.body)) as { records: { id: string; text: string }[] }).records;
      return Response.json({ answer: 'Patient A takes Amlodipine.', usedRecordIds: records.filter((r) => /Amlodipine/.test(r.text)).map((r) => r.id).slice(0, 1) });
    });
    const a = await services.records.askAssistant(IDS.ramesh, 'How is Amlodipine taken?');
    expect(a.text).toBe('Ramesh Iyer takes Amlodipine.');
    expect(a.triage).toBeUndefined();
  });
});
