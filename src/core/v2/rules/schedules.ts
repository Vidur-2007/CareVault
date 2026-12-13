// Medicines stored before schedules existed: the time is proposed from the instruction and left
// unconfirmed, so nothing is placed on the week grid until the user says it is right.
import { proposeSchedule } from '../../../contract/schedule';
import type { RoutineMedicine } from '../../../contract/types';

export function withScheduleFields(m: RoutineMedicine): RoutineMedicine {
  if (m.schedule !== undefined && m.reason !== undefined) return m;
  return {
    ...m,
    schedule: m.schedule !== undefined ? m.schedule : proposeSchedule(m.instruction, m.dosesPerDay),
    reason: m.reason ?? null,
  };
}
