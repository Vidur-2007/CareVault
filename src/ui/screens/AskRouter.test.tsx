// Ask's privacy router on screen: where each question goes and why, what the cloud sees before
// anything is sent, the live trace, the emergency numbers, and a slow first answer that keeps the
// question. The on-device model is mocked (ui/lib/localModel.ts).
import '../test/configureTesting';
import { StrictMode } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GENERAL_UNAVAILABLE } from '../../contract/askRouter';
import { generalAnswerFrom } from '../../contract/assistant';
import { IDS } from '../../contract/fixtures/sampleCase';
import type { CareVaultServices } from '../../contract/services';
import { ServiceError, type AssistantAnswer } from '../../contract/types';
import { App } from '../app/App';
import { routes } from '../app/routes';
import { createMockServicesV2 } from '../mock/v2/createMockServicesV2';
import { ASSISTANT_STARTING, MODEL_FOR_DOCTOR, MODEL_URGENT } from './ask/askText';
import { PREVIEW_KEYS } from './ask/previewPrefs';
import { setFeatureOn } from '../features/flags';

const engine = vi.hoisted(() => ({
  enabled: false,
  downloaded: false,
  state: { kind: 'off' } as { kind: string; model?: string },
  answer: null as null | ((q: string, records: { id: string; text: string }[]) => Promise<unknown>),
}));
vi.mock('../lib/localModel', () => ({
  webGpuAvailable: async () => true,
  localModelEnabled: () => engine.enabled,
  // Asynchronous, like the real engine (it looks in the Cache API).
  localModelDownloaded: async () => engine.downloaded,
  setLocalModelEnabled: () => {},
  getLocalModelState: () => engine.state,
  subscribeLocalModel: () => () => {},
  loadLocalModel: async () => {},
  answerLocally: (q: string, records: { id: string; text: string }[]) => engine.answer!(q, records),
  removeLocalModel: async () => {},
}));

const make = () => createMockServicesV2({ delayMs: 0 });
async function renderAt(services: CareVaultServices, path = '/ask') {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<StrictMode><App services={services} router={router} /></StrictMode>);
  return router;
}
async function askHere(text: string, user: Pick<typeof userEvent, 'clear' | 'type'> = userEvent) {
  const box = await screen.findByRole('searchbox');
  await user.clear(box);
  await user.type(box, `${text}{Enter}`);
}
const withSettings = (s: CareVaultServices, over: Partial<Awaited<ReturnType<CareVaultServices['settings']['get']>>>) => {
  const real = s.settings.get.bind(s.settings);
  vi.spyOn(s.settings, 'get').mockImplementation(async () => ({ ...(await real()), ...over }));
};
const steps = async (region: HTMLElement) => within(await within(region).findByRole('list', { name: 'Steps that ran' })).getAllByRole('listitem').map((li) => li.textContent ?? '');

let fetchSpy: ReturnType<typeof vi.spyOn>;
// These tests are about one question at a time: follow-ups (on by default) are tested in
// features/ask-followups/, so the module is off here.
beforeEach(() => {
  setFeatureOn('ask-followups', false);
  engine.enabled = false;
  engine.downloaded = false;
  engine.state = { kind: 'off' };
  engine.answer = null;
  fetchSpy = vi.spyOn(globalThis, 'fetch');
});
afterEach(() => {
  setFeatureOn('ask-followups', true);
  vi.restoreAllMocks();
  vi.useRealTimers();
  localStorage.removeItem(PREVIEW_KEYS.records);
  localStorage.removeItem(PREVIEW_KEYS.general);
  localStorage.removeItem('cv.profileId');
});

describe('Ask: record questions', () => {
  it('answers on this device when the on-device model is on and ready: nothing is fetched or previewed', async () => {
    engine.enabled = true;
    engine.state = { kind: 'ready', model: 'Qwen2.5-1.5B-Instruct' };
    engine.answer = vi.fn(async (_q: string, records: { id: string; text: string }[]) => ({
      answer: 'Amlodipine 10 mg: 1 tablet, morning.',
      usedRecordIds: [records.find((r) => /Amlodipine/.test(r.text))!.id],
      model: 'Qwen2.5-1.5B-Instruct', ms: 800,
    }));
    const s = make();
    const ask = vi.spyOn(s.records, 'askAssistant');
    const preview = vi.spyOn(s.records, 'previewAssistant');
    await renderAt(s);
    await askHere('How is Amlodipine taken?');
    const region = await screen.findByRole('region', { name: 'Assistant' });
    expect(await within(region).findByText('Amlodipine 10 mg: 1 tablet, morning.')).toBeInTheDocument();
    expect(within(region).getByText(/Answered by the small model on this device: check the records it used/)).toBeInTheDocument();
    expect(within(region).getByRole('list', { name: 'What the prescriptions say' })).toHaveTextContent('Amlodipine 10 mg');
    expect(ask).toHaveBeenCalledWith(IDS.ramesh, 'How is Amlodipine taken?', expect.objectContaining({ onDevice: expect.any(Function) }));
    expect(engine.answer).toHaveBeenCalledTimes(1);
    expect(preview).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: 'What the cloud sees' })).toBeNull();
    const trace = await steps(region);
    expect(trace.some((t) => /Privacy router · Where it was answered.*answered on this device: nothing was sent/.test(t))).toBe(true);
    expect(trace.some((t) => /AI model · On this device: Qwen2\.5-1\.5B-Instruct/.test(t))).toBe(true);
    expect(trace.at(-1)).toMatch(/Nothing\. The model ran in this browser\./);
  });

  it('lists the saved visit questions from this device even with AI on: no model, no preview, no doctor flag', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    const ask = vi.spyOn(s.records, 'askAssistant');
    const preview = vi.spyOn(s.records, 'previewAssistant');
    await renderAt(s);
    await askHere('What questions did I save?');
    expect(await screen.findByText('Does Rosuvastatin replace Atorvastatin, or should he take both?')).toBeInTheDocument();
    expect(screen.getByText('Can he use Dolo 650 and Crocin Advance on the same day? Both contain paracetamol.')).toBeInTheDocument();
    expect(ask).not.toHaveBeenCalled();
    expect(preview).not.toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: 'What the cloud sees' })).toBeNull();
    expect(screen.queryByText(/This is a question for the doctor/)).toBeNull();
  });

  it('uses the on-device model when it is turned on and downloaded but not loaded yet', async () => {
    engine.enabled = true;
    engine.downloaded = true;
    engine.state = { kind: 'off' };
    engine.answer = vi.fn(async (_q: string, records: { id: string; text: string }[]) => ({
      answer: 'Amlodipine 10 mg: 1 tablet, morning.',
      usedRecordIds: [records.find((r) => /Amlodipine/.test(r.text))!.id],
      model: 'Qwen2.5-1.5B-Instruct', ms: 900,
    }));
    const s = make();
    const preview = vi.spyOn(s.records, 'previewAssistant');
    await renderAt(s);
    await askHere('How is Amlodipine taken?');
    const region = await screen.findByRole('region', { name: 'Assistant' });
    expect(await within(region).findByText('Amlodipine 10 mg: 1 tablet, morning.')).toBeInTheDocument();
    expect(engine.answer).toHaveBeenCalledTimes(1);
    expect(preview).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('does not present a small model’s answer as a fact when it cites no record', async () => {
    engine.enabled = true;
    engine.state = { kind: 'ready', model: 'Qwen2.5-0.5B-Instruct' };
    engine.answer = async () => ({ answer: 'Take two now.', usedRecordIds: [], model: 'Qwen2.5-0.5B-Instruct', ms: 300 });
    await renderAt(make());
    await askHere('How is Amlodipine taken?');
    const region = await screen.findByRole('region', { name: 'Assistant' });
    expect(await within(region).findByText(/The on-device model could not find this in the records/)).toBeInTheDocument();
    expect(region).not.toHaveTextContent('Take two now');
  });

  it('shows exactly what the cloud sees, masked, and sends only after Send; "Don’t show this again" is remembered', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    withSettings(s, { assistantModel: 'qwen' });
    const ask = vi.spyOn(s.records, 'askAssistant');
    await renderAt(s);
    await askHere('How does Ramesh take Amlodipine?');
    const preview = await screen.findByRole('region', { name: 'What the cloud sees' });
    expect(preview).toHaveTextContent('Nothing has been sent yet');
    expect(preview).toHaveTextContent('the private model on Modal');
    expect(preview).toHaveTextContent('How does Patient A take Amlodipine?');
    expect(preview).not.toHaveTextContent('Ramesh');
    expect(within(preview).getByRole('list', { name: 'Records to send' }).children.length).toBeGreaterThan(0);
    expect(preview).toHaveTextContent(/Masked on this device: 1 name/);
    // The trace waits for the family.
    const region = screen.getByRole('region', { name: 'Assistant' });
    expect((await steps(region)).at(-1)).toMatch(/What the cloud sees.*Waiting for you/);
    await new Promise((r) => setTimeout(r, 30));
    expect(ask).not.toHaveBeenCalled();

    await userEvent.click(within(preview).getByRole('checkbox', { name: /Don’t show this again/ }));
    await userEvent.click(within(preview).getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
    expect(await within(region).findByRole('list', { name: 'What the prescriptions say' })).toBeInTheDocument();
    expect(within(region).getByText(/What the cloud saw/)).toBeInTheDocument();
    expect(localStorage.getItem(PREVIEW_KEYS.records)).toBe('1');

    // Next question: sent straight away, what was sent one tap away.
    await askHere('How is Metformin taken?');
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('region', { name: 'What the cloud sees' })).toBeNull();
  });

  it('sends the preview it showed, and when the records changed since, shows what would go now instead of sending', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    const preview = vi.spyOn(s.records, 'previewAssistant');
    const ask = vi.spyOn(s.records, 'askAssistant');
    await renderAt(s);
    await askHere('How is Amlodipine taken?');
    const first = await screen.findByRole('region', { name: 'What the cloud sees' });
    const shown = await preview.mock.results[0].value;
    // The records change behind the open preview.
    await s.health.add(IDS.ramesh, { kind: 'note', text: 'Amlodipine taken after breakfast', noneKnown: false, source: 'caregiver_reported', documentId: null });
    await userEvent.click(within(first).getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
    expect(ask.mock.calls[0][2]).toEqual({ approved: shown });
    await expect(ask.mock.results[0].value).rejects.toMatchObject({ code: 'stale' });
    // Nothing went: the new preview waits for Send, with the new note in it.
    const again = await screen.findByRole('region', { name: 'What the cloud sees' });
    await waitFor(() => expect(again).toHaveTextContent('Amlodipine taken after breakfast'));
    expect(preview).toHaveBeenCalledTimes(2);
    await userEvent.click(within(again).getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(2));
    expect(await within(screen.getByRole('region', { name: 'Assistant' })).findByRole('list', { name: 'What the prescriptions say' })).toBeInTheDocument();
  });

  it('sends nothing when the family chooses not to, and shows the device’s own search', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    const ask = vi.spyOn(s.records, 'askAssistant');
    await renderAt(s);
    await askHere('Latest lipid profile');
    const preview = await screen.findByRole('region', { name: 'What the cloud sees' });
    await userEvent.click(within(preview).getByRole('button', { name: 'Don’t send' }));
    const region = screen.getByRole('region', { name: 'Assistant' });
    expect(await within(region).findByText(/^Not sent\. Here is what the search on this device found/)).toBeInTheDocument();
    expect(within(region).getByText('Not sent. Searched on this device.')).toBeInTheDocument();
    expect(within(region).getAllByRole('link', { name: /Lipid profile/ }).length).toBeGreaterThan(0);
    expect((await steps(region)).at(-1)).toMatch(/Nothing\./);
    expect(ask).not.toHaveBeenCalled();
    await userEvent.click(within(region).getByRole('button', { name: 'Review and send' }));
    expect(await screen.findByRole('region', { name: 'What the cloud sees' })).toBeInTheDocument();
  });

  it('shows the full preview once in a visit; after that one line, with the same text a tap away, and still waits for Send', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    const ask = vi.spyOn(s.records, 'askAssistant');
    await renderAt(s);
    await askHere('How is Amlodipine taken?');
    let preview = await screen.findByRole('region', { name: 'What the cloud sees' });
    expect(within(preview).getByRole('checkbox', { name: /Don’t show this again/ })).toBeInTheDocument();
    await userEvent.click(within(preview).getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/Sent masked to/)).toBeInTheDocument();

    await askHere('How is Metformin taken?');
    preview = await screen.findByRole('region', { name: 'What the cloud sees' });
    expect(preview).toHaveTextContent(/Send the masked question to/);
    expect(within(preview).queryByRole('checkbox')).toBeNull();
    expect(within(preview).getByText(/See exactly what is sent/)).toBeInTheDocument();
    expect(within(preview).getByRole('list', { name: 'Records to send' })).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 30));
    expect(ask).toHaveBeenCalledTimes(1);
    await userEvent.click(within(preview).getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(2));
    expect(localStorage.getItem(PREVIEW_KEYS.records)).toBeNull();
  });

  it('leads with the answer: “How this answer was found” is closed until asked for', async () => {
    await renderAt(make());
    await askHere('Latest lipid profile');
    const list = await screen.findByRole('list', { name: 'Steps that ran' });
    expect(list.closest('details')).not.toHaveAttribute('open');
    const summary = within(list.closest('details')!).getByText('How this answer was found');
    await userEvent.click(summary);
    expect(list.closest('details')).toHaveAttribute('open');
    // The answer says where it was made, in one line.
    expect(screen.getByText('Answered on this device. Nothing was sent.')).toBeInTheDocument();
  });
});

describe('Ask: general questions', () => {
  it('without Gemini, answers from the library, and says so', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    const general = vi.spyOn(s.records, 'askGeneral');
    await renderAt(s);
    await askHere('What is HbA1c?');
    expect(await screen.findByRole('region', { name: 'General information' })).toHaveTextContent('HbA1c');
    const trace = await steps(screen.getByRole('region', { name: 'Answer' }));
    expect(trace.some((t) => /Gemini isn’t set up here, so it was answered from the library bundled with the app/.test(t))).toBe(true);
    expect(general).not.toHaveBeenCalled();
  });

  it('without Gemini or a library card, says general questions are not available here', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    await renderAt(s);
    await askHere('What causes high blood pressure?');
    expect(await screen.findByText(GENERAL_UNAVAILABLE)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Assistant' })).toBeNull();
  });

  it('with Gemini, previews only the masked question, then sends it with no records', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    withSettings(s, { generalAvailable: true });
    const general = vi.spyOn(s.records, 'askGeneral');
    const records = vi.spyOn(s.records, 'askAssistant');
    await renderAt(s);
    await askHere('What causes high blood pressure? Reply to Anjali Iyer, anjali@example.com, 98400 12345');
    const preview = await screen.findByRole('region', { name: 'What the cloud sees' });
    expect(preview).toHaveTextContent('Gemini');
    expect(preview).toHaveTextContent('No records go with it.');
    expect(preview).not.toHaveTextContent(/Anjali|Iyer|example\.com|98400/);
    expect(preview).toHaveTextContent('Caregiver A');
    expect(general).not.toHaveBeenCalled();
    await userEvent.click(within(preview).getByRole('button', { name: 'Send' }));
    const region = await screen.findByRole('region', { name: 'General answer' });
    expect(await within(region).findByText(/General information about your question/)).toBeInTheDocument();
    expect(general).toHaveBeenCalledTimes(1);
    expect(records).not.toHaveBeenCalled();
    const trace = await steps(region);
    expect(trace.some((t) => /only the masked question went to Gemini, with no records/.test(t))).toBe(true);
    expect(trace.at(-1)).toMatch(/Only the masked question went to Gemini\. No records\./);
  });

  it('falls back to the library when the server says Gemini is off', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    localStorage.setItem(PREVIEW_KEYS.general, '1');
    withSettings(s, { generalAvailable: true });
    vi.spyOn(s.records, 'askGeneral').mockRejectedValue(new ServiceError('not_configured', 'General health questions are not set up on this server.'));
    await renderAt(s);
    await askHere('What is HbA1c?');
    const region = await screen.findByRole('region', { name: 'General answer' });
    expect(await within(region).findByText(/^Gemini isn’t set up on this server\./)).toBeInTheDocument();
    expect(within(region).getByRole('region', { name: 'General information' })).toHaveTextContent('HbA1c');
  });
});

describe('Ask: the answer checker', () => {
  const guard = { restore: (t: string) => t, masked: {} };

  it('shows the library, not Gemini’s words, when the answer names no source', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    localStorage.setItem(PREVIEW_KEYS.general, '1');
    withSettings(s, { generalAvailable: true });
    vi.spyOn(s.records, 'askGeneral').mockImplementation(async (_p, q) => generalAnswerFrom(q, { answer: 'HbA1c is a blood test of average sugar.', sources: [] }, guard));
    await renderAt(s);
    await askHere('What is HbA1c?');
    const region = await screen.findByRole('region', { name: 'General answer' });
    expect(await within(region).findByText(/The answer came without a source, so it is not shown\. Here is what CareVault’s library says\./)).toBeInTheDocument();
    expect(region).not.toHaveTextContent('average sugar');
    expect(within(region).getByRole('region', { name: 'General information' })).toHaveTextContent('HbA1c');
    const trace = await steps(region);
    expect(trace.filter((t) => /^Answer checker · /.test(t))).toEqual([expect.stringMatching(/Checked before it was shown.*Held back: the answer named no source\./)]);
  });

  it('links a source only on a public health site over https; any other address is plain text', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    localStorage.setItem(PREVIEW_KEYS.general, '1');
    withSettings(s, { generalAvailable: true });
    const sources = ['https://www.nhs.uk/conditions/', 'https://evil.example/share/abc', 'javascript:alert(1)', 'data:text/html,<b>x</b>', 'https://user@medlineplus.gov/', 'https://nhs.uk.evil.example/', 'MedlinePlus'];
    vi.spyOn(s.records, 'askGeneral').mockImplementation(async (_p, q) => generalAnswerFrom(q, { answer: 'HbA1c is a blood test of average sugar over about three months.', sources }, guard));
    await renderAt(s);
    await askHere('What is HbA1c?');
    const region = await screen.findByRole('region', { name: 'General answer' });
    await within(region).findByText(/average sugar/);
    const named = within(region).getByText((_, el) => el?.tagName === 'P' && (el.textContent ?? '').startsWith('Sources:'));
    const links = within(named).getAllByRole('link');
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['https://www.nhs.uk/conditions/']);
    expect(links[0]).toHaveAttribute('rel', 'noopener noreferrer');
    expect(links[0]).toHaveAttribute('referrerpolicy', 'no-referrer');
    for (const text of sources.slice(1)) expect(named).toHaveTextContent(text);
  });

  it('holds back a dose in a general answer and sends the family to a doctor or pharmacist', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    localStorage.setItem(PREVIEW_KEYS.general, '1');
    withSettings(s, { generalAvailable: true });
    vi.spyOn(s.records, 'askGeneral').mockImplementation(async (_p, q) => generalAnswerFrom(q, { answer: 'It is usually treated with 500 mg twice daily.', sources: ['NHS'] }, guard));
    await renderAt(s);
    await askHere('What causes high blood pressure?');
    const region = await screen.findByRole('region', { name: 'General answer' });
    expect(await within(region).findByText(/gave a dose or how often to take a medicine, so it is not shown\. A doctor or pharmacist can answer this\./)).toBeInTheDocument();
    expect(region).not.toHaveTextContent('500 mg');
    expect(JSON.stringify(await steps(region))).not.toMatch(/500 mg|twice daily/);
  });

  it('shows the records found, not the model’s words, when the server’s answer cites no record it was given', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    localStorage.setItem(PREVIEW_KEYS.records, '1');
    const real = await s.records.askAssistant(IDS.ramesh, 'How is Amlodipine taken?');
    vi.spyOn(s.records, 'askAssistant').mockResolvedValue({ ...real, text: '', withheld: false, checked: { ok: false, reason: 'not_cited', cites: 0 } });
    await renderAt(s);
    await askHere('How is Amlodipine taken?');
    const region = await screen.findByRole('region', { name: 'Assistant' });
    expect(await within(region).findByText(/The records don’t say this clearly, so the model’s words are not shown/)).toBeInTheDocument();
    expect(within(region).getByRole('list', { name: 'What the prescriptions say' })).toHaveTextContent('Amlodipine 10 mg');
    // The search on this device is shown openly in its place, not behind Details.
    const found = within(region).getByText('What the search on this device found');
    expect(found.closest('details')).toBeNull();
    const trace = await steps(region);
    expect(trace.filter((t) => /^Answer checker · /.test(t))).toEqual([expect.stringMatching(/cited no record it was given/)]);
  });

  it('checks the library’s cards too, as one step in the trace', async () => {
    await renderAt(make());
    await askHere('What is HbA1c?');
    const trace = await steps(screen.getByRole('region', { name: 'Answer' }));
    expect(trace.filter((t) => /^Answer checker · /.test(t))).toEqual([expect.stringMatching(/1 library card checked: no advice, no dose and no diagnosis/)]);
  });
});

describe('Ask: emergency numbers', () => {
  it('shows 911 beside 112 and 108 in the emergency panel and on the emergency card', async () => {
    await renderAt(make());
    await askHere('I cant breathe');
    const panel = await screen.findByRole('alert');
    expect(panel).toHaveTextContent('Call 112 for emergency help or 108 for an ambulance in India, or 911 in the US.');
    expect(within(panel).getByRole('link', { name: 'Call 911 (US)' })).toHaveAttribute('href', 'tel:911');
    expect(within(panel).getByRole('link', { name: 'Call 112' })).toHaveAttribute('href', 'tel:112');
    expect(within(panel).getByRole('link', { name: 'Call 108 for an ambulance' })).toHaveAttribute('href', 'tel:108');
    document.body.innerHTML = '';
    await renderAt(make(), '/passport/emergency');
    const numbers = await screen.findByRole('list', { name: 'Emergency numbers' });
    expect(within(numbers).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['tel:112', 'tel:108', 'tel:911']);
  });
});

describe('Ask: the model’s own safety check (triage)', () => {
  const URGENT = { urgent: true, forDoctor: false, reason: 'overdose or poisoning' } as const;
  const DOCTOR = { urgent: false, forDoctor: true, reason: 'dose decision' } as const;
  const PASSED = { urgent: false, forDoctor: false, reason: 'none' } as const;
  const WORDS = 'Amlodipine 10 mg: 1 tablet, morning.';
  const onDevice = (triage?: unknown) => {
    engine.enabled = true;
    engine.state = { kind: 'ready', model: 'Qwen2.5-1.5B-Instruct' };
    engine.answer = vi.fn(async (_q: string, records: { id: string; text: string }[]) => ({
      answer: WORDS, usedRecordIds: [records.find((r) => /Amlodipine/.test(r.text))!.id], model: 'Qwen2.5-1.5B-Instruct', ms: 800, ...(triage ? { triage } : {}),
    }));
  };
  const triageSteps = async (region: HTMLElement) => (await steps(region)).filter((t) => /^Safety check · Model’s safety check/.test(t));

  it('on this device, flagged urgent: the emergency panel instead of the answer; "not happening now" still hides the words', async () => {
    onDevice(URGENT);
    await renderAt(make());
    await askHere('How is Amlodipine taken?');
    const region = await screen.findByRole('region', { name: 'Assistant' });
    const panel = await within(region).findByRole('alert');
    expect(panel).toHaveTextContent(MODEL_URGENT);
    expect(panel).toHaveTextContent('Taking too many tablets can be dangerous');
    expect(within(panel).getByRole('link', { name: 'Call 112' })).toHaveAttribute('href', 'tel:112');
    expect(region).not.toHaveTextContent(WORDS);
    expect(await triageSteps(region)).toEqual([expect.stringMatching(/Flagged urgent: overdose or poisoning\. The model’s answer is not shown; the emergency numbers are\./)]);
    expect(fetchSpy).not.toHaveBeenCalled();

    await userEvent.click(within(panel).getByRole('button', { name: 'It is not happening now' }));
    expect(await within(region).findByText(/The assistant flagged this as a possible emergency, so its words are not shown/)).toBeInTheDocument();
    expect(within(region).queryByRole('alert')).toBeNull();
    expect(region).not.toHaveTextContent(WORDS);
    expect(within(region).getByRole('list', { name: 'What the prescriptions say' })).toHaveTextContent('Amlodipine 10 mg');
  });

  it('on this device, flagged for the doctor: the question for the doctor, to save for the visit, not the answer', async () => {
    onDevice(DOCTOR);
    await renderAt(make());
    await askHere('How is Amlodipine taken?');
    const region = await screen.findByRole('region', { name: 'Assistant' });
    const handoff = await within(region).findByRole('region', { name: 'This is a question for the doctor' });
    expect(handoff).toHaveTextContent(MODEL_FOR_DOCTOR);
    expect(await within(handoff).findByRole('button', { name: /Save it for the visit/ })).toBeInTheDocument();
    expect(region).not.toHaveTextContent(WORDS);
    expect(await triageSteps(region)).toEqual([expect.stringMatching(/Flagged for the doctor: dose decision\./)]);
  });

  it('on this device, passed or not given: the answer as before, and the trace says which', async () => {
    onDevice(PASSED);
    await renderAt(make());
    await askHere('How is Amlodipine taken?');
    let region = await screen.findByRole('region', { name: 'Assistant' });
    expect(await within(region).findByText(WORDS)).toBeInTheDocument();
    expect(await triageSteps(region)).toEqual([expect.stringMatching(/Passed: the model found no sign of an emergency and no decision for a doctor\./)]);
    document.body.innerHTML = '';
    onDevice();
    await renderAt(make());
    await askHere('How is Amlodipine taken?');
    region = await screen.findByRole('region', { name: 'Assistant' });
    expect(await within(region).findByText(WORDS)).toBeInTheDocument();
    expect(await triageSteps(region)).toEqual([expect.stringMatching(/sent no safety check of its own/)]);
  });

  it.each([['urgent', URGENT, 'alert'], ['for the doctor', DOCTOR, 'region']] as const)('on the server (Modal), flagged %s: the panel instead of the answer', async (_, triage, role) => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    withSettings(s, { assistantModel: 'qwen' });
    localStorage.setItem(PREVIEW_KEYS.records, '1');
    const real = await s.records.askAssistant(IDS.ramesh, 'How is Amlodipine taken?');
    vi.spyOn(s.records, 'askAssistant').mockResolvedValue({ ...real, text: '', triage });
    await renderAt(s);
    await askHere('How is Amlodipine taken?');
    const region = await screen.findByRole('region', { name: 'Assistant' });
    const panel = role === 'alert' ? await within(region).findByRole('alert') : await within(region).findByRole('region', { name: 'This is a question for the doctor' });
    expect(panel).toHaveTextContent(role === 'alert' ? MODEL_URGENT : MODEL_FOR_DOCTOR);
    expect(within(region).queryByRole('list', { name: 'What the prescriptions say' })).toBeNull();
    expect(await triageSteps(region)).toEqual([expect.stringMatching(role === 'alert' ? /Flagged urgent/ : /Flagged for the doctor/)]);
  });

  it.each([['urgent', URGENT, 'alert'], ['for the doctor', DOCTOR, 'region']] as const)('Gemini, flagged %s: the panel instead of the general answer', async (_, triage, role) => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    localStorage.setItem(PREVIEW_KEYS.general, '1');
    withSettings(s, { generalAvailable: true });
    vi.spyOn(s.records, 'askGeneral').mockImplementation(async (_p, q) => generalAnswerFrom(q, { answer: 'Paracetamol is a common pain reliever.', sources: ['NHS'], triage }, { restore: (t) => t, masked: {} }));
    await renderAt(s);
    await askHere('What causes high blood pressure?');
    const region = await screen.findByRole('region', { name: 'General answer' });
    const panel = role === 'alert' ? await within(region).findByRole('alert') : await within(region).findByRole('region', { name: 'This is a question for the doctor' });
    expect(panel).toHaveTextContent(role === 'alert' ? MODEL_URGENT : MODEL_FOR_DOCTOR);
    expect(region).not.toHaveTextContent('common pain reliever');
    expect(await triageSteps(region)).toEqual([expect.stringMatching(role === 'alert' ? /Flagged urgent: overdose or poisoning/ : /Flagged for the doctor: dose decision/)]);
    if (role === 'alert') {
      await userEvent.click(within(panel).getByRole('button', { name: 'It is not happening now' }));
      expect(await within(region).findByText(/The assistant flagged this as a possible emergency, so its answer is not shown/)).toBeInTheDocument();
      expect(region).not.toHaveTextContent('common pain reliever');
    }
  });

  it('cannot get past the device’s own checks: a question they stop is never sent, whatever a model would say', async () => {
    onDevice(PASSED);
    const s = make();
    await s.settings.setAssistantAllowed(true);
    withSettings(s, { assistantModel: 'qwen', generalAvailable: true });
    const records = vi.spyOn(s.records, 'askAssistant');
    const general = vi.spyOn(s.records, 'askGeneral');
    await renderAt(s);
    await askHere('I cant breathe');
    expect(await screen.findByRole('alert')).not.toHaveTextContent(MODEL_URGENT);
    await askHere('Can he take two Dolo?');
    expect(await screen.findByRole('region', { name: 'This is a question for the doctor' })).not.toHaveTextContent(MODEL_FOR_DOCTOR);
    await new Promise((r) => setTimeout(r, 30));
    expect(engine.answer).not.toHaveBeenCalled();
    expect(records).not.toHaveBeenCalled();
    expect(general).not.toHaveBeenCalled();
    expect(fetchSpy.mock.calls.filter((call: unknown[]) => String(call[0]).includes('/api/ask') && !String(call[0]).includes('/warm'))).toEqual([]);
  });
});

describe('Ask: a slow first answer', () => {
  it('keeps the question and the pending answer past a minute, with a calm notice and the time so far', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    localStorage.setItem(PREVIEW_KEYS.records, '1');
    const s = make();
    await s.settings.setAssistantAllowed(true);
    withSettings(s, { assistantModel: 'qwen' });
    let reply!: (a: AssistantAnswer) => void;
    const ask = vi.spyOn(s.records, 'askAssistant').mockImplementation(() => new Promise((resolve) => { reply = resolve; }));
    await renderAt(s);
    await askHere('How is Amlodipine taken?', user);
    const region = await screen.findByRole('region', { name: 'Assistant' });
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));

    await act(async () => { vi.advanceTimersByTime(3 * 60_000); });
    const notice = await within(region).findByRole('status');
    expect(notice).toHaveTextContent(ASSISTANT_STARTING);
    expect(notice).toHaveTextContent(/Waiting for 3:0\d/);

    // Typing a follow-up three minutes later used to end the conversation and drop the answer.
    await user.type(screen.getByRole('searchbox'), 'and at night?');
    expect(screen.getByRole('region', { name: 'Assistant' })).toBe(region);
    expect(screen.getAllByText('How is Amlodipine taken?').length).toBeGreaterThan(0);
    expect(screen.getByRole('searchbox')).toHaveValue('and at night?');

    await act(async () => reply({ question: 'How is Amlodipine taken?', text: 'The slow first answer.', withheld: false, quotes: [], documents: [], duplicates: [], closing: '' }));
    expect(await within(region).findByText('The slow first answer.')).toBeInTheDocument();
    expect(ask).toHaveBeenCalledTimes(1);
  });
});
