"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { WhiteboardPart } from "@/types/Whiteboard.type";
import { audioToBoardTime, boardToAudioTime } from "@/utils/narrationTiming";

export type AudioNarrationStatus = "idle" | "loading" | "ready" | "playing" | "error" | "unavailable";
export type AudioTrackStage = "prefix" | "core" | "suffix";
export interface AudioTrack { stage: AudioTrackStage; url: string }
export interface AudioNarrationState {
  status: AudioNarrationStatus;
  error: string | null;
  volume: number;
  duration: number | undefined;
  activeStage: AudioTrackStage | null;
  isSequenceActive: boolean;
  clockTime: () => number | null;
  isHeld: () => boolean;
  setVolume: (value: number) => void;
  retry: () => void;
}

function mediaError(audio: HTMLAudioElement) {
  if (audio.error?.code === 2) return "Voice audio could not load. Check your connection and retry.";
  if (audio.error?.code === 3) return "Voice audio could not be decoded. Please retry.";
  return "Voice audio is unavailable. You can continue with the written explanation.";
}

/** Narration drives the board, including buffering, seeks, and personalized bookends. */
export function useAudioNarration({ url, tracks, part, elapsed, playing, enabled, speed, revision, restartFromBeginning = false }: {
  url: string | null; tracks?: AudioTrack[]; part: WhiteboardPart; elapsed: number;
  playing: boolean; enabled: boolean; speed: number; revision: number;
  restartFromBeginning?: boolean;
}): AudioNarrationState {
  const provided = tracks?.filter((track) => track.url && ["prefix", "core", "suffix"].includes(track.stage)) || [];
  const effectiveTracks: AudioTrack[] = provided.some((track) => track.stage === "core") ? provided : url ? [{ stage: "core", url }] : [];
  const tracksKey = effectiveTracks.map((track) => `${track.stage}:${track.url}`).join("|");
  const [sequence, setSequence] = useState({ key: tracksKey, index: 0, ended: false });
  const index = sequence.key === tracksKey ? Math.min(sequence.index, Math.max(0, effectiveTracks.length - 1)) : 0;
  const ended = sequence.key === tracksKey && sequence.ended;
  const active = effectiveTracks[index];
  const [status, setStatusState] = useState<AudioNarrationStatus>(active ? "loading" : "unavailable");
  const [error, setError] = useState<string | null>(null);
  const [volume, setVolumeState] = useState(1);
  const [duration, setDuration] = useState<number>();
  const [retryCount, setRetryCount] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const statusRef = useRef<AudioNarrationStatus>(status);
  const appliedSeek = useRef("");
  const latest = useRef({ part, elapsed, playing, enabled, speed, volume, revision, tracksKey, effectiveTracks, index, ended });
  useEffect(() => { latest.current = { part, elapsed, playing, enabled, speed, volume, revision, tracksKey, effectiveTracks, index, ended }; });
  const setStatus = useCallback((value: AudioNarrationStatus) => { statusRef.current = value; setStatusState(value); }, []);

  const clockTime = useCallback(() => {
    const current = latest.current, audio = audioRef.current;
    if (!audio || ["error", "unavailable"].includes(statusRef.current)) return null;
    if (current.ended) return current.part.duration_seconds;
    const stage = current.effectiveTracks[current.index]?.stage;
    if (stage === "prefix") return 0;
    if (stage === "suffix") return current.part.duration_seconds - 0.001;
    if (audio.readyState < 2 || statusRef.current === "loading" || appliedSeek.current !== `${current.tracksKey}:${current.revision}`) return current.elapsed;
    if (audio.ended) return current.index + 1 < current.effectiveTracks.length ? current.part.duration_seconds - 0.001 : current.part.duration_seconds;
    return audioToBoardTime(audio.currentTime, current.part, audio.duration);
  }, []);
  const isHeld = useCallback(() => {
    const current = latest.current, audio = audioRef.current;
    if (!audio || current.ended || ["error", "unavailable"].includes(statusRef.current)) return false;
    const stage = current.effectiveTracks[current.index]?.stage;
    return stage !== "core" || audio.readyState < 2 || statusRef.current === "loading" || appliedSeek.current !== `${current.tracksKey}:${current.revision}` || (audio.ended && current.index + 1 < current.effectiveTracks.length);
  }, []);

  const setVolume = useCallback((value: number) => {
    const next = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1;
    setVolumeState(next);
    if (audioRef.current) audioRef.current.volume = next;
  }, []);
  const retry = useCallback(() => { appliedSeek.current = ""; setRetryCount((value) => value + 1); }, []);

  useEffect(() => {
    if (!active?.url) return;
    let disposed = false;
    const audio = new Audio(active.url);
    audio.preload = "auto";
    audio.volume = latest.current.volume;
    audio.playbackRate = latest.current.speed;
    audio.muted = !latest.current.enabled;
    audioRef.current = audio;
    statusRef.current = "loading";
    let loadingStarted = performance.now(), lastProgress = performance.now(), lastPosition = 0;
    queueMicrotask(() => { if (!disposed) { setStatus("loading"); setError(null); } });
    const playCurrent = () => {
      if (disposed || !latest.current.playing || document.hidden || !audio.paused || audio.readyState < 2) return;
      void audio.play().catch((reason: unknown) => {
        if (disposed || (reason as { name?: string })?.name === "AbortError") return;
        setStatus("error");
        setError((reason as { name?: string })?.name === "NotAllowedError" ? "Press play again to enable voice audio." : mediaError(audio));
      });
    };
    const applySeek = () => {
      const current = latest.current;
      if (current.effectiveTracks[current.index]?.stage !== "core" || audio.readyState < 1) return;
      const marker = `${current.tracksKey}:${current.revision}`;
      if (appliedSeek.current === marker) return;
      try { audio.currentTime = boardToAudioTime(current.elapsed, current.part, audio.duration); appliedSeek.current = marker; } catch { /* Metadata will retry once the track can seek. */ }
    };
    const ready = () => {
      if (disposed) return;
      if (active.stage === "core" && Number.isFinite(audio.duration)) setDuration(audio.duration);
      applySeek();
      if (audio.readyState >= 2) { loadingStarted = 0; setError(null); setStatus(audio.paused ? "ready" : "playing"); playCurrent(); }
    };
    const handlePlaying = () => { if (!disposed) { loadingStarted = 0; lastProgress = performance.now(); lastPosition = audio.currentTime; setError(null); setStatus("playing"); } };
    const handleWaiting = () => { if (!disposed) { if (statusRef.current !== "loading") loadingStarted = performance.now(); setStatus("loading"); } };
    const handlePause = () => { if (!disposed && statusRef.current !== "error" && statusRef.current !== "loading") setStatus("ready"); };
    const handleEnded = () => {
      if (disposed) return;
      const current = latest.current;
      if (current.index + 1 < current.effectiveTracks.length) setSequence({ key: current.tracksKey, index: current.index + 1, ended: false });
      else { setSequence({ key: current.tracksKey, index: current.index, ended: true }); setStatus("ready"); }
    };
    const handleError = () => { if (!disposed) { setStatus("error"); setError(mediaError(audio)); } };
    const visibility = () => { if (document.hidden) audio.pause(); else playCurrent(); };
    audio.addEventListener("loadedmetadata", ready); audio.addEventListener("canplay", ready); audio.addEventListener("seeked", ready);
    audio.addEventListener("playing", handlePlaying); audio.addEventListener("waiting", handleWaiting); audio.addEventListener("stalled", handleWaiting);
    audio.addEventListener("pause", handlePause); audio.addEventListener("ended", handleEnded); audio.addEventListener("error", handleError);
    document.addEventListener("visibilitychange", visibility);
    const watchdog = setInterval(() => {
      if (disposed || document.hidden) return;
      const now = performance.now();
      if (statusRef.current === "loading" && loadingStarted && now - loadingStarted > 20000) {
        setStatus("error"); setError("Voice audio is taking too long. Retry it or continue with the written explanation."); audio.pause();
      } else if (latest.current.playing && !audio.paused && !audio.ended && audio.readyState >= 2 && statusRef.current !== "loading" && statusRef.current !== "error") {
        if (Math.abs(audio.currentTime - lastPosition) > 0.005) { lastPosition = audio.currentTime; lastProgress = now; }
        else if (now - lastProgress > 10000) { setStatus("error"); setError("Voice playback stalled. Retry it or continue with the written explanation."); audio.pause(); }
      } else {
        lastPosition = audio.currentTime; lastProgress = now;
      }
    }, 1000);
    audio.load();
    return () => {
      disposed = true; clearInterval(watchdog);
      document.removeEventListener("visibilitychange", visibility);
      audio.removeEventListener("loadedmetadata", ready); audio.removeEventListener("canplay", ready); audio.removeEventListener("seeked", ready);
      audio.removeEventListener("playing", handlePlaying); audio.removeEventListener("waiting", handleWaiting); audio.removeEventListener("stalled", handleWaiting);
      audio.removeEventListener("pause", handlePause); audio.removeEventListener("ended", handleEnded); audio.removeEventListener("error", handleError);
      audio.pause(); audio.removeAttribute("src"); audio.load();
      if (audioRef.current === audio) audioRef.current = null;
    };
  }, [active?.url, active?.stage, tracksKey, index, retryCount, setStatus]);

  useEffect(() => {
    const current = latest.current;
    if (!current.effectiveTracks.length) return;
    const target = revision > 0 && restartFromBeginning ? 0 : current.effectiveTracks.findIndex((track) => track.stage === "core");
    const marker = `${tracksKey}:${revision}`;
    if (appliedSeek.current === marker) return;
    if (target >= 0 && target !== index && (revision > 0 || elapsed > 0.05)) { queueMicrotask(() => setSequence({ key: tracksKey, index: target, ended: false })); return; }
    const audio = audioRef.current;
    if (!audio || audio.readyState < 1) return;
    if (ended) queueMicrotask(() => setSequence({ key: tracksKey, index, ended: false }));
    try { audio.currentTime = active?.stage === "core" ? boardToAudioTime(elapsed, part, audio.duration) : 0; appliedSeek.current = marker; } catch {}
  }, [revision, tracksKey, index, active?.stage, ended, elapsed, part, restartFromBeginning]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = volume; audio.muted = !enabled; audio.playbackRate = speed;
    if (!playing || document.hidden) { audio.pause(); return; }
    if (statusRef.current === "error" || audio.readyState < 2 || !audio.paused || ended) return;
    void audio.play().catch((reason: unknown) => {
      if ((reason as { name?: string })?.name === "AbortError") return;
      setStatus("error"); setError("Press play again to enable voice audio.");
    });
  }, [playing, enabled, volume, speed, revision, tracksKey, index, ended, setStatus]);

  return { status: active ? status : "unavailable", error: active ? error : null, volume, duration,
    activeStage: active?.stage || null, isSequenceActive: Boolean(active) && !ended && status !== "error",
    clockTime, isHeld, setVolume, retry };
}
