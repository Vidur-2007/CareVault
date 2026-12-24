// What the app keeps in this browser about a person outside the records: home readings, handover
// notes, the "looked at" marks of Possible conflicts and the last profile chosen (localStorage),
// and the choices held during a review (sessionStorage). Their keys hold profile and record ids,
// and the sample's ids hold names, so when the records are encrypted none of it is stored readable:
//
// - localStorage: every such key and value goes into one sealed entry (SEALED_KEY), sealed with the
//   records key (services.vault.sealText). It is opened into this tab's memory at unlock, and the
//   memory is emptied at lock. A key found stored readable at unlock (from before encryption, or
//   from an older tab) is moved into the sealed entry.
// - sessionStorage: the held choices stay in this tab's memory only, and go at lock or reload.
//
// Without encryption both are stored as they always were, readable.

export const SEALED_KEY = 'cv.sealed';
export const SEALED_PLACE = 'local-store';

/** The localStorage keys about a person (see the files that own them). */
export const PERSONAL_PREFIXES = [
  'carevault.readings.v1.', // features/readings/readings.ts READINGS_PREFIX
  'carevault.handoff.notes.v1.', // features/handoff/notes.ts NOTES_PREFIX
  'cv.conflictsSeen.', // screens/insights/conflicts.ts SEEN_PREFIX
  'cv.profileId', // app/providers/ProfileProvider.tsx
] as const;

/** The sessionStorage keys about a person: the held review choices (screens/review/useHeldChoices.ts HELD_PREFIX). */
export const SESSION_PREFIXES = ['cv.review.'] as const;

export interface Sealer {
  seal(place: string, text: string): Promise<string>;
  open(place: string, stored: string): Promise<string>;
}

type Mode = 'plain' | 'sealed' | 'locked';

let mode: Mode = 'plain';
let sealer: Sealer | null = null;
const local = new Map<string, string>();
const session = new Map<string, string>();
let writing: Promise<void> = Promise.resolve();
const listeners = new Set<() => void>();

export const isPersonal = (key: string) => PERSONAL_PREFIXES.some((p) => key.startsWith(p));

function storage(kind: 'local' | 'session'): Storage | null {
  try {
    return kind === 'local' ? globalThis.localStorage ?? null : globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
}

function rawKeys(s: Storage | null, prefix: string): string[] {
  if (!s) return [];
  return Array.from({ length: s.length }, (_, i) => s.key(i)).filter((k): k is string => !!k?.startsWith(prefix));
}

const emit = () => { for (const l of [...listeners]) l(); };

/** Writes the sealed entry from memory, one write after another. */
function persist() {
  const text = JSON.stringify(Object.fromEntries(local));
  const by = sealer;
  writing = writing.then(async () => {
    if (!by) return;
    try {
      const stored = await by.seal(SEALED_PLACE, text);
      if (mode === 'sealed' && sealer === by) storage('local')?.setItem(SEALED_KEY, stored);
    } catch {
      // Locked meanwhile, or the browser refused: kept in this tab's memory for now.
    }
  });
}

// ---------- the storage the app's code uses ----------

export function getItem(key: string): string | null {
  if (mode !== 'plain' && isPersonal(key)) return local.get(key) ?? null;
  try {
    return storage('local')?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/** Throws when the browser refuses, as localStorage.setItem does. */
export function setItem(key: string, value: string): void {
  if (mode !== 'plain' && isPersonal(key)) {
    if (mode === 'locked') throw new Error('locked');
    local.set(key, value);
    persist();
    return;
  }
  const s = storage('local');
  if (!s) throw new Error('storage unavailable');
  s.setItem(key, value);
}

/** Removed from memory and from the sealed entry, and any readable copy too. */
export function removeItem(key: string): void {
  if (mode !== 'plain' && isPersonal(key) && local.delete(key)) persist();
  try {
    storage('local')?.removeItem(key);
  } catch {
    // Not available: nothing was kept there.
  }
}

/** The keys starting with `prefix`, wherever they are kept. */
export function keysWith(prefix: string): string[] {
  const raw = rawKeys(storage('local'), prefix);
  if (mode === 'plain' || !isPersonal(prefix)) return raw;
  return [...new Set([...raw, ...[...local.keys()].filter((k) => k.startsWith(prefix))])];
}

export function sessionGet(key: string): string | null {
  if (mode !== 'plain') return session.get(key) ?? null;
  try {
    return storage('session')?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function sessionSet(key: string, value: string): void {
  if (mode !== 'plain') {
    session.set(key, value);
    return;
  }
  storage('session')?.setItem(key, value);
}

export function sessionRemove(key: string): void {
  session.delete(key);
  try {
    storage('session')?.removeItem(key);
  } catch {
    // Not available: nothing was kept there.
  }
}

export function sessionKeysWith(prefix: string): string[] {
  if (mode !== 'plain') return [...session.keys()].filter((k) => k.startsWith(prefix));
  return rawKeys(storage('session'), prefix);
}

// ---------- unlocking, locking, turning encryption on and off (AppLockProvider) ----------

/** Encrypted and unlocked: opens the sealed entry into memory, and seals what was readable. */
export async function openSealed(by: Sealer, sessionPrefixes: readonly string[] = SESSION_PREFIXES): Promise<void> {
  sealer = by;
  local.clear();
  const s = storage('local');
  const stored = s?.getItem(SEALED_KEY) ?? null;
  if (stored) {
    try {
      const value: unknown = JSON.parse(await by.open(SEALED_PLACE, stored));
      if (value && typeof value === 'object') {
        for (const [k, v] of Object.entries(value as Record<string, unknown>)) if (isPersonal(k) && typeof v === 'string') local.set(k, v);
      }
    } catch {
      // Not readable with this key (from another device's restore): what is readable below is kept.
    }
  }
  // Readable keys (from before encryption, or written by an older tab) move into the sealed entry.
  const loose = PERSONAL_PREFIXES.flatMap((p) => rawKeys(s, p));
  for (const k of loose) {
    const v = s?.getItem(k);
    if (typeof v === 'string') local.set(k, v);
  }
  // The held review choices of this tab move into memory.
  const sess = storage('session');
  for (const p of sessionPrefixes) {
    for (const k of rawKeys(sess, p)) {
      const v = sess?.getItem(k);
      if (typeof v === 'string') session.set(k, v);
      sess?.removeItem(k);
    }
  }
  mode = 'sealed';
  persist();
  await writing;
  if (s?.getItem(SEALED_KEY)) for (const k of loose) s.removeItem(k);
  emit();
}

/** Encrypted and locked: what was opened is dropped from memory. */
export async function lockStore(): Promise<void> {
  await writing;
  mode = 'locked';
  sealer = null;
  local.clear();
  session.clear();
  emit();
}

/** Not encrypted (never, or turned off): everything is stored readable again. */
export async function plainStore(): Promise<void> {
  await writing;
  const s = storage('local');
  if (mode === 'sealed') {
    for (const [k, v] of local) {
      try {
        s?.setItem(k, v);
      } catch {
        // The browser refused: that entry is lost, as a refused write always was.
      }
    }
    for (const [k, v] of session) {
      try {
        storage('session')?.setItem(k, v);
      } catch {
        // Kept nowhere: held choices are for this visit only.
      }
    }
  }
  if (mode !== 'locked') s?.removeItem(SEALED_KEY);
  mode = 'plain';
  sealer = null;
  local.clear();
  session.clear();
  emit();
}

/** Another tab wrote the sealed entry: read it again (keys this tab holds alone are kept). */
export async function reloadSealed(): Promise<void> {
  if (mode !== 'sealed' || !sealer) return;
  const stored = storage('local')?.getItem(SEALED_KEY);
  if (!stored) return;
  try {
    const value: unknown = JSON.parse(await sealer.open(SEALED_PLACE, stored));
    if (!value || typeof value !== 'object') return;
    local.clear();
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) if (isPersonal(k) && typeof v === 'string') local.set(k, v);
    emit();
  } catch {
    // Not readable now (locked meanwhile).
  }
}

/** Everything erased: the sealed entry goes too. */
export function forgetSealed(): void {
  local.clear();
  session.clear();
  try {
    storage('local')?.removeItem(SEALED_KEY);
  } catch {
    // Not available.
  }
}

export const flushStore = () => writing;
export const storeMode = (): Mode => mode;
export function onStoreChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
