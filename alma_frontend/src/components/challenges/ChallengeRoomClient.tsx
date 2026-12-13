"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { ArrowLeft, Check, Clock3, Copy, Flag, Loader2, Sparkles, Swords, Trophy, Users, X, Zap } from "lucide-react";
import { toast } from "sonner";
import Sidebar from "@/components/Sidebar";
import api from "@/services/api";
import { apiError } from "@/lib/api-error";
import { useLiveChallenges } from "@/app/_Context/LiveChallengeContext";
import type { ChallengeRoom, RivalrySeries } from "@/types/Challenge.type";
import { useChallengeFeed, useChallengeTime } from "./useChallengeFeed";
import { actionButton, ChallengeError, ConnectionPill, languageName, modeName, quietButton, stateName, terminalChallenge } from "./ChallengeUI";
import ChallengeQuestion from "./ChallengeQuestion";
import RivalrySeriesPanel from "./RivalrySeriesPanel";

export default function ChallengeRoomClient({ roomId }: { roomId: string }) {
  const router = useRouter();
  const { data: session, status } = useSession();
  const feed = useChallengeFeed<ChallengeRoom>({ roomId, userId: session?.backendId, enabled: status === "authenticated" && session?.role === "student" });
  const lobby = useLiveChallenges();
  const room = feed.data;
  const { remaining, seconds } = useChallengeTime(room?.server_time, room?.phase_ends_at, feed.receivedAt);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const finished = room ? terminalChallenge(room.state) : false;
  const friend = room?.participants.find((person) => person.id !== room.me_id);
  const me = room?.participants.find((person) => person.id === room.me_id);

  const act = async (action: string) => {
    if (busy) return;
    setBusy(action); setError(null);
    try {
      const response = await api.post<{ data: ChallengeRoom }>(`/challenges/${roomId}/${action}`, {});
      feed.update(response.data.data); lobby.refresh(); setConfirmLeave(false);
    } catch (err) { setError(apiError(err, "Could not update this challenge. Please retry.")); }
    finally { setBusy(null); }
  };
  const rematch = async (bestOfThree = false) => {
    if (!room || !friend || busy) return;
    setBusy("rematch"); setError(null);
    try {
      const response = await api.post<{ data: ChallengeRoom }>("/challenges", { friend_id: friend.id, mode: room.settings.mode, language: room.settings.language, topic: room.settings.topic, difficulty: room.settings.adaptive ? "adaptive" : room.settings.difficulty, rounds: room.settings.rounds, source: room.settings.source, ...(room.settings.format !== undefined ? { format: bestOfThree ? "best_of_three" : room.settings.format } : {}), ...(room.league_id ? { league_id: room.league_id } : {}) });
      lobby.refresh(); router.push(`/compete/challenges/${response.data.data.id}`);
    } catch (err) { setError(apiError(err, "Could not create a rematch. Please retry.")); }
    finally { setBusy(null); }
  };
  const nextMatch = async () => {
    if (!room?.series_id || busy) return;
    setBusy("series"); setError(null);
    try { const response = await api.post<{ data: ChallengeRoom }>(`/challenges/series/${room.series_id}/next`, {}); lobby.refresh(); router.push(`/compete/challenges/${response.data.data.id}`); }
    catch (failure) {
      try { const response = await api.get<{ data: RivalrySeries }>(`/challenges/series/${room.series_id}`); if (response.data.data.current_game_id !== roomId) { router.push(`/compete/challenges/${response.data.data.current_game_id}`); return; } }
      catch { /* The room stream and polling fallback continue to reconcile. */ }
      feed.refresh(); setError(apiError(failure, "Could not prepare the next rematch. Please retry."));
    } finally { setBusy(null); }
  };
  const copyLink = async () => {
    try { await navigator.clipboard.writeText(window.location.href); toast.success("Challenge link copied. Only you and your friend can open it."); }
    catch { toast.error("Could not copy the link. You can copy it from your address bar."); }
  };

  return <div className="flex min-h-screen w-full bg-[#fff8ec]"><Sidebar /><main className="min-w-0 flex-1 px-4 pb-24 pt-20 sm:px-8 lg:px-10 lg:pt-9">
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><Link href="/compete" className="inline-flex items-center gap-2 text-sm font-extrabold text-[#46685d] hover:text-[#118a80]"><ArrowLeft className="h-4 w-4" /> Competition</Link><div className="flex flex-wrap items-center gap-2"><ConnectionPill connection={feed.connection} />{room && <button type="button" onClick={() => void copyLink()} className="cursor-pointer rounded-xl border border-[#dae6db] bg-white p-2.5 text-[#607274] hover:text-[#118a80]" aria-label="Copy challenge link"><Copy className="h-4 w-4" /></button>}</div></div>
      <header className="flex flex-wrap items-center justify-between gap-4"><div><p className="mb-1 text-[10px] font-black uppercase tracking-[0.18em] text-[#118a80]">Live programming challenge</p><h1 className="text-2xl font-black tracking-tight text-[#10292e] sm:text-3xl">{room ? `You vs. ${friend?.name || "your friend"}` : "Your challenge room"}</h1>{room && <p className="mt-2 text-xs text-[#607274]">{modeName(room.settings.mode)} · {languageName(room.settings.language)} · {room.settings.difficulty} {room.settings.adaptive ? "(adaptive)" : ""} · {room.settings.source === "ai" ? "AI questions" : "Static trial"}</p>}</div>{room && !finished && <button type="button" disabled={Boolean(busy)} onClick={() => ["active", "countdown", "intermission"].includes(room.state) ? setConfirmLeave(true) : void act(room.host_id === room.me_id ? "cancel" : "leave")} className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#e5d5c4] px-3 py-2 text-xs font-bold text-[#8c674a] hover:bg-white disabled:opacity-50"><Flag className="h-3.5 w-3.5" />{room.state === "generating" ? "Cancel preparation" : ["active", "countdown", "intermission"].includes(room.state) ? "Leave match" : "Cancel challenge"}</button>}</header>

      {session?.role && session.role !== "student" && <ChallengeError message="Live challenges are available to student accounts." />}
      {feed.error && <ChallengeError message={feed.error} retry={feed.refresh} />}
      {error && <ChallengeError message={error} />}
      {!room && !feed.error && <div role="status" className="flex flex-col items-center gap-4 rounded-3xl border border-[#e0e9e1] bg-white py-20"><Loader2 className="h-8 w-8 animate-spin text-[#118a80]" /><p className="text-sm font-bold text-[#607274]">Opening the live room…</p></div>}

      {room && <>
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:gap-5">{room.participants.map((person, index) => <div key={person.id} className={`contents`}>
          {index === 1 && <span className="text-xs font-black text-[#8ba598] sm:text-sm">VS</span>}
          <div className={`flex min-w-0 items-center gap-3 rounded-2xl border p-3 sm:p-5 ${person.id === room.me_id ? "border-[#b8dac3] bg-[#eff8ef]" : "border-[#e0e7d9] bg-white"}`}><span aria-hidden className={`hidden h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-sm font-black sm:flex ${person.id === room.me_id ? "bg-[#0f776e] text-white" : "bg-[#fff0cf] text-[#a46b0b]"}`}>{person.name.split(" ").slice(0, 2).map((word) => word[0]).join("")}</span><div className="min-w-0 flex-1"><p className="truncate text-xs font-extrabold text-[#10292e] sm:text-sm">{person.id === room.me_id ? "You" : person.name}</p><p className="mt-1 flex items-center gap-1.5 text-[10px] text-[#607274]"><span className={`h-1.5 w-1.5 rounded-full ${person.online ? "bg-[#118a80]" : "bg-[#b9c3b8]"}`} />{person.online ? "Connected" : finished ? "Offline" : "Waiting for connection"}{person.ready && !finished && <span className="ml-1 font-bold text-[#118a80]">· Ready</span>}</p></div><span className="text-2xl font-black tabular-nums text-[#10292e] sm:text-4xl" aria-label={`${person.id === room.me_id ? "Your" : person.name + "'s"} score`}>{room.scores[person.id]}</span></div>
        </div>)}</div>

        {room.series && <RivalrySeriesPanel series={room.series} roomId={roomId} busy={Boolean(busy)} next={() => void nextMatch()} />}

        {room.state === "generating" && <div role="status" className="rounded-3xl border border-[#dce8e0] bg-white p-8 text-center sm:p-12"><span className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-[#eef8ef]"><Sparkles className="h-8 w-8 text-[#118a80]" /></span><h2 className="mt-5 text-xl font-extrabold text-[#10292e]">Preparing your AI challenge</h2><p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-[#607274]">{room.generation?.message || "Creating and validating your questions."}</p><p className="mt-4 flex items-center justify-center gap-2 text-xs font-bold text-[#118a80]"><Loader2 className="h-4 w-4 animate-spin" />{room.generation?.step || "queued"}</p><p className="mt-5 text-xs text-[#607274]">Your friend receives the invitation when all questions are ready.</p></div>}

        {room.state === "invited" && <div className="rounded-3xl border border-[#dce8e0] bg-white p-7 text-center sm:p-12"><span className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-[#fff0cf]"><Swords className="h-8 w-8 text-[#b6740c]" /></span><h2 className="mt-5 text-xl font-extrabold text-[#10292e]">{room.host_id === room.me_id ? "The invitation is on its way" : `${friend?.name} invited you to a challenge`}</h2><p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-[#607274]">{room.host_id === room.me_id ? "Keep this room open. You will see your friend join as soon as they accept." : "Meet in the ready room, then race through the same questions. Every round you win earns one point and 10 XP."}</p><p className="mt-4 inline-flex items-center gap-1.5 text-xs font-bold text-[#9b7428]"><Clock3 className="h-3.5 w-3.5" /> Invitation expires in {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</p>{room.invitee_id === room.me_id && <div className="mt-6 flex flex-wrap justify-center gap-3"><button type="button" disabled={Boolean(busy)} onClick={() => void act("accept")} className={actionButton}>{busy === "accept" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Accept challenge</button><button type="button" disabled={Boolean(busy)} onClick={() => void act("decline")} className={quietButton}><X className="h-4 w-4" /> Decline</button></div>}</div>}

        {room.state === "waiting" && <div className="rounded-3xl border border-[#dce8e0] bg-white p-7 text-center sm:p-10"><Users className="mx-auto h-10 w-10 text-[#118a80]" /><h2 className="mt-4 text-xl font-extrabold text-[#10292e]">The ready room</h2><p className="mt-2 text-sm text-[#607274]">Both players are here. Settle in and press ready.</p><div className="mx-auto mt-6 grid max-w-lg gap-3 text-left sm:grid-cols-2"><Rule icon="timer" text={`${room.settings.round_seconds} seconds per round`} /><Rule icon="points" text="1 point + 10 XP per won round" /><Rule icon="timer" text="A shared 3-second countdown" /><Rule icon="points" text={room.settings.mode === "mcq" ? "One MCQ answer per player" : "First to pass all sandbox tests wins"} /></div><button type="button" disabled={Boolean(busy) || me?.ready} onClick={() => void act("ready")} className={`${actionButton} mt-7 min-w-48`}>{busy === "ready" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}{me?.ready ? "You're ready" : "I'm ready"}</button><p role="status" className="mt-3 text-xs text-[#607274]">{me?.ready ? friend?.ready ? "Starting the countdown…" : `Waiting for ${friend?.name} to press ready.` : "The match starts when you are both ready."}</p></div>}

        {room.state === "countdown" && <div role="status" className="rounded-3xl border border-[#cfe4d1] bg-[#eff8ef] py-12 text-center"><p className="text-xs font-black uppercase tracking-widest text-[#0f776e]">Round {room.current_round + 1} of {room.settings.rounds}</p><p className="my-4 text-8xl font-black tabular-nums text-[#0f5953]">{seconds || "Go!"}</p><p className="text-sm font-bold text-[#526d5d]">Get ready. Your question appears when the timer starts.</p></div>}

        {["active", "intermission"].includes(room.state) && <>
          <div className="overflow-hidden rounded-2xl border border-[#dae6d8] bg-white"><div className="flex flex-wrap items-center justify-between gap-3 p-4"><div><p className="text-xs font-extrabold text-[#10292e]">Round {room.current_round + 1} / {room.settings.rounds}</p><div className="mt-2 flex gap-1.5" aria-label="Round progress">{Array.from({ length: room.settings.rounds }, (_, index) => <span key={index} className={`h-1.5 w-6 rounded-full ${index < room.current_round ? "bg-[#118a80]" : index === room.current_round ? "bg-[#ffa11f]" : "bg-[#e2eadd]"}`} />)}</div></div><p role="timer" aria-label="Round time remaining" className={`flex items-center gap-2 text-xl font-black tabular-nums ${room.state === "active" && seconds <= 10 ? "text-[#b74e36]" : "text-[#0f776e]"}`}><Clock3 className="h-5 w-5" />{room.state === "intermission" ? `Next in ${seconds}s` : `${seconds}s`}</p></div><div className="h-1 bg-[#e8eee2]"><div className={`h-full transition-[width] duration-100 ${seconds <= 10 && room.state === "active" ? "bg-[#d5785e]" : "bg-[#118a80]"}`} style={{ width: `${Math.min(100, remaining / (room.state === "active" ? room.settings.round_seconds : 4) * 100)}%` }} /></div></div>
          {room.state === "intermission" && <div role="status" className="flex items-center gap-3 rounded-2xl border border-[#eedbb1] bg-[#fff1d4] p-5"><Trophy className="h-7 w-7 shrink-0 text-[#b67817]" /><div><p className="text-base font-extrabold text-[#10292e]">{room.round_winner_id === room.me_id ? "You won this round! +1 point" : room.round_winner_id ? `${friend?.name} won this round` : room.round_reason === "both_incorrect" ? "Both answers were incorrect · round drawn" : "Time’s up · round drawn"}</p><p className="mt-1 text-xs text-[#826640]">{room.current_round + 1 === room.settings.rounds ? "Calculating the final result…" : "Review the answer. Your next round starts shortly."}</p></div></div>}
          {room.question && <ChallengeQuestion key={room.question.id} room={room} question={room.question} active={room.state === "active" && seconds > 0 && feed.connection !== "offline"} update={feed.update} />}
          {room.state === "active" && seconds === 0 && <p role="status" className="text-center text-xs font-bold text-[#607274]">Time is up. Waiting for the round result…</p>}
        </>}

        {finished && <div className="rounded-3xl border border-[#dce8e0] bg-white p-7 text-center sm:p-10"><span className="mx-auto flex h-20 w-20 items-center justify-center rounded-3xl bg-[#fff0cf]"><Trophy className="h-10 w-10 text-[#b6740c]" /></span><h2 className="mt-5 text-2xl font-black text-[#10292e]">{room.state === "completed" ? room.winner_id === room.me_id ? "You won the match!" : room.winner_id ? "A good match. Keep sharpening." : "An evenly matched draw" : stateName[room.state]}</h2><p className="mx-auto mt-3 max-w-lg text-sm leading-relaxed text-[#607274]">{room.state === "failed" ? room.generation?.message : room.reason === "forfeit" ? "A player left the live match. The remaining player wins by forfeit; earned round points are preserved." : room.reason === "opponent_disconnected" ? "A player did not reconnect within 60 seconds. The remaining player wins; earned round points are preserved." : room.state === "completed" ? "Every round made you a little sharper. Review the answers below and invite your friend for another match." : room.state === "expired" ? "This challenge expired before it could finish. Send a fresh invitation whenever you are both ready." : "This challenge has ended. You can create a new one from Competition."}</p><div className="mx-auto mt-6 grid max-w-sm grid-cols-2 gap-4"><div className="rounded-2xl bg-[#eff8ef] p-4"><p className="text-3xl font-black text-[#0f776e]">{room.scores[room.me_id]}</p><p className="mt-1 text-xs font-bold text-[#607274]">Your points</p></div><div className="rounded-2xl bg-[#fff6e4] p-4"><p className="text-3xl font-black text-[#a66b0c]">+{room.xp_earned}</p><p className="mt-1 text-xs font-bold text-[#607274]">XP earned</p></div></div><div className="mt-7 flex flex-wrap justify-center gap-3">{(!room.series || room.series.state !== "active") && <button type="button" onClick={() => void rematch()} disabled={Boolean(busy)} className={actionButton}>{busy === "rematch" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Swords className="h-4 w-4" />} {room.series ? "Start another rivalry" : "Invite for a rematch"}</button>}{!room.series && room.settings.format !== undefined && <button type="button" onClick={() => void rematch(true)} disabled={Boolean(busy)} className={quietButton}><Trophy className="h-4 w-4" /> Play best of three</button>}<Link href="/compete" className={quietButton}>Back to Competition</Link></div></div>}

        {finished && room.round_results?.some((round) => round.ended_at) && <section className="rounded-3xl border border-[#dce8e0] bg-white p-5 sm:p-7"><h3 className="mb-4 text-lg font-extrabold text-[#10292e]">Your round review</h3><div className="space-y-3">{room.round_results.filter((round) => round.ended_at).map((round) => <details key={round.index} className="rounded-2xl border border-[#e2ebe0] bg-[#fafcf7] p-4"><summary className="cursor-pointer text-sm font-extrabold text-[#10292e]">Round {round.index + 1} · {round.question?.title} <span className="ml-2 text-xs text-[#118a80]">{round.winner_id === room.me_id ? "You won" : round.winner_id ? "Friend won" : "Draw"}</span></summary><p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-[#607274]">{round.question?.prompt}</p>{round.question?.correct_index !== undefined && <p className="mt-3 text-sm font-bold text-[#0f776e]">Correct answer: {round.question.options?.[round.question.correct_index]}</p>}<p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-[#52695f]">{round.question?.explanation}</p></details>)}</div></section>}
      </>}
    </div>
    {confirmLeave && <LeaveDialog busy={busy === "leave"} close={() => setConfirmLeave(false)} confirm={() => void act("leave")} />}
  </main></div>;
}

function Rule({ icon, text }: { icon: "timer" | "points"; text: string }) {
  return <p className="flex items-center gap-2 rounded-xl bg-[#f4f8ef] p-3 text-xs font-semibold text-[#466653]">{icon === "timer" ? <Clock3 className="h-4 w-4 shrink-0 text-[#118a80]" /> : <Zap className="h-4 w-4 shrink-0 text-[#b27a1a]" />}{text}</p>;
}
function LeaveDialog({ busy, close, confirm }: { busy: boolean; close: () => void; confirm: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} onCancel={(event) => { event.preventDefault(); if (!busy) close(); }} aria-labelledby="leave-title" aria-describedby="leave-description" className="m-auto w-[min(440px,calc(100vw-32px))] rounded-3xl border border-[#dce8e0] bg-white p-7 shadow-2xl backdrop:bg-[#10292e]/50"><h2 id="leave-title" className="text-xl font-extrabold text-[#10292e]">Leave this match?</h2><p id="leave-description" className="mt-3 text-sm leading-relaxed text-[#607274]">Your friend wins by forfeit. You keep the points and XP you have already earned.</p><div className="mt-6 flex flex-wrap justify-end gap-3"><button type="button" autoFocus disabled={busy} onClick={close} className={quietButton}>Keep playing</button><button type="button" disabled={busy} onClick={confirm} className={actionButton}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Leave and forfeit</button></div></dialog>;
}
