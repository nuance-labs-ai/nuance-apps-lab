/**
 * The page's wiring: it makes the parts and introduces them to each other.
 *
 * A session puts a call's signals on the bus. The attention model reads each
 * one and says which pose the stage should be in and whether the work is
 * held; the page turns the stage and tells the desk. The desk runs the
 * worker's calls on the instruments and plays them out. The lab watches.
 * The vanishing pen draws over the stage, and is nobody's hand on the work:
 * the desk reads what a mark of it lies on, and the session is told.
 * Nothing is decided here.
 */
import { initial, meters, read, reduce } from "./attention/director.js";
import { grade, replay } from "./attention/replay.js";
import { settingsFrom, turnsForTalk, withTalkTurn } from "./attention/thresholds.js";
import { createDesk } from "./desk/desk.js";
import { KITS } from "./instruments/index.js";
import { CAMERA, changed, cssNumber, cssValue } from "./lab/knobs.js";
import { createPen } from "./pen/pen.js";
import { createPanel } from "./persona/panel.js";
import { NAME } from "./prompt.js";
import { DEMOS } from "./session/demos.js";
import { createScriptedSession, createTimelineSession } from "./session/scripted.js";
import { createBus } from "./signals/signals.js";
import { createStage } from "./stage/stage.js";

/** How often the attention model is told that time has passed. */
const TICK_MS = 100;
/** While a drag goes on, the model is told of the person's hands this often. */
const DRAG_MS = 400;
/**
 * How long a finger's press on the canvas waits to be counted as work by hand. A second finger that lands
 * within it makes a pinch of the two: a look at the canvas, and no work on it.
 */
const ALONE_MS = 250;
/** The keys that are held for another key or for a scroll, and do nothing by themselves. */
const MODIFIERS = new Set(["Shift", "Control", "Meta", "Alt", "AltGraph"]);
const KEEP = Object.freeze({ settings: "workroom.settings", camera: "workroom.camera", source: "workroom.source", remoteEdit: "workroom.remote.edit" });

const find = (id) => document.getElementById(id);

/** What a value is, as far as keeping it goes: a record, a list, text, a number. */
const shape = (value) => (value === null ? "null" : Array.isArray(value) ? "list" : typeof value);

/**
 * What the person kept from last time, or `fallback` when there is nothing, it cannot be read, or it is not
 * what `fallback` is: a record where a record is kept, text where text is.
 */
function kept(key, fallback) {
  try {
    const text = window.localStorage.getItem(key);
    if (text === null) return fallback;
    const value = JSON.parse(text);
    return shape(value) === shape(fallback) ? value : fallback;
  } catch {
    return fallback;
  }
}

function keep(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage is full or blocked: the page works without remembering.
  }
}

/** The camera values kept from before: only the lab's own camera properties, each inside its knob's range. */
function cameraKept() {
  const given = kept(KEEP.camera, {});
  /** @type {import("./lab/contract.js").Camera} */
  const camera = {};
  for (const knob of CAMERA) {
    const value = cssNumber(given[knob.name]);
    if (value !== null) camera[knob.name] = cssValue(knob, value);
  }
  return camera;
}

const room = find("room");
const stageEl = find("stage");
const stage = createStage(stageEl);
const bus = createBus();
const desk = createDesk({ kits: [...KITS], tabs: find("instruments"), surface: find("surface"), work: find("work") });

/** The thresholds in force: the ones the person moved and kept, and the defaults for the rest. */
let settings = settingsFrom(kept(KEEP.settings, {}));
const camera = cameraKept();
for (const [name, value] of Object.entries(camera)) room.style.setProperty(name, value);

/** @type {import("./session/contract.js").Session | null} */
let session = null;
/**
 * The call asked for last, while it waits to be made: a live call for its code to arrive, a timeline for the
 * call before it to hang up. One that finds another in its place when its wait is over was overtaken, and is
 * not made.
 * @type {{live: boolean} | null}
 */
let asked = null;
/** @type {import("./lab/contract.js").Lab | null} */
let lab = null;
let state = initial();
let startedAt = 0;
let ticking = 0;
/** Auto follows the attention model; flat and depth hold a pose by hand. */
let mode = "auto";
let wasHeld = false;
/** What the desk was last told holds the work, or null when it holds none. */
let heldBy = null;
/** How the session was last told the work is held, or null when it has been told the work goes on. */
let toldAs = null;
/**
 * The newest step of the work in hand: the instrument it ran on, and whether its task has ended since.
 * @type {{task: string, instrument: string, over: boolean} | null}
 */
let latest = null;
/** A labeled timeline is being played from the lab. */
let replaying = false;

const now = () => Math.max(0, Math.round(performance.now() - startedAt));
const calling = () => state.call;

const panel = createPanel({
  name: NAME,
  onStart: () => start(),
  onEnd: () => end(),
  onSay(text) {
    // Typed words are not in a live call's transcript, so the page says them to the attention model itself.
    // A scripted call plays them out as speech on its own.
    if (session?.kind === "live" && calling()) {
      bus.emit({ t: now(), type: "user.words", text });
      bus.emit({ t: now(), type: "user.turn", text });
    }
    session?.say(text);
  },
});

/**
 * When a hand on a device in the hand was last at work on the canvas, and how long after that a hold for
 * hands is said to be for one: the person at this screen may not have touched anything.
 */
let far = -Infinity;
const FAR_HAND_MS = 8000;

/** What an instrument is called in a sentence: "sheet". */
const called = (id) => (KITS.find((kit) => kit.id === id)?.title ?? id).toLowerCase();

/** Turns the stage as the model reads it, unless a pose is held by hand. */
function pose(reading) {
  if (mode !== "auto") return;
  stage.turn(reading.pose);
  stage.glance(reading.glance);
}

/** What the model's reading asks of the page. */
function act(reading) {
  pose(reading);
  if (stageEl.dataset.work !== reading.work) stageEl.dataset.work = reading.work;
  find("persona").toggleAttribute("data-hearing", state.call && state.user.speaking);
  // Under her name: what she is doing on the canvas. With no work in hand, the session's own line stands.
  // The instrument is named once a step has run on one: before that, nobody knows where she will work.
  if (reading.work === "idle") latest = null;
  if (reading.work === "held") panel.doing(reading.held === "weighing" ? "Listening" : reading.held === "hands" && performance.now() - far < FAR_HAND_MS ? "Paused for a hand on a device" : "Paused");
  else if (reading.work === "running") panel.doing(latest ? `Working on the ${called(latest.instrument)}` : "Working");
  else panel.doing("");

  // The desk and the session are told last: either may put a signal of its own on the bus as it is told.
  const held = reading.held !== null;
  // She is told of a hold that stands, not of the moment a stop word is being weighed; and again when the
  // hold changes hands, since work the talk took picks up by itself and work the person stopped does not.
  const as = held && reading.held !== "weighing" ? reading.held : null;
  const turned = held !== wasHeld;
  const news = as !== toldAs;
  wasHeld = held;
  toldAs = as;
  // The desk is told what holds the work, and again when that changes: under the person's hands it brings
  // nothing in front of them.
  if (held && reading.held !== heldBy) desk.hold(reading.held);
  heldBy = reading.held;
  // The reading that lets the work go names the tasks the person gave up, whether or not the work was held.
  if (!held && (turned || reading.drop.length > 0)) desk.release({ drop: reading.drop });
  // As a hold ends she is told what became of the work: whether anything goes on, and whether the work that
  // was held is over.
  if (news && as !== null) session?.hold(true, reading.why, as);
  else if (news) session?.hold(false, reading.why, null, { goes: reading.work !== "idle", gone: reading.drop.length > 0 });
  if (reading.nudge) session?.nudge?.(reading.why);
}

/**
 * Keeps up with where her work is: on the instrument its newest step ran on, until a task is handed off
 * after that step's task has ended.
 */
function follow(signal) {
  if (signal.type === "work.step") latest = { task: signal.id, instrument: signal.instrument, over: false };
  else if (signal.type === "work.end" && latest?.task === signal.id) latest.over = true;
  else if (signal.type === "work.start" && latest?.over) latest = null;
}

/**
 * A call that ends takes its open tasks with it: the desk refuses their calls that were waiting, and plays
 * out what is left of their performance. The session is not told that the work goes on: the call is over.
 */
function drop(tasks) {
  desk.release({ drop: tasks });
  for (const task of tasks) desk.finish(task);
  wasHeld = false;
  heldBy = null;
  toldAs = null;
}

bus.on((signal) => {
  if (signal.type === "call.start") {
    startedAt = performance.now();
    state = initial();
    // The service names each call's tasks from one again: what an earlier call stopped is not this call's.
    desk.forget();
    latest = null;
    lab?.clear();
    window.clearInterval(ticking);
    ticking = window.setInterval(() => bus.emit({ t: now(), type: "tick" }), TICK_MS);
  }
  // The desk is told of each hand-off, in order: her own stop (`canvas_stop`) reaches the work handed off before it.
  if (signal.type === "work.start") desk.handed(signal.id);
  // The tasks still open as the call ends, and those the person gave up that the desk has not yet been told
  // of, read before the model lets go of them.
  const open = signal.type === "call.end" ? [...state.tasks, ...state.pending] : [];
  state = reduce(state, signal, settings);
  const reading = read(state);
  follow(signal);
  lab?.frame({ t: signal.t, reading, meters: meters(state), signal });
  if (signal.type === "call.end") {
    window.clearInterval(ticking);
    drop(open);
  }
  act(reading);
  // A timeline has no worker behind it: the canvas at least turns to the instrument a step names.
  if (signal.type === "work.step" && replaying) desk.show(signal.instrument);
});

// The desk's side of the call: each tool call that ran is a step of the work.
desk.on("step", (step) => {
  if (!calling()) return;
  // Her worker's stop ends the tasks handed off before it was asked for, those that have not yet made a call
  // among them. A task handed off since is new work, and goes on.
  if (step.tool === "canvas_stop") {
    const at = state.tasks.indexOf(step.task);
    desk.stop(at < 0 ? state.tasks : state.tasks.slice(0, at + 1));
  }
  bus.emit({ t: now(), type: "work.step", id: step.task, instrument: step.instrument, tool: step.tool, ...(step.ahead === undefined ? {} : { ahead: step.ahead }) });
});

// In a paced call the calls of a step are made one at a time: as more of them arrive than have been made, the
// attention model hears how much drawing lies ahead.
desk.on("ahead", (ahead) => {
  if (calling()) bus.emit({ t: now(), type: "work.ahead", id: ahead.task, ahead: ahead.ahead });
});

// A call that arrives while the work is held waits. What it would do says how the persona took the person's
// words: the attention model hears of it.
desk.on("wait", (wait) => {
  if (calling()) bus.emit({ t: now(), type: "work.wait", id: wait.task, tool: wait.tool });
});

/**
 * The vanishing pen, once it is made (further down, after the bar's own controls). A mark it draws is not the
 * person's hand on anything: its layer is nowhere, and its keys are told to nobody.
 * @type {import("./pen/pen.js").Pen | null}
 */
let pen = null;

/**
 * Where on the page an element is: on the canvas, on her panel, or on the rest. The instruments' tabs are of
 * the rest: choosing one is looking at an instrument, not working on it by hand. The pen's layer is nowhere
 * (null): it lies over the canvas and her panel, and a press on it is on neither.
 */
const place = (el) => (pen?.owns(el) ? null : el.closest("#instruments") ? "chrome" : el.closest("#canvas") ? "canvas" : el.closest("#persona") ? "persona" : "chrome");
/**
 * Where a press or a key landed. One on the canvas that only moves the person's view of an instrument (a
 * diagram moved or zoomed) is of the rest too: it is looking, and holds nothing.
 * One on the pen's layer landed nowhere: null.
 */
const landed = (event) => {
  const where = place(event.target);
  return where === "canvas" && desk.looking(event) ? "chrome" : where;
};

// The person's own hands: a press or a key, and where it landed.
function hands(kind, where) {
  if (calling()) bus.emit({ t: now(), type: "hands", where, kind });
}

// A change the person makes by hand is their hand on the canvas, however the press that made it was read: a
// double-click on bare board is two looks at the board, and a note. One that leaves the instrument as it was
// (the same value entered again) is no work on it.
desk.on("hand", (made) => made.changed && hands("pointer", "canvas"));

/**
 * Where the press under way began, or null with no button down.
 * @type {"canvas" | "persona" | "chrome" | null}
 */
let pressed = null;
/**
 * A finger's press on the canvas that is not counted yet: the finger, and the timer that counts it once it
 * has stayed alone.
 * @type {{pointer: number, timer: number} | null}
 */
let alone = null;

/** The finger's press that waited is the person's hand on the canvas (`true`), or was the first finger of a look. */
function settle(counts) {
  if (!alone) return;
  window.clearTimeout(alone.timer);
  alone = null;
  if (counts) hands("pointer", "canvas");
}

document.addEventListener(
  "pointerdown",
  (event) => {
    const where = event.target instanceof Element ? landed(event) : null;
    // A press beside a finger that still waits: one that only looks at the canvas makes a pinch of the two.
    settle(!(where === "chrome" && place(event.target) === "canvas"));
    pressed = where;
    if (pressed === "canvas" && event.pointerType === "touch") alone = { pointer: event.pointerId, timer: window.setTimeout(() => settle(true), ALONE_MS) };
    else if (pressed !== null) hands("pointer", pressed);
  },
  true,
);
// A finger that lifts before it was counted made a tap: work, where it landed. One the browser took away made nothing.
for (const [type, counts] of [["pointerup", true], ["pointercancel", false]]) {
  document.addEventListener(type, (event) => alone && event.pointerId === alone.pointer && settle(counts), true);
}
document.addEventListener(
  "keydown",
  (event) => {
    // A modifier by itself is no work by hand: it is held for a zoom (a scroll with Control or Command) or to type "+".
    if (MODIFIERS.has(event.key)) return;
    // The pen's own keys (V, and Escape while it is up) are no work by hand either: the pen takes them here,
    // on the way down, before the hands are told and before anything under the keyboard hears them.
    if (pen?.key(event)) return;
    const where = event.target instanceof Element ? landed(event) : null;
    if (where) hands("key", where);
  },
  true,
);
// A drag is one long press, where it began. While a button is down the pointer's moves count as hands there
// too, a few a second, whatever the pointer passes over on its way.
let dragged = 0;
document.addEventListener(
  "pointermove",
  (event) => {
    // With no button down the press is over, whether or not its release was seen.
    if (!event.buttons) pressed = null;
    // A finger that still waits to be counted moves for nothing yet.
    if (pressed === null || alone || performance.now() - dragged < DRAG_MS) return;
    dragged = performance.now();
    hands("pointer", pressed);
  },
  true,
);

// --- The call ---------------------------------------------------------------------------------

const source = find("source");
for (const demo of DEMOS) source.append(new Option(`Demo: ${demo.title}`, demo.id));
const picked = kept(KEEP.source, "");
source.value = [...source.options].some((option) => option.value === picked) ? picked : source.options[0].value;
source.addEventListener("change", () => keep(KEEP.source, source.value));

// A scripted call's own person marks a place with the page's pen: the session asks, and has the reading back.
const parts = () => ({ bus, desk, show: (showing) => shown(showing), video: find("video"), audio: find("audio"), pen: { mark: (ref) => pen.mark(ref) } });

const mic = find("mic");

/** What a session says is showing goes to her panel; a call that is over frees the page for the next. */
function shown(showing) {
  panel.show(showing);
  if (showing.state === undefined) return;
  const on = showing.state === "connecting" || showing.state === "live";
  source.disabled = on;
  // Only a live call has a microphone to mute.
  mic.hidden = !(showing.state === "live" && session?.kind === "live");
  if (!on) {
    replaying = false;
    lab?.playing(null);
    mic.setAttribute("aria-pressed", "false");
    mic.textContent = "Mic on";
  }
}

mic.addEventListener("click", async () => {
  if (session?.kind !== "live" || typeof session.mute !== "function") return;
  const muted = await session.mute(mic.getAttribute("aria-pressed") !== "true");
  mic.setAttribute("aria-pressed", String(muted));
  mic.textContent = muted ? "Mic off" : "Mic on";
});

async function start() {
  if (asked?.live || (session && (session.state() === "connecting" || session.state() === "live"))) return;
  const demo = DEMOS.find((each) => each.id === source.value);
  if (demo) {
    asked = null;
    session = createScriptedSession({ ...parts(), demo });
  } else {
    const mine = (asked = { live: true });
    // Shown before there is a session to say so: the button reads Cancel from the first press.
    shown({ state: "connecting" });
    let made;
    try {
      // The live session brings the SDK with it, so it is loaded only when a real call is asked for.
      const { createLiveSession } = await import("./session/live.js");
      // Called off, or overtaken by a timeline, while its code was on the way.
      if (asked !== mine) return;
      made = createLiveSession(parts());
    } catch (error) {
      if (asked !== mine) return;
      asked = null;
      console.warn("[workroom] the live session could not be made:", error);
      shown({ state: "problem" });
      return;
    }
    asked = null;
    session = made;
  }
  await session.start();
}

/** Ends the call. A live call still waiting for its code has no session to end: it is called off where it is. */
function end() {
  if (!asked?.live) {
    session?.end();
    return;
  }
  asked = null;
  // The page goes back to how it rested, as it does when a session's own start is cancelled.
  shown({ state: "idle" });
}

// --- The bar: the stage's own controls ------------------------------------------------------------

/** Puts thresholds in force and keeps them: the lab's and the bar's one way in. */
function put(next) {
  settings = settingsFrom(next);
  // Only what differs from the defaults is kept, so a default that changes later still reaches this browser.
  keep(KEEP.settings, Object.fromEntries(changed(settings).map((name) => [name, settings[name]])));
  turnToggle.setAttribute("aria-pressed", String(turnsForTalk(settings)));
}

// Whether her panel turns toward the person for talk while she works: the three thresholds that make that
// turn, on or off as a whole. The lab shows the same three, and either moves the other.
const turnToggle = find("turn-toggle");
turnToggle.setAttribute("aria-pressed", String(turnsForTalk(settings)));
turnToggle.addEventListener("click", () => {
  put(withTalkTurn(settings, !turnsForTalk(settings)));
  lab?.thresholds(settings);
});

// Another page of the app has kept thresholds, or cleared all that was kept (the event names no key then):
// this one puts what is now kept in force and shows it, and keeps nothing itself, so that the two do not
// write over each other.
window.addEventListener("storage", (event) => {
  if (event.key !== null && event.key !== KEEP.settings) return;
  settings = settingsFrom(kept(KEEP.settings, {}));
  turnToggle.setAttribute("aria-pressed", String(turnsForTalk(settings)));
  lab?.thresholds(settings);
});

const poseControl = find("pose");
const poses = [...poseControl.querySelectorAll("button")];

/** Makes one of the control's choices. The choice made is the control's one tab stop. */
function choose(button) {
  for (const each of poses) {
    each.setAttribute("aria-checked", String(each === button));
    each.tabIndex = each === button ? 0 : -1;
  }
  mode = button.dataset.pose;
  if (mode === "auto") pose(read(state));
  else {
    stage.turn(mode);
    stage.glance(0);
  }
}

poseControl.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-pose]");
  if (button) choose(button);
});

// As in any group of radio buttons, the arrows, Home and End go to a choice and make it.
poseControl.addEventListener("keydown", (event) => {
  const at = poses.indexOf(event.target.closest("button[data-pose]"));
  // With a modifier held, the key is the browser's own.
  if (at < 0 || event.altKey || event.ctrlKey || event.metaKey) return;
  const steps = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: poses.length - 1 };
  if (!Object.keys(steps).includes(event.key)) return;
  event.preventDefault();
  const to = poses[(steps[event.key] + poses.length) % poses.length];
  choose(to);
  to.focus();
});

// --- The vanishing pen ------------------------------------------------------------------------------

/** Whether motion should be skipped: the person asked for less of it, or the page is hidden and no frame comes. */
const still = () => document.visibilityState === "hidden" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/**
 * Whether a letter typed at an element is the element's own: a field, anything that can be edited in place,
 * and the sheet's grid, where any letter begins typing in the cell.
 */
const typing = (el) => el instanceof Element && (Boolean(el.closest("input, textarea, select, .sheet-scroll")) || el.isContentEditable === true);

// Nothing of the pen is kept between visits: a page that arrived with the pen up would take no press on the
// stage, and nobody would know why.
pen = createPen({
  room,
  layer: find("pen-ink"),
  button: find("pen-toggle"),
  persona: find("persona"),
  name: NAME,
  typing,
  still,
  plane: () => desk.plane?.() ?? null,
  read: (strokes) => desk.read?.(strokes),
  locate: (ref) => desk.locate?.(ref) ?? null,
});

// What a mark was read as goes to the session, at each lift and once more when the mark has settled. The
// session shows it where the page shows what it heard, and tells her; one whose call is over does neither.
pen.on("mark", (reading, how) => session?.mark?.(reading, how));

// --- The lab --------------------------------------------------------------------------------------

const labToggle = find("lab-toggle");
/**
 * The lab on its way, from the first time it is asked for: however often that is, one lab is made.
 * @type {Promise<import("./lab/contract.js").Lab> | null}
 */
let labComing = null;

/** The lab and the labeled timelines are loaded the first time the lab is opened. */
function openLab() {
  labComing ??= makeLab().catch((error) => {
    // Nothing was made: the next press asks again.
    labComing = null;
    throw error;
  });
  return labComing;
}

async function makeLab() {
  const [{ createLab }, common, adversarial, everyday, messy, workday, turns, people, moments, sessions, rooms, pauses, newcomers] = await Promise.all([
    import("./lab/lab.js"),
    import("./attention/scenarios/common.json"),
    import("./attention/scenarios/adversarial.json"),
    import("./attention/scenarios/holdout-everyday.json"),
    import("./attention/scenarios/holdout-messy.json"),
    import("./attention/scenarios/holdout2-workday.json"),
    import("./attention/scenarios/holdout2-turns.json"),
    import("./attention/scenarios/holdout3-people.json"),
    import("./attention/scenarios/holdout3-moments.json"),
    import("./attention/scenarios/holdout4-sessions.json"),
    import("./attention/scenarios/holdout4-rooms.json"),
    import("./attention/scenarios/holdout5-pauses.json"),
    import("./attention/scenarios/holdout5-newcomers.json"),
  ]);
  const sets = {
    common: common.default.scenarios,
    adversarial: adversarial.default.scenarios,
    everyday: everyday.default.scenarios,
    messy: messy.default.scenarios,
    workday: workday.default.scenarios,
    turns: turns.default.scenarios,
    people: people.default.scenarios,
    moments: moments.default.scenarios,
    sessions: sessions.default.scenarios,
    rooms: rooms.default.scenarios,
    pauses: pauses.default.scenarios,
    newcomers: newcomers.default.scenarios,
  };
  const byId = new Map(Object.values(sets).flat().map((scenario) => [scenario.id, scenario]));
  lab = createLab({
    root: find("lab"),
    room,
    settings,
    camera,
    onSettings: (next) => put(next),
    onCamera: (next) => keep(KEEP.camera, next),
    timelines: Object.entries(sets).flatMap(([set, scenarios]) => scenarios.map(({ id, title, why, end }) => ({ id, set, title, why, end }))),
    grade(id, under) {
      const scenario = byId.get(id);
      const result = grade(replay(scenario.signals, under, { end: scenario.end }), scenario);
      return { ok: result.ok, flips: result.flips, maxFlips: result.maxFlips, missMs: result.missMs };
    },
    async onPlay(id) {
      const scenario = byId.get(id);
      // The newest ask stands: a timeline still waiting for the call before it to hang up is not played.
      const mine = (asked = { live: false });
      await session?.end();
      if (asked !== mine) return;
      asked = null;
      session = createTimelineSession({ ...parts(), signals: scenario.signals, end: scenario.end });
      replaying = true;
      lab.playing(id);
      await session.start();
    },
    onStop: () => end(),
  });
  return lab;
}

const labRoot = find("lab");

labToggle.addEventListener("click", async () => {
  labToggle.setAttribute("aria-expanded", String(labToggle.getAttribute("aria-expanded") !== "true"));
  try {
    const made = await openLab();
    // What the button says once the lab is here: it may have been pressed again while the lab was on its way.
    const open = labToggle.getAttribute("aria-expanded") === "true";
    made.open(open);
    // The lab is the last thing in the page's order: the keyboard goes straight to its tabs.
    if (open) labRoot.querySelector('[role="tab"][aria-selected="true"]')?.focus();
  } catch (error) {
    console.warn("[workroom] the lab did not load:", error);
    labToggle.setAttribute("aria-expanded", "false");
  }
});

// Escape in the lab, or on its button, shuts it, and the keyboard is back on the button.
for (const el of [labRoot, labToggle]) {
  el.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || labToggle.getAttribute("aria-expanded") !== "true") return;
    labToggle.setAttribute("aria-expanded", "false");
    lab?.open(false);
    labToggle.focus();
  });
}

// --- The remote canvas: a copy of the canvas for a device in the hand -------------------------------------

const remoteToggle = find("remote-toggle");
const remoteRoot = find("remote");
/**
 * The panel on its way, from the first press: it brings the room's host and the code to scan with it.
 * @type {Promise<{open: (on: boolean) => void}> | null}
 */
let remoteComing = null;

remoteToggle.addEventListener("click", async () => {
  remoteToggle.setAttribute("aria-expanded", String(remoteToggle.getAttribute("aria-expanded") !== "true"));
  remoteComing ??= import("./remote/panel.js").then(({ createRemotePanel }) =>
    createRemotePanel({
      root: remoteRoot,
      toggle: remoteToggle,
      desk,
      ids: KITS.map((kit) => kit.id),
      page: () => ({ work: stageEl.dataset.work || "idle", says: find("work-words").textContent || "", calling: Boolean(calling()) }),
      // A change made on a device in the hand is made as one by the person's hand here is, and counted as
      // one when it is made. It is made aside: what is in front on this screen stays in front. One that
      // would leave its instrument as the room cannot share it (`fits`) is taken back as it is made.
      hand: (id, op, fits) => {
        far = performance.now();
        return desk.hand(id, op, { aside: true, fits });
      },
      // A hand at work on a device (keys, a press held) is a hand on the canvas before it has changed anything.
      work: (kind) => {
        far = performance.now();
        hands(kind, "canvas");
      },
      // Whether devices may change the canvas, kept from last time: they may unless the person said otherwise.
      edit: { get: () => kept(KEEP.remoteEdit, true), set: (on) => keep(KEEP.remoteEdit, on) },
    }),
  );
  try {
    // What the button says once the panel is here: it may have been pressed again on the way.
    (await remoteComing).open(remoteToggle.getAttribute("aria-expanded") === "true");
  } catch (error) {
    console.warn("[workroom] the remote canvas did not load:", error);
    remoteComing = null;
    remoteToggle.setAttribute("aria-expanded", "false");
  }
});

// Escape in the panel, or on its button, shuts it. The canvas stays shared until it is stopped there.
for (const el of [remoteRoot, remoteToggle]) {
  el.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || remoteToggle.getAttribute("aria-expanded") !== "true") return;
    remoteToggle.setAttribute("aria-expanded", "false");
    remoteComing?.then((panel) => panel.open(false)).catch(() => {});
    remoteToggle.focus();
  });
}

act(read(state));
window.dispatchEvent(new Event("workroom-ready"));
