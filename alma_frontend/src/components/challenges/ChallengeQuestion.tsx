"use client";

import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Check, FlaskConical, Loader2, Play, RotateCcw, Send, X } from "lucide-react";
import api from "@/services/api";
import { isAxiosError } from "axios";
import { apiError } from "@/lib/api-error";
import { createRequestId } from "@/utils/requestId";
import type { ChallengeQuestion as Question, ChallengeRoom, SandboxEvaluation } from "@/types/Challenge.type";
import { actionButton, ChallengeError, languageName, quietButton } from "./ChallengeUI";

export default function ChallengeQuestion({ room, question, active, update }: { room: ChallengeRoom; question: Question; active: boolean; update: (room: ChallengeRoom) => void }) {
  const [selected, setSelected] = useState<number | null>(room.my_answer?.option_index ?? null);
  const draftKey = `alma:challenge:${room.me_id}:${room.id}:${question.id}`;
  const [code, setCode] = useState(() => {
    try { return sessionStorage.getItem(draftKey) || question.starter_code || ""; } catch { return question.starter_code || ""; }
  });
  const [busy, setBusy] = useState<"run" | "submit" | null>(null);
  const pending = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [sampleResult, setSampleResult] = useState<SandboxEvaluation | null>(null);
  const serverResult = room.my_submission?.evaluation || null;
  const judging = busy !== null || room.my_submission?.status === "running";
  const locked = !active || judging || Boolean(room.my_answer) || (question.type !== "mcq" && (room.my_attempts || 0) >= 10);
  const saveCode = (value: string) => {
    setCode(value);
    try { sessionStorage.setItem(draftKey, value); } catch { /* Playback remains usable when storage is restricted. */ }
  };

  const submit = async (practice: boolean) => {
    if (locked || pending.current || (question.type === "mcq" && selected === null)) return;
    pending.current = true; setBusy(practice ? "run" : "submit"); setError(null);
    try {
      const payload = { question_id: question.id, request_id: createRequestId(), ...(question.type === "mcq" ? { option_index: selected } : { code }) };
      const response = await api.post<{ data: { room: ChallengeRoom; evaluation: SandboxEvaluation | null } }>(`/challenges/${room.id}/${practice ? "run" : "submit"}`, payload, { timeout: 15000 });
      update(response.data.data.room);
      if (practice) setSampleResult(response.data.data.evaluation);
    } catch (err) {
      if (isAxiosError(err) && err.response?.status === 409) {
        try { const response = await api.get<{ data: ChallengeRoom }>(`/challenges/${room.id}`); update(response.data.data); }
        catch (failure) { setError(apiError(failure, "Could not refresh the round. Please retry.")); }
      } else setError(apiError(err, "The submission could not finish. Please retry."));
    }
    finally { pending.current = false; setBusy(null); }
  };
  const onSubmit = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); void submit(false); };
  const onKeys = (event: KeyboardEvent<HTMLFormElement>) => {
    if (question.type === "mcq" && /^[1-4]$/.test(event.key) && !locked) { event.preventDefault(); setSelected(Number(event.key) - 1); }
    if (question.type !== "mcq" && (event.ctrlKey || event.metaKey) && event.key === "Enter") { event.preventDefault(); void submit(false); }
  };

  return <form onSubmit={onSubmit} onKeyDown={onKeys} className="rounded-3xl border border-[#dce8e0] bg-white p-5 shadow-xs sm:p-7">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><span className="rounded-full bg-[#eaf4ee] px-3 py-1 text-[10px] font-black uppercase tracking-wide text-[#0e7268]">{question.type === "mcq" ? "Think fast. Choose carefully." : question.type === "bug_hunt" ? "Find the bug. Make every test pass." : "Make every test pass."}</span><span className="text-xs font-bold text-[#607274]">{languageName(room.settings.language)} · {room.settings.difficulty}</span></div>
    <h2 className="text-xl font-extrabold text-[#10292e] sm:text-2xl">{question.title}</h2>
    <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-[#48625c]">{question.prompt}</p>
    {question.type === "bug_hunt" && <div className="mt-4 rounded-2xl border border-[#eed7b2] bg-[#fff6e8] p-4"><p className="text-xs font-extrabold text-[#936117]">Reported bug</p><p className="mt-1 text-sm leading-relaxed text-[#765f35]">{question.bug_description}</p><details className="mt-3"><summary className="cursor-pointer text-xs font-bold text-[#936117]">Original broken code</summary><pre aria-label="Original broken code" className="mt-3 overflow-x-auto rounded-xl bg-[#10292e] p-4 text-xs leading-6 text-[#eff9f1]">{question.starter_code}</pre></details></div>}
    {question.code && <pre className="my-5 overflow-x-auto rounded-2xl bg-[#10292e] p-4 text-sm leading-7 text-[#e8f6ed]" aria-label="Question code"><code>{question.code}</code></pre>}

    {question.type === "mcq" ? <>
      <fieldset disabled={locked} className="mt-5 space-y-3"><legend className="sr-only">Choose your answer</legend>{question.options?.map((option, index) => {
        const isSelected = selected === index;
        const correct = room.state !== "active" && question.correct_index === index;
        const wrong = Boolean(room.my_answer) && !room.my_answer?.passed && room.my_answer?.option_index === index;
        return <label key={index} className={`flex cursor-pointer items-center gap-3 rounded-2xl border-2 p-4 transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-[#118a80] ${correct ? "border-[#118a80] bg-[#e8f7ef]" : wrong ? "border-[#df948c] bg-[#fff5f3]" : isSelected ? "border-[#118a80] bg-[#f0f8f0]" : "border-[#e7eee7] bg-[#fafcf9] hover:border-[#bdd6c5]"} ${locked ? "cursor-default" : ""}`}><input type="radio" name="answer" value={index} checked={isSelected} onChange={() => setSelected(index)} className="sr-only" /><span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-black ${correct || isSelected ? "bg-[#118a80] text-white" : "bg-[#e8eee7] text-[#577067]"}`}>{correct ? <Check className="h-4 w-4" /> : wrong ? <X className="h-4 w-4" /> : String.fromCharCode(65 + index)}</span><span className="min-w-0 flex-1 whitespace-pre-wrap break-words text-sm font-semibold text-[#10292e]">{option}</span></label>;
      })}</fieldset>
      {room.my_answer && room.state === "active" && <p role="status" className="mt-4 rounded-xl bg-[#fff4df] p-3 text-sm font-semibold text-[#845f28]">{room.my_answer.passed ? "Correct answer received. Updating the round winner…" : "That answer was not correct. Your friend can still answer this round."}</p>}
      {active && !room.my_answer && <div className="mt-5 flex flex-wrap items-center justify-between gap-3"><span className="text-xs text-[#607274]">One answer per round · use 1–4 to choose</span><button type="submit" disabled={locked || selected === null} className={actionButton}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Submit answer</button></div>}
    </> : <>
      <div className="mt-5 grid gap-3 sm:grid-cols-2">{question.examples?.map((example, index) => <div key={index} className="min-w-0 rounded-2xl border border-[#e2ece3] bg-[#f8fbf6] p-4"><p className="mb-2 text-[10px] font-black uppercase tracking-wide text-[#0f776e]">Example {index + 1}</p><pre className="overflow-x-auto text-xs leading-6 text-[#365450]">Input: {JSON.stringify(example.args)}{"\n"}Returns: {JSON.stringify(example.expected)}</pre></div>)}</div>
      <div className="mt-5 overflow-hidden rounded-2xl border border-[#203e41] bg-[#10292e]"><div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3"><label htmlFor="challenge-code" className="text-xs font-bold text-[#cee6da]">{question.type === "bug_hunt" ? "Your repair" : "Your solution"} · {languageName(room.settings.language)}</label><button type="button" disabled={locked} onClick={() => saveCode(question.starter_code || "")} className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-bold text-[#a4c7b6] hover:text-white disabled:opacity-40"><RotateCcw className="h-3 w-3" /> {question.type === "bug_hunt" ? "Reset broken code" : "Reset code"}</button></div><textarea id="challenge-code" aria-label={`Code editor ${languageName(room.settings.language)}`} value={code} onChange={(event) => saveCode(event.target.value)} onKeyDown={(event) => { if (event.key === "Tab") { event.preventDefault(); const input = event.currentTarget, position = input.selectionStart; saveCode(code.slice(0, position) + "  " + code.slice(input.selectionEnd)); requestAnimationFrame(() => input.setSelectionRange(position + 2, position + 2)); } }} disabled={!active || judging} spellCheck={false} autoCapitalize="off" autoCorrect="off" maxLength={20000} className="block min-h-64 w-full resize-y border-0 bg-transparent p-4 font-mono text-sm leading-7 text-[#eff9f1] outline-none focus:ring-2 focus:ring-inset focus:ring-[#ffbc55]/60 disabled:opacity-70" /><div className="flex justify-between border-t border-white/10 px-4 py-2 text-[10px] text-[#93b6a7]"><span>Return a value from solve · {question.total_tests} sandbox tests</span><span>{code.length.toLocaleString()} / 20,000</span></div></div>
      {active && <div className="mt-4 flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-[#607274]">{room.my_attempts || 0}/10 submissions · Ctrl/⌘ + Enter to submit</p><div className="flex flex-wrap gap-2"><button type="button" onClick={() => void submit(true)} disabled={locked || !code.trim()} className={quietButton}>{busy === "run" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />} Run examples</button><button type="submit" disabled={locked || !code.trim()} className={actionButton}>{busy === "submit" || room.my_submission?.status === "running" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} {question.type === "bug_hunt" ? "Submit repair" : "Submit solution"}</button></div></div>}
      {sampleResult && <Evaluation result={sampleResult} samples />}
      {serverResult && <Evaluation result={serverResult} />}
      {room.my_submission?.status === "error" && room.my_submission.error && <div className="mt-4"><ChallengeError message={room.my_submission.error} /></div>}
    </>}
    {error && <div className="mt-4"><ChallengeError message={error} /></div>}
    {!active && question.explanation && <div className="mt-5 rounded-2xl border border-[#d2e9d9] bg-[#edf8ef] p-4"><p className="mb-2 text-xs font-extrabold text-[#0f776e]">Why this answer works</p><p className="whitespace-pre-wrap text-sm leading-relaxed text-[#365450]">{question.explanation}</p></div>}
  </form>;
}

function Evaluation({ result, samples = false }: { result: SandboxEvaluation; samples?: boolean }) {
  return <div role="status" className={`mt-4 rounded-2xl border p-4 ${result.passed ? "border-[#c7e5d2] bg-[#edf8ef]" : "border-[#eed7b2] bg-[#fff6e8]"}`}><div className="flex items-start gap-2.5">{samples ? <FlaskConical className="mt-0.5 h-4 w-4 shrink-0 text-[#118a80]" /> : result.passed ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#118a80]" /> : <X className="mt-0.5 h-4 w-4 shrink-0 text-[#a06b24]" />}<div className="min-w-0"><p className="text-sm font-extrabold text-[#10292e]">{result.passed_tests}/{result.total_tests} {samples ? "examples" : "tests"} passed</p><p className="mt-1 whitespace-pre-wrap break-words text-xs leading-relaxed text-[#52695f]">{result.error || (samples && result.passed ? "Examples passed. Submit your solution to race against all tests." : result.passed ? "All tests passed. The server records the first passing submission as the winner." : "Check the requirements and boundary values, then try again.")}</p>{result.public_results?.filter((item) => !item.passed).map((item, index) => <pre key={index} className="mt-2 max-w-full overflow-x-auto text-xs leading-6 text-[#765423]">Input: {JSON.stringify(item.args)}{"\n"}Expected: {JSON.stringify(item.expected)}{"\n"}Returned: {JSON.stringify(item.actual)}</pre>)}</div></div></div>;
}
