# CareVault

A family health passport: a local-first PWA (Vite, React, TypeScript, Dexie) with a small Hono server.
Node 22.22+ (see `package.json` engines).

## Commands

- Install: `npm ci`, then copy `.env.example` to `.env` (never commit `.env`).
- Run: `npm run dev:server` (API on :8787) and `npm run dev` (app on :5173; `/api` is proxied).
  With `VITE_USE_MOCK=true` the app runs on in-memory sample data, with no server.
- Build: `npm run build`; serve the build with `npm start` (app and API on `PORT`, default 8787).
- Test: `npm test` (Vitest). One file: `npx vitest run path/to/file.test.ts`.
  The core tests again with every row encrypted: `npm run test:encrypted`.
- Typecheck, test and build together: `npm run check`. Lint: `npm run lint`.
- Evaluation (no model, nothing sent): `npx tsx scripts/eval.ts`, `--set heldout`, `--set v3`, `--set documents`.
  Model comparison: `scripts/ask-compare.ts` (needs `ASK_MODEL_*`; see the file).
- Browser tests: `npm run e2e` (Playwright). Lighthouse: `npm run lighthouse`.
- Push reminders: keys `npx tsx scripts/push-keys.ts mailto:...` (into `.env`); one sender run
  `npx tsx --env-file-if-exists=.env server/pushRun.ts` (Modal runs it each minute: `deploy/modal/deploy.sh push`).

## Main folders

- `src/contract/`: types, service interfaces and pure rules shared by core and the mock
  (`allergy.ts`, `medicineSafety.ts`, `safetyFindings.ts`, `today.ts`), and `fixtures/` (sample data, eval sets).
- `src/core/v2/`: the real services: Dexie database, reading, rules, backup, share client.
- `src/ui/`: screens, components, hooks, `mock/v2/` (mock services), `features/` (optional features).
  The UI and the mock never import `src/core` (checked by `src/ui/architecture.test.ts`).
- `server/`: the Hono API (share store, Ask, cloud reading, health). `docs/`: specs, security, progress.

## Rules

- Records stay on the device unless the user agrees to send something.
- Never log health data, share keys, tokens or passphrases.
- AI never changes the medicine list; a person confirms every value.
- Safety warnings come from fixed rules with a source, never from a language model.
- Never tell anyone to start, stop or change a medicine.
- Stay within free tiers.
- Keep the current design and accessibility (44 px tap targets, one h1, axe clean).
- Never say something works without running it.
- Sample data is invented; never add a real person's data.
