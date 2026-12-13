"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { ArrowRight, CalendarDays, Check, Crown, Loader2, ShieldCheck, Swords, Trophy, Users, X } from "lucide-react";
import api from "@/services/api";
import { apiError } from "@/lib/api-error";
import type { ChallengeCatalog, RivalryFeed, RivalryLeague, RivalrySeries } from "@/types/Challenge.type";
import { useChallengeFeed } from "./useChallengeFeed";
import { actionButton, ChallengeError, ConnectionPill, quietButton } from "./ChallengeUI";

export default function WeeklyRivalryPanel({ catalog, chooseLeague, catalogChanged }: { catalog: ChallengeCatalog | null; chooseLeague: (league: RivalryLeague) => void; catalogChanged: () => void }) {
  const { data: session, status } = useSession();
  const feed = useChallengeFeed<RivalryFeed>({ userId: session?.backendId, enabled: status === "authenticated" && session?.role === "student", weekly: true });
  const [name, setName] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const membership = JSON.stringify(feed.data?.leagues.map((league) => [league.id, league.state, league.members.map((member) => [member.id, member.status])]) || []);
  const previousMembership = useRef(membership);
  useEffect(() => { if (membership !== previousMembership.current) { previousMembership.current = membership; catalogChanged(); } }, [membership, catalogChanged]);
  const leagues = feed.data?.leagues.filter((league) => league.my_status !== "declined") || [];

  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    if (name.trim().length < 3 || selected.length < 1) { setError("Name your league and choose at least one friend."); return; }
    setBusy("create"); setError(null);
    try { await api.post("/challenges/leagues", { name: name.trim(), friend_ids: selected }); setName(""); setSelected([]); feed.refresh(); catalogChanged(); }
    catch (failure) { setError(apiError(failure, "Could not create the league. Please retry.")); }
    finally { setBusy(null); }
  };
  const act = async (id: string, action: string) => {
    if (busy) return;
    setBusy(`${id}:${action}`); setError(null);
    try { await api.post(`/challenges/leagues/${id}/${action}`, {}); feed.refresh(); catalogChanged(); }
    catch (failure) { setError(apiError(failure, "Could not update the league. Please retry.")); }
    finally { setBusy(null); }
  };

  return <section id="weekly-rivalry" aria-label="Weekly rivalry" className="space-y-5 rounded-3xl border border-[#dbe6da] bg-[#f2f7ed] p-4 sm:p-7">
    <header className="flex flex-wrap items-start justify-between gap-4"><div><p className="mb-2 inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.16em] text-[#0e776c]"><Crown className="h-4 w-4" /> Friendly competition, all week</p><h3 className="text-2xl font-black text-[#10292e]">Weekly Rivalry</h3><p className="mt-2 max-w-2xl text-sm leading-relaxed text-[#526b5e]">Create a private friend league, build your weekly score, and settle a rivalry over the best of three matches.</p></div><ConnectionPill connection={feed.connection} /></header>
    <div className="grid gap-3 text-xs text-[#466653] sm:grid-cols-3"><p className="flex gap-2 rounded-xl bg-white/80 p-3"><Trophy className="h-4 w-4 shrink-0 text-[#b27610]" /> Win: 3 league points. Draw: 1.</p><p className="flex gap-2 rounded-xl bg-white/80 p-3"><CalendarDays className="h-4 w-4 shrink-0 text-[#0e776c]" /> A new week starts Monday at 00:00 UTC.</p><p className="flex gap-2 rounded-xl bg-white/80 p-3"><ShieldCheck className="h-4 w-4 shrink-0 text-[#0e776c]" /> First 3 rivalries per opponent count each week.</p></div>
    {feed.error && <ChallengeError message={feed.error} retry={feed.refresh} />}
    {error && <ChallengeError message={error} />}
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
      <form onSubmit={(event) => void create(event)} className="rounded-2xl border border-[#dce7dc] bg-white p-5">
        <h4 className="flex items-center gap-2 text-base font-extrabold text-[#10292e]"><Users className="h-4 w-4 text-[#118a80]" /> Create a private league</h4>
        <label htmlFor="league-name" className="mb-2 mt-5 block text-xs font-extrabold text-[#365450]">League name</label><input id="league-name" value={name} onChange={(event) => setName(event.target.value)} minLength={3} maxLength={60} required disabled={Boolean(busy)} placeholder="Your coding crew" className="w-full rounded-xl border border-[#dce8e2] bg-[#fafcf9] px-3 py-3 text-sm text-[#10292e] outline-none focus:border-[#118a80]" />
        <fieldset disabled={Boolean(busy)} className="mt-5"><legend className="text-xs font-extrabold text-[#365450]">Invite friends · {selected.length}/7 selected</legend><div className="mt-3 max-h-60 space-y-2 overflow-y-auto">{catalog?.friends.length ? catalog.friends.map((friend) => <label key={friend.id} className="flex cursor-pointer items-center gap-3 rounded-xl border border-[#e2eadd] p-3 text-sm text-[#365450]"><input type="checkbox" checked={selected.includes(friend.id)} disabled={!selected.includes(friend.id) && selected.length >= 7} onChange={(event) => setSelected((ids) => event.target.checked ? [...ids, friend.id] : ids.filter((id) => id !== friend.id))} aria-label={`Invite ${friend.name} to league`} className="h-4 w-4 accent-[#118a80]" /><span className="min-w-0"><span className="block truncate font-bold">{friend.name}</span><span className="text-[10px] text-[#607274]">{friend.student_code}</span></span></label>) : <p className="text-xs leading-relaxed text-[#607274]">Add a friend first. <Link href="/friends" className="font-bold text-[#118a80] underline">Find friends</Link></p>}</div></fieldset>
        <p className="mt-4 text-[11px] leading-relaxed text-[#607274]">Up to eight classmates, including you. Friends accept the invitation before they can play ranked matches.</p><button type="submit" disabled={Boolean(busy) || !catalog?.friends.length || !selected.length} className={`${actionButton} mt-4 w-full`}>{busy === "create" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Crown className="h-4 w-4" />} Create private league</button>
      </form>
      <div className="space-y-4">{!feed.data && !feed.error ? <p role="status" className="rounded-2xl bg-white p-8 text-center text-sm text-[#607274]">Loading your weekly rivalries…</p> : leagues.length ? leagues.map((league) => <LeagueCard key={league.id} league={league} busy={busy} act={act} choose={chooseLeague} />) : <div className="rounded-2xl border border-dashed border-[#cddfcf] bg-white p-8 text-center"><Crown className="mx-auto h-9 w-9 text-[#b3c9b7]" /><h4 className="mt-3 text-base font-extrabold text-[#365450]">Your league starts with your friends</h4><p className="mt-2 text-xs leading-relaxed text-[#607274]">Create one here or accept an invitation. Your standings and previous weeks stay together.</p></div>}</div>
    </div>
    {Boolean(feed.data?.series.length) && <div className="border-t border-[#dbe6da] pt-5"><h4 className="mb-3 flex items-center gap-2 text-base font-extrabold text-[#10292e]"><Swords className="h-4 w-4 text-[#118a80]" /> Your best-of-three rivalries</h4><div className="grid gap-3 md:grid-cols-2">{feed.data?.series.map((series) => <SeriesCard key={series.id} series={series} />)}</div></div>}
  </section>;
}

function LeagueCard({ league, busy, act, choose }: { league: RivalryLeague; busy: string | null; act: (id: string, action: string) => Promise<void>; choose: (league: RivalryLeague) => void }) {
  const [history, setHistory] = useState<RivalryLeague | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const shown = history || league;
  const accepted = league.members.filter((member) => member.status === "accepted");
  const invited = league.members.filter((member) => member.status === "invited");
  const previous = async () => {
    setLoading(true); setError(null);
    try { const response = await api.get<{ data: RivalryLeague }>(`/challenges/leagues/${league.id}?week=${shown.week.previous_key}`); setHistory(response.data.data); }
    catch (failure) { setError(apiError(failure, "Could not load that week's standings.")); }
    finally { setLoading(false); }
  };
  return <article className="min-w-0 rounded-2xl border border-[#dce7dc] bg-white p-5">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h4 className="text-lg font-extrabold text-[#10292e]">{league.name}</h4><p className="mt-1 text-xs text-[#607274]">{accepted.length} joined{invited.length ? ` · ${invited.length} invited` : ""}{league.state === "archived" ? " · Archived" : ""}</p></div>{league.my_status === "accepted" && league.state === "active" && <button type="button" onClick={() => choose(league)} disabled={accepted.length < 2} className={quietButton}><Swords className="h-4 w-4" /> Play ranked match</button>}</div>
    {league.my_status === "invited" ? <div className="mt-4 rounded-xl bg-[#fff5df] p-4"><p className="text-sm font-semibold text-[#765c2b]">{league.members.find((member) => member.id === league.owner_id)?.name} invited you to this private league.</p><div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={Boolean(busy) || league.state !== "active"} onClick={() => void act(league.id, "accept")} className={actionButton}>{busy === `${league.id}:accept` ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Accept league invitation</button><button type="button" disabled={Boolean(busy) || league.state !== "active"} onClick={() => void act(league.id, "decline")} className={quietButton}><X className="h-4 w-4" /> Decline league</button></div></div> : <>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3"><p className="text-xs font-bold text-[#0e776c]">Week of {shown.week.key} · UTC</p><div className="flex gap-2"><button type="button" disabled={loading || Date.parse(league.week.starts_at) - Date.parse(shown.week.starts_at) >= 12 * 7 * 86400000} onClick={() => void previous()} className="cursor-pointer text-xs font-bold text-[#607274] underline underline-offset-4 disabled:opacity-40">Previous week</button>{history && <button type="button" onClick={() => setHistory(null)} className="cursor-pointer text-xs font-bold text-[#118a80] underline underline-offset-4">Current week</button>}</div></div>
      {error && <div className="mt-3"><ChallengeError message={error} /></div>}
      <div className="mt-3 overflow-x-auto"><table aria-label={`Weekly standings for ${league.name}`} className="w-full min-w-[340px] text-left text-xs"><thead className="border-b border-[#dce7dc] text-[#607274]"><tr><th scope="col" className="py-2 pr-2">Rank</th><th scope="col" className="py-2 pr-3">Classmate</th><th scope="col" className="py-2 text-center">Played</th><th scope="col" className="py-2 text-center">Wins</th><th scope="col" className="py-2 text-right">League points</th></tr></thead><tbody>{shown.standings.map((row) => <tr key={row.id} className={`border-b border-[#edf1e8] ${row.id === league.me_id ? "bg-[#f0f8ef]" : ""}`}><td className="py-3 pr-2 font-black text-[#a96d0b]">{row.rank === 1 && row.played ? "♛ " : ""}{row.rank}</td><th scope="row" className="py-3 pr-3 font-bold text-[#365450]">{row.id === league.me_id ? "You" : row.name}<span className="mt-0.5 block text-[10px] font-normal text-[#607274]">{row.student_code}</span></th><td className="py-3 text-center text-[#526b5e]">{row.played}</td><td className="py-3 text-center text-[#526b5e]">{row.wins}</td><td data-testid={`league-points-${row.id}`} className="py-3 text-right text-base font-black text-[#0e776c]">{row.points}</td></tr>)}</tbody></table></div>
      <p className="mt-3 text-[10px] leading-relaxed text-[#607274]">A completed best-of-three counts once. Ties use match wins, round difference, then round points. A forfeit without any earned round points does not count. Round XP stays yours.</p>
      {invited.length > 0 && <p className="mt-3 text-[11px] text-[#8a744e]">Waiting for {invited.map((member) => member.name).join(", ")} to accept.</p>}
      {league.owner_id === league.me_id && league.state === "active" && <div className="mt-4 border-t border-[#edf1e8] pt-3">{confirmArchive ? <div><p className="text-xs leading-relaxed text-[#765f35]">Archive this league? Its history remains available and existing series can finish.</p><div className="mt-2 flex gap-3"><button type="button" disabled={Boolean(busy)} onClick={() => { void act(league.id, "archive"); setConfirmArchive(false); }} className="cursor-pointer text-xs font-bold text-[#a35933]">Confirm archive</button><button type="button" onClick={() => setConfirmArchive(false)} className="cursor-pointer text-xs font-bold text-[#607274]">Keep league</button></div></div> : <button type="button" onClick={() => setConfirmArchive(true)} className="cursor-pointer text-xs font-bold text-[#8a744e]">Archive league</button>}</div>}
    </>}
  </article>;
}

function SeriesCard({ series }: { series: RivalrySeries }) {
  const opponent = series.participants.find((member) => member.id !== series.me_id);
  return <Link href={series.games.length ? `/compete/challenges/${series.current_game_id}` : "/compete"} className="flex min-w-0 items-center gap-3 rounded-2xl border border-[#dce7dc] bg-white p-4 hover:border-[#118a80]"><span className="rounded-xl bg-[#fff2d4] p-2.5 text-[#ad710b]"><Trophy className="h-5 w-5" /></span><span className="min-w-0 flex-1"><span className="block truncate text-sm font-extrabold text-[#10292e]">You vs. {opponent?.name}</span><span className="mt-1 block text-[11px] text-[#607274]">{series.league_name || "Friendly rivalry"} · {series.state === "completed" ? series.winner_id === series.me_id ? "You won the rivalry" : series.winner_id ? "Friend won the rivalry" : "Series draw" : series.state === "active" ? series.preparing_next ? "Preparing rematch" : series.next_game_ready ? "Ready for the next match" : "Match in progress" : series.state}</span></span><span className="shrink-0 text-lg font-black text-[#0e776c]">{series.wins[series.me_id]} : {opponent ? series.wins[opponent.id] : 0}</span><ArrowRight className="h-4 w-4 shrink-0 text-[#118a80]" /></Link>;
}
