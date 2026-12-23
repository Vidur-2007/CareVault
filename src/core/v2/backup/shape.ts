// The shape of every table in a backup, and what one row may point to. A restore replaces the
// whole device, so a file is checked completely before anything on the device changes.
//
// Rows are checked for the fields the app relies on; fields this version does not know are kept.
import { z } from 'zod';
import { DOSE_SLOTS, DOSE_STATUSES } from '../../../contract/doses';
import { MEAL_SLOTS, WEEKDAYS } from '../../../contract/schedule';
import type { Passport } from '../../../contract/types';
import { withScheduleFields } from '../rules/schedules';

const id = z.string().min(1);
const text = z.string();
const iso = z.string().refine((s) => !Number.isNaN(Date.parse(s)));
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const unit = z.enum(['mcg', 'mg', 'g', 'ml', 'IU']);
// 0 is how a strength that could not be read is stored.
const ingredients = z.array(z.looseObject({ name: text, strength: z.number().nonnegative(), unit }));
const form = z.enum(['tablet', 'capsule', 'syrup', 'other']);
const perDay = z.number().positive().nullable();

// Absent in backups made before schedules existed.
const schedule = z.object({
  slots: z.array(z.enum(MEAL_SLOTS as [string, ...string[]])), days: z.array(z.enum(WEEKDAYS as [string, ...string[]])),
  asNeeded: z.boolean(), confirmed: z.boolean(),
}).nullable().optional();
const medicine = z.looseObject({
  id, profileId: id, productName: z.string().min(1), ingredients, form, dosesPerDay: perDay, instruction: text,
  schedule, reason: z.string().max(200).nullable().optional(),
  status: z.enum(['taking', 'not_started', 'uncertain', 'stopped']), source: text,
  prescriberId: id.nullable(), sourceDocumentId: id.nullable(), replacedByMedicineId: id.nullable(),
  lastConfirmedAt: iso.nullable(), legacyReviewPending: z.boolean(), createdAt: iso, updatedAt: iso,
});
const question = z.looseObject({ id, text });
const prescriptionLine = z.looseObject({ id, documentId: id, lineIndex: z.number().int(), productName: text, ingredients, form, dosesPerDay: perDay, instruction: text, schedule, verified: z.boolean() });

export const ROW_SHAPES = {
  profiles: z.looseObject({ id, name: z.string().min(1), relation: text, birthYear: z.number().int().nullable(), caregiverName: text, caregiverRelation: text, emergencyContact: text.nullable(), createdAt: iso }),
  prescribers: z.looseObject({ id, profileId: id, name: text, specialty: text }),
  documents: z.looseObject({
    id, profileId: id, kind: text, title: text, clinicalDate: day.nullable(), addedAt: iso, source: text, state: z.enum(['pending_review', 'filed']), starred: z.boolean(),
    prescriberId: id.nullable(), facility: text.nullable(), tags: z.array(text), testNames: z.array(text), patientMatch: z.enum(['match', 'uncertain', 'mismatch', 'not_found']), mimeType: text, sha256: text,
  }),
  prescriptionLines: prescriptionLine,
  fieldEvidence: z.looseObject({
    id, profileId: id, documentId: id, field: text, lineIndex: z.number().int().nullable(), ingredientIndex: z.number().int().nullable(), raw: text.nullable(), value: text.nullable(),
    status: z.enum(['extracted', 'needs_verification', 'user_corrected', 'user_confirmed', 'unknown']), reasons: z.array(text),
  }),
  routine: medicine,
  routineEvents: z.looseObject({ id, profileId: id, medicineId: id, type: text, at: iso, before: medicine.nullable(), after: medicine.nullable(), undoesEventId: id.nullable(), detail: text, seq: z.number().optional() }),
  healthEntries: z.looseObject({ id, profileId: id, kind: text, text, noneKnown: z.boolean(), recordedAt: iso }),
  proposals: z.looseObject({ id, profileId: id, documentId: id, rows: z.array(z.looseObject({ id, kind: text, line: prescriptionLine.nullable(), medicine: medicine.nullable() })), status: text }),
  snapshots: z.looseObject({ id, profileId: id, createdAt: iso, revision: z.number().int(), passport: z.looseObject({ patientName: text } satisfies Partial<Record<keyof Passport, z.ZodType>>) }),
  visits: z.looseObject({ id, profileId: id, prescriberId: id, at: iso, questions: z.array(question), sharedDocumentIds: z.array(id) }),
  shares: z.looseObject({ id, profileId: id.nullable(), url: text, expiresAt: iso, revoked: z.boolean(), revokeToken: text }),
  gmailImports: z.looseObject({ profileId: id, messageId: text, attachmentId: text, documentId: id }),
  settings: z.looseObject({ key: z.string().min(1) }),
  doseLogs: z.looseObject({ id, profileId: id, medicineId: id, day, slot: z.enum(DOSE_SLOTS as [string, ...string[]]), status: z.enum(DOSE_STATUSES as [string, ...string[]]), recordedAt: iso }),
  supplies: z.looseObject({ id, profileId: id, medicineId: id, unitsLeft: z.number().int().nonnegative().nullable(), countedOn: day.nullable(), expiresOn: day.nullable(), updatedAt: iso }),
  labResults: z.looseObject({ id, profileId: id, documentId: id.nullable(), analyte: text, analyteKey: text, value: z.number(), qualifier: z.enum(['<', '>', '≤', '≥']).nullable().optional(), unit: text, takenOn: day.nullable(), status: z.enum(['read', 'checked', 'corrected']) }),
} as const;

type Rows = Record<string, unknown>[];

/** The first row that does not have its table's shape, in words, or null. */
export function findWrongShape(tables: Record<string, Rows>): string | null {
  for (const [name, shape] of Object.entries(ROW_SHAPES)) {
    const at = (tables[name] ?? []).findIndex((row) => !shape.safeParse(row).success);
    if (at >= 0) return `row ${at + 1} of ${name} is not complete.`;
  }
  return null;
}

/**
 * Links that earlier versions could leave behind when a record was moved to another person or
 * deleted. They are dropped, not refused: the row itself is sound and the family needs it back.
 */
export function dropStaleLinks<T extends Record<string, Rows>>(tables: T): T {
  const owner = new Map(tables.documents.map((d) => [d.id, d.profileId]));
  const mine = (row: Record<string, unknown>, documentId: unknown) => owner.get(documentId) === row.profileId;
  return {
    ...tables,
    visits: tables.visits.map((v) => ({ ...v, sharedDocumentIds: (v.sharedDocumentIds as string[]).filter((d) => mine(v, d)) })),
    gmailImports: tables.gmailImports.filter((g) => mine(g, g.documentId)),
    routine: tables.routine
      .map((m) => (m.sourceDocumentId !== null && owner.has(m.sourceDocumentId) && !mine(m, m.sourceDocumentId) ? { ...m, sourceDocumentId: null } : m))
      // A backup from before schedules: the same proposal as the database upgrade.
      .map((m) => withScheduleFields(m as never) as unknown as typeof m),
  };
}

/** Every reference must resolve, inside one person's rows, or nothing is restored. Returns the first problem, or null. */
export function findBrokenReference(tables: Record<string, Rows>, fileIds: readonly string[]): string | null {
  const ownerOf = (name: string) => new Map(tables[name].map((r) => [r.id as string, r.profileId as string | null]));
  const profiles = new Set(tables.profiles.map((r) => r.id as string));
  const documents = ownerOf('documents');
  const prescribers = ownerOf('prescribers');
  const routine = ownerOf('routine');
  const OWNED = ['prescribers', 'documents', 'fieldEvidence', 'routine', 'routineEvents', 'healthEntries', 'proposals', 'snapshots', 'visits', 'gmailImports', 'labResults', 'doseLogs', 'supplies'];
  for (const name of OWNED) {
    if ((tables[name] ?? []).some((r) => !profiles.has(r.profileId as string))) return `a ${name} row belongs to a profile that is not in the backup.`;
  }
  if (tables.shares.some((r) => r.profileId !== null && !profiles.has(r.profileId as string))) return 'a share link belongs to a profile that is not in the backup.';
  if (tables.prescriptionLines.some((r) => !documents.has(r.documentId as string))) return 'a prescription line has no document.';

  for (const [name, what] of [['fieldEvidence', 'a checked value'], ['labResults', 'a lab result'], ['proposals', 'a review']] as const) {
    for (const r of tables[name]) {
      if (r.documentId === null) continue;
      if (!documents.has(r.documentId as string)) return `${what} has no record.`;
      if (documents.get(r.documentId as string) !== r.profileId) return `${what} belongs to another person than its record.`;
    }
  }
  for (const [name, what] of [['routine', 'a medicine'], ['visits', 'a visit'], ['documents', 'a record']] as const) {
    if (tables[name].some((r) => r.prescriberId !== null && prescribers.has(r.prescriberId as string) && prescribers.get(r.prescriberId as string) !== r.profileId)) {
      return `${what} names another person's doctor.`;
    }
  }
  // A medicine that was added and then undone is not in the list any more: its history still says
  // what it was. The entry named by the event and the rows inside it must all be one person's.
  for (const e of tables.routineEvents) {
    const states = [e.before, e.after].filter((s): s is Record<string, unknown> => s !== null && s !== undefined);
    if (states.some((s) => s.id !== e.medicineId || s.profileId !== e.profileId)) return 'a history entry is about another medicine or person.';
    if (routine.has(e.medicineId as string) ? routine.get(e.medicineId as string) !== e.profileId : states.length === 0) return 'a history entry has no medicine.';
  }
  const events = new Map(tables.routineEvents.map((e) => [e.id as string, e]));
  for (const e of tables.routineEvents) {
    if (e.undoesEventId === null) continue;
    const undone = events.get(e.undoesEventId as string);
    if (!undone || undone.medicineId !== e.medicineId || undone.profileId !== e.profileId) return 'an undone change is not in the history.';
  }
  for (const [name, what] of [['doseLogs', 'a logged dose'], ['supplies', 'a supply count']] as const) {
    for (const r of tables[name] ?? []) if (routine.has(r.medicineId as string) && routine.get(r.medicineId as string) !== r.profileId) return `${what} is about another person's medicine.`;
  }
  if ((tables.supplies ?? []).some((r) => r.id !== r.medicineId)) return 'a supply count is not stored under its medicine.';
  if (fileIds.some((f) => !documents.has(f))) return 'a stored file has no record.';
  return null;
}
