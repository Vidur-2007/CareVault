# Overnight log (23 December 2026)

One line per pull request merged overnight: what it does and how to take it out. Each feature is its own pull request, so any one can be reverted on its own with `git revert -m 1 <merge commit>` (or by opening a revert from the pull request page on GitHub).

| PR | What it does | How to remove it |
| --- | --- | --- |
| Failures in the trace | When no model can answer, "How this answer was found" now lists each server try (primary timed out after 40 s; backup unavailable) before the error, and a 504 says "took too long". The tries ride on the error (`ServiceError.route`). | Revert the pull request. Nothing else depends on it. |

## Skipped: needs Chatur

- **Production Modal deploy** of the snapshot build (`deploy/modal/deploy.sh qwen`, then `deploy.sh warm`): deploying to production needs his go-ahead.
- **Gemini on Render:** set `GEMINI_API_KEY` (from the local `.env`) and `GEMINI_MODEL` in the Render dashboard.
- **Licence:** owner's choice (MIT is the usual pick).
- **Supabase:** the alter-table lines in DEPLOY.md still need running.
- `hackathon-strategy.md` is not reachable from this machine (`/mnt/project-files/carevault/` does not exist), so features were picked from the judging criteria directly.
