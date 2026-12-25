// What this site's own server says it can do, from GET /api/health. Only the yes-or-no answers and
// the model's family name are read from the reply; anything else in it is dropped, so nothing
// secret can reach the screen. Pages that describe the server (How CareVault works, the tour) show
// what it says, never what a deployment is expected to have.
import { useEffect, useState } from 'react';

export interface ServerFeatures {
  /** Share links can be stored. */
  shareStore: boolean;
  /** Links that open only once. */
  shareOpenOnce: boolean;
  /** The server may delete links it stores. A server from before this check is taken to. */
  shareRevoke: boolean;
  /** A photo can be read by a cloud model, when the family turns it on. */
  cloudReading: boolean;
  /** Which cloud reader: Gemini, or the open handwriting reader on Modal. Null when it is off. */
  cloudReader: 'gemini' | 'modal' | null;
  /** Record questions can go to the private model. */
  assistant: boolean;
  assistantModel: 'qwen' | 'gemini' | null;
  /** A second copy of the private model answers when the first fails or times out. */
  assistantBackup: boolean;
  /** General questions, with no records, go to Gemini. */
  general: boolean;
  /** The site asks for its AI access code, and this browser has not given it yet. */
  aiSignInNeeded: boolean;
  /** Dose reminders can come by push, while the app is closed. */
  push: boolean;
}

const bool = (v: unknown) => v === true;

/** Reads only the known yes-or-no fields; null when the reply is not the server's. */
export function readFeatures(body: unknown): ServerFeatures | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  if (b.ok !== true) return null;
  return {
    shareStore: bool(b.shareStore),
    shareOpenOnce: bool(b.shareOpenOnce),
    shareRevoke: b.shareRevoke !== false,
    cloudReading: bool(b.cloudReading),
    cloudReader: bool(b.cloudReading) && (b.cloudReader === 'gemini' || b.cloudReader === 'modal') ? b.cloudReader : null,
    assistant: bool(b.assistant),
    assistantModel: b.assistantModel === 'qwen' || b.assistantModel === 'gemini' ? b.assistantModel : null,
    assistantBackup: bool(b.assistantBackup),
    general: bool(b.general),
    aiSignInNeeded: bool(b.aiSignIn) && !bool(b.aiSignedIn),
    push: bool(b.push),
  };
}

/** checking: no answer yet. up: the server said what it can do. down: no usable answer (asleep, offline, an old server). */
export type ServerState = { kind: 'checking' } | { kind: 'up'; features: ServerFeatures } | { kind: 'down' };

/** Asks once; never rejects. */
export async function fetchServerFeatures(): Promise<ServerState> {
  try {
    const response = await fetch('/api/health', { cache: 'no-store', headers: { accept: 'application/json' } });
    const json = response.ok && (response.headers.get('content-type') ?? '').includes('application/json');
    const features = json ? readFeatures(await response.json().catch(() => null)) : null;
    return features ? { kind: 'up', features } : { kind: 'down' };
  } catch {
    return { kind: 'down' };
  }
}

/** The server's answer, asked once when the page opens. */
export function useServerFeatures(): ServerState {
  const [state, setState] = useState<ServerState>({ kind: 'checking' });
  useEffect(() => {
    let live = true;
    void fetchServerFeatures().then((s) => { if (live) setState(s); });
    return () => { live = false; };
  }, []);
  return state;
}
