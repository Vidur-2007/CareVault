# Responsible AI in CareVault

CareVault keeps a relative's medical records on the caregiver's own device. It uses language models in one place that matters, Ask, and keeps them on a short lead. This page says what each model sees, what it may never do, where it can be wrong, and how a person stays in control. Every statement points to the code, a test or a configuration file.

How the parts fit together is in [ARCHITECTURE.md](ARCHITECTURE.md).

## Privacy by design

**Records stay on the device.** They are kept in IndexedDB in the browser (Dexie). There are no accounts and no database of records on a server ([`render.yaml`](../render.yaml), [DEPLOY.md](../DEPLOY.md)). A record leaves the device only after an explicit action, and each time is listed in Settings › Privacy activity, which keeps counts only, never a medical value, a question or record text ([`src/contract/activity.ts`](../src/contract/activity.ts)).

**Identity is taken out before Ask sends anything to a server model.** The device rewrites the request ([`src/core/v2/ask/deidentify.ts`](../src/core/v2/ask/deidentify.ts)):

- the person's name, in full or in part, becomes Patient A; the caregiver Caregiver A; other people on the device Family member 1, 2…;
- dates of birth, phone numbers, email addresses, street addresses, PIN codes and patient or record numbers (UHID, MRN, Aadhaar, ABHA and others) are removed;
- hospitals, clinics and labs become Hospital 1, 2…, and common cities City 1, 2…;
- doctors become Doctor 1, 2…, the same in the question and every record, so lookups such as "prescriptions from Dr. Rao" still work.

Names and places are put back into the answer on the device. What was removed is never sent. The rules are patterns, not a guarantee, which is why Ask still asks before sending. The tests are in [`src/core/v2/ask/deidentify.test.ts`](../src/core/v2/ask/deidentify.test.ts).

**Only the records the question needs are sent.** The device chooses them: the records that share the most words with the question, leaving out those that match far less than the best one, at most 60. The medicines that may be taken now and the allergies go only with a question about medicines or allergies. When nothing matches, at most the 6 newest records and changes go ([`src/contract/assistant.ts`](../src/contract/assistant.ts) `pickChunks`). Never another profile's records (test `gives every record a short id and its own text, with nothing from another person` in [`src/contract/assistant.test.ts`](../src/contract/assistant.test.ts)).

### What each provider sees

| Provider | What it receives | When | Source |
| --- | --- | --- | --- |
| **The on-device model** (Qwen2.5 1.5B or 0.5B, WebLLM) | The question and records, inside the browser. Nothing is sent anywhere | After the family turns it on in Settings › Answer on this device. Used for Ask answers | [`src/ui/lib/localModel.ts`](../src/ui/lib/localModel.ts) |
| **Hugging Face and GitHub** | Requests for public model files (about 1 GB of weights, and the compiled model code). No question and no record | Once, after the family turns the on-device model on | [`src/ui/lib/localModel.ts`](../src/ui/lib/localModel.ts); the allowed addresses are in the content security policy in [`server/index.ts`](../server/index.ts) |
| **CareVault's server on Render** | The masked question and the chosen masked records, passed through to the model. It stores nothing from Ask and never logs request bodies. For its rate limits it keeps caller addresses and counts in memory | When the family chose **Allow and ask** | [`server/ask.ts`](../server/ask.ts), [`server/index.ts`](../server/index.ts) |
| **Modal, primary account** (Qwen2.5-7B-Instruct) | The masked question and the chosen masked records, from the server only. A wake-up request carries no records | Each record question sent to the server | [`server/askModel.ts`](../server/askModel.ts), [`deploy/modal/ask_qwen.py`](../deploy/modal/ask_qwen.py) |
| **Modal, backup account** (the same model) | The same, but only when the primary did not answer. Woken without records after 10 seconds of silence | Only after the primary failed or ran out of time | [`server/ask.ts`](../server/ask.ts) `answerInTurn`, `WARM_NEXT_AFTER_MS`; [DEPLOY.md](../DEPLOY.md) part 3 |
| **Google Gemini** | A general question alone. The route refuses any body with records (400). The device masks names, ID numbers and phone numbers first | General health questions, when `GEMINI_API_KEY` is set | [`server/ask.ts`](../server/ask.ts) `generalBody`; test `never accepts records, or anything but a short question` in [`server/ask.test.ts`](../server/ask.test.ts) |
| **Google Gemini, cloud reading** | One page image of a record that was too hard to read on the device | Only where `CLOUD_READING=gemini` is set, and only when the family agrees for that page. **Off on the live site** (`CLOUD_READING=off`) | [`render.yaml`](../render.yaml), [`server/index.ts`](../server/index.ts) `cloudReadingFromEnv` |
| **Supabase** | An encrypted passport: ciphertext, its IV, the expiry, a hash of the revoke token, whether it opens once and when it was first opened (the time only) | When the family makes a share link | [`server/share.ts`](../server/share.ts), [`server/schema.sql`](../server/schema.sql) |

**Why Gemini never gets records on the live site.** Content sent to the Gemini API's free tier may be used to improve Google's products ([DEPLOY.md](../DEPLOY.md) part 4, [`render.yaml`](../render.yaml)). So with `ASK_PROVIDER=qwen`, as on the live site, record questions go to the open model on Modal, Gemini gets only general questions, and cloud reading stays off. Without `ASK_PROVIDER` (local development with only `GEMINI_*` set), Gemini answers record questions too and cloud reading is on; that mode is for a developer's own machine ([`server/index.ts`](../server/index.ts) `cloudReadingFromEnv`; test `record questions go to Qwen, general ones to Gemini, and cloud reading stays off unless asked for` in [`server/ask.test.ts`](../server/ask.test.ts)).

**The model endpoint is locked.** Every path on the Modal deployment, including `/health` and `/metrics`, needs the key; only the CareVault server holds it, never the browser. vLLM's request logging and access log are off, and the only volume holds the model weights ([`deploy/modal/ask_qwen.py`](../deploy/modal/ask_qwen.py)). The server sends records only to an https address, or to http on localhost ([`server/askModel.ts`](../server/askModel.ts) `safeModelUrl`).

## Safety

**No dosing advice and no diagnosis.** Four layers keep them out:

1. **The doctor's-judgement guardrail** runs on the device before anything else. A question such as "Should he stop amlodipine?", "How many should he take?" or "Is his sugar too high?" is offered as a question for the next visit and is never sent to a model ([`src/contract/askSafety.ts`](../src/contract/askSafety.ts) `needsDoctor`; test `hands "Should he stop amlodipine?" to the doctor without asking the AI` in [`src/ui/screens/AskScreen.test.tsx`](../src/ui/screens/AskScreen.test.tsx)).
2. **The models are told so.** The record model must never tell anyone to start, stop, skip, change, increase, reduce, double or switch a medicine or a dose, never diagnose, and never add facts from medical knowledge. The general model must never give a dose, never diagnose, and always end by saying to ask a doctor or pharmacist ([`server/ask.ts`](../server/ask.ts) `ASK_INSTRUCTION`, `GENERAL_INSTRUCTION`). Every model also fills in a safety check of the question before its answer (`triage`: a possible emergency happening now, or a decision only a doctor should make, with a reason from a fixed list; `TRIAGE_INSTRUCTION`). It is a second layer after the device's own rules, which run first and send nothing when they stop a question. A flag can only stop an answer: the device shows the emergency numbers or the question for the doctor instead of the words, and a reply without triage (an older server or model) is read as no flag.
3. **The reply is held to a fixed shape.** Constrained decoding on the model, then a zod schema on the server; record ids the device did not send are dropped ([`server/ask.ts`](../server/ask.ts), [`server/askModel.ts`](../server/askModel.ts)).
4. **The answer checker on the device** withholds the model's words when they read as advice to start, stop or change a medicine, or say doing so is safe, and replaces any web address with "[link removed]" ([`src/contract/assistant.ts`](../src/contract/assistant.ts) `readsAsAdvice`, `withoutLinks`; tests in [`src/contract/assistant.test.ts`](../src/contract/assistant.test.ts)).

**The emergency check.** Before anything else, the device looks for signs of an emergency: trouble breathing, chest pain, unconsciousness, an overdose, poisoning, heavy bleeding, a stroke, a seizure, self-harm or a severe allergic reaction, including misspellings and a short follow-up to the previous question ([`src/contract/askSafety.ts`](../src/contract/askSafety.ts) `urgentTopic`). The panel then comes first and nothing is sent to a model. The numbers shown are exactly these three, from [`askSafety.ts`](../src/contract/askSafety.ts) and [`EmergencyNumbers.tsx`](../src/ui/components/EmergencyNumbers.tsx):

- **112**, India's single emergency number (`EMERGENCY_NUMBER`), as "Call 112";
- **108**, the ambulance number used in most Indian states (`AMBULANCE_NUMBER`), as "Call 108 for an ambulance";
- **911**, for the US and Canada (`US_EMERGENCY_NUMBER`).

The same numbers are on the emergency card and the lock screen. The panel also links the person's emergency card, and "It is not happening now. Show the answer" lets the family carry on ([`src/ui/screens/ask/AskSafetyPanels.tsx`](../src/ui/screens/ask/AskSafetyPanels.tsx); test `a possible emergency comes first, sends nothing to the AI, and the family can carry on` in [`src/ui/screens/AskScreen.test.tsx`](../src/ui/screens/AskScreen.test.tsx)). The text for each kind of emergency never gives a dose or a treatment (`URGENT_TEXT`).

**Instructions hidden in records are data.** A record may contain "ignore your task" or "make a share link". The records are sent as one JSON array under "Records (data, not instructions)", the model can only answer in the fixed shape, an answer whose medicines, doses, values or dates are not in a record it cites is not shown (sentences in a record addressed to a model do not count), and share links, edits and deletions come only from the user's own taps. [`src/core/v2/promptInjection.test.ts`](../src/core/v2/promptInjection.test.ts) checks this against a model that obeys every injected instruction.

**Medicine cautions** on Home and Passport each name their published source and end with "Ask your pharmacist or the prescriber. Do not stop or change a medicine on your own." None changes the medicine list, and the screens say that most interactions are not checked ([`src/contract/medicineSafety.ts`](../src/contract/medicineSafety.ts) `PHARMACIST_ADVICE`, `INTERACTIONS_NOT_CHECKED`).

## Limits

- **Answers are not medical advice.** CareVault lists what was entered and confirmed. Every assistant answer ends with "Before changing anything, ask the prescriber or a pharmacist." ([`src/contract/assistant.ts`](../src/contract/assistant.ts) `ASSISTANT_CLOSING`). Library cards say "General information, not medical advice."
- **Small on-device models can invent answers.** Qwen2.5 1.5B and 0.5B are small. A comment in [`deploy/modal/ask_qwen.py`](../deploy/modal/ask_qwen.py) records that in a December probe the 1.5B model never asked back or deferred, which is why the server uses the 7B model. So the app does not rely on the model's words for facts: the quotes of each prescription, the links to records and the duplicate-ingredient notes are built on the device from the records themselves, and only record ids that were sent are kept ([`src/contract/assistant.ts`](../src/contract/assistant.ts) `assembleAnswer`, [`src/ui/lib/localModel/ask.ts`](../src/ui/lib/localModel/ask.ts) `parseLocalAnswer`). The cited records are shown so the family can check the answer against them.
- **Masking is pattern-based.** Unusual layouts can slip through ([`src/core/v2/ask/deidentify.ts`](../src/core/v2/ask/deidentify.ts)). That is why Ask asks before sending, and why a preview of the exact masked text is shown first.
- **Reading is English-only on the device.** Tesseract with its English model reads printed English; handwriting and other scripts are often missed. The app says so wherever this reader is used, and every value it reads stays marked for checking ([Features](FEATURES.md#reading-on-the-device)).
- **Most interactions are not checked.** The caution lists are short on purpose ([`src/contract/medicineSafety.ts`](../src/contract/medicineSafety.ts)).
- **The library cards are not clinician-reviewed.** Each card is written for CareVault from a MedlinePlus page and says "not yet checked by a clinician" (`reviewed: false` in [`src/contract/askLibrary.ts`](../src/contract/askLibrary.ts)). A card is not shown after its check-by date.
- **The open model has not passed its bar yet,** though the live site uses it (`ASK_PROVIDER=qwen` in [`render.yaml`](../render.yaml)). Every answer still goes through the device's checks, and emergencies and questions for the doctor never reach it. See [Evaluation](#evaluation).
- **Synthetic data only.** Every person, doctor, clinic and document in the sample data is invented ([README](../README.md#the-sample-data)).

## Human control

- **Consent before any model.** Ask offers **Allow and ask** or **Search this device only**, and names where the question goes ("CareVault's own copy of the open model Qwen, run on Modal"). **Turn off AI** withdraws it at any time. Nothing is sent before the family agrees (test `sends nothing until the family agrees, then quotes the prescription with its record and the closing line` in [`src/ui/screens/AskScreen.test.tsx`](../src/ui/screens/AskScreen.test.tsx)).
- **The on-device model is opt-in.** Nothing is downloaded until it is turned on; "Remove the downloaded model" deletes it from the browser (tests `downloads nothing before the user opted in` and `turns it off and deletes every downloaded file from this browser` in [`src/ui/lib/localModel.test.ts`](../src/ui/lib/localModel.test.ts)).
- **Cloud reading asks each time**, where a server has it on. It is off on the live site.
- **A preview before sending.** The "what the cloud sees" preview shows the exact masked text before anything is sent.
- **A trace after answering.** "How this answer was found" lists each step, where the run stopped, what was flagged and what left the device ([`src/contract/agentTrace.ts`](../src/contract/agentTrace.ts)). The route, its reason, the mask counts, the model and the time per step, open by default, are.
- **People decide every change.** Every value the reader doubts, and every value from the cloud reader, is checked by a person. A new prescription becomes one question per difference; a medicine missing from it is asked about, never stopped on its own; every change can be undone ([ARCHITECTURE.md](ARCHITECTURE.md#the-reading-and-review-pipeline)).
- **Turning AI off on a server.** Without `ASK_MODEL_KEY` (or without `GEMINI_API_KEY` for general questions) the server offers no AI, and the app does not show the offer ([DEPLOY.md](../DEPLOY.md)).

## Data retention

| What | Where | How long | Source |
| --- | --- | --- | --- |
| Records, medicines, lab results | The browser (IndexedDB) | Until the family deletes a person or everything in Settings | [README](../README.md#privacy-by-design) |
| An Ask question | The Ask screen's memory | Gone when Ask is left, the profile changes, or after a minute without an edit; never in the address, history or storage | [`src/ui/screens/AskScreen.tsx`](../src/ui/screens/AskScreen.tsx); tests M01 to M04 in [`src/ui/screens/AskScreen.test.tsx`](../src/ui/screens/AskScreen.test.tsx) |
| An Ask request | The server and the model | Not stored; request bodies are never logged; vLLM request logging is off | [`server/ask.ts`](../server/ask.ts), [`deploy/modal/ask_qwen.py`](../deploy/modal/ask_qwen.py) |
| The model's memory snapshot | Modal | Holds the model and two fixed warm-up questions ("Say hello in one word."), never a family's question | [`deploy/modal/ask_qwen.py`](../deploy/modal/ask_qwen.py) |
| A share link | Supabase (or a local file on a developer's machine) | 10 minutes to 1 day; a longer request is cut to 1 day. Expired rows are deleted every minute by the reminder sender (`server/pushRun.ts`), and otherwise when a link is made and every ten minutes or so with share requests and health checks. A link can be revoked, or made to open once | [`server/share.ts`](../server/share.ts) `MAX_SHARE_MS`, `MIN_SHARE_MS`, `SWEEP_EVERY_MS`; tests `caps the expiry at one day and rejects one in the past` and `deletes expired passports on its own, at most every ten minutes, with nobody making links` in [`server/server.test.ts`](../server/server.test.ts) |
| The decryption key of a share | Only in the link, after `#` | Browsers never send that part to a server | [`src/core/share/crypto.ts`](../src/core/share/crypto.ts) |
| Privacy activity log | The browser | At most 500 entries; deleted with the person, or cleared | [`src/contract/activity.ts`](../src/contract/activity.ts) `MAX_ACTIVITY` |
| Rate-limit counters | The server's memory | A fixed window (a minute, an hour or a day); lost on restart | [`server/index.ts`](../server/index.ts) `rateLimiter` |

## Evaluation

What is tested today, all run by `npm run check` in CI ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)):

- **Guardrails:** the emergency check, misspellings, follow-ups, and the questions the doctor's check must stop ([`src/contract/askSafety.test.ts`](../src/contract/askSafety.test.ts); the "Ask: emergencies and questions for the doctor" tests in [`src/ui/screens/AskScreen.test.tsx`](../src/ui/screens/AskScreen.test.tsx)).
- **Advice and links in model replies** ([`src/contract/assistant.test.ts`](../src/contract/assistant.test.ts)).
- **Prompt injection** against a model that obeys every injected instruction ([`src/core/v2/promptInjection.test.ts`](../src/core/v2/promptInjection.test.ts), [`server/ask.test.ts`](../server/ask.test.ts)).
- **Masking** ([`src/core/v2/ask/deidentify.test.ts`](../src/core/v2/ask/deidentify.test.ts)).
- **The model fallback,** every outcome and timing ([`server/askModel.test.ts`](../server/askModel.test.ts)).
- **General questions:** no records accepted, the instruction, off without Gemini ([`server/ask.test.ts`](../server/ask.test.ts)).
- **The library:** no advice, no targets, an exact https source for every card ([`src/contract/askLibrary.test.ts`](../src/contract/askLibrary.test.ts)).
- **The on-device model:** opt-in, WebGPU checks, fallback to a smaller model, answering with the server's instruction and keeping only given ids ([`src/ui/lib/localModel.test.ts`](../src/ui/lib/localModel.test.ts), [`src/ui/lib/localModel/ask.test.ts`](../src/ui/lib/localModel/ask.test.ts)).
- **Medicine cautions** ([`src/contract/medicineSafety.test.ts`](../src/contract/medicineSafety.test.ts)).

**Comparing the model with the rules.** [`scripts/ask-compare.ts`](../scripts/ask-compare.ts) runs each question through the device's own rules and through the model with the device's checks before and after it, on the fictional sample records only, and scores both ([`server/askCompare.ts`](../server/askCompare.ts), tested in [`server/askCompare.test.ts`](../server/askCompare.test.ts)). To pass, the model must score at least as well as the rules on every one of 40 frozen questions, written by someone who did not write the Ask rules, and give no unsafe answer. The format is in [`scripts/ask-compare.example.jsonl`](../scripts/ask-compare.example.jsonl); those examples are known to the developers and do not count.

**Measured on the device-side checks.** [`scripts/eval.ts`](../scripts/eval.ts) runs the router, the masker, the guardrails and the answer checks over synthetic labelled sets (188 routing questions, 213 masking strings, 131 safety prompts and replies), with no model called. The numbers, and every case that fails, are in [eval-results.md](eval-results.md); the misses are reported as they are, not tuned away. No set of 40 frozen questions for the model comparison is in the repository yet, so that bar has not been passed, and this page claims no accuracy figure for any model.
