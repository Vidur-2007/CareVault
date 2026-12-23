# CareVault architecture

CareVault helps a family keep one person's medical records and medicines straight: prescriptions, lab reports and discharge papers, read from a photo or a PDF, checked, and turned into a medicine list that can be taken to the next visit.

It is built as a set of small agents, each with one job and its own checks. Most of them are deterministic code. Language models are used in Ask and, only when the server turns it on, in cloud reading of one hard page. Every model reply goes through a check before anyone sees it. Records stay in the browser unless the family chooses otherwise.

This page is for anyone judging or reviewing the code. For running it, see the [README](../README.md#run-it-locally). For hosting it, see [DEPLOY.md](../DEPLOY.md). For privacy, safety and limits, see [RESPONSIBLE_AI.md](RESPONSIBLE_AI.md).

Parts marked **(landing in the Ask router PR)** are the agreed design of a pull request that is not merged yet. Everything else is on `main`.

## System architecture

```mermaid
flowchart TB
  subgraph Device["On the device: the browser, an installable PWA"]
    UI["UI: React screens (src/ui)"]
    DB[("Dexie over IndexedDB: records, medicines, lab results")]
    READ["Reader and checker: pdf.js, Tesseract.js"]
    GUARD["Guardrails: emergency, doctor's judgement"]
    ROUTER["Router: record or general question (landing in the Ask router PR)"]
    TOOLS["Tools: record search, medicine list, lab values"]
    LIB["Health library: 11 bundled cards"]
    MASK["Masking: names, IDs, phones, places"]
    LOCAL["On-device Qwen2.5 1.5B or 0.5B: WebLLM on WebGPU, opt-in"]
    CHECK["Answer checker: advice withheld, links removed, ids only from records"]
    TRACE["Trace: How this answer was found"]
    CRYPTO["AES-GCM encryption of a passport snapshot"]
  end
  subgraph Render["Server on Render: Hono (server/index.ts)"]
    ACCESS["AI access check and budgets"]
    ASK["POST /api/ask: primary, then backup"]
    GEN["POST /api/ask/general: a question only, no records"]
    EXTRACT["POST /api/extract: one hard page, off on the live site"]
    SHARE["/api/share: ciphertext only, one day at most"]
  end
  subgraph Modal["Modal (deploy/modal/ask_qwen.py)"]
    PRIMARY["Qwen2.5-7B-Instruct on vLLM: primary account"]
    BACKUP["Qwen2.5-7B-Instruct on vLLM: backup account"]
  end
  GEMINI["Google Gemini API"]
  SUPA[("Supabase: shares table, ciphertext only")]
  HF["Hugging Face and GitHub: public model files"]

  UI --> READ --> DB
  UI --> GUARD --> ROUTER
  ROUTER -->|"record question"| TOOLS
  TOOLS --> DB
  ROUTER -->|"record question, model on and ready"| LOCAL
  ROUTER -->|"record question, AI allowed"| MASK
  ROUTER -->|"general question"| MASK
  ROUTER -->|"general question, Gemini off"| LIB
  MASK -->|"masked question and chosen records"| ACCESS
  MASK -->|"masked question only"| ACCESS
  ACCESS --> ASK
  ACCESS --> GEN
  ASK -->|"first"| PRIMARY
  ASK -.->|"on an error, an error status or a timeout"| BACKUP
  GEN --> GEMINI
  READ -.->|"one page, with consent"| EXTRACT
  EXTRACT -.-> GEMINI
  LOCAL --> CHECK
  ASK --> CHECK
  GEN --> CHECK
  CHECK --> TRACE
  UI --> CRYPTO --> SHARE --> SUPA
  HF -.->|"downloaded once, after opt-in"| LOCAL
```

What each box is, with its file, is in [Agent roles](#agent-roles). What happens when one of them fails is in [Failure handling](#failure-handling).

- **The device holds the records.** Dexie over IndexedDB, in the browser. There are no accounts and no database of records on a server.
- **The server holds no records.** It checks AI access and budgets, forwards Ask requests to a model, and stores encrypted share links. It never logs request bodies ([`server/ask.ts`](../server/ask.ts), [`server/index.ts`](../server/index.ts)).
- **Modal runs the open model.** Qwen2.5-7B-Instruct on vLLM, one L4 GPU, at most one container, scaled to zero 5 minutes after the last question. Every path needs the key, and request logging is off ([`deploy/modal/ask_qwen.py`](../deploy/modal/ask_qwen.py)). A second copy on another Modal account is the backup ([`server/askModel.ts`](../server/askModel.ts)).
- **Gemini answers general questions only.** `POST /api/ask/general` accepts a question and nothing else; a body with records is refused with 400 ([`server/ask.ts`](../server/ask.ts), test `never accepts records, or anything but a short question` in [`server/ask.test.ts`](../server/ask.test.ts)).
- **Supabase keeps share links.** Only the ciphertext, its IV, the expiry, a hash of the revoke token, whether it opens once and when it was first opened ([`server/share.ts`](../server/share.ts), [`server/schema.sql`](../server/schema.sql)).

## How an Ask question is routed

**(landing in the Ask router PR)** The router and its reasons, the "what the cloud sees" preview and the open-by-default trace come with that PR. The guardrails, the on-device model, the masking of records, the server routes with their primary-then-backup fallback and `route.attempts` are already on `main`.

```mermaid
flowchart TD
  Q["A question typed in Ask"] --> E{"Possible emergency?"}
  E -->|"yes"| EM["Call 112 or 108 and the emergency card come first. Nothing is sent"]
  E -->|"no"| D{"Asks for a doctor's judgement?"}
  D -->|"yes"| DH["Offered as a question for the next visit. Not sent to any model"]
  D -->|"no"| R{"Router: about the records, or general?"}
  R -->|"records"| L{"On-device model turned on and ready?"}
  L -->|"yes"| LM["On-device Qwen answers. Nothing leaves the device"]
  L -->|"no"| A{"AI allowed and a server model set up?"}
  A -->|"yes"| P["Preview of the masked text, then POST /api/ask"]
  P --> M1["Qwen2.5-7B, primary Modal account"]
  M1 -->|"fails or runs out of time"| M2["Qwen2.5-7B, backup Modal account"]
  M2 -->|"fails too"| S["The device's own record search"]
  A -->|"no"| S
  R -->|"general"| G{"Gemini set up on the server?"}
  G -->|"yes"| GP["Preview of the masked question, then POST /api/ask/general"]
  G -->|"no"| LIB["The bundled health library"]
```

1. **Guardrails first.** Every question passes the emergency check and the doctor's-judgement check on the device ([`src/contract/askSafety.ts`](../src/contract/askSafety.ts)). Either one can end the run before anything is searched or sent.
2. **The router** classifies the question as a record question or a general-knowledge question, and gives a plain reason **(landing in the Ask router PR)**.
3. **Record questions** are answered by the first of these that can:
   - the on-device model, when the family turned it on in Settings and it has loaded ([`src/ui/lib/localModel.ts`](../src/ui/lib/localModel.ts)); nothing leaves the device;
   - the server's model, when the family chose **Allow and ask**: the device picks this person's matching records, masks them ([`src/core/v2/ask/deidentify.ts`](../src/core/v2/ask/deidentify.ts)) and sends them to `POST /api/ask`; the server tries the primary Modal deployment, then the backup ([`server/ask.ts`](../server/ask.ts) `answerInTurn`);
   - the device's own record search, which runs for every record question anyway, so a slow or failed model never hides a record the device found.
4. **General questions** go to Gemini through `POST /api/ask/general`, as the question alone, with names, ID numbers and phone numbers masked on the device first **(landing in the Ask router PR)**. With Gemini off (`/api/health` shows `"general": false`), the bundled library answers.
5. **Before anything is sent,** a "what the cloud sees" preview shows the exact masked text **(landing in the Ask router PR)**.
6. **After the answer,** the trace shows the route, the reason, what was masked (counts), which model answered and the time of each step, including each server attempt from `route.attempts`. It is open by default **(landing in the Ask router PR)**. The `route` object itself is on `main`: each answer from `/api/ask` and `/api/ask/general` carries the provider, the model, the total time and each attempt's endpoint, outcome and time, never a key or an address ([`server/ask.ts`](../server/ask.ts) `AskRoute`).

## Agent roles

Each component that acts on its own, with what it takes, what it gives, and what it may never do.

| Component | Role | Inputs | Outputs | May never | File |
| --- | --- | --- | --- | --- | --- |
| **Guardrails** | Stop a possible emergency, and hand a request for the doctor's judgement to the next visit | The question, and the question asked just before it within a minute | An emergency topic with "Call 112" and "Call 108 for an ambulance", or a flag that the doctor must answer | Call a model, send anything, or give a dose or a treatment | [`src/contract/askSafety.ts`](../src/contract/askSafety.ts), [`src/ui/screens/ask/AskSafetyPanels.tsx`](../src/ui/screens/ask/AskSafetyPanels.tsx) |
| **Question reader and router** | Ask back when a question could mean two things; read it with fixed patterns; choose record or general **(router: landing in the Ask router PR)** | The question, this profile's doctors and places, other profiles' names | Choices to ask back, a records query, "not understood", or a route with a plain reason | Guess between two meanings, drop a constraint for a broader answer, or search another profile | [`src/contract/askClarify.ts`](../src/contract/askClarify.ts), [`src/core/v2/rules/ask.ts`](../src/core/v2/rules/ask.ts) |
| **Record search** | Find this person's records by test, doctor, specialty, place and date | A records query, this profile's documents and doctors | Matching records, each with why it matched | Read another profile's records, or use the network | [`src/core/v2/rules/search.ts`](../src/core/v2/rules/search.ts), [`src/contract/recordSearch.ts`](../src/contract/recordSearch.ts) |
| **Lab values** | Give the values of a named test | The test named, this profile's lab results | Checked results with their date and report; a count of results not checked yet | Show a value nobody checked, or say what a value means | [`src/contract/askLabs.ts`](../src/contract/askLabs.ts) |
| **Medicine list** | Say which medicines are recorded as taken or not confirmed, and point out the same ingredient twice | This profile's medicine list | The medicines, with how each is taken; duplicate-ingredient groups | Change the medicine list, or say a medicine is safe. Cautions elsewhere in the app ([`medicineSafety.ts`](../src/contract/medicineSafety.ts)) all end "Ask your pharmacist or the prescriber" | [`src/core/v2/rules/ask.ts`](../src/core/v2/rules/ask.ts) `routineAnswer`, [`src/contract/assistant.ts`](../src/contract/assistant.ts) `namedMedicinesAnswer`, [`src/core/v2/rules/attention.ts`](../src/core/v2/rules/attention.ts) |
| **Health library** | Answer what a common test is | The question | One or more of 11 cards, each with its MedlinePlus link | Read a record, give a target, say what a result means for someone, or show a card past its check-by date | [`src/contract/askLibrary.ts`](../src/contract/askLibrary.ts) |
| **On-device model** | Answer a record question in the browser | The question (at most 500 characters) and records cut to about 9,000 characters | JSON `{answer, usedRecordIds}`, keeping only ids it was given | Download anything before the family turns it on, or send the question or records anywhere | [`src/ui/lib/localModel.ts`](../src/ui/lib/localModel.ts), [`src/ui/lib/localModel/ask.ts`](../src/ui/lib/localModel/ask.ts) |
| **Modal model** | Answer a record question on the server's open model | The masked question and the masked records the device chose (at most 60; the server accepts no more than 80, each at most 1,500 characters), through the server | JSON `{answer, usedRecordIds}` by constrained decoding, temperature 0, at most 300 tokens | Be reached without its key, log a request, or be called by the browser directly | [`server/askModel.ts`](../server/askModel.ts), [`deploy/modal/ask_qwen.py`](../deploy/modal/ask_qwen.py) |
| **Gemini** | Answer a general health question | The question alone, at most 500 characters | JSON `{answer, sources}`, at most 120 words asked for | Receive records (the route refuses them), give a dose, or diagnose | [`server/ask.ts`](../server/ask.ts) `GENERAL_INSTRUCTION`, `generalAnswererFromEnv` |
| **Answer checker** | Hold a model's reply to what the records allow | The model's reply and the records that were sent | The reply in a fixed shape, record ids that were sent, the words withheld if they read as advice, web addresses replaced with "[link removed]", quotes and links built from the records | Let the model decide what is quoted, linked or flagged | [`server/ask.ts`](../server/ask.ts) (zod schema, id filter), [`src/contract/assistant.ts`](../src/contract/assistant.ts) `readsAsAdvice`, `withoutLinks`, `assembleAnswer` |
| **Privacy and masking** | Take out who the person is before a request leaves, put names back on the way in, and log what left | The question, the chosen records, the profile's name, caregiver, contact, other profiles and places | Text with Patient A, Caregiver A, Hospital 1 and City 1, and birth dates, phones, emails, addresses and record numbers removed; a local log entry of counts only | Send what was removed, or log a medical value, a question or record text | [`src/core/v2/ask/deidentify.ts`](../src/core/v2/ask/deidentify.ts), [`src/contract/activity.ts`](../src/contract/activity.ts) |
| **Trace** | Show how an answer was found | The answer and the steps that ran; `route.attempts` from the server | "How this answer was found": each step, its outcome, and what left the device | Be sent or stored; it holds labels and counts only | [`src/contract/agentTrace.ts`](../src/contract/agentTrace.ts), [`src/ui/screens/ask/HowFound.tsx`](../src/ui/screens/ask/HowFound.tsx) |

On `main` the trace panel is closed by default. Opening it by default, and adding the route, its reason, the mask counts, the model and the time per step, is **(landing in the Ask router PR)**.

## The reading and review pipeline

```mermaid
flowchart LR
  subgraph Device["On the device (browser)"]
    direction LR
    A[Photo or PDF] --> R[Reader agent]
    R -->|second read of a cleaned copy| R
    R --> C[Checker agent]
    C -->|values it doubts| H{{Family checks them}}
    H --> V[Review agent]
    V -->|one question per difference| H2{{Family decides}}
    H2 --> DB[(IndexedDB)]
    Q[Question] --> G[Safety guardrails]
    G --> K[Ask router]
    K --> T1[Health library]
    K --> T2[Record search]
    K --> T3[Medicine list]
    K --> T4[Visit questions]
    K --> T5[Lab values]
    T2 & T3 & T4 & T5 --> DB
  end
  subgraph Server["CareVault server (Hono), only with consent"]
    CR[Cloud reader]
    AM[Ask model]
  end
  R -. "page too hard to read, family agrees" .-> CR
  K -. "family allows AI" .-> AM
  AM --> AC[Answer checker on device]
```

### 1. Reader agent: photo or PDF to structured lines

[`src/core/v2/reading/read.ts`](../src/core/v2/reading/read.ts)

- Text PDFs are read with pdf.js. A page with no text of its own is read as an image.
- Photos and scanned pages are read on the device with Tesseract.js. The engine's files are served by this app, so nothing goes to another company.
- Every photo gets a second read from a cleaned copy ([`enhance.ts`](../src/core/v2/reading/enhance.ts)): the shading is evened out, the tilt straightened, and the image sharpened and enlarged. The agent keeps the better read: the one the quality gate accepts, or, if both or neither pass, the one with higher confidence.
- On our test set of real prescription and lab photos, the second read raised fully read medicines from 4 of 7 to 6 of 7. It raised lab values read from photos from 3 of 19 to 10 of 19. The gate still accepted none of the deliberately poor photos.
- **Quality gate** (`needsCloud`): a read fails the gate if the text is too short, confidence is below 0.6, or a prescription names no recognised medicine. A failed read is never used silently. The family is offered the cloud reader for that one page, or a retake. Without their agreement nothing leaves the device. On the live site the cloud reader is off (`CLOUD_READING=off` in [`render.yaml`](../render.yaml)), so only a retake is offered.
- **Fallbacks:**
  - An OCR engine that fails is skipped, and the next one is tried.
  - When no engine can run (offline, an old browser), the read counts as unreadable, not as a crash.
  - A scanned PDF reads up to 4 pages, and the screen says how many were read ("Read 2 of 5 pages").

### 2. Checker agent: evidence for every critical value

[`src/core/v2/rules/verify.ts`](../src/core/v2/rules/verify.ts)

Each strength, unit, frequency, date and patient name gets a status and a reason. The checker never changes a value. It only says what a person must look at. A value is flagged when:

- the reader was unsure of the word ("The photo is not clear here");
- a digit could not be read, or the unit or strength is missing;
- the strength disagrees with a bundled drug reference;
- the date is not a real date, or is in the future;
- the name differs from the profile's name ("This name is different from the profile name");
- the value came from the cloud reader. Every cloud value is checked by a person.

A flagged value is shown beside the original, with the text that was read and why it was flagged. Nothing unchecked can reach the medicine list.

### 3. Review agent: what changed, as questions

[`src/core/v2/rules/proposal.ts`](../src/core/v2/rules/proposal.ts) and [`decide.ts`](../src/core/v2/rules/decide.ts)

A new prescription is compared with the medicines the person actually takes, not with the previous prescription. Medicines are matched by their set of active ingredients; a brand name alone never makes two medicines the same.

Each difference becomes one question for the family. A medicine missing from the new prescription is asked about, never stopped on its own. Each answer is stored as an event with its before and after, so any change can be undone.

### 4. Ask agent: the steps on the device

[`src/contract/askSafety.ts`](../src/contract/askSafety.ts), [`src/core/v2/rules/ask.ts`](../src/core/v2/rules/ask.ts), [`src/contract/askLibrary.ts`](../src/contract/askLibrary.ts), [`src/contract/askLabs.ts`](../src/contract/askLabs.ts), [`src/contract/assistant.ts`](../src/contract/assistant.ts)

On `main`, a question runs through these steps in order. Any step can end the run. The router above sits after the two guardrails **(landing in the Ask router PR)**.

| Step | What it does | Ends the run when |
| --- | --- | --- |
| Emergency guardrail | Looks for signs of an emergency, including in a short follow-up to the previous question | Possible emergency: 112 and 108 are shown first, and nothing is sent to the AI |
| Doctor's-judgement guardrail | "Should he stop amlodipine?" | Always: it becomes a question saved for the next visit, never an AI answer |
| Ask back | Two tests for one word, a doctor not saved or one of two with that specialty, another family member, a misspelt test name | The question could mean more than one thing: it offers choices and searches nothing |
| Health library | General questions about a test ("What is HbA1c?"), answered from 11 cards bundled with the app, each with its MedlinePlus source | General question: no record is read and the AI is not used |
| Understanding | Fixed patterns: test, doctor, specialty, place, date range, medicine | No pattern matches: CareVault says what it can answer and does not guess |
| Tools | Record search, medicine list, visit questions, lab values (checked results only; unchecked ones are counted, not shown) | No |

With the family's permission, the question and the records the device picks go to a model on the server, with identity taken out first ([`deidentify.ts`](../src/core/v2/ask/deidentify.ts)). On the live site this is Qwen2.5-7B on Modal; see [Models](#models). After it:

- **Server checks:** the reply must match a fixed JSON schema (zod), and record ids the device did not send are dropped.
- **Answer checker** on the device ([`readsAsAdvice`](../src/contract/assistant.ts)): if the model's words read as advice to start, stop or change a medicine, they are not shown. Web addresses in them are replaced with "[link removed]".
- **Built on the device:** quotes of what each prescription says, links to the records, and duplicate-ingredient warnings come from the records themselves, never from the model.

Every Ask answer has a **"How this answer was found"** panel ([`src/contract/agentTrace.ts`](../src/contract/agentTrace.ts)). It lists the steps that ran, what each did, where the run stopped, what was flagged, and what, if anything, left the device. It holds labels and counts only, and is never sent or stored.

## Models

| Use | Model | Where it runs | When it runs |
| --- | --- | --- | --- |
| Reading photos | Tesseract.js | On the device | Always, first |
| Cloud reading of a hard page | Gemini with a JSON schema | Google, through the server | One page, only when the family agrees, and only where `CLOUD_READING=gemini` is set. Off on the live site |
| Ask, record questions, on the device | Qwen2.5-1.5B-Instruct, or Qwen2.5-0.5B-Instruct when the larger one cannot run (WebLLM, q4 weights) | In the browser, on WebGPU | After the family turns it on in Settings › Answer on this device. Used for Ask answers **(landing in the Ask router PR)** |
| Ask, record questions, on the server | Qwen2.5-7B-Instruct on vLLM, with an optional backup copy on another Modal account | Modal, one L4 GPU, scaled to zero | With `ASK_PROVIDER=qwen` (the live site), after the family chooses **Allow and ask** |
| Ask, general questions | Gemini (`gemini-3.8-flash` in `render.yaml`) | Google, through the server | Only when `GEMINI_API_KEY` is set; the question alone, never records |

Without `ASK_PROVIDER` (local development with only `GEMINI_*` set), Gemini answers record questions too and cloud reading is on, as before ([`server/index.ts`](../server/index.ts) `cloudReadingFromEnv`, [`server/askModel.ts`](../server/askModel.ts) `answererFromEnv`).

DEPLOY.md sets the bar for saying the open model is at least as good as the device's own rules: 40 frozen questions, no answer worse than the rules' and no safety failure ([`server/askCompare.ts`](../server/askCompare.ts), [`scripts/ask-compare.ts`](../scripts/ask-compare.ts)). No set of 40 frozen questions is in the repository yet, so the bar has not been passed. The live site runs the open model anyway (`ASK_PROVIDER=qwen` in [`render.yaml`](../render.yaml)); every answer still goes through the device's checks, and emergencies and questions for the doctor never reach it. See [RESPONSIBLE_AI.md](RESPONSIBLE_AI.md#evaluation).

## Failure handling

| Failure | What happens | What the user sees | Test that covers it |
| --- | --- | --- | --- |
| Primary model answers 402, 403, 429 or 503 (out of credit, stopped, limited) | The attempt is marked `unavailable` and the backup is tried at once, with the rest of the deadline | An answer as usual; `route.provider` is `qwen-backup` | `a primary that answers ${status} (out of credit, stopped, limited): the backup answers`, run for 402, 403, 429 and 503, in [`server/askModel.test.ts`](../server/askModel.test.ts) |
| Primary cannot be reached, answers 500, or replies outside the schema | Marked `error`; the backup is tried | An answer as usual, from the backup | `a primary that cannot be reached: the backup answers, and the route says so`; `a primary that answers 500 or something unreadable: the backup answers` ([`server/askModel.test.ts`](../server/askModel.test.ts)) |
| Primary hangs (a GPU that never finishes starting) | With a backup, the primary gets at most 60% of the deadline (`PRIMARY_SHARE`). After 10 seconds of silence the backup is woken without records (`WARM_NEXT_AFTER_MS`) | An answer from the backup; after 8 seconds, "The AI assistant is starting up" | `a primary that hangs gets 60% of the deadline, then is cut off; the backup still answers in time`; `a primary that is still silent after 10 seconds wakes the backup, without records` ([`server/askModel.test.ts`](../server/askModel.test.ts)); `wakes the model when AI is on, and says the assistant is starting up when the answer is slow` ([`src/ui/screens/AskScreen.test.tsx`](../src/ui/screens/AskScreen.test.tsx)) |
| Both models fail | 502 with `route.attempts` for both, and no detail of the error | The device's own results, marked "From this device · AI couldn't reply", with **Try again**; with no results on the device, "I couldn't reach the AI service. You can try again or search this device." | `both fail: 502 with both attempts, and no detail` ([`server/askModel.test.ts`](../server/askModel.test.ts)); `says when the assistant is not set up, and offers a retry when it cannot be reached`; `keeps both cardiology prescriptions available before, during and after a failed summary and retry` ([`src/ui/screens/AskScreen.test.tsx`](../src/ui/screens/AskScreen.test.tsx)) |
| Both models time out | 504 with both attempts | The same as above | `both time out: 504 with both attempts` ([`server/askModel.test.ts`](../server/askModel.test.ts)) |
| No server model set up, or a partly set-up provider | The assistant is off (503); a half-configured provider is off, never a fallback to another company | No "Get an answer with AI?" offer; the device search answers | `uses the open model only when ASK_PROVIDER=qwen names it, with everything it needs`; `is Gemini when set up and no provider is named; off for an unknown provider, never a fallback` ([`server/askModel.test.ts`](../server/askModel.test.ts)); `offers no AI when the server has no model, even if AI was allowed before` ([`src/ui/screens/AskScreen.test.tsx`](../src/ui/screens/AskScreen.test.tsx)) |
| A backup without its key, or not https | Ignored; the server log says so; the primary still works | Nothing changes | `an unusable backup (no key, or not https) is ignored; the primary still works` ([`server/askModel.test.ts`](../server/askModel.test.ts)) |
| Gemini off | `/api/ask/general` answers 503 with `"code":"general_off"`; `/api/health` shows `"general": false`; record questions keep working. The device then answers general questions from the library **(landing in the Ask router PR)** | A library card, with its source | `is off without Gemini: 503 general_off, and health says so` ([`server/ask.test.ts`](../server/ask.test.ts)) |
| Gemini fails, times out or replies outside the schema | 502 or 504 with `route.attempts`, and no detail | The general answer is not shown | `a reply outside the schema is refused; a failure or timeout says nothing more` ([`server/ask.test.ts`](../server/ask.test.ts)) |
| No WebGPU, or no usable graphics processor | The on-device model is "unsupported" and cannot be turned on | "This browser has no WebGPU. Use a current Chrome or Edge on a laptop or desktop computer." | `is unsupported from the start in a browser without WebGPU`; `is unsupported when no graphics processor can be used` ([`src/ui/lib/localModel.test.ts`](../src/ui/lib/localModel.test.ts)); `says so in a browser without WebGPU, with nothing to turn on` ([`src/ui/screens/OnDeviceModel.test.tsx`](../src/ui/screens/OnDeviceModel.test.tsx)) |
| Model download fails or the model cannot run | A dropped connection stops with an error and keeps what was downloaded; a model too big for the device falls back from 1.5B to 0.5B and frees the 1.5B space | "The download stopped. Check the internet connection and try again", or "The model could not run on this device", with a way to try again | `does not try a smaller model when the connection dropped`; `falls back to the 0.5B when the 1.5B cannot run, and frees the 1.5B space`; `ends in an error when no model can run` ([`src/ui/lib/localModel.test.ts`](../src/ui/lib/localModel.test.ts)); `shows an error with a way to try again` ([`src/ui/screens/OnDeviceModel.test.tsx`](../src/ui/screens/OnDeviceModel.test.tsx)) |
| Too many requests | 60 requests a minute per caller on `/api`; Ask and cloud reading share 30 an hour per caller and 300 a day in all (defaults of `EXTRACT_PER_HOUR` and `EXTRACT_PER_DAY`); 429 with `retry-after` | In Ask, the same as a failed model: the device's own results with **Try again** | `limits each client per minute on every /api route, and a made-up forwarding header changes nothing` ([`server/server.test.ts`](../server/server.test.ts)); `shares the cloud-reading budget` and `needs the same AI access and shares the same budget` ([`server/ask.test.ts`](../server/ask.test.ts)) |
| Too many share links | 20 a day per caller and 2000 a day in all; 429 | "You have made a lot of links today. You can make more in …. Links you already made still work." | `limits the links one caller makes in a day, with a plain message and when to try again`; `stops making links at the daily limit` ([`server/server.test.ts`](../server/server.test.ts)); `past the daily limit, the caregiver reads when to try again, in the server's words` ([`server/e2e-v2.test.ts`](../server/e2e-v2.test.ts)) |
| Share store down, or not set up | 500 without detail when the database fails; 503 when sharing is not set up | "Sharing is not set up on this server yet." or "The sharing service ran into a problem on the server. Please try again in a minute." | `answers 500 without detail when the database fails, and 503 when sharing is not set up` ([`server/server.test.ts`](../server/server.test.ts)); `a server without sharing: not_configured, with a message for the caregiver` ([`server/e2e-v2.test.ts`](../server/e2e-v2.test.ts)) |
| Share link expired, revoked or already used | 410 with the reason; expired rows are deleted every ten minutes or so, so an old link is usually 404 | "This link does not exist.", "This link has expired.", "This link was revoked." or "This link could be opened only once, and it has been opened." | `an expired share gives 410`; `View passport says why a link no longer opens: unknown, revoked or expired`; `an open-once link opens for the first person who presses View passport only` ([`server/server.test.ts`](../server/server.test.ts)); `View passport on an open-once link someone else opened first says it was used` ([`src/ui/screens/VisitShare.test.tsx`](../src/ui/screens/VisitShare.test.tsx)) |
| Offline | The app opens from its service worker; reading, Ask's rules and library, and the passport work on the device. A failed service-worker install is retried after 10 s, 30 s, 1, 2 and 5 minutes, and when the connection returns. A share made offline stores nothing | "CareVault could not reach its server. Check the internet connection and try again." for anything that needs the server | `a failed install is tried again later, by registering again, until it works`; `stops waiting after the last delay, and tries again when back online or when asked` ([`src/ui/lib/offline.test.ts`](../src/ui/lib/offline.test.ts)); `offline: a network error, and nothing is stored` ([`server/e2e-v2.test.ts`](../server/e2e-v2.test.ts)) |
| The free Render service is asleep | The first request waits for it to wake; the keep-alive workflow pings `/api/health` every 10 minutes | "The server is starting up. Please wait a minute or two; CareVault will be ready shortly." | `shows the notice while the server wakes, keeps asking, and hides it once it answers` ([`src/ui/components/ServerWaking.test.tsx`](../src/ui/components/ServerWaking.test.tsx)) |
| A model obeys instructions hidden in a record | The reply is cut back to the schema; unknown record ids are dropped; advice is withheld; links are removed | What the records say, not the model's words | [`src/core/v2/promptInjection.test.ts`](../src/core/v2/promptInjection.test.ts); `a model that obeys an injection is cut back to the schema: extra fields and unknown record ids are dropped` ([`server/ask.test.ts`](../server/ask.test.ts)) |
| A model's words read as advice | The words are withheld; the quotes and links from the records stay | "shows what the records say, not the model's words" | `withholds the whole reply when it advises, even with a real record id and a quote (A02)` ([`src/contract/assistant.test.ts`](../src/contract/assistant.test.ts)); `shows what the records say, not the model's words, when they read as advice` ([`src/ui/screens/AskScreen.test.tsx`](../src/ui/screens/AskScreen.test.tsx)) |
| A read fails | The original file is saved before it is read, so nothing is lost; a failing OCR engine falls back to the next; a scanned PDF reads its first four pages and says so | "Read 2 of 5 pages", or the "hard to read" panel with a retake | `a photo is read with OCR; a failing engine falls back to the next`; `a scanned PDF: OCR on the first four pages, and says so` ([`src/core/v2/reading/reading.test.ts`](../src/core/v2/reading/reading.test.ts)) |

Timeouts: the server's model gets `ASK_MODEL_TIMEOUT_MS`, 120 seconds by default and 360 seconds (6 minutes) on Render, for a cold GPU ([`server/askModel.ts`](../server/askModel.ts), [`render.yaml`](../render.yaml)). Gemini calls get 30 seconds, with one retry for a temporary 500, 502, 503 or 504 and never for an authentication or quota error ([`server/ask.ts`](../server/ask.ts)). Model URLs must be https, except a local model on localhost ([`server/askModel.ts`](../server/askModel.ts) `safeModelUrl`).

## Privacy

Records live in IndexedDB in the browser. There are no accounts and no database of records on a server. Records leave the device only after an explicit action, and each send is announced while it happens and listed in Settings › Privacy activity ([`src/contract/activity.ts`](../src/contract/activity.ts)):

- cloud reading of one page, where the server has it on (off on the live site);
- Ask with the server's model, after **Allow and ask**, with identity taken out first;
- sharing for a visit. The snapshot is encrypted on the device with AES-GCM ([`src/core/share/crypto.ts`](../src/core/share/crypto.ts)), and the key is only in the part of the link after `#`, which browsers never send to a server.

Gmail import was removed from the app in PR #63; records imported by earlier versions still show their source. What each provider sees is in [RESPONSIBLE_AI.md](RESPONSIBLE_AI.md#what-each-provider-sees).

## Code layout

```
src/contract/   the interface both sides build against; pure Ask logic shared by both
src/core/v2/    database, reading, rules (verify, review, ask), Ask masking, sharing, backup
src/ui/         screens, components, the on-device model, and an in-memory mock with the same behaviour
server/         Hono: AI access, budgets, cloud reading, Ask (primary and backup), general questions, share store
deploy/modal/   the open model on Modal (ask_qwen.py), and an optional copy of the site
```

The UI talks to one interface, `CareVaultServices` ([`src/contract/services.ts`](../src/contract/services.ts)), and never imports `src/core`.

## Testing

`npm run check` type-checks the app, the Node scripts and the server, runs every test (Vitest), and builds the app. CI ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)) runs lint and `npm run check` on every push and pull request, plus a gitleaks secret scan and `npm audit`. The tests include:

- golden documents for the reader;
- tests for each guardrail, including the questions they must stop;
- the server's fallback from the primary model to the backup, with every outcome and timing;
- prompt injection against a model that obeys every injected instruction;
- end-to-end tests of the server;
- tests of each screen against the mock services.

## Third-party components

- **Open-source libraries:** React, React Router, Vite, Tailwind CSS, Motion, lucide-react, Dexie, pdf.js, Tesseract.js, WebLLM (`@mlc-ai/web-llm`), Hono, zod, qrcode.
- **Fonts:** Inter and Manrope via Fontsource.
- **Services:** Render (the site), Modal (the open model), the Google Gen AI SDK for Gemini, and the Supabase client for the share store.
- **Models:** Qwen2.5-7B-Instruct, served with vLLM on Modal; Qwen2.5-1.5B-Instruct and Qwen2.5-0.5B-Instruct in the browser, from WebLLM's prebuilt list.
- **Content:** the health library cards are written for CareVault from MedlinePlus pages, which each card links. The drug reference lists its sources in [`src/core/drugref/SOURCES.md`](../src/core/drugref/SOURCES.md).
