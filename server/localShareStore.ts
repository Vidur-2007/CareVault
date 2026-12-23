// A share store in one local JSON file, for running CareVault on your own machine without a
// Supabase project. Turned on with SHARE_STORE=local; Supabase is used instead when it is set
// up. Like Supabase, it only ever holds ciphertext, an IV, the expiry and a hash of the revoke
// token: a passport cannot be read from it. One server process, small data: not for production.
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { FORGOTTEN, type ShareRow, type ShareStore } from './share.ts';

export const DEFAULT_LOCAL_SHARE_PATH = '.carevault-local/shares.json';

export function createLocalShareStore(path: string, now: () => Date = () => new Date()): ShareStore {
  const load = (): ShareRow[] => {
    try {
      const rows = JSON.parse(readFileSync(path, 'utf8')) as unknown;
      return Array.isArray(rows) ? (rows as ShareRow[]) : [];
    } catch {
      return []; // No file yet, or an unreadable one: start empty.
    }
  };
  const save = (rows: ShareRow[]) => {
    mkdirSync(dirname(path), { recursive: true });
    // Write then rename, so a crash never leaves half a file.
    const temp = `${path}.tmp`;
    writeFileSync(temp, JSON.stringify(rows, null, 2), { mode: 0o600 });
    renameSync(temp, path);
  };

  /** The rows still within their time at this moment. */
  const unexpired = (rows: ShareRow[]) => rows.filter((r) => Date.parse(r.expires_at) > now().getTime());

  return {
    async create(row) {
      // Expired links are dropped as new ones are made, so the file stays small.
      const rows = unexpired(load());
      const id = randomUUID();
      rows.push({ once: false, ...row, id, revoked: false, opened_at: null });
      save(rows);
      return id;
    },
    async get(id) {
      const row = load().find((r) => r.id === id);
      return row ? { once: false, opened_at: null, ...row } : null;
    },
    openTracking: async () => true,
    async markOpened(id, at, forget = false) {
      // One process: reading and writing the file has no gap another request could use.
      const rows = load();
      const row = rows.find((r) => r.id === id);
      if (!row) return 'already_opened';
      if (row.opened_at) return 'already_opened';
      row.opened_at = at;
      if (forget) Object.assign(row, FORGOTTEN);
      save(rows);
      return 'marked';
    },
    async revoke(id) {
      const rows = load();
      const row = rows.find((r) => r.id === id);
      if (!row) return;
      row.revoked = true;
      Object.assign(row, FORGOTTEN);
      save(rows);
    },
    async prune(before) {
      const rows = load();
      // As in Supabase: delete where expires_at < before.
      const kept = rows.filter((r) => Date.parse(r.expires_at) >= Date.parse(before));
      if (kept.length !== rows.length) save(kept);
    },
    async ping() {
      try {
        // The health check writes the file anyway: expired links go with it.
        save(unexpired(load()));
        return true;
      } catch {
        return false;
      }
    },
  };
}
