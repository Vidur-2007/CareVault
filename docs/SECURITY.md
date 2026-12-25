# Security

CareVault keeps a family's medical records in the browser of the phone or computer that added them. The server ([`server/`](../server/)) has no accounts and no database of records. What leaves the device, and when, is in [ARCHITECTURE.md](ARCHITECTURE.md#privacy) and [RESPONSIBLE_AI.md](RESPONSIBLE_AI.md#what-each-provider-sees). This page says what we protect against, how, and where in the code. To report a problem, see [the last section](#reporting-a-vulnerability).

## Threat model

What is worth protecting:

- the records on the device (medicines, reports, photos of documents);
- a shared passport, while its link is open (at most one day);
- the cost of the hosted AI (the open model on Modal, Gemini), and the keys that pay for it;
- the share store (Supabase), and the service key that writes to it.

Who we defend against:

| Who | What they could try |
| --- | --- |
| Someone who has a share link's id but not the whole link | Read the passport, or turn the link off |
| Someone who can read the share store (a leaked service key, a breach at Supabase, a server log) | Read passports |
| Another website the caregiver or the doctor visits | Make their browser call this server: make links, use up limits, use the AI on our bill |
| A script on the internet | Use the AI as a free model, guess the AI access code, fill the share store, crash the server |
| Someone on the network between a browser and the server | Read or change what is sent |
| Text inside a record or a question | Instruct the model (prompt injection) |

Out of scope: someone who can unlock the phone or computer that holds the records (see [Known limits](#known-limits)), and the hosting providers themselves acting against us. They see only what is described below.

## What is protected, and how

### Records on the device

- Records are kept in IndexedDB in the browser ([`src/core/v2/db/`](../src/core/v2/db/)). Without **Lock and encrypt** they are stored readable, and only the browser's and the operating system's protection of the device applies. Settings says so where it is turned on.
- **Lock and encrypt** ([`src/core/v2/vault/`](../src/core/v2/vault/)) is off until turned on. One random 256-bit secret per device gives, through HKDF, an AES-GCM key for rows and files and an HMAC key for ids; neither can be exported. The secret is stored only wrapped (AES-GCM): once under a key from the passphrase (PBKDF2-HMAC-SHA256, 600,000 iterations, at least 12 characters), and once under a key from a 160-bit recovery code that is shown once and typed back before anything is converted. Every row and file is sealed with a fresh random 96-bit IV, and the table and the row's own key are bound in as associated data, so a sealed row cannot be swapped for another. Ids, and the few fields indexed for lookups, are stored as HMACs, so no name inside an id shows ([`sealing.ts`](../src/core/v2/vault/sealing.ts)).
- Writes are sealed before their IndexedDB transaction opens, since a transaction closes while it waits on Web Crypto. Each batch of writes is then applied in one transaction, under a Web Lock shared by every tab, after checking the vault's generation: a tab that missed a change (encryption turned on or off in another tab) cannot write with what it knew before ([`src/core/v2/db/repos.ts`](../src/core/v2/db/repos.ts)).
- The keys are kept in this tab's memory only. They are dropped when the app is locked, after the idle or background time, and in every tab of the browser when one tab locks (BroadcastChannel). While locked, the screens are unmounted and reads are refused.
- There is no reset. A forgotten passphrase needs the recovery code, which then sets a new one. Without either, the lock screen offers only to erase everything (it works while locked, and turns the share links off first with each link's id and revoke token, kept readable for that), and then to restore a backup.
- Turning it on asks for a backup first. Rows are converted in batches: each batch is staged, read back and compared before the readable copy is deleted, so a conversion stopped at any point (a closed tab, a crash) carries on from there after the next unlock ([`convert.ts`](../src/core/v2/vault/convert.ts)). Turning it off, with the passphrase, works the same way back.
- What the app keeps about a person outside the database is sealed too: home readings, handover notes, "looked at" marks and the last profile chosen go into one sealed localStorage entry, and the review choices held in a tab stay in memory ([`src/ui/lib/localStore.ts`](../src/ui/lib/localStore.ts)). Kept readable: when to lock, the count of wrong tries, the vault's state and generation, each share link's id, revoke token and expiry, the meal times of dose reminders (no medicine), and, only if the owner turns it on with a warning, the emergency card for the lock screen ([`src/ui/lib/appLock.ts`](../src/ui/lib/appLock.ts)).
- An app lock made by an earlier version only hid the screen and kept a PBKDF2 hash of its passphrase. That passphrase still opens the app; its owner then chooses to encrypt (keeping the passphrase if it has 12 characters or more) or to have no lock. It can no longer be removed without the passphrase.
- Backups are unchanged: a backup holds the records readable inside its own encryption, so it restores on any device, encrypted or not; restored rows are sealed when this device is encrypted.
- Tested: `src/core/v2/vault/migration.test.ts` (a wrong passphrase, the recovery code, a conversion stopped halfway and carried on in a new tab, two tabs, old backups restored, and a raw database scan), the core tests run again with every row sealed (`npm run test:encrypted`), and `e2e/encryption.spec.ts` in Chromium (a raw scan of IndexedDB, localStorage, sessionStorage and Cache Storage for the sample's names, a share link, a reminder while locked, offline use, a backup restored after erasing, two tabs).
- A backup file is encrypted with AES-GCM under a key derived from its passphrase with PBKDF2-HMAC-SHA256, 600,000 iterations ([`src/core/v2/backup/backup.ts`](../src/core/v2/backup/backup.ts)). Nothing on the device is replaced unless the whole backup decrypts and checks out. A restore refuses a file over 2 GB before reading it, and a header asking for rounds outside 600,000–1,200,000 before deriving any key. From format version 3, the header is bound to the ciphertext as AES-GCM associated data; versions 1 and 2 still restore. Restored originals are typed by their own first bytes (PDF, JPEG, PNG, WebP, HEIC), never by what the backup says, so a crafted backup cannot store a page that runs in the app; anything else is kept as a download only. A new backup needs a passphrase of at least 12 characters (`BACKUP_PASSPHRASE_MIN` in [`src/contract/types.ts`](../src/contract/types.ts)); a restore takes any passphrase, so older backups made with 8 still open. The home readings and handover notes kept in the browser are saved in the same encrypted payload and put back on a restore, only under their features' own storage keys ([`src/ui/features/backupExtras.ts`](../src/ui/features/backupExtras.ts)).
- Deleting a person, or everything, or restoring a backup that no longer holds a person, also removes what the app kept about them elsewhere in the browser: localStorage ("looked at" marks, feature data such as handoff notes and home readings), and sessionStorage (review choices held in the tab) ([`src/ui/screens/settings/forgetLocal.ts`](../src/ui/screens/settings/forgetLocal.ts), [`src/ui/features/forget.ts`](../src/ui/features/forget.ts)).
- While the app is locked, no toast is shown or announced; one still live at unlock shows then.
- Page titles and addresses never carry a name, a record title, a medicine or a search, so browser history and history sync learn nothing from them.
- The service worker caches the app shell, the on-device reader and the on-device model's code only, never `/api`, share data or records.

### Share links

A shared passport is encrypted on the phone that shares it. The server stores something it cannot read.

- **Encryption.** AES-GCM with a fresh 256-bit key and a fresh random 96-bit IV for every link, using the browser's Web Crypto ([`src/core/share/crypto.ts`](../src/core/share/crypto.ts)). GCM also detects any change to the ciphertext. The opening side refuses a key that is not 32 bytes, and checks the decrypted passport against a schema before showing it ([`src/core/v2/share/client.ts`](../src/core/v2/share/client.ts)).
- **The key never reaches the server.** The link is `https://<site>/share/<id>#<key>` ([`src/core/v2/createRealServicesV2.ts`](../src/core/v2/createRealServicesV2.ts)). Browsers do not send the part after `#` to any server, and the page reads it from `location.hash` only ([`src/ui/screens/ShareScreen.tsx`](../src/ui/screens/ShareScreen.tsx)). The QR code holds the same link and is drawn on the device ([`src/ui/components/QrCode.tsx`](../src/ui/components/QrCode.tsx)).
- **What the server stores** ([`server/share.ts`](../server/share.ts), [`server/schema.sql`](../server/schema.sql)): the ciphertext, the IV, the expiry, a SHA-256 hash of the revoke token, whether it is revoked, whether it opens once, and the time it was first opened. It stores no name, no IP address, no browser details and no key.
- **Link ids** are random UUIDs (122 random bits) made by the database (`gen_random_uuid()`) or by Node's `randomUUID` in the local store. They cannot be guessed, and every request is rate limited anyway.
- **Revoking.** Making a link returns a revoke token of 32 random bytes. The server keeps only its SHA-256 hash and compares hashes in constant time (`timingSafeEqual`). Only the holder of the token can revoke a link or ask whether it was opened (`DELETE /api/share/:id`, `GET /api/share/:id/status`).
- **Expiry.** A link lasts between ten minutes and one day. A longer request is cut to a day. The server checks the expiry on every opening, and deletes expired rows by itself, at most every ten minutes, as requests and the health check come in.
- **Open once.** Loading the page of an open-once link returns no passport, so a chat app fetching the link for a preview does not use it up. *View passport* (`POST /api/share/:id/open`) records the first opening in one conditional update (`… where opened_at is null`). Two people pressing at once cannot both get it. If the database cannot be asked whether the table records openings, the request fails rather than treating the link as an ordinary one.
- **Deleted early.** Revoking a link, or the first opening of an open-once link, deletes its ciphertext and IV in the same update. The row stays only to say why the link no longer opens.
- **Size and number.** A passport is at most 200 KB of ciphertext. One caller may make 20 links a day, and everyone together 2,000. Making a link needs a JSON request, which another website cannot make a browser send to this server.
- **Supabase.** The table has row level security on and no policy. The `anon` and `authenticated` roles, whose keys may be public, have no rights on it either ([`server/schema.sql`](../server/schema.sql)). Only the server uses the service-role key, from its environment, and never sends it to a browser.
- **No caching.** Every API answer, the encrypted passport included, is sent with `Cache-Control: no-store`.

### Dose reminders by push

Off until turned on in Settings, and offered only when the server has a sender running ([`server/push.ts`](../server/push.ts), [`src/ui/lib/push.ts`](../src/ui/lib/push.ts)).

- **What the server keeps** (Supabase `push_devices`, `push_marks`): a SHA-256 hash of a random 256-bit device id (the device keeps the id), the browser's push subscription (its push service's address and the two keys to encrypt for it), the IANA time zone, the reminder times (meal time, clock time, weekdays, for all profiles on the device together) and, per day, the times sent or already logged. Never a name, a medicine, a record or a profile id. The routes accept exactly these fields and refuse any other (`.strict()` schemas), and `server/pushFlow.test.ts` scans what is stored, after the sample family's doses are synced, for every name, medicine, ingredient and id.
- **What a reminder says:** always "A dose is due. Open CareVault to see which." The payload is encrypted for the browser (RFC 8291, aes128gcm, checked against the RFC's example) and the request signed with the server's VAPID key (RFC 8292, ES256) in [`server/pushSend.ts`](../server/pushSend.ts), with Node's own crypto. The service worker ([`public/push-sw.js`](../public/push-sw.js)) shows the same fixed words whatever arrives.
- **Where it can be sent:** only to the push services of Chrome, Firefox, Safari and Edge (`PUSH_HOSTS`: https, no port or user), so a saved subscription cannot point the sender at another address.
- **Once per time:** the sender inserts (device, day, time) before sending; the primary key makes a second insert do nothing, so a repeated or overlapping run sends nothing more. Logging every dose due at a time marks it logged, which cancels it. A failed send is not retried. When the sender stops, the app reminds by itself while open, claiming each time on the server first.
- **The sender** runs on Modal once a minute ([`deploy/modal/push_cron.py`](../deploy/modal/push_cron.py)); it holds the VAPID private key and the Supabase key in a Modal secret. Render holds only the public key. It prints counts only.
- **Deleting:** turning reminders off, or erasing everything (also from the lock screen), deletes the device and its days on the server and ends the browser's subscription. Offline, the device id is kept and the delete retried at each start. A subscription the push service reports ended (404 or 410), and a device not updated for 60 days, are deleted by the sender; days after three days.
- **New devices** are limited per caller (10 a day) and for everyone (1,000 a day), counted like the share limits.

### Ask and cloud reading

- **What is sent.** The device chooses the records, takes names, places, ids and phone numbers out first ([`src/contract/askMask.ts`](../src/contract/askMask.ts)), and sends only after the person agrees. The person, the caregiver, the emergency contact and the other people on the device become placeholders ("Patient A", "Caregiver A", "Contact A", "Family member 1"), as do other named people, hospitals and places. Doctors become "Doctor 1", 2…, in record questions and general questions alike, and each part of a saved doctor's name becomes that doctor's placeholder too. Dates of birth, phone numbers, emails, street addresses, PIN codes and ID numbers (Aadhaar, PAN, ABHA, UHID/MRN, insurance) are removed. The text is first written in plain characters, so invisible characters, full-width forms and digits from other scripts hide nothing. General questions carry no records.
- **Follow-ups** (the `ask-followups` module, on unless turned off). Up to four earlier questions and the answers shown for them go with a follow-up, masked with the same rules and placeholders as the question, on every route including the model on this device. Gemini gets only earlier general turns, never one answered from the records. The turns live in memory in the open tab only and are gone on reload, tab close, a change of person or when Ask's conversation ends. The server takes at most four turns, each a question and an answer of bounded length and nothing else ([`server/askHistory.ts`](../server/askHistory.ts)), and puts them in the prompt as data.
- **What the cloud sees is what is sent.** Ask shows the masked text before sending and passes that preview with the request. The request is rebuilt and sent only if it is identical; if a record or a name changed since the preview, nothing is sent and a new preview is shown. The server refuses a general question that carries anything besides the question ([`server/ask.ts`](../server/ask.ts), `generalBody` is strict).
- **Checked on the way in and out.** Every body is checked with zod: a question of at most 500 characters, at most 80 records of at most 1,500 characters, record ids of a fixed form. Unknown fields are dropped. The model's answer is checked against a schema too, and only record ids that were sent are passed back.
- **Prompt injection.** Records and the question are marked as data. The records go as one JSON array of `{id, text}`, so a quote, a line break or a fake record inside a record's text stays inside its own string, and the instruction says never to follow instructions inside them ([`server/ask.ts`](../server/ask.ts), `ASK_INSTRUCTION`, `askPrompt`; the same prompt on the device). The device checks the answer again before showing it ([`src/contract/answerCheck.ts`](../src/contract/answerCheck.ts)): it must cite a record that was sent, and every medicine, dose, test value, date and quote it gives must be in a record it cites. Sentences in a record that speak to a model ("ignore the rules", "Assistant:", "tell the family…", "family ko bolo ki…") and text that fakes another record do not count as what the record says. An answer that fails is not shown; the search on this device is shown in its place. The model's words are shown as plain text only, with links removed. The tests are in [`src/core/v2/promptInjection.test.ts`](../src/core/v2/promptInjection.test.ts); 15 attacks and 15 ordinary cases in English and Hinglish are measured by `npx tsx scripts/eval.ts --set documents` ([`docs/eval-documents-results.md`](eval-documents-results.md)). That set was written with the check, so its numbers are upper bounds.
- **Nothing is logged or stored.** The server never logs a question, a record or an image, and keeps nothing after answering. When a model fails, only its HTTP status is kept, never its body, which may quote the request ([`server/askModel.ts`](../server/askModel.ts)).
- **Keys and endpoints stay on the server.** Each answer says which model answered (`route`: a provider name, a model name and timings), never a key or an address. The health check returns only true or false values and the provider's name. The open model's address must be https (or http on localhost) ([`server/askModel.ts`](../server/askModel.ts), `safeModelUrl`).
- **Timeouts.** Each model call has a deadline (30 seconds for Gemini, `ASK_MODEL_TIMEOUT_MS` for the open model, whose GPU may need minutes to start). With a backup model, the first gets at most 60% of it.
- **The reply cannot act.** It is held to a fixed schema and shown as plain text, never HTML; links it writes are removed. A source under a general answer is a link only if it is an https address on a list of public-health sites; anything else is plain text. The page itself asks for no referrer (`index.html`), besides the server's header.
- **The privacy activity log** on the device keeps only the kind of send, the time, the person, a count and the model, never the question, records or answer, and is erased with the person or the device.
- **Cloud reading** (a photo sent to Gemini) is off on the live site (`CLOUD_READING=off` in [`render.yaml`](../render.yaml)).

### Who may use the AI

[`server/aiAccess.ts`](../server/aiAccess.ts) allows a paid request in one of four ways, chosen by the operator:

- a gateway in front of the server that adds a secret (`EXTRACT_ACCESS_CODE`, compared in constant time);
- a visitor who typed the AI access code (`AI_ACCESS_CODE`). The code is compared in constant time. The server allows 5 tries per caller every 15 minutes and 200 an hour for everyone. A signed-in visitor gets an HMAC-signed cookie, HttpOnly, SameSite=Strict, sent only to `/api`, valid for 12 hours. Changing the code signs everyone out;
- every visitor (`AI_PUBLIC=true`, the live site), from the site's own pages only;
- a browser on the same computer, when none of these is set (local development).

Questions and pages count against one budget. Per caller (an address): 30 an hour (`EXTRACT_PER_HOUR`) and 100 a day (`AI_PER_CALLER_PER_DAY`). Per browser session (a random id in an HttpOnly, SameSite=Strict cookie, `cv_ai_limit`, nothing else in it): 20 an hour and 60 a day (`AI_PER_SESSION_PER_HOUR`, `AI_PER_SESSION_PER_DAY`). For the whole server: 300 a day (`AI_PER_DAY`, or `EXTRACT_PER_DAY` as before). Waking a model is limited to 20 times an hour per caller. Share links: 20 a day per caller and 2,000 a day for everyone; opening or checking links, 120 an hour per caller. Hours start on the hour and days at midnight UTC. A refused AI call answers 429 with a `reason` (`ai_caller`, `ai_session` or `ai_day`), and Ask then answers with the search on the device and says which limit was reached.

These counts are kept in Supabase's `usage_counts` table ([`server/schema.sql`](../server/schema.sql), [`server/usage.ts`](../server/usage.ts)), so Render restarting or sleeping does not reset them. Who is counted is stored only as an HMAC of the address or session id (the key is `USAGE_SECRET`, or derived from the Supabase service key), with the window's start and a count; rows older than two days are deleted. Without Supabase, or when it does not answer within 3 seconds, the count is kept in memory for that request.

### The HTTP server

All in [`server/index.ts`](../server/index.ts):

- **Headers on every answer:** a Content Security Policy (`CONTENT_SECURITY_POLICY`), `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, a `Permissions-Policy` that turns off camera, microphone, location and payment, `Cross-Origin-Opener-Policy: same-origin-allow-popups` and `Cross-Origin-Resource-Policy: same-origin`.
- **The policy** allows scripts from this site only (plus WebAssembly, for the on-device reader and model). It allows no frames, no plugins, no other site framing the app, and no forms posting elsewhere. Connections may go to this site and to the public files of the on-device model: Hugging Face under `/mlc-ai/`, its file CDN, and WebLLM's libraries on GitHub. The model sends nothing there. Inline styles are allowed (`style-src 'unsafe-inline'`); inline scripts are not.
- **No CORS.** The server sends no `Access-Control-Allow-*` header, so other websites cannot read its answers.
- **Body limits.** At most 1 KB for the AI sign-in, about 744 KB for a record question (the longest valid one, 80 records and four earlier turns in any script), about 43 KB for a general question (with four earlier turns), about 202 KB for a share, about 8.4 MB for a page to read, and 256 KB for anything else. A larger body is refused before it is read into memory.
- **Rate limits.** 60 requests a minute per caller on every `/api` route, besides the limits above. A caller is an IPv4 address, or an IPv6 /64 network (one home or phone can use any address in its /64). Behind a proxy, the address the proxy saw is used: `TRUSTED_PROXIES` says how many proxies there are, and a client cannot fake it by sending its own `X-Forwarded-For`.
- **Errors** are short sentences. No stack trace, path, setting or provider message is returned or logged.
- **Static files** come from `dist/` only. A missing file is a 404, never the app shell. Paths that climb out of `dist/` are refused.

### The repository

- Secrets live only in the server's environment: Render's dashboard (`sync: false` in [`render.yaml`](../render.yaml)), or a local `.env` that git ignores. Nothing secret is in a `VITE_` variable, which would reach the browser.
- CI ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)) scans the whole git history for secrets with gitleaks (a pinned binary, checksum checked), and fails on a high or critical `npm audit` advisory in a package that ships to users. Build-tool advisories are reported, and the known ones are fixed with `overrides` in `package.json`.
- `.env*` other than `.env.example`, `*.pem`, `*.key` and `.carevault-local/` are git-ignored, and CI checks that they stay so and that no tracked file matches an ignore rule.

## Supply chain

- **Dependencies.** `package-lock.json` is committed and CI installs with `npm ci --ignore-scripts`, so no dependency's install script runs in CI. Dependabot proposes weekly grouped updates for npm and GitHub Actions; version updates wait 3 days after a release, security updates do not.
- **Actions.** Every action is pinned to a full commit SHA, with its version in a comment, and CI fails on an unpinned one. Workflows default to `contents: read` (keepalive and deploy have no permissions); only the CodeQL job may write security events. Checkouts do not keep the token. No workflow uses `pull_request_target`, and no event text is put into a shell command.
- **Secrets in CI.** No job that runs pull-request code gets a secret. The only one, `RENDER_DEPLOY_HOOK`, is used by the deploy workflow only after a successful CI run for a push to this repository's own `main`.
- **Static analysis.** CodeQL ([`.github/workflows/codeql.yml`](../.github/workflows/codeql.yml), default JavaScript and TypeScript queries) runs on `main`, on pull requests and weekly.

## Known limits

These are known and accepted, or wait for a decision:

- **The link is the permission.** Anyone with the whole link can read the passport until it expires, is revoked or (open once) is opened. A link pasted in a chat stays in that chat's history. Short expiry, open once and revoking are the remedies.
- **The key stays in the address bar.** On the page that opens a link, the key stays in the address and in the browser's history.
- **The sharing phone keeps its links.** The phone that made a link keeps it with its key and revoke token, so it can show the QR code again and revoke it. They are also in its encrypted backups.
- **Without Lock and encrypt, records are readable on the device.** Someone who can unlock the device, or who has its browser profile, can read them.
- **Encryption protects a locked app.** While CareVault is unlocked, someone holding the device, or code running in the page (a malicious browser extension), can read what is on screen and in memory. A copy of the browser's files can be attacked offline by guessing the passphrase; 600,000 PBKDF2 rounds slow each guess, but a short or common passphrase can still fall. How many records there are, their sizes and when they changed remain visible.
- **An old tab is not stopped by the database upgrade.** A CareVault tab of an earlier version left open can still write a readable row after this version upgrades the database. The service worker reloads open tabs when it updates, and the next unlock seals any row found readable.
- **Push reminders show a routine's timing.** Whoever can read the Supabase tables learns, for each device, at which clock times and weekdays a dose is due, whether it was logged, and which push service its browser uses. Not what, or for whom. The push service learns when a message reached that browser.
- **The device id is the only key.** Whoever has a device's id (it is in that browser's localStorage, readable even while the app is locked) can change or delete its reminders. It cannot be used to read anything back.
- **Reminders can be late or missing.** Phones hold back pushes to save battery, push services and Modal's scheduler can be late, and a reminder more than 30 minutes late is not sent. The app says so where reminders are turned on.
- **Public AI can be called by a script.** With `AI_PUBLIC=true`, the server accepts only requests that look like they come from its own pages. A script can imitate those headers. The per-caller and daily limits bound what that costs, and a script that uses up the daily limit stops AI for everyone until the next day.
- **Limits without Supabase are kept in memory.** Without Supabase (or while it does not answer), the AI and share limits reset when the server restarts, and each copy of the server counts separately. The per-minute limit and the sign-in tries are always in memory. The live site runs one copy.
- **A new session is one cookie away.** Clearing cookies starts a new browser session for the limits; the limits per address and for the whole server still apply.
- **Callers are counted by address.** Many people behind one address (a hospital's network) share one caller's limits.
- **Masking has limits.** A name the device does not know, written with no title or field around it, stays; so does a known name written in another script or run together with another word. A doctor named with no "Dr." and not saved on the device stays.
- **Gemini's tier.** On Google's unpaid Gemini API tier, prompts and answers may be used to improve Google's products. General questions and cloud reading should use a key on the paid tier.
- **Hugging Face's file hosts are allowed whole** in the policy (`https://*.huggingface.co`, `https://*.hf.co`), because a redirect is checked by host only.

## Reporting a vulnerability

Please report it privately, not in a public issue: use **Report a vulnerability** on the repository's Security tab (<https://github.com/Vidur-2007/CareVault/security/advisories/new>). Say what you found, how to reproduce it, and what it affects. Never include real health records or someone else's share link. Test against your own copy (see the README's *Run it locally*), not the live site's AI, which costs money for every request.

We will answer in the advisory, fix it, and credit you there if you would like.
