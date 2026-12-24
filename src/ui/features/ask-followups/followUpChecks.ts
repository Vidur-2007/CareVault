// The doctor's-judgement check for a follow-up (contract/askSafety.ts needsDoctor), read with the
// question asked just before it: "Can he double it?" after "What dose of metformin is he on?" asks
// for a dose decision even though it names no medicine. The emergency check already reads the
// question before (urgentTopic's `previous`). Both checks still run on every question first.
import { needsDoctor } from '../../../contract/askSafety';

/**
 * True when the question, or the question read after the one before it, asks for a doctor's
 * judgement. A question before that was stopped itself is not read again, so the follow-up is not
 * stopped only because of it.
 */
export function followUpNeedsDoctor(question: string, previous: string | null, ctx: { medicines?: readonly string[] } = {}): boolean {
  if (needsDoctor(question, ctx)) return true;
  if (!previous?.trim() || needsDoctor(previous, ctx)) return false;
  return needsDoctor(`${previous.trim()} ${question.trim()}`, ctx);
}
