# Live challenge verification

Verified on 2026-12-13 against the running application at http://192.168.1.6:3000.

Two separate visible browser applications, Chromium and Firefox, used independent accounts and cookie stores on the same computer. This run used the actual network frontend and Atlas-backed API, with native server-sent events and the real JavaScript sandbox. It did not substitute mock challenge responses.

## Live results

- Signed in to both accounts through the UI, searched by unique student code, sent a friend request and accepted it through the Friends UI. Both accounts confirmed the friendship.
- Completed a three-round MCQ match and a three-round coding match. Both browsers agreed on the final scores and match winner.
- Simultaneous correct submissions awarded exactly one point per round in both modes. An incorrect MCQ stayed locked; the opponent could still win.
- The passive browser received native SSE winner snapshots. The measured first MCQ submission-to-visible-opponent-result time was 2.315 seconds in this development run. This includes browser interaction, API processing and database/network latency; it is one observation, not a performance guarantee.
- Coding examples passed 2/2 without points or submission attempts. An incorrect solution failed 0/8 tests; passing solutions were graded by the actual sandbox.
- Briefly disconnected Chromium, reconnected and reloaded. The same coding round and editor draft were preserved.
- The two complete matches awarded 60 combined XP, with one point and 10 XP per won round. Hidden coding tests were absent from active question payloads.
- No uncaught page errors were observed in either browser during the successful run.

| Round | MCQ winner | Coding winner |
| --- | --- | --- |
| 1 | Live Browser A | Live Browser A |
| 2 | Live Browser A | Live Browser B |
| 3 | Live Browser B | Live Browser A |

## Screenshots

![Friendship confirmed in both browsers](../../.alma-local/live-two-browsers/friends-two-browsers.png)

![MCQ result pushed to the other browser](../../.alma-local/live-two-browsers/mcq-live-update-two-browsers.png)

![Completed MCQ match](../../.alma-local/live-two-browsers/mcq-result-two-browsers.png)

![Completed coding match](../../.alma-local/live-two-browsers/coding-result-two-browsers.png)

The detailed machine-readable record is [verification.json](../../.alma-local/live-two-browsers/verification.json). Generated account credentials stay in the ignored private runtime directory.

The two successful test accounts and their friendship/match history were retained for review. The two abandoned registration accounts were removed using exact generated identities, after verifying they had no friends or matches. Existing application users and lessons were preserved.

## Fix found by live testing

The public-profile response filter removed the authenticated viewer's `friendship_status`. An existing outgoing request therefore displayed Add Friend after reloading. The API now retains that relationship field while redacting email, family details and raw relationship arrays. A new authenticated HTTP regression test covers none, sent, received and accepted states.

Plain HTTP on a LAN also lacks the secure-context `crypto.randomUUID()` function, which blocked submissions before reaching the API. Request IDs now use secure `getRandomValues` bytes when the native UUID method is unavailable. Both browsers completed the live matches with native UUID unavailable, and the automated challenge flows exercise that capability too.

## Broader verification

- 136 backend tests passed after the live-testing fix, with zero failures and a disposable/local database configuration.
- Production frontend build and TypeScript compilation passed.
- Frontend lint has zero errors and 83 existing warnings.
- All 48 browser checks have passing results across Chromium, Firefox and WebKit. The initial full run passed 46; two timing-sensitive checks passed when rerun individually with one worker.
- After the network submission fix, all six targeted production browser checks passed: MCQ and coding in Chromium, Firefox and WebKit, with the native UUID function disabled.
- Whiteboard coverage includes authored-content preservation, measured audio/caption mapping, greetings and outro holds, pause/seek synchronization, stalled voice fallback and retry.

## Provider and device limits

This run verifies two independent browsers on one computer. A second physical device was not used. The frontend is available to devices on the same local network at http://192.168.1.6:3000 while both servers are running.

The AI author/repair/review integration was verified with controlled provider responses in the automated suite. Live paid-model generation and the external Python sandbox were not exercised. Configure the actual Gemini/FastAPI provider and, for Python coding, the sandbox service described in [the AI engineer handoff](AI_ENGINEER_HANDOFF.md).

## Creative next additions

- **Bug Hunt:** race to repair a short broken program; award a point only after the sandbox confirms the fix.
- **Edge Case Hunt:** find a counterexample that breaks a flawed solution, then explain why it fails.
- **Lesson Rivals:** generate fair matches from the friends' recent lessons and shared weak concepts.
- **Whiteboard Replay:** show a short animated explanation after each round, highlighting the misconception or edge case.
- **Relay Boss:** alternate solving, writing tests and reviewing code together, with a team score.
- **Weekly Rivalry:** friend leagues, best-of-three rematches and separate improvement awards.
