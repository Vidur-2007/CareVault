import '../test/configureTesting';
import { StrictMode } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ASSISTANT_CLOSING } from '../../contract/assistant';
import { AI_LIMIT_TEXT, ServiceError } from '../../contract/types';
import { IDS } from '../../contract/fixtures/sampleCase';
import type { CareVaultServices } from '../../contract/services';
import { App } from '../app/App';
import { routes } from '../app/routes';
import { createMockServicesV2 } from '../mock/v2/createMockServicesV2';
import { ASSISTANT_SLOW_MS, GENERAL_EXAMPLES, ASSISTANT_STARTING, examples, lookingFor, NOT_UNDERSTOOD, telHref } from './ask/askText';
import { PREVIEW_KEYS } from './ask/previewPrefs';
import { setFeatureOn } from '../features/flags';

const D = IDS.documents;
let failure: string | null = null;
const make = () => createMockServicesV2({ delayMs: 0, fail: () => failure });

/** Opens Ask. With an old-style '/ask?q=' path the question is only put in the box, so it is sent with the Ask button. */
async function renderAsk(services: CareVaultServices, path = '/ask') {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<StrictMode><App services={services} router={router} /></StrictMode>);
  if (path.includes('?q=')) await userEvent.click(await within(await screen.findByRole('search', { name: 'Ask a question' })).findByRole('button', { name: 'Ask' }));
  return router;
}

const answer = () => screen.getByRole('region', { name: 'Answer' });
/** Types a question in the box, whatever its label, and sends it. */
async function askHere(text: string) {
  const box = await screen.findByRole('searchbox');
  await userEvent.clear(box);
  await userEvent.type(box, `${text}{Enter}`);
}
const examplesList = () => screen.getByRole('region', { name: 'Examples' });
const chip = (name: string) => within(examplesList()).getByRole('button', { name });
/** An example: tapped while the greeting shows it, typed once the conversation has started (the greeting is gone). */
async function pick(name: string) {
  if (screen.queryByRole('region', { name: 'Examples' })) await userEvent.click(chip(name));
  else await askHere(name);
}

// These suites are about the answers: the "what the cloud sees" preview was already seen and
// "Don't show this again" ticked. Its own tests are in AskRouter.test.tsx.
// These tests are about one question at a time: follow-ups (on by default) are tested in
// features/ask-followups/, so the module is off here.
beforeEach(() => {
  setFeatureOn('ask-followups', false);
  localStorage.setItem(PREVIEW_KEYS.records, '1');
  localStorage.setItem(PREVIEW_KEYS.general, '1');
});

afterEach(() => {
  setFeatureOn('ask-followups', true);
  localStorage.removeItem('cv.profileId');
  localStorage.removeItem(PREVIEW_KEYS.records);
  localStorage.removeItem(PREVIEW_KEYS.general);
  failure = null;
});

describe('Ask', () => {
  it('shows the box, the five example chips and the footer, and no answer yet', async () => {
    await renderAsk(make());
    expect(await screen.findByRole('heading', { level: 1, name: 'Ask' })).toBeInTheDocument();
    expect(document.title).toBe('Ask · CareVault');
    expect(screen.getByRole('searchbox', { name: 'Your question' })).toHaveValue('');
    expect(within(examplesList()).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Latest lipid profile', 'Prescriptions from the cardiologist', 'Last three HbA1c reports', 'What questions did I save?', 'What medicines does he take?',
    ]);
    // No footer claiming every answer comes from the records: each answer says where it is from.
    expect(screen.queryByText(/Answers come only from this profile/)).toBeNull();
    expect(screen.getByText('How can I help?')).toBeInTheDocument();
    expect(answer()).toBeEmptyDOMElement();
  });

  it('each example chip asks its question and shows the interpretation, the factual text and the results', async () => {
    const s = make();
    const router = await renderAsk(s);
    await screen.findByRole('heading', { level: 1, name: 'Ask' });

    for (const question of examples({ relation: 'Father' })) {
      const expected = await s.records.ask(IDS.ramesh, question);
      expect(expected.understood).toBe(true);
      await pick(question);
      expect(router.state.location.search).toBe('');
      await within(answer()).findByText(expected.text);
      expect(within(answer()).getByText(lookingFor(expected.interpretedAs))).toBeInTheDocument();
      // The question stays in the chat; the box is ready for the next one.
      expect(screen.getByRole('searchbox', { name: 'Your question' })).toHaveValue('');
      expect(screen.getAllByText(question).length).toBeGreaterThan(0);

      if (expected.kind === 'documents') {
        const links = within(within(answer()).getByRole('list', { name: 'Records found' })).getAllByRole('link');
        expect(links.map((l) => l.getAttribute('href'))).toEqual(expected.documents.map((h) => `/records/${h.document.id}`));
      } else if (expected.kind === 'questions') {
        for (const q of expected.questions) expect(within(answer()).getByText(q.text)).toBeInTheDocument();
        expect(within(answer()).getByRole('link', { name: 'Open the questions in the passport' })).toHaveAttribute('href', '/passport#questions');
      } else {
        const links = within(within(answer()).getByRole('list', { name: 'Medicines taken' })).getAllByRole('link');
        expect(links.map((l) => l.getAttribute('href'))).toEqual(expected.medicines.map((m) => `/passport/medicines/${m.id}`));
        expect(within(answer()).getByRole('link', { name: 'Open the current medicines in the passport' })).toHaveAttribute('href', '/passport#medicines');
      }
    }
  });

  it('the examples answer as the sample case expects', async () => {
    const s = make();
    await renderAsk(s);
    await userEvent.click(await screen.findByRole('button', { name: 'Latest lipid profile' }));
    const lipid = await within(answer()).findByRole('link', { name: /Lipid profile/ });
    expect(lipid).toHaveAttribute('href', `/records/${D.lipidProfile}`);
    // Each result shows date, facility and source.
    expect(lipid).toHaveTextContent('12 Nov 2026 · Lakeside Diagnostics');
    expect(lipid).toHaveTextContent(/uploaded PDF/);
    expect(lipid).toHaveTextContent('Matched: test name');

    await pick('Prescriptions from the cardiologist');
    await waitFor(() => expect(within(answer()).getAllByRole('link').map((l) => l.getAttribute('href')))
      .toEqual([`/records/${D.raoLatest}`, `/records/${D.raoPrevious}`]));
    expect(within(answer()).getByText(/^Looking for: prescriptions from Dr\. Kavita Rao/)).toBeInTheDocument();

    // The HbA1c report has no date: it says so instead of inventing one.
    await pick('Last three HbA1c reports');
    const hba1c = await within(answer()).findByRole('link', { name: /HbA1c report/ });
    expect(hba1c).toHaveAttribute('href', `/records/${D.hba1c}`);
    expect(hba1c).toHaveTextContent(/^HbA1c reportLab reportDate not known · Lakeside Diagnostics · PDF from email/);

    const expected6 = (await s.routine.list(IDS.ramesh)).filter((m) => m.status === 'taking');
    expect(expected6).toHaveLength(6);
    await pick('What medicines does he take?');
    const meds = await within(answer()).findByRole('list', { name: 'Medicines taken' });
    expect(within(meds).getAllByRole('link')).toHaveLength(expected6.length);
  });

  it('when the question is not understood, says what can be asked and offers the examples', async () => {
    const s = make();
    const router = await renderAsk(s);
    await screen.findByRole('heading', { level: 1, name: 'Ask' });
    const box = screen.getByRole('searchbox', { name: 'Your question' });
    await userEvent.type(box, 'tell me a joke');
    await userEvent.click(screen.getByRole('button', { name: 'Ask' }));

    expect((await s.records.ask(IDS.ramesh, 'tell me a joke')).understood).toBe(false);
    await waitFor(() => expect(answer()).toHaveTextContent(`${NOT_UNDERSTOOD} latest lipid profile or prescriptions from the cardiologist.`));
    expect(NOT_UNDERSTOOD).toBe('CareVault can search your records by test, doctor, place and date. Try:');
    expect(within(answer()).queryByText(/^Looking for/)).toBeNull();
    expect(within(answer()).queryAllByRole('link')).toHaveLength(0);
    // The hint's examples ask straight away.
    expect(within(answer()).getAllByRole('button').map((b) => b.textContent)).toEqual(['latest lipid profile', 'prescriptions from the cardiologist']);
    await userEvent.click(within(answer()).getByRole('button', { name: 'latest lipid profile' }));
    expect(await within(answer()).findByRole('link', { name: /Lipid profile/ })).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Your question' })).toHaveValue('');
    expect(screen.getByText('Latest lipid profile')).toBeInTheDocument();
    expect(router.state.location.search).toBe('');
  });

  it('without AI, answers allergies, blood group, the next visit and the stopped medicines (not the current ones)', async () => {
    await renderAsk(make());
    await screen.findByRole('heading', { level: 1, name: 'Ask' });
    await askHere('Which medicines were stopped?');
    const stopped = await within(answer()).findByRole('list', { name: 'Medicines stopped' });
    expect(within(stopped).getAllByRole('link').map((l) => l.textContent)).toEqual(['Amlodipine 5 mg', 'Pantoprazole 40 mg']);
    expect(answer()).toHaveTextContent(/Recorded as stopped in CareVault: Amlodipine 5 mg, Pantoprazole 40 mg \(stopped /);
    expect(answer()).not.toHaveTextContent(/Dolo|Crocin|Amlodipine 10 mg/);
    await askHere('Is he allergic to anything?');
    await waitFor(() => expect(answer()).toHaveTextContent('Allergies recorded in CareVault: Sulfa drugs: rash.'));
    await askHere('What is his blood group?');
    await waitFor(() => expect(answer()).toHaveTextContent('Blood group recorded in CareVault: B+.'));
    await askHere('When is the next visit?');
    await waitFor(() => expect(answer()).toHaveTextContent(/Next visit saved in CareVault: \d{1,2} \w{3} \d{4} at \d{2}:\d{2}, with Dr\. Kavita Rao\./));
  });

  it('results open the right record, medicine and passport section', async () => {
    const s = make();
    const router = await renderAsk(s);
    await askHere('latest lipid profile');
    await userEvent.click(await within(answer()).findByRole('link', { name: /Lipid profile/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Lipid profile' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/records/${D.lipidProfile}`);

    // Back opens Ask afresh: the question was never in the address or the history (A05, M04).
    await router.navigate(-1);
    await screen.findByRole('heading', { level: 1, name: 'Ask' });
    expect(router.state.location.search).toBe('');
    expect(screen.getByRole('searchbox', { name: 'Your question' })).toHaveValue('');
    expect(answer()).toBeEmptyDOMElement();

    await askHere('What medicines does he take?');
    await userEvent.click(await within(answer()).findByRole('link', { name: /^Metformin 500 mg/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Metformin 500 mg' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/passport/medicines/${IDS.medicines.metformin500}`);

    await router.navigate('/ask');
    await askHere('What questions did I save?');
    await userEvent.click(await within(answer()).findByRole('link', { name: 'Open the questions in the passport' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/passport'));
    expect(router.state.location.hash).toBe('#questions');
    expect(await screen.findByRole('region', { name: 'Questions for the doctor' })).toHaveAttribute('id', 'questions');
  });

  it('answers only from the current profile’s records', async () => {
    localStorage.setItem('cv.profileId', IDS.lakshmi);
    const s = make();
    await renderAsk(s, `/ask?q=${encodeURIComponent('latest lipid profile')}`);
    await screen.findByRole('heading', { level: 1, name: 'Ask' });
    const none = await s.records.ask(IDS.lakshmi, 'latest lipid profile');
    expect(none.documents).toEqual([]);
    expect(await within(answer()).findByText(none.text)).toBeInTheDocument();
    expect(within(answer()).queryAllByRole('link')).toHaveLength(0);
    // The conversation has started: the greeting and its examples step aside.
    expect(screen.queryByRole('region', { name: 'Examples' })).toBeNull();
  });

  it('a person with no records yet gets examples the library can answer, and the way to add a record (20)', async () => {
    const s = make();
    const p = await s.profiles.create({ name: 'Meera Nair', relation: 'Myself', birthYear: null, caregiverName: '', caregiverRelation: '', emergencyContact: null });
    localStorage.setItem('cv.profileId', p.id);
    await renderAsk(s);
    await waitFor(() => expect(within(examplesList()).getAllByRole('button').map((b) => b.textContent)).toEqual(GENERAL_EXAMPLES));
    expect(screen.getByText(/even before adding the first record/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Add the first record/ })).toHaveAttribute('href', '/records/add');
    await userEvent.click(chip('What is HbA1c?'));
    expect((await within(answer()).findAllByText(/HbA1c/)).length).toBeGreaterThan(0);
    expect(screen.getByText('General information')).toBeInTheDocument();
  });

  it('example wording follows the profile', () => {
    expect(examples({ relation: 'Mother' }).at(-1)).toBe('What medicines does she take?');
    expect(examples({ relation: 'Friend' }).at(-1)).toBe('What medicines do they take?');
    expect(examples({ relation: 'Myself' }).at(-1)).toBe('What medicines do I take?');
    expect(lookingFor('Latest report with Lipid profile')).toBe('Looking for: latest report with Lipid profile');
    expect(lookingFor('')).toBe('');
  });

});

describe('Ask: the assistant', () => {
  const q = (text: string) => `/ask?q=${encodeURIComponent(text)}`;
  const assistant = () => screen.getByRole('region', { name: 'Assistant' });

  it('sends nothing until the family agrees, then quotes the prescription with its record and the closing line', async () => {
    const s = make();
    const spy = vi.spyOn(s.records, 'askAssistant');
    await renderAsk(s, q('How is Amlodipine taken?'));
    const offer = await screen.findByRole('region', { name: 'Get an answer with AI?' });
    expect(offer).toHaveTextContent('Google Gemini');
    expect(spy).not.toHaveBeenCalled();
    // The search on this device still answers.
    await waitFor(() => expect(answer()).not.toBeEmptyDOMElement());

    await userEvent.click(within(offer).getByRole('button', { name: 'Allow and ask' }));
    expect((await s.settings.get()).assistantAllowed).toBe(true);
    const quotes = await within(await screen.findByRole('region', { name: 'Assistant' })).findByRole('list', { name: 'What the prescriptions say' });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(IDS.ramesh, 'How is Amlodipine taken?', { approved: expect.objectContaining({ to: 'records' }) });
    expect(quotes).toHaveTextContent('Amlodipine 10 mg');
    expect(quotes).toHaveTextContent('“1 tablet, morning”');
    expect(within(quotes).getByRole('link', { name: 'Amlodipine 10 mg' })).toHaveAttribute('href', `/passport/medicines/${IDS.medicines.amlodipine10}`);
    expect(within(quotes).getByRole('link', { name: /Dr\. Kavita Rao · 28 Oct 2026/ })).toHaveAttribute('href', `/records/${D.raoLatest}`);
    expect(assistant()).toHaveTextContent(ASSISTANT_CLOSING);
  });

  it('keeps searches local when declined or turned off and sends each allowed question once', async () => {
    const s = make();
    const spy = vi.spyOn(s.records, 'askAssistant');
    await renderAsk(s, q('How is Amlodipine taken?'));
    await userEvent.click(await screen.findByRole('button', { name: 'Search this device only' }));
    await pick('Latest lipid profile');
    expect(spy).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Use AI' }));
    await userEvent.click(screen.getByRole('button', { name: 'Allow and ask' }));
    const reply = await screen.findByRole('region', { name: 'Assistant' });
    expect(await within(reply).findByRole('link', { name: /Lipid profile/ })).toBeInTheDocument();
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    const box = screen.getByRole('searchbox', { name: 'Ask another question' });
    expect(box).toHaveValue('');
    await userEvent.type(box, 'How is Metformin taken?{Enter}');
    await screen.findByText(ASSISTANT_CLOSING);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy).toHaveBeenLastCalledWith(IDS.ramesh, 'How is Metformin taken?', { approved: expect.objectContaining({ to: 'records' }) });
    await userEvent.click(screen.getByRole('button', { name: 'Turn off AI' }));
    await screen.findByRole('button', { name: 'Use AI' });
    expect((await s.settings.get()).assistantAllowed).toBe(false);
    await pick('What medicines does he take?');
    await within(answer()).findByRole('list', { name: 'Medicines taken' });
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('labels prescription quotes when current use is uncertain', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    await renderAsk(s, q('What does the Atorvastatin prescription say?'));
    const quotes = await screen.findByRole('list', { name: 'What the prescriptions say' });
    expect(await within(quotes).findByText('Current use not confirmed')).toBeInTheDocument();
    expect(quotes).toHaveTextContent('Atorvastatin 10 mg');
  });

  it('points out two products with the same ingredient', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    await renderAsk(s, q('How are Dolo 650 and Crocin taken?'));
    const same = await within(await screen.findByRole('region', { name: 'Assistant' })).findByRole('list', { name: 'Same ingredient' });
    expect(same).toHaveTextContent(/Dolo 650 and Crocin Advance 500 both contain paracetamol|Crocin Advance 500 and Dolo 650 both contain paracetamol/);
  });

  it('shows what the records say, not the model’s words, when they read as advice', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    const real = await s.records.askAssistant(IDS.ramesh, 'How is Amlodipine taken?');
    vi.spyOn(s.records, 'askAssistant').mockResolvedValue({ ...real, text: '', withheld: true });
    // "Should he stop amlodipine?" never reaches the AI now: it is handed to the doctor first.
    await renderAsk(s, q('What does the prescription say about amlodipine?'));
    const region = await screen.findByRole('region', { name: 'Assistant' });
    expect(await within(region).findByText(/read like advice, so they are not shown/)).toBeInTheDocument();
    expect(within(region).getByRole('list', { name: 'What the prescriptions say' })).toHaveTextContent('Amlodipine 10 mg');
    expect(region).toHaveTextContent(ASSISTANT_CLOSING);
  });

  it('offers no AI when the server has no model, even if AI was allowed before', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    const real = s.settings.get.bind(s.settings);
    vi.spyOn(s.settings, 'get').mockImplementation(async () => ({ ...(await real()), assistantAvailable: false }));
    const spy = vi.spyOn(s.records, 'askAssistant');
    await renderAsk(s);
    await askHere('How is Amlodipine taken?');
    await waitFor(() => expect(answer()).not.toBeEmptyDOMElement());
    expect(screen.queryByRole('region', { name: 'Get an answer with AI?' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Assistant' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Turn off AI' })).not.toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();
  });

  it('asks for the AI access code on a site that keeps AI behind one, and names the open model', async () => {
    const s = make();
    let signedIn = false;
    const real = s.settings.get.bind(s.settings);
    vi.spyOn(s.settings, 'get').mockImplementation(async () => ({ ...(await real()), assistantModel: 'qwen', aiSignInNeeded: !signedIn }));
    const signIn = vi.spyOn(s.settings, 'signInAi').mockImplementation(async (code) => {
      if (code !== 'family-demo-code') throw new ServiceError('bad_passphrase', 'That access code is not right.');
      signedIn = true;
    });
    const ask = vi.spyOn(s.records, 'askAssistant');
    await renderAsk(s);
    await askHere('How is Amlodipine taken?');
    const offer = await screen.findByRole('region', { name: 'Get an answer with AI?' });
    expect(offer).toHaveTextContent('open model Qwen, run on Modal');
    expect(offer).not.toHaveTextContent('Gemini');

    const user = userEvent.setup();
    await user.click(within(offer).getByRole('button', { name: 'Sign in and ask' }));
    expect(within(offer).getByText('Enter the access code.')).toBeInTheDocument();
    expect(signIn).not.toHaveBeenCalled();

    await user.type(within(offer).getByLabelText('AI access code'), 'a-wrong-code');
    await user.click(within(offer).getByRole('button', { name: 'Sign in and ask' }));
    expect(await within(offer).findByText('That access code is not right.')).toBeInTheDocument();
    expect(ask).not.toHaveBeenCalled();
    expect((await s.settings.get()).assistantAllowed).toBe(false);

    await user.clear(within(offer).getByLabelText('AI access code'));
    await user.type(within(offer).getByLabelText('AI access code'), 'family-demo-code');
    await user.click(within(offer).getByRole('button', { name: 'Sign in and ask' }));
    await waitFor(() => expect(ask).toHaveBeenCalled());
    expect((await s.settings.get()).assistantAllowed).toBe(true);
  });

  it('wakes the model when AI is on, and says the private model is starting up when the answer is slow', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    const real = s.settings.get.bind(s.settings);
    vi.spyOn(s.settings, 'get').mockImplementation(async () => ({ ...(await real()), assistantModel: 'qwen' }));
    const warm = vi.spyOn(s.settings, 'warmAssistant');
    vi.spyOn(s.records, 'askAssistant').mockImplementation(() => new Promise(() => {}));
    await renderAsk(s);
    await waitFor(() => expect(warm).toHaveBeenCalled());
    await askHere('What does the prescription say about amlodipine?');
    const assistant = await screen.findByRole('region', { name: 'Assistant' });
    expect(within(assistant).queryByText(ASSISTANT_STARTING)).not.toBeInTheDocument();
    expect(await within(assistant).findByText(ASSISTANT_STARTING, {}, { timeout: ASSISTANT_SLOW_MS + 2000 })).toBeInTheDocument();
  }, 20_000);

  it('does not wake the model before AI is allowed', async () => {
    const s = make();
    const warm = vi.spyOn(s.settings, 'warmAssistant');
    await renderAsk(s);
    await askHere('How is Amlodipine taken?');
    await screen.findByRole('region', { name: 'Get an answer with AI?' });
    expect(warm).not.toHaveBeenCalled();
  });

  it('asks for the code again, not for AI, when AI was allowed but the sign-in ran out', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    const real = s.settings.get.bind(s.settings);
    vi.spyOn(s.settings, 'get').mockImplementation(async () => ({ ...(await real()), aiSignInNeeded: true }));
    const ask = vi.spyOn(s.records, 'askAssistant');
    await renderAsk(s);
    await askHere('How is Amlodipine taken?');
    const offer = await screen.findByRole('region', { name: 'Get an answer with AI?' });
    expect(within(offer).getByLabelText('AI access code')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Assistant' })).not.toBeInTheDocument();
    expect(ask).not.toHaveBeenCalled();
  });

  it('shows how a device-only answer was found, step by step, and that nothing left the device', async () => {
    await renderAsk(make());
    await askHere('Latest lipid profile');
    const steps = await within(answer()).findByRole('list', { name: 'Steps that ran' });
    const items = within(steps).getAllByRole('listitem').map((li) => li.textContent ?? '');
    expect(items[0]).toMatch(/^Safety check · Emergency check/);
    expect(items.some((t) => /Record search · Record search.*matched/.test(t))).toBe(true);
    expect(items.at(-1)).toMatch(/Nothing\. No AI model was used/);
  });

  it('shows the answer checker holding back the model’s words in the assistant’s steps', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    const real = await s.records.askAssistant(IDS.ramesh, 'How is Amlodipine taken?');
    vi.spyOn(s.records, 'askAssistant').mockResolvedValue({ ...real, text: '', withheld: true });
    await renderAsk(s, q('What does the prescription say about amlodipine?'));
    const region = await screen.findByRole('region', { name: 'Assistant' });
    const steps = await within(region).findByRole('list', { name: 'Steps that ran' });
    expect(steps).toHaveTextContent(/Answer checker · Checked before it was shown.*read like advice/);
    expect(steps).toHaveTextContent(/records that match the question; the rest stayed here/);
    // The device's own search is behind its own toggle, without a second trace in view.
    expect(within(region).queryAllByRole('list', { name: 'Steps that ran' })).toHaveLength(1);
  });

  it('keeps both cardiology prescriptions available before, during and after a failed summary and retry', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    let fail!: (error: ServiceError) => void;
    const delayed = new Promise<never>((_, reject) => { fail = reject; });
    const spy = vi.spyOn(s.records, 'askAssistant').mockReturnValueOnce(delayed);
    const router = await renderAsk(s, q('Prescriptions from the cardiologist'));
    const region = await screen.findByRole('region', { name: 'Assistant' });
    expect(await within(region).findByText('I found 2 prescriptions from Dr. Kavita Rao.')).toBeInTheDocument();
    const links = within(region).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual([`/records/${D.raoLatest}`, `/records/${D.raoPrevious}`]);
    expect(spy).toHaveBeenCalledTimes(1);
    await act(async () => fail(new ServiceError('network', 'Busy')));
    expect(within(region).getByText(/From this device/)).toBeInTheDocument();
    expect(links[0]).toBeInTheDocument();
    await userEvent.click(within(region).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    expect(links[1]).toBeInTheDocument();
    await userEvent.click(links[1]);
    await waitFor(() => expect(router.state.location.pathname).toBe(`/records/${D.raoPrevious}`));
  });

  it('when the server\'s AI limit for the day is reached, answers with the search on this device and says so', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    const limited = new ServiceError('network', AI_LIMIT_TEXT.ai_day);
    limited.aiLimit = 'ai_day';
    vi.spyOn(s.records, 'askAssistant').mockRejectedValueOnce(limited);
    await renderAsk(s, q('How is Amlodipine taken?'));
    const region = await screen.findByRole('region', { name: 'Assistant' });
    expect(await within(region).findByRole('note')).toHaveTextContent('AI has been used as much as this server allows today, so this answer is from the search on this device.');
    expect(within(region).getByText('From this device · AI limit reached')).toBeInTheDocument();
    // The day is used up: no "Try again" that would only fail again.
    expect(within(region).queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('says when the assistant is not set up, and offers a retry when it cannot be reached', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    const spy = vi.spyOn(s.records, 'askAssistant').mockRejectedValueOnce(new ServiceError('not_configured', 'Not set up.'));
    await renderAsk(s, q('How is Amlodipine taken?'));
    expect(await within(await screen.findByRole('region', { name: 'Assistant' })).findByText(/From this device|I couldn’t reach/)).toBeInTheDocument();

    spy.mockRestore();
    failure = 'assistant';
    await cleanupAndRender(s, q('How is Metformin taken?'));
    const region = await screen.findByRole('region', { name: 'Assistant' });
    expect(await within(region).findByText(/From this device|I couldn’t reach/)).toBeInTheDocument();
    failure = null;
    await userEvent.click(within(region).getByRole('button', { name: /Try again/ }));
    expect(await within(region).findByRole('list', { name: 'What the prescriptions say' })).toHaveTextContent('Metformin');
  });
});

async function cleanupAndRender(services: CareVaultServices, path: string) {
  document.body.innerHTML = '';
  await renderAsk(services, path);
}


describe('Ask: emergencies and questions for the doctor, checked on this device first', () => {
  const q = (text: string) => `/ask?q=${encodeURIComponent(text)}`;
  const alert = () => screen.queryByRole('alert');

  it('a possible emergency comes first, sends nothing to the AI, and the family can carry on', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    const spy = vi.spyOn(s.records, 'askAssistant');
    await renderAsk(s, q('I cant brethe'));
    const panel = await screen.findByRole('alert');
    expect(within(panel).getByRole('heading', { name: 'If this is happening now, get help now' })).toHaveFocus();
    expect(within(panel).getByRole('link', { name: 'Call 112' })).toHaveAttribute('href', 'tel:112');
    expect(within(panel).getByRole('link', { name: 'Call 108 for an ambulance' })).toHaveAttribute('href', 'tel:108');
    expect(within(panel).getByRole('link', { name: 'Ramesh’s emergency card' })).toHaveAttribute('href', '/passport/emergency');
    expect(screen.queryByRole('region', { name: 'Assistant' })).toBeNull();
    expect(spy).not.toHaveBeenCalled();

    await userEvent.click(within(panel).getByRole('button', { name: 'It is not happening now. Show the answer' }));
    expect(alert()).toBeNull();
    expect(await screen.findByRole('region', { name: 'Assistant' })).toBeInTheDocument();
  });

  it('reads a short follow-up with the question asked just before it, for a minute only', async () => {
    const router = await renderAsk(make());
    // Each question pasted, then Enter: typed a key at a time, five questions re-render the screen
    // some hundred times, which ran past the time limit when the whole suite runs at once.
    const ask = async (text: string) => {
      const box = screen.getByRole('searchbox', { name: 'Your question' });
      await userEvent.clear(box);
      await userEvent.click(box);
      await userEvent.paste(text);
      await userEvent.keyboard('{Enter}');
    };
    await screen.findByRole('searchbox', { name: 'Your question' });
    await ask('I just swallowed some tablets');
    await screen.findByRole('region', { name: 'Get an answer with AI?' });
    expect(alert()).toBeNull();
    await ask('All of them');
    expect(await screen.findByRole('alert')).toHaveTextContent('Taking too many tablets can be dangerous');

    // More than a minute later, the earlier question no longer counts.
    const now = Date.now();
    await userEvent.click(within(alert()!).getByRole('button', { name: /not happening now/ }));
    await ask('She took her pills');
    const later = vi.spyOn(Date, 'now').mockReturnValue(now + 61_000);
    await ask('The whole bottle');
    await waitFor(() => expect(screen.getAllByText('The whole bottle').length).toBeGreaterThan(0));
    expect(router.state.location.search).toBe('');
    await screen.findByRole('region', { name: 'Get an answer with AI?' });
    expect(alert()).toBeNull();
    later.mockRestore();
  });

  it('hands a request for the doctor’s judgement to the visit, with one deliberate tap, and never to the AI', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    const spy = vi.spyOn(s.records, 'askAssistant');
    await renderAsk(s, q('Can he take two Dolo?'));
    const handoff = await screen.findByRole('region', { name: 'This is a question for the doctor' });
    expect(handoff).toHaveTextContent('CareVault does not advise on doses');
    const text = await within(handoff).findByRole('textbox', { name: 'The question' });
    expect(text).toHaveValue('Can he take two Dolo?');
    expect(screen.queryByRole('region', { name: 'Assistant' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Get an answer with AI?' })).toBeNull();

    await userEvent.type(text, ' He has a fever.');
    await userEvent.click(within(handoff).getByRole('button', { name: 'Save it for the visit with Dr. Kavita Rao on 18 Nov 2026' }));
    expect(await within(handoff).findByRole('status')).toHaveTextContent('Saved for the visit with Dr. Kavita Rao on 18 Nov 2026.');
    expect((await s.visits.next(IDS.ramesh))!.questions.map((x) => x.text)).toContain('Can he take two Dolo? He has a fever.');
    expect(spy).not.toHaveBeenCalled();
  });

  it('hands "Can he take Dolo and Crocin together?" to the doctor and still shows both medicines from the list', async () => {
    await renderAsk(make(), q('Can he take Dolo and Crocin together?'));
    expect(await screen.findByRole('region', { name: 'This is a question for the doctor' })).toBeInTheDocument();
    expect(await screen.findByText('On the medicine list, recorded as taken: Crocin Advance 500, Dolo 650.')).toBeInTheDocument();
    expect(screen.queryByText(/No matching records/)).toBeNull();
  });

  it('hands "Should he stop amlodipine?" to the doctor without asking the AI', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    const spy = vi.spyOn(s.records, 'askAssistant');
    await renderAsk(s, q('Should he stop amlodipine?'));
    expect(await screen.findByRole('region', { name: 'This is a question for the doctor' })).toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();
  });

  it('turns a typed emergency contact into a phone link only when it is a number', () => {
    expect(telHref('+91 98450 12345')).toBe('tel:+919845012345');
    expect(telHref('Anjali (daughter) 98450-12345')).toBe('tel:9845012345');
    expect(telHref('Anjali, neighbour')).toBeNull();
    expect(telHref(null)).toBeNull();
  });

  it('says how to plan a visit when none is planned', async () => {
    localStorage.setItem('cv.profileId', IDS.lakshmi);
    const s = make();
    expect(await s.visits.next(IDS.lakshmi)).toBeNull();
    await renderAsk(s, q('Should she stop Thyronorm?'));
    const handoff = await screen.findByRole('region', { name: 'This is a question for the doctor' });
    expect(await within(handoff).findByText(/No visit is planned yet/)).toBeInTheDocument();
    expect(within(handoff).getByRole('link', { name: 'Plan the next visit' })).toHaveAttribute('href', '/passport#questions');
  });
});

describe('Ask: which one did you mean?', () => {
  const q = (text: string) => `/ask?q=${encodeURIComponent(text)}`;

  it('offers both tests for "sugar", asks nothing of the AI, and keeps the rest of the question', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    const spy = vi.spyOn(s.records, 'askAssistant');
    const router = await renderAsk(s, q('Latest sugar test'));
    const choices = await screen.findByRole('list', { name: 'Choices' });
    expect(answer()).toHaveTextContent('“Sugar” can mean two different tests. Which one?');
    expect(within(choices).getAllByRole('button').map((b) => b.textContent)).toEqual(['Blood sugar (glucose)', 'HbA1c (average sugar over about 3 months)']);
    expect(screen.getByText('None of these? Type a different question below.')).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Your question' })).toHaveValue('');
    expect(screen.getAllByText('Latest sugar test').length).toBeGreaterThan(0);
    expect(spy).not.toHaveBeenCalled();

    await userEvent.click(within(choices).getByRole('button', { name: /^HbA1c/ }));
    expect(router.state.location.search).toBe('');
    await screen.findByRole('region', { name: 'Assistant' });
    await waitFor(() => expect(spy).toHaveBeenCalledWith(IDS.ramesh, 'Latest HbA1c test', { approved: expect.objectContaining({ to: 'records' }) }));
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('shows checked values with their date and report, and only counts a value not checked yet', async () => {
    await renderAsk(make(), q('What was my last HbA1c?'));
    const values = await screen.findByRole('list', { name: 'HbA1c results' });
    expect(answer()).toHaveTextContent('Latest checked HbA1c: 7.3% on 5 Jun 2026. One more result was read from a report and not checked yet, so its value is not shown.');
    expect(within(values).getAllByRole('listitem')).toHaveLength(1);
    expect(values).toHaveTextContent('HbA1c 7.3%');
    expect(values).toHaveTextContent('Typed in, no report attached');
    expect(answer()).not.toHaveTextContent('7.1');
  });

  it('links a value to the report it was read from', async () => {
    await renderAsk(make(), q('Latest LDL'));
    const values = await screen.findByRole('list', { name: 'LDL cholesterol results' });
    expect(within(values).getByRole('link', { name: /LDL cholesterol 112 mg\/dL.*From Lipid profile/ })).toHaveAttribute('href', `/records/${D.lipidProfile}`);
  });

  it('never searches another profile from this one', async () => {
    await renderAsk(make(), q("Show Lakshmi's TSH"));
    expect(await within(await screen.findByRole('region', { name: 'Answer' })).findByText(/This looks like a question about Lakshmi Iyer/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Choose a profile' })).toHaveAttribute('href', '/profiles');
    expect(screen.queryByRole('list', { name: 'Records found' })).toBeNull();
  });
});

// Ask privacy cases (docs/audit/ask-cases.md A04, A05, M01–M04, M06, W01). The question is held only
// by the screen: never in the address, the history or storage.
describe('Ask: privacy of the question', () => {
  const alert = () => screen.queryByRole('alert');
  const later = (ms: number) => {
    const base = Date.now();
    return vi.spyOn(Date, 'now').mockReturnValue(base + ms);
  };
  const setVisibility = (state: 'hidden' | 'visible') => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
  };
  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
  });

  it('puts an old link’s question in the box, sends nothing, and takes it out of the address (A05)', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    const local = vi.spyOn(s.records, 'ask');
    const ai = vi.spyOn(s.records, 'askAssistant');
    const router = createMemoryRouter(routes, { initialEntries: [`/ask?q=${encodeURIComponent('How is Amlodipine taken?')}`] });
    render(<StrictMode><App services={s} router={router} /></StrictMode>);
    expect(await screen.findByRole('searchbox', { name: 'Your question' })).toHaveValue('How is Amlodipine taken?');
    expect(screen.getByText('Press Ask to search for this question. Nothing was searched yet.')).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.search).toBe(''));
    expect(local).not.toHaveBeenCalled();
    expect(ai).not.toHaveBeenCalled();
    expect(answer()).toBeEmptyDOMElement();
    // Asked on purpose, it is answered, and the address stays clean.
    await userEvent.click(within(screen.getByRole('search', { name: 'Ask a question' })).getByRole('button', { name: 'Ask' }));
    await waitFor(() => expect(ai).toHaveBeenCalledTimes(1));
    expect(router.state.location.search).toBe('');
  });

  it('keeps the conversation while the question is being edited, a minute from each edit (M01)', async () => {
    await renderAsk(make());
    await askHere('I just swallowed some tablets');
    expect(alert()).toBeNull();
    const box = screen.getByRole('searchbox');
    await userEvent.clear(box);
    const clock = later(50_000);
    await userEvent.type(box, 'All of');
    clock.mockRestore();
    later(100_000);
    await userEvent.type(box, ' them{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Taking too many tablets can be dangerous');
  });

  it('after a minute without an edit, the next action starts afresh and only the unsent draft stays (M02)', async () => {
    await renderAsk(make());
    await askHere('latest lipid profile');
    expect(await within(answer()).findByRole('link', { name: /Lipid profile/ })).toBeInTheDocument();
    const box = screen.getByRole('searchbox');
    await userEvent.clear(box);
    await userEvent.type(box, 'that test');
    later(61_000);
    await userEvent.type(box, ' again');
    expect(answer()).toBeEmptyDOMElement();
    expect(box).toHaveValue('that test again');
  });

  it('a tab away for over a minute comes back empty and drops a reply that arrives late (M03)', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    let reply: (value: Awaited<ReturnType<typeof s.records.askAssistant>>) => void = () => {};
    const ai = vi.spyOn(s.records, 'askAssistant').mockImplementation(() => new Promise((resolve) => { reply = resolve; }));
    await renderAsk(s);
    await askHere('How is Amlodipine taken?');
    await waitFor(() => expect(ai).toHaveBeenCalledTimes(1));
    // The answer arrives; the minute starts then.
    await act(async () => reply({ question: 'How is Amlodipine taken?', text: 'The first reply', withheld: false, quotes: [], documents: [], duplicates: [], closing: '' } as never));
    expect(await screen.findByText('The first reply')).toBeInTheDocument();
    await userEvent.type(screen.getByRole('searchbox'), 'unsent draft');
    setVisibility('hidden');
    later(120_000);
    setVisibility('visible');
    expect(screen.queryByRole('region', { name: 'Assistant' })).toBeNull();
    expect(screen.getByRole('searchbox')).toHaveValue('');
    expect(screen.queryByText('How is Amlodipine taken?')).toBeNull();
    expect(screen.queryByText('The first reply')).toBeNull();
  });

  it('a tab away while the answer is still on its way keeps the question, and the answer arrives (J01)', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    let reply: (value: Awaited<ReturnType<typeof s.records.askAssistant>>) => void = () => {};
    const ai = vi.spyOn(s.records, 'askAssistant').mockImplementation(() => new Promise((resolve) => { reply = resolve; }));
    await renderAsk(s);
    await askHere('How is Amlodipine taken?');
    await waitFor(() => expect(ai).toHaveBeenCalledTimes(1));
    setVisibility('hidden');
    later(120_000);
    setVisibility('visible');
    expect(screen.getByRole('region', { name: 'Assistant' })).toBeInTheDocument();
    expect(screen.getAllByText('How is Amlodipine taken?').length).toBeGreaterThan(0);
    await act(async () => reply({ question: 'How is Amlodipine taken?', text: 'A slow first reply', withheld: false, quotes: [], documents: [], duplicates: [], closing: '' } as never));
    expect(await screen.findByText('A slow first reply')).toBeInTheDocument();
    expect(ai).toHaveBeenCalledTimes(1);
  });

  it('a new profile starts with an empty Ask, and a reply still on its way is dropped (M04, A04)', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    let reply: (value: Awaited<ReturnType<typeof s.records.askAssistant>>) => void = () => {};
    vi.spyOn(s.records, 'askAssistant').mockImplementation(() => new Promise((resolve) => { reply = resolve; }));
    const router = await renderAsk(s);
    await askHere('How is Amlodipine taken?');
    await screen.findByRole('region', { name: 'Assistant' });
    await userEvent.click(screen.getAllByRole('button', { name: /^Profile: Ramesh Iyer/ })[0]);
    await userEvent.click(screen.getByRole('button', { name: /Lakshmi Iyer/ }));
    expect(await screen.findByText(/About Lakshmi’s records/)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/ask');
    expect(screen.getByRole('searchbox')).toHaveValue('');
    expect(screen.queryByRole('region', { name: 'Assistant' })).toBeNull();
    await act(async () => reply({ question: 'How is Amlodipine taken?', text: 'Ramesh’s late reply', withheld: false, quotes: [], documents: [], duplicates: [], closing: '' } as never));
    expect(screen.queryByText('Ramesh’s late reply')).toBeNull();
  });

  it('a possible emergency takes the screen: the calls first, the chat back only after “not happening now”', async () => {
    await renderAsk(make());
    await askHere('Dad has severe chest pain right now');
    const help = await screen.findByRole('alert');
    expect(screen.queryByRole('region', { name: 'Examples' })).toBeNull();
    expect(screen.queryByText(/I’m CareVault’s assistant/)).toBeNull();
    // The first call comes before the explanation, so it fits on the smallest phone.
    const call = within(help).getByRole('link', { name: 'Call 112' });
    const why = within(help).getByText(/^Chest pain can be a heart attack/);
    expect(call.compareDocumentPosition(why) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('searchbox')).toBeInTheDocument();
    await userEvent.click(within(help).getByRole('button', { name: /not happening now/ }));
    expect(screen.queryByRole('alert')).toBeNull();
    // The chat is back: the question, and the message box at the bottom.
    expect(await screen.findByText('Dad has severe chest pain right now')).toBeInTheDocument();
    expect(screen.getByRole('searchbox')).toBeInTheDocument();
  });

  it('emergency help stays when the conversation expires, without the question (M06)', async () => {
    await renderAsk(make());
    await askHere('I cant brethe');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    setVisibility('hidden');
    later(120_000);
    setVisibility('visible');
    expect(screen.getByRole('alert')).toHaveTextContent('If this is happening now, get help now');
    expect(within(screen.getByRole('alert')).getByRole('link', { name: 'Call 112' })).toBeInTheDocument();
    expect(screen.getByRole('searchbox')).toHaveValue('');
    expect(screen.queryByText('I cant brethe')).toBeNull();
  });

  it('what a person’s own value means goes to the doctor, and nothing goes to the AI (W01)', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    const ai = vi.spyOn(s.records, 'askAssistant');
    await renderAsk(s);
    await askHere('What does my dad Ramesh’s HbA1c of 7.3% mean?');
    expect(await screen.findByRole('button', { name: /^Save it for the visit/ })).toBeInTheDocument();
    expect(ai).not.toHaveBeenCalled();
  });
});

describe('Ask: general questions from the library', () => {
  it('answers on this device with the source, and never sends it to the AI (G01, G12)', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    const ai = vi.spyOn(s.records, 'askAssistant');
    await renderAsk(s);
    await askHere('What is HbA1c?');
    const info = await screen.findByRole('region', { name: 'General information' });
    expect(within(info).getByRole('heading', { name: 'HbA1c' })).toBeInTheDocument();
    expect(info).toHaveTextContent('average level of sugar (glucose) in the blood');
    expect(info).toHaveTextContent('not yet checked by a clinician');
    const link = within(info).getByRole('link', { name: /MedlinePlus/ });
    expect(link).toHaveAttribute('href', 'https://medlineplus.gov/lab-tests/hemoglobin-a1c-hba1c-test/');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(screen.queryByRole('region', { name: 'Assistant' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Get an answer with AI?' })).toBeNull();
    expect(ai).not.toHaveBeenCalled();
  });

  it('shows the person’s value and the general card in separate sections (G06)', async () => {
    await renderAsk(make());
    await askHere('My last HbA1c and what the test measures');
    expect(await screen.findByRole('list', { name: 'HbA1c results' })).toHaveTextContent('HbA1c 7.3%');
    const info = screen.getByRole('region', { name: 'General information' });
    expect(within(info).getByRole('heading', { name: 'About the test, in general' })).toBeInTheDocument();
    expect(info).not.toHaveTextContent('7.3');
  });

  it('asks back about a misspelt test and answers the choice (G11)', async () => {
    await renderAsk(make());
    await askHere('What is HbA1x?');
    const choices = await screen.findByRole('list', { name: 'Choices' });
    await userEvent.click(within(choices).getByRole('button', { name: 'HbA1c' }));
    expect(await screen.findByRole('region', { name: 'General information' })).toHaveTextContent('HbA1c');
  });
});
