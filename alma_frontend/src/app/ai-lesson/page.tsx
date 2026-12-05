"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import Sidebar from "@/components/Sidebar";
import MangoIcon from "@/components/MangoIcon";
import api from "@/services/api";
import { lessonPlayerHref } from "@/utils/toPlayerLesson";
import type { LessonSummary } from "@/types/Lesson.type";
import { Check, Sparkles, FileText, CheckSquare, BookOpen, Flame, Code2 } from "lucide-react";

interface ConceptItem {
  concept_id: string;
  concept_label: string;
  times_tested: number;
  times_wrong: number;
  last_misconception?: string | null;
}

interface StudentRuntimeProfile {
  first_name?: string;
  last_name?: string;
  grade_level?: string;
  archetype?: string;
  current_streak?: number;
  lessons_completed?: number;
  struggling_concepts?: ConceptItem[];
}

interface PracticeSetSummary {
  practice_id: string;
  topic: string;
  programming_language?: string;
  grade_level?: string;
  puzzles?: unknown[];
  exercises?: unknown[];
}

export default function AILearningJourneyPage() {
  const { data: session } = useSession();
  const [profile, setProfile] = useState<StudentRuntimeProfile | null>(null);
  const [lessons, setLessons] = useState<LessonSummary[]>([]);
  const [practiceSets, setPracticeSets] = useState<PracticeSetSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    const studentId = session?.backendId || "me";
    void Promise.allSettled([
      api.get(`/runtime/students/${encodeURIComponent(studentId)}`, { signal: controller.signal }),
      api.get("/lessons/my-lessons", { signal: controller.signal }),
      api.get("/practice", { signal: controller.signal }),
    ]).then(([profileRes, lessonsRes, practiceRes]) => {
      if (controller.signal.aborted) return;
      if (profileRes.status === "fulfilled") {
        setProfile(profileRes.value.data?.data || profileRes.value.data);
      }
      if (lessonsRes.status === "fulfilled") {
        const d = lessonsRes.value.data?.data;
        const combined = [...(d?.available_lessons || []), ...(d?.teacher_lessons || [])];
        setLessons(combined);
      }
      if (practiceRes.status === "fulfilled") {
        const list = practiceRes.value.data?.data;
        if (Array.isArray(list)) setPracticeSets(list);
      }
      setLoading(false);
    });
    return () => controller.abort();
  }, [session?.backendId]);

  const studentName = profile?.first_name || session?.user?.name?.split(" ")[0] || "Learner";
  const completedCount = profile?.lessons_completed ?? 0;
  const totalCount = Math.max(lessons.length, completedCount, 1);
  const progressPct = Math.min(100, Math.round((completedCount / totalCount) * 100));
  const topStruggle = profile?.struggling_concepts?.slice().sort((a, b) => b.times_wrong - a.times_wrong)[0] || null;
  const nextLesson = lessons[0] || null;
  const nextPractice = practiceSets[0] || null;

  if (loading) {
    return (
      <div className="w-full min-h-screen flex bg-[#fff8ec]">
        <Sidebar />
        <main className="flex-1 flex items-center justify-center">
          <MangoIcon size={64} animated />
        </main>
      </div>
    );
  }

  return (
    <div className="w-full min-h-screen flex bg-[#fff8ec]">
      <Sidebar />

      <main className="flex-1 min-w-0 min-h-screen bg-[#fff8ec] px-5 sm:px-10 lg:px-12 pt-20 lg:pt-10 pb-24 md:pb-10 overflow-y-auto">
        <div className="mb-6">
          <span className="text-[#118a80] text-[11px] font-black uppercase tracking-wider block mb-1">
            STUDENT WORKSPACE
          </span>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-[#10292e] tracking-tight">
            AI learning journey
          </h1>
          <p className="text-xs sm:text-sm text-[#607274] mt-1 font-medium">
            Personalized from your runtime sessions, diagnostic checks, and practice arena progress.
          </p>
        </div>

        {/* Hero Banner */}
        <div className="bg-[#0f5953] rounded-3xl p-6 sm:p-8 text-white shadow-sm mb-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="flex-1">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span className="text-[10px] font-black tracking-wider uppercase text-emerald-300">
                PERSONALIZED FOR {studentName.toUpperCase()}
              </span>
              {profile?.archetype && (
                <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-bold uppercase text-emerald-100">
                  {profile.archetype.replace(/_/g, " ")}
                </span>
              )}
              {(profile?.current_streak ?? 0) > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#ffa11f]/20 px-2.5 py-0.5 text-[10px] font-bold text-[#ffd84a]">
                  <Flame className="h-3 w-3" />
                  {profile?.current_streak}-day streak
                </span>
              )}
            </div>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-white">
              {nextLesson ? nextLesson.course_title || "Your Adaptive Coding Path" : "Your Adaptive Coding Path"}
            </h2>
            <p className="text-xs text-emerald-100/80 mt-1 mb-4">
              {profile?.grade_level || "Grade 8"} · {lessons.length} active lessons · {practiceSets.length} practice sets
            </p>

            <div className="flex items-center gap-3 max-w-md">
              <div className="flex-1 bg-[#0a3f3b] h-2.5 rounded-full overflow-hidden">
                <div className="bg-[#ffa11f] h-full rounded-full transition-all" style={{ width: `${progressPct}%` }} />
              </div>
              <span className="text-xs font-bold text-white shrink-0">
                {completedCount} / {totalCount} lessons
              </span>
            </div>
          </div>

          <div>
            <Link
              href={nextLesson ? lessonPlayerHref(nextLesson) : "/my-lessons"}
              className="inline-flex items-center justify-center px-7 py-3 rounded-full bg-[#ffa11f] hover:bg-[#ff9400] text-[#10292e] font-extrabold text-sm shadow-xs transition-colors"
            >
              Continue learning
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start mb-8">
          {/* Left Column: Learning Path */}
          <div className="lg:col-span-7 bg-white rounded-3xl p-6 sm:p-7 border border-[#e8eeea] shadow-xs space-y-4">
            <div>
              <h3 className="font-extrabold text-lg text-[#10292e]">Your learning path</h3>
              <p className="text-xs text-[#8a999b]">Live lessons from your enrolled courses and classrooms</p>
            </div>

            {lessons.length === 0 ? (
              <div className="rounded-2xl bg-[#fafaf8] p-6 text-center space-y-3">
                <p className="text-xs text-[#607274]">
                  No course lessons assigned yet. Explore Courses or jump into the whiteboard practice library!
                </p>
                <Link
                  href="/courses"
                  className="inline-block rounded-full bg-[#ffa11f] px-5 py-2 text-xs font-extrabold text-[#10292e]"
                >
                  Browse Courses
                </Link>
              </div>
            ) : (
              <div className="space-y-3 pt-2">
                {lessons.slice(0, 5).map((lesson, idx) => (
                  <Link
                    key={lesson._id}
                    href={lessonPlayerHref(lesson)}
                    className={`flex items-center justify-between p-4 rounded-2xl border transition-all ${
                      idx === 0
                        ? "bg-[#fffcf7] border-2 border-[#ffa11f] shadow-xs"
                        : "bg-[#fafaf8] border-[#f0f0eb] hover:border-[#ffa11f]/50"
                    }`}
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-full font-black text-xs flex items-center justify-center shrink-0 ${
                          idx === 0 ? "bg-[#ffa11f] text-[#10292e]" : "bg-[#e6f5f2] text-[#118a80]"
                        }`}
                      >
                        {idx === 0 ? idx + 1 : <Check className="w-4 h-4" />}
                      </div>
                      <div className="min-w-0">
                        <div className="font-extrabold text-sm text-[#10292e] truncate">{lesson.topic}</div>
                        <div className="text-xs text-[#8a999b] truncate">
                          {lesson.course_title || "Course"} · {lesson.programming_language || "Python"} ·{" "}
                          {lesson.target_duration_minutes || 15} min
                        </div>
                      </div>
                    </div>
                    <span
                      className={`text-xs font-extrabold shrink-0 ml-2 ${
                        idx === 0 ? "text-[#ffa11f]" : "text-[#118a80]"
                      }`}
                    >
                      {idx === 0 ? "Up next" : "Open"}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {/* Right Column: Adaptive Recommendations */}
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-[#fff9ea] rounded-3xl p-6 border border-[#fae2b8] shadow-xs space-y-3">
              <div className="flex items-center gap-2 text-[#10292e] font-extrabold text-sm">
                <Sparkles className="w-4 h-4 text-[#ffa11f]" />
                <span>Made for your next step</span>
              </div>

              {topStruggle ? (
                <>
                  <div>
                    <h4 className="font-black text-lg text-[#10292e]">{topStruggle.concept_label}</h4>
                    <p className="text-xs text-[#607274] mt-1 leading-relaxed">
                      {topStruggle.last_misconception ||
                        `Reviewed ${topStruggle.times_tested} times (${topStruggle.times_wrong} missed). A quick targeted practice will strengthen this concept.`}
                    </p>
                  </div>
                  <div className="text-[11px] text-[#8a999b] font-medium pt-1">
                    Adaptive misconception focus · AI tracked
                  </div>
                </>
              ) : (
                <div>
                  <h4 className="font-black text-lg text-[#10292e]">Keep building momentum</h4>
                  <p className="text-xs text-[#607274] mt-1 leading-relaxed">
                    Complete section checkpoints or try a coding challenge in the Practice Arena so ALMA can tailor recommendations for you.
                  </p>
                </div>
              )}

              <div className="pt-2 flex flex-wrap gap-4">
                <Link
                  href="/practice"
                  className="text-xs font-extrabold text-[#118a80] hover:underline flex items-center gap-1"
                >
                  Open Practice Arena &rarr;
                </Link>
                <Link
                  href="/teachers"
                  className="text-xs font-extrabold text-[#a96310] hover:underline flex items-center gap-1"
                >
                  Ask my teacher &rarr;
                </Link>
              </div>
            </div>

            <div className="bg-white rounded-3xl p-6 border border-[#e8eeea] shadow-xs space-y-3">
              <h4 className="font-extrabold text-base text-[#10292e]">Focus areas</h4>
              {profile?.struggling_concepts?.length ? (
                <div className="space-y-2.5 text-xs font-medium text-[#10292e]">
                  {profile.struggling_concepts.slice(0, 4).map((c, i) => (
                    <div key={c.concept_id} className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="font-mono text-[#8a999b] text-[11px]">0{i + 1}</span>
                        <span className="truncate">{c.concept_label}</span>
                      </div>
                      <span className="text-[11px] font-mono text-[#a96310] shrink-0">
                        {c.times_wrong} missed
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[#607274]">No struggling concepts flagged yet—great job!</p>
              )}
            </div>
          </div>
        </div>

        {/* Bottom Section: AI Study Kit */}
        <div className="bg-white rounded-3xl p-6 sm:p-8 border border-[#e8eeea] shadow-xs space-y-5">
          <div>
            <h3 className="font-extrabold text-lg text-[#10292e]">Your AI study kit</h3>
            <p className="text-xs text-[#8a999b]">Jump straight into visual lessons, coding practice, or quizzes.</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Link
              href={nextLesson ? lessonPlayerHref(nextLesson) : "/my-lessons"}
              className="p-5 rounded-2xl bg-[#e9f4fb] border border-[#d2e8f8] hover:border-[#2b88d8] transition-colors block"
            >
              <div className="flex items-center gap-2 font-extrabold text-xs text-[#10292e]">
                <FileText className="w-4 h-4 text-[#2b88d8]" />
                <span>Visual whiteboard lesson</span>
              </div>
              <div className="text-xs text-[#607274] mt-2 truncate">
                {nextLesson ? `${nextLesson.topic} · ${nextLesson.target_duration_minutes || 15} min` : "Explore My Lessons"}
              </div>
            </Link>

            <Link
              href="/practice"
              className="p-5 rounded-2xl bg-[#fff9ea] border border-[#fae2b8] hover:border-[#ffa11f] transition-colors block"
            >
              <div className="flex items-center gap-2 font-extrabold text-xs text-[#10292e]">
                <Code2 className="w-4 h-4 text-[#ffa11f]" />
                <span>AI Practice Arena</span>
              </div>
              <div className="text-xs text-[#607274] mt-2 truncate">
                {nextPractice
                  ? `${nextPractice.topic} · ${(nextPractice.exercises || []).length} coding challenges`
                  : "Interactive puzzles & tiered coding"}
              </div>
            </Link>

            <Link
              href="/quize"
              className="p-5 rounded-2xl bg-[#e6f5f2] border border-[#d2ede7] hover:border-[#118a80] transition-colors block"
            >
              <div className="flex items-center gap-2 font-extrabold text-xs text-[#10292e]">
                <CheckSquare className="w-4 h-4 text-[#118a80]" />
                <span>Course quizzes</span>
              </div>
              <div className="text-xs text-[#607274] mt-2">
                Test your recall &amp; review explanations
              </div>
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
