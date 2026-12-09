import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { ObjectId } from "mongodb";
import { MemoryStore } from "express-rate-limit";
import { createApp } from "../src/app.js";
import { db } from "../src/DB/db.connection.js";
import { normalizeAiLessonToDocument, normalizeAudioUrl, withClientLessonIds } from "../src/Utils/aiNormalizer.js";
import { resolveFastApiModel } from "../src/Utils/aiClient.js";
import lessonGenerationsService from "../src/Module/LessonGenerations/LessonGenerations.service.js";
import lessonGenerationsRepository from "../src/Module/LessonGenerations/LessonGenerations.repository.js";
import lessonsService from "../src/Module/Lessons/Lessons.service.js";
import lessonsRepository from "../src/Module/Lessons/Lessons.repository.js";
import runtimeService from "../src/Module/Runtime/Runtime.service.js";
import practiceService from "../src/Module/Practice/Practice.service.js";

process.env.JWT_SECRET = process.env.JWT_SECRET || randomBytes(32).toString("hex");
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || randomBytes(32).toString("hex");

function withAiEnv(t, url = "https://alma-ai.example") {
  const prev = process.env.AI_BACKEND_URL;
  process.env.AI_BACKEND_URL = url;
  t.after(() => {
    if (prev === undefined) delete process.env.AI_BACKEND_URL;
    else process.env.AI_BACKEND_URL = prev;
  });
}

function sampleAiLesson(overrides = {}) {
  return {
    lesson_id: "ai-lesson-101",
    current_version_no: 1,
    approved_version_no: null,
    current_state: "AWAITING_REVIEW",
    spec: {
      subject: "Computer Science",
      topic: "For Loops in Python",
      programming_language: "Python",
      grade_level: "Grade 8",
      learning_objectives: ["Use range() in a for loop"],
      target_duration_minutes: 15,
    },
    content: {
      title: "For Loops in Python",
      programming_language: "Python",
      grade_level: "Grade 8",
      target_duration_minutes: 15,
      introduction: [{ type: "paragraph", text: "Loops repeat work cleanly." }],
      sections: [
        {
          order: 1,
          title: "Counting with range()",
          purpose: "Show how range() counts from zero.",
          covers_objectives: ["Use range() in a for loop"],
          blocks: [
            { type: "paragraph", text: "range(3) produces 0, 1, and 2." },
            { type: "code", language: "python", code: "for i in range(3):\n    print(i)", expected_output: "0\n1\n2" },
          ],
          diagnostic_check: {
            concept_tag: "zero_indexing",
            question_text: "What does range(3) start at?",
            options: ["0", "1", "3"],
            correct_answer: "0",
            misconception_map: { "1": "Python range starts at 0 by default." },
            explanation: "range(3) yields 0, 1, 2.",
          },
          remediation_blocks: [{ type: "paragraph", text: "Remember: Python counts from 0." }],
        },
      ],
      conclusion: [{ type: "paragraph", text: "Well done!" }],
    },
    segmentation: {
      lesson_title: "For Loops in Python",
      total_segments: 1,
      est_total_duration_minutes: 1,
      topics: [
        {
          topic_title: "Counting with range()",
          order: 1,
          purpose: "Show how range() counts",
          segments: [
            {
              topic_title: "Counting with range()",
              order_in_topic: 1,
              order_in_lesson: 1,
              title: "Counting with range()",
              narration_text: "Python starts counting at zero.",
              word_count: 6,
              est_seconds: 30,
              audio_url: "https://alma-ai.example/api/v1/audio/seg_1.mp3",
            },
          ],
        },
      ],
    },
    ...overrides,
  };
}

test("normalizeAiLessonToDocument flattens segments, compiles whiteboards, and preserves version history", () => {
  assert.equal(normalizeAudioUrl("https://alma-ai.example/api/v1/audio/seg_1.mp3"), "/api/v1/audio/seg_1.mp3");

  const v1 = normalizeAiLessonToDocument(sampleAiLesson(), null, { course_id: "c1", created_by: "t1" });
  assert.equal(v1.lesson_id, "ai-lesson-101");
  assert.equal(v1.versions.length, 1);
  assert.equal(v1.versions[0].segments[0].audio_url, "/api/v1/audio/seg_1.mp3");
  assert.ok(v1.versions[0].sections[0].whiteboard.scenes.length > 0);

  const v2 = normalizeAiLessonToDocument(
    sampleAiLesson({ current_version_no: 2, current_state: "APPROVED", approved_version_no: 2 }),
    { ...v1, _id: new ObjectId() },
    { teacher_feedback: "Looks great" },
  );
  assert.equal(v2.versions.length, 2);
  assert.equal(v2.approved_version_no, 2);
  assert.equal(withClientLessonIds(v2).current_state, "APPROVED");
});

test("lesson generation & polling syncs completed AI lesson to MongoDB", async (t) => {
  withAiEnv(t);
  const storedJobs = new Map();
  let upsertedLesson = null;

  t.mock.method(lessonGenerationsRepository, "create", async (doc) => {
    const saved = { ...doc, _id: new ObjectId() };
    storedJobs.set(doc.job_id, saved);
    return saved;
  });
  t.mock.method(lessonGenerationsRepository, "findByJobId", async (id) => storedJobs.get(id) || null);
  t.mock.method(lessonGenerationsRepository, "update", async (id, patch) => {
    const existing = storedJobs.get(id);
    const updated = { ...existing, ...patch };
    storedJobs.set(id, updated);
    return updated;
  });
  t.mock.method(lessonsRepository, "findById", async () => upsertedLesson);
  t.mock.method(lessonsRepository, "upsertByLessonId", async (lessonId, data) => {
    upsertedLesson = { ...data, _id: new ObjectId(), lesson_id: lessonId };
    return upsertedLesson;
  });

  const mockFetch = async (url) => {
    if (url.endsWith("/api/v1/lesson-generations")) {
      return new Response(JSON.stringify({ job_id: "job_ai_1", status: "pending", current_step: "queued", progress_percent: 0 }), { status: 202 });
    }
    if (url.endsWith("/api/v1/lesson-generations/job/job_ai_1")) {
      return new Response(JSON.stringify({ job_id: "job_ai_1", status: "completed", current_step: "completed", progress_percent: 1, lesson_id: "ai-lesson-101" }), { status: 200 });
    }
    if (url.endsWith("/api/v1/lessons/ai-lesson-101")) {
      return new Response(JSON.stringify(sampleAiLesson()), { status: 200 });
    }
    return new Response("Not found", { status: 404 });
  };

  const created = await lessonGenerationsService.createGenerationRequest(
    { topic: "For Loops in Python", objectives: ["Use range()"], model: "gemini-2.5-flash-lite" },
    { fetchImpl: mockFetch },
  );
  assert.equal(created.job_id, "job_ai_1");
  assert.equal(created.model, "gemini-2.5-flash-lite");

  const polled = await lessonGenerationsService.getGenerationByJobId("job_ai_1", { fetchImpl: mockFetch });
  assert.equal(polled.status, "completed");
  assert.ok(upsertedLesson);
  assert.equal(polled.lesson_id, String(upsertedLesson._id));
});

test("lesson approve, reject, and cold-start 404 regenerate recovery work cleanly", async (t) => {
  withAiEnv(t);
  let storedLesson = {
    ...normalizeAiLessonToDocument(sampleAiLesson()),
    _id: new ObjectId(),
  };

  t.mock.method(lessonsRepository, "findById", async () => storedLesson);
  t.mock.method(lessonsRepository, "update", async (_id, patch) => {
    storedLesson = { ...storedLesson, ...patch };
    return storedLesson;
  });
  t.mock.method(lessonGenerationsRepository, "create", async (doc) => ({ ...doc, _id: new ObjectId() }));

  const mockFetch = async (url) => {
    if (url.endsWith("/approve")) return new Response(JSON.stringify({ status: "approved" }), { status: 200 });
    if (url.endsWith("/reject")) return new Response(JSON.stringify({ status: "rejected" }), { status: 200 });
    if (url.endsWith("/regenerate")) return new Response(JSON.stringify({ detail: "Not found in memory" }), { status: 404 });
    if (url.endsWith("/api/v1/lessons/generate")) {
      return new Response(JSON.stringify({ job_id: "job_regen_2", status: "pending", current_step: "queued", progress_percent: 0 }), { status: 202 });
    }
    return new Response("Not found", { status: 404 });
  };

  const approved = await lessonsService.approveLessonVersion(String(storedLesson._id), {}, { fetchImpl: mockFetch });
  assert.equal(approved.current_state, "APPROVED");
  assert.equal(approved.approved_version_no, 1);

  const rejected = await lessonsService.rejectLessonVersion(String(storedLesson._id), { rejection_reason: "Add trace table" }, { fetchImpl: mockFetch });
  assert.equal(rejected.current_state, "REJECTED");
  assert.equal(rejected.versions[0].teacher_feedback, "Add trace table");

  const regenJob = await lessonsService.regenerateLessonVersion(String(storedLesson._id), { teacher_feedback: "Add trace table" }, { _id: "teacher-1" }, { fetchImpl: mockFetch });
  assert.equal(regenJob.job_id, "job_regen_2");
  assert.equal(regenJob.target_lesson_id, String(storedLesson._id));
});

test("runtime profile, session start, checkpoint answer, and practice submit work end-to-end", async (t) => {
  withAiEnv(t);
  const studentId = new ObjectId();
  const courseId = new ObjectId();
  const lessonDoc = {
    ...normalizeAiLessonToDocument(sampleAiLesson({ current_state: "APPROVED", approved_version_no: 1 })),
    _id: new ObjectId(),
    course_id: courseId,
  };
  const studentDoc = {
    _id: studentId,
    role: "student",
    first_name: "Layla",
    last_name: "Hassan",
    email: "layla@example.com",
    student_code: "STU-3001",
    grade_level: "Grade 8",
    current_streak: 4,
    lessons_completed: 2,
    enrolled_courses: [courseId],
    struggling_concepts: [],
  };

  const sessions = new Map();
  const practiceSets = new Map();

  t.mock.method(lessonsRepository, "findById", async () => lessonDoc);
  t.mock.method(db, "collection", (name) => {
    if (name === "students") {
      return {
        findOne: async () => studentDoc,
        updateOne: async () => ({ modifiedCount: 1 }),
      };
    }
    if (name === "student_lesson_sessions") {
      return {
        findOne: async ({ session_id }) => sessions.get(session_id) || null,
        find: () => ({ sort: () => ({ limit: () => ({ toArray: async () => [...sessions.values()] }) }) }),
        updateOne: async ({ session_id }, update) => {
          const cur = sessions.get(session_id) || { ...(update.$setOnInsert || {}), checkpoint_logs: [], dialogue_logs: [] };
          const next = { ...cur, ...(update.$set || {}) };
          if (update.$push?.checkpoint_logs) next.checkpoint_logs = [...(cur.checkpoint_logs || []), update.$push.checkpoint_logs];
          sessions.set(session_id, next);
          return { modifiedCount: 1 };
        },
      };
    }
    if (name === "practice_sets") {
      return {
        findOne: async (q) => {
          const id = q.practice_id || q.$or?.[0]?.practice_id || q.$or?.[1]?.practice_id;
          return practiceSets.get(id) || [...practiceSets.values()][0] || null;
        },
        find: () => ({ sort: () => ({ limit: () => ({ toArray: async () => [...practiceSets.values()] }) }) }),
        updateOne: async ({ practice_id }, update) => {
          const next = { ...(practiceSets.get(practice_id) || {}), ...(update.$set || {}), practice_id };
          practiceSets.set(practice_id, next);
          return { modifiedCount: 1 };
        },
      };
    }
    return { findOne: async () => null, updateOne: async () => ({ modifiedCount: 0 }) };
  });

  const mockFetch = async (url) => {
    if (url.includes("/runtime/students/")) {
      return new Response(JSON.stringify({ student_id: "STU-3001", first_name: "Layla", last_name: "Hassan", email: "layla@example.com", student_code: "STU-3001", grade_level: "Grade 8", current_streak: 4, lessons_completed: 2 }), { status: 200 });
    }
    if (url.includes("/runtime/lessons/") && url.endsWith("/start")) {
      return new Response(JSON.stringify({ session_id: "sess_99", lesson_id: "ai-lesson-101", lesson_title: "For Loops in Python", personalized_wrapper: { prefix_audio_text: "Welcome back, Layla!", streak: 4, student_name: "Layla" }, total_segments: 1, est_duration_minutes: 1 }), { status: 200 });
    }
    if (url.endsWith("/checkpoints/answer")) {
      return new Response(JSON.stringify({ is_correct: false, explanation: "range(3) starts at 0.", detected_misconception: "Assumed 1-based indexing", action: "ROUTE_TO_REMEDIATION", remediation_blocks: [{ type: "paragraph", text: "Starts at 0." }], current_streak: 4, feedback_message: "Try starting at 0." }), { status: 200 });
    }
    if (url.endsWith("/api/v1/practice/generate")) {
      return new Response(JSON.stringify({ practice_id: "prac_1", topic: "For Loops", programming_language: "Python", grade_level: "Grade 8", puzzles: [], exercises: [{ title: "Count", difficulty: "easy", task_description: "Print 1..4", starter_code: "", solution_code: "for i in range(1,5): print(i)", expected_output: "1\n2\n3\n4" }] }), { status: 201 });
    }
    if (url.endsWith("/api/v1/practice/prac_1/submit")) {
      return new Response(JSON.stringify({ passed: true, next_difficulty: "medium", feedback: "Great loop!" }), { status: 200 });
    }
    return new Response("Not found", { status: 404 });
  };

  const authUser = { _id: studentId, role: "student", student_code: "STU-3001", enrolled_courses: [courseId] };
  const profile = await runtimeService.getStudentProfile("me", authUser, { fetchImpl: mockFetch });
  assert.equal(profile.student_id, "STU-3001");
  assert.equal(profile.current_streak, 4);

  const started = await runtimeService.startLessonSession(String(lessonDoc._id), { student_id: "STU-3001" }, authUser, { fetchImpl: mockFetch });
  assert.equal(started.session_id, "sess_99");
  assert.equal(started.personalized_wrapper.prefix_audio_text, "Welcome back, Layla!");

  const evalRes = await runtimeService.answerCheckpoint(String(lessonDoc._id), { session_id: "sess_99", student_id: "STU-3001", section_order: 1, selected_option: "1" }, authUser, { fetchImpl: mockFetch });
  assert.equal(evalRes.is_correct, false);
  assert.equal(evalRes.action, "ROUTE_TO_REMEDIATION");

  const genPractice = await practiceService.generatePracticeSet({ topic: "For Loops" }, { _id: "teacher-1", role: "teacher" }, { fetchImpl: mockFetch });
  assert.equal(genPractice.practice_id, "prac_1");

  const submitPractice = await practiceService.submitSolution("prac_1", { submitted_code: "for i in range(1,5): print(i)", current_difficulty: "easy" }, authUser, { fetchImpl: mockFetch });
  assert.equal(submitPractice.passed, true);
  assert.equal(submitPractice.next_difficulty, "medium");
});

test("app routes mount curriculum, jobs, runtime, practice, and public audio with proper guards", async (t) => {
  const app = createApp({ storeFactory: () => new MemoryStore() });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  // Protected AI routes reject anonymous callers with 401
  for (const path of ["/api/v1/jobs", "/api/v1/practice", "/api/v1/runtime/students/STU-3001"]) {
    const res = await fetch(`${base}${path}`);
    assert.equal(res.status, 401, path);
  }

  // Invalid audio path rejects cleanly with 404 (not blocked with 401 since /audio/ is public noauth)
  const audioBad = await fetch(`${base}/api/v1/audio/not-valid-file.txt`);
  assert.equal(audioBad.status, 404);
});

test("runtime personalized segment audio, checkpoint, and complete forward personalization & segment order", async (t) => {
  withAiEnv(t);
  const studentId = new ObjectId();
  const courseId = new ObjectId();
  const lessonDoc = {
    ...normalizeAiLessonToDocument(sampleAiLesson({ current_state: "APPROVED", approved_version_no: 1 })),
    _id: new ObjectId(),
    course_id: courseId,
  };
  const studentDoc = {
    _id: studentId,
    role: "student",
    first_name: "Layla",
    last_name: "Hassan",
    email: "layla@example.com",
    student_code: "STU-3001",
    grade_level: "Grade 8",
    current_streak: 4,
    lessons_completed: 2,
    enrolled_courses: [courseId],
    struggling_concepts: [],
  };

  const calls = [];
  t.mock.method(lessonsRepository, "findById", async () => lessonDoc);
  t.mock.method(lessonsRepository, "update", async () => lessonDoc);
  t.mock.method(db, "collection", (name) => {
    if (name === "students") {
      return {
        findOne: async () => studentDoc,
        updateOne: async () => ({ modifiedCount: 1 }),
      };
    }
    if (name === "student_lesson_sessions") {
      return {
        findOne: async () => null,
        updateOne: async () => ({ modifiedCount: 1 }),
      };
    }
    return { findOne: async () => null, updateOne: async () => ({ modifiedCount: 0 }) };
  });

  const mockFetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url, body });
    if (url.endsWith("/segments/1/audio")) {
      return new Response(
        JSON.stringify({
          segment_order: 1,
          prefix_text: "Welcome back, Layla!",
          prefix_audio_url: "/api/v1/audio/prefix_1.mp3",
          core_text: "Python starts counting at zero.",
          core_audio_url: "https://alma-ai.example/api/v1/audio/seg_1.mp3",
          suffix_text: "Ready for the quick check?",
          suffix_audio_url: "/api/v1/audio/suffix_1.mp3",
        }),
        { status: 200 },
      );
    }
    if (url.endsWith("/checkpoints/answer")) {
      return new Response(
        JSON.stringify({
          is_correct: true,
          feedback_message: "Spot on, Layla!",
          current_streak: 5,
          action: "CONTINUE",
        }),
        { status: 200 },
      );
    }
    if (url.endsWith("/complete")) {
      return new Response(
        JSON.stringify({ status: "completed", current_streak: 5 }),
        { status: 200 },
      );
    }
    return new Response("Not found", { status: 404 });
  };

  const authUser = { _id: studentId, role: "student", student_code: "STU-3001", enrolled_courses: [courseId] };

  // With use_personalized: true, AI backend is called even though seg_1.mp3 is cached on the lesson
  const personalized = await runtimeService.getSlideAudioBundle(
    String(lessonDoc._id),
    1,
    { student_id: "STU-3001", use_personalized: true },
    authUser,
    { fetchImpl: mockFetch },
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.use_personalized, true);
  assert.equal(personalized.prefix_text, "Welcome back, Layla!");
  assert.equal(personalized.prefix_audio_url, "/api/v1/audio/prefix_1.mp3");
  assert.equal(personalized.core_text, "Python starts counting at zero.");
  assert.equal(personalized.core_audio_url, "/api/v1/audio/seg_1.mp3");
  assert.equal(personalized.suffix_text, "Ready for the quick check?");
  assert.equal(personalized.suffix_audio_url, "/api/v1/audio/suffix_1.mp3");

  // With use_personalized: false, cached core audio is returned without hitting AI backend
  const nonPersonalized = await runtimeService.getSlideAudioBundle(
    String(lessonDoc._id),
    1,
    { student_id: "STU-3001", use_personalized: false },
    authUser,
    { fetchImpl: mockFetch },
  );
  assert.equal(calls.length, 1);
  assert.equal(nonPersonalized.prefix_audio_url, null);
  assert.equal(nonPersonalized.core_audio_url, "/api/v1/audio/seg_1.mp3");
  assert.equal(nonPersonalized.suffix_audio_url, null);

  // Checkpoint answer and complete forward current_segment_order
  const chk = await runtimeService.answerCheckpoint(
    String(lessonDoc._id),
    { session_id: "sess_99", student_id: "STU-3001", section_order: 1, current_segment_order: 3, selected_option: "0" },
    authUser,
    { fetchImpl: mockFetch },
  );
  assert.equal(chk.current_streak, 5);
  assert.equal(calls[1].body.current_segment_order, 3);

  const comp = await runtimeService.completeLessonSession(
    String(lessonDoc._id),
    { session_id: "sess_99", student_id: "STU-3001", current_segment_order: 4 },
    authUser,
    { fetchImpl: mockFetch },
  );
  assert.equal(comp.status, "completed");
  assert.equal(calls[2].body.current_segment_order, 4);
});

test("resolveFastApiModel preserves supported models, preserves null, and migrates deprecated IDs", () => {
  assert.equal(resolveFastApiModel("gemini-2.5-flash-lite", "gemini"), "gemini-2.5-flash-lite");
  assert.equal(resolveFastApiModel("gemini-2.5-flash", "gemini"), "gemini-2.5-flash");
  assert.equal(resolveFastApiModel("gemini-3.5-flash-lite", "gemini"), "gemini-3.5-flash-lite");

  assert.equal(resolveFastApiModel("openai/gpt-oss-120b", "groq"), "openai/gpt-oss-120b");
  assert.equal(resolveFastApiModel("qwen/qwen3.8-27b", "groq"), "qwen/qwen3.8-27b");
  assert.equal(resolveFastApiModel("openai/gpt-oss-20b", "groq"), "openai/gpt-oss-20b");

  assert.equal(resolveFastApiModel("google/gemma-4-31b-it:free", "openrouter"), "google/gemma-4-31b-it:free");
  assert.equal(resolveFastApiModel("google/gemma-4-26b-a4b-it:free", "openrouter"), "google/gemma-4-26b-a4b-it:free");
  assert.equal(resolveFastApiModel("nvidia/nemotron-3.5-lightning:free", "openrouter"), "nvidia/nemotron-3.5-lightning:free");
  assert.equal(resolveFastApiModel("meta/muse-ember-1.1:free", "openrouter"), "meta/muse-ember-1.1:free");

  assert.equal(resolveFastApiModel(null, "gemini"), null);
  assert.equal(resolveFastApiModel(null, "groq"), null);
  assert.equal(resolveFastApiModel("", "openrouter"), null);

  assert.equal(resolveFastApiModel("llama-3.3-70b-versatile", "groq"), "openai/gpt-oss-120b");
  assert.equal(resolveFastApiModel("llama-3.1-8b-instant", "groq"), "openai/gpt-oss-120b");
  assert.equal(resolveFastApiModel("meta-llama/llama-4-scout-17b-16e-instruct", "openrouter"), "google/gemma-4-31b-it:free");
  assert.equal(resolveFastApiModel("google/gemini-2.5-flash", "openrouter"), "google/gemma-4-31b-it:free");
  assert.equal(resolveFastApiModel("gemini-2.5-flash-lite", "groq"), "openai/gpt-oss-120b");
  assert.equal(resolveFastApiModel("gemini-2.5-flash", "openrouter"), "google/gemma-4-31b-it:free");
});
