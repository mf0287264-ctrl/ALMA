import { randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { httpError } from "../../Security/input.js";

const uuid = /^[a-f\d-]{36}$/i;
const accountId = z.string().regex(/^[a-f\d]{24}$/i);
const leagueInput = z.object({ name: z.string().trim().min(3).max(60), friend_ids: z.array(accountId).min(1).max(7) }).strict();
const terminal = new Set(["completed", "cancelled", "declined", "expired", "failed"]);
const millis = (value) => new Date(value || 0).getTime();
const person = (student, status) => ({ id: String(student._id), name: `${student.first_name || ""} ${student.last_name || ""}`.trim() || "Classmate", student_code: student.student_code || null, status });
const uidOf = (user) => {
  if (user?.role !== "student" || !ObjectId.isValid(String(user._id))) throw httpError(403, "Weekly rivalries are available to students.");
  return String(user._id);
};
const rankable = (room) => room.state === "completed" && (["finished", "draw"].includes(room.reason) || Object.values(room.scores).some((value) => value > 0));
async function inBatches(items, work) {
  const results = [];
  for (let index = 0; index < items.length; index += 4) results.push(...await Promise.all(items.slice(index, index + 4).map(work)));
  return results;
}

/** Monday-to-Monday UTC seasons are derived from the server clock; no reset job. */
export function rivalryWeek(now, requested) {
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() - (start.getUTCDay() + 6) % 7);
  const current = new Date(start);
  if (requested) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(requested)) throw httpError(400, "Choose a valid rivalry week.");
    const selected = new Date(`${requested}T00:00:00.000Z`);
    if (!Number.isFinite(selected.getTime()) || selected.toISOString().slice(0, 10) !== requested || selected.getUTCDay() !== 1 || selected > current || current - selected > 12 * 7 * 86400000) throw httpError(400, "Choose a Monday within the last twelve weeks.");
    start.setTime(selected.getTime());
  }
  return { key: start.toISOString().slice(0, 10), current_key: current.toISOString().slice(0, 10), starts_at: start, ends_at: new Date(start.getTime() + 7 * 86400000), previous_key: new Date(start.getTime() - 7 * 86400000).toISOString().slice(0, 10) };
}

export class RivalriesService {
  constructor(challenges) { this.challenges = challenges; }
  get database() { return this.challenges.database; }
  get leagues() { return this.database.collection("challenge_leagues"); }
  get series() { return this.database.collection("challenge_series"); }
  now() { return this.challenges.now(); }
  changed(ids) { this.challenges.events.emit("change", ids); }

  async leagueOptions(uid) {
    const leagues = await this.leagues.find({ state: "active", members: { $elemMatch: { id: uid, status: "accepted" } } }, { projection: { name: 1, members: 1 } }).sort({ created_at: -1 }).limit(20).toArray();
    return leagues.map((league) => ({ id: league._id, name: league.name, member_ids: league.members.filter((member) => member.status === "accepted").map((member) => member.id) }));
  }

  async createLeague(user, body) {
    const uid = uidOf(user), parsed = leagueInput.safeParse(body);
    if (!parsed.success) throw httpError(400, parsed.error.issues[0]?.message || "Invalid league request.");
    const input = parsed.data;
    if (new Set(input.friend_ids).size !== input.friend_ids.length || input.friend_ids.includes(uid)) throw httpError(400, "Choose different friends for your league.");
    if (await this.leagues.countDocuments({ owner_id: uid, state: "active" }) >= 5) throw httpError(409, "You can own five active leagues. Archive one before creating another.");
    const [student, friends] = await Promise.all([
      this.challenges.students.findOne({ _id: new ObjectId(uid) }),
      this.challenges.students.find({ _id: { $in: input.friend_ids.map((id) => new ObjectId(id)) }, is_active: { $ne: false } }, { projection: { first_name: 1, last_name: 1, student_code: 1, friends: 1 } }).toArray(),
    ]);
    if (!student || friends.length !== input.friend_ids.length || friends.some((friend) => !(student.friends || []).some((id) => String(id) === String(friend._id)) || !(friend.friends || []).some((id) => String(id) === uid))) throw httpError(403, "Invite accepted friends to your private league.");
    const now = this.now();
    const league = { _id: randomUUID(), name: input.name, owner_id: uid, state: "active", revision: 1, members: [person(student, "accepted"), ...friends.map((friend) => person(friend, "invited"))], member_ids: [uid, ...input.friend_ids], created_at: now, updated_at: now };
    await this.leagues.insertOne(league);
    this.changed(league.member_ids);
    return this.leagueView(league, uid);
  }

  async loadLeague(id, uid) {
    if (!uuid.test(String(id))) throw httpError(404, "League not found.");
    const league = await this.leagues.findOne({ _id: id, member_ids: uid });
    if (!league) throw httpError(404, "League not found.");
    return league;
  }

  async respondLeague(user, id, action) {
    const uid = uidOf(user), league = await this.loadLeague(id, uid);
    if (league.state !== "active") throw httpError(409, "This league has been archived.");
    if (action === "archive") {
      if (league.owner_id !== uid) throw httpError(403, "Only the league owner can archive it.");
      await this.leagues.updateOne({ _id: id, owner_id: uid, state: "active" }, { $set: { state: "archived", updated_at: this.now() }, $inc: { revision: 1 } });
    } else if (["accept", "decline"].includes(action)) {
      const index = league.members.findIndex((member) => member.id === uid);
      if (league.members[index].status !== "invited") return this.leagueView(league, uid);
      if (action === "accept" && await this.leagues.countDocuments({ state: "active", members: { $elemMatch: { id: uid, status: "accepted" } } }) >= 20) throw httpError(409, "You are already in twenty active leagues.");
      await this.leagues.updateOne({ _id: id, state: "active", [`members.${index}.status`]: "invited" }, { $set: { [`members.${index}.status`]: action === "accept" ? "accepted" : "declined", updated_at: this.now() }, $inc: { revision: 1 } });
    } else throw httpError(400, "Unknown league action.");
    this.changed(league.member_ids);
    return this.leagueView(await this.loadLeague(id, uid), uid);
  }

  async requireLeague(id, participants, allowArchived = false) {
    if (!id) return null;
    const league = await this.loadLeague(id, participants[0]);
    if ((!allowArchived && league.state !== "active") || participants.some((uid) => !league.members.some((member) => member.id === uid && member.status === "accepted"))) throw httpError(403, "Both friends must accept this league before playing a ranked match.");
    return league;
  }

  leagueView(league, uid) {
    return { id: league._id, name: league.name, state: league.state, owner_id: league.owner_id, me_id: uid, my_status: league.members.find((member) => member.id === uid)?.status, members: league.members, created_at: league.created_at, rules: { win_points: 3, draw_points: 1, opponent_limit: 3 } };
  }

  async standings(league, week) {
    const ids = league.members.filter((member) => member.status === "accepted").map((member) => member.id);
    // Group before returning data: each opponent pair contributes at most three
    // entries from either collection, even when friends play many rematches.
    const pipeline = (isSeries) => [
      { $match: { league_id: league._id, state: "completed", ranking_eligible: true, completed_at: { $gte: week.starts_at, $lt: week.ends_at }, ...(isSeries ? {} : { series_id: null }), participant_ids: { $size: 2, $not: { $elemMatch: { $nin: ids } } } } },
      { $sort: { completed_at: 1, _id: 1 } },
      { $group: { _id: { a: { $cond: [{ $lt: ["$host_id", "$invitee_id"] }, "$host_id", "$invitee_id"] }, b: { $cond: [{ $lt: ["$host_id", "$invitee_id"] }, "$invitee_id", "$host_id"] } }, events: { $push: { id: "$_id", winner_id: "$winner_id", scores: isSeries ? "$round_scores" : "$scores", completed_at: "$completed_at", participant_ids: "$participant_ids" } } } },
      { $project: { events: { $slice: ["$events", 3] } } },
    ];
    const [matches, series] = await Promise.all([this.challenges.rooms.aggregate(pipeline(false)).toArray(), this.series.aggregate(pipeline(true)).toArray()]);
    const pairs = new Map();
    for (const group of [...matches, ...series]) {
      const key = `${group._id.a}:${group._id.b}`;
      pairs.set(key, [...(pairs.get(key) || []), ...group.events]);
    }
    const rows = new Map(league.members.filter((member) => member.status === "accepted").map((member) => [member.id, { id: member.id, name: member.name, student_code: member.student_code, points: 0, wins: 0, draws: 0, losses: 0, played: 0, round_points: 0, round_difference: 0 }]));
    for (const events of pairs.values()) {
      const counted = events.sort((a, b) => millis(a.completed_at) - millis(b.completed_at) || a.id.localeCompare(b.id)).slice(0, 3);
      for (const event of counted) for (const id of event.participant_ids) {
        const row = rows.get(id), opponent = event.participant_ids.find((value) => value !== id);
        if (!row || !rows.has(opponent)) continue;
        const won = event.winner_id === id, draw = !event.winner_id;
        row.points += won ? 3 : draw ? 1 : 0;
        row.wins += Number(won); row.draws += Number(draw); row.losses += Number(!won && !draw); row.played++;
        row.round_points += event.scores[id] || 0;
        row.round_difference += (event.scores[id] || 0) - (event.scores[opponent] || 0);
      }
    }
    const sorted = [...rows.values()].sort((a, b) => b.points - a.points || b.wins - a.wins || b.round_difference - a.round_difference || b.round_points - a.round_points || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    let rank = 0, previous = "";
    return sorted.map((row, index) => { const key = `${row.points}:${row.wins}:${row.round_difference}:${row.round_points}`; if (key !== previous) rank = index + 1; previous = key; return { ...row, rank }; });
  }

  async getLeague(user, id, requestedWeek) {
    const uid = uidOf(user), league = await this.loadLeague(id, uid), week = rivalryWeek(this.now(), requestedWeek);
    const accepted = league.members.some((member) => member.id === uid && member.status === "accepted");
    return { ...this.leagueView(league, uid), week, standings: accepted ? await this.standings(league, week) : [] };
  }

  async createSeries(room) {
    const now = this.now();
    await this.series.insertOne({ _id: room.series_id, revision: 1, state: "active", host_id: room.host_id, invitee_id: room.invitee_id, participant_ids: room.participant_ids, participants: room.participants.map(({ last_seen, ready, ...member }) => member), settings: room.settings, league_id: room.league_id, league_name: room.league_name, game_ids: [room._id], games: [{ id: room._id, number: 1, state: "playing", winner_id: null, scores: room.scores }], wins: { ...room.scores }, round_scores: { ...room.scores }, current_game_id: room._id, winner_id: null, reason: null, pending_game: null, ranking_eligible: false, created_at: now, updated_at: now, completed_at: null, expires_at: new Date(now.getTime() + 7 * 86400000) });
  }

  async loadSeries(id, uid) {
    if (!uuid.test(String(id))) throw httpError(404, "Rivalry series not found.");
    const series = await this.series.findOne({ _id: id, participant_ids: uid });
    if (!series) throw httpError(404, "Rivalry series not found.");
    return series;
  }

  seriesView(series, uid) {
    return { id: series._id, revision: series.revision, state: series.state, me_id: uid, participants: series.participants, settings: series.settings, league_id: series.league_id, league_name: series.league_name, game_ids: series.game_ids, games: series.games, wins: series.wins, round_scores: series.round_scores, current_game_id: series.current_game_id, winner_id: series.winner_id, reason: series.reason, preparing_next: Boolean(series.pending_game), counts_for_league: series.state === "completed" && Boolean(series.league_id) && series.ranking_eligible, next_game_ready: series.state === "active" && !series.pending_game && series.games.at(-1)?.state === "completed" && series.game_ids.length < 3, created_at: series.created_at, completed_at: series.completed_at, expires_at: series.expires_at };
  }

  async visibleSeries(series, uid) {
    if (series.settings.source !== "ai") return this.seriesView(series, uid);
    const current = await this.challenges.rooms.findOne({ _id: series.current_game_id, series_id: series._id }, { projection: { state: 1, host_id: 1 } });
    if ((!current || current.state === "generating") && (current?.host_id || series.host_id) !== uid && series.state === "active") {
      if (series.game_ids.length < 2) return null;
      const previous = { ...series, game_ids: series.game_ids.slice(0, -1), games: series.games.filter((game) => game.id !== series.current_game_id), current_game_id: series.game_ids.at(-2) };
      return { ...this.seriesView(previous, uid), preparing_next: true, next_game_ready: false };
    }
    return this.seriesView(series, uid);
  }

  async finishReservation(room, token) {
    const updated = await this.series.findOneAndUpdate({ _id: room.series_id, state: "active", "pending_game.id": room._id, ...(token ? { "pending_game.token": token } : {}) }, { $push: { game_ids: room._id }, $set: { current_game_id: room._id, pending_game: null, updated_at: this.now() }, $inc: { revision: 1 } }, { returnDocument: "after" });
    if (updated) this.changed(updated.participant_ids);
    return updated;
  }

  async resolvePending(series) {
    if (!series.pending_game) return series;
    const room = await this.challenges.rooms.findOne({ _id: series.pending_game.id, series_id: series._id });
    if (room) return await this.finishReservation(room, series.pending_game.token) || await this.series.findOne({ _id: series._id });
    if (millis(series.pending_game.expires_at) <= this.now().getTime()) {
      await this.challenges.locks.deleteOne({ _id: series.pending_game.host_id, room_id: series.pending_game.id });
      return await this.series.findOneAndUpdate({ _id: series._id, "pending_game.token": series.pending_game.token }, { $set: { pending_game: null }, $inc: { revision: 1 } }, { returnDocument: "after" }) || await this.series.findOne({ _id: series._id });
    }
    return series;
  }

  async syncSeries(id, attempt = 0) {
    let series = await this.series.findOne({ _id: id });
    if (!series || series.state !== "active") return series;
    series = await this.resolvePending(series);
    const rooms = await this.challenges.rooms.find({ _id: { $in: series.game_ids }, series_id: id }).toArray();
    const ordered = series.game_ids.map((gameId) => rooms.find((room) => room._id === gameId)).filter(Boolean);
    const done = ordered.filter((room) => room.state === "completed");
    const wins = Object.fromEntries(series.participant_ids.map((uid) => [uid, done.filter((room) => room.winner_id === uid).length]));
    const roundScores = Object.fromEntries(series.participant_ids.map((uid) => [uid, done.reduce((sum, room) => sum + (room.scores[uid] || 0), 0)]));
    const cancelled = ordered.find((room) => terminal.has(room.state) && room.state !== "completed");
    const interrupted = ordered.length === 0 && !series.pending_game && this.now().getTime() - millis(series.created_at) >= 90000;
    const expired = this.now().getTime() >= millis(series.expires_at);
    const complete = Math.max(...Object.values(wins)) >= 2 || done.length >= 3;
    const state = cancelled || interrupted ? "cancelled" : expired ? "expired" : complete ? "completed" : "active";
    const [a, b] = series.participant_ids;
    const winner = state === "completed" && wins[a] !== wins[b] ? wins[a] > wins[b] ? a : b : null;
    const games = ordered.map((room, index) => ({ id: room._id, number: index + 1, state: room.state === "completed" ? "completed" : terminal.has(room.state) ? "cancelled" : "playing", winner_id: room.winner_id, scores: room.scores }));
    const patch = { state, wins, round_scores: roundScores, games, winner_id: winner, reason: cancelled ? cancelled.reason : interrupted ? "preparation_interrupted" : expired ? "series_expired" : complete ? winner ? "finished" : "draw" : null, ranking_eligible: state === "completed" && done.every(rankable), completed_at: state === "completed" ? done.at(-1)?.completed_at || this.now() : null };
    if (Object.entries(patch).every(([key, value]) => JSON.stringify(series[key]) === JSON.stringify(value))) return series;
    const updated = await this.series.findOneAndUpdate({ _id: id, revision: series.revision, state: "active" }, { $set: { ...patch, updated_at: this.now() }, $inc: { revision: 1 } }, { returnDocument: "after" });
    if (!updated) return attempt < 3 ? this.syncSeries(id, attempt + 1) : this.series.findOne({ _id: id });
    this.changed(updated.participant_ids);
    if (interrupted) await this.challenges.locks.deleteMany({ room_id: series.current_game_id });
    if (updated.state === "completed") await this.notifyLeague(updated.league_id);
    return updated;
  }

  async notifyLeague(id) {
    if (!id) return;
    const league = await this.leagues.findOne({ _id: id }, { projection: { member_ids: 1 } });
    if (league) this.changed(league.member_ids);
  }

  async getSeries(user, id) {
    const uid = uidOf(user), series = await this.loadSeries(id, uid);
    if (series.state === "active") {
      const room = await this.challenges.rooms.findOne({ _id: series.current_game_id, participant_ids: uid });
      if (room) await this.challenges.advance(room);
    }
    const visible = await this.visibleSeries(await this.syncSeries(id), uid);
    if (!visible) throw httpError(404, "Rivalry series not found.");
    return visible;
  }

  async nextGame(user, id) {
    const uid = uidOf(user);
    await this.loadSeries(id, uid);
    let series = await this.syncSeries(id);
    if (series.state !== "active") throw httpError(409, "This best-of-three series has finished.");
    const current = await this.challenges.rooms.findOne({ _id: series.current_game_id, participant_ids: uid });
    if (current && !terminal.has(current.state)) return this.challenges.get(user, current._id);
    if (!current || current.state !== "completed" || series.game_ids.length >= 3) throw httpError(409, "Finish the current match before inviting the next rematch.");
    if (series.pending_game) throw httpError(409, "Your next rematch is being prepared. The series will update automatically.");
    const token = randomUUID(), roomId = randomUUID();
    const claimed = await this.series.findOneAndUpdate({ _id: id, revision: series.revision, state: "active", pending_game: null, current_game_id: current._id }, { $set: { pending_game: { id: roomId, token, host_id: uid, expires_at: new Date(this.now().getTime() + 90000) } }, $inc: { revision: 1 } }, { returnDocument: "after" });
    if (!claimed) throw httpError(409, "Your friend is already preparing this rematch. Refresh the series.");
    this.changed(series.participant_ids);
    try {
      return await this.challenges.create(user, { friend_id: series.participant_ids.find((value) => value !== uid), mode: series.settings.mode, language: series.settings.language, topic: series.settings.topic, difficulty: series.settings.difficulty, rounds: series.settings.rounds, source: series.settings.source, format: "best_of_three", ...(series.league_id ? { league_id: series.league_id } : {}) }, { seriesId: id, roomId, seriesGame: series.game_ids.length + 1, reservation: token, adaptive: series.settings.adaptive });
    } catch (error) {
      const existing = await this.challenges.rooms.findOne({ _id: roomId, series_id: id });
      if (existing) { await this.finishReservation(existing, token); return this.challenges.get(user, roomId); }
      await this.series.updateOne({ _id: id, "pending_game.token": token }, { $set: { pending_game: null }, $inc: { revision: 1 } });
      this.changed(series.participant_ids);
      throw error;
    }
  }

  async list(user) {
    const uid = uidOf(user), week = rivalryWeek(this.now());
    const leagues = await this.leagues.find({ member_ids: uid, $or: [{ state: "active" }, { updated_at: { $gte: new Date(this.now().getTime() - 14 * 86400000) } }] }).sort({ created_at: -1 }).limit(20).toArray();
    const series = await this.series.find({ participant_ids: uid }).sort({ created_at: -1 }).limit(12).toArray();
    const leagueViews = await inBatches(leagues, async (league) => {
      const view = this.leagueView(league, uid);
      return { ...view, week, standings: view.my_status === "accepted" ? await this.standings(league, week) : [] };
    });
    const seriesViews = await inBatches(series, async (item) => this.visibleSeries(await this.syncSeries(item._id), uid));
    return { leagues: leagueViews, series: seriesViews.filter(Boolean), week, server_time: this.now().toISOString() };
  }
}
