// Follow-up questions in Ask, on screen with the mock services: the earlier turns go with a
// follow-up, masked and shown in the preview; the safety checks run on every follow-up; nothing
// is stored; and with the feature off, Ask answers one question at a time as before.
import '../../test/configureTesting';
import { StrictMode } from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDS } from '../../../contract/fixtures/sampleCase';
import type { CareVaultServices } from '../../../contract/services';
import { App } from '../../app/App';
import { routes } from '../../app/routes';
import { createMockServicesV2 } from '../../mock/v2/createMockServicesV2';
import { PREVIEW_KEYS } from '../../screens/ask/previewPrefs';
import { setFeatureOn } from '../flags';
import { askFollowUps } from './feature';

vi.mock('../../lib/localModel', () => ({
  webGpuAvailable: async () => false,
  localModelEnabled: () => false,
  localModelDownloaded: async () => false,
  setLocalModelEnabled: () => {},
  getLocalModelState: () => ({ kind: 'unsupported' }),
  subscribeLocalModel: () => () => {},
  loadLocalModel: async () => {},
  answerLocally: async () => { throw new Error('not in these tests'); },
  removeLocalModel: async () => {},
}));

const FIRST = 'How does Ramesh take Amlodipine?';
const FOLLOW_UP = 'What about the evening dose?';

async function setup() {
  const s = createMockServicesV2({ delayMs: 0 });
  await s.settings.setAssistantAllowed(true);
  const real = s.settings.get.bind(s.settings);
  vi.spyOn(s.settings, 'get').mockImplementation(async () => ({ ...(await real()), assistantModel: 'qwen' }));
  return s;
}
function renderAsk(services: CareVaultServices) {
  render(<StrictMode><App services={services} router={createMemoryRouter(routes, { initialEntries: ['/ask'] })} /></StrictMode>);
}
async function ask(text: string) {
  const box = await screen.findByRole('searchbox');
  await userEvent.clear(box);
  await userEvent.type(box, `${text}{Enter}`);
}
async function sendPreview() {
  const preview = await screen.findByRole('region', { name: 'What the cloud sees' });
  await userEvent.click(within(preview).getByRole('button', { name: 'Send' }));
}
/** Everything this tab keeps in web storage, as one string. */
const stored = () => [localStorage, sessionStorage].flatMap((store) => Object.keys(store).map((k) => `${k}=${store.getItem(k)}`)).join('\n');

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch');
});
afterEach(() => {
  vi.restoreAllMocks();
  setFeatureOn(askFollowUps.id, true);
  localStorage.removeItem(PREVIEW_KEYS.records);
  localStorage.removeItem(PREVIEW_KEYS.general);
  localStorage.removeItem('cv.profileId');
});

describe('Ask with follow-ups', () => {
  it('sends the earlier turn with a follow-up, masked, shows it in the preview first, and stores nothing', async () => {
    const s = await setup();
    const askAssistant = vi.spyOn(s.records, 'askAssistant');
    renderAsk(s);
    await ask(FIRST);
    await sendPreview();
    const first = await screen.findByRole('region', { name: 'Assistant' });
    expect(await within(first).findByText(/the record says/)).toBeInTheDocument();
    expect(askAssistant).toHaveBeenLastCalledWith(IDS.ramesh, FIRST, expect.objectContaining({ history: [] }));

    await ask(FOLLOW_UP);
    // The first exchange stays above, as a chat.
    const earlier = await screen.findByRole('list', { name: 'Earlier in this chat' });
    expect(earlier).toHaveTextContent(FIRST);
    expect(earlier).toHaveTextContent(/the record says/);
    const turns = await screen.findByRole('list', { name: 'Earlier turns to send' });
    expect(turns).toHaveTextContent('How does Patient A take Amlodipine?');
    expect(turns).toHaveTextContent(/the record says/);
    expect(turns).not.toHaveTextContent('Ramesh');
    await sendPreview();
    expect(askAssistant).toHaveBeenLastCalledWith(IDS.ramesh, FOLLOW_UP, expect.objectContaining({
      approved: expect.objectContaining({ history: [expect.objectContaining({ question: 'How does Patient A take Amlodipine?' })] }),
      history: [expect.objectContaining({ question: FIRST, kind: 'record' })],
    }));
    // In memory only: nothing about the conversation is in this tab's storage.
    expect(stored()).not.toMatch(/Amlodipine|evening dose|Patient A/);

    // A reload (a new mount) starts afresh.
    cleanup();
    renderAsk(s);
    expect(await screen.findByRole('searchbox')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Earlier in this chat' })).toBeNull();
  });

  it('runs the emergency and doctor’s-judgement checks on every follow-up, and sends nothing for them', async () => {
    const s = await setup();
    const preview = vi.spyOn(s.records, 'previewAssistant');
    renderAsk(s);
    await ask(FIRST);
    await sendPreview();
    await within(await screen.findByRole('region', { name: 'Assistant' })).findByText(/the record says/);
    expect(preview).toHaveBeenCalledTimes(1);

    await ask('Can he double it?');
    expect(await screen.findByRole('heading', { name: 'This is a question for the doctor' })).toBeInTheDocument();
    await ask('He has chest pain right now');
    expect(await screen.findByRole('link', { name: /112/ })).toBeInTheDocument();
    expect(preview).toHaveBeenCalledTimes(1);
  });

  it('has no new-conversation button: it is one chat, cleared only by Ask’s usual rules', async () => {
    const s = await setup();
    renderAsk(s);
    await ask(FIRST);
    await sendPreview();
    await within(await screen.findByRole('region', { name: 'Assistant' })).findByText(/the record says/);
    await ask(FOLLOW_UP);
    await screen.findByRole('list', { name: 'Earlier in this chat' });
    expect(screen.queryByRole('button', { name: /new conversation/i })).toBeNull();
    // The greeting and the examples stay at the top of the chat.
    expect(screen.getByText(/How do I approach this\?/)).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Examples' })).toBeInTheDocument();
  });

  it('turned off in Settings › Extra features: one question at a time, with no history given', async () => {
    setFeatureOn(askFollowUps.id, false);
    const s = await setup();
    const askAssistant = vi.spyOn(s.records, 'askAssistant');
    renderAsk(s);
    await ask(FIRST);
    await sendPreview();
    await within(await screen.findByRole('region', { name: 'Assistant' })).findByText(/the record says/);
    await ask(FOLLOW_UP);
    await screen.findByRole('region', { name: 'What the cloud sees' });
    expect(screen.queryByRole('list', { name: 'Earlier turns to send' })).toBeNull();
    // The chat still shows the first exchange; only nothing of it is sent.
    expect(screen.getByRole('list', { name: 'Earlier in this chat' })).toHaveTextContent(FIRST);
    expect(askAssistant.mock.calls.every(([, , options]) => !options || !('history' in options))).toBe(true);
  });
});

describe('what goes to Gemini', () => {
  it('only earlier general turns, masked, never one answered from the records', async () => {
    const s = await setup();
    const preview = await s.records.previewGeneral(IDS.ramesh, 'What else does it show?', {
      history: [
        { question: 'How does Ramesh take Amlodipine?', answer: 'Amlodipine 10 mg: 1 tablet, morning.', kind: 'record' },
        { question: 'What is HbA1c, for Ramesh?', answer: 'HbA1c shows average sugar.', kind: 'general' },
      ],
    });
    expect(preview.history).toEqual([{ question: 'What is HbA1c, for Patient A?', answer: 'HbA1c shows average sugar.' }]);
    expect(JSON.stringify(preview)).not.toMatch(/Amlodipine|Ramesh/);
  });
});
