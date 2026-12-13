"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import Sidebar from "@/components/Sidebar";
import MangoIcon from "@/components/MangoIcon";
import api from "@/services/api";
import { apiError } from "@/lib/api-error";
import { AlertCircle, ArrowRight, Flame, RefreshCw, Trophy } from "lucide-react";
import ChallengeLobby from "@/components/challenges/ChallengeLobby";

interface LeaderboardEntry {
  rank: number;
  student_id: string;
  student: string;
  isMe: boolean;
  totalXP: number;
  current_streak: number;
  lessons_completed: number;
}

interface ChallengeItem {
  id: string;
  title: string;
  type: "quiz" | "practice";
  topic: string;
  questions_count: number;
  href: string;
  subtitle?: string;
}

interface LeaderboardPayload {
  timeframe: "week" | "all";
  grade_level: string;
  me: {
    name: string;
    first_name: string;
    rank: number | null;
    total_xp: number;
    current_streak: number;
    lessons_completed: number;
    quiz_accuracy: number | null;
    class_avg_accuracy: number | null;
  };
  leaderboard: LeaderboardEntry[];
  total_students: number;
  challenges: ChallengeItem[];
}

export default function CompetitionPage() {
  const [timeframe, setTimeframe] = useState<"week" | "all">("week");
  const [data, setData] = useState<LeaderboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLeaderboard = useCallback(async (tf: "week" | "all") => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(`/students/leaderboard?timeframe=${tf}`);
      const raw = res.data?.data;
      const myEntry = raw?.entries?.find((entry: { is_me: boolean }) => entry.is_me);
      setData(raw ? {
        timeframe: tf,
        grade_level: raw.scope_label || myEntry?.grade_level || "Your cohort",
        me: { name: myEntry?.display_name || "Student", first_name: (myEntry?.display_name || "Student").split(" ")[0], rank: raw.my_rank ?? null, total_xp: raw.my_xp || 0, current_streak: raw.my_streak || 0, lessons_completed: myEntry?.lessons_completed || 0, quiz_accuracy: raw.my_quiz_accuracy ?? null, class_avg_accuracy: raw.class_avg_accuracy ?? null },
        leaderboard: (raw.entries || []).map((entry: { rank: number; student_id: string; display_name: string; is_me: boolean; total_xp: number; current_streak: number; lessons_completed: number }) => ({ rank: entry.rank, student_id: entry.student_id, student: entry.display_name, isMe: entry.is_me, totalXP: entry.total_xp, current_streak: entry.current_streak, lessons_completed: entry.lessons_completed })),
        total_students: raw.total_participants || 0,
        challenges: raw.challenges || [],
      } : null);
    } catch (err) {
      setError(apiError(err, "Could not load leaderboard data."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => { if (active) void loadLeaderboard(timeframe); });
    return () => { active = false; };
  }, [timeframe, loadLeaderboard]);

  const me = data?.me;
  const leaderboard = data?.leaderboard || [];
  const challenges = data?.challenges || [];

  return (
    <div className="w-full min-h-screen flex bg-[#fff8ec]">
      <Sidebar />

      <main className="flex-1 min-w-0 min-h-screen bg-[#fff8ec] px-5 sm:px-10 lg:px-12 pt-20 lg:pt-10 pb-24 md:pb-10 overflow-y-auto">
        <div className="mb-6">
          <span className="text-[#118a80] text-[11px] font-black uppercase tracking-wider block mb-1">
            STUDENT WORKSPACE
          </span>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-[#10292e] tracking-tight">
            Competition
          </h1>
          <p className="text-xs sm:text-sm text-[#607274] mt-1 font-medium">
            Challenge a friend live, sharpen your programming skills, and climb the ranks.
          </p>
        </div>

        <Suspense fallback={<div className="mb-8 rounded-3xl bg-white p-8 text-sm text-[#607274]">Loading live challenges…</div>}><ChallengeLobby /></Suspense>
        <h2 className="mb-5 flex items-center gap-2 text-xl font-extrabold text-[#10292e]"><Trophy className="h-5 w-5 text-[#118a80]" /> Class leaderboard</h2>

        {loading && (
          <div className="py-24 flex flex-col items-center justify-center gap-3">
            <MangoIcon size={56} animated />
            <p className="text-sm font-bold text-[#607274]">Loading live class rankings…</p>
          </div>
        )}

        {!loading && error && (
          <div className="max-w-md mx-auto my-12 rounded-3xl border border-[#f5c6cb] bg-white p-8 text-center shadow-xs">
            <AlertCircle className="w-10 h-10 text-[#b4233c] mx-auto mb-3" />
            <h2 className="text-lg font-extrabold text-[#10292e] mb-2">Leaderboard unavailable</h2>
            <p className="text-xs text-[#607274] mb-5">{error}</p>
            <button
              onClick={() => void loadLeaderboard(timeframe)}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#ffa11f] px-5 py-2.5 text-xs font-extrabold text-[#10292e] cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry
            </button>
          </div>
        )}

        {!loading && !error && data && me && (
          <>
            {/* Hero Banner */}
            <div className="bg-[#0f5953] rounded-3xl p-6 sm:p-8 text-white shadow-sm mb-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
              <div className="flex-1">
                <span className="text-[10px] font-black tracking-wider uppercase text-emerald-300 block mb-1">
                  {timeframe === "week" ? "THIS WEEK" : "ALL TIME"} · {data.grade_level}
                </span>
                <h2 className="text-2xl sm:text-3xl font-extrabold text-white">
                  Keep climbing, {me.first_name}!
                </h2>
                <p className="text-xs text-emerald-100/80 mt-1">
                  Ranked across {data.total_students} {data.total_students === 1 ? "student" : "students"} in your cohort.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-6 sm:gap-10 self-start md:self-auto border-t md:border-t-0 md:border-l border-white/20 pt-4 md:pt-0 md:pl-8">
                <div>
                  <div className="text-3xl sm:text-4xl font-black text-white">
                    {me.rank ? `#${me.rank}` : "—"}
                  </div>
                  <div className="text-[11px] text-emerald-200 uppercase font-semibold">
                    Class rank
                  </div>
                </div>

                <div>
                  <div className="text-3xl sm:text-4xl font-black text-white">
                    {me.total_xp.toLocaleString()}
                  </div>
                  <div className="text-[11px] text-emerald-200 uppercase font-semibold">
                    Total XP
                  </div>
                </div>

                <div>
                  <div className="text-3xl sm:text-4xl font-black text-[#ffa11f] flex items-center gap-1">
                    <Flame className="w-6 h-6" />
                    {me.current_streak}d
                  </div>
                  <div className="text-[11px] text-emerald-200 uppercase font-semibold">
                    Active streak
                  </div>
                </div>
              </div>
            </div>

            {/* Leaderboard + Challenges */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start mb-8">
              <div className="lg:col-span-7 bg-white rounded-3xl p-6 sm:p-7 border border-[#e8eeea] shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <div>
                    <h3 className="font-extrabold text-lg text-[#10292e]">Class leaderboard</h3>
                    <p className="text-xs text-[#8a999b]">
                      Live XP rankings for {data.grade_level}
                    </p>
                  </div>

                  <div className="flex items-center gap-1 rounded-full bg-[#fafaf8] border border-[#e8eeea] p-1">
                    <button
                      type="button"
                      onClick={() => setTimeframe("week")}
                      className={`px-3 py-1 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                        timeframe === "week"
                          ? "bg-[#10292e] text-white"
                          : "text-[#607274] hover:text-[#10292e]"
                      }`}
                    >
                      This week
                    </button>
                    <button
                      type="button"
                      onClick={() => setTimeframe("all")}
                      className={`px-3 py-1 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                        timeframe === "all"
                          ? "bg-[#10292e] text-white"
                          : "text-[#607274] hover:text-[#10292e]"
                      }`}
                    >
                      All time
                    </button>
                  </div>
                </div>

                {leaderboard.length === 0 ? (
                  <p className="py-10 text-center text-xs text-[#8a999b]">
                    No ranked students yet. Complete a lesson or quiz to appear on the board!
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#f0f0eb] text-[#8a999b] text-[11px] uppercase tracking-wider">
                          <th className="pb-2.5 font-bold">Rank</th>
                          <th className="pb-2.5 font-bold">Student</th>
                          <th className="pb-2.5 font-bold text-right">Lessons</th>
                          <th className="pb-2.5 font-bold text-right">Total XP</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#f0f0eb]">
                        {leaderboard.map((item) => (
                          <tr
                            key={item.student_id}
                            className={
                              item.isMe
                                ? "bg-[#fff9ea] font-extrabold text-[#10292e]"
                                : "text-[#607274]"
                            }
                          >
                            <td className="py-3 font-black text-[#10292e]">#{item.rank}</td>
                            <td className="py-3">
                              {item.student}
                              {item.isMe && (
                                <span className="ml-2 rounded-full bg-[#ffa11f] px-2 py-0.5 text-[10px] font-black text-[#10292e]">
                                  You
                                </span>
                              )}
                            </td>
                            <td className="py-3 text-right">{item.lessons_completed}</td>
                            <td className="py-3 text-right font-black text-[#118a80]">
                              {item.totalXP.toLocaleString()} XP
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Challenges & Accuracy */}
              <div className="lg:col-span-5 space-y-6">
                <div className="bg-white rounded-3xl p-6 border border-[#e8eeea] shadow-xs">
                  <h3 className="font-extrabold text-base text-[#10292e] mb-3">
                    Quiz accuracy vs. class
                  </h3>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-2xl bg-[#fafaf8] border border-[#f0f0eb] p-4">
                      <p className="text-[11px] font-bold text-[#8a999b] uppercase">Your avg</p>
                      <p className="text-2xl font-black text-[#118a80] mt-1">
                        {me.quiz_accuracy !== null ? `${me.quiz_accuracy}%` : "—"}
                      </p>
                    </div>
                    <div className="rounded-2xl bg-[#fafaf8] border border-[#f0f0eb] p-4">
                      <p className="text-[11px] font-bold text-[#8a999b] uppercase">Class avg</p>
                      <p className="text-2xl font-black text-[#10292e] mt-1">
                        {me.class_avg_accuracy !== null ? `${me.class_avg_accuracy}%` : "—"}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="bg-white rounded-3xl p-6 border border-[#e8eeea] shadow-xs">
                  <div className="flex items-center gap-2 mb-4">
                    <Trophy className="w-4 h-4 text-[#ffa11f]" />
                    <h3 className="font-extrabold text-base text-[#10292e]">
                      Independent practice
                    </h3>
                  </div>

                  {challenges.length === 0 ? (
                    <p className="text-xs text-[#8a999b] py-4">
                      No active quizzes or practice challenges published yet.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {challenges.map((ch) => (
                        <Link
                          key={ch.id}
                          href={ch.href}
                          className="flex items-center justify-between gap-3 rounded-2xl border border-[#e8eeea] bg-[#fafaf8] p-3.5 hover:border-[#ffa11f] transition-colors"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-extrabold text-[#10292e] truncate">
                              {ch.title}
                            </p>
                            <p className="text-[11px] text-[#607274]">
                              {ch.subtitle || `${ch.questions_count || 0} questions`}
                            </p>
                          </div>
                          <ArrowRight className="w-4 h-4 text-[#118a80] shrink-0" />
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
