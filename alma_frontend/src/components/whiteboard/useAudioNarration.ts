"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type AudioNarrationStatus =
  | "idle"
  | "loading"
  | "ready"
  | "playing"
  | "error"
  | "unavailable";

export type AudioTrackStage = "prefix" | "core" | "suffix";

export interface AudioTrack {
  stage: AudioTrackStage;
  url: string;
}

export interface AudioNarrationState {
  status: AudioNarrationStatus;
  error: string | null;
  volume: number;
  activeStage: AudioTrackStage | null;
  isSequenceActive: boolean;
  setVolume: (value: number) => void;
  retry: () => void;
}

function describeMediaError(audio: HTMLAudioElement): string {
  const code = audio.error?.code;
  if (code === MediaError.MEDIA_ERR_NETWORK) {
    return "Network error while loading AI voice audio. Check your connection and retry.";
  }
  if (code === MediaError.MEDIA_ERR_DECODE) {
    return "AI voice audio could not be decoded. Please retry.";
  }
  if (code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED) {
    return "AI voice audio file was not found or is not yet available on the server.";
  }
  return "Failed to load AI voice audio for this section.";
}

/**
 * Plays AI-generated lesson narration audio synchronized with the whiteboard clock.
 * Never falls back to browser-native SpeechSynthesis voices.
 */
export function useAudioNarration({
  url,
  tracks,
  elapsed,
  playing,
  enabled,
  speed,
  revision,
}: {
  url: string | null;
  tracks?: AudioTrack[];
  elapsed: number;
  playing: boolean;
  enabled: boolean;
  speed: number;
  revision: number;
}): AudioNarrationState {
  const effectiveTracks: AudioTrack[] =
    tracks && tracks.length > 0
      ? tracks
      : url
        ? [{ stage: "core", url }]
        : [];
  const tracksKey = effectiveTracks.map((t) => `${t.stage}:${t.url}`).join("|");

  const [trackState, setTrackState] = useState<{
    key: string;
    index: number;
    ended: boolean;
  }>({ key: tracksKey, index: 0, ended: false });

  const currentTrackIndex =
    trackState.key === tracksKey
      ? Math.min(trackState.index, Math.max(0, effectiveTracks.length - 1))
      : 0;
  const sequenceEnded = trackState.key === tracksKey ? trackState.ended : false;
  const activeTrack = effectiveTracks[currentTrackIndex] ?? null;
  const activeUrl = activeTrack?.url ?? null;
  const activeStage = activeTrack?.stage ?? null;
  const isMultiTrack = effectiveTracks.length > 1;

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const statusRef = useRef<AudioNarrationStatus>(activeUrl ? "loading" : "unavailable");
  const [status, setStatusState] = useState<AudioNarrationStatus>(
    activeUrl ? "loading" : "unavailable",
  );
  const [error, setError] = useState<string | null>(null);
  const [volume, setVolumeState] = useState(1);
  const [retryCount, setRetryCount] = useState(0);

  const setStatus = useCallback((next: AudioNarrationStatus) => {
    statusRef.current = next;
    setStatusState(next);
  }, []);

  const latest = useRef({
    elapsed,
    playing,
    enabled,
    speed,
    volume,
    isMultiTrack,
    currentTrackIndex,
    trackCount: effectiveTracks.length,
    tracksKey,
  });
  useEffect(() => {
    latest.current = {
      elapsed,
      playing,
      enabled,
      speed,
      volume,
      isMultiTrack,
      currentTrackIndex,
      trackCount: effectiveTracks.length,
      tracksKey,
    };
  });

  const setVolume = useCallback((next: number) => {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(next) ? next : 1));
    setVolumeState(clamped);
    if (audioRef.current) {
      audioRef.current.volume = clamped;
    }
  }, []);

  const retry = useCallback(() => {
    setError(null);
    setStatus(activeUrl ? "loading" : "unavailable");
    setRetryCount((c) => c + 1);
  }, [activeUrl, setStatus]);

  useEffect(() => {
    if (!activeUrl) {
      statusRef.current = "unavailable";
      return;
    }

    statusRef.current = "loading";
    const audio = new Audio(activeUrl);
    audio.preload = "auto";
    audio.volume = latest.current.volume;
    audio.playbackRate = latest.current.speed;
    audio.muted = !latest.current.enabled;
    audioRef.current = audio;

    const tryPlay = () => {
      if (!latest.current.playing || document.hidden) return;
      if (!audio.paused) return;
      void audio.play().catch((err: unknown) => {
        const domErr = err as { name?: string } | null;
        if (domErr?.name === "AbortError") return;
        if (domErr?.name === "NotAllowedError") {
          setStatus("ready");
          setError("Tap play to start AI voice audio.");
          return;
        }
        setStatus("error");
        setError(describeMediaError(audio));
      });
    };

    const handleLoadStart = () => {
      if (statusRef.current !== "playing") setStatus("loading");
    };

    queueMicrotask(() => {
      if (audioRef.current === audio && statusRef.current === "loading") {
        setStatus("loading");
        setError(null);
      }
    });

    const handleReady = () => {
      if (!latest.current.isMultiTrack && Number.isFinite(latest.current.elapsed)) {
        try {
          if (Math.abs(audio.currentTime - latest.current.elapsed) > 0.35) {
            audio.currentTime = latest.current.elapsed;
          }
        } catch {}
      }
      setError(null);
      if (latest.current.playing && !document.hidden) {
        tryPlay();
      } else {
        setStatus("ready");
      }
    };

    const handlePlaying = () => {
      setError(null);
      setStatus("playing");
    };

    const handlePause = () => {
      if (statusRef.current !== "error" && statusRef.current !== "unavailable") {
        setStatus("ready");
      }
    };

    const handleWaiting = () => {
      setStatus("loading");
    };

    const handleEnded = () => {
      const { currentTrackIndex: idx, trackCount, tracksKey: key } = latest.current;
      if (idx < trackCount - 1) {
        setTrackState({ key, index: idx + 1, ended: false });
      } else {
        setTrackState({ key, index: idx, ended: true });
        setStatus("ready");
      }
    };

    const handleError = () => {
      setStatus("error");
      setError(describeMediaError(audio));
    };

    const handleVisibility = () => {
      if (document.hidden) {
        audio.pause();
      } else if (latest.current.playing) {
        if (!latest.current.isMultiTrack) {
          try {
            audio.currentTime = latest.current.elapsed;
          } catch {}
        }
        tryPlay();
      }
    };

    audio.addEventListener("loadstart", handleLoadStart);
    audio.addEventListener("loadedmetadata", handleReady);
    audio.addEventListener("canplay", handleReady);
    audio.addEventListener("playing", handlePlaying);
    audio.addEventListener("pause", handlePause);
    audio.addEventListener("waiting", handleWaiting);
    audio.addEventListener("ended", handleEnded);
    audio.addEventListener("error", handleError);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      audio.pause();
      audio.removeEventListener("loadstart", handleLoadStart);
      audio.removeEventListener("loadedmetadata", handleReady);
      audio.removeEventListener("canplay", handleReady);
      audio.removeEventListener("playing", handlePlaying);
      audio.removeEventListener("pause", handlePause);
      audio.removeEventListener("waiting", handleWaiting);
      audio.removeEventListener("ended", handleEnded);
      audio.removeEventListener("error", handleError);
      document.removeEventListener("visibilitychange", handleVisibility);
      audio.removeAttribute("src");
      audio.load();
      audioRef.current = null;
    };
  }, [activeUrl, currentTrackIndex, tracksKey, retryCount, setStatus]);

  useEffect(() => {
    if (revision > 0 && latest.current.elapsed <= 0.1 && latest.current.isMultiTrack) {
      setTrackState({ key: tracksKey, index: 0, ended: false });
      if (audioRef.current) {
        try {
          audioRef.current.currentTime = 0;
        } catch {}
      }
    }
  }, [revision, tracksKey]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || statusRef.current === "error" || statusRef.current === "unavailable") return;
    audio.playbackRate = speed;
    audio.muted = !enabled;
    audio.volume = volume;
    if (
      !isMultiTrack &&
      audio.readyState >= 1 &&
      Math.abs(audio.currentTime - latest.current.elapsed) > 0.35
    ) {
      try {
        audio.currentTime = latest.current.elapsed;
      } catch {}
    }
    if (playing && !document.hidden) {
      // Wait for canplay if the audio has not buffered yet; handleReady will start playback.
      if (audio.readyState < 2) return;
      if (!audio.paused) return;
      void audio.play().catch((err: unknown) => {
        const domErr = err as { name?: string } | null;
        if (domErr?.name === "AbortError") return;
        if (domErr?.name === "NotAllowedError") {
          setStatus("ready");
          setError("Press play to enable AI voice audio.");
          return;
        }
        setStatus("error");
        setError(describeMediaError(audio));
      });
    } else {
      audio.pause();
    }
  }, [activeUrl, isMultiTrack, playing, enabled, speed, volume, revision, setStatus]);

  const isSequenceActive =
    Boolean(activeUrl) &&
    isMultiTrack &&
    !sequenceEnded &&
    status !== "error" &&
    status !== "unavailable";

  return {
    status: activeUrl ? status : "unavailable",
    error: activeUrl ? error : null,
    volume,
    activeStage,
    isSequenceActive,
    setVolume,
    retry,
  };
}
