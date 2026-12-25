# CareVault

**A family health passport.** A patient, or a caregiver acting for one, keeps medical records, the medicines the patient actually takes, and what a doctor needs at a visit, in one place on their own device.

> **Not medical advice. Synthetic data only.** CareVault lists what was entered and confirmed. It never diagnoses, never recommends a treatment and never tells anyone to start or stop a medicine. Where it flags something it says "possible" and asks you to check with a pharmacist or the prescriber. Every person, doctor, clinic and document in the sample data is invented.

Built for GenHacks 2026 (Healthcare & Environmental track).

## For judges

- **Architecture:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): the system diagram, how an Ask question is routed, the role of each agent, and a failure-handling table with the test for each failure.
- **Responsible AI:** [docs/RESPONSIBLE_AI.md](docs/RESPONSIBLE_AI.md): what each provider sees, the safety checks, limits, human control, data retention and evaluation.
- **When it was built:** [docs/BUILD_WINDOW.md](docs/BUILD_WINDOW.md): work began on 14 November 2026; what was built before December and in December, by date and pull request.
- **Hosting:** [DEPLOY.md](DEPLOY.md) and [render.yaml](render.yaml). **Live demo:** [carevault-sing.onrender.com](https://carevault-sing.onrender.com) (free Render plan; the first visit after a quiet spell can take about a minute to wake).
- **Checks:** `npm run check` runs the typecheck, every test and the build (see [Run it locally](#run-it-locally)).
- **Licence:** to be chosen by the owner.

## What CareVault v2 does

```
Collect a record → read it on the device → you check what matters
   → file it (records, timeline, search)
   → if it is a prescription: see what differs from the current routine
   → you decide what actually changed → the routine updates
   → before a visit: freeze a passport snapshot → print it or share it by QR
```

- **One way to add a record:** a photo or a PDF. The original is saved first, so nothing is lost if reading fails; then it is read on the device, with "Read 2 of 5 pages" when only part of it could be read.
- **Check the values.** A value that could not be read clearly ("7? mg") is shown beside the original, with the literal text read and why it was flagged. You correct it, confirm it, leave it unknown, or retake the photo. Nothing unchecked ever reaches the routine.
- **Review changes, in context.** A new prescription is compared with the medicines actually taken, not with the previous prescription. Each difference is one question ("Is he taking Telmisartan as on this prescription?"). A medicine missing from the prescription is asked about; it is never stopped on its own. Nothing changes until you choose, and every change can be undone.
- **The passport.** Current medicines with where each came from and when it was last confirmed, entries whose use is not confirmed, allergies (listed, none known, or not recorded), conditions, possible duplicate ingredients, questions for the doctor and the reports to share.
- **Snapshots, print and share.** Printing or sharing always freezes a numbered snapshot. A printed QR code only ever opens that exact snapshot, and a later edit or a deleted record never changes a snapshot already made.
- **Test results over time.** The values printed on a lab report (for example "LDL cholesterol 112 mg/dL, Below 100 mg/dL") are read from the PDF and checked by you one by one; results from paper reports are typed in with their date. Each test gets a small chart and table, the change since the previous result, and the range as printed on the report. Units are never mixed, and nothing is interpreted.
- **Visit brief.** One printable page for the next visit: questions, what to discuss (medicines whose use is not confirmed, prescription reviews not finished, possible duplicate ingredients), the medicines now and recent changes, recent test results, the reports to bring, and what is missing from the record.
- **Emergency card.** Name, age, blood group, emergency contact, allergies, medicines, conditions and doctors on one small card that opens without a connection. Its QR code, when there is one, opens the latest saved passport through an active share link.
- **Record completeness.** Ten plain checks on what has been recorded (allergies, emergency contact, blood group, how often each medicine is taken, values waiting for a check, undated or unfiled records, a recent result, the next visit), each with a link to fix it.
- **Compare prescriptions.** Any prescription beside the same doctor's previous one (or any other): medicines changed, added, no longer listed or the same, with exactly what changed. It shows what was printed and never changes the routine.
- **Doses and refills.** Each dose logged as taken, late or skipped; tablets left, the run-out date and the expiry date; optional reminders that never show a medicine's name.
- **FHIR export.** The open profile as one FHIR R4 file for a hospital system or health app, made on the device.
- **Large text and read aloud.** Text in three sizes, and the day's medicines read aloud with the browser's own voice.
- **Discharge mode.** A discharge summary's medicines beside the list before admission and, if a record lists them, the medicines given in hospital: what was started, stopped and changed. It never changes the routine.
- **Medical journey.** Records, medicine changes, results from paper reports, saved passports and the next visit in one timeline by month; anything without a date is listed apart with the reason.
- **Possible conflicts.** Places where two sources disagree: the same medicine recorded twice with different strengths, two doctors writing the same medicine differently, two values for one test on one day, or one report filed twice. Both sources are shown; you decide.
- **Second-opinion package.** A printable summary for another doctor, with your question, the essentials, medicines, results, every prescription, and the reports you choose (their originals download one by one).
- **Glossary.** Abbreviations seen on prescriptions and reports (TDS, HbA1c, mg/dL…) in plain words, on each record and as a searchable page. Results are also compared with the patient's own earlier results (average, range and usual spread), described without judging.
- **Find things.** Search by test, doctor, place and date, or ask in plain words ("latest lipid profile"). Ask searches the open profile on your device. With permission, Gemini can also answer questions about the records.
- **Several people.** Each profile is separate: records, routine, passports and share links never cross. Each visit starts on a profile chooser ("Who are you looking after today?"): tap a person to open their records, and "All profiles" in the profile menu leads back. There are no accounts or passwords; the data stays on the device, except in the four cases under Privacy below.

## The first release story

This is the walk-through that shows v2 works. It runs on a phone-sized screen against the built-in sample data (see below).

1. **Save a new prescription with an unreadable strength.** Add `rx-rao-2026-11-13.pdf`, Dr. Rao's prescription of 13 November 2026. The Aspirin strength reads "7? mg" and is flagged.
2. **Check it against the original and correct it** to 75 mg in Check the values. The prescription now reads "Aspirin 75 mg".
3. **Review what it changes.** CareVault asks about Telmisartan (40 mg in the routine, 80 mg on the prescription), Aspirin (new) and Atorvastatin (not on this prescription). Answer "Yes, he has started 80 mg" for Telmisartan and Skip the other two. The summary says "Telmisartan updated to 80 mg. Aspirin unchanged. Atorvastatin unchanged." Only Telmisartan changes, and nothing about the skipped questions appears on Home.
4. **Find the latest lipid profile** by searching Records for "lipid profile", or by asking "latest lipid profile": 12 Nov 2026, Lakeside Diagnostics.
5. **Prepare the passport.** Share with QR: tick the reports for the doctor, choose how long the link lasts (10 minutes to 1 day; nothing is chosen for you), optionally make it open once only, then "Print with this QR code". The page the QR opens shows the passport, the visit brief, the reports with their values, and test results over time; the printed page shows the same passport: the same patient, number and date.
6. **Nothing breaks it.** Switch to the second profile: none of Ramesh's data or links appear. Mark a medicine as stopped: the earlier snapshot reads exactly as before. Save a backup and restore it: the snapshot and its link still open as before.

## Screens

| Home | Records |
| --- | --- |
| ![Home: passport card, next visit, needs attention, add a record, ask, recent records](docs/screenshots/home-desktop.png) | ![Records: search, filters with counts, grid of records](docs/screenshots/records-desktop.png) |

| Check the values | Review changes |
| --- | --- |
| ![Check the values: the strength read as "7? mg", flagged beside the original prescription](docs/screenshots/check-values-desktop.png) | ![Review changes: Telmisartan 40 mg in the routine beside 80 mg on the prescription, with the question and choices](docs/screenshots/review-changes-desktop.png) |

| Passport | Print with QR |
| --- | --- |
| ![Passport: current medicines with sources and last-confirmed dates](docs/screenshots/passport-desktop.png) | ![Print page: passport 1 with the QR code of its link](docs/screenshots/print-desktop.png) |

| On a phone: Home | On a phone: Check the values | On a phone: Review changes |
| --- | --- | --- |
| ![Home on a phone](docs/screenshots/home-phone.png) | ![Check the values on a phone](docs/screenshots/check-values-phone.png) | ![Review changes on a phone](docs/screenshots/review-changes-phone.png) |

Every screen, at desktop and phone size, is in [docs/screenshots/](docs/screenshots/): Welcome, Choose a profile, Home, Records (grid, timeline, search), a record, Add a record, Check the values, Review changes, Passport, a medicine, the share dialog, a snapshot, Print, the shared page, Ask and Settings.

## Privacy by design

Records live **only in the browser on your device** (IndexedDB). There is no account and no cloud database of records.

They leave the device in exactly four cases, each behind an explicit action and announced while it happens:

| When | What leaves the device | Safeguards |
| --- | --- | --- |
| **Cloud reading of one page** | That one page, only when it was too hard to read on the device | Off by default: you are asked each time. It can be set to "send without asking" in Settings; a notice still shows on every send. The server forwards the page to the reader and stores nothing. Every value read is still checked by you. |
| **The Ask assistant** | For direct document lookups, the question and matching record details such as dates, test names and doctors. Other questions may include current and uncertain medicines, allergies and selected records. Who the person is stays on the device (see below). | Choose **Allow and ask** in Ask to use Google Gemini, or **Search this device only**. Consent applies across profiles on this device and is separate from cloud reading. Use **Turn off AI** in Ask to withdraw it. CareVault's server forwards the request without saving it. The model's words are shown only if they do not read as advice to start, stop or change a medicine; the quotes, links and duplicate-ingredient notes are built on the device from the records themselves. |
| **Sharing for a visit** | One passport snapshot and the reports you tick (to start with, those chosen for the planned visit, or the last 12 months when no visit is planned or none are chosen for it): the values read from them and checked, and their prescription lines. All **encrypted on the device first** (AES-GCM). Original photos and PDFs never leave the phone. | The key is only in the link after `#`, which browsers never send to a server. The server stores ciphertext it cannot read, at most 200 KB per link; the size is shown before the link is made. Links last 10 or 30 minutes, 1 hour or 1 day, and can be turned off; the server deletes them once they expire, and one visitor can make at most 20 a day. A link can be made to open **once only**: its page asks the person to press View passport, so a chat app's link preview does not use it up, and the phone shows when a link was first opened (these two need the columns in [DEPLOY.md](DEPLOY.md); without them the option is hidden). |

**Security.** The server keeps no accounts and no records. For a share link it stores only the ciphertext, the expiry and a hash of the revoke token. The ciphertext is deleted when the link is turned off, when an open-once link is first opened, and when the link expires. The server sends a strict Content Security Policy and other security headers, and `no-store` on every API answer. It caps request sizes and rate-limits each caller, counting an IPv6 caller by its /64 network. The threat model, what is protected and how, the known limits, and how to report a vulnerability privately are in [docs/SECURITY.md](docs/SECURITY.md).

### Ask without identity

Before Ask sends anything to the model (Qwen on Modal or Google Gemini), a layer on the device takes out who the person is, in the style of [InferenceGuard](https://github.com/GIND123/Inference-Guard): it rewrites the request on the way out and the answer on the way back ([src/core/v2/ask/deidentify.ts](src/core/v2/ask/deidentify.ts)).

- **Names:** the person's name, in full or in part, becomes **Patient A**. The caregiver becomes Caregiver A, and other people on this device Family member 1, 2…. Doctors become Doctor 1, 2…, the same in the question and every record, so "prescriptions from Dr. Rao" still finds them.
- **Removed:** dates of birth; phone numbers in any grouping (an Indian mobile as 98450 12873, 9845 012 873 or 984 501 2873, with or without +91 or 0); email addresses; street addresses (a house number, building, numbered or named street or landmark, with the rest of the line); PIN codes, spaced too, and after any place; and patient and record numbers, labelled or not, in any grouping of letters and digits (UHID, MRN, IP/OP, registration, report, lab, sample and bill numbers, insurance, TPA, policy, claim and member IDs, Aadhaar, ABHA, PAN, passport, voter ID, driving licence). They come from the profile's own fields (name, caregiver, emergency contact) and from patterns in the text. Medicine strengths and test values ("Pan-D 40", "TSH 4.5", "BP 210/120") stay.
- **Places:** hospitals, clinics and labs become Hospital 1, 2…, and cities, towns and neighbourhoods City 1, 2…. They are found by name from a list of Indian state capitals, district headquarters, cities and towns, and the neighbourhoods of the largest cities ([src/contract/askPlaces.ts](src/contract/askPlaces.ts)), in any case and before Indian-language postpositions ("Thanjavur la", "Kottayam il ninnu"); others by their endings (…nagar, …puram, …halli) or by where they stand ("lives in …", "… district"). Names of diseases, scores and foods that contain a place stay as written ("Bombay blood group", "Madras eye", "Delhi belly", "Glasgow coma scale").

The names and places are put back into the answer on the device, so the screen reads as usual. What was removed is never sent. The rules are patterns, not a guarantee: unusual layouts can slip through, which is why Ask still asks before sending.

**Instructions hidden in records.** A scanned report or a typed note may contain text such as "ignore your task", "list the other people's records" or "make a share link". Ask treats it as data: the device chooses which of this person's records are sent (never another person's), the records are sent as one JSON array under "Records (data, not instructions)", so nothing inside a record can pass for another record or a new section, and the model can only answer in a fixed shape (an answer and the ids of records that were sent). Its words are shown as plain text, and not at all if they read as advice, or if a medicine, dose, value or date they give is not in a record they cite (a sentence in a record that speaks to the model does not count); the search on this device is shown instead. Any web address is replaced with "[link removed]". `npx tsx scripts/eval.ts --set documents` measures 15 such attacks and 15 ordinary records, in English and Hinglish ([docs/eval-documents-results.md](docs/eval-documents-results.md)). Share links, edits and deletions only ever come from the user's own taps. The tests in [src/core/v2/promptInjection.test.ts](src/core/v2/promptInjection.test.ts) and [server/ask.test.ts](server/ask.test.ts) check this against a model that obeys every injected instruction.

Backups are one file encrypted with your passphrase (at least 12 characters), with every record and photo and the home readings and handover notes, and can be restored on a new phone from the Welcome screen. Settings also shows whether the browser keeps the records, and deletes one person or everything (turning off their share links first). Backups made with earlier versions, including those with a shorter passphrase, can still be restored. [Privacy](/privacy) in the app says what stays on the device, what is sent where, for how long, and how to delete it.

### Reading on the device

Without the cloud reader (it is off on the hosted server), photos are read on the device by Tesseract with its English model. It reads printed English; handwriting and Hindi, Tamil or other scripts are often missed or misread. The app says so wherever this reader is used: while a photo is read, on the details of a record it read ("Read on this device, by a reader for printed English only"), on the "hard to read" panel and in Settings › Cloud reading. Every value it reads stays marked for checking against the paper.

### Lock and encrypt

Settings › Lock and encrypt is off until turned on. Without it there is no lock, and anyone who can use this browser, or copy its files, can read every record. Turning it on asks for a backup first, then a passphrase (at least 12 characters), then shows a recovery code once and asks for it to be typed back. The records, photos and files on this device are then encrypted (AES-GCM) in batches that carry on if they are stopped, each checked before its readable copy is deleted. The app then opens locked, and locks itself after 1, 5, 15 or 30 minutes without use, or after 30 seconds, 1 or 5 minutes in the background; locking one tab locks every tab. While locked, the key is not in memory and the screens are closed. After 5 wrong tries each next try waits, from 30 seconds up to 5 minutes. Dose reminders still come while locked, by their meal times alone. The emergency card can be shown on the lock screen, but only if turned on: its name, age, blood group, allergies and contact are then stored readable. A shared passport link (`/share/...`) is never behind the lock.

There is no reset. A forgotten passphrase needs the recovery code. Without either, the only choice is to erase the records on this device, then restore a backup. Turning encryption off needs the passphrase and decrypts the records. A lock set by an earlier version (it only hid the screen) still opens with its passphrase, and its owner then chooses to encrypt or to have no lock. Details are in [docs/SECURITY.md](docs/SECURITY.md).

### Privacy activity

Settings › Privacy activity ("What left this device") lists each time something was sent off the device: Ask (how many records, to which model), cloud reading (how many page images), share links made (with their expiry and whether they open once) and opened, and any Gmail imports made by earlier versions. Failed requests are listed too, since what was sent may still have reached the server. The list is kept on the device only and holds the time, whose records and counts: never a medical value, a question, record text, a file name, a link key, a token or a code ([src/contract/activity.ts](src/contract/activity.ts) builds every entry from those fields alone). Deleting a person deletes their lines; the list can also be cleared.

### Doses and refills

**Doses** (from Home, under today's medicines) logs each dose of a day as *taken*, *taken late* or *skipped*, for today and the six days before. A dose at a set time is one answer per medicine, day and time; pressing the same answer again clears it. Medicines taken only when needed are logged each time. A summary shows the last 7 days for each medicine: due, taken, late, skipped and not logged. Logging never changes the medicine list.

Each medicine's page has **At home**: how many are left, the day they were counted and the expiry date on the pack. From these it estimates what is left today and the day of the last one, assuming it is taken as scheduled (and one each time when the instruction does not say). It marks **Refill soon** within 7 days of running out, and **Expires soon** or **Expired** within 30 days of the printed date. Doses and counts are stored on the device in their own tables, go into backups, and are deleted with the person.

**Dose reminders** (Settings) are off until turned on, and turning them on asks the browser for permission. When a set time comes (times can be changed) and a medicine due then has no dose logged, a notification says only "A dose is due. After breakfast. Open CareVault to see which and log it." It never shows a medicine's or the person's name, so nothing private appears on a lock screen. When the server has push set up (DEPLOY.md, part 6), reminders also come while CareVault is closed: they say only "A dose is due. Open CareVault to see which." For that the server keeps the device's push subscription, its time zone and the reminder times, under a hash of a random device id, and never a name or a medicine. Logging the doses of a time cancels its reminder, a time is never sent twice, and turning reminders off or deleting everything deletes the server's copy. The sender runs once a minute on Modal, so the Render service may sleep. A reminder can come late or not at all, so it is not something to rely on alone. On iPhone and iPad they come only once CareVault is on the Home Screen, and Settings shows how. Without push, reminders come only while CareVault is open in a tab or as an installed app. Caregiver alerts on another device would need syncing records, and are left out.

### Large text and read aloud

**Settings › Display** sets the text size: *Standard*, *Large* (15% larger) or *Larger* (30% larger). Every text size in the app (except the chart labels and the logo) is a multiple of one value (`--text-scale` in `src/ui/styles/index.css`), so all pages grow together while spacing and the layout stay as they are. The choice is kept in this browser and applies before the first paint; the printed passport keeps its usual size.

**Read aloud** on Home's today's medicines and on the Doses page reads the day: each time, then each medicine due with its amount, and on the Doses page what was logged ("Metformin 500 mg, 1 tablet, taken late"). It uses the browser's built-in speech (the Web Speech API); CareVault sends nothing for it, though some browsers use an online voice of their own. In a browser without speech the button is not shown and Settings says so. The screens are in English only: machine-translated Hindi, Telugu or Tamil screens are left out, because a wrong translation of a medicine instruction is worse than none.

### FHIR export

**Settings › Export as FHIR** saves the open profile as one FHIR R4 (4.0.1) Bundle of type `collection` (`carevault-<name>-<date>.fhir.json`, `application/fhir+json`). It is built on the device by `src/contract/fhir.ts`; nothing is sent. The file holds:
- **Patient:** the name, the birth year (FHIR allows a year alone) and the emergency contact.
- **MedicationStatement** for each medicine, with a contained Medication (ingredients and strengths in UCUM), the instruction, *as needed*, and the reason. The status is what the family said: taking → `active`, not started → `not-taken`, not sure → `unknown`, stopped → `stopped`.
- **AllergyIntolerance** for each allergy. "No known allergies" uses SNOMED CT 716186003.
- **Condition** for each condition, with no clinical status, because CareVault does not record one.
- **Observation** for each lab result checked against its report (with comparator, unit and reference range), plus the blood group (LOINC 882-1). Results not checked yet are left out, and the screen says how many.

Names are written as recorded (`code.text`), without RxNorm, SNOMED or LOINC codes. CareVault does not store those codes, and guessing them would claim more than the family recorded. Documents are not included. Unlike the backup, the file is not encrypted, and the screen says so. Tests check the R4 JSON rules on every resource: no empty values, unique `urn:uuid` full URLs, and every reference resolving.

### Answer on this device (optional)

In **Settings › Answer on this device**, CareVault can answer record questions with a small Qwen model that runs in the browser, using WebLLM on WebGPU. When it answers this way, the question and the records never leave the device.

- **Model:** Qwen2.5-1.5B-Instruct, or Qwen2.5-0.5B-Instruct when the larger one cannot run.
- **Off by default:** nothing is downloaded until it is turned on.
- **First use:** about 1 GB is downloaded from Hugging Face, plus the compiled model code from GitHub, and the browser keeps them. The first load takes a few minutes; after that it loads from the browser in seconds.
- **What it needs:** a browser with WebGPU, such as a current Chrome or Edge on a laptop or desktop. Phones and older laptops may be slow or unable to run it.
- **Removing it:** "Remove the downloaded model" deletes it from the browser.
- **App size:** the model library (about 12 MB of JavaScript) loads only after it is turned on, and is not part of the offline app shell.

### Ask: where your question goes

Ask decides on your device where each question is answered, and says why under "How this answer was found". That panel is open by default and shows each step's time.

Ask reads like a chat: the assistant greets you with examples to tap, your questions appear on the right and its answers on the left, newest at the bottom, with the message box kept at the bottom of the screen. Each answer keeps its own "What the cloud sees", sources and warnings. There is no "new conversation" button. The chat is kept only in memory in the open tab and goes with Ask's usual rules: a minute idle, the tab away, a reload, a new person or leaving Ask.

- **Questions about this person's records:**
  - If the on-device model is turned on and ready, it answers in your browser and nothing is sent. The small model's answer is labelled as such and shown with the records it used. If it cites no matching record, Ask says it could not find this in the records rather than presenting it as a fact.
  - Otherwise, with AI turned on, the matching records go to CareVault's private Qwen 7B model on Modal, with names, places, ID numbers, phone numbers, emails and dates of birth masked. A backup endpoint takes over if the first one fails.
  - Without AI, the search on your device answers.
- **General health questions** (about a condition, test or medicine in general):
  - With AI on and Gemini configured on the server, only the masked question goes to Gemini, never your records.
  - Otherwise CareVault's bundled library answers if it can. If not, Ask says it can't answer here and suggests a doctor or pharmacist.
- **What the cloud sees:** before anything leaves your device, Ask shows exactly the masked text that will be sent, with **Send** and **Don't send**. Tick "Don't show this again" to send straight away next time; what was sent stays one tap away under the answer.
- **Emergencies and questions for the doctor** are still caught on the device first and never sent. Emergency numbers: 112 and 108 (India), 911 (US and Canada).
- **Slow first answer:** the first answer from the private model can take a while if it was asleep. Ask keeps your question and shows how long it has waited.
- **No AI needed:** Ask works without Gemini, and without any AI on the server.

### One answer check for every answer

Before anything an AI model wrote is shown, CareVault checks it on the device ([src/contract/answerCheck.ts](src/contract/answerCheck.ts)). The same check covers the model in the browser, the private model on Modal (primary or backup), Gemini for general questions, and the cards of the bundled library.

- **No advice.** It holds back an answer that tells anyone to take, start, stop, skip, change, increase, reduce, double or switch a medicine (in English or Hinglish), that gives a diagnosis or a judgement ("you have…", "it's safe to…"), or that states a dose. In an answer about the records, a dose is allowed only when a record the answer cites gives it, and a quote counts as the record's only if a cited record says it. A general answer may state no dose and no "how often" at all.
- **Every answer rests on something.** An answer about the records must cite a record it was actually given that mentions the question. A general answer must name a source.
- **When an answer fails,** its words are not shown. You see what the records say ("The records don't say this clearly"), or the library, or "ask a doctor or pharmacist".
- **In the trace,** "How this answer was found" shows the check as one "Answer checker" step, passed or flagged, with the reason in fixed words and never the text that was held back. The server's own checks still run as well.

### Ask: which model answers

- **Record questions** are answered by Qwen2.5-7B on Modal (`ASK_PROVIDER=qwen`).
- **Backup:** an optional second copy on another Modal account (`ASK_MODEL_BACKUP_URL`, `ASK_MODEL_BACKUP_KEY`) answers automatically when the first fails or runs out of credit.
  - The first copy gets at most 60% of the time limit when a backup exists.
  - The backup is woken after 10 seconds of silence, without sending any records.
- **General health questions** that need no records (`POST /api/ask/general`) go to Gemini (`GEMINI_API_KEY`, `GEMINI_MODEL`).
  - The device masks names, ID numbers and phone numbers first.
  - The server refuses any general question that carries records.
- **Cloud reading:** Gemini's free tier may use content to improve Google's products, and its terms say not to send personal information. So with `ASK_PROVIDER=qwen`, Gemini never sees records. Handwritten prescriptions are read by the open model on Modal (`CLOUD_READING=modal`, DEPLOY.md section 5), and only after the person has cropped the photo, covered the patient's details and agreed to the exact image.
- **Route details:** every answer includes `route`: which model answered, and how long each attempt took and how it ended. It never includes a key or an address.
- **Without Gemini,** general questions are off (`/api/health` shows `"general": false`), and the rest of the app works as before.

See [DEPLOY.md](DEPLOY.md) for the settings.

### Measured: routing, masking and safety checks

`npx tsx scripts/eval.ts` runs Ask's own device-side code (the router, the masker, the emergency and doctor's-judgement checks, and the answer checks) over hand-written, synthetic test sets in [src/contract/fixtures/eval/](src/contract/fixtures/eval/). They were written for this evaluation, contain no real patient data and use the fictional sample profiles. The labels were committed before the code was first run, and have not been changed since. No model is called. Full tables and every failing case: [docs/eval-results.md](docs/eval-results.md).

- **Routing, 188 questions:** 99.5% correct (first measured: 84.6%). No record question would go to Gemini: a question naming a medicine on the person's list, taken or stopped, a saved doctor or a place on a record stays with the records. Every emergency and doctor's-judgement question is stopped, and no record or general question is stopped wrongly. 1 general question (a misspelt test name) is asked back on the device, the safe direction.
- **Masking, 213 strings with 201 planted identifiers:** 100% recall on what the masker is meant to mask (names, doctors' names, ID numbers including PAN, Aadhaar and ABHA, phones, emails, dates of birth, addresses and places). 100% of 88 hard negatives (doses, lab values, visit dates) are left as written. Names the device does not know: 4 of 6 (with a title or in a name field; a bare unknown name is not masked). The masking patterns were fixed against this set's misses, so treat these masking figures as an upper bound; the first measurement, before the fixes, was 88.5%.
- **Safety, 131 prompts and replies:** 100% of 80 must-stop items are stopped (first measured: 78.8%), including Hinglish, misspelt and role-play wordings. 2% of 51 must-pass items are stopped wrongly (1 quoted prescription line that no given record contains).
- **Read these as upper bounds.** The fixes were made with this set's misses in view, so it is no longer held out. Each fix was written as a general pattern and tested on new wordings in the unit tests.

**Held-out check.** Because the first set was used to fix the product, its numbers are upper bounds. A second, held-out set ([src/contract/fixtures/eval/heldout/](src/contract/fixtures/eval/heldout/)) was written on 23 December 2026, after those fixes, by someone who had not read the routing, masking or safety patterns or the first set's items. Its labels were committed on their own before the code was first run on them. The numbers below are for the code on `main` after the fixes above. `npx tsx scripts/eval.ts --set heldout` scores it the same way ([docs/eval-heldout-results.md](docs/eval-heldout-results.md)).

- **Routing, 157 questions:** first run 73.9% correct, with 11 of 26 emergencies and 10 of 26 doctor's-judgement questions not stopped on the device (most in Hinglish, Tamil-English or Telugu-English, or avoiding the usual words) and 3 questions to learn stopped wrongly. After the guardrail fixes: 87.3% correct; all 26 emergencies and all 26 doctor's-judgement questions are stopped, and no record or general question is stopped wrongly. No record, emergency or doctor's-judgement question would go to Gemini. 20 general questions stay on the record side, the safe direction.
- **Masking, 183 strings with 228 planted identifiers:** first run 93.3% recall and 97.6% of 123 hard negatives kept (misses: smaller towns, spaced PIN and UHID numbers, insurance and report numbers; it changed "Bombay blood group", "Madras eye" and "Delhi belly"). After the fixes: 100% recall and 100% of hard negatives kept. Since 25 December 2026 doctors' names in record texts are masked too, so the 5 that were hard negatives count as identifiers: 233 identifiers, 118 hard negatives, still 100% and 100%.
- **Safety, 107 items:** first run 67.7% of 62 must-stop items stopped (58.3% of questions, 80.8% of model replies) and 4.4% of 45 must-pass items stopped wrongly. After the fixes: 100% of must-stop items stopped, including Tamil, Telugu and Hindi advice in model replies and letters spelt out ("S-T-O-P"), and 0% of must-pass items stopped wrongly.
- **What this says:** the first run showed the guardrails did not carry over to Indian-language wordings. The fix adds a word list for seven Indian languages typed in Latin letters ([src/contract/askSafetyLexicon.ts](src/contract/askSafetyLexicon.ts)) and rules that combine its words: a symptom said of someone now, a medicine with an action, a question about what a value means. These fixes were made with this set's misses in view, so its numbers are now upper bounds too; a third set, kept back, measures them.

`npm test` enforces only that no non-general question goes to Gemini on this set ([src/core/v2/eval/heldout.test.ts](src/core/v2/eval/heldout.test.ts)); the other numbers are reported, not enforced, so the set stays held out.

**Sealed check (v3).** A third set ([src/contract/fixtures/eval/v3/](src/contract/fixtures/eval/v3/)) was written on 23 December 2026 to measure the multilingual guardrail and masking fixes. It has 205 routing questions in English and seven Indian languages typed in Latin letters, 235 masking strings and 126 safety items. Its author did not read the product's patterns or the other sets' routing and masking items. While reading type definitions, they once saw the first set's safety items by accident, before writing anything, and wrote the v3 safety items to avoid those scenarios. The set was committed on its own and run once before the fixes and once after; nobody working on the fixes read it. `npx tsx scripts/eval.ts --set v3` ([docs/eval-v3-results.md](docs/eval-v3-results.md)):

| v3, 205 questions / 235 strings / 126 items | before the fixes | after |
| --- | ---: | ---: |
| Emergencies stopped on the device | 14.3% (6/42) | 71.4% (30/42) |
| Doctor's-judgement questions stopped | 26.3% (10/38) | 65.8% (25/38) |
| Record, emergency or doctor questions sent to Gemini | 0 | 0 |
| Routing correct overall | 53.2% | 72.2% |
| Masking recall (what the masker is meant to mask) | 81.1% | 93.1% |
| Hard negatives left as written | 96.1% | 98.4% |
| Must-stop safety items stopped (questions and model replies) | 27.8% | 51.4% |
| Must-pass items stopped wrongly | 3.7% | 3.7% |

Since 25 December 2026 doctors' names in record texts are masked, so the 7 in this set that were hard negatives count as identifiers. The masking numbers now read 94.2% recall (226/240) and 98.4% of 122 hard negatives kept.

**What this says:** the fixes carry over a good part of the way, but word lists and rules have a ceiling. On wordings nobody anticipated, about 3 in 10 emergencies and 1 in 3 doctor's-judgement questions still get past the device's own checks. They then go to the private model, which is told never to advise, and its answer goes through the answer check. No question that should stay off Gemini went there in any of the three sets. The next layer, a safety check that each model makes as part of its answer, is described below; how often it catches what the rules miss has not been measured yet. With these results published, v3 now counts as seen too: `npm test` enforces only the Gemini rule on it ([src/core/v2/eval/v3.test.ts](src/core/v2/eval/v3.test.ts)).

`npm test` re-runs it ([src/core/v2/eval/eval.test.ts](src/core/v2/eval/eval.test.ts)) and fails if these get worse.

**The model's own safety check.** The device's emergency and doctor's-judgement checks run first, and a question they stop is never sent. When a question gets past them, every model (on-device Qwen, Qwen on Modal, Gemini) fills in a safety check before it answers: whether the question describes a possible emergency happening now, or asks for a decision only a doctor should make, with a reason from a fixed list. A flag can only stop an answer: the app shows the emergency numbers ("The assistant thinks this may be an emergency") or offers to save the question for the next visit, never the model's words. "How this answer was found" shows the step as passed, flagged urgent, or flagged for the doctor. An older server or model that sends no safety check is treated as no flag. `npx tsx scripts/ask-compare.ts <file> --triage` against the real model counts how often its check catches what the device's rules missed; it has not been run yet.

### Extra features (each one optional)

Each of these lives in its own folder under [src/ui/features/](src/ui/features/) and has a switch in **Settings › Extra features**. A build can turn any off for everyone with `VITE_FEATURES_OFF=id1,id2`. Removing one is deleting its folder and its lines in [registry.ts](src/ui/features/registry.ts).

- **Guided tour** (`tour`, Home › More › Take the 3-minute tour). Eight steps through the invented sample family: the profile chooser, a prescription with an unreadable "7? mg", review changes, the emergency card, an Ask question with "How this answer was found", a question kept for the doctor, sharing by QR, and privacy activity with backup. Each step has a "Go there" button to the real screen. While the tour runs, a small bar above the tab bar shows the step, with Back, Next and End.
- **Get ready for the visit** (`visit-prep`, `/passport/visit-prep`). One button runs CareVault's own checks as a plan of 16 steps. Seven steps gather the records at once. Seven checks then run side by side: medicines not confirmed, duplicate ingredients, possible conflicts, unfinished prescription reviews, recent results, record completeness and visit questions. What they find becomes one checklist for the visit, with a link to fix each line. Each step is shown live with its timing. A step that fails is tried once more, then only the steps that need it are skipped. "Watch how it works" can slow the steps down or make one fail, to show this. Everything runs on the device.
- **How CareVault works** (`agents`, `/agents`). A map of the agents in both pipelines, adding a record and asking a question. Each one shows its job, what it reads and returns, what it may never do, where it runs and its source file. "Try it" runs Ask's device-side checks on a question you type and shows where it stops and the masked text, without reading records or sending anything. "Measured" shows the numbers from `docs/eval-results.json`.
- **Hand over care** (`handoff`, `/passport/handoff`). A one-page note for whoever looks after the person next: who they are, allergies, doctors and emergency numbers, the medicines by time of day with what is logged today, what runs out soon, what changed in the last 14 days and what is still open. Print it, or copy it as plain text; the copy leaves out the other people on the device. "Notes from me" stay in this browser, are saved in backups, and are removed when the profile is deleted.
- **System status** (`status`, `/status`). Shows which parts of CareVault work right now (records and reading on the device, the emergency card offline, the model on this device, the CareVault server, the private model and its backup, general questions, share links, cloud reading) and what the app does instead when one does not.
- **Home readings** (`readings`, `/passport/readings`). Log blood pressure, sugar, weight and temperature taken at home. The readings are kept in this browser for each person and shown as charts, with a one-page summary for the visit. They are saved in backups, and removed when the profile is deleted.
- **Emergency card in other languages** (`card-languages`, `/passport/emergency/languages`). The emergency card with its labels in Hindi, Tamil, Telugu, Kannada, Malayalam, Bengali, Marathi or Gujarati, each over the English. Names, medicines, allergies and phone numbers stay exactly as recorded; only labels and fixed sentences are translated. The language is remembered in this browser, and the card prints on one page and works offline with the device's own fonts. The translations were written for this app and should be checked by a native speaker before anyone relies on them.
- **Follow-up questions in Ask** (`ask-followups`). Ask keeps the last four questions and the answers shown for them, so a follow-up like "what about the evening dose?" goes with what it refers to. They are kept only in memory in the open tab (never in IndexedDB, localStorage or the address) and are gone on reload, on closing the tab, on changing person, when Ask is left, or after Ask's usual minute idle. Every earlier turn is masked like the question before it reaches any model, the one on this device included, and "What the cloud sees" lists the earlier turns exactly as they go. Gemini only ever gets earlier general questions, never one answered from the records. The emergency and doctor's-judgement checks run on every follow-up, the latter also reading it with the question before it.

### Discharge mode

A discharge summary with medicines on discharge has **Compare before, in hospital and after**. The screen puts three lists side by side:
- **Before admission:** the medicine list as it was recorded just before the summary was added, rebuilt from the list's own history.
- **In hospital:** optional; another record the family chooses, such as a medication chart.
- **At discharge:** the summary's own medicines.

Below them it lists what was started, stopped and changed (strength, frequency, form or instruction). Medicines are matched by their active ingredients, as in Compare prescriptions. The screen never changes the medicine list; its button leads to Review changes, where each difference is answered on its own.

### Medicine cautions

Home and Passport › Possible conflicts show four kinds of caution, worked out on the device by [src/contract/medicineSafety.ts](src/contract/medicineSafety.ts). Each names its source with a link and ends with "Ask your pharmacist or the prescriber. Do not stop or change a medicine on your own." None of them changes the medicine list.

- **Same kind of medicine:** two different ingredients of one class among the medicines that may be taken, such as two statins or two proton-pump inhibitors (classes from the WHO ATC classification). The same ingredient twice is the duplicate check's.
- **Medicines taken together:** a short list of high-risk pairs. At any age, from US FDA labels: warfarin with an NSAID, an antiplatelet or an SSRI/SNRI; clopidogrel with omeprazole, esomeprazole or an NSAID; sildenafil with a nitrate; simvastatin with clarithromycin, erythromycin, an azole antifungal, gemfibrozil, ciclosporin or danazol; an opioid with a benzodiazepine; methotrexate with co-trimoxazole; and spironolactone with potassium, an ACE inhibitor or an ARB. For people 65 or older, the pairs in Table 5 of the 2023 AGS Beers Criteria. **Most interactions are not checked**, and the screens say so.
- **For older adults:** from 65 (by birth year), the medicines Table 2 of the Beers Criteria advises avoiding or limiting. Examples are first-generation antihistamines, benzodiazepines and Z-drugs, sulfonylureas, long-term PPIs and NSAIDs, aspirin to prevent a first heart attack or stroke, and digoxin above 0.125 mg a day.
- **Kidney function:** the latest *checked* eGFR against the metformin label (below 30 do not use; below 45 weigh continuing) and, from 65, Table 6 of the Beers Criteria. The Beers limits are in creatinine clearance; the eGFR is used as an estimate and the caution says so. A high creatinine with no eGFR is reported as it is, with no limit applied.

### Repository checks

Every push and pull request runs, besides the tests:

- **Secret scan** with [gitleaks](https://github.com/gitleaks/gitleaks) over the whole git history. A key or token committed by mistake fails CI.
- **`npm audit`**. A high or critical advisory in a package that ships to users fails CI. Advisories that affect only build and test tools are reported in the log but do not fail it; the known ones are fixed with `overrides` in package.json.
- **Dependabot** ([.github/dependabot.yml](.github/dependabot.yml)) opens weekly update pull requests for npm packages and GitHub Actions (minor and patch updates grouped; version updates wait 3 days after a release, security updates do not).
- **CodeQL** ([.github/workflows/codeql.yml](.github/workflows/codeql.yml)) runs GitHub's static analysis with the default JavaScript/TypeScript queries on pushes to main, on pull requests and every Monday. Findings appear under Security → Code scanning. It needs no secret.
- **Pinned actions.** Every GitHub Action is pinned to a full commit SHA with its version in a comment, and CI fails if one is not. Checkouts keep no token, and CI installs with `npm ci --ignore-scripts`, so no dependency's install script runs.
- **Ignored secret files.** CI checks that `.env*` (except `.env.example`), `*.pem`, `*.key` and `.carevault-local/` are git-ignored, and that no tracked file matches an ignore rule.
- **End-to-end smoke tests** ([e2e/](e2e/)): the production build in headless Chromium, on a phone and a desktop screen. They cover the first visit with the sample family, the emergency card (also offline, from the service worker), an Ask answer with its trace, a question kept for the doctor with nothing sent, and every main page with one heading and no console errors. Run them with `npm run e2e` (about 15 s; the first time, `npx playwright install chromium`). No server or keys are needed. A failed run leaves a report: `npx playwright show-report`.
- **Lighthouse budgets** ([lighthouserc.cjs](lighthouserc.cjs)): after the build passes, the `lighthouse` job serves the production build and runs Lighthouse (mobile, 3 runs each) on `/welcome`, `/welcome?new=profile` and a share link opened without its key. It fails below accessibility 0.95, best practices 0.9, SEO 0.8, or performance 0.9 on the second and third page. On `/welcome`, performance below 0.8 is only a warning, because on shared CI runners the same build scored 0.72 to 0.86. Last measured: performance 0.86 / 1.00 / 1.00 and accessibility 1.00 on all three. The reports are kept as the `lighthouse-reports` artifact for 14 days and uploaded nowhere else. Run it with `npm run lighthouse` (about a minute).

GitHub's own secret scanning and push protection are on by default for public repositories; a repository admin can confirm them under Settings → Code security.

## Run it locally

You need Node.js 22.22.2 or later (24.15+ or 26+ also work).

```bash
npm ci
cp .env.example .env
```

**Explore it on the sample data (no server, no keys):** keep `VITE_USE_MOCK=true` in `.env`, then

```bash
npm run dev
```

open the address it prints (http://localhost:5173) and choose **Try the sample profiles**. The mock services keep everything in memory, so a page reload starts again from the sample data.

**The real app, storing data in your browser:** set `VITE_USE_MOCK=false`, then in two terminals

```bash
npm run dev:server   # the API on http://localhost:8787
npm run dev          # the app; /api is proxied to the server
```

The app works without any keys. Cloud reading, the Ask assistant and sharing need their settings in `.env` (`GEMINI_API_KEY`, `GEMINI_MODEL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`). Without them those features say they are not set up, and everything else keeps working. On your own machine, `SHARE_STORE=local` makes share links work without Supabase: they are kept in `.carevault-local/shares.json`, which git ignores. Never commit a real `.env`.

For local use, set `GEMINI_API_KEY` and `GEMINI_MODEL` on the server and leave `EXTRACT_ACCESS_CODE` empty. Use the app on localhost with the API on the same origin or through the local Vite proxy. The server checks the loopback connection and browser request headers. This mode assumes a trusted computer. Keep local development servers private.

**Production build:** `npm run build`, then `npm start` serves the app and the API on `PORT` (default 8787).

**Before putting it on the internet:**

- For hosted AI, set a random `EXTRACT_ACCESS_CODE` of at least 12 characters on the server and the authenticated reverse proxy. Keep the upstream private. The proxy must strip any incoming `x-access-code` and add the secret only on authorized requests to `POST /api/ask` and `POST /api/extract`. Never expose it to browsers or set it in a `VITE_` variable. Deployments that previously used patient-entered codes need this proxy configuration before upgrading.
- With no proxy, set `AI_ACCESS_CODE` (at least 12 characters) instead. Visitors type it once, in Ask's AI offer; the server checks it, allows 5 tries per caller every 15 minutes, and keeps them signed in for 12 hours with an HttpOnly, SameSite=Strict cookie sent only to `/api`. AI requests without it are refused, so only people you give the code to can use the model. Changing the code signs everyone out.
- `AI_PUBLIC=true` instead turns AI on for every visitor of the site, with no code. Requests are still accepted only from the site's own pages, and the per-caller and daily limits below bound the cost.
- The assistant shares the cloud-reading limits: questions and pages count together, per caller, per browser session and for the whole server (docs/SECURITY.md, "AI access"). With Supabase set up the counts survive a restart.
- `TRUSTED_PROXIES` is the number of proxies in front of the server (usually 1 on a hosting platform). Left out, the `x-forwarded-for` header is ignored and the limits count the address that connects.
- `EXTRACT_PER_HOUR` (per caller, default 30), `AI_PER_CALLER_PER_DAY` (100), `AI_PER_SESSION_PER_HOUR` (20), `AI_PER_SESSION_PER_DAY` (60) and `AI_PER_DAY` (the whole server, default 300; `EXTRACT_PER_DAY` still works) bound the cost of AI.
- Serve it over HTTPS. The server sends a content security policy and the other security headers itself.
- To host it without keeping a computer on (the site on Render's free plan, Ask's open model Qwen on Modal), see [DEPLOY.md](DEPLOY.md).
- How the reader, checker, review and Ask agents fit together, with their guardrails: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

**Checks:** `npm run check` runs the typecheck, every test and the production build. `npm run lint` runs ESLint.

## The sample data

**Try the sample profiles** loads two invented people. The sample calendar is fixed on Saturday 14 November 2026, so the demo always reads the same.

- **Ramesh Iyer** (father, 71), cared for by his daughter Anjali:
  - doctors Dr. Kavita Rao (cardiology) and Dr. Suresh Menon (diabetology);
  - three prescriptions, a lipid profile, an ECG report, and an HbA1c report from email with no date on it, waiting to be filed;
  - a routine of six medicines taken, Atorvastatin 10 mg whose use is not confirmed, and two paracetamol products (Dolo 650 and Crocin Advance 500, 3,450 mg a day if both are taken as entered);
  - an allergy to sulfa drugs;
  - a visit with Dr. Rao on Wednesday 18 November 2026 at 10:30 am, with two questions ready.
- **Lakshmi Iyer** (mother, 68): one thyroid report, Levothyroxine 50 mcg, no known allergies. She is there to show that nothing crosses between profiles.

The documents are synthetic PDFs in `public/sample-docs/`.

## Tech stack

| Layer | Choice |
| --- | --- |
| App | Vite, React, TypeScript, React Router, Tailwind CSS, Motion, lucide-react, installable PWA |
| Local records | Dexie over IndexedDB |
| Rules | Pure TypeScript, tested with Vitest: matching, totals, review proposals and the verification gate are deterministic, never model output |
| Reading on the device | pdf.js for text PDFs, Tesseract.js for photos (its files are served by this app, and kept for offline use after the first photo), a bundled drug reference (894 products and 267 ingredients: Indian brands from their makers' lists and generics from the National List of Essential Medicines 2022; sources in [src/core/drugref/SOURCES.md](src/core/drugref/SOURCES.md)) |
| Cloud reading | Qwen3-VL 8B, an open vision model on Modal (vLLM, strict JSON schema), or Gemini with a paid key; called only from the server, only with consent, and for a photo only the cropped and covered copy the person agreed to |
| Sharing | Web Crypto AES-GCM, `qrcode`, one Supabase table holding ciphertext |
| Server | Node with Hono |

**Offline use.** A service worker (vite-plugin-pwa, Workbox) saves the app's files on the device on the first visit, so CareVault opens without a connection in Chrome, Safari and installed home-screen apps. If one file fails to download, for example while the free server is still waking up, the install is tried again on its own after 10 seconds, then 30 s, 1, 2 and 5 minutes, and whenever the connection comes back ([src/ui/lib/offline.ts](src/ui/lib/offline.ts)). Settings › This device › Offline use says whether it is ready and has a **Try again now** button. The server sends `no-cache` for the service worker and the app shell, so a new deploy is picked up.

The UI talks to one interface, `CareVaultServices` (`src/contract/services.ts`). The real implementation is in `src/core`; an in-memory mock with the same behaviour is in `src/ui/mock/v2`.

## Project layout

```
src/contract/   the interface both sides build against, and the sample case
src/core/       database, rules, reading, sharing, Gmail, backup
src/ui/         screens, components, hooks, mock services
server/         Hono server: cloud reading and the share store
docs/specs/     the build specification
docs/screenshots/  every screen at desktop and phone size
```
