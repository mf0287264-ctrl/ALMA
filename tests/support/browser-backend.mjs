import { randomBytes } from "node:crypto";
import { MongoClient } from "mongodb";
import { writeFile, rm, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MongoMemoryServer } from "mongodb-memory-server";

const memoryMongo = process.env.ALMA_E2E_MONGODB_URI ? null : await MongoMemoryServer.create({ binary: { downloadDir: join(tmpdir(), "alma-mongodb-binaries") } });
const uri = process.env.ALMA_E2E_MONGODB_URI || memoryMongo.getUri();
const destination = new URL(uri);
if (destination.protocol !== "mongodb:" || !["localhost", "127.0.0.1", "[::1]"].includes(destination.hostname))
  throw new Error("Browser tests require a local MongoDB instance.");

const database = `ALMA_e2e_${randomBytes(8).toString("hex")}`;
const scratch = await mkdtemp(join(tmpdir(), "alma-e2e-uploads-"));
process.chdir(scratch);
Object.assign(process.env, {
  MONGODB_URI: uri,
  DB_NAME: database,
  NODE_ENV: "test",
  JWT_SECRET: randomBytes(32).toString("hex"),
  JWT_REFRESH_SECRET: randomBytes(32).toString("hex"),
  AI_BACKEND_URL: "",
  GEMINI_API_KEY: "",
  CHALLENGE_SANDBOX_URL: "",
  CHALLENGE_GENERATION_EXTERNAL_WORKER: "",
});

const cleanupClient = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
await cleanupClient.connect();
const { database_connect, db } = await import("../../src/DB/db.connection.js");
const { createApp } = await import("../../src/app.js");
const { ChallengesService } = await import("../../src/Module/Challenges/Challenges.service.js");
const { createQuestions } = await import("../../src/Module/Challenges/questionBank.js");
const { generateChallengeQuestions } = await import("../../src/Module/Challenges/challengeGeneration.js");
const { PYTHON_COURSE, PYTHON_LESSON_PLANS, toLessonDocument } = await import("../../src/Seed/lessonDocuments.js");
await database_connect();
const { default: auth } = await import("../../src/Module/Auth/Auth.service.js");
const { hashPassword } = await import("../../src/Utils/argon2.util.js");
const administrator = await db.collection("admins").insertOne({
  email: "browser-administrator@example.test",
  first_name: "Browser",
  last_name: "Administrator",
  role: "admin",
  admin_code: "ADM-BROWSER-TEST",
  auth_version: 0,
  is_active: true,
  password_hash: await hashPassword(randomBytes(24).toString("hex")),
});
const tokens = await auth.generateTokenPair({ id: String(administrator.insertedId), role: "admin", auth_version: 0 });
const fixturePath = process.env.ALMA_E2E_FIXTURE_PATH;
if (!fixturePath) throw new Error("Run browser tests through the Playwright configuration.");
const course = await db.collection("courses").insertOne({ ...PYTHON_COURSE });
for (const plan of PYTHON_LESSON_PLANS) {
  const module = await db.collection("modules").insertOne({
    course_id: String(course.insertedId),
    title: plan.module.title,
    description: plan.module.description,
    order: plan.module.order,
    status: "published",
  });
  await db.collection("lessons").insertOne(toLessonDocument(plan, String(course.insertedId), String(module.insertedId)));
}
const timing = {
  version: 1, duration_seconds: 6,
  cues: [
    { scene_id: "voice-1", text: "Set x to four.", start_seconds: 0, end_seconds: 2, words: ["Set", "x", "to", "four."].map((text, index) => ({ text, start_seconds: index * 0.5, end_seconds: index * 0.5 + 0.4 })) },
    { scene_id: "voice-2", text: "Add two to x.", start_seconds: 2, end_seconds: 4, words: ["Add", "two", "to", "x."].map((text, index) => ({ text, start_seconds: 2 + index * 0.5, end_seconds: 2.4 + index * 0.5 })) },
    { scene_id: "voice-3", text: "The result is six.", start_seconds: 4, end_seconds: 6, words: ["The", "result", "is", "six."].map((text, index) => ({ text, start_seconds: 4 + index * 0.5, end_seconds: 4.4 + index * 0.5 })) },
  ],
};
const voiceBoard = {
  id: "browser-voice-board", title: "Follow the value of x", duration_seconds: 12,
  narration: timing.cues.map((cue) => cue.text).join(" "), audio_url: "/api/v1/audio/browser-sync.wav", audio_timing: timing,
  scenes: [
    { id: "voice-page", action_type: "clear", time_offset: 0, payload: { title: "Trace the assignments" } },
    { id: "voice-title", action_type: "draw_text", time_offset: 0, payload: { content: "Trace the assignments", position: [400, 50], style: { fontSize: 24, textAnchor: "middle" } } },
    ...timing.cues.map((cue, index) => ({ id: cue.scene_id, action_type: "draw_caption", time_offset: index * 4, payload: { content: cue.text, index, total: 3, estimatedDurationSeconds: 4 } })),
    { id: "voice-code-1", action_type: "draw_code_block", time_offset: 0.2, payload: { code: "x = 4\nx = x + 2\nprint(x)", position: [90, 110], width: 620, active_line: 1 } },
    { id: "voice-code-2", action_type: "draw_code_block", time_offset: 4.2, payload: { code: "x = 4\nx = x + 2\nprint(x)", position: [90, 110], width: 620, active_line: 2 } },
    { id: "voice-code-3", action_type: "draw_code_block", time_offset: 8.2, payload: { code: "x = 4\nx = x + 2\nprint(x)", position: [90, 110], width: 620, active_line: 3, output: "6" } },
  ].sort((a, b) => a.time_offset - b.time_offset),
};
const voiceLesson = await db.collection("lessons").insertOne({
  topic: "Narration and assignment", course_id: String(course.insertedId), programming_language: "Python", status: "published", approved_version_no: 1, current_version_no: 1,
  versions: [{ version_no: 1, state: "APPROVED", sections: [{ order: 1, title: "Follow the value of x", purpose: "Trace an assignment and explain the value that is printed.", covers_objectives: ["Trace a variable through successive assignments"], blocks: [{ type: "code", language: "Python", code: "x = 4\nx = x + 2\nprint(x)", expected_output: "6" }], whiteboard: voiceBoard }], segments: [{ order_in_lesson: 1, title: "Follow the value of x", topic_title: "Follow the value of x", narration_text: voiceBoard.narration, est_seconds: 12, audio_url: voiceBoard.audio_url, audio_timing: timing }] }],
});
await writeFile(fixturePath, JSON.stringify({ administratorAccessToken: tokens.accessToken, database, mongoUri: uri, voiceLessonId: String(voiceLesson.insertedId), courseId: String(course.insertedId), audioTiming: timing }), { mode: 0o600 });

// Test-only fixture content exercises the production schema, sandbox and review
// stages without a paid provider or a live application database.
const fixtureGenerator = async (specification, options) => {
  const questions = createQuestions(specification).map(({ id, function_name, ...question }, index) => {
    question.prompt = `Round ${index + 1}. ${question.prompt}`;
    if (question.type === "coding") {
      question.tests = question.tests.map(({ args, expected, public: visible }) => ({ args, expected, public: visible }));
      const fee = Number(question.prompt.match(/fee of (\d+)/)?.[1]);
      const threshold = Number(question.prompt.match(/at least (\d+)|greater than (\d+)/)?.slice(1).find(Boolean));
      const factor = Number(question.prompt.match(/multiples of (\d+)/)?.[1]);
      question.reference_solution = question.topic === "variables" ? `function solve(price, quantity) { return price * quantity + ${fee}; }` : question.topic === "conditionals" ? `function solve(total) { return total >= ${threshold} ? total - ${Number(question.prompt.match(/subtract (\d+)/)?.[1])} : total; }` : question.topic === "loops" ? `function solve(n) { const count = Math.floor(n / ${factor}); return ${factor} * count * (count + 1) / 2; }` : question.topic === "functions" ? "function solve(values, target) { return values.filter(value => value === target).length; }" : `function solve(values) { return values.filter(value => value > ${threshold}); }`;
    }
    return question;
  });
  return await generateChallengeQuestions(specification, { ...options, generate: async (prompt) => prompt.startsWith("Independently") ? { checks: questions.map((_, index) => ({ index, passed: true, issues: [] })) } : { questions } });
};
const server = createApp({ registrationMax: 200, challengeService: new ChallengesService({ generateQuestions: fixtureGenerator }) }).listen(5100, "127.0.0.1", () => console.log("Isolated browser-test API ready."));
let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  server.closeAllConnections();
  server.close();
  await cleanupClient.db(database).dropDatabase();
  await cleanupClient.close();
  await memoryMongo?.stop();
  await rm(fixturePath, { force: true });
  await rm(scratch, { recursive: true, force: true });
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
