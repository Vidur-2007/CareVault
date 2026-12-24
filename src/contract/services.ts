// CareVault contract v2: the services interface both laptops build against.
// FROZEN after Phase 0. Copied from docs/specs/00-overview.spec.md, section 8; change only
// through docs/contract-requests-<side>.md. The v1 contract is in ./legacy until the merge checkpoint.

import type { ActivityEntry } from './activity';
import type { AssistantOptions, CloudPreview, GeneralAnswer, GeneralOptions, PreviewOptions } from './askCloud';
import type * as T from './types';

export interface CareVaultServices {
  profiles: {
    list(): Promise<T.Profile[]>;
    create(input: Omit<T.Profile, 'id' | 'createdAt'>): Promise<T.Profile>;
    update(id: T.ID, patch: Partial<Omit<T.Profile, 'id' | 'createdAt'>>): Promise<T.Profile>;
    loadSampleProfile(): Promise<T.Profile>;            // seeds both sample profiles, idempotent
    // Deletes the profile and everything that belongs to it on this device, after turning off its
    // active share links. Rejects with 'network' and deletes nothing when a link cannot be turned
    // off, unless leaveLinks is true (the link then works until it expires).
    remove(id: T.ID, opts?: { leaveLinks?: boolean }): Promise<void>;
    prescribers(profileId: T.ID): Promise<T.Prescriber[]>;
    // Returns the existing prescriber when the name matches case-insensitively.
    addPrescriber(profileId: T.ID, input: { name: string; specialty: string }): Promise<T.Prescriber>;
  };

  documents: {
    // Stores the original first, as 'pending_review'. Reading happens afterwards.
    add(profileId: T.ID, file: Blob, meta: { source: T.DocumentRecord['source']; title?: string }):
      Promise<{ record: T.DocumentRecord; duplicate: T.DuplicateInfo | null }>;
    get(id: T.ID): Promise<T.DocumentRecord>;
    list(profileId: T.ID): Promise<T.DocumentRecord[]>;           // newest clinical date first, undated last
    update(id: T.ID, patch: Partial<Pick<T.DocumentRecord,
      'kind' | 'title' | 'clinicalDate' | 'prescriberId' | 'facility' | 'tags' | 'testNames' | 'starred'>>):
      Promise<T.DocumentRecord>;                                   // clinicalDate: the printed date (its document_date
                                                                   // evidence) keeps dateSource 'document' and confirms it;
                                                                   // another date makes it 'user' and corrects the evidence
    file(id: T.ID): Promise<T.DocumentRecord & { blob: Blob }>;    // also works for the shipped sample documents
    fileRecord(id: T.ID): Promise<T.DocumentRecord>;               // marks it 'filed'
    remove(id: T.ID): Promise<{ snapshotsMentioning: T.ID[]; activeShares: T.ShareLink[] }>;
    assignProfile(id: T.ID, profileId: T.ID): Promise<T.DocumentRecord>;  // for unassigned email imports;
                                                                          // confirms the patient_name evidence
    fields(id: T.ID): Promise<T.FieldEvidence[]>;
    reviewFields(id: T.ID, decisions: T.FieldDecision[]): Promise<T.FieldEvidence[]>;
  };

  reading: {
    // Reads a stored document. Never stores routine changes. Human field decisions are kept on re-read.
    // cloudImage: the image the person prepared (cropped, name, phone number and address covered),
    // saw and agreed to send; it is sent instead of the original, which never leaves the device.
    // deviceOnly: the cloud reader could not be used, so what this device read is returned even
    // when it read poorly (every value is then checked); nothing is sent.
    read(documentId: T.ID, opts: { allowCloud: boolean; cloudImage?: Blob; deviceOnly?: boolean }): Promise<T.ExtractionCandidate>;
    // Wakes a cloud reader that sleeps when unused, while the person prepares the photo. Sends no
    // image and no record. Never rejects.
    warm(): Promise<void>;
  };

  prescriptions: {
    // Stores the prescription lines. Never changes the routine. Returns the proposal,
    // or null when nothing differs from the routine. The field evidence is the source of truth:
    // flagged or unknown values keep their evidence value whatever `lines` says; an 'extracted'
    // value edited in `lines` becomes user_corrected. Saving never confirms a value: only
    // documents.reviewFields does, so an unchecked line stays unverified.
    save(documentId: T.ID, prescriberId: T.ID, lines: T.ExtractedLine[]):
      Promise<{ lines: T.PrescriptionLine[]; proposal: T.RoutineProposal | null }>;
    lines(documentId: T.ID): Promise<T.PrescriptionLine[]>;
  };

  routine: {
    list(profileId: T.ID): Promise<T.RoutineMedicine[]>;
    get(id: T.ID): Promise<T.RoutineMedicine>;
    // Both histories are newest first (latest event at index 0).
    history(medicineId: T.ID): Promise<T.RoutineEvent[]>;   // newest first, as is profileHistory
    profileHistory(profileId: T.ID): Promise<T.RoutineEvent[]>;
    revision(profileId: T.ID): Promise<number>;
    add(profileId: T.ID, input: T.RoutineMedicineInput,
      opts: { status: 'taking' | 'uncertain'; source: T.RoutineSource; documentId: T.ID | null }):
      Promise<T.RoutineMedicine>;
    update(id: T.ID, patch: Partial<T.RoutineMedicineInput>): Promise<T.RoutineMedicine>;
    setStatus(id: T.ID, status: T.RoutineStatus): Promise<T.RoutineMedicine>;
    undo(eventId: T.ID): Promise<T.RoutineMedicine>;
    // Contextual review
    proposalFor(documentId: T.ID): Promise<T.RoutineProposal | null>;  // recomputed if the routine changed
    decide(proposalId: T.ID, decisions: T.RowDecision[], expectedRevision: number):
      Promise<{ proposal: T.RoutineProposal; changed: T.RoutineMedicine[]; questionsAdded: T.Question[] }>;
    dismiss(proposalId: T.ID): Promise<T.RoutineProposal>;
    // Batch review of migrated (legacy) entries
    resolveLegacy(profileId: T.ID, takingIds: T.ID[], notTakingIds: T.ID[]): Promise<T.RoutineMedicine[]>;
    ingredientTotals(profileId: T.ID): Promise<T.IngredientTotal[]>;
  };

  // What the family records about each dose, and what is left at home (contract/doses.ts).
  // Nothing here changes the medicine list.
  doses: {
    // The doses logged for the profile from one day to another, inclusive; oldest first.
    list(profileId: T.ID, from: T.ISODate, to: T.ISODate): Promise<T.DoseLog[]>;
    // Logs a dose of a medicine of the list. A dose at a set time replaces the earlier log of the
    // same medicine, day and time; doses taken when needed are each kept. Not for a day after today.
    log(medicineId: T.ID, input: { day: T.ISODate; slot: T.DoseSlot; status: T.DoseStatus }): Promise<T.DoseLog>;
    remove(logId: T.ID): Promise<void>;
    supplies(profileId: T.ID): Promise<T.MedicineSupply[]>;
    // How many are left, the day they were counted (today when absent) and the expiry date.
    setSupply(medicineId: T.ID, input: { unitsLeft: number | null; countedOn?: T.ISODate | null; expiresOn: T.ISODate | null }): Promise<T.MedicineSupply>;
  };

  health: {
    list(profileId: T.ID): Promise<T.HealthEntry[]>;
    add(profileId: T.ID, input: Omit<T.HealthEntry, 'id' | 'profileId' | 'recordedAt'>): Promise<T.HealthEntry>;
    remove(id: T.ID): Promise<void>;
  };

  labs: {
    // Every result of the profile, newest first; undated results last.
    list(profileId: T.ID): Promise<T.LabResult[]>;
    forDocument(documentId: T.ID): Promise<T.LabResult[]>;
    // Reads the values printed in a stored text PDF as 'read' results. Results the user has
    // checked or corrected are kept; earlier unchecked ones are replaced. A photo or scanned
    // page yields nothing: its values are typed in.
    read(documentId: T.ID): Promise<T.LabResult[]>;
    // A result typed by the user: on a stored report (documentId), or from a paper report
    // that is not stored (documentId null, with takenOn). Typed results count as checked.
    add(profileId: T.ID, documentId: T.ID | null, input: T.LabResultInput): Promise<T.LabResult>;
    review(decisions: T.LabDecision[]): Promise<T.LabResult[]>;
  };

  attention: {
    list(profileId: T.ID): Promise<T.AttentionItem[]>;
    // The shared safety findings (contract/prescriptionCheck.ts) for these confirmed lines taken
    // with the medicines that may be taken now: only those that involve a line. Nothing is stored.
    check(profileId: T.ID, lines: T.ExtractedLine[]): Promise<T.AttentionItem[]>;
  };

  records: {
    search(profileId: T.ID, query: T.RecordQuery): Promise<T.RecordHit[]>;
    ask(profileId: T.ID, question: string): Promise<T.AskAnswer>;
    // Answers from this profile's own records with the server's language model. Rejects with
    // 'cloud_consent_required' until settings.setAssistantAllowed(true), 'not_configured' when the
    // server cannot provide AI access, and 'network' when it cannot be reached.
    // options.onDevice: answered by the model in this browser instead; nothing is sent and no
    // consent is needed (contract/askCloud.ts).
    askAssistant(profileId: T.ID, question: string, options?: AssistantOptions): Promise<T.AssistantAnswer>;
    // Exactly what askAssistant would send to the server, masked: nothing is sent. 'not_found'
    // when there are no records to send.
    previewAssistant(profileId: T.ID, question: string, options?: PreviewOptions): Promise<CloudPreview>;
    // A general health question (about a condition, test or medicine in general) to the server's
    // general model (Gemini): only the question, masked with this profile's names, never a record.
    // 'cloud_consent_required' until AI is allowed; 'not_configured' when the server has no
    // general model (settings.get().generalAvailable); 'network' when it cannot be reached.
    // options.approved, for both: the preview the family saw; 'stale', and nothing sent, if what
    // would go is no longer exactly that.
    askGeneral(profileId: T.ID, question: string, options?: GeneralOptions): Promise<GeneralAnswer>;
    // options.history (both previews): the conversation so far; its earlier turns are masked and shown too.
    previewGeneral(profileId: T.ID, question: string, options?: PreviewOptions): Promise<CloudPreview>;
  };

  visits: {
    next(profileId: T.ID): Promise<T.Visit | null>;
    save(visit: Omit<T.Visit, 'id'> & { id?: T.ID }): Promise<T.Visit>;
    addQuestion(visitId: T.ID, text: string, link?: { medicineId?: T.ID; documentId?: T.ID }): Promise<T.Visit>;
    removeQuestion(visitId: T.ID, questionId: T.ID): Promise<T.Visit>;
    setSharedDocuments(visitId: T.ID, documentIds: T.ID[]): Promise<T.Visit>;
  };

  passport: {
    live(profileId: T.ID): Promise<T.Passport>;        // computed now, never stored
    snapshot(profileId: T.ID, reason: T.PassportSnapshot['reason']): Promise<T.PassportSnapshot>;
    // Reuses the latest snapshot when the live passport is identical to it.
    snapshots(profileId: T.ID): Promise<T.PassportSnapshot[]>;   // newest first
    getSnapshot(id: T.ID): Promise<T.PassportSnapshot>;
  };

  sharing: {
    // documentIds: the reports to freeze into the link with the passport (their checked values,
    // never the original files). Absent: the passport only. Rejects with 'unknown' when the
    // encrypted share would be larger than the server accepts (measure says so beforehand).
    // hours: from ten minutes (1/6) to one day (24). once: the link opens for the first person
    // only; 'not_configured' when the server cannot do that yet (settings.get().shareOpenOnce).
    create(snapshotId: T.ID, hours: number, documentIds?: T.ID[], options?: { once?: boolean }): Promise<T.ShareLink>;
    measure(snapshotId: T.ID, documentIds: T.ID[]): Promise<T.ShareSize>;
    list(profileId: T.ID): Promise<T.ShareLink[]>;     // never returns another profile's links
    listUnowned(): Promise<T.ShareLink[]>;            // v1 links whose owner cannot be proven; Settings only
    revoke(id: T.ID): Promise<void>;
    // Public /share/:id page. preview: what the page shows first; it never uses up an open-once link
    // (a chat app fetching the link for a preview card must not). open: View passport, which opens
    // it, and for an open-once link counts as its one opening ('expired' with LINK_USED_MESSAGE after).
    preview(id: T.ID, key: string): Promise<T.SharePreview>;
    open(id: T.ID, key: string): Promise<T.SharedPassport>;
  };

  gmail: {
    connect(): Promise<void>;
    findCandidates(profileId: T.ID): Promise<T.GmailCandidate[]>;   // one row per PDF attachment
    importAttachment(profileId: T.ID, messageId: string, attachmentId: string):
      Promise<{ record: T.DocumentRecord; duplicate: T.DuplicateInfo | null }>;
  };

  backup: {
    // A new backup needs a passphrase of BACKUP_PASSPHRASE_MIN characters; extras are the
    // features' own data kept in this browser (readings, handover notes), saved with the records.
    export(passphrase: string, extras?: T.DeviceExtras): Promise<Blob>;
    import(file: Blob, passphrase: string): Promise<T.BackupRestored>;  // reads v1, v2 and v3 backups, with any passphrase
  };

  settings: {
    // cloudCodeSaved: legacy device storage only. No code is sent by the browser.
    // assistantAllowed: records may be sent to the server's language model to answer questions.
    // assistantAvailable, cloudReadingAvailable: the server says it can answer or read. A hosted app
    // without a model, or without a gateway or an AI access code, says no, and the app does not offer them.
    // assistantModel: which model answers ('qwen': the open model on Modal), so the offer names it.
    // aiSignInNeeded: the server asks for its AI access code, and this browser has not given it yet.
    get(): Promise<{
      cloudReadingAllowed: boolean; assistantAllowed: boolean; cloudCodeSaved: boolean; lastBackupAt: T.ISODateTime | null;
      assistantAvailable: boolean; cloudReadingAvailable: boolean;
      assistantModel: 'gemini' | 'qwen' | null; aiSignInNeeded: boolean;
      // generalAvailable: the server answers general health questions (Gemini, question only).
      // assistantBackup: the private model has a backup endpoint for when the first is slow.
      generalAvailable: boolean; assistantBackup: boolean;
      // The server can make links that open only once, and says when a link was opened.
      shareOpenOnce: boolean;
    }>;
    // Gives the server its AI access code; it keeps this browser signed in for 12 hours.
    // 'bad_passphrase' when the code is wrong.
    signInAi(code: string): Promise<void>;
    signOutAi(): Promise<void>;
    // Starts the server's model if it is asleep, so the first answer comes sooner. Sends no records,
    // and never fails: a model that cannot be woken just answers more slowly.
    warmAssistant(): Promise<void>;
    setCloudReadingAllowed(value: boolean): Promise<void>;
    setAssistantAllowed(value: boolean): Promise<void>;
    setCloudCode(code: string | null): Promise<void>;        // null or empty removes it
  };

  // The privacy activity log (contract/activity.ts): each time something left this device, newest
  // first, kept on the device only. No medical values, questions, record text, tokens or keys.
  activity: {
    list(): Promise<ActivityEntry[]>;
    clear(): Promise<void>;
  };

  // Encrypting the records on this device (core/v2/vault/). Off until turned on. The records key
  // is in this tab's memory only while unlocked. 'bad_passphrase' for a passphrase that is too
  // short or wrong; 'records_locked' when the key is needed and this tab is locked.
  vault: {
    status(): Promise<T.VaultStatus>;
    // Starts encrypting with this passphrase; returns the recovery code, shown once. Every new row
    // is sealed from now on; convert() seals the rows already there.
    begin(passphrase: string): Promise<{ recoveryCode: string }>;
    // Carries on the conversion that was started (encrypting or decrypting), in batches that can
    // stop and carry on later. onProgress: rows converted so far, of how many.
    convert(onProgress?: (done: number, total: number) => void): Promise<void>;
    unlock(passphrase: string): Promise<boolean>;                  // false when wrong
    recover(code: string, newPassphrase: string): Promise<boolean>; // false when the code is wrong
    changePassphrase(current: string, next: string): Promise<void>;
    newRecoveryCode(passphrase: string): Promise<string>;           // the old code stops working
    turnOff(passphrase: string): Promise<void>;                     // then convert() decrypts
    lock(): Promise<void>;
    // Short texts the app keeps outside the records (readings, notes): sealed when encrypted.
    sealText(place: string, text: string): Promise<string>;
    openText(place: string, stored: string): Promise<string>;
  };

  device: {
    // Whether the browser promised not to clear this site's data when space runs low.
    // null: the browser does not say.
    storage(): Promise<{ persisted: boolean | null }>;
    keepStorage(): Promise<{ persisted: boolean | null }>;   // asks the browser; may show a prompt
    // Deletes every profile, record and setting on this device. Same rule for links as profiles.remove.
    // Works while locked too (a forgotten passphrase): the encryption key goes with the records.
    eraseAll(opts?: { leaveLinks?: boolean }): Promise<void>;
  };

  subscribe(listener: () => void): () => void;
}
