# Bug Hunt and Weekly Rivalry

Bug Hunt adds live code repair to the existing friend challenge system. Weekly Rivalry adds private leagues and best-of-three match series. Existing MCQ and coding matches keep their scoring and API behavior.

## Playing

In Competition, choose **Bug Hunt**, a friend, topic, difficulty and language. Each round starts with a runnable implementation containing a logic bug, a reported symptom and two public examples. Repair the implementation, run examples, then submit the repair. The first repair to pass every sandbox test wins one point and 10 XP. Example runs remain unscored; each player has ten submissions per round. Drafts survive reloads.

Create a **private league** with a name and up to seven accepted friends. You join immediately; your friends accept their league invitations. Invitations appear across the student app, and the Competition badge includes pending league invitations. Both participants must have joined the selected league before creating a ranked match.

Choose **Best of three matches** to start a rivalry. Each game has the selected number of rounds. Two match wins finish the series early. After three matches, the player with more match wins wins the series; equal match wins produce a draw. Either participant can invite the next rematch from the completed game's series panel. A rematch keeps the original topic, language, difficulty, round count, question source and league.

## Weekly standings

| Rule | Behavior |
| --- | --- |
| Season | Monday 00:00 UTC through the next Monday 00:00 UTC |
| Match or series win | 3 league points |
| Draw | 1 league point per participant |
| Loss | 0 league points |
| Best-of-three | The finished series counts once; its individual games do not add separate league results |
| Repeated opponents | The first three finished ranked rivalries per opponent count each week |
| Tie order | League points, match wins, round-point difference, then total round points; equal values share a rank |
| Forfeits | A forfeit without any earned round points does not count toward the weekly table |
| XP | Every earned round still gives 10 XP; there is no extra series XP and the league cap does not remove round XP |
| Week history | Current week and up to twelve previous weeks are available |
| Archive | The owner can archive a league. Existing series can finish and standings remain readable |

Standings use the server-recorded completion time. A series belongs to the week it finishes. Weeks are computed from the clock and stored results; no cron reset or destructive data operation is required.

## API

All endpoints are under `/api/v1/challenges` and require an authenticated student.

| Endpoint | Purpose |
| --- | --- |
| `GET /catalog` | Existing options plus supported modes, league options and `rivalries_available` |
| `POST /` | Existing challenge creation plus optional `format` and `league_id`; mode also accepts `bug_hunt` |
| `GET /rivalries` | Own leagues, invitations, current weekly tables and recent series |
| `POST /leagues` | `{name, friend_ids: [accepted student IDs]}` |
| `GET /leagues/:id?week=YYYY-MM-DD` | Own league and standings; the week must be a valid recent Monday |
| `POST /leagues/:id/accept` | Accept a league invitation |
| `POST /leagues/:id/decline` | Decline a league invitation |
| `POST /leagues/:id/archive` | Owner archives a league |
| `GET /series/:id` | Own best-of-three status and games |
| `POST /series/:id/next` | Reserve and create the next rematch; repeated requests return an existing current game |
| `GET /events?scope=weekly` | Authenticated SSE for weekly leagues and series |

```json
{
  "friend_id": "<accepted friend's MongoDB ID>",
  "mode": "bug_hunt",
  "language": "javascript",
  "topic": "variables",
  "difficulty": "adaptive",
  "rounds": 3,
  "source": "trial",
  "format": "best_of_three",
  "league_id": "<league UUID>"
}
```

Omit `league_id` for a friendly unranked rivalry. `format` defaults to `single`. Match responses optionally include `series_id`, `series_game`, `series`, `league_id` and `league_name`. The normal challenge feed also exposes a small list of pending league invitations and their total count.

## AI Bug Hunt contract

Use the existing author/repair/review provider with `specification.mode = "bug_hunt"`. A question uses the coding schema with `type: "bug_hunt"` and `bug_description` of 20–500 characters. Its `starter_code` must be a complete runnable implementation with a reproducible logic bug. Its private `reference_solution` must pass all 6–12 tests; exactly two tests are public examples.

Validation runs the reference against all tests and then confirms the starter runs but fails at least one test. A passing starter or syntax/runtime error triggers the repair gate. Independent review checks the symptom, requirements, repair and expected outputs. Reference solutions and hidden tests remain private. Static Bug Hunts work without model credentials; AI and Python retain their existing provider requirements. See [the full AI engineer handoff](AI_ENGINEER_HANDOFF.md).

An invitee cannot see the first AI series/game until its questions are ready. While an AI rematch is being prepared, their series panel keeps the prior match link and shows preparation status; the new link appears after validation.

## Persistence and deployment

The feature uses `challenge_leagues` and `challenge_series` in the existing MongoDB database. New rooms carry optional series/league fields and a recorded completion time. Startup creates nonunique query indexes for the new collections and league results. It does not rewrite existing users, lessons, rooms or unique account indexes.

Next.js continues using the same-origin authenticated API/SSE proxy. Room SSE reconciles each second; the weekly feed reconciles every five seconds and also pushes local changes. Streams remain bounded and reconnect, with polling fallback. League calculations and series recovery run during requests, so weekly resets do not depend on a persistent process.

Next-game creation uses an atomic 90-second reservation. Concurrent requests cannot create two games for the same slot. A room inserted before an interrupted response is linked back into its series on the next read. Expired reservations clear only their own lock. An initial series interrupted before its first room was inserted is cancelled after 90 seconds and releases that invisible room lock. Existing earned XP remains idempotent.

The frontend checks catalog capabilities before showing new controls. When connected to an older catalog, it keeps the original match flow and omits the new creation fields. Existing rooms missing metadata are displayed as single unranked matches.

No new dependencies or environment variables are needed for static Bug Hunt or Weekly Rivalry. The existing Vercel API duration and sandbox-worker inclusion are retained. Private environment files and local test artifacts are excluded from Vercel uploads. AI preparation still uses the existing leased challenge worker when configured for serverless deployment.

## Verification

Backend coverage includes all static bug topics, real sandbox repairs, AI validation, accepted-friend permissions, weekly rollover/history, scoring caps, draws, early series wins, simultaneous next-game requests, recovery after interruption, legacy rooms, and idempotent XP.

The production browser suite exercises league creation/acceptance through the UI, Bug Hunt example runs and grading, retained drafts, live series rematches, weekly standings/history, mobile layout, and older-catalog compatibility. These tests use disposable local MongoDB and controlled AI responses.
