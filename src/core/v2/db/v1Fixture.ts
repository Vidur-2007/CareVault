// Test support: a database exactly as the v1 app left it, made with plain Dexie at v1's schema
// (the same V1_STORES the v2 upgrade declares as version 1). The v1 app's own code is gone;
// its stored shapes live in src/contract/v1Data.ts and its sample data in v1SampleCase.ts.
import Dexie, { type Table } from 'dexie';
import type * as L from '../../../contract/v1Data';
import { V1_STORES } from './schema';
import { sampleCase } from './v1SampleCase';

export interface V1Database extends Dexie {
  profiles: Table<L.Profile, string>;
  prescribers: Table<L.Prescriber, string>;
  medicines: Table<L.Medicine, string>;
  events: Table<L.MedicationEvent, string>;
  documents: Table<L.DocumentRecord, string>;
  files: Table<{ id: string; blob: Blob }, string>;
  prescriptionLines: Table<L.PrescriptionLine, string>;
  reviewItems: Table<L.ReviewItem, string>;
  visits: Table<L.Visit, string>;
  shares: Table<L.ShareLink & { revokeToken: string }, string>;
  settings: Table<{ key: string; value: unknown }, string>;
}

/** Opens (creating if needed) a database at v1's schema, version 1. */
export function openV1Database(name: string): V1Database {
  const db = new Dexie(name) as V1Database;
  db.version(1).stores(V1_STORES);
  return db;
}

/** Writes the v1 sample case, as the v1 app's "Load the sample profile" did. */
export async function seedV1Sample(db: V1Database): Promise<void> {
  // Cloned so nothing stored aliases the fixture objects.
  const c = structuredClone({
    profile: sampleCase.profile,
    prescribers: sampleCase.prescribers,
    medicines: sampleCase.medicines,
    events: sampleCase.events,
    documents: sampleCase.documents,
    prescriptionLines: sampleCase.prescriptionLines,
    reviewItems: sampleCase.reviewItems,
    visit: sampleCase.visit,
  });
  await db.transaction('rw', db.tables, async () => {
    await db.profiles.put(c.profile);
    await db.prescribers.bulkPut([...c.prescribers]);
    await db.medicines.bulkPut([...c.medicines]);
    await db.events.bulkPut([...c.events]);
    await db.documents.bulkPut([...c.documents]);
    await db.prescriptionLines.bulkPut([...c.prescriptionLines]);
    await db.reviewItems.bulkPut([...c.reviewItems]);
    await db.visits.put(c.visit);
  });
}
