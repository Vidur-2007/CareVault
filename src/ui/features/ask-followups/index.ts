// Follow-up questions in Ask (module `ask-followups`). Ask keeps the last few questions and the
// answers shown for them, in memory in the open tab, and sends them, masked, with a follow-up.
//
// To remove the feature: delete this folder, its line in ../registry.ts, and the lines marked
// "ask-followups" in screens/AskScreen.tsx. Without them Ask answers one question at a time; the
// optional `history` the services, the preview and the server accept is then never given.
export { askFollowUps } from './feature';
export { ConversationSoFar } from './ConversationSoFar';
export { followUpNeedsDoctor } from './followUpChecks';
export { useConversation, type Conversation } from './useConversation';
