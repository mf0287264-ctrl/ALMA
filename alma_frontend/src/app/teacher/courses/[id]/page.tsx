"use client";
import { deferRequest } from "@/lib/defer-request";

import React, { use, useCallback, useEffect, useMemo, useState, Suspense } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookOpen,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Code2,
  Edit3,
  Eye,
  EyeOff,
  FileCheck,
  FolderPlus,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Unlink,
} from "lucide-react";
import { toast } from "sonner";
import TeacherSidebar from "@/components/TeacherSidebar";
import MangoIcon from "@/components/MangoIcon";
import api from "@/services/api";
import { apiError } from "@/lib/api-error";
import type { LessonDocument, LessonSection, StudentVisibility } from "@/types/Lesson.type";

interface CourseModule {
  _id: string;
  title: string;
  description?: string;
  order: number;
  status?: "draft" | "published" | "archived";
  lessons?: LessonDocument[];
}

interface CourseAssessment {
  _id: string;
  title: string;
  description?: string;
  course_id?: string;
  module_id?: string | null;
  lesson_id?: string | null;
  lesson_title?: string | null;
  questions?: { question_text: string; points?: number }[];
  total_points: number;
  passing_score: number;
  status: "draft" | "published" | "archived";
}

interface CourseQuiz {
  _id: string;
  title: string;
  topic?: string;
  course_id?: string;
  lesson_id?: string | null;
  lesson_title?: string | null;
  difficulty?: string;
  time_limit_minutes?: number;
  passing_score?: number;
  questions?: { question_text: string }[];
  status: "draft" | "published" | "archived";
}

interface CoursePracticeSet {
  practice_id: string;
  topic: string;
  lesson_id?: string | null;
  lesson_title?: string | null;
  programming_language?: string;
  grade_level?: string;
  status?: "draft" | "published" | "archived";
  exercises?: { title: string }[];
  puzzles?: { title: string }[];
}

interface CourseDetail {
  _id: string;
  title: string;
  description?: string;
  subject: string;
  grade_level: string;
  curriculum?: string;
  language?: string;
  status: "draft" | "published" | "archived";
  modules?: CourseModule[];
  lessons?: LessonDocument[];
  assessments?: CourseAssessment[];
  quizzes?: CourseQuiz[];
  practice_sets?: CoursePracticeSet[];
}

const DEFAULT_VISIBILITY: StudentVisibility = {
  introduction: true,
  explanations: true,
  examples: true,
  whiteboard: true,
  checkpoints: true,
  exercises: true,
  conclusion: true,
};

const VISIBILITY_OPTIONS: { key: keyof StudentVisibility; label: string }[] = [
  { key: "introduction", label: "Introduction" },
  { key: "explanations", label: "Explanations" },
  { key: "examples", label: "Code Examples" },
  { key: "whiteboard", label: "Whiteboard" },
  { key: "checkpoints", label: "Quizzes / Checkpoints" },
  { key: "exercises", label: "Exercises" },
  { key: "conclusion", label: "Conclusion" },
];

function getLessonSections(doc: LessonDocument | null | undefined): LessonSection[] {
  if (!doc) return [];
  const versions = doc.versions || [];
  const active =
    (doc.approved_version_no != null
      ? versions.find((v) => v.version_no === doc.approved_version_no)
      : undefined) ||
    (doc.current_version_no != null
      ? versions.find((v) => v.version_no === doc.current_version_no)
      : undefined) ||
    versions[versions.length - 1];
  return active?.sections || doc.sections || doc.content?.sections || [];
}

function TeacherCourseBuilder({ params }: { params: Promise<{ id: string }> }) {
  const { id: courseId } = use(params);

  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [allTeacherLessons, setAllTeacherLessons] = useState<LessonDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Module creation modal
  const [showModuleModal, setShowModuleModal] = useState(false);
  const [modTitle, setModTitle] = useState("");
  const [modDesc, setModDesc] = useState("");
  const [modStatus, setModStatus] = useState<"draft" | "published">("published");

  // Add existing lesson modal
  const [showAttachModal, setShowAttachModal] = useState(false);
  const [attachLessonId, setAttachLessonId] = useState("");
  const [attachModuleId, setAttachModuleId] = useState("");

  // Create Assignment Modal
  const [showAssignmentModal, setShowAssignmentModal] = useState(false);
  const [assTitle, setAssTitle] = useState("");
  const [assDesc, setAssDesc] = useState("");
  const [assLessonId, setAssLessonId] = useState("");
  const [assModuleId, setAssModuleId] = useState("");
  const [assPassing, setAssPassing] = useState(60);
  const [assStatus, setAssStatus] = useState<"published" | "draft">("published");
  const [assQuestionText, setAssQuestionText] = useState("");
  const [assOptions, setAssOptions] = useState(["", "", "", ""]);
  const [assCorrectAnswer, setAssCorrectAnswer] = useState("");

  // Create Quiz Modal
  const [showQuizModal, setShowQuizModal] = useState(false);
  const [quizTitle, setQuizTitle] = useState("");
  const [quizTopic, setQuizTopic] = useState("");
  const [quizLessonId, setQuizLessonId] = useState("");
  const [quizDifficulty, setQuizDifficulty] = useState("medium");
  const [quizTimeLimit, setQuizTimeLimit] = useState(15);
  const [quizStatus, setQuizStatus] = useState<"published" | "draft">("published");
  const [quizQuestionText, setQuizQuestionText] = useState("");
  const [quizOptions, setQuizOptions] = useState(["", "", "", ""]);
  const [quizCorrectAnswer, setQuizCorrectAnswer] = useState("");

  // Expanded visibility controls per lesson
  const [expandedLessonId, setExpandedLessonId] = useState<string | null>(null);
  const [lessonDetails, setLessonDetails] = useState<Record<string, LessonDocument>>({});
  const [loadingLessonDetail, setLoadingLessonDetail] = useState<string | null>(null);

  const loadCourseAndLessons = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [courseRes, lessonsRes] = await Promise.all([
        api.get(`/courses/${encodeURIComponent(courseId)}`),
        api.get("/lessons?summary=true"),
      ]);
      const data: CourseDetail | undefined = courseRes.data?.data;
      if (!data?._id) {
        setError("Course not found.");
        setCourse(null);
      } else {
        setCourse(data);
      }
      setAllTeacherLessons(Array.isArray(lessonsRes.data?.data) ? lessonsRes.data.data : []);
    } catch (err) {
      setError(apiError(err, "Could not load course details."));
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    return deferRequest(loadCourseAndLessons);
  }, [loadCourseAndLessons]);

  const courseLessonIds = useMemo(() => {
    const ids = new Set<string>();
    (course?.modules || []).forEach((m) =>
      (m.lessons || []).forEach((l) => ids.add(String(l._id))),
    );
    (course?.lessons || []).forEach((l) => ids.add(String(l._id)));
    return ids;
  }, [course]);

  const allCourseLessonsList = useMemo(() => {
    const list: LessonDocument[] = [];
    (course?.modules || []).forEach((m) => (m.lessons || []).forEach((l) => list.push(l)));
    (course?.lessons || []).forEach((l) => list.push(l));
    return list;
  }, [course]);

  const attachableLessons = useMemo(
    () => allTeacherLessons.filter((l) => !courseLessonIds.has(String(l._id))),
    [allTeacherLessons, courseLessonIds],
  );

  const handleToggleCourseStatus = async () => {
    if (!course) return;
    const nextStatus = course.status === "published" ? "draft" : "published";
    setBusyKey("course-status");
    try {
      await api.put(`/courses/${encodeURIComponent(course._id)}`, { status: nextStatus });
      setCourse((prev) => (prev ? { ...prev, status: nextStatus } : prev));
      toast.success(
        nextStatus === "published"
          ? "Course published! Students can now see its published lessons."
          : "Course moved to draft. Students can no longer access it.",
      );
    } catch (err) {
      toast.error(apiError(err, "Could not update course status."));
    } finally {
      setBusyKey(null);
    }
  };

  const handleCreateModule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!course || !modTitle.trim()) return;
    setBusyKey("create-module");
    try {
      const nextOrder = (course.modules?.length || 0) + 1;
      await api.post("/modules", {
        course_id: course._id,
        title: modTitle.trim(),
        description: modDesc.trim(),
        order: nextOrder,
        status: modStatus,
      });
      toast.success(`Module "${modTitle.trim()}" created.`);
      setModTitle("");
      setModDesc("");
      setShowModuleModal(false);
      await loadCourseAndLessons();
    } catch (err) {
      toast.error(apiError(err, "Could not create module."));
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleModuleStatus = async (mod: CourseModule) => {
    const nextStatus = mod.status === "published" ? "draft" : "published";
    setBusyKey(`mod-${mod._id}`);
    try {
      await api.put(`/modules/${encodeURIComponent(mod._id)}`, { status: nextStatus });
      toast.success(`Module "${mod.title}" set to ${nextStatus}.`);
      await loadCourseAndLessons();
    } catch (err) {
      toast.error(apiError(err, "Could not update module status."));
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteModule = async (mod: CourseModule) => {
    if (!window.confirm(`Delete module "${mod.title}"? Lessons in it will remain in the course.`)) return;
    setBusyKey(`mod-del-${mod._id}`);
    try {
      await api.delete(`/modules/${encodeURIComponent(mod._id)}`);
      toast.success(`Module "${mod.title}" deleted.`);
      await loadCourseAndLessons();
    } catch (err) {
      toast.error(apiError(err, "Could not delete module."));
    } finally {
      setBusyKey(null);
    }
  };

  const handleAttachLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!course || !attachLessonId) {
      toast.error("Select a lesson to add.");
      return;
    }
    setBusyKey("attach-lesson");
    try {
      await api.patch(`/lessons/${encodeURIComponent(attachLessonId)}/settings`, {
        course_id: course._id,
        module_id: attachModuleId || null,
      });
      toast.success("Lesson added to course.");
      setAttachLessonId("");
      setAttachModuleId("");
      setShowAttachModal(false);
      await loadCourseAndLessons();
    } catch (err) {
      toast.error(apiError(err, "Could not add lesson to course."));
    } finally {
      setBusyKey(null);
    }
  };

  const handleReorderLessons = async (list: LessonDocument[], index: number, direction: -1 | 1) => {
    if (!course) return;
    const target = index + direction;
    if (target < 0 || target >= list.length) return;
    const reordered = [...list];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(target, 0, moved);

    setBusyKey(`reorder-${moved._id}`);
    try {
      await api.post(`/courses/${encodeURIComponent(course._id)}/lessons/reorder`, {
        lesson_ids: reordered.map((l) => String(l._id)),
      });
      await loadCourseAndLessons();
    } catch (err) {
      toast.error(apiError(err, "Could not reorder lessons."));
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleLessonPublish = async (lesson: LessonDocument) => {
    const isCurrentlyPublished =
      lesson.status === "published" && lesson.approved_version_no != null;
    setBusyKey(`pub-${lesson._id}`);
    try {
      if (!isCurrentlyPublished) {
        if (lesson.approved_version_no == null) {
          await api.post(`/lessons/${encodeURIComponent(lesson._id)}/approve`, {
            acknowledged_warnings: [],
          });
        } else {
          await api.patch(`/lessons/${encodeURIComponent(lesson._id)}/settings`, {
            status: "published",
          });
        }
        toast.success(`"${lesson.topic}" published for students.`);
      } else {
        await api.patch(`/lessons/${encodeURIComponent(lesson._id)}/settings`, {
          status: "draft",
        });
        toast.success(`"${lesson.topic}" moved to draft (hidden from students).`);
      }
      await loadCourseAndLessons();
    } catch (err) {
      toast.error(apiError(err, "Could not change lesson publish state."));
    } finally {
      setBusyKey(null);
    }
  };

  const handleMoveLessonModule = async (lesson: LessonDocument, nextModuleId: string) => {
    if (!course) return;
    setBusyKey(`move-${lesson._id}`);
    try {
      await api.patch(`/lessons/${encodeURIComponent(lesson._id)}/settings`, {
        course_id: course._id,
        module_id: nextModuleId || null,
      });
      toast.success("Lesson placement updated.");
      await loadCourseAndLessons();
    } catch (err) {
      toast.error(apiError(err, "Could not move lesson."));
    } finally {
      setBusyKey(null);
    }
  };

  const handleRemoveLessonFromCourse = async (lesson: LessonDocument) => {
    if (!window.confirm(`Remove "${lesson.topic}" from this course? (The lesson itself will not be deleted.)`)) return;
    setBusyKey(`unlink-${lesson._id}`);
    try {
      await api.patch(`/lessons/${encodeURIComponent(lesson._id)}/settings`, {
        course_id: null,
        module_id: null,
      });
      toast.success(`Removed "${lesson.topic}" from course.`);
      await loadCourseAndLessons();
    } catch (err) {
      toast.error(apiError(err, "Could not remove lesson from course."));
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteLesson = async (lesson: LessonDocument) => {
    if (!window.confirm(`Permanently delete "${lesson.topic}"? This cannot be undone.`)) return;
    setBusyKey(`del-${lesson._id}`);
    try {
      await api.delete(`/lessons/${encodeURIComponent(lesson._id)}`);
      toast.success(`Deleted "${lesson.topic}".`);
      await loadCourseAndLessons();
    } catch (err) {
      toast.error(apiError(err, "Could not delete lesson."));
    } finally {
      setBusyKey(null);
    }
  };

  const toggleExpandVisibility = async (lessonId: string) => {
    if (expandedLessonId === lessonId) {
      setExpandedLessonId(null);
      return;
    }
    setExpandedLessonId(lessonId);
    if (!lessonDetails[lessonId]) {
      setLoadingLessonDetail(lessonId);
      try {
        const res = await api.get(`/lessons/${encodeURIComponent(lessonId)}`);
        if (res.data?.data) {
          setLessonDetails((prev) => ({ ...prev, [lessonId]: res.data.data }));
        }
      } catch {
        toast.error("Could not load lesson sections.");
      } finally {
        setLoadingLessonDetail(null);
      }
    }
  };

  const handleUpdateVisibility = async (
    lesson: LessonDocument,
    key: keyof StudentVisibility,
    nextVal: boolean,
  ) => {
    const currentVis: StudentVisibility = {
      ...DEFAULT_VISIBILITY,
      ...(lessonDetails[lesson._id]?.student_visibility || lesson.student_visibility || {}),
    };
    const updatedVis = { ...currentVis, [key]: nextVal };
    setBusyKey(`vis-${lesson._id}-${key}`);
    try {
      const res = await api.patch(`/lessons/${encodeURIComponent(lesson._id)}/settings`, {
        student_visibility: updatedVis,
      });
      if (res.data?.data) {
        setLessonDetails((prev) => ({ ...prev, [lesson._id]: res.data.data }));
      }
      await loadCourseAndLessons();
      toast.success(`Updated student visibility for "${lesson.topic}".`);
    } catch (err) {
      toast.error(apiError(err, "Could not update visibility setting."));
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleSectionHidden = async (
    lesson: LessonDocument,
    sectionOrder: number,
    currentlyHidden: boolean,
  ) => {
    const detail = lessonDetails[lesson._id] || lesson;
    const sections = getLessonSections(detail);
    const hiddenOrders = sections
      .filter((s, idx) => {
        const ord = s.order ?? idx + 1;
        if (ord === sectionOrder) return !currentlyHidden;
        return Boolean(s.hidden);
      })
      .map((s, idx) => s.order ?? idx + 1);

    setBusyKey(`sec-${lesson._id}-${sectionOrder}`);
    try {
      const res = await api.patch(`/lessons/${encodeURIComponent(lesson._id)}/settings`, {
        hidden_sections: hiddenOrders,
      });
      if (res.data?.data) {
        setLessonDetails((prev) => ({ ...prev, [lesson._id]: res.data.data }));
      }
      toast.success(currentlyHidden ? "Section made visible to students." : "Section hidden from students.");
    } catch (err) {
      toast.error(apiError(err, "Could not update section visibility."));
    } finally {
      setBusyKey(null);
    }
  };

  const renderLessonRow = (lesson: LessonDocument, index: number, siblings: LessonDocument[]) => {
    const isPublished = lesson.status === "published" && lesson.approved_version_no != null;
    const isExpanded = expandedLessonId === lesson._id;
    const detail = lessonDetails[lesson._id];
    const vis: StudentVisibility = {
      ...DEFAULT_VISIBILITY,
      ...(detail?.student_visibility || lesson.student_visibility || {}),
    };
    const sections = getLessonSections(detail);
    const linkedPracticeCount = (course?.practice_sets || []).filter(
      (p) => String(p.lesson_id || "") === String(lesson._id),
    ).length;
    const linkedAssCount = (course?.assessments || []).filter(
      (a) => String(a.lesson_id || "") === String(lesson._id),
    ).length;

    return (
      <div
        key={lesson._id}
        className="rounded-2xl border border-[#e8eeea] bg-[#fafaf8] overflow-hidden"
      >
        <div className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="flex flex-col gap-0.5 shrink-0">
              <button
                type="button"
                disabled={index === 0 || busyKey !== null}
                onClick={() => void handleReorderLessons(siblings, index, -1)}
                title="Move up"
                className="p-1 rounded-md border border-[#e8eeea] bg-white text-[#5a6e70] hover:text-[#10292e] disabled:opacity-30 cursor-pointer"
              >
                <ArrowUp className="w-3 h-3" />
              </button>
              <button
                type="button"
                disabled={index === siblings.length - 1 || busyKey !== null}
                onClick={() => void handleReorderLessons(siblings, index, 1)}
                title="Move down"
                className="p-1 rounded-md border border-[#e8eeea] bg-white text-[#5a6e70] hover:text-[#10292e] disabled:opacity-30 cursor-pointer"
              >
                <ArrowDown className="w-3 h-3" />
              </button>
            </div>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-mono font-bold text-[#8a999b]">
                  #{index + 1}
                </span>
                <h4 className="font-extrabold text-sm text-[#10292e] truncate">
                  {lesson.topic}
                </h4>
                <span
                  className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                    isPublished
                      ? "bg-[#e6f7ec] text-[#1e7e34]"
                      : "bg-[#fff3db] text-[#a96310]"
                  }`}
                >
                  {isPublished ? "Published" : "Draft"}
                </span>
              </div>
              <p className="text-[11px] text-[#607274] mt-1">
                {lesson.programming_language || "General"}
                {lesson.grade_level ? ` · ${lesson.grade_level}` : ""}
                {lesson.target_duration_minutes ? ` · ${lesson.target_duration_minutes} min` : ""}
                {linkedPracticeCount > 0 ? ` · ${linkedPracticeCount} practice` : ""}
                {linkedAssCount > 0 ? ` · ${linkedAssCount} assignment` : ""}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {course?.modules && course.modules.length > 0 && (
              <select
                value={lesson.module_id ? String(lesson.module_id) : ""}
                onChange={(e) => void handleMoveLessonModule(lesson, e.target.value)}
                disabled={busyKey === `move-${lesson._id}`}
                aria-label="Assign module"
                className="rounded-full border border-[#d2dcd7] bg-white px-3 py-1.5 text-[11px] font-bold text-[#10292e] cursor-pointer"
              >
                <option value="">Unassigned module</option>
                {course.modules.map((m) => (
                  <option key={m._id} value={m._id}>
                    {m.order}. {m.title}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => void toggleExpandVisibility(lesson._id)}
              className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-[11px] font-bold cursor-pointer transition-colors ${
                isExpanded
                  ? "border-[#118a80] bg-[#e6f5f2] text-[#118a80]"
                  : "border-[#e8eeea] bg-white text-[#5a6e70] hover:text-[#10292e]"
              }`}
            >
              <SlidersHorizontal className="w-3 h-3" />
              Visibility
              {isExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
            </button>

            <button
              type="button"
              disabled={busyKey === `pub-${lesson._id}`}
              onClick={() => void handleToggleLessonPublish(lesson)}
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-extrabold cursor-pointer transition-colors disabled:opacity-50 ${
                isPublished
                  ? "border border-[#d2dcd7] bg-white text-[#5a6e70] hover:text-[#10292e]"
                  : "bg-[#118a80] text-white hover:bg-[#0e746b]"
              }`}
            >
              {isPublished ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
              {isPublished ? "Unpublish" : "Publish"}
            </button>

            <Link
              href={`/teacher/lessons?lessonId=${encodeURIComponent(lesson._id)}&preview=1`}
              className="inline-flex items-center gap-1 rounded-full border border-[#e8eeea] bg-white px-3 py-1.5 text-[11px] font-bold text-[#10292e] hover:border-[#ffa11f]"
            >
              <Edit3 className="w-3 h-3" />
              Preview &amp; Edit
            </Link>

            <Link
              href={`/teacher/practice?courseId=${encodeURIComponent(course?._id || "")}&lessonId=${encodeURIComponent(lesson._id)}`}
              className="inline-flex items-center gap-1 rounded-full border border-[#d2ede7] bg-[#e6f5f2] px-2.5 py-1.5 text-[11px] font-bold text-[#118a80] hover:bg-[#d2ede7]"
              title="Generate practice set for this lesson"
            >
              <Code2 className="w-3 h-3" />
              + Practice
            </Link>

            <button
              type="button"
              onClick={() => {
                setAssLessonId(String(lesson._id));
                setAssModuleId(lesson.module_id ? String(lesson.module_id) : "");
                setAssTitle(`${lesson.topic} Assignment`);
                setShowAssignmentModal(true);
              }}
              className="inline-flex items-center gap-1 rounded-full border border-[#fae2b8] bg-[#fff8ec] px-2.5 py-1.5 text-[11px] font-bold text-[#a96310] hover:bg-[#fff3db] cursor-pointer"
              title="Create assignment for this lesson"
            >
              <FileCheck className="w-3 h-3" />
              + Assignment
            </button>

            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() => void handleRemoveLessonFromCourse(lesson)}
              title="Remove from course"
              className="p-1.5 rounded-full border border-[#e8eeea] bg-white text-[#5a6e70] hover:text-[#a96310] cursor-pointer"
            >
              <Unlink className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              disabled={busyKey !== null}
              onClick={() => void handleDeleteLesson(lesson)}
              title="Delete lesson permanently"
              className="p-1.5 rounded-full border border-[#e8eeea] bg-white text-[#5a6e70] hover:text-[#b4233c] cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Expandable Visibility & Section Controls */}
        {isExpanded && (
          <div className="border-t border-[#e8eeea] bg-white p-4 space-y-4">
            <div>
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#118a80] mb-2">
                Student Content Visibility (enforced by backend)
              </p>
              <div className="flex flex-wrap gap-2">
                {VISIBILITY_OPTIONS.map(({ key, label }) => {
                  const enabled = vis[key] !== false;
                  return (
                    <button
                      key={key}
                      type="button"
                      disabled={busyKey === `vis-${lesson._id}-${key}`}
                      onClick={() => void handleUpdateVisibility(lesson, key, !enabled)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold cursor-pointer transition-colors ${
                        enabled
                          ? "border-[#d2ede7] bg-[#e6f5f2] text-[#118a80]"
                          : "border-[#e8eeea] bg-[#f7f7f5] text-[#8a999b] line-through"
                      }`}
                    >
                      {enabled ? <Check className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#5a6e70] mb-2">
                Individual Sections
              </p>
              {loadingLessonDetail === lesson._id ? (
                <div className="flex items-center gap-2 text-xs text-[#607274]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Loading lesson sections…
                </div>
              ) : sections.length === 0 ? (
                <p className="text-xs text-[#8a999b]">No sections found in this lesson yet.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {sections.map((sec, sIdx) => {
                    const order = sec.order ?? sIdx + 1;
                    const hidden = Boolean(sec.hidden);
                    return (
                      <div
                        key={order}
                        className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                          hidden
                            ? "border-[#e8eeea] bg-[#f7f7f5] text-[#8a999b]"
                            : "border-[#e8eeea] bg-[#fafaf8] text-[#10292e]"
                        }`}
                      >
                        <span className="truncate font-semibold">
                          {order}. {sec.title}
                        </span>
                        <button
                          type="button"
                          disabled={busyKey === `sec-${lesson._id}-${order}`}
                          onClick={() => void handleToggleSectionHidden(lesson, order, hidden)}
                          className={`shrink-0 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-extrabold cursor-pointer ${
                            hidden
                              ? "bg-white border border-[#d2dcd7] text-[#5a6e70]"
                              : "bg-[#e6f5f2] text-[#118a80]"
                          }`}
                        >
                          {hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                          {hidden ? "Hidden" : "Visible"}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="w-full min-h-screen bg-[#fff8ec] flex">
      <TeacherSidebar />

      <main className="flex-1 min-w-0 p-6 sm:p-10 lg:p-12 pt-20 lg:pt-10 overflow-y-auto">
        <div className="mb-4">
          <Link
            href="/teacher/courses"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#118a80] hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to all courses
          </Link>
        </div>

        {loading && (
          <div className="py-20 flex flex-col items-center justify-center gap-3">
            <MangoIcon size={56} animated />
            <p className="text-sm font-bold text-[#607274]">Loading course builder…</p>
          </div>
        )}

        {!loading && error && (
          <div className="max-w-md mx-auto my-12 rounded-3xl border border-[#f5c6cb] bg-white p-8 text-center">
            <AlertCircle className="w-10 h-10 text-[#b4233c] mx-auto mb-3" />
            <h2 className="text-lg font-extrabold text-[#10292e] mb-2">Unable to load course</h2>
            <p className="text-xs text-[#607274] mb-5">{error}</p>
            <button
              onClick={() => void loadCourseAndLessons()}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#ffa11f] px-5 py-2.5 text-xs font-extrabold text-[#10292e] cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry
            </button>
          </div>
        )}

        {!loading && !error && course && (
          <div className="space-y-6">
            {/* Course Header */}
            <div className="rounded-3xl border border-[#e8eeea] bg-white p-6 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-1.5">
                  <span
                    className={`text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full ${
                      course.status === "published"
                        ? "bg-[#e6f7ec] text-[#1e7e34]"
                        : "bg-[#fff3db] text-[#a96310]"
                    }`}
                  >
                    {course.status}
                  </span>
                  <span className="text-xs font-semibold text-[#5a6e70]">
                    {course.subject} · {course.grade_level} · {course.curriculum || "General"}
                  </span>
                </div>
                <h1 className="text-2xl sm:text-3xl font-black text-[#10292e] tracking-tight">
                  {course.title}
                </h1>
                {course.description && (
                  <p className="text-xs sm:text-sm text-[#607274] mt-1 max-w-2xl">
                    {course.description}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={busyKey === "course-status"}
                  onClick={() => void handleToggleCourseStatus()}
                  className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2.5 text-xs font-extrabold cursor-pointer transition-colors ${
                    course.status === "published"
                      ? "border border-[#d2dcd7] bg-white text-[#5a6e70] hover:text-[#10292e]"
                      : "bg-[#118a80] text-white hover:bg-[#0e746b]"
                  }`}
                >
                  {course.status === "published" ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  {course.status === "published" ? "Move to Draft" : "Publish Course"}
                </button>

                <button
                  type="button"
                  onClick={() => setShowModuleModal(true)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#d2dcd7] bg-white px-4 py-2.5 text-xs font-extrabold text-[#10292e] hover:border-[#ffa11f] cursor-pointer"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  Add Module
                </button>

                <button
                  type="button"
                  onClick={() => setShowAttachModal(true)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#d2ede7] bg-[#e6f5f2] px-4 py-2.5 text-xs font-extrabold text-[#118a80] hover:bg-[#d2ede7] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Existing Lesson
                </button>

                <Link
                  href={`/teacher/ai-generation?courseId=${encodeURIComponent(course._id)}`}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#ffa11f] px-4 py-2.5 text-xs font-extrabold text-[#10292e] hover:brightness-95"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Generate AI Lesson
                </Link>
              </div>
            </div>

            {/* Modules & Their Lessons */}
            <div className="space-y-5">
              {(course.modules || []).map((mod) => (
                <section
                  key={mod._id}
                  className="rounded-3xl border border-[#e8eeea] bg-white p-6 shadow-xs space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f0f4f2] pb-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <Layers className="w-4 h-4 text-[#118a80]" />
                        <h2 className="text-lg font-black text-[#10292e]">
                          Module {mod.order}: {mod.title}
                        </h2>
                        <span
                          className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                            mod.status === "published"
                              ? "bg-[#e6f7ec] text-[#1e7e34]"
                              : "bg-[#f0f4f2] text-[#5a6e70]"
                          }`}
                        >
                          {mod.status || "published"}
                        </span>
                      </div>
                      {mod.description && (
                        <p className="text-xs text-[#607274] mt-1">{mod.description}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/teacher/ai-generation?courseId=${encodeURIComponent(course._id)}&moduleId=${encodeURIComponent(mod._id)}`}
                        className="inline-flex items-center gap-1 rounded-full bg-[#fff8ec] border border-[#fae2b8] px-3 py-1.5 text-[11px] font-bold text-[#a96310] hover:bg-[#fff3db]"
                      >
                        <Sparkles className="w-3 h-3" />
                        Generate into module
                      </Link>
                      <button
                        type="button"
                        onClick={() => void handleToggleModuleStatus(mod)}
                        disabled={busyKey === `mod-${mod._id}`}
                        className="rounded-full border border-[#e8eeea] px-3 py-1.5 text-[11px] font-bold text-[#5a6e70] hover:text-[#10292e] cursor-pointer"
                      >
                        {mod.status === "published" ? "Set Draft" : "Publish"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteModule(mod)}
                        disabled={busyKey === `mod-del-${mod._id}`}
                        className="p-1.5 rounded-full border border-[#e8eeea] text-[#5a6e70] hover:text-[#b4233c] cursor-pointer"
                        title="Delete module"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {mod.lessons && mod.lessons.length > 0 ? (
                    <div className="space-y-3">
                      {mod.lessons.map((lesson, lIdx) =>
                        renderLessonRow(lesson, lIdx, mod.lessons || []),
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-[#8a999b] italic py-2">
                      No lessons in this module yet. Add an existing lesson or generate one with AI.
                    </p>
                  )}
                </section>
              ))}

              {/* Unassigned / Course-level Lessons */}
              <section className="rounded-3xl border border-[#e8eeea] bg-white p-6 shadow-xs space-y-4">
                <div className="flex items-center justify-between border-b border-[#f0f4f2] pb-3">
                  <div className="flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-[#ffa11f]" />
                    <h2 className="text-lg font-black text-[#10292e]">
                      {course.modules?.length ? "Course Lessons (Not in a Module)" : "Course Lessons"}
                    </h2>
                  </div>
                  <span className="text-xs font-bold text-[#607274]">
                    {(course.lessons || []).length} lessons
                  </span>
                </div>

                {course.lessons && course.lessons.length > 0 ? (
                  <div className="space-y-3">
                    {course.lessons.map((lesson, lIdx) =>
                      renderLessonRow(lesson, lIdx, course.lessons || []),
                    )}
                  </div>
                ) : (
                  <div className="py-6 text-center">
                    <p className="text-xs text-[#8a999b] mb-3">
                      {course.modules?.length
                        ? "All course lessons are organized inside modules."
                        : "No lessons attached to this course yet."}
                    </p>
                    {!course.modules?.length && (
                      <div className="flex justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => setShowAttachModal(true)}
                          className="rounded-full border border-[#d2ede7] bg-[#e6f5f2] px-4 py-2 text-xs font-bold text-[#118a80] cursor-pointer"
                        >
                          Add Existing Lesson
                        </button>
                        <Link
                          href={`/teacher/ai-generation?courseId=${encodeURIComponent(course._id)}`}
                          className="rounded-full bg-[#ffa11f] px-4 py-2 text-xs font-bold text-[#10292e]"
                        >
                          Generate AI Lesson
                        </Link>
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* Practice Sets Linked to Course & Lessons */}
              <section className="rounded-3xl border border-[#e8eeea] bg-white p-6 shadow-xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f0f4f2] pb-3">
                  <div className="flex items-center gap-2">
                    <Code2 className="w-4 h-4 text-[#118a80]" />
                    <h2 className="text-lg font-black text-[#10292e]">
                      Lesson &amp; Course Practice Arena Sets
                    </h2>
                  </div>
                  <Link
                    href={`/teacher/practice?courseId=${encodeURIComponent(course._id)}`}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#e6f5f2] px-4 py-1.5 text-xs font-extrabold text-[#118a80] hover:bg-[#d2ede7]"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Generate Practice Set
                  </Link>
                </div>

                {(course.practice_sets || []).length === 0 ? (
                  <p className="text-xs text-[#8a999b] py-3">
                    No Practice Arena sets assigned to this course or its lessons yet.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {(course.practice_sets || []).map((ps) => {
                      const pub = ps.status !== "draft" && ps.status !== "archived";
                      return (
                        <div
                          key={ps.practice_id}
                          className="rounded-2xl border border-[#e8eeea] bg-[#fafaf8] p-4 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <p className="text-sm font-extrabold text-[#10292e] truncate">{ps.topic}</p>
                              <span
                                className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                                  pub ? "bg-[#e6f7ec] text-[#1e7e34]" : "bg-[#fff3db] text-[#a96310]"
                                }`}
                              >
                                {pub ? "Published" : "Draft"}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#607274] mt-0.5">
                              {ps.lesson_title ? `Lesson: ${ps.lesson_title}` : "Course-wide"} ·{" "}
                              {(ps.exercises || []).length} exercises · {(ps.puzzles || []).length} puzzles
                            </p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={async () => {
                                await api.patch(`/practice/${encodeURIComponent(ps.practice_id)}`, {
                                  status: pub ? "draft" : "published",
                                });
                                await loadCourseAndLessons();
                              }}
                              className="p-1.5 rounded-full border border-[#e8eeea] bg-white text-[#5a6e70] hover:text-[#118a80] cursor-pointer"
                              title={pub ? "Move to draft" : "Publish"}
                            >
                              {pub ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                if (!window.confirm(`Delete "${ps.topic}"?`)) return;
                                await api.delete(`/practice/${encodeURIComponent(ps.practice_id)}`);
                                await loadCourseAndLessons();
                              }}
                              className="p-1.5 rounded-full border border-[#e8eeea] bg-white text-[#5a6e70] hover:text-[#b4233c] cursor-pointer"
                              title="Delete practice set"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Course & Lesson Assignments */}
              <section className="rounded-3xl border border-[#e8eeea] bg-white p-6 shadow-xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f0f4f2] pb-3">
                  <div className="flex items-center gap-2">
                    <FileCheck className="w-4 h-4 text-[#ffa11f]" />
                    <h2 className="text-lg font-black text-[#10292e]">
                      Course &amp; Lesson Assignments
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setAssLessonId("");
                      setAssModuleId("");
                      setAssTitle("");
                      setShowAssignmentModal(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#fff8ec] border border-[#fae2b8] px-4 py-1.5 text-xs font-extrabold text-[#a96310] hover:bg-[#fff3db] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    New Assignment
                  </button>
                </div>

                {(course.assessments || []).length === 0 ? (
                  <p className="text-xs text-[#8a999b] py-3">
                    No assignments created for this course or its lessons yet.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {(course.assessments || []).map((a) => {
                      const pub = a.status === "published";
                      return (
                        <div
                          key={a._id}
                          className="rounded-2xl border border-[#e8eeea] bg-[#fafaf8] p-4 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <p className="text-sm font-extrabold text-[#10292e] truncate">{a.title}</p>
                              <span
                                className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                                  pub ? "bg-[#e6f7ec] text-[#1e7e34]" : "bg-[#fff3db] text-[#a96310]"
                                }`}
                              >
                                {a.status}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#607274] mt-0.5">
                              {a.lesson_title ? `Lesson: ${a.lesson_title}` : "Course-wide assignment"} ·{" "}
                              {(a.questions || []).length} questions · Pass: {a.passing_score}/{a.total_points}
                            </p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={async () => {
                                await api.put(`/assessments/${encodeURIComponent(a._id)}`, {
                                  status: pub ? "draft" : "published",
                                });
                                await loadCourseAndLessons();
                              }}
                              className="p-1.5 rounded-full border border-[#e8eeea] bg-white text-[#5a6e70] hover:text-[#118a80] cursor-pointer"
                              title={pub ? "Set draft" : "Publish"}
                            >
                              {pub ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                if (!window.confirm(`Delete assignment "${a.title}"?`)) return;
                                await api.delete(`/assessments/${encodeURIComponent(a._id)}`);
                                await loadCourseAndLessons();
                              }}
                              className="p-1.5 rounded-full border border-[#e8eeea] bg-white text-[#5a6e70] hover:text-[#b4233c] cursor-pointer"
                              title="Delete assignment"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Course Quizzes */}
              <section className="rounded-3xl border border-[#e8eeea] bg-white p-6 shadow-xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f0f4f2] pb-3">
                  <div className="flex items-center gap-2">
                    <CheckSquare className="w-4 h-4 text-[#118a80]" />
                    <h2 className="text-lg font-black text-[#10292e]">
                      Course Quizzes
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setQuizLessonId("");
                      setQuizTitle("");
                      setQuizTopic(course.subject || course.title);
                      setShowQuizModal(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#10292e] px-4 py-1.5 text-xs font-extrabold text-white hover:bg-[#1b3d44] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    New Course Quiz
                  </button>
                </div>

                {(course.quizzes || []).length === 0 ? (
                  <p className="text-xs text-[#8a999b] py-3">
                    No quizzes created for this course yet.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {(course.quizzes || []).map((q) => {
                      const pub = q.status === "published";
                      return (
                        <div
                          key={q._id}
                          className="rounded-2xl border border-[#e8eeea] bg-[#fafaf8] p-4 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <p className="text-sm font-extrabold text-[#10292e] truncate">{q.title}</p>
                              <span
                                className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                                  pub ? "bg-[#e6f7ec] text-[#1e7e34]" : "bg-[#fff3db] text-[#a96310]"
                                }`}
                              >
                                {q.status}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#607274] mt-0.5">
                              {q.lesson_title ? `Lesson: ${q.lesson_title}` : "Course quiz"} ·{" "}
                              {(q.questions || []).length} questions · {q.time_limit_minutes || 15} min
                            </p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={async () => {
                                await api.put(`/quizzes/${encodeURIComponent(q._id)}`, {
                                  status: pub ? "draft" : "published",
                                });
                                await loadCourseAndLessons();
                              }}
                              className="p-1.5 rounded-full border border-[#e8eeea] bg-white text-[#5a6e70] hover:text-[#118a80] cursor-pointer"
                              title={pub ? "Set draft" : "Publish"}
                            >
                              {pub ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                if (!window.confirm(`Delete quiz "${q.title}"?`)) return;
                                await api.delete(`/quizzes/${encodeURIComponent(q._id)}`);
                                await loadCourseAndLessons();
                              }}
                              className="p-1.5 rounded-full border border-[#e8eeea] bg-white text-[#5a6e70] hover:text-[#b4233c] cursor-pointer"
                              title="Delete quiz"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          </div>
        )}
      </main>

      {/* Add Module Modal */}
      {showModuleModal && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-md w-full shadow-xl border border-[#e8eeea]">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-xl font-black text-[#10292e]">Add Module</h3>
              <button
                type="button"
                onClick={() => setShowModuleModal(false)}
                className="text-[#5a6e70] hover:text-[#10292e] font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleCreateModule} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#10292e] mb-1">Module Title *</label>
                <input
                  type="text"
                  required
                  value={modTitle}
                  onChange={(e) => setModTitle(e.target.value)}
                  placeholder="e.g. Loops & Iteration"
                  className="w-full rounded-2xl border border-[#d2dcd7] px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#ffa11f]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#10292e] mb-1">Description</label>
                <textarea
                  rows={2}
                  value={modDesc}
                  onChange={(e) => setModDesc(e.target.value)}
                  className="w-full rounded-2xl border border-[#d2dcd7] px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#ffa11f]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#10292e] mb-1">Status</label>
                <select
                  value={modStatus}
                  onChange={(e) => setModStatus(e.target.value as "draft" | "published")}
                  className="w-full rounded-2xl border border-[#d2dcd7] px-3.5 py-2.5 text-sm"
                >
                  <option value="published">Published</option>
                  <option value="draft">Draft</option>
                </select>
              </div>
              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModuleModal(false)}
                  className="flex-1 py-2.5 rounded-full border border-[#d2dcd7] text-xs font-bold text-[#5a6e70] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyKey === "create-module"}
                  className="flex-1 py-2.5 rounded-full bg-[#ffa11f] text-xs font-black text-[#10292e] cursor-pointer disabled:opacity-60"
                >
                  {busyKey === "create-module" ? "Saving…" : "Create Module"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Attach Existing Lesson Modal */}
      {showAttachModal && course && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-md w-full shadow-xl border border-[#e8eeea]">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-xl font-black text-[#10292e]">Add Existing Lesson</h3>
              <button
                type="button"
                onClick={() => setShowAttachModal(false)}
                className="text-[#5a6e70] hover:text-[#10292e] font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>
            {attachableLessons.length === 0 ? (
              <div className="text-center py-4 space-y-3">
                <p className="text-xs text-[#607274]">
                  All of your existing lessons are already in this course, or you haven&apos;t generated any yet.
                </p>
                <Link
                  href={`/teacher/ai-generation?courseId=${encodeURIComponent(course._id)}`}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#ffa11f] px-5 py-2.5 text-xs font-extrabold text-[#10292e]"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Generate a new AI Lesson
                </Link>
              </div>
            ) : (
              <form onSubmit={handleAttachLesson} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-[#10292e] mb-1">Select Lesson *</label>
                  <select
                    required
                    value={attachLessonId}
                    onChange={(e) => setAttachLessonId(e.target.value)}
                    className="w-full rounded-2xl border border-[#d2dcd7] px-3.5 py-2.5 text-sm"
                  >
                    <option value="">Choose a lesson…</option>
                    {attachableLessons.map((l) => (
                      <option key={l._id} value={l._id}>
                        {l.topic} ({l.status || "draft"})
                      </option>
                    ))}
                  </select>
                </div>

                {course.modules && course.modules.length > 0 && (
                  <div>
                    <label className="block text-xs font-bold text-[#10292e] mb-1">
                      Target Module (optional)
                    </label>
                    <select
                      value={attachModuleId}
                      onChange={(e) => setAttachModuleId(e.target.value)}
                      className="w-full rounded-2xl border border-[#d2dcd7] px-3.5 py-2.5 text-sm"
                    >
                      <option value="">Course-level (no module)</option>
                      {course.modules.map((m) => (
                        <option key={m._id} value={m._id}>
                          {m.order}. {m.title}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowAttachModal(false)}
                    className="flex-1 py-2.5 rounded-full border border-[#d2dcd7] text-xs font-bold text-[#5a6e70] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={busyKey === "attach-lesson"}
                    className="flex-1 py-2.5 rounded-full bg-[#118a80] text-xs font-black text-white cursor-pointer disabled:opacity-60"
                  >
                    {busyKey === "attach-lesson" ? "Adding…" : "Add to Course"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Create Assignment Modal */}
      {showAssignmentModal && course && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-lg w-full max-h-[90vh] overflow-y-auto shadow-xl border border-[#e8eeea]">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-xl font-black text-[#10292e]">Create Assignment</h3>
              <button
                type="button"
                onClick={() => setShowAssignmentModal(false)}
                className="text-[#5a6e70] hover:text-[#10292e] font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!assTitle.trim() || !assQuestionText.trim() || !assCorrectAnswer.trim()) {
                  toast.error("Provide title, question text, and correct answer.");
                  return;
                }
                setBusyKey("create-ass");
                try {
                  await api.post("/assessments", {
                    title: assTitle.trim(),
                    description: assDesc.trim(),
                    course_id: course._id,
                    module_id: assModuleId || undefined,
                    lesson_id: assLessonId || undefined,
                    total_points: 100,
                    passing_score: Math.max(0, Math.min(100, Number(assPassing) || 60)),
                    status: assStatus,
                    questions: [
                      {
                        question_id: "q-1",
                        question_text: assQuestionText.trim(),
                        question_type: "mcq",
                        options: assOptions.map((o) => o.trim()).filter(Boolean),
                        correct_answer: assCorrectAnswer.trim(),
                        points: 100,
                      },
                    ],
                  });
                  toast.success(`Assignment "${assTitle.trim()}" created.`);
                  setShowAssignmentModal(false);
                  setAssQuestionText("");
                  setAssOptions(["", "", "", ""]);
                  setAssCorrectAnswer("");
                  setAssDesc("");
                  await loadCourseAndLessons();
                } catch (err) {
                  toast.error(apiError(err, "Could not create assignment."));
                } finally {
                  setBusyKey(null);
                }
              }}
              className="space-y-4"
            >
              <div>
                <label className="block text-xs font-bold text-[#10292e] mb-1">Assignment Title *</label>
                <input
                  type="text"
                  required
                  value={assTitle}
                  onChange={(e) => setAssTitle(e.target.value)}
                  placeholder="e.g. Loops Practice Assignment"
                  className="w-full rounded-2xl border border-[#d2dcd7] px-4 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#10292e] mb-1">Assign to Lesson (optional)</label>
                  <select
                    value={assLessonId}
                    onChange={(e) => setAssLessonId(e.target.value)}
                    className="w-full rounded-2xl border border-[#d2dcd7] px-3 py-2 text-xs font-bold"
                  >
                    <option value="">Course-wide assignment</option>
                    {allCourseLessonsList.map((l) => (
                      <option key={l._id} value={l._id}>
                        {l.topic}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#10292e] mb-1">Status</label>
                  <select
                    value={assStatus}
                    onChange={(e) => setAssStatus(e.target.value as "published" | "draft")}
                    className="w-full rounded-2xl border border-[#d2dcd7] px-3 py-2 text-xs font-bold"
                  >
                    <option value="published">Published</option>
                    <option value="draft">Draft</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#10292e] mb-1">Description</label>
                  <input
                    type="text"
                    value={assDesc}
                    onChange={(e) => setAssDesc(e.target.value)}
                    placeholder="Instructions for students"
                    className="w-full rounded-2xl border border-[#d2dcd7] px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#10292e] mb-1">Passing Score (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={assPassing}
                    onChange={(e) => setAssPassing(Number(e.target.value))}
                    className="w-full rounded-2xl border border-[#d2dcd7] px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="rounded-2xl border border-[#e8eeea] bg-[#fafaf8] p-4 space-y-2.5">
                <p className="text-xs font-extrabold text-[#118a80]">Question #1 *</p>
                <input
                  type="text"
                  required
                  value={assQuestionText}
                  onChange={(e) => setAssQuestionText(e.target.value)}
                  placeholder="Question prompt..."
                  className="w-full rounded-xl border border-[#d2dcd7] bg-white px-3 py-2 text-xs"
                />
                <div className="grid grid-cols-2 gap-2">
                  {assOptions.map((opt, idx) => (
                    <input
                      key={idx}
                      type="text"
                      value={opt}
                      onChange={(e) =>
                        setAssOptions((prev) => prev.map((o, i) => (i === idx ? e.target.value : o)))
                      }
                      placeholder={`Option ${idx + 1}`}
                      className="rounded-xl border border-[#d2dcd7] bg-white px-3 py-1.5 text-xs"
                    />
                  ))}
                </div>
                <input
                  type="text"
                  required
                  value={assCorrectAnswer}
                  onChange={(e) => setAssCorrectAnswer(e.target.value)}
                  placeholder="Correct answer (exact match)"
                  className="w-full rounded-xl border border-[#d2dcd7] bg-white px-3 py-1.5 text-xs"
                />
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAssignmentModal(false)}
                  className="flex-1 py-2.5 rounded-full border border-[#d2dcd7] text-xs font-bold text-[#5a6e70] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyKey === "create-ass"}
                  className="flex-1 py-2.5 rounded-full bg-[#ffa11f] text-xs font-black text-[#10292e] cursor-pointer disabled:opacity-60"
                >
                  {busyKey === "create-ass" ? "Saving…" : "Save Assignment"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Course Quiz Modal */}
      {showQuizModal && course && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-lg w-full max-h-[90vh] overflow-y-auto shadow-xl border border-[#e8eeea]">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-xl font-black text-[#10292e]">Create Course Quiz</h3>
              <button
                type="button"
                onClick={() => setShowQuizModal(false)}
                className="text-[#5a6e70] hover:text-[#10292e] font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!quizTitle.trim() || !quizQuestionText.trim() || !quizCorrectAnswer.trim()) {
                  toast.error("Provide quiz title, question text, and correct answer.");
                  return;
                }
                setBusyKey("create-quiz");
                try {
                  await api.post("/quizzes", {
                    title: quizTitle.trim(),
                    topic: quizTopic.trim() || course.subject || course.title,
                    course_id: course._id,
                    lesson_id: quizLessonId || undefined,
                    difficulty: quizDifficulty,
                    time_limit_minutes: Math.max(5, Number(quizTimeLimit) || 15),
                    passing_score: 60,
                    status: quizStatus,
                    questions: [
                      {
                        question_id: "q-1",
                        question_text: quizQuestionText.trim(),
                        options: quizOptions.map((o) => o.trim()).filter(Boolean),
                        correct_answer: quizCorrectAnswer.trim(),
                        points: 100,
                      },
                    ],
                  });
                  toast.success(`Quiz "${quizTitle.trim()}" created.`);
                  setShowQuizModal(false);
                  setQuizQuestionText("");
                  setQuizOptions(["", "", "", ""]);
                  setQuizCorrectAnswer("");
                  await loadCourseAndLessons();
                } catch (err) {
                  toast.error(apiError(err, "Could not create quiz."));
                } finally {
                  setBusyKey(null);
                }
              }}
              className="space-y-4"
            >
              <div>
                <label className="block text-xs font-bold text-[#10292e] mb-1">Quiz Title *</label>
                <input
                  type="text"
                  required
                  value={quizTitle}
                  onChange={(e) => setQuizTitle(e.target.value)}
                  placeholder="e.g. Module Check Quiz"
                  className="w-full rounded-2xl border border-[#d2dcd7] px-4 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#10292e] mb-1">Topic</label>
                  <input
                    type="text"
                    value={quizTopic}
                    onChange={(e) => setQuizTopic(e.target.value)}
                    className="w-full rounded-2xl border border-[#d2dcd7] px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#10292e] mb-1">Related Lesson (optional)</label>
                  <select
                    value={quizLessonId}
                    onChange={(e) => setQuizLessonId(e.target.value)}
                    className="w-full rounded-2xl border border-[#d2dcd7] px-3 py-2 text-xs font-bold"
                  >
                    <option value="">Whole course quiz</option>
                    {allCourseLessonsList.map((l) => (
                      <option key={l._id} value={l._id}>
                        {l.topic}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#10292e] mb-1">Difficulty</label>
                  <select
                    value={quizDifficulty}
                    onChange={(e) => setQuizDifficulty(e.target.value)}
                    className="w-full rounded-2xl border border-[#d2dcd7] px-3 py-2 text-xs font-bold"
                  >
                    <option value="easy">Easy</option>
                    <option value="medium">Medium</option>
                    <option value="hard">Hard</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#10292e] mb-1">Time (min)</label>
                  <input
                    type="number"
                    min={5}
                    value={quizTimeLimit}
                    onChange={(e) => setQuizTimeLimit(Number(e.target.value))}
                    className="w-full rounded-2xl border border-[#d2dcd7] px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#10292e] mb-1">Status</label>
                  <select
                    value={quizStatus}
                    onChange={(e) => setQuizStatus(e.target.value as "published" | "draft")}
                    className="w-full rounded-2xl border border-[#d2dcd7] px-3 py-2 text-xs font-bold"
                  >
                    <option value="published">Published</option>
                    <option value="draft">Draft</option>
                  </select>
                </div>
              </div>

              <div className="rounded-2xl border border-[#e8eeea] bg-[#fafaf8] p-4 space-y-2.5">
                <p className="text-xs font-extrabold text-[#118a80]">Question #1 *</p>
                <input
                  type="text"
                  required
                  value={quizQuestionText}
                  onChange={(e) => setQuizQuestionText(e.target.value)}
                  placeholder="Quiz question..."
                  className="w-full rounded-xl border border-[#d2dcd7] bg-white px-3 py-2 text-xs"
                />
                <div className="grid grid-cols-2 gap-2">
                  {quizOptions.map((opt, idx) => (
                    <input
                      key={idx}
                      type="text"
                      value={opt}
                      onChange={(e) =>
                        setQuizOptions((prev) => prev.map((o, i) => (i === idx ? e.target.value : o)))
                      }
                      placeholder={`Option ${idx + 1}`}
                      className="rounded-xl border border-[#d2dcd7] bg-white px-3 py-1.5 text-xs"
                    />
                  ))}
                </div>
                <input
                  type="text"
                  required
                  value={quizCorrectAnswer}
                  onChange={(e) => setQuizCorrectAnswer(e.target.value)}
                  placeholder="Correct answer (exact match)"
                  className="w-full rounded-xl border border-[#d2dcd7] bg-white px-3 py-1.5 text-xs"
                />
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowQuizModal(false)}
                  className="flex-1 py-2.5 rounded-full border border-[#d2dcd7] text-xs font-bold text-[#5a6e70] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyKey === "create-quiz"}
                  className="flex-1 py-2.5 rounded-full bg-[#10292e] text-xs font-black text-white cursor-pointer disabled:opacity-60"
                >
                  {busyKey === "create-quiz" ? "Saving…" : "Save Quiz"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default function TeacherCourseDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="w-full min-h-screen bg-[#fff8ec] flex items-center justify-center">
          <MangoIcon size={64} animated />
        </div>
      }
    >
      <TeacherCourseBuilder params={params} />
    </Suspense>
  );
}
