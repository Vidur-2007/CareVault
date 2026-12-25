// What went wrong when a call to CareVault's own API server (/api/...) fails, in words the
// caregiver can act on. Three cases are kept apart:
// - the API server is not running or cannot be reached: the request itself failed, or something in
//   between (the Vite proxy in development, a gateway when deployed) answered instead of the
//   server. The server always answers with JSON, so a 5xx without a JSON body did not come from it;
// - the service failed on the server (a JSON 5xx: the model did not answer, the store failed);
// - too many requests just now (429).
import { ServiceError } from '../../contract/types';

/** Who is speaking in the message: 'The Ask assistant', 'Sharing', 'The cloud reader'. */
export type ApiService = 'assistant' | 'sharing' | 'reader';

const NAME: Record<ApiService, string> = {
  assistant: 'The Ask assistant',
  sharing: 'The sharing service',
  reader: 'The cloud reader',
};

const DEV = typeof import.meta !== 'undefined' && import.meta.env?.DEV === true;

const noAnswer = new WeakSet<Error>();

/** The API server could not be reached. In development the fix is to start it. */
export function unreachable(dev: boolean = DEV): ServiceError {
  const error = new ServiceError('network', dev
    ? 'The API server is not running. Start it in a terminal with: npm run dev:server, then try again.'
    : 'CareVault could not reach its server. Check the internet connection and try again.');
  noAnswer.add(error);
  return error;
}

/** Whether this error means nothing answered (and not that the server answered with an error). */
export const isUnreachable = (error: unknown) => error instanceof Error && noAnswer.has(error);

export const tooMany = (service: ApiService) =>
  new ServiceError('network', `${NAME[service]} has had too many requests just now. Wait a minute and try again.`);

export const failedOnServer = (service: ApiService) =>
  new ServiceError('network', `${NAME[service]} ran into a problem on the server. Please try again in a minute.`);

/**
 * fetch, with the server not being reachable reported as such: the request failed, or a 5xx came
 * back that the server did not write (no JSON body).
 */
export async function callApi(fetcher: typeof fetch, path: string, init?: RequestInit, dev: boolean = DEV): Promise<Response> {
  let response: Response;
  try {
    response = await fetcher(path, init);
  } catch {
    throw unreachable(dev);
  }
  if (response.status >= 500 && !fromServer(response)) throw unreachable(dev);
  return response;
}

/** Whether the answer came from the API server itself (it always answers with JSON). */
export const fromServer = (response: Response) => (response.headers.get('content-type') ?? '').includes('application/json');

/**
 * The error for a response that is not ok and that the caller did not handle itself (each caller
 * handles 401, 404, 410, 413 and 503 "not set up" its own way first). Responses that did not
 * come from the server never get here: callApi has already reported them.
 */
export function errorFor(response: Response, service: ApiService): ServiceError {
  if (response.status === 429) return tooMany(service);
  return failedOnServer(service);
}
