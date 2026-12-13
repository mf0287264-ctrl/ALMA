"use client";
import { deferRequest } from "@/lib/defer-request";

import React, { useCallback, useEffect, useMemo, useState, Suspense } from "react";
import {
  AlertCircle,
  Check,
  Edit3,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import TeacherSidebar from "@/components/TeacherSidebar";
import MangoIcon from "@/components/MangoIcon";
import api from "@/services/api";
import { apiError } from "@/lib/api-error";

interface AssessmentQuestion {
  question_id?: string;
  question_text: string;
  question_type: "mcq" | "coding" | "short_answer";
  options?: string[];
  correct_answer: string;
  explanation?: string;
  points: number;
}

interface AssessmentDoc {
  _id: string;
  title: string;
  description?: string;
  course_id?: string | null;
  module_id?: string | null;
  questions: AssessmentQuestion[];
  total_points: number;
  passing_score: number;
  status: "draft" | "published" | "archived";
  created_with_ai?: boolean;
}

interface CourseOption {
  _id: string;
  title: string;
}

interface ModuleOption {
  _id: string;
  title: string;
  course_id: string;
}

function emptyQuestion(): AssessmentQuestion {
  return {
    question_text: "",
    question_type: "mcq",
    options: ["", "", "", ""],
    correct_answer: "",
    explanation: "",
    points: 10,
  };
}

function AssessmentsMain() {
  const [assessments, setAssessments] = useState<AssessmentDoc[]>([]);
  const [courses, setCourses] = useState<CourseOption[]>([]);
  const [modules, setModules] = useState<ModuleOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | "draft" | "published" | "archived">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  // Editor modal / view
  const [editing, setEditing] = useState<AssessmentDoc | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [courseId, setCourseId] = useState("");
  const [moduleId, setModuleId] = useState("");
  const [passingScore, setPassingScore] = useState(60);
  const [status, setStatus] = useState<"draft" | "published" | "archived">("draft");
  const [questions, setQuestions] = useState<AssessmentQuestion[]>([emptyQuestion()]);
  const [saving, setSaving] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [assRes, courseRes, modRes] = await Promise.all([
        api.get("/assessments"),
        api.get("/courses"),
        api.get("/modules"),
      ]);
      setAssessments(Array.isArray(assRes.data?.data) ? assRes.data.data : []);
      setCourses(Array.isArray(courseRes.data?.data) ? courseRes.data.data : []);
      setModules(Array.isArray(modRes.data?.data) ? modRes.data.data : []);
    } catch (err) {
      setError(apiError(err, "Could not load assessments from the server."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    return deferRequest(loadAll);
  }, [loadAll]);

  const courseNameById = useMemo(() => {
    const map = new Map<string, string>();
    courses.forEach((c) => map.set(String(c._id), c.title));
    return map;
  }, [courses]);

  const moduleNameById = useMemo(() => {
    const map = new Map<string, string>();
    modules.forEach((m) => map.set(String(m._id), m.title));
    return map;
  }, [modules]);

  const filtered = useMemo(() => {
    return assessments.filter((a) => {
      const q = searchQuery.toLowerCase();
      const cName = a.course_id ? courseNameById.get(String(a.course_id)) || "" : "";
      const matchSearch =
        !q ||
        (a.title || "").toLowerCase().includes(q) ||
        cName.toLowerCase().includes(q);
      const matchStatus = statusFilter === "all" || a.status === statusFilter;
      return matchSearch && matchStatus;
    });
  }, [assessments, searchQuery, statusFilter, courseNameById]);

  const openCreate = () => {
    setEditing(null);
    setTitle("");
    setDescription("");
    setCourseId(courses[0]?._id || "");
    setModuleId("");
    setPassingScore(60);
    setStatus("draft");
    setQuestions([emptyQuestion()]);
    setEditorOpen(true);
  };

  const openEdit = (doc: AssessmentDoc) => {
    setEditing(doc);
    setTitle(doc.title || "");
    setDescription(doc.description || "");
    setCourseId(doc.course_id ? String(doc.course_id) : "");
    setModuleId(doc.module_id ? String(doc.module_id) : "");
    setPassingScore(doc.passing_score ?? 60);
    setStatus(doc.status || "draft");
    setQuestions(
      Array.isArray(doc.questions) && doc.questions.length > 0
        ? doc.questions.map((q) => ({
            ...q,
            options: q.options?.length ? q.options : ["", "", "", ""],
          }))
        : [emptyQuestion()],
    );
    setEditorOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast.error("Please enter an assessment title.");
      return;
    }
    const cleanQuestions = questions
      .filter((q) => q.question_text.trim())
      .map((q, idx) => ({
        question_id: q.question_id || `q-${idx + 1}`,
        question_text: q.question_text.trim(),
        question_type: q.question_type,
        options:
          q.question_type === "mcq"
            ? (q.options || []).map((o) => o.trim()).filter(Boolean)
            : [],
        correct_answer: q.correct_answer.trim(),
        explanation: q.explanation?.trim() || "",
        points: Math.max(1, Number(q.points) || 10),
      }));

    if (cleanQuestions.length === 0) {
      toast.error("Add at least one question with text.");
      return;
    }

    const totalPoints = cleanQuestions.reduce((sum, q) => sum + q.points, 0);
    const payload = {
      title: title.trim(),
      description: description.trim(),
      course_id: courseId || undefined,
      module_id: moduleId || undefined,
      questions: cleanQuestions,
      total_points: totalPoints,
      passing_score: Math.min(totalPoints, Math.max(0, Number(passingScore) || 0)),
      status,
    };

    setSaving(true);
    try {
      if (editing) {
        await api.put(`/assessments/${encodeURIComponent(editing._id)}`, payload);
        toast.success(`Assessment "${title.trim()}" updated.`);
      } else {
        await api.post("/assessments", payload);
        toast.success(`Assessment "${title.trim()}" created.`);
      }
      setEditorOpen(false);
      await loadAll();
    } catch (err) {
      toast.error(apiError(err, "Could not save assessment."));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (doc: AssessmentDoc) => {
    const nextStatus = doc.status === "published" ? "draft" : "published";
    setBusyId(doc._id);
    try {
      await api.put(`/assessments/${encodeURIComponent(doc._id)}`, { status: nextStatus });
      setAssessments((prev) =>
        prev.map((a) => (a._id === doc._id ? { ...a, status: nextStatus } : a)),
      );
      toast.success(
        nextStatus === "published"
          ? `"${doc.title}" published to students.`
          : `"${doc.title}" moved to draft.`,
      );
    } catch (err) {
      toast.error(apiError(err, "Could not update assessment status."));
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (doc: AssessmentDoc) => {
    if (!window.confirm(`Delete assessment "${doc.title}"?`)) return;
    setBusyId(doc._id);
    try {
      await api.delete(`/assessments/${encodeURIComponent(doc._id)}`);
      setAssessments((prev) => prev.filter((a) => a._id !== doc._id));
      toast.success(`Assessment "${doc.title}" deleted.`);
    } catch (err) {
      toast.error(apiError(err, "Could not delete assessment."));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="w-full min-h-screen bg-[#fff8ec] flex">
      <TeacherSidebar />

      <main className="flex-1 min-w-0 p-6 sm:p-10 lg:p-12 pt-20 lg:pt-10 overflow-y-auto">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div>
            <h1 className="text-3xl sm:text-4xl font-black text-[#10292e] tracking-tight">
              Assessments
            </h1>
            <p className="text-sm text-[#5a6e70] font-medium mt-1">
              Create, edit, publish, and manage graded assessments linked to your courses.
            </p>
          </div>

          <button
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 self-start sm:self-auto bg-[#ffa11f] hover:brightness-95 text-[#10292e] font-extrabold text-sm px-6 py-3 rounded-full shadow-xs cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            New assessment
          </button>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-3 mb-8">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search assessments..."
            className="w-full sm:w-64 rounded-2xl border border-[#d2dcd7] bg-white px-4 py-2.5 text-sm text-[#10292e] focus:outline-none focus:ring-2 focus:ring-[#ffa11f] shadow-xs"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            className="rounded-2xl border border-[#d2dcd7] bg-white px-3.5 py-2.5 text-xs font-bold text-[#10292e] shadow-xs cursor-pointer"
          >
            <option value="all">Status: All</option>
            <option value="published">Published</option>
            <option value="draft">Draft</option>
            <option value="archived">Archived</option>
          </select>
        </div>

        {loading && (
          <div className="py-20 flex flex-col items-center justify-center gap-3">
            <MangoIcon size={56} animated />
            <p className="text-sm font-bold text-[#607274]">Loading assessments…</p>
          </div>
        )}

        {!loading && error && (
          <div className="max-w-md mx-auto my-12 rounded-3xl border border-[#f5c6cb] bg-white p-8 text-center shadow-xs">
            <AlertCircle className="w-10 h-10 text-[#b4233c] mx-auto mb-3" />
            <h2 className="text-lg font-extrabold text-[#10292e] mb-2">Unable to load assessments</h2>
            <p className="text-xs text-[#607274] mb-5">{error}</p>
            <button
              onClick={() => void loadAll()}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#ffa11f] px-5 py-2.5 text-xs font-extrabold text-[#10292e] cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry
            </button>
          </div>
        )}

        {!loading && !error && assessments.length === 0 && (
          <div className="max-w-lg mx-auto my-12 rounded-3xl border-2 border-dashed border-[#fae2b8] bg-white p-10 text-center">
            <h2 className="text-xl font-black text-[#10292e] mb-2">No assessments yet</h2>
            <p className="text-sm text-[#607274] mb-6">
              Build your first quiz or exam and link it to a course module.
            </p>
            <button
              onClick={openCreate}
              className="inline-flex items-center gap-2 rounded-full bg-[#ffa11f] px-6 py-3 text-sm font-extrabold text-[#10292e] cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Create assessment
            </button>
          </div>
        )}

        {!loading && !error && filtered.length > 0 && (
          <div className="bg-white rounded-3xl p-6 border border-[#e8eeea] shadow-xs overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-[#f0f4f2] text-[11px] font-extrabold uppercase tracking-wider text-[#5a6e70]">
                  <th className="pb-3 pr-4">Title</th>
                  <th className="pb-3 px-4">Course / Module</th>
                  <th className="pb-3 px-4">Questions</th>
                  <th className="pb-3 px-4">Passing / Total</th>
                  <th className="pb-3 px-4">Status</th>
                  <th className="pb-3 pl-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f7faf8] text-sm">
                {filtered.map((a) => (
                  <tr key={a._id} className="hover:bg-[#fafaf8]">
                    <td className="py-4 pr-4 font-black text-[#10292e]">{a.title}</td>
                    <td className="py-4 px-4 text-xs text-[#5a6e70]">
                      {(a.course_id && courseNameById.get(String(a.course_id))) || "General"}
                      {a.module_id && moduleNameById.get(String(a.module_id))
                        ? ` · ${moduleNameById.get(String(a.module_id))}`
                        : ""}
                    </td>
                    <td className="py-4 px-4 text-xs font-bold text-[#10292e]">
                      {a.questions?.length || 0}
                    </td>
                    <td className="py-4 px-4 text-xs font-semibold text-[#118a80]">
                      {a.passing_score} / {a.total_points} pts
                    </td>
                    <td className="py-4 px-4">
                      <span
                        className={`text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full ${
                          a.status === "published"
                            ? "bg-[#e6f7ec] text-[#1e7e34]"
                            : a.status === "draft"
                              ? "bg-[#fff3db] text-[#a96310]"
                              : "bg-[#f5f5f5] text-[#888]"
                        }`}
                      >
                        {a.status}
                      </span>
                    </td>
                    <td className="py-4 pl-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busyId === a._id}
                          onClick={() => void handleToggleStatus(a)}
                          title={a.status === "published" ? "Unpublish" : "Publish"}
                          className="p-2 rounded-full border border-[#e8eeea] bg-white text-[#5a6e70] hover:text-[#118a80] cursor-pointer"
                        >
                          {a.status === "published" ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(a)}
                          title="Edit assessment"
                          className="p-2 rounded-full border border-[#e8eeea] bg-white text-[#5a6e70] hover:text-[#10292e] cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busyId === a._id}
                          onClick={() => void handleDelete(a)}
                          title="Delete assessment"
                          className="p-2 rounded-full border border-[#e8eeea] bg-white text-[#5a6e70] hover:text-[#b4233c] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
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

      {/* Assessment Editor Modal */}
      {editorOpen && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-xl border border-[#e8eeea]">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-2xl font-black text-[#10292e]">
                {editing ? "Edit Assessment" : "Create Assessment"}
              </h3>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="text-[#5a6e70] hover:text-[#10292e] font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#10292e] mb-1">Title *</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Loops Checkpoint Quiz"
                  className="w-full rounded-2xl border border-[#d2dcd7] px-4 py-2.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#10292e] mb-1">Description</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-2xl border border-[#d2dcd7] px-4 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#10292e] mb-1">Course</label>
                  <select
                    value={courseId}
                    onChange={(e) => {
                      setCourseId(e.target.value);
                      setModuleId("");
                    }}
                    className="w-full rounded-2xl border border-[#d2dcd7] px-3 py-2 text-sm"
                  >
                    <option value="">None</option>
                    {courses.map((c) => (
                      <option key={c._id} value={c._id}>
                        {c.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#10292e] mb-1">Module</label>
                  <select
                    value={moduleId}
                    onChange={(e) => setModuleId(e.target.value)}
                    disabled={!courseId}
                    className="w-full rounded-2xl border border-[#d2dcd7] px-3 py-2 text-sm"
                  >
                    <option value="">None</option>
                    {modules
                      .filter((m) => String(m.course_id) === String(courseId))
                      .map((m) => (
                        <option key={m._id} value={m._id}>
                          {m.title}
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#10292e] mb-1">Status</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as typeof status)}
                    className="w-full rounded-2xl border border-[#d2dcd7] px-3 py-2 text-sm"
                  >
                    <option value="draft">Draft</option>
                    <option value="published">Published</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>
              </div>

              <div className="w-40">
                <label className="block text-xs font-bold text-[#10292e] mb-1">
                  Passing Score (pts)
                </label>
                <input
                  type="number"
                  min={0}
                  value={passingScore}
                  onChange={(e) => setPassingScore(Number(e.target.value))}
                  className="w-full rounded-2xl border border-[#d2dcd7] px-3 py-2 text-sm"
                />
              </div>

              {/* Questions Builder */}
              <div className="border-t border-[#f0f4f2] pt-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-black text-[#10292e]">
                    Questions ({questions.length})
                  </h4>
                  <button
                    type="button"
                    onClick={() => setQuestions((prev) => [...prev, emptyQuestion()])}
                    className="inline-flex items-center gap-1 rounded-full bg-[#e6f5f2] px-3 py-1 text-xs font-bold text-[#118a80] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add question
                  </button>
                </div>

                {questions.map((q, qIdx) => (
                  <div
                    key={qIdx}
                    className="rounded-2xl border border-[#e8eeea] bg-[#fafaf8] p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-[#118a80]">
                        Question #{qIdx + 1}
                      </span>
                      <div className="flex items-center gap-2">
                        <select
                          value={q.question_type}
                          onChange={(e) =>
                            setQuestions((prev) =>
                              prev.map((item, idx) =>
                                idx === qIdx
                                  ? {
                                      ...item,
                                      question_type: e.target.value as AssessmentQuestion["question_type"],
                                    }
                                  : item,
                              ),
                            )
                          }
                          className="rounded-lg border border-[#d2dcd7] bg-white px-2 py-1 text-xs font-bold"
                        >
                          <option value="mcq">Multiple Choice</option>
                          <option value="short_answer">Short Answer</option>
                          <option value="coding">Coding</option>
                        </select>
                        <input
                          type="number"
                          min={1}
                          value={q.points}
                          onChange={(e) =>
                            setQuestions((prev) =>
                              prev.map((item, idx) =>
                                idx === qIdx ? { ...item, points: Number(e.target.value) } : item,
                              ),
                            )
                          }
                          className="w-16 rounded-lg border border-[#d2dcd7] bg-white px-2 py-1 text-xs font-bold"
                          title="Points"
                        />
                        {questions.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setQuestions((prev) => prev.filter((_, idx) => idx !== qIdx))
                            }
                            className="text-[#b4233c] text-xs font-bold cursor-pointer"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </div>

                    <input
                      type="text"
                      value={q.question_text}
                      onChange={(e) =>
                        setQuestions((prev) =>
                          prev.map((item, idx) =>
                            idx === qIdx ? { ...item, question_text: e.target.value } : item,
                          ),
                        )
                      }
                      placeholder="Enter question text..."
                      className="w-full rounded-xl border border-[#d2dcd7] bg-white px-3 py-2 text-xs"
                    />

                    {q.question_type === "mcq" && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {(q.options || ["", "", "", ""]).map((opt, oIdx) => (
                          <input
                            key={oIdx}
                            type="text"
                            value={opt}
                            onChange={(e) =>
                              setQuestions((prev) =>
                                prev.map((item, idx) =>
                                  idx === qIdx
                                    ? {
                                        ...item,
                                        options: (item.options || ["", "", "", ""]).map((o, i) =>
                                          i === oIdx ? e.target.value : o,
                                        ),
                                      }
                                    : item,
                                ),
                              )
                            }
                            placeholder={`Option ${oIdx + 1}`}
                            className="rounded-xl border border-[#d2dcd7] bg-white px-3 py-1.5 text-xs"
                          />
                        ))}
                      </div>
                    )}

                    <input
                      type="text"
                      value={q.correct_answer}
                      onChange={(e) =>
                        setQuestions((prev) =>
                          prev.map((item, idx) =>
                            idx === qIdx ? { ...item, correct_answer: e.target.value } : item,
                          ),
                        )
                      }
                      placeholder="Correct answer (exact match)"
                      className="w-full rounded-xl border border-[#d2dcd7] bg-white px-3 py-1.5 text-xs"
                    />
                  </div>
                ))}
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="flex-1 py-3 rounded-full border border-[#d2dcd7] text-xs font-bold text-[#5a6e70] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-3 rounded-full bg-[#ffa11f] text-xs font-black text-[#10292e] cursor-pointer disabled:opacity-60"
                >
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                  {saving ? "Saving…" : editing ? "Update Assessment" : "Create Assessment"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default function TeacherAssessmentsPage() {
  return (
    <Suspense
      fallback={
        <div className="w-full min-h-screen bg-[#fff8ec] flex items-center justify-center">
          <MangoIcon size={64} animated />
        </div>
      }
    >
      <AssessmentsMain />
    </Suspense>
  );
}
