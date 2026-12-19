// Ask: the values of a named test, read from the lab results on this device. Deterministic, shared
// by the core and the mock (like askClarify.ts). Only a result someone checked is shown with its
// value, date and the report it came from; a result read from a report and not checked yet is
// counted, never shown, so a misread number is never given as an answer.
import { analyteKeyOf, analyteNameOf, labValueText } from './labs';
import type { AskAnswer, AskLabValues, LabResult } from './types';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dateText = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};

const NUMBERS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const NUMBER = '(\\d{1,2}|two|three|four|five|six|seven|eight|nine|ten)';
// Asking for the papers themselves ("last three HbA1c reports"): a typed-in result is not a report.
const ASKS_FOR_RECORDS = /\b(?:reports?|records?|documents?|files?|papers?|scans?|prescriptions?|pdfs?|photos?)\b/;

const words = (text: string) => text.toLowerCase().replace(/[^a-z0-9 -]/g, ' ').replace(/\s+/g, ' ').trim();

/** '7.3%', '112 mg/dL', '>8 %' stays '>8%'. */
export function labResultText(r: Pick<LabResult, 'value' | 'qualifier' | 'unit'>): string {
  const value = labValueText(r.value, r.qualifier);
  return r.unit === '%' ? `${value}%` : `${value} ${r.unit}`.trim();
}

/** The test the question names, as a key found among these results: 'last hba1c' → 'hba1c'. Longest words first. */
function namedTest(question: string, keys: ReadonlySet<string>): string | null {
  const w = words(question).split(' ').filter(Boolean);
  for (let n = Math.min(4, w.length); n >= 1; n--) {
    for (let i = 0; i + n <= w.length; i++) {
      const key = analyteKeyOf(w.slice(i, i + n).join(' '));
      if (keys.has(key)) return key;
    }
  }
  return null;
}

function orderOf(text: string): { sort: 'newest' | 'oldest'; limit?: number } {
  const t = words(text).replace(/\blast (?:year|month)\b/g, ' ');
  let m = t.match(new RegExp(`\\b(?:latest|last|most recent|recent|newest) ${NUMBER}\\b`));
  if (m) return { sort: 'newest', limit: NUMBERS[m[1]] ?? Number(m[1]) };
  m = t.match(new RegExp(`\\b(?:first|earliest|oldest) ${NUMBER}\\b`));
  if (m) return { sort: 'oldest', limit: NUMBERS[m[1]] ?? Number(m[1]) };
  if (/\b(?:latest|last|most recent|newest|current)\b/.test(t)) return { sort: 'newest', limit: 1 };
  if (/\b(?:first|earliest|oldest)\b/.test(t)) return { sort: 'oldest', limit: 1 };
  return { sort: 'newest' };
}

/**
 * The checked values of the test the question names. `labs` are the profile's results with the
 * report's date (services.labs.list); `titles` names the reports. null when no test with results
 * is named, or when the question asks for the reports rather than the values.
 */
export function labValues(
  question: string,
  labs: readonly LabResult[],
  titles: ReadonlyMap<string, string>,
  range: { from?: string; to?: string } = {},
): AskLabValues | null {
  const asked = words(question);
  if (!asked || ASKS_FOR_RECORDS.test(asked)) return null;
  const key = namedTest(asked, new Set(labs.map((r) => r.analyteKey)));
  if (!key) return null;
  const inRange = (r: LabResult) => (!range.from && !range.to) || (r.takenOn !== null && (!range.from || r.takenOn >= range.from) && (!range.to || r.takenOn <= range.to));
  const same = labs.filter((r) => r.analyteKey === key && inRange(r));
  const { sort, limit } = orderOf(question);
  const checked = same.filter((r) => r.status !== 'read').sort((a, b) => {
    if (a.takenOn === b.takenOn) return 0;
    if (a.takenOn === null) return 1;
    if (b.takenOn === null) return -1;
    return sort === 'newest' ? b.takenOn.localeCompare(a.takenOn) : a.takenOn.localeCompare(b.takenOn);
  });
  const shown = limit === undefined ? checked : checked.slice(0, limit);
  const name = same[0]?.analyte ?? analyteNameOf(key);
  return {
    analyte: name,
    sort,
    limit: limit ?? null,
    results: shown.map((r) => ({
      id: r.id,
      value: r.value,
      qualifier: r.qualifier,
      unit: r.unit,
      takenOn: r.takenOn,
      documentId: r.documentId,
      documentTitle: r.documentId ? titles.get(r.documentId) ?? null : null,
    })),
    unchecked: same.filter((r) => r.status === 'read').length,
  };
}

/** 'Latest checked HbA1c: 7.3% on 5 Jun 2026.' and, when some are not checked, how many. */
export function labValuesText(v: AskLabValues): string {
  const one = (r: AskLabValues['results'][number]) => `${labResultText(r)} ${r.takenOn ? `on ${dateText(r.takenOn)}` : 'with no date'}`;
  const lead = v.limit === 1 ? (v.sort === 'newest' ? 'Latest' : 'Earliest') : v.limit ? `${v.sort === 'newest' ? 'Last' : 'First'} ${v.limit}` : 'All';
  const found = v.results.length === 0
    ? `No checked ${v.analyte} result is saved.`
    : v.limit === 1 || v.results.length === 1
      ? `${lead} checked ${v.analyte}: ${one(v.results[0])}.`
      : `${lead} checked ${v.analyte} results: ${v.results.map(one).join('; ')}.`
        + (v.limit && v.results.length < v.limit ? ` Only ${v.results.length} are checked.` : '');
  const pending = v.unchecked === 0 ? ''
    : ` ${v.unchecked === 1 ? 'One more result was' : `${v.unchecked} more results were`} read from a report and not checked yet, so ${v.unchecked === 1 ? 'its value is' : 'their values are'} not shown.`;
  return found + pending;
}

/**
 * The values added to an answer from the record search. A test the search does not know ("latest
 * LDL") is still answered from the results. A question asked back, about the routine or the
 * saved questions, is left as it is.
 */
export function withLabValues(answer: AskAnswer, question: string, labs: readonly LabResult[], titles: ReadonlyMap<string, string>): AskAnswer {
  if (answer.kind !== 'documents' && answer.kind !== 'not_understood') return answer;
  const values = labValues(question, labs, titles, { from: answer.query?.from, to: answer.query?.to });
  if (!values) return answer;
  const text = labValuesText(values);
  if (answer.kind === 'not_understood') {
    return { ...answer, understood: true, kind: 'documents', interpretedAs: `${values.analyte} results`, query: null, documents: [], text, labs: values };
  }
  return { ...answer, text: answer.documents.length ? `${text}\n${answer.text}` : text, labs: values };
}
