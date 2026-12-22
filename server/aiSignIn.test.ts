// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { AI_SESSION_COOKIE, createAiSignIn } from './aiAccess.ts';
import { createApp, limitsFromEnv } from './index.ts';

const SIGN_IN = 'family-demo-code-2026';
const RECORDS = [{ id: 'm1', text: 'Medicine reported as taken: Dolo 650.' }];

function setup(extra = {}) {
  let time = new Date('2026-12-22T10:00:00.000Z');
  const answerer = vi.fn(async () => ({ answer: 'Dolo 650 is listed.', usedRecordIds: ['m1'] }));
  const app = createApp({
    extractor: null, answerer, askProvider: 'qwen', shareStore: null, staticRoot: null,
    trustedProxies: 1, aiSignInCode: SIGN_IN, now: () => time, rateLimit: 1000, ...extra,
  });
  const browser = { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', 'x-forwarded-proto': 'https' };
  const at = (n: number) => ({ 'x-forwarded-for': `10.0.0.${n}` });
  const signIn = (code: string, headers: Record<string, string> = {}) =>
    app.request('https://carevault.test/api/ai-session', { method: 'POST', headers: { ...browser, ...at(1), ...headers }, body: JSON.stringify({ code }) });
  const ask = (cookie: string | null, headers: Record<string, string> = {}) =>
    app.request('https://carevault.test/api/ask', {
      method: 'POST',
      headers: { ...browser, ...at(1), ...(cookie ? { cookie } : {}), ...headers },
      body: JSON.stringify({ question: 'What is Dolo for?', records: RECORDS }),
    });
  const health = async (cookie: string | null = null) =>
    (await app.request('https://carevault.test/api/health', { headers: cookie ? { cookie } : {} })).json();
  /** The cookie the browser would send back, from a sign-in response. */
  const cookieFrom = (response: Response) => (response.headers.get('set-cookie') ?? '').split(';')[0];
  return { app, answerer, signIn, ask, health, cookieFrom, setTime: (iso: string) => (time = new Date(iso)) };
}

describe('AI sign-in with an access code, for a site with no gateway', () => {
  it('refuses AI until the visitor signs in, then answers', async () => {
    const { signIn, ask, health, cookieFrom, answerer } = setup();
    expect(await health()).toMatchObject({ assistant: true, assistantModel: 'qwen', aiSignIn: true, aiSignedIn: false });

    const refused = await ask(null);
    expect(refused.status).toBe(401);
    expect(await refused.json()).toMatchObject({ reason: 'sign_in' });
    expect(answerer).not.toHaveBeenCalled();

    const response = await signIn(`  ${SIGN_IN} `);
    expect(response.status).toBe(200);
    const setCookie = response.headers.get('set-cookie') ?? '';
    expect(setCookie).toMatch(new RegExp(`^${AI_SESSION_COOKIE}=`));
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/Secure/);
    expect(setCookie).toMatch(/SameSite=Strict/);
    expect(setCookie).toMatch(/Path=\/api/);
    const cookie = cookieFrom(response);
    expect(await health(cookie)).toMatchObject({ aiSignedIn: true });

    const answered = await ask(cookie);
    expect(answered.status).toBe(200);
    expect(answerer).toHaveBeenCalledTimes(1);
  });

  it('a wrong code, a forged or expired cookie, or a request from another site gets no AI', async () => {
    const { signIn, ask, cookieFrom, setTime, answerer } = setup();
    expect((await signIn('not-the-code-at-all')).status).toBe(401);
    expect((await signIn('')).status).toBe(401);

    const cookie = cookieFrom(await signIn(SIGN_IN));
    const [name, value] = cookie.split('=');
    const [expires, signature] = value.split('.');
    // A later expiry with the old signature, and a signature made with another code.
    expect((await ask(`${name}=${Number(expires) + 86_400_000}.${signature}`)).status).toBe(401);
    expect((await ask(`${name}=${createAiSignIn('some-other-code-1').issue(new Date('2026-12-22T10:00:00.000Z'))}`)).status).toBe(401);
    // Another site's page cannot use the visitor's cookie.
    expect((await ask(cookie, { 'sec-fetch-site': 'cross-site' })).status).toBe(401);
    expect((await signIn(SIGN_IN, { 'sec-fetch-site': 'cross-site' })).status).toBe(401);
    expect(answerer).not.toHaveBeenCalled();

    expect((await ask(cookie)).status).toBe(200);
    setTime('2026-12-22T22:00:01.000Z'); // 12 hours later
    expect((await ask(cookie)).status).toBe(401);
  });

  it('allows a few tries per visitor, then makes them wait', async () => {
    const { signIn, setTime } = setup();
    for (let i = 0; i < 5; i += 1) expect((await signIn('wrong-code-number-' + i)).status).toBe(401);
    const blocked = await signIn(SIGN_IN);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).toBe('900');
    expect((await signIn(SIGN_IN, { 'x-forwarded-for': '10.0.0.2' })).status).toBe(200);
    setTime('2026-12-22T10:15:00.000Z');
    expect((await signIn(SIGN_IN)).status).toBe(200);
  });

  it('signing out ends the session in the browser, and a gateway secret still works alongside', async () => {
    const { app, ask, answerer } = setup({ accessCode: 'gateway-secret-1234' });
    const out = await app.request('https://carevault.test/api/ai-session', { method: 'DELETE' });
    expect(out.headers.get('set-cookie')).toMatch(new RegExp(`^${AI_SESSION_COOKIE}=;`));
    expect((await ask(null, { 'x-access-code': 'gateway-secret-1234' })).status).toBe(200);
    expect(answerer).toHaveBeenCalledTimes(1);
  });

  it('is off unless the code is long enough, and then the hosted site offers no AI', async () => {
    expect(limitsFromEnv({ AI_ACCESS_CODE: 'short', TRUSTED_PROXIES: '1' })).toMatchObject({ aiSignInCode: null, localAi: false });
    expect(limitsFromEnv({ AI_ACCESS_CODE: ` ${SIGN_IN} `, TRUSTED_PROXIES: '1' })).toMatchObject({ aiSignInCode: SIGN_IN, localAi: false });
    const { health, signIn, ask } = setup({ aiSignInCode: null });
    expect(await health()).toMatchObject({ assistant: false, aiSignIn: false });
    expect((await signIn(SIGN_IN)).status).toBe(404);
    expect((await ask(null)).status).toBe(503);
  });
});
