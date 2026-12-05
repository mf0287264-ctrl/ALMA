"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type AudioNarrationStatus =
  | "idle"
  | "loading"
  | "ready"
  | "playing"
  | "error"
  | "unavailable";

export interface AudioNarrationState {
  status: AudioNarrationStatus;
  error: string | null;
  volume: number;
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
  elapsed,
  playing,
  enabled,
  speed,
  revision,
}: {
  url: string | null;
  elapsed: number;
  playing: boolean;
  enabled: boolean;
  speed: number;
  revision: number;
}): AudioNarrationState {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const statusRef = useRef<AudioNarrationStatus>(url ? "loading" : "unavailable");
  const [status, setStatusState] = useState<AudioNarrationStatus>(
    url ? "loading" : "unavailable",
  );
  const [error, setError] = useState<string | null>(null);
  const [volume, setVolumeState] = useState(1);
  const [retryCount, setRetryCount] = useState(0);

  const setStatus = useCallback((next: AudioNarrationStatus) => {
    statusRef.current = next;
    setStatusState(next);
  }, []);

  const latest = useRef({ elapsed, playing, enabled, speed, volume });
  useEffect(() => {
    latest.current = { elapsed, playing, enabled, speed, volume };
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
    setStatus(url ? "loading" : "unavailable");
    setRetryCount((c) => c + 1);
  }, [url, setStatus]);

  useEffect(() => {
    if (!url) {
      setStatus("unavailable");
      setError(null);
      return;
    }

    setStatus("loading");
    setError(null);

    const audio = new Audio(url);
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

    const handleReady = () => {
      if (Number.isFinite(latest.current.elapsed)) {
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

    const handleError = () => {
      setStatus("error");
      setError(describeMediaError(audio));
    };

    const handleVisibility = () => {
      if (document.hidden) {
        audio.pause();
      } else if (latest.current.playing) {
        try {
          audio.currentTime = latest.current.elapsed;
        } catch {}
        tryPlay();
      }
    };

    audio.addEventListener("loadstart", handleLoadStart);
    audio.addEventListener("loadedmetadata", handleReady);
    audio.addEventListener("canplay", handleReady);
    audio.addEventListener("playing", handlePlaying);
    audio.addEventListener("pause", handlePause);
    audio.addEventListener("waiting", handleWaiting);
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
      audio.removeEventListener("error", handleError);
      document.removeEventListener("visibilitychange", handleVisibility);
      audio.removeAttribute("src");
      audio.load();
      audioRef.current = null;
    };
  }, [url, retryCount, setStatus]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || statusRef.current === "error" || statusRef.current === "unavailable") return;
    audio.playbackRate = speed;
    audio.muted = !enabled;
    audio.volume = volume;
    if (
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
  }, [url, playing, enabled, speed, volume, revision, setStatus]);

  return { status, error, volume, setVolume, retry };
}
