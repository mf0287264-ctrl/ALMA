"use client";

import type {
  ChildProgress,
  LinkedChildSummary,
  LessonSessionSummary,
} from "@/types/Parent.type";
import { deferRequest } from "@/lib/defer-request";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import api from "@/services/api";
import {
  CheckCircle2,
  BookOpen,
  GraduationCap,
  FileCheck2,
  HelpCircle,
  Loader2,
  Award,
} from "lucide-react";

export default function ParentProgressPage() {
  const [children, setChildren] = useState<LinkedChildSummary[]>([]);
  const [selectedChildId, setSelectedChildId] = useState<string>("");
  const [progressData, setProgressData] = useState<ChildProgress | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingProgress, setLoadingProgress] = useState(false);

  const loadChildren = async () => {
    setLoading(true);
    try {
      const res = await api.get("/parents/children");
      const kids: LinkedChildSummary[] = Array.isArray(res.data?.data) ? res.data.data : [];
      setChildren(kids);
      if (kids.length > 0) {
        const requestedId =
          typeof window !== "undefined"
            ? new URLSearchParams(window.location.search).get("childId")
            : null;
        const matched = requestedId
          ? kids.find((k) => (k._id || k.student_id) === requestedId)
          : null;
        setSelectedChildId(matched ? matched._id || matched.student_id : kids[0]._id || kids[0].student_id);
      }
    } catch {
      setChildren([]);
    } finally {
      setLoading(false);
    }
  };

  const loadChildProgress = async (cid: string) => {
    setLoadingProgress(true);
    try {
      const res = await api.get<{ data?: ChildProgress }>(`/parents/child/${cid}/progress`);
      setProgressData(res.data?.data || null);
    } catch {
      setProgressData(null);
    } finally {
      setLoadingProgress(false);
    }
  };

  useEffect(() => {
    return deferRequest(() => {
      loadChildren();
    });
  }, []);

  useEffect(() => {
    return deferRequest(() => {
      if (selectedChildId) {
        setProgressData(null);
        loadChildProgress(selectedChildId);
      }
    });
  }, [selectedChildId]);

  const activeChild =
    children.find((c) => (c._id || c.student_id) === selectedChildId) || children[0];

  const childName = activeChild
    ? `${activeChild.first_name} ${activeChild.last_name}`
    : "Your child";

  const initials = (first?: string, last?: string) => {
    const f = (first || "").trim();
    const l = (last || "").trim();
    if (!f && !l) return "ST";
    return `${f[0] || ""}${l[0] || ""}`.toUpperCase();
  };

  const concepts = progressData?.struggling_concepts || [];
  const accuracy = progressData?.checkpoint_accuracy ?? null;
  const correctCount = progressData?.checkpoints_correct ?? 0;
  const totalCount = progressData?.checkpoints_total ?? 0;
  const sessions = progressData?.sessions || [];
  const enrolledCourses = progressData?.enrolled_courses || [];
  const quizzes = progressData?.quiz_attempts || [];
  const assessments = progressData?.assessment_submissions || [];

  return (
    <div className="p-6 md:p-10 max-w-7xl mx-auto space-y-8 select-none">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight text-[#10292e]">
            Progress & Mastery
          </h1>
          <p className="text-sm md:text-base text-[#607274] mt-1 font-medium">
            Enrolled courses, diagnostic checkpoints, assessments, and concept mastery for {childName}.
          </p>
        </div>
      </div>

      {/* Child Selector Pills */}
      {Array.isArray(children) && children.length > 0 ? (
        <div className="flex items-center gap-3 flex-wrap">
          <span className="text-xs font-bold text-[#8a999b] uppercase tracking-wider">
            Viewing
          </span>
          {children.map((child) => {
            const cid = child._id || child.student_id;
            const isSelected = cid === (activeChild?._id || activeChild?.student_id);
            return (
              <button
                key={cid}
                onClick={() => setSelectedChildId(cid)}
                className={`flex items-center gap-2.5 px-3.5 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer ${
                  isSelected
                    ? "bg-[#fff7ee] text-[#10292e] border-2 border-[#ffa11f] shadow-xs"
                    : "bg-white text-[#607274] border border-[#e8eeea] hover:border-[#ffa11f]/60"
                }`}
              >
                <span className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-black bg-[#e2f7ed] text-[#118a80]">
                  {initials(child.first_name, child.last_name)}
                </span>
                <span>
                  {child.first_name} {child.last_name}
                </span>
              </button>
            );
          })}
          {loadingProgress && <Loader2 size={14} className="animate-spin text-[#ffa11f]" />}
        </div>
      ) : !loading ? (
        <div className="bg-white rounded-3xl p-8 border border-[#ece8de] text-center">
          <p className="text-sm font-bold text-[#10292e]">No children linked yet</p>
          <p className="text-xs text-[#7f9092] mt-1">
            Link a child account first to view their real-time progress and curriculum mastery.
          </p>
          <Link
            href="/parent/children"
            className="mt-4 inline-block px-5 py-2 rounded-full bg-[#ffa11f] text-[#10292e] text-xs font-extrabold hover:bg-[#ff9505]"
          >
            Link a child
          </Link>
        </div>
      ) : null}

      {/* Enrolled Courses Progress */}
      {enrolledCourses.length > 0 && (
        <div className="bg-white rounded-3xl p-6 md:p-8 border border-[#ece8de] shadow-2xs space-y-5">
          <div className="flex items-center gap-2">
            <GraduationCap size={20} className="text-[#118a80]" />
            <h2 className="text-xl font-extrabold text-[#10292e]">Enrolled Courses</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {enrolledCourses.map((course) => (
              <div
                key={course.course_id}
                className="p-4 rounded-2xl bg-[#fffcf7] border border-[#f0ede4] space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-extrabold text-sm text-[#10292e]">{course.title}</h3>
                    <p className="text-[11px] text-[#8a999b] mt-0.5">
                      {course.category || "Programming"} · {course.level || "Standard"}
                    </p>
                  </div>
                  <span className="text-xs font-black text-[#118a80] shrink-0">
                    {course.progress_percent}%
                  </span>
                </div>
                <div className="w-full bg-[#e8eeea] h-2.5 rounded-full overflow-hidden">
                  <div
                    style={{ width: `${course.progress_percent}%` }}
                    className="bg-[#118a80] h-full rounded-full transition-all duration-500"
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] font-bold text-[#7f9092]">
                  <span>
                    {course.completed_lessons} of {course.total_lessons} lessons completed
                  </span>
                  {course.is_completed && (
                    <span className="inline-flex items-center gap-1 text-[#118a80]">
                      <Award size={12} /> Done
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Middle Grid: Curriculum Overview & Accuracy */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Curriculum Progress Card */}
        <div className="lg:col-span-8 bg-white rounded-3xl p-6 md:p-8 border border-[#ece8de] shadow-2xs space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-extrabold text-[#10292e]">Recent Curriculum Progress</h2>
          </div>

          <div className="space-y-3 pt-2">
            {sessions.length === 0 ? (
              <div className="p-8 rounded-2xl bg-[#faf8f5] border border-dashed border-[#e8eeea] text-center">
                <BookOpen className="w-8 h-8 text-[#ffa11f] mx-auto mb-2 opacity-60" />
                <p className="font-extrabold text-sm text-[#10292e]">
                  No lesson sessions recorded yet
                </p>
                <p className="text-xs text-[#7f9092] mt-1">
                  When {childName} starts and completes interactive lessons, session records will
                  appear here.
                </p>
              </div>
            ) : (
              sessions.slice(0, 6).map((s: LessonSessionSummary, idx: number) => {
                const isCompleted = s.status === "completed";
                const isAbandoned = s.status === "abandoned";
                return (
                  <div
                    key={s.session_id || idx}
                    className="flex items-center justify-between p-4 rounded-2xl bg-[#fffcf7] border border-[#f0ede4] gap-3"
                  >
                    <div className="min-w-0">
                      <p className="font-extrabold text-sm text-[#10292e] truncate">
                        {s.lesson_title || "Interactive Lesson"}
                      </p>
                      <p className="text-xs text-[#7f9092] mt-0.5">
                        {s.course_name ? `${s.course_name} · ` : ""}
                        Section {s.current_section_order || 1} of {s.total_sections || 4}
                      </p>
                    </div>
                    <span
                      className={`text-xs font-bold px-3 py-1 rounded-full shrink-0 capitalize ${
                        isCompleted
                          ? "bg-[#e6f5f2] text-[#118a80]"
                          : isAbandoned
                          ? "bg-[#fff1f2] text-[#e11d48]"
                          : "bg-[#fff7ee] text-[#ffa11f]"
                      }`}
                    >
                      {s.status || "active"}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Checkpoint Accuracy Card */}
        <div className="lg:col-span-4 bg-white rounded-3xl p-6 md:p-8 border border-[#ece8de] shadow-2xs flex flex-col justify-between">
          <div>
            <h2 className="text-xl font-extrabold text-[#10292e]">Checkpoint accuracy</h2>
            <p className="text-xs text-[#7f9092] mt-1 font-medium">
              From evaluated lesson checkpoints
            </p>
          </div>

          <div className="my-8 text-center">
            <span className="text-6xl md:text-7xl font-black text-[#10292e] tracking-tight">
              {accuracy != null ? `${accuracy}%` : "—"}
            </span>
            <p className="text-sm font-bold text-[#7f9092] mt-3">
              {totalCount > 0
                ? `${correctCount} of ${totalCount} answers correct`
                : "No checkpoints attempted yet"}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 text-center">
            <div className="p-3 rounded-2xl bg-[#fffcf7] border border-[#f0ede4]">
              <span className="text-[10px] font-bold text-[#8a999b] block">Quiz avg</span>
              <span className="text-lg font-black text-[#10292e]">
                {progressData?.quiz_average != null ? `${progressData.quiz_average}%` : "—"}
              </span>
            </div>
            <div className="p-3 rounded-2xl bg-[#fffcf7] border border-[#f0ede4]">
              <span className="text-[10px] font-bold text-[#8a999b] block">Assessments</span>
              <span className="text-lg font-black text-[#10292e]">
                {progressData?.assessment_average != null
                  ? `${progressData.assessment_average}%`
                  : "—"}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Assessments & Quizzes Grid */}
      {(assessments.length > 0 || quizzes.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-3xl p-6 md:p-7 border border-[#ece8de] shadow-2xs space-y-4">
            <div className="flex items-center gap-2">
              <FileCheck2 size={18} className="text-[#118a80]" />
              <h2 className="text-lg font-extrabold text-[#10292e]">Assessment Submissions</h2>
            </div>
            {assessments.length === 0 ? (
              <p className="text-xs text-[#7f9092] py-4">No assessments submitted yet.</p>
            ) : (
              <div className="space-y-2.5">
                {assessments.slice(0, 5).map((a) => (
                  <div
                    key={a._id}
                    className="flex items-center justify-between p-3.5 rounded-2xl bg-[#fffcf7] border border-[#f0ede4]"
                  >
                    <div>
                      <p className="font-extrabold text-sm text-[#10292e]">{a.title}</p>
                      <p className="text-[11px] text-[#8a999b]">
                        {a.submitted_at
                          ? new Date(a.submitted_at).toLocaleDateString("en-US", {
                              month: "short",
                              day: "numeric",
                            })
                          : "Recent"}
                      </p>
                    </div>
                    <span
                      className={`text-xs font-bold px-3 py-1 rounded-full ${
                        a.passed
                          ? "bg-[#e6f5f2] text-[#118a80]"
                          : "bg-[#fff1f2] text-[#e11d48]"
                      }`}
                    >
                      {a.score_percent}% · {a.passed ? "Passed" : "Review"}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white rounded-3xl p-6 md:p-7 border border-[#ece8de] shadow-2xs space-y-4">
            <div className="flex items-center gap-2">
              <HelpCircle size={18} className="text-[#ffa11f]" />
              <h2 className="text-lg font-extrabold text-[#10292e]">Recent Quiz Attempts</h2>
            </div>
            {quizzes.length === 0 ? (
              <p className="text-xs text-[#7f9092] py-4">No quizzes attempted yet.</p>
            ) : (
              <div className="space-y-2.5">
                {quizzes.slice(0, 5).map((q) => (
                  <div
                    key={q._id}
                    className="flex items-center justify-between p-3.5 rounded-2xl bg-[#fffcf7] border border-[#f0ede4]"
                  >
                    <div>
                      <p className="font-extrabold text-sm text-[#10292e]">{q.title}</p>
                      <p className="text-[11px] text-[#8a999b]">
                        {q.total_questions > 0
                          ? `${q.score} / ${q.total_questions} correct`
                          : "Completed"}
                        {q.completed_at
                          ? ` · ${new Date(q.completed_at).toLocaleDateString("en-US", {
                              month: "short",
                              day: "numeric",
                            })}`
                          : ""}
                      </p>
                    </div>
                    <span className="bg-[#fff7ee] text-[#b45309] text-xs font-bold px-3 py-1 rounded-full">
                      {q.score_percent}%
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Concepts To Practice Card */}
      <div className="bg-white rounded-3xl p-6 md:p-8 border border-[#ece8de] shadow-2xs space-y-6">
        <h2 className="text-xl font-extrabold text-[#10292e]">Concepts to practice</h2>

        {concepts.length === 0 ? (
          <div className="p-6 rounded-2xl bg-[#f0fbf8] border border-[#d2f1e8] text-center">
            <CheckCircle2 className="w-8 h-8 text-[#118a80] mx-auto mb-2" />
            <p className="font-extrabold text-sm text-[#118a80]">No concept roadblocks detected</p>
            <p className="text-xs text-[#607274] mt-1">
              {childName} is currently on track with all evaluated learning objectives.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {concepts.map((concept) => {
              const wrong = concept.times_wrong ?? 0;
              const tested = concept.times_tested ?? 0;
              const wrongPercent = tested > 0 ? Math.round((wrong / tested) * 100) : 0;

              return (
                <div
                  key={concept.concept_id}
                  className="flex flex-col md:flex-row md:items-center justify-between p-4 sm:p-5 rounded-2xl bg-[#fffcf7] border border-[#f0ede4] gap-4"
                >
                  <div className="flex-1 min-w-0">
                    <h3 className="font-extrabold text-sm md:text-base text-[#10292e]">
                      {concept.concept_label || concept.concept_id}
                    </h3>
                    <p className="text-xs text-[#7f9092] mt-1">
                      Tested: {tested} · Wrong: {wrong}
                      {concept.last_diagnosed_misconception
                        ? ` · Note: ${concept.last_diagnosed_misconception}`
                        : ""}
                    </p>
                  </div>

                  <div className="w-full md:w-56 shrink-0">
                    <div className="w-full bg-[#e8eeea] h-3 rounded-full overflow-hidden flex">
                      <div
                        style={{ width: `${wrongPercent}%` }}
                        className="bg-[#f25c78] h-full rounded-l-full"
                      />
                      <div
                        style={{ width: `${100 - wrongPercent}%` }}
                        className="bg-[#118a80] h-full rounded-r-full"
                      />
                    </div>
                    <div className="flex justify-between text-[10px] font-bold text-[#8a999b] mt-1">
                      <span>{wrong} struggles</span>
                      <span>{Math.max(0, tested - wrong)} mastered</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
