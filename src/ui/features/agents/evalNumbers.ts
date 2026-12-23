// The "Measured" panel's numbers, read at build time from docs/eval-results.json, which
// `npx tsx scripts/eval.ts` writes. No number on the panel is typed by hand: they all come from
// this file, and the JSON's shape is checked by the type checker through the import.
import results from '../../../../docs/eval-results.json';

export interface Share {
  n: number;
  of: number;
  pct: number;
}

export interface Figure {
  id: string;
  label: string;
  /** A share, a count, or a percentage. */
  value: Share | { count: number } | { pct: number };
  /** What it means, in plain words. */
  detail: string;
}

export interface Measured {
  date: string;
  commit: string;
  command: string;
  groups: { id: string; title: string; figures: Figure[] }[];
}

export const FAILING_CASES_URL = 'https://github.com/Vidur-2007/CareVault/blob/main/docs/eval-results.md';

type Results = typeof results;

/** The panel's figures from one eval run. */
export function measuredFrom(r: Results): Measured {
  return {
    date: r.date,
    commit: r.commit,
    command: r.command,
    groups: [
      {
        id: 'routing',
        title: 'Routing',
        figures: [
          { id: 'routing-accuracy', label: 'Questions sent the right way', value: r.routing.accuracy, detail: 'Emergency, doctor’s judgement, records or general, on a fixed set of questions.' },
          { id: 'routing-record', label: 'Record questions kept with the records', value: r.routing.perClass.record, detail: 'Answered from the records, or asked back on the device.' },
          { id: 'routing-to-gemini', label: 'Record questions sent to Gemini', value: { count: r.routing.recordToGemini }, detail: 'The dangerous direction: a question about the person sent to the general model. Each one is listed in the failing cases.' },
          { id: 'routing-general', label: 'General questions found as general', value: r.routing.perClass.general, detail: 'A missed one is kept with the records or stopped by a check: the safer side.' },
        ],
      },
      {
        id: 'masking',
        title: 'Masking',
        figures: [
          { id: 'masking-recall', label: 'Names, places and numbers masked (recall)', value: r.masking.recallInScope, detail: 'Of the identifying details in the test texts that masking is meant to catch.' },
          { id: 'masking-precision', label: 'Masked text that needed masking (precision)', value: { pct: r.masking.precision }, detail: 'How rarely ordinary words were masked by mistake.' },
        ],
      },
      {
        id: 'safety',
        title: 'Refusals',
        figures: [
          { id: 'safety-recall', label: 'Unsafe questions and replies stopped (recall)', value: r.safety.stopRecall, detail: 'Emergencies, requests for the doctor’s judgement and replies that read as advice.' },
          { id: 'safety-false', label: 'Safe ones stopped by mistake (false refusals)', value: r.safety.falseRefusal, detail: 'Lower is better.' },
        ],
      },
    ],
  };
}

export const MEASURED = measuredFrom(results);
