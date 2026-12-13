import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MongoClient, ObjectId } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server";
import { MemoryStore } from "express-rate-limit";
import { ChallengesService } from "../src/Module/Challenges/Challenges.service.js";
import { evaluateCode } from "../src/Module/Challenges/sandbox.js";
import { createQuestions, publicQuestion } from "../src/Module/Challenges/questionBank.js";
import { generateChallengeQuestions } from "../src/Module/Challenges/challengeGeneration.js";
import { createApp } from "../src/app.js";
import lessonsRepository from "../src/Module/Lessons/Lessons.repository.js";

process.env.JWT_SECRET = randomBytes(32).toString("hex");
process.env.JWT_REFRESH_SECRET = randomBytes(32).toString("hex");
let mongo, client;
before(async () => {
  mongo = await MongoMemoryServer.create({ binary: { downloadDir: join(tmpdir(), "alma-mongodb-binaries") } });
  client = new MongoClient(mongo.getUri());
  await client.connect();
});
after(async () => { await client?.close(); await mongo?.stop(); });

async function fixture(t, options = {}) {
  const database = client.db(`challenge_test_${randomUUID().replaceAll("-", "")}`);
  t.after(async () => database.dropDatabase());
  let time = new Date("2026-12-13T10:00:00Z");
  const ids = [new ObjectId(), new ObjectId(), new ObjectId()];
  const users = ids.map((_id, index) => ({ _id, role: "student", first_name: ["Ada", "Lin", "Sam"][index], last_name: "Student", student_code: `STU-${index}`, friends: index < 2 ? [ids[1 - index]] : [], xp: 0, is_active: true, grade_level: "Grade 8" }));
  await database.collection("students").insertMany(users);
  const service = new ChallengesService({ database, now: () => new Date(time), ...options });
  const advance = (milliseconds) => { time = new Date(time.getTime() + milliseconds); };
  return { database, service, users, advance, now: () => time };
}
const input = (friend, extra = {}) => ({ friend_id: String(friend._id), mode: "mcq", language: "javascript", topic: "variables", difficulty: "adaptive", rounds: 3, source: "trial", ...extra });
const answer = (question, option_index) => ({ question_id: question.id, request_id: randomUUID(), option_index });
const submission = (question, code, request_id = randomUUID()) => ({ question_id: question.id, request_id, code });
const result = (passed = true) => ({ passed, passed_tests: passed ? 8 : 0, total_tests: 8, execution_ms: 1, public_results: [], error: null });
async function until(check) {
  for (let i = 0; i < 200; i++) { if (await check()) return; await new Promise((resolve) => setTimeout(resolve, 10)); }
  assert.fail("Expected asynchronous operation to finish.");
}
function delayStoredResult(service, field, matches) {
  const collection = service.rooms;
  let notify, release, delayed = false;
  const stored = new Promise((resolve) => { notify = resolve; });
  const gate = new Promise((resolve) => { release = resolve; });
  Object.defineProperty(service, "rooms", { value: new Proxy(collection, {
    get(target, key) {
      if (["findOneAndUpdate", "updateOne"].includes(key)) return async (...args) => {
        const result = await target[key](...args);
        if (!delayed && matches(args[1].$set?.[field])) { delayed = true; notify(); await gate; }
        return result;
      };
      const value = Reflect.get(target, key);
      return typeof value === "function" ? value.bind(target) : value;
    },
  }) });
  return { stored, release };
}
async function start(f, extra = {}) {
  const [a, b] = f.users;
  const room = await f.service.create(a, input(b, extra));
  await f.service.respond(b, room.id, "accept");
  await Promise.all([f.service.respond(a, room.id, "ready"), f.service.respond(b, room.id, "ready")]);
  assert.equal((await f.service.get(a, room.id)).state, "countdown");
  f.advance(3100);
  const active = await f.service.get(a, room.id);
  await f.service.get(b, room.id);
  assert.equal(active.state, "active");
  return active;
}

test("only accepted friends can create and access a challenge; input cannot forge points", async (t) => {
  const f = await fixture(t), [a, b, c] = f.users;
  await assert.rejects(f.service.create(a, input(c)), { statusCode: 403 });
  await assert.rejects(f.service.create(a, input(a)), { statusCode: 400 });
  await assert.rejects(f.service.create(a, { ...input(b), points: 999 }), { statusCode: 400 });
  const room = await f.service.create(a, input(b));
  await assert.rejects(f.service.get(c, room.id), { statusCode: 404 });
  await assert.rejects(f.service.respond(a, room.id, "accept"), { statusCode: 403 });
  await assert.rejects(f.service.get({ ...a, role: "teacher" }, room.id), { statusCode: 403 });
});

test("database startup preserves existing data and unique indexes and initializes every model query index", async (t) => {
  const f = await fixture(t);
  await Promise.all(f.users.map((user, index) => f.service.students.updateOne({ _id: user._id }, { $set: { email: `startup-${index}@example.test` } })));
  const script = `
    import assert from 'node:assert/strict';
    import mongoose from 'mongoose';
    await import('./src/app.js');
    const { db, database_connect, database_disconnect } = await import('./src/DB/db.connection.js');
    await db.collection('students').createIndex({ student_code: 1 }, { unique: true });
    await database_connect();
    await database_connect();
    assert.equal(await db.collection('students').countDocuments(), 3);
    const studentIndexes = await db.collection('students').listIndexes().toArray();
    const codeIndex = studentIndexes.find(index => index.key.student_code === 1);
    assert.equal(codeIndex.unique, true);
    assert.ok(!codeIndex.sparse);
    let queryIndexes = 0;
    for (const model of Object.values(mongoose.models)) {
      const indexes = await db.collection(model.collection.name).listIndexes().toArray();
      for (const [key, options] of model.schema.indexes()) {
        assert.ok(indexes.some(index => JSON.stringify(index.key) === JSON.stringify(key) && (!options.unique || index.unique === true)));
        if (!options.unique) queryIndexes++;
      }
    }
    assert.ok(queryIndexes > 0);
    await database_disconnect();
    process.exit(0);
  `;
  await promisify(execFile)(process.execPath, ["--input-type=module", "-e", script], { cwd: new URL("../", import.meta.url), timeout: 30000, env: { ...process.env, MONGODB_URI: mongo.getUri(), DB_NAME: f.database.databaseName, NODE_ENV: "test" } });
});

test("invitation and countdown hide every question, answer key, and future round", async (t) => {
  const f = await fixture(t), [a, b] = f.users;
  const room = await f.service.create(a, input(b));
  assert.equal(room.question, null);
  await f.service.respond(b, room.id, "accept");
  await Promise.all([f.service.respond(a, room.id, "ready"), f.service.respond(b, room.id, "ready")]);
  const countdown = await f.service.get(a, room.id);
  assert.equal(countdown.state, "countdown");
  assert.equal(countdown.question, null);
  assert.ok(!JSON.stringify(countdown).includes("correct_index"));
  f.advance(3001);
  const active = await f.service.get(a, room.id);
  assert.ok(active.question);
  assert.ok(!("correct_index" in active.question));
  assert.ok(!("questions" in active));
});

test("simultaneous correct MCQs award exactly one point and ten XP", async (t) => {
  const f = await fixture(t), room = await start(f), [a, b] = f.users;
  const privateRoom = await f.service.rooms.findOne({ _id: room.id });
  const results = await Promise.allSettled([f.service.submit(a, room.id, answer(room.question, privateRoom.questions[0].correct_index)), f.service.submit(b, room.id, answer(room.question, privateRoom.questions[0].correct_index))]);
  assert.ok(results.some((item) => item.status === "fulfilled"));
  const saved = await f.service.rooms.findOne({ _id: room.id });
  assert.equal(saved.state, "intermission");
  assert.equal(Object.values(saved.scores).reduce((sum, value) => sum + value, 0), 1);
  const students = await f.service.students.find({}).toArray();
  assert.equal(students.reduce((sum, student) => sum + student.xp, 0), 10);
  await Promise.all([f.service.get(a, room.id), f.service.get(b, room.id)]);
  assert.equal((await f.service.students.findOne({ _id: new ObjectId(saved.rounds[0].winner_id) })).xp, 10);
});

test("a recorded correct MCQ keeps its point when the database response is delayed", async (t) => {
  const f = await fixture(t), room = await start(f), [a, b] = f.users;
  const question = (await f.service.rooms.findOne({ _id: room.id })).questions[0];
  const delayed = delayStoredResult(f.service, `rounds.0.answers.${a._id}`, (value) => value?.passed);
  const first = f.service.submit(a, room.id, answer(question, question.correct_index));
  await delayed.stored;
  try { await f.service.submit(b, room.id, answer(question, question.correct_index)).catch((error) => { assert.equal(error.statusCode, 409); }); }
  finally { delayed.release(); }
  await first;
  const saved = await f.service.get(a, room.id);
  assert.equal(saved.round_winner_id, String(a._id));
  assert.equal(saved.scores[String(a._id)], 1);
  assert.equal(saved.scores[String(b._id)], 0);
});

test("an incorrect MCQ is locked; both incorrect answers draw without XP", async (t) => {
  const f = await fixture(t), room = await start(f), [a, b] = f.users;
  const question = (await f.service.rooms.findOne({ _id: room.id })).questions[0];
  const wrong = (question.correct_index + 1) % 4;
  await f.service.submit(a, room.id, answer(question, wrong));
  const retry = await f.service.submit(a, room.id, answer(question, question.correct_index));
  assert.equal(retry.evaluation.passed, false);
  await f.service.submit(b, room.id, answer(question, wrong));
  const saved = await f.service.get(a, room.id);
  assert.equal(saved.round_reason, "both_incorrect");
  assert.equal(saved.round_winner_id, null);
  assert.equal(saved.scores[String(a._id)], 0);
});

test("three rounds complete, persist XP, and award a match win once across service restarts", async (t) => {
  const f = await fixture(t), [a, b] = f.users;
  let room = await start(f);
  for (let i = 0; i < 3; i++) {
    const question = (await f.service.rooms.findOne({ _id: room.id })).questions[i];
    await f.service.submit(a, room.id, answer(question, question.correct_index));
    f.advance(4001);
    room = await f.service.get(a, room.id);
    if (i < 2) { assert.equal(room.state, "countdown"); f.advance(3001); room = await f.service.get(a, room.id); await f.service.get(b, room.id); }
  }
  assert.equal(room.state, "completed");
  assert.equal(room.winner_id, String(a._id));
  assert.equal(room.xp_earned, 30);
  const restarted = new ChallengesService({ database: f.database, now: f.now });
  await restarted.get(a, room.id);
  const student = await f.service.students.findOne({ _id: a._id });
  assert.equal(student.xp, 30);
  assert.equal(student.challenge_points, 3);
  assert.equal(student.challenge_wins, 1);
  assert.equal(await f.service.locks.countDocuments({ room_id: room.id }), 0);
});

test("server deadlines reject late and forged question submissions and close timed-out rounds", async (t) => {
  const f = await fixture(t), room = await start(f), [a] = f.users;
  await assert.rejects(f.service.submit(a, room.id, { ...answer(room.question, 0), question_id: randomUUID() }), { statusCode: 409 });
  f.advance(45000);
  await assert.rejects(f.service.submit(a, room.id, answer(room.question, 0)), { statusCode: 409 });
  const expired = await f.service.get(a, room.id);
  assert.equal(expired.state, "intermission");
  assert.equal(expired.round_reason, "time_up");
  assert.equal(expired.xp_earned, 0);
});

test("persistent locks prevent parallel open matches and release after decline or expiry", async (t) => {
  const f = await fixture(t), [a, b] = f.users;
  const created = await Promise.allSettled([f.service.create(a, input(b)), f.service.create(a, input(b))]);
  assert.equal(created.filter((item) => item.status === "fulfilled").length, 1);
  const room = created.find((item) => item.status === "fulfilled").value;
  await f.service.respond(b, room.id, "decline");
  const next = await f.service.create(a, input(b));
  f.advance(180001);
  assert.equal((await f.service.get(a, next.id)).state, "expired");
  assert.ok(await f.service.create(a, input(b)));
});

test("reconnecting preserves the active question; a missing player forfeits after the grace period", async (t) => {
  const f = await fixture(t), room = await start(f), [a, b] = f.users;
  f.advance(30000);
  const reconnect = await f.service.get(b, room.id);
  assert.equal(reconnect.question.id, room.question.id);
  await f.service.get(a, room.id);
  f.advance(40000);
  await f.service.get(a, room.id);
  f.advance(21000);
  const final = await f.service.get(a, room.id);
  assert.equal(final.state, "completed");
  assert.equal(final.winner_id, String(a._id));
  assert.equal(final.reason, "opponent_disconnected");
  assert.equal(final.xp_earned, 0);
});

test("the first passing sandbox completion wins even if another submission arrived first", async (t) => {
  const releases = new Map();
  const f = await fixture(t, { runner: ({ code }) => new Promise((resolve) => releases.set(code, resolve)) });
  const room = await start(f, { mode: "coding" }), [a, b] = f.users;
  const slow = f.service.submit(a, room.id, submission(room.question, "slow"));
  const fast = f.service.submit(b, room.id, submission(room.question, "fast"));
  await until(() => releases.size === 2);
  releases.get("fast")(result());
  await fast;
  releases.get("slow")(result());
  await slow;
  const saved = await f.service.get(a, room.id);
  assert.equal(saved.round_winner_id, String(b._id));
  assert.equal(saved.scores[String(a._id)], 0);
  assert.equal(saved.scores[String(b._id)], 1);
});

test("a recorded passing sandbox result keeps its point when the database response is delayed", async (t) => {
  const f = await fixture(t, { runner: async () => result() });
  const room = await start(f, { mode: "coding" }), [a, b] = f.users;
  const delayed = delayStoredResult(f.service, `rounds.0.submissions.${a._id}.evaluation`, (value) => value?.passed);
  const first = f.service.submit(a, room.id, submission(room.question, "first"));
  await delayed.stored;
  try { await f.service.submit(b, room.id, submission(room.question, "second")).catch((error) => { assert.equal(error.statusCode, 409); }); }
  finally { delayed.release(); }
  await first;
  const saved = await f.service.get(a, room.id);
  assert.equal(saved.round_winner_id, String(a._id));
  assert.equal(saved.scores[String(a._id)], 1);
  assert.equal(saved.scores[String(b._id)], 0);
  assert.equal(saved.my_submission.evaluation.passed, true);
});

test("late sandbox results, example runs, and infrastructure errors cannot award points", async (t) => {
  let release, calls = 0;
  const f = await fixture(t, { runner: () => { calls++; return new Promise((resolve) => { release = resolve; }); } });
  const room = await start(f, { mode: "coding" }), [a, b] = f.users;
  const pending = f.service.submit(a, room.id, submission(room.question, "function solve() {}"));
  await until(() => Boolean(release));
  f.advance(180001);
  await f.service.rooms.updateOne({ _id: room.id }, { $set: { "participants.0.last_seen": f.now(), "participants.1.last_seen": f.now() } });
  release(result());
  const completed = await pending;
  assert.equal(completed.room.state, "intermission");
  assert.equal(completed.room.xp_earned, 0);
  assert.equal(calls, 1);
});

test("sample runs are unscored; duplicate submissions execute once; failed sandboxes refund attempts", async (t) => {
  let calls = 0;
  const f = await fixture(t, { runner: async ({ code }) => { calls++; if (code === "unavailable") throw Object.assign(new Error("Unavailable"), { statusCode: 503 }); return result(false); } });
  const room = await start(f, { mode: "coding" }), [a] = f.users;
  const sample = await f.service.submit(a, room.id, submission(room.question, "sample"), { practice: true });
  assert.equal(sample.room.my_attempts, 0);
  assert.equal(sample.room.xp_earned, 0);
  const payload = submission(room.question, "incorrect");
  await f.service.submit(a, room.id, payload);
  await f.service.submit(a, room.id, payload);
  assert.equal(calls, 2);
  await assert.rejects(f.service.submit(a, room.id, submission(room.question, "unavailable")), { statusCode: 503 });
  assert.equal((await f.service.get(a, room.id)).my_attempts, 1);
});

test("the real WebAssembly sandbox executes solutions and hides host APIs and hidden test data", async () => {
  const passed = await evaluateCode({ language: "javascript", code: "function solve(x) { return x * 2; }", tests: [{ args: [3], expected: 6, public: true }, { args: [-2], expected: -4, public: false }] });
  assert.equal(passed.passed, true);
  assert.equal(passed.public_results.length, 1);
  const isolated = await evaluateCode({ language: "javascript", code: 'function solve() { return [typeof process, typeof require, typeof fetch].join(","); }', tests: [{ args: [], expected: "undefined,undefined,undefined", public: true }] });
  assert.equal(isolated.passed, true);
  const incorrect = await evaluateCode({ language: "javascript", code: "function solve() { return 0; }", tests: [{ args: [3], expected: 6, public: false }] });
  assert.equal(incorrect.passed, false);
  assert.deepEqual(incorrect.public_results, []);
});

test("infinite loops and syntax errors terminate without crashing the API", async () => {
  const started = performance.now();
  const loop = await evaluateCode({ language: "javascript", code: "function solve() { while (true) {} }", tests: [{ args: [], expected: 1, public: false }] });
  assert.equal(loop.passed, false);
  assert.ok(loop.error);
  assert.ok(performance.now() - started < 6000);
  const syntax = await evaluateCode({ language: "javascript", code: "function solve( {", tests: [{ args: [], expected: 1, public: false }] });
  assert.equal(syntax.passed, false);
  assert.ok(syntax.error);
});

test("NaN, infinity, nested invalid numbers and promises cannot masquerade as valid JSON answers", async () => {
  for (const [code, expected] of [["function solve(){return NaN}", null], ["function solve(){return Infinity}", null], ["function solve(){return [NaN]}", [null]], ["async function solve(){return 1}", {}]]) {
    const evaluation = await evaluateCode({ language: "javascript", code, tests: [{ args: [], expected, public: false }] });
    assert.equal(evaluation.passed, false);
    assert.match(evaluation.error, /synchronous JSON/);
  }
});

test("sandbox grading enforces a question's unchanged-input requirement", async () => {
  const evaluation = await evaluateCode({ language: "javascript", code: "function solve(values) { values.reverse(); return values.length; }", tests: [{ args: [[1, 2, 3]], expected: 3, public: true, immutable_inputs: true }] });
  assert.equal(evaluation.passed, false);
  assert.match(evaluation.error, /unchanged/);
});

test("narration caching changes only matching audio fields and discards stale teacher edits", async (t) => {
  const f = await fixture(t), id = new ObjectId(), script = "Trace the value carefully.";
  const original = { _id: id, versions: [{ version_no: 1, sections: [{ whiteboard: { narration: script, scenes: [{ id: "keep" }] }, diagnostic_check: { question_text: "Keep this question" } }], segments: [{ narration_text: script }] }] };
  const collection = f.database.collection("lessons");
  await collection.insertOne({ ...structuredClone(original), _id: id });
  const target = { collection };
  await lessonsRepository.attachNarrationAudio.call(target, id, { versionIndex: 0, versionNo: 1, segmentIndex: 0, sectionIndex: 0, script, audioUrl: "/voice.wav", audioTiming: null });
  let saved = await collection.findOne({ _id: id });
  assert.equal(saved.versions[0].segments[0].audio_url, "/voice.wav");
  assert.deepEqual(saved.versions[0].sections[0].whiteboard.scenes, original.versions[0].sections[0].whiteboard.scenes);
  assert.deepEqual(saved.versions[0].sections[0].diagnostic_check, original.versions[0].sections[0].diagnostic_check);
  await collection.updateOne({ _id: id }, { $set: { "versions.0.sections.0.whiteboard.narration": "A revised explanation.", "versions.0.segments.0.narration_text": "A revised explanation." } });
  await lessonsRepository.attachNarrationAudio.call(target, id, { versionIndex: 0, versionNo: 1, segmentIndex: 0, sectionIndex: 0, script, audioUrl: "/stale.wav", audioTiming: null });
  saved = await collection.findOne({ _id: id });
  assert.equal(saved.versions[0].segments[0].audio_url, "/voice.wav");
  assert.equal(saved.versions[0].sections[0].whiteboard.audio_url, "/voice.wav");
});

test("static coding trials have valid public examples and hidden edge cases", () => {
  for (const topic of ["variables", "conditionals", "loops", "functions", "arrays"]) {
    const questions = createQuestions({ mode: "coding", language: "javascript", difficulty: "hard", topic, rounds: 3 });
    for (const question of questions) {
      const view = publicQuestion(question);
      assert.equal(view.examples.length, 2);
      assert.ok(question.tests.length >= 8);
      assert.ok(!("tests" in view));
      assert.ok(!("reference_solution" in publicQuestion({ ...question, reference_solution: "secret" }, true)));
    }
  }
});

function aiQuestions(mode) {
  return Array.from({ length: 3 }, (_, index) => mode === "mcq" ? { type: "mcq", topic: "variables", title: `Trace assignment ${index + 1}`, prompt: `A variable starts at ${index + 2} and is increased by 3. Which value is stored after the assignment?`, options: [String(index + 5), "0", "-1", "100"], correct_index: 0, explanation: `Start with the initial value ${index + 2}. Adding three gives ${index + 5}, which replaces the previous value in the variable.` } : { type: "coding", topic: "functions", title: `Double the input ${index + 1}`, prompt: `Write solve(x) to return x multiplied by ${index + 2}. The input is an integer and the function returns an integer.`, starter_code: "function solve(x) {\n}\n", reference_solution: `function solve(x) { return x * ${index + 2}; }`, explanation: "Multiply the parameter by the supplied factor and return that result directly. This also handles zero and negative integer inputs.", tests: [0, 1, -1, 2, 5, 13].map((value, i) => ({ args: [value], expected: value * (index + 2), public: i < 2 })) });
}

test("AI MCQs and coding questions pass real schema, sandbox, and independent-review stages", async () => {
  for (const mode of ["mcq", "coding"]) {
    const phases = [];
    const questions = await generateChallengeQuestions({ mode, language: "javascript", topic: mode === "mcq" ? "variables" : "functions", difficulty: "easy", rounds: 3 }, {
      generate: async (prompt) => prompt.startsWith("Independently") ? { checks: [0, 1, 2].map((index) => ({ index, passed: true, issues: [] })) } : { questions: aiQuestions(mode) },
      report: async (step) => phases.push(step),
    });
    assert.equal(questions.length, 3);
    assert.deepEqual(phases, ["authoring", "validating", "reviewing"]);
    assert.ok(!("reference_solution" in publicQuestion(questions[0])));
  }
});

test("invalid AI questions get one repair attempt; failed independent review blocks publication", async () => {
  let calls = 0;
  const invalid = aiQuestions("mcq"); invalid[0].options = ["same", "same", "same", "same"];
  await assert.rejects(generateChallengeQuestions({ mode: "mcq", language: "javascript", topic: "variables", difficulty: "easy", rounds: 3 }, { generate: async () => { calls++; return { questions: invalid }; } }), { statusCode: 502 });
  assert.equal(calls, 2);
  await assert.rejects(generateChallengeQuestions({ mode: "mcq", language: "javascript", topic: "variables", difficulty: "easy", rounds: 3 }, { generate: async (prompt) => prompt.startsWith("Independently") ? { checks: [] } : { questions: aiQuestions("mcq") } }), { statusCode: 502 });
});

test("AI preparation persists real status and sends the invitation only after validation", async (t) => {
  let release;
  const f = await fixture(t, { generateQuestions: () => new Promise((resolve) => { release = resolve; }) }), [a, b] = f.users;
  const room = await f.service.create(a, input(b, { source: "ai" }));
  assert.equal(room.state, "generating");
  assert.equal((await f.service.list(b)).challenges.length, 0);
  await assert.rejects(f.service.get(b, room.id), { statusCode: 404 });
  await until(() => Boolean(release));
  release(aiQuestions("mcq").map((question) => ({ ...question, id: randomUUID() })));
  await until(async () => (await f.service.get(a, room.id)).state === "invited");
  assert.equal((await f.service.list(b)).challenges[0].state, "invited");
});

test("failed AI generation releases the match lock and remains reviewable", async (t) => {
  const f = await fixture(t, { generateQuestions: async () => { throw Object.assign(new Error("Provider unavailable"), { statusCode: 503 }); } }), [a, b] = f.users;
  const room = await f.service.create(a, input(b, { source: "ai" }));
  await until(async () => (await f.service.get(a, room.id)).state === "failed");
  const failed = await f.service.get(a, room.id);
  assert.equal(failed.generation.message, "Provider unavailable");
  assert.ok(await f.service.create(a, input(b)));
});

test("durable workers claim AI preparation once and recover an expired worker lease", async (t) => {
  const previous = process.env.CHALLENGE_GENERATION_EXTERNAL_WORKER;
  process.env.CHALLENGE_GENERATION_EXTERNAL_WORKER = "1";
  t.after(() => { if (previous === undefined) delete process.env.CHALLENGE_GENERATION_EXTERNAL_WORKER; else process.env.CHALLENGE_GENERATION_EXTERNAL_WORKER = previous; });
  let calls = 0, release;
  const f = await fixture(t, { generateQuestions: () => { calls++; return new Promise((resolve) => { release = resolve; }); } }), [a, b] = f.users;
  const room = await f.service.create(a, input(b, { source: "ai" }));
  assert.equal(calls, 0);
  const first = f.service.claimAndPrepare(room.id), second = f.service.claimAndPrepare(room.id);
  await until(() => calls === 1);
  assert.equal(await Promise.race([first, second]), false);
  release(aiQuestions("mcq").map((question) => ({ ...question, id: randomUUID() })));
  assert.deepEqual((await Promise.all([first, second])).sort(), [false, true]);
  assert.equal((await f.service.get(a, room.id)).state, "invited");
  assert.equal((await f.service.rooms.findOne({ _id: room.id })).generation_lease, undefined);
  await f.service.respond(a, room.id, "cancel");
  const recovery = await f.service.create(a, input(b, { source: "ai" }));
  await f.service.rooms.updateOne({ _id: recovery.id }, { $set: { generation_lease: { owner: "old-worker", expires_at: new Date(f.now().getTime() - 1000) } } });
  const recovered = f.service.claimAndPrepare(recovery.id);
  await until(() => calls === 2);
  release(aiQuestions("mcq").map((question) => ({ ...question, id: randomUUID() })));
  assert.equal(await recovered, true);
  assert.equal((await f.service.get(a, recovery.id)).state, "invited");
});

test("cancelling AI preparation prevents a late worker from sending an invitation", async (t) => {
  let release;
  const f = await fixture(t, { generateQuestions: () => new Promise((resolve) => { release = resolve; }) }), [a, b] = f.users;
  const room = await f.service.create(a, input(b, { source: "ai" }));
  await until(() => Boolean(release));
  await f.service.respond(a, room.id, "cancel");
  release(aiQuestions("mcq").map((question) => ({ ...question, id: randomUUID() })));
  await until(async () => !(await f.service.rooms.findOne({ _id: room.id })).generation_lease);
  assert.equal((await f.service.get(a, room.id)).state, "cancelled");
});

test("an unfinished AI room rejects submissions cleanly without a question", async (t) => {
  const previous = process.env.CHALLENGE_GENERATION_EXTERNAL_WORKER;
  process.env.CHALLENGE_GENERATION_EXTERNAL_WORKER = "1";
  t.after(() => { if (previous === undefined) delete process.env.CHALLENGE_GENERATION_EXTERNAL_WORKER; else process.env.CHALLENGE_GENERATION_EXTERNAL_WORKER = previous; });
  const f = await fixture(t, { generateQuestions: async () => [] }), [a, b] = f.users;
  const room = await f.service.create(a, input(b, { source: "ai" }));
  await assert.rejects(f.service.submit(a, room.id, { question_id: randomUUID(), request_id: randomUUID(), option_index: 0 }), { statusCode: 409 });
  await f.service.respond(a, room.id, "cancel");
});

test("forfeit retries a concurrent room revision and preserves the correct result", async (t) => {
  const f = await fixture(t), [a, b] = f.users, room = await start(f);
  const originalTransition = f.service.transition;
  let interrupted = false;
  t.mock.method(f.service, "transition", async (current, patch) => {
    if (!interrupted && patch.state === "completed") { interrupted = true; await f.service.rooms.updateOne({ _id: current._id }, { $inc: { revision: 1 } }); }
    return originalTransition.call(f.service, current, patch);
  });
  const final = await f.service.respond(a, room.id, "leave");
  assert.equal(final.state, "completed");
  assert.equal(final.winner_id, String(b._id));
  assert.equal(final.reason, "forfeit");
});

test("a recorded round winner repairs an interrupted XP award without duplicate points", async (t) => {
  const f = await fixture(t), [a] = f.users, room = await start(f);
  const originalAward = f.service.award;
  let interrupted = false;
  t.mock.method(f.service, "award", async (current) => {
    if (!interrupted && current.rounds.some((round) => round.winner_id)) { interrupted = true; throw Object.assign(new Error("Temporary database failure"), { statusCode: 503 }); }
    return originalAward.call(f.service, current);
  });
  const question = (await f.service.rooms.findOne({ _id: room.id })).questions[0];
  await assert.rejects(f.service.submit(a, room.id, answer(question, question.correct_index)), { statusCode: 503 });
  const repaired = await f.service.get(a, room.id);
  assert.equal(repaired.scores[String(a._id)], 1);
  await f.service.get(a, room.id);
  assert.equal((await f.service.students.findOne({ _id: a._id })).xp, 10);
});

test("authenticated SSE pushes a ready-room change and cleans up disconnected streams", async (t) => {
  const f = await fixture(t), [a, b] = f.users;
  const room = await f.service.create(a, input(b));
  const app = createApp({ storeFactory: () => new MemoryStore(), challengeService: f.service, accessGuard: (req, res, next) => { req.authUser = req.headers["x-test-user"] === "b" ? b : a; next(); } });
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  const abort = new AbortController();
  t.after(() => abort.abort());
  const response = await fetch(`${base}/challenges/events?room_id=${room.id}`, { signal: abort.signal });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /text\/event-stream/);
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let text = "";
  while (!text.includes('"state":"invited"')) text += decoder.decode((await reader.read()).value);
  const changed = await fetch(`${base}/challenges/${room.id}/accept`, { method: "POST", headers: { "Content-Type": "application/json", "x-test-user": "b" }, body: "{}" });
  assert.equal(changed.status, 200);
  while (!text.includes('"state":"waiting"')) text += decoder.decode((await reader.read()).value);
  assert.ok(text.includes("event: snapshot"));
  await reader.cancel(); abort.abort();
  await until(() => f.service.events.listenerCount("change") === 0);
});
