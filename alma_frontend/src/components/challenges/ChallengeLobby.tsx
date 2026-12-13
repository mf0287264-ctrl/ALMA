"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Bug, Check, Code2, FlaskConical, History, Loader2, Plus, Sparkles, Swords, Trophy, Users, Zap } from "lucide-react";
import api from "@/services/api";
import { apiError } from "@/lib/api-error";
import { useLiveChallenges } from "@/app/_Context/LiveChallengeContext";
import type { ChallengeCatalog, ChallengeRoom, RivalryLeague } from "@/types/Challenge.type";
import { challengeSchema, type ChallengeInput } from "./challenge.schema";
import { actionButton, ChallengeError, ConnectionPill, languageName, quietButton, stateName, terminalChallenge } from "./ChallengeUI";
import WeeklyRivalryPanel from "./WeeklyRivalryPanel";

const fieldClass = "w-full rounded-xl border border-[#dce8e2] bg-[#fafcf9] px-3 py-3 text-sm font-semibold text-[#10292e] outline-none focus:border-[#118a80] focus:ring-2 focus:ring-[#118a80]/15 disabled:opacity-50";

export default function ChallengeLobby() {
  const router = useRouter();
  const search = useSearchParams();
  const preselected = search.get("friend") || "";
  const feed = useLiveChallenges();
  const [catalog, setCatalog] = useState<ChallengeCatalog | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<ChallengeInput>({ friend_id: preselected, mode: "mcq", language: "python", topic: "mixed", difficulty: "adaptive", rounds: 5, source: "trial", format: "single" });

  const loadCatalog = useCallback(async () => {
    try {
      const response = await api.get<{ data: ChallengeCatalog }>("/challenges/catalog");
      setCatalog(response.data.data);
      setCatalogError(null);
    } catch (err) { setCatalogError(apiError(err, "Could not load your friends and challenge topics.")); }
  }, []);
  useEffect(() => { let active = true; queueMicrotask(() => { if (active) void loadCatalog(); }); return () => { active = false; }; }, [loadCatalog]);
  const rooms = feed.data?.challenges || [];
  const openRooms = rooms.filter((room) => !terminalChallenge(room.state));
  const recent = rooms.filter((room) => terminalChallenge(room.state)).slice(0, 6);
  const occupied = openRooms.some((room) => room.host_id === room.me_id || room.state !== "invited");
  const friend = catalog?.friends.find((item) => item.id === form.friend_id);
  const languages = form.mode !== "mcq" ? catalog?.coding_languages || ["javascript"] : catalog?.mcq_languages || ["python", "javascript"];
  const selectedLeague = catalog?.leagues?.find((league) => league.id === form.league_id);
  const opponents = selectedLeague ? catalog?.friends.filter((friend) => selectedLeague.member_ids.includes(friend.id)) || [] : catalog?.friends || [];
  const changeMode = (mode: ChallengeInput["mode"]) => setForm((previous) => ({ ...previous, mode, language: mode !== "mcq" && !catalog?.coding_languages.includes(previous.language) ? catalog?.coding_languages[0] || "javascript" : previous.language }));
  const chooseLeague = (league: RivalryLeague) => {
    const ids = league.members.filter((member) => member.status === "accepted").map((member) => member.id);
    setForm((previous) => ({ ...previous, league_id: league.id, format: "best_of_three", friend_id: ids.includes(previous.friend_id) ? previous.friend_id : catalog?.friends.find((friend) => ids.includes(friend.id))?.id || "" }));
    document.getElementById("challenge-friend")?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = challengeSchema.safeParse(form);
    if (!parsed.success) { setError(parsed.error.issues[0].message); return; }
    setBusy(true); setError(null);
    try {
      const payload = { ...parsed.data };
      if (!catalog?.rivalries_available) { delete payload.format; delete payload.league_id; }
      const response = await api.post<{ data: ChallengeRoom }>("/challenges", payload);
      feed.refresh();
      router.push(`/compete/challenges/${response.data.data.id}`);
    } catch (err) { setError(apiError(err, "Could not send your challenge. Please try again.")); }
    finally { setBusy(false); }
  };

  return <section aria-label="Live programming challenges" className="mb-12 space-y-6">
    <div className="relative isolate overflow-hidden rounded-[28px] bg-[#0f5953] p-6 text-white sm:p-8">
      <div aria-hidden className="pointer-events-none absolute -right-16 -top-24 h-80 w-80 rounded-full border-[45px] border-white/[0.04]" />
      <div className="relative flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-xl">
          <span className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[10px] font-black uppercase tracking-[0.18em]"><span className="h-1.5 w-1.5 rounded-full bg-[#ffc36b]" /> Your next friendly rivalry</span>
          <h2 className="text-2xl font-black tracking-tight sm:text-3xl">Two minds. One live challenge.</h2>
          <p className="mt-3 text-sm leading-relaxed text-[#d8eee7]">Invite a friend, meet in the ready room, and race through programming questions together. The first correct answer wins the round.</p>
          <div className="mt-5 flex flex-wrap gap-4 text-xs font-bold text-[#eff9f3]">
            <span className="flex items-center gap-1.5"><Users className="h-4 w-4 text-[#ffbc55]" /> 1 vs 1</span>
            <span className="flex items-center gap-1.5"><Zap className="h-4 w-4 text-[#ffbc55]" /> 1 point + 10 XP per round</span>
            <span className="flex items-center gap-1.5"><Check className="h-4 w-4 text-[#ffbc55]" /> Same questions. Shared timer.</span>
          </div>
        </div>
        <span aria-hidden className="hidden rounded-3xl border border-white/15 bg-white/5 p-6 sm:block"><Swords className="h-14 w-14 text-[#ffbc55]" strokeWidth={1.4} /></span>
      </div>
    </div>

    <div className="grid gap-6 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <form onSubmit={(event) => void create(event)} className="rounded-3xl border border-[#e0e9e1] bg-white p-5 shadow-xs sm:p-7">
        <div className="mb-5 flex items-center gap-3"><span className="rounded-xl bg-[#fff1d9] p-2.5 text-[#b96c07]"><Plus className="h-5 w-5" /></span><div><h3 className="text-lg font-extrabold text-[#10292e]">Challenge a friend</h3><p className="text-xs text-[#607274]">Make the match yours.</p></div></div>
        {catalogError && <div className="mb-4"><ChallengeError message={catalogError} retry={() => void loadCatalog()} /></div>}
        {!catalog && !catalogError && <p role="status" className="mb-4 flex items-center gap-2 text-sm text-[#607274]"><Loader2 className="h-4 w-4 animate-spin" /> Loading challenge options…</p>}
        {catalog?.friends.length === 0 && <div className="mb-5 rounded-2xl bg-[#f4f8f4] p-4 text-sm text-[#607274]">Add a friend to start your first live match. <Link href="/friends" className="font-extrabold text-[#0f776e] underline underline-offset-4">Find friends</Link></div>}

        <fieldset disabled={busy || !catalog} className="space-y-5 disabled:opacity-75">
          <div className="grid gap-3 sm:grid-cols-3" role="group" aria-label="Challenge mode">
            {([{ mode: "mcq", icon: Zap, title: "Quick-answer MCQ", text: "Think, choose, race." }, { mode: "coding", icon: Code2, title: "Live coding", text: "Write, test, submit." }, ...(catalog?.modes?.includes("bug_hunt") ? [{ mode: "bug_hunt", icon: Bug, title: "Bug Hunt", text: "Find, repair, race." } as const] : [])] as const).map((item) => <button key={item.mode} type="button" aria-pressed={form.mode === item.mode} onClick={() => changeMode(item.mode)} className={`cursor-pointer rounded-2xl border-2 p-3.5 text-left transition-colors ${form.mode === item.mode ? "border-[#118a80] bg-[#edf8f3]" : "border-[#e8eee8] bg-[#fafcf9] hover:border-[#bacfc3]"}`}><item.icon className={`mb-2 h-5 w-5 ${form.mode === item.mode ? "text-[#0f776e]" : "text-[#607274]"}`} /><span className="block text-sm font-extrabold text-[#10292e]">{item.title}</span><span className="mt-1 block text-[11px] text-[#607274]">{item.text}</span></button>)}
          </div>
          <div><label htmlFor="challenge-friend" className="mb-2 block text-xs font-extrabold text-[#365450]">Your opponent</label><select id="challenge-friend" value={form.friend_id} onChange={(event) => setForm({ ...form, friend_id: event.target.value })} className={fieldClass} required><option value="">Choose a friend</option>{opponents.map((item) => <option key={item.id} value={item.id}>{item.name}{item.student_code ? ` · ${item.student_code}` : ""}</option>)}</select>{selectedLeague && !opponents.length && <p className="mt-2 text-xs text-[#936117]">A friend must accept this league before you can invite them to a ranked match.</p>}</div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div><label htmlFor="challenge-topic" className="mb-2 block text-xs font-extrabold text-[#365450]">Topic</label><select id="challenge-topic" value={form.topic} onChange={(event) => setForm({ ...form, topic: event.target.value as ChallengeInput["topic"] })} className={fieldClass}>{catalog?.topics.map((topic) => <option key={topic.id} value={topic.id}>{topic.title}</option>)}</select></div>
            <div><label htmlFor="challenge-language" className="mb-2 block text-xs font-extrabold text-[#365450]">Programming language</label><select id="challenge-language" value={form.language} onChange={(event) => setForm({ ...form, language: event.target.value as ChallengeInput["language"] })} className={fieldClass}>{languages.map((language) => <option key={language} value={language}>{languageName(language)}</option>)}</select></div>
            <div><label htmlFor="challenge-difficulty" className="mb-2 block text-xs font-extrabold text-[#365450]">Difficulty</label><select id="challenge-difficulty" value={form.difficulty} onChange={(event) => setForm({ ...form, difficulty: event.target.value as ChallengeInput["difficulty"] })} className={fieldClass}><option value="adaptive">Adaptive · {friend?.recommended_difficulty || catalog?.recommended_difficulty || "easy"}</option><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select></div>
            <div><label htmlFor="challenge-rounds" className="mb-2 block text-xs font-extrabold text-[#365450]">Number of rounds</label><select id="challenge-rounds" value={form.rounds} onChange={(event) => setForm({ ...form, rounds: Number(event.target.value) as 3 | 5 | 7 })} className={fieldClass}><option value={3}>3 rounds · a quick match</option><option value={5}>5 rounds · the classic</option><option value={7}>7 rounds · the long game</option></select></div>
          </div>
          {catalog?.rivalries_available && <div className="grid gap-4 sm:grid-cols-2"><div><label htmlFor="challenge-format" className="mb-2 block text-xs font-extrabold text-[#365450]">Match format</label><select id="challenge-format" value={form.format || "single"} onChange={(event) => setForm({ ...form, format: event.target.value as ChallengeInput["format"] })} className={fieldClass}><option value="single">Single match</option><option value="best_of_three">Best of three matches</option></select></div><div><label htmlFor="challenge-league" className="mb-2 block text-xs font-extrabold text-[#365450]">Weekly league</label><select id="challenge-league" value={form.league_id || ""} onChange={(event) => setForm({ ...form, league_id: event.target.value || undefined, friend_id: "" })} className={fieldClass}><option value="">Friendly match · unranked</option>{catalog.leagues?.map((league) => <option key={league.id} value={league.id}>{league.name}</option>)}</select></div></div>}
          <div><span className="mb-2 block text-xs font-extrabold text-[#365450]">Question set</span><div className="flex flex-wrap gap-2" role="group" aria-label="Question source"><button type="button" aria-pressed={form.source === "trial"} onClick={() => setForm({ ...form, source: "trial" })} className={`${quietButton} ${form.source === "trial" ? "border-[#118a80] bg-[#edf8f3]" : ""}`}><FlaskConical className="h-4 w-4" /> Static trial</button><button type="button" aria-pressed={form.source === "ai"} disabled={!catalog?.ai_available} onClick={() => setForm({ ...form, source: "ai" })} className={`${quietButton} ${form.source === "ai" ? "border-[#118a80] bg-[#edf8f3]" : ""}`}><Sparkles className="h-4 w-4" /> AI questions</button></div><p className="mt-2 text-[11px] leading-relaxed text-[#607274]">{form.source === "ai" ? "Fresh questions are prepared and checked before your friend receives the invitation." : "Trial questions are ready now. AI questions become available when the generator is connected."}</p></div>
        </fieldset>
        <p className="mt-4 rounded-xl bg-[#f5f8f3] p-3 text-xs leading-relaxed text-[#526b62]">{form.mode === "mcq" ? "45 seconds per round. You get one answer: the first correct choice wins." : form.mode === "bug_hunt" ? "Repair the broken starter code. Run the examples, then submit: the first repair to pass every sandbox test wins." : "Write a solution and run the examples. The first submission to pass every sandbox test wins. Up to 10 submissions per round."} {form.difficulty === "adaptive" && "Adaptive difficulty uses both players’ current learning experience."}{form.format === "best_of_three" && " Up to three matches: two match wins finish the series early; a tied series remains a draw."}</p>
        {occupied && <p role="status" className="mt-4 text-xs font-bold text-[#926014]">You have an open challenge. Finish or cancel it to create another.</p>}
        {error && <div className="mt-4"><ChallengeError message={error} /></div>}
        <button type="submit" disabled={busy || !opponents.some((friend) => friend.id === form.friend_id) || occupied} className={`${actionButton} mt-5 w-full`}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Swords className="h-4 w-4" />}{busy ? "Creating your challenge…" : form.source === "ai" ? "Prepare AI challenge" : "Send challenge"}<ArrowRight className="h-4 w-4" /></button>
      </form>

      <div className="space-y-5">
        <div className="rounded-3xl border border-[#e0e9e1] bg-white p-5 shadow-xs sm:p-6"><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h3 className="flex items-center gap-2 text-base font-extrabold text-[#10292e]"><Swords className="h-4 w-4 text-[#118a80]" /> Your live matches {openRooms.length > 0 && <span className="rounded-full bg-[#e6f5f2] px-2 py-0.5 text-xs text-[#118a80]">{openRooms.length}</span>}</h3><ConnectionPill connection={feed.connection} /></div>
          {feed.error && <div className="mb-4"><ChallengeError message={feed.error} retry={feed.refresh} /></div>}
          {!feed.data && !feed.error ? <p role="status" className="py-8 text-center text-sm text-[#607274]">Connecting to your live matches…</p> : openRooms.length ? <div className="space-y-3">{openRooms.map((room) => <ChallengeCard key={room.id} room={room} />)}</div> : <div className="rounded-2xl border border-dashed border-[#d3e4d7] bg-[#fafcf9] px-5 py-8 text-center"><Swords className="mx-auto mb-3 h-8 w-8 text-[#a7bfb3]" /><p className="text-sm font-bold text-[#365450]">Your next match starts here</p><p className="mt-1 text-xs leading-relaxed text-[#607274]">Send an invitation or wait for a friend to challenge you. Incoming invitations appear live.</p></div>}
        </div>
        <div className="rounded-3xl border border-[#e0e9e1] bg-white p-5 shadow-xs sm:p-6"><h3 className="mb-4 flex items-center gap-2 text-base font-extrabold text-[#10292e]"><History className="h-4 w-4 text-[#118a80]" /> Recent matches</h3>{recent.length ? <div className="space-y-3">{recent.map((room) => <ChallengeCard key={room.id} room={room} />)}</div> : <p className="py-4 text-sm leading-relaxed text-[#607274]">Your results and earned XP will appear here after your first match.</p>}</div>
        <div className="flex gap-3 rounded-2xl border border-[#f0dfb6] bg-[#fff3dc] p-5"><Trophy className="mt-0.5 h-5 w-5 shrink-0 text-[#ad710b]" /><p className="text-xs leading-relaxed text-[#755c36]">Fast is good. Correct is better. Both players see the same task, and the server decides the winner. Your earned XP counts toward the leaderboard below.</p></div>
      </div>
    </div>
    {catalog?.rivalries_available && <WeeklyRivalryPanel catalog={catalog} chooseLeague={chooseLeague} catalogChanged={loadCatalog} />}
  </section>;
}

function ChallengeCard({ room }: { room: ChallengeRoom }) {
  const friend = room.participants.find((person) => person.id !== room.me_id);
  const finished = terminalChallenge(room.state);
  return <Link href={`/compete/challenges/${room.id}`} className="group flex items-center gap-3 rounded-2xl border border-[#e1ebe3] bg-[#fafcf9] p-4 transition-colors hover:border-[#118a80] hover:bg-[#f2f8f1]">
    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${room.state === "completed" && room.winner_id === room.me_id ? "bg-[#fff0cf] text-[#ae6e0d]" : "bg-[#e6f2ec] text-[#118a80]"}`}>{room.state === "generating" ? <Loader2 className="h-4 w-4 animate-spin" /> : room.settings.mode === "bug_hunt" ? <Bug className="h-5 w-5" /> : room.settings.mode === "coding" ? <Code2 className="h-5 w-5" /> : <Zap className="h-5 w-5" />}</span>
    <div className="min-w-0 flex-1"><p className="truncate text-sm font-extrabold text-[#10292e]">You vs. {friend?.name || "your friend"}</p><p className="mt-1 text-[11px] text-[#607274]">{languageName(room.settings.language)} · {room.settings.rounds} rounds · {room.settings.source === "ai" ? "AI questions" : "Trial"}</p><p className="mt-1 text-xs font-bold text-[#118a80]">{room.state === "invited" && room.invitee_id === room.me_id ? "Invited you · open to accept" : stateName[room.state]}</p></div>
    <div className="shrink-0 text-right">{finished && room.state === "completed" ? <><p className="text-lg font-black text-[#10292e]">{room.scores[room.me_id]} : {friend ? room.scores[friend.id] : 0}</p><p className="text-[10px] font-bold text-[#118a80]">+{room.xp_earned} XP</p></> : <ArrowRight className="h-4 w-4 text-[#118a80] transition-transform group-hover:translate-x-0.5" />}</div>
  </Link>;
}
