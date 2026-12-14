import { describe, expect, it } from 'vitest';
import { ServiceError } from '../../contract/types';
import { friendlyMessage, NO_CONNECTION, toServiceError } from './toServiceError';

describe('friendly error text (UI spec section 8)', () => {
  it('maps the v2 codes to fixed wording', () => {
    expect(friendlyMessage('not_configured', 'VITE_GOOGLE_CLIENT_ID is missing')).toBe('This feature is not set up on this copy of CareVault yet.');
    expect(friendlyMessage('stale', 'revision 4 != 5')).toBe('The medicine list changed since this was prepared. It has been refreshed.');
    expect(friendlyMessage('verification_required', 'line 3 unverified')).toBe('Check this line against the original first.');
    expect(friendlyMessage('locked_pdf', 'PasswordException')).toBe('This PDF is password-protected. It is saved; fill in the details by hand.');
  });

  it('keeps the service message for other codes, without status codes or setting names', () => {
    expect(friendlyMessage('unknown', 'The link could not be created (503). Please try again.')).toBe('The link could not be created. Please try again.');
    expect(friendlyMessage('unknown', 'Gmail import is not set up: VITE_GOOGLE_CLIENT_ID is missing.')).toBe('This feature is not set up on this copy of CareVault yet.');
    expect(friendlyMessage('expired', 'This link has expired.')).toBe('This link has expired.');
  });

  it('a network error says what went wrong, not one fixed sentence', () => {
    const down = 'The API server is not running. Start it in a terminal with: npm run dev:server, then try again.';
    const busy = 'The Ask assistant has had too many requests just now. Wait a minute and try again.';
    const failed = 'The sharing service ran into a problem on the server. Please try again in a minute.';
    expect(friendlyMessage('network', down)).toBe(down);
    expect(friendlyMessage('network', busy)).toBe(busy);
    expect(friendlyMessage('network', failed)).toBe(failed);
    expect(friendlyMessage('network', 'The passport could not be loaded (503).')).toBe('The passport could not be loaded.');
  });

  it('a request the browser could not make at all says the server is not reachable', () => {
    // Tests run as development: the message says how to start the API server.
    expect(NO_CONNECTION).toMatch(/npm run dev:server/);
    expect(friendlyMessage('network', '')).toBe(NO_CONNECTION);
    const e = toServiceError(new TypeError('Failed to fetch'));
    expect([e.code, e.message]).toEqual(['network', NO_CONNECTION]);
  });

  it('keeps the code and wraps non-service errors', () => {
    const e = toServiceError(new ServiceError('expired', 'This link has expired (410).'));
    expect(e).toBeInstanceOf(ServiceError);
    expect(e.code).toBe('expired');
    expect(e.message).toBe('This link has expired.');
    const same = new ServiceError('revoked', 'This link was turned off.');
    expect(toServiceError(same)).toBe(same);
    expect(toServiceError(new Error('Something odd')).code).toBe('unknown');
  });
});
