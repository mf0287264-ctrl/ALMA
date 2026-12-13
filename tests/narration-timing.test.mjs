import test from "node:test";
import assert from "node:assert/strict";
import { toWhiteboardPart } from "../alma_frontend/src/utils/toWhiteboardPart.ts";
import { normalizeAudioTiming, audioToBoardTime, boardToAudioTime, captionWordStarts } from "../alma_frontend/src/utils/narrationTiming.ts";
import { buildSyncedBoard } from "../alma_frontend/src/utils/syncedBoard.ts";
import { getBoardState } from "../alma_frontend/src/components/whiteboard/playback.ts";
import { normalizeNarrationTiming } from "../src/Whiteboard/audioTiming.js";
import { readFileSync } from "node:fs";
import { validateGeneratedSection } from "../src/Module/LessonGenerations/lessonQuality.js";
import { buildWhiteboard } from "../src/Whiteboard/buildWhiteboard.js";

const scene = (id, time_offset, action_type, payload = {}) => ({ id, time_offset, action_type, payload });
const timing = { version: 1, duration_seconds: 8, cues: [
  { scene_id: "a", text: "Set x.", start_seconds: 0, end_seconds: 2, words: [{ text: "Set", start_seconds: 0, end_seconds: 0.8 }, { text: "x.", start_seconds: 1, end_seconds: 1.8 }] },
  { scene_id: "b", text: "Add two.", start_seconds: 3, end_seconds: 5 },
  { scene_id: "c", text: "Read it.", start_seconds: 6, end_seconds: 8 },
] };
const source = { id: "timed-board", title: "Trace a variable", narration: "Set x. Add two. Read it.", duration_seconds: 20, audio_url: "/api/v1/audio/example.wav", audio_timing: timing, scenes: [
  scene("page", 0, "clear", { title: "Trace a variable" }),
  scene("code", 0.1, "draw_code_block", { code: "x = 4\nx = x + 2\nprint(x)", position: [40, 90] }),
  scene("a", 0.5, "draw_caption", { content: "Set x.", estimatedDurationSeconds: 7.5 }),
  scene("b", 8, "draw_caption", { content: "Add two.", estimatedDurationSeconds: 6 }),
  scene("predict", 11, "sandbox_question", { instructions: "Predict the value.", testCases: [{ expectedOutput: "6" }] }),
  scene("c", 14, "draw_caption", { content: "Read it.", estimatedDurationSeconds: 6 }),
] };
const lesson = { _id: "lesson", version_no: 1, topic: "Variables", programming_language: "Python", sections: [] };
const section = { order: 1, title: "Trace a variable", purpose: "Follow a variable through assignment.", covers_objectives: ["Trace assigned values"], blocks: [] };
const segment = { order_in_lesson: 1, title: section.title, topic_title: section.title, narration_text: source.narration, est_seconds: 8 };

test("audio attachment preserves authored scenes, predictions, timing, and stored input", () => {
  const before = structuredClone(source);
  const board = buildSyncedBoard(source, lesson, section, 0, "/recording.wav", source.narration, segment, 0, 1, timing);
  assert.deepEqual(board.scenes, source.scenes);
  assert.deepEqual(source, before);
  assert.equal(board.duration_seconds, 20);
  assert.equal(board.audio_url, "/recording.wav");
  assert.deepEqual(board.learning_goals, section.covers_objectives);
  assert.ok(board.scenes.some((item) => item.id === "predict"));
});

test("mismatched narration preserves the authored lesson and withholds the incompatible recording", () => {
  const board = buildSyncedBoard(source, lesson, section, 0, "/different.wav", "This is a different lesson.", segment, 0, 1);
  assert.equal(board.audio_url, null);
  assert.equal(board.audio_sync_status, "mismatch");
  assert.deepEqual(board.scenes, source.scenes);
});

test("caption anchors map both directions and adapt to measured recording duration", () => {
  const part = toWhiteboardPart(source);
  assert.equal(audioToBoardTime(3, part), 8);
  assert.equal(audioToBoardTime(6, part), 14);
  assert.equal(boardToAudioTime(8, part), 3);
  assert.equal(audioToBoardTime(3.75, part, 10), 8);
  assert.equal(boardToAudioTime(8, part, 10), 3.75);
  assert.equal(audioToBoardTime(10, part, 10), 20);
  let previous = -1;
  for (let time = 0; time <= 10; time += 0.05) { const next = audioToBoardTime(time, part, 10); assert.ok(next >= previous); previous = next; }
});

test("legacy recordings use measured duration and exact seeks without changing the storyboard", () => {
  const part = toWhiteboardPart({ ...source, audio_timing: null });
  assert.equal(audioToBoardTime(3, part, 6), 10);
  assert.equal(boardToAudioTime(10, part, 6), 3);
  assert.deepEqual(part.scenes, source.scenes);
});

test("word highlights follow verified word cues and ignore mismatched tokenization", () => {
  const part = toWhiteboardPart(source);
  const starts = captionWordStarts(part, "a");
  assert.equal(starts.length, 2);
  assert.equal(starts[0], 0.5);
  assert.equal(starts[1], audioToBoardTime(1, part));
  const bad = structuredClone(source); bad.audio_timing.cues[0].words[0].text = "Wrong";
  assert.equal(captionWordStarts(toWhiteboardPart(bad), "a"), null);
});

test("malformed, overlapping, unbounded, and nonfinite provider timing cannot break a lesson", () => {
  const overlap = structuredClone(timing); overlap.cues[1].start_seconds = 1;
  for (const invalid of [null, {}, { ...timing, duration_seconds: Infinity }, { ...timing, duration_seconds: -1 }, { ...timing, cues: "bad" }, overlap]) {
    assert.equal(normalizeAudioTiming(invalid), null);
    assert.equal(normalizeNarrationTiming(invalid), null);
    assert.deepEqual(toWhiteboardPart({ ...source, audio_timing: invalid }).scenes, source.scenes);
  }
  assert.deepEqual(normalizeAudioTiming(timing), normalizeNarrationTiming(timing));
});

test("a section split into speech segments preserves initial ink, animation progress, and its own prediction", () => {
  const board = buildSyncedBoard(source, lesson, section, 0, "/part-two.wav", "Add two.", { ...segment, narration_text: "Add two." }, 1, 3);
  assert.equal(board.narration, "Add two.");
  assert.equal(board.duration_seconds, 6);
  assert.equal(board.scenes.find((item) => item.id === "b").time_offset, 0);
  assert.equal(board.scenes.find((item) => item.id === "predict").time_offset, 3);
  const initialCode = board.scenes.find((item) => item.id === "code");
  assert.equal(initialCode.payload.initial_snapshot, true);
  assert.equal(initialCode.payload.elapsed_offset, 7.9);
  assert.equal(getBoardState(board.scenes, 0).caption.text, "Add two.");
  assert.deepEqual(source.scenes.find((item) => item.id === "code").payload, { code: "x = 4\nx = x + 2\nprint(x)", position: [40, 90] });
});

test("introduction speech gets its own board while the teaching section remains intact", () => {
  const before = structuredClone(source);
  const intro = buildSyncedBoard(source, lesson, section, 0, "/intro.wav", "Welcome to variables. We will trace values together.", { ...segment, title: "Introduction", topic_title: "Introduction" }, 0, 2);
  assert.match(intro.narration, /Welcome/);
  assert.ok(intro.scenes.some((item) => item.action_type === "draw_caption"));
  assert.deepEqual(source, before);
});

test("the engineer handoff's complete example passes the real teaching validator and compiler", () => {
  const example = JSON.parse(readFileSync(new URL("../alma_frontend/docs/examples/lesson-section.json", import.meta.url), "utf8"));
  validateGeneratedSection(example);
  const board = buildWhiteboard(example.whiteboard.plan);
  const prediction = board.scenes.find((item) => item.action_type === "sandbox_question");
  assert.ok(prediction);
  assert.ok(!getBoardState(board.scenes, prediction.time_offset).visible.some((item) => item.action_type === "draw_text" && item.payload.content === "6"));
  assert.ok(board.scenes.some((item) => item.action_type === "draw_text" && item.payload.content === "6"));
  assert.equal(example.diagnostic_check.correct_answer, "10");
});
