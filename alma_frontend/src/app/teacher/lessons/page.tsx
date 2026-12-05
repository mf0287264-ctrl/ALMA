"use client";

import React, { useCallback, useEffect, useMemo, useState, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Loader2, RefreshCw, Volume2, Edit3, Check, X } from "lucide-react";
import { toast } from "sonner";
import TeacherSidebar from "@/components/TeacherSidebar";
import MangoIcon from "@/components/MangoIcon";
import LessonBlocks from "@/components/lessons/LessonBlocks";
import api, { toProxyAudioUrl } from "@/services/api";
import type { LessonDocument, LessonSection, LessonVersion, SpeechSegment } from "@/types/Lesson.type";

interface JobItem {
  job_id: string;
  topic?: string;
  programming_language?: string;
  grade_level?: string;
  status: "pending" | "processing" | "completed" | "failed";
  current_step?: string;
  progress_percent?: number;
  step_message?: string;
  error?: string | null;
  lesson_id?: string | null;
}

function getVersionState(lesson: LessonDocument): string {
  const versions = lesson.versions || [];
  const current = versions.find((v) => v.version_no === lesson.current_version_no) || versions[versions.length - 1];
  return lesson.current_state || current?.state || (lesson.approved_version_no != null ? "APPROVED" : "AWAITING_REVIEW");
}

function flattenLessonSegments(lesson: LessonDocument | null, version: LessonVersion | undefined): SpeechSegment[] {
  if (!lesson) return [];
  if (Array.isArray(version?.segments) && version.segments.length) return version.segments;
  const topics = lesson.segmentation?.topics || [];
  if (topics.length) {
    return topics.flatMap((t) => t.segments || []).sort((a, b) => a.order_in_lesson - b.order_in_lesson);
  }
  return (version?.sections || []).map((sec, idx) => {
    const wb = sec.whiteboard as { narration?: string; duration_seconds?: number; audio_url?: string } | null;
    return {
      order_in_lesson: sec.order || idx + 1,
      title: sec.title,
      narration_text: wb?.narration || sec.purpose || "",
      est_seconds: Math.round(wb?.duration_seconds || 45),
      attached_code: sec.blocks?.find((b) => b.type === "code")?.code || null,
      audio_url: wb?.audio_url || null,
    };
  });
}

function LessonsContent() {
  const searchParams = useSearchParams();
  const initialTopic = searchParams.get("topic") || "";
  const initialLessonId = searchParams.get("lessonId") || "";

  const [lessons, setLessons] = useState<LessonDocument[]>([]);
  const [jobs, setJobs] = useState<JobItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [selectedLessonId, setSelectedLessonId] = useState<string>("");
  const [fullLesson, setFullLesson] = useState<LessonDocument | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [activeTab, setActiveTab] = useState<"Overview" | "Content" | "Narration" | "Version history">("Content");
  const [activeSectionIdx, setActiveSectionIdx] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterState, setFilterState] = useState<"All" | "Awaiting" | "Approved">("All");

  // Edit mode
  const [isEditing, setIsEditing] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editSectionTitle, setEditSectionTitle] = useState("");
  const [editSectionPurpose, setEditSectionPurpose] = useState("");
  const [editFirstParagraph, setEditFirstParagraph] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  // Feedback & Decisions
  const [feedbackInput, setFeedbackInput] = useState("");
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [modalFeedback, setModalFeedback] = useState("");
  const [modalError, setModalError] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [synthesizing, setSynthesizing] = useState(false);
  const [activeRegenJobId, setActiveRegenJobId] = useState<string | null>(null);

  const loadWorkspace = useCallback(async () => {
    try {
      const [lessonsRes, jobsRes] = await Promise.allSettled([
        api.get("/lessons?summary=true"),
        api.get("/jobs"),
      ]);
      const list: LessonDocument[] =
        lessonsRes.status === "fulfilled" && Array.isArray(lessonsRes.value.data?.data)
          ? lessonsRes.value.data.data
          : [];
      const jobList: JobItem[] =
        jobsRes.status === "fulfilled" && Array.isArray(jobsRes.value.data?.data)
          ? jobsRes.value.data.data
          : [];
      setLessons(list);
      setJobs(jobList);

      if (list.length > 0) {
        setSelectedLessonId((prev) => {
          if (prev && list.some((l) => String(l._id) === prev || l.lesson_id === prev)) return prev;
          if (initialLessonId) {
            const byId = list.find((l) => String(l._id) === initialLessonId || l.lesson_id === initialLessonId);
            if (byId) return String(byId._id);
          }
          if (initialTopic) {
            const byTopic = list.find((l) => l.topic?.toLowerCase() === initialTopic.toLowerCase());
            if (byTopic) return String(byTopic._id);
          }
          return String(list[0]._id);
        });
      }
    } catch {
      toast.error("Could not load lessons from the server.");
    } finally {
      setLoading(false);
    }
  }, [initialLessonId, initialTopic]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const loadFullLesson = useCallback(async (id: string) => {
    if (!id) {
      setFullLesson(null);
      return;
    }
    setLoadingDetail(true);
    try {
      const res = await api.get(`/lessons/${encodeURIComponent(id)}`);
      if (res.data?.data) {
        setFullLesson(res.data.data);
        setActiveSectionIdx(0);
        setIsEditing(false);
      }
    } catch {
      toast.error("Could not load full lesson details.");
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    if (selectedLessonId) {
      void loadFullLesson(selectedLessonId);
    }
  }, [selectedLessonId, loadFullLesson]);

  // Poll active regeneration or generation jobs
  useEffect(() => {
    const activeJob =
      jobs.find((j) => j.job_id === activeRegenJobId) ||
      jobs.find((j) => j.status === "pending" || j.status === "processing");
    if (!activeJob || !["pending", "processing"].includes(activeJob.status)) return;

    const timer = setTimeout(async () => {
      try {
        const res = await api.get(`/jobs/${encodeURIComponent(activeJob.job_id)}`);
        const updated: JobItem | undefined = res.data?.data;
        if (!updated) return;
        setJobs((prev) => prev.map((j) => (j.job_id === updated.job_id ? updated : j)));
        if (updated.status === "completed") {
          toast.success(`New version ready for "${updated.topic || "lesson"}"!`);
          if (updated.job_id === activeRegenJobId) setActiveRegenJobId(null);
          await loadWorkspace();
          if (selectedLessonId) await loadFullLesson(selectedLessonId);
        } else if (updated.status === "failed") {
          toast.error(updated.error || "Lesson generation failed.");
          if (updated.job_id === activeRegenJobId) setActiveRegenJobId(null);
        }
      } catch {}
    }, 3000);
    return () => clearTimeout(timer);
  }, [jobs, activeRegenJobId, selectedLessonId, loadWorkspace, loadFullLesson]);

  const handleSyncAll = async () => {
    setSyncing(true);
    try {
      const res = await api.get("/lessons/sync/all");
      const synced: LessonDocument[] = res.data?.data || [];
      setLessons(synced);
      if (synced.length && !selectedLessonId) setSelectedLessonId(String(synced[0]._id));
      if (selectedLessonId) await loadFullLesson(selectedLessonId);
      toast.success(`Synced ${synced.length} lessons from AI backend.`);
    } catch {
      toast.error("Could not sync lessons from the AI service.");
    } finally {
      setSyncing(false);
    }
  };

  const selectedSummary = useMemo(
    () => lessons.find((l) => String(l._id) === selectedLessonId || l.lesson_id === selectedLessonId) || lessons[0] || null,
    [lessons, selectedLessonId],
  );

  const activeLesson = fullLesson || selectedSummary;
  const versions = useMemo(() => activeLesson?.versions || [], [activeLesson]);
  const currentVersionNo = activeLesson?.current_version_no || versions.at(-1)?.version_no || 1;
  const currentVersion = useMemo(
    () => versions.find((v) => v.version_no === currentVersionNo) || versions.at(-1),
    [versions, currentVersionNo],
  );
  const currentState = activeLesson ? getVersionState(activeLesson) : "AWAITING_REVIEW";
  const isApproved = currentState === "APPROVED";

  const sections: LessonSection[] = useMemo(
    () => currentVersion?.sections || activeLesson?.sections || activeLesson?.content?.sections || [],
    [currentVersion, activeLesson],
  );
  const activeSection = sections[activeSectionIdx] || sections[0] || null;
  const narrationSegments = useMemo(
    () => flattenLessonSegments(activeLesson || null, currentVersion),
    [activeLesson, currentVersion],
  );

  const filteredLessons = lessons.filter((l) => {
    const q = searchQuery.toLowerCase();
    const matchSearch =
      !q ||
      (l.topic || "").toLowerCase().includes(q) ||
      (l.course_title || "").toLowerCase().includes(q) ||
      (l.programming_language || "").toLowerCase().includes(q);
    const st = getVersionState(l);
    const matchState =
      filterState === "All" ? true : filterState === "Awaiting" ? st === "AWAITING_REVIEW" : st === "APPROVED";
    return matchSearch && matchState;
  });

  const handleApproveCurrent = async () => {
    if (!activeLesson || actionBusy) return;
    setActionBusy(true);
    try {
      const res = await api.post(`/lessons/${encodeURIComponent(activeLesson._id)}/approve`, {
        acknowledged_warnings: [],
      });
      const updated = res.data?.data;
      if (updated) {
        setFullLesson(updated);
        setLessons((prev) => prev.map((l) => (String(l._id) === String(updated._id) ? updated : l)));
      }
      toast.success(`Version ${currentVersionNo} approved · students can now open it!`);
    } catch {
      toast.error("Could not approve this lesson version.");
    } finally {
      setActionBusy(false);
    }
  };

  const handleOpenRejectModal = () => {
    setModalFeedback(feedbackInput);
    setModalError(false);
    setShowRejectModal(true);
  };

  const handleConfirmReject = async () => {
    if (!modalFeedback.trim()) {
      setModalError(true);
      return;
    }
    if (!activeLesson || actionBusy) return;
    setActionBusy(true);
    try {
      const res = await api.post(`/lessons/${encodeURIComponent(activeLesson._id)}/reject`, {
        rejection_reason: modalFeedback.trim(),
      });
      const updated = res.data?.data;
      if (updated) {
        setFullLesson(updated);
        setLessons((prev) => prev.map((l) => (String(l._id) === String(updated._id) ? updated : l)));
      }
      setShowRejectModal(false);
      setFeedbackInput("");
      setModalFeedback("");
      toast.warning(`Version ${currentVersionNo} rejected with feedback.`);
    } catch {
      toast.error("Could not save rejection feedback.");
    } finally {
      setActionBusy(false);
    }
  };

  const handleRegenerate = async () => {
    if (!activeLesson || actionBusy) return;
    setActionBusy(true);
    try {
      const feedback =
        feedbackInput.trim() ||
        currentVersion?.teacher_feedback ||
        "Improve clarity, examples, and step-by-step explanations.";
      const res = await api.post(`/lessons/${encodeURIComponent(activeLesson._id)}/regenerate`, {
        teacher_feedback: feedback,
        provider: "gemini",
        model: "gemini-3.5-flash-lite",
      });
      const job: JobItem = res.data?.data || res.data;
      if (job?.job_id) {
        setJobs((prev) => [job, ...prev.filter((j) => j.job_id !== job.job_id)]);
        setActiveRegenJobId(job.job_id);
      }
      toast.info(`Regeneration started (job ${job?.job_id || ""}). A new version will appear when ready.`);
    } catch {
      toast.error("Could not start regeneration. Please try again.");
    } finally {
      setActionBusy(false);
    }
  };

  const startEditingSection = () => {
    if (!activeLesson || !activeSection) return;
    setEditTitle(currentVersion?.title || activeLesson.title || activeLesson.topic || "");
    setEditSectionTitle(activeSection.title || "");
    setEditSectionPurpose(activeSection.purpose || "");
    const firstPara = activeSection.blocks?.find((b) => b.type === "paragraph")?.text || "";
    setEditFirstParagraph(firstPara);
    setIsEditing(true);
  };

  const handleSaveEdit = async () => {
    if (!activeLesson || !activeSection || savingEdit) return;
    setSavingEdit(true);
    try {
      const updatedSections = sections.map((sec, idx) => {
        if (idx !== activeSectionIdx) return sec;
        const blocks = [...(sec.blocks || [])];
        const pIdx = blocks.findIndex((b) => b.type === "paragraph");
        if (editFirstParagraph.trim()) {
          if (pIdx >= 0) blocks[pIdx] = { ...blocks[pIdx], text: editFirstParagraph.trim() };
          else blocks.unshift({ type: "paragraph", text: editFirstParagraph.trim() });
        }
        return {
          ...sec,
          title: editSectionTitle.trim() || sec.title,
          purpose: editSectionPurpose.trim() || sec.purpose || "",
          blocks,
        };
      });

      const res = await api.put(`/lessons/${encodeURIComponent(activeLesson._id)}/edit`, {
        title: editTitle.trim() || activeLesson.topic,
        sections: updatedSections,
        introduction: currentVersion?.introduction || [],
        conclusion: currentVersion?.conclusion || [],
      });
      const updated = res.data?.data;
      if (updated) {
        setFullLesson(updated);
        setLessons((prev) => prev.map((l) => (String(l._id) === String(updated._id) ? updated : l)));
      }
      setIsEditing(false);
      toast.success("Saved teacher edits as a new immutable version!");
    } catch {
      toast.error("Could not save edits.");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleSynthesizeAudio = async () => {
    if (!activeLesson || synthesizing) return;
    setSynthesizing(true);
    try {
      await api.post(
        `/lessons/${encodeURIComponent(activeLesson._id)}/synthesize-audio?provider=elevenlabs&speaking_rate=1.0`,
      );
      await loadFullLesson(String(activeLesson._id));
      toast.success("Lesson audio synthesized and cached!");
    } catch {
      toast.error("Audio synthesis failed. Check AI backend TTS provider configuration.");
    } finally {
      setSynthesizing(false);
    }
  };

  const handleRetryJob = async (job: JobItem) => {
    try {
      const res = await api.post("/lesson-generations", {
        topic: job.topic || "Programming Lesson",
        programming_language: job.programming_language || "Python",
        grade_level: job.grade_level || "Grade 8",
      });
      const newJob: JobItem = res.data?.data || res.data;
      if (newJob?.job_id) {
        setJobs((prev) => [newJob, ...prev]);
        toast.success(`Started retry job ${newJob.job_id}`);
      }
    } catch {
      toast.error("Retry failed.");
    }
  };

  const processingJob = jobs.find((j) => j.status === "pending" || j.status === "processing");
  const failedJob = jobs.find((j) => j.status === "failed");
  const unapprovedLesson = lessons.find((l) => l.approved_version_no == null);

  if (loading) {
    return (
      <div className="w-full min-h-screen bg-[#fff8ec] flex items-center justify-center">
        <MangoIcon size={64} animated />
      </div>
    );
  }

  return (
    <div className="w-full min-h-screen bg-[#fff8ec] flex">
      <TeacherSidebar />

      <main className="flex-1 min-w-0 p-6 sm:p-10 lg:p-12 pt-20 lg:pt-10 overflow-y-auto">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 mb-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-black text-[#10292e] tracking-tight">
              Lessons &amp; version review
            </h1>
            <p className="text-xs sm:text-sm text-[#5a6e70] font-medium mt-1">
              {activeTab === "Overview" && "Live generation jobs, failures, and awaiting approvals"}
              {activeTab === "Content" && "Review, edit, approve, or reject AI-generated lesson versions"}
              {activeTab === "Narration" &&
                (activeLesson
                  ? `${activeLesson.topic} · v${currentVersionNo} · ${currentState}`
                  : "Narration scripts and synthesized audio")}
              {activeTab === "Version history" &&
                (activeLesson
                  ? `${activeLesson.topic} · compare immutable versions`
                  : "Version history")}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleSyncAll}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 bg-white hover:bg-[#fafaf8] border border-[#e8eeea] text-[#10292e] font-bold text-xs px-4 py-2.5 rounded-full transition-all cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
              {syncing ? "Syncing…" : "Sync AI Cache"}
            </button>
            <Link
              href="/teacher/dashboard"
              className="bg-white hover:bg-[#fafaf8] border-2 border-[#10292e] text-[#10292e] font-bold text-xs px-5 py-2.5 rounded-full transition-all"
            >
              Dashboard
            </Link>
            <Link
              href="/teacher/ai-generation"
              className="bg-[#ffa11f] hover:brightness-95 active:scale-95 text-[#10292e] font-extrabold text-xs px-5 py-2.5 rounded-full transition-all shadow-xs"
            >
              Generate lesson
            </Link>
          </div>
        </div>

        {activeLesson && isApproved && (
          <div className="w-full bg-[#dcfce7] border border-[#86efac] rounded-2xl px-5 py-3 mb-5 flex items-center justify-between text-xs sm:text-sm font-black text-[#15803d] shadow-xs">
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-[#16a34a] text-white flex items-center justify-center text-xs">
                ✓
              </span>
              <span>
                Version {activeLesson.approved_version_no ?? currentVersionNo} approved · students can open it
              </span>
            </div>
            <span className="text-[11px] font-mono font-bold text-[#166534]">
              approved_version_no: {activeLesson.approved_version_no ?? currentVersionNo}
            </span>
          </div>
        )}

        <div className="flex items-center gap-2 mb-6 border-b border-[#e8eeea] pb-2 flex-wrap">
          {(["Overview", "Content", "Narration", "Version history"] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-4 py-2 rounded-2xl text-xs font-black transition-all cursor-pointer ${
                activeTab === tab
                  ? "bg-[#10292e] text-white shadow-xs"
                  : "bg-white text-[#5a6e70] hover:text-[#10292e] border border-[#e8eeea]"
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {activeTab === "Overview" && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white rounded-3xl p-7 border border-[#e8eeea] shadow-xs flex flex-col items-center justify-center text-center min-h-[260px]">
              <MangoIcon size={56} />
              <h3 className="text-lg font-black text-[#10292e] mt-3">
                {lessons.length === 0 ? "No lessons yet" : `${lessons.length} lessons in workspace`}
              </h3>
              <p className="text-xs text-[#5a6e70] mt-1 mb-5 max-w-xs font-medium">
                Generate a new AI lesson or sync lessons from the AI microservice.
              </p>
              <Link
                href="/teacher/ai-generation"
                className="bg-[#ffa11f] hover:brightness-95 text-[#10292e] font-extrabold text-xs px-6 py-2.5 rounded-full transition-all shadow-xs"
              >
                Generate lesson
              </Link>
            </div>

            <div className="bg-white rounded-3xl p-7 border border-[#e8eeea] shadow-xs flex flex-col justify-between min-h-[260px]">
              <div>
                <div className="flex items-center justify-between mb-4">
                  <span className="text-xs font-black text-[#10292e] uppercase tracking-wider">
                    Active generation job
                  </span>
                  <span className="bg-[#fff1d6] text-[#b87e00] text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full">
                    {processingJob ? processingJob.status : "idle"}
                  </span>
                </div>
                {processingJob ? (
                  <>
                    <h3 className="text-base font-black text-[#10292e] mb-3">{processingJob.topic}</h3>
                    <div className="w-full h-2.5 bg-[#f0f4f2] rounded-full overflow-hidden mb-2">
                      <div
                        className="h-full bg-[#ffa11f] rounded-full transition-all duration-500"
                        style={{ width: `${Math.round((processingJob.progress_percent || 0.1) * 100)}%` }}
                      />
                    </div>
                    <p className="text-xs font-mono text-[#5a6e70]">
                      {processingJob.current_step} · {processingJob.step_message}
                    </p>
                  </>
                ) : (
                  <p className="text-xs text-[#5a6e70]">No active background generation jobs right now.</p>
                )}
              </div>
              <Link
                href="/teacher/ai-generation"
                className="inline-block self-start bg-white hover:bg-[#fafaf8] border-2 border-[#10292e] text-[#10292e] font-bold text-xs px-5 py-2 rounded-full mt-4"
              >
                Open generator
              </Link>
            </div>

            <div className="bg-white rounded-3xl p-7 border border-[#e8eeea] shadow-xs flex flex-col justify-between min-h-[260px]">
              <div>
                <span className="text-xs font-black text-[#10292e] uppercase tracking-wider block mb-4">
                  Latest failed job
                </span>
                {failedJob ? (
                  <div className="p-4 rounded-2xl bg-[#fee2e2]/60 border border-[#fca5a5] mb-4">
                    <span className="block text-xs font-black text-[#dc2626]">{failedJob.topic}</span>
                    <span className="font-mono text-[11px] text-[#b91c1c] block mt-0.5">
                      {failedJob.error || failedJob.step_message || "Generation failed"}
                    </span>
                  </div>
                ) : (
                  <p className="text-xs text-[#5a6e70]">No failed jobs recorded.</p>
                )}
              </div>
              {failedJob && (
                <button
                  type="button"
                  onClick={() => handleRetryJob(failedJob)}
                  className="self-start bg-[#ffa11f] hover:brightness-95 text-[#10292e] font-extrabold text-xs px-5 py-2 rounded-full cursor-pointer"
                >
                  Retry
                </button>
              )}
            </div>

            <div className="bg-white rounded-3xl p-7 border border-[#e8eeea] shadow-xs flex flex-col justify-between min-h-[260px]">
              <div>
                <span className="text-xs font-black text-[#10292e] uppercase tracking-wider block mb-4">
                  Awaiting approval
                </span>
                {unapprovedLesson ? (
                  <div className="p-4 rounded-2xl bg-[#fffbeb] border border-[#fde68a] mb-4">
                    <span className="block text-xs font-black text-[#b45309]">{unapprovedLesson.topic}</span>
                    <span className="font-mono text-[11px] text-[#92400e] block mt-0.5">
                      approved_version_no: null
                    </span>
                  </div>
                ) : (
                  <p className="text-xs text-[#5a6e70]">All lessons have an approved version.</p>
                )}
              </div>
              {unapprovedLesson && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedLessonId(String(unapprovedLesson._id));
                    setActiveTab("Content");
                  }}
                  className="self-start bg-[#ffa11f] hover:brightness-95 text-[#10292e] font-extrabold text-xs px-6 py-2.5 rounded-full cursor-pointer"
                >
                  Review lesson
                </button>
              )}
            </div>
          </div>
        )}

        {activeTab !== "Overview" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left Column */}
            <div className="lg:col-span-3 space-y-5">
              <div className="bg-white rounded-3xl p-5 border border-[#e8eeea] shadow-xs">
                <span className="text-xs font-black text-[#10292e] block mb-2 uppercase tracking-wider">
                  Lessons ({filteredLessons.length})
                </span>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search lessons..."
                  className="w-full rounded-xl border border-[#d2dcd7] px-3 py-1.5 text-xs text-[#10292e] mb-3 focus:outline-none focus:ring-2 focus:ring-[#ffa11f]"
                />
                <div className="flex gap-1.5 mb-3">
                  {(["All", "Awaiting", "Approved"] as const).map((s) => (
                    <button
                      key={s}
                      onClick={() => setFilterState(s)}
                      className={`flex-1 py-1 text-[11px] font-bold rounded-lg transition-all cursor-pointer ${
                        filterState === s
                          ? "bg-[#fff1d6] text-[#b87e00]"
                          : "bg-[#f5f7f6] text-[#5a6e70] hover:bg-[#e8eeea]"
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
                <div className="space-y-2 max-h-[380px] overflow-y-auto">
                  {filteredLessons.length === 0 ? (
                    <p className="text-xs text-[#8a999b] py-4 text-center">No lessons found.</p>
                  ) : (
                    filteredLessons.map((l) => {
                      const idStr = String(l._id);
                      const isSelected = activeLesson && String(activeLesson._id) === idStr;
                      const st = getVersionState(l);
                      return (
                        <div
                          key={idStr}
                          onClick={() => setSelectedLessonId(idStr)}
                          className={`p-3 rounded-2xl border text-left cursor-pointer transition-all ${
                            isSelected
                              ? "border-2 border-[#ffa11f] bg-[#fffaf0] shadow-xs"
                              : "border-[#e8eeea] hover:border-[#ffa11f]/50 bg-white"
                          }`}
                        >
                          <h4 className="text-xs font-black text-[#10292e] leading-snug">{l.topic}</h4>
                          <p className="text-[10px] text-[#5a6e70] mt-0.5">
                            {l.programming_language || "Python"} · {l.grade_level || "Grade 8"}
                          </p>
                          <div className="flex items-center gap-1.5 mt-2">
                            <span className="font-mono text-[10px] text-[#5a6e70]">
                              v{l.current_version_no || 1}
                            </span>
                            <span
                              className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full ${
                                st === "AWAITING_REVIEW"
                                  ? "bg-[#fff1d6] text-[#b87e00]"
                                  : st === "APPROVED"
                                    ? "bg-[#e6f7ec] text-[#1e7e34]"
                                    : "bg-[#fde8ec] text-[#d63384]"
                              }`}
                            >
                              {st}
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {activeTab === "Content" && sections.length > 0 && (
                <div className="bg-white rounded-3xl p-5 border border-[#e8eeea] shadow-xs">
                  <span className="text-xs font-black text-[#10292e] block mb-3 uppercase tracking-wider">
                    Sections
                  </span>
                  <div className="space-y-2 text-xs font-bold">
                    {sections.map((sec, idx) => (
                      <button
                        key={`${sec.order}-${idx}`}
                        onClick={() => {
                          setActiveSectionIdx(idx);
                          setIsEditing(false);
                        }}
                        className={`w-full p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 ${
                          activeSectionIdx === idx
                            ? "border-2 border-[#ffa11f] bg-[#fffaf0] text-[#10292e]"
                            : "border-[#e8eeea] text-[#5a6e70] hover:bg-[#fafaf8]"
                        }`}
                      >
                        <span className="truncate">
                          {sec.order || idx + 1}. {sec.title}
                        </span>
                        <span className="text-[10px] text-[#83908f] font-normal shrink-0">
                          {sec.blocks?.length || 0} blocks
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Middle Column */}
            <div className="lg:col-span-6 space-y-6">
              {!activeLesson ? (
                <div className="bg-white rounded-3xl p-10 border border-[#e8eeea] text-center">
                  <p className="text-sm font-bold text-[#607274]">
                    Select a lesson or generate one to review its content and versions.
                  </p>
                </div>
              ) : loadingDetail ? (
                <div className="bg-white rounded-3xl p-12 border border-[#e8eeea] flex items-center justify-center">
                  <Loader2 className="h-7 w-7 animate-spin text-[#118a80]" />
                </div>
              ) : (
                <>
                  <div className="bg-white rounded-3xl p-5 border border-[#e8eeea] shadow-xs">
                    <div className="flex items-center justify-between gap-3 mb-2">
                      <h3 className="text-lg font-black text-[#10292e]">{activeLesson.topic}</h3>
                      <span
                        className={`text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full ${
                          isApproved
                            ? "bg-[#e6f7ec] text-[#1e7e34]"
                            : currentState === "REJECTED"
                              ? "bg-[#fde8ec] text-[#d63384]"
                              : "bg-[#fff1d6] text-[#b87e00]"
                        }`}
                      >
                        v{currentVersionNo} · {currentState}
                      </span>
                    </div>
                    <p className="text-xs font-mono text-[#5a6e70] break-all">
                      {activeLesson.programming_language || "Python"} · {activeLesson.grade_level || "Grade 8"} ·{" "}
                      {activeLesson.target_duration_minutes || 15}m · approved_version_no:{" "}
                      {activeLesson.approved_version_no ?? "null"}
                    </p>
                  </div>

                  {activeTab === "Content" && activeSection && (
                    <>
                      <div className="bg-white rounded-3xl p-6 sm:p-7 border border-[#e8eeea] shadow-xs space-y-5">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <h3 className="text-xl font-black text-[#10292e]">
                              Section {activeSection.order || activeSectionIdx + 1} · {activeSection.title}
                            </h3>
                            {activeSection.purpose && (
                              <p className="text-xs text-[#5a6e70] mt-1">{activeSection.purpose}</p>
                            )}
                          </div>
                          {!isEditing && (
                            <button
                              type="button"
                              onClick={startEditingSection}
                              className="inline-flex items-center gap-1.5 rounded-full border border-[#e8eeea] bg-[#fafaf8] px-3.5 py-1.5 text-xs font-bold text-[#10292e] hover:border-[#ffa11f] cursor-pointer"
                            >
                              <Edit3 className="h-3.5 w-3.5 text-[#118a80]" />
                              Edit as new version
                            </button>
                          )}
                        </div>

                        {isEditing ? (
                          <div className="space-y-4 rounded-2xl border border-[#fae2b8] bg-[#fffaf0] p-4">
                            <label className="block space-y-1">
                              <span className="text-xs font-bold text-[#607274]">Lesson Title</span>
                              <input
                                value={editTitle}
                                onChange={(e) => setEditTitle(e.target.value)}
                                className="w-full rounded-xl border border-[#e8eeea] bg-white px-3 py-2 text-xs text-[#10292e]"
                              />
                            </label>
                            <label className="block space-y-1">
                              <span className="text-xs font-bold text-[#607274]">Section Title</span>
                              <input
                                value={editSectionTitle}
                                onChange={(e) => setEditSectionTitle(e.target.value)}
                                className="w-full rounded-xl border border-[#e8eeea] bg-white px-3 py-2 text-xs text-[#10292e]"
                              />
                            </label>
                            <label className="block space-y-1">
                              <span className="text-xs font-bold text-[#607274]">Section Purpose</span>
                              <input
                                value={editSectionPurpose}
                                onChange={(e) => setEditSectionPurpose(e.target.value)}
                                className="w-full rounded-xl border border-[#e8eeea] bg-white px-3 py-2 text-xs text-[#10292e]"
                              />
                            </label>
                            <label className="block space-y-1">
                              <span className="text-xs font-bold text-[#607274]">Main Explanation Paragraph</span>
                              <textarea
                                rows={4}
                                value={editFirstParagraph}
                                onChange={(e) => setEditFirstParagraph(e.target.value)}
                                className="w-full rounded-xl border border-[#e8eeea] bg-white px-3 py-2 text-xs text-[#10292e]"
                              />
                            </label>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={handleSaveEdit}
                                disabled={savingEdit}
                                className="inline-flex items-center gap-1.5 rounded-full bg-[#118a80] px-4 py-2 text-xs font-bold text-white cursor-pointer disabled:opacity-50"
                              >
                                <Check className="h-3.5 w-3.5" />
                                {savingEdit ? "Saving…" : "Save as New Version"}
                              </button>
                              <button
                                type="button"
                                onClick={() => setIsEditing(false)}
                                className="inline-flex items-center gap-1.5 rounded-full border border-[#e8eeea] bg-white px-4 py-2 text-xs font-bold text-[#607274] cursor-pointer"
                              >
                                <X className="h-3.5 w-3.5" />
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <LessonBlocks blocks={activeSection.blocks || []} />
                        )}
                      </div>

                      {activeSection.diagnostic_check && (
                        <div className="bg-white rounded-3xl p-6 sm:p-7 border border-[#e8eeea] shadow-xs space-y-4">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="text-lg font-black text-[#10292e]">
                              Diagnostic check · Section {activeSection.order || activeSectionIdx + 1}
                            </h3>
                            {activeSection.diagnostic_check.concept_tag && (
                              <span className="bg-[#f0f4f2] text-[#118a80] text-[11px] font-mono px-3 py-1 rounded-full">
                                {activeSection.diagnostic_check.concept_tag}
                              </span>
                            )}
                          </div>
                          <p className="text-sm font-bold text-[#10292e]">
                            {activeSection.diagnostic_check.question_text}
                          </p>
                          {activeSection.diagnostic_check.code_snippet && (
                            <pre className="p-3 bg-[#10292e] text-[#7ccbf0] rounded-xl font-mono text-xs overflow-x-auto">
                              {activeSection.diagnostic_check.code_snippet}
                            </pre>
                          )}
                          <div className="flex flex-wrap items-center gap-2">
                            {activeSection.diagnostic_check.options.map((opt) => {
                              const correct = opt === activeSection.diagnostic_check?.correct_answer;
                              return (
                                <span
                                  key={opt}
                                  className={`text-xs font-mono px-3 py-1 rounded-lg border ${
                                    correct
                                      ? "bg-[#dcfce7] text-[#166534] border-[#bbf7d0] font-black"
                                      : "bg-[#fee2e2] text-[#991b1b] border-[#fecaca]"
                                  }`}
                                >
                                  {opt} {correct ? "✓" : ""}
                                </span>
                              );
                            })}
                          </div>
                          <p className="text-xs text-[#5a6e70] leading-relaxed">
                            {activeSection.diagnostic_check.explanation}
                          </p>
                        </div>
                      )}
                    </>
                  )}

                  {activeTab === "Narration" && (
                    <div className="bg-white rounded-3xl p-6 sm:p-7 border border-[#e8eeea] shadow-xs space-y-5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <h3 className="text-xl font-black text-[#10292e]">Narration segments</h3>
                          <p className="text-xs text-[#5a6e70] mt-1 font-medium">
                            Synthesize and preview ElevenLabs voice narration for each slide segment.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={handleSynthesizeAudio}
                          disabled={synthesizing}
                          className="inline-flex items-center gap-2 rounded-full bg-[#ffa11f] px-4 py-2 text-xs font-extrabold text-[#10292e] cursor-pointer disabled:opacity-50"
                        >
                          {synthesizing ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Volume2 className="h-3.5 w-3.5" />
                          )}
                          {synthesizing ? "Synthesizing…" : "Synthesize Audio"}
                        </button>
                      </div>

                      {narrationSegments.length === 0 ? (
                        <p className="text-xs text-[#8a999b] py-6 text-center">No narration segments found.</p>
                      ) : (
                        <div className="space-y-3">
                          {narrationSegments.map((seg) => {
                            const audioSrc = toProxyAudioUrl(seg.audio_url);
                            return (
                              <div
                                key={seg.order_in_lesson}
                                className="rounded-2xl border border-[#e8eeea] bg-[#fafaf8] p-4 space-y-2"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-black text-[#10292e]">
                                    #{seg.order_in_lesson} · {seg.title}
                                  </span>
                                  <span className="font-mono text-[11px] bg-[#f0f4f2] text-[#5a6e70] px-2.5 py-0.5 rounded-full">
                                    {Math.round(seg.est_seconds)} s
                                  </span>
                                </div>
                                <p className="text-xs text-[#5a6e70] leading-relaxed">{seg.narration_text}</p>
                                {audioSrc && (
                                  <audio controls preload="none" src={audioSrc} className="w-full h-9 mt-2" />
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {activeTab === "Version history" && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                      {versions.map((ver) => (
                        <div
                          key={ver.version_no}
                          className={`bg-white rounded-3xl p-5 shadow-xs space-y-3 ${
                            ver.version_no === currentVersionNo
                              ? "border-2 border-[#ffa11f]"
                              : "border border-[#e8eeea]"
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <h4 className="text-base font-black text-[#10292e]">Version {ver.version_no}</h4>
                            <span
                              className={`text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full ${
                                ver.state === "APPROVED"
                                  ? "bg-[#e6f7ec] text-[#1e7e34]"
                                  : ver.state === "REJECTED"
                                    ? "bg-[#fde8ec] text-[#d63384]"
                                    : "bg-[#fff1d6] text-[#b87e00]"
                              }`}
                            >
                              {ver.state || "AWAITING_REVIEW"}
                            </span>
                          </div>
                          {ver.teacher_feedback && (
                            <div className="p-3 rounded-2xl bg-[#fafaf8] border border-[#e8eeea] text-xs text-[#10292e] italic">
                              &ldquo;{ver.teacher_feedback}&rdquo;
                            </div>
                          )}
                          <div className="space-y-1.5">
                            {(ver.sections || []).map((sec, idx) => (
                              <div
                                key={idx}
                                className="p-2 rounded-xl border border-[#e8eeea] flex items-center justify-between text-xs font-semibold"
                              >
                                <span className="truncate">{sec.title}</span>
                                <span className="text-[10px] text-[#8a999b] shrink-0">
                                  {sec.blocks?.length || 0} blocks
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Right Column: Versions & Decision */}
            <div className="lg:col-span-3 space-y-6">
              {activeLesson && (
                <>
                  <div className="bg-white rounded-3xl p-5 border border-[#e8eeea] shadow-xs">
                    <span className="text-xs font-black text-[#10292e] uppercase tracking-wider block mb-3">
                      Versions
                    </span>
                    <div className="space-y-2.5">
                      {[...versions].reverse().map((ver) => (
                        <div
                          key={ver.version_no}
                          className={`p-3 rounded-2xl border ${
                            ver.version_no === currentVersionNo
                              ? "border-2 border-[#ffa11f] bg-[#fffaf0]"
                              : "border-[#e8eeea] bg-[#fafaf8]"
                          }`}
                        >
                          <span className="text-xs font-black text-[#10292e] block">
                            Version {ver.version_no}
                          </span>
                          <span
                            className={`text-[10px] font-black uppercase mt-1 inline-block ${
                              ver.state === "APPROVED"
                                ? "text-[#16a34a]"
                                : ver.state === "REJECTED"
                                  ? "text-[#d63384]"
                                  : "text-[#b87e00]"
                            }`}
                          >
                            {ver.state || "AWAITING_REVIEW"}
                          </span>
                        </div>
                      ))}
                    </div>
                    <div className="mt-4 pt-3 border-t border-[#f0f4f2] text-[11px] font-mono text-[#83908f]">
                      approved_version_no: {activeLesson.approved_version_no ?? "null"}
                    </div>
                  </div>

                  <div className="bg-white rounded-3xl p-5 border border-[#e8eeea] shadow-xs space-y-4">
                    <span className="text-xs font-black text-[#10292e] uppercase tracking-wider block">
                      {isApproved ? "Decision" : "Your decision"}
                    </span>
                    <textarea
                      value={feedbackInput}
                      onChange={(e) => setFeedbackInput(e.target.value)}
                      placeholder="Tell ALMA what to change or regenerate..."
                      rows={3}
                      className="w-full rounded-2xl border border-[#d2dcd7] p-3 text-xs text-[#10292e] placeholder:text-[#5a6e70]/60 focus:outline-none focus:ring-2 focus:ring-[#ffa11f] resize-none"
                    />
                    <div className="space-y-2">
                      {!isApproved && (
                        <>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={handleApproveCurrent}
                            className="w-full py-3 rounded-full bg-[#ffa11f] hover:brightness-95 text-[#10292e] text-xs font-black transition-all shadow-xs cursor-pointer disabled:opacity-50"
                          >
                            Approve v{currentVersionNo}
                          </button>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={handleOpenRejectModal}
                            className="w-full py-2.5 rounded-full border-2 border-[#f25c78] text-[#f25c78] hover:bg-rose-50 text-xs font-black transition-all cursor-pointer disabled:opacity-50"
                          >
                            Reject with feedback
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        disabled={actionBusy || Boolean(activeRegenJobId)}
                        onClick={handleRegenerate}
                        className="w-full py-2.5 rounded-full border-2 border-[#10292e] text-[#10292e] hover:bg-[#fafaf8] text-xs font-black transition-all cursor-pointer disabled:opacity-50"
                      >
                        {activeRegenJobId
                          ? "Regenerating…"
                          : `Regenerate as v${currentVersionNo + 1}`}
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </main>

      {showRejectModal && activeLesson && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-lg w-full shadow-2xl border border-[#e8eeea]">
            <h3 className="text-xl sm:text-2xl font-black text-[#10292e] mb-1">
              Reject {activeLesson.topic} · v{currentVersionNo}?
            </h3>
            <p className="text-xs sm:text-sm text-[#5a6e70] font-medium mb-4">
              Explain what ALMA should improve in the next version.
            </p>
            <div className="space-y-2 mb-4">
              <textarea
                value={modalFeedback}
                onChange={(e) => {
                  setModalFeedback(e.target.value);
                  if (modalError) setModalError(false);
                }}
                placeholder="Tell ALMA what to change..."
                rows={4}
                className="w-full rounded-2xl p-3 text-xs text-[#10292e] border-2 border-red-400 focus:outline-none focus:ring-2 focus:ring-red-400 resize-none"
              />
              {modalError && (
                <p className="text-xs text-red-500 font-semibold">Feedback is required when rejecting.</p>
              )}
            </div>
            <div className="flex items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowRejectModal(false)}
                className="py-2.5 px-6 rounded-full border-2 border-[#10292e] text-[#10292e] text-xs font-black hover:bg-[#fafaf8] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmReject}
                disabled={!modalFeedback.trim() || actionBusy}
                className="py-2.5 px-6 rounded-full text-xs font-black bg-[#f25c78] hover:bg-[#e04c68] text-white cursor-pointer disabled:opacity-50"
              >
                Reject version
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function LessonsPage() {
  return (
    <Suspense
      fallback={
        <div className="w-full min-h-screen bg-[#fff8ec] flex items-center justify-center">
          <MangoIcon size={64} animated />
        </div>
      }
    >
      <LessonsContent />
    </Suspense>
  );
}
