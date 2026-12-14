/** Run from any directory with Node 24+: validates documentation fixtures only. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { buildWhiteboard, WHITEBOARD_COMPILER_VERSION } from "../../../src/Whiteboard/buildWhiteboard.js";
import { LAYOUTS } from "../../../src/Whiteboard/layouts.js";
import { validateGeneratedSection } from "../../../src/Module/LessonGenerations/lessonQuality.js";
import { getBoardState, getChapters } from "../../src/components/whiteboard/playback.ts";
import { toWhiteboardPart } from "../../src/utils/toWhiteboardPart.ts";

const readJSON = async (filename) => JSON.parse(await readFile(new URL(filename, import.meta.url), "utf8"));
const registry = await readFile(new URL("../../src/components/whiteboard/scenes/index.ts", import.meta.url), "utf8");
const supported = new Set([
  ...Array.from(registry.matchAll(/^  ([a-z_]+): (?:define|\{)/gm), (match) => match[1]),
  "clear", "camera", "draw_caption", "sandbox_question",
]);

function checkBoard(filename, source) {
  assert.ok(Number.isFinite(source.duration_seconds) && source.duration_seconds > 0, `${filename}: duration`);
  assert.ok(source.scenes.length > 0, `${filename}: scenes`);
  assert.equal(new Set(source.scenes.map((scene) => scene.id)).size, source.scenes.length, `${filename}: unique IDs`);
  assert.equal(source.narration, source.scenes.filter((scene) => scene.action_type === "draw_caption").map((scene) => scene.payload.content).join(" "), `${filename}: exact caption script`);
  let previous = -1;
  for (const scene of source.scenes) {
    assert.ok(typeof scene.id === "string" && scene.id.length > 0, `${filename}: scene ID`);
    assert.ok(Number.isFinite(scene.time_offset) && scene.time_offset >= previous && scene.time_offset <= source.duration_seconds, `${filename}: ordered scene time`);
    assert.ok(supported.has(scene.action_type), `${filename}: unsupported action ${scene.action_type}`);
    assert.ok(scene.payload && typeof scene.payload === "object" && !Array.isArray(scene.payload), `${filename}: payload`);
    previous = scene.time_offset;
    if (Number.isFinite(scene.payload.end_time)) {
      const nextClear = source.scenes.find((candidate) => candidate.action_type === "clear" && candidate.time_offset > scene.time_offset);
      assert.ok((nextClear?.time_offset ?? source.duration_seconds) > scene.time_offset + scene.payload.end_time, `${filename}: animation finishes before clear`);
    }
  }
  const part = toWhiteboardPart({ ...source, id: filename, title: source.title ?? filename, audio_url: null });
  assert.deepEqual(part.scenes.map((scene) => scene.id), source.scenes.map((scene) => scene.id), `${filename}: normalization preserves IDs/order`);
  const pages = source.scenes.filter((scene) => scene.action_type === "clear");
  assert.ok(pages.length > 0, `${filename}: page clears`);
  assert.equal(getChapters(part.scenes).length, pages.length, `${filename}: chapter count`);
  for (let index = 0; index < pages.length; index++) {
    const time = pages[index + 1] ? pages[index + 1].time_offset - 0.001 : source.duration_seconds;
    const state = getBoardState(part.scenes, time);
    assert.equal(state.pageId, pages[index].id, `${filename}: reconstructed page`);
    assert.ok(state.visible.length > 0, `${filename}: page contains figures`);
  }
  const predictions = source.scenes.filter((scene) => scene.action_type === "sandbox_question").length;
  console.log(`${filename}: ${source.scenes.length} scenes; ${source.duration_seconds}s; ${pages.length} pages; ${predictions} ${predictions === 1 ? "prediction" : "predictions"}`);
}

const figures = await readJSON("whiteboard-figures-plan.json");
assert.deepEqual(new Set(figures.beats.map((beat) => beat.layout)), new Set(Object.keys(LAYOUTS)), "Gallery covers every supported layout");
const algorithms = await readJSON("whiteboard-algorithms-plan.json");
assert.deepEqual(new Set(algorithms.beats.filter((beat) => beat.layout === "algorithm").map((beat) => beat.algorithm)), new Set(["loop", "search", "sort", "stack", "queue"]), "Gallery covers every algorithm type");

for (const [filename, plan] of [["whiteboard-figures-plan.json", figures], ["whiteboard-algorithms-plan.json", algorithms]]) {
  const original = structuredClone(plan);
  const board = buildWhiteboard(plan);
  assert.equal(board.compiler_version, WHITEBOARD_COMPILER_VERSION);
  assert.deepEqual(plan, original, `${filename}: compilation preserves input`);
  checkBoard(filename, board);
  if (filename === "whiteboard-algorithms-plan.json") {
    const prediction = board.scenes.find((scene) => scene.action_type === "sandbox_question");
    const animation = board.scenes.find((scene) => scene.action_type === "animate_loop");
    assert.ok(prediction.time_offset < animation.time_offset, "Initial prediction precedes the loop animation");
  }
}

const section = await readJSON("lesson-section.json");
validateGeneratedSection(section);
checkBoard("lesson-section.json", buildWhiteboard(section.whiteboard.plan));
checkBoard("whiteboard-raw-scenes.json", await readJSON("whiteboard-raw-scenes.json"));
console.log("All documentation examples passed. No model or database operation was performed.");
