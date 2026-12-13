import { randomUUID } from "node:crypto";
import { z } from "zod";
import { generateJson } from "../LessonGenerations/generationWorker.js";
import { aiJsonRequest, isAiBackendConfigured } from "../../Utils/aiClient.js";
import { inspectInput, httpError } from "../../Security/input.js";
import { evaluateCode } from "./sandbox.js";

const common = {
  title: z.string().min(3).max(120),
  topic: z.enum(["variables", "conditionals", "loops", "functions", "arrays"]),
  prompt: z.string().min(20).max(2000),
  explanation: z.string().min(40).max(2000),
};
const mcqSchema = z.object({ ...common, type: z.literal("mcq"), code: z.string().max(6000).optional(), options: z.array(z.string().min(1).max(500)).length(4), correct_index: z.number().int().min(0).max(3) }).strict();
const codingSchema = z.object({ ...common, type: z.literal("coding"), starter_code: z.string().min(5).max(3000), reference_solution: z.string().min(10).max(12000), tests: z.array(z.object({ args: z.array(z.unknown()).max(5), expected: z.unknown(), public: z.boolean() }).strict()).min(6).max(12) }).strict();
const bugHuntSchema = codingSchema.extend({ type: z.literal("bug_hunt"), bug_description: z.string().min(20).max(500) });

export function challengeAiAvailable() {
  return Boolean(process.env.GEMINI_API_KEY?.trim()) || (process.env.CHALLENGE_AI_PROVIDER === "service" && isAiBackendConfigured());
}

const CONTRACT = `Return JSON {questions:[...]}. Each question must match the requested mode and language, be original, self-contained, solvable at the supplied difficulty, and use the requested topic. Mixed means a balanced selection of variables, conditionals, loops, functions and arrays.
For MCQ: {type:"mcq",topic,title,prompt,code?:string,options:[exactly four distinct strings],correct_index:0..3,explanation:string}. Exactly one option must be correct. Include all inputs. Explain the complete reasoning, not just the answer. Do not require external libraries, input(), browser APIs, files, or network.
For coding: {type:"coding",topic,title,prompt,starter_code,reference_solution,tests:[{args:[JSON arguments],expected:JSON return value,public:boolean}],explanation}. Specify a synchronous function named solve, with exactly the same parameters in the prompt, starter_code and reference_solution. Students return JSON-compatible values, not stdout. JavaScript uses function solve(...) {...}; Python uses def solve(...):. Give 6-12 distinct deterministic tests with exactly two public examples. Include boundary and empty inputs when valid. Tests must match the requirements, and the reference solution must pass every test. Use bounded inputs and output. No packages, time, randomness, JS promises, network, files, or console input. Never put expected hidden outputs in the prompt, starter_code or explanation. Keep reference code private.
Use concise titles (3-120 characters), precise prompts (20-2000 characters) and detailed explanations (40-2000 characters). Return only the documented fields, with the exact requested number of questions.`;
const BUG_HUNT_CONTRACT = `For bug_hunt, use the coding contract with type:"bug_hunt" and bug_description:string describing an observable symptom (20-500 characters). The starter_code must be a complete runnable implementation with a reproducible logic error. The private reference_solution must repair it. At least one test must fail for the starter and every test must pass for the reference. Give clear requirements and preserve the solve signature. Do not put the repaired code or hidden outputs in student-visible fields.`;

function parseQuestions(raw, specification) {
  inspectInput(raw);
  if (!raw || !Array.isArray(raw.questions) || raw.questions.length !== specification.rounds) throw new Error(`Generate exactly ${specification.rounds} questions.`);
  const schema = specification.mode === "mcq" ? mcqSchema : specification.mode === "bug_hunt" ? bugHuntSchema : codingSchema;
  const titles = new Set();
  return raw.questions.map((item, index) => {
    const parsed = schema.safeParse(item);
    if (!parsed.success) throw new Error(`Question ${index + 1}: ${parsed.error.issues[0]?.message}`);
    const question = parsed.data;
    if (specification.topic !== "mixed" && question.topic !== specification.topic) throw new Error(`Question ${index + 1} must use the requested topic.`);
    const fingerprint = question.prompt.trim().toLowerCase();
    if (titles.has(fingerprint)) throw new Error("Use different tasks for every round.");
    titles.add(fingerprint);
    if (question.type === "mcq" && new Set(question.options.map((option) => option.trim().toLowerCase())).size !== 4) throw new Error(`Question ${index + 1} needs four distinct options.`);
    if (question.type !== "mcq") {
      if (question.tests.filter((test) => test.public).length !== 2) throw new Error(`Question ${index + 1} needs exactly two public examples.`);
      if (new Set(question.tests.map((test) => JSON.stringify(test.args))).size !== question.tests.length) throw new Error(`Question ${index + 1} needs distinct test inputs.`);
      if (question.tests.some((test) => test.expected === undefined || JSON.stringify(test).length > 24000)) throw new Error(`Question ${index + 1} contains an invalid or oversized test.`);
      if (/\bunchanged\b|do not (?:mutate|modify) (?:the )?inputs?/i.test(question.prompt)) question.tests = question.tests.map((test) => ({ ...test, immutable_inputs: true }));
    }
    return { ...question, id: randomUUID(), ...(question.type !== "mcq" ? { function_name: "solve" } : {}) };
  });
}

/** Injectable provider and runner let tests exercise the real validation pipeline offline. */
export async function generateChallengeQuestions(specification, { generate, runner = evaluateCode, report = async () => {} } = {}) {
  if (!generate) {
    if (process.env.CHALLENGE_AI_PROVIDER === "service" && isAiBackendConfigured()) {
      generate = async (prompt) => aiJsonRequest("/api/v1/challenges/generate", { method: "POST", body: { task: prompt.startsWith("Independently") ? "review" : prompt.includes("Repair these questions.") ? "repair" : "generate", specification, prompt }, timeoutMs: 45000 });
    } else if (process.env.GEMINI_API_KEY?.trim()) {
      generate = (prompt) => generateJson(prompt, { model: process.env.CHALLENGE_AI_MODEL || process.env.GEMINI_MODEL || "gemini-2.5-flash", signal: AbortSignal.timeout(45000) });
    } else throw httpError(503, "AI question generation is not connected. Trial questions are ready to play.");
  }
  const safeSpecification = { mode: specification.mode, language: specification.language, topic: specification.topic, difficulty: specification.difficulty, rounds: specification.rounds, grade_level: specification.grade_level || "secondary school" };
  const prompt = `You are a careful ALMA programming teacher preparing a fair live competition. ${CONTRACT}\n${safeSpecification.mode === "bug_hunt" ? BUG_HUNT_CONTRACT : ""}\nSpecification: ${JSON.stringify(safeSpecification)}`;
  await report("authoring", "Creating questions for the selected topic and difficulty.");
  let raw = await generate(prompt);
  let questions;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      questions = parseQuestions(raw, safeSpecification);
      await report("validating", "Checking question structure, examples, and sandbox reference solutions.");
      for (const [index, question] of questions.entries()) {
        if (question.type === "mcq") continue;
        const evaluation = await runner({ code: question.reference_solution, language: safeSpecification.language, tests: question.tests });
        if (!evaluation.passed) throw new Error(`Question ${index + 1}'s reference solution failed ${evaluation.total_tests - evaluation.passed_tests} tests. ${evaluation.error || "Repair the solution or expected outputs."}`);
        if (question.type === "bug_hunt") {
          const broken = await runner({ code: question.starter_code, language: safeSpecification.language, tests: question.tests });
          if (broken.passed || broken.error) throw new Error(`Question ${index + 1}'s starter must run and fail at least one test because of a logic bug.`);
        }
      }
      break;
    } catch (error) {
      if (attempt === 1) throw httpError(502, "The generated questions did not pass validation. Refine the topic or use trial questions.");
      await report("repairing", "Repairing questions that did not pass validation.");
      raw = await generate(`${prompt}\nRepair these questions. Validation issue: ${error.message}\nPrevious response: ${JSON.stringify(raw)}`);
    }
  }
  await report("reviewing", "Independently reviewing answers, requirements, and test coverage.");
  const review = await generate(`Independently review these programming challenge questions, tracing their exact inputs. ${JSON.stringify(safeSpecification)}. Check every MCQ correct_index, that no distractor is also correct, and that explanations are accurate. For coding check that prompt, parameters, reference solution and every expected output agree, including edge cases. For bug_hunt also verify the starter has a reproducible logic bug, the symptom is accurate, and the reference repairs it without leaking a solution. Return JSON {checks:[{index:0-based question index,passed:boolean,issues:[specific errors]}]} with exactly one check per question. Fail any question that cannot be verified. Questions: ${JSON.stringify(questions)}`);
  inspectInput(review);
  if (!Array.isArray(review?.checks) || review.checks.length !== questions.length || questions.some((_, index) => !review.checks.some((check) => check.index === index && check.passed === true && Array.isArray(check.issues) && check.issues.length === 0))) throw httpError(502, "The generated questions did not pass the independent review. Try again or use trial questions.");
  return questions;
}
