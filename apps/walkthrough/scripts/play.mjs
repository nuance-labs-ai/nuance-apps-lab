/**
 * A live run: a headless browser calls the persona, asks a question about
 * the code in a synthetic voice, and follows the walkthrough to its end.
 *
 *   NUANCE_LIVE_OK=1 NUANCE_API_KEY=… node scripts/play.mjs [--cut-in] [--wander] [--type] [--lens Flow]
 *     [--pick the-desk] [--rest the-desk] [--say "Show me the map."] [--window 1180x760]
 *     [--open ~/a/folder] [--share] [--watch] ["a question" …]
 *
 * It opens a real session on the API host the environment names, so it runs
 * only when asked to (`NUANCE_LIVE_OK=1`). It needs macOS `say` and `ffmpeg`
 * for the voice, and the built page (`npm run build`). What happened is
 * printed as a timeline and saved, with screenshots, under
 * `artifacts/walkthrough/`.
 */
import { execFileSync, spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium, webkit } from "playwright";

import { agreed, openPhone, pointAtPart, showBoard, stopShowing } from "./phone.mjs";

if (process.env.NUANCE_LIVE_OK !== "1") {
  console.error("This opens a real session. Set NUANCE_LIVE_OK=1 to run it.");
  process.exit(2);
}

const APP = fileURLToPath(new URL("..", import.meta.url));
const OUT = join(APP, "../../artifacts/walkthrough", `live-${new Date().toISOString().replace(/[:.]/g, "-")}`);
const ARGS = process.argv.slice(2);
/**
 * `--cut-in`: speak over the first stop, wait, then say "go on". `--type`: the last question is typed, not said.
 * `--wander`: during the second stop, turn to each altitude (Flow, then Code, then Map), then press a part on
 * the map, hand the board back, and give the view back by the segment that wears the persona's mark.
 * `--lens <Map|Flow|Code>`: once the first stop is being explained, turn to that altitude and stay there.
 * `--pick <part's id>`: before the first question, press that part on the map, so the question carries it.
 * `--rest <part's id>`: before any question, press that part on the map and wait for the persona to say
 * something about it; the first question is then the answer to her ("Yes, please." unless one is given).
 * `--say <phrase>`: during the second stop, say the phrase and wait; the walkthrough is left to carry on.
 * `--window <width>x<height>`: the browser window's size (1440x900 unless given).
 * `--open <folder>`: before the call, open that folder of this computer as the project, as a person does: the
 * project's name on the board, the path typed into the sheet. The call is then about that project.
 * `--share`: once the call is live, the board is shown on a phone (`phone.mjs`): Show on your phone is pressed
 * and agreed to, a second browser, as a phone in Safari's engine, opens the address the sheet shows, types the
 * code and presses Open the board. From then on both screens are photographed, and at each stop the timeline
 * says whether the phone's board shows the same stop lit as this one's, and how long after. Before the last
 * question a part of the map is pointed at on the phone, and the timeline says whether that question's request
 * carried it. At the end Stop showing is pressed, and the timeline says what the phone then says. The summary
 * says how many stops agreed. Where the server keeps the board on this computer alone (`SHARE_HOST=127.0.0.1`)
 * the phone's browser finds it there; otherwise it listens on this computer's network for as long as it is shown.
 */
const CUT_IN = ARGS.includes("--cut-in");
const SHARE = ARGS.includes("--share");
const WANDER = ARGS.includes("--wander");
const TYPE_LAST = ARGS.includes("--type");
/**
 * `--watch`: where the board stands is noted in the timeline each time it changes: the tab in front, the altitude
 * it is seen from (or a sheet of its own), the parts that wear a ring on the map, and what its status line said.
 */
const WATCH = ARGS.includes("--watch");
const VALUED = new Set(["--lens", "--pick", "--rest", "--say", "--window", "--open"]);
const valued = {};
const GIVEN = [];
for (let index = 0; index < ARGS.length; index += 1) {
  if (VALUED.has(ARGS[index])) valued[ARGS[index].slice(2)] = ARGS[(index += 1)];
  else if (!ARGS[index].startsWith("--")) GIVEN.push(ARGS[index]);
}
const { lens: LENS = null, pick: PICK = null, rest: REST = null, say: PHRASE = null, window: WINDOW = "1440x900", open: OPEN = null } = valued;
const [WIDTH, HEIGHT] = WINDOW.split("x").map(Number);
const QUESTIONS =
  GIVEN.length > 0 ? GIVEN : REST ? ["Yes, please."] : PICK ? ["What does this part do, and where does its work start?"] : ["How does a request from me get answered in this code?"];
/** The longest the model may take to answer, the longest a walkthrough may take to play, and the longest wait for the persona. */
const ANSWER_MS = 200_000;
const WALK_MS = 420_000;
const READY_MS = 90_000;

await mkdir(OUT, { recursive: true });

/** A line of speech as a base64 WAV. */
async function voiced(text, index) {
  const aiff = join(OUT, `line-${index}.aiff`);
  const wav = join(OUT, `line-${index}.wav`);
  execFileSync("say", ["-v", "Samantha", "-o", aiff, text]);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", aiff, "-ar", "48000", "-ac", "1", wav]);
  return (await readFile(wav)).toString("base64");
}
const lines = await Promise.all(QUESTIONS.map(voiced));
const [holdOn, goOn] = await Promise.all([voiced("Hold on a second.", "hold"), voiced("Okay, go on.", "go")]);
const phrase = PHRASE ? await voiced(PHRASE, "phrase") : null;

const server = spawn(process.execPath, ["--env-file-if-exists=.env", "server.mjs"], { cwd: APP, env: { ...process.env, PORT: "0" } });
const serverLog = [];
server.stderr.on("data", (chunk) => serverLog.push(String(chunk)));
const port = await new Promise((resolve, reject) => {
  server.stdout.on("data", (chunk) => {
    serverLog.push(String(chunk));
    const found = String(chunk).match(/localhost:(\d+)/);
    if (found) resolve(Number(found[1]));
  });
  server.on("exit", () => reject(new Error(`the server exited: ${serverLog.join("")}`)));
});

// The browser plays into no audio device: the lines this script says are timed by the audio clock, which a
// device that is asleep or held by another program does not turn, and her voice is not for this computer's
// speakers.
const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required", "--disable-audio-output"] });
const page = await (await browser.newContext({ viewport: { width: WIDTH, height: HEIGHT }, permissions: ["microphone"] })).newPage();

// The microphone is a WebAudio stream this script plays lines into, so a line starts when the script says.
await page.addInitScript(() => {
  const ask = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  let ctx = null;
  let dest = null;
  navigator.mediaDevices.getUserMedia = async (constraints) => {
    if (!constraints?.audio || constraints?.video) return ask(constraints);
    if (!ctx) {
      ctx = new AudioContext({ sampleRate: 48000 });
      dest = ctx.createMediaStreamDestination();
      // A faint noise floor: pure digital silence reads to the runtime as a dead microphone.
      const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const samples = noise.getChannelData(0);
      for (let i = 0; i < samples.length; i += 1) samples[i] = (Math.random() * 2 - 1) * 0.001;
      const floor = ctx.createBufferSource();
      floor.buffer = noise;
      floor.loop = true;
      floor.connect(dest);
      floor.start();
    }
    // A clone per ask: stopping the destination's own track would silence every later one.
    return new MediaStream(dest.stream.getAudioTracks().map((track) => track.clone()));
  };
  window.__say = async (b64) => {
    if (!ctx) return "no microphone yet";
    await ctx.resume();
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const buffer = await ctx.decodeAudioData(bytes.buffer);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(dest);
    await new Promise((done) => {
      source.onended = done;
      source.start();
    });
    return `said ${buffer.duration.toFixed(1)}s`;
  };
});

const t0 = Date.now();
const at = () => Math.round((Date.now() - t0) / 100) / 10;
const timeline = [];
const errors = [];
let shots = 0;
/**
 * The phone the board is shown on (`--share`), once it is let in; what was found at each stop, as it is being
 * found; the stop last looked at; and the requests this page made of the model, for what each carried.
 */
let hand = null;
const followed = [];
let lastStop = null;
const requests = [];
/** A picture of this screen, and with a phone beside it of the phone's too, under the same number. */
const shoot = (name) => {
  const number = String(++shots).padStart(2, "0");
  return Promise.all([
    page.screenshot({ path: join(OUT, `${number}-${name}.png`) }).catch(() => {}),
    hand ? hand.page.screenshot({ path: join(OUT, `${number}-${name}.phone.png`) }).catch(() => {}) : null,
  ]);
};
/** A line of the timeline that is this script's own, of what the phone shows. */
const noted = (line) => {
  timeline.push({ s: at(), line: `phone: ${line}` });
  console.log(`${String(at()).padStart(6)}s  phone: ${line}`);
};
/** At a stop: whether the phone's board comes to show it lit as this screen's does, and how long after; then both are photographed. */
async function follow(stop, line, since) {
  const found = await agreed(page, hand.page, stop, { since }).catch((error) => ({ same: false, after: Date.now() - since, error: error.message.split("\n")[0] }));
  const where = found.error ?? (found.same ? `${found.phone.lit}, ${(found.after / 1000).toFixed(1)}s after${found.phone.altitude === found.large.altitude ? "" : ` (the phone at the ${found.phone.altitude}, this screen at the ${found.large.altitude})`}` : `this screen: stop ${found.large.stop}, ${found.large.lit ?? "nothing lit"}; the phone: stop ${found.phone.stop}, ${found.phone.lit ?? "nothing lit"}`);
  noted(`stop ${stop} ${found.same ? "is lit on the phone as here" : "is NOT lit on the phone as here"}: ${where}`);
  // Both are photographed once this screen's lines have scrolled into place.
  await pause(Math.max(0, 900 - (Date.now() - since)));
  await shoot(line.replace(/\W+/g, "-"));
  return { stop, same: found.same, after: found.after };
}
page.on("console", (message) => {
  const text = message.text().replace(/(st|nk)_[A-Za-z0-9_-]+/g, "$1_…");
  if (text.startsWith("[walkthrough]")) {
    const line = text.slice(14);
    timeline.push({ s: at(), line });
    console.log(`${String(at()).padStart(6)}s  ${line}`);
    const stop = Number(line.match(/^guide (?:asked|telling) at stop (\d+)/)?.[1]);
    if (/^guide idle/.test(line)) lastStop = null;
    if (!stop) return;
    // A stop is photographed once its lines have scrolled into place. With a phone beside it, it is looked at
    // on both screens, once, when the page first says it is on it.
    if (!hand) setTimeout(() => shoot(line.replace(/\W+/g, "-")), 900);
    else if (stop !== lastStop) followed.push(follow(stop, line, Date.now()));
    lastStop = stop;
  } else if (message.type() === "error") errors.push({ s: at(), text });
});
page.on("pageerror", (error) => errors.push({ s: at(), text: `pageerror ${error.message}` }));
/** Where the board stands, as one line: read from the page as a person sees it. */
const stands = () =>
  page.evaluate(() => {
    const board = document.querySelector("#board");
    const tab = [...board.querySelectorAll(".tab")].find((one) => one.getAttribute("aria-selected") === "true");
    const place = board.querySelector(".place");
    const rings = [...board.querySelectorAll(".part-ring")].filter((ring) => Number(ring.dataset.shows ?? 0) > 0).map((ring) => `${ring.parentElement.querySelector(".part")?.dataset.part}${Number(ring.dataset.shows) < 1 ? " (faint)" : ""}`);
    const status = [...board.children].find((node) => node.getAttribute("role") === "status" && node.classList.contains("visually-hidden"))?.textContent ?? "";
    return `${tab?.querySelector(".tab-title")?.textContent ?? "no tab"} / ${!place || place.hidden || !place.isConnected ? "a sheet" : place.dataset.altitude}${rings.length > 0 ? ` / ringed: ${rings.join(", ")}` : ""}${status ? ` / said: ${status}` : ""}`;
  });
let watching = null;
if (WATCH) {
  let last = "";
  watching = setInterval(async () => {
    const now = await stands().catch(() => null);
    if (now === null || now === last) return;
    last = now;
    timeline.push({ s: at(), line: `board stands: ${now}` });
    console.log(`${String(at()).padStart(6)}s  board stands: ${now}`);
  }, 150);
}
// What each question asked of the model carried: read, never changed.
page.on("request", (sent) => {
  if (sent.method() !== "POST" || new URL(sent.url()).pathname !== "/think") return;
  try {
    requests.push(sent.postDataJSON());
  } catch {
    requests.push(null);
  }
});

const say = (b64) => page.evaluate((line) => window.__say(line), b64);
const seen = (test, from = 0) => timeline.slice(from).some((entry) => test(entry.line));
/** Waits for a line that passes `test`, among those from `from` on. A line that matches `over` says the wait is in vain. */
async function until(test, ms, what, from = 0, over = /^call ended/) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (seen(test, from)) return true;
    if (seen((line) => over.test(line), from)) break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  console.log(`${String(at()).padStart(6)}s  !! gave up waiting for ${what}`);
  return false;
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** Presses an altitude of the board's control, and waits for the move between altitudes to end. */
async function turn(altitude) {
  console.log(`${String(at()).padStart(6)}s  >> pressing: ${altitude}`);
  await page.getByRole("radio", { name: altitude, exact: true }).first().click().catch((error) => console.log(`       could not press ${altitude}: ${error.message.split("\n")[0]}`));
  await pause(700);
}
/** Presses a part on the map, by its id. */
async function point(part) {
  await turn("Map");
  console.log(`${String(at()).padStart(6)}s  >> pressing the part: ${part}`);
  await page.locator(`#surface button[data-part="${part}"]`).first().click().catch((error) => console.log(`       could not press ${part}: ${error.message.split("\n")[0]}`));
  await pause(700);
}

let ok = true;
/** What came of showing the board on a phone: for the summary. */
const share = { asked: SHARE, shown: false, address: null, problem: null, pointed: null, carried: null, atEnd: null };
try {
  await page.goto(`http://localhost:${port}/?dev`);
  await shoot("before");
  if (OPEN) {
    console.log(`${String(at()).padStart(6)}s  >> opening the folder: ${OPEN}`);
    await page.getByRole("button", { name: /^Open a project/ }).click();
    await page.getByLabel("Folder on this computer").fill(OPEN);
    // The sheet has come into place before it is photographed.
    await pause(400);
    await shoot("sheet");
    // Opening a project is a visit to its address: a full load, with the project named in it.
    await Promise.all([page.waitForURL(/[?&]project=[0-9a-f]{12}/, { timeout: 20_000 }), page.getByRole("button", { name: "Open", exact: true }).click()]);
    await page.getByRole("button", { name: /^Open a project/ }).waitFor({ timeout: 20_000 });
    console.log(`${String(at()).padStart(6)}s  the page is on ${new URL(page.url()).search}: ${await page.getByRole("button", { name: /^Open a project/ }).getAttribute("aria-label")}`);
    await shoot("opened");
  }
  // A start that fails puts the page back to rest, which it logs as `call idle`; it logs that once at load too,
  // so only the lines after the press are read.
  const pressed = timeline.length;
  await page.click("#start");
  ok = await until((line) => line === "call live", READY_MS, "the persona", pressed, /^call (ended|idle)$/);
  // The greeting, then each question once the persona is quiet.
  ok = ok && (await until((line) => line.startsWith("persona said"), 30_000, "the greeting"));
  if (ok && SHARE) {
    // The board is shown on a phone: asked for, agreed to, and a phone let in by the code on this screen.
    console.log(`${String(at()).padStart(6)}s  >> pressing: Show on your phone, then Show the code`);
    const shown = await showBoard(page).catch((error) => ({ ok: false, problem: error.message.split("\n")[0] }));
    await shoot("sheet-code");
    if (!shown.ok) {
      share.problem = shown.problem;
      noted(`the board is not shown: ${shown.problem}`);
    } else {
      share.address = shown.address;
      noted(`the sheet shows ${shown.address} and a code of ${shown.code.length} digits`);
      try {
        hand = await openPhone(webkit, shown);
        share.shown = true;
        noted(`let in, and told the board: ${await hand.page.locator("#hand-line").textContent()}`);
        noted(`this screen's button says: ${await page.locator("#hands .hands-words").textContent()}`);
        await shoot("phone-in");
      } catch (error) {
        share.problem = error.message.split("\n")[0];
        noted(`the phone was not let in: ${share.problem}`);
      }
    }
  }
  if (ok && (PICK || REST)) {
    await point(PICK ?? REST);
    await shoot("pointed");
  }
  if (ok && REST) {
    // She is told where the person rests, and may say that she sees it or offer to walk through it.
    const rested = timeline.length;
    await until((line) => line.startsWith("persona said (completed)"), 45_000, "the persona to say something about it", rested);
    await shoot("rested");
    await pause(1_500);
  }
  for (const [index, b64] of lines.entries()) {
    if (!ok) break;
    const from = timeline.length;
    const typed = TYPE_LAST && index === lines.length - 1;
    const asked = requests.length;
    if (hand && index === lines.length - 1) {
      // What is pointed at on the phone goes with the next question asked here.
      share.pointed = await pointAtPart(hand.page).catch(() => null);
      noted(share.pointed ? `pointed at a part of the map: ${share.pointed.name} (${share.pointed.id})` : "could not point at a part of the map");
      if (share.pointed) noted(`this screen's typed box says: ${await page.locator("#words").getAttribute("placeholder")}`);
      await shoot("phone-pointed");
    }
    console.log(`${String(at()).padStart(6)}s  >> ${typed ? "typing" : "asking"}: ${QUESTIONS[index]}`);
    if (typed) {
      await page.fill("#words", QUESTIONS[index]);
      await page.press("#words", "Enter");
    } else await say(b64);
    ok = await until((line) => /^task \w+ ended/.test(line), ANSWER_MS, "the answer", from);
    if (share.pointed && index === lines.length - 1) {
      const carried = requests.slice(asked).find((request) => request?.showing)?.showing ?? null;
      share.carried = carried?.kind === "part" && carried.id === share.pointed.id;
      noted(`the question's request ${share.carried ? "carried" : "did NOT carry"} what was pointed at on the phone${share.carried ? "" : `: it carried ${JSON.stringify(carried)}`}`);
    }
    await shoot(`answer-${index + 1}`);
    if (!ok) break;
    if (LENS && index === 0 && (await until((line) => line.startsWith("guide telling at stop 1"), 120_000, "the first stop", from))) {
      await pause(2_000);
      await turn(LENS);
      await shoot(`lens-${LENS.toLowerCase()}`);
    }
    if (WANDER && index === 0 && (await until((line) => line.startsWith("guide telling at stop 2"), 120_000, "the second stop", from))) {
      // The person looks from each altitude in turn while she explains, resting long enough for her to be told.
      for (const altitude of ["Flow", "Code", "Map"]) {
        await pause(3_000);
        await turn(altitude);
        await shoot(`wander-${altitude.toLowerCase()}`);
      }
      // Then they go somewhere of their own, which takes the board, and hand it back.
      await pause(3_000);
      await point("the-server");
      await shoot("wander-part");
      await pause(4_000);
      console.log(`${String(at()).padStart(6)}s  >> pressing: Hand back`);
      await page.getByRole("button", { name: /^Hand back/ }).first().click().catch((error) => console.log(`       could not hand back: ${error.message.split("\n")[0]}`));
      await pause(700);
      await shoot("handed-back");
      // The altitude is still the person's choice: the segment that wears her mark gives the view back to her.
      await pause(3_000);
      const hers = page.locator('[role="radio"]:has(.persona-view:not([hidden]))').first();
      if ((await hers.count()) > 0) {
        console.log(`${String(at()).padStart(6)}s  >> pressing her view: ${(await hers.textContent())?.trim()}`);
        await hers.click().catch((error) => console.log(`       could not press her view: ${error.message.split("\n")[0]}`));
        await pause(700);
        await shoot("view-back");
      } else console.log(`${String(at()).padStart(6)}s  >> no segment wears her mark: the view is hers already`);
    }
    if (phrase && index === 0 && (await until((line) => line.startsWith("guide telling at stop 2"), 120_000, "the second stop", from))) {
      await pause(4_000);
      console.log(`${String(at()).padStart(6)}s  >> saying: ${PHRASE}`);
      const said = timeline.length;
      await say(phrase);
      await until((line) => line.startsWith("person said"), 15_000, "the phrase to be heard", said);
      await pause(4_000);
      await shoot("phrase");
      // The page answers the phrase and takes the stop up again by itself.
      await until((line) => line.startsWith("guide telling"), 40_000, "the walkthrough to pick back up", said);
      await pause(1_000);
      await shoot("phrase-after");
    }
    if (CUT_IN && index === 0 && (await until((line) => line.startsWith("guide telling at stop 1"), 60_000, "the first stop", from))) {
      await new Promise((resolve) => setTimeout(resolve, 5_000));
      console.log(`${String(at()).padStart(6)}s  >> cutting in: Hold on a second.`);
      const cut = timeline.length;
      await say(holdOn);
      await until((line) => line.startsWith("guide paused"), 20_000, "the pause", cut);
      await shoot("paused");
      await new Promise((resolve) => setTimeout(resolve, 6_000));
      console.log(`${String(at()).padStart(6)}s  >> saying: Okay, go on.`);
      const resumed = timeline.length;
      await say(goOn);
      await until((line) => line.startsWith("guide telling"), 40_000, "the walkthrough to pick back up", resumed);
    }
    // A walkthrough, when the answer was one, is followed to its last stop.
    if (seen((line) => /^task \w+ walk (done|go)/.test(line), from)) {
      ok = await until((line) => line.startsWith("guide idle"), WALK_MS, "the walkthrough's end", CUT_IN && index === 0 ? timeline.length : from);
      await shoot(`walk-end-${index + 1}`);
    } else {
      await until((line) => line.startsWith("persona said"), 30_000, "the persona's answer", from);
    }
  }
  if (hand) {
    // Every stop has been looked at on both screens before the board is shown no more.
    await Promise.all(followed);
    console.log(`${String(at()).padStart(6)}s  >> pressing: Stop showing`);
    share.atEnd = await stopShowing(page, hand.page).catch((error) => ({ ended: false, line: "", title: "", words: error.message.split("\n")[0], button: "" }));
    noted(`after Stop showing the phone says: ${[share.atEnd.line, share.atEnd.title, share.atEnd.words].filter(Boolean).join(" / ")}${share.atEnd.ended ? "" : " (it was not told that the board is shown no more)"}`);
    noted(`this screen's button says: ${share.atEnd.button}`);
    await shoot("stopped-showing");
  }
} finally {
  clearInterval(watching);
  await hand?.close().catch(() => {});
  await page.click("#end").catch(() => {});
  await new Promise((resolve) => setTimeout(resolve, 1500));
  await shoot("after");
  await browser.close();
  server.kill();
}

const stops = await Promise.all(followed);
const summary = {
  ok,
  questions: QUESTIONS,
  handOffs: timeline.filter((entry) => entry.line.startsWith("hand-off")).length,
  stopsExplained: timeline.filter((entry) => entry.line.startsWith("guide telling")).length,
  refused: timeline.filter((entry) => entry.line.startsWith("refused")).map((entry) => entry.line),
  // The board on a phone: how many stops the phone showed lit as this screen did, and how long after at the most.
  ...(SHARE
    ? {
        phone: {
          ...share,
          stops: stops.length,
          agreed: stops.filter((one) => one.same).length,
          slowest: stops.length > 0 ? `${(Math.max(...stops.map((one) => one.after)) / 1000).toFixed(1)}s` : null,
          errors: hand?.errors ?? [],
        },
      }
    : {}),
  errors,
};
await writeFile(join(OUT, "timeline.json"), JSON.stringify({ summary, timeline, server: serverLog.join("").replace(/(st|nk)_[A-Za-z0-9_-]+/g, "$1_…") }, null, 2));
console.log(JSON.stringify(summary, null, 2));
console.log(`Saved to ${OUT}`);
process.exit(ok ? 0 : 1);
