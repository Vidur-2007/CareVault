// Follow-up questions in Ask: the feature module itself (its switch in Settings › Extra features).
// It adds no page and no Home link; Ask uses it through ./index.ts.
import type { FeatureModule } from '../types';

export const askFollowUps: FeatureModule = {
  id: 'ask-followups',
  title: 'Follow-up questions in Ask',
  summary: 'Ask keeps your last few questions and answers in this tab, so a follow-up like “what about the evening dose?” makes sense. They are masked before any model reads them, and forgotten on reload or a change of person.',
  defaultOn: true,
  routes: [],
};
