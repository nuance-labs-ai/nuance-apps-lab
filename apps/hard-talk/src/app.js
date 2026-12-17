/**
 * The page: pick a conversation, start a session, and wire her events and
 * tool calls to the screen. The session is behind `persona-session.js` (Nuance Live,
 * through the SDK); the rules are in the pack
 * (`src/tools/`); the drawing is in `view.js`.
 */
import { TRACK_EVENTS, createAvatarMedia } from "@nuance-app-library/avatar-media";
import { greenScreenRefused } from "@nuance-app-library/green-screen/views";
import { openDevPanelIfAsked } from "@nuance-app-library/dev-panel";
import { createSayBox } from "@nuance-app-library/say-box";
import {
  DEFAULT_LEVEL,
  DEFAULT_SCENARIO,
  endLine,
  handleDebrief,
  handleSetScene,
  LEVELS,
  PERSONA,
  queueLine,
  refusedKeyedStart,
  SCENARIOS,
} from "./tools/index.js";

import "./theme.css";

/** Her name, as the page says it. */
const NAME = PERSONA.name;

import { createBackdrop } from "./backdrop.js";
import { createDemoConversation } from "./demo.js";
import { createPersonaSession } from "./persona-session.js";
import { createMediaClock } from "./media-clock.js";
import { createMediaWarning } from "./media-warning.js";
import { drawShareCard, saveCard } from "./share-card.js";
import { EASE, settle, slideIn } from "./motion.js";
import {
  calm,
  clearGround,
  closeScene,
  drawDebrief,
  drawMood,
  drawPicker,
  drawTranscript,
  matchGround,
  openScene,
  pickedRect,
  reopenScene,
  stepOut,
  tidy,
} from "./view.js";

const el = (id) => document.getElementById(id);
const toggle = el("toggle");
const status = el("status");
const query = new URLSearchParams(location.search);
const DEMO = query.get("demo") === "1";

/** What this page holds. One owner: everything below reads and writes this. */
const state = {
  scenario: Object.hasOwn(SCENARIOS, query.get("scenario") ?? "") ? query.get("scenario") : DEFAULT_SCENARIO,
  level: Object.hasOwn(LEVELS, query.get("level") ?? "") ? query.get("level") : DEFAULT_LEVEL,
  /** This start's session (`persona-session.js`), or null. */
  persona: null,
  /** The words of the latest rehearsal, kept after it ends for the card and the live driver. */
  talk: null,
  /** Whether her session said it is ready, after which playback can be checked. */
  avatarReady: false,
  /** Whether a start asks for her over the key green, to set her in her office: until this deployment says it does not offer it. */
  keyed: false,
  /** When this start times her tracks (`media-clock.js`), or null. */
  clock: null,
  /** What this start says about her media (`media-warning.js`), or null. */
  warning: null,
  devPanel: null,
  stops: [],
  moods: [],
  /** Where her voice changes: from her line after the person's `from`-th turn, she herself or the character. */
  voices: [],
  /** Whether the session reports when she speaks (`speaking-changed`), which then moves her wave. */
  voiceSignal: false,
  /** When a capped session ends (ms since the epoch), once it says; and whether the last minute was announced. */
  endsAt: null,
  warnedEnd: false,
  card: null,
  stopping: false,
  /** Bumped by every start and every cancel: a start whose number is stale stops itself. */
  attempt: 0,
};

/** Tool call -> UI shown, in ms, one entry per call. Read by the speed check. */
globalThis.__toolMarks = [];
/** Every call with its arguments and whether it was refused. Read by the live driver. */
globalThis.__calls = [];
/** Both sides as drawn, and the person's turns as heard. Read by the live driver. */
globalThis.__talk = () => ({ lines: state.talk?.lines() ?? [], turns: state.talk?.turns() ?? [] });

/* ───────────────────────────── the picker ───────────────────────────── */

function pick(change) {
  if (toggle.dataset.state !== "idle") return;
  Object.assign(state, change);
  drawPicker(state, pick);
  const s = SCENARIOS[state.scenario];
  say(`${s.title} with ${s.other}, ${LEVELS[state.level].title.toLowerCase()}. Press Start rehearsal when you're ready.`);
  // On a phone the conversations are a row to swipe: the picked one comes fully into view.
  if (change.scenario) el(`pick-${state.scenario}`).scrollIntoView({ block: "nearest", inline: "nearest", behavior: calm() ? "auto" : "smooth" });
}
drawPicker(state, pick);

/** Her still fades in once it has loaded, rather than popping into an empty frame. */
const still = el("still");
const stillIn = () => still.classList.add("in");
if (still.complete && still.naturalWidth > 0) stillIn();
else still.addEventListener("load", stillIn, { once: true });

/**
 * Her office: over the key green, the canvas draws her keyed into it (`backdrop.js`), and her video itself is
 * never shown. How her frame is drawn is the stage's `data-key`: "checking" until a frame of hers says whether
 * it is over the green, "green" once it is, "plain" when it is not (her video as it comes, on its own backdrop),
 * "still" while the GPU has taken the canvas back (her still stands in); none when the start did not ask.
 */
const backdrop = createBackdrop({
  canvas: el("keyed"),
  video: el("video"),
  room: el("office"),
  onLost: () => keyedAs("still"),
  onRestored: () => keyedAs("green"),
});
state.keyed = backdrop.supported && !DEMO;

function keyedAs(kind) {
  if (kind) el("stage").dataset.key = kind;
  else delete el("stage").dataset.key;
}

/* ─────────────────────────── the server's log ──────────────────────────── */

/** Every call and result to the server's `DEBUG=1` log. Off there unless DEBUG=1. */
function report(kind, detail) {
  if (DEMO) return;
  fetch("/debug", {
    method: "POST",
    headers: { "content-type": "application/json" },
    // `at` in ms, as the debug route reads it.
    body: JSON.stringify([{ kind, at: performance.now(), ...detail }]),
  }).catch(() => {});
}

/* ─────────────────────────── her tool calls ───────────────────────────── */

/** Time from a call arriving to the next frame after it was drawn. */
function markShown(name, started) {
  requestAnimationFrame(() =>
    setTimeout(() => {
      const ms = Math.round(performance.now() - started);
      globalThis.__toolMarks.push({ name, ms });
      performance.mark(`tool-shown:${name}`, { detail: { ms } });
    }, 0),
  );
}

function onToolCall(call) {
  const started = performance.now();
  let answer;
  if (call.name === "set_scene") {
    answer = handleSetScene(call.arguments);
    if (answer.draw) {
      // A mood after a debrief is a second run in the same session ("run it
      // again"): the meter comes back, and the path starts fresh.
      if (outOfRole() && toggle.dataset.state === "live") {
        state.moods = [];
        reopenScene(state, state.card?.tryNext?.[0]?.tip ?? null);
        voice("role");
        syncAsk();
        say(`${NAME} is playing ${SCENARIOS[state.scenario].other} again.`);
      }
      state.moods.push(answer.draw);
      drawMood(answer.draw, { other: SCENARIOS[state.scenario].other });
    }
  } else if (call.name === "show_debrief") {
    answer = handleDebrief(call.arguments, state.talk?.turns() ?? []);
    if (answer.draw) {
      // The card keeps the run it describes, so picking another scenario
      // afterwards cannot relabel it.
      state.card = { ...answer.draw, scenario: state.scenario, level: state.level, moods: [...state.moods] };
      drawDebrief(answer.draw);
      // She has stepped out of the role: her frame, her lines and the line under her say so, and what comes next.
      if (toggle.dataset.state === "live") {
        stepOut();
        voice("self");
        say(DEBRIEF_READY);
        syncAsk();
      }
    }
  } else {
    answer = { draw: null, output: `no tool named ${call.name}`, isError: true };
  }
  if (answer.draw) markShown(call.name, started);
  globalThis.__calls.push({ at: Math.round(performance.now()), name: call.name, args: call.arguments, refused: answer.isError, output: answer.output });
  report("tool.call", { callId: call.callId, name: call.name, args: call.arguments, refused: answer.isError });
  // A mood reading is for the meter, not for her: `reply: false` lets her read
  // it without taking a turn, so a pause in the person's lines stays a pause.
  // The debrief is still answered aloud.
  state.persona
    ?.sendToolResult(call.callId, answer.output, { isError: answer.isError, reply: call.name !== "set_scene" })
    .then((result) => report("tool.result", { callId: call.callId, status: result?.status ?? result }))
    .catch((error) => report("tool.result", { callId: call.callId, error: String(error?.message ?? error) }));
}

/* ───────────────────────────── the words ──────────────────────────────── */

/** Whether she has stepped out of the role for a debrief, and not gone back into it. */
const outOfRole = () => state.voices.at(-1)?.voice === "self";

/** How many turns the person has taken so far. */
const yourTurns = () => (state.talk?.lines() ?? []).filter((line) => line.who === "you").length;

/** From her next line on, she speaks as `who`: "self" out of the role, "role" in it. Redraws who said what. */
function voice(who) {
  state.voices.push({ from: yourTurns(), voice: who });
  if (state.talk) drawTranscript(state.talk.lines(), herName);
}

/**
 * Who her line after the person's n-th turn is from. Her first is her own (her hello and the notice that
 * she is an AI); after that the character, except from a debrief until the role starts again.
 */
function herName(n) {
  if (n === 0) return NAME;
  return state.voices.findLast((one) => one.from <= n)?.voice === "self" ? NAME : SCENARIOS[state.scenario].other;
}

let quietTimer = 0;
/**
 * The wave on her caption card moves while she speaks: `held` while her voice says so, or for a moment after
 * her words move, on a session that does not report her voice.
 */
function speaking(on, { held = false } = {}) {
  clearTimeout(quietTimer);
  if (!on) return void delete document.body.dataset.speaking;
  document.body.dataset.speaking = "";
  if (!held) quietTimer = setTimeout(() => delete document.body.dataset.speaking, 1200);
}

/** The words changed: redraw them, and log a turn when one finished. */
function onTalk({ userTurn, agentTurn }) {
  const talk = state.talk;
  if (!talk) return;
  const lines = talk.lines();
  drawTranscript(lines, herName);
  // Whoever spoke last is on the caption card: her words, or theirs while they talk, so they see she hears them.
  const last = lines.at(-1);
  const theirs = last?.who === "you";
  const said = theirs ? tidy(last.text) : talk.lastFromThem();
  const captions = el("captions");
  const card = el("caption-card");
  const was = card.dataset.who;
  card.dataset.who = theirs ? "you" : "them";
  if (was && was !== card.dataset.who) slideIn(card.querySelector(theirs ? ".you-badge" : ".wave"));
  if (!theirs && said !== captions.textContent && !state.voiceSignal) speaking(true);
  captions.textContent = said;
  // A caption that starts mid-sentence fades in at its top edge, so it reads as the end of a longer line. Its
  // overflow runs off the top, which scrollHeight does not count: the words' own height says it.
  const words = document.createRange();
  words.selectNodeContents(captions);
  captions.toggleAttribute("data-tail", words.getBoundingClientRect().height > captions.clientHeight + 1);
  if (typeof userTurn === "string") report("user.turn", { text: userTurn });
  if (typeof agentTurn === "string") report("agent.turn", { text: agentTurn });
}

let clockTimer = 0;
/** How long this rehearsal has run, on her frame's top edge. */
function clock(on) {
  const chip = el("clock");
  clearInterval(clockTimer);
  chip.hidden = !on;
  if (!on) return;
  const from = Date.now();
  const mmss = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  const draw = () => {
    const left = state.endsAt === null ? Infinity : Math.max(0, Math.ceil((state.endsAt - Date.now()) / 1000));
    chip.toggleAttribute("data-ending", left <= 120);
    chip.textContent = left <= 120 ? `${mmss(left)} left` : mmss(Math.floor((Date.now() - from) / 1000));
    if (left <= 60 && !state.warnedEnd) {
      state.warnedEnd = true;
      say(state.voices.at(-1)?.voice === "self" ? "One minute left." : "One minute left. Say “How did I do?” for your debrief.");
    }
  };
  draw();
  clockTimer = setInterval(draw, 1000);
}

/* ───────────────────────────── the session ────────────────────────────── */

/** An anonymous id for this browser, for rate limits only. Nothing is remembered about it. */
function visitor() {
  try {
    const kept = localStorage.getItem("rehearse-visitor");
    if (kept) return kept;
    const made = `anon-rehearse-${crypto.randomUUID()}`;
    localStorage.setItem("rehearse-visitor", made);
    return made;
  } catch {
    return "anon-rehearse";
  }
}

const SAYS = Object.freeze({ idle: "Start rehearsal", connecting: "Cancel", live: "End rehearsal" });

const connectedLine = () => `Connected. ${NAME} is playing ${SCENARIOS[state.scenario].other}.`;
const DEBRIEF_READY = "Your debrief is ready. Say “run it again” to go once more.";
/** The line under her while she is live: who she is playing, or that the debrief is ready. */
const liveLine = () => (outOfRole() ? DEBRIEF_READY : connectedLine());

/** The line under her. A problem reads as one (`data-tone`), not as more fine print. */
function say(text, { problem = false } = {}) {
  const before = status.textContent;
  status.textContent = text;
  if (problem) status.dataset.tone = "problem";
  else delete status.dataset.tone;
  // A new message settles in; a countdown that only changes its digits does not move each second.
  if (text.replace(/\d+/g, "#") !== before.replace(/\d+/g, "#")) settle(status);
}

/** Her picture or voice did not arrive: what that means for the call, and what to do. */
function missingLine(missing) {
  const voice = missing.includes("her voice");
  const picture = missing.includes("her picture");
  if (voice && picture) return `${NAME} isn't coming through. End the rehearsal, then start again.`;
  if (voice) return `${NAME}'s voice isn't coming through. Check your sound is on, or end and start again.`;
  return `${NAME}'s picture isn't coming through, but she can still hear you. Carry on, or end and start again.`;
}

/** The button and the page's own state, which the stylesheet reads (`body[data-state]`). */
function setState(next) {
  const changed = toggle.dataset.state !== next;
  toggle.dataset.state = next;
  toggle.textContent = SAYS[next];
  document.body.dataset.state = next;
  if (changed && typeof toggle.animate === "function") toggle.animate([{ opacity: 0.55 }, { opacity: 1 }], { duration: 220, easing: EASE });
}

/** Where this browser keeps the microphone permission, in the words of its own menus. */
function micHelp() {
  const agent = navigator.userAgent;
  const iOS = /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1);
  if (iOS) {
    const app = /CriOS/.test(agent) ? "Chrome" : /FxiOS/.test(agent) ? "Firefox" : /EdgiOS/.test(agent) ? "Edge" : "Safari";
    return `Allow it in Settings, under ${app}, then press Start rehearsal again.`;
  }
  if (/Safari\//.test(agent) && !/Chrome|Chromium|Edg\//.test(agent)) {
    return "Allow it in the Safari menu, under the settings for this website, then press Start rehearsal again.";
  }
  return "Allow it from the icon at the left of the address bar, then press Start rehearsal again.";
}

/** Why a start failed, in words a person can act on: never the error's own text. */
function whyNot(error) {
  const text = String(error?.message ?? error);
  if (isBusy(error)) return `Someone else is still rehearsing with ${NAME}. Try again in a few minutes.`;
  if (/429|too many sessions/i.test(text)) return "That was a few starts in a row. Wait a minute, then press Start rehearsal again.";
  // The SDK names what went wrong with the microphone; the browser's own words do not reach the page.
  if (error?.name === "MediaAccessError") {
    if (error.reason === "device-not-found") return `${NAME} can't hear you: no microphone was found. Connect one, then press Start rehearsal again.`;
    if (error.reason === "device-in-use") return `${NAME} can't hear you: another app is using the microphone. Close it, then press Start rehearsal again.`;
    return `${NAME} can't hear you: the microphone is blocked. ${micHelp()}`;
  }
  if (error?.name === "TimeoutError" || /failed to fetch|network|internet|Load failed|unreachable/i.test(text)) {
    return `Can't reach ${NAME}. Check your internet connection, then press Start rehearsal again.`;
  }
  return `${NAME} couldn't join just now. Try again in a minute.`;
}

const media = createAvatarMedia({
  // Guarded in persona-session.js: the SDK's avatar getter throws before "connected", and
  // track events can arrive while the call is queued.
  getAvatar: () => state.persona?.avatar ?? null,
  video: el("video"),
  audio: el("audio"),
  onMissing: (missing, detail) => {
    // Her picture plays muted on purpose (her voice comes from <audio>), so a
    // "picture playing but muted" report is not a fault.
    if (detail?.muted && detail?.playing && missing.every((one) => one === "her picture")) return;
    state.warning?.missing(missingLine(missing));
    report("media.missing", { missing, detail: detail ?? null });
    globalThis.__mediaMissing = { missing, detail: detail ?? null };
  },
});

/*
 * Her still stays until her video is actually playing, so the frame is never
 * an empty box; the frame takes her video's own shape once it is known.
 */
const video = el("video");
let groundTimers = [];
/** Her own backdrop, read as soon as she is in view and again once her first frames have settled. */
function readGround() {
  groundTimers.forEach(clearTimeout);
  groundTimers = [300, 1500].map((ms) => setTimeout(() => matchGround(video), ms));
}
video.addEventListener("playing", () => {
  el("stage").classList.add("playing");
  if (el("stage").dataset.key !== "checking") {
    if (el("stage").dataset.key !== "green") readGround();
    return;
  }
  backdrop.start({
    onVerdict: (verdict) => {
      report("green-screen", { verdict });
      keyedAs(verdict === "green" ? "green" : "plain");
      if (verdict !== "green") readGround();
    },
  });
});
video.addEventListener("emptied", () => {
  groundTimers.forEach(clearTimeout);
  backdrop.stop();
  // A new stream of hers (a retried start, a reconnect) proves itself green again before it is drawn.
  if (["green", "still"].includes(el("stage").dataset.key)) keyedAs("checking");
  el("stage").classList.remove("playing");
  clearGround();
});
video.addEventListener("resize", () => {
  if (!video.videoWidth || !video.videoHeight) return;
  // On the root: the frame, its halo and the width of the whole room all follow her video's shape.
  const root = document.documentElement;
  root.style.setProperty("--aspect", `${video.videoWidth} / ${video.videoHeight}`);
  root.style.setProperty("--ratio", String(video.videoWidth / video.videoHeight));
});

/** True while the box is being opened: it reports a session that takes no typed turns, which is no news to the person. */
let openingTyping = false;

const sayBox = createSayBox({
  container: el("controls"),
  getConversation: () => state.persona?.session ?? null,
  onSent: (text) => {
    report("typed", { text });
    // She does not repeat a typed turn back, so it is written down here: on her caption card, in what was said, and for the debrief's quotes.
    state.talk?.typed(text);
    onTalk({});
  },
  onProblem: (why) => {
    report("typed.problem", { why, opening: openingTyping });
    if (!openingTyping) say("That message did not send. Try again, or say it out loud.", { problem: true });
  },
  placeholder: `Or type to ${NAME}…`,
  ariaLabel: `Type to ${NAME}`,
  sendLabel: "Send",
});

/** Open the typed turn for this session; whether it opened. */
function openTyping() {
  openingTyping = true;
  try {
    return sayBox.open();
  } finally {
    openingTyping = false;
  }
}

/**
 * "How did I do?" as a tap, for anyone who would rather not say it: in the scene card, and in a phone's bar
 * beside End. Shown only when a typed turn can go, and while she is in the role.
 */
const askDebrief = el("ask-debrief");
const askBar = el("ask-bar");
let askLeaving = null;
let askTimer = 0;
const phoneBar = () => globalThis.matchMedia?.("(max-width: 899px)").matches === true;
const syncAsk = () => {
  // From the call itself, not from what is on screen: a card swap shows its card a frame later.
  const show = !askDebrief.hidden && toggle.dataset.state === "live" && !outOfRole();
  clearTimeout(askTimer);
  askLeaving?.cancel();
  askLeaving = null;
  if (show === !askBar.hidden) return;
  // On a phone the bar splits and joins in place: "How did I do?" grows out of End and folds back into it.
  if (!phoneBar() || calm() || typeof askBar.animate !== "function") {
    askBar.hidden = !show;
    return;
  }
  if (show) {
    // A beat after she is live, when the page has settled, so the bar is seen to divide rather than jump;
    // in and out evenly, as one shape becoming two.
    askTimer = setTimeout(() => {
      askBar.hidden = false;
      askBar.animate([{ flexGrow: 0, opacity: 0 }, { flexGrow: 1.3, opacity: 1 }], { duration: 440, easing: "cubic-bezier(0.45, 0, 0.2, 1)" });
    }, 320);
    return;
  }
  const leaving = askBar.animate([{ flexGrow: 1.3, opacity: 1 }, { flexGrow: 0, opacity: 0 }], { duration: 320, easing: EASE, fill: "forwards" });
  askLeaving = leaving;
  leaving.finished.then(
    () => {
      askBar.hidden = true;
      leaving.cancel();
      if (askLeaving === leaving) askLeaving = null;
    },
    () => {},
  );
};
async function askForDebrief() {
  // One ask at a time: the buttons rest while it goes, and come back if no debrief follows.
  const buttons = [askDebrief, askBar];
  const words = buttons.map((button) => button.textContent);
  for (const button of buttons) {
    button.disabled = true;
    button.textContent = "Asking…";
  }
  await sayBox.send("How did I do?");
  setTimeout(() => buttons.forEach((button, i) => ((button.disabled = false), (button.textContent = words[i]))), 4000);
}
askDebrief.addEventListener("click", askForDebrief);
askBar.addEventListener("click", askForDebrief);

/** Her lifecycle: the line while she is reached, a retried start, and the end of the rehearsal. */
function onLifecycle(event) {
  // Her session's signs of life, and a retry, decide when her tracks are timed.
  state.clock?.saw(event);
  if (event?.type === "queue-changed" && toggle.dataset.state === "connecting") say(queueLine(event));
  else if (event?.type === "state-changed" && event.state === "queued" && toggle.dataset.state === "connecting") {
    say(queueLine({}));
  } else if (event?.type === "start-retrying") {
    report("session.retrying", { reason: event.reason ?? null });
    say(`${NAME} did not answer. Trying once more…`);
    // A new attempt is a new wait for her voice and picture, and for her own readiness.
    state.avatarReady = false;
  } else if (event?.type === "session-created") {
    // A retried start is a new session: the id on the page follows it, and a
    // known id is never replaced by none (the event can come after connect()).
    const id = state.persona?.id;
    if (id) document.body.dataset.conversationId = id;
    // Her first packet, for the server's log: with `avatar.ready`, it times how long the SDK takes to say she is ready.
    report("session.created", { id: id ?? null });
    if (toggle.dataset.state === "live") say(liveLine());
  } else if (event?.type === "session-ended") {
    report("session.ended", { reason: event.reason ?? null, code: event.code ?? null, detail: event.detail ?? null });
    // No green screen here: start() hears the same refusal as it throws and begins again with her on her own backdrop.
    if (toggle.dataset.state === "connecting" && refusedKeyedStart(event, state.keyed)) return;
    if (toggle.dataset.state !== "idle") stop(endLine(event), { problem: PROBLEM_ENDS.has(event.reason) });
  } else if (event?.type === "state-changed" && ["disconnected", "failed"].includes(event.state) && toggle.dataset.state === "live") {
    stop();
  } else if (event?.type === "mic-silent-changed" && toggle.dataset.state === "live") {
    // The microphone is on, but no sound from it reaches her: a muted or wrong input, said while it lasts.
    report("mic.silent", { silent: event.silent === true });
    if (event.silent === true) say(micSilentLine(), { problem: true });
    else if (status.textContent === micSilentLine()) say(liveLine());
  } else if (event?.type === "speaking-changed" && event.participant === "avatar") {
    // Her own voice moves the wave once the session says when she speaks; until then her words arriving do.
    state.voiceSignal = true;
    speaking(event.isSpeaking === true, { held: true });
  } else if (event?.type === "time-remaining" && Number.isFinite(event.secondsRemaining)) {
    // A capped session: the clock counts down near the end, and a minute before it, she can still debrief.
    state.endsAt = Date.now() + event.secondsRemaining * 1000;
  }
}

/** Ends that went wrong, which the line under her shows as a problem. */
const PROBLEM_ENDS = new Set(["refused", "connection-lost", "error", "policy-violation"]);

const micSilentLine = () =>
  `${NAME} can't hear you: no sound is coming from your microphone. Check it isn't muted or set to another one.${askDebrief.hidden ? "" : " Or type to her below."}`;

/**
 * Her tracks as they come, even while the call is queued; the missing-media
 * clock starts where `media-clock.js` says. Playback is checked from
 * avatar-ready on, which both backends raise (the SDK when her session opens,
 * Nuance Live when its session goes live): until then the SDK keeps her audio
 * muted on purpose, and a check would report a mute that is not a fault.
 */
function onMedia(event) {
  if (!TRACK_EVENTS.includes(event?.type)) return;
  if (event.type === "avatar-ready") {
    state.avatarReady = true;
    // Where her readiness came from, for the server's log: the SDK, or the adapter's fallback.
    report("avatar.ready", { fallback: event.fallback === true });
  }
  media.attach();
  if (state.avatarReady && toggle.dataset.state === "live") checkPlayback();
}

/** What this start says about her media: a warning a later check proves wrong is withdrawn (`media-warning.js`). */
const mediaWarning = () => createMediaWarning({ show: (text) => say(text, { problem: true }), withdraw: () => say(liveLine()) });
/** Check her playback, and tell the warning whether both of her tracks are on (`attach()` says so). */
const checkPlayback = () => state.warning?.checked({ ...media.verify(), bothOn: media.attach() });

/** Connected: time her tracks as `media-clock.js` says, open the controls, and say so. */
function goLive(persona) {
  say("Almost there…");
  if (!DEMO) {
    media.attach();
    state.clock?.connected();
  }
  report("session", { id: persona.id, backend: persona.backend });
  if (persona.id) document.body.dataset.conversationId = persona.id;
  setState("live");
  if (!DEMO && state.avatarReady) checkPlayback();
  toggle.disabled = false;
  say(connectedLine());
  el("stage").classList.toggle("has-video", !DEMO);
  askDebrief.hidden = DEMO || !openTyping();
  syncAsk();
  clock(true);
}

/** `?demo=1`: a scripted conversation, timed by `step`, `wait` and `endq`. */
function demoConversation() {
  return createDemoConversation({
    stepMs: Number(query.get("step")) || 700,
    connectMs: Number(query.get("wait")) || 0,
    endWhileQueuedMs: Number(query.get("endq")) || 0,
  });
}

/** How long the server may take to make her session before the page says it cannot reach her. */
const MINT_TIMEOUT_MS = 25_000;

/**
 * `promise`, or a TimeoutError after `ms`. A session that arrives after that is ended (`late`), so a slow
 * answer never leaves one open behind the page.
 */
function inTime(promise, ms, late) {
  let timer = 0;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      promise.then(late, () => {});
      reject(Object.assign(new Error("her session was not made in time"), { name: "TimeoutError" }));
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** How long a start waits for the room's one seat, and how often it asks again. */
const SEAT_WAIT_MS = 3 * 60 * 1000;
const SEAT_RETRY_S = 20;

const isBusy = (error) => error?.name === "ActiveSessionError" || /409|active conversations|ActiveSession/i.test(String(error?.message ?? error));

/** Count down to the next try for the seat; false if the person cancelled meanwhile. */
function waitForSeat(mine) {
  return new Promise((resolve) => {
    let left = SEAT_RETRY_S;
    const tick = () => {
      if (mine !== state.attempt) return resolve(false);
      if (left === 0) return resolve(true);
      say(`Someone else is rehearsing with ${NAME}. Trying again in ${left} s…`);
      left -= 1;
      setTimeout(tick, 1000);
    };
    tick();
  });
}

async function start({ since = Date.now() } = {}) {
  // Where the picked card stands before the page changes: the scene grows out of it.
  const from = pickedRect(state);
  setState("connecting");
  const mine = (state.attempt += 1);
  const stale = () => mine !== state.attempt;
  Object.assign(state, { talk: null, moods: [], voices: [], voiceSignal: false, endsAt: null, warnedEnd: false, card: null, avatarReady: false, clock: null, warning: null });
  // This start's id, once one is known; never a known one replaced by none.
  document.body.dataset.conversationId = "";
  drawTranscript([], herName);
  el("captions").textContent = "";
  openScene(state, from);
  state.devPanel?.close();
  state.devPanel = null;
  let persona = null;
  try {
    say("Getting the room ready…");
    const body = { endUserId: visitor(), scenario: state.scenario, level: state.level };
    keyedAs(state.keyed ? "checking" : null);
    persona = await inTime(createPersonaSession({ body, greenScreen: state.keyed, demo: DEMO ? demoConversation() : null }), MINT_TIMEOUT_MS, (slow) => slow?.end());
    if (stale()) {
      await persona.end();
      return;
    }
    Object.assign(state, { persona, talk: persona.talk, clock: DEMO ? null : createMediaClock(media, persona.backend), warning: DEMO ? null : mediaWarning() });
    document.body.dataset.backend = persona.backend;
    state.stops = [persona.onToolCall(onToolCall), persona.onTalk(onTalk), persona.onChange(onLifecycle)];
    if (!DEMO) state.stops.push(persona.onChange(onMedia));
    state.devPanel = openDevPanelIfAsked(persona.devPanelTarget, { serverLog: true });

    // The demo plays a script and asks for no microphone.
    say(DEMO ? `${NAME} is on her way.` : `${NAME} is on her way. If your browser asks, allow the microphone.`);
    await persona.connect();
    // Cancelled while connect() was pending (left the line, or the server
    // ended it): the page has moved on, so this conversation goes too.
    if (stale()) {
      await persona.end();
      return;
    }
    goLive(persona);
  } catch (error) {
    // Cancelled on purpose: the page has already been put back, and a start
    // that failed after it moved on is put down too.
    if (stale()) {
      await persona?.end();
      return;
    }
    // The error's own words go to the server's log; the page says what to do.
    report("start.failed", { name: error?.name ?? null, message: String(error?.message ?? error).slice(0, 300) });
    console.warn("Rehearse could not start:", error);
    // This deployment does not offer the green screen: start again at once, with her on her own backdrop.
    if (state.keyed && greenScreenRefused(error)) {
      state.keyed = false;
      await teardown({ keepPanel: true });
      start({ since });
      return;
    }
    // The room's one seat is taken: wait in line for it a while, with Cancel, before giving up.
    if (isBusy(error) && Date.now() - since < SEAT_WAIT_MS) {
      await teardown({ keepPanel: true });
      if (await waitForSeat(mine)) start({ since });
      return;
    }
    say(whyNot(error), { problem: true });
    await teardown({ keepPanel: true });
    closeScene();
    setState("idle");
    toggle.disabled = false;
  }
}

/**
 * End the session and let go of its handlers. The developer panel stays open
 * after a failed start (`keepPanel`): a start that failed is the session most
 * worth reading in it.
 */
async function teardown({ keepPanel = false } = {}) {
  for (const off of state.stops) off?.();
  state.stops = [];
  sayBox.close();
  askDebrief.hidden = true;
  syncAsk();
  clock(false);
  speaking(false);
  if (!keepPanel) {
    state.devPanel?.close();
    state.devPanel = null;
  }
  const persona = state.persona;
  Object.assign(state, { persona: null, clock: null, warning: null });
  media.reset();
  backdrop.stop();
  keyedAs(null);
  el("stage").classList.remove("has-video", "playing");
  await persona?.end();
}

/** End the rehearsal. `why` is the server's reason, when it ended it; `problem` when that went wrong. */
async function stop(why = null, { problem = false } = {}) {
  if (toggle.dataset.state === "idle" || state.stopping) return;
  const leaving = toggle.dataset.state === "connecting";
  const wasLive = toggle.dataset.state === "live";
  // A start still in progress is cancelled: it sees its number is stale.
  if (leaving) state.attempt += 1;
  state.stopping = true;
  toggle.disabled = true;
  await teardown();
  closeScene();
  if (state.card) {
    el("debrief").hidden = false;
    drawPreview();
  }
  // Her last line belongs to the call; what was said stays in the transcript.
  el("captions").textContent = "";
  delete el("caption-card").dataset.who;
  setState("idle");
  toggle.disabled = false;
  state.stopping = false;
  if (leaving && !why) say("Cancelled. Start again whenever you're ready.");
  else say(`${why ?? "Rehearsal over."} ${nextStep(wasLive, why)}`.trim(), { problem });
}

/** After an end: save or go again after a rehearsal; try again after one that never started, unless its line says so. */
function nextStep(wasLive, why) {
  if (state.card) return "Save your card, or pick another.";
  if (wasLive) return "Pick a conversation to go again.";
  return /try again/i.test(why ?? "") ? "" : "Press Start rehearsal to try again.";
}

// One press starts and one press ends: the library's live driver ends a call with a single click.
toggle.addEventListener("click", () => (toggle.dataset.state === "idle" ? start() : stop()));

/* ───────────────────────────── the share card ─────────────────────────── */

/** Draw the card on the page's canvas: what Save saves, with what the box adds. */
async function drawCard(canvas) {
  const personal = el("share-quote").checked;
  const ownWords = personal ? state.card.wentWell.find((one) => one.heard)?.quote ?? null : null;
  await document.fonts?.ready;
  const { scenario, level, moods } = state.card;
  await drawShareCard(canvas, { scenario, level, card: state.card, moods, quote: ownWords, personal });
}

/** The card as it would be saved, small, beside Save; drawn when the call ends and when the box changes. */
async function drawPreview() {
  if (!state.card) return;
  const canvas = el("share-canvas");
  await drawCard(canvas);
  const preview = el("share-preview");
  const ctx = preview.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.clearRect(0, 0, preview.width, preview.height);
  ctx.drawImage(canvas, 0, 0, preview.width, preview.height);
}
el("share-quote").addEventListener("change", drawPreview);

el("share-btn").addEventListener("click", async () => {
  if (!state.card) return;
  const canvas = el("share-canvas");
  await drawCard(canvas);
  const { scenario, level } = state.card;
  globalThis.__lastShare = { scenario, level };
  // Saved first: a phone's share sheet must open while the press still counts.
  const saved = await saveCard(canvas, scenario);
  if (saved) confirmSaved(el("share-btn"));
  // For the checks: how big the saved card is, read after the person has seen it saved.
  globalThis.__shareCard = canvas.toDataURL("image/png").length;
});

/** The button says it worked for a moment, then goes back to its own words. */
function confirmSaved(button) {
  clearTimeout(button.restore);
  button.dataset.done = "";
  button.textContent = "Saved ✓";
  button.restore = setTimeout(() => {
    delete button.dataset.done;
    button.textContent = "Save the result card";
  }, 1800);
}
