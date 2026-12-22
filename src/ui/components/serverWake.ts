// The words and the check behind ServerWaking.

export const SERVER_WAKING = 'The server is starting up. Please wait a minute or two; CareVault will be ready shortly.';

/** Asks the site's own server whether it is up. */
export async function serverAnswers(): Promise<void> {
  const response = await fetch('/api/health', { cache: 'no-store', headers: { accept: 'application/json' } });
  if (!response.ok || !(response.headers.get('content-type') ?? '').includes('application/json')) throw new Error('not up yet');
}
