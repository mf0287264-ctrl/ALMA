# ALMA workflow for the team

ALMA has two connected experiences: students learn through teacher-approved AI lessons, and friends compete in live programming challenges. AI creates teaching/question content. The backend checks it and manages access, publication and scores. The frontend presents the lesson or live match.

## 1. A lesson from idea to student

```mermaid
flowchart TD
    T[Teacher enters topic, objectives and references] --> A[AI writes the lesson and board plan]
    A --> C[App checks content and builds the timed board]
    C --> R[AI reviews examples and answers]
    R --> D[Draft saved for teacher review]
    D --> Q{Teacher approves?}
    Q -->|Revise| D
    Q -->|Approve| P[Approved lesson becomes available]
    P --> S[Student opens the lesson]
    S --> B[Board, reading notes and captions]
    S -->|Voice requested| V[Voice service records the exact board script]
    V -->|Audio and timing| B
    B --> K[Student predicts and answers checkpoints]
    K --> F[Feedback, remediation and completion]
```

1. **Teacher sets the goal.** Enter a topic, grade, programming language, objectives, prerequisites, scope and useful reference notes in `/teacher/ai-generation`.
2. **AI authors the lesson.** It returns explanations, code, whiteboard plans, questions, answers and feedback. A board plan describes the values and teaching steps to show.
3. **The app checks and builds it.** The backend validates the lesson and turns each board plan into timed drawing instructions. Invalid content gets a bounded repair attempt; an independent AI review checks correctness.
4. **Teacher previews and approves.** Generation saves a draft. Completion of an AI job does not publish a lesson. The teacher checks the actual boards, code, answers and learning sequence before approval.
5. **Student learns.** `/my-lessons/player` shows the approved version's board and notes. Voice can be prepared when requested. The player pauses for predictions and provides checkpoint explanations/remediation.
6. **The app records progress.** Real lesson completion uses the existing server grading/achievement flow. Built-in practice lessons retain local practice progress.

A failed generation shows its failure rather than a fabricated finished lesson. If voice is unavailable, the authored board and written explanation remain usable.

## 2. How a figure appears

**Teacher goal → AI chooses a figure and supplies its data → backend creates timed scenes → browser draws SVG → optional voice follows the same script.**

For example, to teach `x = x + 2`:

| Step | What the team provides or sees |
| --- | --- |
| Teacher | Objective: trace an assignment; initial value `x = 4` |
| AI | A `boxes` plan: store four, ask for a prediction, then reveal six |
| Backend | A variable box, code lines, captions, a prediction pause and a transfer to the updated value |
| Browser | The old value is crossed out and the new value appears at the correct step |
| Voice service | Records the compiler's exact explanation and returns measured caption times |
| Student | Predicts `6`, watches the explanation, then answers a different checkpoint |

The AI supplies **meaning and data**: values, relationships, source code, labels and explanation. The app supplies **drawing and timing**. The current figures are SVG/text/icons; they do not need generated image files.

Different figures need different data: arrays need values, search needs values plus a target, charts need numeric values plus labels, and diagrams need nodes plus edges. The [figure guide](WHITEBOARD_FIGURES_ENGINEER_GUIDE.md) lists every supported field and limitation.

## 3. How voice stays with the writing

Compile the final board first. Send its exact narration to the voice service with its caption IDs. The service returns a recording and measured timing for those captions. The player uses the recording's clock to decide which writing/animation state to show.

Pause, speed changes and seeking affect voice and board together. Personalized greetings and endings are separate audio tracks. If a teacher changes the script, regenerate the matching voice. Audio must stay associated with the same lesson version and script.

## 4. A live challenge from invitation to points

```mermaid
flowchart TD
    F[Choose an accepted friend, mode and difficulty] --> S{Question source}
    S -->|Trial| T[Built-in static questions]
    S -->|AI| A[AI authors questions]
    A --> V[App validates and AI reviews]
    T --> I[Friend receives invitation]
    V --> I
    I --> R[Both players accept and ready up]
    R --> C[Shared countdown and live round]
    C --> G[Server checks the answer or runs coding tests]
    G --> P[First correct result wins the round]
    P --> N[Live scores, XP and next round]
    N --> M[Match result and rematch or league result]
```

1. **Choose the match.** On `/compete`, select an accepted friend, MCQ, coding or Bug Hunt, topic, language, difficulty and round count. Adaptive difficulty uses the two players' learning experience.
2. **Prepare the questions.** Trial uses built-in examples immediately. AI generates, validates and independently reviews questions before sending the invitation. Coding reference solutions must pass the tests; Bug Hunt's starter must contain a real logic bug and its repair must pass.
3. **Start together.** Both players ready up, then receive the same server countdown, question and deadline.
4. **Compete live.** MCQ awards the first correct answer received by the server. Coding/Bug Hunt awards the first submission to finish sandbox validation successfully. The backend decides the winner atomically; the browser displays the result.
5. **Award and continue.** Each won round gives one point and 10 XP. Both screens receive live updates. A round can draw when neither player succeeds before its rules/deadline finish.
6. **Build a rivalry.** Best-of-three means winning two matches in a series. A private weekly friend league counts a completed series once, while round XP remains available. See [challenge rivalries](CHALLENGE_RIVALRIES.md) for the detailed rules.

Live updates use a streaming connection, with polling when a network cannot keep the stream open. The server stores room state and deadlines so reconnecting clients can recover. Clients receive the current question and public examples; hidden tests/reference solutions stay on the server.

## 5. Who on the team owns each part

| Role | Responsibility | Deliverable |
| --- | --- | --- |
| Teacher/content team | Curriculum, worked examples, scope and final review | Approved learning content |
| AI engineer | Structured lesson/question generation, repair/review and exact-script voice alignment | Schema-valid JSON, correct examples and matching audio/cues |
| Backend engineer | Integration, validation, compilation, versions, access, sandbox grading and atomic scoring | Stored lessons/jobs/rooms and authenticated API responses |
| Frontend engineer | Student/teacher UI, figure rendering, playback and live match state | Readable previews and synchronized user experiences |
| QA/team reviewer | Check content and real user flows | Verified lesson preview, voice controls and two-account live match |

## 6. What the AI engineer needs to deliver

- An API/OpenAPI contract for real generation jobs, lesson retrieval, questions and voice.
- Content schemas and concrete examples for sections, board plans, checkpoints, remediation and challenge questions.
- A provider/prompt configuration record: model IDs, sampling settings, token limits, timeouts, schema/prompt versions and author/repair/review prompts.
- An exact voice contract: compiled script/hash, caption IDs, measured core/word timing, voice/rate options and audio byte-range serving.
- Evaluation examples covering correct outputs, misconceptions, malformed JSON, wrong answers, broken code, invalid timing and safe failure/repair behavior.

Start with these documents:

| Need | Document |
| --- | --- |
| Full AI/API parameters and generation steps | [AI engineer handoff](AI_ENGINEER_HANDOFF.md) |
| Figure data, layouts, algorithms, rendering and synchronization | [Whiteboard figure guide](WHITEBOARD_FIGURES_ENGINEER_GUIDE.md) |
| Runnable lesson/figure examples and validation command | [Examples](examples/README.md) |
| Bug Hunt, leagues and best-of-three rules | [Challenge rivalries](CHALLENGE_RIVALRIES.md) |

