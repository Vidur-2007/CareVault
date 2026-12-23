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
| #84 README and this log | The README's "Extra features" section and this log. | Revert #84. |
| #85 Masking v2 | Smaller towns from a gazetteer, spaced PIN and UHID numbers, insurance and report numbers, phone forms, idioms that look like names. | Revert #85. |
| #86 Guardrails across languages | Emergency and doctor's-judgement wordings in Hinglish and Tamil-, Telugu-, Kannada-, Malayalam-, Bengali-, Marathi-English; "Can I take X?" stopped when X is on the medicine list. | Revert #86. |
| #87 System status | `/status`: which parts of CareVault work right now, and what it does instead (module `status`). | Delete `src/ui/features/status/` and its registry lines, or turn it off. |
| #88 Sealed evaluation (v3) | A third set, written before the fixes in #85 and #86 were measured; before and after numbers in the README, including what still gets through. | Revert #88. |
| #89 Home readings | `/passport/readings`: blood pressure, sugar, weight and temperature taken at home, with charts and a one-page summary (module `readings`). | Delete `src/ui/features/readings/` and its registry lines, or turn it off. |
| #90 Emergency card in other languages | `/passport/emergency/languages`: the card's labels in eight Indian languages over the English; recorded values never translated (module `card-languages`). Translations need a native speaker's check. | Delete `src/ui/features/card-languages/` and its registry lines, or turn it off. |
| #91 The model's own safety check | Every model flags a possible emergency or a doctor's decision before it answers; a flag only ever hides the answer. Works with Modal and Gemini once Render is redeployed. | Revert #91. |
| #92 Lighthouse budgets | `npm run lighthouse` and a CI job: accessibility, best practices, SEO and performance budgets on three pages. | Revert #92. |
| #93 Security: server and share links | 10 fixes, one commit each. The worst: an open-once link could open for everyone after a database hiccup at start; IPv6 callers got around the limits. Adds `docs/SECURITY.md`. | Revert #93, or any one commit in it. |
| #94 Security: device storage | 5 fixes, one commit each. The worst: a crafted backup could store a file that runs as a page in the app. Names out of page titles; a deleted person's leftovers in browser storage removed; stronger lock hash. | Revert #94, or any one commit in it. |
| #95 Docs | This log through #94 and the device side of `docs/SECURITY.md`. | Revert #95. |
| #96 Security: CI and supply chain | 10 fixes, one commit each: every action pinned to a commit SHA (CI fails on an unpinned one), no token kept by checkout, `npm ci --ignore-scripts`, CodeQL, the six dev-only `npm audit` advisories fixed with overrides (0 left), env and key files git-ignored and checked, Dependabot cooldown. | Revert #96, or any one commit in it. |
| #97 Security: what Ask sends and shows | 8 fixes, one commit each: the emergency contact and other people's carers masked; invisible characters and other-script digits no longer hide numbers; a doctor named in part masked for Gemini; what is sent is exactly the preview shown; Gemini sources linked only on public-health sites; a record cannot pass for another record or a prompt heading. Evaluation numbers unchanged. | Revert #97, or any one commit in it. |
| #99 Security: device follow-up | 6 fixes, one commit each: backup restore refuses oversized files and unusual key settings before any work, and new backups (format 3) bind their header to the ciphertext; no toast over the lock screen; `/api/ask` sized to its own limits so long records in Indian scripts are not refused; a restore forgets browser data of people the backup no longer holds. | Revert #99, or any one commit in it. |

## Done since the switch to security

From Chatur's direction ("We should focus more on security than features"), no new features were started after #90. Four security audits ran: server and share links (#93), device storage (#94), CI and supply chain (#96), and what Ask sends to AI models (#97), then a follow-up on the low device items left over (#99). `main` deploys itself to Render after CI passes, so these are live; the live site was checked to send the new headers.

## Skipped: needs Chatur

- **Production Modal deploy** of the snapshot build (`deploy/modal/deploy.sh qwen`, then `deploy.sh warm`): deploying to production needs his go-ahead.
- **Gemini on Render:** set `GEMINI_API_KEY` (from the local `.env`) and `GEMINI_MODEL` in the Render dashboard.
- **Licence:** owner's choice (MIT is the usual pick).
- **Supabase:** the alter-table lines in DEPLOY.md still need running.
- `hackathon-strategy.md` is not reachable from this machine (`/mnt/project-files/carevault/` does not exist), so features were picked from the judging criteria directly.
- **Supabase:** re-run `server/schema.sql` in the SQL editor so the table rights are taken from `anon` and `authenticated` (#93).
- **GitHub settings (repository admin, Vidur-2007):**
  - Settings → Code security: enable **Private vulnerability reporting** (`docs/SECURITY.md` links to it), **Secret Protection** with **Push protection**, and **Dependabot alerts** and **security updates**.
  - Code scanning: keep CodeQL on the advanced workflow (#96), not "Default" setup.
  - Branches: protect `main`. Require a pull request and the `check`, `e2e`, `lighthouse`, `security` and `analyze` checks, and block force pushes.
- **Render logs:** confirm the rightmost `X-Forwarded-For` entry is the visitor's address; if a CDN sits in front, set `TRUSTED_PROXIES` to the real number of proxies.
- **On-device model:** on a WebGPU device on the live site, turn it on once and check it downloads with no CSP errors (the allowed paths were narrowed in #93).
- **App lock decisions (#94):** whether "Forgot the passphrase?" should stay as is, erase the device, or wait 24 hours; whether to encrypt records on the device with the lock key (then forgetting it means restoring a backup); whether the lock-screen emergency card stays on by default; whether a restored backup should bring its consent switches.
- **Translations (#90):** a native speaker should check the card's labels in each language.
- **Gemini's tier (#97):** before general questions or cloud reading are turned on, make sure the AI Studio project behind `GEMINI_API_KEY` has billing on, since on the unpaid tier Google may use prompts and answers. The live server sends record questions to Qwen (`assistantModel: qwen`).
- **Optional:** add `--ignore-scripts` to the Render build command in `render.yaml`, as CI already does (#96).
- **Backup format 3 (#99):** a browser tab still running the older app cannot open a new backup until it reloads. Keep the header binding, or revert its one commit.
