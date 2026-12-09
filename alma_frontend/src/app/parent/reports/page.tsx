"use client";

import type {
  LinkedChildSummary,
  ChildProgress,
  StrugglingConceptSummary,
  ParentAchievement,
  LessonSessionSummary,
  ParentAlertRules,
} from "@/types/Parent.type";
import { deferRequest } from "@/lib/defer-request";
import { apiError } from "@/lib/api-error";

import React, { useEffect, useState } from "react";
import api from "@/services/api";
import { toast } from "sonner";
import { Download, Printer, Check } from "lucide-react";

const DEFAULT_RULES: ParentAlertRules = {
  streak_broken: true,
  new_struggling_concept: true,
  session_abandoned: false,
  new_achievement: true,
  delivery_channel: "email",
};

export default function ParentReportsPage() {
  const [children, setChildren] = useState<LinkedChildSummary[]>([]);
  const [selectedChildId, setSelectedChildId] = useState<string>("");
  const [childProgress, setChildProgress] = useState<ChildProgress | null>(null);
  const [alertRules, setAlertRules] = useState<ParentAlertRules>(DEFAULT_RULES);
  const [savingRule, setSavingRule] = useState(false);

  const loadInitial = async () => {
    try {
      const [cRes, pRes] = await Promise.all([
        api.get("/parents/children").catch(() => null),
        api.get("/parents/profile").catch(() => null),
      ]);

      const kids: LinkedChildSummary[] = Array.isArray(cRes?.data?.data) ? cRes.data.data : [];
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

      if (pRes?.data?.data?.alert_rules) {
        setAlertRules((prev) => ({ ...prev, ...pRes.data.data.alert_rules }));
      }
    } catch {
      setChildren([]);
    }
  };

  const loadChildProgress = async (cid: string) => {
    try {
      const res = await api.get<{ data?: ChildProgress }>(`/parents/child/${cid}/progress`);
      setChildProgress(res.data?.data || null);
    } catch {
      setChildProgress(null);
    }
  };

  useEffect(() => {
    return deferRequest(() => {
      loadInitial();
    });
  }, []);

  useEffect(() => {
    return deferRequest(() => {
      if (selectedChildId) {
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

  const persistAlertRules = async (updated: ParentAlertRules) => {
    setSavingRule(true);
    try {
      await api.put("/parents/profile", { alert_rules: updated });
      toast.success("Alert preferences saved");
    } catch (err: unknown) {
      toast.error(apiError(err, "Could not save alert preferences"));
    } finally {
      setSavingRule(false);
    }
  };

  const toggleRule = (
    key: "streak_broken" | "new_struggling_concept" | "session_abandoned" | "new_achievement"
  ) => {
    const updated = { ...alertRules, [key]: !alertRules[key] };
    setAlertRules(updated);
    void persistAlertRules(updated);
  };

  const setDeliveryChannel = (channel: "email" | "sms") => {
    if (alertRules.delivery_channel === channel) return;
    const updated = { ...alertRules, delivery_channel: channel };
    setAlertRules(updated);
    void persistAlertRules(updated);
  };

  const strugglingList = childProgress?.struggling_concepts || [];
  const achievementsList = childProgress?.achievements || [];
  const sessionsList = childProgress?.sessions || [];
  const coursesList = childProgress?.enrolled_courses || [];
  const assessmentsList = childProgress?.assessment_submissions || [];

  const handleDownloadReport = () => {
    if (!activeChild) {
      toast.error("Link a child first to download a report.");
      return;
    }

    const lines = [
      `ALMA Academy — Weekly Progress Report`,
      `Generated: ${new Date().toLocaleDateString("en-US", { dateStyle: "long" })}`,
      `Student: ${childName} (${activeChild.student_code || "N/A"})`,
      `Grade: ${activeChild.grade_level || "N/A"}`,
      ``,
      `=== Summary Metrics ===`,
      `Current Streak: ${childProgress?.current_streak ?? activeChild.current_streak ?? 0} days`,
      `Longest Streak: ${childProgress?.longest_streak ?? 0} days`,
      `Lessons Completed: ${childProgress?.lessons_completed ?? activeChild.lessons_completed ?? 0}`,
      `XP / Level: ${childProgress?.xp ?? 0} XP (Level ${childProgress?.level ?? 1})`,
      `Checkpoint Accuracy: ${
        childProgress?.checkpoint_accuracy != null ? `${childProgress.checkpoint_accuracy}%` : "N/A"
      }`,
      `Quiz Average: ${
        childProgress?.quiz_average != null ? `${childProgress.quiz_average}%` : "N/A"
      }`,
      `Assessment Average: ${
        childProgress?.assessment_average != null ? `${childProgress.assessment_average}%` : "N/A"
      }`,
      ``,
      `=== Enrolled Courses (${coursesList.length}) ===`,
      ...(coursesList.length > 0
        ? coursesList.map(
            (c) =>
              `- ${c.title}: ${c.progress_percent}% (${c.completed_lessons}/${c.total_lessons} lessons)`
          )
        : ["- None enrolled yet"]),
      ``,
      `=== Concepts Needing Attention (${strugglingList.length}) ===`,
      ...(strugglingList.length > 0
        ? strugglingList.map(
            (sc) =>
              `- ${sc.concept_label || sc.concept_id} (Wrong: ${sc.times_wrong ?? 0}/${
                sc.times_tested ?? 0
              })${sc.last_diagnosed_misconception ? ` — ${sc.last_diagnosed_misconception}` : ""}`
          )
        : ["- None! All concepts on track."]),
      ``,
      `=== Recent Achievements (${achievementsList.length}) ===`,
      ...(achievementsList.length > 0
        ? achievementsList.map((a) => `- ${a.title} (${a.category})`)
        : ["- No badges unlocked yet"]),
    ];

    const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    const slug = childName.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    link.download = `alma-progress-report-${slug}.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.success("Progress report downloaded!");
  };

  const handlePrintReport = () => {
    window.print();
  };

  // Build dynamic alerts based on child's actual database telemetry
  const dynamicAlerts: Array<{ text: string; date: string; type: string }> = [];

  if (alertRules.new_struggling_concept) {
    strugglingList.forEach((sc: StrugglingConceptSummary) => {
      dynamicAlerts.push({
        text: `${activeChild?.first_name || "Child"} is working through "${sc.concept_label || sc.concept_id}"`,
        date: "Active",
        type: "Needs attention",
      });
    });
  }

  if (alertRules.new_achievement) {
    achievementsList.slice(0, 3).forEach((ach: ParentAchievement) => {
      dynamicAlerts.push({
        text: `${activeChild?.first_name || "Child"} earned "${ach.title || "Milestone"}"`,
        date: ach.awarded_at
          ? new Date(ach.awarded_at).toLocaleDateString("en-US", {
              month: "short",
              day: "numeric",
            })
          : "Recent",
        type: "Achievement",
      });
    });
  }

  if (alertRules.session_abandoned) {
    sessionsList
      .filter((s: LessonSessionSummary) => s.status === "abandoned")
      .slice(0, 3)
      .forEach((s: LessonSessionSummary) => {
        dynamicAlerts.push({
          text: `${activeChild?.first_name || "Child"} left "${s.lesson_title || "Lesson"}" in progress`,
          date: s.updated_at
            ? new Date(s.updated_at).toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
              })
            : "Recent",
          type: "Session paused",
        });
      });
  }

  assessmentsList.slice(0, 2).forEach((a) => {
    dynamicAlerts.push({
      text: `${activeChild?.first_name || "Child"} scored ${a.score_percent}% on "${a.title}"`,
      date: a.submitted_at
        ? new Date(a.submitted_at).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
          })
        : "Recent",
      type: a.passed ? "Assessment passed" : "Assessment review",
    });
  });

  return (
    <div className="p-6 md:p-10 max-w-7xl mx-auto space-y-8 select-none">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight text-[#10292e]">
            Reports and alerts
          </h1>
          <p className="text-sm md:text-base text-[#607274] mt-1 font-medium">
            Weekly summary and diagnostic alerts for {childName}.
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

      {/* Middle Grid: Weekly Report & Alert Rules */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Weekly Report Card */}
        <div className="lg:col-span-7 bg-white rounded-3xl p-6 md:p-8 border border-[#ece8de] shadow-2xs space-y-6">
          <h2 className="text-xl font-extrabold text-[#10292e]">Weekly report</h2>

          <p className="text-xs font-bold text-[#7f9092]">
            Current Academic Period · {childName}
          </p>

          {/* Stats Row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
            <div className="p-3.5 rounded-2xl bg-[#fffcf7] border border-[#f0ede4]">
              <span className="text-[11px] font-bold text-[#8a999b] block">Streak</span>
              <span className="text-xl font-black text-[#10292e] mt-1 block">
                {childProgress?.current_streak ?? activeChild?.current_streak ?? 0} days
              </span>
            </div>
            <div className="p-3.5 rounded-2xl bg-[#fffcf7] border border-[#f0ede4]">
              <span className="text-[11px] font-bold text-[#8a999b] block">Lessons</span>
              <span className="text-xl font-black text-[#10292e] mt-1 block">
                {childProgress?.lessons_completed ?? activeChild?.lessons_completed ?? 0}
              </span>
            </div>
            <div className="p-3.5 rounded-2xl bg-[#fffcf7] border border-[#f0ede4]">
              <span className="text-[11px] font-bold text-[#8a999b] block">Accuracy</span>
              <span className="text-xl font-black text-[#10292e] mt-1 block">
                {childProgress?.checkpoint_accuracy != null
                  ? `${childProgress.checkpoint_accuracy}%`
                  : "—"}
              </span>
            </div>
            <div className="p-3.5 rounded-2xl bg-[#fffcf7] border border-[#f0ede4]">
              <span className="text-[11px] font-bold text-[#8a999b] block">Status</span>
              <span
                className={`text-sm font-black mt-1 block ${
                  strugglingList.length <= 1 ? "text-[#118a80]" : "text-[#e11d48]"
                }`}
              >
                {strugglingList.length <= 1 ? "On Track" : "Needs Review"}
              </span>
            </div>
          </div>

          {/* Action buttons */}
          <div className="flex items-center gap-3 pt-2 flex-wrap">
            <button
              onClick={handleDownloadReport}
              disabled={!activeChild}
              className="px-4 py-2 rounded-full bg-[#ffa11f] hover:bg-[#ff9505] text-[#10292e] text-xs font-extrabold flex items-center gap-2 cursor-pointer transition-colors disabled:opacity-50"
            >
              <Download size={14} />
              <span>Download Report</span>
            </button>
            <button
              onClick={handlePrintReport}
              className="px-4 py-2 rounded-full border border-[#10292e] text-[#10292e] text-xs font-bold hover:bg-[#10292e] hover:text-white transition-colors cursor-pointer flex items-center gap-2"
            >
              <Printer size={14} />
              <span>Print / Save as PDF</span>
            </button>
          </div>
        </div>

        {/* Alert Rules Card */}
        <div className="lg:col-span-5 bg-white rounded-3xl p-6 md:p-8 border border-[#ece8de] shadow-2xs space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-extrabold text-[#10292e]">Alert preferences</h2>
            {savingRule && (
              <span className="text-[11px] font-bold text-[#118a80]">Saving...</span>
            )}
          </div>

          <div className="space-y-4 pt-1">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-extrabold text-sm text-[#10292e]">Streak protection alert</p>
                <p className="text-xs text-[#7f9092]">Notify if daily streak is broken</p>
              </div>
              <button
                type="button"
                onClick={() => toggleRule("streak_broken")}
                className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer shrink-0 ${
                  alertRules.streak_broken ? "bg-[#118a80]" : "bg-[#d5dcd8]"
                }`}
              >
                <div
                  className={`w-5 h-5 rounded-full bg-white transition-transform ${
                    alertRules.streak_broken ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-extrabold text-sm text-[#10292e]">Concept struggle alert</p>
                <p className="text-xs text-[#7f9092]">When a checkpoint is missed multiple times</p>
              </div>
              <button
                type="button"
                onClick={() => toggleRule("new_struggling_concept")}
                className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer shrink-0 ${
                  alertRules.new_struggling_concept ? "bg-[#118a80]" : "bg-[#d5dcd8]"
                }`}
              >
                <div
                  className={`w-5 h-5 rounded-full bg-white transition-transform ${
                    alertRules.new_struggling_concept ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-extrabold text-sm text-[#10292e]">Paused lesson alert</p>
                <p className="text-xs text-[#7f9092]">When a lesson session is left unfinished</p>
              </div>
              <button
                type="button"
                onClick={() => toggleRule("session_abandoned")}
                className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer shrink-0 ${
                  alertRules.session_abandoned ? "bg-[#118a80]" : "bg-[#d5dcd8]"
                }`}
              >
                <div
                  className={`w-5 h-5 rounded-full bg-white transition-transform ${
                    alertRules.session_abandoned ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-extrabold text-sm text-[#10292e]">Achievement celebration</p>
                <p className="text-xs text-[#7f9092]">When your child earns a new badge</p>
              </div>
              <button
                type="button"
                onClick={() => toggleRule("new_achievement")}
                className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer shrink-0 ${
                  alertRules.new_achievement ? "bg-[#118a80]" : "bg-[#d5dcd8]"
                }`}
              >
                <div
                  className={`w-5 h-5 rounded-full bg-white transition-transform ${
                    alertRules.new_achievement ? "translate-x-5" : "translate-x-0"
                  }`}
                />
              </button>
            </div>

            <div className="pt-2 border-t border-[#f0ede4] flex items-center justify-between">
              <span className="text-xs font-bold text-[#7f9092]">Delivery channel</span>
              <div className="flex items-center gap-1.5 bg-[#fafaf8] p-1 rounded-full border border-[#e8eeea]">
                {(["email", "sms"] as const).map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => setDeliveryChannel(ch)}
                    className={`px-3 py-1 rounded-full text-[11px] font-bold uppercase cursor-pointer transition-colors ${
                      alertRules.delivery_channel === ch
                        ? "bg-[#118a80] text-white"
                        : "text-[#607274] hover:text-[#10292e]"
                    }`}
                  >
                    {ch}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Section: Recent Alerts */}
      <div className="bg-white rounded-3xl p-6 md:p-8 border border-[#ece8de] shadow-2xs space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h2 className="text-xl font-extrabold text-[#10292e]">Recent alerts</h2>
          <span className="text-xs text-[#7f9092]">
            Live notifications based on student learning activity
          </span>
        </div>

        <div className="space-y-3 pt-2">
          {dynamicAlerts.length === 0 ? (
            <div className="p-6 rounded-2xl bg-[#f0fbf8] border border-[#d2f1e8] text-center">
              <Check className="w-6 h-6 text-[#118a80] mx-auto mb-1.5" />
              <p className="font-extrabold text-sm text-[#118a80]">No active alerts</p>
              <p className="text-xs text-[#607274] mt-0.5">
                All learning objectives are on track. Diagnostic notifications will appear here as
                activity occurs.
              </p>
            </div>
          ) : (
            dynamicAlerts.map((alert, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between p-4 rounded-2xl bg-[#fffcf7] border border-[#f0ede4] flex-wrap gap-2"
              >
                <span className="font-extrabold text-sm text-[#10292e]">{alert.text}</span>
                <span className="text-xs font-semibold text-[#8a999b]">
                  {alert.date} · {alert.type}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
