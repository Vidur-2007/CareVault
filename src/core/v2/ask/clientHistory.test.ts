// The Ask client with follow-ups: earlier turns go in the body only when there are some, so a
// question with none is the same request as before.
import { describe, expect, it, vi } from 'vitest';
import { askGeneralInServer, askInServer } from './client';

function fakeFetch(reply: unknown) {
  const bodies: Record<string, unknown>[] = [];
  const fetcher = vi.fn(async (_url: unknown, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
    return new Response(JSON.stringify(reply), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
  return { fetcher, bodies };
}

const turn = { question: 'How does Patient A take Amlodipine?', answer: 'Amlodipine 10 mg: 1 tablet, morning.' };

describe('earlier turns in the request body', () => {
  it('records: sent when given, left out when there are none', async () => {
    const { fetcher, bodies } = fakeFetch({ answer: 'The records do not say.', usedRecordIds: [] });
    await askInServer('And the evening dose?', [{ id: 'm1', text: 'Amlodipine 10 mg' }], fetcher, undefined, [turn]);
    await askInServer('How is it taken?', [{ id: 'm1', text: 'Amlodipine 10 mg' }], fetcher, undefined, []);
    await askInServer('How is it taken?', [{ id: 'm1', text: 'Amlodipine 10 mg' }], fetcher);
    expect(bodies[0]).toEqual({ question: 'And the evening dose?', records: [{ id: 'm1', text: 'Amlodipine 10 mg' }], history: [turn] });
    expect('history' in bodies[1]).toBe(false);
    expect('history' in bodies[2]).toBe(false);
  });

  it('general: the question and the earlier turns only', async () => {
    const { fetcher, bodies } = fakeFetch({ answer: 'General information.', sources: ['NHS'] });
    await askGeneralInServer('What else does it show?', fetcher, undefined, [{ ...turn, kind: 'general' } as typeof turn]);
    expect(bodies[0]).toEqual({ question: 'What else does it show?', history: [turn] });
  });
});
