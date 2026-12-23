# What was built, and when

This is a plain account, from the git history, of what was built before December 2026 and what was built in December 2026. Work on CareVault began on **14 November 2026**, with the first commit (`fa37bf0`, "chore: scaffold, contract and fixtures"). It did not start in December.

Dates are author dates as `git log --date=short` prints them, in each author's own time zone. PR numbers come from the merge commits on `main`. To check any line:

```sh
git log --date=short --format='%ad %h %an %s'
git log --merges --date=short --format='%ad %h %s'
```

## In numbers

| | Before December (14 to 30 November) | December (10 to 22 December) |
| --- | --- | --- |
| Commits, not counting merges | 54 | 77, 6 of them from Dependabot (two of those carry the date 23 December, in UTC) |
| Pull requests merged to `main` | #1, #2, #3 | #4 to #41, #43 to #58, and #63 to #67 (no merge commit for #42 or #59 to #62) |
| Test files on `main` at the end | 52 (after PR #3, `9ba9fc6`, 26 November) | 98 (`bdb8a9b`, 22 December) |

`git diff --shortstat 9ba9fc6 bdb8a9b -- . ':!package-lock.json'` gives 407 files changed, 42,893 insertions and 12,602 deletions between `main` at the end of November and `main` now.

Commits by author over the whole history: chaturbandaru 97, Vidur-2007 28, dependabot[bot] 6.

## Before December: the foundation

Built from 14 to 30 November. Most of the app's core was in place by 26 November.

| Dates | What was built | How it reached `main` |
| --- | --- | --- |
| 14 Nov | Scaffold, service contract and fixtures; design system, shell and mock services; first local database, rules engine with a golden test, services, document reading and the drug reference; the server with encrypted sharing (`server/share.ts`, `src/core/share/crypto.ts`), cloud reading (`server/extract.ts`) and backup; Gmail import (a first version) | The core commits directly on `main`; the UI commits in PR #1 (18 Nov) |
| 18 Nov | UI screens against the contract: medicines and scan flow, records vault and timeline, visit, passport and sharing, settings, PWA and accessibility | PR #1 (18 Nov) |
| 19 to 23 Nov | The v2 build specification and contract (committed directly on `main`, 19 Nov). Version 2 of the core: storage v2 with migration from v1 (`src/core/v2/db/schema.ts`); backup v2; documents and prescribers; the reader with field evidence and the checker (`src/core/v2/reading/read.ts`, `src/core/v2/rules/verify.ts`); the reported routine and the contextual review of a prescription (`proposal.ts`, `decide.ts`); attention items, record search and the rule-based Ask (`src/core/v2/rules/search.ts`, `src/core/v2/rules/ask.ts`); passport, snapshots, sharing and visits; an OCR benchmark harness; server and deployment setup; answers to the UI's contract requests | PR #3 (26 Nov) |
| 23 Nov | UI for version 2: shell and navigation, records and search, adding a record and checking its values, passport and routine, the prescription review, snapshots, print and share, Ask, home and settings, accessibility, README and screenshots | PR #2 (26 Nov) |
| 30 Nov | Removal of the v1 code, the `medicine_pack` record kind, and a local share store for running without Supabase | PR #4 (merged 10 Dec) |

So before December CareVault could already read a photo or PDF on the device, flag doubtful values for a person to check, compare a prescription with the medicines actually taken, keep everything in IndexedDB, search the records with fixed rules, and share an encrypted passport snapshot by QR.

## December: what was built

### 10 to 17 December: record features and server hardening

| Date | What | PR |
| --- | --- | --- |
| 10 Dec | Lab results over time, visit brief, emergency card and record completeness | #5 |
| 10 Dec | Compare prescriptions, medical journey, possible conflicts, own-baseline results, second-opinion package and glossary | #6 |
| 10 Dec | Choose a profile on each visit | #7 |
| 10 to 11 Dec (merged 12 Dec) | Server: access code and budgets for cloud reading, trusted proxies, security headers, expired shares deleted; safer reading and ownership | #8 |
| 12 Dec (merged 14 Dec) | **The Ask assistant on a language model**: answers from the records the device sends (`server/ask.ts`, `src/contract/assistant.ts`); weekly medicine times and why a medicine was prescribed | #9 |
| 14 Dec (merged 16 Dec) | Week grid as a calendar week | #10 |
| 14 Dec (merged 16 Dec) | Share with QR becomes a visit share for a doctor, with the chosen reports | #11 |
| 17 Dec | Home leads with today's medicines; blood group and allergies in the Passport header | #12, #13 |

### 19 December: reading fixes and the Ask guardrails

| What | PR |
| --- | --- |
| Reading: lab flags and footnotes, report dates, patient names, units with thousands commas, values printed as a limit, Indian brands, CT reports, facility names, medicines on discharge | #15 to #21 |
| New look; Ask shows the assistant as a reply, with AI access checked on the server (`server/aiAccess.ts`) | #14 |
| **Emergency and doctor's-judgement guardrails** (`src/contract/askSafety.ts`) | #22 |
| **Ask back instead of guessing** (`src/contract/askClarify.ts`) | #23 |
| **Lab values in Ask**, checked results only (`src/contract/askLabs.ts`) | #24 |

### 21 December: the open model and the trace

| What | PR |
| --- | --- |
| The Ask question stays on screen only; personal values go to the doctor | #25 |
| **The bundled health library** (`src/contract/askLibrary.ts`) | #26 |
| A second read of each photo from a cleaned copy (`src/core/v2/reading/enhance.ts`) | #27 |
| **Qwen on Modal**, scaled to zero and key-guarded, and the 40-question comparison (`server/askModel.ts`, `deploy/modal/ask_qwen.py`, `scripts/ask-compare.ts`) | #28 |
| **"How this answer was found"** trace (`src/contract/agentTrace.ts`) | #29 |

### 22 December: deployment, privacy, safety and the model router on the server

| What | PR |
| --- | --- |
| The site on Render's free plan with the model on Modal; share links in Supabase; AI access code; AI for every visitor with an early model wake-up; a 6-minute cold-start timeout; deploys after each merge | #30 to #35 |
| CI: secret scan, `npm audit`, Dependabot | #36, and Dependabot updates #37 to #41, #43, #58 |
| **Identity taken out before the model sees a request** (`src/core/v2/ask/deidentify.ts`) | #44 |
| Safety findings: allergy check, every finding on Conflicts | #45 |
| Offline: a failed service-worker install is retried | #46 |
| **Prompt-injection tests**; links in the model's words are removed | #47 |
| Share links of 10, 30 or 60 minutes, open-once, opened time | #48 |
| App lock | #49 |
| Privacy activity: a local log of what left the device (`src/contract/activity.ts`) | #50 |
| Medicine list of 894 products and 267 ingredients | #51 |
| Notice for the English-only reader | #52 |
| **Medicine cautions**: same kind, high-risk pairs, older adults, kidney function (`src/contract/medicineSafety.ts`) | #53 |
| Discharge mode | #54 |
| Doses and refills | #55 |
| Large text and read aloud | #56 |
| FHIR R4 export (`src/contract/fhir.ts`) | #57 |
| Gmail import removed from the app | #63 |
| **Backup model on a second Modal account, general questions on Gemini, route metadata** (`server/askModel.ts`, `server/ask.ts`) | #64 |
| Share links one day at most, a daily limit per caller, expired rows deleted | #65 |
| **On-device answers with Qwen through WebLLM**, opt-in from Settings (`src/ui/lib/localModel.ts`) | #66 |
| Model cold starts from a GPU memory snapshot | #67 |

Still open at the time of writing: the Ask router pull request, which routes each question to the on-device model, the server's model, Gemini or the library, with a preview and an open trace. See [ARCHITECTURE.md](ARCHITECTURE.md#how-an-ask-question-is-routed).

## In short

- **Before December:** the app itself. On-device reading and checking, the prescription review, the local database, the rule-based record search and Ask, the passport, encrypted sharing, backup and the first server.
- **In December:** everything that uses a language model, and most of what makes it safe. The Ask assistant on a model (12 December), the guardrails, ask-back and lab values (19 December), the library, the open model on Modal, the comparison script and the trace (21 December), and masking, prompt-injection tests, medicine cautions, the backup model, general questions on Gemini, the on-device model, deployment on Render and the share-link limits (22 December). Also in December: lab results over time, the visit brief, the emergency card, discharge mode, doses, app lock, privacy activity and FHIR export.
