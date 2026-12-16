// @vitest-environment node
// The cloud reader client: what it sends to /api/extract and how it checks the answer.
import { describe, expect, it, vi } from 'vitest';
import { ServiceError } from '../../contract/types';
import { candidateFromCloud, extractInCloud, MAX_IMAGE_BYTES } from './cloud';

describe('cloud client', () => {
  const good = {
    documentType: 'prescription',
    documentDate: '2026-10-28',
    prescriberName: ' Dr. Kavita Rao ',
    rawText: 'raw',
    lines: [
      { productName: 'Amlodipine 10 mg', ingredients: [{ name: 'Amlodipine Besylate', strength: 10, unit: 'mg' }], form: 'tablet', dosesPerDay: 1, instruction: ' 1 tablet, morning ', warnings: [] },
    ],
  };
  const ok = (body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }));
  const image = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3])], { type: 'image/jpeg' });

  it('posts the image as base64 and returns a validated candidate', async () => {
    const fetcher = ok(good);
    const candidate = await extractInCloud(image, fetcher as unknown as typeof fetch);
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/extract');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ imageBase64: '/9j/AQID', mimeType: 'image/jpeg' });
    // With a page, the page is sent too.
    await extractInCloud(image, fetcher as unknown as typeof fetch, 2);
    expect(JSON.parse((fetcher.mock.calls[1] as unknown as [string, RequestInit])[1].body as string)).toEqual({ imageBase64: '/9j/AQID', mimeType: 'image/jpeg', page: 2 });
    expect(candidate).toEqual({
      documentType: 'prescription',
      documentDate: '2026-10-28',
      prescriberName: 'Dr. Kavita Rao',
      lines: [{ productName: 'Amlodipine 10 mg', ingredients: [{ name: 'amlodipine', strength: 10, unit: 'mg' }], form: 'tablet', dosesPerDay: 1, instruction: '1 tablet, morning', warnings: [] }],
      engine: 'cloud',
      rawText: 'raw',
      needsCloud: false,
    });
  });

  it('drops what fails validation and reports it as a warning', () => {
    const candidate = candidateFromCloud({
      documentType: 'recipe',
      documentDate: 'yesterday',
      prescriberName: 7,
      lines: [
        { productName: 'Dolo 650', ingredients: [{ name: 'paracetamol', strength: 'lots', unit: 'mg' }, { name: 'caffeine', strength: 50, unit: 'mg' }], form: 'pill', dosesPerDay: -1, warnings: ['seen', 3] },
        { productName: '   ' },
        'not a line',
        { productName: 'Crocin', dosesPerDay: null, form: null },
      ],
    });
    expect(candidate).toMatchObject({ documentType: 'other', documentDate: null, prescriberName: null, rawText: '', engine: 'cloud' });
    expect(candidate.lines).toHaveLength(2);
    expect(candidate.lines[0]).toMatchObject({ ingredients: [{ name: 'caffeine', strength: 50, unit: 'mg' }], form: 'other', dosesPerDay: null, instruction: '' });
    expect(candidate.lines[0].warnings).toEqual(['seen', expect.stringContaining('could not be used')]);
    expect(candidate.lines[1]).toEqual({ productName: 'Crocin', ingredients: [], form: 'other', dosesPerDay: null, instruction: '', warnings: [] });
    const onlyDroppedLines = candidateFromCloud({ lines: [{ productName: 'Dolo 650' }, null] });
    expect(onlyDroppedLines.lines[0].warnings).toEqual([expect.stringContaining('could not be used')]);
    expect(candidateFromCloud({}).lines).toEqual([]);
    expect(candidateFromCloud({ documentDate: '2026-13-45' }).documentDate).toBeNull();
    expect(() => candidateFromCloud('nope')).toThrow(ServiceError);
    expect(() => candidateFromCloud({ lines: 'none' })).toThrow(ServiceError);
  });

  it('maps failures to ServiceError codes', async () => {
    const code = async (fetcher: unknown, blob = image) => {
      try {
        await extractInCloud(blob, fetcher as typeof fetch);
      } catch (error) {
        return (error as ServiceError).code;
      }
      return 'resolved';
    };
    expect(await code(async () => { throw new TypeError('offline'); })).toBe('network');
    expect(await code(async () => Response.json({ error: 'busy' }, { status: 429 }))).toBe('network');
    // A server without cloud reading set up, and no status code in any message. The server always answers with JSON.
    expect(await code(async () => Response.json({ error: 'x' }, { status: 503 }))).toBe('not_configured');
    const message = async (status: number) => extractInCloud(image, (async () => Response.json({ error: 'x' }, { status })) as unknown as typeof fetch).catch((e: ServiceError) => e.message);
    expect(await message(503)).toBe('Cloud reading is not set up on this server yet.');
    expect(await message(401)).toContain('needs an access code');
    expect(await message(429)).toContain('too many requests just now');
    expect(await message(500)).toBe('The cloud reader ran into a problem on the server. Please try again in a minute.');
    // The dev proxy's own 502 (no JSON): the API server is not running.
    const proxied = await extractInCloud(image, (async () => new Response('', { status: 502 })) as unknown as typeof fetch).catch((e: ServiceError) => e.message);
    expect(proxied).toMatch(/API server is not running.*npm run dev:server/);
    expect(await code(async () => new Response('<html>', { status: 200 }))).toBe('unknown');
    const fetcher = vi.fn();
    expect(await code(fetcher, new Blob([new Uint8Array(MAX_IMAGE_BYTES + 1)]))).toBe('unsupported_file');
    expect(fetcher).not.toHaveBeenCalled();
    const untyped = ok(good);
    await extractInCloud(new Blob(['x']), untyped as unknown as typeof fetch);
    expect(((untyped.mock.calls[0] as unknown as [string, RequestInit])[1].headers as Record<string, string>)['x-access-code']).toBeUndefined();
    const withCode = ok(good);
    await extractInCloud(new Blob(['x']), withCode as unknown as typeof fetch, undefined, 'a-long-test-code');
    expect((withCode.mock.calls[0] as unknown as [string, RequestInit])[1].headers).toMatchObject({ 'x-access-code': 'a-long-test-code' });
    expect(JSON.parse((untyped.mock.calls[0] as unknown as [string, RequestInit])[1].body as string).mimeType).toBe('image/jpeg');
  });
});
