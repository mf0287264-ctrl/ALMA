import type {
  LessonSection,
  PlayerLesson,
  SpeechSegment,
  StudentVisibility,
} from "@/types/Lesson.type";
import { stripWhiteboardMarkdown } from "@/utils/toWhiteboardPart";

export function pickFigureIcon(text: string): string {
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
export function getSegmentsForSection(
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
      .filter((s) =>
        /^(conclusion|summary|next steps|wrap up)/i.test(
          normalizeTopicKey(s.topic_title || s.title),
        ),
      )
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

export function buildSyncedBoard(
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
    Math.max(12, Math.round(cleanNarration.split(/\s+/).filter(Boolean).length / 2.5 + 2)) ||
    Number(rawBoard.duration_seconds) ||
    35;

  const firstCodeBlock = section.blocks?.find(
    (b) => b.type === "code" && typeof b.code === "string" && b.code.trim(),
  );
  const segmentMentionsCode =
    Boolean(activeSegment?.attached_code?.trim()) ||
    /\b(code|line by line|print|range\(|for |def |list called|indent|syntax|loop statement|execute)/i.test(
      cleanNarration,
    );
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

  const headingTitle = stripWhiteboardMarkdown(
    activeSegment?.title || section.title || lesson.topic,
  );
  const partBadge =
    totalParts > 1
      ? `Part ${partIndex + 1} of ${totalParts} · ${lesson.programming_language || "Lesson"}`
      : lesson.programming_language || "Lesson";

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
    scenes.push({
      id: `ai-icon-${index}-${partIndex}`,
      time_offset: 0,
      action_type: "draw_object",
      payload: {
        object_type: pickFigureIcon(
          `${headingTitle} ${section.purpose || ""} ${cleanNarration.slice(0, 160)}`,
        ),
        position: [352, 122],
        size: [92, 92],
      },
    });

    const summaryText = stripWhiteboardMarkdown(
      callout
        ? `${callout.label}: ${callout.text}`
        : section.purpose || aiSentences[0] || headingTitle,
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
            label:
              summaryText.length > 145
                ? `${summaryText.slice(0, 144).trimEnd()}…`
                : summaryText,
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

/** Mirror backend student visibility filtering for the Teacher "Student Preview" mode. */
export function filterLessonForStudentPreview(
  playerLesson: PlayerLesson,
  visibility?: Partial<StudentVisibility>,
): PlayerLesson {
  const vis: StudentVisibility = {
    introduction: visibility?.introduction !== false,
    explanations: visibility?.explanations !== false,
    examples: visibility?.examples !== false,
    whiteboard: visibility?.whiteboard !== false,
    checkpoints: visibility?.checkpoints !== false,
    exercises: visibility?.exercises !== false,
    conclusion: visibility?.conclusion !== false,
  };

  const visibleSections = playerLesson.sections
    .filter((sec) => !sec.hidden)
    .map((sec) => {
      const blocks = (sec.blocks || []).filter((b) => {
        if (b.type === "code") return vis.examples;
        return vis.explanations;
      });
      return {
        ...sec,
        blocks,
        whiteboard: vis.whiteboard ? sec.whiteboard : null,
        diagnostic_check: vis.checkpoints ? sec.diagnostic_check : null,
      };
    });

  return {
    ...playerLesson,
    introduction: vis.introduction ? playerLesson.introduction : [],
    conclusion: vis.conclusion ? playerLesson.conclusion : [],
    sections: visibleSections,
  };
}
