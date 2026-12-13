import type { AudioTiming, NarrationCue, WhiteboardPart } from "@/types/Whiteboard.type";

const record = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const plain = (value: string) => value.replace(/\s+/g, " ").trim();

/** Invalid provider timing is ignored; the original lesson and estimated timing remain playable. */
export function normalizeAudioTiming(raw: unknown): AudioTiming | null {
  if (!record(raw) || !finite(raw.duration_seconds) || raw.duration_seconds <= 0 || raw.duration_seconds > 7200 || !Array.isArray(raw.cues) || raw.cues.length === 0 || raw.cues.length > 500) return null;
  const cues: NarrationCue[] = [];
  let previousEnd = 0;
  for (const item of raw.cues) {
    if (!record(item) || !finite(item.start_seconds) || !finite(item.end_seconds) || item.start_seconds < previousEnd - 0.02 || item.start_seconds < 0 || item.end_seconds <= item.start_seconds || item.end_seconds > raw.duration_seconds + 0.05) return null;
    const words: NonNullable<NarrationCue["words"]> = [];
    let lastWordEnd = item.start_seconds;
    if (Array.isArray(item.words) && item.words.length <= 300) {
      for (const word of item.words) {
        if (!record(word) || typeof word.text !== "string" || !finite(word.start_seconds) || !finite(word.end_seconds) || word.start_seconds < lastWordEnd - 0.02 || word.start_seconds < item.start_seconds || word.end_seconds <= word.start_seconds || word.end_seconds > item.end_seconds + 0.02) { words.length = 0; break; }
        words.push({ text: word.text, start_seconds: word.start_seconds, end_seconds: word.end_seconds });
        lastWordEnd = word.end_seconds;
      }
    }
    cues.push({ start_seconds: item.start_seconds, end_seconds: item.end_seconds, ...(typeof item.scene_id === "string" ? { scene_id: item.scene_id } : {}), ...(typeof item.text === "string" ? { text: item.text } : {}), ...(words.length ? { words } : {}) });
    previousEnd = item.end_seconds;
  }
  return { version: 1, duration_seconds: raw.duration_seconds, cues };
}

type Anchor = { audio: number; board: number };
const anchorCache = new WeakMap<WhiteboardPart, Map<number, Anchor[]>>();

export function narrationAnchors(part: WhiteboardPart, actualDuration?: number): Anchor[] {
  const duration = actualDuration && Number.isFinite(actualDuration) && actualDuration > 0 ? actualDuration : part.audio_timing?.duration_seconds || part.duration_seconds;
  const cached = anchorCache.get(part)?.get(duration);
  if (cached) return cached;
  const captions = part.scenes.filter((scene) => scene.action_type === "draw_caption");
  const anchors: Anchor[] = [{ audio: 0, board: 0 }];
  if (part.audio_timing) {
    const scale = duration / part.audio_timing.duration_seconds;
    let lastCaption = -1;
    for (const cue of part.audio_timing.cues) {
      const index = captions.findIndex((caption, i) => i > lastCaption && (cue.scene_id === caption.id || (!cue.scene_id && cue.text && plain(cue.text) === plain(String(caption.payload.content || "")))));
      if (index < 0) continue;
      lastCaption = index;
      const caption = captions[index];
      const end = Math.max(caption.time_offset, (captions[index + 1]?.time_offset || part.duration_seconds) - 0.02);
      anchors.push({ audio: cue.start_seconds * scale, board: caption.time_offset }, { audio: cue.end_seconds * scale, board: end });
    }
  }
  anchors.push({ audio: duration, board: part.duration_seconds });
  const result: Anchor[] = [];
  for (const anchor of anchors.sort((a, b) => a.audio - b.audio)) {
    if (anchor.audio > duration + 0.01 || anchor.board > part.duration_seconds || (result.length && anchor.board < result[result.length - 1].board)) continue;
    if (result.length && Math.abs(anchor.audio - result[result.length - 1].audio) < 0.00001) result[result.length - 1] = anchor;
    else result.push(anchor);
  }
  const entries = anchorCache.get(part) || new Map<number, Anchor[]>();
  entries.set(duration, result);
  anchorCache.set(part, entries);
  return result;
}

function interpolate(value: number, anchors: Anchor[], from: "audio" | "board", to: "audio" | "board") {
  const last = anchors[anchors.length - 1];
  if (!last || !Number.isFinite(value)) return 0;
  if (value <= anchors[0][from]) return anchors[0][to];
  for (let index = 1; index < anchors.length; index++) {
    const right = anchors[index], left = anchors[index - 1];
    if (value <= right[from]) {
      const span = right[from] - left[from];
      return span > 0 ? left[to] + (value - left[from]) / span * (right[to] - left[to]) : right[to];
    }
  }
  return last[to];
}

export function audioToBoardTime(time: number, part: WhiteboardPart, duration?: number) {
  return interpolate(time, narrationAnchors(part, duration), "audio", "board");
}
export function boardToAudioTime(time: number, part: WhiteboardPart, duration?: number) {
  return interpolate(time, narrationAnchors(part, duration), "board", "audio");
}
export function captionWordStarts(part: WhiteboardPart, sceneId: string, duration?: number): number[] | null {
  const caption = part.scenes.find((scene) => scene.id === sceneId);
  const cue = part.audio_timing?.cues.find((item) => item.scene_id === sceneId || (!item.scene_id && item.text && plain(item.text) === plain(String(caption?.payload.content || ""))));
  const words = String(caption?.payload.content || "").trim().split(/\s+/);
  if (!cue?.words || cue.words.length !== words.length || cue.words.some((word, index) => plain(word.text) !== words[index])) return null;
  const scale = duration && part.audio_timing ? duration / part.audio_timing.duration_seconds : 1;
  return cue.words.map((word) => audioToBoardTime(word.start_seconds * scale, part, duration));
}
