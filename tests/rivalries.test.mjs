import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MongoClient, ObjectId } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server";
import { ChallengesService } from "../src/Module/Challenges/Challenges.service.js";
import { rivalryWeek } from "../src/Module/Challenges/Rivalries.service.js";
import { createQuestions, publicQuestion } from "../src/Module/Challenges/questionBank.js";
import { evaluateCode } from "../src/Module/Challenges/sandbox.js";
import { generateChallengeQuestions } from "../src/Module/Challenges/challengeGeneration.js";

let mongo, client;
before(async () => { mongo = await MongoMemoryServer.create({ binary: { downloadDir: join(tmpdir(), "alma-mongodb-binaries") } }); client = new MongoClient(mongo.getUri()); await client.connect(); });
after(async () => { await client?.close(); await mongo?.stop(); });
async function fixture(t, options = {}) {
  const database = client.db(`rivalry_test_${randomUUID().replaceAll("-", "")}`);
  t.after(() => database.dropDatabase());
  let time = new Date("2026-12-09T12:00:00Z");
  const ids = [new ObjectId(), new ObjectId(), new ObjectId()];
  const users = ids.map((_id, index) => ({ _id, role: "student", first_name: ["Ada", "Lin", "Sam"][index], last_name: "Student", student_code: `STU-${index}`, is_active: true, xp: 0, friends: index < 2 ? [ids[1 - index]] : [] }));
  await database.collection("students").insertMany(users);
  return { database, users, service: new ChallengesService({ database, now: () => new Date(time), ...options }), now: () => new Date(time), advance: (ms) => { time = new Date(time.getTime() + ms); } };
}
const input = (friend, extra = {}) => ({ friend_id: String(friend._id), mode: "mcq", language: "javascript", topic: "variables", difficulty: "adaptive", rounds: 3, source: "trial", ...extra });
const answer = (question, option) => ({ question_id: question.id, request_id: randomUUID(), option_index: option });
async function ready(f, room) {
  const host = f.users.find((user) => String(user._id) === room.host_id), invitee = f.users.find((user) => String(user._id) === room.invitee_id);
  await f.service.respond(invitee, room.id, "accept");
  await Promise.all([f.service.respond(host, room.id, "ready"), f.service.respond(invitee, room.id, "ready")]);
  f.advance(3100);
  const active = await f.service.get(host, room.id); await f.service.get(invitee, room.id);
  assert.equal(active.state, "active"); return active;
}
async function win(f, room, winner) {
  const active = await ready(f, room), privateRoom = await f.service.rooms.findOne({ _id: room.id });
  await f.service.submit(winner, room.id, answer(active.question, privateRoom.questions[0].correct_index));
  const loser = f.users.find((user) => privateRoom.participant_ids.includes(String(user._id)) && String(user._id) !== String(winner._id));
  const completed = await f.service.respond(loser, room.id, "leave");
  assert.equal(completed.state, "completed"); assert.equal(completed.winner_id, String(winner._id));
  return completed;
}
async function league(f) {
  const [a, b] = f.users;
  const created = await f.service.rivalries.createLeague(a, { name: "Debug Crew", friend_ids: [String(b._id)] });
  await f.service.rivalries.respondLeague(b, created.id, "accept"); return created;
}
function repair(question) {
  if (question.topic === "variables") return `function solve(price, quantity) { return price * quantity + ${Number(question.prompt.match(/fee of (\d+)/)[1])}; }`;
  if (question.topic === "conditionals") return `function solve(total) { return total >= ${Number(question.prompt.match(/at least (\d+)/)[1])} ? total - ${Number(question.prompt.match(/subtract (\d+)/)[1])} : total; }`;
  if (question.topic === "loops") return `function solve(n) { const m = ${Number(question.prompt.match(/multiples of (\d+)/)[1])}; const count = Math.floor(n / m); return m * count * (count + 1) / 2; }`;
  if (question.topic === "functions") return "function solve(values, target) { return values.filter(value => value === target).length; }";
  return `function solve(values) { return values.filter(value => value > ${Number(question.prompt.match(/greater than (\d+)/)[1])}); }`;
}

test("every static Bug Hunt contains a reproducible bug and accepts its repaired solution", async () => {
  for (const topic of ["variables", "conditionals", "loops", "functions", "arrays"]) {
    const questions = createQuestions({ mode: "bug_hunt", topic, difficulty: "easy", rounds: 3, language: "javascript" });
    for (const question of questions) {
      const broken = await evaluateCode({ code: question.starter_code, language: "javascript", tests: question.tests });
      assert.equal(broken.error, null); assert.equal(broken.passed, false);
      const fixed = await evaluateCode({ code: repair(question), language: "javascript", tests: question.tests });
      assert.equal(fixed.passed, true);
      const visible = publicQuestion(question);
      assert.equal(visible.type, "bug_hunt"); assert.ok(visible.bug_description.length >= 20);
      assert.equal(visible.tests, undefined); assert.equal(visible.reference_solution, undefined); assert.equal(visible.examples.length, 2);
    }
    assert.match(createQuestions({ mode: "bug_hunt", topic, difficulty: "easy", rounds: 3, language: "python" })[0].starter_code, /^def solve/);
  }
});

test("AI Bug Hunt validates both the failing starter and passing reference before independent review", async () => {
  const questions = Array.from({ length: 3 }, (_, index) => ({ type: "bug_hunt", topic: "functions", title: `Repair the double ${index}`, prompt: `Round ${index + 1}: Repair solve(x) so it returns twice the nonnegative integer x.`, bug_description: "Positive inputs return the wrong multiple of the original value.", starter_code: "function solve(x) { return x * 3; }", reference_solution: "function solve(x) { return x * 2; }", explanation: "The repaired function multiplies each input by two and returns the resulting number, including the zero boundary.", tests: Array.from({ length: 6 }, (_, value) => ({ args: [value], expected: value * 2, public: value < 2 })) }));
  let calls = 0;
  const specification = { mode: "bug_hunt", language: "javascript", topic: "functions", difficulty: "easy", rounds: 3 };
  const generated = await generateChallengeQuestions(specification, { generate: async (prompt) => { calls++; return prompt.startsWith("Independently") ? { checks: questions.map((_, index) => ({ index, passed: true, issues: [] })) } : { questions }; } });
  assert.equal(calls, 2); assert.equal(generated.length, 3); assert.equal(generated[0].function_name, "solve");
  await assert.rejects(generateChallengeQuestions(specification, { generate: async () => ({ questions: questions.map((question) => ({ ...question, starter_code: question.reference_solution })) }) }), { statusCode: 502 });
});

test("private leagues require accepted friends and accepted membership for ranked matches", async (t) => {
  const f = await fixture(t), [a, b, c] = f.users;
  await assert.rejects(f.service.rivalries.createLeague(a, { name: "Private", friend_ids: [String(c._id)] }), { statusCode: 403 });
  await assert.rejects(f.service.rivalries.createLeague(a, { name: "Private", friend_ids: [String(a._id)] }), { statusCode: 400 });
  const created = await f.service.rivalries.createLeague(a, { name: "Private", friend_ids: [String(b._id)] });
  const invitations = await f.service.list(b);
  assert.equal(invitations.league_invitation_count, 1);
  assert.deepEqual(invitations.league_invitations, [{ id: created.id, name: "Private", owner_name: "Ada Student" }]);
  assert.equal(created.my_status, "accepted");
  await assert.rejects(f.service.rivalries.getLeague(c, created.id), { statusCode: 404 });
  await assert.rejects(f.service.create(a, input(b, { league_id: created.id })), { statusCode: 403 });
  assert.equal((await f.service.rivalries.getLeague(b, created.id)).standings.length, 0);
  await f.service.rivalries.respondLeague(b, created.id, "accept");
  await f.service.rivalries.respondLeague(b, created.id, "accept");
  assert.equal((await f.service.list(b)).league_invitation_count, 0);
  assert.equal((await f.service.rivalries.getLeague(a, created.id)).standings.length, 2);
  await assert.rejects(f.service.rivalries.respondLeague(b, created.id, "archive"), { statusCode: 403 });
  assert.equal((await f.service.catalog(b)).leagues[0].id, created.id);
});

test("a Bug Hunt repair uses the real sandbox and preserves one point and XP after a forfeit", async (t) => {
  const f = await fixture(t), [a, b] = f.users;
  const room = await f.service.create(a, input(b, { mode: "bug_hunt" }));
  const active = await ready(f, room), payload = (code) => ({ question_id: active.question.id, request_id: randomUUID(), code });
  const incorrect = await f.service.submit(b, room.id, payload(active.question.starter_code));
  assert.equal(incorrect.evaluation.passed, false); assert.equal(incorrect.room.scores[String(b._id)], 0);
  const samples = await f.service.submit(a, room.id, payload(repair(active.question)), { practice: true });
  assert.equal(samples.evaluation.passed, true); assert.equal(samples.room.my_attempts, 0);
  const correct = await f.service.submit(a, room.id, payload(repair(active.question)));
  assert.equal(correct.evaluation.passed, true); assert.equal(correct.room.round_winner_id, String(a._id));
  await f.service.respond(b, room.id, "leave");
  assert.equal((await f.service.students.findOne({ _id: a._id })).xp, 10);
});

test("best-of-three rematches preserve settings and count one weekly result after a deciding game", async (t) => {
  const f = await fixture(t), [a, b, c] = f.users, group = await league(f);
  let room = await f.service.create(a, input(b, { format: "best_of_three", league_id: group.id }));
  const id = room.series_id;
  assert.ok(id); assert.equal(room.series_game, 1); assert.equal(room.question, null);
  await assert.rejects(f.service.rivalries.getSeries(c, id), { statusCode: 404 });
  await win(f, room, a);
  let series = await f.service.rivalries.getSeries(a, id);
  assert.equal(series.wins[String(a._id)], 1); assert.equal(series.next_game_ready, true);
  assert.equal((await f.service.rivalries.getLeague(a, group.id)).standings[0].points, 0);
  room = await f.service.rivalries.nextGame(b, id);
  assert.equal(room.series_game, 2); assert.equal(room.host_id, String(b._id)); assert.equal(room.settings.difficulty, "easy"); assert.equal(room.settings.adaptive, true);
  await win(f, room, b);
  room = await f.service.rivalries.nextGame(a, id); await win(f, room, a);
  series = await f.service.rivalries.getSeries(a, id);
  assert.equal(series.state, "completed"); assert.deepEqual(series.wins, { [String(a._id)]: 2, [String(b._id)]: 1 });
  assert.equal(series.counts_for_league, true);
  const rows = (await f.service.rivalries.getLeague(a, group.id)).standings;
  assert.equal(rows.find((row) => row.id === String(a._id)).points, 3);
  assert.equal(rows.find((row) => row.id === String(a._id)).played, 1);
  assert.equal(rows.find((row) => row.id === String(b._id)).points, 0);
  assert.equal((await f.service.students.find({}).toArray()).reduce((sum, user) => sum + user.xp, 0), 30);
  const revision = series.revision;
  for (let index = 0; index < 3; index++) assert.equal((await f.service.rivalries.getSeries(a, id)).revision, revision);
  await assert.rejects(f.service.rivalries.nextGame(b, id), { statusCode: 409 });
});

test("two match wins finish a rivalry early and an archived league allows its existing series to finish", async (t) => {
  const f = await fixture(t), [a, b] = f.users, group = await league(f);
  let room = await f.service.create(a, input(b, { format: "best_of_three", league_id: group.id }));
  const id = room.series_id; await win(f, room, a);
  await f.service.rivalries.respondLeague(a, group.id, "archive");
  await assert.rejects(f.service.create(a, input(b, { league_id: group.id })), { statusCode: 403 });
  room = await f.service.rivalries.nextGame(a, id); await win(f, room, a);
  const series = await f.service.rivalries.getSeries(b, id);
  assert.equal(series.state, "completed"); assert.equal(series.game_ids.length, 2); assert.equal(series.winner_id, String(a._id));
  assert.equal((await f.service.rivalries.getLeague(a, group.id)).standings[0].points, 3);
});

test("concurrent rematch invitations create exactly one next room and retries return that room", async (t) => {
  const f = await fixture(t), [a, b] = f.users;
  const room = await f.service.create(a, input(b, { format: "best_of_three" })); await win(f, room, a);
  const results = await Promise.allSettled([f.service.rivalries.nextGame(a, room.series_id), f.service.rivalries.nextGame(b, room.series_id)]);
  const succeeded = results.filter((result) => result.status === "fulfilled"); assert.ok(succeeded.length > 0);
  for (const result of results) if (result.status === "rejected") assert.equal(result.reason.statusCode, 409);
  assert.equal(new Set(succeeded.map((result) => result.value.id)).size, 1);
  assert.equal(await f.service.rooms.countDocuments({ series_id: room.series_id }), 2);
  const again = await f.service.rivalries.nextGame(a, room.series_id); assert.equal(again.id, succeeded[0].value.id);
  assert.equal((await f.service.rivalries.getSeries(b, room.series_id)).game_ids.length, 2);
});

test("a reserved rematch inserted before a process interruption is recovered once", async (t) => {
  const f = await fixture(t), [a, b] = f.users;
  const room = await f.service.create(a, input(b, { format: "best_of_three" })); await win(f, room, a);
  const id = randomUUID(), token = randomUUID(), original = await f.service.rooms.findOne({ _id: room.id });
  await f.service.rivalries.series.updateOne({ _id: room.series_id }, { $set: { pending_game: { id, token, host_id: String(a._id), expires_at: new Date(f.now().getTime() + 90000) } } });
  await f.service.rooms.insertOne({ ...original, _id: id, series_game: 2, state: "invited", winner_id: null, scores: { [String(a._id)]: 0, [String(b._id)]: 0 }, rounds: original.rounds.map(() => ({ winner_id: null, answers: {}, submissions: {}, attempts: {}, started_at: null, ended_at: null, xp_awarded: false })), current_round: 0, phase_ends_at: new Date(f.now().getTime() + 180000) });
  const series = await f.service.rivalries.getSeries(b, room.series_id);
  assert.deepEqual(series.game_ids, [room.id, id]); assert.equal(series.preparing_next, false); assert.equal(series.current_game_id, id);
  assert.deepEqual((await f.service.rivalries.getSeries(a, room.series_id)).game_ids, [room.id, id]);
});

test("expired rematch reservations release only their own room lock", async (t) => {
  const f = await fixture(t), [a, b] = f.users;
  const room = await f.service.create(a, input(b, { format: "best_of_three" })); await win(f, room, a);
  const pending = randomUUID(), unrelated = randomUUID();
  await f.service.acquireLock(String(a._id), unrelated, new Date(f.now().getTime() + 60000));
  await f.service.rivalries.series.updateOne({ _id: room.series_id }, { $set: { pending_game: { id: pending, token: randomUUID(), host_id: String(a._id), expires_at: new Date(f.now().getTime() - 1) } } });
  const series = await f.service.rivalries.getSeries(a, room.series_id);
  assert.equal(series.preparing_next, false); assert.equal((await f.service.locks.findOne({ _id: String(a._id) })).room_id, unrelated);
});

test("weekly standings count at most three rivalries per opponent and retain the previous week", async (t) => {
  const f = await fixture(t), [a, b] = f.users, group = await league(f);
  for (let index = 0; index < 4; index++) { const room = await f.service.create(a, input(b, { league_id: group.id })); await win(f, room, a); }
  let view = await f.service.rivalries.getLeague(a, group.id), oldWeek = view.week.key;
  assert.equal(view.standings[0].points, 9); assert.equal(view.standings[0].played, 3);
  assert.equal((await f.service.students.findOne({ _id: a._id })).xp, 40);
  f.advance(7 * 86400000); view = await f.service.rivalries.getLeague(a, group.id);
  assert.ok(view.standings.every((row) => row.points === 0));
  assert.equal((await f.service.rivalries.getLeague(a, group.id, oldWeek)).standings[0].points, 9);
  await assert.rejects(f.service.rivalries.getLeague(a, group.id, "2026-12-08"), { statusCode: 400 });
});

test("forfeits without earned round points do not create weekly farming points", async (t) => {
  const f = await fixture(t), [a, b] = f.users, group = await league(f);
  let room = await f.service.create(a, input(b, { format: "best_of_three", league_id: group.id }));
  await ready(f, room); await f.service.respond(b, room.id, "leave");
  room = await f.service.rivalries.nextGame(a, room.series_id);
  await ready(f, room); await f.service.respond(b, room.id, "leave");
  const series = await f.service.rivalries.getSeries(a, room.series_id);
  assert.equal(series.state, "completed"); assert.equal(series.counts_for_league, false);
  assert.ok((await f.service.rivalries.getLeague(a, group.id)).standings.every((row) => row.points === 0 && row.played === 0));
});

test("three drawn matches finish as a series draw and award one league point per player", async (t) => {
  const f = await fixture(t), [a, b] = f.users, group = await league(f);
  let room = await f.service.create(a, input(b, { format: "best_of_three", league_id: group.id }));
  const id = room.series_id;
  for (let game = 0; game < 3; game++) {
    if (game) room = await f.service.rivalries.nextGame(a, id);
    await ready(f, room);
    for (let index = 0; index < 3; index++) {
      const active = await f.service.get(a, room.id), hidden = await f.service.rooms.findOne({ _id: room.id });
      await f.service.get(b, room.id);
      const wrong = (hidden.questions[index].correct_index + 1) % 4;
      await f.service.submit(a, room.id, answer(active.question, wrong)); await f.service.submit(b, room.id, answer(active.question, wrong));
      f.advance(index < 2 ? 7100 : 4100);
    }
    assert.equal((await f.service.get(a, room.id)).state, "completed");
  }
  const series = await f.service.rivalries.getSeries(a, id);
  assert.equal(series.state, "completed"); assert.equal(series.winner_id, null);
  assert.ok((await f.service.rivalries.getLeague(a, group.id)).standings.every((row) => row.points === 1 && row.draws === 1 && row.rank === 1));
});

test("legacy rooms and legacy creation bodies remain valid without series or league metadata", async (t) => {
  const f = await fixture(t), [a, b] = f.users;
  const room = await f.service.create(a, input(b));
  await f.service.rooms.updateOne({ _id: room.id }, { $unset: { "settings.format": "", series_id: "", series_game: "", league_id: "", league_name: "" } });
  const legacy = await f.service.get(a, room.id);
  assert.equal(legacy.settings.format, "single"); assert.equal(legacy.series_id, null); assert.equal(legacy.league_id, null); assert.equal(legacy.question, null);
});

test("a rematch can recover a completed room's lock before XP cleanup and preserves its new lock", async (t) => {
  const f = await fixture(t), [a, b] = f.users;
  const room = await f.service.create(a, input(b, { format: "best_of_three" }));
  await f.service.rooms.updateOne({ _id: room.id }, { $set: { state: "completed", winner_id: String(a._id), reason: "forfeit", completed_at: f.now(), [`scores.${a._id}`]: 1, "rounds.0.winner_id": String(a._id), "rounds.0.started_at": f.now(), "rounds.0.ended_at": f.now() } });
  const next = await f.service.rivalries.nextGame(a, room.series_id);
  assert.equal(next.series_game, 2);
  assert.equal((await f.service.locks.findOne({ _id: String(a._id) })).room_id, next.id);
  await f.service.get(a, room.id);
  assert.equal((await f.service.students.findOne({ _id: a._id })).xp, 10);
  assert.equal((await f.service.locks.findOne({ _id: String(a._id) })).room_id, next.id);
});

test("an interrupted initial series releases its invisible room lock and allows a fresh invitation", async (t) => {
  const f = await fixture(t), [a, b] = f.users;
  const room = await f.service.create(a, input(b, { format: "best_of_three" }));
  await f.service.rooms.deleteOne({ _id: room.id });
  f.advance(90001);
  const series = await f.service.rivalries.getSeries(a, room.series_id);
  assert.equal(series.state, "cancelled"); assert.equal(series.reason, "preparation_interrupted");
  assert.equal(await f.service.locks.countDocuments({ room_id: room.id }), 0);
  assert.equal((await f.service.create(a, input(b))).state, "invited");
});

test("AI rivalries hide unvalidated first games and keep the prior rematch link until validation finishes", async (t) => {
  let release, gate;
  const reset = () => { gate = new Promise((resolve) => { release = resolve; }); };
  reset();
  const f = await fixture(t, { generateQuestions: async (specification) => { await gate; return createQuestions(specification); } }), [a, b] = f.users;
  const untilReady = async (id) => { for (let index = 0; index < 300; index++) { if ((await f.service.rooms.findOne({ _id: id }))?.state === "invited") return; await new Promise((resolve) => setTimeout(resolve, 10)); } assert.fail("AI preparation did not finish."); };
  const first = await f.service.create(a, input(b, { source: "ai", format: "best_of_three" }));
  let pending = first.id;
  try {
    assert.equal((await f.service.rivalries.list(b)).series.length, 0);
    await assert.rejects(f.service.rivalries.getSeries(b, first.series_id), { statusCode: 404 });
    release(); await untilReady(first.id); await win(f, first, a);
    reset();
    const next = await f.service.rivalries.nextGame(a, first.series_id); pending = next.id;
    assert.equal(next.state, "generating");
    const visible = await f.service.rivalries.getSeries(b, first.series_id);
    assert.deepEqual(visible.game_ids, [first.id]); assert.equal(visible.current_game_id, first.id); assert.equal(visible.preparing_next, true); assert.equal(visible.next_game_ready, false);
    assert.equal((await f.service.get(b, first.id)).series.current_game_id, first.id);
    release(); await untilReady(next.id);
    assert.equal((await f.service.get(b, first.id)).series.current_game_id, next.id);
    assert.equal((await f.service.get(b, next.id)).state, "invited");
  } finally { release(); await untilReady(pending); }
});

test("weekly UTC boundaries reject invalid dates and change at Monday midnight", () => {
  assert.equal(rivalryWeek(new Date("2026-12-13T23:59:59Z")).key, "2026-12-07");
  assert.equal(rivalryWeek(new Date("2026-12-14T00:00:00Z")).key, "2026-12-14");
  assert.throws(() => rivalryWeek(new Date("2026-12-14T00:00:00Z"), "2026-02-30"), { statusCode: 400 });
});
