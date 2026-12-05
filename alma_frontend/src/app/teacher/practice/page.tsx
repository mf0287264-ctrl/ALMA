"use client";

import React, { useEffect, useState } from "react";
import { Code2, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import TeacherSidebar from "@/components/TeacherSidebar";
import api from "@/services/api";

interface CourseOption {
  _id: string;
  title: string;
}

interface PracticeSetItem {
  practice_id: string;
  topic: string;
  programming_language: string;
  grade_level: string;
  concepts_covered?: string[];
  puzzles?: { title: string }[];
  exercises?: { title: string; difficulty: string }[];
}

export default function TeacherPracticePage() {
  const [courses, setCourses] = useState<CourseOption[]>([]);
  const [sets, setSets] = useState<PracticeSetItem[]>([]);
  const [courseId, setCourseId] = useState("");
  const [topic, setTopic] = useState("For Loops in Python");
  const [language, setLanguage] = useState("Python");
  const [grade, setGrade] = useState("Grade 8");
  const [concepts, setConcepts] = useState("range() bounds\naccumulator pattern");
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    void Promise.allSettled([api.get("/courses"), api.get("/practice")]).then(
      ([coursesRes, practiceRes]) => {
        if (coursesRes.status === "fulfilled" && Array.isArray(coursesRes.value.data?.data)) {
          setCourses(coursesRes.value.data.data);
        }
        if (practiceRes.status === "fulfilled" && Array.isArray(practiceRes.value.data?.data)) {
          setSets(practiceRes.value.data.data);
        }
      },
    );
  }, []);

  async function handleGenerate(event: React.FormEvent) {
    event.preventDefault();
    if (!topic.trim() || generating) return;
    setGenerating(true);
    try {
      const res = await api.post("/practice/generate", {
        topic: topic.trim(),
        course_id: courseId || null,
        programming_language: language,
        grade_level: grade,
        concepts_to_cover: concepts
          .split("\n")
          .map((c) => c.trim())
          .filter(Boolean),
        provider: "gemini",
        model: "gemini-3.5-flash-lite",
      });
      const created: PracticeSetItem = res.data?.data || res.data;
      setSets((prev) => [created, ...prev.filter((s) => s.practice_id !== created.practice_id)]);
      toast.success(`Generated practice set "${created.topic}"!`);
    } catch {
      toast.error("Failed to generate practice set.");
    } finally {
      setGenerating(false);
    }
  }

  return (
    <div className="flex min-h-screen bg-[#fff8ec]">
      <TeacherSidebar />
      <main className="min-w-0 flex-1 px-5 pb-16 pt-20 sm:px-10 lg:pt-10">
        <div className="mx-auto max-w-[1200px] space-y-6">
          <header>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#fae2b8] bg-white px-3 py-1 text-[10px] font-extrabold text-[#a96310] mb-2">
              <Sparkles className="h-3 w-3" />
              COURSE PRACTICE GENERATOR
            </span>
            <h1 className="text-2xl sm:text-3xl font-black text-[#10292e]">
              Generate Practice Arena Sets
            </h1>
            <p className="text-xs sm:text-sm text-[#607274] mt-1">
              Create AI-authored logic puzzles and 3-tier coding exercises for your students.
            </p>
          </header>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form
              onSubmit={handleGenerate}
              className="lg:col-span-5 rounded-3xl border border-[#e8eeea] bg-white p-6 shadow-xs space-y-4"
            >
              <label className="block space-y-1">
                <span className="text-xs font-bold text-[#607274]">Topic *</span>
                <input
                  required
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  className="w-full rounded-xl border border-[#e8eeea] bg-[#fafaf8] px-3.5 py-2.5 text-sm text-[#10292e]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-bold text-[#607274]">Course (optional)</span>
                <select
                  value={courseId}
                  onChange={(e) => setCourseId(e.target.value)}
                  className="w-full rounded-xl border border-[#e8eeea] bg-[#fafaf8] px-3.5 py-2.5 text-sm text-[#10292e]"
                >
                  <option value="">General Practice Arena</option>
                  {courses.map((c) => (
                    <option key={c._id} value={c._id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-[#607274]">Language</span>
                  <select
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                    className="w-full rounded-xl border border-[#e8eeea] bg-[#fafaf8] px-3.5 py-2.5 text-sm text-[#10292e]"
                  >
                    <option value="Python">Python</option>
                    <option value="JavaScript">JavaScript</option>
                    <option value="C++">C++</option>
                    <option value="Java">Java</option>
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-[#607274]">Grade Level</span>
                  <select
                    value={grade}
                    onChange={(e) => setGrade(e.target.value)}
                    className="w-full rounded-xl border border-[#e8eeea] bg-[#fafaf8] px-3.5 py-2.5 text-sm text-[#10292e]"
                  >
                    {[6, 7, 8, 9, 10, 11, 12].map((g) => (
                      <option key={g} value={`Grade ${g}`}>
                        Grade {g}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-bold text-[#607274]">Concepts to Cover (one per line)</span>
                <textarea
                  rows={3}
                  value={concepts}
                  onChange={(e) => setConcepts(e.target.value)}
                  className="w-full rounded-xl border border-[#e8eeea] bg-[#fafaf8] px-3.5 py-2.5 text-sm text-[#10292e]"
                />
              </label>

              <button
                type="submit"
                disabled={generating}
                className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#ffa11f] px-5 py-3 text-xs font-extrabold text-[#10292e] hover:brightness-95 cursor-pointer disabled:opacity-50"
              >
                {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                {generating ? "Generating Practice Set…" : "Generate Practice Set"}
              </button>
            </form>

            <div className="lg:col-span-7 rounded-3xl border border-[#e8eeea] bg-white p-6 shadow-xs space-y-4">
              <h2 className="text-base font-black text-[#10292e]">
                Available Practice Sets ({sets.length})
              </h2>
              {sets.length === 0 ? (
                <p className="text-xs text-[#8a999b] py-8 text-center">No practice sets created yet.</p>
              ) : (
                <div className="space-y-3">
                  {sets.map((s) => (
                    <div
                      key={s.practice_id}
                      className="rounded-2xl border border-[#e8eeea] bg-[#fafaf8] p-4 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-black text-[#10292e] flex items-center gap-2">
                          <Code2 className="h-4 w-4 text-[#118a80]" />
                          {s.topic}
                        </h3>
                        <span className="text-[11px] font-mono text-[#607274]">
                          {s.programming_language} · {s.grade_level}
                        </span>
                      </div>
                      <p className="text-xs text-[#607274]">
                        {(s.exercises || []).length} tiered coding exercises · {(s.puzzles || []).length} logic puzzles
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
