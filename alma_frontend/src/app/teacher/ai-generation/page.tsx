"use client";
import { deferRequest } from "@/lib/defer-request";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import {
  AlertCircle,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Cpu,
  FileText,
  Loader2,
  Mic,
  Minus,
  Plus,
  Rocket,
  RotateCcw,
  Sparkles,
  Upload,
  Volume2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import TeacherSidebar from "@/components/TeacherSidebar";
import MangoIcon from "@/components/MangoIcon";
import LessonBlocks from "@/components/lessons/LessonBlocks";
import LessonCheckpoint from "@/components/lessons/LessonCheckpoint";
import { WhiteboardPlayer } from "@/components/whiteboard";
import type { LessonDocument, PlayerLesson } from "@/types/Lesson.type";
import {
  hasWhiteboard,
  lessonPlayerHref,
  toPlayerLesson,
} from "@/utils/toPlayerLesson";
import api from "@/services/api";
import { apiError } from "@/lib/api-error";
import {
  AI_PROVIDER_DEFAULTS,
  AI_PROVIDER_OPTIONS,
  AUTO_MODEL_VALUE,
  type AiProvider,
  buildAiProviderPayload,
  DEFAULT_AI_PROVIDER,
  getDefaultModelForProvider,
  getModelsForProvider,
  loadSavedAiSettings,
  normalizeAiProvider,
  resolveModelForProvider,
  saveAiSettings,
} from "@/lib/ai-models";

type Job = {
  job_id: string;
  status: "pending" | "processing" | "completed" | "failed";
  current_step: string;
  progress_percent: number;
  step_message?: string;
  error?: string;
  lesson_id?: string;
  quality_report?: { checks?: string[] };
};
type Course = { _id: string; title: string };
type Module = { _id: string; title: string; course_id: string };
const inputClass =
  "w-full rounded-xl border border-[#e8eeea] bg-[#fafaf8] px-3.5 py-2.5 text-sm text-[#10292e] outline-none transition-colors focus:border-[#ffa11f] focus:bg-white";
const stages = [
  { id: "outline", label: "Lesson outline" },
  { id: "sections", label: "Worked sections" },
  { id: "segmenting", label: "Narration & timing" },
  { id: "validating", label: "Quality checks" },
];

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="text-xs font-bold text-[#607274]">{label}</span>
      {children}
    </label>
  );
}

const DEPTH_LEVELS = [
  { value: "introductory", label: "introductory", hint: "Build intuition" },
  { value: "standard", label: "standard", hint: "Explain & practice" },
  { value: "comprehensive", label: "comprehensive", hint: "Trace & compare" },
  { value: "advanced", label: "advanced", hint: "Edge cases & trade-offs" },
] as const;

const PROGRAMMING_LANGUAGES = [
  "Python",
  "JavaScript",
  "TypeScript",
  "C++",
  "Java",
  "Scratch",
  "HTML / CSS",
  "SQL",
];

const VOICE_ENGINES = [
  { value: "elevenlabs", label: "ElevenLabs (ALMA Natural Voice)" },
  { value: "edge", label: "Microsoft Edge Neural TTS" },
  { value: "gtts", label: "Google TTS (Standard)" },
];

function AiLessonGenerationContent() {
  const { data: session } = useSession();
  const searchParams = useSearchParams();
  const initialCourseId = searchParams.get("courseId") || "";
  const initialModuleId = searchParams.get("moduleId") || "";
  const pdfInputRef = useRef<HTMLInputElement | null>(null);

  // Step 1 Specification State
  const [pdfSectionOpen, setPdfSectionOpen] = useState(true);
  const [uploadedPdf, setUploadedPdf] = useState<{ name: string; sizeMb: string } | null>(null);
  const [topic, setTopic] = useState("For Loops and Iteration");
  const [subjectArea, setSubjectArea] = useState("Computer Science & Programming");
  const [language, setLanguage] = useState("Python");
  const [grade, setGrade] = useState("Grade 8");
  const [depthIndex, setDepthIndex] = useState(1); // 1 = standard
  const [duration, setDuration] = useState(15);
  const [prerequisites, setPrerequisites] = useState(
    "Variables\nPrint statements\nBasic arithmetic operators",
  );
  const [standard, setStandard] = useState(
    "CSTA 2-AP-12: Design and iteratively develop programs that combine control structures.",
  );
  const [constraints, setConstraints] = useState("");
  const [instructions, setInstructions] = useState("");
  const [reference, setReference] = useState("");
  const [objectives, setObjectives] = useState([
    "Understand why iteration is used to avoid duplicate code",
    "Write a for loop using the range() function",
    "Iterate over items in a sequence and calculate running totals",
  ]);

  // Pipeline Model & Voice Settings (Right Panel)
  const [llmProvider, setLlmProvider] = useState<AiProvider>(DEFAULT_AI_PROVIDER);
  const [generatorModel, setGeneratorModel] = useState<string>(
    AI_PROVIDER_DEFAULTS[DEFAULT_AI_PROVIDER],
  );
  const [testMode, setTestMode] = useState(false);
  const [voiceProvider, setVoiceProvider] = useState("elevenlabs");
  const [speakingRate, setSpeakingRate] = useState(1.0);
  const [extractingPdf, setExtractingPdf] = useState(false);
  const [synthesizingAudio, setSynthesizingAudio] = useState(false);
  const [aiStatus, setAiStatus] = useState<{ label: string; detail: string; ok: boolean }>({
    label: "Checking AI Service…",
    detail: "Connecting to ALMA AI & Voice Backend",
    ok: true,
  });

  const depth = DEPTH_LEVELS[depthIndex]?.value ?? "standard";
  const [courses, setCourses] = useState<Course[]>([]);
  const [modules, setModules] = useState<Module[]>([]);
  const [courseId, setCourseId] = useState(initialCourseId);
  const [moduleId, setModuleId] = useState(initialModuleId);
  const [creatingCourseInline, setCreatingCourseInline] = useState(false);
  const [inlineCourseTitle, setInlineCourseTitle] = useState("");
  const [savingInlineCourse, setSavingInlineCourse] = useState(false);
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [document, setDocument] = useState<LessonDocument | null>(null);
  const [draft, setDraft] = useState<PlayerLesson | null>(null);
  const [selectedSection, setSelectedSection] = useState(0);
  const [reviewing, setReviewing] = useState(false);
  const busy =
    submitting || job?.status === "pending" || job?.status === "processing";

  useEffect(() => {
    return deferRequest(() => {
      const saved = loadSavedAiSettings();
      setLlmProvider(saved.provider);
      setGeneratorModel(saved.model);
    });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.allSettled([
      api.get("/courses", { signal: controller.signal }),
      api.get("/modules", { signal: controller.signal }),
      api.get("/health?check_ai=1", { signal: controller.signal }),
    ]).then(([courseResult, moduleResult, healthResult]) => {
      if (controller.signal.aborted) return;
      if (
        courseResult.status === "fulfilled" &&
        Array.isArray(courseResult.value.data?.data)
      )
        setCourses(courseResult.value.data.data);
      if (
        moduleResult.status === "fulfilled" &&
        Array.isArray(moduleResult.value.data?.data)
      )
        setModules(moduleResult.value.data.data);
      if (healthResult.status === "fulfilled") {
        const ai = healthResult.value.data?.ai_backend;
        if (ai && ai.status !== "unreachable") {
          setAiStatus({
            label: `ALMA AI: ${ai.status === "healthy" ? "Online" : "Ready"}`,
            detail: ai.database_adapter
              ? `${ai.database_adapter} · ${ai.lessons_in_store ?? 0} cached`
              : "Two-pass AI & Voice pipeline ready",
            ok: true,
          });
        } else {
          setAiStatus({
            label: "ALMA AI: Connecting",
            detail: "Service waking up or unreachable",
            ok: false,
          });
        }
      }
    });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!job || !["pending", "processing"].includes(job.status)) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await api.get(
          `/lesson-generations/job/${encodeURIComponent(job.job_id)}`,
          { signal: controller.signal },
        );
        if (!response.data?.data?.job_id)
          throw new Error("No job status returned");
        if (!controller.signal.aborted) setJob(response.data.data);
      } catch {
        if (!controller.signal.aborted)
          setError(
            "We lost the connection to this generation job. Refresh its status to continue tracking it.",
          );
      }
    }, 2000);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [job]);

  useEffect(() => {
    if (job?.status !== "completed" || !job.lesson_id) return;
    const controller = new AbortController();
    void api
      .get(`/lessons/${encodeURIComponent(job.lesson_id)}`, {
        signal: controller.signal,
      })
      .then((response) => {
        if (controller.signal.aborted || !response.data?.data) return;
        setDocument(response.data.data);
        setDraft(toPlayerLesson(response.data.data));
        setSelectedSection(0);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setError(
            "The draft was saved, but we couldn’t load its preview. Refresh the status to try again.",
          );
      });
    return () => controller.abort();
  }, [job?.status, job?.lesson_id]);

  async function start(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!topic.trim() || !objectives.some((value) => value.trim())) {
      toast.error("Add a topic and at least one learning objective.");
      return;
    }
    setSubmitting(true);
    setError("");
    setJob(null);
    setDraft(null);
    setDocument(null);
    try {
      const response = await api.post("/lesson-generations", {
        topic: topic.trim(),
        subject: subjectArea.trim() || "Computer Science",
        programming_language: language,
        grade_level: grade,
        ...buildAiProviderPayload(llmProvider, generatorModel),
        test_mode: testMode,
        desired_depth: depth,
        target_duration_minutes: duration,
        duration,
        objectives: objectives.map((value) => value.trim()).filter(Boolean),
        prerequisites,
        curriculum_standard: standard,
        scope_constraints: constraints,
        special_instructions: instructions,
        reference_notes: [
          subjectArea.trim() ? `Subject Area: ${subjectArea.trim()}` : "",
          uploadedPdf ? `Reference File: ${uploadedPdf.name}` : "",
          reference.trim(),
        ]
          .filter(Boolean)
          .join("\n"),
        course_id: courseId || null,
        module_id: moduleId || null,
        requested_by: session?.backendId || null,
        whiteboard_generation: {
          detail_level: "step_by_step",
          required_for_every_section: true,
          checkpoint_quality: "worked_reasoning",
          animation_mode: "explanatory",
        },
      });
      const jobData = response.data?.data || response.data;
      if (!jobData?.job_id)
        throw new Error("No generation job was created.");
      setJob(jobData);
    } catch (cause) {
      setError(
        apiError(
          cause,
          "We couldn’t start generation. Check the backend connection and try again.",
        ),
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function refreshJob() {
    if (!job) return;
    try {
      const response = await api.get(
        `/lesson-generations/job/${encodeURIComponent(job.job_id)}`,
      );
      setError("");
      setJob(response.data.data);
      if (
        response.data?.data?.status === "completed" &&
        response.data.data.lesson_id
      ) {
        const lesson = await api.get(
          `/lessons/${encodeURIComponent(response.data.data.lesson_id)}`,
        );
        setDocument(lesson.data.data);
        setDraft(toPlayerLesson(lesson.data.data));
      }
    } catch {
      setError(
        "The generation service is still unavailable. Your job ID is kept here so you can retry.",
      );
    }
  }

  async function review(state: "APPROVED" | "REJECTED") {
    if (!document || !draft) return;
    setReviewing(true);
    try {
      const endpoint =
        state === "APPROVED"
          ? `/lessons/${encodeURIComponent(document._id)}/approve`
          : `/lessons/${encodeURIComponent(document._id)}/reject`;
      const payload =
        state === "APPROVED"
          ? { acknowledged_warnings: [] }
          : { rejection_reason: "Marked for revision during draft preview" };
      const response = await api.post(endpoint, payload);
      setDocument(response.data.data);
      setDraft(toPlayerLesson(response.data.data));
      toast.success(
        state === "APPROVED"
          ? "Lesson approved & published. Students can now open it!"
          : "Draft marked for revision.",
      );
    } catch {
      toast.error("Your review could not be saved. Please try again.");
    } finally {
      setReviewing(false);
    }
  }

  async function synthesizeDraftAudio() {
    if (!document || synthesizingAudio) return;
    setSynthesizingAudio(true);
    try {
      await api.post(
        `/lessons/${encodeURIComponent(document._id)}/synthesize-audio?provider=${encodeURIComponent(voiceProvider)}&speaking_rate=${speakingRate}`,
      );
      const refreshed = await api.get(`/lessons/${encodeURIComponent(document._id)}`);
      setDocument(refreshed.data.data);
      setDraft(toPlayerLesson(refreshed.data.data));
      toast.success("Voice narration synthesized and attached to all lesson sections.");
    } catch {
      toast.error("Could not synthesize audio right now. Ensure the AI voice provider is available.");
    } finally {
      setSynthesizingAudio(false);
    }
  }

  const section = draft?.sections[selectedSection];
  const progress = Math.max(0, Math.min(1, job?.progress_percent || 0));
  const draftState = document?.versions?.find(
    (version) => version.version_no === draft?.version_no,
  )?.state;

  const handlePdfSelect = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const ext = file.name.toLowerCase();
    if (!ext.endsWith(".pdf") && !ext.endsWith(".txt") && !ext.endsWith(".md")) {
      toast.error("Please select a valid PDF, TXT, or MD file.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Curriculum document exceeds the 10 MB limit.");
      return;
    }
    setUploadedPdf({
      name: file.name,
      sizeMb: (file.size / (1024 * 1024)).toFixed(2),
    });
    setExtractingPdf(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await api.post("/curriculum/extract", formData);
      const extracted = res.data?.data || res.data;
      const spec = extracted?.suggested_spec;
      if (spec) {
        if (spec.topic) setTopic(spec.topic);
        if (spec.subject) setSubjectArea(spec.subject);
        if (spec.programming_language && PROGRAMMING_LANGUAGES.includes(spec.programming_language)) {
          setLanguage(spec.programming_language);
        }
        if (spec.grade_level) setGrade(spec.grade_level);
        if (spec.target_duration_minutes) {
          setDuration(Math.max(5, Math.min(60, Number(spec.target_duration_minutes))));
        }
        if (Array.isArray(spec.learning_objectives) && spec.learning_objectives.length) {
          setObjectives(spec.learning_objectives.slice(0, 8));
        }
        if (Array.isArray(spec.prerequisites) && spec.prerequisites.length) {
          setPrerequisites(spec.prerequisites.join("\n"));
        }
        if (Array.isArray(spec.curriculum_references) && spec.curriculum_references.length) {
          setStandard(spec.curriculum_references.join("\n"));
        }
        if (spec.curriculum_scope_notes) setConstraints(spec.curriculum_scope_notes);
        if (spec.additional_instructions) setInstructions(spec.additional_instructions);
        const depthIdx = DEPTH_LEVELS.findIndex((d) => d.value === spec.desired_depth);
        if (depthIdx >= 0) setDepthIndex(depthIdx);
        toast.success(`Extracted curriculum metadata from "${file.name}" and auto-filled the form!`);
      } else {
        toast.success(`Attached "${file.name}" as curriculum reference.`);
      }
    } catch {
      toast.error(`Attached "${file.name}", but automatic extraction failed. You can still fill fields manually.`);
    } finally {
      setExtractingPdf(false);
    }
  };

  return (
    <div className="flex min-h-screen bg-[#fff8ec]">
      <TeacherSidebar />
      <main className="min-w-0 flex-1 px-4 pb-16 pt-20 sm:px-8 lg:pt-9">
        <div className="mx-auto max-w-[1360px]">
          <header className="mb-7">
            <span className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-[#fae2b8] bg-white px-3 py-1 text-[10px] font-extrabold text-[#a96310]">
              <Sparkles className="h-3 w-3" />
              ALMA Pipeline · AI Lesson Generator &amp; Review
            </span>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#10292e]">
              Step 1: Define Teacher Lesson Specification
            </h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-[#607274]">
              Specify the educational goals, target grade, and programming language,
              or upload an official syllabus/curriculum PDF to auto-fill the form.
            </p>
          </header>

          <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_310px]">
            <div className="min-w-0 space-y-6">
              <form
                onSubmit={start}
                className="space-y-6 rounded-3xl border border-[#e8eeea] bg-white p-5 shadow-xs sm:p-7"
              >
                {/* Collapsible PDF Upload Box */}
                <div className="rounded-2xl border border-[#e8eeea] bg-[#fafaf8] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setPdfSectionOpen((prev) => !prev)}
                    className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-[#f4f6f4] transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FileText className="h-4 w-4 text-[#118a80] shrink-0" />
                      <span className="text-xs sm:text-sm font-extrabold text-[#10292e] truncate">
                        Upload Curriculum / Syllabus Reference PDF (Optional - Auto-Fills Form)
                      </span>
                    </div>
                    <ChevronDown
                      className={`h-4 w-4 text-[#607274] shrink-0 transition-transform ${
                        pdfSectionOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>

                  {pdfSectionOpen && (
                    <div className="px-4 pb-4 pt-1 space-y-3 border-t border-[#e8eeea]/80">
                      <p className="text-xs leading-6 text-[#607274]">
                        Upload an official curriculum standard (e.g.{" "}
                        <strong className="text-[#10292e]">
                          Cambridge IGCSE, CSTA K-12, Egyptian MoE
                        </strong>
                        ) or textbook chapter PDF. ALMA&apos;s AI analyzer extracts the
                        topic, grade, standard codes, and learning objectives to
                        pre-populate the specification form automatically.
                      </p>

                      <div className="space-y-1.5">
                        <span className="block text-[11px] font-bold text-[#607274]">
                          Upload PDF Reference
                        </span>
                        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-[#cbd8d4] bg-white px-4 py-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <input
                              ref={pdfInputRef}
                              type="file"
                              accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown"
                              onChange={handlePdfSelect}
                              className="hidden"
                            />
                            <button
                              type="button"
                              disabled={extractingPdf}
                              onClick={() => pdfInputRef.current?.click()}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-[#e8eeea] bg-[#fafaf8] hover:bg-[#fff7ee] hover:border-[#ffa11f] px-3.5 py-2 text-xs font-extrabold text-[#10292e] transition-colors cursor-pointer shrink-0 disabled:opacity-60"
                            >
                              {extractingPdf ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#118a80]" />
                              ) : (
                                <Upload className="h-3.5 w-3.5 text-[#118a80]" />
                              )}
                              <span>{extractingPdf ? "Extracting…" : "Upload"}</span>
                            </button>
                            <span className="text-xs text-[#8a999b] truncate">
                              {uploadedPdf
                                ? `${uploadedPdf.name} (${uploadedPdf.sizeMb} MB)`
                                : "Max 10 MB • PDF, TXT, MD"}
                            </span>
                          </div>
                          {uploadedPdf && (
                            <button
                              type="button"
                              onClick={() => {
                                setUploadedPdf(null);
                                if (pdfInputRef.current) pdfInputRef.current.value = "";
                              }}
                              aria-label="Remove PDF"
                              className="p-1 text-[#8a999b] hover:text-red-500 cursor-pointer"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* 2-Column Main Specification Grid */}
                <div className="grid gap-5 lg:grid-cols-2">
                  {/* Left Column */}
                  <div className="space-y-4">
                    <Field label="Lesson Topic *">
                      <input
                        required
                        value={topic}
                        onChange={(event) => setTopic(event.target.value)}
                        placeholder="e.g. For Loops and Iteration"
                        className={inputClass}
                      />
                    </Field>

                    <Field label="Subject Area">
                      <input
                        value={subjectArea}
                        onChange={(event) => setSubjectArea(event.target.value)}
                        placeholder="e.g. Computer Science & Programming"
                        className={inputClass}
                      />
                    </Field>

                    <Field label="Programming Language Taught *">
                      <select
                        value={language}
                        onChange={(event) => setLanguage(event.target.value)}
                        className={inputClass}
                      >
                        {PROGRAMMING_LANGUAGES.map((lang) => (
                          <option key={lang} value={lang}>
                            {lang}
                          </option>
                        ))}
                      </select>
                    </Field>

                    <Field label="Target Grade Level *">
                      <select
                        value={grade}
                        onChange={(event) => setGrade(event.target.value)}
                        className={inputClass}
                      >
                        {[6, 7, 8, 9, 10, 11, 12].map((value) => (
                          <option key={value} value={`Grade ${value}`}>
                            Grade {value}
                          </option>
                        ))}
                      </select>
                    </Field>

                    {/* Desired Depth Slider */}
                    <div className="space-y-2 pt-1">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-[#607274]">
                          Desired Depth
                        </span>
                        <span className="rounded-full bg-[#fff3e0] border border-[#ffd599] px-2.5 py-0.5 text-[11px] font-extrabold text-[#b45309]">
                          {DEPTH_LEVELS[depthIndex]?.label} · {DEPTH_LEVELS[depthIndex]?.hint}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={DEPTH_LEVELS.length - 1}
                        step={1}
                        value={depthIndex}
                        onChange={(event) => setDepthIndex(Number(event.target.value))}
                        aria-label="Desired Depth"
                        className="w-full accent-[#f25c78] cursor-pointer"
                      />
                      <div className="flex items-center justify-between text-[10px] font-bold text-[#8a999b]">
                        {DEPTH_LEVELS.map((item, idx) => (
                          <button
                            key={item.value}
                            type="button"
                            onClick={() => setDepthIndex(idx)}
                            className={`cursor-pointer transition-colors ${
                              idx === depthIndex ? "text-[#f25c78] font-extrabold" : "hover:text-[#10292e]"
                            }`}
                          >
                            {item.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Right Column */}
                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <span className="block text-xs font-bold text-[#607274]">
                        Target Duration (minutes)
                      </span>
                      <div className="flex items-center rounded-xl border border-[#e8eeea] bg-[#fafaf8] overflow-hidden focus-within:border-[#ffa11f] focus-within:bg-white transition-colors">
                        <input
                          type="number"
                          min={5}
                          max={60}
                          value={duration}
                          onChange={(event) =>
                            setDuration(
                              Math.max(5, Math.min(60, Number(event.target.value) || 5)),
                            )
                          }
                          className="w-full bg-transparent px-3.5 py-2.5 text-sm font-semibold text-[#10292e] outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setDuration((d) => Math.max(5, d - 1))}
                          aria-label="Decrease duration"
                          className="px-3 py-2.5 text-[#607274] hover:bg-[#edf1ec] hover:text-[#10292e] transition-colors cursor-pointer border-l border-[#e8eeea]"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDuration((d) => Math.min(60, d + 1))}
                          aria-label="Increase duration"
                          className="px-3 py-2.5 text-[#607274] hover:bg-[#edf1ec] hover:text-[#10292e] transition-colors cursor-pointer border-l border-[#e8eeea]"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <Field label="Prerequisites (one per line)">
                      <textarea
                        rows={3}
                        value={prerequisites}
                        onChange={(event) => setPrerequisites(event.target.value)}
                        placeholder={"Variables\nPrint statements\nBasic arithmetic operators"}
                        className={inputClass}
                      />
                    </Field>

                    <Field label="Curriculum References / Standards">
                      <textarea
                        rows={3}
                        value={standard}
                        onChange={(event) => setStandard(event.target.value)}
                        placeholder="e.g. CSTA 2-AP-12: Design and iteratively develop programs that combine control structures."
                        className={inputClass}
                      />
                    </Field>

                    <Field label="Curriculum Scope Constraints (optional)">
                      <textarea
                        rows={2}
                        value={constraints}
                        onChange={(event) => setConstraints(event.target.value)}
                        placeholder="e.g. Limit to single loops; do not introduce nested loops."
                        className={inputClass}
                      />
                    </Field>

                    <Field label="Special Teacher Instructions (optional)">
                      <textarea
                        rows={2}
                        value={instructions}
                        onChange={(event) => setInstructions(event.target.value)}
                        placeholder="e.g. Use a gaming or inventory analogy; emphasize off-by-one errors."
                        className={inputClass}
                      />
                    </Field>
                  </div>
                </div>

                {/* Learning Objectives Section (1 to 8 objectives) */}
                <div className="pt-4 border-t border-[#f0ede4] space-y-4">
                  <div>
                    <h2 className="text-lg font-extrabold text-[#10292e]">
                      Learning Objectives (1 to 8 objectives)
                    </h2>
                    <p className="mt-1 text-xs text-[#607274]">
                      Each objective will be strictly mapped to lesson sections and tracked for coverage.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      disabled={objectives.length >= 8}
                      onClick={() => setObjectives((values) => [...values, ""])}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#e8eeea] bg-[#fafaf8] hover:bg-[#e6f5f2] hover:border-[#118a80]/40 px-3.5 py-2 text-xs font-extrabold text-[#10292e] transition-colors disabled:opacity-40"
                    >
                      <Plus className="h-3.5 w-3.5 text-[#118a80]" />
                      <span>Add Objective</span>
                    </button>
                    <button
                      type="button"
                      disabled={objectives.length <= 1}
                      onClick={() =>
                        setObjectives((values) =>
                          values.length > 1 ? values.slice(0, -1) : values,
                        )
                      }
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#e8eeea] bg-[#fafaf8] hover:bg-red-50 hover:border-red-200 px-3.5 py-2 text-xs font-extrabold text-[#607274] hover:text-red-600 transition-colors disabled:opacity-40"
                    >
                      <Minus className="h-3.5 w-3.5" />
                      <span>Remove</span>
                    </button>
                  </div>

                  <div className="space-y-3">
                    {objectives.map((objective, index) => (
                      <div key={index} className="space-y-1">
                        <label
                          htmlFor={`objective-${index + 1}`}
                          className="block text-xs font-bold text-[#607274]"
                        >
                          Objective #{index + 1}
                        </label>
                        <input
                          id={`objective-${index + 1}`}
                          aria-label={`Objective #${index + 1}`}
                          value={objective}
                          placeholder={`Describe learning objective #${index + 1}...`}
                          onChange={(event) =>
                            setObjectives((values) =>
                              values.map((value, item) =>
                                item === index ? event.target.value : value,
                              ),
                            )
                          }
                          className={inputClass}
                        />
                      </div>
                    ))}
                  </div>
                </div>

                {/* Course Placement (Existing or New Course) & Reference Notes */}
                <div className="rounded-2xl border border-[#d2ede7] bg-[#f7fbfa] p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-extrabold text-[#10292e]">
                        Course &amp; Module Placement
                      </p>
                      <p className="text-[11px] text-[#607274]">
                        Attach this AI-generated lesson to an existing course or create a new course.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCreatingCourseInline((v) => !v)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-white border border-[#d2ede7] px-3 py-1 text-[11px] font-bold text-[#118a80] hover:bg-[#e6f5f2]"
                    >
                      <Plus className="h-3 w-3" />
                      {creatingCourseInline ? "Cancel new course" : "Create new course"}
                    </button>
                  </div>

                  {creatingCourseInline && (
                    <div className="flex flex-col sm:flex-row gap-2 rounded-xl border border-[#fae2b8] bg-[#fff8ec] p-3">
                      <input
                        type="text"
                        value={inlineCourseTitle}
                        onChange={(e) => setInlineCourseTitle(e.target.value)}
                        placeholder="New course title (e.g. Python Foundations)"
                        className={`${inputClass} flex-1 bg-white`}
                      />
                      <button
                        type="button"
                        disabled={savingInlineCourse || !inlineCourseTitle.trim()}
                        onClick={async () => {
                          if (!inlineCourseTitle.trim()) return;
                          setSavingInlineCourse(true);
                          try {
                            const res = await api.post("/courses", {
                              title: inlineCourseTitle.trim(),
                              subject: subjectArea.trim() || "Computer Science",
                              grade_level: grade || "Grade 8",
                              curriculum: "General",
                              language: "en",
                              status: "draft",
                            });
                            const created = res.data?.data;
                            if (created?._id) {
                              setCourses((prev) => [created, ...prev]);
                              setCourseId(String(created._id));
                              setModuleId("");
                              setInlineCourseTitle("");
                              setCreatingCourseInline(false);
                              toast.success(`Course "${created.title}" created & selected.`);
                            }
                          } catch (err) {
                            toast.error(apiError(err, "Could not create course."));
                          } finally {
                            setSavingInlineCourse(false);
                          }
                        }}
                        className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#ffa11f] px-4 py-2 text-xs font-extrabold text-[#10292e] hover:brightness-95 disabled:opacity-50"
                      >
                        {savingInlineCourse ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                        Save &amp; Select
                      </button>
                    </div>
                  )}

                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Target Course (optional)">
                      <select
                        value={courseId}
                        onChange={(event) => {
                          setCourseId(event.target.value);
                          setModuleId("");
                        }}
                        className={`${inputClass} bg-white`}
                      >
                        <option value="">Standalone / assign later</option>
                        {courses.map((course) => (
                          <option key={course._id} value={course._id}>
                            {course.title}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Target Module (optional)">
                      <select
                        value={moduleId}
                        onChange={(event) => setModuleId(event.target.value)}
                        disabled={!courseId}
                        className={`${inputClass} bg-white`}
                      >
                        <option value="">Course-level (no module)</option>
                        {modules
                          .filter((module) => String(module.course_id) === String(courseId))
                          .map((module) => (
                            <option key={module._id} value={module._id}>
                              {module.title}
                            </option>
                          ))}
                      </select>
                    </Field>
                  </div>

                  <details className="rounded-xl border border-[#e8eeea] bg-white p-3">
                    <summary className="cursor-pointer text-xs font-bold text-[#607274]">
                      Additional curriculum or textbook notes (optional)
                    </summary>
                    <div className="mt-3">
                      <textarea
                        rows={3}
                        value={reference}
                        onChange={(event) => setReference(event.target.value)}
                        placeholder="Paste relevant source text or additional context."
                        className={inputClass}
                      />
                    </div>
                  </details>
                </div>

                {/* Primary Submit CTA */}
                <div className="pt-2 border-t border-[#f0ede4]">
                  <button
                    type="submit"
                    disabled={busy}
                    className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-[#f25c78] px-5 py-3.5 text-sm font-extrabold text-white shadow-xs transition-colors hover:bg-[#e14966] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {busy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Rocket className="h-4 w-4" />
                    )}
                    {busy
                      ? "Running Two-Pass Pipeline…"
                      : "Generate Lesson (Run Two-Pass Pipeline)"}
                  </button>
                </div>
              </form>

              {(error || job?.status === "failed") && (
                <div
                  role="alert"
                  className="rounded-2xl border border-[#fae2b8] bg-white p-5"
                >
                  <p className="flex items-center gap-2 text-sm font-bold text-[#10292e]">
                    <AlertCircle className="h-4 w-4 text-[#c38525]" />
                    Generation needs attention
                  </p>
                  <p className="mt-2 text-sm leading-7 text-[#607274]">
                    {error || job?.error || job?.step_message}
                  </p>
                  {job && (
                    <button
                      type="button"
                      onClick={refreshJob}
                      className="mt-3 inline-flex cursor-pointer items-center gap-1.5 text-xs font-bold text-[#118a80]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Refresh job status
                    </button>
                  )}
                </div>
              )}
              {job && job.status !== "failed" && (
                <section
                  aria-label="Generation progress"
                  className="rounded-3xl border border-[#e8eeea] bg-white p-5 sm:p-6"
                >
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="text-sm font-extrabold text-[#10292e]">
                      {job.status === "completed"
                        ? "Your draft is ready"
                        : "Creating your lesson"}
                    </h2>
                    <span className="text-xs font-bold text-[#118a80]">
                      {Math.round(progress * 100)}%
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label="Generation completion"
                    aria-valuenow={Math.round(progress * 100)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className="h-2 overflow-hidden rounded-full bg-[#edf1ec]"
                  >
                    <div
                      style={{ width: `${progress * 100}%` }}
                      className="h-full rounded-full bg-[#118a80] transition-[width]"
                    />
                  </div>
                  <p className="mt-3 text-sm leading-7 text-[#607274]">
                    {job.step_message}
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {stages.map((stage, index) => (
                      <span
                        key={stage.id}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold ${job.status === "completed" || index <= stages.findIndex((item) => item.id === job.current_step) ? "bg-[#e6f5f2] text-[#118a80]" : "bg-[#fafaf8] text-[#8a999b]"}`}
                      >
                        <Check className="h-3 w-3" />
                        {stage.label}
                      </span>
                    ))}
                  </div>
                  <p className="mt-3 text-[10px] text-[#8a999b]">
                    Job reference: {job.job_id}
                  </p>
                </section>
              )}

              {draft && section && (
                <section className="space-y-5 rounded-3xl border border-[#e8eeea] bg-white p-4 sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-extrabold text-[#10292e]">
                        Preview the actual lesson
                      </h2>
                      <p className="mt-1 text-xs text-[#607274]">
                        {draft.topic} · {draft.programming_language} ·{" "}
                        {draft.grade_level}
                      </p>
                    </div>
                    <span className="rounded-full bg-[#e6f5f2] px-3 py-1 text-[10px] font-bold text-[#118a80]">
                      {draftState === "APPROVED"
                        ? "Published"
                        : draftState === "REJECTED"
                          ? "Needs revision"
                          : "Awaiting your review"}
                    </span>
                  </div>
                  <nav
                    aria-label="Draft sections"
                    className="flex flex-wrap gap-2"
                  >
                    {draft.sections.map((item, index) => (
                      <button
                        key={index}
                        type="button"
                        onClick={() => setSelectedSection(index)}
                        aria-current={
                          selectedSection === index ? "step" : undefined
                        }
                        className={`cursor-pointer rounded-full border px-3 py-2 text-xs font-bold ${selectedSection === index ? "border-[#ffa11f] bg-[#fff8ec] text-[#10292e]" : "border-[#e8eeea] text-[#607274]"}`}
                      >
                        {index + 1}. {item.title}
                      </button>
                    ))}
                  </nav>
                  {hasWhiteboard(section.whiteboard) && (
                    <WhiteboardPlayer
                      lesson={section.whiteboard}
                      endTitle="Whiteboard preview complete"
                      endDescription="Review the reading notes and checkpoint before publishing this lesson."
                    />
                  )}
                  <details className="rounded-2xl border border-[#e8eeea] p-4">
                    <summary className="cursor-pointer text-xs font-bold text-[#118a80]">
                      Reading notes and worked explanations
                    </summary>
                    <div className="pt-4">
                      <LessonBlocks blocks={section.blocks || []} />
                    </div>
                  </details>
                  {section.diagnostic_check && (
                    <LessonCheckpoint
                      key={selectedSection}
                      section={section}
                      onPass={() =>
                        toast.success(
                          "Checkpoint answer verified in this preview.",
                        )
                      }
                    />
                  )}
                  {job?.quality_report?.checks && (
                    <div className="flex flex-wrap gap-2">
                      {job.quality_report.checks.map((check) => (
                        <span
                          key={check}
                          className="inline-flex items-center gap-1 rounded-full bg-[#e6f5f2] px-2.5 py-1 text-[10px] font-bold text-[#118a80]"
                        >
                          <Check className="h-3 w-3" />
                          {check}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-3 border-t border-[#e8eeea] pt-4">
                    <button
                      type="button"
                      onClick={() => review("APPROVED")}
                      disabled={reviewing || draftState === "APPROVED"}
                      className="cursor-pointer rounded-full bg-[#118a80] px-4 py-2.5 text-xs font-bold text-white disabled:opacity-40"
                    >
                      {reviewing ? "Saving review…" : "Approve & publish"}
                    </button>
                    <button
                      type="button"
                      onClick={synthesizeDraftAudio}
                      disabled={synthesizingAudio}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#ffa11f] px-4 py-2.5 text-xs font-bold text-[#10292e] disabled:opacity-50"
                    >
                      {synthesizingAudio ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5" />
                      )}
                      {synthesizingAudio ? "Synthesizing…" : "Synthesize voice audio"}
                    </button>
                    <Link
                      href={`/teacher/lessons?lessonId=${encodeURIComponent(String(document?._id || draft._id))}&preview=1`}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#e6f5f2] px-4 py-2.5 text-xs font-bold text-[#118a80] hover:brightness-95"
                    >
                      Review in Lessons (Student View)
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                    <Link
                      href={lessonPlayerHref(draft)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#e8eeea] px-4 py-2.5 text-xs font-bold text-[#10292e]"
                    >
                      Open student player
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                    <Link
                      href="/teacher/groups"
                      className="rounded-full bg-[#fff8ec] px-4 py-2.5 text-xs font-bold text-[#a96310]"
                    >
                      Assign to a class
                    </Link>
                    <Link
                      href="/teacher/dashboard"
                      className="rounded-full border border-[#e8eeea] px-4 py-2.5 text-xs font-bold text-[#5a6e70] hover:text-[#10292e]"
                    >
                      Teacher Dashboard
                    </Link>
                    <button
                      type="button"
                      onClick={() => review("REJECTED")}
                      disabled={reviewing}
                      className="cursor-pointer px-3 text-xs font-bold text-[#8a999b]"
                    >
                      Mark for revision
                    </button>
                  </div>
                </section>
              )}
            </div>
            <aside className="space-y-4 xl:sticky xl:top-6">
              {/* Pipeline Status Banner */}
              <section className="rounded-3xl border border-[#d2ede7] bg-[#e6f5f2] p-5 space-y-3">
                <div className="flex items-center gap-2.5">
                  <MangoIcon size={34} />
                  <div>
                    <h2 className="text-sm font-extrabold text-[#10292e]">
                      ALMA Pipeline
                    </h2>
                    <p className="text-[11px] font-medium text-[#607274]">
                      AI Lesson Generator &amp; Review
                    </p>
                  </div>
                </div>
                <div className="rounded-2xl border border-[#118a80]/25 bg-white/80 px-3.5 py-2.5">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-[#118a80]">
                    <span className={`h-2 w-2 rounded-full ${aiStatus.ok ? "bg-emerald-500" : "bg-amber-500"}`} />
                    <span>{aiStatus.label}</span>
                  </div>
                  <p className="mt-1 text-[10px] font-medium text-[#607274]">
                    {aiStatus.detail}
                  </p>
                </div>
              </section>

              {/* Model & Provider Settings */}
              <section className="rounded-3xl border border-[#e8eeea] bg-white p-5 shadow-xs space-y-4">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-[#fff7ee] border border-[#ffd599] text-[#ffa11f] flex items-center justify-center shrink-0">
                    <Cpu className="h-4 w-4" />
                  </div>
                  <h2 className="text-sm font-extrabold text-[#10292e]">
                    Model &amp; Provider
                  </h2>
                </div>

                <Field label="LLM Provider">
                  <select
                    value={llmProvider}
                    onChange={(event) => {
                      const nextProvider = normalizeAiProvider(event.target.value);
                      const nextModel = getDefaultModelForProvider(nextProvider);
                      setLlmProvider(nextProvider);
                      setGeneratorModel(nextModel);
                      saveAiSettings(nextProvider, nextModel);
                    }}
                    className={inputClass}
                  >
                    {AI_PROVIDER_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="Generator Model">
                  <select
                    value={resolveModelForProvider(llmProvider, generatorModel)}
                    onChange={(event) => {
                      const nextModel = resolveModelForProvider(
                        llmProvider,
                        event.target.value,
                      );
                      setGeneratorModel(nextModel);
                      saveAiSettings(llmProvider, nextModel);
                    }}
                    className={inputClass}
                  >
                    <option value={AUTO_MODEL_VALUE}>
                      Auto (Backend Default)
                    </option>
                    {getModelsForProvider(llmProvider).map((modelName) => (
                      <option key={modelName} value={modelName}>
                        {modelName}
                      </option>
                    ))}
                  </select>
                </Field>

                <label className="flex items-center gap-2.5 rounded-xl border border-[#e8eeea] bg-[#fafaf8] px-3 py-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={testMode}
                    onChange={(e) => setTestMode(e.target.checked)}
                    className="h-4 w-4 accent-[#ffa11f]"
                  />
                  <span className="text-xs font-bold text-[#10292e]">
                    Fast 3-slide preview mode
                  </span>
                </label>
                <p className="text-[11px] text-[#8a999b]">
                  API keys are securely managed on the backend.
                </p>
              </section>

              {/* Voice Settings */}
              <section className="rounded-3xl border border-[#e8eeea] bg-white p-5 shadow-xs space-y-4">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-[#fce8ec] border border-[#f8c4ce] text-[#f25c78] flex items-center justify-center shrink-0">
                    <Mic className="h-4 w-4" />
                  </div>
                  <h2 className="text-sm font-extrabold text-[#10292e]">
                    Voice Settings
                  </h2>
                </div>

                <Field label="TTS Provider">
                  <select
                    value={voiceProvider}
                    onChange={(event) => setVoiceProvider(event.target.value)}
                    className={inputClass}
                  >
                    {VOICE_ENGINES.map((engine) => (
                      <option key={engine.value} value={engine.value}>
                        {engine.label}
                      </option>
                    ))}
                  </select>
                </Field>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold text-[#607274]">
                    <span>Speaking Rate</span>
                    <span className="font-mono text-[#10292e]">{speakingRate.toFixed(1)}×</span>
                  </div>
                  <input
                    type="range"
                    min={0.7}
                    max={1.4}
                    step={0.1}
                    value={speakingRate}
                    onChange={(e) => setSpeakingRate(Number(e.target.value))}
                    className="w-full accent-[#f25c78] cursor-pointer"
                  />
                </div>
              </section>

              {/* Connected Flow Link Card */}
              <section className="rounded-3xl border border-[#fae2b8] bg-white p-5">
                <h2 className="text-sm font-extrabold text-[#10292e]">
                  One connected lesson flow
                </h2>
                <p className="mt-2 text-xs leading-6 text-[#607274]">
                  Preview here, publish after review, then assign the lesson.
                  Students find its sections, whiteboards and checks in My
                  Lessons.
                </p>
                <Link
                  href="/my-lessons"
                  className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-[#118a80]"
                >
                  Explore My Lessons
                  <ChevronRight className="h-3.5 w-3.5" />
                </Link>
              </section>
            </aside>
          </div>
        </div>
      </main>
    </div>
  );
}

export default function AiLessonGenerationPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen w-full items-center justify-center bg-[#fff8ec]">
          <MangoIcon size={56} animated />
        </div>
      }
    >
      <AiLessonGenerationContent />
    </Suspense>
  );
}
