# CareVault

**A family health passport that keeps records and medicines private on your phone.** A patient, or a caregiver acting for one, adds prescriptions and reports as a photo or PDF. CareVault reads them on the device, asks the family to check anything it is unsure of, keeps the medicine list the person actually follows, and prepares what a doctor needs at the next visit. Families can ask questions in plain words, and every AI answer shows the record it came from.

- **Live demo:** [carevault-sing.onrender.com](https://carevault-sing.onrender.com). No account or login is needed. Choose **Try the sample profiles**.
- **Demo video:** on each hackathon's Devpost project page.
- **Code:** this repository. The docs are [Architecture](docs/ARCHITECTURE.md), [Responsible AI](docs/RESPONSIBLE_AI.md), [Security](docs/SECURITY.md), [Features in detail](docs/FEATURES.md), [Deploying](DEPLOY.md) and [When it was built](docs/BUILD_WINDOW.md).

> **Not medical advice. Synthetic data only.** CareVault lists what was entered and confirmed. It never diagnoses, never recommends a treatment and never tells anyone to start or stop a medicine. Where it flags something, it says "possible" and asks you to check with a pharmacist or the prescriber. Every person, doctor, clinic and document in the sample data is invented.

## Contents

- [The problem](#the-problem)
- [What CareVault does](#what-carevault-does)
- [Try the live demo](#try-the-live-demo)
- [How AI is used](#how-ai-is-used)
- [Architecture: agents and hybrid privacy routing](#architecture-agents-and-hybrid-privacy-routing)
- [Privacy by design](#privacy-by-design)
- [Measured: routing, masking and safety checks](#measured-routing-masking-and-safety-checks)
- [Tech stack](#tech-stack)
- [Run it locally](#run-it-locally)
- [How CareVault meets each hackathon's judging criteria](#how-carevault-meets-each-hackathons-judging-criteria)
- [Limits](#limits)
- [When it was built](#when-it-was-built)
- [Team](#team)
- [Licence](#licence)

## The problem

Dad's medicine list says telmisartan 40 mg. His new prescription says 80 mg. What did he take this morning?

Families caring for an older parent juggle paper prescriptions, lab reports from different clinics and a routine they know as "the one after breakfast". The papers do not say what the person actually takes. At a doctor's visit, the family either brings a bag of paper or hands over a phone with their whole medical history on it. Health apps that do help usually want an account and a copy of every record on their servers.

CareVault is for the caregiver who has to bring the right information to the visit, and nothing more, without giving their parent's records to anyone.

## What CareVault does

- **Add a record from a photo or PDF.** It is read on the device with pdf.js and Tesseract.js. The original is saved first, so nothing is lost if reading fails.
- **Check the values.** A value that could not be read clearly ("7? mg") is shown beside the original, with the reason it was flagged. The family corrects it, confirms it or leaves it unknown. Nothing unchecked reaches the medicine list.
- **Review changes.** A new prescription is compared with the medicines the person actually takes, not with the previous prescription. Each difference becomes one question ("Is he taking telmisartan 80 mg as on this prescription?"). A medicine missing from the prescription is asked about, never stopped on its own. Every change can be undone.
- **Medicine cautions.** The same ingredient twice, two medicines of one class, a short list of high-risk pairs from US FDA labels and the 2023 AGS Beers Criteria, allergy conflicts and kidney-function limits. Each caution names its source and ends with "Ask your pharmacist or the prescriber."
- **Doses and refills.** Log each dose as taken, late or skipped. CareVault also shows the run-out and expiry dates, and gives optional reminders that never name a medicine.
- **Ask.** Plain-language questions about the records ("latest lipid profile", "what was the last LDL?"), answered on the device first. With the family's permission, a private AI model answers instead (see [How AI is used](#how-ai-is-used)). Emergencies show the emergency numbers first, and questions that need a doctor's judgement are saved for the next visit.
- **For the visit.** A health passport, a one-page visit brief, an emergency card that works offline, a hand-over note for another caregiver, a print view and a FHIR R4 export.
- **Share with a doctor by QR.** The passport snapshot is encrypted on the phone (AES-GCM), and the key is only in the link. The link lasts from 10 minutes to a day.
- **Several people, one device.** Each profile is separate, there are no accounts, and **Lock and encrypt** can encrypt everything on the device with a passphrase.

Every feature is described in full in [docs/FEATURES.md](docs/FEATURES.md).

## Try the live demo

1. Open [carevault-sing.onrender.com](https://carevault-sing.onrender.com). The site runs on Render's free plan, so the first visit after a quiet spell can take about a minute while the server wakes.
2. Choose **Try the sample profiles**, then **Ramesh Iyer**.
3. **Ask** "latest lipid profile". The device finds the report and nothing is sent.
4. **Ask** "What was my last LDL?" and choose **Allow and ask**. You see the exact masked text before it is sent, then an answer that cites the lipid profile. If the AI model has been asleep, the first answer takes about 15 to 35 seconds; after that, answers take seconds.
5. **Ask** "Should he stop amlodipine?". It is not sent to any model, and CareVault offers to save it as a question for the doctor.
6. **Add a record** with the [sample prescription](https://carevault-sing.onrender.com/sample-docs/rx-rao-2026-11-13.pdf). The aspirin strength reads "7? mg" and is flagged. Correct it to 75 mg, then review what the prescription changes: telmisartan 40 mg at home against 80 mg on paper.
7. Open **Passport** for the visit brief, the emergency card and **Share with QR**.

### The sample data

**Try the sample profiles** loads two invented people. The sample calendar is fixed on Saturday 14 November 2026, so the demo always reads the same.

- **Ramesh Iyer**, 71, cared for by his daughter Anjali:
  - his doctors are Dr. Kavita Rao (cardiology) and Dr. Suresh Menon (diabetology);
  - his records are three prescriptions, a lipid profile, an ECG report, and an emailed HbA1c report with no date, waiting to be filed;
  - his routine has six medicines taken, atorvastatin 10 mg whose use is not confirmed, and two paracetamol products;
  - he is allergic to sulfa drugs;
  - his next visit is with Dr. Rao on 18 November 2026, with two questions saved.
- **Lakshmi Iyer**, 68, has one thyroid report and levothyroxine 50 mcg. She is there to show that nothing crosses between profiles.

The documents are synthetic PDFs in [public/sample-docs/](public/sample-docs/).

## How AI is used

AI is used where plain rules fall short: answering free-form questions about a person's records. Everything safety-critical is deterministic code with tests, including reading checks, medicine matching, cautions, emergency detection and masking.

| Model | Where it runs | What it does | When |
| --- | --- | --- | --- |
| **Qwen2.5-7B-Instruct** on vLLM | [Modal](deploy/modal/ask_qwen.py), one L4 GPU, scaled to zero | Answers record questions from the masked records the device chose, in a fixed JSON shape `{triage, answer, usedRecordIds}` (constrained decoding, temperature 0) | After the family chooses **Allow and ask**. This is the model on the live site. |
| **Qwen2.5-1.5B or 0.5B-Instruct** on WebLLM and WebGPU | In the browser | Answers record questions with nothing leaving the device | Optional, after the family turns it on in Settings |
| **Tesseract.js** and **pdf.js** | In the browser | Read photos and PDFs | Always, first |
| **Google Gemini** | Google, through the server | General health questions, as the masked question alone, never records | Optional, when the server has a key. It is off on the live site, where a bundled library of 11 cards from MedlinePlus answers instead. |

Every model reply passes one on-device **answer check** ([src/contract/answerCheck.ts](src/contract/answerCheck.ts)). Its words are not shown if they read as advice, state a dose no cited record gives, or cite no record the model was given. Each model also fills in its own safety flag (an emergency now, or a question for the doctor), and a raised flag can only stop an answer.

## Architecture: agents and hybrid privacy routing

CareVault is a set of small agents, each with one job, fixed inputs and outputs, and things it may never do. Most of them are deterministic code. The full map, with each agent's file and a failure-handling table with the test for each failure, is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

**Adding a record:** Reader agent (on-device reading, with a second read of a cleaned copy of a photo) → Checker agent (flags unclear or impossible values, and never changes one) → the family checks the flagged values → Review agent (compares the prescription with the medicines taken, one question per difference) → the family decides → the medicine list, with a history of every change.

**Asking a question:** the device decides where each question is answered, and the **How this answer was found** trace under every answer shows each step, its time and what left the device.

```mermaid
flowchart TD
  Q["Question typed in Ask"] --> E{"Possible emergency?"}
  E -->|yes| EM["Emergency numbers and the emergency card first. Nothing is sent"]
  E -->|no| D{"Needs a doctor's judgement?"}
  D -->|yes| DV["Saved as a question for the next visit. Nothing is sent"]
  D -->|no| R{"Router: about the records, or general?"}
  R -->|records| S["Record search on the device (always runs)"]
  R -->|records| L{"On-device model on and ready?"}
  L -->|yes| LM["Qwen in the browser. Nothing leaves the device"]
  L -->|no| A{"Family allowed AI?"}
  A -->|yes| M["Mask names, places and IDs. Show the exact text. Send to Qwen 7B on Modal (backup copy if it fails)"]
  A -->|no| S
  R -->|general| G{"Gemini set up?"}
  G -->|yes| GM["Masked question only, never records"]
  G -->|no| LIB["Bundled health library"]
  LM --> C["Answer check on the device"]
  M --> C
  GM --> C
  C --> T["Answer with its cited records, and the trace"]
```

- **Guardrails come first.** The emergency and doctor's-judgement checks run on the device before anything is searched or sent ([src/contract/askSafety.ts](src/contract/askSafety.ts)), in English and seven Indian languages typed in Latin letters.
- **Only what the question needs is sent.** The device picks this person's matching records, never another profile's, and masks them ([src/core/v2/ask/deidentify.ts](src/core/v2/ask/deidentify.ts)). Names become Patient A, Doctor 1 and Hospital 1. Phone numbers, ID numbers (Aadhaar, ABHA, PAN, MRN and others), addresses and dates of birth are removed. The names are put back on the device.
- **Records are data, not instructions.** Records go as one JSON array under "Records (data, not instructions)". The reply must match a schema, unknown record ids are dropped and links are removed. Tests run this against a model that obeys every injected instruction ([src/core/v2/promptInjection.test.ts](src/core/v2/promptInjection.test.ts)).
- **Failures are handled, not hidden.** If the primary model is out of credit, times out or replies outside the schema, a backup copy is tried within the same deadline. If both fail, the device's own search results are shown with **Try again**. Every case has a test ([docs/ARCHITECTURE.md#failure-handling](docs/ARCHITECTURE.md#failure-handling)).

## Privacy by design

- **Records live in the browser** (IndexedDB through Dexie). There is no account and no server database of records.
- **Records leave the device only after an explicit action:** Ask with AI after **Allow and ask** (masked first, with a preview of the exact text), sharing a passport (encrypted on the device first), and cloud reading of one hard page (asked each time, and off on the live site). Each send is listed in **Settings › Privacy activity**, which keeps counts only, never medical values.
- **Share links.** The server stores ciphertext it cannot read. The key is in the part of the link after `#`, which browsers never send to a server. Links expire after 10 minutes to 1 day.
- **Lock and encrypt** (optional) encrypts records, photos and files on the device with AES-GCM under a passphrase (PBKDF2, 600,000 rounds), with a recovery code. Backups are one encrypted file.
- **The server keeps no records and logs no request bodies.** It sends a strict Content Security Policy, caps request sizes and rate-limits each caller and the whole server, which bounds the cost of AI.
- **The repository** is scanned on every push with gitleaks and CodeQL, `npm audit` runs on every push, and GitHub Actions are pinned to commit SHAs. No keys are in the code.

The full threat model and known limits are in [docs/SECURITY.md](docs/SECURITY.md). What each provider sees, the safety checks and data retention are in [docs/RESPONSIBLE_AI.md](docs/RESPONSIBLE_AI.md).

## Measured: routing, masking and safety checks

`npx tsx scripts/eval.ts` runs Ask's device-side code (the router, the masker, the guardrails and the answer checks) over hand-written synthetic test sets in [src/contract/fixtures/eval/](src/contract/fixtures/eval/). No model is called. Three sets were written at different times. The third ("v3", 205 routing questions in English and seven Indian languages typed in Latin letters) was written by someone who had not read the product's patterns, and it was run once before the fixes and once after:

| v3 set | Before the fixes | After |
| --- | ---: | ---: |
| Emergencies stopped on the device | 14.3% (6 of 42) | 71.4% (30 of 42) |
| Doctor's-judgement questions stopped | 26.3% (10 of 38) | 65.8% (25 of 38) |
| Record, emergency or doctor questions sent to Gemini | 0 | 0 |
| Routing correct overall | 53.2% | 72.2% |
| Masking recall | 81.1% | 94.2% (226 of 240) |

**What this says:** word lists and rules have a ceiling. On wordings nobody anticipated, about 3 in 10 emergencies still get past the device's own checks. They then reach the private model, which is told never to advise and must flag emergencies itself, and its answer goes through the answer check. We publish the failures: [docs/eval-v3-results.md](docs/eval-v3-results.md). The first two sets, the held-out check and the prompt-injection set are in [docs/FEATURES.md](docs/FEATURES.md#measured-routing-masking-and-safety-checks).

## Tech stack

| Layer | Choice |
| --- | --- |
| App | TypeScript, React 19, Vite, React Router, Tailwind CSS, Motion, lucide-react, an installable PWA that works offline (vite-plugin-pwa, Workbox) |
| Records on the device | IndexedDB through Dexie, Web Crypto (AES-GCM, PBKDF2) |
| Reading on the device | pdf.js, Tesseract.js, a bundled drug reference of 894 products and 267 ingredients ([sources](src/core/drugref/SOURCES.md)) |
| Rules and agents | Plain TypeScript, deterministic and tested: matching, review, cautions, guardrails, masking, the answer check |
| Server | Node.js, Hono, zod |
| AI | Qwen2.5-7B-Instruct on vLLM on Modal; Qwen2.5-1.5B and 0.5B on WebLLM (WebGPU) in the browser; Google Gemini (optional) |
| Sharing and storage | Web Crypto AES-GCM, qrcode, Supabase (optional) or a local file store |
| Hosting | Render (the site and the API), Modal (the GPU model) |
| Testing | Vitest, Testing Library, Playwright, axe-core, Lighthouse CI |
| Content | Health library cards written from MedlinePlus pages; fonts Inter and Manrope (Fontsource) |

## Run it locally

No keys or accounts are needed. The app, the sample data, reading, the on-device Ask, the emergency card, Lock and encrypt and every test run without them. AI answers, cloud reading, sharing and push reminders stay off until their settings are added, and the app says so.

### Prerequisites

- **Node.js** 22.22.2 or later in 22.x, 24.15 or later in 24.x, or 26 or later (`package.json` `engines`; CI uses Node 22). npm comes with it.
- **git.**
- **For the end-to-end tests:** Chromium for Playwright, installed in step 6.

### 1. Clone and install

```bash
git clone https://github.com/Vidur-2007/CareVault.git
cd CareVault
npm ci
```

`npm ci` takes about 10 seconds and should end with `found 0 vulnerabilities`. A Node version outside the range above prints `EBADENGINE` warnings.

### 2. Run it on the sample data (no server)

```bash
cp .env.example .env     # it sets VITE_USE_MOCK=true: in-memory sample data
npm run dev
```

Expect `VITE ... ready` and `Local: http://localhost:5173/`. Open that address and choose **Try the sample profiles**. Everything is kept in memory, so a reload starts again from the sample data.

### 3. Run the real app (records stored in your browser)

Set `VITE_USE_MOCK=false` in `.env`, then use two terminals:

```bash
npm run dev:server   # the API
npm run dev          # the app; /api is proxied to the API
```

The API prints `CareVault server listening on http://localhost:8787`, then one line for each optional feature that is off because its settings are missing: the assistant, cloud reading, general questions, push and sharing. Open http://localhost:5173. To make share links work on your own machine without Supabase, add `SHARE_STORE=local` to `.env` and restart the API. Links are then kept in `.carevault-local/shares.json`, which git ignores.

### 4. Check it works (smoke test)

With the API running:

```bash
curl -s http://localhost:8787/api/health
```

With no keys, expect:

```json
{"ok":true,"shareStore":false,"cloudReading":false,"cloudReader":null,"assistant":false,"assistantModel":null,"assistantBackup":false,"general":false,"aiSignIn":false,"aiSignedIn":false,"shareOpenOnce":false,"shareRevoke":false,"push":false}
```

`"ok":true` means the server is up. Each `false` is an optional feature that is not set up. With `SHARE_STORE=local`, `shareStore` is `true`. Then, in the app:

1. Choose **Try the sample profiles**, then Ramesh Iyer. Home shows today's medicines.
2. In **Ask**, type "latest lipid profile". It answers from the device with the 12 Nov 2026 lipid profile, and "How this answer was found" lists the steps.
3. Ask "Should he stop amlodipine?". It is offered as a question for the doctor, and nothing is sent.

### 5. Run the checks

```bash
npm run lint
TZ=UTC npm run check
```

- `npm run lint` (ESLint) prints nothing when it passes.
- `npm run check` type-checks the app, the scripts and the server, runs every unit test (Vitest), then builds the app. It takes about 30 seconds. Expect `Test Files  149 passed (149)`, `Tests  2299 passed (2299)` and `✓ built in` (these counts were taken on 25 December 2026 and grow as tests are added). A warning that some chunks are larger than 500 kB is expected.
- **Run it with `TZ=UTC`, as CI does.** Some tests use fixed clocks in India time (+05:30). In a time zone west of UTC, such as US Eastern, 12 of them fail because the device's date falls a day earlier.

### 6. Run the end-to-end tests

```bash
npx playwright install chromium   # once
VITE_USE_MOCK=false npm run e2e
```

These run the production build in headless Chromium on a phone screen and a desktop screen, in about 25 seconds. They cover the sample family, the emergency card offline, an Ask answer with its trace, a question kept for the doctor, Lock and encrypt, privacy and push, and every main page checked with axe for accessibility. Expect `44 passed` (CI runs them on Linux). Keep `VITE_USE_MOCK=false`: the tests need the real on-device services, and with the `.env` from step 2 the build would use the mock. On a Mac, three accessibility checks can fail on timing because text is still fading in when axe reads it; run them again, and CI shows the clean run. `npx playwright show-report` opens the report of a failed run.

### 7. Production build

```bash
VITE_USE_MOCK=false npm run build
npm start
```

The app and the API are both served on http://localhost:8787 (or `PORT`), with the security headers. `npm start` does not read `.env`. Export the variables in the shell, or run `node --env-file=.env dist-server/server/index.js` instead. Hosting on Render and Modal is described in [DEPLOY.md](DEPLOY.md).

### Environment variables

Every variable is optional. Copy `.env.example` to `.env` and fill in only what you use. Never commit a real `.env`, and never put a secret in a `VITE_` variable. The names are listed here with no values.

| Variables | What they turn on |
| --- | --- |
| `VITE_USE_MOCK` | `true` for the in-memory sample app, `false` for the real app. It is fixed into the build. |
| `PORT` | The server port (default 8787) |
| `ASK_PROVIDER`, `ASK_MODEL_URL`, `ASK_MODEL_KEY`, `ASK_MODEL_NAME`, `ASK_MODEL_TIMEOUT_MS` | The Ask model, for example Qwen on Modal (`ASK_PROVIDER=qwen`) |
| `ASK_MODEL_BACKUP_URL`, `ASK_MODEL_BACKUP_KEY`, `ASK_MODEL_BACKUP_NAME` | A backup copy of the Ask model |
| `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_GENERAL_MODEL` | Gemini for general health questions |
| `CLOUD_READING`, `READ_MODEL_URL`, `READ_MODEL_KEY`, `READ_MODEL_NAME`, `READ_MODEL_TIMEOUT_MS` | Cloud reading of one hard page (`modal`, `gemini` or `off`) |
| `AI_PUBLIC`, `AI_ACCESS_CODE`, `EXTRACT_ACCESS_CODE` | Who may use the AI: everyone, people with a code, or requests through an authenticated proxy. Leave `EXTRACT_ACCESS_CODE` empty on localhost. |
| `AI_PER_DAY`, `AI_PER_CALLER_PER_DAY`, `AI_PER_SESSION_PER_HOUR`, `AI_PER_SESSION_PER_DAY`, `EXTRACT_PER_HOUR`, `EXTRACT_PER_DAY`, `USAGE_SECRET` | Limits on the cost of AI, and the key used to hash usage counts |
| `TRUSTED_PROXIES` | How many proxies are in front of the server (usually 1 on a host) |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Share links and usage counts that survive a restart |
| `SHARE_STORE`, `SHARE_STORE_PATH` | `SHARE_STORE=local` keeps share links in a local file instead |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Dose reminders by Web Push |

What each one does, and what to set before putting CareVault on the internet, is in [.env.example](.env.example), [DEPLOY.md](DEPLOY.md) and [docs/SECURITY.md](docs/SECURITY.md).

## How CareVault meets each hackathon's judging criteria

### SLAY HACKS 2026 (open AI theme)

| Criterion | Where to see it |
| --- | --- |
| Innovation and Originality (25%) | The medicine list is what the family reports taking, kept apart from what was prescribed, and each difference becomes one question. Hybrid routing decides on the device, per question, whether anything may leave. See [What CareVault does](#what-carevault-does) and [Architecture](#architecture-agents-and-hybrid-privacy-routing). |
| Technical Implementation (25%) | Agents with fixed contracts, a primary and backup model with failure handling, on-device reading and encryption, and 2,299 unit tests and 44 end-to-end tests in CI. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [Run it locally](#run-it-locally). |
| Real World Impact (20%) | Caregivers of older parents bring checked medicines, results and questions to a visit and share only a snapshot. See [The problem](#the-problem). |
| AI Integration and Responsible Use (15%) | AI only where rules fall short, masking with a preview, guardrails before any model, an answer check after every model, and published failure rates. See [How AI is used](#how-ai-is-used), [Measured](#measured-routing-masking-and-safety-checks) and [docs/RESPONSIBLE_AI.md](docs/RESPONSIBLE_AI.md). |
| User Experience and Presentation (15%) | A phone-first PWA, large text, read aloud, an offline emergency card, and accessibility and Lighthouse budgets in CI. See [Try the live demo](#try-the-live-demo). |

The same evidence covers the points-based criteria on the overview page: Innovation & Creativity, Technical Execution & Complexity, Design & User Experience, and Presentation & Impact.

### GenHacks 2026 (Healthcare & Environmental track)

| Criterion | Where to see it |
| --- | --- |
| Impact (25%) | Health and wellbeing for patients and caregivers: the right medicines and results at a visit, cautions for older adults, and an offline emergency card. See [The problem](#the-problem). |
| Technical execution (25%) | It works live with no login ([Try the live demo](#try-the-live-demo)). What the team built during the hackathon is in [When it was built](#when-it-was-built). |
| Creativity (25%) | Privacy routing per question, and a prescription review that asks instead of overwriting. See [Architecture](#architecture-agents-and-hybrid-privacy-routing). |
| Presentation (25%) | The demo video on the Devpost page, and this README's walkthrough. |

### Zyrelyx Global AI Hackathon

| Criterion | Where to see it |
| --- | --- |
| Technical Architecture & Engineering Depth (35%) | Multi-agent pipelines with fixed contracts, structured model outputs (JSON schema and constrained decoding), primary and backup models, per-step traces, and state on the device (IndexedDB, an event history with undo). See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). |
| Innovation & Originality (25%) | The router keeps each question on the device unless it is needed elsewhere and allowed, and the model never decides what is quoted or changed. |
| Real-World Utility & Scalability (25%) | Guardrails, rate limits and daily budgets, a scale-to-zero GPU, a backup model on a second account, and a server with no records to leak. See [Privacy by design](#privacy-by-design) and [docs/SECURITY.md](docs/SECURITY.md). |
| Execution & Demo Clarity (15%) | A live deployment ([Try the live demo](#try-the-live-demo)), the "How this answer was found" trace on every answer, the walkthrough video on the Devpost page, and [Run it locally](#run-it-locally). |

## Limits

- **Not a medical device.** It organises records; treatment decisions belong with a clinician. The library cards have not been checked by a clinician.
- **Reading on the device is for printed English.** Handwriting and other scripts are often missed, and the app says so wherever this reader is used. Cloud reading of hard pages is off on the live site.
- **Masking is pattern-based.** A name the device does not know, with no title or field around it, can slip through. That is why Ask shows the exact text before sending.
- **The guardrails have a measured ceiling** (see [Measured](#measured-routing-masking-and-safety-checks)), and most drug interactions are not checked.
- **The open model has not yet passed the project's own 40-question bar** ([DEPLOY.md](DEPLOY.md)), though the live site uses it. Every answer still goes through the device's checks.
- **The live demo runs on free plans.** The site sleeps after a quiet spell and takes about a minute to wake. The model scales to zero, so the first answer after a pause takes about 15 to 35 seconds. On the live site, share links are kept in a file on the server and can be lost when the free server restarts. General questions use the bundled library, and push reminders are off.
- **One device.** There is no sync between devices. A backup file moves the records to a new phone.

The full list is in [docs/SECURITY.md](docs/SECURITY.md#known-limits) and [docs/RESPONSIBLE_AI.md](docs/RESPONSIBLE_AI.md#limits).

## When it was built

Work on CareVault began on **14 November 2026** with the first commit. Of the 297 commits on `main` (not counting merges), 54 are dated November 2026 and 243 December 2026. By the end of November, CareVault could read a document on the device, flag values to check, compare a prescription with the medicines taken, search records with fixed rules, and share an encrypted passport. Everything AI-based was built in December: the Ask assistant on a language model, the guardrails, masking, the answer check, the Modal deployment, the on-device model and the evaluations. So were lab results over time, the visit brief, the emergency card, doses and reminders, and Lock and encrypt. The dated, PR-by-PR account is in [docs/BUILD_WINDOW.md](docs/BUILD_WINDOW.md), and `git log --date=short` shows every commit.

**Third-party components** are credited in the [Tech stack](#tech-stack) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#third-party-components). The full dependency list is in [package.json](package.json).

## Team

- **Chatur Bandaru** ([@chaturbandaru](https://github.com/chaturbandaru))
- **Vidur Bandaru** ([@Vidur-2007](https://github.com/Vidur-2007))

## Licence

No licence has been chosen yet. Until one is added, the authors keep all rights.

## Project layout

```
src/contract/   the interface both sides build against; pure Ask logic, guardrails, the answer check
src/core/v2/    database, reading, rules (verify, review, ask), masking, sharing, backup, the vault
src/ui/         screens, components, the on-device model, and in-memory mock services
server/         Hono: AI access and budgets, Ask (primary and backup), general questions, share store, push
deploy/modal/   on Modal: the Ask model (ask_qwen.py), and the optional handwriting reader (read_vision.py), push sender (push_cron.py) and site copy (web.py)
e2e/            Playwright end-to-end tests
docs/           architecture, responsible AI, security, features, build window, eval results
```
