import { prepareLessonWhiteboards } from "../Whiteboard/prepareLessonWhiteboards.js";

/** Normalize FastAPI or Mongo lesson review states to canonical uppercase tokens. */
export function normalizeLessonState(raw) {
  const value = typeof raw === "string" ? raw.trim().toUpperCase().replace(/\s+/g, "_") : "";
  if (value === "APPROVED" || value === "PUBLISHED") return "APPROVED";
  if (value === "REJECTED") return "REJECTED";
  return "AWAITING_REVIEW";
}

/** Normalize any FastAPI audio URL or filename into a relative /api/v1/audio/<filename> path. */
export function normalizeAudioUrl(url) {
  if (!url || typeof url !== "string") return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/\/api\/v1\/audio\/([^/?#]+)(?:[?#].*)?$/i);
  if (match) return `/api/v1/audio/${match[1]}`;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith("/")) return trimmed;
  return `/api/v1/audio/${trimmed}`;
}

/** Flatten FastAPI LessonSegmentation topics into an ordered segment array. */
export function flattenSegmentation(segmentation) {
  if (!segmentation || typeof segmentation !== "object") return [];
  const topics = Array.isArray(segmentation.topics) ? segmentation.topics : [];
  const flattened = [];
  for (const topic of topics) {
    const segments = Array.isArray(topic?.segments) ? topic.segments : [];
    for (const seg of segments) {
      if (!seg || typeof seg !== "object") continue;
      flattened.push({
        ...seg,
        topic_title: seg.topic_title || topic.topic_title || "",
        audio_url: normalizeAudioUrl(
          seg.audio_url || (seg.audio_file ? `/api/v1/audio/${seg.audio_file}` : null),
        ),
      });
    }
  }
  return flattened.sort(
    (a, b) => (a.order_in_lesson || 0) - (b.order_in_lesson || 0),
  );
}

/** Map a FastAPI LessonFullResponse (or LessonSummaryResponse) into Node's versioned Lesson schema. */
export function normalizeAiLessonToDocument(
  aiLesson,
  existingDoc = null,
  fallbackMeta = {},
) {
  if (!aiLesson || typeof aiLesson !== "object") return existingDoc;

  const content = aiLesson.content || {};
  const spec = aiLesson.spec || {};
  const lessonId =
    aiLesson.lesson_id ||
    existingDoc?.lesson_id ||
    (existingDoc?._id ? String(existingDoc._id) : null);

  const rawSegments = flattenSegmentation(aiLesson.segmentation);
  const rawSections = Array.isArray(content.sections) ? content.sections : [];

  const sectionsWithAudio = rawSections.map((section, idx) => {
    const order = section?.order ?? idx + 1;
    const matchedSeg =
      rawSegments.find((seg) => seg.order_in_lesson === order) ||
      rawSegments[idx] ||
      null;
    const audioUrl = normalizeAudioUrl(
      section?.whiteboard?.audio_url || matchedSeg?.audio_url,
    );
    return {
      ...section,
      order,
      whiteboard: section?.whiteboard
        ? {
            ...section.whiteboard,
            ...(audioUrl ? { audio_url: audioUrl } : {}),
          }
        : audioUrl
          ? {
              narration: matchedSeg?.narration_text || null,
              audio_url: audioUrl,
              duration_seconds: matchedSeg?.est_seconds || 45,
              scenes: [],
            }
          : null,
    };
  });

  const prepared = prepareLessonWhiteboards(
    { sections: sectionsWithAudio },
    { preserveExisting: true, upgradeExisting: true },
  );

  const existingVersions = Array.isArray(existingDoc?.versions)
    ? existingDoc.versions.map((v) =>
        v && typeof v === "object" ? { ...v, state: normalizeLessonState(v.state) } : v,
      )
    : [];
  const highestExistingNo = existingVersions.reduce(
    (max, v) => Math.max(max, Number(v?.version_no || 0)),
    0,
  );
  const versionNo =
    fallbackMeta.forceNextVersion && existingVersions.length
      ? highestExistingNo + 1
      : Number(aiLesson.current_version_no || highestExistingNo || 1);

  const state = normalizeLessonState(aiLesson.current_state);
  const existingSameVersion = existingVersions.find(
    (v) => v && Number(v.version_no) === versionNo,
  );
  const versionSegmentation =
    aiLesson.segmentation || existingSameVersion?.segmentation || null;
  const versionSegments =
    rawSegments.length > 0
      ? rawSegments
      : Array.isArray(existingSameVersion?.segments)
        ? existingSameVersion.segments
        : [];
  const nextVersion = {
    version_no: versionNo,
    state,
    title:
      content.title ||
      aiLesson.title ||
      spec.topic ||
      existingDoc?.topic ||
      "Untitled Lesson",
    introduction: Array.isArray(content.introduction)
      ? content.introduction
      : [],
    sections: prepared.sections || [],
    conclusion: Array.isArray(content.conclusion) ? content.conclusion : [],
    segments: versionSegments,
    segmentation: versionSegmentation,
    content: Object.keys(content).length
      ? content
      : existingSameVersion?.content || null,
    puzzles: Array.isArray(content.puzzles) ? content.puzzles : [],
    exercises: Array.isArray(content.exercises) ? content.exercises : [],
    validation_report:
      aiLesson.validation_report ||
      existingSameVersion?.validation_report ||
      null,
    teacher_feedback:
      fallbackMeta.teacher_feedback ??
      aiLesson.teacher_feedback ??
      null,
    created_at: new Date(),
  };

  const mergedVersions = [
    ...existingVersions.filter((v) => v && v.version_no !== versionNo),
    nextVersion,
  ].sort((a, b) => (a.version_no || 0) - (b.version_no || 0));

  const approvedVersionNo =
    aiLesson.approved_version_no ??
    (state === "APPROVED"
      ? versionNo
      : existingDoc?.approved_version_no ?? null);

  const doc = {
    ...(existingDoc ? { _id: existingDoc._id } : {}),
    lesson_id: lessonId,
    topic:
      spec.topic ||
      aiLesson.topic ||
      content.title ||
      existingDoc?.topic ||
      "Lesson",
    title:
      content.title ||
      aiLesson.title ||
      spec.topic ||
      existingDoc?.title ||
      "Lesson",
    programming_language:
      content.programming_language ||
      spec.programming_language ||
      aiLesson.programming_language ||
      existingDoc?.programming_language ||
      "Python",
    grade_level:
      content.grade_level ||
      spec.grade_level ||
      aiLesson.grade_level ||
      existingDoc?.grade_level ||
      "Grade 8",
    target_duration_minutes:
      content.target_duration_minutes ||
      spec.target_duration_minutes ||
      aiLesson.target_duration_minutes ||
      existingDoc?.target_duration_minutes ||
      15,
    course_id:
      aiLesson.course_id ??
      spec.course_id ??
      fallbackMeta.course_id ??
      existingDoc?.course_id ??
      null,
    module_id:
      aiLesson.module_id ??
      spec.module_id ??
      fallbackMeta.module_id ??
      existingDoc?.module_id ??
      null,
    created_by:
      existingDoc?.created_by ||
      fallbackMeta.created_by ||
      aiLesson.created_by ||
      spec.created_by ||
      null,
    status:
      existingDoc?.status ||
      (state === "APPROVED" ? "published" : "draft"),
    current_version_no: versionNo,
    approved_version_no: approvedVersionNo,
    current_state: state,
    versions: mergedVersions,
    spec: Object.keys(spec).length ? spec : existingDoc?.spec || null,
    content: Object.keys(content).length ? content : existingDoc?.content || null,
    segmentation: aiLesson.segmentation || existingDoc?.segmentation || null,
    validation_report:
      aiLesson.validation_report || existingDoc?.validation_report || null,
    ai_synced_at: new Date(),
  };

  return doc;
}

/** Ensure every returned lesson document carries consistent _id, lesson_id, and current_state fields. */
export function withClientLessonIds(doc) {
  if (!doc || typeof doc !== "object") return doc;
  const idStr = doc._id ? String(doc._id) : doc.lesson_id ? String(doc.lesson_id) : undefined;
  const lessonId = doc.lesson_id || idStr;
  const versions = Array.isArray(doc.versions) ? doc.versions : [];
  const currentVersion =
    versions.find((v) => v?.version_no === doc.current_version_no) ||
    versions[versions.length - 1];
  return {
    ...doc,
    ...(idStr ? { _id: doc._id || idStr } : {}),
    ...(lessonId ? { lesson_id: lessonId } : {}),
    current_state: normalizeLessonState(
      doc.current_state ||
        currentVersion?.state ||
        (doc.approved_version_no != null ? "APPROVED" : "AWAITING_REVIEW"),
    ),
    versions_count: doc.versions_count ?? (versions.length || 1),
  };
}
