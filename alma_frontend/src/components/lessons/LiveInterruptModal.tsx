"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Mic, MicOff, PhoneOff, Send, Volume2, X } from "lucide-react";
import MangoIcon from "@/components/MangoIcon";
import api from "@/services/api";

interface LiveTurn {
  student_text: string;
  alma_text: string;
}

interface LiveInterruptModalProps {
  lessonId: string;
  sessionId: string | null;
  studentId: string;
  segmentOrder: number;
  sectionOrder: number;
  pausedAtSeconds?: number;
  onArchetypeDetected?: (archetype: string) => void;
  onClose: () => void;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToInt16(base64: string): Int16Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer);
}

export default function LiveInterruptModal({
  lessonId,
  sessionId,
  studentId,
  segmentOrder,
  sectionOrder,
  pausedAtSeconds = 0,
  onArchetypeDetected,
  onClose,
}: LiveInterruptModalProps) {
  const [status, setStatus] = useState<"connecting" | "connected" | "error">("connecting");
  const [errorMsg, setErrorMsg] = useState("");
  const [micActive, setMicActive] = useState(false);
  const [turns, setTurns] = useState<LiveTurn[]>([]);
  const [textInput, setTextInput] = useState("");
  const [liveCaption, setLiveCaption] = useState("");
  const [ending, setEnding] = useState(false);
  const [archetype, setArchetype] = useState<string | null>(null);
  const onArchetypeRef = useRef(onArchetypeDetected);
  useEffect(() => {
    onArchetypeRef.current = onArchetypeDetected;
  }, [onArchetypeDetected]);

  const wsRef = useRef<WebSocket | null>(null);
  const interruptIdRef = useRef<string | null>(null);
  const startedAtRef = useRef<number>(Date.now());
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const nextPlayTimeRef = useRef<number>(0);
  const pendingStudentTextRef = useRef<string>("");
  const pendingAlmaTextRef = useRef<string>("");

  useEffect(() => {
    let cancelled = false;

    async function connectLive() {
      try {
        const res = await api.post(
          `/runtime/lessons/${encodeURIComponent(lessonId)}/live-interrupt/start`,
          {
            session_id: sessionId,
            student_id: studentId || "me",
            current_segment_order: segmentOrder,
            current_section_order: sectionOrder,
            paused_at_seconds: pausedAtSeconds,
            voice_name: "Kore",
          },
        );
        if (cancelled) return;
        const data = res.data?.data || res.data;
        interruptIdRef.current = data.interrupt_id || null;
        const detectedArchetype =
          typeof data?.memory_summary?.archetype === "string" && data.memory_summary.archetype.trim()
            ? data.memory_summary.archetype.trim()
            : null;
        if (detectedArchetype) {
          setArchetype(detectedArchetype);
          onArchetypeRef.current?.(detectedArchetype);
        }

        let wsUrl: string = data.ws_url;
        if (data.ephemeral_token && !wsUrl.includes("access_token=") && !wsUrl.includes("key=")) {
          const sep = wsUrl.includes("?") ? "&" : "?";
          wsUrl = `${wsUrl}${sep}access_token=${encodeURIComponent(data.ephemeral_token)}`;
        }

        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onopen = () => {
          if (cancelled) return;
          if (data.client_setup_payload) {
            ws.send(JSON.stringify(data.client_setup_payload));
          }
          setStatus("connected");
        };

        ws.onmessage = async (event) => {
          try {
            const raw = typeof event.data === "string" ? event.data : await (event.data as Blob).text();
            const msg = JSON.parse(raw);
            const serverContent = msg.serverContent;
            if (!serverContent) return;

            if (serverContent.inputTranscription?.text) {
              pendingStudentTextRef.current += serverContent.inputTranscription.text;
            }
            if (serverContent.outputTranscription?.text) {
              pendingAlmaTextRef.current += serverContent.outputTranscription.text;
              setLiveCaption(pendingAlmaTextRef.current);
            }

            const parts = serverContent.modelTurn?.parts || [];
            for (const part of parts) {
              if (part.text) {
                pendingAlmaTextRef.current += part.text;
                setLiveCaption(pendingAlmaTextRef.current);
              }
              if (part.inlineData?.data && part.inlineData?.mimeType?.startsWith("audio/pcm")) {
                playPcmChunk(part.inlineData.data);
              }
            }

            if (serverContent.turnComplete) {
              const sText = pendingStudentTextRef.current.trim();
              const aText = pendingAlmaTextRef.current.trim();
              if (sText || aText) {
                setTurns((prev) => [...prev, { student_text: sText, alma_text: aText }]);
              }
              pendingStudentTextRef.current = "";
              pendingAlmaTextRef.current = "";
            }
          } catch {}
        };

        ws.onerror = () => {
          if (!cancelled) {
            setStatus("error");
            setErrorMsg("Live voice connection encountered an error.");
          }
        };

        ws.onclose = () => {
          stopMic();
        };
      } catch {
        if (!cancelled) {
          setStatus("error");
          setErrorMsg("Could not start Gemini Live voice session. Ensure AI backend is configured with a Gemini Live key.");
        }
      }
    }

    void connectLive();

    return () => {
      cancelled = true;
      stopMic();
      try {
        wsRef.current?.close();
      } catch {}
      try {
        void audioCtxRef.current?.close();
      } catch {}
    };
  }, [lessonId, sessionId, studentId, segmentOrder, sectionOrder, pausedAtSeconds]);

  function ensureAudioContext(sampleRate = 24000) {
    if (!audioCtxRef.current) {
      audioCtxRef.current = new AudioContext({ sampleRate });
      nextPlayTimeRef.current = audioCtxRef.current.currentTime;
    }
    return audioCtxRef.current;
  }

  function playPcmChunk(base64Pcm: string) {
    try {
      const ctx = ensureAudioContext(24000);
      const int16 = base64ToInt16(base64Pcm);
      const float32 = new Float32Array(int16.length);
      for (let i = 0; i < int16.length; i++) {
        float32[i] = int16[i] / 32768;
      }
      const buffer = ctx.createBuffer(1, float32.length, 24000);
      buffer.copyToChannel(float32, 0);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      const now = ctx.currentTime;
      if (nextPlayTimeRef.current < now) nextPlayTimeRef.current = now;
      source.start(nextPlayTimeRef.current);
      nextPlayTimeRef.current += buffer.duration;
    } catch {}
  }

  async function toggleMic() {
    if (micActive) {
      stopMic();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { sampleRate: 16000, channelCount: 1, echoCancellation: true },
      });
      micStreamRef.current = stream;
      const ctx = new AudioContext({ sampleRate: 16000 });
      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      processor.onaudioprocess = (e) => {
        if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
        const input = e.inputBuffer.getChannelData(0);
        const pcm16 = new Int16Array(input.length);
        for (let i = 0; i < input.length; i++) {
          const s = Math.max(-1, Math.min(1, input[i]));
          pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
        }
        wsRef.current.send(
          JSON.stringify({
            realtimeInput: {
              mediaChunks: [
                {
                  mimeType: "audio/pcm;rate=16000",
                  data: arrayBufferToBase64(pcm16.buffer),
                },
              ],
            },
          }),
        );
      };
      source.connect(processor);
      processor.connect(ctx.destination);
      setMicActive(true);
    } catch {
      setErrorMsg("Microphone access was denied. You can still type your question below.");
    }
  }

  function stopMic() {
    micStreamRef.current?.getTracks().forEach((t) => t.stop());
    micStreamRef.current = null;
    setMicActive(false);
  }

  function sendTextTurn(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = textInput.trim();
    if (!trimmed || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    pendingStudentTextRef.current = trimmed;
    wsRef.current.send(
      JSON.stringify({
        clientContent: {
          turns: [{ role: "user", parts: [{ text: trimmed }] }],
          turnComplete: true,
        },
      }),
    );
    setTextInput("");
  }

  async function handleEndSession() {
    setEnding(true);
    stopMic();
    try {
      wsRef.current?.close();
    } catch {}
    const pendingStudent = pendingStudentTextRef.current.trim();
    const pendingAlma = pendingAlmaTextRef.current.trim();
    const finalTurns =
      pendingStudent || pendingAlma
        ? [...turns, { student_text: pendingStudent, alma_text: pendingAlma }]
        : turns;
    const durationSeconds = Math.max(0, (Date.now() - startedAtRef.current) / 1000);
    if (sessionId) {
      try {
        await api.post(`/runtime/lessons/${encodeURIComponent(lessonId)}/live-interrupt/end`, {
          session_id: sessionId,
          student_id: studentId || "me",
          current_segment_order: segmentOrder,
          current_section_order: sectionOrder,
          interrupt_id: interruptIdRef.current,
          duration_seconds: Number(durationSeconds.toFixed(1)),
          turns: finalTurns,
        });
      } catch {}
    }
    setEnding(false);
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-3xl border border-[#d2ede7] bg-white p-6 shadow-2xl space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <MangoIcon size={40} animated={status === "connected"} />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-black text-[#10292e]">Live Voice Q&amp;A with ALMA</h3>
                {archetype && (
                  <span className="rounded-full border border-[#d2ede7] bg-[#e6f5f2] px-2.5 py-0.5 text-[10px] font-extrabold capitalize text-[#118a80]">
                    {archetype.replace(/_/g, " ")}
                  </span>
                )}
              </div>
              <p className="text-xs text-[#607274]">
                Paused at segment {segmentOrder}
                {pausedAtSeconds > 0 ? ` (${Math.round(pausedAtSeconds)}s)` : ""} · Gemini Live shared memory
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleEndSession}
            aria-label="Close live voice chat"
            className="p-2 rounded-full text-[#8a999b] hover:bg-[#fafaf8] hover:text-[#10292e] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="rounded-2xl border border-[#e8eeea] bg-[#fafaf8] p-4 min-h-[140px] max-h-64 overflow-y-auto space-y-2.5">
          {status === "connecting" && (
            <div className="flex items-center justify-center gap-2 py-8 text-xs font-bold text-[#118a80]">
              <Loader2 className="h-4 w-4 animate-spin" />
              Connecting to ALMA Live Voice…
            </div>
          )}
          {status === "error" && (
            <p className="text-xs text-red-600 font-semibold py-4 text-center">{errorMsg}</p>
          )}
          {status === "connected" && turns.length === 0 && !liveCaption && (
            <p className="text-xs text-[#607274] text-center py-6">
              Tap the microphone to speak with ALMA, or type a quick question below.
            </p>
          )}
          {turns.map((turn, idx) => (
            <div key={idx} className="space-y-1.5">
              {turn.student_text && (
                <div className="rounded-xl bg-[#fff8ec] border border-[#fae2b8] px-3 py-2 text-xs text-[#10292e]">
                  <strong>You:</strong> {turn.student_text}
                </div>
              )}
              {turn.alma_text && (
                <div className="rounded-xl bg-[#e6f5f2] border border-[#d2ede7] px-3 py-2 text-xs text-[#10292e]">
                  <strong>ALMA:</strong> {turn.alma_text}
                </div>
              )}
            </div>
          ))}
          {liveCaption && (
            <div className="flex items-start gap-2 rounded-xl bg-[#e6f5f2] px-3 py-2 text-xs text-[#118a80]">
              <Volume2 className="h-3.5 w-3.5 mt-0.5 shrink-0" />
              <span>{liveCaption}</span>
            </div>
          )}
        </div>

        {status === "connected" && (
          <div className="space-y-3">
            <div className="flex justify-center">
              <button
                type="button"
                onClick={toggleMic}
                className={`inline-flex items-center gap-2 rounded-full px-6 py-3 text-xs font-extrabold transition-all cursor-pointer shadow-xs ${
                  micActive
                    ? "bg-[#f25c78] text-white"
                    : "bg-[#ffa11f] text-[#10292e] hover:brightness-95"
                }`}
              >
                {micActive ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                {micActive ? "Mute Microphone" : "Speak to ALMA"}
              </button>
            </div>

            <form onSubmit={sendTextTurn} className="flex items-center gap-2">
              <input
                type="text"
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder="Or type to ALMA during live session…"
                className="min-w-0 flex-1 rounded-full border border-[#e8eeea] bg-[#fafaf8] px-4 py-2 text-xs text-[#10292e] outline-none focus:border-[#118a80]"
              />
              <button
                type="submit"
                disabled={!textInput.trim()}
                className="inline-flex items-center gap-1 rounded-full bg-[#10292e] px-4 py-2 text-xs font-bold text-white disabled:opacity-40 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
                Send
              </button>
            </form>
          </div>
        )}

        <div className="flex justify-end border-t border-[#e8eeea] pt-3">
          <button
            type="button"
            onClick={handleEndSession}
            disabled={ending}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#118a80] px-5 py-2.5 text-xs font-extrabold text-white hover:bg-[#0e746b] cursor-pointer disabled:opacity-50"
          >
            <PhoneOff className="h-3.5 w-3.5" />
            {ending ? "Saving transcript…" : "End Voice Chat & Resume Lesson"}
          </button>
        </div>
      </div>
    </div>
  );
}
