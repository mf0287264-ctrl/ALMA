/** Validate optional provider alignment without mutating a saved storyboard. */
export function normalizeNarrationTiming(raw) {
  const finite = (value) => typeof value === "number" && Number.isFinite(value);
  if (!raw || !finite(raw.duration_seconds) || raw.duration_seconds <= 0 || raw.duration_seconds > 7200 || !Array.isArray(raw.cues) || !raw.cues.length || raw.cues.length > 500) return null;
  const cues = [];
  let lastEnd = 0;
  for (const cue of raw.cues) {
    if (!cue || !finite(cue.start_seconds) || !finite(cue.end_seconds) || cue.start_seconds < lastEnd - 0.02 || cue.start_seconds < 0 || cue.end_seconds <= cue.start_seconds || cue.end_seconds > raw.duration_seconds + 0.05) return null;
    const words = [];
    let lastWord = cue.start_seconds;
    for (const word of Array.isArray(cue.words) && cue.words.length <= 300 ? cue.words : []) {
      if (!word || typeof word.text !== "string" || !finite(word.start_seconds) || !finite(word.end_seconds) || word.start_seconds < lastWord - 0.02 || word.start_seconds < cue.start_seconds || word.end_seconds <= word.start_seconds || word.end_seconds > cue.end_seconds + 0.02) { words.length = 0; break; }
      words.push({ text: word.text, start_seconds: word.start_seconds, end_seconds: word.end_seconds });
      lastWord = word.end_seconds;
    }
    cues.push({ start_seconds: cue.start_seconds, end_seconds: cue.end_seconds, ...(typeof cue.scene_id === "string" ? { scene_id: cue.scene_id } : {}), ...(typeof cue.text === "string" ? { text: cue.text } : {}), ...(words.length ? { words } : {}) });
    lastEnd = cue.end_seconds;
  }
  return { version: 1, duration_seconds: raw.duration_seconds, cues };
}
