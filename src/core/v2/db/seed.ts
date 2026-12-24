// Loads the v2 sample case (both sample profiles) from the frozen fixtures.
import { sampleCase } from '../../../contract/fixtures/sampleCase';
import { sampleShiftDays, shiftSampleDates } from '../../../contract/sampleDates';
import type { ID, ISODate, Profile } from '../../../contract/types';
import type { ReposV2 } from './repos';
import { withScheduleFields } from '../rules/schedules';

/** Set once the sample on this device has dates relative to the day it was loaded. */
export const SAMPLE_DATES_KEY = 'sampleDatesRelative';

/**
 * Writes each sample profile that is not on the device yet, in one batch, and returns the
 * first sample profile (Ramesh). Idempotent: a profile that already exists is left exactly
 * as it is, so the user's changes to it are kept. Its dates are moved to the load day
 * (src/contract/sampleDates.ts).
 */
export async function loadSampleProfiles(repos: ReposV2, loadDay: ISODate): Promise<Profile> {
  return repos.transaction(async (repos) => {
    const c = shiftSampleDates(structuredClone({
      profiles: sampleCase.profiles,
      prescribers: sampleCase.prescribers,
      documents: sampleCase.documents,
      prescriptionLines: sampleCase.prescriptionLines,
      fieldEvidence: sampleCase.fieldEvidence,
      routine: sampleCase.routine,
      routineEvents: sampleCase.routineEvents,
      healthEntries: sampleCase.healthEntries,
      visits: sampleCase.visits,
      labResults: sampleCase.labResults,
    }), sampleShiftDays(loadDay));

    for (const profile of c.profiles) {
      if (await repos.profiles.get(profile.id)) continue;
      const mine = <R extends { profileId: string | null }>(rows: readonly R[]) => rows.filter((r) => r.profileId === profile.id);
      const documentIds = new Set(mine(c.documents).map((d) => d.id));

      await repos.profiles.put(profile);
      await repos.prescribers.bulkPut(mine(c.prescribers));
      await repos.documents.bulkPut(mine(c.documents));
      await repos.prescriptionLines.bulkPut(c.prescriptionLines.filter((l) => documentIds.has(l.documentId)));
      await repos.fieldEvidence.bulkPut(mine(c.fieldEvidence));
      // The packs' times are proposed from their instructions and left for the family to confirm.
      await repos.routine.bulkPut(mine(c.routine).map(withScheduleFields));
      await repos.routineEvents.bulkPut(mine(c.routineEvents));
      await repos.healthEntries.bulkPut(mine(c.healthEntries));
      await repos.visits.bulkPut(mine(c.visits));
      await repos.labResults.bulkPut(mine(c.labResults));
      await repos.settings.set(SAMPLE_DATES_KEY, true);
    }
    return (await repos.profiles.get(c.profiles[0].id))!;
  });
}

/**
 * A sample loaded before its dates were relative still sits on 14 Nov 2026. Moves it once to
 * `today`, as if loaded today. Only rows with the sample's own ids move, and in them only the
 * values still as the fixture wrote them: real profiles, and what the family changed or added
 * on a sample profile, are never touched. Returns whether anything moved.
 */
export async function moveLoadedSampleDates(repos: ReposV2, today: ISODate): Promise<boolean> {
  const days = sampleShiftDays(today);
  if (days === 0) return false;
  return repos.transaction(async (repos) => {
    if (await repos.settings.get(SAMPLE_DATES_KEY)) return false;
    const loaded = await Promise.all(sampleCase.profiles.map((p) => repos.profiles.get(p.id)));
    if (!loaded.some(Boolean)) return false;

    type Repo<R> = { get(id: ID): Promise<R | undefined>; bulkPut(rows: readonly R[]): Promise<unknown> };
    async function move<R extends { id: ID }>(repo: Repo<R>, fixture: readonly R[]) {
      const rows: R[] = [];
      for (const written of fixture) {
        const stored = await repo.get(written.id);
        if (stored) rows.push(shiftSampleDates(stored, days, written as R));
      }
      if (rows.length > 0) await repo.bulkPut(rows);
    }
    await move(repos.profiles, sampleCase.profiles);
    await move(repos.prescribers, sampleCase.prescribers);
    await move(repos.documents, sampleCase.documents);
    await move(repos.prescriptionLines, sampleCase.prescriptionLines);
    await move(repos.fieldEvidence, sampleCase.fieldEvidence);
    await move(repos.routine, sampleCase.routine);
    await move(repos.routineEvents, sampleCase.routineEvents);
    await move(repos.healthEntries, sampleCase.healthEntries);
    await move(repos.visits, sampleCase.visits);
    await move(repos.labResults, sampleCase.labResults);
    await repos.settings.set(SAMPLE_DATES_KEY, true);
    return true;
  });
}
