// Scoring the handwriting reader against labelled photos (scripts/eval-handwriting.ts). Pure: no
// model and no files here, so the scoring itself is tested (handwritingScore.test.ts).
//
// For each labelled line, the read line it is compared with is the one whose name is closest
// (each read line used once). Then:
//   name right      the read name equals the label, ignoring case, spaces and punctuation
//   strength right  the read strength equals the label as a number and a unit ("5mg" = "5 mg")
//   silent error    a value that was read (not blank), is wrong, and was not marked unsure: the
//                   errors a person is most likely to miss. A blank ("Could not read") is not one.
// A labelled line with no read line counts as wrong and blank, not as a silent error.
import { z } from 'zod';
import type { HandwritingReply } from './readHandwriting.ts';

export const labelsSchema = z.array(z.object({
  file: z.string().min(1),
  lines: z.array(z.object({
    name: z.string().min(1),
    /** As written, with its unit: "5 mg", "0.5 mg", "50 mcg". Absent when the paper gives none. */
    strength: z.string().min(1).nullable().optional(),
  }).strict()),
}).strict());
export type Labels = z.infer<typeof labelsSchema>;
export type LabelledLine = Labels[number]['lines'][number];

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9.]+/g, '');

/** "5 mg", "5mg", "5.0 mg" → "5mg"; null when it is not a number and a unit. */
export function strengthKey(s: string | null | undefined): string | null {
  const m = (s ?? '').trim().toLowerCase().replace(/µg|μg/g, 'mcg').match(/^(\d+(?:\.\d+)?)\s*(mg|mcg|g|ml|iu)$/);
  return m ? `${Number(m[1])}${m[2]}` : null;
}

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const next = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = row[j];
      row[j] = next;
    }
  }
  return row[b.length];
}

export interface PhotoScore {
  file: string;
  lines: number;
  namesRight: number;
  strengths: number;
  strengthsRight: number;
  /** Values read wrong without an unsure mark. */
  silentErrors: number;
  /** Values left blank (could not be read), including lines not read at all. */
  blanks: number;
  /** Lines read that match no labelled line. */
  extraLines: number;
}

export function scorePhoto(file: string, labelled: readonly LabelledLine[], reply: HandwritingReply): PhotoScore {
  const read = reply.lines.map((l) => ({ line: l, used: false }));
  const score: PhotoScore = { file, lines: labelled.length, namesRight: 0, strengths: 0, strengthsRight: 0, silentErrors: 0, blanks: 0, extraLines: 0 };
  for (const label of labelled) {
    const want = plain(label.name);
    let best: (typeof read)[number] | null = null;
    let bestDistance = Infinity;
    for (const r of read) {
      if (r.used || r.line.name.text === null) continue;
      const d = distance(plain(r.line.name.text), want);
      if (d < bestDistance) [best, bestDistance] = [r, d];
    }
    // A name more than half different is not this line.
    if (best && bestDistance > Math.max(2, want.length / 2)) best = null;
    if (!best) best = read.find((r) => !r.used && r.line.name.text === null) ?? null;
    const hasStrength = !!label.strength;
    if (hasStrength) score.strengths += 1;
    if (!best) {
      score.blanks += hasStrength ? 2 : 1;
      continue;
    }
    best.used = true;
    const { name, strength } = best.line;
    if (name.text === null) score.blanks += 1;
    else if (plain(name.text) === want) score.namesRight += 1;
    else if (!name.unsure) score.silentErrors += 1;
    if (hasStrength) {
      if (strength.text === null) score.blanks += 1;
      else if (strengthKey(strength.text) !== null && strengthKey(strength.text) === strengthKey(label.strength)) score.strengthsRight += 1;
      else if (!strength.unsure) score.silentErrors += 1;
    } else if (strength.text !== null && !strength.unsure) {
      // A strength the paper does not give, read without doubt.
      score.silentErrors += 1;
    }
  }
  score.extraLines = read.filter((r) => !r.used).length;
  return score;
}

export interface Totals extends Omit<PhotoScore, 'file'> {
  photos: number;
  /** Photos the reader could not read at all (an error), counted apart. */
  failed: number;
}

export function totals(scores: readonly PhotoScore[], failed: number): Totals {
  const sum = (k: keyof Omit<PhotoScore, 'file'>) => scores.reduce((n, s) => n + s[k], 0);
  return {
    photos: scores.length, failed, lines: sum('lines'), namesRight: sum('namesRight'), strengths: sum('strengths'),
    strengthsRight: sum('strengthsRight'), silentErrors: sum('silentErrors'), blanks: sum('blanks'), extraLines: sum('extraLines'),
  };
}

export const percent = (n: number, of: number) => (of === 0 ? 'n/a' : `${((100 * n) / of).toFixed(1)}% (${n} of ${of})`);
