/**
 * One live call with Mira, driven by typed turns, and its run log.
 *
 *   NUANCE_LIVE_OK=1 node apps/concept-store/scripts/play.mjs [--out DIR] [--turns FILE]
 *
 * It starts the app's server with the app's `.env`, opens the page in
 * headless Chromium with a silent microphone, presses Start, and types each
 * turn into the say box once Mira has gone quiet. A turn that starts with
 * `tap:` opens the piece at that place on the floor instead (`tap:6`), and
 * `ask` presses "Ask Mira about this" on the piece that is open. What
 * the page reports (her words, tool requests, tool calls and their results)
 * goes to DIR/run.json, with a screenshot after each turn. One session; it
 * is ended on the way out, even on failure.
 */
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";

const APP = fileURLToPath(new URL("..", import.meta.url));
const arg = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 ? process.argv[at + 1] : fallback;
};
const OUT = arg("out", "artifacts/concept-store/play");
const TURNS_FILE = arg("turns");

/** The turns typed when no file is given: a brand's rail, picks, a piece opened and asked about, the bag, checkout. */
const TURNS = [
  "Hi Mira. I'm just looking for now. Can you show me what you have from Stussy?",
  "I need a hoodie for the weekend, mens, under two hundred dollars. I'm a large.",
  "tap:4",
  "ask",
  "I'll take your first hoodie pick in large. Then I'd like to check out.",
];

if (process.env.NUANCE_LIVE_OK !== "1") {
  console.error("needs NUANCE_LIVE_OK=1: this opens a real session, and the key allows one conversation at a time");
  process.exit(2);
}

const turns = TURNS_FILE ? (await readFile(TURNS_FILE, "utf8")).split("\n").map((line) => line.trim()).filter(Boolean) : TURNS;
const redact = (text) => String(text).replace(/(st|nk)_[A-Za-z0-9_-]+/g, "$1_…");

/** A second of silence, as the microphone: the fake device's own beep would be heard as speech. */
function silentWav() {
  const samples = 16_000;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + samples * 2, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(16_000, 24);
  wav.writeUInt32LE(32_000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples * 2, 40);
  return wav;
}

await mkdir(OUT, { recursive: true });
const wavFile = join(OUT, "silence.wav");
await writeFile(wavFile, silentWav());

const server = spawn(process.execPath, ["--env-file-if-exists=.env", "server.mjs"], { cwd: APP, env: { ...process.env, DEBUG: "1" } });
const serverLog = [];
const port = await new Promise((resolve, reject) => {
  const read = (chunk) => {
    serverLog.push(String(chunk));
    const found = String(chunk).match(/localhost:(\d+)/);
    if (found) resolve(Number(found[1]));
  };
  server.stdout.on("data", read);
  server.stderr.on("data", (chunk) => serverLog.push(String(chunk)));
  server.on("exit", () => reject(new Error(`the server exited:\n${redact(serverLog.join(""))}`)));
});

const browser = await chromium.launch({
  args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${wavFile}`, "--autoplay-policy=no-user-gesture-required"],
});
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ["microphone"] })).newPage();
const t0 = Date.now();
const at = () => Math.round((Date.now() - t0) / 100) / 10;
const errors = [];
page.on("console", (message) => {
  if (message.type() === "error") errors.push({ s: at(), text: redact(message.text()) });
});
page.on("pageerror", (error) => errors.push({ s: at(), text: `pageerror ${redact(error.message)}` }));

const events = () => page.evaluate(() => globalThis.__conceptStore?.events ?? []);
const idle = async () => (await page.getAttribute("#toggle", "data-state")) === "idle";

/**
 * Wait for Mira to finish: a reply of hers after `from` (the one that
 * follows her tool results, if she used them), then `quietMs` with nothing new. Returns false if she never spoke.
 */
async function herReply(from, { quietMs = 6000, mostMs = 90_000 } = {}) {
  const deadline = Date.now() + mostMs;
  let seen = from;
  let lastChange = Date.now();
  for (;;) {
    const all = await events();
    if (all.length !== seen) {
      seen = all.length;
      lastChange = Date.now();
    }
    const since = all.slice(from);
    const spoke = since.some((event) => event.kind === "turn");
    // After a tool request, only the reply that follows its result counts: a line said meanwhile is not it.
    const lastHandoff = since.findLastIndex((event) => event.kind === "handoff");
    const answered = lastHandoff < 0 || since.slice(lastHandoff).some((event) => event.kind === "turn" && event.answer === true);
    if (spoke && answered && Date.now() - lastChange > quietMs) return true;
    if (Date.now() > deadline || (await idle())) return spoke;
    await page.waitForTimeout(400);
  }
}

const shots = [];
async function shot(name) {
  const file = join(OUT, `${String(shots.length + 1).padStart(2, "0")}-${name}.png`);
  await page.screenshot({ path: file });
  shots.push(file);
}

let problem = null;
try {
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.waitForFunction(() => document.querySelectorAll("#rack .card").length > 0, null, { timeout: 60_000 });
  await page.click("#toggle");
  await page.waitForFunction(() => ["live", "idle"].includes(document.querySelector("#toggle")?.dataset.state), null, { timeout: 240_000 });
  if (await idle()) throw new Error(`the call did not start: ${await page.textContent("#status")}`);
  console.log(`${at()}s connected`);
  if (!(await herReply(0))) throw new Error("Mira never greeted");
  await shot("greeting");

  for (const [index, turn] of turns.entries()) {
    const from = (await events()).length;
    if (turn.startsWith("tap:")) {
      // Opening a piece tells Mira quietly: she is not asked to speak, so there is no reply to wait for.
      await page.click(`#rack .card:nth-child(${Number(turn.slice(4)) || 1}) .card-open`);
      await page.waitForTimeout(1500);
      console.log(`${at()}s turn ${index + 1} opened: ${await page.textContent("#piece-title")}`);
      await shot(`turn-${index + 1}`);
      continue;
    }
    if (turn === "ask") {
      await page.click("#piece-ask");
    } else {
      await page.waitForFunction(() => document.querySelector("#say-send") && !document.querySelector("#say-send").disabled, null, { timeout: 15_000 });
      await page.fill("#say-text", turn);
      await page.click("#say-send");
    }
    const answered = await herReply(from);
    console.log(`${at()}s turn ${index + 1} ${answered ? "answered" : "NOT answered"}: ${turn}`);
    await shot(`turn-${index + 1}`);
    if (await idle()) throw new Error(`the call ended early: ${await page.textContent("#status")}`);
  }
} catch (error) {
  problem = redact(error.message);
  errors.push({ s: at(), text: `driver ${problem}` });
  await shot("problem").catch(() => {});
} finally {
  const all = await events().catch(() => []);
  const conversation = await page.evaluate(() => globalThis.__conceptStore?.conversationId ?? null).catch(() => null);
  if (!(await idle().catch(() => true))) {
    await page.click("#toggle").catch(() => {});
    await page.waitForTimeout(3000);
  }
  await browser.close();
  server.kill("SIGTERM");
  const start = all[0]?.at ?? Date.now();
  const run = { conversation, problem, events: all.map(({ at: when, ...rest }) => ({ s: Math.round((when - start) / 100) / 10, ...rest })), errors, shots };
  await writeFile(join(OUT, "server.log"), redact(serverLog.join("")));
  await writeFile(join(OUT, "run.json"), redact(JSON.stringify(run, null, 2)));
  console.log(`conversation ${conversation}, ${all.length} events, ${errors.length} errors -> ${OUT}/run.json`);
}
process.exit(problem ? 1 : 0);
