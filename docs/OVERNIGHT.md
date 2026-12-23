# Overnight log (23 December 2026)

One line per pull request merged overnight: what it does and how to take it out. Each feature is its own pull request, so any one can be reverted on its own with `git revert -m 1 <merge commit>` (or by opening a revert from the pull request page on GitHub).

| PR | What it does | How to remove it |
| --- | --- | --- |
| #74 Failures in the trace | When no model can answer, "How this answer was found" lists each server try ("Primary model timed out after 40 s; Backup model was unavailable") before the error. | Revert #74. |
| #75 Feature modules | The scaffold for optional features: `src/ui/features/<id>/`, a registry, a switch per feature in Settings › Extra features, Home › More links, `VITE_FEATURES_OFF`. | Revert last, after the features below. |
| #76 Masking fixes | PAN, whole Aadhaar/ABHA, landlines, DOB forms, rest-of-address, unlisted cities from context, titled unknown names, "Will review" no longer masked. | Revert #76. |
| #77 Guardrail and router fixes | No record question goes to Gemini (names on the records keep it with the records); overdose, low sugar, Hinglish emergencies; doctor's-judgement wordings; fewer false stops. | Revert #77. |
| #78 Guided tour | `/tour`, eight steps with a tour bar (module `tour`; adds the `overlay` slot to feature modules). | Delete `src/ui/features/tour/` and its registry lines, or turn it off in Settings. |
| #79 Get ready for the visit | `/passport/visit-prep`, a live 16-step orchestrated plan of the device's checks, ending in a visit checklist (module `visit-prep`). | Delete `src/ui/features/visit-prep/` and its registry lines, or turn it off. |
| #80 How CareVault works | `/agents`, the agent map, "Try it" and the measured numbers (module `agents`). | Delete `src/ui/features/agents/` and its registry lines, or turn it off. |
| #81 Hand over care | `/passport/handoff`, a one-page handover note (module `handoff`; adds the `forget` hook so module data goes when a profile is deleted). | Delete `src/ui/features/handoff/` and its registry lines, or turn it off. |
| #82 End-to-end tests | Playwright smoke tests of the production build in CI (phone and desktop), and a fix for a Welcome race they found. | Revert #82 (keep the Welcome fix commit if only removing the tests). |
| #83 Held-out evaluation | A second evaluation set written without reading the product's patterns, with honest numbers in the README. | Revert #83. |

## In progress

- Guardrails across Indian languages (Tamil-, Telugu-, Kannada-, Malayalam-, Bengali-, Marathi-English and Hinglish), tuned on the first two sets.
- Masking of smaller towns, spaced PIN and UHID numbers, insurance and report numbers.
- A third, sealed evaluation set to measure those two fixes. It was written before they were measured, and nobody working on the fixes reads it.

## Skipped: needs Chatur

- **Production Modal deploy** of the snapshot build (`deploy/modal/deploy.sh qwen`, then `deploy.sh warm`): deploying to production needs his go-ahead.
- **Gemini on Render:** set `GEMINI_API_KEY` (from the local `.env`) and `GEMINI_MODEL` in the Render dashboard.
- **Licence:** owner's choice (MIT is the usual pick).
- **Supabase:** the alter-table lines in DEPLOY.md still need running.
- `hackathon-strategy.md` is not reachable from this machine (`/mnt/project-files/carevault/` does not exist), so features were picked from the judging criteria directly.
