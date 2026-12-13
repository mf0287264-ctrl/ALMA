import { randomInt, randomUUID } from "node:crypto";

export const CHALLENGE_TOPICS = [
  { id: "mixed", title: "Programming fundamentals", description: "A balanced mix of the concepts you are learning." },
  { id: "variables", title: "Variables & expressions", description: "Trace values, arithmetic, and assignments." },
  { id: "conditionals", title: "Conditions & logic", description: "Choose branches and reason about decisions." },
  { id: "loops", title: "Loops & iteration", description: "Follow repeated operations and their results." },
  { id: "functions", title: "Functions", description: "Work with parameters, return values, and reusable logic." },
  { id: "arrays", title: "Lists & arrays", description: "Transform, filter, and search collections." },
];

const shuffle = (items) => {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
};

function mcq(topic, language, difficulty, index) {
  const python = language === "python";
  const a = randomInt(2, 12) + index;
  const b = randomInt(2, 8);
  const n = randomInt(3, difficulty === "hard" ? 9 : 6);
  let prompt, code, answer, distractors, explanation;
  if (topic === "variables") {
    prompt = "Trace the assignments. What value is printed?";
    code = python ? `x = ${a}\nx = x + ${b}\nprint(x * 2)` : `let x = ${a};\nx = x + ${b};\nconsole.log(x * 2);`;
    answer = (a + b) * 2;
    distractors = [a + b, a * 2 + b, a * b];
    explanation = `x starts at ${a}, becomes ${a + b}, and is then multiplied by 2. The result is ${answer}.`;
  } else if (topic === "conditionals") {
    const threshold = a + (index % 2 ? 1 : -1);
    prompt = "Follow the condition. Which branch is printed?";
    code = python ? `score = ${a}\nif score >= ${threshold}:\n    print("pass")\nelse:\n    print("retry")` : `const score = ${a};\nif (score >= ${threshold}) {\n  console.log("pass");\n} else {\n  console.log("retry");\n}`;
    answer = a >= threshold ? "pass" : "retry";
    distractors = [answer === "pass" ? "retry" : "pass", "pass retry", "Nothing is printed"];
    explanation = `${a} >= ${threshold} is ${a >= threshold ? "true" : "false"}, so only the ${answer} branch executes.`;
  } else if (topic === "loops") {
    prompt = "Trace the loop, including its bounds. What total is printed?";
    code = python ? `total = 0\nfor i in range(1, ${n + 1}):\n    total += i\nprint(total)` : `let total = 0;\nfor (let i = 1; i <= ${n}; i++) {\n  total += i;\n}\nconsole.log(total);`;
    answer = n * (n + 1) / 2;
    distractors = [n, answer - n, answer + n + 1];
    explanation = `The loop adds every integer from 1 through ${n}: ${Array.from({ length: n }, (_, i) => i + 1).join(" + ")} = ${answer}.`;
  } else if (topic === "functions") {
    prompt = "Substitute the arguments into the function. What is printed?";
    code = python ? `def calculate(x, y):\n    return x * 2 + y\n\nprint(calculate(${a}, ${b}))` : `function calculate(x, y) {\n  return x * 2 + y;\n}\nconsole.log(calculate(${a}, ${b}));`;
    answer = a * 2 + b;
    distractors = [(a + b) * 2, a + b, a * b];
    explanation = `x is ${a} and y is ${b}. The return expression is ${a} × 2 + ${b} = ${answer}.`;
  } else {
    prompt = "Remember that indexing starts at zero. What is printed?";
    code = python ? `values = [${a}, ${b}, ${n}]\nprint(values[1] + values[2])` : `const values = [${a}, ${b}, ${n}];\nconsole.log(values[1] + values[2]);`;
    answer = b + n;
    distractors = [a + b, a + n, a + b + n];
    explanation = `Index 1 contains ${b} and index 2 contains ${n}; their sum is ${answer}.`;
  }
  const correct = String(answer);
  const unique = [...new Set([correct, ...distractors.map(String)])];
  let filler = 1;
  while (unique.length < 4) {
    const value = String(typeof answer === "number" ? answer + filler++ : `Both branches (${filler++})`);
    if (!unique.includes(value)) unique.push(value);
  }
  const options = shuffle(unique.slice(0, 4));
  return { id: randomUUID(), topic, type: "mcq", title: CHALLENGE_TOPICS.find((t) => t.id === topic).title, prompt, code, options, correct_index: options.indexOf(correct), explanation };
}

function coding(topic, language, difficulty, index) {
  const python = language === "python";
  const multiplier = randomInt(2, 9) + index;
  const threshold = randomInt(3, 15) + index;
  let title, prompt, parameters, cases, solve;
  if (topic === "variables") {
    title = "Calculate the total";
    parameters = "price, quantity";
    prompt = `Write solve(price, quantity). Return price multiplied by quantity, then add a fixed delivery fee of ${multiplier}. Return a number; do not print the answer.`;
    cases = [[5, 3], [0, 0], [12, 1], [7, 8], [2.5, 4], [100, 0], [1, 19], [15, 12]];
    solve = ([price, quantity]) => price * quantity + multiplier;
  } else if (topic === "conditionals") {
    title = "Choose the correct price";
    parameters = "total";
    prompt = `Write solve(total). If total is at least ${threshold}, subtract ${multiplier}; otherwise return total unchanged. Inputs are nonnegative numbers. Return a number.`;
    cases = [[threshold + 10], [threshold - 1], [threshold], [0], [threshold + 1], [100], [1], [threshold - 0.5]];
    solve = ([total]) => total >= threshold ? total - multiplier : total;
  } else if (topic === "loops") {
    title = "Sum the multiples";
    parameters = "n";
    prompt = `Write solve(n). Return the sum of all positive multiples of ${multiplier} that are less than or equal to n. Return 0 when there are none. n is a nonnegative integer.`;
    cases = [[multiplier * 3], [0], [multiplier - 1], [multiplier], [multiplier * 7 + 1], [100], [multiplier * 2 - 1], [200]];
    solve = ([n]) => { const count = Math.floor(n / multiplier); return multiplier * count * (count + 1) / 2; };
  } else if (topic === "functions") {
    title = "Count matching values";
    parameters = "values, target";
    prompt = "Write solve(values, target). Return how many times target appears in values. values is a list of integers, which may be empty. Return an integer and keep the input unchanged.";
    cases = [[[1, 2, 1], 1], [[], 0], [[3, 3, 3], 3], [[1, 2, 3], 7], [[0, -1, 0], 0], [[-4, -4, 2], -4], [[5], 5], [Array.from({ length: 24 }, (_, i) => i % 3), 2]];
    solve = ([values, target]) => values.filter((value) => value === target).length;
  } else {
    title = "Keep values above the limit";
    parameters = "values";
    prompt = `Write solve(values). Return a new list containing only the values strictly greater than ${threshold}, in their original order. Include duplicates and handle an empty list. Keep the input unchanged.`;
    cases = [[[threshold, threshold + 1, threshold - 1, threshold + 3]], [[]], [[0, 1, 2]], [[threshold + 1, threshold + 1]], [[-5, 100, 3, threshold + 2]], [[threshold]], [[100, 90, 80]], [Array.from({ length: 25 }, (_, i) => i * 2)]];
    solve = ([values]) => values.filter((value) => value > threshold);
  }
  if (difficulty === "hard") {
    if (topic === "loops") cases.push([100000]);
    else if (topic === "functions") cases.push([Array.from({ length: 2000 }, (_, i) => i % 7), 3]);
    else if (topic === "arrays") cases.push([Array.from({ length: 2000 }, (_, i) => i % 31)]);
    else if (topic === "variables") cases.push([99999, 999]);
    else cases.push([99999]);
  }
  const tests = cases.map((args, i) => ({ args, expected: solve(args), public: i === 0 || i === 1, immutable_inputs: ["functions", "arrays"].includes(topic) }));
  const starter_code = python ? `def solve(${parameters}):\n    # Write your solution here\n    pass\n` : `function solve(${parameters}) {\n  // Write your solution here\n}\n`;
  return { id: randomUUID(), topic, type: "coding", title, prompt, starter_code, function_name: "solve", tests, explanation: "A passing solution must satisfy every test, including boundary values and hidden examples." };
}

function bugHunt(topic, language, difficulty, index) {
  const question = coding(topic, language, difficulty, index);
  const python = language === "python";
  let body, symptom;
  if (topic === "variables") {
    const fee = Number(question.prompt.match(/fee of (\d+)/)[1]);
    body = python ? `    return price + quantity + ${fee}` : `  return price + quantity + ${fee};`;
    symptom = "The total is wrong when the price and quantity both increase.";
  } else if (topic === "conditionals") {
    const threshold = Number(question.prompt.match(/at least (\d+)/)[1]);
    const discount = Number(question.prompt.match(/subtract (\d+)/)[1]);
    body = python ? `    return total - ${discount} if total > ${threshold} else total` : `  return total > ${threshold} ? total - ${discount} : total;`;
    symptom = "A value exactly on the discount boundary behaves incorrectly.";
  } else if (topic === "loops") {
    const multiple = Number(question.prompt.match(/multiples of (\d+)/)[1]);
    body = python ? `    total = 0\n    for value in range(${multiple}, n, ${multiple}):\n        total += value\n    return total` : `  let total = 0;\n  for (let value = ${multiple}; value < n; value += ${multiple}) {\n    total += value;\n  }\n  return total;`;
    symptom = "Some valid values at the end of the range are omitted.";
  } else if (topic === "functions") {
    body = python ? "    return 1 if target in values else 0" : "  return values.includes(target) ? 1 : 0;";
    symptom = "The count is incorrect when the target appears more than once.";
  } else {
    const threshold = Number(question.prompt.match(/greater than (\d+)/)[1]);
    body = python ? `    return [value for value in values if value >= ${threshold}]` : `  return values.filter(value => value >= ${threshold});`;
    symptom = "The returned collection includes a value that should be excluded.";
  }
  const parameters = question.starter_code.match(/solve\(([^)]*)\)/)[1];
  return { ...question, type: "bug_hunt", title: `Bug Hunt · ${question.title}`, prompt: `Repair the broken implementation. ${question.prompt} Keep the solve function's parameters.`, bug_description: symptom, starter_code: python ? `def solve(${parameters}):\n${body}\n` : `function solve(${parameters}) {\n${body}\n}\n`, explanation: `The starter code contains a logic error: ${symptom} A repaired solution must meet the stated requirements and pass every test, including the boundary cases.` };
}

export function createQuestions({ mode, language, topic, difficulty, rounds }) {
  const topics = shuffle(CHALLENGE_TOPICS.filter((t) => t.id !== "mixed").map((t) => t.id));
  return Array.from({ length: rounds }, (_, index) => {
    const selected = topic === "mixed" ? topics[index % topics.length] : topic;
    return mode === "mcq" ? mcq(selected, language, difficulty, index) : mode === "bug_hunt" ? bugHunt(selected, language, difficulty, index) : coding(selected, language, difficulty, index);
  });
}

/** Only the current question is published; keys and hidden tests stay on the server. */
export function publicQuestion(question, reveal = false) {
  if (!question) return null;
  const { correct_index, tests, explanation } = question;
  const visible = Object.fromEntries(["id", "topic", "type", "title", "prompt", "code", "options", "starter_code", "function_name", "bug_description"].filter((key) => question[key] !== undefined).map((key) => [key, question[key]]));
  return {
    ...visible,
    ...(tests ? { examples: tests.filter((test) => test.public).map(({ args, expected }) => ({ args, expected })), total_tests: tests.length } : {}),
    ...(reveal ? { explanation, ...(question.type === "mcq" ? { correct_index } : {}) } : {}),
  };
}
