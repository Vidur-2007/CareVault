import '../../test/configureTesting';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../app/App';
import { routes } from '../../app/routes';
import { createMockServicesV2 } from '../../mock/v2/createMockServicesV2';
import { clock, forgetChecksForTests, readFeatures } from './health';
import { INSTEAD, localModelPart } from './parts';

const ALL_ON = {
  ok: true, shareStore: true, cloudReading: true, cloudReader: 'modal', assistant: true, assistantModel: 'qwen', assistantBackup: true,
  general: true, aiSignIn: false, aiSignedIn: false, shareOpenOnce: true, shareRevoke: true, push: true,
  // Never sent by the server, but if it were, none of it may reach the screen.
  assistantUrl: 'https://primary-carevault.modal.run/v1', apiKey: 'sk-secret-123', token: 'Bearer abc.def',
};

type Reply = { status: number; type: string; body: unknown } | Error;
const json = (body: unknown): Reply => ({ status: 200, type: 'application/json', body });
const asleep: Reply = { status: 503, type: 'text/html', body: '<html>Service waking up</html>' };

/** Mocks the one request the page may make, answering each call with the next reply. */
function serverReplies(...replies: Reply[]) {
  const fetchMock = vi.fn(async (...[input]: Parameters<typeof fetch>) => {
    if (String(input) !== '/api/health') throw new Error(`unexpected request to ${String(input)}`);
    const reply = replies.length > 1 ? replies.shift()! : replies[0];
    if (reply instanceof Error) throw reply;
    return {
      ok: reply.status >= 200 && reply.status < 300,
      status: reply.status,
      headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? reply.type : null) },
      json: async () => (typeof reply.body === 'string' ? JSON.parse(reply.body) : reply.body),
    } as unknown as Response;
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderAt(path = '/status') {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App services={createMockServicesV2({ delayMs: 0, fail: () => null })} router={router} />);
  return router;
}

const row = (name: string) => screen.getByRole('listitem', { name });
const settled = () => screen.findByText(/^Last check at /);

beforeEach(() => forgetChecksForTests());
afterEach(() => {
  delete (navigator as { serviceWorker?: unknown }).serviceWorker;
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('System status', () => {
  it('is linked from Home under More', async () => {
    serverReplies(json(ALL_ON));
    renderAt('/');
    const more = await screen.findByRole('region', { name: 'More' });
    expect(within(more).getByRole('link', { name: /Is everything working\?/ })).toHaveAttribute('href', '/status');
  });

  it('with everything on: one health request, every part working, and nothing secret on the screen', async () => {
    Object.defineProperty(navigator, 'serviceWorker', { value: { controller: {} }, configurable: true });
    const fetchMock = serverReplies(json(ALL_ON));
    renderAt();
    expect(await screen.findByRole('heading', { level: 1, name: 'System status' })).toBeInTheDocument();
    expect(document.title).toBe('System status · CareVault');
    await settled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ cache: 'no-store' });
    expect(screen.getByText(/Nothing personal is sent/)).toBeInTheDocument();

    expect(row('Records')).toHaveTextContent('Working');
    expect(row('Records')).toHaveTextContent(/2 profiles are kept in this browser/);
    expect(row('Reading on the device')).toHaveTextContent('Working');
    expect(row('Emergency card without a connection')).toHaveTextContent('Ready offline');
    expect(row('Model on this device')).toHaveTextContent('Not in this browser');
    expect(row('CareVault server')).toHaveTextContent(/Working.*It answered in \d+ ms\./);
    expect(row('Share links')).toHaveTextContent(/Working.*Links that open only once/);
    expect(row('Ask about the records: private model')).toHaveTextContent(/On.*Qwen, an open model run privately on Modal/);
    expect(row('Ask about the records: backup model')).toHaveTextContent(/Ready.*If the primary model times out or fails, the backup answers\./);
    expect(row('Ask, general questions: Gemini')).toHaveTextContent(/On.*Only the question is sent/);
    expect(row('Cloud reading')).toHaveTextContent('Off by default');
    for (const name of ['CareVault server', 'Share links', 'Ask about the records: private model', 'Ask about the records: backup model', 'Ask, general questions: Gemini']) {
      expect(row(name)).not.toHaveTextContent('What CareVault does instead');
    }

    const text = document.body.textContent ?? '';
    expect(text).not.toMatch(/https?:\/\/|modal\.run|sk-|Bearer|secret|apiKey|token/i);
  });

  it('a sleeping server shows as waking up with what still works, and Check again finds it awake and slow', async () => {
    const fetchMock = serverReplies(asleep, json(ALL_ON));
    vi.spyOn(clock, 'elapsed').mockReturnValueOnce(0).mockReturnValueOnce(800).mockReturnValueOnce(1000).mockReturnValueOnce(13_400);
    renderAt();
    await settled();
    expect(row('CareVault server')).toHaveTextContent('Waking up');
    expect(row('CareVault server')).toHaveTextContent(/Free hosting puts the server to sleep/);
    expect(row('CareVault server')).toHaveTextContent(INSTEAD.server);
    expect(row('Share links')).toHaveTextContent('Needs the server');
    expect(row('Share links')).toHaveTextContent('Sharing needs the server; the printed passport still works');
    expect(row('Ask about the records: private model')).toHaveTextContent(INSTEAD.records);
    expect(row('Ask, general questions: Gemini')).toHaveTextContent(INSTEAD.general);
    expect(row('Records')).toHaveTextContent('Working');
    expect(screen.getByText(/^Last check at /)).toHaveTextContent(/waking up, in 800 ms/);

    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(await screen.findByText(/It answered in 12\.4 s\. It was asleep/)).toBeInTheDocument();
    expect(row('CareVault server')).toHaveTextContent('Working');
    expect(row('Share links')).toHaveTextContent('Working');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const history = within(screen.getByRole('list', { name: 'Recent checks in this tab' })).getAllByRole('listitem');
    expect(history.map((li) => li.textContent?.replace(/^.*?: /, ''))).toEqual(['Working, 12.4 s', 'Waking up, 800 ms']);
  });

  it('with the primary model only, says there is no backup and what happens instead', async () => {
    serverReplies(json({ ...ALL_ON, assistantBackup: false }));
    renderAt();
    await settled();
    expect(row('Ask about the records: private model')).toHaveTextContent('On');
    const backup = row('Ask about the records: backup model');
    expect(backup).toHaveTextContent('Not set up');
    expect(backup).toHaveTextContent(`What CareVault does instead: ${INSTEAD.backup}`);
  });

  it('with Gemini off, general questions use the bundled library', async () => {
    serverReplies(json({ ...ALL_ON, general: false }));
    renderAt();
    await settled();
    const general = row('Ask, general questions: Gemini');
    expect(general).toHaveTextContent('Off');
    expect(general).toHaveTextContent('General questions use the library bundled with the app, on this device.');
    expect(row('Ask about the records: backup model')).toHaveTextContent('Ready');
  });

  it('with no private model, record questions are answered on this device', async () => {
    serverReplies(json({ ...ALL_ON, assistant: false, assistantModel: null, assistantBackup: false, cloudReading: false }));
    renderAt();
    await settled();
    expect(row('Ask about the records: private model')).toHaveTextContent(/Off.*Record questions are answered on this device/);
    expect(row('Cloud reading')).toHaveTextContent(/Off.*Photos and PDFs are read on this device\./);
  });

  it('a share store that cannot delete links is a failure, with what to do', async () => {
    serverReplies(json({ ...ALL_ON, shareRevoke: false }));
    renderAt();
    await settled();
    expect(row('Share links')).toHaveTextContent(/Failing.*cannot delete links.*server\/schema\.sql/);
  });

  it('offline: the server cannot be asked, and each part says what still works', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    serverReplies(new TypeError('Failed to fetch'));
    renderAt();
    await settled();
    expect(row('CareVault server')).toHaveTextContent(/No connection.*This device is offline/);
    expect(row('CareVault server')).toHaveTextContent(INSTEAD.server);
    expect(row('Share links')).toHaveTextContent(INSTEAD.share);
    expect(row('Ask about the records: private model')).toHaveTextContent(INSTEAD.records);
    expect(row('Ask about the records: backup model')).toHaveTextContent(INSTEAD.backup);
    expect(row('Ask, general questions: Gemini')).toHaveTextContent(INSTEAD.general);
    expect(row('Cloud reading')).toHaveTextContent(INSTEAD.cloud);
    expect(row('Records')).toHaveTextContent('Working');
    expect(row('Emergency card without a connection')).toHaveTextContent(INSTEAD.emergency);
  });

  it('online but unreachable says so, and Check again asks again', async () => {
    const fetchMock = serverReplies(new TypeError('Failed to fetch'));
    renderAt();
    await settled();
    expect(row('CareVault server')).toHaveTextContent(/Not reachable.*The server did not answer/);
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
    await screen.findAllByText(/: Not reachable, /);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(within(screen.getByRole('list', { name: 'Recent checks in this tab' })).getAllByRole('listitem')).toHaveLength(2);
  });
});

describe('status parts', () => {
  it('reads only the known yes-or-no fields from the health reply', () => {
    expect(readFeatures(ALL_ON)).toEqual({
      shareStore: true, shareOpenOnce: true, shareRevoke: true, cloudReading: true, cloudReader: 'modal', assistant: true, assistantModel: 'qwen',
      assistantBackup: true, general: true, aiSignInNeeded: false, push: true,
    });
    // A server from before this check is not reported as failing.
    expect(readFeatures({ ...ALL_ON, shareRevoke: undefined })?.shareRevoke).toBe(true);
    expect(readFeatures({ ...ALL_ON, cloudReader: 'https://x.modal.run' })?.cloudReader).toBeNull();
    expect(readFeatures({ ...ALL_ON, cloudReading: false })?.cloudReader).toBeNull();
    expect(readFeatures({ ...ALL_ON, assistantModel: 'https://x.modal.run' })?.assistantModel).toBeNull();
    expect(readFeatures({ ok: false })).toBeNull();
    expect(readFeatures('<html>')).toBeNull();
  });

  it('names the state of the model on this device', () => {
    const name = () => 'Qwen2.5 1.5B';
    const ready = localModelPart({ kind: 'ready', model: 'x' }, true, true, name);
    expect(ready.state).toBe('Ready');
    expect(ready.instead).toBeUndefined();
    expect(localModelPart({ kind: 'off' }, false, false, name)).toMatchObject({ state: 'Off', instead: INSTEAD.localModel });
    expect(localModelPart({ kind: 'off' }, true, false, name).state).toBe('Not downloaded');
    expect(localModelPart({ kind: 'downloading', progress: 0.4, text: '' }, true, false, name).state).toBe('Downloading 40%');
  });
});
