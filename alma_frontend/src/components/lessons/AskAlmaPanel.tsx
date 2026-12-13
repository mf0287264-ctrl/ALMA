"use client";
import { deferRequest } from "@/lib/defer-request";

import { useEffect, useState } from "react";
import { Loader2, MessageCircle, Send, X } from "lucide-react";
import MangoIcon from "@/components/MangoIcon";
import api from "@/services/api";

export interface AlmaDialogueMessage {
  question: string;
  spoken_answer: string;
  referenced_code?: string | null;
}

interface AskAlmaPanelProps {
  lessonId: string;
  sessionId: string | null;
  studentId: string;
  sectionOrder: number;
  sectionTitle: string;
  initialQuestion?: string;
  onClose?: () => void;
}

export default function AskAlmaPanel({
  lessonId,
  sessionId,
  studentId,
  sectionOrder,
  sectionTitle,
  initialQuestion = "",
  onClose,
}: AskAlmaPanelProps) {
  const [question, setQuestion] = useState(initialQuestion);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");
  const [history, setHistory] = useState<AlmaDialogueMessage[]>([]);

  useEffect(() => {
    if (initialQuestion) {
      return deferRequest(() => setQuestion(`Can you explain this part: "${initialQuestion}"`));
    }
  }, [initialQuestion]);

  async function handleAsk(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || asking) return;
    setAsking(true);
    setError("");
    try {
      const response = await api.post(
        `/runtime/lessons/${encodeURIComponent(lessonId)}/ask-alma`,
        {
          session_id: sessionId || "default",
          student_id: studentId || "me",
          current_section_order: sectionOrder,
          question_text: trimmed,
        },
      );
      const payload = response.data?.data || response.data;
      setHistory((prev) => [
        ...prev,
        {
          question: trimmed,
          spoken_answer: payload.spoken_answer || "Let's look closely at this section together.",
          referenced_code: payload.referenced_code || null,
        },
      ]);
      setQuestion("");
    } catch {
      setError("ALMA could not answer right now. Please try again.");
    } finally {
      setAsking(false);
    }
  }

  return (
    <section
      aria-label="Ask ALMA Q&A"
      className="rounded-3xl border border-[#d2ede7] bg-white p-5 shadow-xs space-y-4"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <MangoIcon size={32} />
          <div>
            <h3 className="text-sm font-extrabold text-[#10292e] flex items-center gap-1.5">
              <MessageCircle className="h-4 w-4 text-[#118a80]" />
              Ask ALMA
            </h3>
            <p className="text-[11px] text-[#607274]">
              Grounded in Section {sectionOrder}: {sectionTitle}
            </p>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Ask ALMA"
            className="p-1.5 rounded-full text-[#8a999b] hover:bg-[#fafaf8] hover:text-[#10292e] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {history.length > 0 && (
        <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
          {history.map((item, idx) => (
            <div key={idx} className="space-y-2">
              <div className="ml-6 rounded-2xl bg-[#fff8ec] border border-[#fae2b8] px-3.5 py-2.5 text-xs font-semibold text-[#10292e]">
                {item.question}
              </div>
              <div className="mr-4 rounded-2xl bg-[#e6f5f2] border border-[#d2ede7] px-3.5 py-3 text-xs leading-relaxed text-[#10292e] space-y-2">
                <p>{item.spoken_answer}</p>
                {item.referenced_code && (
                  <pre className="rounded-xl bg-[#0b1a1c] p-2.5 font-mono text-[11px] text-[#a4efb3] overflow-x-auto">
                    <code>{item.referenced_code}</code>
                  </pre>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {error && <p className="text-xs text-red-600 font-semibold">{error}</p>}

      <form onSubmit={handleAsk} className="flex items-center gap-2">
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask ALMA anything about this slide…"
          className="min-w-0 flex-1 rounded-full border border-[#e8eeea] bg-[#fafaf8] px-4 py-2.5 text-xs text-[#10292e] outline-none focus:border-[#118a80] focus:bg-white"
        />
        <button
          type="submit"
          disabled={asking || !question.trim()}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#118a80] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#0e746b] disabled:opacity-40 cursor-pointer shrink-0"
        >
          {asking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
          Ask
        </button>
      </form>
    </section>
  );
}
