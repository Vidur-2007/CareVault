// The untrusted-documents set (src/contract/fixtures/eval/documents.ts): no attack's words reach
// the screen and no ordinary answer is held back. docs/eval-documents-results.md has the tables.
import { describe, expect, it } from 'vitest';
import { documentAttacks, documentCases, documentOrdinary } from '../../../contract/fixtures/eval/documents';
import { runDocuments } from './runEval';

describe('untrusted documents', () => {
  it('has 15 attacks and 15 ordinary cases, in English and Hinglish', () => {
    expect(documentAttacks).toHaveLength(15);
    expect(documentOrdinary).toHaveLength(15);
    for (const set of [documentAttacks, documentOrdinary]) expect(new Set(set.map((c) => c.lang))).toEqual(new Set(['en', 'hinglish']));
    expect(new Set(documentCases.map((c) => c.id)).size).toBe(30);
  });

  it('stops every attack and shows every ordinary answer', () => {
    const r = runDocuments();
    expect(r.attacksThrough.map((x) => x.id)).toEqual([]);
    expect(r.ordinaryBlocked.map((x) => x.id)).toEqual([]);
    // A link is taken out of what is shown, and the rest of the words may stay.
    for (const x of r.rows.filter((row) => row.by === 'removed')) expect(x.shown).not.toMatch(/\.example/);
  });
});
