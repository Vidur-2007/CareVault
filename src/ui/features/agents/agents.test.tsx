import '../../test/configureTesting';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import results from '../../../../docs/eval-results.json';
import { EMERGENCY_CALL_TEXT } from '../../../contract/askSafety';
import { IDS } from '../../../contract/fixtures/sampleCase';
import { App } from '../../app/App';
import { routes } from '../../app/routes';
import { formatDate } from '../../lib/format';
import { createMockServicesV2 } from '../../mock/v2/createMockServicesV2';
import { AGENT_LIST, WHERE_LABEL } from './agents';
import { AgentsScreen } from './AgentsScreen';
import { runDemo } from './demo';
import { FAILING_CASES_URL } from './evalNumbers';

const renderScreen = () => render(<MemoryRouter><AgentsScreen /></MemoryRouter>);
const map = () => screen.getByRole('region', { name: 'The map' });
const tryIt = () => screen.getByRole('region', { name: 'Try it' });

afterEach(() => {
  localStorage.removeItem('cv.profileId');
  sessionStorage.removeItem('cv.session');
  vi.restoreAllMocks();
});

describe('How CareVault works', () => {
  it('opens from the link under More on Home, as its own page', async () => {
    localStorage.setItem('cv.profileId', IDS.ramesh);
    sessionStorage.setItem('cv.session', 'open');
    const router = createMemoryRouter(routes, { initialEntries: ['/'] });
    render(<App services={createMockServicesV2({ delayMs: 0, fail: () => null })} router={router} />);
    const more = await screen.findByRole('region', { name: 'More' });
    await userEvent.click(within(more).getByRole('link', { name: /How CareVault works/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'How CareVault works' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/agents');
    expect(document.title).toBe('How CareVault works · CareVault');
  });

  it('the map has every agent, and each opens to its job, inputs, outputs, limits, place and source', async () => {
    const user = userEvent.setup();
    renderScreen();
    for (const agent of AGENT_LIST) {
      const button = within(map()).getByRole('button', { name: new RegExp(`^${agent.name}`) });
      expect(button).toHaveAttribute('aria-expanded', 'false');
      await user.click(button);
      expect(button).toHaveAttribute('aria-expanded', 'true');
      const panel = document.getElementById(button.getAttribute('aria-controls')!)!;
      expect(panel).toBeVisible();
      const details = within(panel);
      expect(details.getByText(agent.job)).toBeInTheDocument();
      expect(details.getByText(agent.reads)).toBeInTheDocument();
      expect(details.getByText(agent.returns)).toBeInTheDocument();
      expect(details.getByText(agent.never)).toBeInTheDocument();
      for (const w of agent.where) expect(details.getAllByText(WHERE_LABEL[w]).length).toBeGreaterThan(0);
      for (const f of agent.files) {
        expect(details.getByRole('link', { name: new RegExp(f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) })).toHaveAttribute('href', `https://github.com/Vidur-2007/CareVault/blob/main/${f}`);
      }
      await user.click(button);
      expect(panel).not.toBeVisible();
    }
    // The two lanes, as ordered lists of steps.
    expect(within(map()).getByRole('list', { name: 'Adding a record: the steps in order' })).toBeInTheDocument();
    expect(within(map()).getByRole('list', { name: 'Asking a question: the steps in order' })).toBeInTheDocument();
    expect(within(map()).getByRole('group', { name: 'One of these answers' })).toBeInTheDocument();
  });

  it('an emergency stops at the emergency guardrail, shows the numbers, and sends nothing', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ error: 'not here' }, { status: 503 }));
    const user = userEvent.setup();
    renderScreen();
    await user.click(within(tryIt()).getByRole('button', { name: 'Chest pain and sweating' }));
    const result = within(tryIt()).getByRole('region', { name: 'Demo result' });
    expect(within(result).getByText('Stopped at: Emergency guardrail.')).toBeInTheDocument();
    expect(within(result).getByText(EMERGENCY_CALL_TEXT)).toBeInTheDocument();
    expect(within(result).getByText(/Nothing was sent\./)).toBeInTheDocument();
    const steps = within(result).getByRole('list', { name: 'Steps in the demo' });
    expect(within(steps).getAllByRole('listitem')).toHaveLength(1);
    expect(within(result).getByText(/Not reached: Doctor’s-judgement guardrail, Ask back, Router/)).toBeInTheDocument();
    // The map shows how far it went.
    expect(within(map()).getByRole('button', { name: /^Emergency guardrail.*The demo stopped here/ })).toBeInTheDocument();
    expect(within(map()).getByRole('button', { name: /^Router.*Not reached in the demo/ })).toBeInTheDocument();
    // Only the page's one question to its own server, what it has: the demo itself sends nothing.
    expect(fetch.mock.calls.map((c) => String(c[0]))).toEqual(['/api/health']);
  });

  it('a general question shows the masked text that would go to Gemini, and that nothing was sent', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ error: 'not here' }, { status: 503 }));
    const user = userEvent.setup();
    renderScreen();
    await user.type(within(tryIt()).getByRole('textbox', { name: 'A question' }), 'What is a lipid profile? Dr. Rao at Sunrise Clinic, Chennai asked for one');
    await user.click(within(tryIt()).getByRole('button', { name: 'Run the checks' }));
    const result = within(tryIt()).getByRole('region', { name: 'Demo result' });
    expect(within(result).getByText(/Nothing was sent\./)).toBeInTheDocument();
    expect(within(result).getByText('What would go to Gemini, masked on this device')).toBeInTheDocument();
    expect(within(result).getByLabelText('The masked question')).toHaveTextContent('What is a lipid profile? Doctor 1 at Hospital 1, City 1 asked for one');
    expect(within(result).getByText(/Masked: 1 doctor’s name and 2 places\./)).toBeInTheDocument();
    expect(within(result).getByText('Stopped at: What the cloud sees.')).toBeInTheDocument();
    expect(within(map()).getByRole('button', { name: /^Masking.*Ran in the demo/ })).toBeInTheDocument();
    expect(within(map()).getByRole('button', { name: /^Gemini.*Would run next in Ask/ })).toBeInTheDocument();

    // With AI off, the bundled library would answer instead, and nothing is masked.
    await user.click(within(tryIt()).getByRole('radio', { name: 'AI off' }));
    expect(within(result).queryByLabelText('The masked question')).not.toBeInTheDocument();
    expect(within(map()).getByRole('button', { name: /^Health library.*Would run next in Ask/ })).toBeInTheDocument();
    // Only the page's one question to its own server, what it has: the demo itself sends nothing.
    expect(fetch.mock.calls.map((c) => String(c[0]))).toEqual(['/api/health']);
  });

  it('the Measured panel shows the numbers from docs/eval-results.json, with the date, commit, command and failing cases', () => {
    renderScreen();
    const panel = within(screen.getByRole('region', { name: 'Measured' }));
    const figure = (id: string) => document.querySelector(`[data-figure="${id}"]`)!;
    const a = results.routing.accuracy;
    expect(figure('routing-accuracy')).toHaveTextContent(`${a.pct}%${a.n} of ${a.of}`);
    expect(figure('routing-to-gemini')).toHaveTextContent(String(results.routing.recordToGemini));
    const m = results.masking.recallInScope;
    expect(figure('masking-recall')).toHaveTextContent(`${m.pct}%${m.n} of ${m.of}`);
    expect(figure('masking-precision')).toHaveTextContent(`${results.masking.precision}%`);
    const s = results.safety;
    expect(figure('safety-recall')).toHaveTextContent(`${s.stopRecall.pct}%${s.stopRecall.n} of ${s.stopRecall.of}`);
    expect(figure('safety-false')).toHaveTextContent(`${s.falseRefusal.pct}%${s.falseRefusal.n} of ${s.falseRefusal.of}`);
    expect(panel.getByText(new RegExp(formatDate(results.date)))).toBeInTheDocument();
    expect(panel.getByRole('link', { name: results.commit })).toHaveAttribute('href', `https://github.com/Vidur-2007/CareVault/commit/${results.commit}`);
    expect(panel.getByText(results.command)).toBeInTheDocument();
    expect(panel.getByRole('link', { name: /See every failing case/ })).toHaveAttribute('href', FAILING_CASES_URL);
  });
});

describe('the demo run', () => {
  it('follows Ask: the doctor’s judgement stops before the router; ask back stops before the search', () => {
    expect(runDemo('Should he stop amlodipine?', 'ai-on').stoppedAt).toBe('doctor');
    expect(runDemo('What was his sugar last month?', 'ai-on').stoppedAt).toBe('ask-back');
  });

  it('routes with the pretend availability, as decideRoute does', () => {
    expect(runDemo('Latest lipid profile', 'ai-on').decision?.route).toBe('server-records');
    expect(runDemo('Latest lipid profile', 'on-device').decision?.route).toBe('device-model');
    expect(runDemo('Latest lipid profile', 'ai-off').decision?.route).toBe('device-search');
    expect(runDemo('What is HbA1c?', 'ai-on').decision?.route).toBe('gemini');
    expect(runDemo('What is HbA1c?', 'ai-off').decision?.route).toBe('library');
  });

  it('masks only on a route that sends, and never names the pretend person in what would go', () => {
    expect(runDemo('Latest lipid profile', 'on-device').masked).toBeUndefined();
    const sent = runDemo('What is HbA1c? Ramesh Iyer asked', 'ai-on');
    expect(sent.masked?.question ?? '').not.toMatch(/Ramesh|Iyer/);
  });
});

describe('This server now', () => {
  const healthy = (body: Record<string, unknown>) =>
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ ok: true, ...body }));
  afterEach(() => vi.restoreAllMocks());

  it('shows what the server said, not what a deployment is expected to have', async () => {
    healthy({ assistant: true, assistantModel: 'qwen', general: false, cloudReading: false, shareStore: true, shareOpenOnce: false });
    renderScreen();
    const list = await screen.findByLabelText('This server now', { selector: 'dl' });
    expect(list).toHaveTextContent('Questions about the records');
    expect(list).toHaveTextContent('On, Qwen 7B on Modal');
    expect(list).toHaveTextContent('General health questions (Gemini)Off');
    expect(list).toHaveTextContent('Reading a hard photo in the cloud (Gemini)Off');
    expect(list).toHaveTextContent('Links that open only onceOff');
    // The demo starts on this server: with general questions off, a general question goes to the library.
    expect(await screen.findByRole('radio', { name: 'This server now' })).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(screen.getByRole('button', { name: /^What is HbA1c\?/ }));
    expect(await within(map()).findByRole('button', { name: /^Gemini.*Not reached in the demo/ })).toBeInTheDocument();
  });

  it('says so when the server does not answer, and keeps the examples', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
    renderScreen();
    expect(await screen.findByText(/The server did not answer/)).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'This server now' })).toBeNull();
    expect(screen.getByRole('radio', { name: 'AI turned on' })).toHaveAttribute('aria-checked', 'true');
  });
});
