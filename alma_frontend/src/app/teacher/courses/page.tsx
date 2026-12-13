"use client";
import { deferRequest } from "@/lib/defer-request";

import React, { useState, useEffect, useMemo, useCallback, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  BookOpen,
  Edit3,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  RefreshCw,
  Settings2,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import TeacherSidebar from "@/components/TeacherSidebar";
import MangoIcon from "@/components/MangoIcon";
import { useAuth } from "@/app/_Context/AuthContext";
import api from "@/services/api";
import { apiError } from "@/lib/api-error";

interface CourseItem {
  _id: string;
  title: string;
  description?: string;
  subject: string;
  grade_level: string;
  curriculum: string;
  language: string;
  status: "published" | "draft" | "archived";
  modules_count?: number;
  lessons_count?: number;
  published_lessons_count?: number;
  enrolled_count?: number;
  is_owner?: boolean;
  created_by?: string;
}

const BANNER_COLORS = ["#ffe8cc", "#d9f2e4", "#dceefc", "#fce4ec", "#e0f2f1"];

function CoursesContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user } = useAuth();

  const [courses, setCourses] = useState<CourseItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [gradeFilter, setGradeFilter] = useState("all");
  const [langFilter, setLangFilter] = useState("all");
  const [viewMode, setViewMode] = useState<"cards" | "table">("cards");
  const [busyId, setBusyId] = useState<string | null>(null);

  // Create / Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingCourse, setEditingCourse] = useState<CourseItem | null>(null);
  const showModal = modalOpen || searchParams.get("action") === "new";
  const setShowModal = (open: boolean) => {
    setModalOpen(open);
    if (!open) {
      setEditingCourse(null);
      if (searchParams.get("action") === "new") {
        const query = new URLSearchParams(searchParams.toString());
        query.delete("action");
        router.replace(`/teacher/courses${query.size ? `?${query}` : ""}`, { scroll: false });
      }
    }
  };

  const [formTitle, setFormTitle] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formSubject, setFormSubject] = useState("Computer Science");
  const [formGrade, setFormGrade] = useState("Grade 8");
  const [formCurriculum, setFormCurriculum] = useState("General");
  const [formLang, setFormLang] = useState("en");
  const [formStatus, setFormStatus] = useState<"draft" | "published" | "archived">("draft");
  const [saving, setSaving] = useState(false);

  const fetchCourses = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get("/courses");
      const list = Array.isArray(res.data?.data) ? res.data.data : [];
      setCourses(list);
    } catch (err) {
      setError(apiError(err, "Could not load your courses from the server."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    return deferRequest(fetchCourses);
  }, [fetchCourses]);

  const openCreateModal = () => {
    setEditingCourse(null);
    setFormTitle("");
    setFormDescription("");
    setFormSubject("Computer Science");
    setFormGrade("Grade 8");
    setFormCurriculum("General");
    setFormLang("en");
    setFormStatus("draft");
    setShowModal(true);
  };

  const openEditModal = (course: CourseItem) => {
    setEditingCourse(course);
    setFormTitle(course.title || "");
    setFormDescription(course.description || "");
    setFormSubject(course.subject || "Computer Science");
    setFormGrade(course.grade_level || "Grade 8");
    setFormCurriculum(course.curriculum || "General");
    setFormLang(course.language || "en");
    setFormStatus(course.status || "draft");
    setShowModal(true);
  };

  const gradeOptions = useMemo(() => {
    const set = new Set<string>(["Grade 6", "Grade 7", "Grade 8", "Grade 9", "Grade 10", "Grade 11", "Grade 12"]);
    courses.forEach((c) => {
      if (c.grade_level) set.add(c.grade_level);
    });
    return Array.from(set);
  }, [courses]);

  const filteredCourses = useMemo(() => {
    return courses.filter((c) => {
      const q = searchQuery.toLowerCase();
      const matchSearch =
        !q ||
        (c.title || "").toLowerCase().includes(q) ||
        (c.subject || "").toLowerCase().includes(q) ||
        (c.curriculum || "").toLowerCase().includes(q);
      const matchStatus = statusFilter === "all" || c.status === statusFilter;
      const matchGrade = gradeFilter === "all" || c.grade_level === gradeFilter;
      const matchLang = langFilter === "all" || c.language === langFilter;
      return matchSearch && matchStatus && matchGrade && matchLang;
    });
  }, [courses, searchQuery, statusFilter, gradeFilter, langFilter]);

  const handleSaveCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim()) {
      toast.error("Please enter a course title.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        title: formTitle.trim(),
        description: formDescription.trim(),
        subject: formSubject.trim() || "Computer Science",
        grade_level: formGrade,
        curriculum: formCurriculum.trim() || "General",
        language: formLang,
        status: formStatus,
      };

      if (editingCourse) {
        const res = await api.put(`/courses/${encodeURIComponent(editingCourse._id)}`, payload);
        const updated = res.data?.data;
        if (updated) {
          setCourses((prev) =>
            prev.map((c) => (c._id === editingCourse._id ? { ...c, ...updated } : c)),
          );
        }
        toast.success(`Course "${formTitle.trim()}" updated.`);
        setShowModal(false);
      } else {
        const res = await api.post("/courses", payload);
        const created = res.data?.data;
        if (!created?._id) {
          throw new Error("Server did not return the created course.");
        }
        toast.success(`Course "${created.title}" created.`);
        setShowModal(false);
        await fetchCourses();
      }
    } catch (err) {
      toast.error(apiError(err, "Failed to save course. Please try again."));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (course: CourseItem) => {
    const nextStatus = course.status === "published" ? "draft" : "published";
    setBusyId(course._id);
    try {
      await api.put(`/courses/${encodeURIComponent(course._id)}`, { status: nextStatus });
      setCourses((prev) =>
        prev.map((c) => (c._id === course._id ? { ...c, status: nextStatus } : c)),
      );
      toast.success(
        nextStatus === "published"
          ? `"${course.title}" is now published to students.`
          : `"${course.title}" moved back to draft.`,
      );
    } catch (err) {
      toast.error(apiError(err, "Could not update course status."));
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteCourse = async (course: CourseItem) => {
    if (!window.confirm(`Delete "${course.title}"? This will remove the course record.`)) return;
    setBusyId(course._id);
    try {
      await api.delete(`/courses/${encodeURIComponent(course._id)}`);
      setCourses((prev) => prev.filter((c) => c._id !== course._id));
      toast.success(`Course "${course.title}" deleted.`);
    } catch (err) {
      toast.error(apiError(err, "Could not delete course."));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="w-full min-h-screen bg-[#fff8ec] flex">
      <TeacherSidebar />

      <main className="flex-1 min-w-0 p-6 sm:p-10 lg:p-12 pt-20 lg:pt-10 overflow-y-auto">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div>
            <h1 className="text-3xl sm:text-4xl font-black text-[#10292e] tracking-tight">
              Courses
            </h1>
            <p className="text-sm text-[#5a6e70] font-medium mt-1">
              Create courses, organize modules &amp; AI-generated lessons, and control student visibility.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
            <Link
              href="/teacher/ai-generation"
              className="inline-flex items-center gap-1.5 rounded-full border border-[#d2ede7] bg-[#e6f5f2] px-4 py-2.5 text-xs font-extrabold text-[#118a80] hover:bg-[#d2ede7] transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Generate AI Lesson
            </Link>
            <button
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 bg-[#ffa11f] hover:brightness-95 active:scale-[0.98] text-[#10292e] font-extrabold text-sm px-5 py-2.5 rounded-full transition-all shadow-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              New course
            </button>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-8">
          <div className="flex flex-wrap items-center gap-3 flex-1">
            <div className="w-full sm:w-64">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search courses..."
                className="w-full rounded-2xl border border-[#d2dcd7] bg-white px-4 py-2.5 text-sm text-[#10292e] placeholder:text-[#5a6e70]/60 focus:outline-none focus:ring-2 focus:ring-[#ffa11f] shadow-xs"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-2xl border border-[#d2dcd7] bg-white px-3.5 py-2.5 text-xs font-bold text-[#10292e] focus:outline-none focus:ring-2 focus:ring-[#ffa11f] shadow-xs cursor-pointer"
            >
              <option value="all">Status: All</option>
              <option value="published">Status: Published</option>
              <option value="draft">Status: Draft</option>
              <option value="archived">Status: Archived</option>
            </select>

            <select
              value={gradeFilter}
              onChange={(e) => setGradeFilter(e.target.value)}
              className="rounded-2xl border border-[#d2dcd7] bg-white px-3.5 py-2.5 text-xs font-bold text-[#10292e] focus:outline-none focus:ring-2 focus:ring-[#ffa11f] shadow-xs cursor-pointer"
            >
              <option value="all">Grade: All</option>
              {gradeOptions.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>

            <select
              value={langFilter}
              onChange={(e) => setLangFilter(e.target.value)}
              className="rounded-2xl border border-[#d2dcd7] bg-white px-3.5 py-2.5 text-xs font-bold text-[#10292e] focus:outline-none focus:ring-2 focus:ring-[#ffa11f] shadow-xs cursor-pointer"
            >
              <option value="all">Language: All</option>
              <option value="en">Language: English (en)</option>
              <option value="ar">Language: Arabic (ar)</option>
            </select>
          </div>

          <div className="flex items-center gap-1 bg-[#ede8dc] p-1 rounded-2xl self-start lg:self-auto">
            <button
              onClick={() => setViewMode("cards")}
              className={`px-4 py-1.5 text-xs font-black rounded-xl transition-all cursor-pointer ${
                viewMode === "cards"
                  ? "bg-[#10292e] text-white shadow-xs"
                  : "text-[#5a6e70] hover:text-[#10292e]"
              }`}
            >
              Cards
            </button>
            <button
              onClick={() => setViewMode("table")}
              className={`px-4 py-1.5 text-xs font-black rounded-xl transition-all cursor-pointer ${
                viewMode === "table"
                  ? "bg-[#10292e] text-white shadow-xs"
                  : "text-[#5a6e70] hover:text-[#10292e]"
              }`}
            >
              Table
            </button>
          </div>
        </div>

        {/* Loading State */}
        {loading && (
          <div className="py-20 flex flex-col items-center justify-center gap-3">
            <MangoIcon size={56} animated />
            <p className="text-sm font-bold text-[#607274]">Loading your courses…</p>
          </div>
        )}

        {/* Error State */}
        {!loading && error && (
          <div className="max-w-md mx-auto my-12 rounded-3xl border border-[#f5c6cb] bg-white p-8 text-center shadow-xs">
            <AlertCircle className="w-10 h-10 text-[#b4233c] mx-auto mb-3" />
            <h2 className="text-lg font-extrabold text-[#10292e] mb-2">Unable to load courses</h2>
            <p className="text-xs text-[#607274] mb-5">{error}</p>
            <button
              onClick={() => void fetchCourses()}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#ffa11f] px-5 py-2.5 text-xs font-extrabold text-[#10292e] cursor-pointer hover:brightness-95"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Try again
            </button>
          </div>
        )}

        {/* Empty State */}
        {!loading && !error && courses.length === 0 && (
          <div className="max-w-lg mx-auto my-12 rounded-3xl border-2 border-dashed border-[#fae2b8] bg-white p-10 text-center shadow-xs">
            <BookOpen className="w-10 h-10 text-[#ffa11f] mx-auto mb-3" />
            <h2 className="text-xl font-black text-[#10292e] mb-2">No courses yet</h2>
            <p className="text-sm text-[#607274] mb-6">
              Create your first course to organize modules, attach AI-generated lessons, and publish them to students.
            </p>
            <button
              onClick={openCreateModal}
              className="inline-flex items-center gap-2 rounded-full bg-[#ffa11f] px-6 py-3 text-sm font-extrabold text-[#10292e] shadow-xs hover:brightness-95 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Create your first course
            </button>
          </div>
        )}

        {/* Filtered Empty */}
        {!loading && !error && courses.length > 0 && filteredCourses.length === 0 && (
          <div className="rounded-3xl border border-[#e8eeea] bg-white p-10 text-center">
            <p className="text-sm font-bold text-[#10292e] mb-1">No courses match your filters</p>
            <p className="text-xs text-[#607274] mb-4">Try clearing your search or status filter.</p>
            <button
              onClick={() => {
                setSearchQuery("");
                setStatusFilter("all");
                setGradeFilter("all");
                setLangFilter("all");
              }}
              className="rounded-full bg-[#f0f4f2] px-4 py-2 text-xs font-bold text-[#10292e] cursor-pointer hover:bg-[#e2eae6]"
            >
              Reset filters
            </button>
          </div>
        )}

        {/* Cards View */}
        {!loading && !error && filteredCourses.length > 0 && viewMode === "cards" && (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
            {filteredCourses.map((course, idx) => (
              <div
                key={course._id}
                className="bg-white rounded-3xl border border-[#e8eeea] shadow-xs overflow-hidden flex flex-col justify-between hover:shadow-md transition-all group"
              >
                <div>
                  <div
                    style={{ backgroundColor: BANNER_COLORS[idx % BANNER_COLORS.length] }}
                    className="h-24 w-full p-5 flex items-end justify-between relative overflow-hidden"
                  >
                    <div className="w-11 h-12 bg-[#ffa11f] rounded-t-full flex items-center justify-center shadow-xs">
                      <div className="flex gap-1.5 mb-1.5">
                        <span className="w-1.5 h-1.5 bg-[#10292e] rounded-full" />
                        <span className="w-1.5 h-1.5 bg-[#10292e] rounded-full" />
                      </div>
                    </div>
                    <span
                      className={`text-[10px] font-black uppercase px-2.5 py-1 rounded-full shrink-0 ${
                        course.status === "published"
                          ? "bg-[#e6f7ec] text-[#1e7e34]"
                          : course.status === "draft"
                            ? "bg-white/90 text-[#5a6e70]"
                            : "bg-[#f5f5f5] text-[#888]"
                      }`}
                    >
                      {course.status}
                    </span>
                  </div>

                  <div className="p-6">
                    <Link
                      href={`/teacher/courses/${course._id}`}
                      className="text-xl font-black text-[#10292e] group-hover:text-[#118a80] transition-colors block mb-1.5"
                    >
                      {course.title}
                    </Link>

                    <p className="text-xs text-[#5a6e70] font-semibold mb-4">
                      {course.subject} · {course.grade_level} · {course.curriculum || "General"}
                    </p>

                    <div className="flex flex-wrap items-center gap-2 mb-4">
                      <span className="bg-[#f0f4f2] text-[#10292e] text-[11px] font-bold px-3 py-1 rounded-full">
                        {course.modules_count ?? 0} {(course.modules_count ?? 0) === 1 ? "module" : "modules"}
                      </span>
                      <span className="bg-[#e6f5f2] text-[#118a80] text-[11px] font-bold px-3 py-1 rounded-full">
                        {course.published_lessons_count ?? 0}/{course.lessons_count ?? 0} lessons live
                      </span>
                      {typeof course.enrolled_count === "number" && (
                        <span className="inline-flex items-center gap-1 bg-[#fff8ec] text-[#a96310] text-[11px] font-bold px-3 py-1 rounded-full">
                          <Users className="w-3 h-3" />
                          {course.enrolled_count}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Action Footer */}
                <div className="px-5 py-3.5 border-t border-[#f0f4f2] flex flex-wrap items-center justify-between gap-2 bg-[#fafaf8]/60">
                  <Link
                    href={`/teacher/courses/${course._id}`}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#10292e] px-4 py-1.5 text-xs font-extrabold text-white hover:bg-[#1a3d44] transition-colors"
                  >
                    <Settings2 className="w-3.5 h-3.5" />
                    Manage lessons
                  </Link>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={busyId === course._id}
                      onClick={() => void handleToggleStatus(course)}
                      title={course.status === "published" ? "Move to draft" : "Publish course"}
                      className="p-2 rounded-full border border-[#e8eeea] bg-white text-[#5a6e70] hover:text-[#118a80] hover:border-[#118a80] cursor-pointer disabled:opacity-50"
                    >
                      {course.status === "published" ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(course)}
                      title="Edit course"
                      className="p-2 rounded-full border border-[#e8eeea] bg-white text-[#5a6e70] hover:text-[#10292e] cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={busyId === course._id}
                      onClick={() => void handleDeleteCourse(course)}
                      title="Delete course"
                      className="p-2 rounded-full border border-[#e8eeea] bg-white text-[#5a6e70] hover:text-[#b4233c] hover:border-[#f5c6cb] cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}

            {/* Quick Add Card */}
            <button
              type="button"
              onClick={openCreateModal}
              className="rounded-3xl border-2 border-dashed border-[#ffa11f] bg-[#fffaf0] p-8 flex flex-col items-center justify-center text-center cursor-pointer hover:bg-[#fff3db] transition-all min-h-[260px]"
            >
              <span className="bg-[#ffa11f] text-[#10292e] font-extrabold text-sm py-2.5 px-5 rounded-full mb-3 shadow-xs">
                + New course
              </span>
              <p className="text-xs text-[#5a6e70] font-medium max-w-[220px]">
                Build a structured course with modules and AI-generated lessons.
              </p>
            </button>
          </div>
        )}

        {/* Table View */}
        {!loading && !error && filteredCourses.length > 0 && viewMode === "table" && (
          <div className="bg-white rounded-3xl p-6 border border-[#e8eeea] shadow-xs overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-[#f0f4f2] text-[11px] font-extrabold uppercase tracking-wider text-[#5a6e70]">
                  <th className="pb-3 pr-4">Course</th>
                  <th className="pb-3 px-4">Subject &amp; Grade</th>
                  <th className="pb-3 px-4">Modules</th>
                  <th className="pb-3 px-4">Lessons</th>
                  <th className="pb-3 px-4">Status</th>
                  <th className="pb-3 pl-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f7faf8] text-sm">
                {filteredCourses.map((c) => (
                  <tr key={c._id} className="hover:bg-[#fafaf8] transition-colors">
                    <td className="py-4 pr-4 font-black text-[#10292e]">
                      <Link href={`/teacher/courses/${c._id}`} className="hover:text-[#118a80]">
                        {c.title}
                      </Link>
                    </td>
                    <td className="py-4 px-4 text-xs text-[#5a6e70] font-medium">
                      {c.subject} · {c.grade_level}
                    </td>
                    <td className="py-4 px-4 text-xs font-bold text-[#10292e]">
                      {c.modules_count ?? 0}
                    </td>
                    <td className="py-4 px-4 text-xs font-bold text-[#118a80]">
                      {c.published_lessons_count ?? 0}/{c.lessons_count ?? 0} live
                    </td>
                    <td className="py-4 px-4">
                      <span
                        className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                          c.status === "published"
                            ? "bg-[#e6f7ec] text-[#1e7e34]"
                            : c.status === "draft"
                              ? "bg-[#f0f4f2] text-[#5a6e70]"
                              : "bg-[#f5f5f5] text-[#888]"
                        }`}
                      >
                        {c.status}
                      </span>
                    </td>
                    <td className="py-4 pl-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        <Link
                          href={`/teacher/courses/${c._id}`}
                          className="rounded-full bg-[#10292e] px-3 py-1 text-[11px] font-bold text-white hover:bg-[#1a3d44]"
                        >
                          Manage
                        </Link>
                        <button
                          type="button"
                          onClick={() => openEditModal(c)}
                          className="rounded-full border border-[#e8eeea] px-2.5 py-1 text-[11px] font-bold text-[#5a6e70] hover:text-[#10292e] cursor-pointer"
                        >
                          Edit
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>

      {/* Create / Edit Course Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-md w-full shadow-xl border border-[#e8eeea]">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-2xl font-black text-[#10292e]">
                {editingCourse ? "Edit Course" : "Create New Course"}
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="text-[#5a6e70] hover:text-[#10292e] font-bold text-lg p-1 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveCourse} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#10292e] mb-1">
                  Course Title <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="e.g. Intro to Python"
                  required
                  className="w-full rounded-2xl border border-[#d2dcd7] px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#ffa11f]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#10292e] mb-1">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  placeholder="What will students learn in this course?"
                  className="w-full rounded-2xl border border-[#d2dcd7] px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#ffa11f]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#10292e] mb-1">Subject</label>
                  <input
                    type="text"
                    value={formSubject}
                    onChange={(e) => setFormSubject(e.target.value)}
                    className="w-full rounded-2xl border border-[#d2dcd7] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#ffa11f]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#10292e] mb-1">Grade Level</label>
                  <select
                    value={formGrade}
                    onChange={(e) => setFormGrade(e.target.value)}
                    className="w-full rounded-2xl border border-[#d2dcd7] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#ffa11f]"
                  >
                    {gradeOptions.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#10292e] mb-1">Curriculum</label>
                  <input
                    type="text"
                    value={formCurriculum}
                    onChange={(e) => setFormCurriculum(e.target.value)}
                    placeholder="General"
                    className="w-full rounded-2xl border border-[#d2dcd7] px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#ffa11f]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#10292e] mb-1">Language</label>
                  <select
                    value={formLang}
                    onChange={(e) => setFormLang(e.target.value)}
                    className="w-full rounded-2xl border border-[#d2dcd7] px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#ffa11f]"
                  >
                    <option value="en">English</option>
                    <option value="ar">Arabic</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#10292e] mb-1">Status</label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as typeof formStatus)}
                    className="w-full rounded-2xl border border-[#d2dcd7] px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#ffa11f]"
                  >
                    <option value="draft">Draft</option>
                    <option value="published">Published</option>
                    {editingCourse && <option value="archived">Archived</option>}
                  </select>
                </div>
              </div>

              <p className="text-[11px] text-[#607274]">
                Students can only see courses and lessons explicitly set to <strong>Published</strong>.
                {user?.name ? ` Owner: ${user.name}.` : ""}
              </p>

              <div className="pt-2 flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="flex-1 py-3 rounded-full border border-[#d2dcd7] text-xs font-bold text-[#5a6e70] hover:bg-[#fafaf8] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-3 rounded-full bg-[#ffa11f] hover:brightness-95 text-[#10292e] text-xs font-black shadow-xs disabled:opacity-60 cursor-pointer"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {saving ? "Saving…" : editingCourse ? "Update Course" : "Create Course"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CoursesPage() {
  return (
    <Suspense
      fallback={
        <div className="w-full min-h-screen bg-[#fff8ec] flex items-center justify-center">
          <MangoIcon size={64} animated />
        </div>
      }
    >
      <CoursesContent />
    </Suspense>
  );
}
