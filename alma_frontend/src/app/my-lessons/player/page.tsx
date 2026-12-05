"use client";

import { Suspense, useEffect, useRef, useState } from "react";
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
import { WhiteboardPlayer } from "@/components/whiteboard";
import type { LessonDocument, LessonSection, PlayerLesson, SpeechSegment } from "@/types/Lesson.type";
import { hasWhiteboard, toPlayerLesson } from "@/utils/toPlayerLesson";
import { stripWhiteboardMarkdown } from "@/utils/toWhiteboardPart";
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

function pickFigureIcon(text: string): string {
  const s = text.toLowerCase();
  if (/\b(loop|for\b|while\b|iterat|repeat|range)\b/.test(s)) return "cycle";
  if (/\b(search|find|binary|linear)\b/.test(s)) return "search";
  if (/\b(sort|order|list|array|stack|queue|data)\b/.test(s)) return "database";
  if (/\b(function|def\b|variable|code|syntax|python|program|algorithm)\b/.test(s)) return "chip";
  if (/\b(ai|machine|learn|model|neural|brain)\b/.test(s)) return "brain";
  if (/\b(condition|if\b|boolean|logic|branch)\b/.test(s)) return "target";
  return "lightbulb";
}

function normalizeTopicKey(value?: string | null): string {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Match ALL AI speech segments belonging to a section by topic_title (plus Intro on first, Conclusion on last). */
function getSegmentsForSection(
  lesson: PlayerLesson,
  section: LessonSection,
  sectionIndex: number,
): SpeechSegment[] {
  const all = Array.isArray(lesson.segments) ? lesson.segments : [];
  if (all.length === 0) {
    return [
      {
        order_in_lesson: section.order || sectionIndex + 1,
        title: section.title,
        topic_title: section.title,
        narration_text: "",
        est_seconds: 45,
      },
    ];
  }

  const targetKey = normalizeTopicKey(section.title);
  const matched = all.filter((seg) => {
    const segKey = normalizeTopicKey(seg.topic_title || seg.title);
    if (!segKey || !targetKey) return false;
    return segKey === targetKey || segKey.includes(targetKey) || targetKey.includes(segKey);
  });

  const result: SpeechSegment[] = [];
  const seen = new Set<number>();
  const add = (seg: SpeechSegment) => {
    if (!seen.has(seg.order_in_lesson)) {
      seen.add(seg.order_in_lesson);
      result.push(seg);
    }
  };

  if (sectionIndex === 0) {
    all
      .filter((s) => /^intro/i.test(normalizeTopicKey(s.topic_title || s.title)))
      .forEach(add);
  }

  if (matched.length > 0) {
    matched.forEach(add);
  } else {
    const byOrder = all.find(
      (s) => Number(s.order_in_lesson) === Number(section.order || sectionIndex + 1),
    );
    if (byOrder) add(byOrder);
  }

  if (sectionIndex === lesson.sections.length - 1) {
    all
      .filter((s) => /^(conclusion|summary|next steps|wrap up)/i.test(normalizeTopicKey(s.topic_title || s.title)))
      .forEach(add);
  }

  if (result.length === 0) {
    return [
      {
        order_in_lesson: section.order || sectionIndex + 1,
        title: section.title,
        topic_title: section.title,
        narration_text: "",
        est_seconds: 45,
      },
    ];
  }
  return result.sort((a, b) => a.order_in_lesson - b.order_in_lesson);
}

function extractKeyTerms(rawText: string, fallbackObjectives?: string[]): string[] {
  const terms: string[] = [];
  const boldMatches = rawText.matchAll(/\*\*([^*]{2,42})\*\*/g);
  for (const m of boldMatches) {
    const clean = stripWhiteboardMarkdown(m[1]);
    if (clean && !terms.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      terms.push(clean);
    }
    if (terms.length >= 3) break;
  }
  if (terms.length < 3 && Array.isArray(fallbackObjectives)) {
    for (const obj of fallbackObjectives) {
      const clean = stripWhiteboardMarkdown(obj);
      if (clean && !terms.includes(clean)) {
        terms.push(clean.length > 36 ? `${clean.slice(0, 35).trimEnd()}…` : clean);
      }
      if (terms.length >= 3) break;
    }
  }
  return terms.slice(0, 3);
}

function extractCallout(rawText: string): { label: string; text: string } | null {
  const clean = stripWhiteboardMarkdown(rawText);
  const tipMatch = clean.match(/\b(Tip|Pro-tip):\s*(.+)$/i);
  if (tipMatch) {
    return {
      label: "Tip",
      text: tipMatch[2].slice(0, 140) + (tipMatch[2].length > 140 ? "…" : ""),
    };
  }
  const noteMatch = clean.match(/\bNote:\s*([^]+?)(?=\bTip:|$)/i);
  if (noteMatch) {
    const body = noteMatch[1].trim();
    return {
      label: "Note",
      text: body.slice(0, 140) + (body.length > 140 ? "…" : ""),
    };
  }
  return null;
}

function buildSyncedBoard(
  rawBoard: Record<string, unknown>,
  lesson: PlayerLesson,
  section: LessonSection,
  index: number,
  audioUrl: string | null,
  aiNarration: string | null,
  activeSegment: SpeechSegment | undefined,
  partIndex: number,
  totalParts: number,
): Record<string, unknown> {
  const rawText = aiNarration || activeSegment?.narration_text || "";
  const cleanNarration = stripWhiteboardMarkdown(rawText);
  const aiSentences = cleanNarration
    ? cleanNarration.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean)
    : [];

  const estDuration =
    Number(activeSegment?.est_seconds) ||
    Math.max(12, Math.round((cleanNarration.split(/\s+/).filter(Boolean).length / 2.5) + 2)) ||
    Number(rawBoard.duration_seconds) ||
    35;

  // Determine if this part should feature the real course code block.
  const firstCodeBlock = section.blocks?.find(
    (b) => b.type === "code" && typeof b.code === "string" && b.code.trim(),
  );
  const segmentMentionsCode =
    Boolean(activeSegment?.attached_code?.trim()) ||
    /\b(code|line by line|print|range\(|for |def |list called|indent|syntax|loop statement|execute)/i.test(cleanNarration);
  const aiCode =
    activeSegment?.attached_code?.trim() ||
    (segmentMentionsCode ? firstCodeBlock?.code?.trim() : "") ||
    "";
  const aiCodeLang =
    activeSegment?.attached_code_language ||
    firstCodeBlock?.language ||
    lesson.programming_language ||
    "Python";
  const aiOutput = firstCodeBlock?.expected_output?.trim() || "";

  // Build clean, course-specific whiteboard scenes directly from this AI segment's content.
  const headingTitle = stripWhiteboardMarkdown(
    activeSegment?.title || section.title || lesson.topic,
  );
  const partBadge =
    totalParts > 1 ? `Part ${partIndex + 1} of ${totalParts} · ${lesson.programming_language || "Lesson"}` : lesson.programming_language || "Lesson";

  const scenes: Record<string, unknown>[] = [
    {
      id: `ai-hdr-${index}-${partIndex}`,
      time_offset: 0,
      action_type: "draw_text",
      payload: {
        content: headingTitle,
        position: [400, 50],
        style: { fontSize: 24, fontWeight: 800, textAnchor: "middle", maxWidth: 700, maxLines: 1 },
      },
    },
    {
      id: `ai-line-${index}-${partIndex}`,
      time_offset: 0,
      action_type: "draw_line",
      payload: {
        from: [330, 66],
        to: [470, 66],
        style: { color: "#ffa11f", strokeWidth: 4 },
      },
    },
    {
      id: `ai-badge-${index}-${partIndex}`,
      time_offset: 0,
      action_type: "draw_badge",
      payload: {
        text: partBadge,
        position: [400, 92],
        style: { fill: "#e6f5f2", color: "#118a80" },
      },
    },
  ];

  const callout = extractCallout(rawText);
  const keyTerms = extractKeyTerms(rawText, section.covers_objectives);

  if (aiCode) {
    // Show the real AI code figure + expected output terminal directly on the board.
    scenes.push({
      id: `ai-code-${index}-${partIndex}`,
      time_offset: 0,
      action_type: "draw_code_block",
      payload: {
        code: aiCode,
        language: aiCodeLang,
        ...(aiOutput ? { output: aiOutput } : {}),
        position: [120, 128],
        width: 560,
        title: `${aiCodeLang} · ${stripWhiteboardMarkdown(section.title)}`,
      },
    });
    if (keyTerms.length > 0) {
      const cardW = Math.min(210, Math.floor(660 / keyTerms.length) - 16);
      const startX = Math.round((800 - (keyTerms.length * cardW + (keyTerms.length - 1) * 16)) / 2);
      keyTerms.forEach((term, tIdx) => {
        scenes.push({
          id: `ai-term-${index}-${partIndex}-${tIdx}`,
          time_offset: Math.round((1.5 + tIdx * 3.5) * 100) / 100,
          action_type: "draw_rect",
          payload: {
            x: startX + tIdx * (cardW + 16),
            y: 410,
            width: cardW,
            height: 44,
            label: term,
            style: { fill: "#fff8ec", stroke: "#ffa11f", rx: 22, fontSize: 13 },
          },
        });
      });
    }
  } else {
    // Concept / Note / Tip visual figure derived from this segment's real AI text.
    scenes.push({
      id: `ai-icon-${index}-${partIndex}`,
      time_offset: 0,
      action_type: "draw_object",
      payload: {
        object_type: pickFigureIcon(`${headingTitle} ${section.purpose || ""} ${cleanNarration.slice(0, 160)}`),
        position: [352, 122],
        size: [92, 92],
      },
    });

    const summaryText = stripWhiteboardMarkdown(
      callout ? `${callout.label}: ${callout.text}` : section.purpose || aiSentences[0] || headingTitle,
    );
    scenes.push({
      id: `ai-summary-${index}-${partIndex}`,
      time_offset: 0.4,
      action_type: callout ? "draw_callout" : "draw_rect",
      payload: callout
        ? {
            content: `${callout.label}: ${callout.text}`,
            position: [110, 238],
            width: 580,
            style: { bg: "#fff8ec", stroke: "#ffa11f", fontSize: 15 },
          }
        : {
            x: 110,
            y: 236,
            width: 580,
            height: 92,
            label: summaryText.length > 145 ? `${summaryText.slice(0, 144).trimEnd()}…` : summaryText,
            style: { fill: "#f7fbfa", stroke: "#118a80", rx: 18, fontSize: 15 },
          },
    });

    if (keyTerms.length > 0) {
      const cardW = Math.min(210, Math.floor(660 / keyTerms.length) - 16);
      const startX = Math.round((800 - (keyTerms.length * cardW + (keyTerms.length - 1) * 16)) / 2);
      keyTerms.forEach((term, tIdx) => {
        scenes.push({
          id: `ai-term-${index}-${partIndex}-${tIdx}`,
          time_offset: Math.round((1.5 + tIdx * 3.0) * 100) / 100,
          action_type: "draw_rect",
          payload: {
            x: startX + tIdx * (cardW + 16),
            y: 374,
            width: cardW,
            height: 48,
            label: term,
            style: { fill: "#fff8ec", stroke: "#ffa11f", rx: 24, fontSize: 14 },
          },
        });
      });
    }
  }

  // Sync captions sentence-by-sentence to the true AI spoken narration.
  if (aiSentences.length > 0) {
    const totalWords = aiSentences.reduce((sum, s) => sum + s.split(/\s+/).length, 0) || 1;
    const totalSpan = Math.max(estDuration - 0.8, aiSentences.length * 2.2);
    let cursor = 0.2;
    aiSentences.forEach((sentence, idx) => {
      const words = sentence.split(/\s+/).length;
      const segDuration = Math.max(1.8, (words / totalWords) * totalSpan);
      scenes.push({
        id: `ai-cap-${index}-${partIndex}-${idx}`,
        time_offset: Math.round(cursor * 100) / 100,
        action_type: "draw_caption",
        payload: {
          content: sentence,
          index: idx,
          total: aiSentences.length,
          estimatedDurationSeconds: Math.round(segDuration * 100) / 100,
        },
      });
      cursor += segDuration;
    });
  }

  return {
    ...rawBoard,
    id: `${lesson._id}-v${lesson.version_no}-sec${index}-part${partIndex}`,
    title: headingTitle,
    narration: cleanNarration || rawBoard.narration || null,
    duration_seconds: estDuration,
    scenes,
    ...(audioUrl ? { audio_url: audioUrl } : {}),
  };
}

interface OpenLesson {
  lesson: PlayerLesson;
  progress: LessonProgress;
  storageKey: string;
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
  const [greetingBanner, setGreetingBanner] = useState<{ text: string; streak: number } | null>(null);
  const [segmentAudioUrl, setSegmentAudioUrl] = useState<string | null>(null);
  const [segmentNarration, setSegmentNarration] = useState<string | null>(null);
  const [segmentIdx, setSegmentIdx] = useState(0);
  const [autoPlayPart, setAutoPlayPart] = useState(false);
  const [audioLoading, setAudioLoading] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [audioRetryNonce, setAudioRetryNonce] = useState(0);
  const audioCacheRef = useRef<Map<string, { url: string; text: string | null }>>(new Map());
  const [askOpen, setAskOpen] = useState(false);
  const [askInitialQuestion, setAskInitialQuestion] = useState("");
  const [liveVoiceOpen, setLiveVoiceOpen] = useState(false);
  const checkpointRef = useRef<HTMLDivElement>(null);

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
              if (rt.personalized_wrapper?.prefix_audio_text) {
                setGreetingBanner({
                  text: rt.personalized_wrapper.prefix_audio_text,
                  streak: rt.personalized_wrapper.streak || 0,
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
    if (!activeLessonId || !session?.backendId) {
      setSegmentAudioUrl(null);
      setSegmentNarration(null);
      setAudioLoading(false);
      setAudioError(null);
      return;
    }

    const cacheKey = `${activeLessonId}:${activeVersionNo}:${activeSegmentOrder}`;
    const fallbackText = activeSegment?.narration_text ?? null;

    // Reuse embedded or client-cached AI voice audio without making an extra API call.
    if (audioRetryNonce === 0) {
      const cached = audioCacheRef.current.get(cacheKey);
      if (cached) {
        setSegmentAudioUrl(cached.url);
        setSegmentNarration(cached.text ?? fallbackText);
        setAudioLoading(false);
        setAudioError(null);
        return;
      }
      if (embeddedAudioUrl) {
        audioCacheRef.current.set(cacheKey, { url: embeddedAudioUrl, text: fallbackText });
        setSegmentAudioUrl(embeddedAudioUrl);
        setSegmentNarration(fallbackText);
        setAudioLoading(false);
        setAudioError(null);
        return;
      }
    }

    const controller = new AbortController();
    setAudioLoading(true);
    setAudioError(null);
    setSegmentNarration(fallbackText);
    void api
      .post(
        `/runtime/lessons/${encodeURIComponent(activeLessonId)}/segments/${activeSegmentOrder}/audio`,
        {
          student_id: session.backendId,
          provider: "elevenlabs",
          speaking_rate: 1.0,
          use_personalized: true,
          ...(audioRetryNonce > 0 ? { force_regenerate: true } : {}),
        },
        { signal: controller.signal },
      )
      .then((res) => {
        const bundle = res.data?.data || res.data;
        const proxied = toProxyAudioUrl(bundle?.core_audio_url);
        const coreText =
          typeof bundle?.core_text === "string" && bundle.core_text.trim()
            ? bundle.core_text.trim()
            : fallbackText;
        if (!controller.signal.aborted) {
          setSegmentNarration(coreText);
          if (proxied) {
            audioCacheRef.current.set(cacheKey, { url: proxied, text: coreText });
            setSegmentAudioUrl(proxied);
            setAudioError(null);
          } else {
            setSegmentAudioUrl(null);
            setAudioError("AI voice audio is unavailable for this part.");
          }
          setAudioLoading(false);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          const msg =
            err?.response?.data?.message ||
            "Could not load AI voice narration. Please retry.";
          setSegmentAudioUrl(null);
          setAudioError(msg);
          setAudioLoading(false);
        }
      });
    return () => controller.abort();
  }, [activeLessonId, activeVersionNo, activeSegmentOrder, activeSegment?.narration_text, embeddedAudioUrl, audioRetryNonce, session?.backendId]);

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
  const board =
    section.whiteboard &&
    typeof section.whiteboard === "object" &&
    !Array.isArray(section.whiteboard)
      ? buildSyncedBoard(
          section.whiteboard as Record<string, unknown>,
          lesson,
          section,
          index,
          segmentAudioUrl,
          segmentNarration || activeSegment?.narration_text || null,
          activeSegment,
          safeSegmentIdx,
          activeSectionSegments.length,
        )
      : section.whiteboard;

  async function handleSubmitCheckpoint(selectedOption: string): Promise<CheckpointEvalResult | null> {
    if (lesson.is_practice || !runtimeSessionId || !session?.backendId) return null;
    try {
      const res = await api.post(
        `/runtime/lessons/${encodeURIComponent(lesson._id)}/checkpoints/answer`,
        {
          session_id: runtimeSessionId,
          student_id: session.backendId,
          section_order: section.order || index + 1,
          selected_option: selectedOption,
        },
      );
      return (res.data?.data || res.data) as CheckpointEvalResult;
    } catch {
      return null;
    }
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
          void api
            .post(`/runtime/lessons/${encodeURIComponent(lesson._id)}/complete`, {
              session_id: runtimeSessionId,
              student_id: session.backendId,
            })
            .catch(() => {});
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
                onClick={() => setLiveVoiceOpen(true)}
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

      {greetingBanner && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#d2ede7] bg-[#e6f5f2] px-5 py-3.5">
          <div className="flex items-center gap-3">
            <MangoIcon size={30} />
            <p className="text-xs sm:text-sm font-bold text-[#10292e]">{greetingBanner.text}</p>
          </div>
          {greetingBanner.streak > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#fff8ec] border border-[#fae2b8] px-3 py-1 text-[11px] font-extrabold text-[#a96310]">
              <Flame className="h-3.5 w-3.5 text-[#ffa11f]" />
              {greetingBanner.streak}-day streak
            </span>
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
              {showBoard ? (
                <WhiteboardPlayer
                  lesson={board}
                  autoplay={autoPlayPart || params.get("autoplay") === "1"}
                  onEnd={handlePartEnd}
                  audioLoading={audioLoading}
                  audioError={audioError}
                  onRetryAudio={() => setAudioRetryNonce((n) => n + 1)}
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
                      <span className="text-xs font-extrabold text-[#10292e]">
                        ALMA AI Voice Narration
                      </span>
                      {audioLoading && (
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#118a80]">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Loading AI audio…
                        </span>
                      )}
                      {!audioLoading && audioError && !segmentAudioUrl && (
                        <button
                          type="button"
                          onClick={() => setAudioRetryNonce((n) => n + 1)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#f5c6cb] bg-[#fff5f6] px-3 py-1 text-[11px] font-bold text-[#b4233c] hover:bg-[#ffe8eb]"
                        >
                          Retry AI voice
                        </button>
                      )}
                    </div>
                    {segmentAudioUrl ? (
                      <audio
                        key={segmentAudioUrl}
                        controls
                        preload="metadata"
                        src={segmentAudioUrl}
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
          segmentOrder={section.order || index + 1}
          sectionOrder={section.order || index + 1}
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
