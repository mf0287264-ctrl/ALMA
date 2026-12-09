"use client";

import type {
  ChildProgress,
  DialogueLogItem,
  LinkedChildSummary,
  LessonSessionSummary,
} from "@/types/Parent.type";
import { deferRequest } from "@/lib/defer-request";

import React, { useEffect, useState } from "react";
import { Clock, ChevronDown, ChevronUp, MessageCircleQuestion, FileCheck2, HelpCircle } from "lucide-react";
import api from "@/services/api";

interface SessionItem {
  session_id: string;
  lesson_title: string;
  course_name: string;
  status: "active" | "completed" | "abandoned";
  current_section_order: number;
  total_sections: number;
  date_label: string;
  checkpoints_correct: number;
  checkpoints_total: number;
  questions_asked: number;
  dialogue_logs: DialogueLogItem[];
}

export default function ParentActivityPage() {
  const [children, setChildren] = useState<LinkedChildSummary[]>([]);
  const [selectedChildId, setSelectedChildId] = useState<string>("");
  const [filter, setFilter] = useState<"all" | "active" | "completed" | "abandoned">("all");
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [childProgress, setChildProgress] = useState<ChildProgress | null>(null);
  const [expandedSessionId, setExpandedSessionId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadChildren = async () => {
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

  const formatSessionDate = (ts?: string | null, showTimes = true) => {
    if (!ts) return "Recent";
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return "Recent";
    if (showTimes) {
      return d.toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      });
    }
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  };

  const loadSessions = async (cid: string) => {
    setLoading(true);
    try {
      const res = await api.get<{ data?: ChildProgress }>(`/parents/child/${cid}/progress`);
      const data = res.data?.data || null;
      setChildProgress(data);
      const showTimes = data?.privacy_settings?.show_session_times !== false;
      const rawSessions = data?.sessions || [];

      if (Array.isArray(rawSessions) && rawSessions.length > 0) {
        const mapped: SessionItem[] = rawSessions.map((s: LessonSessionSummary) => {
          const logs = Array.isArray(s.checkpoint_logs) ? s.checkpoint_logs : [];
          const correct = logs.filter((cp) => cp.is_correct).length;
          const total = logs.length;
          const dialogue = Array.isArray(s.dialogue_logs) ? s.dialogue_logs : [];
          const ts = s.completed_at || s.updated_at || s.created_at;

          return {
            session_id: s.session_id,
            lesson_title: s.lesson_title || "Interactive Lesson",
            course_name: s.course_name || "ALMA Curriculum",
            status: s.status || "active",
            current_section_order: s.current_section_order || 1,
            total_sections: s.total_sections || 4,
            date_label: formatSessionDate(ts, showTimes),
            checkpoints_correct: correct,
            checkpoints_total: total,
            questions_asked: dialogue.length,
            dialogue_logs: dialogue,
          };
        });
        setSessions(mapped);
      } else {
        setSessions([]);
      }
    } catch {
      setChildProgress(null);
      setSessions([]);
    } finally {
      setLoading(false);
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
        loadSessions(selectedChildId);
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

  const filteredSessions = sessions.filter((s) => {
    if (filter === "all") return true;
    return s.status === filter;
  });

  const showAlmaQuestions = Boolean(childProgress?.privacy_settings?.show_alma_questions);
  const quizzes = childProgress?.quiz_attempts || [];
  const assessments = childProgress?.assessment_submissions || [];

  return (
    <div className="p-6 md:p-10 max-w-7xl mx-auto space-y-8 select-none">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight text-[#10292e]">
            Activity
          </h1>
          <p className="text-sm md:text-base text-[#607274] mt-1 font-medium">
            Lesson sessions, quizzes, and assessments for {childName}.
          </p>
        </div>
      </div>

      {/* Child Selector Pills */}
      {children.length > 0 && (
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
        </div>
      )}

      {/* Filter Pills */}
      <div className="flex items-center gap-2 flex-wrap">
        {(["all", "active", "completed", "abandoned"] as const).map((mode) => (
          <button
            key={mode}
            onClick={() => setFilter(mode)}
            className={`px-4 py-1.5 rounded-full text-xs font-extrabold capitalize transition-all cursor-pointer ${
              filter === mode
                ? "bg-[#ffa11f] text-[#10292e] shadow-xs"
                : "bg-white text-[#7f9092] border border-[#e8eeea] hover:border-[#ffa11f]/60"
            }`}
          >
            {mode}
          </button>
        ))}
      </div>

      {/* Session Cards List */}
      <div className="space-y-4">
        {loading ? (
          <div className="bg-white rounded-3xl p-10 text-center border border-[#ece8de]">
            <p className="text-sm font-bold text-[#10292e]">Loading session records...</p>
          </div>
        ) : filteredSessions.length === 0 ? (
          <div className="bg-white rounded-3xl p-10 text-center border border-[#ece8de]">
            <Clock className="w-10 h-10 text-[#ffa11f] mx-auto mb-3 opacity-60" />
            <h3 className="font-extrabold text-base text-[#10292e]">No activity sessions found</h3>
            <p className="text-xs text-[#7f9092] mt-1 max-w-sm mx-auto">
              {sessions.length === 0
                ? `${childName} has not completed any learning sessions yet. When they start their interactive coding lessons, details will appear here.`
                : `No sessions match the selected filter (${filter}).`}
            </p>
          </div>
        ) : (
          filteredSessions.map((session) => {
            const totalSec = session.total_sections || 4;
            const currSec = session.status === "completed" ? totalSec : session.current_section_order || 1;
            const progressPercent = Math.min(100, Math.round((currSec / totalSec) * 100));
            const isExpanded = expandedSessionId === session.session_id;

            return (
              <div
                key={session.session_id}
                className="bg-white rounded-3xl p-6 md:p-7 border border-[#ece8de] shadow-2xs space-y-4"
              >
                {/* Row 1: Title, Course, Date, Status */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-lg font-extrabold text-[#10292e]">
                      {session.lesson_title}
                    </h3>
                    <p className="text-xs text-[#7f9092] mt-0.5">{session.course_name}</p>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="text-xs font-semibold text-[#8a999b]">
                      {session.date_label}
                    </span>
                    <span
                      className={`text-xs font-bold px-3 py-1 rounded-full capitalize ${
                        session.status === "completed"
                          ? "bg-[#e6f5f2] text-[#118a80]"
                          : session.status === "active"
                          ? "bg-[#fff7ee] text-[#b45309]"
                          : "bg-[#fff1f2] text-[#e11d48]"
                      }`}
                    >
                      {session.status}
                    </span>
                  </div>
                </div>

                {/* Row 2: Progress bar & Section text */}
                <div className="flex items-center gap-4">
                  <div className="flex-1 bg-[#f4f1e9] h-2.5 rounded-full overflow-hidden">
                    <div
                      style={{ width: `${progressPercent}%` }}
                      className={`h-full rounded-full transition-all duration-500 ${
                        session.status === "completed"
                          ? "bg-[#118a80]"
                          : session.status === "abandoned"
                          ? "bg-[#f25c78]"
                          : "bg-[#ffa11f]"
                      }`}
                    />
                  </div>
                  <span className="text-xs font-semibold text-[#7f9092] shrink-0">
                    Section {currSec} of {totalSec}
                  </span>
                </div>

                {/* Row 3: Telemetry Pills */}
                <div className="flex items-center justify-between gap-2.5 flex-wrap pt-1">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="bg-[#e6f5f2] text-[#118a80] text-xs font-bold px-3 py-1 rounded-full">
                      Checkpoints:{" "}
                      {session.checkpoints_total > 0
                        ? `${session.checkpoints_correct} of ${session.checkpoints_total} correct`
                        : "None attempted"}
                    </span>
                    <span className="bg-[#eef7ff] text-[#2563eb] text-xs font-bold px-3 py-1 rounded-full">
                      Ask ALMA: {session.questions_asked} question
                      {session.questions_asked === 1 ? "" : "s"} asked
                    </span>
                  </div>

                  {showAlmaQuestions && session.dialogue_logs.length > 0 && (
                    <button
                      onClick={() =>
                        setExpandedSessionId(isExpanded ? null : session.session_id)
                      }
                      className="inline-flex items-center gap-1 text-xs font-bold text-[#118a80] hover:underline cursor-pointer"
                    >
                      <MessageCircleQuestion size={14} />
                      <span>{isExpanded ? "Hide ALMA questions" : "View ALMA questions"}</span>
                      {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                    </button>
                  )}
                </div>

                {/* Optional Expanded ALMA Questions (respects parent privacy settings) */}
                {showAlmaQuestions && isExpanded && session.dialogue_logs.length > 0 && (
                  <div className="pt-3 border-t border-[#f0ede4] space-y-2.5">
                    {session.dialogue_logs.map((d, idx) => (
                      <div
                        key={idx}
                        className="p-3.5 rounded-2xl bg-[#fafaf8] border border-[#e8eeea] space-y-1"
                      >
                        <p className="text-xs font-extrabold text-[#10292e]">
                          Q: {d.question}
                        </p>
                        {d.spoken_answer && (
                          <p className="text-xs text-[#607274]">ALMA: {d.spoken_answer}</p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Recent Quizzes & Assessments Activity */}
      {(quizzes.length > 0 || assessments.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {quizzes.length > 0 && (
            <div className="bg-white rounded-3xl p-6 border border-[#ece8de] shadow-2xs space-y-3">
              <div className="flex items-center gap-2">
                <HelpCircle size={18} className="text-[#ffa11f]" />
                <h2 className="text-base font-extrabold text-[#10292e]">Quiz Activity</h2>
              </div>
              {quizzes.slice(0, 5).map((q) => (
                <div
                  key={q._id}
                  className="flex items-center justify-between p-3.5 rounded-2xl bg-[#fffcf7] border border-[#f0ede4]"
                >
                  <div>
                    <p className="text-sm font-extrabold text-[#10292e]">{q.title}</p>
                    <p className="text-xs text-[#8a999b]">
                      {formatSessionDate(
                        q.completed_at,
                        childProgress?.privacy_settings?.show_session_times !== false
                      )}
                    </p>
                  </div>
                  <span className="bg-[#fff7ee] text-[#b45309] text-xs font-bold px-3 py-1 rounded-full">
                    {q.score_percent}%
                  </span>
                </div>
              ))}
            </div>
          )}

          {assessments.length > 0 && (
            <div className="bg-white rounded-3xl p-6 border border-[#ece8de] shadow-2xs space-y-3">
              <div className="flex items-center gap-2">
                <FileCheck2 size={18} className="text-[#118a80]" />
                <h2 className="text-base font-extrabold text-[#10292e]">Assessment Activity</h2>
              </div>
              {assessments.slice(0, 5).map((a) => (
                <div
                  key={a._id}
                  className="flex items-center justify-between p-3.5 rounded-2xl bg-[#fffcf7] border border-[#f0ede4]"
                >
                  <div>
                    <p className="text-sm font-extrabold text-[#10292e]">{a.title}</p>
                    <p className="text-xs text-[#8a999b]">
                      {formatSessionDate(
                        a.submitted_at,
                        childProgress?.privacy_settings?.show_session_times !== false
                      )}
                    </p>
                  </div>
                  <span
                    className={`text-xs font-bold px-3 py-1 rounded-full ${
                      a.passed
                        ? "bg-[#e6f5f2] text-[#118a80]"
                        : "bg-[#fff1f2] text-[#e11d48]"
                    }`}
                  >
                    {a.score_percent}% · {a.passed ? "Passed" : "Needs review"}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
