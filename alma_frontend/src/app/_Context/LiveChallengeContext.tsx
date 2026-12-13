"use client";

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { Swords, X } from "lucide-react";
import { useChallengeFeed } from "@/components/challenges/useChallengeFeed";
import type { ChallengeFeed, LiveConnection } from "@/types/Challenge.type";

interface LiveChallengeContextValue {
  data: ChallengeFeed | null;
  connection: LiveConnection;
  error: string | null;
  receivedAt: number;
  refresh: () => void;
}
const LiveChallengeContext = createContext<LiveChallengeContextValue>({ data: null, connection: "connecting", error: null, receivedAt: 0, refresh: () => {} });
export const useLiveChallenges = () => useContext(LiveChallengeContext);

export function LiveChallengeProvider({ children }: { children: ReactNode }) {
  const { data: session, status } = useSession();
  const enabled = status === "authenticated" && session?.role === "student";
  const feed = useChallengeFeed<ChallengeFeed>({ userId: session?.backendId, enabled });
  const [dismissed, setDismissed] = useState<string[]>([]);
  const invitation = feed.data?.challenges.find((room) => room.state === "invited" && room.invitee_id === room.me_id && !dismissed.includes(room.id));
  const league = feed.data?.league_invitations?.find((item) => !dismissed.includes(`league:${item.id}`));
  const value = useMemo(() => ({ data: feed.data, connection: feed.connection, error: feed.error, receivedAt: feed.receivedAt, refresh: feed.refresh }), [feed.data, feed.connection, feed.error, feed.receivedAt, feed.refresh]);
  return (
    <LiveChallengeContext.Provider value={value}>
      {children}
      {enabled && invitation && (
        <aside role="status" aria-label="Live challenge invitation" className="fixed bottom-20 right-4 z-[65] flex w-[min(380px,calc(100vw-32px))] items-center gap-3 rounded-2xl border border-[#c8e9df] bg-[#0f5953] p-4 text-white shadow-xl sm:bottom-5">
          <span className="rounded-xl bg-white/10 p-2.5"><Swords className="h-5 w-5 text-[#ffbc55]" /></span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-extrabold">{invitation.participants.find((person) => person.id === invitation.host_id)?.name} challenged you</p>
            <p className="mt-0.5 text-xs text-emerald-100">{invitation.settings.mode === "mcq" ? "Quick-answer quiz" : invitation.settings.mode === "bug_hunt" ? "Bug Hunt" : "Live coding"} · {invitation.settings.rounds} rounds{invitation.series_id ? ` · Match ${invitation.series_game}/3` : ""}</p>
            <Link href={`/compete/challenges/${invitation.id}`} className="mt-2 inline-block text-xs font-extrabold text-[#ffbc55] underline underline-offset-4">View challenge</Link>
          </div>
          <button type="button" aria-label="Dismiss challenge notification" onClick={() => setDismissed((items) => [...items, invitation.id])} className="cursor-pointer rounded-lg p-1.5 hover:bg-white/10"><X className="h-4 w-4" /></button>
        </aside>
      )}
      {enabled && !invitation && league && <aside role="status" aria-label="Private league invitation" className="fixed bottom-20 right-4 z-[65] flex w-[min(380px,calc(100vw-32px))] items-center gap-3 rounded-2xl border border-[#c8e9df] bg-[#0f5953] p-4 text-white shadow-xl sm:bottom-5"><span className="rounded-xl bg-white/10 p-2.5"><Swords className="h-5 w-5 text-[#ffbc55]" /></span><div className="min-w-0 flex-1"><p className="truncate text-sm font-extrabold">{league.owner_name} invited you to a league</p><p className="mt-0.5 truncate text-xs text-emerald-100">{league.name} · Weekly Rivalry</p><Link href="/compete#weekly-rivalry" onClick={() => setDismissed((items) => [...items, `league:${league.id}`])} className="mt-2 inline-block text-xs font-extrabold text-[#ffbc55] underline underline-offset-4">View league</Link></div><button type="button" aria-label="Dismiss league notification" onClick={() => setDismissed((items) => [...items, `league:${league.id}`])} className="cursor-pointer rounded-lg p-1.5 hover:bg-white/10"><X className="h-4 w-4" /></button></aside>}
    </LiveChallengeContext.Provider>
  );
}
