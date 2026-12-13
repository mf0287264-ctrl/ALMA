"use client";
import { deferRequest } from "@/lib/defer-request";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import { AlertCircle, RefreshCw } from "lucide-react";
import TeacherSidebar from "@/components/TeacherSidebar";
import MangoIcon from "@/components/MangoIcon";
import api from "@/services/api";
import { apiError } from "@/lib/api-error";
import { toast } from "sonner";

interface StudentRow {
  id: string;
  name: string;
  code: string;
  grade: string;
  streak: number;
  lessons: number;
  xp: number;
  struggling_with: string;
}

interface StrugglingConcept {
  name: string;
  students_count: number;
  wrong: number;
  tested: number;
  misconception: string;
}

interface TeacherStudentStats {
  students_count: number;
  avg_lessons_completed: number;
  avg_current_streak: number;
  checkpoint_accuracy: number | null;
  remediation_rate: number | null;
}

export default function StudentPerformancePage() {
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [strugglingConcepts, setStrugglingConcepts] = useState<StrugglingConcept[]>([]);
  const [stats, setStats] = useState<TeacherStudentStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedGrade, setSelectedGrade] = useState("All");

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get("/teachers/dashboard-summary");
      const summary = res.data?.data;
      setStats(summary?.stats || null);
      const rawStudents = Array.isArray(summary?.students) ? summary.students : [];
      setStudents(
        rawStudents.map((s: Record<string, unknown>) => {
          const concepts = Array.isArray(s.struggling_concepts)
            ? (s.struggling_concepts as { concept_label?: string; concept_id?: string }[])
            : [];
          const fullName =
            `${String(s.first_name || "")} ${String(s.last_name || "")}`.trim() ||
            String(s.name || "Student");
          return {
            id: String(s._id || s.id || ""),
            name: fullName,
            code: String(s.student_code || s.code || ""),
            grade: String(s.grade_level || s.grade || "—"),
            streak: Number(s.current_streak ?? s.streak ?? 0),
            lessons: Number(s.lessons_completed ?? s.lessons ?? 0),
            xp: Number(s.xp ?? 0),
            struggling_with:
              concepts[0]?.concept_label ||
              concepts[0]?.concept_id ||
              String(s.struggling_with || "None"),
          };
        }),
      );
      const rawConcepts = Array.isArray(summary?.struggling_concepts)
        ? summary.struggling_concepts
        : [];
      setStrugglingConcepts(
        rawConcepts.map((c: Record<string, unknown>) => ({
          name: String(c.concept_label || c.name || c.concept_id || "Concept"),
          students_count: Number(c.student_count ?? c.students_count ?? 0),
          wrong: Number(c.times_wrong ?? c.wrong ?? 0),
          tested: Number(c.times_tested ?? c.tested ?? 0),
          misconception: String(
            c.last_misconception || c.misconception || "Review checkpoint misconceptions",
          ),
        })),
      );
    } catch (err) {
      setError(apiError(err, "Could not load student performance data."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    return deferRequest(loadData);
  }, [loadData]);

  const grades = useMemo(() => {
    const set = new Set<string>(["All"]);
    students.forEach((s) => {
      if (s.grade) set.add(s.grade);
    });
    return Array.from(set);
  }, [students]);

  const filteredStudents = useMemo(() => {
    return students.filter((s) => {
      const q = searchTerm.toLowerCase();
      const matchesSearch =
        !q ||
        s.name.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q);
      const matchesGrade = selectedGrade === "All" || s.grade === selectedGrade;
      return matchesSearch && matchesGrade;
    });
  }, [students, searchTerm, selectedGrade]);

  const handleExport = () => {
    if (filteredStudents.length === 0) {
      toast.info("No student records to export.");
      return;
    }
    const csvContent =
      "data:text/csv;charset=utf-8," +
      ["Name,Code,Grade,Streak,Lessons,XP,Struggling With"]
        .concat(
          filteredStudents.map(
            (s) =>
              `"${s.name}","${s.code}","${s.grade}",${s.streak},${s.lessons},${s.xp},"${s.struggling_with}"`,
          ),
        )
        .join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", "alma_student_performance.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success("Student performance data exported!");
  };

  return (
    <div className="w-full min-h-screen bg-[#fff8ec] flex">
      <TeacherSidebar />

      <main className="flex-1 min-w-0 p-6 sm:p-10 lg:p-12 pt-20 lg:pt-10 overflow-y-auto">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
          <div>
            <h1 className="text-3xl sm:text-4xl font-black text-[#10292e] tracking-tight">
              Student performance
            </h1>
            <p className="text-sm text-[#5a6e70] font-medium mt-1">
              Live progress, streaks, checkpoint accuracy, and concepts students struggle with.
            </p>
          </div>

          <button
            onClick={handleExport}
            disabled={loading || filteredStudents.length === 0}
            className="self-start sm:self-auto px-6 py-2.5 rounded-full border border-[#d2dcd7] bg-white hover:bg-[#fafaf8] text-[#10292e] font-black text-sm transition-all shadow-xs cursor-pointer disabled:opacity-50"
          >
            Export CSV
          </button>
        </div>

        {loading && (
          <div className="py-24 flex flex-col items-center justify-center gap-3">
            <MangoIcon size={56} animated />
            <p className="text-sm font-bold text-[#607274]">Loading student performance…</p>
          </div>
        )}

        {!loading && error && (
          <div className="max-w-md mx-auto my-12 rounded-3xl border border-[#f5c6cb] bg-white p-8 text-center shadow-xs">
            <AlertCircle className="w-10 h-10 text-[#b4233c] mx-auto mb-3" />
            <h2 className="text-lg font-extrabold text-[#10292e] mb-2">Unable to load student data</h2>
            <p className="text-xs text-[#607274] mb-5">{error}</p>
            <button
              onClick={() => void loadData()}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#ffa11f] px-5 py-2.5 text-xs font-extrabold text-[#10292e] cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry
            </button>
          </div>
        )}

        {!loading && !error && (
          <>
            {/* 4 Real Metric Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 mb-8">
              <div className="bg-white rounded-3xl p-6 border border-[#e8eeea] shadow-xs">
                <div className="text-4xl font-black text-[#10292e] tracking-tight mb-1">
                  {stats?.students_count ?? students.length}
                </div>
                <div className="text-sm font-bold text-[#5a6e70]">Students</div>
              </div>

              <div className="bg-white rounded-3xl p-6 border border-[#e8eeea] shadow-xs">
                <div className="text-4xl font-black text-[#10292e] tracking-tight mb-1">
                  {stats?.avg_lessons_completed ?? 0}
                </div>
                <div className="text-sm font-bold text-[#5a6e70]">Avg. lessons completed</div>
              </div>

              <div className="bg-white rounded-3xl p-6 border border-[#e8eeea] shadow-xs">
                <div className="text-4xl font-black text-[#ffa11f] tracking-tight mb-1">
                  {stats?.avg_current_streak ?? 0}d
                </div>
                <div className="text-sm font-bold text-[#5a6e70]">Avg. active streak</div>
              </div>

              <div className="bg-white rounded-3xl p-6 border border-[#e8eeea] shadow-xs">
                <div className="text-4xl font-black text-[#118a80] tracking-tight mb-1">
                  {stats?.checkpoint_accuracy !== null && stats?.checkpoint_accuracy !== undefined
                    ? `${stats.checkpoint_accuracy}%`
                    : "—"}
                </div>
                <div className="text-sm font-bold text-[#5a6e70]">Checkpoint accuracy</div>
                {stats?.remediation_rate !== null && stats?.remediation_rate !== undefined && (
                  <p className="text-[11px] text-[#607274] mt-2">
                    Remediation rate: {stats.remediation_rate}%
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Students Table */}
              <div className="lg:col-span-8 bg-white rounded-3xl p-6 border border-[#e8eeea] shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                  <h2 className="text-lg font-black text-[#10292e]">Students</h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="Search name or code…"
                      className="rounded-xl border border-[#d2dcd7] bg-[#fafaf8] px-3.5 py-2 text-xs text-[#10292e] focus:outline-none focus:ring-2 focus:ring-[#ffa11f]"
                    />
                    <select
                      value={selectedGrade}
                      onChange={(e) => setSelectedGrade(e.target.value)}
                      className="rounded-xl border border-[#d2dcd7] bg-[#fafaf8] px-3 py-2 text-xs font-bold text-[#10292e]"
                    >
                      {grades.map((g) => (
                        <option key={g} value={g}>
                          {g === "All" ? "All grades" : g}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {filteredStudents.length === 0 ? (
                  <div className="py-12 text-center text-xs text-[#607274]">
                    {students.length === 0
                      ? "No students are enrolled in your courses or groups yet."
                      : "No students match your current search."}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left">
                      <thead>
                        <tr className="border-b border-[#f0f4f2] text-[11px] font-extrabold uppercase tracking-wider text-[#5a6e70]">
                          <th className="pb-3 pr-3">Student</th>
                          <th className="pb-3 px-3">Grade</th>
                          <th className="pb-3 px-3">Lessons</th>
                          <th className="pb-3 px-3">Streak</th>
                          <th className="pb-3 pl-3">Struggling concept</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#f7faf8] text-sm">
                        {filteredStudents.map((s) => (
                          <tr key={s.id} className="hover:bg-[#fafaf8]">
                            <td className="py-3.5 pr-3">
                              <p className="font-bold text-[#10292e]">{s.name}</p>
                              <p className="text-[11px] font-mono text-[#8a999b]">{s.code}</p>
                            </td>
                            <td className="py-3.5 px-3 text-xs text-[#5a6e70]">{s.grade}</td>
                            <td className="py-3.5 px-3 text-xs font-bold text-[#10292e]">
                              {s.lessons}
                            </td>
                            <td className="py-3.5 px-3 text-xs font-bold text-[#ffa11f]">
                              {s.streak}d
                            </td>
                            <td className="py-3.5 pl-3">
                              <span
                                className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                                  s.struggling_with === "None"
                                    ? "bg-[#e6f5f2] text-[#118a80]"
                                    : "bg-[#fff3db] text-[#a96310]"
                                }`}
                              >
                                {s.struggling_with}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Struggling Concepts Card */}
              <div className="lg:col-span-4 bg-white rounded-3xl p-6 border border-[#e8eeea] shadow-xs">
                <h2 className="text-lg font-black text-[#10292e] mb-1">
                  Struggling concepts
                </h2>
                <p className="text-xs text-[#5a6e70] mb-5">
                  Aggregated from real student checkpoint attempts.
                </p>

                {strugglingConcepts.length === 0 ? (
                  <p className="text-xs text-[#8a999b] py-6 text-center">
                    No recurring misconceptions detected yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {strugglingConcepts.map((c) => {
                      const pct = c.tested > 0 ? Math.round((c.wrong / c.tested) * 100) : 0;
                      return (
                        <div
                          key={c.name}
                          className="rounded-2xl border border-[#e8eeea] bg-[#fafaf8] p-4"
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="text-xs font-extrabold text-[#10292e]">
                              {c.name}
                            </span>
                            <span className="text-[11px] font-black text-[#a96310]">
                              {c.wrong}/{c.tested} missed ({pct}%)
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-[#e8eeea] overflow-hidden mb-2">
                            <div
                              className="h-full rounded-full bg-[#ffa11f]"
                              style={{ width: `${Math.min(100, pct)}%` }}
                            />
                          </div>
                          <p className="text-[11px] text-[#607274]">{c.misconception}</p>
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
