// Hand over care: the one-page note, built on the device from what is already recorded. Pure:
// it lists what is recorded and never says what to do. Doses are shown exactly as recorded.
import { addDays, daysBetween, estimateSupply } from '../../../contract/doses';
import { DAY_LABEL, proposeSchedule, SLOT_LABEL, weekdayOf } from '../../../contract/schedule';
import { localDay } from '../../../contract/today';
import type {
  DocumentRecord, DoseLog, DoseStatus, ISODate, ISODateTime, MealSlot, MedicineSupply, Passport, PassportFinding, Prescriber, Profile, RoutineMedicine, Visit,
} from '../../../contract/types';
import { passportFindings } from '../../../contract/safetyFindings';
import { CHANGE_LABEL, changeText, unresolvedText } from '../../lib/changes';
import { ageFrom } from '../../lib/format';
import { KIND_LABEL } from '../../lib/labels';
import { owned } from '../../lib/records';
import { currentOrder, howTaken } from '../../screens/passport/passportText';
import { supplyText } from '../../screens/passport/supplyText';

/** What changed, and which records came in, are looked back on over this many days. */
export const RECENT_DAYS = 14;
/** The choices for "running out within". */
export const RUNNING_OUT_CHOICES = [3, 7, 14] as const;

export type PartOfDay = 'Morning' | 'Afternoon' | 'Evening' | 'Night';
export const PARTS: readonly PartOfDay[] = ['Morning', 'Afternoon', 'Evening', 'Night'];

const PART_OF: Record<MealSlot, PartOfDay> = {
  before_breakfast: 'Morning', after_breakfast: 'Morning',
  before_lunch: 'Afternoon', after_lunch: 'Afternoon',
  before_dinner: 'Evening', after_dinner: 'Evening',
  bedtime: 'Night',
};

/** Today, for one dose at a set time: as logged, not logged yet, or not due today. */
export type TodayState = DoseStatus | 'due' | 'not_today';

export const TODAY_LABEL: Record<TodayState, string> = {
  taken: 'Taken today',
  late: 'Taken late today',
  skipped: 'Skipped today',
  due: 'Due today, not logged yet',
  not_today: 'Not due today',
};

export interface RoutineRow {
  medicineId: string;
  productName: string;
  /** The instruction exactly as recorded. */
  instruction: string;
  /** 'After breakfast': the time and the food note as recorded. */
  when: string;
  /** 'Mon, Wed, Fri, Sun only' when it is not every day; null for every day. */
  days: string | null;
  /** False when the time was read from the instruction and nobody has confirmed it. */
  timeConfirmed: boolean;
  today: TodayState;
}

export interface HandoverNote {
  today: ISODate;
  name: string;
  age: number | null;
  bloodGroup: string | null;
  /** The allergies as listed, 'None known' or 'Not recorded'. */
  allergies: string;
  conditions: string[];
  emergencyContact: string | null;
  doctors: string[];
  routine: { part: PartOfDay; rows: RoutineRow[] }[];
  asNeeded: { productName: string; instruction: string; loggedToday: number }[];
  noTime: { productName: string; instruction: string }[];
  /** How many of today's doses at a set time are logged as taken (on time or late), and how many are not logged. */
  counts: { taken: number; skipped: number; due: number };
  runningOutDays: number;
  runningOut: { productName: string; text: string }[];
  changes: { label: string; text: string; on: ISODate }[];
  records: { title: string; kind: string; date: ISODate | null; addedOn: ISODate }[];
  visit: { at: ISODateTime; doctor: string | null } | null;
  unconfirmed: string[];
  /** Every safety finding of the passport, allergy conflicts first (contract/safetyFindings.ts). */
  findings: PassportFinding[];
  questions: string[];
}

export interface HandoverInput {
  profile: Profile;
  prescribers: Prescriber[];
  passport: Passport;
  routine: RoutineMedicine[];
  /** Today's dose log. */
  logs: DoseLog[];
  supplies: MedicineSupply[];
  documents: DocumentRecord[];
  visit: Visit | null;
  today: ISODate;
  runningOutDays: number;
}

const allergiesText = (a: Passport['allergies']) =>
  a.state === 'listed' ? a.items.join('; ') : a.state === 'none_known' ? 'None known' : 'Not recorded';

const doctorText = (d: Pick<Prescriber, 'name' | 'specialty'>) => [d.name, d.specialty].filter(Boolean).join(', ');

export function buildHandover(input: HandoverInput): HandoverNote {
  const { profile, prescribers, passport, today } = input;
  const current = currentOrder(input.routine, null, prescribers);
  const weekday = weekdayOf(today);
  const todayLogs = input.logs.filter((l) => l.day === today);

  const rows: { slot: MealSlot; row: RoutineRow }[] = [];
  const asNeeded: HandoverNote['asNeeded'] = [];
  const noTime: HandoverNote['noTime'] = [];
  for (const m of current) {
    const schedule = m.schedule ?? proposeSchedule(m.instruction, m.dosesPerDay);
    const instruction = howTaken(m);
    if (schedule?.asNeeded) {
      asNeeded.push({ productName: m.productName, instruction, loggedToday: todayLogs.filter((l) => l.medicineId === m.id && l.slot === 'as_needed').length });
    } else if (schedule && schedule.slots.length > 0 && schedule.days.length > 0) {
      const days = schedule.days.length === 7 ? null : `${schedule.days.map((d) => DAY_LABEL[d]).join(', ')} only`;
      for (const slot of schedule.slots) {
        const logged = todayLogs.find((l) => l.medicineId === m.id && l.slot === slot);
        rows.push({
          slot,
          row: {
            medicineId: m.id, productName: m.productName, instruction, when: SLOT_LABEL[slot], days,
            timeConfirmed: Boolean(m.schedule?.confirmed),
            today: !schedule.days.includes(weekday) ? 'not_today' : logged ? logged.status : 'due',
          },
        });
      }
    } else {
      noTime.push({ productName: m.productName, instruction });
    }
  }
  const slotOrder = Object.keys(SLOT_LABEL);
  const routine = PARTS
    .map((part) => ({
      part,
      rows: rows.filter((r) => PART_OF[r.slot] === part).sort((a, b) => slotOrder.indexOf(a.slot) - slotOrder.indexOf(b.slot)).map((r) => r.row),
    }))
    .filter((p) => p.rows.length > 0);

  const runningOut = current.flatMap((m) => {
    const e = estimateSupply(m, input.supplies.find((s) => s.medicineId === m.id) ?? null, today);
    const out: { productName: string; text: string }[] = [];
    if (e.runsOutOn !== null && daysBetween(today, e.runsOutOn) <= input.runningOutDays) out.push({ productName: m.productName, text: supplyText(e) });
    if (e.expired) out.push({ productName: m.productName, text: 'The expiry date recorded for the pack has passed' });
    return out;
  });

  const since = addDays(today, -RECENT_DAYS);
  const changes = passport.recentChanges
    .filter((c) => c.on >= since && c.on <= today)
    .map((c) => ({ label: CHANGE_LABEL[c.kind], text: changeText(c), on: c.on }));

  const records = owned(input.documents)
    .map((d) => ({ title: d.title, kind: KIND_LABEL[d.kind], date: d.clinicalDate, addedOn: localDay(d.addedAt) }))
    .filter((d) => (d.date ?? d.addedOn) >= since && (d.date ?? d.addedOn) <= today)
    .sort((a, b) => (b.date ?? b.addedOn).localeCompare(a.date ?? a.addedOn));

  const v = input.visit;
  const doctor = v ? prescribers.find((p) => p.id === v.prescriberId) : undefined;

  const doses = rows.map((r) => r.row).filter((r) => r.today !== 'not_today');
  return {
    today,
    name: profile.name,
    age: ageFrom(profile.birthYear, today),
    bloodGroup: profile.bloodGroup || null,
    allergies: allergiesText(passport.allergies),
    conditions: passport.conditions,
    emergencyContact: profile.emergencyContact || null,
    doctors: prescribers.map(doctorText),
    routine,
    asNeeded,
    noTime,
    counts: {
      taken: doses.filter((r) => r.today === 'taken' || r.today === 'late').length,
      skipped: doses.filter((r) => r.today === 'skipped').length,
      due: doses.filter((r) => r.today === 'due').length,
    },
    runningOutDays: input.runningOutDays,
    runningOut,
    changes,
    records,
    visit: v ? { at: v.at, doctor: doctor ? doctorText(doctor) : null } : null,
    unconfirmed: [
      ...passport.unconfirmed.map((u) => u.productName),
      ...(passport.unresolved ?? []).map((u) => `On a prescription, not settled: ${unresolvedText(u)}`),
    ],
    findings: passportFindings(passport),
    questions: v ? v.questions.map((q) => q.text) : passport.questions,
  };
}
