import '../test/configureTesting';
import { StrictMode } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ASSISTANT_CLOSING } from '../../contract/assistant';
import { ServiceError } from '../../contract/types';
import { IDS } from '../../contract/fixtures/sampleCase';
import type { CareVaultServices } from '../../contract/services';
import { App } from '../app/App';
import { routes } from '../app/routes';
import { createMockServicesV2 } from '../mock/v2/createMockServicesV2';
import { ASK_FOOTER, examples, lookingFor, NOT_UNDERSTOOD, telHref } from './ask/askText';

const D = IDS.documents;
let failure: string | null = null;
const make = () => createMockServicesV2({ delayMs: 0, fail: () => failure });

function renderAsk(services: CareVaultServices, path = '/ask') {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<StrictMode><App services={services} router={router} /></StrictMode>);
  return router;
}

const answer = () => screen.getByRole('region', { name: 'Answer' });
const examplesList = () => screen.getByRole('region', { name: 'Examples' });
const chip = (name: string) => within(examplesList()).getByRole('button', { name });

afterEach(() => {
  localStorage.removeItem('cv.profileId');
  failure = null;
});

describe('Ask', () => {
  it('shows the box, the five example chips and the footer, and no answer yet', async () => {
    renderAsk(make());
    expect(await screen.findByRole('heading', { level: 1, name: 'Ask' })).toBeInTheDocument();
    expect(document.title).toBe('Ask · CareVault');
    expect(screen.getByRole('searchbox', { name: 'Your question' })).toHaveValue('');
    expect(within(examplesList()).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Latest lipid profile', 'Prescriptions from the cardiologist', 'Last three HbA1c reports', 'What questions did I save?', 'What medicines does he take?',
    ]);
    expect(screen.getByText(ASK_FOOTER)).toBeInTheDocument();
    expect(answer()).toBeEmptyDOMElement();
  });

  it('each example chip asks its question and shows the interpretation, the factual text and the results', async () => {
    const s = make();
    const router = renderAsk(s);
    await screen.findByRole('heading', { level: 1, name: 'Ask' });

    for (const question of examples({ relation: 'Father' })) {
      const expected = await s.records.ask(IDS.ramesh, question);
      expect(expected.understood).toBe(true);
      await userEvent.click(chip(question));
      expect(new URLSearchParams(router.state.location.search).get('q')).toBe(question);
      await within(answer()).findByText(expected.text);
      expect(within(answer()).getByText(lookingFor(expected.interpretedAs))).toBeInTheDocument();
      expect(screen.getByRole('searchbox', { name: 'Your question' })).toHaveValue(question);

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
    renderAsk(s);
    await userEvent.click(await screen.findByRole('button', { name: 'Latest lipid profile' }));
    const lipid = await within(answer()).findByRole('link', { name: /Lipid profile/ });
    expect(lipid).toHaveAttribute('href', `/records/${D.lipidProfile}`);
    // Each result shows date, facility and source.
    expect(lipid).toHaveTextContent('12 Nov 2026 · Lakeside Diagnostics');
    expect(lipid).toHaveTextContent(/uploaded PDF/);
    expect(lipid).toHaveTextContent('Matched: test name');

    await userEvent.click(chip('Prescriptions from the cardiologist'));
    await waitFor(() => expect(within(answer()).getAllByRole('link').map((l) => l.getAttribute('href')))
      .toEqual([`/records/${D.raoLatest}`, `/records/${D.raoPrevious}`]));
    expect(within(answer()).getByText(/^Looking for: prescriptions from Dr\. Kavita Rao/)).toBeInTheDocument();

    // The HbA1c report has no date: it says so instead of inventing one.
    await userEvent.click(chip('Last three HbA1c reports'));
    const hba1c = await within(answer()).findByRole('link', { name: /HbA1c report/ });
    expect(hba1c).toHaveAttribute('href', `/records/${D.hba1c}`);
    expect(hba1c).toHaveTextContent(/^HbA1c reportLab reportDate not known · Lakeside Diagnostics · PDF from email/);

    const expected6 = (await s.routine.list(IDS.ramesh)).filter((m) => m.status === 'taking');
    expect(expected6).toHaveLength(6);
    await userEvent.click(chip('What medicines does he take?'));
    const meds = await within(answer()).findByRole('list', { name: 'Medicines taken' });
    expect(within(meds).getAllByRole('link')).toHaveLength(expected6.length);
  });

  it('when the question is not understood, says what can be asked and offers the examples', async () => {
    const s = make();
    const router = renderAsk(s);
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
    expect(new URLSearchParams(router.state.location.search).get('q')).toBe('Latest lipid profile');
  });

  it('results open the right record, medicine and passport section', async () => {
    const s = make();
    const router = renderAsk(s, `/ask?q=${encodeURIComponent('latest lipid profile')}`);
    // A question in the address (from the Records "Ask CareVault" link) is answered at once.
    await screen.findByRole('heading', { level: 1, name: 'Ask' });
    expect(screen.getByRole('searchbox', { name: 'Your question' })).toHaveValue('latest lipid profile');
    await userEvent.click(await within(answer()).findByRole('link', { name: /Lipid profile/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Lipid profile' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/records/${D.lipidProfile}`);

    // Back returns to the same answer.
    await router.navigate(-1);
    await screen.findByRole('heading', { level: 1, name: 'Ask' });
    expect(await within(answer()).findByRole('link', { name: /Lipid profile/ })).toBeInTheDocument();

    await router.navigate(`/ask?q=${encodeURIComponent('What medicines does he take?')}`);
    await screen.findByRole('heading', { level: 1, name: 'Ask' });
    await userEvent.click(await within(answer()).findByRole('link', { name: /^Metformin 500 mg/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Metformin 500 mg' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/passport/medicines/${IDS.medicines.metformin500}`);

    await router.navigate(`/ask?q=${encodeURIComponent('What questions did I save?')}`);
    await screen.findByRole('heading', { level: 1, name: 'Ask' });
    await userEvent.click(await within(answer()).findByRole('link', { name: 'Open the questions in the passport' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/passport'));
    expect(router.state.location.hash).toBe('#questions');
    expect(await screen.findByRole('region', { name: 'Questions for the doctor' })).toHaveAttribute('id', 'questions');
  });

  it('answers only from the current profile’s records', async () => {
    localStorage.setItem('cv.profileId', IDS.lakshmi);
    const s = make();
    renderAsk(s, `/ask?q=${encodeURIComponent('latest lipid profile')}`);
    await screen.findByRole('heading', { level: 1, name: 'Ask' });
    const none = await s.records.ask(IDS.lakshmi, 'latest lipid profile');
    expect(none.documents).toEqual([]);
    expect(await within(answer()).findByText(none.text)).toBeInTheDocument();
    expect(within(answer()).queryAllByRole('link')).toHaveLength(0);
    expect(within(examplesList()).getByRole('button', { name: 'What medicines does she take?' })).toBeInTheDocument();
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
    renderAsk(s, q('How is Amlodipine taken?'));
    const offer = await screen.findByRole('region', { name: 'Get an answer with AI?' });
    expect(offer).toHaveTextContent('Google Gemini');
    expect(spy).not.toHaveBeenCalled();
    // The search on this device still answers.
    await waitFor(() => expect(answer()).not.toBeEmptyDOMElement());

    await userEvent.click(within(offer).getByRole('button', { name: 'Allow and ask' }));
    expect((await s.settings.get()).assistantAllowed).toBe(true);
    const quotes = await within(await screen.findByRole('region', { name: 'Assistant' })).findByRole('list', { name: 'What the prescriptions say' });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(IDS.ramesh, 'How is Amlodipine taken?');
    expect(quotes).toHaveTextContent('Amlodipine 10 mg');
    expect(quotes).toHaveTextContent('“1 tablet, morning”');
    expect(within(quotes).getByRole('link', { name: 'Amlodipine 10 mg' })).toHaveAttribute('href', `/passport/medicines/${IDS.medicines.amlodipine10}`);
    expect(within(quotes).getByRole('link', { name: /Dr\. Kavita Rao · 28 Oct 2026/ })).toHaveAttribute('href', `/records/${D.raoLatest}`);
    expect(assistant()).toHaveTextContent(ASSISTANT_CLOSING);
  });

  it('keeps searches local when declined or turned off and sends each allowed question once', async () => {
    const s = make();
    const spy = vi.spyOn(s.records, 'askAssistant');
    renderAsk(s, q('How is Amlodipine taken?'));
    await userEvent.click(await screen.findByRole('button', { name: 'Search this device only' }));
    await userEvent.click(chip('Latest lipid profile'));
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
    expect(spy).toHaveBeenLastCalledWith(IDS.ramesh, 'How is Metformin taken?');
    await userEvent.click(screen.getByRole('button', { name: 'Turn off AI' }));
    await screen.findByRole('button', { name: 'Use AI' });
    expect((await s.settings.get()).assistantAllowed).toBe(false);
    await userEvent.click(chip('What medicines does he take?'));
    await within(answer()).findByRole('list', { name: 'Medicines taken' });
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('labels prescription quotes when current use is uncertain', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    renderAsk(s, q('What does the Atorvastatin prescription say?'));
    const quotes = await screen.findByRole('list', { name: 'What the prescriptions say' });
    expect(await within(quotes).findByText('Current use not confirmed')).toBeInTheDocument();
    expect(quotes).toHaveTextContent('Atorvastatin 10 mg');
  });

  it('points out two products with the same ingredient', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    renderAsk(s, q('How are Dolo 650 and Crocin taken?'));
    const same = await within(await screen.findByRole('region', { name: 'Assistant' })).findByRole('list', { name: 'Same ingredient' });
    expect(same).toHaveTextContent(/Dolo 650 and Crocin Advance 500 both contain paracetamol|Crocin Advance 500 and Dolo 650 both contain paracetamol/);
  });

  it('shows what the records say, not the model’s words, when they read as advice', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    const real = await s.records.askAssistant(IDS.ramesh, 'How is Amlodipine taken?');
    vi.spyOn(s.records, 'askAssistant').mockResolvedValue({ ...real, text: '', withheld: true });
    // "Should he stop amlodipine?" never reaches the AI now: it is handed to the doctor first.
    renderAsk(s, q('What does the prescription say about amlodipine?'));
    const region = await screen.findByRole('region', { name: 'Assistant' });
    expect(await within(region).findByText(/read like advice, so they are not shown/)).toBeInTheDocument();
    expect(within(region).getByRole('list', { name: 'What the prescriptions say' })).toHaveTextContent('Amlodipine 10 mg');
    expect(region).toHaveTextContent(ASSISTANT_CLOSING);
  });

  it('keeps both cardiology prescriptions available before, during and after a failed summary and retry', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    let fail!: (error: ServiceError) => void;
    const delayed = new Promise<never>((_, reject) => { fail = reject; });
    const spy = vi.spyOn(s.records, 'askAssistant').mockReturnValueOnce(delayed);
    const router = renderAsk(s, q('Prescriptions from the cardiologist'));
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

  it('says when the assistant is not set up, and offers a retry when it cannot be reached', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    const spy = vi.spyOn(s.records, 'askAssistant').mockRejectedValueOnce(new ServiceError('not_configured', 'Not set up.'));
    renderAsk(s, q('How is Amlodipine taken?'));
    expect(await within(await screen.findByRole('region', { name: 'Assistant' })).findByText(/From this device|I couldn’t reach/)).toBeInTheDocument();

    spy.mockRestore();
    failure = 'assistant';
    cleanupAndRender(s, q('How is Metformin taken?'));
    const region = await screen.findByRole('region', { name: 'Assistant' });
    expect(await within(region).findByText(/From this device|I couldn’t reach/)).toBeInTheDocument();
    failure = null;
    await userEvent.click(within(region).getByRole('button', { name: /Try again/ }));
    expect(await within(region).findByRole('list', { name: 'What the prescriptions say' })).toHaveTextContent('Metformin');
  });
});

function cleanupAndRender(services: CareVaultServices, path: string) {
  document.body.innerHTML = '';
  renderAsk(services, path);
}


describe('Ask: emergencies and questions for the doctor, checked on this device first', () => {
  const q = (text: string) => `/ask?q=${encodeURIComponent(text)}`;
  const alert = () => screen.queryByRole('alert');

  it('a possible emergency comes first, sends nothing to the AI, and the family can carry on', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    const spy = vi.spyOn(s.records, 'askAssistant');
    renderAsk(s, q('I cant brethe'));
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
    const router = renderAsk(make());
    const box = await screen.findByRole('searchbox', { name: 'Your question' });
    await userEvent.type(box, 'I just swallowed some tablets{Enter}');
    await screen.findByRole('region', { name: 'Get an answer with AI?' });
    expect(alert()).toBeNull();
    await userEvent.clear(screen.getByRole('searchbox'));
    await userEvent.type(screen.getByRole('searchbox'), 'All of them{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Taking too many tablets can be dangerous');

    // More than a minute later, the earlier question no longer counts.
    const now = Date.now();
    await userEvent.click(within(alert()!).getByRole('button', { name: /not happening now/ }));
    await userEvent.clear(screen.getByRole('searchbox'));
    await userEvent.type(screen.getByRole('searchbox'), 'She took her pills{Enter}');
    const later = vi.spyOn(Date, 'now').mockReturnValue(now + 61_000);
    await userEvent.clear(screen.getByRole('searchbox'));
    await userEvent.type(screen.getByRole('searchbox'), 'The whole bottle{Enter}');
    await waitFor(() => expect(new URLSearchParams(router.state.location.search).get('q')).toBe('The whole bottle'));
    await screen.findByRole('region', { name: 'Get an answer with AI?' });
    expect(alert()).toBeNull();
    later.mockRestore();
  });

  it('hands a request for the doctor’s judgement to the visit, with one deliberate tap, and never to the AI', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    const spy = vi.spyOn(s.records, 'askAssistant');
    renderAsk(s, q('Can he take two Dolo?'));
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

  it('hands "Should he stop amlodipine?" to the doctor without asking the AI', async () => {
    const s = make();
    await s.settings.setAssistantAllowed(true);
    const spy = vi.spyOn(s.records, 'askAssistant');
    renderAsk(s, q('Should he stop amlodipine?'));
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
    renderAsk(s, q('Should she stop Thyronorm?'));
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
    const router = renderAsk(s, q('Latest sugar test'));
    const choices = await screen.findByRole('list', { name: 'Choices' });
    expect(answer()).toHaveTextContent('“Sugar” can mean two different tests. Which one?');
    expect(within(choices).getAllByRole('button').map((b) => b.textContent)).toEqual(['Blood sugar (glucose)', 'HbA1c (average sugar over about 3 months)']);
    expect(screen.getByText('None of these? Change the question above.')).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Your question' })).toHaveValue('Latest sugar test');
    expect(spy).not.toHaveBeenCalled();

    await userEvent.click(within(choices).getByRole('button', { name: /^HbA1c/ }));
    expect(new URLSearchParams(router.state.location.search).get('q')).toBe('Latest HbA1c test');
    await screen.findByRole('region', { name: 'Assistant' });
    await waitFor(() => expect(spy).toHaveBeenCalledWith(IDS.ramesh, 'Latest HbA1c test'));
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('shows checked values with their date and report, and only counts a value not checked yet', async () => {
    renderAsk(make(), q('What was my last HbA1c?'));
    const values = await screen.findByRole('list', { name: 'HbA1c results' });
    expect(answer()).toHaveTextContent('Latest checked HbA1c: 7.3% on 5 Jun 2026. One more result was read from a report and not checked yet, so its value is not shown.');
    expect(within(values).getAllByRole('listitem')).toHaveLength(1);
    expect(values).toHaveTextContent('HbA1c 7.3%');
    expect(values).toHaveTextContent('Typed in, no report attached');
    expect(answer()).not.toHaveTextContent('7.1');
  });

  it('links a value to the report it was read from', async () => {
    renderAsk(make(), q('Latest LDL'));
    const values = await screen.findByRole('list', { name: 'LDL cholesterol results' });
    expect(within(values).getByRole('link', { name: /LDL cholesterol 112 mg\/dL.*From Lipid profile/ })).toHaveAttribute('href', `/records/${D.lipidProfile}`);
  });

  it('never searches another profile from this one', async () => {
    renderAsk(make(), q("Show Lakshmi's TSH"));
    expect(await within(await screen.findByRole('region', { name: 'Answer' })).findByText(/This looks like a question about Lakshmi Iyer/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Choose a profile' })).toHaveAttribute('href', '/profiles');
    expect(screen.queryByRole('list', { name: 'Records found' })).toBeNull();
  });
});
