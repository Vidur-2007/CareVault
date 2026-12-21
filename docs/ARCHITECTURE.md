# CareVault architecture

CareVault helps a family keep one person's medical records and medicines straight: prescriptions, lab reports and discharge papers, read from a photo or a PDF, checked, and turned into a medicine list that can be taken to the next visit.

It is built as a set of small agents, each with one job and its own checks. Most of them are deterministic code. A language model is used in two places only, and in both its output goes through a guardrail before anyone sees it. Records stay in the browser unless the family chooses otherwise.

This page is for anyone judging or reviewing the code. For running it, see the [README](../README.md#run-it-locally). For hosting it, see [DEPLOY.md](../DEPLOY.md).

## The pipeline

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
- **Quality gate** (`needsCloud`): a read fails the gate if the text is too short, confidence is below 0.6, or a prescription names no recognised medicine. A failed read is never used silently. The family is offered the cloud reader for that one page, or a retake. Without their agreement nothing leaves the device.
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

### 4. Ask agent: a router with tools and guardrails

[`src/contract/askSafety.ts`](../src/contract/askSafety.ts), [`src/core/v2/rules/ask.ts`](../src/core/v2/rules/ask.ts), [`src/contract/askLibrary.ts`](../src/contract/askLibrary.ts), [`src/contract/askLabs.ts`](../src/contract/askLabs.ts), [`src/contract/assistant.ts`](../src/contract/assistant.ts)

A question runs through these steps in order. Any step can end the run.

| Step | What it does | Ends the run when |
| --- | --- | --- |
| Emergency guardrail | Looks for signs of an emergency, including in a short follow-up to the previous question | Possible emergency: the emergency numbers are shown first, and nothing is sent to the AI |
| Doctor's-judgement guardrail | "Should he stop amlodipine?" | Always: it becomes a question saved for the next visit, never an AI answer |
| Ask back | Two tests for one word, a doctor not saved or one of two with that specialty, another family member, a misspelt test name | The question could mean more than one thing: it offers choices and searches nothing |
| Health library | General questions about a test ("What is HbA1c?"), answered from 11 cards bundled with the app, each with its MedlinePlus source | General question: no record is read and the AI is not used |
| Understanding | Fixed patterns: test, doctor, specialty, place, date range, medicine | No pattern matches: CareVault says what it can answer and does not guess |
| Tools | Record search, medicine list, visit questions, lab values (checked results only; unchecked ones are counted, not shown) | No |

With the family's permission, the question and the records the device picks go to a model on the server. This is Google Gemini or an open Qwen model; see [Models](#models). After it:

- **Server checks:** the reply must match a fixed JSON schema (zod), and record ids the device did not send are dropped.
- **Answer checker** on the device ([`readsAsAdvice`](../src/contract/assistant.ts)): if the model's words read as advice to start, stop or change a medicine, they are not shown.
- **Built on the device:** quotes of what each prescription says, links to the records, and duplicate-ingredient warnings come from the records themselves, never from the model.

Every Ask answer has a **"How this answer was found"** panel ([`src/contract/agentTrace.ts`](../src/contract/agentTrace.ts)). It lists the steps that ran, what each did, where the run stopped, what was flagged, and what, if anything, left the device. It holds labels and counts only, and is never sent or stored.

## Models

| Use | Default | Open, self-hosted option | When it runs |
| --- | --- | --- | --- |
| Reading photos | Tesseract.js on the device | — | Always, first |
| Cloud reading of a hard page | Gemini with a JSON schema | — | One page, only when the family agrees |
| Ask | Gemini with a JSON schema | Qwen2.5-7B-Instruct on vLLM, on Modal, scaled to zero ([`deploy/modal/ask_qwen.py`](../deploy/modal/ask_qwen.py)) | Only when the family allows AI |

The open model replaces Gemini only once it passes a fixed bar: 40 frozen questions with no answer worse than before and no safety failure ([`server/askCompare.ts`](../server/askCompare.ts), [`scripts/ask-compare.ts`](../scripts/ask-compare.ts)).

## Failure handling

- **Rate limits:**
  - 60 requests a minute per caller;
  - cloud reading: 30 pages an hour per caller and 300 a day in all;
  - 2000 share links a day;
  - a usage budget for the Ask model. When a budget is spent, the server replies 429 with a plain message.
- **Timeouts:** the Ask model has 120 seconds by default (`ASK_MODEL_TIMEOUT_MS`). When the model cannot be reached, the screen says so, offers a retry and shows the device's own search results. A slow or failed AI answer never hides a record the device found.
- **Model not set up:** 503 from the server, and the app says the assistant is not set up. A partly configured provider turns the assistant off rather than guessing.
- **Model URLs:** https only, except for a local model on localhost.
- **Saving:** the original file is saved before it is read, so a failed read loses nothing.

## Privacy

Records live in IndexedDB in the browser. There are no accounts and no database of records on a server. Records leave the device only in the four cases in the [README](../README.md#privacy-by-design). Each case needs an explicit action and is announced while it happens:

- cloud reading of one page;
- the Ask model;
- read-only Gmail import, straight from the browser to Google;
- sharing for a visit. The snapshot is encrypted on the device with AES-GCM, and the key is only in the part of the link after `#`, which browsers never send to a server.

## Code layout

```
src/contract/   the interface both sides build against; pure Ask logic shared by both
src/core/v2/    database, reading, rules (verify, review, ask), sharing, backup
src/ui/         screens, components, and an in-memory mock with the same behaviour
server/         Hono: cloud reading, the Ask model (Gemini or OpenAI-compatible), share store
deploy/modal/   the app and the optional Qwen model on Modal
```

The UI talks to one interface, `CareVaultServices` ([`src/contract/services.ts`](../src/contract/services.ts)), and never imports `src/core`.

## Testing

`npm run check` type-checks the app, the Node scripts and the server, runs every test (Vitest), and builds the app. CI runs it on every pull request. The tests include:

- golden documents for the reader;
- tests for each guardrail, including the questions they must stop;
- end-to-end tests of the server;
- tests of each screen against the mock services.

## Third-party components

- **Open-source libraries:** React, React Router, Vite, Tailwind CSS, Motion, lucide-react, Dexie, pdf.js, Tesseract.js, Hono, zod, qrcode.
- **Fonts:** Inter and Manrope via Fontsource.
- **Services:** the Google Gen AI SDK for Gemini, and the Supabase client for the share store. The optional Ask model is Qwen2.5-7B-Instruct, served with vLLM on Modal.
- **Content:** the health library cards are written for CareVault from MedlinePlus pages, which each card links. The drug reference lists its sources in [`src/core/drugref/SOURCES.md`](../src/core/drugref/SOURCES.md).
