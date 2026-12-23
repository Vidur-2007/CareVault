// The privacy activity log: a list, kept on this device only, of each time something left it.
// An entry holds the kind, the time, whose records, and counts. It never holds a medical value,
// a question, record text, a file name, a link key, a token or a code. activityEntry() builds an
// entry from these fields alone, so nothing else can slip in.
import type { ID, ISODateTime } from './types';

export const ACTIVITY_KINDS = ['ask', 'cloud_read', 'share_created', 'share_opened', 'gmail_import'] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export interface ActivityEntry {
  id: ID;
  at: ISODateTime;
  kind: ActivityKind;
  /** Whose records; null when not known. */
  profileId: ID | null;
  /** ask: records sent; cloud_read: pages sent; share_created: reports in the link; gmail_import: attachments brought in. */
  count: number;
  /** ask: the model that answered. */
  model?: 'gemini' | 'qwen' | null;
  /** share entries: when the link expires and whether it opens once. */
  expiresAt?: ISODateTime;
  once?: boolean;
  /** False when the request failed. What was sent may still have reached the server. */
  ok: boolean;
}

export const ACTIVITY_KEY = 'activityLog';
export const MAX_ACTIVITY = 500;

export type ActivityInput = Omit<ActivityEntry, 'id' | 'at'>;

/** Only the known fields, with counts as whole numbers: nothing else is ever stored. */
export function activityEntry(input: ActivityInput, id: ID, at: ISODateTime): ActivityEntry {
  const entry: ActivityEntry = {
    id, at,
    kind: input.kind,
    profileId: typeof input.profileId === 'string' ? input.profileId : null,
    count: Number.isFinite(input.count) ? Math.max(0, Math.round(input.count)) : 0,
    ok: input.ok === true,
  };
  if (input.kind === 'ask') entry.model = input.model === 'gemini' || input.model === 'qwen' ? input.model : null;
  if (input.kind === 'share_created' || input.kind === 'share_opened') {
    if (typeof input.expiresAt === 'string' && !Number.isNaN(Date.parse(input.expiresAt))) entry.expiresAt = new Date(input.expiresAt).toISOString();
    entry.once = input.once === true;
  }
  return entry;
}

/** The stored log, newest first, at most MAX_ACTIVITY entries. Anything malformed is dropped. */
export function readActivity(stored: unknown): ActivityEntry[] {
  if (!Array.isArray(stored)) return [];
  return stored
    .filter((e): e is ActivityEntry => !!e && typeof e === 'object' && ACTIVITY_KINDS.includes((e as ActivityEntry).kind)
      && typeof (e as ActivityEntry).id === 'string' && typeof (e as ActivityEntry).at === 'string')
    .map((e) => activityEntry(e, e.id, e.at))
    // Newest first; entries of the same moment keep their order (the newest is added first).
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, MAX_ACTIVITY);
}

export const addActivity = (log: unknown, entry: ActivityEntry) => readActivity([entry, ...readActivity(log)]);

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const MODEL_NAMES = { qwen: 'Qwen, the open model on Modal', gemini: 'Gemini' } as const;

/** "Ask: 4 records sent to the assistant (Qwen…). Names and contact details were taken out first." */
export function activityText(e: ActivityEntry, formatTime: (iso: string) => string): { title: string; detail: string } {
  const failed = e.ok ? '' : ' It did not complete; what was sent may still have reached the server.';
  switch (e.kind) {
    case 'ask':
      // A general health question: the masked question alone, no record.
      if (e.count === 0 && e.model === 'gemini') {
        return { title: 'Ask', detail: `A general health question sent to Gemini, with no records, and names and numbers taken out first.${failed}` };
      }
      return {
        title: 'Ask',
        detail: `${plural(e.count, 'record')} sent to the assistant${e.model ? ` (${MODEL_NAMES[e.model]})` : ''}, with names, contact details and record numbers taken out first.${failed}`,
      };
    case 'cloud_read':
      return { title: 'Cloud reading', detail: `${plural(e.count, 'page image')} sent to the server to read a record that could not be read on the device.${failed}` };
    case 'share_created':
      return {
        title: 'Share link made',
        detail: `The passport${e.count ? ` and ${plural(e.count, 'report')}` : ''}, encrypted on this device, uploaded to the server${e.expiresAt ? ` until ${formatTime(e.expiresAt)}` : ''}${e.once ? ', to open once only' : ''}.${failed}`,
      };
    case 'share_opened':
      return { title: 'Share link opened', detail: `Someone with the link opened it${e.once ? '. It opened once only and no longer opens' : ''}.` };
    case 'gmail_import':
      return { title: 'Gmail import', detail: `${plural(e.count, 'PDF attachment')} copied from Gmail to this device. Gmail was searched with this session's Google sign-in.${failed}` };
  }
}
