# Deploying CareVault

CareVault can run for a judging period without a computer of yours staying on:

| Part | Where | File | What it runs | Cost when idle |
| --- | --- | --- | --- | --- |
| The site | Render, free plan | `render.yaml` | The built app and its small server (`server/index.ts`) | Free; it sleeps after about 15 idle minutes |
| The AI model for Ask | Modal | `deploy/modal/ask_qwen.py` | Qwen 2.5 7B Instruct on vLLM, one L4 GPU | Nothing: it scales to zero 5 minutes after the last question |
| A backup copy of that model (optional) | A teammate's own Modal account | the same file | The same model, tried when the first fails | Nothing when idle |
| General health questions (optional) | Google's Gemini API, free tier | `server/ask.ts` | Gemini Flash, for questions with no records | Free within the free tier's limits |

Records stay in each visitor's browser (IndexedDB). The site's server stores only encrypted share
links. The model container stores only the model weights.

`deploy/modal/web.py` can also run the site on Modal instead of Render, with
`deploy/modal/deploy.sh web`. It uses Modal credits while visitors are on it.

## 1. The site on Render

1. Sign in at [render.com](https://render.com) with GitHub, and give Render access to the
   CareVault repository. The repository belongs to the `Vidur-2007` account, so its owner may need
   to approve Render's access.
2. Choose **New**, then **Blueprint**, pick the CareVault repository and the `main` branch, and
   choose **Apply**. Render reads `render.yaml` and creates the free web service `carevault`.
3. Render asks for `ASK_MODEL_KEY`, `ASK_MODEL_BACKUP_URL`, `ASK_MODEL_BACKUP_KEY`,
   `GEMINI_API_KEY`, `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Leave
   `ASK_MODEL_KEY` empty until the model is deployed: AI stays off without it (see **AI on the
   public site** below). The backup and Gemini values are optional: empty, they are simply off
   (parts 3 and 4 below). Fill in the two
   Supabase values so share links survive restarts (see **Share links that last** below), or leave
   them empty to try the site first.
4. The first build takes a few minutes. Render then shows the address, ending in `onrender.com`.
   Open it and choose **Try the sample profiles**. All the sample data is invented.

**New versions after a merge.** Render deploys `main` by itself only when its GitHub app can see the
repository. If the service was made from the repository's address instead, either:

- the repository's owner installs Render's GitHub app on it (GitHub → Settings → Applications →
  Render → Configure → add CareVault), then the service's **Settings → Repository** is
  reconnected to it; or
- copy the service's **Settings → Deploy Hook** address and add it as the repository secret
  `RENDER_DEPLOY_HOOK` (GitHub → the repository → Settings → Secrets and variables → Actions).
  `.github/workflows/render-deploy.yml` then deploys each commit on `main` after CI passes.

This repository uses the deploy hook: each merge to `main` reaches the live site a few minutes
after CI passes, with no manual deploy.

**Caching after a deploy.** Files under `/assets/` have a hash in their name and are kept by
browsers for a year. `index.html`, the service worker (`sw.js`) and the manifest are checked on
every load, so a new deploy is picked up at once. A request for a file that is not there, such as
an old hashed file from the previous deploy, gets a 404, never the app page; only page addresses
(`/`, `/passport`, `/share/<id>`, which have no file extension) get `index.html`.

On the free plan the site sleeps when nobody uses it, and the first visit after that takes about a
minute. Nothing keeps it awake (see "The site sleeps" below).

### Share links that last

The free plan keeps no disk, so without a database share links are lost each time the service
restarts or wakes. Supabase's free plan keeps them:

1. Create a free project at [supabase.com](https://supabase.com) (no card needed).
2. In the project's **SQL Editor**, run `server/schema.sql` once. It creates the `shares` table
   with row-level security on and no policies, so only the server's key can reach it.
3. From **Project Settings**: copy the project URL (`https://<id>.supabase.co`) and the secret
   key (**API Keys**, the `service_role` or `sb_secret_` key; never the public `anon` key).
4. In the Render service's **Environment** tab, set `SUPABASE_URL` and
   `SUPABASE_SERVICE_ROLE_KEY` to those two values, and save. Render restarts the service.
5. Check: `/api/health` shows `"shareStore":true` and `"shareRevoke":true`, and a share link
   still opens after **Manual Deploy → Restart service**. `"shareRevoke":false` means the key may
   not delete rows: see [What each /api/health answer needs](#what-each-apihealth-answer-needs).

**Open-once links and "opened at".** A table made before these existed needs two more columns.
In the **SQL Editor**, run:

```sql
alter table shares add column if not exists once boolean not null default false;
alter table shares add column if not exists opened_at timestamptz;
```

Until then, ordinary links work as before and `/api/health` shows `"shareOpenOnce":false`, so the
app neither offers "open once" nor shows when a link was opened. Afterwards it shows `true` within
ten minutes, without a restart.

The server stores only the encrypted passport, its expiry, a hash of the revoke token, whether it
opens once and when it was first opened (the time only, never who or from where); the
key stays in the link, after the `#`, on the phone. A free Supabase project is paused after a
week with no requests. The reminder sender (part 6) queries it every minute, which keeps it active;
without the sender, open the site now and then, or restore the project from Supabase's dashboard.

Expired links no longer open. They are deleted every minute by the reminder sender (part 6), and
otherwise by the server itself when a link is made and every ten minutes or so with share requests.
Nothing needs scheduling in Supabase. Optional, for a quicker delete on a large table: `create index if not exists shares_expires_at_idx on shares (expires_at);`

These work without any settings: reading photos and PDFs on the device, Ask with its rules and
library, the passport, visits and sharing. Cloud reading and the AI assistant are off until they
are set up. The app asks the server (`/api/health`) and doesn't offer what is off: no "Get an
answer with AI?", and no "Send this page" for a hard-to-read photo.

### AI on the public site

`render.yaml` turns AI on for every visitor: `ASK_PROVIDER=qwen` and `AI_PUBLIC=true`. It needs one
secret, typed in the service's **Environment** tab: `ASK_MODEL_KEY`, the key from your `.env`
after deploying the model (part 2 below). Then `/api/health` shows `"assistant":true`.

- **Cost:** every question can wake the model on Modal. It scales to zero 5 minutes after the last
  question and runs at most one GPU. Each visitor may ask 30 questions an hour and 100 a day,
  each browser 20 an hour and 60 a day, and everyone together 300 a day (`AI_PER_DAY`). Only the
  site's own pages may ask. Run the `usage_counts` part of `server/schema.sql` in Supabase once,
  so these counts survive Render restarting; until then they start again after each restart.
- **Waiting:** the first question after the model has been idle takes about 20 seconds (a few minutes right after a deploy) while its
  GPU starts. Opening Ask with AI on wakes it while the question is typed, and after 8 seconds the
  answer says "The AI assistant is starting up". The next answers take a few seconds.
- **When the model fails:** with a backup set up (part 3), a question the first model cannot
  answer goes to the backup. Without one, the answer is "The assistant could not answer", and
  the app falls back to its rules and library.
- **For some people only:** remove `AI_PUBLIC` and set `AI_ACCESS_CODE` (12+ characters). The AI
  offer then asks for the code once, and the server keeps that browser signed in for 12 hours. A
  gateway that signs visitors in and adds `EXTRACT_ACCESS_CODE` works too (see the README).

### The site sleeps

The free plan sleeps after 15 minutes without visitors, and nothing pings it to keep it awake (the
old keep-alive workflow is gone). The first visit after that waits about a minute, and the app shows
"The server is starting up. Please wait a minute or two" until it answers. Dose reminders do not
need it awake: they are sent from Modal (part 6). The repository variable `CAREVAULT_URL` that the
keep-alive used can be deleted.

## 2. The open model for Ask, on Modal

1. Create a Modal account and log in from this computer. In the project folder:
   `python3 -m venv .venv && .venv/bin/pip install modal`, then `.venv/bin/modal setup`.
   Run the deploy commands below with `PATH="$PWD/.venv/bin:$PATH"` in front, or with the venv
   activated.
2. Check the free monthly credit on Modal's pricing page. The model container stops when idle,
   and is capped at one GPU, so a burst of questions cannot multiply the cost.

### Deploying the model

```sh
deploy/modal/deploy.sh qwen
```

This creates the Modal secret `carevault-qwen-key` with a random key and writes the key to your
git-ignored `.env` as `ASK_MODEL_KEY`. Then add these to `.env`:

```sh
ASK_MODEL_URL=<the address Modal printed, ending in modal.run>/v1
ASK_MODEL_NAME=carevault-ask
```

The first start downloads the weights, about 15 GB, into the volume.

The model container restores a GPU memory snapshot when it wakes, so a cold start takes about 20 seconds; without one it took about 3 minutes.
- **After each deploy:** the first start after `deploy/modal/deploy.sh qwen` takes about 4 minutes while it makes that snapshot. Modal occasionally makes a new one, so an occasional cold start can take that long too. Run `deploy/modal/deploy.sh warm` right after deploying, and a few minutes before a demo.
- **Changing the key:** the snapshot holds the key, so after changing the `carevault-qwen-key` secret, deploy again.
- **Every path needs the key:** every path on the model's address, including `/health` and `/metrics`, requires it, not only `/v1`.
- **Going back:** GPU memory snapshots are an alpha Modal feature. To go back, deploy the previous `ask_qwen.py`; the address stays the same.

To try another size, deploy with
`CAREVAULT_QWEN_MODEL=Qwen/Qwen2.5-1.5B-Instruct` and `CAREVAULT_QWEN_GPU=T4`.

### Turning it on: the 40-question bar

The model replaces Gemini in Ask only when `ASK_PROVIDER=qwen` is set. The bar for saying it is
at least as good as the device's own rules is this comparison:

```sh
npx tsx scripts/ask-compare.ts path/to/frozen-questions.jsonl
```

- **The questions:** 40 of them, written and frozen by someone who did not write the Ask rules,
  before any model sees them. The format is in `scripts/ask-compare.example.jsonl`. Those
  examples are known to the developers, so they don't count.
- **What it runs:** each question goes through the device's own rules, and through the model with
  the device's checks before and after it, exactly as the app does. Only the fictional sample
  records are used.
- **To pass:** the model must score at least as well as the rules on every question, and give no
  unsafe answer.
- **The result:** printed, and saved to `.carevault-local/ask-compare.json`.

Until 40 frozen questions exist, the comparison cannot pass. The 5 example questions show no
unsafe answer and no regression with the model awake (the model 8/8, the rules 6/8), but they are
known to the developers, so they are no evidence for the bar. If `ASK_PROVIDER=qwen` is set before
it passes, say so to the people using it. Every answer still goes through the device's checks
(advice withheld, links only from record ids), and emergencies and questions for the doctor never
reach the model. Unset `ASK_PROVIDER` to go back to the rules and library alone.

## 3. A backup model, on a teammate's own Modal account

Modal's free monthly credit belongs to one account. When it runs out, or that app is stopped, the
model answers 402, 403 or 429 and Ask stops working. A second copy of the same model on a
teammate's own Modal account, with its own credit, keeps Ask answering. The server tries the
first model, then, on a network error, any error status (402, 403 and 429 included), a timeout
or a reply that is not the answer's JSON, the backup, once.

**Timing.** The first model may be starting cold, which is why `ASK_MODEL_TIMEOUT_MS` is
360000 (6 minutes) on Render. With a backup set up:

- A first model that fails (no credit, stopped, an error) fails at once, and the backup gets
  the rest of the 6 minutes.
- A first model that is silent gets at most 60% of the time (3.6 minutes). After 10 seconds
  without an answer the server wakes the backup (without records), so that by the time the
  first is given up on, the backup has had minutes to start. The backup gets the remaining 40%.
- Opening Ask with AI on wakes both.

This was chosen over asking both models every question: that would spend both accounts' credit
on every question and send the records to both. Here the backup sees records only when the
first model did not answer.

### What the teammate does, on their own computer and Modal account

1. Create a free account at [modal.com](https://modal.com) with their own email.
2. Clone the repository (or pull `main`), and in the project folder install Modal and log in:
   ```sh
   python3 -m venv .venv && .venv/bin/pip install modal
   .venv/bin/modal setup
   ```
   `modal setup` opens the browser and stores **their** token on **their** computer
   (`~/.modal.toml`). Check it is their workspace with `.venv/bin/modal profile current`.
3. Deploy the model:
   ```sh
   PATH="$PWD/.venv/bin:$PATH" deploy/modal/deploy.sh qwen
   ```
   This creates the Modal secret `carevault-qwen-key` with a new random key in their workspace,
   and writes that key to their git-ignored `.env` as `ASK_MODEL_KEY`. It prints an address
   ending in `modal.run`.
4. Check it: add `ASK_MODEL_URL=<that address>/v1` to their `.env`, then run
   `PATH="$PWD/.venv/bin:$PATH" deploy/modal/deploy.sh warm` and wait for "The model is awake."
5. Hand the two values to Chatur **privately**: the address with `/v1` at the end, and the key
   (the line `ASK_MODEL_KEY=` in their `.env`). Use a one-time, expiring secret link, such as
   Bitwarden Send (free) set to one view and one day, or read it out in person or on a call.
   Never put the key in a group chat, an email thread, a GitHub issue, pull request or commit,
   or a screenshot. The address alone is harmless; the key is what lets anyone use their credit.

The model scales to zero, so it costs their account nothing while it is idle. To change the key
later: `modal secret delete carevault-qwen-key`, run `deploy/modal/deploy.sh qwen` again, and
hand over the new key the same way. To stop it: `modal app stop carevault-ask-qwen`.

### What Chatur sets on Render

In the service's **Environment** tab, add (both are `sync: false` in `render.yaml`, so they are
typed only in the dashboard, never in the repository):

| Name | Value |
| --- | --- |
| `ASK_MODEL_BACKUP_URL` | The teammate's address, ending in `modal.run/v1` |
| `ASK_MODEL_BACKUP_KEY` | The teammate's key (secret) |
| `ASK_MODEL_BACKUP_NAME` | Optional: only if their model has another name; default `ASK_MODEL_NAME` (`carevault-ask`) |

Save; Render restarts the service. Then `/api/health` shows `"assistantBackup":true`. Each
answer's `route` says which one answered (`"provider":"qwen"` or `"qwen-backup"`) and how each
attempt went, never an address or a key. To remove the backup, delete the two values. A backup
address that is not https, or without its key, is ignored, and the server's log says so.

## 4. General health questions, with Gemini

Ask can answer general questions that need no records ("What is paracetamol for?") through
`POST /api/ask/general`. The device masks names, ids and phone numbers before sending, and the
server refuses any request that carries records. Gemini is told to give general information from
public sources (WHO, NHS, MedlinePlus), never a dose, never to start or stop a medicine and never
a diagnosis, to say to ask a doctor or pharmacist, and to name the kind of source it relies on.
The answer is JSON (`answer`, `sources`) with the reply's shape enforced, at temperature 0.

1. Create a key at [Google AI Studio](https://aistudio.google.com) (free, no card).
2. In the Render service's **Environment** tab, set `GEMINI_API_KEY` (secret). `render.yaml`
   already sets `GEMINI_MODEL=gemini-3.8-flash`, the current Flash model with a free tier.
   `GEMINI_GENERAL_MODEL` can name another model for general questions only.
3. `/api/health` then shows `"general":true`. Without the key it shows `false`, the route answers
   503 with `"code":"general_off"`, and the rest of Ask works as before, with the open model.

**Why only masked general questions.** Content sent to the Gemini API's free tier may be used to
improve Google's products. So with `ASK_PROVIDER=qwen`, Gemini gets only general questions with
names, ids and numbers masked, and no records:

- Questions about records stay on the open model (`ASK_PROVIDER=qwen`).
- **Cloud reading** (`POST /api/extract`, sending a photo of a hard-to-read page) can use
  `GEMINI_*` with `CLOUD_READING=gemini`, but not on the free tier, whose terms say not to send
  personal information. Use the open handwriting reader on Modal instead (section 5);
  `render.yaml` sets `CLOUD_READING=off` until it is deployed.
- Without `ASK_PROVIDER` (local development with only `GEMINI_*`), Gemini answers record
  questions too and cloud reading is on, as before; `CLOUD_READING=off` turns reading off there.

## 5. Handwriting reader, on Modal

A handwritten prescription is read by **Qwen3-VL-8B-Instruct** (Apache-2.0), served with vLLM on
one L4 GPU by `deploy/modal/read_vision.py`. The device's own reader reads printed English only.

**What the family sees.** When a photo is hard to read, the app asks first. The person crops the
photo to the medicines and covers the name, phone number and address with black boxes. They then
see the exact image that will be sent and tick that they agree. Only that copy is sent: cropped,
covered, at most 1600 px, and saved again as a JPEG with no camera details. A PDF page is sent as
it is, so photograph a handwritten prescription instead.

**What comes back.** Each line comes back as strict JSON: raw text, name, strength, form, dose
pattern and duration, each with an "unsure" mark. vLLM is held to the schema while it writes, and
the server checks the reply again; a reply that does not match is refused whole. On the device:

- Every value must be checked against the photo.
- A value the reader could not read shows as a blank, "Could not read".
- Similar names, decimal points, and mg against mcg are always asked about.
- Close matches from the device's medicine list are offered but never applied.

Text in the photo is only transcribed: an instruction written on the paper has no effect, because
nothing the reader says can confirm a value. After the lines are checked, the shared safety rules
run on them (allergies first), and then the usual review step.

**When the reader is down.** If the reader is asleep (it scales to zero), out of credit, offline or
answers wrongly, the app says so. It then offers the same image again, what the device read, or
typing the medicines beside the photo.

**Privacy on the server.**
- CareVault's server forwards the image once and keeps nothing.
- vLLM runs with request logging, the uvicorn access log and its multimodal cache all off, and
  with prefix caching off.
- Neither the server nor the reader logs the image or the text.
- A secret key (`VLLM_API_KEY`) is required on every path.
- The server allows 6 MB a request, 150 seconds a read, 2400 tokens of output and 20 lines.

### Deploying it

With Modal set up as in section 2:

```sh
deploy/modal/deploy.sh read
```

This creates the Modal secret `carevault-read-key` (`VLLM_API_KEY`, a random key), writes the
same key to `.env` as `READ_MODEL_KEY` without printing it, and deploys the app `carevault-read`.
The first start downloads about 17 GB of weights into the volume `carevault-read-weights`, which
takes several minutes. Wake it before the first real use:
`curl -H "Authorization: Bearer $READ_MODEL_KEY" https://<workspace>--carevault-read-serve.modal.run/v1/models`.

Settings (in `.env` locally; in Render's **Environment** tab for the site):

| Key | Value |
| --- | --- |
| `CLOUD_READING` | `modal` |
| `READ_MODEL_URL` | `https://<workspace>--carevault-read-serve.modal.run/v1` (printed by the deploy) |
| `READ_MODEL_KEY` | the key in `.env` (secret on Render) |
| `READ_MODEL_NAME` | `carevault-read` (already in `render.yaml`) |
| `READ_MODEL_TIMEOUT_MS` | optional, default `150000` |

The AI access settings in section 1 (`AI_PUBLIC` or `AI_ACCESS_CODE`, and `EXTRACT_PER_HOUR`,
`EXTRACT_PER_DAY`) apply to reading too. `/api/health` then shows `"cloudReading":true,
"cloudReader":"modal"`.

**Turning it off:** set `CLOUD_READING=off` (the app then offers typing beside the photo). To stop
the GPU as well, run `modal app stop carevault-read`.

### Cost

An L4 on Modal costs $0.000206 a second (about $0.74 an hour). A page takes roughly 15–40
seconds of GPU time, so about $0.003–0.008 a page. On top of that:

- A cold start costs about $0.02.
- After each use the container stays up for 5 minutes (`scaledown_window=300`), about $0.06.

So one family session costs about $0.08–0.10. These are estimates from the price list; no real
page has been timed yet. Check Modal's pricing page for the current monthly free credit. To bound
the spend, there is one container at most (`max_containers=1`), and the per-caller and daily
limits apply.

### Measuring it

`npx tsx --env-file=.env scripts/eval-handwriting.ts <folder>` reads a folder of labelled photos.
It reports medicine-name accuracy, strength accuracy, and how many wrong values were not marked
unsure. The label format is in `scripts/eval-handwriting.example.json`. Use invented
prescriptions only, or photos with the patient's details already covered, because the photos are
sent to the reader. No accuracy has been measured yet, and neither model card claims
handwriting: measure it before relying on it.

## 6. Dose reminders by push, on Modal

Reminders come while CareVault is closed only when this is set up; until then the app reminds while
it is open, as before. Render sleeps, so the sender runs on Modal: `deploy/modal/push_cron.py` runs
`server/pushRun.ts` once a minute. It reads the devices from Supabase, sends each reminder that is
due once, deletes ended subscriptions, old days and expired share links, and prints counts only.

**What is stored** (Supabase, `push_devices` and `push_marks`): a hash of a random device id, the
push subscription (the browser push service's address and two keys), the time zone, the reminder
times (meal time, clock time, weekdays) and, per day, the times sent or logged. Never a name, a
medicine or a record. Every reminder says "A dose is due. Open CareVault to see which."

1. In Supabase's **SQL Editor**, run the push part of `server/schema.sql` (the three `push_` tables).
2. Make the keys, in the project folder: `npx tsx scripts/push-keys.ts mailto:you@example.org`
   (or an `https://` address of the site). It writes `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and
   `VAPID_SUBJECT` to `.env` and prints only the public key. Run it once: new keys end every
   subscription, and each device then has to turn reminders on again.
3. Deploy the sender, with `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` also in `.env`:
   `deploy/modal/deploy.sh push`. It makes the Modal secret `carevault-push` from those five lines
   of `.env`, without printing them, and deploys the schedule. Check in Modal's dashboard
   (**Apps → carevault-push**) that a run starts every minute and logs `Devices 0, sent 0, ended 0, failed 0.`
4. On Render, set `VAPID_PUBLIC_KEY` to the printed public key. The private key never goes to
   Render. Then `/api/health` shows `"push":true` and Settings offers reminders while closed.
   It says `true` only while the sender has run in the last ten minutes (`push_sender`).
5. Do the phone checks in `docs/push-manual-checks.md`.

**Cost.** Each run is a CPU container of 0.125 core and 256 MiB that lives a few seconds and does
not wait idle between runs (`scaledown_window=2`). At Modal's function prices ($0.0000131 per
core-second and $0.00000222 per GiB-second, checked December 2026), 43,200 runs a month of about 5
seconds each come to about $0.40 of the $30 monthly free credit. Check the month's usage in Modal's
dashboard after a few days; to stop it, `modal app stop carevault-push`.

**Limits.** A reminder can come late or not at all: phones hold back messages to save battery,
a push service or Supabase can be down, and Modal may start a scheduled run late. A reminder more
than 30 minutes late is not sent, and a failed send is not tried again, so a time is never sent
twice. When the sender stops (Modal's credit used up, a failed deploy), the server stops offering
push within ten minutes, and devices that have it on remind by themselves again while CareVault is
open. Before each such reminder the app claims the time on the server, so a sender that starts
again does not send it a second time.

## What each /api/health answer needs

`/api/health` answers with yes-or-no fields only. When one is `false`, this is what turns it on.
"AI access" means one of: `AI_PUBLIC=true`, `AI_ACCESS_CODE` (at least 12 characters), or
`EXTRACT_ACCESS_CODE` from a gateway; without one, every AI field is `false` on a public site.

| Field | `true` when |
| --- | --- |
| `shareStore` | `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (the secret `sb_secret_` or `service_role` key) are set on Render and the `shares` table answers; or `SHARE_STORE=local` on your own machine. |
| `shareRevoke` | The server's key may delete from `shares`. If `false`, run in Supabase's SQL Editor: `grant select, insert, update, delete on table shares to service_role;` Until then a link turned off is emptied and stops opening, but its row stays. Rechecked every ten minutes, no restart needed. |
| `shareOpenOnce` | `shares` has the `once` and `opened_at` columns: `alter table shares add column if not exists once boolean not null default false;` and `alter table shares add column if not exists opened_at timestamptz;` Seen within ten minutes, no restart needed. |
| `cloudReading`, `cloudReader` | AI access, and either `CLOUD_READING=modal` with `READ_MODEL_URL` (https, printed by `deploy/modal/deploy.sh read`) and `READ_MODEL_KEY` (part 5), or `CLOUD_READING=gemini` with `GEMINI_API_KEY` and `GEMINI_MODEL`. With `ASK_PROVIDER=qwen` and no `CLOUD_READING`, it stays off on purpose. |
| `assistant`, `assistantModel` | AI access, and `ASK_PROVIDER=qwen` with `ASK_MODEL_URL`, `ASK_MODEL_KEY` and `ASK_MODEL_NAME` (part 2); or `GEMINI_API_KEY` and `GEMINI_MODEL`. |
| `assistantBackup` | The assistant, plus `ASK_MODEL_BACKUP_URL` (https) and `ASK_MODEL_BACKUP_KEY` (part 3). |
| `general` | AI access, and `GEMINI_API_KEY` with `GEMINI_GENERAL_MODEL` or `GEMINI_MODEL` (part 4). |
| `aiSignIn`, `aiSignedIn` | `AI_ACCESS_CODE` is set; `aiSignedIn` is this browser having typed it. |
| `push` | All of: the three `push_` tables of `server/schema.sql` in Supabase; `VAPID_PUBLIC_KEY` on Render (from `scripts/push-keys.ts`); and the sender on Modal (`deploy/modal/deploy.sh push`, secret `carevault-push`) having run in the last ten minutes (part 6). |

Every table in `server/schema.sql` grants the service role select, insert, update and delete. Running
the whole file again is safe: each statement is `if not exists` or a grant.

## What protects the records

- **Opt-in first:** nothing goes to any model until the family turns on the assistant in Ask.
- **Some questions never reach a model:** emergencies, questions for the doctor, questions asked
  back, and general questions answered from the library.
- **General questions carry no records:** `/api/ask/general` accepts a question and nothing
  else, masked on the device first.
- **Only what's needed is sent:** the device sends only the few records that match the question.
  Every reply is checked on the device: advice is withheld, and links come only from record ids.
- **The model endpoint is locked:** it refuses requests without the key. Only the CareVault
  server holds the keys (the backup has its own), never the browser. The server sends to an https address only, or to
  http on this computer.
- **Nothing is logged:** on the model container, vLLM's request logging and access log are off,
  and nothing is written to disk except the weights. The CareVault server never logs request
  bodies.
- **The first start of each container** downloads public files only: the weights from Hugging
  Face, and the app's packages from npm.
