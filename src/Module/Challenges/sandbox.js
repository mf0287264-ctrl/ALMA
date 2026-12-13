import { Worker } from "node:worker_threads";
import { isDeepStrictEqual } from "node:util";
import { httpError } from "../../Security/input.js";

let running = 0;
export function sandboxLanguages() {
  return ["javascript", ...(process.env.CHALLENGE_SANDBOX_URL?.trim() ? ["python"] : [])];
}

async function javascript(code, inputs) {
  return await new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./sandboxWorker.js", import.meta.url), { execArgv: [], workerData: { code, inputs }, resourceLimits: { maxOldGenerationSizeMb: 64 } });
    let finished = false;
    const complete = (result, failure) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      void worker.terminate();
      if (failure) reject(failure);
      else resolve(result);
    };
    const timer = setTimeout(() => complete({ results: [], error: "Execution timed out. Check for an infinite loop." }), 5000);
    worker.once("message", (result) => complete(result));
    worker.once("error", () => complete(null, httpError(503, "The coding sandbox is temporarily unavailable. Retry your submission.")));
    worker.once("exit", (code) => { if (!finished) complete(null, httpError(503, "The coding sandbox could not finish. Retry your submission.")); });
  });
}

async function python(code, inputs) {
  const configured = process.env.CHALLENGE_SANDBOX_URL?.trim();
  if (!configured) throw httpError(503, "The Python sandbox is not configured.");
  const destination = new URL(configured.replace(/\/$/, "") + "/execute");
  if (destination.protocol !== "https:" && !(destination.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(destination.hostname)))
    throw httpError(503, "The Python sandbox requires a secure service URL.");
  const harness = `${code}\n\nimport json as _alma_json\n_alma_inputs = _alma_json.loads(${JSON.stringify(JSON.stringify(inputs))})\n_alma_results = [solve(*args) for args in _alma_inputs]\nprint("ALMA_RESULTS:" + _alma_json.dumps({"results": _alma_results, "inputs": _alma_inputs}, separators=(",", ":")))\n`;
  let response;
  try {
    response = await fetch(destination, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(10000),
      headers: { "Content-Type": "application/json", ...(process.env.CHALLENGE_SANDBOX_API_KEY ? { "X-API-Key": process.env.CHALLENGE_SANDBOX_API_KEY } : {}) },
      body: JSON.stringify({ language: "python", version: process.env.CHALLENGE_PYTHON_VERSION || "3.10.0", files: [{ name: "main.py", content: harness }], stdin: "", compile_timeout: 10000, run_timeout: 1500, compile_memory_limit: 64 * 1024 * 1024, run_memory_limit: 64 * 1024 * 1024 }),
    });
  } catch {
    throw httpError(503, "The Python sandbox is temporarily unavailable. Retry your submission.");
  }
  if (!response.ok) throw httpError(503, "The Python sandbox could not evaluate the submission.");
  const raw = await response.text();
  if (raw.length > 100000) return { results: [], error: "Your program produced too much output." };
  let result;
  try { result = JSON.parse(raw); } catch { throw httpError(503, "The Python sandbox returned an invalid response."); }
  if (result.run?.code !== 0 || result.run?.signal)
    return { results: [], error: String(result.run?.stderr || "Execution timed out or exceeded sandbox limits.").slice(0, 400) };
  const marker = String(result.run?.stdout || "").split("\n").findLast((line) => line.startsWith("ALMA_RESULTS:"));
  try {
    const evaluated = JSON.parse(marker.slice("ALMA_RESULTS:".length));
    if (!Array.isArray(evaluated.results) || evaluated.results.length !== inputs.length || !Array.isArray(evaluated.inputs)) throw new Error();
    return { results: evaluated.results, mutations: evaluated.inputs.map((args, index) => !isDeepStrictEqual(args, inputs[index])), error: null };
  } catch {
    return { results: [], error: "solve must return a JSON value for each input." };
  }
}

export async function evaluateCode({ code, language, tests }) {
  if (typeof code !== "string" || !code.trim() || code.length > 20000) throw httpError(400, "Submit between 1 and 20,000 characters of code.");
  if (!sandboxLanguages().includes(language)) throw httpError(503, "This language's sandbox is not available.");
  if (running >= 4) throw httpError(429, "The sandbox is busy. Please retry in a moment.");
  running++;
  const started = performance.now();
  try {
    const evaluated = await (language === "python" ? python(code, tests.map((test) => test.args)) : javascript(code, tests.map((test) => test.args)));
    const mutated = tests.some((test, index) => test.immutable_inputs && evaluated.mutations?.[index]);
    const cases = tests.map((test, index) => ({ passed: !evaluated.error && !(test.immutable_inputs && evaluated.mutations?.[index]) && isDeepStrictEqual(evaluated.results[index], test.expected), ...(test.public ? { args: test.args, expected: test.expected, actual: evaluated.results[index] ?? null } : {}) }));
    const passedTests = cases.filter((test) => test.passed).length;
    return { passed: !evaluated.error && passedTests === tests.length, passed_tests: passedTests, total_tests: tests.length, public_results: cases.filter((test) => test.args), error: evaluated.error || (mutated ? "Keep the input values unchanged. Return your result without modifying the arguments." : null), execution_ms: Math.round(performance.now() - started) };
  } finally {
    running--;
  }
}
