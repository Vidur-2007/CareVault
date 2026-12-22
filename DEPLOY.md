# Deploying CareVault

CareVault can run for a judging period without a computer of yours staying on:

| Part | Where | File | What it runs | Cost when idle |
| --- | --- | --- | --- | --- |
| The site | Render, free plan | `render.yaml` | The built app and its small server (`server/index.ts`) | Free; it sleeps after about 15 idle minutes |
| The AI model for Ask | Modal | `deploy/modal/ask_qwen.py` | Qwen 2.5 7B Instruct on vLLM, one L4 GPU | Nothing: it scales to zero 5 minutes after the last question |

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
3. Render asks for `ASK_MODEL_KEY`, `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Leave
   `ASK_MODEL_KEY` empty until the model is deployed: AI stays off without it (see **AI on the
   public site** below). Fill in the two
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

On the free plan the site sleeps when nobody uses it, and the first visit after that takes about a
minute, unless the keep-alive below is on.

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
5. Check: `/api/health` shows `"shareStore":true`, and a share link still opens after
   **Manual Deploy → Restart service**.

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
week with no requests: open the site, or restore the project from Supabase's dashboard.

These work without any settings: reading photos and PDFs on the device, Ask with its rules and
library, the passport, visits and sharing. Cloud reading and the AI assistant are off until they
are set up. The app asks the server (`/api/health`) and doesn't offer what is off: no "Get an
answer with AI?", and no "Send this page" for a hard-to-read photo.

### AI on the public site

`render.yaml` turns AI on for every visitor: `ASK_PROVIDER=qwen` and `AI_PUBLIC=true`. It needs one
secret, typed in the service's **Environment** tab: `ASK_MODEL_KEY`, the key from your `.env`
after deploying the model (part 2 below). Then `/api/health` shows `"assistant":true`.

- **Cost:** every question can wake the model on Modal. It scales to zero 5 minutes after the last
  question and runs at most one GPU. Each visitor may ask 30 questions an hour, and everyone
  together 300 a day (`EXTRACT_PER_HOUR`, `EXTRACT_PER_DAY`). Only the site's own pages may ask.
- **Waiting:** the first question after the model has been idle takes a minute or two while its
  GPU starts. Opening Ask with AI on wakes it while the question is typed, and after 8 seconds the
  answer says "The AI assistant is starting up". The next answers take a few seconds.
- **For some people only:** remove `AI_PUBLIC` and set `AI_ACCESS_CODE` (12+ characters). The AI
  offer then asks for the code once, and the server keeps that browser signed in for 12 hours. A
  gateway that signs visitors in and adds `EXTRACT_ACCESS_CODE` works too (see the README).

### Keeping the site awake

The free plan sleeps after 15 minutes without visitors. `.github/workflows/keepalive.yml` visits
`/api/health` every 10 minutes, at the address in the repository variable `CAREVAULT_URL`
(GitHub → the repository → Settings → Secrets and variables → Actions → Variables). That is free on
a public repository, and one always-awake service fits within Render's 750 free hours a month.
GitHub sometimes starts scheduled runs late; if the site did fall asleep, the app shows "The server
is starting up. Please wait a minute or two" until it answers.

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

The first start downloads the weights, about 15 GB, into the volume. Later starts load them in a
minute or two. Before a demo, run `deploy/modal/deploy.sh warm`. To try another size, deploy with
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

## What protects the records

- **Opt-in first:** nothing goes to any model until the family turns on the assistant in Ask.
- **Some questions never reach a model:** emergencies, questions for the doctor, questions asked
  back, and general questions answered from the library.
- **Only what's needed is sent:** the device sends only the few records that match the question.
  Every reply is checked on the device: advice is withheld, and links come only from record ids.
- **The model endpoint is locked:** it refuses requests without the key. Only the CareVault
  server holds the key, never the browser. The server sends to an https address only, or to
  http on this computer.
- **Nothing is logged:** on the model container, vLLM's request logging and access log are off,
  and nothing is written to disk except the weights. The CareVault server never logs request
  bodies.
- **The first start of each container** downloads public files only: the weights from Hugging
  Face, and the app's packages from npm.
