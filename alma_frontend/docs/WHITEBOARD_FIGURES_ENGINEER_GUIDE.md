# Whiteboard figures: AI engineer guide

ALMA's AI writes structured teaching JSON. The Express backend compiles that JSON into a timeline. The browser draws the timeline with React and SVG, using the application's colors and typography. Voice is generated separately from the **exact compiled narration** and aligned to that same timeline.

Use [the team workflow](TEAM_WORKFLOW.md) for a quick explanation and [the AI handoff](AI_ENGINEER_HANDOFF.md) for provider configuration, generation endpoints, lesson schemas, checkpoints, challenge generation and publication. This guide specifies the figure data and how it becomes visible teaching content.

## 1. Who generates what

```mermaid
flowchart LR
    T[Teacher topic, objectives and references] --> A[AI writes a section and whiteboard plan]
    A --> C[Backend validates and compiles]
    C --> J[Timed scenes and exact narration]
    J --> P[Browser draws SVG figures]
    J --> V[Voice service records the exact narration]
    V --> M[Core audio and measured caption cues]
    M --> P
```

| Owner | Produces or controls |
| --- | --- |
| Teacher | Curriculum, objectives, examples, scope, review and approval |
| AI author | Explanation, layout choice, actual figure values, code, steps, prediction questions and recap |
| Backend compiler | Coordinates for layouts, drawing actions, scene IDs, captions, estimated timing and derived algorithm operations |
| AI reviewer | Correctness of explanations, inputs, code, outputs, questions and teaching sequence |
| Voice service | Recording of the compiled script, measured caption/word alignment and separate personalized bookends |
| Browser player | Responsive SVG, visual state at the current lesson time, controls, caption highlighting and prediction pauses |
| Application API | Access, lesson versions, approval, checkpoint grading and completion |

A figure is a collection of SVG shapes, text, connectors or icons. The current pipeline has no image-generation call, image prompt, generated PNG or video requirement. Icons use Lucide. Science and algorithm drawings use built-in renderers. A new unsupported illustration needs a renderer or another explicit asset integration before AI can request it.

## 2. Data the AI needs before authoring

The lesson request fields and their API limits are in [handoff section 3](AI_ENGINEER_HANDOFF.md#3-lesson-generation-request). Give the author these teaching inputs, then require the concrete semantic data for every selected figure.

| Input | Why it is needed | Example |
| --- | --- | --- |
| Topic, subject and grade | Controls vocabulary and difficulty | Variables; Computer Science; Grade 8 |
| Programming language and explanation language | Controls source examples and narration | Python; English explanation |
| Learning objectives | Defines what the figure must teach | Trace successive assignments |
| Prerequisites | Prevents unexplained concepts | Integer arithmetic and `print` |
| Scope, exclusions and desired depth | Keeps the lesson focused | Integers only; exclude classes |
| Target duration | Guides section count and explanation length | 15 minutes for the lesson |
| Teacher references | Grounds definitions and worked examples | Curriculum excerpt or reference notes |
| Verified code and expected output | Prevents invented execution results | `x = 4; x = x + 2` gives `6` |
| Figure inputs | Determines what is actually drawn | Array values, target, nodes, edges, chart values |
| Teaching sequence | Determines when each change is revealed | Explain → predict → reveal → recap |

These are content inputs, not provider secrets. Store model credentials on the backend. Direct Gemini model defaults, sampling, timeouts and external AI service requirements are documented in [handoff section 2](AI_ENGINEER_HANDOFF.md#2-configuration-and-material-the-ai-needs).

For a diagram, supply named nodes and their relationships. For a graph, supply numeric values and labels. For a code trace, supply verified intermediate values. The renderer does not infer these facts from the lesson title.

## 3. Author a plan; let the compiler build its scenes

The preferred AI output is `section.whiteboard.plan`:

```json
{
  "title": "Read, evaluate, store",
  "beats": [
    {
      "layout": "boxes",
      "title": "Follow x",
      "say": "An assignment reads the old value before storing the new one.",
      "steps": [
        {"say":"First, store four in x.","line":"x = 4","set":["x","4"]},
        {"say":"Predict the next stored value before we reveal it.","ask":{"question":"After x = 4 and x = x + 2, what number does x contain?","answer":"6"}},
        {"say":"Four plus two gives six, which replaces the previous value.","line":"x = x + 2","set":["x","6"]}
      ]
    }
  ]
}
```

This is an abbreviated figure example. A complete generated section still needs reading blocks, objectives, at least three beats, a diagnostic checkpoint and remediation. Use [lesson-section.json](examples/lesson-section.json) for that complete contract.

Common plan fields:

| Field | Contract |
| --- | --- |
| `title` | Short overall board title |
| `beats` | Nonempty ordered array of board pages |
| `beats[].layout` | One of the 14 names in section 4 |
| `beats[].title` | Short page heading; also used for chapters |
| `beats[].say` | Optional nonempty opening narration |
| `beats[].steps` | Ordered spoken teaching steps; supply at least one |
| `steps[].say` | Nonempty narration explaining the observable change |
| `steps[].ask` | Optional instructional pause; fields below |

`ask` supports `question`, `answer`, `title`, `hint`, `explanation` and `code`. Use a string answer or an array of output lines. Omit a reference answer when it is unknown. The built-in prediction UI supports text/output answers; it does not execute code or use the competitive coding sandbox.

Keep a result out of the figure until the prediction has been answered. For `trace`, an `ask` step should usually use `rows: 0`. For `array`, `diagram` and `chart`, keep the prediction step's snapshot at the pre-answer state. An algorithm beat has special step ordering described in section 5.

## 4. All 14 layout contracts

Every layout also accepts the common fields above. `?` below means optional. Coordinates are controlled by the layout; diagram nodes can additionally have explicit positions for a deliberate graph arrangement.

| Layout | Data on the beat | Data on each step | What appears |
| --- | --- | --- | --- |
| `statement` | `title`, `sub?`, `icon?` | `text`, `color?` | Large idea, optional icon/subtitle, then chips |
| `flow` | `title`, `loop?` as a return-arrow label | `title`, `detail?`, `icon?`, `color?`, `note?` | Process boxes, automatic arrows and value transfers |
| `code` | `code` as an array of source lines, `language?` (default `python`) | `lines?` as 1-based line numbers, `note?`, `color?`, `output?` as all output lines so far | Program, highlighted execution lines, notes and output panel |
| `trace` | `columns`, `rows` as arrays of cells, `code?` as source lines | `rows?` as the number of new rows (default 1), `note?` | Table revealing verified states row by row |
| `boxes` | Program and variable names are derived from steps | `line?`, `set?` as `[name, value]`, `output?` as all output lines so far, `note?` | Growing program, variable boxes, crossed-out old values and transfers |
| `compare` | `left: {title, color?}`, `right: {title, color?}` | `side: "left"` or `"right"`, `text?`, `mono?`, `code?` as source lines | Two columns of explanations or code panels |
| `numberline` | `ticks` | `mark?`, `hollow?` as arrays of tick indices, `label?`, `labelAt?`, `color?` | Tick circles, included/excluded markers and an explanation arrow |
| `cards` | `title` | `title`, `example`, `detail?`, `color?` | One illustrated card per spoken step |
| `recap` | `title?` (default `Remember`) | `text`, `mono?` | Sequential checked summary rows |
| `array` | `values`, `structure?` (`array`, `stack`, `queue`), `label?` | `values?`, `active_index?`, `note?` | A replacing collection snapshot with highlighted index |
| `diagram` | `nodes`, `edges` | `nodes?`, `edges?`, `note?` | A replacing flowchart snapshot |
| `chart` | `values`, `labels?`, `graph_type?` (`bar`, `line`) | `values?`, `labels?`, `note?` | A replacing single-series graph |
| `physics` | `shape_type?` (default `wave`) | `shape_type?`, `label?`, `note?` | Replacing wave, pendulum, spring or triangle |
| `algorithm` | `algorithm`, `values`, algorithm fields in section 5 | Derived operational captions, then retained authored checks | One live algorithm drawing following caption boundaries |

Run [whiteboard-figures-plan.json](examples/whiteboard-figures-plan.json) for a concrete example of every layout.

### Index, value and snapshot rules

- `code.steps[].lines` is **1-based**. `array.active_index`, `numberline.mark`, `numberline.hollow` and `numberline.labelAt` are **0-based**.
- A number-line marker refers to a position in `ticks`, not the numeric value printed there. With `ticks: [10, 20, 30]`, `mark: [1]` marks **20**.
- `boxes.set` values should be source-like strings such as `"10"`, `"True"` or a quoted string literal. The figure displays and classifies these values; it does not evaluate them.
- `code.output` and `boxes.output` are complete output snapshots. If output grows from one line to two, send both lines; the compiler animates the added line.
- `array`, `diagram` and `chart` step data falls back to the **initial beat data**, not the previous step's state. Repeat the full updated values/nodes/edges/labels when that state should persist.
- `diagram` emits `draw_flowchart`. A `diagram_type` field does not choose a tree/network renderer. Use explicit node positions or raw scenes for those arrangements.
- `physics` forwards shape and step label, but does not forward `period_seconds`; use a raw physics scene for a custom period.

Snapshot example:

```json
{
  "layout":"array",
  "title":"Update the middle item",
  "values":[2,4,6],
  "steps":[
    {"say":"Replace index one with five.","values":[2,5,6],"active_index":1},
    {"say":"The updated array keeps five at index one.","values":[2,5,6],"active_index":1}
  ]
}
```

### Readability recommendations

Use 2–4 flow steps/cards, no more than five recap rows, short headings and short figure labels. Prefer small tables and 4–8 collection items. Put longer reasoning in `say`. Limit notes: several layouts have only three note positions and reuse the last one. Keep diagram nodes above the note at y=390, and allow extra space around decision diamonds.

These are authoring recommendations, not universal enforced limits. A plan that compiles still needs visual and instructional review; excessive text or too many steps can overflow a layout.

## 5. Algorithms: real data drives the explanation

Use `layout: "algorithm"` with one of these names:

| Algorithm | Required data | Options and enforced limits |
| --- | --- | --- |
| `loop` | `values` | 1–8 values; `variable?` defaults to `i`; `prefix?` defaults to `Hello`; `output_mode?`; `code?` |
| `search` | Numeric `values`, numeric `target` | 1–10 finite numbers; `strategy: "linear"` by default or `"binary"`; binary requires ascending sorted values |
| `sort` | Numeric `values` | 1–7 finite numbers; currently bubble sort with adjacent comparisons/swaps |
| `stack` | `values`, `operations` | 0–6 initial values; at most 12 `push`/`pop` operations; collection never exceeds six values |
| `queue` | `values`, `operations` | 0–6 initial values; at most 12 `enqueue`/`dequeue` operations; collection never exceeds six values |

Insert operations require a meaningful `value`, for example `{"type":"push","value":7}`. Removal is `{"type":"pop"}` or `{"type":"dequeue"}`. Require the insertion value in the AI schema even though the compiler's operation-name check is not a complete value validator. An empty removal is explained as removing nothing.

For loops, `output_mode: "value"` prints the value; `"constant"` prints `prefix`; other/omitted modes print prefix plus value. Supply `prefix` explicitly for constant output so compiled narration and the visible output agree. Supply `code` as a **string with line breaks**, matching this configuration. In particular, supply explicit code for value-only or constant output, since the renderer's default code template prints prefix plus value.

The compiler does not run `code` to produce animation results. It calculates states from `values`, `target`, `strategy` and `operations`. The AI reviewer must check that the displayed program and the configured states agree.

### Authored algorithm steps have a special order

`buildWhiteboard` replaces the algorithm's authored operational steps with stages calculated by `algorithmStages`. It then appends authored steps containing `ask`, `text` or `note`. Plain custom `say` steps are discarded. The algorithm layout itself does not render `text`/`note` as separate callouts; the retained narration and `ask` still participate in the timeline.

Put a prediction in a **preceding non-algorithm beat** when students must answer before seeing the operation/result. An `ask` inside the algorithm beat is a check **after** the calculated operations.

Current generated algorithm captions are English strings in `algorithmStages.js`. Changing lesson-language metadata alone does not translate them. Localize that stage generator as part of implementing another narration language, then synthesize the resulting exact script.

### Timing

`step_seconds` must be positive and finite when supplied. Compiled scenes receive `step_times` and `end_time`, relative to the animation scene. Those calculated boundaries control the animation's operations; `step_seconds` is not a separate voice speed or a promise that each compiled operation lasts exactly that many seconds.

Raw animations without calculated boundaries use fallback steps: loop 2 seconds, search 2.5, sort 1.8, stack/queue 2.8. The compiler reserves time for transfers and algorithm completion before clearing the board. Pause, speed and seek use the lesson clock, so intermediate states are reproducible.

[whiteboard-algorithms-plan.json](examples/whiteboard-algorithms-plan.json) demonstrates all five algorithm types, both search strategies, and a prediction before an algorithm beat.

## 6. What the compiler generates

The output of `buildWhiteboard(plan)` is:

```json
{
  "compiler_version":3,
  "narration":"The ordered compiled spoken sentences.",
  "duration_seconds":12.4,
  "scenes":[
    {"id":"s1","time_offset":0.2,"action_type":"clear","payload":{"title":"Page title"}},
    {"id":"s2","time_offset":0.4,"action_type":"draw_caption","payload":{"content":"The spoken sentence.","index":0,"total":1,"estimatedDurationSeconds":3.4}}
  ]
}
```

This abbreviated output illustrates the shape, not a complete rendered page.

The compiler uses `max(2.4, words / 2.6 + 0.7)` seconds per spoken step. It starts its clock at 0.4 seconds and clears the first page at 0.2. Opening marks begin 0.1 seconds after their caption; step marks begin 0.15 seconds after theirs. Marks are staggered by `min(0.4, 1.6 / markCount)` seconds. Movement can extend the estimated sentence/page duration.

Each beat begins with `clear`. Captions are `draw_caption`. Predictions become `sandbox_question` near the end of their spoken step. Scene IDs are assigned as `s1`, `s2`, etc., then scenes are sorted by time; the numeric suffix need not increase after sorting. Preserve scene IDs and stable ordering, especially at equal timestamps.

This timing is an authoring estimate. It becomes aligned playback after the final voice recording supplies measured cues. Do not generate unrelated timestamps or recompile a recorded version independently after synthesis.

## 7. Raw scene contracts for advanced figures

Most lesson authors should use layouts. Raw scenes are available for figures/layouts needing direct geometry, such as coordinate plots, tree arrangements, code comparisons or a custom science period.

```json
{
  "id":"array-state-1",
  "time_offset":2.5,
  "action_type":"draw_array",
  "payload":{"values":[2,4,6],"position":[80,190],"width":640,"label":"Scores","active_index":1,"replace":true}
}
```

Use [whiteboard-raw-scenes.json](examples/whiteboard-raw-scenes.json) as a complete silent gallery part. It includes captions and page clears. It is a scene timeline, not a plan to pass into `buildWhiteboard`.

### Geometry and styles

The SVG view box is **800 × 500** board units. The top-left is `[0,0]`; x increases right and y increases down. Device size changes the SVG scale, not these coordinates. Require finite numeric coordinates and positive sizes, and keep text, stroke, labels and note panels inside the board.

| Primitive action | Payload fields |
| --- | --- |
| `draw_text`, `write_text` | `content`, `position`, `style?` with `fontSize`, `fontWeight`, `fontStyle`, `color`, `textAnchor`, `maxWidth`, `maxLines` |
| `draw_rect` | `x`, `y`, `width`, `height`, `label?`, `style?` with `fill`, `stroke`, `strokeWidth`, `rx`, `flat`, label font options |
| `draw_circle` | `center`, `radius`, `label?`, `style?` with `fill`, `stroke`, `strokeWidth` |
| `draw_line`, `underline`, `draw_arrow` | `from`, `to`, `label?` for arrows, `style?` with `color`, `strokeWidth`, `dashed` |
| `draw_path` | SVG path string `d`, `style?` with `fill`, `stroke`, `strokeWidth`, `dashed` |
| `draw_badge` | `content`, `position`, `style?` with `bg`, `color`, `fontSize` |
| `draw_callout` | `content`, `position`, `width?`, `style?` with `bg`, `stroke`, `color` |
| `draw_highlight`, `highlight` | `position`, `width`, `height`, `color?`, `opacity?`, `rx?`, `label?` |
| `show_equation` | `latex`, `position`, text `style?`; the `latex` value is displayed as **plain text** |

Text `position` is the first-line baseline; `textAnchor` affects alignment. Rectangle position uses `x/y`, not `position`. Equation position is its center. Highlight defaults are width 200, height 60, corner radius 10, opacity 0.28 (clamped to 0–0.55). Badge content is shortened after 42 characters; keep it brief.

Layout color names are `mango`, `teal`, `blue`, `pink`. Raw styles use CSS colors, for example teal `#118a80`, mango `#ffa11f`, blue `#2b88d8`, pink `#f25c78` and ink `#10292e`. Fonts inherit the app; code uses the shared monospace stack.

### Data figures

| Action | Payload fields | Actual behavior |
| --- | --- | --- |
| `draw_table` | `headers`, `rows`, `position?`, `cell_width?`, `cell_height?` | Fits cells to the available board; short text is still necessary |
| `draw_graph` | `graph_type?`, `title?`, `position?`, `size?`, `data: {values, labels?}` | One bar/line series; numeric positive/negative/zero values; y domain includes zero |
| `draw_coordinate_system` | `origin?`, `size?`, `x_label?`, `y_label?`, `plot_points?` | Fixed mathematical axes −5 to 5; points connected in supplied order |
| `draw_array`, `draw_stack`, `draw_queue` | `values`, `position?`, `width?`, `label?`, `active_index?` | Indexed cells; stack is vertical; queue labels its front/back |

`draw_graph` treats x positions as equally spaced categories. It does not accept numeric x-coordinate scaling, multiple series or a pie-chart contract. Supply finite numeric values, and use one label per value.

For coordinates, with origin `[ox,oy]` and size `[w,h]`, `boardX = ox + (x / 5) × (w / 2)` and `boardY = oy − (y / 5) × (h / 2)`. Supply points in the supported −5..5 range. The renderer does not parse an equation or calculate its points; AI/service must provide them.

Static collection renderers show at most the first 16 values. Algorithm layouts have the stricter limits in section 5. Prefer smaller sets for readable labels.

### Diagrams

`draw_flowchart`, `draw_tree` and `draw_network` share one generic diagram renderer:

```json
{
  "position":[70,160],
  "nodes":[
    {"id":"start","label":"Start","kind":"terminal","position":[90,130]},
    {"id":"test","label":"x > 0?","kind":"decision","position":[300,130]},
    {"id":"positive","label":"Print positive","position":[520,130]}
  ],
  "edges":[{"from":"start","to":"test"},{"from":"test","to":"positive","label":"yes"}]
}
```

Node positions are absolute top-left board coordinates. Normal nodes are 130 × 60; decisions extend beyond that box as diamonds. `kind: "terminal"` produces a pill, `"decision"` a diamond, and other kinds a rounded rectangle.

Without explicit node positions, the renderer uses a grid of up to four columns; raw `columns` can choose 1–4. It displays the first 20 nodes. It does not automatically calculate a tree hierarchy or force-directed network. For those structures, supply explicit positions and review edge/label crossings.

Require unique node IDs and edges whose `from/to` match existing nodes. Missing endpoints are ignored by rendering, so they must be caught before publication.

### Science figures

`draw_physics_shape` accepts `shape_type`, `position`, `size`, `label?` and raw `period_seconds?` (default 3; minimum 0.5).

| Shape | What the drawing demonstrates |
| --- | --- |
| `wave` | Traveling wave and an oscillating marked point |
| `spring` | Changing compression/extension with a mass |
| `pendulum` | Swing about a pivot, ±18° angle indicator |
| `triangle` | Static triangle outline |

These are conceptual drawings. The current renderer does not take mass, gravity, force, measured amplitude or wavelength as a quantitative simulation. `annotations` appears in the type reference but is not consumed by this renderer. Put the explanation in captions, labels or a callout.

### Object/icon figures

`draw_object` accepts `object_type`, `position?`, `size?`, `label?`, `annotations?` (first three), and raw CSS `accent?`. The current 44 supported keys are:

```text
person users database server cloud folder shield lock key check cross brain
money building globe envelope chip flag star warning gauge rocket handshake
chart_up pencil_edit cog_icon clock search cell network blockchain cycle gear
document checklist triangle leaf flask lightbulb target book dialogue layers compass
```

These map to Lucide icons. Unknown names show a generic Shapes icon. `cell` uses a microscope icon, not a detailed biological cell illustration. Reserve horizontal space for annotations beside the icon panel.

### Code figures

| Action | Payload fields | Notes |
| --- | --- | --- |
| `draw_code_block` | `code` string, `language?`, `position?`, `width?`, `height?`, `title?`, `highlight_lines?`, `active_line?`, `visible_lines?`, `command?`, `output?`, `execution_status?` | Line numbers are 1-based; use `append` and `reveal_from` for growing snapshots |
| `draw_code_diff` | `old_code` string, `new_code` string, `position?` | Before/After panels; no automatic semantic diff or code repair |
| `draw_language_showcase` | `snippets: [{name, code}]`, `position?` | Up to three panels |

The code tokenizer is Python-oriented even if a different language label is supplied. These panels display source; they do not run it. `execution_status` is a supported payload field, but the current code panel does not render a separate execution-status indicator. Terminal content from `command`/`output` is limited to six visible lines.

Automatic whiteboard recognition from reading blocks only handles a bounded, exact two-line Python `for ... in range(...)` plus `print(...)` pattern, including negative steps and at most eight iterations. Other supplied programs need verified authored output/trace data; the compiler does not execute arbitrary source.

### Raw animations

`animate_loop`, `animate_search`, `animate_sort`, `animate_stack`, `animate_queue` use the corresponding algorithm fields above. Prefer compiled algorithm beats so narration and `step_times` agree. `animate_transfer` uses `from`, `to`, `label?` and `duration_seconds?` to show data/execution moving between points.

## 8. Browser state and synchronization

The registry selects a renderer by `action_type`. Entrance styles are write, pop, rise or none. Algorithm/science state derives from elapsed lesson time. The player scales the shared SVG view box to the available screen and avoids repeatedly redrawing settled figures.

Control scenes do not draw ink:

| Action | Effect |
| --- | --- |
| `clear` | Resets current ink, caption and camera; `payload.title` becomes a chapter |
| `draw_caption` | Sets the current spoken step; `content`, `index`, `total`, `estimatedDurationSeconds` |
| `camera` | `mode: "enter"`, `"focus"` or `"reset"`; optional `position`, `zoom`; final zoom bounded to 0.5–2.5 |
| `sandbox_question` | Pauses at the exact timestamp for the instructional prediction UI |

`getBoardState` replays scenes up to the requested time. A backward seek reconstructs the earlier page/state. At identical timestamps, array order matters: put `clear` before content for the new page.

Code panels automatically replace an earlier `draw_code_block` at the same position. Other updates use `replace: true` with the same action and position, or `target_id` to replace a specific previous scene. A missing replacement flag can leave multiple snapshots overlaid. Multi-segment board slicing preserves the prior snapshot and elapsed offset for in-progress animations.

Unknown actions produce no figure. A per-scene error boundary isolates renderer failures. Neither behavior substitutes for schema validation and visual review.

### Exact voice-to-board workflow

1. Compile the final reviewed plan and preserve its scenes, IDs and timeline.
2. Copy its `narration` exactly into the matching speech segment.
3. Request voice with that script, its SHA-256 hash and actual `draw_caption` IDs/text/times.
4. Synthesize the core recording without paraphrasing. Generate personalized prefix/suffix as separate tracks.
5. Return `audio_timing` measured from the final core recording, keyed to caption scene IDs. Word cues are optional.
6. Attach audio only to the same lesson version, segment and script. A later edit requires regeneration for the changed script.
7. During playback, map audio seconds to board seconds using caption start/end anchors and interpolation. Seek uses the inverse map.

When the measured recording duration differs from the declared timing duration, the player scales audio anchors to the measured duration. Without cues, it scales the authored timeline to the measured core duration. This is estimated alignment, not provider word alignment.

Prefix holds the board at its start; suffix holds it at the end. Pause/buffering holds both. Playback speed changes both. Prediction pauses retain the current scene state. A mismatched script withholds incompatible voice and keeps the authored board. Failed voice allows written playback; there is no browser speech-synthesis fallback.

The timing contract requires a positive finite core duration ≤7,200 seconds, 1–500 ordered caption cues within the recording, and positive finite cue intervals. Optional word cues must be ordered within their caption; invalid words are dropped while valid caption timing is kept. Match word text/tokenization to the caption for verified highlighting. Return all timings in **core recording seconds before player speed changes**, excluding prefix/suffix.

See [handoff section 7](AI_ENGINEER_HANDOFF.md#7-narration-timing-and-media) for the audio request/response example, endpoints and byte-range requirements.

## 9. Validation and release workflow

Compilation validates beat/step narration, layout names and important algorithm limits. It does **not** enforce a complete schema for every layout field or prove teaching correctness. The AI service should validate these before returning content:

- Required fields, supported layout/action names, correct types and finite numbers.
- Valid indices, collection/algorithm bounds, sorted binary-search input and insertion values.
- Complete snapshots, unique node IDs, valid edge references and paired chart values/labels.
- Agreement between source code, expected output, intermediate states and algorithm configuration.
- Prediction before reveal, exact answers, misconception feedback and concrete remediation.
- Short readable labels, visible geometry, useful motion and a complete recap.
- Exact compiled narration and recording alignment for the approved version.

Use author → validation/compilation → one repair attempt on invalid content → independent content review → saved draft → teacher preview/approval. Keep failed content out of published lessons. Voice can be prepared on demand after approval.

Preserve stored lesson IDs, version numbers, reading blocks, checkpoints, remediation, scenes and audio association. Existing recorded versions must retain their original timeline. An editable older board without recorded audio can be compiled with the current compiler; reading such a board does not write a migration to the database.

Run the included examples from the repository root with Node 24 or newer:

```bash
node alma_frontend/docs/examples/validate-whiteboards.mjs
node --test tests/whiteboard.test.mjs tests/narration-timing.test.mjs tests/lesson-generation.test.mjs
```

The example validator compiles the plans, validates the complete teaching section, checks scene support and ordering, and reconstructs page states using the real playback code. It makes no model request or database write. Production visual/audio review should also cover small screens, reduced motion, pause, seek, speed, prediction timing and voice regeneration after an edit.

## 10. Adding a new figure type

1. Define the semantic input schema and a small verified teaching example. Decide what changes with time and what remains static.
2. Add the payload reference in [Whiteboard.type.ts](../src/types/Whiteboard.type.ts).
3. Implement a renderer in [scenes](../src/components/whiteboard/scenes/), using shared helpers/theme. Derive live state from `elapsed`; honor reduced motion without hiding meaning.
4. Register its action in [scenes/index.ts](../src/components/whiteboard/scenes/index.ts). Give live renderers `live: true` and choose an entrance style.
5. Add a layout/mark if it should be authored without coordinates. Update backend validation, duration calculation and derived stages for any algorithm.
6. Update `whiteboard_generation` policy, the actual author/repair/review prompts and the external service schema. Compiler support alone does not make an AI prompt request the figure.
7. Verify correctness, snapshots, clear/seek behavior, independent boards, exact voice alignment and a readable student preview. Then document a runnable example.

Implementation references:

| Responsibility | Source |
| --- | --- |
| Plan compilation and timing | [buildWhiteboard.js](../../src/Whiteboard/buildWhiteboard.js) |
| All layout fields and geometry | [layouts.js](../../src/Whiteboard/layouts.js) |
| Drawing marks/prediction payloads | [marks.js](../../src/Whiteboard/marks.js) |
| Derived operational narration | [algorithmStages.js](../../src/Whiteboard/algorithmStages.js) |
| Animation duration reservation | [animationTiming.js](../../src/Whiteboard/animationTiming.js) |
| Generation policy | [generationDefaults.js](../../src/Whiteboard/generationDefaults.js) |
| Author/repair/review prompts | [generationWorker.js](../../src/Module/LessonGenerations/generationWorker.js) |
| Existing-content preservation | [prepareLessonWhiteboards.js](../../src/Whiteboard/prepareLessonWhiteboards.js) |
| SVG rendering | [Whiteboard.tsx](../src/components/whiteboard/Whiteboard.tsx) and [scene registry](../src/components/whiteboard/scenes/index.ts) |
| Playback reconstruction | [playback.ts](../src/components/whiteboard/playback.ts) |
| Audio timing maps | [narrationTiming.ts](../src/utils/narrationTiming.ts) |
| Authored board/audio association | [syncedBoard.ts](../src/utils/syncedBoard.ts) and [Runtime.service.js](../../src/Module/Runtime/Runtime.service.js) |

