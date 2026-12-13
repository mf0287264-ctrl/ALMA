"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Flame,
  Loader2,
  MessageCircle,
  Mic,
  MonitorPlay,
  Save,
  Sparkles,
  Trophy,
} from "lucide-react";
import { toast } from "sonner";
import Sidebar from "@/components/Sidebar";
import MangoIcon from "@/components/MangoIcon";
import LessonBlocks from "@/components/lessons/LessonBlocks";
import LessonCheckpoint, { type CheckpointEvalResult } from "@/components/lessons/LessonCheckpoint";
import AskAlmaPanel from "@/components/lessons/AskAlmaPanel";
import LiveInterruptModal from "@/components/lessons/LiveInterruptModal";
import { WhiteboardPlayer, type AudioTrack, type AudioTrackStage } from "@/components/whiteboard";
import type { LessonDocument, PlayerLesson } from "@/types/Lesson.type";
import { hasWhiteboard, toPlayerLesson } from "@/utils/toPlayerLesson";
import { buildSyncedBoard, getSegmentsForSection } from "@/utils/syncedBoard";
import {
  checkpointPassed,
  emptyLessonProgress,
  progressStorageKey,
  restoreLessonProgress,
  type LessonProgress,
} from "@/utils/lessonProgress";
import api, { toProxyAudioUrl } from "@/services/api";

function LessonShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen w-full bg-[#fff8ec]">
      <Sidebar />
      <main className="min-w-0 flex-1 px-4 pb-24 pt-20 sm:px-7 lg:pt-8 xl:px-9">
        <div className="mx-auto max-w-[1400px]">{children}</div>
      </main>
    </div>
  );
}

function LoadingLesson() {
  return (
    <LessonShell>
      <div
        role="status"
        className="flex min-h-[60vh] flex-col items-center justify-center gap-3"
      >
        <MangoIcon size={64} animated />
        <p className="text-sm font-bold text-[#607274]">Opening your lesson…</p>
      </div>
    </LessonShell>
  );
}

interface OpenLesson {
  lesson: PlayerLesson;
  progress: LessonProgress;
  storageKey: string;
}

interface AdaptiveBannerState {
  studentName: string;
  streak: number;
  greetingText: string | null;
  strugglingConcepts: string[];
  archetype: string | null;
}

interface SegmentAudioBundle {
  audio_timing?: unknown;
  prefix_text: string | null;
  prefix_audio_url: string | null;
  core_text: string | null;
  core_audio_url: string | null;
  suffix_text: string | null;
  suffix_audio_url: string | null;
}

const EMPTY_SEGMENT_BUNDLE: SegmentAudioBundle = {
  prefix_text: null,
  prefix_audio_url: null,
  core_text: null,
  core_audio_url: null,
  suffix_text: null,
  suffix_audio_url: null,
};

function formatArchetypeLabel(archetype: string): string {
  const cleaned = archetype.replace(/_/g, " ").trim();
  return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : "";
}

function stageLabel(stage: AudioTrackStage): string {
  if (stage === "prefix") return "Coach intro";
  if (stage === "suffix") return "Wrap-up";
  return "Lesson";
}

function LessonPlayerContent() {
  const router = useRouter();
  const params = useSearchParams();
  const { data: session, status } = useSession();
  const lessonId = params.get("lessonId");
  const requestedSection = params.get("section");
  const [opened, setOpened] = useState<OpenLesson | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [completing, setCompleting] = useState(false);
  const [view, setView] = useState<"watch" | "read">("watch");
  const [runtimeSessionId, setRuntimeSessionId] = useState<string | null>(null);
  const [adaptiveBanner, setAdaptiveBanner] = useState<AdaptiveBannerState | null>(null);
  const [usePersonalized, setUsePersonalized] = useState(true);
  const [segmentBundle, setSegmentBundle] = useState<SegmentAudioBundle>(EMPTY_SEGMENT_BUNDLE);
  const [activeAudioStage, setActiveAudioStage] = useState<AudioTrackStage | null>(null);
  const [segmentIdx, setSegmentIdx] = useState(0);
  const [autoPlayPart, setAutoPlayPart] = useState(false);
  const [audioLoading, setAudioLoading] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [audioRetryNonce, setAudioRetryNonce] = useState(0);
  const audioCacheRef = useRef<Map<string, SegmentAudioBundle>>(new Map());
  const currentElapsedRef = useRef<number>(0);
  const readAudioRef = useRef<HTMLAudioElement | null>(null);
  const [readTrackState, setReadTrackState] = useState<{ key: string; index: number }>({
    key: "",
    index: 0,
  });
  const [pauseSignal, setPauseSignal] = useState(0);
  const [livePausedAtSeconds, setLivePausedAtSeconds] = useState(0);
  const [askOpen, setAskOpen] = useState(false);
  const [askInitialQuestion, setAskInitialQuestion] = useState("");
  const [liveVoiceOpen, setLiveVoiceOpen] = useState(false);
  const [linkedPractice, setLinkedPractice] = useState<{ practice_id: string; topic: string; exercises?: unknown[] }[]>([]);
  const [linkedAssignments, setLinkedAssignments] = useState<{ _id: string; title: string; questions?: unknown[] }[]>([]);
  const checkpointRef = useRef<HTMLDivElement>(null);

  const sessionNameRef = useRef(session?.user?.name);
  useEffect(() => {
    sessionNameRef.current = session?.user?.name;
  }, [session?.user?.name]);

  useEffect(() => {
    if (status === "loading") return;
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError(null);
      setOpened(null);
      setView("watch");
      try {
        let targetId = lessonId;
        if (!targetId) {
          const response = await api.get("/lessons/my-lessons", {
            signal: controller.signal,
          });
          targetId =
            response.data?.data?.available_lessons?.[0]?._id ??
            response.data?.data?.teacher_lessons?.[0]?._id;
        }
        if (!targetId)
          throw new Error(
            "You have no published lessons assigned yet. Enroll in a course or check with your teacher from My Lessons.",
          );
        const response = await api.get(
          `/lessons/${encodeURIComponent(targetId)}`,
          { signal: controller.signal },
        );
        const document: LessonDocument | undefined = response.data?.data;
        if (!document?._id)
          throw new Error(
            "This lesson is unavailable. Please return to My Lessons and try again.",
          );
        const lesson = toPlayerLesson(document);
        if (!lesson.sections.length)
          throw new Error(
            "This lesson has no published content yet. Please choose another lesson.",
          );
        const storageKey = progressStorageKey(
          lesson._id,
          lesson.version_no,
          session?.backendId,
        );
        let progress = emptyLessonProgress();
        try {
          progress = restoreLessonProgress(
            JSON.parse(localStorage.getItem(storageKey) || "null"),
            lesson,
          );
        } catch {}
        const sectionIndex = Number(requestedSection);
        if (
          requestedSection !== null &&
          Number.isInteger(sectionIndex) &&
          sectionIndex >= 0 &&
          sectionIndex < lesson.sections.length
        )
          progress.sectionIndex = sectionIndex;
        if (!controller.signal.aborted)
          setOpened({ lesson, progress, storageKey });

        // Initialize live AI runtime session
        if (session?.backendId) {
          try {
            const startRes = await api.post(
              `/runtime/lessons/${encodeURIComponent(lesson._id)}/start`,
              { student_id: session.backendId },
              { signal: controller.signal },
            );
            const rt = startRes.data?.data || startRes.data;
            if (!controller.signal.aborted && rt?.session_id) {
              setRuntimeSessionId(rt.session_id);
              const wrapper = rt.personalized_wrapper;
              const rtStudent = rt.student;
              if (wrapper || rtStudent) {
                const rawConcepts = Array.isArray(wrapper?.struggling_concepts_addressed)
                  ? wrapper.struggling_concepts_addressed
                  : [];
                const strugglingConcepts = rawConcepts
                  .map((item: unknown) =>
                    typeof item === "string"
                      ? item.trim()
                      : item && typeof item === "object"
                        ? String(
                            (item as { concept_label?: unknown; concept_id?: unknown }).concept_label ||
                              (item as { concept_id?: unknown }).concept_id ||
                              "",
                          ).trim()
                        : "",
                  )
                  .filter(Boolean);
                setAdaptiveBanner({
                  studentName:
                    wrapper?.student_name ||
                    rtStudent?.first_name ||
                    sessionNameRef.current?.split(" ")[0] ||
                    "Learner",
                  streak: Number(wrapper?.streak ?? rtStudent?.current_streak ?? 0),
                  greetingText:
                    typeof wrapper?.prefix_audio_text === "string" && wrapper.prefix_audio_text.trim()
                      ? wrapper.prefix_audio_text.trim()
                      : null,
                  strugglingConcepts,
                  archetype:
                    typeof rtStudent?.archetype === "string" && rtStudent.archetype.trim()
                      ? rtStudent.archetype.trim()
                      : null,
                });
              }
              void api
                .get(`/runtime/sessions/${encodeURIComponent(rt.session_id)}`, {
                  signal: controller.signal,
                })
                .catch(() => {});
            }
          } catch {}
        }
      } catch (cause) {
        if (!controller.signal.aborted)
          setError(
            cause instanceof Error &&
              !(cause as { isAxiosError?: boolean }).isAxiosError
              ? cause.message
              : "We couldn’t load this lesson. Check your connection and try again.",
          );
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [lessonId, requestedSection, session?.backendId, status]);

  useEffect(() => {
    if (!opened) return;
    try {
      localStorage.setItem(opened.storageKey, JSON.stringify(opened.progress));
    } catch {}
  }, [opened]);

  const activeLessonId = opened?.lesson._id;
  const activeVersionNo = opened?.lesson.version_no ?? 1;
  const activeSection = opened
    ? opened.lesson.sections[opened.progress.sectionIndex]
    : undefined;
  const activeSectionSegments = opened && activeSection
    ? getSegmentsForSection(opened.lesson, activeSection, opened.progress.sectionIndex)
    : [];
  const safeSegmentIdx = Math.min(segmentIdx, Math.max(0, activeSectionSegments.length - 1));
  const activeSegment = activeSectionSegments[safeSegmentIdx];
  const activeSegmentOrder =
    activeSegment?.order_in_lesson ?? activeSection?.order ?? (opened ? opened.progress.sectionIndex + 1 : 1);
  const embeddedAudioUrl = (() => {
    if (activeSegment?.audio_url) return toProxyAudioUrl(activeSegment.audio_url);
    if (safeSegmentIdx === 0 && activeSectionSegments.length === 1) {
      const wb = activeSection?.whiteboard;
      if (wb && typeof wb === "object" && !Array.isArray(wb)) {
        const raw = (wb as Record<string, unknown>).audio_url;
        if (typeof raw === "string" && raw) return toProxyAudioUrl(raw);
      }
    }
    return null;
  })();

  useEffect(() => {
    currentElapsedRef.current = 0;

    if (!activeLessonId || !session?.backendId) {
      return;
    }

    const cacheKey = `${activeLessonId}:${activeVersionNo}:${activeSegmentOrder}:${usePersonalized ? "p1" : "p0"}`;
    const fallbackText = activeSegment?.narration_text ?? null;

    if (audioRetryNonce === 0) {
      const cached = audioCacheRef.current.get(cacheKey);
      if (cached) {
        queueMicrotask(() => {
          setActiveAudioStage(null);
          setSegmentBundle(cached);
          setAudioLoading(false);
          setAudioError(null);
        });
        return;
      }
      if (!usePersonalized && embeddedAudioUrl) {
        const coreOnly: SegmentAudioBundle = {
          prefix_text: null,
          prefix_audio_url: null,
          core_text: fallbackText,
          core_audio_url: embeddedAudioUrl,
          suffix_text: null,
          suffix_audio_url: null,
        };
        audioCacheRef.current.set(cacheKey, coreOnly);
        queueMicrotask(() => {
          setActiveAudioStage(null);
          setSegmentBundle(coreOnly);
          setAudioLoading(false);
          setAudioError(null);
        });
        return;
      }
    }

    const controller = new AbortController();
    queueMicrotask(() => {
      if (controller.signal.aborted) return;
      setActiveAudioStage(null);
      setAudioLoading(true);
      setAudioError(null);
      setSegmentBundle({
        ...EMPTY_SEGMENT_BUNDLE,
        core_text: fallbackText,
      });
    });
    void api
      .post(
        `/runtime/lessons/${encodeURIComponent(activeLessonId)}/segments/${activeSegmentOrder}/audio`,
        {
          student_id: session.backendId,
          provider: "elevenlabs",
          speaking_rate: 1.0,
          use_personalized: usePersonalized,
          ...(audioRetryNonce > 0 ? { force_regenerate: true } : {}),
        },
        { signal: controller.signal },
      )
      .then((res) => {
        const bundle = res.data?.data || res.data;
        const prefixText =
          typeof bundle?.prefix_text === "string" && bundle.prefix_text.trim()
            ? bundle.prefix_text.trim()
            : null;
        const coreText =
          typeof bundle?.core_text === "string" && bundle.core_text.trim()
            ? bundle.core_text.trim()
            : fallbackText;
        const suffixText =
          typeof bundle?.suffix_text === "string" && bundle.suffix_text.trim()
            ? bundle.suffix_text.trim()
            : null;
        const prefixUrl = toProxyAudioUrl(bundle?.prefix_audio_url);
        const coreUrl = toProxyAudioUrl(bundle?.core_audio_url) || embeddedAudioUrl;
        const suffixUrl = toProxyAudioUrl(bundle?.suffix_audio_url);

        const nextBundle: SegmentAudioBundle = {
          audio_timing: bundle?.audio_timing || null,
          prefix_text: prefixText,
          prefix_audio_url: prefixUrl,
          core_text: coreText,
          core_audio_url: coreUrl,
          suffix_text: suffixText,
          suffix_audio_url: suffixUrl,
        };

        if (!controller.signal.aborted) {
          setSegmentBundle(nextBundle);
          if (coreUrl || prefixUrl || suffixUrl) {
            audioCacheRef.current.set(cacheKey, nextBundle);
            setAudioError(null);
          } else {
            setAudioError("AI voice audio is unavailable for this part.");
          }
          setAudioLoading(false);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          if (embeddedAudioUrl) {
            setSegmentBundle({
              prefix_text: null,
              prefix_audio_url: null,
              core_text: fallbackText,
              core_audio_url: embeddedAudioUrl,
              suffix_text: null,
              suffix_audio_url: null,
            });
            setAudioError(null);
          } else {
            const msg =
              err?.response?.data?.message ||
              "Could not load AI voice narration. Please retry.";
            setSegmentBundle({
              ...EMPTY_SEGMENT_BUNDLE,
              core_text: fallbackText,
            });
            setAudioError(msg);
          }
          setAudioLoading(false);
        }
      });
    return () => controller.abort();
  }, [
    activeLessonId,
    activeVersionNo,
    activeSegmentOrder,
    activeSegment?.narration_text,
    embeddedAudioUrl,
    audioRetryNonce,
    usePersonalized,
    session?.backendId,
  ]);

  const effectiveSegmentBundle: SegmentAudioBundle =
    !activeLessonId || !session?.backendId
      ? {
          ...EMPTY_SEGMENT_BUNDLE,
          core_text: activeSegment?.narration_text ?? null,
          core_audio_url: embeddedAudioUrl,
        }
      : segmentBundle;

  const audioTracks: AudioTrack[] = useMemo(() => {
    const tracks: AudioTrack[] = [];
    if (effectiveSegmentBundle.prefix_audio_url) {
      tracks.push({ stage: "prefix", url: effectiveSegmentBundle.prefix_audio_url });
    }
    if (effectiveSegmentBundle.core_audio_url) {
      tracks.push({ stage: "core", url: effectiveSegmentBundle.core_audio_url });
    }
    if (effectiveSegmentBundle.suffix_audio_url) {
      tracks.push({ stage: "suffix", url: effectiveSegmentBundle.suffix_audio_url });
    }
    return tracks;
  }, [
    effectiveSegmentBundle.prefix_audio_url,
    effectiveSegmentBundle.core_audio_url,
    effectiveSegmentBundle.suffix_audio_url,
  ]);

  const currentPlayerLesson = opened?.lesson;
  const currentSectionIndex = opened?.progress.sectionIndex || 0;
  const syncedBoard = useMemo(() => {
    const source = activeSection?.whiteboard;
    if (!currentPlayerLesson || !activeSection || !source || typeof source !== "object" || Array.isArray(source)) return source;
    return buildSyncedBoard(source as Record<string, unknown>, currentPlayerLesson, activeSection, currentSectionIndex, effectiveSegmentBundle.core_audio_url, effectiveSegmentBundle.core_text || activeSegment?.narration_text || null, activeSegment, safeSegmentIdx, activeSectionSegments.length, effectiveSegmentBundle.audio_timing);
  }, [currentPlayerLesson, activeSection, currentSectionIndex, effectiveSegmentBundle.core_audio_url, effectiveSegmentBundle.core_text, effectiveSegmentBundle.audio_timing, activeSegment, safeSegmentIdx, activeSectionSegments.length]);

  const readTracksKey = `${activeLessonId || ""}:${activeSegmentOrder}:${usePersonalized ? "p1" : "p0"}:${audioTracks.map((t) => `${t.stage}:${t.url}`).join("|")}`;
  const readTrackIdx =
    readTrackState.key === readTracksKey
      ? Math.min(readTrackState.index, Math.max(0, audioTracks.length - 1))
      : 0;
  const activeReadTrack = audioTracks[readTrackIdx] ?? null;

  const handleElapsedChange = useCallback((seconds: number) => {
    currentElapsedRef.current = seconds;
  }, []);

  useEffect(() => {
    if (!activeLessonId) return;
    const controller = new AbortController();
    void Promise.allSettled([
      api.get(`/practice?lesson_id=${encodeURIComponent(activeLessonId)}`, { signal: controller.signal }),
      api.get(`/assessments?lesson_id=${encodeURIComponent(activeLessonId)}`, { signal: controller.signal }),
    ]).then(([pRes, aRes]) => {
      if (controller.signal.aborted) return;
      setLinkedPractice(
        pRes.status === "fulfilled" && Array.isArray(pRes.value.data?.data)
          ? pRes.value.data.data
          : [],
      );
      setLinkedAssignments(
        aRes.status === "fulfilled" && Array.isArray(aRes.value.data?.data)
          ? aRes.value.data.data
          : [],
      );
    });
    return () => controller.abort();
  }, [activeLessonId]);

  function updateProgress(
    update: (progress: LessonProgress) => LessonProgress,
  ) {
    setOpened((current) =>
      current ? { ...current, progress: update(current.progress) } : current,
    );
  }

  function selectSection(index: number) {
    setView("watch");
    setSegmentIdx(0);
    setAutoPlayPart(false);
    setAudioRetryNonce(0);
    updateProgress((progress) => ({ ...progress, sectionIndex: index }));
  }

  function saveAndExit() {
    if (opened) {
      try {
        localStorage.setItem(
          opened.storageKey,
          JSON.stringify(opened.progress),
        );
      } catch {
        toast.error("Your browser couldn’t save your place on this device.");
      }
    }
    router.push("/my-lessons");
  }

  if (loading) return <LoadingLesson />;
  if (error || !opened)
    return (
      <LessonShell>
        <div className="mx-auto mt-16 max-w-md rounded-3xl border border-[#fae2b8] bg-white p-8 text-center">
          <AlertCircle className="mx-auto mb-3 h-10 w-10 text-[#d98c20]" />
          <h1 className="text-xl font-extrabold text-[#10292e]">
            Let’s find your lesson
          </h1>
          <p
            role="status"
            className="mb-6 mt-3 text-sm leading-7 text-[#607274]"
          >
            {error || "This lesson is unavailable."}
          </p>
          <Link
            href="/my-lessons"
            className="inline-flex items-center gap-2 rounded-full bg-[#ffa11f] px-5 py-2.5 text-xs font-bold text-[#10292e]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to My Lessons
          </Link>
        </div>
      </LessonShell>
    );

  const { lesson, progress } = opened;
  const index = progress.sectionIndex;
  const section = lesson.sections[index];
  const boardAvailable = hasWhiteboard(section.whiteboard);
  const showBoard = boardAvailable && view === "watch";
  const passed = checkpointPassed(section, progress.answers[index]);
  const lastSection = index === lesson.sections.length - 1;
  const remaining = lesson.sections.findIndex(
    (_, itemIndex) =>
      itemIndex !== index && !progress.completedSections.includes(itemIndex),
  );
  const canFinish = passed && remaining === -1;
  const percent = Math.round(
    (progress.completedSections.length / lesson.sections.length) * 100,
  );
  const hasMoreParts = safeSegmentIdx < activeSectionSegments.length - 1;
  const board = syncedBoard;

  async function handleSubmitCheckpoint(selectedOption: string): Promise<CheckpointEvalResult | null> {
    if (lesson.is_practice || !runtimeSessionId || !session?.backendId) return null;
    try {
      const res = await api.post(
        `/runtime/lessons/${encodeURIComponent(lesson._id)}/checkpoints/answer`,
        {
          session_id: runtimeSessionId,
          student_id: session.backendId,
          section_order: section.order || index + 1,
          current_segment_order: activeSegmentOrder,
          selected_option: selectedOption,
        },
      );
      const evalData = (res.data?.data || res.data) as CheckpointEvalResult;
      if (typeof evalData?.current_streak === "number") {
        const nextStreak = evalData.current_streak;
        setAdaptiveBanner((prev) => (prev ? { ...prev, streak: nextStreak } : prev));
      }
      return evalData;
    } catch {
      return null;
    }
  }

  function openLiveVoice() {
    setPauseSignal((n) => n + 1);
    readAudioRef.current?.pause();
    setLivePausedAtSeconds(Math.max(0, Math.round(currentElapsedRef.current)));
    setLiveVoiceOpen(true);
  }

  function markWatched() {
    updateProgress((current) => ({
      ...current,
      watchedSections: [...new Set([...current.watchedSections, index])],
      completedSections: !section.diagnostic_check
        ? [...new Set([...current.completedSections, index])]
        : current.completedSections,
    }));
  }

  function handlePartEnd() {
    if (hasMoreParts) {
      setAutoPlayPart(true);
      setAudioRetryNonce(0);
      setSegmentIdx((prev) => prev + 1);
      return;
    }
    markWatched();
  }

  function nextSection() {
    if (!passed) return;
    setView("watch");
    setSegmentIdx(0);
    setAutoPlayPart(false);
    setAudioRetryNonce(0);
    updateProgress((current) => ({
      ...current,
      completedSections: [...new Set([...current.completedSections, index])],
      sectionIndex: index + 1,
    }));
  }

  async function finishLesson() {
    if (!canFinish || completing) return;
    setCompleting(true);
    try {
      if (!lesson.is_practice) {
        if (runtimeSessionId && session?.backendId) {
          try {
            const rtComplete = await api.post(
              `/runtime/lessons/${encodeURIComponent(lesson._id)}/complete`,
              {
                session_id: runtimeSessionId,
                student_id: session.backendId,
                current_segment_order: activeSegmentOrder,
              },
            );
            const rtData = rtComplete.data?.data || rtComplete.data;
            const updatedStreak = rtData?.current_streak ?? rtData?.streak;
            if (typeof updatedStreak === "number") {
              setAdaptiveBanner((prev) =>
                prev ? { ...prev, streak: updatedStreak } : prev,
              );
            }
          } catch {}
        }
        const response = await api.post(
          `/lessons/${encodeURIComponent(lesson._id)}/complete`,
          { version_no: lesson.version_no, answers: progress.answers },
        );
        if (!response.data?.success)
          throw new Error("Completion was not recorded.");
        if (response.data?.data?.course_awarded)
          toast.success(
            response.data.data.message ||
              "Course complete! You earned a new achievement.",
            { duration: 6000 },
          );
      }
      updateProgress((current) => ({
        ...current,
        completedSections: [...new Set([...current.completedSections, index])],
        finished: true,
      }));
      toast.success(
        lesson.is_practice
          ? "Practice complete. A little practice, a big step."
          : "Lesson complete. Keep up the momentum!",
      );
    } catch {
      toast.error(
        "We couldn’t record your completion. Your place is saved; please try again.",
      );
    } finally {
      setCompleting(false);
    }
  }

  return (
    <LessonShell>
      <nav
        aria-label="Breadcrumb"
        className="mb-4 flex flex-wrap items-center gap-1.5 text-xs text-[#8a999b]"
      >
        <Link
          href="/my-lessons"
          className="inline-flex items-center gap-1.5 font-bold text-[#118a80] hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          My lessons
        </Link>
        <ChevronRight className="h-3 w-3" />
        <span>{lesson.course_title || "Your course"}</span>
        {lesson.module_title && (
          <>
            <ChevronRight className="h-3 w-3" />
            <span>{lesson.module_title}</span>
          </>
        )}
      </nav>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#fae2b8] bg-white px-2.5 py-1 text-[10px] font-bold text-[#a96310]">
              <Sparkles className="h-3 w-3" />
              {lesson.is_practice
                ? "Whiteboard practice"
                : lesson.has_whiteboard
                  ? "Whiteboard lesson"
                  : "Course lesson"}
            </span>
            {lesson.programming_language && (
              <span className="text-xs font-medium text-[#607274]">
                {lesson.programming_language}
                {lesson.grade_level ? ` · ${lesson.grade_level}` : ""}
              </span>
            )}
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[#10292e] sm:text-3xl">
            {lesson.topic}
          </h1>
          <p className="mt-2 text-sm text-[#607274]">
            Watch the idea unfold, read at your own pace, then put it into
            practice.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!lesson.is_practice && (
            <>
              <button
                type="button"
                onClick={() => setAskOpen((prev) => !prev)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#d2ede7] bg-[#e6f5f2] px-4 py-2.5 text-xs font-bold text-[#118a80] transition-colors hover:bg-[#d2ede7]"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                Ask ALMA
              </button>
              <button
                type="button"
                onClick={openLiveVoice}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#118a80] px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[#0e746b]"
              >
                <Mic className="h-3.5 w-3.5" />
                Live Voice Q&amp;A
              </button>
            </>
          )}
          <button
            type="button"
            onClick={saveAndExit}
            className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-[#e8eeea] bg-white px-4 py-2.5 text-xs font-bold text-[#10292e] transition-colors hover:border-[#ffa11f]"
          >
            <Save className="h-3.5 w-3.5" />
            Save &amp; exit
          </button>
        </div>
      </header>

      {adaptiveBanner && (
        <div className="mb-5 rounded-2xl border border-[#d2ede7] bg-[#e6f5f2] px-5 py-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <MangoIcon size={32} />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-black uppercase tracking-wider text-[#118a80]">
                    Welcome, {adaptiveBanner.studentName}
                  </span>
                  {adaptiveBanner.archetype && (
                    <span className="rounded-full border border-[#bce3da] bg-white px-2.5 py-0.5 text-[10px] font-extrabold text-[#118a80]">
                      {formatArchetypeLabel(adaptiveBanner.archetype)}
                    </span>
                  )}
                </div>
                {adaptiveBanner.greetingText && (
                  <p className="mt-0.5 text-xs sm:text-sm font-bold text-[#10292e]">
                    {adaptiveBanner.greetingText}
                  </p>
                )}
              </div>
            </div>
            {adaptiveBanner.streak > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#fff8ec] border border-[#fae2b8] px-3 py-1 text-[11px] font-extrabold text-[#a96310] shrink-0">
                <Flame className="h-3.5 w-3.5 text-[#ffa11f]" />
                {adaptiveBanner.streak}-lesson streak
              </span>
            )}
          </div>
          {adaptiveBanner.strugglingConcepts.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#d2ede7]">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#607274] mr-1">
                Review focus:
              </span>
              {adaptiveBanner.strugglingConcepts.map((concept, cIdx) => (
                <span
                  key={`${concept}-${cIdx}`}
                  className="rounded-full border border-[#fae2b8] bg-[#fff8ec] px-2.5 py-0.5 text-[11px] font-bold text-[#a96310]"
                >
                  {concept}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {progress.finished && (
        <div
          role="status"
          className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-[#d2ede7] bg-[#e6f5f2] p-5"
        >
          <div className="flex items-center gap-3">
            <Trophy className="h-8 w-8 shrink-0 text-[#118a80]" />
            <div>
              <p className="font-extrabold text-[#10292e]">
                {lesson.is_practice
                  ? "Practice complete. Nicely done."
                  : "Lesson complete. Nicely done."}
              </p>
              <p className="mt-1 text-xs text-[#607274]">
                Your completed checks are saved. Revisit any section whenever
                you like.
              </p>
            </div>
          </div>
          <Link
            href="/my-lessons"
            className="inline-flex items-center gap-2 rounded-full bg-[#118a80] px-4 py-2.5 text-xs font-bold text-white"
          >
            Choose another lesson
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}

      <div className="mb-5 flex items-center gap-3 xl:hidden">
        <label
          htmlFor="lesson-section"
          className="shrink-0 text-xs font-bold text-[#607274]"
        >
          Section
        </label>
        <select
          id="lesson-section"
          value={index}
          onChange={(event) => selectSection(Number(event.target.value))}
          className="min-w-0 flex-1 rounded-xl border border-[#e8eeea] bg-white px-3 py-2.5 text-sm text-[#10292e]"
        >
          {lesson.sections.map((item, itemIndex) => (
            <option key={itemIndex} value={itemIndex}>
              {itemIndex + 1}. {item.title}
              {progress.completedSections.includes(itemIndex) ? " ✓" : ""}
            </option>
          ))}
        </select>
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_260px]">
        <div className="min-w-0 space-y-5">
          <section
            aria-labelledby="section-heading"
            className="overflow-hidden rounded-3xl border border-[#e8eeea] bg-white shadow-xs"
          >
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#f0f0eb] px-5 py-4 sm:px-6">
              <div>
                <p className="mb-1 text-[10px] font-extrabold uppercase tracking-wider text-[#118a80]">
                  Section {index + 1} of {lesson.sections.length}
                </p>
                <h2
                  id="section-heading"
                  className="text-lg font-extrabold text-[#10292e]"
                >
                  {section.title}
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {session?.backendId && (
                  <button
                    type="button"
                    aria-pressed={usePersonalized}
                    onClick={() => {
                      setAudioRetryNonce(0);
                      setUsePersonalized((prev) => !prev);
                    }}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-bold transition-colors ${
                      usePersonalized
                        ? "border-[#d2ede7] bg-[#e6f5f2] text-[#118a80]"
                        : "border-[#e8eeea] bg-[#fafaf8] text-[#607274]"
                    }`}
                  >
                    <Sparkles className="h-3 w-3" />
                    Personalized: {usePersonalized ? "On" : "Off"}
                  </button>
                )}
                {boardAvailable && (
                  <div
                    className="flex rounded-full bg-[#f3f5f2] p-1"
                    role="group"
                    aria-label="Lesson format"
                  >
                    {(
                      [
                        { value: "watch", label: "Watch", icon: MonitorPlay },
                        { value: "read", label: "Read", icon: BookOpen },
                      ] as const
                    ).map(({ value, label, icon: Icon }) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={view === value}
                        onClick={() => setView(value)}
                        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold transition-colors ${view === value ? "bg-white text-[#10292e] shadow-xs" : "text-[#8a999b] hover:text-[#10292e]"}`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="p-3 sm:p-5">
              {showBoard && activeSectionSegments.length > 1 && (
                <div
                  className="mb-3 flex flex-wrap items-center gap-2 rounded-2xl border border-[#e8eeea] bg-[#fafaf8] px-3.5 py-2.5"
                  aria-label="Section narration parts"
                >
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#607274] mr-1">
                    AI Parts ({safeSegmentIdx + 1}/{activeSectionSegments.length}):
                  </span>
                  {activeSectionSegments.map((seg, sIdx) => {
                    const isCurrent = sIdx === safeSegmentIdx;
                    const isDone = sIdx < safeSegmentIdx;
                    return (
                      <button
                        key={seg.order_in_lesson}
                        type="button"
                        onClick={() => {
                          setAutoPlayPart(true);
                          setAudioRetryNonce(0);
                          setSegmentIdx(sIdx);
                        }}
                        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold transition-colors ${
                          isCurrent
                            ? "border-[#ffa11f] bg-[#fff3db] text-[#10292e]"
                            : isDone
                              ? "border-[#d2ede7] bg-[#e6f5f2] text-[#118a80]"
                              : "border-[#e8eeea] bg-white text-[#607274] hover:border-[#118a80]"
                        }`}
                      >
                        <span>#{seg.order_in_lesson}</span>
                        <span className="max-w-[12rem] truncate">
                          {seg.title.replace(/^.+?\s*-\s*/, "")}
                        </span>
                        <span className="text-[10px] opacity-70">{Math.round(seg.est_seconds || 30)}s</span>
                      </button>
                    );
                  })}
                </div>
              )}
              {effectiveSegmentBundle.prefix_text && (
                <div
                  className={`mb-3 flex items-start gap-2.5 rounded-2xl border px-4 py-3 transition-colors ${
                    activeAudioStage === "prefix"
                      ? "border-[#118a80] bg-[#e6f5f2]"
                      : "border-[#d2ede7] bg-[#f3faf7]"
                  }`}
                >
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[#118a80]" />
                  <div className="min-w-0">
                    <span className="block text-[10px] font-extrabold uppercase tracking-wider text-[#118a80]">
                      Personalized Coach Intro
                    </span>
                    <p className="mt-0.5 text-xs sm:text-sm font-medium leading-relaxed text-[#10292e]">
                      {effectiveSegmentBundle.prefix_text}
                    </p>
                  </div>
                </div>
              )}
              {showBoard ? (
                <WhiteboardPlayer
                  lesson={board}
                  autoplay={autoPlayPart || params.get("autoplay") === "1"}
                  onEnd={handlePartEnd}
                  audioLoading={audioLoading}
                  audioError={audioError}
                  onRetryAudio={() => setAudioRetryNonce((n) => n + 1)}
                  audioTracks={audioTracks}
                  onActiveTrackStageChange={setActiveAudioStage}
                  onElapsedChange={handleElapsedChange}
                  externalPauseSignal={pauseSignal}
                  endTitle={hasMoreParts ? "Part complete" : "Whiteboard complete"}
                  endDescription={
                    hasMoreParts
                      ? "Continuing automatically to the next AI voice part…"
                      : section.diagnostic_check
                        ? "Now use the worked example to answer the checkpoint below."
                        : "Revisit a chapter or continue when you’re ready."
                  }
                  onContinue={
                    hasMoreParts
                      ? () => {
                          setAutoPlayPart(true);
                          setAudioRetryNonce(0);
                          setSegmentIdx((prev) => prev + 1);
                        }
                      : section.diagnostic_check
                        ? () =>
                            checkpointRef.current?.scrollIntoView({
                              behavior: "smooth",
                              block: "start",
                            })
                        : !lastSection
                          ? nextSection
                          : undefined
                  }
                  continueLabel={
                    hasMoreParts
                      ? `Next part (${safeSegmentIdx + 2}/${activeSectionSegments.length})`
                      : section.diagnostic_check
                        ? "Try the checkpoint"
                        : "Next section"
                  }
                  onAsk={
                    !lesson.is_practice
                      ? (sentence) => {
                          setAskInitialQuestion(sentence);
                          setAskOpen(true);
                        }
                      : undefined
                  }
                />
              ) : (
                <div className="space-y-6 p-2 sm:p-1">
                  {/* AI Voice Narration Bar for reading mode */}
                  <div className="rounded-2xl border border-[#e8eeea] bg-[#fafaf8] px-4 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-extrabold text-[#10292e]">
                          ALMA AI Voice Narration
                        </span>
                        {audioTracks.length > 1 && (
                          <div className="flex flex-wrap items-center gap-1">
                            {audioTracks.map((track, tIdx) => (
                              <button
                                key={`${track.stage}-${tIdx}`}
                                type="button"
                                onClick={() =>
                                  setReadTrackState({ key: readTracksKey, index: tIdx })
                                }
                                className={`cursor-pointer rounded-full px-2.5 py-0.5 text-[10px] font-bold transition-colors ${
                                  tIdx === readTrackIdx
                                    ? "bg-[#118a80] text-white"
                                    : "border border-[#e8eeea] bg-white text-[#607274] hover:border-[#118a80]"
                                }`}
                              >
                                {stageLabel(track.stage)}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      {audioLoading && (
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#118a80]">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Loading AI audio…
                        </span>
                      )}
                      {!audioLoading && audioError && !activeReadTrack && (
                        <button
                          type="button"
                          onClick={() => setAudioRetryNonce((n) => n + 1)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#f5c6cb] bg-[#fff5f6] px-3 py-1 text-[11px] font-bold text-[#b4233c] hover:bg-[#ffe8eb]"
                        >
                          Retry AI voice
                        </button>
                      )}
                    </div>
                    {activeReadTrack ? (
                      <audio
                        ref={readAudioRef}
                        key={`${readTracksKey}:${readTrackIdx}`}
                        controls
                        autoPlay={readTrackIdx > 0}
                        preload="metadata"
                        src={activeReadTrack.url}
                        onPlay={() => setActiveAudioStage(activeReadTrack.stage)}
                        onTimeUpdate={(e) => {
                          currentElapsedRef.current = e.currentTarget.currentTime;
                        }}
                        onEnded={() => {
                          if (readTrackIdx < audioTracks.length - 1) {
                            setReadTrackState({
                              key: readTracksKey,
                              index: readTrackIdx + 1,
                            });
                          } else {
                            setActiveAudioStage(null);
                          }
                        }}
                        className="mt-2 h-9 w-full"
                      />
                    ) : !audioLoading && audioError ? (
                      <p className="mt-1.5 text-xs text-[#b4233c]">{audioError}</p>
                    ) : !audioLoading ? (
                      <p className="mt-1.5 text-xs text-[#8a999b]">
                        AI voice narration is not yet available for this section.
                      </p>
                    ) : null}
                  </div>
                  {effectiveSegmentBundle.core_text && (
                    <div
                      className={`rounded-2xl border p-4 text-sm leading-7 text-[#10292e] ${
                        activeAudioStage === "core"
                          ? "border-[#118a80] bg-[#f7fbfa]"
                          : "border-[#e8eeea] bg-white"
                      }`}
                    >
                      <span className="mb-1 block text-[10px] font-extrabold uppercase tracking-wider text-[#607274]">
                        Lesson Script
                      </span>
                      <p className="whitespace-pre-line">{effectiveSegmentBundle.core_text}</p>
                    </div>
                  )}
                  {index === 0 && lesson.introduction.length > 0 && (
                    <LessonBlocks blocks={lesson.introduction} />
                  )}
                  <LessonBlocks blocks={section.blocks ?? []} />
                  {!section.blocks?.length && (
                    <p className="text-sm leading-7 text-[#607274]">
                      {section.purpose ||
                        "Use the checkpoint below to practise this section."}
                    </p>
                  )}
                  {lastSection && lesson.conclusion.length > 0 && (
                    <LessonBlocks blocks={lesson.conclusion} />
                  )}
                </div>
              )}
              {effectiveSegmentBundle.suffix_text && (
                <div
                  className={`mt-3 flex items-start gap-2.5 rounded-2xl border px-4 py-3 transition-colors ${
                    activeAudioStage === "suffix"
                      ? "border-[#ffa11f] bg-[#fff3db]"
                      : "border-[#fae2b8] bg-[#fff8ec]"
                  }`}
                >
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[#a96310]" />
                  <div className="min-w-0">
                    <span className="block text-[10px] font-extrabold uppercase tracking-wider text-[#a96310]">
                      ALMA Next Step
                    </span>
                    <p className="mt-0.5 text-xs sm:text-sm font-medium leading-relaxed text-[#10292e]">
                      {effectiveSegmentBundle.suffix_text}
                    </p>
                  </div>
                </div>
              )}
            </div>
            {showBoard &&
            (section.blocks?.length ||
              (index === 0 && lesson.introduction.length) ||
              (lastSection && lesson.conclusion.length)) ? (
              <details className="border-t border-[#f0f0eb] px-5 py-4 sm:px-6">
                <summary className="cursor-pointer text-xs font-bold text-[#118a80]">
                  Read the lesson notes
                </summary>
                <div className="space-y-5 pt-4">
                  {index === 0 && <LessonBlocks blocks={lesson.introduction} />}
                  <LessonBlocks blocks={section.blocks ?? []} />
                  {lastSection && <LessonBlocks blocks={lesson.conclusion} />}
                </div>
              </details>
            ) : null}
          </section>

          {askOpen && !lesson.is_practice && (
            <AskAlmaPanel
              lessonId={lesson._id}
              sessionId={runtimeSessionId}
              studentId={session?.backendId || "me"}
              sectionOrder={section.order || index + 1}
              sectionTitle={section.title}
              initialQuestion={askInitialQuestion}
              onClose={() => setAskOpen(false)}
            />
          )}

          {section.diagnostic_check && (
            <div ref={checkpointRef} className="scroll-mt-20">
              <LessonCheckpoint
                key={`${lesson._id}-${lesson.version_no}-${index}`}
                section={section}
                passedAnswer={progress.answers[index]}
                onSubmitCheckpoint={
                  !lesson.is_practice && runtimeSessionId
                    ? handleSubmitCheckpoint
                    : undefined
                }
                onPass={(answer) =>
                  updateProgress((current) => ({
                    ...current,
                    answers: { ...current.answers, [index]: answer },
                    completedSections: [
                      ...new Set([...current.completedSections, index]),
                    ],
                  }))
                }
              />
            </div>
          )}

          {(linkedPractice.length > 0 || linkedAssignments.length > 0) && (
            <section className="rounded-3xl border border-[#e8eeea] bg-white p-5 shadow-xs space-y-3">
              <h3 className="text-sm font-extrabold text-[#10292e]">
                Lesson Practice &amp; Assignments
              </h3>
              <div className="grid gap-3 sm:grid-cols-2">
                {linkedPractice.map((ps) => (
                  <Link
                    key={ps.practice_id}
                    href={`/practice?practiceId=${encodeURIComponent(ps.practice_id)}&lessonId=${encodeURIComponent(lesson._id)}`}
                    className="flex items-center justify-between gap-2 rounded-2xl border border-[#d2ede7] bg-[#e6f5f2]/60 p-3.5 hover:bg-[#e6f5f2] transition-colors"
                  >
                    <div className="min-w-0">
                      <span className="text-[10px] font-black uppercase text-[#118a80] block">
                        Practice Arena
                      </span>
                      <p className="text-xs font-extrabold text-[#10292e] truncate">{ps.topic}</p>
                    </div>
                    <ArrowRight className="h-4 w-4 text-[#118a80] shrink-0" />
                  </Link>
                ))}
                {linkedAssignments.map((ass) => (
                  <Link
                    key={ass._id}
                    href={`/assessments/${encodeURIComponent(ass._id)}/instructions`}
                    className="flex items-center justify-between gap-2 rounded-2xl border border-[#fae2b8] bg-[#fff8ec] p-3.5 hover:bg-[#fff3db] transition-colors"
                  >
                    <div className="min-w-0">
                      <span className="text-[10px] font-black uppercase text-[#a96310] block">
                        Lesson Assignment
                      </span>
                      <p className="text-xs font-extrabold text-[#10292e] truncate">{ass.title}</p>
                    </div>
                    <ArrowRight className="h-4 w-4 text-[#a96310] shrink-0" />
                  </Link>
                ))}
              </div>
            </section>
          )}

          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#e8eeea] bg-white p-4">
            <button
              type="button"
              onClick={() => selectSection(index - 1)}
              disabled={index === 0}
              className="inline-flex cursor-pointer items-center gap-1.5 px-1 py-2 text-xs font-bold text-[#607274] disabled:cursor-default disabled:opacity-35"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Previous section
            </button>
            <div className="flex flex-col items-end gap-2">
              {!passed && (
                <p className="text-xs text-[#607274]">
                  Complete the checkpoint to continue.
                </p>
              )}
              {lastSection && passed && remaining !== -1 && (
                <button
                  type="button"
                  onClick={() => selectSection(remaining)}
                  className="cursor-pointer text-xs font-bold text-[#118a80]"
                >
                  Complete section {remaining + 1} before finishing
                </button>
              )}
              {lastSection ? (
                <button
                  type="button"
                  onClick={finishLesson}
                  disabled={!canFinish || completing || progress.finished}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#ffa11f] px-5 py-2.5 text-xs font-extrabold text-[#10292e] transition-colors hover:bg-[#ff9400] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {completing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : progress.finished ? (
                    <CheckCircle2 className="h-4 w-4" />
                  ) : (
                    <Trophy className="h-4 w-4" />
                  )}
                  {progress.finished
                    ? "Completed"
                    : completing
                      ? "Saving…"
                      : "Finish lesson"}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={nextSection}
                  disabled={!passed}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#10292e] px-5 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[#1b3438] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Next section
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        <aside
          className="space-y-4 xl:sticky xl:top-5"
          aria-label="Lesson guide"
        >
          <section className="rounded-3xl border border-[#e8eeea] bg-white p-5 shadow-xs">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-extrabold text-[#10292e]">
                Your progress
              </h2>
              <span className="text-xs font-extrabold text-[#118a80]">
                {percent}%
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="Lesson completion"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
              className="h-1.5 overflow-hidden rounded-full bg-[#edf1ec]"
            >
              <div
                style={{ width: `${percent}%` }}
                className="h-full rounded-full bg-[#118a80] transition-[width]"
              />
            </div>
            <p className="mb-4 mt-2 text-[11px] text-[#8a999b]">
              {progress.completedSections.length} of {lesson.sections.length}{" "}
              sections complete
            </p>
            <nav aria-label="Lesson sections" className="space-y-2">
              {lesson.sections.map((item, itemIndex) => (
                <button
                  key={itemIndex}
                  type="button"
                  aria-current={index === itemIndex ? "step" : undefined}
                  onClick={() => selectSection(itemIndex)}
                  className={`flex w-full cursor-pointer items-start gap-2.5 rounded-2xl border p-3 text-left transition-colors ${index === itemIndex ? "border-[#ffa11f] bg-[#fff8ec]" : "border-transparent hover:bg-[#fafaf8]"}`}
                >
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-extrabold ${progress.completedSections.includes(itemIndex) ? "bg-[#118a80] text-white" : index === itemIndex ? "bg-[#ffa11f] text-[#10292e]" : "bg-[#edf1ec] text-[#8a999b]"}`}
                  >
                    {progress.completedSections.includes(itemIndex) ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      itemIndex + 1
                    )}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-xs font-bold leading-5 text-[#10292e]">
                      {item.title}
                    </span>
                    <span className="mt-0.5 block text-[10px] text-[#8a999b]">
                      {hasWhiteboard(item.whiteboard)
                        ? "Whiteboard"
                        : "Reading"}
                      {item.diagnostic_check ? " · Checkpoint" : ""}
                    </span>
                  </span>
                </button>
              ))}
            </nav>
          </section>
          <section className="rounded-3xl border border-[#d2ede7] bg-[#e6f5f2] p-5">
            <div className="mb-3 flex items-center gap-2">
              <MangoIcon size={30} />
              <h2 className="text-sm font-extrabold text-[#10292e]">
                What you’ll learn
              </h2>
            </div>
            <p className="text-xs leading-6 text-[#607274]">
              {section.purpose ||
                "Connect the worked example to your own understanding, one step at a time."}
            </p>
            {section.covers_objectives?.length ? (
              <ul className="mt-3 space-y-2">
                {section.covers_objectives.map((objective, objectiveIndex) => (
                  <li
                    key={objectiveIndex}
                    className="flex items-start gap-1.5 text-xs leading-5 text-[#607274]"
                  >
                    <Check className="mt-1 h-3 w-3 shrink-0 text-[#118a80]" />
                    {objective}
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="mt-4 border-t border-[#d2ede7] pt-3">
              <p className="flex items-center gap-1.5 text-[11px] font-bold text-[#118a80]">
                <Clock className="h-3.5 w-3.5" />
                Learn at your own pace
              </p>
              <p className="mt-1 text-[11px] leading-5 text-[#607274]">
                Pause, replay, or read the notes. Your section and completed
                checks are saved on this device.
              </p>
            </div>
          </section>
        </aside>
      </div>

      {liveVoiceOpen && !lesson.is_practice && (
        <LiveInterruptModal
          lessonId={lesson._id}
          sessionId={runtimeSessionId}
          studentId={session?.backendId || "me"}
          segmentOrder={activeSegmentOrder}
          sectionOrder={section.order || index + 1}
          pausedAtSeconds={livePausedAtSeconds}
          onArchetypeDetected={(arch) => {
            setAdaptiveBanner((prev) =>
              prev
                ? { ...prev, archetype: prev.archetype || arch }
                : {
                    studentName: session?.user?.name?.split(" ")[0] || "Learner",
                    streak: 0,
                    greetingText: null,
                    strugglingConcepts: [],
                    archetype: arch,
                  },
            );
          }}
          onClose={() => setLiveVoiceOpen(false)}
        />
      )}
    </LessonShell>
  );
}

export default function LessonPlayerPage() {
  return (
    <Suspense fallback={<LoadingLesson />}>
      <LessonPlayerContent />
    </Suspense>
  );
}
