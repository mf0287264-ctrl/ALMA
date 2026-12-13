# Recommended next improvements

These recommendations build on the current lessons, whiteboards, practice, teacher dashboards, parent reports and live challenges. Bug Hunt and Weekly Rivalry are implemented separately; the items below are proposals.

| Priority | Improvement | Why it fits ALMA |
| --- | --- | --- |
| 1 | Persistent storage for uploaded assets | Profiles use disk uploads and the API serves local upload directories; Vercel uploads exclude those directories. Earlier live testing observed missing portrait files. Object storage would keep portraits, curriculum references and recordings available across releases |
| 2 | Durable AI lesson-generation worker | The direct lesson path schedules model work in process, while the deployed API has a 60-second function limit. Reuse the challenge worker's leases, retries and recovery for lesson jobs, or make the external AI service own that lifecycle |
| 3 | Adaptive spaced review | Student records already include struggling concepts, and practice generation accepts `concepts_to_cover`. Turn those diagnostics into a short due-review queue that revisits errors after increasing intervals |
| 4 | A personal mistakes notebook | Save incorrect checkpoint, MCQ and Bug Hunt attempts with the explanation, related lesson/version and whiteboard moment. Give the student a retry and a short worked explanation, then track whether the misconception was resolved |
| 5 | Teacher intervention actions | The teacher student page already shows recurring misconceptions. Let teachers assign a targeted practice set or remediation lesson to the affected students directly from that view, then compare their later checkpoint accuracy |
| 6 | One persistent notification center | Friend requests, messages, challenge invitations, league invitations, lesson approvals and generation jobs currently have separate paths. Combine them into a center with read state, actionable links and notification preferences |
| 7 | Guided course-end projects | Add short capstone projects with milestones, sandbox checks and teacher-approved rubrics. Students would apply several concepts together and build a portfolio alongside quizzes and isolated practice tasks |
| 8 | More actionable parent reports | Parent reports already show real activity and struggling concepts. Add a weekly learning goal, the next three useful reviews, and links to teacher-assigned remediation so families can act on that information |
| 9 | Production performance visibility | Track generation-stage latency, sandbox queue time, API failures, SSE reconnects and audio fallback rates using request/job identifiers. Co-locate the API and database where possible and use measured bottlenecks to guide improvements |

I would start with storage and durable generation, then build the spaced-review/mistakes loop. That sequence improves release reliability and makes the existing adaptive learning data useful every day.

## Practical first versions

**Storage:** retain the current media proxy contract and move new uploads/recordings to persistent object storage. Resolve old references through the same proxy while the stored files are migrated. Verify that an uploaded asset still opens after a release and that narration still supports byte-range seeking.

**Lesson worker:** claim persisted lesson jobs with an expiring lease, record real stages, renew ownership during model calls and recover interrupted jobs. Publish only reviewed draft lessons. The current `LESSON_GENERATION_EXTERNAL_WORKER` flag alone does not provide that worker, and the dispatcher still starts the local path when a Node model key is present.

**Spaced review:** start with a daily queue of three to five short tasks drawn from diagnosed concepts. Record an independent retrieval attempt before showing help, then use the outcome to set the next review time. Keep competition XP separate from mastery so fast wins do not imply that a concept has been learned.

**Mistakes notebook:** use saved challenge round reviews and lesson checkpoint feedback as the first sources. Store references to approved lesson versions and scene IDs rather than copying an unversioned transcript. Add one worked retry, a student explanation and a resolved/not-yet-resolved state.

**Teacher actions:** make each concept card lead to its affected students and a previewable remediation assignment. Show the change in accuracy after those students attempt it; retain existing group permissions and teacher approval for authored lessons.

These additions should preserve current lesson versions, attempts and earned awards. Each can be introduced with optional records and fields, following the compatibility approach used for the new rivalry features.
