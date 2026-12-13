# Bug Hunt and Weekly Rivalry verification

Verified on 2026-12-14 00:47 Cairo time using the running application at http://192.168.1.6:3000.

Two separate visible browsers, Chromium and Firefox, used the two existing generated test accounts with independent cookie stores. The run used the actual LAN frontend, Atlas-backed API, native SSE and real JavaScript sandbox. Challenge responses were not mocked.

## Live results

- Created a private league through the UI. Its invitation reached the other account on the Home page, and that account opened and accepted it through the UI.
- Played six Bug Hunt rounds across two complete matches. Both browsers agreed on each score, with exactly one winning point per round.
- The original broken code failed sandbox tests. Unscored examples and a corrected repair were verified. Hidden tests and reference solutions were absent from active question payloads.
- Disconnected Chromium briefly, reconnected and reloaded. The repair draft and current round were preserved.
- Submitted correct repairs simultaneously in both matches. Exactly one participant received each racing point.
- The passive browser received a native SSE winner snapshot. The first repair-to-visible-opponent-result measurement was 3.403 seconds, including browser, API, grading and database latency. This is one development observation, not a performance guarantee.
- Invited and accepted the second match through the UI. The best-of-three rivalry finished early at **2–0**.
- Awarded **60 XP total** across the six won rounds. The league recorded **one 3-point series result**, with no separate league points for its individual games.
- Verified the mobile page had no horizontal overflow. No uncaught page errors were observed in either browser.

| Match | Round score, A–B | Winner |
| --- | --- | --- |
| 1 | 2–1 | Live Browser A |
| 2 | 2–1 | Live Browser A |

## Screenshots

![Live Bug Hunt in both browsers](../../.alma-local/live-bug-rivalry/bug-live-two-browsers.png)

![Completed best-of-three rivalry](../../.alma-local/live-bug-rivalry/game-2-result-two-browsers.png)

![Weekly league standings in both browsers](../../.alma-local/live-bug-rivalry/weekly-result-two-browsers.png)

The full original screenshots and [machine-readable verification](../../.alma-local/live-bug-rivalry/verification.json) are retained in the ignored local runtime directory. Test credentials remain private. Existing users and lesson content were preserved; the run changed only the two identified test accounts and their new trial league/matches.

## Automated verification

- **153 backend tests passed**, zero failures, with disposable/local MongoDB configuration.
- **15 production browser checks passed** across Chromium, Firefox and WebKit, covering MCQ, coding, AI preparation, Bug Hunt/private leagues/series, and older-catalog compatibility.
- The production frontend build and TypeScript compilation passed. Lint has zero errors and 83 existing warnings.
- The backend suite verifies weekly rollover/history, scoring caps, draws, early series completion, simultaneous rematch reservations, interrupted creation, lock recovery and idempotent XP.
- An AI-only visibility regression was reproduced and fixed: first AI games are hidden from invitees until validation; an AI rematch keeps the prior link available while preparation runs.

## Deployment compatibility

The production build and serverless dependency bundle were checked locally. Tracing included 9,065 dependency files and confirmed the new challenge modules; the existing explicit sandbox-worker inclusion and 60-second API duration remain in the configuration. Private environment files and local test/build artifacts are excluded from Vercel uploads.

Static Bug Hunt and Weekly Rivalry require no new packages, environment variables or reset scheduler. New MongoDB query indexes and optional room metadata are additive. Existing MCQ/coding creation bodies and rooms without rivalry metadata remain valid; the browser suite also tested an older catalog with the new fields omitted.

Changes are local and ready for review. Verification targets were the production build, serverless bundle and LAN servers. Live paid-model calls and the external Python sandbox were not exercised; their existing configuration requirements still apply.

See [feature and API contracts](CHALLENGE_RIVALRIES.md), [AI engineer handoff](AI_ENGINEER_HANDOFF.md), and [prioritized project recommendations](PROJECT_IMPROVEMENT_ROADMAP.md).
