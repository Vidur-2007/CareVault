// Makes the VAPID key pair for dose reminders by push and writes it into the git-ignored .env:
//   npx tsx scripts/push-keys.ts mailto:you@example.org
// Prints only the public key. An existing pair in .env is kept unless --new is given (a new pair
// ends every subscription made with the old one: each device must turn reminders on again).
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { generateVapidKeys, validVapidKeys } from '../server/pushSend.ts';

const args = process.argv.slice(2);
const subject = args.find((a) => /^(mailto:|https:\/\/)/.test(a));
const lines = existsSync('.env') ? readFileSync('.env', 'utf8').split(/\r?\n/) : [];
const value = (name: string) => lines.find((l) => l.startsWith(`${name}=`))?.slice(name.length + 1).trim() ?? '';

let publicKey = value('VAPID_PUBLIC_KEY');
let privateKey = value('VAPID_PRIVATE_KEY');
if (args.includes('--new') || !validVapidKeys(publicKey, privateKey)) ({ publicKey, privateKey } = generateVapidKeys());
const keptSubject = subject ?? value('VAPID_SUBJECT');
if (!/^(mailto:|https:\/\/)/.test(keptSubject)) {
  console.error('Give a contact for the push services: npx tsx scripts/push-keys.ts mailto:you@example.org');
  process.exit(2);
}

const kept = lines.filter((l) => !/^VAPID_(PUBLIC_KEY|PRIVATE_KEY|SUBJECT)=/.test(l));
while (kept.length && kept[kept.length - 1] === '') kept.pop();
kept.push(`VAPID_PUBLIC_KEY=${publicKey}`, `VAPID_PRIVATE_KEY=${privateKey}`, `VAPID_SUBJECT=${keptSubject}`, '');
writeFileSync('.env', kept.join('\n'), { mode: 0o600 });
try {
  chmodSync('.env', 0o600);
} catch {
  // Windows: the file's rights are left as they are.
}
console.log('Wrote VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT to .env.');
console.log(`Public key (also for Render's VAPID_PUBLIC_KEY): ${publicKey}`);
