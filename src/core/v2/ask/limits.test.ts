import { describe, expect, it } from 'vitest';
import { AI_LIMIT_TEXT } from '../../../contract/types';
import { askGeneralInServer, askInServer } from './client';

const limited = (reason: string) => async () => Response.json({ error: 'server words, never shown', reason }, { status: 429, headers: { 'retry-after': '60' } });

describe('an AI limit on the server', () => {
  it('becomes the app\'s own words, with which limit it was, for record and general questions', async () => {
    await expect(askInServer('q', [{ id: 'd1', text: 'x' }], limited('ai_day') as unknown as typeof fetch)).rejects.toMatchObject({ aiLimit: 'ai_day', message: AI_LIMIT_TEXT.ai_day });
    await expect(askGeneralInServer('q', limited('ai_session') as unknown as typeof fetch)).rejects.toMatchObject({ aiLimit: 'ai_session', message: AI_LIMIT_TEXT.ai_session });
  });

  it('a 429 without a known reason stays "too many requests just now"', async () => {
    const error = await askInServer('q', [{ id: 'd1', text: 'x' }], limited('something else') as unknown as typeof fetch).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'network' });
    expect((error as { aiLimit?: string }).aiLimit).toBeUndefined();
    expect((error as Error).message).not.toContain('server words');
  });
});
