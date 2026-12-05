"use client";

import React, { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import {
  CheckCircle2,
  Code2,
  Lightbulb,
  Loader2,
  Play,
  Puzzle,
  Sparkles,
  Trophy,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import Sidebar from "@/components/Sidebar";
import MangoIcon from "@/components/MangoIcon";
import api from "@/services/api";

interface PuzzleChallenge {
  puzzle_id?: string;
  puzzle_type: string;
  title: string;
  description: string;
  code_snippet?: string | null;
  scrambled_items?: string[] | null;
  correct_order_or_answer: string;
  explanation: string;
}

interface CodingExercise {
  exercise_id?: string;
  title: string;
  difficulty: "easy" | "medium" | "hard";
  task_description: string;
  starter_code: string;
  hints?: string[];
  solution_code?: string;
  expected_output?: string;
}

interface PracticeSet {
  practice_id: string;
  topic: string;
  programming_language: string;
  grade_level: string;
  concepts_covered?: string[];
  puzzles?: PuzzleChallenge[];
  exercises?: CodingExercise[];
}

export default function PracticeArenaPage() {
  const { data: session } = useSession();
  const [sets, setSets] = useState<PracticeSet[]>([]);
  const [selectedSetId, setSelectedSetId] = useState<string>("");
  const [activeSet, setActiveSet] = useState<PracticeSet | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);

  // Quick-generate state for students
  const [quickTopic, setQuickTopic] = useState("For Loops in Python");

  // Exercise state
  const [difficulty, setDifficulty] = useState<"easy" | "medium" | "hard">("easy");
  const [code, setCode] = useState("");
  const [hintsShown, setHintsShown] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [evalResult, setEvalResult] = useState<Record<string, unknown> | null>(null);

  // Puzzle answer state
  const [puzzleAnswers, setPuzzleAnswers] = useState<Record<number, string>>({});
  const [puzzleChecked, setPuzzleChecked] = useState<Record<number, boolean>>({});

  async function loadPracticeList() {
    try {
      const res = await api.get("/practice");
      const list: PracticeSet[] = res.data?.data || [];
      setSets(list);
      if (list.length > 0) {
        setSelectedSetId((prev) => prev || list[0].practice_id);
      }
    } catch {
      toast.error("Could not load practice sets.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadPracticeList();
  }, []);

  useEffect(() => {
    if (!selectedSetId) {
      setActiveSet(null);
      return;
    }
    void api
      .get(`/practice/${encodeURIComponent(selectedSetId)}`)
      .then((res) => {
        const setData: PracticeSet = res.data?.data || res.data;
        setActiveSet(setData);
        setEvalResult(null);
        setHintsShown(0);
        setPuzzleAnswers({});
        setPuzzleChecked({});
        const ex =
          setData.exercises?.find((e) => e.difficulty === difficulty) ||
          setData.exercises?.[0];
        if (ex) {
          setDifficulty(ex.difficulty || "easy");
          setCode(ex.starter_code || "");
        }
      })
      .catch(() => {
        toast.error("Could not load practice set details.");
      });
  }, [selectedSetId]);

  const activeExercise =
    activeSet?.exercises?.find((e) => e.difficulty === difficulty) ||
    activeSet?.exercises?.[0] ||
    null;

  function selectDifficulty(tier: "easy" | "medium" | "hard") {
    setDifficulty(tier);
    setEvalResult(null);
    setHintsShown(0);
    const ex = activeSet?.exercises?.find((e) => e.difficulty === tier);
    if (ex) setCode(ex.starter_code || "");
  }

  async function handleQuickGenerate(event: React.FormEvent) {
    event.preventDefault();
    if (!quickTopic.trim() || generating) return;
    setGenerating(true);
    try {
      const res = await api.post("/practice/generate", {
        topic: quickTopic.trim(),
        programming_language: "Python",
        grade_level: "Grade 8",
        concepts_to_cover: [],
        provider: "gemini",
        model: "gemini-3.5-flash-lite",
      });
      const created: PracticeSet = res.data?.data || res.data;
      setSets((prev) => [created, ...prev.filter((s) => s.practice_id !== created.practice_id)]);
      setSelectedSetId(created.practice_id);
      toast.success(`Practice set "${created.topic}" generated!`);
    } catch {
      toast.error("Could not generate practice set right now.");
    } finally {
      setGenerating(false);
    }
  }

  async function handleSubmitCode() {
    if (!activeSet || !code.trim() || submitting) return;
    setSubmitting(true);
    setEvalResult(null);
    try {
      const res = await api.post(
        `/practice/${encodeURIComponent(activeSet.practice_id)}/submit`,
        {
          student_id: session?.backendId || "me",
          current_difficulty: difficulty,
          submitted_code: code,
          hints_used: hintsShown,
        },
      );
      const data = res.data?.data || res.data;
      setEvalResult(data);
      const passed = Boolean(data?.passed ?? data?.is_correct);
      if (passed) {
        toast.success("Solution passed! Nice problem solving.");
      } else {
        toast.info("Keep iterating—check ALMA's feedback below.");
      }
    } catch {
      toast.error("Could not evaluate code submission.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="w-full min-h-screen flex bg-[#fff8ec]">
      <Sidebar />
      <main className="flex-1 min-w-0 px-5 sm:px-10 lg:px-12 pt-20 lg:pt-10 pb-24">
        <div className="mx-auto max-w-[1320px] space-y-6">
          <header className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#fae2b8] bg-white px-3 py-1 text-[10px] font-extrabold text-[#a96310] mb-2">
                <Sparkles className="h-3 w-3" />
                COURSE PRACTICE ARENA
              </span>
              <h1 className="text-2xl sm:text-3xl font-black text-[#10292e]">
                Coding Challenges &amp; Logic Puzzles
              </h1>
              <p className="text-xs sm:text-sm text-[#607274] mt-1">
                Solve tiered Easy, Medium, and Hard coding problems with AI-powered feedback.
              </p>
            </div>

            <form onSubmit={handleQuickGenerate} className="flex items-center gap-2">
              <input
                type="text"
                value={quickTopic}
                onChange={(e) => setQuickTopic(e.target.value)}
                placeholder="Topic e.g. While Loops in Python"
                className="rounded-full border border-[#e8eeea] bg-white px-4 py-2 text-xs text-[#10292e] outline-none focus:border-[#ffa11f] w-56"
              />
              <button
                type="submit"
                disabled={generating}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#ffa11f] px-4 py-2 text-xs font-extrabold text-[#10292e] hover:brightness-95 cursor-pointer disabled:opacity-50"
              >
                {generating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                {generating ? "Generating…" : "New AI Practice"}
              </button>
            </form>
          </header>

          {loading ? (
            <div className="py-20 flex justify-center">
              <MangoIcon size={64} animated />
            </div>
          ) : sets.length === 0 ? (
            <div className="rounded-3xl border border-[#e8eeea] bg-white p-10 text-center space-y-3">
              <Code2 className="h-10 w-10 text-[#118a80] mx-auto" />
              <h2 className="text-base font-extrabold text-[#10292e]">No practice sets yet</h2>
              <p className="text-xs text-[#607274]">
                Enter any topic above and click &ldquo;New AI Practice&rdquo; to generate puzzles and coding exercises.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Practice Set Selector */}
              <div className="lg:col-span-3 space-y-2.5 bg-white rounded-3xl p-5 border border-[#e8eeea] shadow-xs">
                <h2 className="text-xs font-black uppercase tracking-wider text-[#10292e] mb-2">
                  Practice Sets ({sets.length})
                </h2>
                {sets.map((s) => (
                  <button
                    key={s.practice_id}
                    type="button"
                    onClick={() => setSelectedSetId(s.practice_id)}
                    className={`w-full text-left p-3 rounded-2xl border transition-all cursor-pointer ${
                      s.practice_id === selectedSetId
                        ? "border-2 border-[#ffa11f] bg-[#fffaf0]"
                        : "border-[#e8eeea] bg-[#fafaf8] hover:border-[#ffa11f]/50"
                    }`}
                  >
                    <p className="text-xs font-black text-[#10292e]">{s.topic}</p>
                    <p className="text-[10px] text-[#607274] mt-0.5">
                      {s.programming_language} · {s.grade_level}
                    </p>
                  </button>
                ))}
              </div>

              {/* Active Coding Exercise + Puzzles */}
              <div className="lg:col-span-9 space-y-6">
                {activeSet && (
                  <>
                    {/* Tiered Coding Exercise */}
                    {activeExercise && (
                      <section className="rounded-3xl border border-[#e8eeea] bg-white p-6 shadow-xs space-y-5">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <h2 className="text-lg font-black text-[#10292e] flex items-center gap-2">
                              <Code2 className="h-5 w-5 text-[#118a80]" />
                              {activeExercise.title}
                            </h2>
                            <p className="text-xs text-[#607274] mt-1">{activeExercise.task_description}</p>
                          </div>
                          <div className="flex items-center gap-1.5 bg-[#f4f6f4] p-1 rounded-full">
                            {(["easy", "medium", "hard"] as const).map((tier) => {
                              const hasTier = activeSet.exercises?.some((e) => e.difficulty === tier);
                              if (!hasTier) return null;
                              return (
                                <button
                                  key={tier}
                                  type="button"
                                  onClick={() => selectDifficulty(tier)}
                                  className={`px-3.5 py-1.5 rounded-full text-xs font-bold capitalize cursor-pointer ${
                                    difficulty === tier
                                      ? "bg-[#10292e] text-white"
                                      : "text-[#607274] hover:text-[#10292e]"
                                  }`}
                                >
                                  {tier}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {activeExercise.expected_output && (
                          <div className="rounded-xl bg-[#fafaf8] border border-[#e8eeea] px-4 py-2.5 text-xs font-mono text-[#10292e]">
                            <span className="font-bold text-[#118a80]">Expected output:</span>{" "}
                            {activeExercise.expected_output}
                          </div>
                        )}

                        <textarea
                          value={code}
                          onChange={(e) => setCode(e.target.value)}
                          rows={9}
                          spellCheck={false}
                          className="w-full rounded-2xl bg-[#0b1a1c] p-4 font-mono text-xs sm:text-sm text-[#a4efb3] outline-none border border-[#1d393d] focus:border-[#ffa11f]"
                        />

                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-3">
                            {activeExercise.hints && activeExercise.hints.length > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setHintsShown((n) =>
                                    Math.min(activeExercise.hints?.length || 0, n + 1),
                                  )
                                }
                                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#118a80] cursor-pointer"
                              >
                                <Lightbulb className="h-3.5 w-3.5" />
                                Unlock Hint ({hintsShown}/{activeExercise.hints.length})
                              </button>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={handleSubmitCode}
                            disabled={submitting || !code.trim()}
                            className="inline-flex items-center gap-2 rounded-full bg-[#ffa11f] px-6 py-2.5 text-xs font-extrabold text-[#10292e] hover:brightness-95 cursor-pointer disabled:opacity-50"
                          >
                            {submitting ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Play className="h-4 w-4 fill-current" />
                            )}
                            {submitting ? "Evaluating…" : "Submit Code"}
                          </button>
                        </div>

                        {hintsShown > 0 && activeExercise.hints && (
                          <div className="rounded-2xl bg-[#fff9ea] border border-[#fae2b8] p-4 space-y-1.5">
                            {activeExercise.hints.slice(0, hintsShown).map((hint, idx) => (
                              <p key={idx} className="text-xs text-[#92400e]">
                                <strong>Hint {idx + 1}:</strong> {hint}
                              </p>
                            ))}
                          </div>
                        )}

                        {evalResult && (
                          <div
                            className={`rounded-2xl border p-4 space-y-2 ${
                              evalResult.passed || evalResult.is_correct
                                ? "bg-[#e6f5f2] border-[#d2ede7]"
                                : "bg-[#fff0f3] border-[#fecaca]"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 text-sm font-black text-[#10292e]">
                                {evalResult.passed || evalResult.is_correct ? (
                                  <CheckCircle2 className="h-4 w-4 text-[#118a80]" />
                                ) : (
                                  <XCircle className="h-4 w-4 text-[#f25c78]" />
                                )}
                                {evalResult.passed || evalResult.is_correct
                                  ? "Challenge Passed!"
                                  : "Not quite there yet"}
                              </span>
                              {typeof evalResult.next_difficulty === "string" && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    selectDifficulty(
                                      evalResult.next_difficulty as "easy" | "medium" | "hard",
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 text-[11px] font-bold text-[#118a80] cursor-pointer"
                                >
                                  <Trophy className="h-3 w-3" />
                                  Next: {evalResult.next_difficulty}
                                </button>
                              )}
                            </div>
                            <p className="text-xs text-[#10292e] leading-relaxed">
                              {String(
                                evalResult.feedback ||
                                  evalResult.evaluation_feedback ||
                                  evalResult.message ||
                                  "Evaluation complete.",
                              )}
                            </p>
                          </div>
                        )}
                      </section>
                    )}

                    {/* Puzzles */}
                    {activeSet.puzzles && activeSet.puzzles.length > 0 && (
                      <section className="rounded-3xl border border-[#e8eeea] bg-white p-6 shadow-xs space-y-4">
                        <h3 className="text-base font-black text-[#10292e] flex items-center gap-2">
                          <Puzzle className="h-4 w-4 text-[#ffa11f]" />
                          Logic &amp; Code-Tracing Puzzles
                        </h3>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          {activeSet.puzzles.map((p, idx) => {
                            const ans = puzzleAnswers[idx] || "";
                            const checked = puzzleChecked[idx];
                            const correct =
                              ans.trim().toLowerCase() ===
                              p.correct_order_or_answer.trim().toLowerCase();
                            return (
                              <div
                                key={p.puzzle_id || idx}
                                className="rounded-2xl border border-[#e8eeea] bg-[#fafaf8] p-4 space-y-3"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-black text-[#10292e]">{p.title}</span>
                                  <span className="rounded-full bg-[#e6f5f2] px-2 py-0.5 text-[10px] font-bold text-[#118a80]">
                                    {p.puzzle_type}
                                  </span>
                                </div>
                                <p className="text-xs text-[#607274]">{p.description}</p>
                                {p.code_snippet && (
                                  <pre className="rounded-xl bg-[#0b1a1c] p-3 font-mono text-[11px] text-[#a4efb3] overflow-x-auto">
                                    <code>{p.code_snippet}</code>
                                  </pre>
                                )}
                                {p.scrambled_items && p.scrambled_items.length > 0 && (
                                  <ul className="space-y-1 text-[11px] font-mono text-[#10292e] bg-white p-2.5 rounded-xl border border-[#e8eeea]">
                                    {p.scrambled_items.map((item, i) => (
                                      <li key={i}>{item}</li>
                                    ))}
                                  </ul>
                                )}
                                <div className="flex items-center gap-2">
                                  <input
                                    type="text"
                                    value={ans}
                                    onChange={(e) => {
                                      setPuzzleAnswers((prev) => ({ ...prev, [idx]: e.target.value }));
                                      setPuzzleChecked((prev) => ({ ...prev, [idx]: false }));
                                    }}
                                    placeholder="Your answer…"
                                    className="min-w-0 flex-1 rounded-xl border border-[#e8eeea] bg-white px-3 py-1.5 text-xs text-[#10292e]"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPuzzleChecked((prev) => ({ ...prev, [idx]: true }))
                                    }
                                    className="rounded-xl bg-[#10292e] px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                                  >
                                    Check
                                  </button>
                                </div>
                                {checked && (
                                  <div
                                    className={`rounded-xl p-2.5 text-xs ${
                                      correct
                                        ? "bg-[#e6f5f2] text-[#118a80]"
                                        : "bg-[#fff9ea] text-[#92400e]"
                                    }`}
                                  >
                                    <strong>{correct ? "Correct! " : "Explanation: "}</strong>
                                    {p.explanation}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
