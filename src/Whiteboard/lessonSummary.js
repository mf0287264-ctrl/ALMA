export function activeLessonVersion(lesson) {
  const versions = (lesson.versions || []).filter(Boolean);
  return (
    (lesson.approved_version_no != null
      ? versions.find(
          (version) => version.version_no === lesson.approved_version_no,
        )
      : null) ??
    (lesson.current_version_no != null
      ? versions.find(
          (version) => version.version_no === lesson.current_version_no,
        )
      : null) ??
    versions
      .filter((version) => version.state === "APPROVED")
      .sort((a, b) => (b.version_no || 0) - (a.version_no || 0))[0] ??
    [...versions].sort((a, b) => (b.version_no || 0) - (a.version_no || 0))[0]
  );
}

/** The list reports content that is playable or will be compiled when the lesson is opened. */
function canShowWhiteboard(section) {
  const board = section.whiteboard;
  return Boolean(
    board?.scenes?.length ||
    board?.visual_sequence?.length ||
    board?.parts?.some((part) => part.scenes?.length) ||
    board?.plan?.beats?.length ||
    section.whiteboard_plan?.beats?.length ||
    section.board?.length ||
    section.blocks?.some(
      (block) =>
        block?.text?.trim() || block?.code?.trim() || block?.items?.length,
    ),
  );
}

/** My Lessons needs metadata, not every scene in every lesson. */
export function lessonSummary(lesson) {
  const {
    versions,
    sections: rootSections,
    blocks,
    whiteboard,
    ...metadata
  } = lesson;
  const sections =
    activeLessonVersion(lesson)?.sections ??
    rootSections ??
    (blocks?.length || whiteboard ? [lesson] : []);
  return {
    ...metadata,
    version_no:
      activeLessonVersion(lesson)?.version_no ?? lesson.current_version_no ?? 1,
    section_count: sections.length,
    has_whiteboard: sections.some(canShowWhiteboard),
  };
}

/** Keep explicit unpublished drafts out of the student library; preserve legacy unversioned content. */
export function isPublishedLesson(lesson) {
  if (['draft', 'archived', 'rejected'].includes(lesson.status)) return false;
  // A teacher publishing a lesson is the explicit release decision.
  if (lesson.status === 'published') return true;
  const versions = lesson.versions;
  return (
    !Array.isArray(versions) ||
    !versions.length ||
    versions.some((version) => version?.state === "APPROVED") ||
    versions.every((version) => !version?.state)
  );
}

export const VISIBILITY_KEYS = ['introduction', 'explanations', 'examples', 'whiteboard', 'checkpoints', 'exercises', 'conclusion'];

export function normalizeVisibility(input = {}) {
  const out = {};
  for (const key of VISIBILITY_KEYS) out[key] = input?.[key] === false ? false : true;
  return out;
}

const EXPLANATION_TYPES = new Set(['paragraph', 'list', 'callout']);

/** Remove the content a teacher disabled. Pure; never mutates the stored lesson. */
export function applyStudentVisibility(content, visibility) {
  const v = normalizeVisibility(visibility);
  const keepBlock = (block) =>
    block?.type === 'code' ? v.examples : EXPLANATION_TYPES.has(block?.type) ? v.explanations : true;
  const sections = (content.sections || [])
    .filter((section) => section?.hidden !== true)
    .map((section) => {
      const next = { ...section, blocks: (section.blocks || []).filter(keepBlock) };
      if (!v.whiteboard) next.whiteboard = null;
      if (!v.checkpoints) { next.diagnostic_check = null; next.remediation_blocks = []; }
      return next;
    });
  return {
    ...content,
    introduction: v.introduction ? content.introduction : [],
    conclusion: v.conclusion ? content.conclusion : [],
    sections,
    ...(v.exercises ? {} : { exercises: [], puzzles: [] }),
  };
}

function hasVisibilityRules(lesson) {
  if (lesson.student_visibility && VISIBILITY_KEYS.some((k) => lesson.student_visibility[k] === false)) return true;
  const anyHidden = (sections) => (sections || []).some((s) => s?.hidden === true);
  return anyHidden(lesson.sections) || (lesson.versions || []).some((ver) => anyHidden(ver?.sections));
}

/** Students receive approved content only, including when a newer draft exists, minus anything the teacher hid. */
export function publishedLessonDocument(lesson) {
  let result = lesson;
  if (Array.isArray(lesson.versions) && lesson.versions.some(v => v?.state)) {
    const approved = lesson.versions.filter(v => v?.state === 'APPROVED');
    const version = approved.find(v => v.version_no === lesson.approved_version_no) || approved.sort((a, b) => b.version_no - a.version_no)[0];
    // A teacher-published lesson without an approved version serves its current version.
    const fallback = !version && lesson.status === 'published'
      ? lesson.versions.find(v => v.version_no === lesson.current_version_no) || lesson.versions.at(-1)
      : version;
    result = { ...lesson, versions: fallback ? [fallback] : [], current_version_no: fallback?.version_no, approved_version_no: fallback?.version_no, sections: undefined, blocks: undefined, whiteboard: undefined };
  }
  if (!hasVisibilityRules(lesson)) return result;
  if (Array.isArray(result.versions) && result.versions.length)
    return { ...result, versions: result.versions.map((ver) => applyStudentVisibility(ver, lesson.student_visibility)) };
  if (result.sections) return { ...result, ...applyStudentVisibility(result, lesson.student_visibility) };
  return result;
}
