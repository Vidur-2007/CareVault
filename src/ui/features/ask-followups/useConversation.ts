// The conversation in Ask: the last few questions and the answers shown for them, so a follow-up
// ("what about the evening dose?") goes with what it refers to.
//
// Kept in React state in the Ask screen only: in memory, in the open tab. Never in IndexedDB,
// localStorage, sessionStorage or the address. It is gone when the tab closes or reloads, when Ask
// is left, when the person changes (the shell remounts Ask), and when Ask's own conversation ends
// (a minute idle, or the tab away for over a minute: AskScreen calls clear()).
//
// What goes with a follow-up is chosen and masked by the services (contract/askHistory.ts): every
// turn masked like the question, and to Gemini only the earlier general turns.
import { useCallback, useMemo, useState } from 'react';
import { MAX_HISTORY_TURNS, type ConversationTurn } from '../../../contract/askHistory';
import { useFeatureOn } from '../flags';
import { askFollowUps } from './feature';

interface Kept {
  /** The question's number on the Ask screen (AskScreen's asked.id). */
  id: number;
  turn: ConversationTurn;
}

export interface Conversation {
  /** The feature is on. Off: Ask answers one question at a time, as before. */
  on: boolean;
  /** The turns kept before the question with this number, oldest first (none when off). */
  earlier(id: number): ConversationTurn[];
  /**
   * What to give the assistant for the question with this number: the turns before it, and where
   * to report the answer shown. Empty when the feature is off.
   */
  forQuestion(id: number, kind: ConversationTurn['kind'], question: string): { history?: ConversationTurn[]; onAnswered?: (answer: string) => void };
  /** Forgets every turn. */
  clear(): void;
}

export function useConversation(): Conversation {
  const on = useFeatureOn(askFollowUps);
  const [kept, setKept] = useState<Kept[]>([]);
  const clear = useCallback(() => setKept([]), []);
  const add = useCallback((id: number, turn: ConversationTurn) => {
    // One turn per question, the latest MAX_HISTORY_TURNS + 1 (the newest is the next one's last).
    setKept((all) => [...all.filter((k) => k.id !== id), { id, turn }].slice(-(MAX_HISTORY_TURNS + 1)));
  }, []);
  const earlier = useCallback((id: number) => (on ? kept.filter((k) => k.id < id).map((k) => k.turn).slice(-MAX_HISTORY_TURNS) : []), [on, kept]);
  const forQuestion = useCallback<Conversation['forQuestion']>((id, kind, question) => {
    if (!on) return {};
    return { history: earlier(id), onAnswered: (answer) => add(id, { question, answer, kind }) };
  }, [on, earlier, add]);
  return useMemo(() => ({ on, earlier, forQuestion, clear }), [on, earlier, forQuestion, clear]);
}
