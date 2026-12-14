# ALMA AI engineer handoff

This document describes the implemented contracts for lesson generation, whiteboards, narration, and AI challenge questions. Start with [the simple team workflow](TEAM_WORKFLOW.md) for the full process and team responsibilities. Use [the whiteboard figure guide](WHITEBOARD_FIGURES_ENGINEER_GUIDE.md) for exact drawing inputs, all layout fields, algorithms and voice synchronization.

The runnable section example is [examples/lesson-section.json](examples/lesson-section.json). [The example collection](examples/README.md) also includes all 14 layouts, every algorithm type and advanced raw scenes, checked against the real compiler and playback engine.

## 1. System boundaries

```text
Browser / Next.js
  ├─ /teacher/ai-generation: specification, real job progress, preview, approval
  ├─ /my-lessons/player: diagrams, narration, prediction, checkpoint, remediation
  └─ /compete: friend invitations, live MCQ/coding matches, results
         │ HttpOnly session; same-origin API proxy
         ▼
Express API / MongoDB
  ├─ authorization, course/group access, version selection, stored lesson data
  ├─ generation jobs, compilation, validation, audio association
  └─ challenge clocks, answer grading, sandbox execution, atomic points and XP
         │ server-side model credential or X-API-Key
         ▼
Model / FastAPI AI service / TTS service
  ├─ curriculum extraction and structured lesson generation
  ├─ question generation and independent content review
  └─ recordings, measured caption/word alignment, personalized voice bookends
```

The AI returns content and media. The application owns access control, publication, competition timing, scores, and awards. The browser never receives provider keys, reference solutions, future challenge questions, or hidden challenge tests.

There are two lesson generation paths:

- With `AI_BACKEND_URL`, Express forwards generation to the external FastAPI service, follows its real job, imports its completed lesson, and normalizes the result.
- Without that URL, a configured `GEMINI_API_KEY` runs the included Node generation worker. This worker produces reviewed lesson text and compiled boards. Narration synthesis is a separate service operation.

Challenge generation has its own explicit provider selection, described in section 9. Static trial questions work without a model connection.

## 2. Configuration and material the AI needs

| Setting | Used by | Purpose |
| --- | --- | --- |
| `AI_BACKEND_URL` | Express | FastAPI base URL, without `/api/v1` at the end |
| `AI_API_KEY` | Express | Service credential sent as `X-API-Key` |
| `GEMINI_API_KEY` | Node worker | Server-side Gemini credential |
| `GEMINI_MODEL` | Generation | Model override; the local worker defaults to `gemini-2.5-flash`; external requests default to `gemini-2.5-flash-lite` |
| `LESSON_GENERATION_EXTERNAL_WORKER=1` | Jobs | Allows pending local jobs without a Node model key; an external worker must implement claiming/completion |
| `CHALLENGE_AI_PROVIDER=service` | Challenges | Uses the external challenge generation endpoint; otherwise configured Gemini is used |
| `CHALLENGE_AI_MODEL` | Challenges | Overrides the challenge model independently |
| `CHALLENGE_GENERATION_EXTERNAL_WORKER=1` | Challenge jobs | Persists preparation for the standalone leased worker |
| `CHALLENGE_SANDBOX_URL` | Python challenges | Piston-compatible sandbox base, ending before `/execute` |
| `CHALLENGE_SANDBOX_API_KEY` | Python challenges | Optional sandbox `X-API-Key` |
| `CHALLENGE_PYTHON_VERSION` | Python challenges | Installed Python runtime version; default `3.10.0` |
| `MONGODB_URI`, `DB_NAME` | Express | Durable application data and jobs |
| `BACKEND_API_URL` | Next.js | Express base including `/api/v1` |

The web/API deployment also needs the existing independent `NEXTAUTH_SECRET`, `TOKEN_ENCRYPTION_KEY`, `JWT_SECRET`, and `JWT_REFRESH_SECRET` configuration. These are application secrets, not model prompt inputs.

For a useful lesson, provide the curriculum topic, grade, language, explicit learning objectives, prerequisites, exclusions, expected depth, desired duration, and teacher reference material. References can be extracted from PDF/TXT/MD or supplied as `reference_notes`. Tell the model which concepts are in scope and which earlier concepts students can already use. Include verified examples when the curriculum requires particular outputs.

The included studio submits lesson specifications. Curriculum-file extraction is a separate API capability; the local Node worker does not parse PDFs or generate voice recordings itself.

The AI engineer should maintain these implementation documents alongside the service:

| Document | Required content |
| --- | --- |
| API contract / OpenAPI | The endpoints in section 8, authentication, request/response schemas, job states, timeouts and useful failure responses |
| Content schemas and examples | Complete lesson sections, whiteboard plans, checkpoints, remediation, MCQs and coding tests; start with the validated example linked above |
| Figure generation contract | [Layout/scene fields](WHITEBOARD_FIGURES_ENGINEER_GUIDE.md), actual values and relationships, indices, state snapshots, algorithm preconditions, supported SVG/icon types and visual review criteria |
| Curriculum specification | Teacher references, grade, objectives, prerequisites, scope, exclusions and verified worked examples |
| Model and prompt configuration | Provider/model IDs, author/repair/review prompts, sampling settings, token limits and prompt/schema versions |
| Voice and alignment contract | Exact compiled script, script hash, voice/rate settings, scene IDs, measured caption/word times and audio byte-range support |
| Quality evaluation fixtures | Correct and incorrect examples, boundary cases, reference sandbox results, malformed outputs, mismatched recordings and expected repair/failure behavior |

These documents should describe the actual deployed service. The application contracts below are the integration baseline; provider-specific sampling or alignment choices belong in the service's configuration record.

## 3. Lesson generation request

Create a job through the authenticated application API:

```http
POST /api/v1/lesson-generations
Content-Type: application/json
Authorization: Bearer <application access token>
```

```json
{
  "topic": "Variables and assignment",
  "programming_language": "Python",
  "grade_level": "Grade 8",
  "subject_area": "Computer Science",
  "desired_depth": "comprehensive",
  "target_duration_minutes": 15,
  "objectives": [
    "Trace a variable through successive assignments",
    "Distinguish assignment from printing"
  ],
  "prerequisites": "Integer arithmetic and reading a print statement",
  "curriculum_standard": "The teacher's applicable curriculum reference",
  "scope_constraints": "Use integers and simple arithmetic; exclude classes and input().",
  "special_instructions": "Use prediction before revealing output and reteach assignment misconceptions.",
  "reference_notes": "Teacher-approved explanations and verified worked examples.",
  "provider": "gemini",
  "model": null,
  "course_id": "<existing course ID>",
  "module_id": "<existing module ID>"
}
```

| Parameter | Contract |
| --- | --- |
| `topic` | Required, 2–200 characters |
| `programming_language` | Defaults to `Python` |
| `grade_level` | Defaults to `Grade 8` |
| `subject` / `subject_area` | External subject defaults to `Computer Science` |
| `target_duration_minutes` / `duration` | 5–90 minutes; default 15 |
| `desired_depth` | Supplied by the studio; external default is `standard` |
| `objectives` | Up to 20 strings, each at most 500 characters |
| `learning_objectives` | External alias; use `objectives` consistently for the local worker |
| `prerequisites` | Text, at most 12,000 characters |
| `scope_constraints`, `special_instructions`, `reference_notes` | Each at most 12,000 characters |
| `curriculum_standard` | Curriculum reference text or null |
| `provider` | External provider ID; existing resolver supports Gemini, Groq and OpenRouter defaults |
| `model` | Model ID or null; null lets the external service choose its default |
| `course_id`, `module_id` | Existing placement IDs; authoring access is checked by Express |
| `max_slides` | Optional external-service limit |
| `test_mode` | Optional external-service flag; not a substitute for real job completion |

Express sets the authenticated `requested_by`, supplies `whiteboard_generation` defaults, and removes provider credentials and caller-supplied job state. The direct Node provider supports Gemini; other providers need the external service.

The direct provider's current sampling parameters are `temperature: 0.35`, JSON response MIME type, and `maxOutputTokens: 16384`. Lesson model calls have a 120-second timeout. Do not expose these credentials in a browser form or save them in job metadata.

## 4. Generation steps and job state

The included worker performs these actual operations:

1. **Outline:** produce a title, introduction, conclusion and 3–6 ordered teaching sections, progressing from intuition to a worked example, an edge case/misconception, and practice.
2. **Author:** generate each section's reading blocks, learning purpose, objectives, whiteboard plan, diagnostic checkpoint and remediation.
3. **Validate and compile:** check the teaching contract and compile `whiteboard.plan`. Invalid sections get one repair attempt with the validation errors.
4. **Segment:** create one speech segment per section, copying the compiled board's exact narration and duration estimate.
5. **Independent review:** ask the model to trace every example and check answer keys, distractors, scope, grade and animation values. Every section must have a passing check with no issues.
6. **Store a draft:** save version 1 as `AWAITING_REVIEW`, with no approved version. A completed generation job is not a published lesson.
7. **Teacher review:** preview the actual student view, edit if necessary, then approve the version.
8. **Voice preparation:** synthesize the approved script, return measured alignment, and attach audio to the matching version/segment.
9. **Student playback:** use the approved version, pause for predictions/checkpoints, provide remediation, and record completion through the existing server grading flow.

Follow jobs using `GET /api/v1/lesson-generations/job/<job_id>` or `GET /api/v1/jobs/<job_id>`. Application responses use `{ "success": true, "data": ... }`.

```json
{
  "job_id": "job_example",
  "status": "processing",
  "current_step": "sections",
  "progress_percent": 0.45,
  "step_message": "Writing section 2 of 4",
  "lesson_id": null,
  "error": null
}
```

Use real `pending`, `processing`, `completed`, or `failed` status. `progress_percent` is a fraction from 0 to 1. Completion includes a stored `lesson_id`; failure includes a useful error. Model review is a quality gate; teacher review still determines lesson publication.

The included queue runs at most two generation tasks with a bounded waiting queue. It is in-process. For recovery across process restarts, an external worker must claim persisted jobs, record progress and finish or fail them. The external-worker flag alone does not implement that worker.

The current lesson dispatcher still schedules the local path when `GEMINI_API_KEY` is set. To leave these jobs pending for an external implementation, omit the Node model key on the API process and supply it on that worker. An external FastAPI service configured through `AI_BACKEND_URL` owns its own job lifecycle.

## 5. Stored lesson and section contract

The canonical lesson has `topic`, `programming_language`, `grade_level`, placement IDs, `current_version_no`, `approved_version_no`, and `versions`.

```json
{
  "topic": "Variables and assignment",
  "programming_language": "Python",
  "current_version_no": 1,
  "approved_version_no": null,
  "status": "draft",
  "versions": [{
    "version_no": 1,
    "state": "AWAITING_REVIEW",
    "title": "Read, evaluate, store",
    "introduction": [{"type": "paragraph", "text": "..."}],
    "sections": ["<section objects, not strings>"],
    "segments": ["<speech segment objects, not strings>"],
    "conclusion": [{"type": "paragraph", "text": "..."}]
  }]
}
```

The arrays above are abbreviated. [The complete section example](examples/lesson-section.json) contains runnable section objects.

Each teaching section needs `order`, `title`, `purpose`, `covers_objectives`, `blocks`, `whiteboard.plan`, `diagnostic_check`, and `remediation_blocks`.

Reading blocks are `paragraph {text}`, `code {language, code, expected_output}`, `list {items}`, or `callout {callout_type, text}`. Preserve code indentation and output line breaks.

Checkpoint requirements enforced by the validator:

- At least two reading blocks.
- A precise question of at least 15 words, including the relevant inputs or `code_snippet`.
- Three to five distinct nonempty options; `correct_answer` must exactly match one option.
- A correct explanation of at least 20 words.
- `misconception_map` feedback of at least eight words for every wrong option.
- At least one concrete remediation block.
- At least three whiteboard beats and an in-board prediction before revealing the worked result.

Use a different worked question for the final checkpoint. Predictions are instructional practice; checkpoints and lesson completion retain the application's existing grading rules.

## 6. Whiteboard generation contract

Generate a declarative plan, not a bitmap, video, React component or arbitrary drawing program:

```json
{
  "whiteboard": {
    "plan": {
      "title": "Read, evaluate, store",
      "beats": [{
        "layout": "boxes",
        "title": "Follow x",
        "say": "Read the old value before replacing it.",
        "steps": [
          {"say": "Store four in x.", "line": "x = 4", "set": ["x", "4"]},
          {"say": "Predict the value after adding two.", "ask": {"question": "After x = 4 and x = x + 2, what value does x contain?", "answer": "6"}},
          {"say": "Four plus two is six; store six back in x.", "line": "x = x + 2", "set": ["x", "6"]}
        ]
      }]
    }
  }
}
```

This abbreviated plan demonstrates fields; a complete generated teaching section still requires concept, worked-example and recap beats.

`buildWhiteboard(plan)` emits `compiler_version`, `narration`, `duration_seconds`, and ordered scenes:

```json
{"id":"s12","time_offset":4.5,"action_type":"draw_caption","payload":{"content":"The spoken explanation.","index":1,"total":4,"estimatedDurationSeconds":3.8}}
```

Scenes use seconds and an **800 × 500** board. The AI supplies semantic content: values, code, labels, relationships and spoken explanations. The backend supplies drawing instructions and timing; the browser selects React/SVG renderers and the application's theme. The current figures do not require image generation or generated image files.

Supported layouts own geometry; use explicit diagram node positions only when a deliberate graph arrangement is needed. Each spoken step should explain one observable change and why it follows. Reserve a prediction before showing its answer, then end with a concise recap.

| Layout | Main fields |
| --- | --- |
| `statement` | `title`, optional `sub`, `icon`; steps `say`, `text` |
| `flow` | Steps `title`, `detail`, optional `icon`, `note`; optional `loop` label |
| `code` | `code` array of lines; steps `lines` with 1-based indices, `note`, complete `output` so far |
| `trace` | `columns`, `rows` as arrays of cells, optional code lines; step `rows` is a new-row count (default 1; use 0 before a prediction) |
| `boxes` | Steps `line`, `set: [name, value]`, `note`, `output` |
| `compare` | `left`/`right` titles; steps `side`, `text` or code lines |
| `numberline` | `ticks`; steps `mark`/`hollow` are zero-based tick indices, `label`, `labelAt` |
| `cards` | Steps `say`, `title`, `example`, optional `detail`, `color`; use 2–4 short cards |
| `recap` | Short steps `say`, `text`, optional `mono`; use at most five rows |
| `array` | `values`, optional `structure` (`array`, `stack`, `queue`), `label`; steps full `values`, zero-based `active_index`, `note` |
| `diagram` | `nodes: [{id, label, position?, kind?}]`, `edges: [{from, to, label?}]`; steps full nodes/edges and optional note; emits `draw_flowchart` |
| `chart` | Numeric `values`, optional `labels`, `graph_type` (`bar`, `line`); steps full values/labels and optional note |
| `physics` | `shape_type` (`wave`, `pendulum`, `spring`, `triangle`); steps `shape_type`, `label`, `note`; conceptual motion |
| `algorithm` | `algorithm`, actual `values`, plus search/collection/loop fields below |

For every required/optional field, raw primitive/data/code/science payload, icon key and current limitation, see [the complete figure contract](WHITEBOARD_FIGURES_ENGINEER_GUIDE.md). [The examples](examples/README.md) can be compiled without a model connection.

For `array`, `diagram` and `chart`, omitted step data falls back to the initial beat data, not the preceding snapshot. Repeat the full updated data when that state should persist. Code/output panels similarly need the complete output so far. Require valid indices, unique diagram IDs, valid edge endpoints and finite chart values in the AI service's schema; compilation is not comprehensive validation of these fields.

Algorithm limits are enforced: loops ≤8 values, search ≤10, sort ≤7, stack/queue ≤6 visible values and ≤12 operations. Search/sort values must be finite numbers. Binary search requires ascending sorted values. Search requires a numeric `target`. Stack operations are `push`/`pop`; queue operations are `enqueue`/`dequeue`.

The compiler replaces algorithm operational narration with calculated stages, then appends authored steps containing `ask`, `text` or `note`; plain custom `say` steps are discarded. Put a prediction in a preceding non-algorithm beat when it must happen before the result. Algorithm captions are currently generated in English. The compiler adds `step_times` and `end_time`, and reserves time for movements before clearing the page. It describes arbitrary supplied code without executing it. Only the documented simple Python range/print loop is recognized for an automatically verified trace.

Raw scene semantics matter: `clear` resets the current page; `draw_caption` controls narration text; `sandbox_question` pauses playback; camera scenes control view. Scene order at equal timestamps is meaningful. Code snapshots replace the earlier panel at the same position. Never discard these controls while attaching voice.

## 7. Narration, timing and media

**Compile first, synthesize second.** The compiled narration is the authoritative spoken script. Do not summarize or paraphrase it during synthesis, and do not replace an authored storyboard with a new simplified board.

Request section voice through:

```http
POST /api/v1/runtime/lessons/<lesson_id>/segments/<segment_order>/audio
```

```json
{"student_id":"me","provider":"elevenlabs","voice_name":"<optional voice>","speaking_rate":1.0,"use_personalized":true,"force_regenerate":false}
```

Express resolves the student and approved version. It forwards `narration_text`, its SHA-256 `narration_script_hash`, `audio_timing_version: 1`, and matching `whiteboard_captions: [{scene_id,text,time_offset}]` when the segment matches the authored board. The external service must synthesize that exact script.

Return this shape:

```json
{
  "segment_order": 1,
  "prefix_text": "Welcome back!",
  "prefix_audio_url": "/api/v1/audio/prefix.mp3",
  "core_text": "The exact compiled narration.",
  "core_audio_url": "/api/v1/audio/core.mp3",
  "suffix_text": "Ready to check your understanding?",
  "suffix_audio_url": "/api/v1/audio/suffix.mp3",
  "audio_timing": {
    "version": 1,
    "duration_seconds": 4.2,
    "cues": [{
      "scene_id": "<actual draw_caption ID>",
      "text": "The exact compiled narration.",
      "start_seconds": 0.0,
      "end_seconds": 4.2,
      "words": [
        {"text":"The","start_seconds":0.0,"end_seconds":0.3},
        {"text":"exact","start_seconds":0.4,"end_seconds":0.9},
        {"text":"compiled","start_seconds":1.0,"end_seconds":1.6},
        {"text":"narration.","start_seconds":1.7,"end_seconds":4.2}
      ]
    }]
  }
}
```

These times illustrate the schema. Generate timings from the final recording using the TTS provider's alignment or forced alignment. All core cues and words use **core-track seconds at the recorded rate**, excluding prefix/suffix duration and player playback speed. Copy actual compiled scene IDs. Start/end values must be finite, ordered and within the recording. Word text should match the displayed caption's tokens. If measured cues are unavailable, omit them; the player supports an estimated mapping using measured recording duration.

Playback behavior is implemented:

- Audio drives the board instead of two independent clocks.
- Prefix holds the board at its beginning; suffix holds the completed explanation until the outro finishes.
- Buffering holds visual progress; pause and speed changes affect both together.
- Seeking uses the inverse audio/board mapping. Chapter jumps skip greetings; restart replays them.
- Provider word cues drive highlighting. Without word cues, caption word highlighting is estimated.
- Failed voice allows written playback. A script mismatch preserves the board and withholds incompatible voice.
- A recording that buffers for 20 seconds or stops advancing for 10 seconds releases the written lesson and offers a voice retry. Each new buffering period gets its own timeout.
- Audio caching updates only fields whose version and script still match; concurrent teacher edits are preserved.

Prefer **one board and one core speech segment per teaching section**. For multiple segments, provide each segment's own `whiteboard`, or `board_start_seconds`/`board_end_seconds`, or narration matching an exact contiguous caption range. The player preserves prior ink and animation state when slicing. Introduction/conclusion segments have their own narration boards.

Serve recordings through `GET /api/v1/audio/<filename>`. Support `Content-Type`, byte ranges, `206`, and `Content-Range`. Browser URLs are normalized to the same-origin audio proxy. Core caching in the AI service should include script hash, provider, voice and recorded speaking rate; personalized bookends additionally include the student's context. To change voice/provider/rate for an existing application audio association, use `force_regenerate: true`.

## 8. External AI endpoints and publication

| Endpoint expected by Express | Responsibility |
| --- | --- |
| `POST /api/v1/curriculum/extract` | Multipart `file`, PDF/TXT/MD up to 10 MB; return extracted curriculum/specification |
| `POST /api/v1/lesson-generations` | Accept the expanded lesson specification and whiteboard policy; return a job |
| `GET /api/v1/jobs/<job_id>` | Real progress, completion ID or failure |
| `GET /api/v1/lessons/<lesson_id>` | Completed structured lesson for import |
| `POST /api/v1/runtime/lessons/<id>/segments/<order>/audio` | Exact-script TTS and measured core alignment |
| `GET /api/v1/audio/<filename>` | Recording bytes/ranges |
| Runtime start/checkpoint/Q&A/live-interrupt/complete routes | Existing adaptive tutoring and voice support |
| `POST /api/v1/challenges/generate` | Challenge author/repair/review operation, below |

Application teacher controls use `PUT /api/v1/lessons/<id>/edit`, `POST /<id>/approve`, `POST /<id>/reject`, and `PATCH /<id>/settings`. These are lesson routes under `/api/v1/lessons`; the application owns version state and student visibility. Preserve version IDs, checkpoints, remediation, approved content and source reading blocks during updates.

## 9. AI challenge generation

Create a live room with:

```json
{"friend_id":"<accepted friend's ID>","mode":"coding","language":"javascript","topic":"arrays","difficulty":"adaptive","rounds":3,"source":"ai"}
```

Send to `POST /api/v1/challenges`. Use `source: "trial"` for immediate static trials. Modes are `mcq`, `coding` and `bug_hunt`; languages are `python` and `javascript`. Topics are `mixed`, `variables`, `conditionals`, `loops`, `functions`, `arrays`. Difficulty is `adaptive`, `easy`, `medium`, `hard`; rounds are 3, 5 or 7. Adaptive difficulty uses the lower of the two players' learning experience levels.

AI rooms start as `generating`. The server records `queued`, `authoring`, `validating`, optional `repairing`, and `reviewing` progress. The friend receives an invitation only after all questions pass validation. Failed generation releases the room lock and offers a reviewable failure; it never substitutes trial questions while claiming AI success.

With `CHALLENGE_AI_PROVIDER=service`, implement:

```http
POST /api/v1/challenges/generate
X-API-Key: <configured service credential>
```

```json
{"task":"generate","specification":{"mode":"mcq","language":"python","topic":"loops","difficulty":"easy","rounds":3,"grade_level":"Grade 8"},"prompt":"<server-supplied authoring contract>"}
```

`task` is `generate`, `repair`, or `review`. Author/repair responses are raw `{ "questions": [...] }`; review responses are raw `{ "checks": [{"index":0,"passed":true,"issues":[]}, ...] }`, with one check per question. Do not wrap these challenge provider responses in the application's `data` envelope.

For MCQ, return:

```json
{"type":"mcq","topic":"loops","title":"Trace the total","prompt":"<self-contained precise task>","code":"<optional code>","options":["A","B","C","D"],"correct_index":1,"explanation":"<complete reasoning, 40–2000 characters>"}
```

For coding, return:

```json
{"type":"coding","topic":"functions","title":"Double a number","prompt":"Write solve(x) to return twice the integer x.","starter_code":"function solve(x) {\n}\n","reference_solution":"function solve(x) { return x * 2; }","tests":[{"args":[3],"expected":6,"public":true},"<5–11 additional distinct test objects>"],"explanation":"<requirements and correct reasoning, at least 40 characters>"}
```

The tests array is abbreviated. Coding questions require **6–12 distinct tests, exactly two public examples**, valid JSON arguments/expected returns, boundary cases, and a synchronous `solve` function. Titles are 3–120 characters; prompts are 20–2000; starter code ≤3000; reference code ≤12,000. MCQs require exactly four distinct options and one correct index. Return only documented fields.

For Bug Hunt, return the coding shape with `type: "bug_hunt"` and `bug_description` of 20–500 characters describing an observable symptom. The starter must run and fail at least one test due to a logic bug; the private reference must repair it and pass all tests. The server checks both implementations before independent review. Student-visible fields must not expose the repair or hidden results.

The server executes every reference solution against all tests before inviting the friend. Invalid structure/reference execution gets one repair attempt. Independent model review checks requirements, examples, keys, distractors and edge cases before publication. The sandbox establishes agreement with supplied tests; the review is responsible for checking that those tests correctly represent the task.

The direct Gemini challenge path uses the same JSON generator as lessons: `temperature: 0.35`, `maxOutputTokens: 16384`, and JSON response MIME type. Each challenge author, repair and review call has a 45-second timeout. Review is a separate call with a fresh review prompt using the configured challenge model. The external service owns its sampling settings and must honor the supplied specification and validation contract.

JavaScript runs in an isolated QuickJS WebAssembly worker with no Node/filesystem/network bindings, bounded memory/stack, a CPU interrupt and a worker watchdog. Python runs only when the configured Piston-compatible service is available. TypeScript source is not compiled by the JavaScript challenge runner. Expected hidden results are never placed inside submitted guest code.

JavaScript guest limits are 24 MiB memory, 256 KiB stack, a 1.5-second execution deadline across the test inputs, and a 5-second worker watchdog. The Node worker has a 64 MiB heap limit. Python requests specify a 1.5-second run timeout and 64 MiB memory, with a 10-second HTTP timeout. At most four sandbox evaluations run concurrently per API process; a busy sandbox returns a retryable response and refunds a claimed submission attempt. Return finite JSON values from a synchronous `solve` function; promises, unsupported values, NaN and infinity fail grading.

During competition, MCQ gives one answer per player; coding allows ten submissions and separate unscored example runs. The first correct MCQ or passing sandbox completion claims one atomic round update. Each won round gives **one point and 10 XP**, awarded idempotently. The client never decides the winner.

Live timing: invitation/ready room 3 minutes, shared countdown 3 seconds, MCQ 45 seconds, coding 180/240/300 seconds by difficulty, intermission 4 seconds, reconnect grace 60 seconds, match maximum 45 minutes, AI preparation maximum 5 minutes. Both wrong MCQs or an unanswered deadline draw the round. Forfeit/disconnect preserves earned round points and XP.

Live snapshots use authenticated SSE; local changes push immediately and MongoDB reconciliation supports multiple API processes. Streams reopen after 50 seconds to revalidate authentication; heartbeat is 10 seconds and restricted networks use bounded polling. Deploy the Express API as a running service, allow streaming through the reverse proxy, and keep buffering disabled for SSE. MongoDB stores room state, locks, answers and awards.

For the repository's serverless API deployment, set `CHALLENGE_GENERATION_EXTERNAL_WORKER=1` on the API and run **`npm run worker:challenges`** from the repository root on a persistent worker with the same MongoDB and provider configuration. The worker atomically claims queued rooms, renews a 90-second lease, validates up to two preparations concurrently, and recovers expired leases after a crash. Local Express uses the same claim mechanism with its in-process queue by default. API functions have a 60-second duration configured for bounded SSE; model preparation belongs on the persistent worker in this deployment.

## 10. Verification and implementation references

For the figure and workflow documentation, run `node alma_frontend/docs/examples/validate-whiteboards.mjs` from the repository root. This validates the complete teaching section, compiles both galleries and checks raw scenes against the current renderer registry and playback state. It performs no model request or database write. See [examples/README.md](examples/README.md) for how to use each input type.

Private weekly leagues and best-of-three rivalries use optional `league_id` and `format: "best_of_three"` on challenge creation. A finished series counts once in the weekly league while its individual rounds retain ordinary XP. These features need no new model parameters. See [the complete Bug Hunt and Weekly Rivalry contracts](CHALLENGE_RIVALRIES.md) for endpoints, weekly rules, recovery, deployment and backwards compatibility.

From the repository root: `npm test`. Tests cover content preservation, compilation, narration mapping, concurrent scoring, duplicate awards, timeouts, sandbox isolation, reference validation and SSE cleanup. Challenge tests use a disposable MongoDB instance automatically.

From `alma_frontend`: `npx --no-install tsc --noEmit --incremental false`, `npm run lint`, `npm run build`, and `npm run test:e2e`. Browser tests use isolated accounts/services and disposable MongoDB, with injected AI responses and real generated audio fixtures. They do not call a paid model or the live Python service. Live provider readiness must be checked with the deployment's actual provider configuration.

On macOS, use `ALMA_E2E_PRODUCTION=1 npm run test:e2e -- --headed` when checking audible media. A headless native audio output can report `playing` while its media clock stays at zero; the player now detects this and keeps written playback available. A visible browser exercises the real narration sequence.

Validate the complete section example from the repository root:

```bash
node --input-type=module <<'JS'
import { readFile } from 'node:fs/promises';
import { validateGeneratedSection } from './src/Module/LessonGenerations/lessonQuality.js';
import { buildWhiteboard } from './src/Whiteboard/buildWhiteboard.js';
const section = JSON.parse(await readFile('alma_frontend/docs/examples/lesson-section.json', 'utf8'));
validateGeneratedSection(section);
const board = buildWhiteboard(section.whiteboard.plan);
console.log({ scenes: board.scenes.length, seconds: board.duration_seconds });
JS
```

The supplied example compiles to 41 scenes, 64.68 seconds, and one prediction pause.

Key implementation files:

- `src/Module/LessonGenerations/`: local worker, job synchronization, section validator.
- `src/Whiteboard/`: compiler, layouts, generation defaults, audio timing validation.
- `src/Module/Runtime/`: tutoring and exact-script audio request/association.
- `src/Module/Challenges/`: question contracts, AI pipeline, sandbox, rooms and SSE.
- `alma_frontend/src/components/whiteboard/`: media-driven clock, drawing, controls and captions.
- `alma_frontend/src/utils/syncedBoard.ts` and `narrationTiming.ts`: authored-board preservation and timing maps.

Implement structured lesson authoring first, compile and verify its boards, then synthesize and align their exact scripts. Implement challenge author/review responses against the separate validated question contract. Keep publication and competitive scoring in the application API.
