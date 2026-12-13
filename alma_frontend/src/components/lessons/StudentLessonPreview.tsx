"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  Check,
  CheckCircle2,
  Loader2,
  MonitorPlay,
} from "lucide-react";
import { toast } from "sonner";
import LessonBlocks from "@/components/lessons/LessonBlocks";
import LessonCheckpoint from "@/components/lessons/LessonCheckpoint";
import { WhiteboardPlayer } from "@/components/whiteboard";
import { useAuth } from "@/app/_Context/AuthContext";
import type { LessonDocument } from "@/types/Lesson.type";
import { hasWhiteboard, toPlayerLesson } from "@/utils/toPlayerLesson";
import {
  buildSyncedBoard,
  filterLessonForStudentPreview,
  getSegmentsForSection,
} from "@/utils/syncedBoard";
import api, { toProxyAudioUrl } from "@/services/api";
import { deferRequest } from "@/lib/defer-request";

export default function StudentLessonPreview({
  lessonDoc,
}: {
  lessonDoc: LessonDocument;
}) {
  const { user } = useAuth();
  const rawPlayerLesson = useMemo(() => toPlayerLesson(lessonDoc), [lessonDoc]);
  const previewLesson = useMemo(
    () =>
      filterLessonForStudentPreview(
        rawPlayerLesson,
        lessonDoc.student_visibility,
      ),
    [rawPlayerLesson, lessonDoc.student_visibility],
  );

  const [sectionIdx, setSectionIdx] = useState(0);
  const [view, setView] = useState<"watch" | "read">("watch");
  const [segmentIdx, setSegmentIdx] = useState(0);
  const [autoPlayPart, setAutoPlayPart] = useState(false);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [narrationText, setNarrationText] = useState<string | null>(null);
  const [audioAlignment, setAudioAlignment] = useState<{ key: string; timing: unknown }>({ key: "", timing: null });
  const [audioLoading, setAudioLoading] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [audioRetryNonce, setAudioRetryNonce] = useState(0);
  const audioCacheRef = useRef<Map<string, { url: string; text: string | null; timing?: unknown }>>(
    new Map(),
  );

  const safeIdx = Math.min(sectionIdx, Math.max(0, previewLesson.sections.length - 1));
  const section = previewLesson.sections[safeIdx];

  const sectionSegments = useMemo(
    () => (section ? getSegmentsForSection(previewLesson, section, safeIdx) : []),
    [previewLesson, section, safeIdx],
  );
  const safeSegIdx = Math.min(segmentIdx, Math.max(0, sectionSegments.length - 1));
  const activeSegment = sectionSegments[safeSegIdx];
  const activeSegmentOrder =
    activeSegment?.order_in_lesson ?? section?.order ?? safeIdx + 1;

  const embeddedAudioUrl = (() => {
    if (activeSegment?.audio_url) return toProxyAudioUrl(activeSegment.audio_url);
    if (safeSegIdx === 0 && sectionSegments.length === 1) {
      const wb = section?.whiteboard;
      if (wb && typeof wb === "object" && !Array.isArray(wb)) {
        const raw = (wb as Record<string, unknown>).audio_url;
        if (typeof raw === "string" && raw) return toProxyAudioUrl(raw);
      }
    }
    return null;
  })();

  useEffect(() => {
    return deferRequest(() => {
      setSectionIdx(0);
      setSegmentIdx(0);
      setAutoPlayPart(false);
      setAudioRetryNonce(0);
    });
  }, [lessonDoc._id, lessonDoc.current_version_no]);

  useEffect(() => {
    const controller = new AbortController();
    const cancel = deferRequest(() => {
    if (!previewLesson._id || !section) {
      setAudioUrl(null);
      setNarrationText(null);
      return;
    }

    const cacheKey = `${previewLesson._id}:${previewLesson.version_no}:${activeSegmentOrder}`;
    const fallbackText = activeSegment?.narration_text ?? null;

    if (audioRetryNonce === 0) {
      const cached = audioCacheRef.current.get(cacheKey);
      if (cached) {
        setAudioAlignment({ key: cacheKey, timing: cached.timing || activeSegment?.audio_timing || null });
        setAudioUrl(cached.url);
        setNarrationText(cached.text ?? fallbackText);
        setAudioLoading(false);
        setAudioError(null);
        return;
      }
      if (embeddedAudioUrl) {
        setAudioAlignment({ key: cacheKey, timing: activeSegment?.audio_timing || null });
        audioCacheRef.current.set(cacheKey, {
          url: embeddedAudioUrl,
          text: fallbackText,
        });
        setAudioUrl(embeddedAudioUrl);
        setNarrationText(fallbackText);
        setAudioLoading(false);
        setAudioError(null);
        return;
      }
    }

    setAudioLoading(true);
    setAudioError(null);
    setNarrationText(fallbackText);
    void api
      .post(
        `/runtime/lessons/${encodeURIComponent(previewLesson._id)}/segments/${activeSegmentOrder}/audio`,
        {
          student_id: user?._id || user?.id || "teacher-preview",
          provider: "elevenlabs",
          speaking_rate: 1.0,
          use_personalized: false,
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
          setAudioAlignment({ key: cacheKey, timing: bundle?.audio_timing || null });
          setNarrationText(coreText);
          if (proxied) {
            audioCacheRef.current.set(cacheKey, { url: proxied, text: coreText, timing: bundle?.audio_timing || null });
            setAudioUrl(proxied);
            setAudioError(null);
          } else {
            setAudioUrl(null);
            setAudioError("AI voice audio is not yet available for this part.");
          }
          setAudioLoading(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setAudioUrl(null);
          setAudioError("Could not load AI voice narration. Click retry.");
          setAudioLoading(false);
        }
      });

    });
    return () => { cancel(); controller.abort(); };
  }, [
    previewLesson._id,
    previewLesson.version_no,
    section,
    activeSegmentOrder,
    activeSegment?.narration_text,
    activeSegment?.audio_timing,
    embeddedAudioUrl,
    audioRetryNonce,
    user?._id,
    user?.id,
  ]);

  const alignmentKey = `${previewLesson._id}:${previewLesson.version_no}:${activeSegmentOrder}`;
  const effectiveAudioTiming = audioAlignment.key === alignmentKey ? audioAlignment.timing : activeSegment?.audio_timing || null;
  const board = useMemo(() => {
    const source = section?.whiteboard;
    if (!section || !source || typeof source !== "object" || Array.isArray(source)) return source;
    return buildSyncedBoard(source as Record<string, unknown>, previewLesson, section, safeIdx, audioUrl, narrationText || activeSegment?.narration_text || null, activeSegment, safeSegIdx, sectionSegments.length, effectiveAudioTiming);
  }, [section, previewLesson, safeIdx, audioUrl, narrationText, activeSegment, safeSegIdx, sectionSegments.length, effectiveAudioTiming]);

  if (!previewLesson.sections.length || !section) {
    return (
      <div className="rounded-3xl border border-[#fae2b8] bg-white p-8 text-center">
        <p className="text-sm font-bold text-[#10292e]">
          All sections are currently hidden from students.
        </p>
        <p className="text-xs text-[#607274] mt-1">
          Open the &ldquo;Course &amp; Visibility&rdquo; tab to make at least one section visible to students.
        </p>
      </div>
    );
  }

  const boardAvailable = hasWhiteboard(section.whiteboard);
  const showBoard = boardAvailable && view === "watch";
  const hasMoreParts = safeSegIdx < sectionSegments.length - 1;
  const lastSection = safeIdx === previewLesson.sections.length - 1;

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-[#d2ede7] bg-[#e6f5f2] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 font-bold text-[#10292e]">
          <CheckCircle2 className="h-4 w-4 text-[#118a80]" />
          <span>
            Live Student View — this reflects your current visibility &amp; section settings.
          </span>
        </div>
        <span className="font-mono text-[11px] text-[#118a80]">
          {previewLesson.sections.length} visible sections
        </span>
      </div>

      {/* Section Pills */}
      <div className="flex flex-wrap gap-2">
        {previewLesson.sections.map((sec, sIdx) => (
          <button
            key={sIdx}
            type="button"
            onClick={() => {
              setSectionIdx(sIdx);
              setSegmentIdx(0);
              setAutoPlayPart(false);
              setAudioRetryNonce(0);
              setView("watch");
            }}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-bold transition-colors ${
              sIdx === safeIdx
                ? "border-[#ffa11f] bg-[#fff3db] text-[#10292e]"
                : "border-[#e8eeea] bg-white text-[#607274] hover:border-[#ffa11f]/60"
            }`}
          >
            <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[#10292e] text-[9px] text-white font-black">
              {sIdx + 1}
            </span>
            <span>{sec.title}</span>
          </button>
        ))}
      </div>

      {/* Main Preview Card matching Student Player */}
      <section className="overflow-hidden rounded-3xl border border-[#e8eeea] bg-white shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#f0f0eb] px-5 py-4 sm:px-6">
          <div>
            <p className="mb-1 text-[10px] font-extrabold uppercase tracking-wider text-[#118a80]">
              Section {safeIdx + 1} of {previewLesson.sections.length}
            </p>
            <h3 className="text-lg font-extrabold text-[#10292e]">
              {section.title}
            </h3>
          </div>
          {boardAvailable && (
            <div className="flex rounded-full bg-[#f3f5f2] p-1">
              {(
                [
                  { value: "watch", label: "Watch", icon: MonitorPlay },
                  { value: "read", label: "Read", icon: BookOpen },
                ] as const
              ).map(({ value, label, icon: Icon }) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setView(value)}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors ${
                    view === value
                      ? "bg-white text-[#10292e] shadow-xs"
                      : "text-[#8a999b] hover:text-[#10292e]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="p-3 sm:p-5">
          {showBoard && sectionSegments.length > 1 && (
            <div className="mb-3 flex flex-wrap items-center gap-2 rounded-2xl border border-[#e8eeea] bg-[#fafaf8] px-3.5 py-2.5">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#607274] mr-1">
                AI Parts ({safeSegIdx + 1}/{sectionSegments.length}):
              </span>
              {sectionSegments.map((seg, idx) => (
                <button
                  key={seg.order_in_lesson}
                  type="button"
                  onClick={() => {
                    setAutoPlayPart(true);
                    setAudioRetryNonce(0);
                    setSegmentIdx(idx);
                  }}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold ${
                    idx === safeSegIdx
                      ? "border-[#ffa11f] bg-[#fff3db] text-[#10292e]"
                      : "border-[#e8eeea] bg-white text-[#607274]"
                  }`}
                >
                  <span>#{seg.order_in_lesson}</span>
                  <span className="max-w-[10rem] truncate">
                    {seg.title.replace(/^.+?\s*-\s*/, "")}
                  </span>
                </button>
              ))}
            </div>
          )}

          {showBoard ? (
            <WhiteboardPlayer
              lesson={board}
              autoplay={autoPlayPart}
              audioLoading={audioLoading}
              audioError={audioError}
              onRetryAudio={() => setAudioRetryNonce((n) => n + 1)}
              onEnd={() => {
                if (hasMoreParts) {
                  setAutoPlayPart(true);
                  setAudioRetryNonce(0);
                  setSegmentIdx((p) => p + 1);
                }
              }}
              endTitle={hasMoreParts ? "Part complete" : "Section preview complete"}
              endDescription={
                hasMoreParts
                  ? "Advancing to the next AI voice part…"
                  : "Review the notes or checkpoint below."
              }
              onContinue={
                hasMoreParts
                  ? () => {
                      setAutoPlayPart(true);
                      setAudioRetryNonce(0);
                      setSegmentIdx((p) => p + 1);
                    }
                  : !lastSection
                    ? () => {
                        setSectionIdx((s) => s + 1);
                        setSegmentIdx(0);
                        setAutoPlayPart(false);
                      }
                    : undefined
              }
              continueLabel={
                hasMoreParts
                  ? `Next part (${safeSegIdx + 2}/${sectionSegments.length})`
                  : "Next section"
              }
            />
          ) : (
            <div className="space-y-5 p-2">
              {audioLoading && (
                <div className="flex items-center gap-2 text-xs text-[#118a80] font-semibold">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Loading AI voice audio…
                </div>
              )}
              {audioUrl && (
                <audio controls preload="metadata" src={audioUrl} className="w-full h-9" />
              )}
              {safeIdx === 0 && previewLesson.introduction.length > 0 && (
                <LessonBlocks blocks={previewLesson.introduction} />
              )}
              <LessonBlocks blocks={section.blocks ?? []} />
              {lastSection && previewLesson.conclusion.length > 0 && (
                <LessonBlocks blocks={previewLesson.conclusion} />
              )}
            </div>
          )}
        </div>
      </section>

      {section.diagnostic_check && (
        <LessonCheckpoint
          key={`preview-${previewLesson._id}-${previewLesson.version_no}-${safeIdx}`}
          section={section}
          onPass={() => toast.success("Checkpoint answer verified in student preview.")}
        />
      )}

      {section.covers_objectives?.length ? (
        <div className="rounded-2xl border border-[#e8eeea] bg-white p-4">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#607274] mb-2">
            Section Objectives Covered
          </p>
          <ul className="space-y-1">
            {section.covers_objectives.map((obj, idx) => (
              <li key={idx} className="flex items-center gap-1.5 text-xs text-[#10292e]">
                <Check className="h-3.5 w-3.5 text-[#118a80]" />
                {obj}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
