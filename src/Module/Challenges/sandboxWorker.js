import { parentPort, workerData } from "node:worker_threads";
import { getQuickJS } from "quickjs-emscripten";
import { isDeepStrictEqual } from "node:util";

// QuickJS executes in WebAssembly. No Node, filesystem, network, or host bindings
// are provided to submitted code. A worker watchdog also bounds initialization.
const engine = await getQuickJS();
const runtime = engine.newRuntime();
runtime.setMemoryLimit(24 * 1024 * 1024);
runtime.setMaxStackSize(256 * 1024);
const deadline = Date.now() + 1500;
runtime.setInterruptHandler(() => Date.now() > deadline);
const results = [];
const mutations = [];
let error = null;
try {
  for (const args of workerData.inputs) {
    const context = runtime.newContext();
    try {
      const setup = context.evalCode("globalThis.console = { log() {}, warn() {}, error() {} };", "environment.js");
      setup.dispose();
      const authored = context.evalCode(`"use strict";\n${workerData.code}`, "solution.js");
      if (authored.error) {
        const detail = context.dump(authored.error);
        authored.dispose();
        error = String(detail?.message || "Your code could not be evaluated.").slice(0, 400);
        break;
      }
      authored.dispose();
      // Expected answers are deliberately never put into the guest runtime.
      const result = context.evalCode(`(() => {
        const args = ${JSON.stringify(args)};
        const value = solve(...args);
        const invalidNumber = (item, depth = 0) => {
          if (typeof item === "number") return item !== item || item - item !== 0;
          if (item && typeof item === "object") {
            if (depth > 20) return true;
            for (const key in item) if (invalidNumber(item[key], depth + 1)) return true;
          }
          return false;
        };
        return { value, args, invalid_number: invalidNumber(value), async_value: Boolean(value && typeof value.then === "function"), unsupported_type: ["undefined", "function", "symbol", "bigint"].includes(typeof value) };
      })()`, "tests.js");
      if (result.error) {
        const detail = context.dump(result.error);
        result.dispose();
        error = String(detail?.message || "solve must return a JSON value.").slice(0, 400);
        break;
      }
      let invalid = false;
      for (const name of ["invalid_number", "async_value", "unsupported_type"]) {
        const flag = context.getProp(result.value, name);
        invalid ||= context.dump(flag) === true;
        flag.dispose();
      }
      if (invalid) { result.dispose(); error = "Return a synchronous JSON value with finite numbers."; break; }
      const returned = context.dump(result.value);
      result.dispose();
      if (!returned || !Object.hasOwn(returned, "value") || JSON.stringify(returned.value)?.length > 32000) {
        error = "Return a JSON value of a reasonable size from solve.";
        break;
      }
      results.push(returned.value);
      mutations.push(!isDeepStrictEqual(returned.args, args));
    } finally {
      context.dispose();
    }
  }
} catch {
  error = "Execution exceeded the sandbox limits or returned an invalid value.";
} finally {
  runtime.dispose();
}
parentPort.postMessage({ results, mutations, error });
