import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { db } from "../../DB/db.connection.js";
import { httpError } from "../../Security/input.js";
import { CHALLENGE_TOPICS, createQuestions, publicQuestion } from "./questionBank.js";
import { evaluateCode, sandboxLanguages } from "./sandbox.js";
import { challengeAiAvailable, generateChallengeQuestions } from "./challengeGeneration.js";
import { scheduleGeneration } from "../../Security/generation.js";
import { RivalriesService } from "./Rivalries.service.js";

export const POINT_XP = 10;
export const TERMINAL_STATES = new Set(["completed", "cancelled", "declined", "expired", "failed"]);
const createSchema = z.object({
  friend_id: z.string().regex(/^[a-f\d]{24}$/i),
  mode: z.enum(["mcq", "coding", "bug_hunt"]),
  language: z.enum(["python", "javascript"]).default("python"),
  topic: z.enum(["mixed", "variables", "conditionals", "loops", "functions", "arrays"]).default("mixed"),
  difficulty: z.enum(["adaptive", "easy", "medium", "hard"]).default("adaptive"),
  rounds: z.union([z.literal(3), z.literal(5), z.literal(7)]).default(5),
  source: z.enum(["trial", "ai"]).default("trial"),
  format: z.enum(["single", "best_of_three"]).default("single"),
  league_id: z.string().uuid().optional(),
}).strict();
const submitSchema = z.object({
  question_id: z.string().uuid(),
  request_id: z.string().uuid(),
  option_index: z.number().int().min(0).max(3).optional(),
  code: z.string().min(1).max(20000).optional(),
}).strict();
function validate(schema, value) {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw httpError(400, parsed.error.issues[0]?.message || "Invalid challenge request.");
  return parsed.data;
}
const identity = (user) => {
  if (!user || user.role !== "student" || !ObjectId.isValid(String(user._id))) throw httpError(403, "Live challenges are available to students.");
  return String(user._id);
};
const profile = (student, ready = false) => ({ id: String(student._id), name: `${student.first_name || ""} ${student.last_name || ""}`.trim() || "Classmate", student_code: student.student_code || null, profile_image: student.profile_image || null, ready, last_seen: null });
const dateMs = (value) => value ? new Date(value).getTime() : 0;

export function adaptiveDifficulty(students) {
  const levels = students.map((student) => {
    if (student.coding_experience === "advanced" || Number(student.xp || 0) >= 1500) return 2;
    if (["intermediate", "some"].includes(student.coding_experience) || Number(student.lessons_completed || 0) >= 6 || Number(student.xp || 0) >= 500) return 1;
    return 0;
  });
  return ["easy", "medium", "hard"][Math.min(...levels)];
}

export class ChallengesService {
  constructor({ database = db, runner = evaluateCode, now = () => new Date(), generateQuestions = generateChallengeQuestions } = {}) {
    this.database = database;
    this.runner = runner;
    this.now = now;
    this.generateQuestions = generateQuestions;
    this.events = new EventEmitter();
    this.events.setMaxListeners(500);
    this.rivalries = new RivalriesService(this);
  }
  get rooms() { return this.database.collection("challenges"); }
  get students() { return this.database.collection("students"); }
  get locks() { return this.database.collection("challenge_locks"); }

  changed(room) { this.events.emit("change", room.participant_ids); }

  async catalog(user) {
    const uid = identity(user);
    const student = await this.students.findOne({ _id: new ObjectId(uid) });
    const friendIds = (student?.friends || []).map(String).filter((id) => ObjectId.isValid(id));
    const friends = friendIds.length ? await this.students.find({ _id: { $in: friendIds.map((id) => new ObjectId(id)) }, is_active: { $ne: false } }, { projection: { first_name: 1, last_name: 1, student_code: 1, profile_image: 1, coding_experience: 1, xp: 1, lessons_completed: 1 } }).limit(200).toArray() : [];
    return { topics: CHALLENGE_TOPICS, friends: friends.map((friend) => ({ ...profile(friend), recommended_difficulty: adaptiveDifficulty([student, friend]) })), coding_languages: sandboxLanguages(), mcq_languages: ["python", "javascript"], points_per_round: 1, xp_per_point: POINT_XP, recommended_difficulty: adaptiveDifficulty([student || user]), ai_available: challengeAiAvailable() || this.generateQuestions !== generateChallengeQuestions, leagues: await this.rivalries.leagueOptions(uid), modes: ["mcq", "coding", "bug_hunt"], rivalries_available: true };
  }

  async acquireLock(uid, roomId, until, attempt = 0) {
    try {
      const held = await this.locks.findOneAndUpdate({ _id: uid, $or: [{ expires_at: { $lte: this.now() } }, { room_id: roomId }] }, { $set: { room_id: roomId, expires_at: until } }, { upsert: true, returnDocument: "after" });
      if (!held) throw httpError(409, "You already have an open challenge. Finish or cancel it first.");
    } catch (error) {
      if (error.code === 11000) {
        // A terminal snapshot can arrive before its asynchronous lock cleanup.
        // Release only that completed room's lock, preserving any newer match.
        if (attempt === 0) {
          const lock = await this.locks.findOne({ _id: uid });
          if (lock && await this.rooms.findOne({ _id: lock.room_id, state: { $in: [...TERMINAL_STATES] } }, { projection: { _id: 1 } })) {
            await this.locks.deleteOne({ _id: uid, room_id: lock.room_id });
            return this.acquireLock(uid, roomId, until, 1);
          }
        }
        throw httpError(409, "You already have an open challenge. Finish or cancel it first.");
      }
      throw error;
    }
  }

  async create(user, body, continuation = {}) {
    const uid = identity(user);
    const input = validate(createSchema, body);
    if (input.friend_id === uid) throw httpError(400, "Choose a friend to challenge.");
    const [student, friend] = await Promise.all([this.students.findOne({ _id: new ObjectId(uid) }), this.students.findOne({ _id: new ObjectId(input.friend_id), is_active: { $ne: false } })]);
    if (!student || !friend || !(student.friends || []).some((id) => String(id) === input.friend_id) || !(friend.friends || []).some((id) => String(id) === uid)) throw httpError(403, "You can only challenge an accepted friend.");
    if (input.mode !== "mcq" && !sandboxLanguages().includes(input.language)) throw httpError(503, "Choose an available coding language.");
    if (input.source === "ai" && !challengeAiAvailable() && this.generateQuestions === generateChallengeQuestions) throw httpError(503, "AI question generation is not connected. Trial questions are ready to play.");
    // Reconcile a stale room before trying the persistent one-room lock.
    const open = await this.rooms.find({ participant_ids: uid, state: { $nin: [...TERMINAL_STATES] } }).limit(20).toArray();
    for (const room of open) await this.advance(room);
    const incoming = await this.rooms.countDocuments({ invitee_id: input.friend_id, state: "invited", phase_ends_at: { $gt: this.now() } });
    if (incoming >= 10) throw httpError(429, "Your friend has several pending invitations. Try again later.");
    const league = await this.rivalries.requireLeague(input.league_id, [uid, input.friend_id], Boolean(continuation.seriesId));
    const now = this.now();
    const roomId = continuation.roomId || randomUUID();
    const seriesId = continuation.seriesId || (input.format === "best_of_three" ? randomUUID() : null);
    const difficulty = input.difficulty === "adaptive" ? adaptiveDifficulty([student, friend]) : input.difficulty;
    const room = {
      _id: roomId, revision: 1, state: input.source === "ai" ? "generating" : "invited", host_id: uid, invitee_id: input.friend_id,
      participant_ids: [uid, input.friend_id], participants: [profile(student), profile(friend)],
      settings: { ...input, friend_id: undefined, league_id: undefined, difficulty, adaptive: continuation.adaptive ?? input.difficulty === "adaptive", round_seconds: input.mode === "mcq" ? 45 : ({ easy: 180, medium: 240, hard: 300 })[difficulty] },
      series_id: seriesId, series_game: seriesId ? continuation.seriesGame || 1 : null, league_id: league?._id || null, league_name: league?.name || null,
      questions: input.source === "ai" ? [] : createQuestions({ ...input, difficulty }), rounds: Array.from({ length: input.rounds }, () => ({ winner_id: null, answers: {}, submissions: {}, attempts: {}, started_at: null, ended_at: null, xp_awarded: false })),
      scores: { [uid]: 0, [input.friend_id]: 0 }, current_round: 0, winner_id: null, reason: null,
      created_at: now, updated_at: now, phase_ends_at: new Date(now.getTime() + (input.source === "ai" ? 300000 : 180000)), expires_at: new Date(now.getTime() + 45 * 60000), stats_awarded: false,
      generation: input.source === "ai" ? { step: "queued", message: "Waiting for the question generator." } : null,
      generation_context: input.source === "ai" ? { grade_level: student.grade_level || "Grade 8" } : null,
    };
    await this.acquireLock(uid, roomId, room.expires_at);
    let inserted = false;
    try {
      if (continuation.seriesId) {
        const reservation = await this.rivalries.series.findOne({ _id: seriesId, state: "active", "pending_game.token": continuation.reservation, "pending_game.id": roomId, "pending_game.host_id": uid, "pending_game.expires_at": { $gt: this.now() } });
        if (!reservation) throw httpError(409, "This rematch reservation has ended. Refresh the rivalry.");
      } else if (seriesId) await this.rivalries.createSeries(room);
      await this.rooms.insertOne(room); inserted = true;
      if (continuation.seriesId) { await this.rivalries.finishReservation(room, continuation.reservation); await this.rivalries.syncSeries(seriesId); }
    } catch (error) {
      if (!inserted) {
        await this.locks.deleteOne({ _id: uid, room_id: roomId });
        if (seriesId && !continuation.seriesId) await this.rivalries.series.deleteOne({ _id: seriesId, game_ids: [roomId] });
      }
      throw error;
    }
    this.changed(room);
    if (input.source === "ai" && process.env.CHALLENGE_GENERATION_EXTERNAL_WORKER !== "1") {
      try {
        scheduleGeneration(() => this.claimAndPrepare(room._id));
      } catch (error) {
        await this.transition(room, { state: "failed", reason: "generation_failed", generation: { step: "failed", message: "The question generator is busy. Please retry." } });
        await this.locks.deleteMany({ room_id: roomId });
        throw error;
      }
    }
    return this.decorate(this.view(room, uid));
  }

  async claimAndPrepare(id) {
    const owner = randomUUID();
    const now = this.now();
    const claimed = await this.rooms.findOneAndUpdate({ ...(id ? { _id: id } : {}), state: "generating", phase_ends_at: { $gt: now }, $or: [{ generation_lease: { $exists: false } }, { "generation_lease.expires_at": { $lte: now } }] }, { $set: { generation_lease: { owner, expires_at: new Date(now.getTime() + 90000) } }, $inc: { revision: 1 } }, { returnDocument: "after", sort: { created_at: 1 } });
    if (!claimed) return false;
    const heartbeat = setInterval(() => {
      void this.rooms.updateOne({ _id: claimed._id, state: "generating", "generation_lease.owner": owner }, { $set: { "generation_lease.expires_at": new Date(this.now().getTime() + 90000) } }).catch(() => {});
    }, 20000);
    try { await this.prepareQuestions(claimed, claimed.generation_context?.grade_level, owner); }
    finally { clearInterval(heartbeat); await this.rooms.updateOne({ _id: claimed._id, "generation_lease.owner": owner }, { $unset: { generation_lease: "" } }); }
    return true;
  }

  async prepareQuestions(room, gradeLevel, owner) {
    const owned = { _id: room._id, state: "generating", ...(owner ? { "generation_lease.owner": owner } : {}) };
    const report = async (step, message) => {
      const updated = await this.rooms.findOneAndUpdate(owned, { $set: { generation: { step, message }, updated_at: this.now() }, $inc: { revision: 1 } }, { returnDocument: "after" });
      if (!updated) throw httpError(409, "Question preparation was cancelled.");
      this.changed(updated);
    };
    try {
      const questions = await this.generateQuestions({ ...room.settings, grade_level: gradeLevel }, { runner: this.runner, report });
      const updated = await this.rooms.findOneAndUpdate({ ...owned, phase_ends_at: { $gt: this.now() } }, { $set: { questions, state: "invited", generation: { step: "completed", message: "Questions validated and ready." }, phase_ends_at: new Date(this.now().getTime() + 180000), updated_at: this.now() }, $inc: { revision: 1 } }, { returnDocument: "after" });
      if (updated) this.changed(updated);
    } catch (error) {
      const updated = await this.rooms.findOneAndUpdate(owned, { $set: { state: "failed", reason: "generation_failed", generation: { step: "failed", message: error.statusCode && [502, 503].includes(error.statusCode) ? error.message : "Question generation could not finish. Retry or use trial questions." }, phase_ends_at: this.now() }, $inc: { revision: 1 } }, { returnDocument: "after" });
      if (updated) { await this.award(updated); this.changed(updated); }
    }
  }

  async load(id, uid) {
    if (!/^[a-f\d-]{36}$/i.test(String(id))) throw httpError(404, "Challenge not found.");
    const room = await this.rooms.findOne({ _id: id, participant_ids: uid });
    if (!room) throw httpError(404, "Challenge not found.");
    if (room.state === "generating" && room.host_id !== uid) throw httpError(404, "Challenge not found.");
    return room;
  }

  async transition(room, patch) {
    if (patch.state === "completed") patch = { ...patch, completed_at: this.now(), ranking_eligible: ["finished", "draw"].includes(patch.reason) || Object.values(room.scores).some((value) => value > 0) };
    const updated = await this.rooms.findOneAndUpdate({ _id: room._id, revision: room.revision, state: room.state }, { $set: { ...patch, updated_at: this.now() }, $inc: { revision: 1 } }, { returnDocument: "after" });
    if (updated) {
      this.changed(updated);
      if (TERMINAL_STATES.has(updated.state)) {
        if (updated.series_id) await this.rivalries.syncSeries(updated.series_id);
        else if (updated.state === "completed") await this.rivalries.notifyLeague(updated.league_id);
      }
    }
    return updated || await this.rooms.findOne({ _id: room._id });
  }

  async award(room) {
    for (let i = 0; i < room.rounds.length; i++) {
      const round = room.rounds[i];
      if (!round.winner_id || round.xp_awarded) continue;
      const token = `${room._id}:round:${i}`;
      // The award token and XP change are one atomic student update. A reconnect
      // repairs a room interrupted between recording the winner and awarding XP.
      await this.students.updateOne({ _id: new ObjectId(round.winner_id), challenge_awards: { $ne: token } }, { $inc: { xp: POINT_XP, challenge_points: 1 }, $addToSet: { challenge_awards: token } });
      await this.rooms.updateOne({ _id: room._id, [`rounds.${i}.winner_id`]: round.winner_id }, { $set: { [`rounds.${i}.xp_awarded`]: true } });
      round.xp_awarded = true;
    }
    if (room.state === "completed" && room.winner_id && !room.stats_awarded) {
      const token = `${room._id}:win`;
      await this.students.updateOne({ _id: new ObjectId(room.winner_id), challenge_awards: { $ne: token } }, { $inc: { challenge_wins: 1 }, $addToSet: { challenge_awards: token } });
      await this.rooms.updateOne({ _id: room._id, state: "completed" }, { $set: { stats_awarded: true } });
      room.stats_awarded = true;
    }
    if (TERMINAL_STATES.has(room.state)) await this.locks.deleteMany({ room_id: room._id });
    if (room.series_id && TERMINAL_STATES.has(room.state)) await this.rivalries.syncSeries(room.series_id);
  }

  async advance(original) {
    let room = original;
    for (let pass = 0; pass < 5 && !TERMINAL_STATES.has(room.state); pass++) {
      const now = this.now();
      const millis = now.getTime();
      let patch = null;
      if (millis >= dateMs(room.expires_at)) patch = { state: "expired", reason: "match_expired", phase_ends_at: now };
      else if (["countdown", "active", "intermission"].includes(room.state)) {
        const missing = room.participants.filter((participant) => millis - dateMs(participant.last_seen) > 60000);
        if (missing.length === 2) patch = { state: "cancelled", reason: "both_disconnected", phase_ends_at: now };
        else if (missing.length === 1) patch = { state: "completed", winner_id: room.participant_ids.find((id) => id !== missing[0].id), reason: "opponent_disconnected", phase_ends_at: now };
      }
      if (!patch && millis >= dateMs(room.phase_ends_at)) {
        if (["generating", "invited", "waiting"].includes(room.state)) patch = { state: "expired", reason: room.state === "generating" ? "generation_timeout" : room.state === "invited" ? "invitation_expired" : "ready_timeout", phase_ends_at: now };
        else if (room.state === "countdown") {
          // Start from the scheduled instant, never from a client's clock.
          const start = room.phase_ends_at;
          patch = { state: "active", [`rounds.${room.current_round}.started_at`]: start, phase_ends_at: new Date(dateMs(start) + room.settings.round_seconds * 1000) };
        } else if (room.state === "active") patch = { state: "intermission", [`rounds.${room.current_round}.ended_at`]: room.phase_ends_at, [`rounds.${room.current_round}.reason`]: "time_up", phase_ends_at: new Date(dateMs(room.phase_ends_at) + 4000) };
        else if (room.state === "intermission") {
          if (room.current_round + 1 >= room.settings.rounds) {
            const [a, b] = room.participant_ids;
            const winner = room.scores[a] === room.scores[b] ? null : room.scores[a] > room.scores[b] ? a : b;
            patch = { state: "completed", winner_id: winner, reason: winner ? "finished" : "draw", phase_ends_at: now };
          } else patch = { state: "countdown", current_round: room.current_round + 1, phase_ends_at: new Date(dateMs(room.phase_ends_at) + 3000) };
        }
      }
      if (!patch) break;
      room = await this.transition(room, patch);
    }
    await this.award(room);
    return room;
  }

  async touch(room, uid) {
    const index = room.participants.findIndex((participant) => participant.id === uid);
    const now = this.now();
    if (index >= 0 && !TERMINAL_STATES.has(room.state)) {
      await this.rooms.updateOne({ _id: room._id, participant_ids: uid }, { $set: { [`participants.${index}.last_seen`]: now } });
      room.participants[index].last_seen = now;
    }
    return room;
  }

  async get(user, id, { touch = true } = {}) {
    const uid = identity(user);
    let room = await this.load(id, uid);
    // Expiry is checked before presence is refreshed: a reconnect cannot undo a forfeit.
    room = await this.advance(room);
    if (touch) room = await this.touch(room, uid);
    return this.decorate(this.view(room, uid));
  }

  async list(user) {
    const uid = identity(user);
    const [rooms, invitations] = await Promise.all([
      this.rooms.find({ participant_ids: uid }).sort({ created_at: -1 }).limit(40).toArray(),
      this.rivalries.leagues.aggregate([{ $match: { state: "active", member_ids: uid, members: { $elemMatch: { id: uid, status: "invited" } } } }, { $facet: { invitations: [{ $sort: { created_at: -1 } }, { $limit: 5 }, { $project: { name: 1, owner_id: 1, members: 1 } }], total: [{ $count: "count" }] } }]).toArray(),
    ]);
    const items = [];
    for (const room of rooms) {
      if (room.state === "generating" && room.host_id !== uid) continue;
      items.push(this.view(await this.advance(room), uid, false));
    }
    return { challenges: items, league_invitations: (invitations[0]?.invitations || []).map((league) => ({ id: league._id, name: league.name, owner_name: league.members.find((member) => member.id === league.owner_id)?.name || "Your friend" })), league_invitation_count: invitations[0]?.total[0]?.count || 0, server_time: this.now().toISOString() };
  }

  view(room, uid, detail = true) {
    const round = room.rounds[room.current_round];
    const visibleQuestion = ["active", "intermission", "completed"].includes(room.state) && Boolean(round.started_at);
    const reveal = room.state === "intermission" || TERMINAL_STATES.has(room.state);
    return {
      id: room._id, revision: room.revision, state: room.state, host_id: room.host_id, invitee_id: room.invitee_id, me_id: uid,
      participants: room.participants.map(({ last_seen, ...participant }) => ({ ...participant, online: this.now().getTime() - dateMs(last_seen) < 20000 })),
      settings: { ...room.settings, format: room.settings.format || "single" }, scores: room.scores, current_round: room.current_round, winner_id: room.winner_id, reason: room.reason,
      series_id: room.series_id || null, series_game: room.series_game || null, league_id: room.league_id || null, league_name: room.league_name || null,
      created_at: room.created_at, phase_ends_at: room.phase_ends_at, server_time: this.now().toISOString(), xp_earned: (room.scores[uid] || 0) * POINT_XP,
      generation: room.generation || null,
      ...(detail ? {
        question: visibleQuestion ? publicQuestion(room.questions[room.current_round], reveal) : null,
        my_answer: round.answers[uid] || null, my_submission: round.submissions[uid] || null, my_attempts: round.attempts[uid] || 0,
        round_winner_id: round.winner_id, round_reason: round.reason || null,
        round_results: room.rounds.map((item, index) => ({ index, winner_id: item.winner_id, started_at: item.started_at, ended_at: item.ended_at, reason: item.reason || null, ...(item.ended_at ? { question: publicQuestion(room.questions[index], true) } : {}) })),
      } : {}),
    };
  }

  async decorate(view) {
    if (!view.series_id) return view;
    const series = await this.rivalries.loadSeries(view.series_id, view.me_id);
    const visible = await this.rivalries.visibleSeries(series, view.me_id);
    return visible ? { ...view, series: visible } : view;
  }

  async respond(user, id, action, attempt = 0) {
    const uid = identity(user);
    let room = await this.advance(await this.load(id, uid));
    if (TERMINAL_STATES.has(room.state)) return this.decorate(this.view(room, uid));
    if (action === "accept") {
      if (uid !== room.invitee_id) throw httpError(403, "Only the invited friend can accept.");
      if (room.state !== "invited") return this.decorate(this.view(room, uid));
      const student = await this.students.findOne({ _id: new ObjectId(uid) });
      if (!(student?.friends || []).some((friend) => String(friend) === room.host_id)) throw httpError(403, "This invitation requires an accepted friendship.");
      const otherOpen = await this.rooms.find({ participant_ids: uid, _id: { $ne: room._id }, state: { $nin: [...TERMINAL_STATES] } }).limit(20).toArray();
      for (const open of otherOpen) await this.advance(open);
      await this.acquireLock(uid, room._id, room.expires_at);
      const updated = await this.transition(room, { state: "waiting", phase_ends_at: new Date(this.now().getTime() + 180000) });
      if (TERMINAL_STATES.has(updated.state)) await this.locks.deleteOne({ _id: uid, room_id: room._id });
      room = updated;
    } else if (action === "decline") {
      if (uid !== room.invitee_id || room.state !== "invited") throw httpError(409, "Only a pending received invitation can be declined.");
      room = await this.transition(room, { state: "declined", reason: "invitation_declined", phase_ends_at: this.now() });
    } else if (action === "cancel") {
      if (uid !== room.host_id || !["generating", "invited", "waiting"].includes(room.state)) throw httpError(409, "Only an unstarted challenge can be cancelled.");
      room = await this.transition(room, { state: "cancelled", reason: "host_cancelled", phase_ends_at: this.now() });
    } else if (action === "leave") {
      const active = ["countdown", "active", "intermission"].includes(room.state);
      room = await this.transition(room, { state: active ? "completed" : "cancelled", winner_id: active ? room.participant_ids.find((id) => id !== uid) : null, reason: active ? "forfeit" : "player_left", phase_ends_at: this.now() });
    } else if (action === "ready") {
      if (room.state !== "waiting") return this.decorate(this.view(room, uid));
      const index = room.participants.findIndex((participant) => participant.id === uid);
      await this.rooms.updateOne({ _id: room._id, state: "waiting" }, { $set: { [`participants.${index}.ready`]: true, [`participants.${index}.last_seen`]: this.now(), updated_at: this.now() }, $inc: { revision: 1 } });
      room = await this.load(id, uid);
      this.changed(room);
      if (room.state === "waiting" && room.participants.every((participant) => participant.ready)) room = await this.transition(room, { state: "countdown", phase_ends_at: new Date(this.now().getTime() + 3000) });
    } else throw httpError(400, "Unknown challenge action.");
    if (["leave", "cancel", "decline"].includes(action) && !TERMINAL_STATES.has(room.state)) {
      if (attempt < 3) return this.respond(user, id, action, attempt + 1);
      throw httpError(409, "The room changed while updating. Please try again.");
    }
    await this.award(room);
    return this.decorate(this.view(room, uid));
  }

  async closeRound(room, winnerId = null, reason = "correct", { filter = {}, set = {} } = {}) {
    const now = this.now();
    const roundIndex = room.current_round;
    const updated = await this.rooms.findOneAndUpdate({ _id: room._id, state: "active", current_round: roundIndex, phase_ends_at: { $gt: now }, [`rounds.${roundIndex}.winner_id`]: null, ...filter }, {
      $set: { state: "intermission", [`rounds.${roundIndex}.winner_id`]: winnerId, [`rounds.${roundIndex}.ended_at`]: now, [`rounds.${roundIndex}.reason`]: reason, phase_ends_at: new Date(now.getTime() + 4000), updated_at: now, ...set },
      $inc: { revision: 1, ...(winnerId ? { [`scores.${winnerId}`]: 1 } : {}) },
    }, { returnDocument: "after" });
    if (updated) { await this.award(updated); this.changed(updated); }
    return updated || await this.rooms.findOne({ _id: room._id });
  }

  async submit(user, id, body, { practice = false } = {}) {
    const uid = identity(user);
    const input = validate(submitSchema, body);
    let room = await this.advance(await this.load(id, uid));
    room = await this.touch(room, uid);
    const index = room.current_round;
    const question = room.questions[index];
    if (room.state !== "active" || !question || question.id !== input.question_id) throw httpError(409, "This round has ended or has not started. Your room will update automatically.");
    if (question.type === "mcq") {
      if (practice || input.option_index === undefined || input.code !== undefined) throw httpError(400, "Choose one of the four answers.");
      if (room.rounds[index].answers[uid]) return { room: await this.decorate(this.view(room, uid)), evaluation: room.rounds[index].answers[uid] };
      const answer = { option_index: input.option_index, passed: input.option_index === question.correct_index, received_at: this.now() };
      // Record a correct answer and claim its point together. A delayed database
      // response cannot let a later correct answer overtake the recorded one.
      room = await this.rooms.findOneAndUpdate({ _id: id, state: "active", current_round: index, phase_ends_at: { $gt: answer.received_at }, [`rounds.${index}.answers.${uid}`]: { $exists: false } }, {
        $set: { [`rounds.${index}.answers.${uid}`]: answer, updated_at: answer.received_at, ...(answer.passed ? { state: "intermission", [`rounds.${index}.winner_id`]: uid, [`rounds.${index}.ended_at`]: answer.received_at, [`rounds.${index}.reason`]: "correct", phase_ends_at: new Date(answer.received_at.getTime() + 4000) } : {}) },
        $inc: { revision: 1, ...(answer.passed ? { [`scores.${uid}`]: 1 } : {}) },
      }, { returnDocument: "after" });
      if (!room) return { room: await this.get(user, id), evaluation: null };
      if (answer.passed) await this.award(room);
      else if (room.participant_ids.every((id) => room.rounds[index].answers[id] && !room.rounds[index].answers[id].passed)) room = await this.closeRound(room, null, "both_incorrect");
      this.changed(room);
      return { room: await this.decorate(this.view(room, uid)), evaluation: answer };
    }
    if (!input.code?.trim() || input.option_index !== undefined) throw httpError(400, "Write your solution before running it.");
    if (practice) {
      const evaluation = await this.runner({ code: input.code, language: room.settings.language, tests: question.tests.filter((test) => test.public) });
      return { room: await this.get(user, id), evaluation };
    }
    const previous = room.rounds[index].submissions[uid];
    if (previous?.request_id === input.request_id) return { room: await this.decorate(this.view(room, uid)), evaluation: previous.evaluation || null };
    if ((room.rounds[index].attempts[uid] || 0) >= 10) throw httpError(429, "You have used all ten submissions for this round.");
    const claimed = await this.rooms.findOneAndUpdate({ _id: id, state: "active", current_round: index, phase_ends_at: { $gt: this.now() }, [`rounds.${index}.submissions.${uid}.status`]: { $ne: "running" }, [`rounds.${index}.attempts.${uid}`]: { $not: { $gte: 10 } } }, { $set: { [`rounds.${index}.submissions.${uid}`]: { request_id: input.request_id, status: "running", received_at: this.now() }, updated_at: this.now() }, $inc: { revision: 1, [`rounds.${index}.attempts.${uid}`]: 1 } }, { returnDocument: "after" });
    if (!claimed) throw httpError(409, "Your previous submission is still running, or the round has ended.");
    this.changed(claimed);
    let evaluation;
    try { evaluation = await this.runner({ code: input.code, language: room.settings.language, tests: question.tests }); }
    catch (error) {
      await this.rooms.updateOne({ _id: id, [`rounds.${index}.submissions.${uid}.request_id`]: input.request_id }, { $set: { [`rounds.${index}.submissions.${uid}.status`]: "error", [`rounds.${index}.submissions.${uid}.error`]: error.message }, $inc: { revision: 1, [`rounds.${index}.attempts.${uid}`]: -1 } });
      this.changed(claimed);
      throw error;
    }
    // A result from an earlier round, an expired deadline, or a forfeited room can
    // never win. Persist the first passing completion and its point atomically.
    const completionFilter = { [`rounds.${index}.submissions.${uid}.request_id`]: input.request_id, [`rounds.${index}.submissions.${uid}.status`]: "running" };
    const completion = { [`rounds.${index}.submissions.${uid}.status`]: "finished", [`rounds.${index}.submissions.${uid}.evaluation`]: evaluation };
    if (evaluation.passed) await this.closeRound(claimed, uid, "correct", { filter: completionFilter, set: completion });
    // Keep losing, late and incorrect evaluations available to their author.
    await this.rooms.updateOne({ _id: id, ...completionFilter }, { $set: completion, $inc: { revision: 1 } });
    room = await this.advance(await this.load(id, uid));
    this.changed(room);
    return { room: await this.decorate(this.view(room, uid)), evaluation };
  }
}

export default new ChallengesService();
