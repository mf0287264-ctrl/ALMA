"use client";

import { AlertCircle, Loader2, Wifi, WifiOff } from "lucide-react";
import type { ChallengeState, LiveConnection, ChallengeMode } from "@/types/Challenge.type";

export const terminalChallenge = (state: ChallengeState) => ["completed", "cancelled", "declined", "expired", "failed"].includes(state);
export const languageName = (language: string) => language === "python" ? "Python" : "JavaScript";
export const modeName = (mode: ChallengeMode) => mode === "mcq" ? "Quick-answer MCQ" : mode === "bug_hunt" ? "Bug Hunt" : "Live coding";
export const stateName: Record<ChallengeState, string> = { generating: "Preparing AI questions", invited: "Invitation pending", waiting: "Ready room", countdown: "Starting soon", active: "Live now", intermission: "Round complete", completed: "Finished", cancelled: "Cancelled", declined: "Declined", expired: "Expired", failed: "Generation failed" };
export const actionButton = "inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#ffa11f] px-5 py-3 text-sm font-extrabold text-[#10292e] transition-colors hover:bg-[#ffb347] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#118a80] disabled:cursor-not-allowed disabled:opacity-50";
export const quietButton = "inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#dce8e2] bg-white px-4 py-2.5 text-sm font-bold text-[#10292e] transition-colors hover:bg-[#f3f8f5] disabled:cursor-not-allowed disabled:opacity-50";

export function ConnectionPill({ connection }: { connection: LiveConnection }) {
  const connected = connection === "connected" || connection === "polling";
  return <span role="status" className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-extrabold ${connected ? "bg-[#e6f5f2] text-[#0e7268]" : "bg-[#fff1dd] text-[#925506]"}`}>
    {connected ? <Wifi className="h-3.5 w-3.5" /> : connection === "offline" ? <WifiOff className="h-3.5 w-3.5" /> : <Loader2 className="h-3.5 w-3.5 animate-spin" />}
    {connection === "connected" ? "Live connection" : connection === "polling" ? "Live · syncing" : connection === "offline" ? "Connection lost" : connection === "reconnecting" ? "Reconnecting…" : "Connecting…"}
  </span>;
}
export function ChallengeError({ message, retry }: { message: string; retry?: () => void }) {
  return <div role="alert" className="flex items-start gap-3 rounded-2xl border border-[#f4c7c3] bg-[#fff5f3] p-4 text-sm text-[#963b32]">
    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><p className="min-w-0 flex-1">{message}</p>
    {retry && <button type="button" onClick={retry} className="cursor-pointer font-extrabold underline underline-offset-4">Retry</button>}
  </div>;
}
