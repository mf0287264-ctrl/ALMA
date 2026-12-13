import { test, expect, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { MongoClient, ObjectId } from "mongodb";
import { watchPageErrors } from "./browser-errors";

const backend = "http://127.0.0.1:5100/api/v1";
async function account(request: APIRequestContext, firstName: string) {
  const email = `challenge-${randomBytes(8).toString("hex")}@example.test`;
  const password = randomBytes(20).toString("hex");
  const response = await request.post(`${backend}/students`, { data: { first_name: firstName, last_name: "Student", email, password, grade_level: "Grade 8" } });
  expect(response.status()).toBe(201);
  const { data } = await response.json();
  return { email, password, id: data.student._id as string, accessToken: data.accessToken as string };
}
async function signIn(page: Page, user: Awaited<ReturnType<typeof account>>) {
  await page.goto("/login", { waitUntil: "domcontentloaded" });
  await page.getByLabel(/Email/).fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(user.password);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL("**/home", { timeout: 30000, waitUntil: "domcontentloaded" });
  await expect(page.getByText("Loading ALMA...", { exact: true })).toBeHidden();
  const session = await (await page.request.get("/api/auth/session")).json();
  expect(session.backendId).toBe(user.id);
}
async function pair(browser: Browser, request: APIRequestContext) {
  const [a, b] = await Promise.all([account(request, "Ada"), account(request, "Lin")]);
  const sent = await request.post(`${backend}/students/friend-request/${b.id}`, { headers: { Authorization: `Bearer ${a.accessToken}` }, data: {} });
  expect(sent.ok()).toBeTruthy();
  const accepted = await request.post(`${backend}/students/accept-friend-request/${a.id}`, { headers: { Authorization: `Bearer ${b.accessToken}` }, data: {} });
  expect(accepted.ok()).toBeTruthy();
  const baseURL = test.info().project.use.baseURL as string;
  const contexts = await Promise.all([browser.newContext({ baseURL }), browser.newContext({ baseURL })]);
  // Plain HTTP on a LAN has getRandomValues but no secure-context randomUUID.
  // Exercise that browser capability in the actual submission flows.
  await Promise.all(contexts.map((context) => context.addInitScript(() => {
    Object.defineProperty(crypto, "randomUUID", { value: undefined, configurable: true });
  })));
  const [left, right] = await Promise.all(contexts.map((context) => context.newPage()));
  const leftErrors = watchPageErrors(left), rightErrors = watchPageErrors(right);
  await Promise.all([signIn(left, a), signIn(right, b)]);
  return { a, b, left, right, get errors() { return [...leftErrors(), ...rightErrors()]; }, close: async () => { await Promise.all(contexts.map((context) => context.close())); } };
}
async function createMatch(left: Page, right: Page, friendId: string, mode: "mcq" | "coding" | "bug_hunt", ai = false, options: { leagueId?: string; bestOfThree?: boolean } = {}) {
  await left.goto("/compete", { waitUntil: "domcontentloaded" });
  await left.getByLabel("Your opponent", { exact: true }).selectOption(friendId);
  if (mode === "coding") await left.getByRole("button", { name: /Live coding Write/ }).click();
  if (mode === "bug_hunt") await left.getByRole("button", { name: /Bug Hunt Find/ }).click();
  if (options.leagueId) { await left.getByLabel("Weekly league", { exact: true }).selectOption(options.leagueId); await left.getByLabel("Your opponent", { exact: true }).selectOption(friendId); }
  if (options.bestOfThree) await left.getByLabel("Match format", { exact: true }).selectOption("best_of_three");
  await left.getByLabel("Topic", { exact: true }).selectOption("variables");
  await left.getByLabel("Number of rounds").selectOption("3");
  if (ai) await left.getByRole("button", { name: "AI questions", exact: true }).click();
  const created = left.waitForResponse((response) => new URL(response.url()).pathname === "/api/proxy/challenges" && response.request().method() === "POST");
  await left.getByRole("button", { name: ai ? "Prepare AI challenge" : "Send challenge", exact: true }).click();
  expect((await created).status()).toBe(201);
  await left.waitForURL("**/compete/challenges/*");
  const id = new URL(left.url()).pathname.split("/").at(-1)!;
  await expect(right.getByRole("link", { name: "View challenge", exact: true })).toBeVisible();
  await right.getByRole("link", { name: "View challenge", exact: true }).click();
  await right.getByRole("button", { name: "Accept challenge", exact: true }).click();
  await expect(left.getByRole("heading", { name: "The ready room", exact: true })).toBeVisible();
  await Promise.all([left.getByRole("button", { name: "I'm ready", exact: true }).click(), right.getByRole("button", { name: "I'm ready", exact: true }).click()]);
  await expect(left.getByText("Get ready. Your question appears when the timer starts.")).toBeVisible();
  return id;
}
async function snapshot(page: Page, id: string) {
  const response = await page.request.get(`/api/proxy/challenges/${id}`);
  expect(response.ok()).toBeTruthy();
  return (await response.json()).data;
}
async function layout(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
}

test("two real students invite, race through MCQs, receive points and XP, and review a match", async ({ browser, request }) => {
  const p = await pair(browser, request);
  try {
    const id = await createMatch(p.left, p.right, p.b.id, "mcq");
    for (let round = 0; round < 3; round++) {
      await expect.poll(async () => { const room = await snapshot(p.left, id); return `${room.state}:${room.current_round}`; }).toBe(`active:${round}`);
      const room = await snapshot(p.left, id);
      expect(room.question.correct_index).toBeUndefined();
      const initial = Number(room.question.code.match(/x = (\d+)/)[1]);
      const added = Number(room.question.code.match(/x = x \+ (\d+)/)[1]);
      const correct = room.question.options.indexOf(String((initial + added) * 2));
      await p.left.locator('label:has(input[name="answer"])').nth(correct).click();
      await p.left.getByRole("button", { name: "Submit answer", exact: true }).click();
      await expect(p.left.getByText("You won this round! +1 point", { exact: true })).toBeVisible();
      await expect(p.right.getByText("Ada Student won this round", { exact: true })).toBeVisible();
      await expect(p.left.getByLabel("Your score", { exact: true })).toHaveText(String(round + 1));
    }
    await expect(p.left.getByRole("heading", { name: "You won the match!", exact: true })).toBeVisible();
    expect((await snapshot(p.left, id)).xp_earned).toBe(30);
    await expect(p.left.getByRole("heading", { name: "Your round review", exact: true })).toBeVisible();
    await p.left.setViewportSize({ width: 390, height: 844 });
    await layout(p.left);
    await p.left.getByRole("link", { name: "Back to Competition", exact: true }).click();
    await expect(p.left.getByRole("heading", { name: "Challenge a friend", exact: true })).toBeVisible();
    await expect(p.left.getByText("+30 XP", { exact: true })).toBeVisible();
    await layout(p.left);
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
});

test("coding uses the real sandbox, retains a draft on reload, and keeps earned points after a forfeit", async ({ browser, request }) => {
  const p = await pair(browser, request);
  try {
    // Verify the polling fallback too, using the same authenticated application.
    await p.left.route("**/api/challenges/events**", (route) => route.abort());
    const id = await createMatch(p.left, p.right, p.b.id, "coding");
    await expect.poll(async () => (await snapshot(p.left, id)).state).toBe("active");
    const room = await snapshot(p.left, id);
    const fee = Number(room.question.prompt.match(/fee of (\d+)/)[1]);
    const code = `function solve(price, quantity) { return price * quantity + ${fee}; }`;
    await p.left.getByLabel("Code editor JavaScript", { exact: true }).fill(code);
    await p.left.reload({ waitUntil: "domcontentloaded" });
    await expect(p.left.getByLabel("Code editor JavaScript", { exact: true })).toHaveValue(code);
    await p.left.getByRole("button", { name: "Run examples", exact: true }).click();
    await expect(p.left.getByText("2/2 examples passed", { exact: true })).toBeVisible();
    expect((await snapshot(p.left, id)).xp_earned).toBe(0);
    await p.right.getByLabel("Code editor JavaScript", { exact: true }).fill("function solve() { return 0; }");
    await p.right.getByRole("button", { name: "Submit solution", exact: true }).click();
    await expect(p.right.getByText("0/8 tests passed", { exact: true })).toBeVisible();
    await p.left.getByRole("button", { name: "Submit solution", exact: true }).click();
    await expect(p.left.getByText("8/8 tests passed", { exact: true })).toBeVisible();
    await expect(p.left.getByText("You won this round! +1 point", { exact: true })).toBeVisible();
    await p.right.getByRole("button", { name: "Leave match", exact: true }).click();
    await p.right.getByRole("button", { name: "Leave and forfeit", exact: true }).click();
    await expect(p.left.getByRole("heading", { name: "You won the match!", exact: true })).toBeVisible();
    expect((await snapshot(p.left, id)).xp_earned).toBe(10);
    await p.left.setViewportSize({ width: 320, height: 740 });
    await layout(p.left);
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
});

test("AI questions run through preparation and validation before the friend joins", async ({ browser, request }) => {
  const p = await pair(browser, request);
  try {
    const id = await createMatch(p.left, p.right, p.b.id, "mcq", true);
    await expect.poll(async () => (await snapshot(p.left, id)).state).toBe("active");
    const room = await snapshot(p.left, id);
    expect(room.settings.source).toBe("ai");
    expect(room.generation.step).toBe("completed");
    expect(room.question.prompt).toContain("Round 1.");
    expect(room.question.correct_index).toBeUndefined();
    expect(room.question.reference_solution).toBeUndefined();
    await p.right.getByRole("button", { name: "Leave match", exact: true }).click();
    await p.right.getByRole("button", { name: "Leave and forfeit", exact: true }).click();
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
});

test("friends accept a private league, repair real Bug Hunts and settle a best-of-three rivalry", async ({ browser, request }, testInfo) => {
  const p = await pair(browser, request);
  try {
    const name = `Debug Crew ${randomBytes(4).toString("hex")}`;
    await p.right.goto("/compete", { waitUntil: "domcontentloaded" });
    await p.left.goto("/compete", { waitUntil: "domcontentloaded" });
    await p.left.getByLabel("League name", { exact: true }).fill(name);
    await p.left.getByRole("checkbox", { name: "Invite Lin Student to league", exact: true }).check();
    const created = p.left.waitForResponse((response) => new URL(response.url()).pathname === "/api/proxy/challenges/leagues" && response.request().method() === "POST");
    await p.left.getByRole("button", { name: "Create private league", exact: true }).click();
    const response = await created;
    expect(response.status()).toBe(201);
    const leagueId = (await response.json()).data.id as string;
    await expect(p.right.getByRole("link", { name: "View league", exact: true })).toBeVisible();
    await p.right.getByRole("link", { name: "View league", exact: true }).click();
    await expect(p.right.getByRole("heading", { name, exact: true })).toBeVisible();
    await p.right.getByRole("button", { name: "Accept league invitation", exact: true }).click();
    await expect(p.left.getByRole("table", { name: `Weekly standings for ${name}`, exact: true })).toBeVisible();
    await expect(p.left.getByRole("table", { name: `Weekly standings for ${name}`, exact: true }).getByRole("row")).toHaveCount(3);
    let id = await createMatch(p.left, p.right, p.b.id, "bug_hunt", false, { leagueId, bestOfThree: true });
    for (let game = 0; game < 2; game++) {
      await expect.poll(async () => (await snapshot(p.left, id)).state).toBe("active");
      const room = await snapshot(p.left, id);
      expect(room.question.type).toBe("bug_hunt"); expect(room.question.tests).toBeUndefined();
      const fee = Number(room.question.prompt.match(/fee of (\d+)/)[1]);
      const code = `function solve(price, quantity) { return price * quantity + ${fee}; }`;
      await expect(p.left.getByText("Reported bug", { exact: true })).toBeVisible();
      if (game === 0) {
        await p.left.getByRole("button", { name: "Run examples", exact: true }).click();
        await expect(p.left.getByText("1/2 examples passed", { exact: true })).toBeVisible();
        expect((await snapshot(p.left, id)).my_attempts).toBe(0);
        await p.right.getByRole("button", { name: "Submit repair", exact: true }).click();
        await expect(p.right.getByText("1/8 tests passed", { exact: true })).toBeVisible();
        await p.left.getByLabel("Code editor JavaScript", { exact: true }).fill(code);
        await p.left.reload({ waitUntil: "domcontentloaded" });
        await expect(p.left.getByLabel("Code editor JavaScript", { exact: true })).toHaveValue(code);
      } else await p.left.getByLabel("Code editor JavaScript", { exact: true }).fill(code);
      await p.left.getByRole("button", { name: "Submit repair", exact: true }).click();
      await expect(p.left.getByText("8/8 tests passed", { exact: true })).toBeVisible();
      await expect(p.right.getByText("Ada Student won this round", { exact: true })).toBeVisible();
      await p.right.getByRole("button", { name: "Leave match", exact: true }).click();
      await p.right.getByRole("button", { name: "Leave and forfeit", exact: true }).click();
      await expect(p.left.getByLabel("Your series wins", { exact: true })).toHaveText(String(game + 1));
      if (game === 0) {
        const advanced = p.left.waitForResponse((response) => /\/api\/proxy\/challenges\/series\/[^/]+\/next$/.test(new URL(response.url()).pathname));
        await p.left.getByRole("button", { name: "Invite match 2", exact: true }).click();
        const next = await advanced;
        expect(next.status()).toBe(201);
        id = (await next.json()).data.id;
        await p.left.waitForURL(`**/compete/challenges/${id}`);
        await expect(p.right.getByRole("link", { name: "Open match 2", exact: true })).toBeVisible();
        await p.right.getByRole("link", { name: "Open match 2", exact: true }).click();
        await p.right.getByRole("button", { name: "Accept challenge", exact: true }).click();
        await expect(p.left.getByRole("heading", { name: "The ready room", exact: true })).toBeVisible();
        await Promise.all([p.left.getByRole("button", { name: "I'm ready", exact: true }).click(), p.right.getByRole("button", { name: "I'm ready", exact: true }).click()]);
      }
    }
    await expect(p.left.getByRole("heading", { name: "You won the rivalry!", exact: true })).toBeVisible();
    expect((await snapshot(p.left, id)).series.game_ids).toHaveLength(2);
    await p.left.getByRole("link", { name: "Back to Competition", exact: true }).click();
    const standings = p.left.getByRole("table", { name: `Weekly standings for ${name}`, exact: true });
    await expect(standings.getByTestId(`league-points-${p.a.id}`)).toHaveText("3");
    await expect(standings.getByTestId(`league-points-${p.b.id}`)).toHaveText("0");
    await p.left.setViewportSize({ width: 390, height: 844 }); await layout(p.left);
    await p.left.screenshot({ path: testInfo.outputPath("weekly-bug-hunt-result.png"), fullPage: true });
    await p.left.getByRole("button", { name: "Previous week", exact: true }).click();
    await expect(standings.getByTestId(`league-points-${p.a.id}`)).toHaveText("0");
    await p.left.getByRole("button", { name: "Current week", exact: true }).click();
    await expect(standings.getByTestId(`league-points-${p.a.id}`)).toHaveText("3");
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
});

test("an older challenge catalog keeps the original match flow and request body compatible", async ({ browser, request }) => {
  const p = await pair(browser, request);
  try {
    await p.left.route("**/api/proxy/challenges/catalog", async (route) => {
      const response = await route.fetch(), body = await response.json();
      delete body.data.modes; delete body.data.rivalries_available; delete body.data.leagues;
      await route.fulfill({ response, json: body });
    });
    const sent = p.left.waitForRequest((request) => new URL(request.url()).pathname === "/api/proxy/challenges" && request.method() === "POST");
    await createMatch(p.left, p.right, p.b.id, "mcq");
    const body = (await sent).postDataJSON();
    expect(body.format).toBeUndefined(); expect(body.league_id).toBeUndefined();
    await p.right.getByRole("button", { name: "Leave match", exact: true }).click();
    await p.right.getByRole("button", { name: "Leave and forfeit", exact: true }).click();
    await expect(p.left.getByRole("heading", { name: "You won the match!", exact: true })).toBeVisible();
    expect(p.errors).toEqual([]);
  } finally { await p.close(); }
});

function wav(seconds: number) {
  const rate = 16000, samples = Math.round(seconds * rate), data = Buffer.alloc(44 + samples * 2);
  data.write("RIFF", 0); data.writeUInt32LE(data.length - 8, 4); data.write("WAVEfmt ", 8); data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22); data.writeUInt32LE(rate, 24); data.writeUInt32LE(rate * 2, 28);
  data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34); data.write("data", 36); data.writeUInt32LE(samples * 2, 40);
  for (let index = 0; index < samples; index++) data.writeInt16LE(Math.round(Math.sin(index / rate * Math.PI * 440) * 100), 44 + index * 2);
  return data;
}

async function voiceLesson(user: Awaited<ReturnType<typeof account>>) {
  const fixture = JSON.parse(await readFile(process.env.ALMA_E2E_FIXTURE_PATH!, "utf8"));
  expect(fixture.database).toMatch(/^ALMA_e2e_/);
  const mongo = new MongoClient(fixture.mongoUri);
  await mongo.connect();
  try { await mongo.db(fixture.database).collection("students").updateOne({ _id: new ObjectId(user.id) }, { $set: { enrolled_courses: [new ObjectId(fixture.courseId)] } }); }
  finally { await mongo.close(); }
  return fixture;
}

test("recorded narration holds the board during greetings and buffering, seeks together, and finishes after the outro", async ({ page, request }) => {
  const errors = watchPageErrors(page);
  const user = await account(request, "Voice");
  const fixture = await voiceLesson(user);
  await signIn(page, user);
  await page.route("**/api/proxy/audio/browser-*.wav", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.includes("sync")) await new Promise((resolve) => setTimeout(resolve, 900));
    const body = wav(path.includes("sync") ? 6 : 2);
    const range = route.request().headers().range?.match(/bytes=(\d+)-(\d*)/);
    const start = range ? Number(range[1]) : 0, end = range && range[2] ? Math.min(Number(range[2]), body.length - 1) : body.length - 1;
    await route.fulfill({ status: range ? 206 : 200, contentType: "audio/wav", headers: { "Accept-Ranges": "bytes", ...(range ? { "Content-Range": `bytes ${start}-${end}/${body.length}` } : {}) }, body: body.subarray(start, end + 1) });
  });
  await page.route("**/api/proxy/runtime/lessons/*/segments/1/audio", (route) => route.fulfill({ json: { success: true, data: { prefix_audio_url: "/api/v1/audio/browser-prefix.wav", prefix_text: "Welcome.", core_audio_url: "/api/v1/audio/browser-sync.wav", core_text: fixture.audioTiming.cues.map((cue: { text: string }) => cue.text).join(" "), suffix_audio_url: "/api/v1/audio/browser-suffix.wav", suffix_text: "Well done.", audio_timing: fixture.audioTiming } } }));
  await page.goto(`/my-lessons/player?lessonId=${fixture.voiceLessonId}`, { waitUntil: "domcontentloaded" });
  const player = page.getByLabel("Lesson whiteboard player", { exact: true });
  await expect(player).toBeVisible();
  await page.bringToFront();
  await player.getByRole("button", { name: "Play Follow the value of x", exact: true }).click();
  await expect.poll(() => player.getAttribute("data-narration-stage")).toBe("prefix");
  const progress = player.getByLabel("Seek in the lesson", { exact: true });
  await expect.poll(async () => Number(await progress.inputValue())).toBeLessThan(0.1);
  await expect.poll(() => player.getAttribute("data-narration-stage")).toBe("core");
  await expect.poll(async () => Number(await progress.inputValue())).toBeGreaterThan(0.5);
  await player.getByRole("button", { name: "Pause", exact: true }).click();
  const paused = Number(await progress.inputValue());
  await page.waitForTimeout(400);
  expect(Math.abs(Number(await progress.inputValue()) - paused)).toBeLessThan(0.1);
  await player.getByRole("button", { name: "Previous sentence", exact: true }).click();
  await player.getByRole("button", { name: "Previous sentence", exact: true }).click();
  await player.getByRole("button", { name: "Next sentence", exact: true }).click();
  await expect.poll(async () => Number(await progress.inputValue())).toBeGreaterThanOrEqual(4);
  await player.getByRole("button", { name: "Play", exact: true }).click();
  await expect.poll(() => player.getAttribute("data-narration-stage")).toBe("suffix");
  expect(await player.getAttribute("data-playback-status")).toBe("playing");
  await expect.poll(() => player.getAttribute("data-playback-status")).toBe("ended");
  await page.setViewportSize({ width: 390, height: 844 });
  await layout(page);
  expect(errors()).toEqual([]);
});

test("a stalled recording releases written playback and offers a voice retry", async ({ page, request }) => {
  const errors = watchPageErrors(page);
  await page.addInitScript(() => {
    const NativeAudio = window.Audio;
    window.Audio = class extends NativeAudio {
      private stopped = true;
      constructor() {
        super();
        Object.defineProperties(this, {
          currentTime: { get: () => 0, set: () => {} },
          duration: { get: () => 6 },
          paused: { get: () => this.stopped },
          ended: { get: () => false },
          readyState: { get: () => 4 },
        });
      }
      load() { queueMicrotask(() => { this.dispatchEvent(new Event("loadedmetadata")); this.dispatchEvent(new Event("canplay")); }); }
      play() { this.stopped = false; queueMicrotask(() => this.dispatchEvent(new Event("playing"))); return Promise.resolve(); }
      pause() { this.stopped = true; this.dispatchEvent(new Event("pause")); }
    };
  });
  const user = await account(request, "Reading"), fixture = await voiceLesson(user);
  await signIn(page, user);
  await page.route("**/api/proxy/runtime/lessons/*/segments/1/audio", (route) => route.fulfill({ json: { success: true, data: { core_audio_url: "/api/v1/audio/browser-sync.wav", core_text: fixture.audioTiming.cues.map((cue: { text: string }) => cue.text).join(" "), audio_timing: fixture.audioTiming } } }));
  await page.goto(`/my-lessons/player?lessonId=${fixture.voiceLessonId}`, { waitUntil: "domcontentloaded" });
  const player = page.getByLabel("Lesson whiteboard player", { exact: true });
  await page.bringToFront();
  await player.getByRole("button", { name: "Play Follow the value of x", exact: true }).click();
  await expect(player.getByText("Voice playback stalled. Retry it or continue with the written explanation.", { exact: true })).toBeVisible({ timeout: 16000 });
  await expect(player.getByRole("button", { name: "Retry audio", exact: true })).toBeVisible();
  await expect.poll(async () => Number(await player.getByLabel("Seek in the lesson", { exact: true }).inputValue())).toBeGreaterThan(0.5);
  expect(errors()).toEqual([]);
});
