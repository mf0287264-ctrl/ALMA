"use client";
import { deferRequest } from "@/lib/defer-request";

import React, { useCallback, useEffect, useState } from "react";
import { AlertCircle, Award, RefreshCw } from "lucide-react";
import TeacherSidebar from "@/components/TeacherSidebar";
import MangoIcon from "@/components/MangoIcon";
import api from "@/services/api";
import { apiError } from "@/lib/api-error";

interface AchievementsSummary {
  total_awards: number;
  categories_count: number;
  students_with_awards: number;
  earned_badges: {
    id?: string;
    title: string;
    description: string;
    category: string;
    count: number;
  }[];
  recent_awards: {
    _id?: string;
    id?: string;
    student_name?: string;
    student?: string;
    title?: string;
    badge?: string;
    category: string;
    awarded_at?: string | null;
    date?: string | null;
  }[];
}

const BADGE_COLORS = ["#ffa11f", "#e84364", "#118a80", "#5bc0eb", "#7c3aed"];

export default function TeacherAchievementsPage() {
  const [summary, setSummary] = useState<AchievementsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get("/teachers/dashboard-summary");
      const raw = res.data?.data?.achievements_summary;
      setSummary(
        raw
          ? {
              total_awards: raw.total_awards ?? 0,
              categories_count: raw.categories_count ?? 0,
              students_with_awards: raw.students_with_awards ?? 0,
              earned_badges: Array.isArray(raw.earned_badges)
                ? raw.earned_badges
                : Array.isArray(raw.badges)
                  ? raw.badges
                  : [],
              recent_awards: Array.isArray(raw.recent_awards) ? raw.recent_awards : [],
            }
          : null,
      );
    } catch (err) {
      setError(apiError(err, "Could not load achievement data."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    return deferRequest(loadSummary);
  }, [loadSummary]);

  return (
    <div className="w-full min-h-screen bg-[#fff8ec] flex">
      <TeacherSidebar />

      <main className="flex-1 min-w-0 p-6 sm:p-10 lg:p-12 pt-20 lg:pt-10 overflow-y-auto">
        <div className="mb-8">
          <h1 className="text-3xl sm:text-4xl font-black text-[#10292e] tracking-tight">
            Achievement Center
          </h1>
          <p className="text-sm text-[#5a6e70] font-medium mt-1">
            Real awards earned by your students across courses and milestones.
          </p>
        </div>

        {loading && (
          <div className="py-24 flex flex-col items-center justify-center gap-3">
            <MangoIcon size={56} animated />
            <p className="text-sm font-bold text-[#607274]">Loading student achievements…</p>
          </div>
        )}

        {!loading && error && (
          <div className="max-w-md mx-auto my-12 rounded-3xl border border-[#f5c6cb] bg-white p-8 text-center shadow-xs">
            <AlertCircle className="w-10 h-10 text-[#b4233c] mx-auto mb-3" />
            <h2 className="text-lg font-extrabold text-[#10292e] mb-2">Unable to load achievements</h2>
            <p className="text-xs text-[#607274] mb-5">{error}</p>
            <button
              onClick={() => void loadSummary()}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#ffa11f] px-5 py-2.5 text-xs font-extrabold text-[#10292e] cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry
            </button>
          </div>
        )}

        {!loading && !error && summary && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 mb-8">
              <div className="bg-white rounded-3xl p-6 border border-[#e8eeea] shadow-xs">
                <div className="text-4xl font-black text-[#10292e] tracking-tight mb-1">
                  {summary.total_awards}
                </div>
                <div className="text-sm font-bold text-[#5a6e70]">Awards given</div>
              </div>

              <div className="bg-white rounded-3xl p-6 border border-[#e8eeea] shadow-xs">
                <div className="text-4xl font-black text-[#10292e] tracking-tight mb-1">
                  {summary.categories_count}
                </div>
                <div className="text-sm font-bold text-[#5a6e70]">Categories</div>
              </div>

              <div className="bg-white rounded-3xl p-6 border border-[#e8eeea] shadow-xs">
                <div className="text-4xl font-black text-[#118a80] tracking-tight mb-1">
                  {summary.students_with_awards}
                </div>
                <div className="text-sm font-bold text-[#5a6e70]">Students with awards</div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-8">
                <h2 className="text-xl font-black text-[#10292e] mb-4">Earned Badges</h2>
                {(summary.earned_badges || []).length === 0 ? (
                  <div className="rounded-3xl border border-[#e8eeea] bg-white p-10 text-center">
                    <Award className="w-10 h-10 text-[#ffa11f] mx-auto mb-3" />
                    <p className="text-sm font-bold text-[#10292e] mb-1">No badges awarded yet</p>
                    <p className="text-xs text-[#607274]">
                      As students complete lessons and courses, their unlocked badges will appear here.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    {(summary.earned_badges || []).map((badge, idx) => (
                      <div
                        key={badge.id || `${badge.title}-${idx}`}
                        className="bg-white rounded-3xl p-6 border border-[#e8eeea] shadow-xs flex flex-col items-center justify-between text-center min-h-[210px]"
                      >
                        <div
                          className="w-14 h-16 rounded-t-full flex items-center justify-center shadow-xs"
                          style={{ backgroundColor: BADGE_COLORS[idx % BADGE_COLORS.length] }}
                        >
                          <div className="w-4 h-4 rounded-full bg-[#10292e]" />
                        </div>
                        <div className="mt-3">
                          <h3 className="font-black text-sm text-[#10292e]">{badge.title}</h3>
                          <p className="text-xs text-[#5a6e70] mt-1 leading-snug">
                            {badge.description}
                          </p>
                        </div>
                        <div className="mt-4">
                          <span className="inline-block bg-[#e6f7ec] text-[#1e7e34] text-[11px] font-bold px-3 py-1 rounded-full">
                            {badge.count} earned · {badge.category}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="lg:col-span-4 bg-white rounded-3xl p-6 border border-[#e8eeea] shadow-xs">
                <h2 className="text-lg font-black text-[#10292e] mb-4">Recent Awards</h2>
                {(summary.recent_awards || []).length === 0 ? (
                  <p className="text-xs text-[#8a999b] py-6 text-center">
                    No recent student awards recorded.
                  </p>
                ) : (
                  <div className="divide-y divide-[#f0f4f2]">
                    {(summary.recent_awards || []).map((award, idx) => {
                      const awardDate = award.awarded_at || award.date;
                      return (
                        <div key={award._id || award.id || idx} className="py-3 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-extrabold text-[#10292e] truncate">
                              {award.student_name || award.student || "Student"}
                            </p>
                            <p className="text-[11px] text-[#5a6e70] truncate">
                              {award.title || award.badge || "Achievement"}
                            </p>
                          </div>
                          <span className="text-[11px] font-semibold text-[#8a999b] shrink-0">
                            {awardDate ? new Date(awardDate).toLocaleDateString() : "—"}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
