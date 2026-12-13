"use client";
import { deferRequest } from "@/lib/defer-request";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { AlertCircle, RefreshCw, Sparkles } from "lucide-react";
import TeacherSidebar from "@/components/TeacherSidebar";
import MangoIcon from "@/components/MangoIcon";
import { useAuth } from "@/app/_Context/AuthContext";
import api from "@/services/api";
import { apiError } from "@/lib/api-error";

interface DashboardSummary {
  stats: {
    courses_count: number;
    lessons_count: number;
    published_lessons_count: number;
    awaiting_review_count: number;
    students_count: number;
    avg_lessons_completed: number;
    avg_current_streak: number;
    checkpoint_accuracy: number | null;
    remediation_rate: number | null;
  };
  review_lessons: {
    id: string;
    topic: string;
    course: string;
    version: string;
    state: string;
    status: string;
  }[];
  generation_jobs: {
    id: string;
    topic: string;
    status: string;
    progress: number;
    message: string;
  }[];
  struggling_concepts: {
    name: string;
    students_count: number;
    wrong: number;
    tested: number;
    misconception: string;
  }[];
}

export default function TeacherOverviewPage() {
  const { user } = useAuth();
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get("/teachers/dashboard-summary");
      const raw = res.data?.data;
      if (!raw) {
        setData(null);
      } else {
        setData({
          stats: raw.stats,
          review_lessons: (Array.isArray(raw.review_lessons) ? raw.review_lessons : []).map(
            (l: Record<string, unknown>) => ({
              id: String(l._id || l.id || ""),
              topic: String(l.topic || "Untitled Lesson"),
              course: String(l.course_title || l.course || "Standalone Lesson"),
              version: l.version_no ? `v${l.version_no}` : String(l.version || "v1"),
              state: String(l.state || "AWAITING_REVIEW"),
              status: String(l.status || "draft"),
            }),
          ),
          generation_jobs: (Array.isArray(raw.generation_jobs) ? raw.generation_jobs : []).map(
            (j: Record<string, unknown>) => {
              const rawPct = Number(j.progress_percent ?? j.progress ?? 0);
              return {
                id: String(j.job_id || j.id || ""),
                topic: String(j.topic || "Lesson"),
                status: String(j.status || "pending"),
                progress: rawPct <= 1 && rawPct > 0 ? Math.round(rawPct * 100) : Math.round(rawPct),
                message: String(j.step_message || j.message || j.status || ""),
              };
            },
          ),
          struggling_concepts: (Array.isArray(raw.struggling_concepts) ? raw.struggling_concepts : []).map(
            (c: Record<string, unknown>) => ({
              name: String(c.concept_label || c.name || c.concept_id || "Concept"),
              students_count: Number(c.student_count ?? c.students_count ?? 0),
              wrong: Number(c.times_wrong ?? c.wrong ?? 0),
              tested: Number(c.times_tested ?? c.tested ?? 0),
              misconception: String(c.last_misconception || c.misconception || ""),
            }),
          ),
        });
      }
    } catch (err) {
      setError(apiError(err, "Could not load your teacher dashboard summary."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    return deferRequest(loadSummary);
  }, [loadSummary]);

  const teacherFirstName =
    user?.first_name || user?.name?.split(" ")[0] || "Teacher";

  const stats = data?.stats;
  const reviewLessons = data?.review_lessons || [];
  const jobs = data?.generation_jobs || [];
  const struggling = data?.struggling_concepts || [];

  return (
    <div className="w-full min-h-screen bg-[#fff8ec] flex">
      <TeacherSidebar />

      <main className="flex-1 min-w-0 p-6 sm:p-10 lg:p-12 pt-20 lg:pt-10 overflow-y-auto">
        {/* Top Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
          <div>
            <h1 className="text-3xl sm:text-4xl font-black text-[#10292e] tracking-tight">
              Welcome back, {teacherFirstName}
            </h1>
            <p className="text-sm text-[#5a6e70] font-medium mt-1">
              Live overview of your courses, lessons, generation jobs, and student mastery.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
            <Link
              href="/teacher/courses"
              className="rounded-full border border-[#d2dcd7] bg-white hover:bg-[#fafaf8] text-[#10292e] font-extrabold text-sm px-5 py-2.5 transition-all shadow-xs"
            >
              Manage courses
            </Link>
            <Link
              href="/teacher/ai-generation"
              className="inline-flex items-center gap-1.5 bg-[#ffa11f] hover:brightness-95 active:scale-[0.98] text-[#10292e] font-extrabold text-sm px-6 py-2.5 rounded-full transition-all shadow-xs"
            >
              <Sparkles className="w-4 h-4" />
              Generate lesson
            </Link>
          </div>
        </div>

        {loading && (
          <div className="py-24 flex flex-col items-center justify-center gap-3">
            <MangoIcon size={56} animated />
            <p className="text-sm font-bold text-[#607274]">Loading live teaching analytics…</p>
          </div>
        )}

        {!loading && error && (
          <div className="max-w-md mx-auto my-12 rounded-3xl border border-[#f5c6cb] bg-white p-8 text-center shadow-xs">
            <AlertCircle className="w-10 h-10 text-[#b4233c] mx-auto mb-3" />
            <h2 className="text-lg font-extrabold text-[#10292e] mb-2">Dashboard unavailable</h2>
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

        {!loading && !error && stats && (
          <>
            {/* 4 Metric Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 mb-8">
              <Link
                href="/teacher/courses"
                className="bg-white rounded-3xl p-6 border border-[#e8eeea] shadow-xs hover:shadow-md transition-all"
              >
                <div className="text-4xl font-black text-[#10292e] tracking-tight mb-1">
                  {stats.courses_count}
                </div>
                <div className="text-sm font-bold text-[#5a6e70]">Courses</div>
                <div className="mt-3 text-xs font-semibold text-[#118a80]">
                  Manage modules &amp; lessons →
                </div>
              </Link>

              <Link
                href="/teacher/lessons"
                className="bg-white rounded-3xl p-6 border border-[#e8eeea] shadow-xs hover:shadow-md transition-all"
              >
                <div className="text-4xl font-black text-[#10292e] tracking-tight mb-1">
                  {stats.lessons_count}
                </div>
                <div className="text-sm font-bold text-[#5a6e70]">Lessons</div>
                <div className="mt-3 text-xs font-semibold text-[#118a80]">
                  {stats.published_lessons_count} published
                </div>
              </Link>

              <Link
                href="/teacher/lessons"
                className="bg-white rounded-3xl p-6 border border-[#e8eeea] shadow-xs hover:shadow-md transition-all"
              >
                <div className="text-4xl font-black text-[#ffa11f] tracking-tight mb-1">
                  {stats.awaiting_review_count}
                </div>
                <div className="text-sm font-bold text-[#5a6e70]">Awaiting review</div>
                <div className="mt-3 text-xs font-semibold text-[#a96310]">
                  Drafts &amp; pending versions
                </div>
              </Link>

              <Link
                href="/teacher/students"
                className="bg-white rounded-3xl p-6 border border-[#e8eeea] shadow-xs hover:shadow-md transition-all"
              >
                <div className="text-4xl font-black text-[#10292e] tracking-tight mb-1">
                  {stats.students_count}
                </div>
                <div className="text-sm font-bold text-[#5a6e70]">Students</div>
                <div className="mt-3 text-xs font-semibold text-[#118a80]">
                  {stats.checkpoint_accuracy !== null
                    ? `${stats.checkpoint_accuracy}% checkpoint accuracy`
                    : "View performance →"}
                </div>
              </Link>
            </div>

            {/* 2-Column Main Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left: Lessons & Review Queue */}
              <section className="lg:col-span-7 bg-white rounded-3xl p-6 border border-[#e8eeea] shadow-xs">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-lg font-black text-[#10292e]">Recent lessons &amp; review queue</h2>
                  <Link
                    href="/teacher/lessons"
                    className="text-xs font-bold text-[#118a80] hover:underline"
                  >
                    Open all →
                  </Link>
                </div>

                {reviewLessons.length === 0 ? (
                  <div className="py-10 text-center rounded-2xl bg-[#fafaf8] border border-dashed border-[#e8eeea]">
                    <p className="text-sm font-bold text-[#10292e] mb-1">No lessons yet</p>
                    <p className="text-xs text-[#607274] mb-4">
                      Generate your first AI lesson to review and publish it to a course.
                    </p>
                    <Link
                      href="/teacher/ai-generation"
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#ffa11f] px-4 py-2 text-xs font-extrabold text-[#10292e]"
                    >
                      Generate lesson
                    </Link>
                  </div>
                ) : (
                  <div className="divide-y divide-[#f0f4f2]">
                    {reviewLessons.map((lesson) => (
                      <Link
                        key={lesson.id}
                        href={`/teacher/lessons?lessonId=${encodeURIComponent(lesson.id)}`}
                        className="flex items-center justify-between gap-3 py-3.5 hover:bg-[#fafaf8] px-2 rounded-xl transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-extrabold text-[#10292e] truncate">
                            {lesson.topic}
                          </p>
                          <p className="text-xs text-[#5a6e70]">
                            {lesson.course} · {lesson.version}
                          </p>
                        </div>
                        <span
                          className={`text-[10px] font-black uppercase px-2.5 py-1 rounded-full shrink-0 ${
                            lesson.state === "APPROVED" && lesson.status === "published"
                              ? "bg-[#e6f7ec] text-[#1e7e34]"
                              : lesson.state === "REJECTED"
                                ? "bg-[#fff0f2] text-[#b4233c]"
                                : "bg-[#fff3db] text-[#a96310]"
                          }`}
                        >
                          {lesson.state === "APPROVED" && lesson.status === "published"
                            ? "Published"
                            : lesson.state === "REJECTED"
                              ? "Needs revision"
                              : "Draft / Review"}
                        </span>
                      </Link>
                    ))}
                  </div>
                )}
              </section>

              {/* Right Column: Generation Jobs & Students Needing Support */}
              <div className="lg:col-span-5 space-y-6">
                <section className="bg-white rounded-3xl p-6 border border-[#e8eeea] shadow-xs">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-lg font-black text-[#10292e]">AI generation jobs</h2>
                    <Link
                      href="/teacher/ai-generation"
                      className="text-xs font-bold text-[#118a80] hover:underline"
                    >
                      New job →
                    </Link>
                  </div>

                  {jobs.length === 0 ? (
                    <p className="text-xs text-[#607274] py-4">
                      No recent lesson generation jobs recorded yet.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {jobs.map((job) => (
                        <div
                          key={job.id}
                          className="rounded-2xl border border-[#e8eeea] bg-[#fafaf8] p-3.5"
                        >
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <span className="text-xs font-extrabold text-[#10292e] truncate">
                              {job.topic}
                            </span>
                            <span
                              className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                                job.status === "completed"
                                  ? "bg-[#e6f7ec] text-[#1e7e34]"
                                  : job.status === "failed"
                                    ? "bg-[#fff0f2] text-[#b4233c]"
                                    : "bg-[#e6f5f2] text-[#118a80]"
                              }`}
                            >
                              {job.status}
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-[#e8eeea] overflow-hidden mb-1.5">
                            <div
                              className="h-full rounded-full bg-[#118a80] transition-all"
                              style={{ width: `${Math.min(100, Math.max(0, job.progress))}%` }}
                            />
                          </div>
                          <p className="text-[11px] text-[#607274] truncate">{job.message}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className="bg-white rounded-3xl p-6 border border-[#e8eeea] shadow-xs">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-lg font-black text-[#10292e]">Concepts needing support</h2>
                    <Link
                      href="/teacher/students"
                      className="text-xs font-bold text-[#118a80] hover:underline"
                    >
                      Details →
                    </Link>
                  </div>

                  {struggling.length === 0 ? (
                    <p className="text-xs text-[#607274] py-4">
                      No struggling concepts recorded from student checkpoints yet.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {struggling.slice(0, 5).map((item) => (
                        <div
                          key={item.name}
                          className="flex items-center justify-between gap-2 rounded-2xl bg-[#fafaf8] border border-[#e8eeea] px-3.5 py-2.5"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-extrabold text-[#10292e] truncate">
                              {item.name}
                            </p>
                            <p className="text-[11px] text-[#607274] truncate">
                              {item.wrong} missed / {item.tested} attempts
                            </p>
                          </div>
                          <span className="rounded-full bg-[#fff3db] px-2.5 py-1 text-[10px] font-black text-[#a96310] shrink-0">
                            {item.students_count} {item.students_count === 1 ? "student" : "students"}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
