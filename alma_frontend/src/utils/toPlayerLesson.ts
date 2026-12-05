import type {
  LessonDocument,
  LessonVersion,
  PlayerLesson,
} from "@/types/Lesson.type";

function normalizeBoardAudio(whiteboard: unknown): unknown {
  if (!whiteboard || typeof whiteboard !== "object" || Array.isArray(whiteboard)) {
    return whiteboard;
  }
  const record = whiteboard as Record<string, unknown>;
  const audioUrl = record.audio_url;
  if (typeof audioUrl !== "string" || !audioUrl) return whiteboard;
  const match = audioUrl.match(/\/api\/v1\/audio\/([^/?#]+)(?:[?#].*)?$/i);
  if (!match) return whiteboard;
  return {
    ...record,
    audio_url: `/api/proxy/audio/${encodeURIComponent(match[1])}`,
  };
}

/** Match the published version first, then the current version or latest available one. */
export function activeLessonVersion(
  lesson: LessonDocument,
): LessonVersion | undefined {
  const versions = (lesson.versions ?? []).filter(Boolean);
  return (
    (lesson.approved_version_no != null
      ? versions.find(
          (version) => version.version_no === lesson.approved_version_no,
        )
      : undefined) ??
    (lesson.current_version_no != null
      ? versions.find(
          (version) => version.version_no === lesson.current_version_no,
        )
      : undefined) ??
    versions
      .filter((version) => version.state === "APPROVED")
      .sort((a, b) => (b.version_no ?? 0) - (a.version_no ?? 0))[0] ??
    [...versions].sort((a, b) => (b.version_no ?? 0) - (a.version_no ?? 0))[0]
  );
}

export function hasWhiteboard(input: unknown): boolean {
  if (Array.isArray(input))
    return input.some((scene) => scene && typeof scene === "object");
  if (!input || typeof input !== "object") return false;
  const board = input as Record<string, unknown>;
  if (Array.isArray(board.parts)) return board.parts.some(hasWhiteboard);
  const scenes = board.scenes ?? board.visual_sequence;
  return (
    Array.isArray(scenes) &&
    scenes.some((scene) => scene && typeof scene === "object")
  );
}

/** Keep authored sections, whiteboards, checks and remediation together, including one-section lessons. */
export function toPlayerLesson(data: LessonDocument): PlayerLesson {
  const version = activeLessonVersion(data);
  const rawSections =
    version?.sections ?? data.sections ?? data.content?.sections ?? [];
  const sections = rawSections.length
    ? rawSections.map((section, index) => ({
        ...section,
        order: section.order ?? index + 1,
        title: section.title || `Section ${index + 1}`,
        ...(section.whiteboard
          ? { whiteboard: normalizeBoardAudio(section.whiteboard) }
          : {}),
      }))
    : data.blocks?.length || hasWhiteboard(data.whiteboard)
      ? [
          {
            order: 1,
            title: data.title || data.topic || "Lesson",
            blocks: data.blocks ?? [],
            whiteboard: normalizeBoardAudio(data.whiteboard),
            diagnostic_check: data.diagnostic_check,
          },
        ]
      : [];

  const flattenedSegmentation = Array.isArray(data.segmentation?.topics)
    ? data.segmentation.topics
        .flatMap((topic) =>
          (Array.isArray(topic?.segments) ? topic.segments : []).map((seg) => ({
            ...seg,
            topic_title: seg.topic_title || topic.topic_title || "",
          })),
        )
        .sort((a, b) => (a.order_in_lesson || 0) - (b.order_in_lesson || 0))
    : [];
  const resolvedSegments =
    Array.isArray(version?.segments) && version.segments.length
      ? version.segments
      : flattenedSegmentation;

  return {
    ...data,
    _id: data._id || data.lesson_id || "",
    topic: data.topic || data.title || version?.title || "Lesson",
    title: version?.title || data.title || data.topic || "Lesson",
    version_no: version?.version_no ?? 1,
    sections,
    introduction: version?.introduction ?? data.content?.introduction ?? [],
    conclusion: version?.conclusion ?? data.content?.conclusion ?? [],
    ...(resolvedSegments.length ? { segments: resolvedSegments } : {}),
    has_whiteboard: sections.some((section) =>
      hasWhiteboard(section.whiteboard),
    ),
  };
}

export function lessonPlayerHref(
  lesson: Pick<LessonDocument, "_id" | "is_practice" | "course_id">,
): string {
  const params = new URLSearchParams(
    lesson.is_practice ? { sample: lesson._id } : { lessonId: lesson._id },
  );
  if (lesson.course_id && !lesson.is_practice)
    params.set("courseId", lesson.course_id);
  return `/my-lessons/player?${params}`;
}
