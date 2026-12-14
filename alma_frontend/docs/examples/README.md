# Runnable AI/whiteboard examples

These fixtures show the implemented data contracts. The layout galleries are independent demonstrations, not complete curriculum sections or newly published lessons.

| File | Input type | Shows |
| --- | --- | --- |
| [lesson-section.json](lesson-section.json) | Complete generated teaching section | Reading, objectives, plan, prediction, diagnostic checkpoint and remediation |
| [whiteboard-figures-plan.json](whiteboard-figures-plan.json) | Whiteboard plan | All 14 layouts and full state snapshots |
| [whiteboard-algorithms-plan.json](whiteboard-algorithms-plan.json) | Whiteboard plan | All five algorithm types, both search strategies and a prediction before execution |
| [whiteboard-raw-scenes.json](whiteboard-raw-scenes.json) | Ready-to-play silent whiteboard part | Icons, shapes, coordinate plot, tree/network, code comparison, language panels, science and data figures |

From the repository root, with Node 24 or newer:

```bash
node alma_frontend/docs/examples/validate-whiteboards.mjs
node --test tests/whiteboard.test.mjs tests/narration-timing.test.mjs tests/lesson-generation.test.mjs
```

The validator imports the real section validator, compiler, normalizer and playback engine. It checks layout/algorithm coverage, input preservation, supported actions, ordered scene times, unique IDs, exact caption scripts, animation completion, chapters and reconstructed figure states. It performs no model request, database write or publication. This fixture check is not a complete production schema or a substitute for a student-view preview.

For a **plan**, call backend `buildWhiteboard(plan)`. Add `id`, the plan's `title`, and `audio_url: null` to its result for a silent player part. Keep the generated `narration`, `duration_seconds` and scenes together.

For the **complete section**, validate the section, then compile `section.whiteboard.plan`. Keep its checkpoint and remediation with the section.

For **raw scenes**, pass the part directly to `WhiteboardPlayer`; do not pass it into the plan compiler. Its captions provide the script, and its timestamps already define the timeline.

To attach voice, synthesize the final compiled/raw caption script exactly and supply measured timing for the actual caption IDs. Example timings are authoring estimates until a real recording is aligned. See the [figure guide](../WHITEBOARD_FIGURES_ENGINEER_GUIDE.md), [AI handoff](../AI_ENGINEER_HANDOFF.md) and [team workflow](../TEAM_WORKFLOW.md).

