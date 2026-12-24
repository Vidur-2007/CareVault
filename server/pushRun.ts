// One run of the dose-reminder sender: every reminder due now is sent once, then old days, stale
// devices and expired share links are deleted. Modal runs this every minute
// (deploy/modal/push_cron.py), so the Render service can sleep. On your own machine:
//   npx tsx --env-file-if-exists=.env server/pushRun.ts            once
//   npx tsx --env-file-if-exists=.env server/pushRun.ts --watch    every minute, until stopped
//
// It prints counts only: never a subscription, a device or a time.
import { pathToFileURL } from 'node:url';
import { createLocalPushStore, createSupabasePushStore, runReminders, type PushStore } from './push.ts';
import { createPushSender, validVapidKeys, type VapidKeys } from './pushSend.ts';
import { createSupabaseShareStore, envSetting, supabaseClientFromEnv } from './share.ts';

export const DEFAULT_LOCAL_PUSH_PATH = '.carevault-local/push.json';

/** The VAPID keys from the environment, or null when they are missing or do not match. */
export function vapidFromEnv(env: NodeJS.ProcessEnv): VapidKeys | null {
  const publicKey = envSetting(env.VAPID_PUBLIC_KEY);
  const privateKey = envSetting(env.VAPID_PRIVATE_KEY);
  const subject = envSetting(env.VAPID_SUBJECT);
  if (!publicKey || !privateKey || !/^(mailto:|https:\/\/)/.test(subject)) return null;
  return validVapidKeys(publicKey, privateKey) ? { publicKey, privateKey, subject } : null;
}

/** Where devices are kept: Supabase when it is set up, else the local file with SHARE_STORE=local, else nowhere. */
export function pushStoreFromEnv(env: NodeJS.ProcessEnv, client = supabaseClientFromEnv(env)): PushStore | null {
  if (client) return createSupabasePushStore(client);
  if (env.SHARE_STORE === 'local') return createLocalPushStore(env.PUSH_STORE_PATH || DEFAULT_LOCAL_PUSH_PATH);
  return null;
}

async function once(): Promise<number> {
  const keys = vapidFromEnv(process.env);
  const client = supabaseClientFromEnv(process.env);
  const store = pushStoreFromEnv(process.env, client);
  if (!keys || !store) {
    console.error('Push reminders are not set up: they need VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT and Supabase (or SHARE_STORE=local).');
    return 1;
  }
  const result = await runReminders({ store, send: createPushSender(keys) });
  // Expired share links go too: with nothing keeping the server awake, this is what deletes them on time.
  if (client) await createSupabaseShareStore(client).prune?.(new Date().toISOString()).catch(() => undefined);
  console.log(`Devices ${result.devices}, sent ${result.sent}, ended ${result.gone}, failed ${result.failed}.`);
  return 0;
}

async function main() {
  if (!process.argv.includes('--watch')) {
    process.exitCode = await once().catch(() => {
      console.error('The run failed.');
      return 1;
    });
    return;
  }
  const tick = () => void once().catch(() => console.error('The run failed.'));
  tick();
  setInterval(tick, 60_000);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) void main();
