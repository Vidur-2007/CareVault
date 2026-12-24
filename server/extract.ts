// POST /api/extract: one image in, structured fields out, read by the Gemini API or by the open
// handwriting reader on Modal (readHandwriting.ts, CLOUD_READING=modal).
// Nothing is stored and request bodies are never logged.
import { requireAiAccess, type AiAccess } from './aiAccess.ts';
import { ReaderError, type ReaderProblem } from './readHandwriting.ts';
import { aiLimitReply, type AiBudget } from './usage.ts';
import { GoogleGenAI } from '@google/genai';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';

export const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
/** The reader gets this long for one page; then the caller is told, and can type the values. */
export const EXTRACT_TIMEOUT_MS = 45_000;
/** A shorter access code is refused at start: it could be guessed. */
export const MIN_ACCESS_CODE = 12;

export const SYSTEM_INSTRUCTION = [
  'You transcribe medicine packs, prescriptions and medical reports into structured fields.',
  'Transcribe only what is printed or written in the image.',
  'Use null for anything you cannot read. Use an empty list when there are no medicine lines.',
  'Do not infer, correct, complete or add anything from medical knowledge.',
  'Do not give advice, a diagnosis or an opinion.',
  'ingredients: name, strength and unit exactly as printed, per tablet or capsule.',
  'dosesPerDay: the number of dose units per day only if it is written (1-0-1 is 2). Otherwise null.',
  'timing: when each medicine is taken, only if it is written. slots: the meals it is taken before or after, or bedtime',
  '(1-0-1 after food is after_breakfast and after_dinner). days: only when it is not every day (alternate days, a weekday).',
  'asNeeded: true for SOS, when required or if pain. Use null for timing when nothing is written.',
  'documentDate: the date of the document as YYYY-MM-DD, or null. Never a manufacturing or expiry date.',
  'rawText: all the text you can read, line by line.',
].join(' ');

/** JSON Schema for the answer. Mirrors ExtractionCandidate in src/contract/types.ts. */
export const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    documentType: { type: 'string', enum: ['prescription', 'lab_report', 'test', 'discharge_summary', 'other'] },
    documentDate: { type: ['string', 'null'] },
    prescriberName: { type: ['string', 'null'] },
    rawText: { type: 'string' },
    lines: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          productName: { type: 'string' },
          ingredients: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                strength: { type: 'number' },
                unit: { type: 'string', enum: ['mcg', 'mg', 'g', 'ml', 'IU'] },
              },
              required: ['name', 'strength', 'unit'],
            },
          },
          form: { type: 'string', enum: ['tablet', 'capsule', 'syrup', 'other'] },
          dosesPerDay: { type: ['number', 'null'] },
          instruction: { type: 'string' },
          timing: {
            type: ['object', 'null'],
            properties: {
              slots: {
                type: 'array',
                items: { type: 'string', enum: ['before_breakfast', 'after_breakfast', 'before_lunch', 'after_lunch', 'before_dinner', 'after_dinner', 'bedtime'] },
              },
              days: { type: 'array', items: { type: 'string', enum: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] } },
              asNeeded: { type: 'boolean' },
            },
            required: ['slots', 'days', 'asNeeded'],
          },
          warnings: { type: 'array', items: { type: 'string' } },
        },
        required: ['productName', 'ingredients', 'form', 'dosesPerDay', 'instruction', 'warnings'],
      },
    },
  },
  required: ['documentType', 'documentDate', 'prescriberName', 'rawText', 'lines'],
} as const;

/** Reads one image and returns the model's JSON answer, parsed. `page` is the page of the document it shows, when known. */
export type Extractor = (imageBase64: string, mimeType: string, page?: number) => Promise<unknown>;

/** The user turn sent with the image. The system instruction never changes. */
export function userPrompt(page?: number): string {
  return page === undefined
    ? 'Transcribe this image into the fields.'
    : `Transcribe this image into the fields. It is page ${page} of the document.`;
}

export function createGeminiExtractor(apiKey: string, model: string): Extractor {
  const ai = new GoogleGenAI({ apiKey, httpOptions: { timeout: EXTRACT_TIMEOUT_MS } });
  return async (imageBase64, mimeType, page) => {
    const response = await ai.models.generateContent({
      model,
      contents: [
        {
          role: 'user',
          parts: [{ inlineData: { mimeType, data: imageBase64 } }, { text: userPrompt(page) }],
        },
      ],
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseJsonSchema: RESPONSE_SCHEMA,
        temperature: 0,
      },
    });
    return JSON.parse(response.text ?? '');
  };
}

export function geminiExtractorFromEnv(env: NodeJS.ProcessEnv): Extractor | null {
  if (!env.GEMINI_API_KEY || !env.GEMINI_MODEL) return null;
  return createGeminiExtractor(env.GEMINI_API_KEY, env.GEMINI_MODEL);
}

const requestBody = z.object({
  imageBase64: z.string().min(1).regex(/^[A-Za-z0-9+/]+={0,2}$/),
  mimeType: z.string().regex(/^image\/(jpeg|png|webp|heic|heif)$/),
  /** Which page of the document the image is, 1-based. Optional. */
  page: z.number().int().min(1).max(500).optional(),
});

const answer = z.object({
  /** 'handwriting': lines read field by field, each with its own "unsure" mark (readHandwriting.ts). */
  reader: z.literal('handwriting').optional(),
  documentType: z.unknown(),
  documentDate: z.unknown(),
  prescriberName: z.unknown(),
  rawText: z.unknown(),
  lines: z.array(z.unknown()),
});

/** What the person is told for each problem with the reader; `reason` lets the device offer what comes next. */
export const PROBLEM_REPLY: Record<ReaderProblem, { status: 502 | 503; error: string }> = {
  asleep: { status: 503, error: 'The handwriting reader is asleep or still waking up. That can take two or three minutes. Try again shortly, or use what this device read.' },
  budget: { status: 503, error: 'The handwriting reader has used up its free allowance for now. Use what this device read, or type the values beside the photo.' },
  offline: { status: 503, error: 'The handwriting reader is offline. Use what this device read, or type the values beside the photo.' },
  refused: { status: 503, error: 'The handwriting reader is not set up correctly on this server. Use what this device read, or type the values beside the photo.' },
  malformed: { status: 502, error: 'The reader’s answer was not in the expected form, so none of it was used. Try again, or type the values beside the photo.' },
};

export interface ExtractRouteOptions extends AiAccess {
  extractor: Extractor | null;
  /** Wakes a scaled-to-zero reader (POST /api/extract/warm); absent for a reader that never sleeps. */
  warm?: (() => void) | null;
  /** Null when this caller may read one more page, otherwise the seconds to wait. */
  budget?: AiBudget;
  /** Whether this caller may wake the reader once more (warming starts a GPU). Absent: always. */
  warmBudget?: (c: Context) => Promise<boolean>;
  timeoutMs?: number;
}

class TimedOut extends Error {}

async function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new TimedOut()), ms); })]);
  } finally {
    clearTimeout(timer);
  }
}

export function extractRoutes({ extractor, warm = null, accessCode, localAi, signIn, open, now, budget = async () => null, warmBudget = async () => true, timeoutMs = EXTRACT_TIMEOUT_MS }: ExtractRouteOptions): Hono {
  const app = new Hono();
  app.use('*', requireAiAccess({ accessCode, localAi, signIn, open, now }, Boolean(extractor)));

  // Sent when the person opens the step that prepares a photo: nothing is sent to the reader but
  // a request for its model list, so it can wake while they crop the page.
  app.post('/warm', async (c) => {
    if (!extractor) return c.json({ error: 'Cloud reading is not set up on this server.' }, 503);
    // Over its limit, a wake-up is skipped quietly: the read itself still wakes the reader.
    if (await warmBudget(c)) warm?.();
    return c.body(null, 204);
  });

  app.post(
    '/',
    // Base64 is a third larger than the image; leave room for the JSON around it.
    bodyLimit({ maxSize: Math.ceil(MAX_IMAGE_BYTES * 1.4), onError: (c) => c.json({ error: 'The image is larger than 6 MB.' }, 413) }),
    async (c) => {
      if (!extractor) return c.json({ error: 'Cloud reading is not set up on this server.' }, 503);
      const parsed = requestBody.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: 'Send one image as base64 with its type.' }, 400);
      const { imageBase64, mimeType, page } = parsed.data;
      if (Math.floor((imageBase64.length * 3) / 4) > MAX_IMAGE_BYTES) return c.json({ error: 'The image is larger than 6 MB.' }, 413);

      const limited = await budget(c);
      if (limited) return aiLimitReply(c, limited);

      let result: unknown;
      try {
        result = await within(page === undefined ? extractor(imageBase64, mimeType) : extractor(imageBase64, mimeType, page), timeoutMs);
      } catch (error) {
        if (error instanceof TimedOut) {
          return warm
            ? c.json({ error: PROBLEM_REPLY.asleep.error, reason: 'asleep' }, 504)
            : c.json({ error: 'The cloud reader took too long.' }, 504);
        }
        if (error instanceof ReaderError) {
          const reply = PROBLEM_REPLY[error.problem];
          return c.json({ error: reply.error, reason: error.problem }, reply.status);
        }
        // The cause may quote the request, so it is not logged or returned.
        return c.json({ error: 'The cloud reader could not read this image.' }, 502);
      }
      const checked = answer.safeParse(result);
      if (!checked.success) return c.json({ error: 'The cloud reader returned something unreadable.' }, 502);
      return c.json({ ...checked.data, engine: 'cloud', needsCloud: false });
    },
  );

  return app;
}
