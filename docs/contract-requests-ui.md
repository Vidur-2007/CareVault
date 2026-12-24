# Contract requests from the UI side

## 1. Add a doctor when a prescription comes from a new prescriber (raised 2026-11-18, phase 4)

**Problem.** When an uploaded prescription is from a doctor who is not yet in `profiles.prescribers(profileId)`, the UI cannot add them. The contract has no write method for prescribers. `prescriptions.apply` needs a `prescriberId`, so today the caregiver must pick an existing doctor. A prescription from a new doctor cannot be saved as a prescription.

**Proposed change** (additive, `src/contract/services.ts`):

```ts
profiles: {
  // ...existing methods
  addPrescriber(profileId: T.ID, input: { name: string; specialty: string }): Promise<T.Prescriber>;
};
```

**UI until then.** The details step shows "“Dr. X” was read from the document but is not one of this profile’s doctors." The caregiver can still save the file under another type, such as Other.

## 2. Precache the pdf.js worker for offline previews (raised 2026-11-18, phase 4)

**Problem.** `vite.config.ts` precaches `**/*.{js,css,html,svg,png,ico,woff2}`. The pdf.js worker is emitted as `assets/pdf.worker.min-*.mjs`, so it is not precached. Offline, PDF thumbnails and the document preview fall back to an icon and the download link.

**Proposed change** (`vite.config.ts`, frozen):
- Add `mjs` to `workbox.globPatterns`.
- Raise `workbox.maximumFileSizeToCacheInBytes` to about 3 MB, because the worker is about 1.3 MB, under the 2 MB default, but close to it.

Low priority. Images and everything else already work offline.

## Status update (2026-11-18, phase 7 trial on the real services)

- **#1 (add a prescriber)** is also raised by the core side as their request #1, with the same method. One agreed change to `src/contract/services.ts` would close both.
- **The sample visit date** (from `progress-ui.md`) is solved by the core: the real services keep the sample profile's calendar on 14 Nov 2026, as the mock does.

## 3. The merged build fails: the PWA precache meets the OCR bundle (raised 2026-11-18, phase 7) (urgent)

**Problem.** On `feat/ui` + `feat/core` merged, `npm run build` (and so `npm run check`, CI and deployment) fails:

```
Configure "workbox.maximumFileSizeToCacheInBytes" to change the limit: the default value is 2 MiB.
  - assets/worker-entry-*.js is 11.3 MB, and won't be precached.
  - assets/dist-*.js is 10.5 MB, and won't be precached.
```

vite-plugin-pwa 2 treats this as an error. The two files are PaddleOCR.js (onnxruntime-web and OpenCV.js), which the real reading code imports lazily. Neither branch fails alone: `feat/core`'s `main.tsx` is still the phase 0 placeholder, so its build never includes the reading code.

**Proposed change** (`vite.config.ts`, frozen), in `VitePWA({ workbox })`:

```ts
globIgnores: ['**/worker-entry-*.js', '**/dist-*.js', '**/ort*.wasm'],
```

The OCR engine should not be precached: it loads on the first scan, as core spec §5 says. If the file names are not stable enough to match, raising `maximumFileSizeToCacheInBytes` is the other way to stop the error.

**Also for the core side:** about 22 MB of OCR code ships with the app even if Tesseract stays the default. Until the phone test decides the engine, consider leaving PaddleOCR out of the build.

## 4. Reading a pack photo: the product name is taken from the subtitle (raised 2026-11-18, phase 7) (core)

On a clear, flat pack photo printed with "DOLO 650" in large type and "Paracetamol Tablets IP 650 mg" below it, `reading.read` returned `productName: "Paracetamol Tablets IP 650 mg"`. The ingredient and strength were right. The drug reference knows "Dolo 650", so the brand line should win.

The UI marks the field "Check this" and the caregiver can correct it, so this is not blocking.

## 5. Error messages with technical detail (raised 2026-11-18, phase 7) (core, FYI)

Some real service messages carry text meant for developers:
- "The link could not be created (503). Please try again."
- "The passport could not be loaded (503)."
- "Gmail import is not set up: VITE_GOOGLE_CLIENT_ID is missing."

The UI now rewrites these before showing them (`src/ui/hooks/toServiceError.ts`):
- `network` becomes "CareVault could not reach the server. Check the internet connection and try again.";
- status codes are removed;
- setting names become "This feature is not set up on this copy of CareVault yet."

Nothing is needed. If the core prefers to send caregiver-ready text, the UI keeps working either way.

**#3 applied on `main` (2026-11-18), with the human's approval:** `workbox.globIgnores: ['**/worker-entry-*.js', '**/dist-*.js']` in `vite.config.ts`. Checked on a merge of `main` and `feat/core`: `npm run check` passes (489 tests). The two OCR files are still emitted and load on the first scan; they are not precached.

---

# v2

## Status of the v1 requests (2026-11-23)

| v1 request | Status in v2 |
| --- | --- |
| #1 add a prescriber | **Resolved:** `profiles.addPrescriber` is in contract v2 (§8.2). |
| #2 precache the pdf.js worker | **Still open.** The worker (`assets/pdf.worker.min-*.mjs`) is still not precached, so PDF previews do not work offline. One line in `vite.config.ts`: add `mjs` to `globPatterns`. Low priority. |
| #3 OCR bundle and precache | Applied on `main`. |
| #4 pack name from the subtitle | Core; still open on their side. |
| #5 technical error text | **Resolved:** v2 adds `not_configured`, and UI spec §8 fixes the wording. |

## v2-1. Field values: their format, and whether `lines` or the evidence wins (raised 2026-11-23, step 0)

**Why the UI cannot build it as written.** Verification happens on `FieldEvidence` (`reviewFields`). The routine is written from `ExtractedLine` values (`prescriptions.save(documentId, prescriberId, lines)`, and `routine.add(..., { documentId })` for packs). The contract does not say how the two meet:

1. **`FieldEvidence.value` is a string with no defined format per field.** For a strength, is it `"75"` or `"75 mg"` (there is a separate `unit` field)? For `frequency`, is it doses per day (`"1"`) or the printed pattern (`"0-1-0"`)? For `document_date`, is it ISO `YYYY-MM-DD`? For `ingredient`, is it the normalized name? The UI writes `correct` values and the core parses them, so both must agree.
2. **Which value reaches the routine?** After the user corrects Aspirin's strength to 75 mg in `reviewFields`, does `prescriptions.save` take the strength from the `lines` the UI passes, or rebuild it from the evidence? If `lines` says 75 and the evidence says something else (or the reverse), which wins, and is that an error? This is the safety gate of overview §2 ("No unverified critical value reaches the routine"). It must not depend on the UI copying values correctly.

**Proposed change** (types comments and §9.2, no new methods):
- `FieldEvidence.value` formats:
  - `medicine_name`: the product name as text;
  - `ingredient`: the normalized lowercase name;
  - `strength`: a decimal number with no unit (`"75"`, `"0.5"`);
  - `unit`: one of `DoseUnit`;
  - `frequency`: doses per day as a decimal number (`"1"`);
  - `instruction`: free text;
  - `document_date`: `YYYY-MM-DD`;
  - `patient_name`: free text.
- **The evidence is the source of truth for every critical field that has evidence.** `prescriptions.save` and `routine.add(..., { documentId })` rebuild those fields from the latest `user_confirmed` / `user_corrected` evidence and ignore the values passed in `lines`. Fields without evidence come from `lines`. `PrescriptionLine.verified` is computed from the evidence as now.

The UI will still pass corrected values in `lines` (they come back from `reading.read` / `documents.fields`), so either answer works for the UI. The point is to define it once, for both sides.

## v2-2. "Retake the photo, keeping all decisions": no way to replace a record's original (raised 2026-11-23, step 0)

**Why the UI cannot build it as written.** UI spec §4.6 has *Retake the photo (back to capture for this record, keeping all decisions)*. The contract can only add a new record (`documents.add`). Field decisions belong to a `documentId`, so a retaken photo saved as a new record starts with no decisions. Re-reading the old record reads the old, blurry photo again.

**Proposed change** (`src/contract/services.ts`, `documents`):

```ts
// Adds a better photo or scan of the same document. The earlier original is kept (never lost)
// and the new one becomes the one that is read and shown first. Field decisions are kept.
replaceOriginal(id: T.ID, file: Blob): Promise<T.DocumentRecord>;
```

The earlier file stays available, following principle §2 "The original file is always kept". A `reading.read(id, …)` afterwards reads the new file and keeps every human decision (§9.2 already says re-reading keeps them).

**Until it is agreed:** *Retake the photo* will save the new photo as a new record, and say plainly that decisions start again. Or the action is left out of step 4. The human chooses; the default is to leave it out.

## v2-3. Pack photos have no document kind (raised 2026-11-23, step 0)

**Why it matters.** UI spec §4.4 step 7 ends the flow for *pack photos* with "Add it to the routine?". `DocumentKind` has no value for a medicine pack, so neither `ExtractionCandidate.kind` nor the stored record can say "this is a pack". The UI would have to guess. In v1 the guess leaked pack photos into "Reports to share" (fixed in phase 7 with a heuristic).

**Proposed change** (`src/contract/types.ts`):

```ts
export type DocumentKind =
  | 'prescription' | 'lab_report' | 'imaging' | 'test' | 'discharge_summary'
  | 'consultation' | 'certificate' | 'medicine_pack' | 'other';
```

The core classifier returns `medicine_pack` when the page reads as a pack (a product from the drug reference, a composition line, no prescriber or patient). The user can change it in the details step like any kind. Records lists them under "Medicine packs". Reports to share never offers them.

**Until it is agreed:** the UI treats a document as a pack when `kind` is `other` and the reading returned exactly one medicine line. It says so in a code comment and the progress file.

## v2-4. Setting the date or patient by hand and its field evidence (raised 2026-11-23, step 0) (clarification)

**Question.** If `document_date` evidence is `needs_verification` and the user types the date in the details step (`documents.update({ clinicalDate })`, which sets `dateSource: 'user'`), does that evidence become `user_corrected`? If not, the record stays in "Needs attention" (`unverified_fields`) after the user has fixed it. The same question applies to `patient_name` after `assignProfile`.

**Proposed rule** (§9.2): `documents.update` with `clinicalDate` marks any `document_date` evidence of that document `user_corrected` with the new value (or `unknown` when set to null). `assignProfile` marks `patient_name` evidence `user_confirmed`. Otherwise the UI must also call `reviewFields` in the same step, and the contract should say that instead.

## v2-5. `RecordHit.matchedOn` vocabulary (raised 2026-11-23, step 0) (minor)

The UI shows "Matched: test name" from `matchedOn`. The values are only shown as an example in a comment (`['test name', 'doctor']`). Proposed fixed list, for mock and core alike: `'title' | 'tag' | 'test name' | 'facility' | 'doctor' | 'specialty' | 'kind' | 'date'`. It could stay `string[]`, with the list written in the comment. Not blocking.

## v2-6. A date read from the document becomes "Date set by you" (raised 2026-11-23, step 4)

**What happens.** `reading.read` stores only facts about the file on the record (pages, patient name and match); the date it read is a suggestion in the candidate. The core does the same on `feature/core`. So the date reaches the record only through `documents.update({ clinicalDate })`, which always sets `dateSource: 'user'`. After the add flow, every dated record says "Date set by you", even when the user simply accepted the date printed on it. `dateSource: 'document'` can then only come from seeds or migration. Overview §9.1 and UI spec 4.5 expect "Date from the document".

**Proposed rule** (§9.1, no new method): `documents.update` with a `clinicalDate` equal to the value of that record's `document_date` evidence keeps `dateSource: 'document'` and marks that evidence `user_confirmed`. A different date sets `'user'` and marks the evidence `user_corrected`, as v2-4 proposes.

**UI until then.** The details step sends the date the user accepts. The record then shows "Date set by you" for a date that was read from the document.

## v2-7. "Yes, it is this profile's" after a patient-name mismatch (raised 2026-11-23, step 4) (clarification)

On `mismatch`, UI spec 4.4 asks "Is it for <profile name>?". For *Yes*, the UI confirms the `patient_name` evidence with `reviewFields`. On `feature/core`, `assignProfile` to the same profile changes nothing, so that is the only way to record the answer. `patientMatch` stays `mismatch`: the name on the paper really is different. Is that intended?
- If it is, the record page keeps showing "Name does not match", and the UI should also say "You confirmed it is <name>'s record" when the `patient_name` evidence is `user_confirmed`. The UI will do that.
- If not, which call settles it?

## v2-8. One list of safety findings for every output (done 2026-12-24) (added, optional field)

**What was wrong.** Possible conflicts showed every safety finding (a medicine under a recorded allergy, the same ingredient twice, the medicine cautions), but the passport carried only `flags`, the duplicate-ingredient lines. So the visit brief, the handover note, the share preview, print, snapshots, the shared page and the Passport side panel lost the allergy conflict and the cautions.

**Change.**
- `src/contract/safetyFindings.ts`: `safetyFindings()` gathers the existing rules, unchanged (`allergyItems`, each side's duplicate check, `safetyItems`), allergy conflicts first. Core and mock `attention.list` and `passport.live` both use it.
- `Passport.findings?: PassportFinding[]`, frozen with each snapshot and carried in share payloads. It is optional: passports frozen before it show their `flags` (`passportFindings()`), so old snapshots and old links open as before. `flags` is still filled, for older app versions reading a new link.
- The share client's schema accepts `findings`; payload versions are unchanged.

## v2-9. One clock: the sample's dates move to the day it is loaded (done 2026-12-24) (changed behaviour)

**What was wrong.** `todayFor` pinned the sample profiles to 14 Nov 2026, while Home, the dose schedule and the readings used the device's date. One screen said "today" was one day and the next screen another, and the banner had to explain it.

**Change.**
- `todayFor(profileId, deviceToday)` returns the device date for every profile. Its signature is unchanged.
- `src/contract/sampleDates.ts`: when the sample is loaded (core `loadSampleProfiles`, mock `seedSample`), every date in it moves by the days from 14 Nov 2026 to the load day, never back. Ids never move. Dates printed on the sample's papers stay as printed (`DocumentRecord.clinicalDate`, `LabResult.takenOn`): the sample PDFs are scans and cannot change, a record must match its original, and the tour's prescription (13 Nov 2026 on paper) must still follow Dr. Rao's latest stored one (28 Oct 2026).
- Core, at start-up: a sample loaded before this change is moved once to that day (`moveLoadedSampleDates`, settings key `sampleDatesRelative`). Only rows with the sample's own ids move, and in them only the values still as the fixture wrote them, so real profiles and what the family changed or added on a sample profile are never touched.
- Tests run on the sample's own calendar: UI tests start each test at 10:00 on 14 Nov 2026 (`src/ui/test/configureTesting.ts`), and core tests pass `now`.

## v2-10. Handwritten prescriptions: a prepared image, values to check, a safety check on lines (done 2026-12-24) (added, optional fields)

**What was missing.** A handwritten prescription could not be read: the device reads printed English only, and the cloud reader got the original photo, name and address included. Lines typed by hand had no way into the flow, and the safety rules ran only on the saved list.

**Change.**
- `reading.read(documentId, { allowCloud, cloudImage?, deviceOnly? })`. `cloudImage` is the image the person prepared and agreed to send (cropped, covered, re-encoded on the device); it is sent instead of the original, which never leaves the device. `deviceOnly` returns what the device read even when it is not good enough (the fallback when the cloud reader is down).
- `reading.warm()` wakes a reader that scales to zero (`POST /api/extract/warm`); it never rejects and sends nothing.
- `attention.check(profileId, lines)` runs the shared safety rules (`safetyFindings`) on lines that are not saved yet, beside the current list, and returns only the findings that involve a line. Nothing is stored. `src/contract/prescriptionCheck.ts` holds the shared parts.
- `FieldEvidence.suggestions?: string[]`: close matches from the device's medicine list, offered and never applied.
- `ServiceError.readerProblem?: ReaderProblem` (`asleep`, `budget`, `offline`, `refused`, `malformed`), from the `reason` of a failed `/api/extract`.
- `HANDWRITING_REASONS` in `src/contract/review.ts`: the reasons a handwritten value is asked about. Each makes the value need its own answer.
- `/api/extract` may answer `{ reader: 'handwriting', … }`, which the device reads field by field (`src/core/v2/reading/handwriting.ts`), without changing a name to the reference name.

## v2-11. Backups: readings and handover notes, and a 12-character passphrase (done 2026-12-24) (changed signatures)

**What was missing.** Home readings and handover notes are kept in the browser by their features, outside the records, so a backup left them out and a restore on a new phone lost them. A new backup could have an 8-character passphrase.

**Change.**
- `backup.export(passphrase, extras?: DeviceExtras)`: the features' own data (by feature id, then storage key) goes into the same encrypted payload. A passphrase shorter than `BACKUP_PASSPHRASE_MIN` (12) is refused with `bad_passphrase` and `BACKUP_PASSPHRASE_TOO_SHORT`.
- `backup.import(file, passphrase)` now returns `BackupRestored`, `{ extras }`; `extras` is null in a backup made before. Any passphrase opens a backup, so older ones made with 8 still restore.
- The UI collects and puts back the data with `src/ui/features/backupExtras.ts`, from each module's `stored` prefix (`FeatureModule.stored`), writing only keys under that prefix.

## Notes, not requests

- **Mock and core aligned in step 4:**
  - `prescriptions.save` marks the saved lines' `extracted` values `user_confirmed`;
  - `routine.add` with a `documentId` refuses only `needs_verification` or `unknown` values and confirms the `extracted` ones;
  - both now behave as `feature/core` does.
- **Missing sample PDFs.** `public/sample-docs/rx-rao-2026-11-13.pdf` (the demo prescription with "7? mg") and `thyroid-profile-lakshmi-2026-10-02.pdf` are not there yet. They are laptop A's per overview §10. Until they exist, the mock serves a generated placeholder PDF for them.
- **`src/services/index.ts` builds the v1 services on import.** I checked this is safe: v1's `createRealServices()` only constructs its Dexie object, and Dexie opens lazily, so the v2 app does not open the v1 database. Laptop A should keep the v1 constructor free of database calls until the checkpoint.
