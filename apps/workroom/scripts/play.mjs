/**
 * A live check: one real call with Mira, played from a script, and what the
 * page heard and showed in it.
 *
 * The script (SCRIPT below) is five blocks. Each begins with one request for
 * work that lasts, and then says or does one thing into that work: a hold
 * with results waiting, typed words in it and "go on"; steering said as a
 * remark of its own; a bare "okay"; a stop; and the person's own hands on
 * the sheet. An acknowledgment is said into her greeting on the way in.
 *
 * Every spoken line is one sentence with no comma or full stop inside it,
 * because the service ends a turn at a pause; and the pauses the machine's
 * voice makes between the phrases of a long sentence are cut out of its sound
 * for the same reason. Each line waits for its moment on the page (MOMENTS),
 * and for the driver's own last sound to be two seconds old and the page's
 * "You" line to have stopped growing, so that no line is heard as the tail of
 * the one before it. The hands make no sound, and wait only for a task to be
 * under way. Work is asked for once a block, and once more, in a larger form,
 * when the block's work was over before its first line could be said into it:
 * the block's lines are then tried again. When any other moment does not
 * come, the run says so and goes on.
 *
 *   NUANCE_LIVE_OK=1 node apps/workroom/scripts/play.mjs [--url http://localhost:8866/?dev=1&shots=1]
 *       [--out ./artifacts/workroom/play] [--seconds 360] [--only hold,stop] [--typed] [--voice NAME]
 *
 * It opens a real call, and the account holds one conversation at a time, so
 * it refuses unless NUANCE_LIVE_OK=1 says that conversation is free. The page must
 * already be served, with a key, and it is the built page: `npm run build`,
 * then `npm start`, in this app. The dev server's page loads again whenever a
 * source file is saved, and a call on it is lost with the page, so the run
 * does not start there unless --url names it; nor on a build that is older
 * than the source beside it.
 * Starting and stopping go through `packages/live-driver`, which presses the
 * call's button once to start and, on the way out, only if a call is up.
 *
 * A call that cannot be played is not kept. If she says nothing once the call
 * is live, or answers none of the first lines, the run ends there. A request
 * that brings no task ends its block, and the next block makes its own; after
 * two in a row that bring none, in a call that has had no task, the blocks
 * after them are left out. A task that begins once a request has been given
 * up on, before the next request has been said out, may be the earlier
 * request's, come late: the log and events.json say so. A call that is gone
 * when the run did not end it was lost: the run says so, stops, and exits
 * with 3. It is noticed within about a second, at the watcher's next looks;
 * one that goes while a line is being said is noticed when the line's sound
 * has ended, five to eight seconds on for a request, by its form. An
 * interrupt (Ctrl-C, or the process being told to end) presses End and waits
 * for the page to say the call has ended before the process goes.
 *
 * The blocks are in the order of what matters most. A block is left out when
 * the time that is left of the call is less than it takes, and so are the
 * blocks after it, and nothing else leaves a block out for want of time. So
 * a call that runs late loses the hands first, then the stop, the okay and
 * the steering. Before any of those, the long silence inside the hold is cut
 * short. Work that is still running is waited for as long as the call's time
 * allows: at a block's end until the blocks still to be played need what is
 * left of the call, and before a request for as long as its block still fits.
 * The request then waits for a quiet floor, for half a minute at the least
 * and for as long as its block still fits.
 *
 * --url     the page, when it is not this app's server on 8866; `?dev=1` opens the developer panel, whose
 *           record of every event is what is printed, and `shots=1` keeps that panel out of the pictures
 * --out     where the log (play.log), every event (events.json) and the pictures are written
 * --seconds the most the call may last once it is live: nothing is begun after it, the first lines no more than a
 *           block's. What is being said then is said out, her last answer is given half a minute, or a second
 *           and a half when work is still running as the blocks end, and the page twenty seconds to say the
 *           call ended. A call must have time for the first lines and one block: the run refuses a --seconds
 *           that is less than the first lines are given and the first block played takes, and names the least
 * --only    play only these blocks, by name: hold, steer, okay, stop, hands
 * --typed   type every line: nothing is learned about speech, but it needs no speech files
 * --voice   the voice the machine's speech command uses for the person's lines
 *
 * A spoken line is made into a sound file by the machine's own speech
 * command and played into the page's microphone, which the driver stands in
 * for. Where no file can be made the line is typed, and the log says so.
 *
 * events.json holds `zero` (when the session started, on this machine's
 * clock), `played` (each thing said or done, with what the page showed as it
 * began), `seen` (the stage, the work, the canvas bar and her voice at each
 * change), `shots` (the pictures, one at each line and at each change of
 * pose) and `events` (every event heard, the page's own reports among them,
 * in the order of their times; with them what the driver itself noted of
 * the work: `task.stray`, a task that began after a request was given up
 * on).
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

if (process.env.NUANCE_LIVE_OK !== "1") {
  process.stderr.write(
    "Refusing to run: this opens a real call with Mira, and the account holds one conversation at a time.\n" +
      "Make sure no other call is open on the account, build the page and start the server (npm run build, npm start),\n" +
      "then run it again with NUANCE_LIVE_OK=1.\n",
  );
  process.exit(2);
}

/** Said two seconds into her greeting: it needs no work, and no call of its own. */
const GREETING = { n: 1, when: "midway", say: "Mm-hmm.", asks: "whether an acknowledgment cuts her greeting in the first turns of a call" };

/** A few turns before the first block: the service treats the first turns of a call differently. */
const WARM_UP = ["Hi Mira.", "Can you hear me all right?"];

/**
 * The blocks of the call, in the order of what matters most. `work` is the block's one request, said on a
 * quiet floor: it says to make the content up, so that the task has nothing to ask back, and `more` is its
 * larger form: the block asks once more with it when its work was over before its first line could be said,
 * and the blocks after such a one ask with it from the start. Each step waits for its
 * moment (`when`, in MOMENTS; and then for `orElse`, when its own has not come and the work still stands as
 * that one needs it) and then says a line (`say`), types one (`type`), says nothing for a while
 * (`still`, or `short` when the call runs late) or works the sheet by hand (`hands`). `after` is how long she
 * is given to begin an answer, and `needs` the step that must have been played for this one to mean anything.
 * `asks` is what the block or the step is there to find out, `takes` about how many seconds the block needs,
 * and `restMs` how long its work is given to end at the least, and she to say what came of it, when that is
 * not the usual time.
 *
 * Each request is work of several steps, none larger than a step holds. The tool instructions say to write at most
 * one file, six slides or two hundred cells a step (`BACKEND_INSTRUCTIONS` in src/prompt.js), and a task has
 * eight steps that may make calls. So a page is asked for as three files, and as four at the most: a file a
 * step, then the run, and a fix with its own run. A deck is eight slides or sixteen, two steps or three. The
 * table is fifty-two weeks, a step or two, the first of them still being written while the hands type.
 * `takes` was set when a block's work came as one step. On stand-ins whose work comes in steps the okay ran
 * two to eighteen seconds over its `takes` and the hold from ten under to ten over (both more when a fix and
 * a second run follow the page), the steering and the stop six to twelve under: the default of `--seconds`
 * leaves room for that.
 */
const SCRIPT = [
  {
    name: "hold",
    asks: "a hold with a result owed: what she says while it is owed, typed words in the hold, and whether the held task carries on",
    takes: 64,
    work: {
      n: 2,
      say: "Build a sign-up page as three files with a styled form and validation and make up the wording.",
      more: "Now build the sign-up page again as four files with a longer form and validation on every field and make up the wording.",
    },
    steps: [
      { n: 3, when: "beside", say: "Hold on.", asks: "when the page takes the hold, what she says, and whether she hands anything off" },
      { n: 4, when: "hush", still: 14_000, short: 5_000, asks: "what she says while results wait, and whether she offers the work back after twelve seconds of quiet" },
      { n: 5, when: "hush", type: "how long will the rest take?", after: 8_000, asks: "typed words during a hold: her answer, or the refusal and the line the page shows for it" },
      { n: 6, when: "hush", say: "Go on.", asks: "whether the held task carries on, how long its results were held, and what she says" },
    ],
  },
  {
    name: "steer",
    asks: "steering said as a remark of its own while a task runs: whether it becomes a second task that only makes the change",
    takes: 38,
    work: {
      n: 7,
      say: "Now make a deck of eight slides that pitches this page with speaker notes on every slide and make up the content.",
      more: "Now make a deck of sixteen slides that pitches this page with speaker notes on every slide and make up the content.",
    },
    steps: [{ n: 8, when: "beside", say: "Use the dark theme.", asks: "whether a second task is handed off beside the first, what it changes, and which reply says which answer" }],
  },
  {
    name: "okay",
    asks: "a bare okay said into her silence while she works",
    takes: 32,
    work: {
      n: 9,
      say: "Now rebuild the page with a header and a footer and a longer form with five fields and make up the wording.",
      more: "Now rebuild the page with a header and a footer and a longer form with eight fields and a note under every field and make up the wording.",
    },
    steps: [{ n: 10, when: "beside", say: "Okay.", asks: "whether she takes a turn on it, and whether it is handed off as a task with nothing in it" }],
  },
  {
    name: "stop",
    asks: "a stop said into work in flight",
    takes: 30,
    restMs: 35_000,
    work: {
      n: 11,
      say: "Now add eight more slides about the risks with speaker notes on every slide and make up the content.",
      more: "Now add sixteen more slides about the risks with speaker notes on every slide and make up the content.",
    },
    steps: [{ n: 12, when: "drawing", orElse: "beside", say: "Stop.", asks: "what she says, what becomes of the change being drawn and of the stopped task's calls behind it and as they arrive, and how long the page reads Paused" }],
  },
  {
    name: "hands",
    asks: "the person's own hands on the sheet while she works on it",
    takes: 52,
    work: { n: 13, say: "Now build a sales table of fifty-two weeks in the sheet with a comment for every week and make up the numbers." },
    steps: [
      { n: 14, when: "started", hands: { cell: "B2", gapMs: 700, mostMs: 20_000 }, asks: 'the hold their hands bring, each call of hers that is kept from what they typed (the canvas bar reads "Left what you changed as it is", and the call is answered "Not made: the user changed the sheet by hand, and this call no longer fits."), and what she does about that refusal: whether the task reads the sheet in full and makes only what is still missing' },
      { n: 15, when: "rest", needs: 14, say: "Thanks Mira.", after: 6_000, asks: "the note that the canvas was changed by hand, which goes as the person next speaks" },
    ],
  },
];

/** The sound files' rate, in samples a second. */
const RATE = 48_000;
/** The longest pause left inside a spoken line: about what lies between two words said in one breath. */
const PAUSE_MS = 100;
/** A hundredth of a second of a line's sound is silence when it is quieter than this, in decibels under full scale. */
const SILENT_DB = -55;
/** Nothing is said until the driver's own last sound is this old. */
const OWN_MS = 2_000;
/** Nor until the page's "You" line has not grown for this long: the service is still hearing the line before. */
const HEARD_MS = 1_000;
/** How long she is given to begin her greeting once a call is live. */
const GREETING_MS = 20_000;
/** How long her answer to a first line is given to end. */
const ANSWER_MS = 20_000;
/** How long the page is given to play one line's sound and say when it ended: no line is a third of this long. */
const SAY_MS = 30_000;
/** How long a start is given before the run gives it up. */
const START_MS = 180_000;
/** How long the page is given to say a call has ended, and how long one press is given to land. */
const HANG_UP_MS = 20_000;
const PRESS_MS = 3_000;
/** The time between two keys typed by hand. */
const KEY_MS = 60;
/** A change of pose is photographed when the stage has come to rest in it, or this long after it at the latest. */
const TURN_MS = 1_200;
/** The most pictures one run takes, the most of them that are of the stage's turns, and how long one is given. */
const SHOTS_MAX = 48;
const TURNS_MAX = 30;
const SHOT_MS = 5_000;
/** After this many looks in a row that the page did not answer, nothing is waited for on it. */
const BLIND = 7;
/** What the process exits with when it is interrupted, by signal. */
const SIGNALS = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 };
/** What the process exits with when the call was lost under the run: the page loaded again, or the call dropped. */
const LOST = 3;
/** Where this app's server serves the built page, with the developer panel open and out of the pictures. */
const BUILT_URL = "http://localhost:8866/?dev=1&shots=1";
/** How the page is built and served, for whoever is told it is not. */
const BUILD = "npm run build --workspace @nuance-app-library/workroom, then npm start --workspace @nuance-app-library/workroom";
/** Where the page asks its server for a session. */
const SESSION_PATH = "/nuance-live-session";
/** The sheet's tab on the canvas. */
const SHEET_TAB = "#desk-tab-sheet";

/**
 * The moments a thing waits for. Each is a test of what the page shows and how long it must have held
 * (`forMs`); one that a line of the script waits for also says how long it is waited for (`waitMs`). `work`
 * is what the page must show of the work for the moment to come at all: a moment that needs work under way
 * is given up once no task is. `spare` marks a wait for work to end: it lasts longer than `waitMs` when the
 * call has the time. So does a request's wait for `quiet`, for as long as the request's block still fits in
 * the call. The work is read from the stage alone: the canvas bar's "kept", which says a call of hers was
 * kept from what the person changed by hand, is neither work under way nor work held.
 */
const MOMENTS = {
  quiet: { says: "a quiet floor", forMs: 1_500, waitMs: 30_000, is: (now) => !now.speaking && now.work !== "running" },
  speaking: { says: "she is speaking", forMs: 300, waitMs: 8_000, is: (now) => now.speaking },
  midway: { says: "two seconds into her reply", forMs: 2_000, waitMs: 6_000, is: (now) => now.speaking },
  started: { says: "a task under way", forMs: 300, waitMs: 12_000, work: "running", is: (now) => now.work === "running" },
  // Longer than the pause between a task's answer and her first word on it, when the page still shows the work running.
  beside: { says: "a task running, and she is silent", forMs: 800, waitMs: 25_000, work: "running", is: (now) => now.work === "running" && !now.speaking },
  // For a line that is meant for work in flight, and not for a step that is still being written. A look and a
  // show change nothing, and the bar's words begin with what the call is.
  drawing: { says: "a task running, a change of it being drawn, and she is silent", forMs: 500, waitMs: 20_000, work: "running", is: (now) => now.work === "running" && now.bar === "working" && !/^(Reading|Showing)\b/.test(now.doing) && !now.speaking },
  hush: { says: "the work held, and she is silent", forMs: 1_500, waitMs: 12_000, work: "held", is: (now) => now.work === "held" && !now.speaking },
  waiting: { says: "calls or drawing waiting behind a hold", forMs: 1_000, is: (now) => now.bar === "held" },
  rest: { says: "the work over, and she is silent", forMs: 3_000, waitMs: 45_000, spare: true, is: (now) => now.work === "idle" && !now.speaking },
  over: { says: "no task under way", forMs: 1_000, is: (now) => now.work === "idle" },
  free: { says: "no work running", forMs: 0, is: (now) => now.work !== "running" },
};

/**
 * How long the line into her greeting and the first lines are given in all, from the call going live to the
 * first block: each wait of theirs at its longest. Her greeting is given its time to begin and to be under
 * way, the floor its time to go quiet after the line said into it, and each first line its time for her to
 * begin an answer and to end it. What a line takes to say comes out of the waits after it.
 */
const FIRST_MS = GREETING_MS + MOMENTS[GREETING.when].waitMs + MOMENTS.quiet.waitMs + WARM_UP.length * (MOMENTS.speaking.waitMs + ANSWER_MS);

/** Seconds kept for the looks at the page between the first lines and the first block: each takes a moment. */
const SPARE_S = 2;
/** The most a call may be given, in seconds: the service ends a call after about ten minutes. */
const MOST_S = 600;

/**
 * The least a call may be given, in seconds: what the first lines are given, what the first of the blocks to
 * be played takes, and a moment to spare. With less, the call's time could be up before a block had begun.
 *
 * @param {typeof SCRIPT} blocks the blocks to play, in order
 */
function least(blocks) {
  return FIRST_MS / 1000 + blocks[0].takes + SPARE_S;
}

/**
 * What a page is, by its HTML: "built" for the app as `npm run build` writes it, "dev" for the page the dev
 * server serves while the app is edited, and "other" for anything else.
 */
function pageKind(html) {
  if (!/<button[^>]*\sid="toggle"/.test(html)) return "other";
  if (html.includes("/@vite/client")) return "dev";
  return /<script[^>]*\ssrc="[^"]*\/assets\/[^"]+\.js"/.test(html) ? "built" : "other";
}

/**
 * Why a run may not start on a page, or null when it may. A call is played on the built page: the dev
 * server's page loads again whenever a source file is saved, which takes the call with it, and a build made
 * before the source was last written is not the app as it stands.
 *
 * @param {object} page
 * @param {string} page.html the page as it is served; empty when nothing was
 * @param {boolean} page.named the page was named with --url
 * @param {boolean} page.stale the page is the build in this app's folder, and its source was written since
 * @param {boolean} [page.behind] the page is the build in this app's folder, and its server started before what it mints from was last written
 * @returns {string | null}
 */
function unfit({ html, named, stale, behind = false }) {
  const kind = pageKind(html);
  if (kind === "other") return `it is not the built app. Build it and start its server: ${BUILD}`;
  if (kind === "dev" && !named) return `it is the dev server's page, which loads again whenever a source file is saved. Build the app and start its server: ${BUILD}`;
  if (stale) return `it was built before the source was last written. Build it again: ${BUILD}`;
  if (behind) return `its server started before the source was last written, and mints a session from what it read then. Start it again: ${BUILD}`;
  return null;
}

/** When anything in a folder, or the file itself, was last written, in milliseconds; 0 for what cannot be read. */
function newest(path) {
  try {
    const found = statSync(path);
    if (!found.isDirectory()) return found.mtimeMs;
    return Math.max(0, ...readdirSync(path).map((name) => newest(join(path, name))));
  } catch {
    return 0;
  }
}

/**
 * Whether a page is the build in an app's folder, made before its source was last written. A page served
 * from anywhere else is not this run's to date.
 *
 * @param {string} html the page as it is served
 * @param {string} app the app's folder
 */
function staleBuild(html, app) {
  const built = join(app, "public", "index.html");
  try {
    if (readFileSync(built, "utf8") !== html) return false;
  } catch {
    return false;
  }
  return Math.max(newest(join(app, "src")), newest(join(app, "index.html"))) > newest(built);
}

/**
 * Whether the server of the build in an app's folder started before what it reads as it starts was last
 * written: its own file, the source, where the prompts and the tools are, and the shared token server. A
 * session is minted from what the server read then, whatever page it serves now. A page served from anywhere
 * else is not this run's to date, and nor is its server. One that does not say when it started is not new.
 *
 * @param {string} html the page as it is served
 * @param {string} app the app's folder
 * @param {number} started when the server says its process started, in milliseconds
 */
function staleServer(html, app, started) {
  try {
    if (readFileSync(join(app, "public", "index.html"), "utf8") !== html) return false;
  } catch {
    return false;
  }
  return !(started >= Math.max(newest(join(app, "server.mjs")), newest(join(app, "src")), newest(join(app, "..", "..", "packages", "token-server", "src"))));
}

/**
 * A line's sound with every pause inside it cut down to PAUSE_MS. The machine's voice pauses between the
 * phrases of a long sentence for as long as it does at a comma, and the service ends a turn at such a pause.
 * A pause is a stretch of silence: every hundredth of a second of it is quieter than SILENT_DB. A soft sound
 * at the edge of a word is no part of one, and stays with its word. What is kept of a pause is half from its
 * start and half from its end. The silence before the first sound and after the last is left as it is. A
 * line that would lose more than half its length is left as it was spoken: it is too quiet for this measure
 * to tell its words from its pauses.
 *
 * @param {Int16Array} samples one channel
 * @param {number} rate samples a second
 * @returns {{samples: Int16Array, cut: number[]}} `cut`: how long each pause that was cut had been, in milliseconds
 */
function closeUp(samples, rate) {
  const frame = Math.round(rate / 100);
  const loud = [];
  for (let from = 0; from + frame <= samples.length; from += frame) {
    let sum = 0;
    for (let at = from; at < from + frame; at += 1) sum += samples[at] * samples[at];
    loud.push(Math.sqrt(sum / frame));
  }
  const floor = 32_768 * 10 ** (SILENT_DB / 20);
  const quiet = loud.map((level) => level < floor);
  const last = quiet.lastIndexOf(false);
  const most = PAUSE_MS / 10;
  const kept = [];
  const cut = [];
  let from = 0;
  let run = 0;
  for (let at = quiet.indexOf(false); at >= 0 && at <= last; at += 1) {
    if (quiet[at]) {
      run += 1;
      continue;
    }
    if (run > most) {
      kept.push(samples.subarray(from, (at - run + Math.ceil(most / 2)) * frame));
      from = (at - Math.floor(most / 2)) * frame;
      cut.push(run * 10);
    }
    run = 0;
  }
  kept.push(samples.subarray(from));
  const joined = new Int16Array(kept.reduce((sum, part) => sum + part.length, 0));
  if (joined.length * 2 < samples.length) return { samples, cut: [] };
  let at = 0;
  for (const part of kept) {
    joined.set(part, at);
    at += part.length;
  }
  return { samples: joined, cut };
}

/** Samples of one channel, sixteen bits each, as a sound file. */
function wave(samples, rate) {
  const data = Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength);
  const head = Buffer.alloc(44);
  head.write("RIFF", 0, "latin1");
  head.writeUInt32LE(36 + data.length, 4);
  head.write("WAVEfmt ", 8, "latin1");
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36, "latin1");
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

/**
 * One line as a sound file in base64, spoken by the machine's own speech command with the pauses inside it
 * cut short, and how long each pause that was cut had been; null when the file cannot be made.
 */
function spoken(text, name, dir, voice) {
  try {
    const aiff = join(dir, `${name}.aiff`);
    const raw = join(dir, `${name}.raw`);
    execFileSync("say", [...(voice ? ["-v", voice] : []), "-o", aiff, text], { stdio: "ignore" });
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", aiff, "-ar", String(RATE), "-ac", "1", "-f", "s16le", raw], { stdio: "ignore" });
    const bytes = readFileSync(raw);
    // A copy: the samples are read from the start of a buffer of their own.
    const { samples, cut } = closeUp(new Int16Array(new Uint8Array(bytes.subarray(0, bytes.length - (bytes.length % 2))).buffer), RATE);
    return { sound: wave(samples, RATE).toString("base64"), cut };
  } catch {
    return null;
  }
}

/** Every line the script may speak: the one into her greeting, the first lines, and each block's request, in both its forms, and lines. */
function spokenLines(blocks) {
  const said = [GREETING.say, ...WARM_UP];
  for (const block of blocks) said.push(block.work.say, block.work.more, ...block.steps.map((step) => step.say));
  return [...new Set(said.filter(Boolean))];
}

/**
 * Lines as sound files, by their text, and how long each pause that was cut from one had been. A line whose
 * file cannot be made has none, and is typed.
 *
 * @param {string[]} lines
 * @param {(text: string, name: string) => {sound: string, cut: number[]} | null} speak makes one line's sound file
 */
function soundsOf(lines, speak) {
  const sounds = new Map();
  const cut = [];
  for (const [at, text] of lines.entries()) {
    const made = speak(text, `line-${at}`);
    if (!made) continue;
    sounds.set(text, made.sound);
    cut.push(...made.cut);
  }
  return { sounds, cut };
}

/**
 * Runs in the page, before its own scripts. The microphone becomes a stream the driver plays sound into, so a
 * line starts when the driver says and not when the page first asks for audio.
 */
function micStandIn() {
  const ask = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  let ctx = null;
  let dest = null;
  function ready() {
    if (ctx) return;
    ctx = new AudioContext({ sampleRate: 48000 });
    dest = ctx.createMediaStreamDestination();
    // A faint floor of noise: a stream of pure zeros reads as a dead microphone.
    const floor = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const samples = floor.getChannelData(0);
    for (let i = 0; i < samples.length; i += 1) samples[i] = (Math.random() * 2 - 1) * 0.001;
    const source = ctx.createBufferSource();
    source.buffer = floor;
    source.loop = true;
    source.connect(dest);
    source.start();
  }
  navigator.mediaDevices.getUserMedia = async (constraints) => {
    if (!constraints?.audio || constraints?.video) return ask(constraints);
    ready();
    await ctx.resume();
    // A clone for each ask: the page may stop one track and ask again.
    return new MediaStream(dest.stream.getAudioTracks().map((track) => track.clone()));
  };
  /** Plays a buffer into the microphone; answers when it started and ended, on the page's clock. */
  const play = (buffer) =>
    new Promise((done) => {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(dest);
      const from = Date.now();
      source.onended = () => done({ from, to: Date.now() });
      source.start();
    });
  window.__say = async (b64) => {
    if (!ctx) return null;
    await ctx.resume();
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    return play(await ctx.decodeAudioData(bytes.buffer));
  };
}

/** Runs in the page: plays one line's sound into the microphone, and answers when it started and ended. */
function sayIn(b64) {
  return window.__say(b64);
}

/** Runs in the page: what it shows of the call at this moment. */
function shown() {
  const text = (id) => (document.getElementById(id)?.textContent ?? "").replace(/\s+/g, " ").trim();
  const stage = document.getElementById("stage");
  const tab = document.querySelector('#instruments [role="tab"][aria-selected="true"]');
  return {
    state: document.getElementById("toggle")?.dataset.state ?? "",
    speaking: Boolean(document.getElementById("persona")?.hasAttribute("data-speaking")),
    pose: stage?.dataset.pose ?? "",
    rest: stage?.dataset.rest ?? "",
    work: stage?.dataset.work ?? "",
    bar: document.getElementById("work")?.dataset.state ?? "",
    doing: text("work-words"),
    front: (tab?.id ?? "").replace("desk-tab-", ""),
    status: text("status"),
    caption: text("captions"),
    heard: text("heard-words"),
  };
}

/** Where a cell of the sheet is on the page, by its name: its row in the grid's body, and its place after the row's own heading. */
function cellAt(name) {
  const [, column, row] = /^([A-Z])([1-9]\d*)$/.exec(name);
  return `#desk-panel-sheet .sheet-grid tbody tr:nth-child(${row}) td:nth-of-type(${column.charCodeAt(0) - 64})`;
}

/** The first words of a line, as part of a picture's name. */
function slug(text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").slice(0, 3).join("-");
}

/** What the page shows of the stage, the work and the canvas, in a line. */
function told(now) {
  return `stage ${now.pose || "?"}, work ${now.work || "?"}, canvas bar ${now.bar || "?"}${now.doing ? ` "${now.doing}"` : ""}, ${now.front || "?"} in front, she is ${now.speaking ? "speaking" : "silent"}`;
}

/**
 * Watches the page: keeps what it shows, since when each moment has held and when its "You" line last grew,
 * says what changed, and asks for a picture of each change of pose.
 *
 * @param {() => Promise<ReturnType<typeof shown>>} look
 * @param {(line: string) => void} say
 * @param {(label: string) => void} [shoot] takes a picture, named for what it shows
 */
function createWatcher(look, say, shoot = () => {}) {
  let now = { state: "", speaking: false, pose: "", rest: "", work: "", bar: "", doing: "", front: "", status: "", caption: "", heard: "" };
  /** How many tasks have started, how many times she has begun to speak, and how many times the canvas bar has turned to "kept", since the watcher began. */
  const counted = { tasks: 0, replies: 0, kept: 0 };
  /** When the last task was seen to start; never, before the first. */
  let taskAt = -Infinity;
  const since = {};
  /** What the page showed at each change of the stage, the work, the canvas bar, the instrument in front and her voice. */
  const seen = [];
  /** When the page's "You" line last grew; never, until it has. */
  let heardAt = -Infinity;
  /** A change of pose that has no picture yet, and how many have had theirs. */
  let turn = null;
  let turns = 0;
  /** The page has shown a live call, and how many looks in a row it has not answered. */
  let wasLive = false;
  let blind = 0;
  let timer = null;
  /** Whether the page shows a task under way: running, or held where it stands. */
  const under = (work) => work === "running" || work === "held";
  /** Whether a moment has held for its time. */
  const held = (name) => since[name] !== null && since[name] !== undefined && Date.now() - since[name] >= MOMENTS[name].forMs;
  /** Whether the call is gone from the page, or the page cannot be read: no moment comes on such a page. */
  const gone = () => (wasLive && now.state !== "live") || blind >= BLIND;

  /** A picture of the stage in a pose it turned to, while there may be more of them: the rest are for the lines. */
  function picture(pose) {
    turns += 1;
    if (turns <= TURNS_MAX) shoot(`stage-${pose}`);
    else if (turns === TURNS_MAX + 1) say(`no more pictures of the stage's turns are taken: ${TURNS_MAX} is the most`);
  }

  function take(next) {
    const at = Date.now();
    if (under(next.work) && !under(now.work)) {
      counted.tasks += 1;
      taskAt = at;
    }
    if (next.speaking && !now.speaking) counted.replies += 1;
    if (next.bar === "kept" && now.bar !== "kept") counted.kept += 1;
    const moved = next.pose !== now.pose || next.work !== now.work;
    if (moved) say(`stage ${next.pose || "?"}, work ${next.work || "?"}`);
    if (next.bar !== now.bar && (now.bar || next.bar !== "idle")) say(`canvas bar ${next.bar || "?"}${next.doing ? `: ${next.doing}` : ""}`);
    if (next.front !== now.front && now.front) say(`in front: ${next.front || "?"}`);
    if (next.status !== now.status && next.status) say(`status: ${next.status}`);
    if (now.speaking && !next.speaking) say(`MIRA: ${now.caption || next.caption}`);
    // The person's words grow as they are recognized: a remark is said once, when the next one starts or it is cleared.
    if (now.heard && !String(next.heard ?? "").startsWith(now.heard)) say(`PAGE HEARD: ${now.heard}`);
    if (next.heard && next.heard !== now.heard) heardAt = at;
    if (moved || next.bar !== now.bar || next.front !== now.front || next.speaking !== now.speaking) {
      seen.push({ at, pose: next.pose, work: next.work, bar: next.bar, doing: next.doing ?? "", front: next.front ?? "", speaking: next.speaking });
    }
    // One picture for each change of pose, taken when the stage has come to rest in it. A pose the stage
    // left before it came to rest is photographed as it is left.
    if (next.pose !== now.pose && now.pose) {
      if (turn) picture(turn.pose);
      turn = { pose: next.pose, at };
    }
    if (turn && (next.rest === turn.pose || at - turn.at >= TURN_MS)) {
      picture(turn.pose);
      turn = null;
    }
    if (next.state === "live") wasLive = true;
    now = next;
    for (const [name, moment] of Object.entries(MOMENTS)) since[name] = moment.is(now) ? since[name] ?? at : null;
  }

  return {
    seen,
    start(everyMs = 150) {
      timer = setInterval(() => {
        look().then(
          (next) => {
            blind = 0;
            take(next);
          },
          () => {
            blind += 1;
          },
        );
      }, everyMs);
    },
    stop() {
      clearInterval(timer);
    },
    now: () => now,
    /** How many tasks have started since the watcher began. */
    tasks: () => counted.tasks,
    /** When the last of them was seen to start, in milliseconds on this machine's clock; never, before the first. */
    taskAt: () => taskAt,
    /** How many times she has begun to speak since the watcher began. */
    replies: () => counted.replies,
    /** How many times the canvas bar has turned to "kept" since the watcher began: each is a call of hers the page kept from what the person changed by hand. */
    kept: () => counted.kept,
    /** When the page's "You" line last grew, in milliseconds on this machine's clock. */
    heardAt: () => heardAt,
    /** Whether a moment has held for its time. */
    is: held,
    /** Whether the call is gone from the page, or the page cannot be read. */
    gone,
    /** From here a moment must hold afresh: what held before a line was said is not a moment for the next. */
    fresh() {
      for (const name of Object.keys(since)) since[name] = null;
    },
    /**
     * Waits until a moment has held for its time and `guard` allows; false when that does not come by the
     * deadline, when the moment named by `unless` comes first, or when the call is gone from the page. A
     * wait that runs out ends at its deadline, and not a look after it.
     */
    async reach(name, untilMs, { guard = () => true, unless = "" } = {}) {
      while (Date.now() < untilMs) {
        if (held(name) && guard()) return true;
        if ((unless && held(unless)) || gone()) return false;
        await new Promise((done) => setTimeout(done, Math.min(50, untilMs - Date.now())));
      }
      return false;
    },
  };
}

/**
 * Takes the run's pictures. Each is numbered in the order it was asked for and named for what it shows. No
 * more than SHOTS_MAX are taken, and one that fails is said and not waited for.
 *
 * @param {(file: string) => Promise<unknown>} snap writes one picture of the page
 * @param {(line: string) => void} say
 */
function createCamera(snap, say) {
  /** The pictures asked for: `{file, at}`, in milliseconds on this machine's clock. */
  const shots = [];
  let full = false;
  return {
    shots,
    shoot(label) {
      if (shots.length >= SHOTS_MAX) {
        if (!full) say(`no more pictures are taken: ${SHOTS_MAX} is the most`);
        full = true;
        return;
      }
      const file = `${String(shots.length + 1).padStart(2, "0")}-${label}.png`;
      shots.push({ file, at: Date.now() });
      Promise.resolve()
        .then(() => snap(file))
        .catch((error) => say(`the picture ${file} was not taken: ${String(error?.message ?? error).split("\n")[0]}`));
    },
  };
}

/** Text as it may be kept: what could be a key or a token is left out, and the line is cut. */
function masked(text) {
  return String(text ?? "")
    .split("\n")[0]
    .replace(/[A-Za-z0-9_+/=-]{32,}(?:\.[A-Za-z0-9_+/=-]+)*/g, "[hidden]")
    .slice(0, 300);
}

/** What the page's console said, when it is a warning or an error of the page's own; null for anything else. */
function consoleNote(type, text) {
  if (type !== "warning" && type !== "error") return null;
  if (!/^\[(workroom|desk)\]/.test(String(text ?? ""))) return null;
  return { level: type, text: masked(text) };
}

/**
 * What the page's request for a session came to, for the record: the status of the answer and nothing of its
 * body, which holds the call's token. Null for any other request.
 *
 * @param {string} method
 * @param {string} url
 * @param {number} status the answer's HTTP status; 0 when none came
 * @param {string} [failed] why none came
 */
function sessionNote(method, url, status, failed = "") {
  if (method !== "POST" || new URL(url).pathname !== SESSION_PATH) return null;
  return { status, ...(failed ? { failed: masked(failed) } : {}) };
}

/** One event of the page's record in a few words, or null for one that is kept and not printed. */
function brief(entry) {
  const payload = entry.payload && typeof entry.payload === "object" ? entry.payload : {};
  const kind = String(entry.kind ?? "");
  // The streams of a draft and of a call's arguments are in events.json; the items they end in are printed.
  if (kind.endsWith(".delta") || kind.endsWith(".added") || kind === "response.in_progress") return null;
  if (kind === "transcript.fragment") return `${payload.role === "assistant" ? "her words" : "your words"}: ${JSON.stringify(payload.text ?? "")}`;
  if (kind === "response.output_item.done") {
    const item = payload.item ?? {};
    if (item.type === "function_call") return `task ${entry.requestId}: call ${item.name}`;
    if (item.type === "message") return `task ${entry.requestId}: ${item.phase ?? "message"}`;
    return null;
  }
  if (entry.category === "task") return `task ${entry.requestId}: ${kind}${payload.response?.error?.code ? ` (${payload.response.error.code})` : ""}`;
  if (kind.startsWith("sent: ")) return `${kind}${typeof payload.content === "string" ? ` ${JSON.stringify(payload.content.slice(0, 90))}` : ""}`;
  if (kind === "session.output_audio.done") return `her reply ended: ${payload.reason}${payload.delegation_id ? `, the answer of ${payload.delegation_id}` : ""}`;
  if (kind === "session.input_transcript.done") return `your turn settled: ${JSON.stringify(payload.transcript ?? "")}`;
  if (kind === "session.delegation.created") return `hand-off: ${payload.delegation?.id ?? "?"}`;
  if (kind === "error" || kind === "info") return `${kind}: ${payload.error?.code ?? payload.code ?? ""} ${payload.error?.message ?? payload.message ?? ""}`.trim();
  if (kind === "tool.call") return `the canvas is asked for ${entry.name} (${entry.callId})`;
  if (kind === "tool.result") {
    const output = typeof entry.output === "string" ? entry.output : JSON.stringify(entry.output ?? "");
    return `the canvas answers ${entry.callId}${entry.isError ? " with a refusal" : ""}: ${JSON.stringify(output.slice(0, 90))}`;
  }
  // What the driver saw of the page beside its reports: the answer to its request for a session, its console, and an error nothing caught.
  if (kind === "session.asked") return entry.status ? `the page asked for a session: HTTP ${entry.status}` : `the page asked for a session and no answer came${entry.failed ? `: ${entry.failed}` : ""}`;
  if (kind === "console") return `PAGE ${entry.level === "error" ? "ERROR" : "WARNING"}: ${entry.text}`;
  if (kind === "page.error") return `PAGE ERROR, uncaught: ${entry.text}`;
  // What the driver itself made of the work: a task that began once a request had been given up on.
  if (kind === "task.stray") {
    const after = `a task began ${(entry.ms / 1000).toFixed(1)} seconds after the request of block ${entry.after} was given up on`;
    if (entry.when === "while") return `${after}, while the request of block ${entry.block} was being said: the task that the lines of block ${entry.block} are said into may be the earlier request's, come late`;
    return `${after}, before block ${entry.block} had made its own: it may be the earlier request's, come late`;
  }
  // What the session says it runs, in the developer panel's record of its start: the limit on a step of a task.
  if (kind === "session.started" && payload.session) {
    const limit = payload.session.delegation?.responses?.max_output_tokens;
    return `the session runs with ${Number.isInteger(limit) ? `max_output_tokens ${limit}` : "no max_output_tokens: a step of a task is held to the service's own limit"}`;
  }
  // What the driver itself made of a step: one that took long and made no call.
  if (kind === "step.long") {
    const limit = entry.limit === null ? "the session echoes no step limit, so the service's own holds" : `the session's step limit is ${entry.limit} tokens`;
    return `task ${entry.requestId}: that step took ${(entry.ms / 1000).toFixed(1)} s and made no call${entry.words ? ", only words" : entry.failed ? "" : ", and nothing else"}: probably cut off by its limit (${limit}), so nothing it was writing reached the canvas${entry.failed ? "" : ", and the task ended as completed all the same"}`;
  }
  // The SDK's steps as a call starts, as the page reports them.
  if (kind === "sdk") return `the SDK: ${entry.type}${entry.state === undefined ? "" : ` (${entry.state})`}`;
  // The page's other reports: a hold, a nudge, a refusal, the call's state.
  const { kind: _kind, at: _at, epoch: _epoch, payload: _payload, category: _category, source: _source, requestId: _id, ...rest } = entry;
  const more = JSON.stringify(Object.keys(rest).length ? rest : payload);
  return `${kind}${more === "{}" ? "" : ` ${more.slice(0, 140)}`}`;
}

/**
 * What one line's stretch of the record says about timing: each step, in seconds after the line's start or end.
 *
 * @param {{from: number, to: number}} line when it was said, in milliseconds on this machine's clock
 * @param {object[]} events the record from this line's start up to the next thing said or done
 */
function measures(line, events) {
  const first = (test) => events.find(test)?.epoch ?? null;
  const after = (at, from) => (at === null ? "none" : `${((at - from) / 1000).toFixed(2)} s`);
  const yours = (event) => event.kind === "transcript.fragment" && event.payload?.role !== "assistant";
  const hers = (event) => event.kind === "transcript.fragment" && event.payload?.role === "assistant" && event.epoch >= line.to;
  const calls = events.filter((event) => event.kind === "response.output_item.done" && event.payload?.item?.type === "function_call");
  return [
    `gate opened ${after(first((event) => event.kind === "voice: start"), line.from)} after you began`,
    `first words ${after(first(yours), line.from)} after you began`,
    `turn settled ${after(first((event) => event.kind === "session.input_transcript.done"), line.to)} after you stopped`,
    `her first word ${after(first(hers), line.to)} after you stopped`,
    `hand-off ${after(first((event) => event.kind === "session.delegation.created"), line.to)} after you stopped`,
    `${calls.length} call${calls.length === 1 ? "" : "s"}${calls.length ? `, the first ${after(calls[0].epoch, line.to)} after you stopped` : ""}`,
    `first answer from the canvas ${after(first((event) => event.kind === "tool.result"), line.to)} after you stopped`,
  ].join("; ");
}

/**
 * Keeps what the page posts to its server's log, and what the driver itself saw of the page, on one clock.
 * The page's own reports come one at a time, stamped with the time of day; the developer panel's record comes
 * in batches, stamped from when the panel opened. Both hear the session start, and each step of the SDK as a
 * call starts: the first such happening heard from both puts the panel's record on this machine's clock, so a
 * call whose session never starts keeps the panel's events too.
 *
 * @param {(line: string, at?: number) => void} say
 */
function createRecord(say) {
  /** Every event heard, each with `epoch`: its time on this machine's clock. */
  const events = [];
  /** The panel's events that came before its clock could be read, each with when its batch arrived. */
  const waiting = [];
  /** The page's own reports of what the panel hears too, until one has set the panel's clock. */
  const own = [];
  /** When the session started, on this machine's clock. */
  let zero = null;
  /** When the panel opened, on this machine's clock. */
  let panelZero = null;

  /**
   * A step that makes no call is an answer, or nothing at all, and is over in a moment, well under a second.
   * A step that is cut off by the step limit takes some seconds, makes no call, and ends as any other step
   * does. Nothing the session sends says that a step was cut, so the time it took is the only sign there is.
   */
  const LONG_MS = 3_000;
  /** The step under way of each task: when it began, the step limit the session echoes, and what it has made. */
  const steps = new Map();

  /** Times the steps of each task, and answers the driver's own note for one that took long and made no call. */
  function step(entry, epoch) {
    if (entry.category !== "task") return null;
    const payload = entry.payload ?? {};
    const id = entry.requestId;
    if (entry.kind === "response.created") {
      const limit = payload.response?.max_output_tokens;
      steps.set(id, { from: epoch, limit: Number.isFinite(limit) ? limit : null, calls: 0, words: false });
      return null;
    }
    const under = steps.get(id);
    if (!under) return null;
    if (entry.kind === "response.output_item.done") {
      if (payload.item?.type === "function_call") under.calls += 1;
      else if (payload.item?.type === "message") under.words = true;
      return null;
    }
    if (entry.kind !== "response.completed" && entry.kind !== "response.failed") return null;
    steps.delete(id);
    const ms = epoch - under.from;
    const failed = entry.kind === "response.failed";
    // A step that failed for a reason of its own says so; one cut off before any call of its task fails as having given no answer.
    if (under.calls > 0 || ms < LONG_MS || (failed && payload.response?.error?.code !== "no_answer")) return null;
    return { kind: "step.long", requestId: id, ms, limit: under.limit, words: under.words, failed, at: epoch };
  }

  function keep(entry, epoch) {
    events.push({ ...entry, epoch });
    const line = brief(entry);
    if (line) say(line, epoch);
    const long = step(entry, epoch);
    if (long) keep(long, epoch);
  }

  /** Whether one of the page's own reports and one of the panel's events are the same happening. */
  const same = (report, entry) => entry.kind === (report.kind === "sdk" ? report.type : report.kind);

  /** Reads the panel's clock from the first happening heard from both, and keeps what waited for it. */
  function pair() {
    if (panelZero !== null) return;
    for (const report of own) {
      const twin = waiting.find((each) => same(report, each.entry));
      if (!twin) continue;
      panelZero = Number(report.at) - Number(twin.entry.at);
      own.length = 0;
      for (const each of waiting.splice(0)) keep(each.entry, panelZero + Number(each.entry.at));
      return;
    }
  }

  return {
    events,
    zero: () => zero,
    /**
     * One POST to the log: a report of the page's own, or a batch of the panel's record.
     *
     * @param {unknown} body
     * @param {number} [at] when it arrived, in milliseconds on this machine's clock
     */
    take(body, at = Date.now()) {
      const fromPanel = Array.isArray(body);
      for (const entry of fromPanel ? body : [body]) {
        if (!entry || typeof entry !== "object") continue;
        if (!fromPanel) {
          if (entry.kind === "session.started" && zero === null) {
            zero = Number(entry.at);
            say("the session started: the times below count from here", zero);
          }
          keep(entry, Number(entry.at));
          if (panelZero === null && (entry.kind === "session.started" || entry.kind === "sdk")) own.push(entry);
        } else if (panelZero === null) {
          waiting.push({ entry, at });
        } else {
          keep(entry, panelZero + Number(entry.at));
        }
      }
      pair();
    },
    /** Something the driver itself saw of the page, kept beside what the page reported. */
    note(kind, detail = {}, at = Date.now()) {
      keep({ ...detail, kind, at }, at);
    },
    /**
     * The run is over. Events of the panel's that nothing set a clock for are kept all the same, stamped
     * from when their batches arrived: each batch came after everything in it had happened.
     */
    close() {
      if (panelZero !== null || waiting.length === 0) return;
      panelZero = Math.min(...waiting.map((each) => each.at - Number(each.entry.at)));
      say(`the developer panel's ${waiting.length} events came with nothing to set their clock by: each is stamped from when its batch arrived, up to a second after it happened`);
      for (const each of waiting.splice(0)) keep(each.entry, panelZero + Number(each.entry.at));
    },
  };
}

/**
 * The person in the call: says a line into the microphone or types it, says nothing for a while, or works
 * the sheet by hand, and keeps when, with what the page showed as each began. A picture is asked for at each.
 *
 * @param {object} parts
 * @param {{evaluate: Function, fill: Function, click: Function, keyboard: {type: Function, press: Function}}} parts.page
 * @param {Map<string, string>} parts.sounds each line's sound file in base64, by its text
 * @param {(line: string, at?: number) => void} parts.say
 * @param {{now: () => object, heardAt: () => number}} parts.watcher
 * @param {(label: string) => void} [parts.shoot] takes a picture, named for what it shows
 */
function createPerson({ page, sounds, say, watcher, shoot = () => {} }) {
  /** What was said and done, and when: `{n, text, how, from, to, into}`, in milliseconds on this machine's clock. */
  const played = [];
  /** When the last thing said ended; never, before the first. */
  let spokeAt = -Infinity;
  const pause = (ms) => new Promise((done) => setTimeout(done, ms));
  const numbered = (n) => (n === null ? "" : `, line ${n}`);

  /**
   * What the page shows as something begins, how old the driver's own last sound is and how long the page's
   * "You" line has stood as it is, in milliseconds; null for what has not happened yet. A picture goes with it.
   */
  function mark(label) {
    const at = Date.now();
    const { pose, work, bar, doing, front, speaking, status } = watcher.now();
    shoot(label);
    return { pose, work, bar, doing, front, speaking, status, own: Number.isFinite(spokeAt) ? at - spokeAt : null, settled: Number.isFinite(watcher.heardAt()) ? at - watcher.heardAt() : null };
  }

  /** A mark in a line. */
  function into(found) {
    const ago = (ms, what) => (ms === null ? "" : `; ${(ms / 1000).toFixed(1)} s after ${what}`);
    return `   into: ${told(found)}${ago(found.own, "your last sound")}${ago(found.settled, "the You line last grew")}`;
  }

  /** What the page answers to one thing asked of it, or an error with these words when no answer has come in time. */
  const answered = (asked, ms, words) =>
    new Promise((done, failed) => {
      let over = false;
      const end = (settle) => (value) => {
        if (over) return;
        over = true;
        settle(value);
      };
      const timer = setTimeout(end(() => failed(new Error(words))), ms);
      // The timer is dropped with the answer, so that it does not keep the process up once the run is over.
      const drop = (settle) => (value) => {
        clearInterval(timer);
        end(settle)(value);
      };
      asked.then(drop(done), drop(failed));
    });

  return {
    played,
    /** When the last thing said ended, in milliseconds on this machine's clock; never, before the first. */
    spokeAt: () => spokeAt,

    /** Says one line: spoken into the microphone, or typed when it has no sound. */
    async say(text, { n = null, typed = false } = {}) {
      const found = mark(`${n === null ? "say" : `line-${n}`}-${slug(text)}`);
      const sound = typed ? null : sounds.get(text);
      // The sound's own start and end, on the page's clock, which is this machine's. A page that does not
      // answer is not waited on for ever: the run stops there, and its way out ends the call.
      const span = sound ? await answered(page.evaluate(sayIn, sound), SAY_MS, `the page did not say that it played "${text}" within ${SAY_MS / 1000} seconds`) : null;
      let from = Date.now();
      let to = from;
      if (span) {
        ({ from, to } = span);
      } else {
        await page.fill("#say-text", text, { timeout: 5_000 });
        await page.click("#say-send:not([disabled])", { timeout: 5_000 });
        to = Date.now();
      }
      spokeAt = to;
      const how = span ? "spoken" : "typed";
      played.push({ n, text, how, from, to, into: found });
      say(`YOU (${how}${numbered(n)}): ${text}`, from);
      say(into(found), from);
    },

    /** Says nothing for a while, or until `unless` says there is nothing to be silent beside. */
    async still(ms, { n = null, unless = () => false } = {}) {
      const found = mark(`${n === null ? "still" : `line-${n}-still`}`);
      const from = Date.now();
      say(`YOU (saying nothing for ${(ms / 1000).toFixed(0)} seconds${numbered(n)})`, from);
      say(into(found), from);
      while (Date.now() - from < ms && !unless()) await pause(Math.min(250, from + ms - Date.now()));
      played.push({ n, text: "", how: "still", from, to: Date.now(), into: found });
      say(`the silence is over: ${told(watcher.now())}`);
    },

    /**
     * Works the sheet by hand, down a column from a cell: each cell is pressed, a number typed into it and
     * Enter pressed, until `enough` gives a reason to let go. Each cell is pressed, since the keyboard is on
     * the sheet only while the sheet is in front and was last pressed; and the sheet's tab is pressed first
     * whenever another instrument is in front, since one that is not in front takes no press. A press that
     * does not land ends the work where it is, and is thrown when nothing has been typed.
     *
     * @param {object} how
     * @param {number | null} [how.n]
     * @param {string} how.cell the first cell, by its name
     * @param {() => Promise<string | null>} how.enough asked after each number: why the hands let go, or null to go on
     */
    async work({ n = null, cell, enough }) {
      const label = n === null ? "hands" : `line-${n}-hands`;
      const found = mark(label);
      const from = Date.now();
      const [, column, row] = /^([A-Z])([1-9]\d*)$/.exec(cell);
      /** Each number typed: `{cell, text, at}`. */
      const keys = [];
      let why = null;
      while (why === null) {
        const at = Date.now();
        const name = `${column}${Number(row) + keys.length}`;
        const text = String((keys.length + 1) * 111);
        try {
          const front = watcher.now().front;
          if (front !== "sheet") {
            await page.click(SHEET_TAB, { timeout: PRESS_MS });
            say(`YOU (by hand${numbered(n)}): pressed the Sheet tab: ${front || "another instrument"} was in front`, at);
          }
          await page.click(cellAt(name), { timeout: PRESS_MS });
        } catch (error) {
          if (keys.length === 0) throw error;
          why = `a press did not land (${String(error?.message ?? error).split("\n")[0]})`;
          break;
        }
        await page.keyboard.type(text, { delay: KEY_MS });
        await page.keyboard.press("Enter");
        keys.push({ cell: name, text, at });
        say(`YOU (by hand${numbered(n)}): pressed ${name}, typed ${text} and Enter`, at);
        if (keys.length === 1) say(into(found), from);
        why = await enough();
      }
      shoot(`${label}-off`);
      played.push({ n, text: `${keys.length} numbers typed down from ${cell}`, how: "hands", from, to: Date.now(), into: found, keys });
      say(`YOU (by hand${numbered(n)}): hands off after ${keys.length} number${keys.length === 1 ? "" : "s"}: ${why}. ${told(watcher.now())}`);
    },
  };
}

/**
 * Plays the blocks in a call that is up. Each block makes its request on a quiet floor, waits for the task
 * it brings, and then plays its steps, each at its moment; a step whose moment does not come is left out,
 * and said so. Nothing is said until the driver's own last sound is two seconds old and the page's "You"
 * line has stopped growing.
 *
 * A block asks for work once. It asks once more, in its larger form, and tries its steps again, when its
 * work was over before its first step's moment came: one more request and no third, and only while the
 * block still fits in what is left of the call. The requests after such a block are made in their larger
 * form from the start. A request that brings no task ends its block, and the next block makes its own;
 * after two in a row that bring none, in a call that has had no task, she is not handing work off, and the
 * blocks after them are left out. A task that begins once a request has been given up on, before the next
 * request has been said out, may be the earlier request's, come late: that is said, and kept for the
 * record, and nothing is waited for or asked again because of it. Within a block, once a step's moment has
 * not come, a later step is tried only if the page shows the work as its own moment needs it.
 *
 * A block is left out when less of the call is left than it takes, and so are the blocks after it: they are
 * in the order of what matters most, so a call that runs late loses its last blocks first. Nothing else
 * leaves a block out for want of time. Work that is still running is waited for as long as the call's time
 * allows: at a block's end until the blocks still to be played need what is left of the call, and before a
 * request for as long as its block still fits. The request then waits for a quiet floor, for half a minute
 * at the least and for as long as its block still fits: for her to have stopped speaking, for the line
 * before to have been heard out, and for no work to be running. A floor that has not come by then leaves
 * the block out by the same rule. Her words on work that is over, and work that is held, are waited for no
 * longer than a block's work is given at the least. Before a block is lost, what can be cut short is: a
 * silence has a short form for a call in which the blocks still to come do not all fit.
 *
 * @param {object} parts
 * @param {typeof SCRIPT} parts.blocks the blocks to play, in order (SCRIPT, or some of it)
 * @param {ReturnType<typeof createWatcher>} parts.watcher
 * @param {ReturnType<typeof createPerson>} parts.person
 * @param {(line: string, at?: number) => void} parts.say
 * @param {(kind: string, detail: object, at: number) => void} [parts.note] keeps something the driver itself
 *   made of the call beside what the page reported, and says it; when none is given it is only said
 * @param {number} parts.deadline when the call must be over, in milliseconds on this machine's clock
 * @param {() => Promise<boolean>} parts.live whether the call is still up
 * @returns {Promise<boolean>} whether work is still running as the blocks end: it has had all the time the call has
 */
async function playBlocks({ blocks, watcher, person, say, note = (kind, detail, at) => say(brief({ ...detail, kind }), at), deadline, live }) {
  const within = (ms) => Math.min(deadline, Date.now() + ms);
  const seconds = (ms) => (ms / 1000).toFixed(1);
  const showing = () => `The page shows ${JSON.stringify(watcher.now())}`;
  /** How many requests have brought no task. */
  let barren = 0;
  /** Whether she is not handing work off: two requests have brought no task, one after the other, and the call has had none. */
  const dry = () => barren >= 2 && watcher.tasks() === 0;
  /** Set once a block's work was over before its line could be said: the requests after it are made in their larger form. */
  let brisk = false;
  /** The first block that was left out because less of the call was left than it takes; null until one is. */
  let cut = null;
  /**
   * The request that was last given up on with no task, until the next request has been said out: its block,
   * when it was given up, and how many tasks had started by then. Null when there is none.
   */
  let unanswered = null;
  /** Whether the person's hands have reached the sheet in the block that is being played. */
  let onSheet = false;
  /** Whether the driver's own last sound is old enough for a line to be heard by itself. */
  const aged = () => Date.now() - person.spokeAt() >= OWN_MS;
  /** Whether the page has stopped hearing the line before. */
  const settled = () => Date.now() - watcher.heardAt() >= HEARD_MS;
  /** Whether a line said at this instant would be heard by itself. */
  const clear = () => aged() && settled();
  /** How long the blocks after the one at `at` take, in milliseconds. */
  const rest = (at) => 1000 * blocks.slice(at + 1).reduce((sum, each) => sum + each.takes, 0);
  /**
   * Until when the block at `at` waits for work to end: for `ms` at the least, and for as long as the blocks
   * after it still fit in what is left of the call.
   */
  const spare = (at, ms) => Math.min(deadline, Math.max(Date.now() + ms, deadline - rest(at)));

  /**
   * Waits for the work of the block at `at` to be over and for her to have said what came of it. Work that
   * is running is waited for as long as the call can spare; her words on it, and work that is held, for
   * `ms`. Work that runs again, as held work does when it is let go, is waited for again.
   *
   * @returns {Promise<boolean>} whether the work was over, and she silent, for the moment's own time
   */
  async function settle(at, ms) {
    const most = spare(at, ms);
    for (;;) {
      if (!(await watcher.reach("free", most))) return false;
      if (await watcher.reach("rest", within(ms), { unless: "started" })) return true;
      if (watcher.now().work !== "running" || Date.now() >= most) return false;
    }
  }

  /**
   * Why a wait for a moment ran out, as the page stands: the moment did not come, or it came and the line
   * was kept back for the line before it.
   *
   * @param {keyof typeof MOMENTS} name
   * @param {boolean} [guarded] the wait was for a line that is said, which waits for the line before it too
   */
  function why(name, guarded = true) {
    const moment = MOMENTS[name].says;
    if (!guarded || !watcher.is(name)) return `${moment} did not come`;
    if (!settled()) return `${moment} came, but the page's "You" line was still growing`;
    if (!aged()) return `${moment} came, but the driver's own last sound was not yet ${seconds(OWN_MS)} seconds old`;
    return `${moment} came only as the wait for it ran out`;
  }

  /** The person's hands on the sheet, until calls or drawing wait behind the hold they bring, the work is over, or the time for it is up. */
  async function byHand(step) {
    const { cell, gapMs, mostMs } = step.hands;
    const most = Date.now() + mostMs;
    const until = Math.min(deadline, most);
    await person.work({
      n: step.n,
      cell,
      enough: async () => {
        if (!(await live())) return "the call is over";
        if (await watcher.reach("waiting", Math.min(until, Date.now() + gapMs), { unless: "over" })) return MOMENTS.waiting.says;
        if (watcher.is("over")) return "the work is over";
        if (Date.now() < until) return null;
        return deadline < most ? "the call's time is up" : `${seconds(mostMs)} seconds of it is the most`;
      },
    });
  }

  /**
   * What the block with the hands says of the canvas bar's "kept" as it ends. The page shows "kept" for four
   * seconds, and not while the work is held, so calls of hers that were kept close together, or during a
   * hold, are not told apart by it: the times the bar read it are the least that were kept, and their count
   * is the refusals for the person's hand that the log shows.
   *
   * @param {number} times how many times the bar turned to "kept" in the block
   */
  function keptSaid(times) {
    if (!onSheet) return "the hands did not reach the sheet, so no call of hers could be kept from what they changed";
    const where = 'The bar shows that for four seconds, and not while the work is held: the true count is the lines of this log in which the canvas answers "Not made: the user changed the sheet by hand"';
    if (times === 0) return `the canvas bar did not read kept, which is not to say that no call of hers was kept from what was changed by hand. ${where}`;
    return `the canvas bar read kept ${times} time${times === 1 ? "" : "s"}, so at least ${times} call${times === 1 ? " of hers was" : "s of hers were"} kept from what was changed by hand. ${where}`;
  }

  /**
   * Waits for a quiet floor for a block's request: for her to have stopped speaking, for the line before to
   * have been heard out, and for no work to be running. The floor is given half a minute at the least, and
   * for as long as the block still fits in what is left of the call by what it takes: no request is lost to
   * that half minute while the call has the time for its block.
   *
   * @param {(typeof SCRIPT)[number]} block
   * @returns {Promise<string | null>} null when the floor is quiet; otherwise what kept it, as the page stands
   */
  async function floor(block) {
    const until = Math.min(deadline, Math.max(Date.now() + MOMENTS.quiet.waitMs, deadline - block.takes * 1000));
    if (await watcher.reach("quiet", until, { guard: clear })) return null;
    return watcher.now().work === "running" ? "the work that is running has not ended" : `${why("quiet")}. ${showing()}`;
  }

  /**
   * Says, and keeps for the record, that a task has begun since a request was given up on: it may be that
   * request's, come late, and not the work of the block whose request is next.
   *
   * @param {(typeof SCRIPT)[number]} block the block whose request is next
   * @param {"before" | "while"} when the task began before that request was said, or while it was being said
   */
  function stray(block, when) {
    if (unanswered === null || watcher.tasks() === unanswered.tasks) return;
    note("task.stray", { after: unanswered.block, block: block.name, when, ms: watcher.taskAt() - unanswered.at }, watcher.taskAt());
    unanswered.tasks = watcher.tasks();
  }

  /**
   * Makes a block's request on the floor that has gone quiet for it, and waits for the task it brings.
   * Answers whether one came; when none did, says why the block ends here.
   *
   * @param {string} what the block, and what it is denied when the request cannot be made
   * @param {(typeof SCRIPT)[number]} block
   * @param {string} text the request, in the form it is made in
   */
  async function request(what, block, text) {
    const name = `block ${block.name}`;
    // A last look: the call may have gone since its floor went quiet.
    if (!(await live())) {
      say(`${what}: the call is over`);
      return false;
    }
    // The look took a moment: the time is read after it.
    if (Date.now() >= deadline) {
      say(`${what}: the time is up`);
      return false;
    }
    await person.say(text, { n: block.work.n });
    stray(block, "while");
    unanswered = null;
    watcher.fresh();
    const from = Date.now();
    if (await watcher.reach("started", within(MOMENTS.started.waitMs))) return true;
    if (!(await live())) {
      say(`the rest of ${name} is left out: the call is over`);
      return false;
    }
    if (Date.now() >= deadline) {
      const waited = Date.now() - from;
      say(`the call's time was up ${waited > 0 ? `${seconds(waited)} seconds after the request was made, and no task had come` : "when the request had been said"}: the rest of ${name} is left out`);
      return false;
    }
    // A request made over work that is still held brings work the page shows only once the hold lets go.
    const held = watcher.now().work === "held";
    if (!held) barren += 1;
    say(`${held ? "the page still shows the work held" : "the request brought no task"} ${seconds(MOMENTS.started.waitMs)} seconds after it was made, so the rest of ${name} is left out. ${showing()}`);
    // The request is given up on, and not waited for again: a task that begins from here on may be its own, come late.
    unanswered = { block: block.name, at: Date.now(), tasks: watcher.tasks() };
    if (dry()) say("two requests in a row brought no task, and the call has had none: she is not handing work off, so the blocks after this one are left out");
    return false;
  }

  /**
   * Plays a block's steps into the task its request brought, each at its moment. Answers whether the block
   * is to ask once more: the work was over before the first step's moment came, and `again` allows it. The
   * steps after the first are then left for the second try.
   *
   * @param {number} at the block's place among the blocks
   * @param {(typeof SCRIPT)[number]} block
   * @param {boolean} late the blocks from this one on do not all fit in what is left of the call
   * @param {() => boolean} again whether the block may ask once more, said as it is asked
   */
  async function steps(at, block, late, again) {
    // The task had been under way for the moment's own time when it came.
    const began = Date.now() - MOMENTS.started.forMs;
    /** A step's moment has not come in this block. */
    let missed = false;
    /** The steps of the block that were played, by number. */
    const done = new Set();
    for (const [nth, step] of block.steps.entries()) {
      const line = `line ${step.n}`;
      const moment = MOMENTS[step.when];
      // The look at the page takes a moment: the time is read after it, so nothing is begun past it for the look.
      const up = Date.now() < deadline && (await live());
      if (!up || Date.now() >= deadline) {
        say(`${line} was not played: ${Date.now() >= deadline ? "the time is up" : "the call is over"}`);
        continue;
      }
      if (step.needs !== undefined && !done.has(step.needs)) {
        say(`${line} was not played: it follows line ${step.needs}, which was not played`);
        continue;
      }
      if (missed && moment.work && watcher.now().work !== moment.work) {
        say(`${line} was not played: it needs the work ${moment.work}, and the page shows it ${watcher.now().work || "?"}`);
        continue;
      }
      say(`-- ${line}, at ${moment.says}: ${step.asks}`);
      // Hands make no sound, so they wait for none to be old: the sooner they are on the canvas, the more of her work meets them.
      const until = moment.spare ? spare(at, moment.waitMs) : within(moment.waitMs);
      const waits = { guard: step.hands ? undefined : clear, unless: moment.work ? "over" : "" };
      /** The moment the step waits for: its own, and then its second, when it has one. */
      let waited = step.when;
      let came = await watcher.reach(waited, until, waits);
      // A line with a second moment is said at that one when its own has not come and the work still stands as the second needs it.
      if (!came && step.orElse && watcher.now().work === MOMENTS[step.orElse].work && Date.now() < deadline && (await live())) {
        say(`${line}: ${why(step.when, !step.hands)}, so the line waits for ${MOMENTS[step.orElse].says}`);
        waited = step.orElse;
        came = await watcher.reach(waited, within(MOMENTS[waited].waitMs), waits);
      }
      if (!came) {
        if (!(await live())) {
          say(`${line} was not played: the call is over`);
          continue;
        }
        missed = true;
        const ended = Boolean(moment.work) && watcher.is("over");
        say(`${line} was not played: ${why(waited, !step.hands)}${ended ? `, and the work was over about ${seconds(Date.now() - began - MOMENTS.over.forMs)} seconds after it began` : ""}. ${showing()}`);
        // The work came and went before the line could be said into it: the requests after this one ask for more.
        if (ended && moment.work === "running") {
          if (!brisk) {
            brisk = true;
            say("the work was over before a line could be said into it: the requests after this one are made in their larger form");
          }
          if (nth === 0 && again()) return true;
        }
        continue;
      }
      if (!(await live())) {
        say(`${line} was not played: the call is over`);
        continue;
      }
      // The look took a moment: the time is read after it.
      if (Date.now() >= deadline) {
        say(`${line} was not played: the time is up`);
        continue;
      }
      if (step.hands) {
        try {
          await byHand(step);
          done.add(step.n);
          onSheet = true;
        } catch (error) {
          // A press that did not land is said, and the block goes on. A page that is gone is the call's loss.
          if (!(await live())) throw error;
          say(`${line} was cut short: the hands did not reach the sheet: ${String(error?.message ?? error).split("\n")[0]}`);
        }
      } else if (step.still) {
        await person.still(Math.max(0, Math.min(late && step.short ? step.short : step.still, deadline - Date.now())), { n: step.n, unless: watcher.gone });
        done.add(step.n);
      } else {
        await person.say(step.say ?? step.type, { n: step.n, typed: Boolean(step.type) });
        done.add(step.n);
      }
      watcher.fresh();
      // She is given a while to begin an answer: the next moment waits for her to end it.
      if (step.after) await watcher.reach("speaking", within(step.after));
    }
    return false;
  }

  for (const [at, block] of blocks.entries()) {
    const name = `block ${block.name}`;
    const up = Date.now() < deadline && (await live());
    if (!up || Date.now() >= deadline) {
      say(`${name} was not played: ${Date.now() >= deadline ? "the time is up" : "the call is over"}`);
      continue;
    }
    if (dry()) {
      say(`${name} was not played: it needs a task, and she is not handing work off`);
      continue;
    }
    // What matters more comes first: a block that follows one the call had no time for is not played in its place.
    if (cut !== null) {
      say(`${name} was left out: it comes after block ${cut}, which the call had no time for`);
      continue;
    }
    // Work that is still running is waited for, for as long as this block still fits in what is left of the call.
    const latest = deadline - block.takes * 1000;
    let unended = false;
    if (watcher.now().work === "running") {
      if (Date.now() < latest) say(`${name} waits for the work that is running to end, for as long as the block still fits in the call: ${seconds(latest - Date.now())} seconds at the most`);
      unended = !(await watcher.reach("free", latest));
      if (unended && !(await live())) {
        say(`${name} was not played: the call is over`);
        continue;
      }
    }
    const left = deadline - Date.now();
    if (unended || left < block.takes * 1000) {
      cut = block.name;
      say(`${name} was left out: it takes about ${block.takes} seconds, and ${seconds(left)} are left of the call${unended ? ": the work that is running has not ended" : ""}`);
      continue;
    }
    // Then its request waits for a quiet floor. A floor that has not come when the block no longer fits leaves
    // the block out by the same rule: it is one the call had no time for.
    const busy = await floor(block);
    stray(block, "before");
    if (busy !== null) {
      if (await live()) {
        cut = block.name;
        say(`${name} was left out: it takes about ${block.takes} seconds, and ${seconds(deadline - Date.now())} are left of the call: ${busy}`);
      } else say(`${name} was not played: the call is over`);
      continue;
    }
    /** Whether the blocks from this one on do not all fit in what is left of the call. */
    const late = () => deadline - Date.now() < block.takes * 1000 + rest(at);
    say(`-- ${name}: ${block.asks}${late() ? ". The call is running late: what can be cut short is" : ""}`);
    const kept = watcher.kept();
    onSheet = false;

    let text = brisk && block.work.more ? block.work.more : block.work.say;
    /** Whether the block has made a request. */
    let asked = false;
    for (;;) {
      const tight = late();
      if (!(await request(asked ? `${name} was not asked again` : `${name} was not played`, block, text))) break;
      asked = true;
      /** Whether the block asks once more: it has a larger form it has not asked in, and still fits in the call. */
      const again = () => {
        if (!block.work.more || text === block.work.more) return false;
        const remains = deadline - Date.now();
        if (remains < block.takes * 1000) {
          say(`${name} is not asked again: it takes about ${block.takes} seconds, and ${seconds(remains)} are left of the call`);
          return false;
        }
        say(`${name} asks once more, in its larger form, and its lines are tried again`);
        return true;
      };
      const more = await steps(at, block, tight, again);
      // The block is over when its work is, and she has said what came of it.
      if (Date.now() < deadline && !(await settle(at, block.restMs ?? MOMENTS.rest.waitMs)) && (await live())) {
        const running = watcher.now().work === "running";
        say(`${name}: ${running ? "the work that is running has not ended in the time the call could spare for it" : `${MOMENTS.rest.says} did not come`}. ${showing()}`);
      }
      if (!more) break;
      // The larger form is asked in once: a block makes two requests at the most. It waits for its floor as the first did.
      text = block.work.more;
      if (Date.now() >= deadline) {
        say(`${name} was not asked again: the time is up`);
        break;
      }
      const stillBusy = await floor(block);
      if (stillBusy !== null) {
        say(`${name} was not asked again: ${(await live()) ? stillBusy : "the call is over"}`);
        break;
      }
    }
    // The page's own sign that a call of hers was kept from what the person changed by hand.
    if (block.steps.some((step) => step.hands)) say(`${name}: ${keptSaid(watcher.kept() - kept)}`);
  }
  return watcher.now().work === "running";
}

/**
 * Ends the call: presses End if a call is up, and waits for the page to say none is. The page ignores a press
 * that lands just after its button changed, so a press that changes nothing is made again. Every press is the
 * shared driver's, which presses only a button that reads live or connecting: none of them can open a call.
 *
 * @param {{evaluate: Function, click: Function}} page
 * @param {object} parts
 * @param {(page: object, options: {say: (line: string) => void}) => Promise<boolean>} parts.stopIfLive the shared driver's
 * @param {(line: string, at?: number) => void} parts.say
 * @param {boolean} [parts.lost] the call was lost under the run: a page with none on it had one, and it was not ended here
 * @returns {Promise<boolean>} whether the page said no call is up
 */
async function hangUp(page, { stopIfLive, say, lost = false }) {
  const until = Date.now() + HANG_UP_MS;
  const pause = (ms) => new Promise((done) => setTimeout(done, ms));
  /**
   * What the call's button says: "idle" when no call is up, "none" when the page has no such button (it has
   * not loaded the app, so it holds no call), null when the page cannot be read in time.
   */
  const button = () =>
    Promise.race([page.evaluate(() => document.querySelector("#toggle")?.dataset.state ?? "none").catch(() => null), pause(2_000).then(() => null)]);
  // The page as the shared driver needs it, with a press that gives up in time: one left waiting could land later, on Start.
  const pressable = { evaluate: (...args) => page.evaluate(...args), click: (selector) => page.click(selector, { timeout: PRESS_MS }) };
  let pressedAt = null;
  let idle = 0;
  while (Date.now() < until) {
    const state = await button();
    if (state === "idle" || state === "none") {
      idle += 1;
      // With no press of End, one look is not enough: a press of Start may have been on its way to the page.
      if (pressedAt !== null || idle > 1) {
        say(pressedAt !== null ? "the page says the call has ended" : lost ? "the page shows no call: the one this run opened was lost, and End was not pressed" : "no call is up: there is none to end");
        return true;
      }
      await pause(500);
      continue;
    }
    idle = 0;
    if (state !== null && (pressedAt === null || Date.now() - pressedAt >= PRESS_MS)) {
      const pressed = await stopIfLive(pressable, { say }).catch((error) => {
        say(`could not press End: ${String(error?.message ?? error).split("\n")[0]}`);
        return false;
      });
      if (pressed) pressedAt = Date.now();
    }
    await pause(100);
  }
  say(`the page did not say the call ended within ${HANG_UP_MS / 1000} seconds: the call may still be open`);
  return false;
}

/**
 * A whole run in a page that is ready: the call, the line into her greeting, the first lines and the blocks.
 * One call is started, and no other. Throws when she says nothing once the call is live: nothing can be
 * played in such a call, so it is not kept, and the way out ends it. Throws, with `lost` set on the error,
 * when the call is gone and the run did not end it: the page loaded again, or the call dropped, and nothing
 * more can be played.
 *
 * Nothing is begun after the call's time, a first line no more than a line of a block, and no wait of the
 * first lines runs past it. The first lines are over within the time they are given in all (FIRST_MS),
 * whatever she does.
 *
 * @param {object} parts
 * @param {typeof SCRIPT} parts.blocks the blocks to play, in order (SCRIPT, or some of it)
 * @param {ReturnType<typeof createWatcher>} parts.watcher
 * @param {ReturnType<typeof createPerson>} parts.person
 * @param {(line: string, at?: number) => void} parts.say
 * @param {(kind: string, detail: object, at: number) => void} [parts.note] keeps something the driver itself
 *   made of the call beside what the page reported, and says it
 * @param {number} parts.seconds the most the call may last once it is live
 * @param {() => Promise<boolean>} parts.live whether the call is still up
 * @param {() => Promise<void>} parts.start starts the call, and answers once it is live
 * @param {() => boolean} [parts.leaving] whether the run is on its way out: an interrupt is ending the call
 */
async function playCall({ blocks, watcher, person, say, note, seconds, live, start, leaving = () => false }) {
  const pause = (ms) => new Promise((done) => setTimeout(done, ms));
  /** The call this run started is up, as far as the run has done: it has not ended it. */
  let open = false;
  /** What is thrown for a call that is gone when the run did not end it. */
  const lost = () => Object.assign(new Error(`the call was lost: the page shows no call, and End was not pressed. It says: "${watcher.now().status}"`), { lost: true });
  /** Whether the call is still up. One that is gone with the run not on its way out was lost. */
  async function up() {
    if (await live()) return true;
    if (leaving()) return false;
    throw lost();
  }

  /** The call, the line into her greeting, the first lines and the blocks. */
  async function run() {
    const before = watcher.replies();
    await start();
    open = true;
    const began = Date.now();
    const deadline = began + seconds * 1000;
    /**
     * Until when a wait of the first lines lasts: for `ms`, and neither past the call's time nor past the
     * time the first lines are given in all.
     */
    const within = (ms) => Math.min(deadline, began + FIRST_MS, Date.now() + ms);
    // She greeted if she began to speak at any moment since the call was asked for.
    if (!((await watcher.reach("speaking", within(GREETING_MS))) || watcher.replies() > before)) {
      throw new Error(`Mira said nothing in the ${Math.min(GREETING_MS, seconds * 1000) / 1000} seconds after the call went live, so no line was played`);
    }
    // Into her greeting, which is under way all the same: the line costs the call no time.
    say(`-- line ${GREETING.n}, at ${MOMENTS[GREETING.when].says}: ${GREETING.asks}`);
    if (!(await watcher.reach(GREETING.when, within(MOMENTS[GREETING.when].waitMs)))) say(`line ${GREETING.n} was not played: ${Date.now() >= deadline ? "the time is up" : `${MOMENTS[GREETING.when].says} did not come`}`);
    else if (await up()) await person.say(GREETING.say, { n: GREETING.n });
    watcher.fresh();
    await watcher.reach("quiet", within(MOMENTS.quiet.waitMs));

    const answered = watcher.replies();
    for (const text of WARM_UP) {
      if (!(await up())) break;
      if (Date.now() >= deadline) {
        say(`the first line ${JSON.stringify(text)} was not said: the time is up`);
        continue;
      }
      await person.say(text);
      watcher.fresh();
      await watcher.reach("speaking", within(MOMENTS.speaking.waitMs));
      await watcher.reach("quiet", within(ANSWER_MS));
    }
    // She answered nothing said to her: every line after would wait out its moment into the same silence. In a
    // call whose time is up she was given none to answer in, and the blocks say that they are out of time.
    if ((await up()) && Date.now() < deadline && watcher.replies() === answered) {
      throw new Error("Mira answered none of the first lines, so the rest were not played. If she does not hear the stand-in microphone, play it with --typed");
    }

    const running = await playBlocks({ blocks, watcher, person, say, note, deadline, live: up });

    // Her last answer, and the record's last batch. Work that is still running has had all the time the call has, and is not waited for again.
    if (!running) await watcher.reach("quiet", Date.now() + MOMENTS.quiet.waitMs);
    await pause(1_500);
    // A call that went while the last line was being answered was lost too: the way out must not find none to end.
    await up();
  }

  try {
    await run();
  } catch (error) {
    // Whatever the run tripped on, a call that is gone when the run did not end it was lost, and that is the news.
    if (error?.lost || !open || leaving() || (await live())) throw error;
    throw lost();
  }
}

/**
 * The way out of a run, taken once however it is reached: the run ending, the run failing, or an interrupt.
 * An interrupt takes it and only then lets the process go, with the signal's own exit code, so the call is
 * ended and seen to end first.
 *
 * @param {() => Promise<void>} end ends the call and writes what was heard
 * @param {{on: (signal: string, heard: () => void) => unknown, exit: (code: number) => void}} [proc]
 */
function createExit(end, proc = process) {
  let leaving = null;
  const leave = () => {
    if (!leaving) leaving = Promise.resolve().then(end);
    return leaving;
  };
  for (const [signal, code] of Object.entries(SIGNALS)) {
    proc.on(signal, () => {
      const go = () => proc.exit(code);
      leave().then(go, go);
    });
  }
  return {
    leave,
    /** Whether the way out has been taken: nothing is started from then on. */
    leaving: () => leaving !== null,
  };
}

/** Says how the start went, how long each step of each line took, and which lines were not played. */
function sumUp({ blocks, played, events, shots, say }) {
  // How far the start came, from what the page itself reported and the driver saw of it: the answer to its
  // request for a session, each step of the SDK, and the session's own start, where the start ends.
  const own = events.filter((event) => !("payload" in event) && ["session.asked", "sdk", "state", "problem", "session.started"].includes(event.kind));
  const started = own.findIndex((event) => event.kind === "session.started");
  const starting = started < 0 ? own : own.slice(0, started + 1);
  if (starting.length) {
    say("-- the start, step by step");
    say(starting.map((event) => `${brief(event)} +${((event.epoch - starting[0].epoch) / 1000).toFixed(1)} s`).join("; "), starting[0].epoch);
  }
  say("-- timing, line by line");
  for (const line of played.filter((each) => each.how === "spoken" || each.how === "typed")) {
    // A line's stretch of the record runs to the next thing said or done, whatever that is.
    const next = Math.min(Infinity, ...played.filter((each) => each.from > line.from).map((each) => each.from));
    const stretch = events.filter((event) => event.epoch >= line.from && event.epoch < next);
    say(`${line.n === null ? "a first line" : `line ${line.n}`} (${line.how}) ${JSON.stringify(line.text)}: ${measures(line, stretch)}`, line.from);
  }
  const all = [GREETING.n, ...blocks.flatMap((block) => [block.work.n, ...block.steps.map((step) => step.n)])];
  const done = new Set(played.filter((each) => each.n !== null).map((each) => each.n));
  const missed = all.filter((n) => !done.has(n));
  const long = events.filter((event) => event.kind === "step.long");
  const limits = [...new Set(events.filter((event) => event.kind === "response.created").map((event) => event.payload?.response?.max_output_tokens ?? "none"))];
  // Said only of a call in which a task took a step.
  if (limits.length) say(`the step limit the session echoed: ${limits.join(", ")}; ${long.length ? `${long.length} step${long.length === 1 ? "" : "s"} took long and made no call (probably cut off): ${long.map((event) => `${event.requestId} ${(event.ms / 1000).toFixed(1)} s`).join(", ")}` : "no step took long without a call"}`);
  say(`${all.length - missed.length} of ${all.length} lines played${missed.length ? `; not played: ${missed.join(", ")}` : ""}; ${events.length} events heard; ${shots.length} pictures taken`);
}

async function main() {
  const { values: args } = parseArgs({
    options: {
      url: { type: "string" },
      out: { type: "string", default: "./artifacts/workroom/play" },
      seconds: { type: "string", default: "360" },
      only: { type: "string", default: "" },
      typed: { type: "boolean", default: false },
      voice: { type: "string", default: "" },
    },
  });
  const url = args.url ?? BUILT_URL;
  const only = args.only.split(",").map((name) => name.trim()).filter(Boolean);
  const unknown = only.filter((name) => !SCRIPT.some((block) => block.name === name));
  if (unknown.length) {
    process.stderr.write(`Refusing to run: no block is called ${unknown.join(" or ")}. The blocks are ${SCRIPT.map((block) => block.name).join(", ")}.\n`);
    process.exit(2);
  }
  const blocks = SCRIPT.filter((block) => only.length === 0 || only.includes(block.name));
  // A call with no time for the first lines and one block is not opened.
  const seconds = Number(args.seconds);
  if (!(seconds >= least(blocks))) {
    process.stderr.write(
      `Refusing to run: --seconds must be at least ${least(blocks)}, and ${JSON.stringify(args.seconds)} was given. The first lines are given ${FIRST_MS / 1000} seconds at the most,\n` +
        `and block ${blocks[0].name}, the first to be played, takes about ${blocks[0].takes}, with ${SPARE_S} to spare: with less, the call's time could be up before a block had begun.\n`,
    );
    process.exit(2);
  }
  // Nor one with no end to its time: nothing would end a wait for work that never ends.
  if (!(seconds <= MOST_S)) {
    process.stderr.write(`Refusing to run: --seconds must be at most ${MOST_S}, and ${JSON.stringify(args.seconds)} was given. The service ends a call after about ten minutes.\n`);
    process.exit(2);
  }
  const out = resolve(args.out);
  mkdirSync(out, { recursive: true });

  // Loaded after the refusal above, so that it is reachable with nothing installed.
  const { chromium } = await import("playwright");
  const { startOrFail, stopIfLive } = await import("@nuance-app-library/live-driver");

  const startedAt = Date.now();
  const log = [];
  let record = null;
  /** Prints a line. A terminal that has gone away must not stop the way out: what is said is still kept for the log. */
  const print = (text) => {
    try {
      process.stdout.write(text);
    } catch {
      // Nobody is reading.
    }
  };
  process.stdout.on("error", () => {});
  /** Every line is stamped in seconds since the session started, or since the run did until it has. */
  const say = (line, at) => {
    const text = `${(((at ?? Date.now()) - (record?.zero() ?? startedAt)) / 1000).toFixed(1).padStart(6)}s  ${line}`;
    log.push(text);
    print(`${text}\n`);
  };
  record = createRecord(say);

  const health = await fetch(new URL("/health", url))
    .then((answer) => answer.json())
    .catch(() => null);
  if (health?.app !== "workroom") throw new Error(`nothing answers ${new URL("/health", url)}: build the page and start its server first (${BUILD})`);
  if (!health.key) throw new Error("the server has no API key, so no call can start");
  // A server that names no limit was started before the limit was set: a step of a task would be cut short.
  if (!Number.isInteger(health.stepTokens)) throw new Error(`the server names no limit for a step of a task: start it again (${BUILD})`);
  // The page as it is served, before a browser opens it: a run that would lose its call to a saved file, or
  // play a build that is behind its source, does not start.
  const html = await fetch(url).then(
    (answer) => (answer.ok ? answer.text() : ""),
    () => "",
  );
  const app = fileURLToPath(new URL("..", import.meta.url));
  const problem = unfit({ html, named: args.url !== undefined, stale: staleBuild(html, app), behind: staleServer(html, app, health.started) });
  if (problem) {
    process.stderr.write(`Refusing to run on ${url}: ${problem}.\n`);
    process.exit(2);
  }
  say(`the server mints with max_output_tokens ${health.stepTokens}`);
  if (pageKind(html) === "dev") say("this is the dev server's page: saving a source file loads it again, and the call is lost with it");
  if (!url.includes("dev=1")) say("the page was not asked for with ?dev=1: only the page's own reports will be heard, not every event");

  // The person's lines, spoken once up front.
  let sounds = new Map();
  if (!args.typed) {
    const dir = mkdtempSync(join(tmpdir(), "workroom-play-"));
    const made = soundsOf(spokenLines(blocks), (text, name) => spoken(text, name, dir, args.voice));
    sounds = made.sounds;
    if (sounds.size === 0) say("no speech file could be made on this machine: every line will be typed");
    else if (made.cut.length) say(`${made.cut.length} pauses inside the spoken lines were cut to ${PAUSE_MS} ms, the longest from ${Math.max(...made.cut)} ms: the service ends a turn at a pause`);
  }

  let browser = null;
  let page = null;
  let watcher = null;
  let person = null;
  let camera = null;
  /** The call was lost under the run. */
  let lost = false;

  /** Ends the call and sees it end, then writes what was heard and closes the browser. */
  async function end() {
    if (page) {
      // The call is never left open, and none is opened on the way out.
      await hangUp(page, { stopIfLive, say, lost }).catch((error) => say(`could not end the call: ${error.message}`));
      // The page's last reports, and the last pictures.
      await page.waitForTimeout(2_000).catch(() => {});
    }
    watcher?.stop();
    record.close();
    const played = person?.played ?? [];
    const shots = camera?.shots ?? [];
    // In the order of their times: the panel's batches arrive up to a second after what is in them.
    const events = record.events.slice().sort((a, b) => a.epoch - b.epoch);
    sumUp({ blocks, played, events, shots, say });
    writeFileSync(join(out, "play.log"), `${log.join("\n")}\n`);
    writeFileSync(join(out, "events.json"), JSON.stringify({ zero: record.zero(), played, seen: watcher?.seen ?? [], shots, events }, null, 1));
    await browser?.close().catch(() => {});
    print(`\nplay.log, events.json and ${shots.length} pictures are in ${out}\n`);
  }
  // On the signals before a browser is up: from here an interrupt ends the call before the process goes.
  const exit = createExit(end);

  try {
    browser = await chromium.launch({
      executablePath: process.env.CHROME_PATH || undefined,
      args: ["--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required", "--mute-audio"],
      // The browser is not closed on an interrupt by its launcher: that would take the page away before End is pressed.
      handleSIGINT: false,
      handleSIGTERM: false,
      handleSIGHUP: false,
    });
    const context = await browser.newContext({ viewport: { width: 1728, height: 1000 }, permissions: ["microphone"] });
    page = await context.newPage();
    await page.addInitScript(micStandIn);
    page.on("pageerror", (error) => record.note("page.error", { text: masked(error.message) }));
    page.on("console", (message) => {
      const note = consoleNote(message.type(), message.text());
      if (note) record.note("console", note);
    });
    page.on("request", (request) => {
      if (request.method() !== "POST" || new URL(request.url()).pathname !== "/debug") return;
      try {
        record.take(request.postDataJSON());
      } catch {
        // Not JSON: nothing of the page's.
      }
    });
    // The answer to the page's request for a session: its status, and never its body.
    page.on("response", (answer) => {
      const note = sessionNote(answer.request().method(), answer.url(), answer.status());
      if (note) record.note("session.asked", note);
    });
    page.on("requestfailed", (request) => {
      const note = sessionNote(request.method(), request.url(), 0, request.failure()?.errorText ?? "");
      if (note) record.note("session.asked", note);
    });

    camera = createCamera((file) => page.screenshot({ path: join(out, file), caret: "initial", timeout: SHOT_MS }), say);
    watcher = createWatcher(() => page.evaluate(shown), say, camera.shoot);
    person = createPerson({ page, sounds, say, watcher, shoot: camera.shoot });
    const live = async () => !exit.leaving() && (await page.getAttribute("#toggle", "data-state", { timeout: 2_000 }).catch(() => null)) === "live";

    /** Starts the call: one press, and the wait for her picture. None is started once the run is on its way out. */
    async function start() {
      if (exit.leaving()) throw new Error("the run is on its way out");
      await startOrFail(page, {
        // Up means her picture is arriving, not that a line says so.
        started: () => page.evaluate(() => (document.querySelector("#video")?.videoWidth ?? 0) > 0 && document.querySelector("#toggle")?.dataset.state === "live"),
        timeoutMs: START_MS,
        say,
      });
      say("the call is live");
    }

    await page.goto(url, { waitUntil: "load" });
    await page.selectOption("#source", "live");
    watcher.start();
    await playCall({ blocks, watcher, person, say, note: record.note, seconds, live, start, leaving: exit.leaving });
  } catch (error) {
    lost = Boolean(error?.lost);
    if (!exit.leaving()) say(`the run stopped: ${String(error?.message ?? error).split("\n")[0]}`);
    throw error;
  } finally {
    // The call is never left open, whatever happened: the way out ends it and waits for the page to say so.
    await exit.leave();
  }
}

await main().catch((error) => {
  process.stderr.write(`\nthe run did not finish: ${error.message}\n`);
  process.exitCode = error?.lost ? LOST : 1;
});
