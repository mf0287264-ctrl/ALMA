"use client";
import { deferRequest } from "@/lib/defer-request";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  BookOpen,
  Code2,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Sparkles,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import TeacherSidebar from "@/components/TeacherSidebar";
import MangoIcon from "@/components/MangoIcon";
import api from "@/services/api";
import { apiError } from "@/lib/api-error";
import {
  AI_PROVIDER_DEFAULTS,
  AI_PROVIDER_OPTIONS,
  AUTO_MODEL_VALUE,
  type AiProvider,
  buildAiProviderPayload,
  DEFAULT_AI_PROVIDER,
  getDefaultModelForProvider,
  getModelsForProvider,
  loadSavedAiSettings,
  normalizeAiProvider,
  resolveModelForProvider,
  saveAiSettings,
} from "@/lib/ai-models";

interface CourseOption {
  _id: string;
  title: string;
}

interface LessonOption {
  _id: string;
  topic: string;
  course_id?: string | null;
  module_id?: string | null;
  programming_language?: string;
  grade_level?: string;
  spec?: { learning_objectives?: string[] } | null;
}

interface PracticeSetItem {
  practice_id: string;
  topic: string;
  course_id?: string | null;
  module_id?: string | null;
  lesson_id?: string | null;
  course_title?: string | null;
  lesson_title?: string | null;
  status?: "draft" | "published" | "archived";
  programming_language: string;
  grade_level: string;
  concepts_covered?: string[];
  puzzles?: { title: string }[];
  exercises?: { title: string; difficulty: string }[];
}

function TeacherPracticeContent() {
  const searchParams = useSearchParams();
  const initialCourseId = searchParams.get("courseId") || "";
  const initialLessonId = searchParams.get("lessonId") || "";

  const [courses, setCourses] = useState<CourseOption[]>([]);
  const [lessons, setLessons] = useState<LessonOption[]>([]);
  const [sets, setSets] = useState<PracticeSetItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [courseId, setCourseId] = useState(initialCourseId);
  const [lessonId, setLessonId] = useState(initialLessonId);
  const [filterCourseId, setFilterCourseId] = useState(initialCourseId);
  const [topic, setTopic] = useState("For Loops in Python");
  const [language, setLanguage] = useState("Python");
  const [grade, setGrade] = useState("Grade 8");
  const [concepts, setConcepts] = useState("range() bounds\naccumulator pattern");
  const [status, setStatus] = useState<"published" | "draft">("published");
  const [llmProvider, setLlmProvider] = useState<AiProvider>(DEFAULT_AI_PROVIDER);
  const [generatorModel, setGeneratorModel] = useState<string>(
    AI_PROVIDER_DEFAULTS[DEFAULT_AI_PROVIDER],
  );
  const [generating, setGenerating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    return deferRequest(() => {
      const saved = loadSavedAiSettings();
      setLlmProvider(saved.provider);
      setGeneratorModel(saved.model);
    });
  }, []);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const [coursesRes, lessonsRes, practiceRes] = await Promise.allSettled([
        api.get("/courses"),
        api.get("/lessons?summary=true"),
        api.get("/practice"),
      ]);
      const courseList: CourseOption[] =
        coursesRes.status === "fulfilled" && Array.isArray(coursesRes.value.data?.data)
          ? coursesRes.value.data.data
          : [];
      const lessonList: LessonOption[] =
        lessonsRes.status === "fulfilled" && Array.isArray(lessonsRes.value.data?.data)
          ? lessonsRes.value.data.data
          : [];
      const setList: PracticeSetItem[] =
        practiceRes.status === "fulfilled" && Array.isArray(practiceRes.value.data?.data)
          ? practiceRes.value.data.data
          : [];

      setCourses(courseList);
      setLessons(lessonList);
      setSets(setList);

      if (initialLessonId) {
        const matched = lessonList.find((l) => String(l._id) === initialLessonId);
        if (matched) {
          if (matched.course_id) setCourseId(String(matched.course_id));
          setTopic(matched.topic || "Practice Set");
          if (matched.programming_language) setLanguage(matched.programming_language);
          if (matched.grade_level) setGrade(matched.grade_level);
          if (matched.spec?.learning_objectives?.length) {
            setConcepts(matched.spec.learning_objectives.slice(0, 4).join("\n"));
          }
        }
      }
    } catch {
      toast.error("Could not load practice workspace.");
    } finally {
      setLoading(false);
    }
  }, [initialLessonId]);

  useEffect(() => {
    return deferRequest(loadWorkspace);
  }, [loadWorkspace]);

  const availableLessons = useMemo(() => {
    if (!courseId) return lessons;
    return lessons.filter((l) => String(l.course_id || "") === String(courseId));
  }, [lessons, courseId]);

  const selectedLesson = useMemo(
    () => lessons.find((l) => String(l._id) === String(lessonId)) || null,
    [lessons, lessonId],
  );

  function handleSelectLesson(nextLessonId: string) {
    setLessonId(nextLessonId);
    const chosen = lessons.find((l) => String(l._id) === nextLessonId);
    if (chosen) {
      if (!courseId && chosen.course_id) setCourseId(String(chosen.course_id));
      if (chosen.topic) setTopic(chosen.topic);
      if (chosen.programming_language) setLanguage(chosen.programming_language);
      if (chosen.grade_level) setGrade(chosen.grade_level);
      if (chosen.spec?.learning_objectives?.length) {
        setConcepts(chosen.spec.learning_objectives.slice(0, 4).join("\n"));
      }
    }
  }

  async function handleGenerate(event: React.FormEvent) {
    event.preventDefault();
    if (!topic.trim() || generating) return;
    setGenerating(true);
    try {
      const res = await api.post("/practice/generate", {
        topic: topic.trim(),
        course_id: courseId || selectedLesson?.course_id || null,
        module_id: selectedLesson?.module_id || null,
        lesson_id: lessonId || null,
        status,
        programming_language: language,
        grade_level: grade,
        concepts_to_cover: concepts
          .split("\n")
          .map((c) => c.trim())
          .filter(Boolean),
        ...buildAiProviderPayload(llmProvider, generatorModel),
      });
      const created: PracticeSetItem = res.data?.data || res.data;
      setSets((prev) => [created, ...prev.filter((s) => s.practice_id !== created.practice_id)]);
      toast.success(
        lessonId
          ? `Generated practice set "${created.topic}" and linked to the lesson!`
          : `Generated practice set "${created.topic}"!`,
      );
    } catch (err) {
      toast.error(apiError(err, "Failed to generate practice set."));
    } finally {
      setGenerating(false);
    }
  }

  async function handleAssignUpdate(
    setItem: PracticeSetItem,
    patch: { course_id?: string | null; lesson_id?: string | null; status?: "published" | "draft" },
  ) {
    setBusyId(setItem.practice_id);
    try {
      const res = await api.patch(`/practice/${encodeURIComponent(setItem.practice_id)}`, patch);
      const updated: PracticeSetItem = res.data?.data || res.data;
      setSets((prev) => prev.map((s) => (s.practice_id === setItem.practice_id ? updated : s)));
      toast.success("Practice set placement updated.");
    } catch (err) {
      toast.error(apiError(err, "Could not update practice set."));
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteSet(practiceId: string, setTopic: string) {
    if (!window.confirm(`Delete practice set "${setTopic}"?`)) return;
    setBusyId(practiceId);
    try {
      await api.delete(`/practice/${encodeURIComponent(practiceId)}`);
      setSets((prev) => prev.filter((s) => s.practice_id !== practiceId));
      toast.success(`Deleted "${setTopic}".`);
    } catch (err) {
      toast.error(apiError(err, "Could not delete practice set."));
    } finally {
      setBusyId(null);
    }
  }

  const filteredSets = useMemo(() => {
    if (!filterCourseId) return sets;
    return sets.filter((s) => String(s.course_id || "") === String(filterCourseId));
  }, [sets, filterCourseId]);

  return (
    <div className="flex min-h-screen bg-[#fff8ec]">
      <TeacherSidebar />
      <main className="min-w-0 flex-1 px-5 pb-16 pt-20 sm:px-10 lg:pt-10">
        <div className="mx-auto max-w-[1250px] space-y-6">
          <header className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#fae2b8] bg-white px-3 py-1 text-[10px] font-extrabold text-[#a96310] mb-2">
                <Sparkles className="h-3 w-3" />
                COURSE &amp; LESSON PRACTICE GENERATOR
              </span>
              <h1 className="text-2xl sm:text-3xl font-black text-[#10292e]">
                Generate Practice Arena Sets
              </h1>
              <p className="text-xs sm:text-sm text-[#607274] mt-1">
                Assign AI-authored logic puzzles and 3-tier coding exercises directly to a course and specific lesson.
              </p>
            </div>
            {courseId && (
              <Link
                href={`/teacher/courses/${encodeURIComponent(courseId)}`}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#d2dcd7] bg-white px-4 py-2 text-xs font-extrabold text-[#10292e] hover:border-[#ffa11f]"
              >
                <BookOpen className="h-3.5 w-3.5 text-[#118a80]" />
                Back to Course Builder
              </Link>
            )}
          </header>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <form
              onSubmit={handleGenerate}
              className="lg:col-span-5 rounded-3xl border border-[#e8eeea] bg-white p-6 shadow-xs space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-[#607274]">Course</span>
                  <select
                    value={courseId}
                    onChange={(e) => {
                      setCourseId(e.target.value);
                      setLessonId("");
                    }}
                    className="w-full rounded-xl border border-[#e8eeea] bg-[#fafaf8] px-3 py-2.5 text-xs font-semibold text-[#10292e]"
                  >
                    <option value="">General Practice Arena</option>
                    {courses.map((c) => (
                      <option key={c._id} value={c._id}>
                        {c.title}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-[#607274]">Specific Lesson</span>
                  <select
                    value={lessonId}
                    onChange={(e) => handleSelectLesson(e.target.value)}
                    className="w-full rounded-xl border border-[#e8eeea] bg-[#fafaf8] px-3 py-2.5 text-xs font-semibold text-[#10292e]"
                  >
                    <option value="">Whole course (no specific lesson)</option>
                    {availableLessons.map((l) => (
                      <option key={l._id} value={l._id}>
                        {l.topic}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-bold text-[#607274]">Topic *</span>
                <input
                  required
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  className="w-full rounded-xl border border-[#e8eeea] bg-[#fafaf8] px-3.5 py-2.5 text-sm text-[#10292e]"
                />
              </label>

              <div className="grid grid-cols-3 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-[#607274]">Language</span>
                  <select
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                    className="w-full rounded-xl border border-[#e8eeea] bg-[#fafaf8] px-3 py-2.5 text-xs font-semibold text-[#10292e]"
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
                    className="w-full rounded-xl border border-[#e8eeea] bg-[#fafaf8] px-3 py-2.5 text-xs font-semibold text-[#10292e]"
                  >
                    {[6, 7, 8, 9, 10, 11, 12].map((g) => (
                      <option key={g} value={`Grade ${g}`}>
                        Grade {g}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-[#607274]">Visibility</span>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as "published" | "draft")}
                    className="w-full rounded-xl border border-[#e8eeea] bg-[#fafaf8] px-3 py-2.5 text-xs font-semibold text-[#10292e]"
                  >
                    <option value="published">Published</option>
                    <option value="draft">Draft</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-bold text-[#607274]">LLM Provider</span>
                  <select
                    value={llmProvider}
                    onChange={(e) => {
                      const nextProvider = normalizeAiProvider(e.target.value);
                      const nextModel = getDefaultModelForProvider(nextProvider);
                      setLlmProvider(nextProvider);
                      setGeneratorModel(nextModel);
                      saveAiSettings(nextProvider, nextModel);
                    }}
                    className="w-full rounded-xl border border-[#e8eeea] bg-[#fafaf8] px-3 py-2.5 text-xs font-semibold text-[#10292e]"
                  >
                    {AI_PROVIDER_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold text-[#607274]">Generator Model</span>
                  <select
                    value={resolveModelForProvider(llmProvider, generatorModel)}
                    onChange={(e) => {
                      const nextModel = resolveModelForProvider(
                        llmProvider,
                        e.target.value,
                      );
                      setGeneratorModel(nextModel);
                      saveAiSettings(llmProvider, nextModel);
                    }}
                    className="w-full rounded-xl border border-[#e8eeea] bg-[#fafaf8] px-3 py-2.5 text-xs font-semibold text-[#10292e]"
                  >
                    <option value={AUTO_MODEL_VALUE}>
                      Auto (Backend Default)
                    </option>
                    {getModelsForProvider(llmProvider).map((modelName) => (
                      <option key={modelName} value={modelName}>
                        {modelName}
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
                {generating ? "Generating Practice Set…" : "Generate & Assign Practice Set"}
              </button>
            </form>

            <div className="lg:col-span-7 rounded-3xl border border-[#e8eeea] bg-white p-6 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-black text-[#10292e]">
                  Available Practice Sets ({filteredSets.length})
                </h2>
                <select
                  value={filterCourseId}
                  onChange={(e) => setFilterCourseId(e.target.value)}
                  aria-label="Filter practice sets by course"
                  className="rounded-full border border-[#e8eeea] bg-[#fafaf8] px-3.5 py-1.5 text-xs font-bold text-[#10292e]"
                >
                  <option value="">All Courses</option>
                  {courses.map((c) => (
                    <option key={c._id} value={c._id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </div>

              {loading ? (
                <div className="py-12 flex justify-center">
                  <MangoIcon size={48} animated />
                </div>
              ) : filteredSets.length === 0 ? (
                <p className="text-xs text-[#8a999b] py-8 text-center">
                  No practice sets match this filter yet. Generate one using the form on the left.
                </p>
              ) : (
                <div className="space-y-3">
                  {filteredSets.map((s) => {
                    const isPublished = s.status !== "draft" && s.status !== "archived";
                    const setCourseLessons = s.course_id
                      ? lessons.filter((l) => String(l.course_id || "") === String(s.course_id))
                      : lessons;
                    return (
                      <div
                        key={s.practice_id}
                        className="rounded-2xl border border-[#e8eeea] bg-[#fafaf8] p-4 space-y-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-black text-[#10292e] flex items-center gap-2">
                              <Code2 className="h-4 w-4 text-[#118a80] shrink-0" />
                              {s.topic}
                            </h3>
                            <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                              <span
                                className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                                  isPublished
                                    ? "bg-[#e6f7ec] text-[#1e7e34]"
                                    : "bg-[#fff3db] text-[#a96310]"
                                }`}
                              >
                                {isPublished ? "Published" : "Draft"}
                              </span>
                              {s.course_title && (
                                <span className="rounded-full bg-[#e6f5f2] px-2.5 py-0.5 text-[10px] font-bold text-[#118a80]">
                                  Course: {s.course_title}
                                </span>
                              )}
                              {s.lesson_title && (
                                <span className="rounded-full bg-[#fff8ec] border border-[#fae2b8] px-2.5 py-0.5 text-[10px] font-bold text-[#a96310]">
                                  Lesson: {s.lesson_title}
                                </span>
                              )}
                            </div>
                          </div>
                          <span className="text-[11px] font-mono text-[#607274]">
                            {s.programming_language} · {s.grade_level}
                          </span>
                        </div>

                        <p className="text-xs text-[#607274]">
                          {(s.exercises || []).length} tiered coding exercises · {(s.puzzles || []).length} logic puzzles
                        </p>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#e8eeea]">
                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              value={s.course_id ? String(s.course_id) : ""}
                              disabled={busyId === s.practice_id}
                              onChange={(e) =>
                                void handleAssignUpdate(s, {
                                  course_id: e.target.value || null,
                                  lesson_id: null,
                                })
                              }
                              aria-label="Assign course"
                              className="rounded-full border border-[#d2dcd7] bg-white px-2.5 py-1 text-[11px] font-bold text-[#10292e]"
                            >
                              <option value="">General Practice</option>
                              {courses.map((c) => (
                                <option key={c._id} value={c._id}>
                                  {c.title}
                                </option>
                              ))}
                            </select>
                            <select
                              value={s.lesson_id ? String(s.lesson_id) : ""}
                              disabled={busyId === s.practice_id}
                              onChange={(e) =>
                                void handleAssignUpdate(s, {
                                  lesson_id: e.target.value || null,
                                })
                              }
                              aria-label="Assign lesson"
                              className="rounded-full border border-[#d2dcd7] bg-white px-2.5 py-1 text-[11px] font-bold text-[#10292e]"
                            >
                              <option value="">No specific lesson</option>
                              {setCourseLessons.map((l) => (
                                <option key={l._id} value={l._id}>
                                  {l.topic}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <Link
                              href={`/practice?practiceId=${encodeURIComponent(s.practice_id)}`}
                              className="inline-flex items-center gap-1 rounded-full border border-[#e8eeea] bg-white px-2.5 py-1 text-[11px] font-bold text-[#10292e] hover:border-[#118a80]"
                            >
                              <ExternalLink className="h-3 w-3" />
                              Open
                            </Link>
                            <button
                              type="button"
                              disabled={busyId === s.practice_id}
                              onClick={() =>
                                void handleAssignUpdate(s, {
                                  status: isPublished ? "draft" : "published",
                                })
                              }
                              title={isPublished ? "Set draft" : "Publish"}
                              className="p-1.5 rounded-full border border-[#e8eeea] bg-white text-[#5a6e70] hover:text-[#118a80] cursor-pointer"
                            >
                              {isPublished ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                            </button>
                            <button
                              type="button"
                              disabled={busyId === s.practice_id}
                              onClick={() => void handleDeleteSet(s.practice_id, s.topic)}
                              title="Delete practice set"
                              className="p-1.5 rounded-full border border-[#e8eeea] bg-white text-[#5a6e70] hover:text-[#b4233c] cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

export default function TeacherPracticePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen w-full items-center justify-center bg-[#fff8ec]">
          <MangoIcon size={56} animated />
        </div>
      }
    >
      <TeacherPracticeContent />
    </Suspense>
  );
}
