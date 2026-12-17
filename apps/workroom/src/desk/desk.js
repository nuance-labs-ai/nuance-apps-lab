/**
 * The desk: the persona's console. It holds the instruments, runs the
 * worker's tool calls on them, and plays each change out on the canvas.
 *
 * Every instrument has a pair of models. `truth` changes the moment a call is made.
 * `shown` is what the view draws: it catches up beat by beat on the
 * performer's queue. When nothing is waiting, the two are equal. A call is
 * made as it arrives, and answered at once; in a paced call it is made when
 * the call before it has been drawn, and answered when it has been drawn
 * itself, so the truth is never more than one call ahead of what is shown.
 */
import { createCursor } from "./cursor.js";
import { BUDGET, createPerformer, lasting } from "./performer.js";
import { plane } from "./plane.js";
import { readMark } from "./read.js";
import { HIDDEN, mask, safe } from "./safe.js";
import { canvas } from "./tools.js";

/** @typedef {import("./contract.js").Desk} Desk */
/** @typedef {import("./contract.js").DeskParts} DeskParts */
/** @typedef {import("./contract.js").Call} Call */
/** @typedef {import("./contract.js").Answer} Answer */
/** @typedef {import("./contract.js").Activity} Activity */
/** @typedef {import("./contract.js").Plane} Plane */
/** @typedef {import("./contract.js").Reading} Reading */
/** @typedef {import("../instruments/contract.js").InstrumentId} InstrumentId */
/** @typedef {import("../instruments/contract.js").InstrumentKit} InstrumentKit */
/** @typedef {import("../instruments/contract.js").InstrumentView} InstrumentView */
/** @typedef {import("../instruments/contract.js").Instrument} Instrument */
/** @typedef {import("../instruments/contract.js").ToolAnswer} ToolAnswer */
/** @typedef {import("../instruments/contract.js").Ref} Ref */

/**
 * What an instrument's tools may add when a tool's answer needs the view, as `code_run` does: its answer is
 * what the preview did.
 * @typedef {object} Waiting
 * @property {(name: string, args: Record<string, unknown>, view: InstrumentView, model: Instrument) => Promise<ToolAnswer | null>} [after]
 *   called once the call's beats have played, with the view and the truth model. What it answers goes back
 *   instead of the handler's answer; `null` keeps the handler's.
 * @property {readonly string[]} [waits] the tools whose answers wait for `after`. Left out, every tool of the set does.
 */

/** What a call of a stopped task is answered with. Its first line is what the persona says if the task then ends. */
const STOPPED = "Stopped: the person stopped this task.\nMake no more calls; say in one sentence what is there.";
/** A call its caller took back before it was made. Nobody reads it: the caller has forgotten the call. */
const WITHDRAWN = "Not made: the call was withdrawn.";
/** What a call in line is answered with when its task ends before its turn comes. */
const OVER = "Not made: this task ended before the call's turn came.\nIf the work is still wanted, make the call again.";
/** What a call of a task is answered with once the person has taken that task's work back by hand. */
const TAKEN = "Stopped: the user took this work back by hand.\nMake no more calls; say in one sentence what is there.";
/** The canvas's stop is never kept waiting by a hold: the held work is what it stops. */
const STOP = "canvas_stop";
/** The one tool that only looks: it changes nothing, so a hold has nothing to keep it from. */
const READ = "canvas_read";
/** The tool that brings an instrument, or a place on it, into view for the person. It changes nothing either. */
const SHOW = "canvas_show";
/** The canvas's undo and redo: the one canvas tool that changes an instrument. */
const UNDO = "canvas_undo";
/** The longest `after` may take before the handler's own answer goes back. */
const PATIENCE = 5000;
/** A ring stays round a place this long, or until her next act. */
const RING = 6000;
/** More beats than this waiting, and the canvas bar says how many. */
const FEW = 3;
const BRIEF = 1500;
/** The most places a worker is told the person changed, by name. */
const NAMED = 8;
/** Calls of one task that arrive no further apart than this were written together, as one step, when the caller does not say. */
const STEP = 50;
/** A change by hand is kept at least this long, whatever is under way: a task the page took to be over may go on. */
const KEPT = 60000;
/** Calls of one step that are made one at a time share this much time on screen. The first takes its own. */
const IN_TURN = 6000;
/**
 * After a change by hand her next call from the line waits this long. What the person did stays the newest
 * thing on the canvas for that beat, so their own undo reaches it.
 */
const HAND_BEAT = 2500;
/** How long the canvas bar says that a call of hers was kept from what the person changed. */
const KEPT_SAID = 4000;
/** How a place of the person's stood before, when a task that knew their change has written it since: it is held however it stands. */
const BUILT = Symbol("built on");
/** The most a mark's reading shows the person of what was read, in characters. */
const SHORT = 28;
/** What stands for a hidden number in those few words, where the mask's own stand-in would not fit. */
const NUMBER = "[number]";
/**
 * How long after her last beat on a line she drew its view may still have a frame of it to draw. A view draws
 * a line on frames of its own, by the time that has passed, and a beat ends on a timer: four frames of a
 * screen that draws sixty a second, which is two of one that draws thirty.
 */
const LAST_FRAME = 4 * BUDGET.frame;

/** @returns {Answer} */
const refusal = (output) => ({ output: safe(output), isError: true });

/**
 * Whether a view answered a place as a box with a size. The end of a line that is being drawn is answered as
 * a box of none: it is the one place her cursor is put at with no glide.
 */
const spans = (box) => Boolean(box) && (box.w > 0 || box.h > 0);

const line = (text, most = 200) => {
  const first = String(text ?? "").split("\n")[0].trim();
  return first.length > most ? `${first.slice(0, most - 1)}…` : first;
};

/**
 * An instrument's places: each thing a person or a call sets, by name, with its value. The instrument tells
 * them; for one that tells none, every value in its state is a place, named by its path.
 *
 * @param {Instrument & {places?: () => Record<string, unknown>}} model
 * @returns {Record<string, unknown>}
 */
function placesOf(model) {
  if (typeof model.places === "function") return model.places();
  /** @type {Record<string, unknown>} */
  const found = {};
  const walk = (value, path) => {
    if (value === null || typeof value !== "object") found[path] = value;
    else for (const key of Object.keys(value)) walk(value[key], `${path}/${key}`);
  };
  walk(model.state(), "");
  return found;
}

/**
 * A call's arguments as an object, or null when they cannot be read.
 *
 * @param {unknown} given JSON text, or already an object
 * @param {boolean} needed whether the tool has arguments it cannot do without
 * @returns {Record<string, unknown> | null}
 */
function read(given, needed) {
  let value = given;
  if (typeof value === "string") {
    if (!value.trim()) return needed ? null : {};
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (value === null || value === undefined) return needed ? null : {};
  return typeof value === "object" && !Array.isArray(value) ? /** @type {Record<string, unknown>} */ (value) : null;
}

/**
 * @param {DeskParts} parts
 * @returns {Desk & {ready: () => Promise<void>}} `ready` is kept when every instrument's view is mounted
 */
export function createDesk(parts) {
  const { tabs, surface, work } = parts;
  const clock = parts.clock ?? { now: () => performance.now(), wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) };
  const still =
    parts.still ?? (() => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches);
  const doc = surface.ownerDocument;

  const listeners = { step: new Set(), wait: new Set(), ahead: new Set(), activity: new Set(), hand: new Set(), drawn: new Set(), front: new Set(), shown: new Set() };
  /** Whoever listens may fail: that is said in the console, and is no failure of the call it was told of. */
  const emit = (type, payload) => {
    for (const listener of [...listeners[type]]) {
      try {
        listener(payload);
      } catch (error) {
        console.error(`[desk] a listener for "${type}" failed`, error);
      }
    }
  };
  /**
   * Tells the page of a call that has come to stand in line. A listener that throws costs the call nothing:
   * it stands in line all the same, and is answered when it has been made.
   */
  const tell = (type, payload) => {
    try {
      emit(type, payload);
    } catch (error) {
      console.error(`[desk] a listener for "${type}" threw`, error);
    }
  };

  let dead = false;
  let holding = false;
  /** What holds the work, as the page said it. Under the person's hands nothing is brought in front of them. */
  let heldBy = null;
  let interactive = true;
  let hands = 0;
  /** What she is doing now, for the canvas bar. @type {{instrument: InstrumentId, label: string} | null} */
  let doing = null;
  /** The instrument she is on, from her first beat there until she lets go. @type {InstrumentId | null} */
  let on = null;
  /**
   * The place her hand is at, until she lets go: kept so that her cursor can be put there again when the
   * person moves their own view of the instrument. `corner` is how her cursor points at a place she rings.
   * `trace` says the place is the end of a line she is drawing, which its view moves on its own frames: her
   * cursor is put there with no glide. `due` is set while she is on her way to where a line begins: the
   * moment she is to be there, which is when its first part is drawn. `rests` is set while she has somewhere
   * to go and has not set out: she is on the end of the line she has just drawn, until it has had its last
   * frame.
   * @type {{entry: typeof entries[number], ref: Ref, corner: boolean, trace: boolean, due?: number, rests?: boolean} | null}
   */
  let pointing = null;
  /**
   * The line her hand has just left. Its view draws it on frames of its own and a beat ends on a timer, so
   * the last of a line is often drawn a frame after the beat that drew it is over: her cursor stays on the
   * line's end, as its view answers it, until that view is told what she does next or she is sent to another
   * place. `owed` says she let go of the line, and its view has yet to be told so.
   * @type {{entry: typeof entries[number], ref: Ref, owed: boolean} | null}
   */
  let trail = null;
  /** True while that place is on the instrument in front and out of the person's sight there. */
  let unseen = false;
  /**
   * The place her hand was at when she last let go, and whether it was out of the person's sight then: where
   * her cursor still is as she sets out again.
   * @type {{entry: typeof entries[number], ref: Ref, unseen: boolean} | null}
   */
  let rested = null;
  /**
   * The place her ring is round while it is up: kept so that the ring can go with it when the person moves
   * their view of the instrument, and be drawn only while the place is in their sight.
   * @type {{entry: typeof entries[number], ref: Ref} | null}
   */
  let ringed = null;
  /** The instrument she changed last. @type {InstrumentId | null} */
  let touched = null;
  /** The instrument her work is on: where she last changed something, until she lets go. @type {InstrumentId | null} */
  let home = null;
  /** The task of the look or the show that last took her hand from that work, if one has since. @type {string | null} */
  let strayedFor = null;
  /** Counts the moments at which the front was settled, by her work or by the person, so that their order can be told. */
  let fronts = 0;
  /** When the person last chose a tab themselves; 0 when they have not. */
  let chose = 0;
  /**
   * For each task, when its work last had its instrument in front of its own accord. Once the person has
   * chosen a tab since, nothing more is counted: the front is theirs for the rest of that task.
   * @type {Map<string, number>}
   */
  const arrived = new Map();
  /** For each task, the instrument its work was last on. @type {Map<string, InstrumentId>} */
  const worked = new Map();
  let ringing = 0;
  /** The task whose show put up the ring that is up now. @type {string | null} */
  let ringBy = null;
  /** Calls that arrived while the work was held, in arrival order, each with when its step began to arrive. @type {{call: Call, resolve: (answer: Answer) => void, since: number}[]} */
  const waiting = [];
  /**
   * The calls of a paced call's work that have arrived and are not made yet, in arrival order. Each is made
   * when what was made before it has been drawn, so the canvas never holds more than the person has seen
   * made, and a stop leaves the rest unmade. `epoch` is the call they arrived in, `beats` how many beats the
   * call is expected to bring once it is made, `line` those beats by kind and weight when the call is expected
   * to draw a line along its length, and `step` the step it arrived in. `on` is the instrument the call was
   * tried on for that, `args` what it was tried with, and `tried` that instrument's count of changes (`moved`)
   * as it was tried.
   * @type {{call: Call, resolve: (answer: Answer) => void, since: number, task: string, epoch: number, beats: number,
   *   line: {kind: string, weight: number}[] | null, step: {count: number},
   *   on: typeof entries[number] | null, args: Record<string, unknown> | null, tried: number}[]}
   */
  const lined = [];
  /** True while a call from the line is being made and drawn, or the line is being gone through. */
  let turning = false;
  /** The task whose call from the line is being made and drawn now, if one is. @type {string | null} */
  let making = null;
  /** Tasks with calls made and no end yet: one line for each change they made. @type {Map<string, string[]>} */
  const open = new Map();
  /** Tasks the person stopped: their later calls are refused. @type {Set<string>} */
  const stopped = new Set();
  /** Of those, the tasks whose work the person took back by hand. @type {Set<string>} */
  const taken = new Set();
  /**
   * The moment the person last took back work of hers on each instrument by hand. An undo of hers written
   * before that would now take back the step before it. @type {Map<InstrumentId, number>}
   */
  const unwound = new Map();
  /** When the person last changed the canvas by hand. */
  let handAt = -Infinity;
  /**
   * Each instrument's undo steps as the instrument keeps them, oldest first, as far as the desk has seen them
   * made: a run of one task's changes with the steps of that task that made it (an instrument keeps one
   * task's changes as one step to undo for as long as nothing else is made in between), null for a step of
   * the person's, and undefined for one the desk knows nothing of. `back` is what was taken back, the
   * newest last: a redo puts back as many of them as the instrument says it did.
   * @typedef {{task: string, steps: Set<object>} | null | undefined} Trod
   * @type {Map<InstrumentId, {past: Trod[], back: Trod[]}>}
   */
  const trails = new Map();
  const trailOf = (id) => trails.get(id) ?? trails.set(id, { past: [], back: [] }).get(id);
  /** The call's tasks in the order they were handed off, as far as the page has said. @type {string[]} */
  const order = [];
  /**
   * One count for everything whose order decides who knew what: each hand-off, each look in full, each change
   * by hand and the first call of each step takes the next number. Two of them at one reading of the clock
   * still have an order.
   */
  let moment = 0;
  const next = () => (moment += 1);
  /** The moment each task was handed off: it knows the canvas as it stood then. @type {Map<string, number>} */
  const knew = new Map();
  /**
   * The moments at which each task read an instrument in full since, by instrument: it knows that instrument
   * as it stood then. An outline shows no values, a look at one instrument shows nothing of another, and
   * being told that the person changed a place is not seeing what it holds: none of those counts. The step
   * a task had already written when it looked was written without knowing.
   * @type {Map<string, Map<string, number[]>>}
   */
  const learned = new Map();
  /**
   * Each task's newest step: the moment its first call arrived, when its latest did, and the caller's own
   * name for the step when it gave one, and how many of its calls have arrived.
   * @type {Map<string, {start: number, last: number, step: unknown, count: number}>}
   */
  const steps = new Map();
  /** How many calls have begun at this desk. The service gives each call's tasks the same names again. */
  let calls = 0;
  /** A task's name for an instrument's undo steps: its changes are apart from those of its namesake in an earlier call. */
  const stamp = (task) => `${calls}:${task}`;
  /** Was `task` handed off after `than` was? Only tasks the page has named can be told apart. */
  const newer = (task, than) => order.includes(than) && order.indexOf(task) > order.indexOf(than);
  /**
   * What the person changed by hand that a task under way may not know, oldest first. Changes with no hand-off
   * and no look in full between them are one: no task can know some of them and not the rest. Of each: the
   * instrument, the moments of its first and last change, when the last was made, the places their hand
   * changed with how each stood before, or `BUILT` (`places`), the instrument as it stood before (`before`), and how many
   * of her calls on it had been made by then (`from`, an index into `made`). `base` is the instrument as it
   * would stand without these changes and every change by hand since: `before` with her calls since made on
   * it, as far as `synced`. It is built when a call is first tried, and is null when it cannot be told.
   * @type {{instrument: string, first: number, last: number, time: number, places: Map<string, unknown>,
   *   before: string, from: number, base?: {model: Instrument | null, synced: number}}[]}
   */
  let byHand = [];
  /**
   * The moment of the newest change by hand, by instrument, that is kept no longer. A task that has not seen
   * the instrument since cannot be tried against it, and is not let write there before it has looked.
   * @type {Map<string, number>}
   */
  const gone = new Map();
  /**
   * Her calls made on each instrument since the oldest change by hand kept for it, in order. Null stands for
   * an undo of hers, which cannot be made again on an instrument as it would stand without the person's changes.
   * @type {Map<string, ({name: string, args: Record<string, unknown>} | null)[]>}
   */
  const made = new Map();
  /** The moment each task was last told, in a call's answer, what the person changed on an instrument. @type {Map<string, number>} */
  const noted = new Map();
  /** Tasks that have ended. @type {Set<string>} */
  const done = new Set();
  /** Until when the canvas bar says that a call of hers was kept from what the person changed. */
  let keptUntil = -Infinity;
  /** Instruments already reported as showing something other than their truth. @type {Set<string>} */
  const drifted = new Set();

  // --- The instruments: a pair of models, a tab and a place on the surface for each -----------------------------

  const entries = parts.kits.map((kit) => {
    const tab = doc.createElement("button");
    tab.type = "button";
    tab.className = "desk-tab";
    tab.id = `desk-tab-${kit.id}`;
    tab.textContent = kit.title;
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-controls", `desk-panel-${kit.id}`);
    const host = doc.createElement("div");
    host.className = "desk-instrument";
    host.id = `desk-panel-${kit.id}`;
    host.setAttribute("role", "tabpanel");
    host.setAttribute("aria-labelledby", tab.id);
    surface.append(host);
    return {
      kit,
      id: kit.id,
      truth: kit.create(),
      shown: kit.create(),
      tab,
      host,
      /** @type {InstrumentView | null} */
      view: null,
      /** @type {Promise<InstrumentView | null>} */
      ready: Promise.resolve(null),
      /** Counts each call made on the truth, each change by hand, and each call that leaves the line unmade: what the line was tried on stands no more. */
      moved: 0,
      /**
       * The instrument as it will stand when the calls in line have been made: a copy of the truth on which
       * each of them has been tried, and the count of changes it was made at.
       * @type {{model: Instrument, moved: number} | null}
       */
      trial: null,
    };
  });
  // Whoever keeps a copy of the canvas elsewhere is told each time what is drawn of an instrument changes.
  for (const entry of entries) entry.shown.on("change", () => emit("drawn", { instrument: entry.id }));
  /** Drawn over the instruments, so it is made after them. */
  const cursor = createCursor(surface);
  /** @type {Map<string, typeof entries[number]>} */
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  let front = entries.length ? entries[0].id : /** @type {InstrumentId} */ ("sheet");

  /** Every tool by name: the instruments' first, then the canvas's own. */
  const lookup = new Map();
  for (const definition of canvas.definitions) lookup.set(definition.name, { entry: null, definition });
  for (const entry of entries) {
    for (const definition of entry.kit.tools.definitions) lookup.set(definition.name, { entry, definition });
  }
  const tools = Object.freeze([...canvas.definitions, ...entries.flatMap((entry) => [...entry.kit.tools.definitions])]);

  const words = doc.createElement("span");
  let said = words;
  for (const child of [...(work.children ?? [])]) if (child.id === "work-words") said = child;
  if (said === words) work.append(words);
  said.classList.add("desk-work-words");

  /** A place on an instrument as a box on the surface, or null when its view cannot say. */
  function locate(entry, ref) {
    if (!entry.view || !ref) return null;
    let box = null;
    try {
      box = entry.view.locate(ref);
    } catch {
      return null;
    }
    if (!box) return null;
    return { x: box.x - (entry.host.scrollLeft || 0), y: box.y - (entry.host.scrollTop || 0), w: box.w, h: box.h };
  }

  /**
   * A place in its instrument's own words, for a mark made on it: from what is true, since that is what her
   * tools will act on, and from what is drawn where what is true no longer has the place (a call of hers
   * took it away, and its beats have not played). Null where neither model has words for it.
   *
   * @param {typeof entries[number]} entry
   * @param {Ref} ref
   * @param {Ref} [also] a second place of the same mark
   * @returns {{said: string, short?: string, takes?: string, aloud?: string} | null}
   */
  function told(entry, ref, also) {
    for (const model of [entry.truth, entry.shown]) {
      if (typeof model.tell !== "function") continue;
      try {
        const words = model.tell(ref, also ? { also } : {});
        if (words && typeof words.said === "string" && words.said) return words;
      } catch (error) {
        console.error(`[desk] the ${entry.id} could not say what stands at ${ref}`, error);
      }
    }
    return null;
  }

  /** The person's selection is made on what the canvas shows; the tools read it from the truth. */
  function mirror(entry) {
    const selected = entry.shown.selection();
    if (selected !== entry.truth.selection()) entry.truth.select(selected);
  }

  /** Nothing is waiting, so every instrument must show its truth. One that does not is set right, and said. */
  function settle() {
    for (const entry of entries) {
      mirror(entry);
      const truth = entry.truth.serialize();
      if (entry.shown.serialize() === truth) continue;
      entry.shown.restore(truth);
      if (drifted.has(entry.id)) continue;
      drifted.add(entry.id);
      console.warn(`[desk] the ${entry.id} showed something other than its truth after its beats played; it was drawn again from the truth`);
    }
  }

  function bar() {
    // What is still to be drawn, counted in beats: those that wait to be played, and those the calls in line
    // are expected to bring, one at the least for each.
    const more = performer.queued() + lined.reduce((sum, each) => sum + Math.max(1, each.beats), 0);
    const pending = more + waiting.length + (doing ? 1 : 0);
    if (holding && pending) {
      work.dataset.state = "held";
      said.textContent = pending > FEW ? `Paused · ${pending} waiting` : "Paused";
    } else if (clock.now() < keptUntil) {
      // A call of hers was not made, for what the person changed by hand: the person is told their change
      // stands, for as long as it takes to read, also while she draws on.
      work.dataset.state = "kept";
      said.textContent = "Left what you changed as it is";
    } else if (doing || lined.length) {
      work.dataset.state = "working";
      // With calls in line and nothing being drawn she is waiting a beat after the person's own change.
      const waits = lined.length > 0 && !performer.busy() && clock.now() < handAt + HAND_BEAT;
      const label = waits ? "After you" : doing ? doing.label : "Working";
      said.textContent = more > FEW ? `${label} · ${more} more` : label;
    } else {
      work.dataset.state = "idle";
      said.textContent = "";
    }
    for (const entry of entries) entry.tab.dataset.busy = String(Boolean(doing) && doing.instrument === entry.id);
  }

  /** Her cursor is drawn only over the instrument in front: gone when she has let go, away when she is on another. */
  function mark() {
    if (!doing) cursor.state("gone");
    else if (doing.instrument !== front || unseen) cursor.state("away");
    else cursor.state(holding ? "paused" : "working");
  }

  /** Whether a place is on its instrument now, in sight or out of it. A view that cannot say takes it for one that is not there yet. */
  function has(entry, ref) {
    if (!entry.view || !ref || typeof entry.view.has !== "function") return false;
    try {
      return Boolean(entry.view.has(ref));
    } catch {
      return false;
    }
  }

  /**
   * Her hand is at a place (or, with no place, nowhere the cursor can be put): where that is on the instrument
   * in front. Her cursor is not drawn for a place that is there and out of the person's sight. A place that is
   * not there yet (a slide, a file or an item before its first beat) hides nothing: her cursor stays as it
   * was, drawn where her hand was last, or not drawn if that was out of their sight.
   */
  function pointed(entry, ref, box, corner = false, trace = false) {
    const from = pointing ? { ...pointing, unseen } : rested;
    pointing = ref ? { entry, ref, corner, trace } : null;
    if (!ref || entry.id !== front || box) unseen = false;
    else if (has(entry, ref)) unseen = true;
    // Where her hand was last on this instrument: looked for again if it is still there, as it was if it is gone.
    else unseen = Boolean(from) && from.entry === entry && (has(entry, from.ref) ? !locate(entry, from.ref) : from.unseen);
  }

  /**
   * Puts her cursor where her hand is once more, and her ring round its place: the person moved their view of
   * the instrument, or brought it in front.
   */
  function repoint() {
    if (dead) return;
    if (ringed) cursor.ringTo(ringed.entry.id === front ? locate(ringed.entry, ringed.ref) : null);
    const box = pointing && pointing.entry.id === front ? locate(pointing.entry, pointing.ref) : null;
    // The line she has just left is drawn out under her cursor, while she has nowhere else to be or has not
    // set out yet.
    const resting = Boolean(pointing && pointing.rests);
    if (trail && (!box || resting) && trail.entry.id === front) {
      const end = locate(trail.entry, trail.ref);
      if (end && !spans(end)) cursor.go(end, 0);
    }
    if (!pointing || pointing.entry.id !== front) return;
    const was = unseen;
    // A place that is not there yet is no more out of their sight than her hand was.
    if (box || has(pointing.entry, pointing.ref)) unseen = !box;
    // The end of a line she is drawing is followed with no glide. A view that answers the line's own box has
    // stopped answering its end: she is left where she is, and never put into the box.
    if (box && !resting && !(pointing.trace && spans(box))) {
      // On her way to where a line begins she keeps the time she set out with, however the place moves under
      // her: she is there when the line's first part is drawn, and is not put there.
      const due = pointing.due !== undefined && !spans(box) ? Math.max(0, pointing.due - clock.now()) : Infinity;
      cursor.go(box, was || pointing.trace ? 0 : Math.min(BUDGET.glide[0], due), pointing.corner);
    }
    mark();
  }

  /**
   * The line her hand has left is hers no longer: its view is about to be told what she does next, or she
   * has been sent elsewhere. A view she let go of is told so first, if it has not been: the line is still
   * hers while it is told, so that a view which draws the last of the line as it hears it has her cursor on
   * the line's end.
   */
  function settleTrail() {
    const left = trail;
    if (!left) return;
    if (left.owed) {
      left.owed = false;
      try {
        if (left.entry.view) left.entry.view.perform(null, 0);
      } catch (error) {
        console.error(`[desk] the ${left.entry.id} view could not be told she let go`, error);
      }
    }
    if (trail === left) trail = null;
  }

  /**
   * Plays out at once what waits, all of it or what waits up to a task's last beat. A line she was drawing, or
   * was on her way to begin, is made whole by it: her cursor is put on its end as it is drawn then, where she
   * is still on it. On her way she had the time she set out with to reach where the line begins; with the line
   * whole there is no beginning to reach, and she is not left behind ink that is already drawn.
   */
  function flush(task) {
    const lining = pointing && (pointing.trace || pointing.due !== undefined) ? pointing : null;
    performer.flush(task);
    if (!lining) return;
    if (pointing === lining && lining.due !== undefined) {
      lining.trace = true;
      delete lining.due;
    }
    repoint();
  }

  function show(id) {
    const entry = byId.get(id);
    if (!entry) return;
    const was = front;
    front = entry.id;
    for (const other of entries) {
      const chosen = other === entry;
      other.tab.setAttribute("aria-selected", String(chosen));
      other.tab.tabIndex = chosen ? 0 : -1;
      other.host.dataset.front = String(chosen);
      other.host.inert = !chosen;
    }
    if (!doing || doing.instrument !== front) unring();
    unseen = false;
    repoint();
    mark();
    if (was !== front) emit("front", { instrument: front });
  }

  /** The person brings an instrument to the front themselves, by its tab. */
  function choose(id) {
    chose = fronts += 1;
    show(id);
    // Gone to the instrument a task's work is on, they are with her again: the front goes with that task.
    for (const [task, where] of worked) if (where === id) arrived.set(task, (fronts += 1));
  }

  /**
   * Rings a place for the person, for a while or until the next act of the task that showed it. The ring is
   * drawn while the place is in their sight on the instrument in front.
   */
  function ringAt(entry, ref, note, by = null) {
    ringed = { entry, ref };
    cursor.ring(entry.id === front ? locate(entry, ref) : null, note);
    ringBy = by;
    const mine = (ringing += 1);
    clock.wait(RING).then(() => {
      if (mine === ringing) unring();
    });
  }

  function unring() {
    ringed = null;
    cursor.unring();
  }

  /**
   * Brings an instrument to the front and, with a place, goes to it: at once, with no journey of her cursor.
   * For what she shows the person while the work is held and her cursor stands still.
   */
  function point(entry, ref, ring, note, by) {
    if (front !== entry.id) show(entry.id);
    // The task that shows it has had its instrument in front, unless the front is the person's for that task.
    if (by !== null && !(arrived.has(by) && chose > arrived.get(by))) arrived.set(by, (fronts += 1));
    if (!ref) return;
    // A place comes from the worker as text: a view that cannot go to it must not fail the call.
    try {
      if (entry.view) entry.view.reveal(ref, { shown: true });
    } catch (error) {
      console.error(`[desk] the ${entry.id} view could not go to ${ref}`, error);
    }
    if (!ring) return;
    // A place is shown whether or not its view is there to draw it yet: whoever keeps a copy of the canvas is told.
    ringAt(entry, ref, note, by);
    emit("shown", { instrument: entry.id, ref, note: note ?? "" });
  }

  // --- The performance -------------------------------------------------------------------------------------

  const performer = createPerformer({
    clock,
    still,
    // Between two calls of the line she keeps her place: on her instrument, with her hand where it was.
    more: () => lined.length > 0,
    stage: {
      apply(part, op) {
        byId.get(part.instrument).shown.apply(op, { by: "persona", batch: part.batch ?? part.task });
      },
      restore(part, text) {
        byId.get(part.instrument).shown.restore(text);
      },
      aim(part, ref, ms) {
        const entry = byId.get(part.instrument);
        // She sets out again: a view she let go of a moment ago is told so before anything else.
        settleTrail();
        const drew = pointing && pointing.trace ? pointing : null;
        // The instrument she turns to comes to the front as she sets out for it. While she stays on it, the
        // person may look at another: only a place she is showing them brings it back. Nor does she turn to
        // it when she comes back from a look or a show made for another task: she goes on where her work was.
        const back = !part.look && home === entry.id && strayedFor !== null && strayedFor !== part.task;
        // The first call a task draws is her setting out on that task: its instrument comes to the front
        // wherever she is, on it already for another task or on her way back to it.
        const fresh = !arrived.has(part.task);
        // Once the person has chosen a tab since this task had its instrument in front of them, the front is
        // theirs for as long as the task lasts: she goes on behind what is there, step after step, also when
        // her work comes to the very tab they chose and leaves it again. Only a place she shows them comes
        // forward, and her work then goes on behind that. Going to the tab her work is on ends it (`choose`).
        const theirs = !fresh && chose > arrived.get(part.task);
        if (front !== entry.id && (fresh || (on !== entry.id && !back && !theirs) || part.bring)) show(entry.id);
        if (front === entry.id && !theirs) arrived.set(part.task, (fronts += 1));
        if (part.look) strayedFor = part.task;
        else {
          home = entry.id;
          strayedFor = null;
          worked.set(part.task, entry.id);
        }
        // The instrument she leaves is told she let go of it, so nothing on it stays lit.
        const left = on && on !== entry.id ? byId.get(on) : null;
        try {
          if (left && left.view) left.view.perform(null, 0);
        } catch (error) {
          console.error(`[desk] the ${left.id} view could not be told she let go`, error);
        }
        on = entry.id;
        let box = locate(entry, ref);
        // A place she points at is always gone to; any other only when it is out of sight.
        if (entry.view && ref && (part.ring || !box)) {
          // A place comes from the worker as text: a view that cannot go to it must not stop the queue.
          try {
            entry.view.reveal(ref, { shown: Boolean(part.ring) });
          } catch (error) {
            console.error(`[desk] the ${entry.id} view could not go to ${ref}`, error);
          }
          box = locate(entry, ref);
        }
        pointed(entry, ref, box, Boolean(part.ring));
        if (drew && drew.entry === entry) {
          // She rests on the line she has just drawn, and its last frame is drawn under her cursor. With
          // nowhere to set out for yet she rests until she has. With somewhere to go she rests a line's rest
          // and then sets out, to be there when the glide's time is up; where under two frames of the glide's
          // time would then be left, her next beat takes her.
          const left = (trail = { entry, ref: drew.ref, owed: false });
          const mine = pointing;
          if (box && mine) {
            mine.rests = true;
            const rest = Math.min(BUDGET.line.rest, ms);
            if (ms - rest >= 2 * BUDGET.frame) {
              clock.wait(rest).then(() => {
                if (dead || trail !== left || pointing !== mine) return;
                trail = null;
                mine.rests = false;
                cursor.go(locate(entry, ref), ms - rest, Boolean(part.ring));
              });
            }
          }
        } else cursor.go(box, ms, Boolean(part.ring));
        mark();
      },
      perform(part, beat, ms) {
        const entry = byId.get(part.instrument);
        // The view is about to be told what she does next: a line she left a moment ago is hers no longer.
        settleTrail();
        if (!beat && pointing && (pointing.trace || pointing.due !== undefined) && pointing.entry === entry && entry.view) {
          // She lets go of a line she was drawing, or (what waited having been played out at once) of one she
          // had only set out for. Its view is told so once the line has had its last frame, so that the last
          // of it is drawn under her cursor too.
          const left = (trail = { entry, ref: pointing.ref, owed: true });
          clock.wait(LAST_FRAME).then(() => {
            if (trail === left) settleTrail();
          });
          return;
        }
        try {
          if (entry.view) entry.view.perform(beat, ms);
        } catch (error) {
          console.error(`[desk] the ${entry.id} view could not perform a beat`, error);
        }
        if (!beat) return;
        // Between the beats of one act her cursor keeps up without lagging behind the work.
        if (entry.id === front) {
          const box = locate(entry, beat.ref);
          // A line being drawn carries her cursor on its end: the view moves the end on its own frames, and
          // answers it as a box of no size.
          const trace = beat.kind === "trace" && !spans(box);
          const glide = trace ? 0 : Math.min(ms, BUDGET.glide[0]);
          pointed(entry, beat.ref, box, Boolean(part.ring), trace);
          if (beat.kind === "aim" && box && !spans(box)) pointing.due = clock.now() + glide;
          cursor.go(box, glide, Boolean(part.ring));
          mark();
        } else if (pointing && pointing.entry === entry && pointing.ref === beat.ref) {
          // Behind another instrument her cursor is not drawn. Should the person bring this one in front in
          // the middle of a line, her cursor is put on the line's end, not sent after it.
          pointing.trace = beat.kind === "trace";
        }
        if (!part.ring) {
          // A ring is the person's to read: another task's work goes on beside it.
          if (ringBy === null || ringBy === part.task) unring();
          return;
        }
        ringAt(entry, beat.ref, part.note, part.task);
        emit("shown", { instrument: entry.id, ref: beat.ref, note: part.note ?? "" });
      },
      reach(part, ref) {
        const box = locate(byId.get(part.instrument), ref);
        return box ? cursor.reach(box) : 0.5;
      },
    },
  });

  // The person scrolls an instrument: her cursor is put where her hand is again, and her ring round its place,
  // once a frame at the most. A view that moves in ways of its own says so itself (`on("moved")`), and is
  // followed in the very frame it draws.
  let repointing = false;
  const moved = (event) => {
    if (repointing || (!pointing && !ringed) || (event.type === "pointermove" && !event.buttons)) return;
    repointing = true;
    const again = () => {
      repointing = false;
      repoint();
    };
    // With the browser's next frame where there is one; on the desk's own clock where there is not.
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(again);
    else clock.wait(16).then(again);
  };
  const MOVES = ["wheel", "pointermove", "pointerup", "scroll"];
  for (const type of MOVES) surface.addEventListener(type, moved, { capture: true, passive: true });

  performer.on("activity", (activity) => {
    const entry = byId.get(activity.instrument);
    if (activity.phase === "end") {
      // What was played out at once took her to no instrument: the one she was on is told she let go as well.
      const left = on && on !== activity.instrument ? byId.get(on) : null;
      try {
        if (left && left.view) left.view.perform(null, 0);
      } catch (error) {
        console.error(`[desk] the ${left.id} view could not be told she let go`, error);
      }
      doing = null;
      on = null;
      rested = pointing ? { entry: pointing.entry, ref: pointing.ref, unseen } : null;
      pointing = null;
      unseen = false;
      home = null;
      strayedFor = null;
      settle();
    } else {
      doing = { instrument: activity.instrument, label: activity.label || doing?.label || `Working on the ${entry.kit.title.toLowerCase()}` };
    }
    mark();
    bar();
    emit("activity", activity);
  });

  // --- By hand ---------------------------------------------------------------------------------------------

  /**
   * The bar says "After you" for a beat after the newest change by hand and not past it. One wait at a time,
   * whatever the number of changes in that beat, and it belongs to no change: what it holds on to while it
   * waits is the time of the newest change and nothing of any instrument, so that a run of large changes
   * keeps none of them in memory.
   */
  let beating = false;
  const beaten = () => {
    if (dead) return;
    const left = handAt + HAND_BEAT - clock.now();
    if (left > 0) clock.wait(left).then(beaten);
    else {
      beating = false;
      bar();
    }
  };
  const startBeat = () => {
    if (beating) return;
    beating = true;
    clock.wait(HAND_BEAT).then(beaten);
  };

  /**
   * How an instrument's view makes a change by hand. `{op: "undo"}` and `{op: "redo"}` (with `steps`) take
   * back or put back the person's own steps on both models; every other op is the instrument's. An undo
   * that is the person's `own` takes back no work of hers: where a step it would take is the persona's,
   * nothing is changed and the answer is a refusal that says so. A change made `aside` is the person's hand
   * on a copy of the canvas somewhere else: both models are told so (`{aside: true}` in how the change is
   * made), and an instrument that keeps a sheet, slide or file in front leaves it there. With `fits`, a
   * change that leaves the instrument drawn as `fits` will not have it is taken back at once by the opposite
   * step and refused: nothing of it stands, and it counts for nothing. It is taken back only where that
   * leaves the instrument exactly as it stood before the change.
   *
   * @param {typeof entries[number]} entry
   * @param {boolean} [aside]
   * @param {((drawn: string) => boolean) | null} [fits]
   * @returns {import("../instruments/contract.js").Hand}
   */
  const hand = (entry, aside = false, fits = null) => (op) => {
    flush();
    const before = entry.truth.serialize();
    const was = placesOf(entry.truth);
    const where = aside ? { aside: true } : {};
    let result;
    if (op && (op.op === "undo" || op.op === "redo")) {
      const steps = Math.max(1, Math.round(Number(op.steps) || 1));
      const how = { by: /** @type {const} */ ("user"), ...where };
      result = op.op === "undo" ? entry.truth.undo(steps, how) : entry.truth.redo(steps, how);
      // A hand that is not at this screen takes back what a hand made, and no work of hers: her step is put
      // back as it was, and the person is told where it can be taken back. So it is with an undo that is the
      // person's own, at this screen: it reaches their newest step, and stops at hers.
      if ((aside || op.own === true) && op.op === "undo" && result.ok && (result.requests ?? []).some((request) => request.by !== "user")) {
        entry.truth.redo(result.steps ?? steps, how);
        const why = aside ? "The last change there is Mira's work. It can be taken back at the big screen." : "The last change there is Mira's work.";
        return { ok: false, said: "", warnings: [], changed: [], beats: [], why };
      }
      if (result.ok) {
        const drawn = op.op === "undo" ? entry.shown.undo(steps, how) : entry.shown.redo(steps, how);
        // What is drawn keeps no steps from before it was last drawn whole, as her undo draws it: a step it
        // does not have, or has only the newest part of, is drawn from the truth.
        if (!drawn.ok || entry.shown.serialize() !== entry.truth.serialize()) entry.shown.restore(entry.truth.serialize(), where);
      }
    } else {
      const how = { by: /** @type {const} */ ("user"), batch: `hand:${(hands += 1)}`, ...where };
      result = entry.truth.apply(op, how);
      if (result.ok) entry.shown.apply(op, how);
    }
    if (!result.ok) return result;
    if (fits && entry.truth.serialize() !== before && !fits(entry.shown.serialize())) {
      const back = op.op === "undo" ? "redo" : "undo";
      const forth = back === "undo" ? "redo" : "undo";
      const count = op.op === "undo" || op.op === "redo" ? (result.steps ?? 1) : 1;
      const how = { by: /** @type {const} */ ("user"), ...where };
      const taken = entry.truth[back](count, how);
      if (taken.ok && entry.truth.serialize() === before) {
        const drawn = entry.shown[back](count, how);
        if (!drawn.ok || entry.shown.serialize() !== before) entry.shown.restore(before, where);
        return { ok: false, said: "", warnings: [], changed: [], beats: [], why: "That change would leave the instrument larger than it may be, and was taken back." };
      }
      // The opposite step was not this change's own: it is put back, and the change stands.
      if (taken.ok) entry.truth[forth](taken.steps ?? count, how);
    }
    entry.moved += 1;
    handAt = clock.now();
    // The bar says "After you" for that beat and not past it, whatever she is waiting for by then.
    startBeat();
    // Work of hers that the person took back by hand is over: no more of it is made.
    /** The tasks that ends. @type {string[]} */
    const ended = [];
    if (op && op.op === "undo") {
      for (const request of result.requests ?? []) {
        // A batch of hers is named for the call and the task (`stamp`).
        const ours = `${calls}:`;
        if (request.by !== "persona" || !String(request.batch).startsWith(ours)) continue;
        const task = String(request.batch).slice(ours.length);
        if (done.has(task) || stopped.has(task)) continue;
        taken.add(task);
        stopped.add(task);
        open.delete(task);
        ended.push(task);
      }
      sweep();
    }
    const stands = placesOf(entry.truth);
    const changed = Object.keys({ ...was, ...stands }).some((place) => was[place] !== stands[place]);
    trodden(entry.id, op, result, changed);
    const now = next();
    const newest = byHand.filter((change) => change.instrument === entry.id).pop();
    const lessons = [...knew.values(), ...[...learned.values()].flatMap((looks) => [...looks.values()].flat())];
    // With no hand-off and no look in full since their last change, this one is part of it.
    const record =
      newest && !lessons.some((at) => at > newest.last)
        ? newest
        : { instrument: entry.id, first: now, last: now, time: 0, places: new Map(), before, from: (made.get(entry.id) ?? []).length };
    if (record !== newest) byHand.push(record);
    record.last = now;
    record.time = clock.now();
    if (op && op.op === "undo" && (result.requests ?? []).some((request) => request.by === "persona")) unwound.set(entry.id, now);
    // A place is kept with how it stood before their first change to it.
    for (const place of new Set([...Object.keys(was), ...Object.keys(stands)])) {
      if (was[place] !== stands[place] && !record.places.has(place)) record.places.set(place, was[place]);
    }
    prune();
    settle();
    bar();
    emit("hand", { instrument: entry.id, said: safe(line(result.said, 300)), changed, ...(ended.length ? { ended } : {}) });
    return result;
  };

  // --- Calls -----------------------------------------------------------------------------------------------

  /** What the canvas's own tools may touch. */
  const access = {
    ids: entries.map((entry) => entry.id),
    truth: Object.fromEntries(entries.map((entry) => [entry.id, entry.truth])),
    front: () => front,
    last: () => touched,
    stop(task) {
      const done = [];
      // The stop reaches the work handed off before it was asked for. A task handed off since is new work.
      for (const [id, lines] of [...open]) {
        if (newer(id, task)) continue;
        done.push(...lines);
        stopped.add(id);
        open.delete(id);
      }
      stopped.add(task);
      // A call a hold kept waiting belongs to a task under way: it is over too, and is told so now.
      for (const each of waiting.splice(0)) {
        const id = String(each.call.task ?? "");
        if (newer(id, task)) {
          waiting.push(each);
          continue;
        }
        stopped.add(id);
        each.resolve(refusal(STOPPED));
      }
      // So is a call that stands in line: it is not made, and is told so now. What is being drawn is drawn out.
      for (const each of lined) if (!newer(each.task, task)) stopped.add(each.task);
      sweep();
      flush();
      return done;
    },
  };

  /**
   * Runs one call now: the change is made to the truth, its performance is queued, and the answer is ready.
   *
   * @param {Call} call
   * @param {number} since when the step the call belongs to began to arrive
   * @param {{count: number}} [step] that step, for a call that stood in line while its task went on to another
   * @returns {Promise<Answer>}
   */
  function run(call, since, step) {
    const task = String(call.task ?? "");
    const name = String(call.name ?? "");
    if (stopped.has(task)) return Promise.resolve(ended(task));
    const tool = lookup.get(name);
    if (!tool) return Promise.resolve(refusal(`No tool called ${name || "that"}.\nThe tools are: ${tools.map((each) => each.name).join(", ")}.`));
    const args = read(call.arguments, (tool.definition.parameters?.required ?? []).length > 0);
    if (!args) {
      return Promise.resolve(
        refusal(`${name}: the arguments are not JSON, or were cut off.\nSend the call again with its arguments as one JSON object, in smaller parts if it was long.`),
      );
    }
    // The instrument the call would change: its own, or for her undo and redo the one she names or changed last.
    const named = String(args.instrument ?? "").trim().toLowerCase();
    const where = tool.entry ?? (name === UNDO ? (byId.get(named) ?? (named ? null : byId.get(touched))) ?? null : null);
    // A call written without knowing what the person changed by hand on that instrument is tried against it.
    const theirs = where ? unknown(task, where.id, since) : null;
    /** The places the person changed that are theirs still. */
    const held = theirs ? standing(where, theirs) : new Set();
    /** What a call that crosses the person's hand is answered with. The canvas bar says so to the person for a moment. */
    const crossing = () => {
      keptUntil = clock.now() + KEPT_SAID;
      bar();
      clock.wait(KEPT_SAID).then(() => {
        if (!dead) bar();
      });
      const title = where.kit.title.toLowerCase();
      const told = [
        `Not made: the user changed the ${title} by hand, and this call no longer fits.`,
        worded(where, held),
        `Read the ${title} first (canvas_read with detail full), keep what they set, then make only what is still missing.`,
      ];
      return Promise.resolve({ ...refusal(told.filter(Boolean).join("\n")), byHand: true });
    };
    // Her undo, written before the person took work of hers back by hand, would take back the step before
    // that work: one more than anybody asked for. Like any call that would land elsewhere, it is not made.
    if (name === UNDO && where && args.redo !== true && known(task, where.id, since) < (unwound.get(where.id) ?? -Infinity)) return crossing();
    // A change by hand that is kept no longer cannot be tried against: a task that has not seen the
    // instrument since is not let write there either, whatever else it does not know.
    if (where && known(task, where.id, since) < (gone.get(where.id) ?? -Infinity)) return crossing();
    if (theirs && tool.entry && crosses(name, args, tool.entry, baseOf(theirs), held)) return crossing();
    // What the person changed is said once in the answer of a call that is made, for the calls that follow it.
    const about = `${task}\n${tool.entry ? tool.entry.id : ""}`;
    const tells = Boolean(tool.entry && theirs && held.size && (noted.get(about) ?? -Infinity) < latest(tool.entry.id));
    // Her undo takes back her newest runs of changes. A step of hers that the person's hand, or another task,
    // cut in two on the instrument is not taken back in part.
    const cut = name === UNDO && where && args.redo !== true ? halved(where.id, args.steps) : "";
    if (cut) return Promise.resolve(refusal(cut));

    // The person's selection is made on what the canvas shows; the tools read it from the truth.
    for (const entry of entries) mirror(entry);
    /** The instrument's places before the call, when the person has changes on it that are kept. */
    const stood = where && byHand.some((change) => change.instrument === where.id) ? placesOf(where.truth) : null;
    /** The instrument itself before her undo, to put it back whole should taking the undo back fail. */
    const whole = !tool.entry && stood && held.size ? where.truth.serialize() : null;
    /** Its places before a call of its own tools: a call that moves none of them leaves no step to undo. */
    const had = tool.entry ? (stood ?? placesOf(tool.entry.truth)) : null;
    /** @type {ToolAnswer & {instrument?: InstrumentId, play?: string, note?: string, steps?: number}} */
    let answer;
    try {
      answer = tool.entry ? tool.entry.kit.tools.handle(name, args, tool.entry.truth, { batch: stamp(task) }) : canvas.handle(name, args, access, { batch: task });
    } catch (error) {
      answer = { output: `${name} could not run: ${error instanceof Error ? error.message : String(error)}`, isError: true, results: [] };
    }
    if (where) where.moved += 1;
    // Her undo cannot be tried on a copy, which has no steps to take back. It is made, and when it went over
    // a place of theirs that its task has not seen it is taken back again, step for step, and refused.
    if (whole !== null && answer && !answer.isError) {
      const now = placesOf(where.truth);
      if ([...held].some((place) => stood[place] !== now[place])) {
        const steps = Math.max(1, Number(answer.steps) || 1);
        const back = args.redo === true ? where.truth.undo(steps, { by: "persona" }) : where.truth.redo(steps, { by: "persona" });
        if (!back.ok || where.truth.serialize() !== whole) {
          where.truth.restore(whole);
          // Set whole, the instrument keeps no steps.
          trails.delete(where.id);
        }
        return crossing();
      }
    }
    if (!open.has(task)) open.set(task, []);
    // A task that calls is under way, whatever was said of its end.
    done.delete(task);
    // Her own undo takes her newest runs off the instrument's trail, and her redo puts them back.
    if (name === UNDO && where && answer && !answer.isError) retraced(where.id, args.redo === true, Number(answer.steps) || 0);
    const isError = Boolean(answer && answer.isError);
    // Her call is part of how its instrument would stand without the person's changes. Her undo is not one
    // that can be made again there.
    const kept = tool.entry ? tool.entry.id : answer && answer.play === "restore" ? answer.instrument : null;
    if (kept && !isError && byHand.some((change) => change.instrument === kept)) {
      if (!made.has(kept)) made.set(kept, []);
      made.get(kept).push(tool.entry ? { name, args } : null);
    }
    if (stood && !isError) written(where, task, since, stood);
    // Worded as the instrument stands with the call made: a call that moves the slides moves the numbers its
    // own answer shows them by.
    const news = tells && !isError ? worded(tool.entry, held) : "";
    const heard = news ? `\n${news}\nKeep what they set unless they ask for it changed. canvas_read with detail full shows it.` : "";
    if (heard) noted.set(about, moment);
    const output = `${String((answer && answer.output) ?? "")}${heard}`;
    const results = isError ? [] : ((answer && answer.results) || []).filter((result) => result && result.ok !== false);
    const entry = tool.entry ?? byId.get(answer.instrument ?? front) ?? byId.get(front);
    const beats = results.flatMap((result) => result.beats ?? []);
    const told = line(results.map((result) => result.said).filter(Boolean).join(" ") || output);

    if (tool.entry && results.length) {
      touched = entry.id;
      const lines = open.get(task);
      if (lines) lines.push(told);
      // A call that moved a place left a step to undo: her run on the instrument goes on with it, unless
      // another task's change or the person's stands on top, and then a new run begins.
      const has = placesOf(entry.truth);
      if (Object.keys({ ...had, ...has }).some((place) => had[place] !== has[place])) {
        const trail = trailOf(entry.id);
        const top = trail.past[trail.past.length - 1];
        const mine = step ?? steps.get(task);
        if (top && top.task === task) top.steps.add(mine);
        else trail.past.push({ task, steps: new Set([mine]) });
      }
    }
    const looks = !tool.entry;
    // While the work is held the performance stands still: what she shows the person comes into view without it.
    const shown = holding && name === SHOW && !isError;
    if (shown) point(entry, beats.length ? beats[0].ref : "", answer.play === "ring", answer.note ?? "", task);
    const played = shown
      ? Promise.resolve()
      : performer.enqueue({
          instrument: entry.id,
          task,
          batch: stamp(task),
          call: String(call.id ?? ""),
          beats,
          look: looks,
          // Made one at a time, the calls of a step share a budget: the more of them, the less each may take.
          ...(call.paced && tool.entry ? { most: share(step ?? steps.get(task), task) } : {}),
          ...(looks ? { act: BUDGET.look, bring: answer.play === "ring" || answer.play === "show", ring: answer.play === "ring", note: answer.note ?? "" } : {}),
          ...(looks && answer.play === "restore" ? { restore: entry.truth.serialize() } : {}),
        });
    bar();
    // A look in full that went through tells the task how that instrument stands now.
    if (name === READ && !isError && String(args.detail ?? "").trim().toLowerCase() === "full") learn(task, entry.id);
    // A paced call is answered when its change has been drawn, so the task it belongs to lasts as long as
    // the work the person sees. A refusal, a look, a show and her stop are answered at once.
    const paced = Boolean(call.paced) && Boolean(tool.entry) && !isError;
    emit("step", { task, instrument: entry.id, tool: name, said: safe(told), ok: !isError, ...(paced ? { ahead: coming() } : {}) });
    // Her undo changes the canvas too: in a paced call its answer waits for the canvas to show it, and so
    // does the call that stands behind it in line.
    const drawn = paced || (Boolean(call.paced) && name === UNDO && !isError);

    /** @type {Answer} */
    const first = { output: safe(output), isError };
    /**
     * A call that was being drawn as the person took its task's work back says so in its answer: the task
     * may make no other call to be told by.
     * @param {Answer} given
     * @returns {Answer}
     */
    const last = (given) => (taken.has(task) ? { ...given, output: `${given.output}\n${TAKEN}` } : given);
    const set = /** @type {Waiting} */ (tool.entry ? tool.entry.kit.tools : {});
    if (isError || typeof set.after !== "function" || (Array.isArray(set.waits) && !set.waits.includes(name))) {
      return drawn ? played.then(() => last(first)) : Promise.resolve(first);
    }
    return played
      .then(() => entry.ready)
      .then((view) => (view ? Promise.race([set.after(name, args, view, entry.truth), clock.wait(PATIENCE).then(() => null)]) : null))
      .then(
        (second) => {
          if (!second) return first;
          // What the wait brought is played like any other change, so what is shown keeps up with the truth.
          const more = (second.results || []).filter((result) => result && result.ok !== false).flatMap((result) => result.beats ?? []);
          const answer = { output: safe(`${String(second.output ?? "")}${second.isError ? "" : heard}`), isError: Boolean(second.isError) };
          // On a canvas that is closed nothing is drawn any more.
          if (!more.length || dead) return answer;
          const reported = performer.enqueue({ instrument: entry.id, task, batch: stamp(task), call: `${String(call.id ?? "")}:after`, beats: more, look: false });
          // Held, it waits to be drawn, and the canvas bar says so.
          bar();
          // In a paced call the answer waits for that drawing as for any other.
          return paced ? reported.then(() => answer) : answer;
        },
        () => first,
      )
      .then(last);
  }

  /**
   * Keeps an instrument's trail when the person's hand has changed it: their undo takes its newest steps off,
   * their redo puts back what was taken off last, and any other change that moved a place is a step of theirs.
   * Where the trail does not hold what the instrument says it took back, it is begun again.
   */
  function trodden(id, op, result, moved) {
    const trail = trailOf(id);
    if (op && op.op === "undo") {
      if (!result.requests) return void trails.delete(id);
      for (const request of result.requests) {
        const top = trail.past.pop();
        if (top !== undefined && (top === null) !== (request.by === "user")) return void trails.delete(id);
        trail.back.push(top);
      }
    } else if (op && op.op === "redo") {
      if (!result.steps) return void trails.delete(id);
      for (let left = result.steps; left > 0; left -= 1) trail.past.push(trail.back.pop());
    } else if (moved) {
      trail.past.push(null);
    }
  }

  /** Her own undo took so many of her runs off an instrument's trail, or her redo put them back. */
  function retraced(id, redo, count) {
    const trail = trailOf(id);
    const [from, to] = redo ? [trail.back, trail.past] : [trail.past, trail.back];
    // She takes back, and puts back, steps of her own only: anything else and the trail is not the instrument's.
    if (!count || from.slice(-count).includes(null)) return void trails.delete(id);
    for (let left = count; left > 0; left -= 1) to.push(from.pop());
  }

  /**
   * Would her undo of so many steps take back part of what one step of hers made on an instrument, and leave
   * the rest of it standing? Then why it is not made; otherwise nothing. Her undo goes down her own runs from
   * the newest, and stops at a step of the person's.
   */
  function halved(id, wanted) {
    const { past } = trailOf(id);
    const most = Number.isFinite(Number(wanted)) ? Math.min(10, Math.max(1, Math.round(Number(wanted)))) : 1;
    let from = past.length;
    while (from > 0 && past.length - from < most && past[from - 1]) from -= 1;
    const stays = past.slice(0, from);
    const half = past.slice(from).some((run) => [...run.steps].some((step) => stays.some((other) => other && other.steps.has(step))));
    if (!half) return "";
    // Said with what can be done about it: she is told not to make a refused call again.
    const only = "so an undo would take back only part of what you made";
    return past[from - 1] === null
      ? `Not undone: the user changed this by hand while you were making it, ${only}. Tell them. If they want it gone, they can undo it themselves, or you take out what you made with the instrument's own tools and leave what they set.`
      : `Not undone: another request changed this while you were making it, ${only}. Tell the user. To take it out, remove what you made with the instrument's own tools and leave the rest.`;
  }

  /** A task read an instrument in full: the steps it writes from here on are written knowing how it stands. */
  function learn(task, instrument) {
    if (!learned.has(task)) learned.set(task, new Map());
    const looks = learned.get(task);
    if (!looks.has(instrument)) looks.set(instrument, []);
    looks.get(instrument).push(next());
  }

  /**
   * The moment a task last knew how an instrument stood, for a step of its own whose first call arrived at
   * the moment `since`: as the task was handed off, or as it read the instrument in full before that step.
   */
  function known(task, instrument, since) {
    let at = knew.get(task) ?? -Infinity;
    for (const looked of learned.get(task)?.get(instrument) ?? []) if (looked < since && looked > at) at = looked;
    return at;
  }

  /** The oldest change by hand to an instrument that a task did not know as it wrote a step, or null. */
  function unknown(task, instrument, since) {
    const at = known(task, instrument, since);
    return byHand.find((change) => change.instrument === instrument && change.last > at) ?? null;
  }

  /** The moment the person last changed an instrument by hand, as far as is kept. */
  const latest = (instrument) => Math.max(-Infinity, ...byHand.filter((change) => change.instrument === instrument).map((change) => change.last));

  /**
   * The instrument as it would stand without a change by hand and every change by hand since: as it stood
   * before, with her calls since made on it.
   *
   * @param {typeof byHand[number]} change
   * @returns {Instrument | null} null when that cannot be told
   */
  function baseOf(change) {
    const entry = byId.get(change.instrument);
    if (!change.base) {
      const model = entry.kit.create();
      change.base = { model: model.restore(change.before).ok ? model : null, synced: change.from };
    }
    const base = change.base;
    const calls = made.get(change.instrument) ?? [];
    try {
      for (; base.model && base.synced < calls.length; base.synced += 1) {
        const call = calls[base.synced];
        // Her undo cannot be made again on an instrument that never had the person's change.
        if (call) entry.kit.tools.handle(call.name, call.args, base.model, { batch: "trial" });
        else base.model = null;
      }
    } catch {
      base.model = null;
    }
    return base.model;
  }

  /**
   * A call was made: what it changed among the places the person's hand changed. Written by a task that knew
   * their change, a place is built on it, and stays theirs however it stands. Written by one that did not,
   * the place stood as before they touched it (the call would not have been made otherwise), and what they
   * did there is over: it is hers now.
   *
   * @param {{id: string, truth: Instrument}} entry
   * @param {string} task
   * @param {number} since the moment the call's step began to arrive
   * @param {Record<string, unknown>} stood the instrument's places before the call
   */
  function written(entry, task, since, stood) {
    const now = placesOf(entry.truth);
    const at = known(task, entry.id, since);
    for (const change of byHand) {
      if (change.instrument !== entry.id) continue;
      for (const place of [...change.places.keys()]) {
        if (stood[place] === now[place]) continue;
        if (at >= change.last) change.places.set(place, BUILT);
        else change.places.delete(place);
      }
    }
  }

  /**
   * The places the person's hand changed, from one change on, that are theirs still: each that does not
   * stand as it did before they first changed it, and each that a task which knew their change has written
   * since. A change they took back themselves is none. A place her call has written with what they left
   * there is one still.
   *
   * @param {{id: string, truth: Instrument}} entry
   * @param {typeof byHand[number]} from the oldest change the calling task does not know
   * @returns {Set<string>}
   */
  function standing(entry, from) {
    /** Each place with how it stood before the oldest of these changes that touched it. */
    const before = new Map();
    for (const change of byHand) {
      if (change.instrument !== entry.id || change.last < from.last) continue;
      for (const [place, was] of change.places) if (!before.has(place)) before.set(place, was);
    }
    const now = placesOf(entry.truth);
    const held = new Set();
    for (const [place, was] of before) if (was === BUILT || now[place] !== was) held.add(place);
    return held;
  }

  /**
   * What the person changed by hand on an instrument, for a worker: the places, in the instrument's own
   * words for them where it has any.
   *
   * @param {{kit: InstrumentKit, truth: Instrument & {named?: (place: string) => string}}} entry
   * @param {Set<string>} places
   * @returns {string} empty when there are none
   */
  function worded(entry, places) {
    const names = [...new Set([...places].map((place) => (typeof entry.truth.named === "function" ? entry.truth.named(place) : place)))];
    if (!names.length) return "";
    const more = names.length > NAMED ? `, and ${names.length - NAMED} more` : "";
    return `The user changed the ${entry.kit.title.toLowerCase()} by hand: ${names.slice(0, NAMED).join(", ")}${more}.`;
  }

  /**
   * Does a call cross the person's hand? It is made on a copy of the instrument as it stands: it crosses when
   * it would change a place of theirs (`held`). It was written for the instrument as it would stand without
   * their changes (`whole`), so it is made on a copy of that too, and the two are read place by place: it
   * crosses as well when it would change a place it was not written to change (it lands elsewhere because of
   * what they did), or when a place it was written to change would not come out as it was written to. A
   * place they already set to what the call writes is no crossing. With no telling how the instrument would
   * stand without their changes, only their own places are kept from the call.
   *
   * @param {string} name
   * @param {Record<string, unknown>} args
   * @param {{kit: InstrumentKit, truth: Instrument}} entry its instrument
   * @param {Instrument | null} whole the instrument as it would stand without the person's changes
   * @param {Set<string>} held the places of the person's that are theirs still
   * @returns {boolean}
   */
  function crosses(name, args, entry, whole, held) {
    const stands = entry.kit.create();
    if (!stands.restore(entry.truth.serialize()).ok) return true;
    const now = placesOf(stands);
    try {
      entry.kit.tools.handle(name, args, stands, { batch: "trial" });
    } catch {
      return true;
    }
    const after = placesOf(stands);
    const here = new Set([...Object.keys(now), ...Object.keys(after)]);
    for (const place of here) if (after[place] !== now[place] && held.has(place)) return true;
    if (!whole) return false;
    const meant = entry.kit.create();
    if (!meant.restore(whole.serialize()).ok) return true;
    const then = placesOf(meant);
    try {
      entry.kit.tools.handle(name, args, meant, { batch: "trial" });
    } catch {
      return true;
    }
    const wanted = placesOf(meant);
    for (const place of new Set([...here, ...Object.keys(then), ...Object.keys(wanted)])) {
      const changes = after[place] !== now[place];
      const written = wanted[place] !== then[place];
      if (changes && !written) return true;
      if (written && after[place] !== wanted[place]) return true;
    }
    return false;
  }

  /**
   * Changes by hand that every task under way knows, and every call that waits, are kept no longer, nor her
   * calls since. One made in the last minute is kept whatever is under way: a task the page took to be over
   * may yet go on. When one goes, the moment of it is kept.
   */
  function prune() {
    const tasks = [...new Set([...order, ...open.keys()])].filter((task) => !done.has(task) && !stopped.has(task));
    const now = clock.now();
    const kept = [];
    for (const change of byHand) {
      const needed =
        now - change.time < KEPT ||
        // Tasks the page has not named cannot be told from ones still to come: with none named, every change is kept.
        !order.length ||
        // What a task learned while its newest step was arriving, the rest of that step was written without.
        tasks.some((task) => known(task, change.instrument, steps.get(task)?.start ?? Infinity) < change.last) ||
        // A call that waits was written when its step arrived, whatever its task has learned or become since.
        [...waiting, ...lined].some((each) => !stopped.has(String(each.call.task ?? "")) && known(String(each.call.task ?? ""), change.instrument, each.since) < change.last);
      if (needed) kept.push(change);
      else gone.set(change.instrument, Math.max(gone.get(change.instrument) ?? -Infinity, change.last));
    }
    byHand = kept;
    for (const id of [...made.keys()]) if (!byHand.some((change) => change.instrument === id)) made.delete(id);
  }

  /**
   * Goes through the line: each call in it is made when the one before it has been answered, which for a
   * change is when it has been drawn. A hold stops the line where it is; the release takes it up again.
   */
  function advance() {
    if (turning) return;
    turning = true;
    const turn = () => {
      while (lined.length && !dead) {
        const entry = lined[0];
        if (entry.epoch !== calls || stopped.has(entry.task)) {
          lined.shift();
          unmade(entry);
          entry.resolve(ended(entry.task));
          continue;
        }
        if (holding) break;
        // The person has just changed the canvas by hand: she waits a beat before she goes on.
        const beat = handAt + HAND_BEAT - clock.now();
        if (beat > 0) {
          clock.wait(beat).then(() => {
            if (!dead) advance();
          });
          break;
        }
        lined.shift();
        making = entry.task;
        const stood = entry.on ? entry.on.moved : 0;
        // A call the desk cannot run is answered as one that failed, and the line goes on to the next.
        const failed = (error) => refusal(`${String(entry.call.name ?? "")} could not run: ${error instanceof Error ? error.message : String(error)}`);
        let answer;
        try {
          answer = run(entry.call, entry.since, entry.step);
        } catch (error) {
          console.error(`[desk] ${String(entry.call.name ?? "a call")} could not run`, error);
          answer = Promise.resolve(failed(error));
        }
        // Made where nothing else has changed since it was tried, the call leaves its instrument as the calls
        // behind it were tried on it. Kept from the canvas, or made on one that had changed, it does not: they
        // are tried again.
        const where = entry.on;
        if (where && entry.tried === stood && where.moved === stood + 1 && where.trial && where.trial.moved === stood) where.trial.moved = where.moved;
        else unmade(entry);
        answer.then(entry.resolve, (error) => entry.resolve(failed(error)));
        const on = () => {
          making = null;
          turn();
        };
        answer.then(on, on);
        return;
      }
      turning = false;
      // On a canvas that is closed there is nothing left to let go of, and no bar to write to.
      if (dead) return;
      // With the line empty she lets go, if she has not already.
      if (!lined.length) performer.rest();
      bar();
    };
    turn();
  }

  /** What a call of a task that is over is answered with. */
  const ended = (task) => refusal(taken.has(task) ? TAKEN : STOPPED);

  /**
   * The longest a paced call may be on screen, made one at a time with the others of its step: the step's
   * share of the time, and half of that while another task's call stands in line behind it.
   */
  const share = (step, task) => IN_TURN / Math.max(1, step?.count ?? 1) / (lined.some((each) => each.task !== task) ? 2 : 1);


  /** A call left the line unmade, or was not made as it was tried: the calls behind it are tried again. */
  const unmade = (each) => {
    if (each.on) each.on.moved += 1;
  };

  /**
   * An instrument as it will stand when the calls in line have been made: a copy of its truth on which each
   * of them is tried, in the order they stand. It is kept for as long as nothing else changes the instrument
   * or the line, so a call is tried once however many stand behind it. Made anew, it says again what each
   * call in line is expected to bring.
   *
   * @param {typeof entries[number]} entry
   * @returns {Instrument | null} null when that cannot be told
   */
  function trialOf(entry) {
    if (entry.trial && entry.trial.moved === entry.moved) return entry.trial.model;
    entry.trial = null;
    const model = entry.kit.create();
    if (!model.restore(entry.truth.serialize()).ok) return null;
    for (const each of lined) {
      if (each.on !== entry || each.epoch !== calls || stopped.has(each.task)) continue;
      Object.assign(each, broughtBy(entry.kit.tools.handle(String(each.call.name ?? ""), each.args, model, { batch: "estimate" })));
      each.tried = entry.moved;
    }
    entry.trial = { model, moved: entry.moved };
    return model;
  }

  /**
   * What a tool's answer brings to play: how many beats (none for a refusal), and those beats by kind and
   * weight when one of them is a part of a line drawn along its length.
   *
   * @returns {{beats: number, line: {kind: string, weight: number}[] | null}}
   */
  const broughtBy = (answer) => {
    const beats = !answer || answer.isError ? [] : (answer.results || []).filter((result) => result && result.ok !== false).flatMap((result) => result.beats ?? []);
    return { beats: beats.length, line: beats.some((beat) => beat.kind === "trace") ? beats.map(({ kind, weight }) => ({ kind, weight })) : null };
  };

  /**
   * What a call that joins the line is expected to bring: how many beats, were it made in its turn. It is
   * tried on a copy of its instrument on which the calls before it in line have been tried, so a call that
   * builds on one of them (the next slide of a deck) counts for what it will draw. None for a call that
   * only looks, would be refused or would change nothing.
   *
   * @returns {{beats: number, line: {kind: string, weight: number}[] | null, on: typeof entries[number] | null, args: Record<string, unknown> | null, tried: number}}
   */
  function expected(call) {
    const none = { beats: 0, line: null, on: null, args: null, tried: -1 };
    const name = String(call.name ?? "");
    const tool = lookup.get(name);
    if (!call.paced || !tool || !tool.entry) return none;
    const args = read(call.arguments, (tool.definition.parameters?.required ?? []).length > 0);
    if (!args) return none;
    const on = tool.entry;
    try {
      const model = trialOf(on);
      if (!model) return none;
      return { ...broughtBy(on.kit.tools.handle(name, args, model, { batch: "estimate" })), on, args, tried: on.moved };
    } catch {
      // What the copy holds now cannot be told: it is made anew for the next call.
      on.trial = null;
      return none;
    }
  }

  /**
   * How long the drawing still to come would take, in milliseconds: what is on screen and queued, and what
   * the calls in line are expected to bring. With motion reduced a call's change appears whole, in the time
   * one change takes then.
   */
  const coming = () => {
    // A call made after a line finds her on that line's end, and she rests there first.
    let after = performer.lining();
    return (
      performer.ahead() +
      lined.reduce((sum, each) => {
        if (each.epoch !== calls || stopped.has(each.task) || !each.beats) return sum;
        if (still()) return sum + BUDGET.still;
        const ms = lasting(each.beats, share(each.step, each.task), { line: each.line, after });
        after = Boolean(each.line);
        return sum + ms;
      }, 0)
    );
  };

  /** Calls in line that can only be refused are told so now, in the order they came. */
  function sweep() {
    for (let at = 0; at < lined.length; ) {
      const each = lined[at];
      if (!dead && each.epoch === calls && !stopped.has(each.task)) {
        at += 1;
        continue;
      }
      lined.splice(at, 1);
      unmade(each);
      each.resolve(dead ? refusal("The canvas is closed.") : ended(each.task));
    }
    if (!lined.length && !turning) performer.rest();
  }

  /**
   * A change by the person's hand that comes through no view of this screen. Never throws: one that cannot be
   * made is a refusal.
   *
   * @param {InstrumentId} id
   * @param {import("../instruments/contract.js").Op} op
   * @param {{aside?: boolean, fits?: (drawn: string) => boolean}} [how]
   * @returns {import("../instruments/contract.js").OpResult}
   */
  function change(id, op, how) {
    const entry = byId.get(id);
    if (dead || !entry) return { ok: false, said: "", warnings: [], changed: [], beats: [], why: `There is no ${id} on the canvas.` };
    // A change is plain data from wherever it was made: one a model cannot take must be a refusal, not a throw.
    try {
      return hand(entry, Boolean(how && how.aside === true), how && typeof how.fits === "function" ? how.fits : null)(op);
    } catch (error) {
      console.error(`[desk] a change by hand to the ${entry.id} could not be made`, error);
      return { ok: false, said: "", warnings: [], changed: [], beats: [], why: "That change could not be made." };
    }
  }

  // --- The page's side -------------------------------------------------------------------------------------

  for (const entry of entries) {
    entry.tab.addEventListener("click", () => choose(entry.id));
    entry.tab.addEventListener("keydown", (event) => {
      const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
      if (!step) return;
      event.preventDefault();
      const to = entries[(entries.indexOf(entry) + step + entries.length) % entries.length];
      choose(to.id);
      to.tab.focus();
    });
    tabs.append(entry.tab);
  }
  /** How to stop listening to each view that tells of its own moves. @type {Array<() => void>} */
  const unwatch = [];
  for (const entry of entries) {
    entry.ready = Promise.resolve()
      .then(() => entry.kit.view())
      .then((view) => {
        if (dead) return null;
        view.mount(entry.host, entry.shown, hand(entry));
        view.setInteractive(interactive);
        entry.view = view;
        const stop = typeof view.on === "function" ? view.on("moved", repoint) : null;
        if (typeof stop === "function") unwatch.push(stop);
        // What she pointed at or rang before the view was there is drawn now that it can say where it is.
        repoint();
        return view;
      })
      .catch((error) => {
        console.error(`[desk] the ${entry.id} view did not load`, error);
        return null;
      });
  }
  show(front);
  bar();

  return {
    tools,

    call(call) {
      if (dead) return Promise.resolve(refusal("The canvas is closed."));
      // Held work waits. A stop does not, nor a look that changes nothing, nor a call of a stopped task, which
      // can only be refused. What she brings into view for the person does not wait either, unless their own
      // hands hold the work: the instrument they are on stays in front of them.
      const name = String(call.name ?? "");
      const task = String(call.task ?? "");
      const now = clock.now();
      const step = steps.get(task);
      // The caller's word on which calls were written together is taken over the clock's.
      const same = step && (call.step === undefined || step.step === undefined ? now - step.last <= STEP : step.step === call.step);
      if (same) {
        step.last = now;
        step.count += 1;
      } else {
        steps.set(task, { start: next(), last: now, step: call.step, count: 1 });
      }
      const since = steps.get(task).start;
      // In a paced call what changes the canvas stands in line. So does any call of a task that has calls in
      // line, a look or a show among them: it was written to come after them. Her stop never does.
      const changes = Boolean(lookup.get(name)?.entry) || name === UNDO;
      const behind = making === task || lined.some((each) => each.task === task);
      if (name !== STOP && !stopped.has(task) && ((call.paced && changes) || behind)) {
        return new Promise((resolve) => {
          const entry = { call, resolve, since, task, epoch: calls, ...expected(call), step: steps.get(task) };
          lined.push(entry);
          bar();
          // Said after the call is in the line: whoever hears it may release the work, and the call with it.
          if (holding) tell("wait", { task, tool: name });
          advance();
          // More of the work has come than has been made: the page hears how much drawing lies ahead.
          if (!holding && entry.beats > 0 && lined.includes(entry)) tell("ahead", { task, ahead: coming() });
        });
      }
      const shows = name === SHOW && heldBy !== "hands";
      if (!holding || name === STOP || name === READ || shows || stopped.has(task)) return run(call, since);
      return new Promise((resolve) => {
        waiting.push({ call, resolve, since });
        bar();
        // Said after the call is in the queue: whoever hears it may release the work, and the call with it.
        emit("wait", { task, tool: name });
      });
    },

    hold(by) {
      if (dead) return;
      heldBy = by ?? null;
      if (holding) return;
      holding = true;
      performer.hold();
      mark();
      bar();
    },

    release({ drop = [] } = {}) {
      if (dead) return;
      for (const task of drop) {
        stopped.add(task);
        open.delete(task);
        flush(task);
      }
      holding = false;
      heldBy = null;
      // What waited is run in the order it came. One written before the person changed its instrument by
      // hand is tried against what they changed, as any call is.
      for (const { call, resolve, since } of waiting.splice(0)) run(call, since).then(resolve);
      performer.release();
      // The line is taken up where the hold stopped it, without what was dropped.
      sweep();
      advance();
      mark();
      bar();
    },

    stop(tasks) {
      if (dead) return;
      for (const task of tasks) {
        stopped.add(task);
        open.delete(task);
        flush(task);
      }
      // What a hold kept waiting for one of them is told so now, in the order the calls came.
      for (const each of waiting.splice(0)) {
        if (stopped.has(String(each.call.task ?? ""))) each.resolve(refusal(STOPPED));
        else waiting.push(each);
      }
      sweep();
      prune();
      bar();
    },

    withdraw(ids) {
      if (dead) return;
      const unwanted = new Set(ids.map(String));
      for (const list of [waiting, lined]) {
        for (let at = 0; at < list.length; ) {
          const each = list[at];
          if (!unwanted.has(String(each.call.id ?? ""))) {
            at += 1;
            continue;
          }
          list.splice(at, 1);
          unmade(each);
          each.resolve(refusal(WITHDRAWN));
        }
      }
      if (!lined.length && !turning) performer.rest();
      prune();
      bar();
    },

    forget() {
      if (dead) return;
      for (const { resolve } of waiting.splice(0)) resolve(refusal(STOPPED));
      stopped.clear();
      taken.clear();
      trails.clear();
      open.clear();
      order.length = 0;
      knew.clear();
      calls += 1;
      // What stood in line belongs to the call that is over.
      sweep();
      byHand = [];
      made.clear();
      noted.clear();
      done.clear();
      learned.clear();
      steps.clear();
      gone.clear();
      // Whose turn the front was belongs to the call that is over: its tasks' names come again in the next.
      arrived.clear();
      worked.clear();
      unwound.clear();
      bar();
    },

    handed(task) {
      if (dead) return;
      // A task the page names again is under way again.
      done.delete(task);
      if (order.includes(task)) return;
      order.push(task);
      // It knows the canvas as it stands now, unless a call of its own came before its name did.
      if (!steps.has(task)) knew.set(task, next());
    },

    finish(task) {
      open.delete(task);
      done.add(task);
      // What the task still had in line is left unmade, and told so now: nobody waits for it, and the canvas
      // stays as the person saw it. The call being drawn is drawn out.
      for (const each of lined.splice(0)) {
        if (each.task !== task) lined.push(each);
        else {
          unmade(each);
          each.resolve(refusal(OVER));
        }
      }
      prune();
      performer.finish(task);
      if (dead) return;
      if (!lined.length && !turning) performer.rest();
      bar();
    },

    held: () => holding,
    show,
    front: () => front,
    drawn: (id) => byId.get(id)?.shown.serialize() ?? null,

    hand: change,

    sketch(id, op, how) {
      const entry = byId.get(id);
      const view = !dead && entry ? entry.view : null;
      // A view that cannot play the change, or is not there, leaves it to be made at once.
      if (!view || typeof view.sketch !== "function") return Promise.resolve(change(id, op));
      // A view that fails before it has answered has not made the change: it is made at once, as a hand's.
      const failed = (error) => {
        console.error(`[desk] the ${entry.id} view could not play a change by hand`, error);
        return change(id, op);
      };
      try {
        return Promise.resolve(view.sketch(op, how)).catch(failed);
      } catch (error) {
        return Promise.resolve(failed(error));
      }
    },

    looking(event) {
      // A view that cannot say is taken to be worked on: the person's hands are never missed for a look.
      try {
        const entry = event && event.target ? entries.find((each) => each.host.contains(event.target)) : null;
        return Boolean(entry && entry.view && typeof entry.view.looking === "function" && entry.view.looking(event));
      } catch (error) {
        console.error("[desk] a view could not say whether a press was a look", error);
        return false;
      }
    },

    plane() {
      // Where the corners cannot be asked, or are not drawn, there is no surface to read a point on.
      try {
        return dead ? null : plane(cursor.corners(), cursor.size());
      } catch {
        return null;
      }
    },

    locate(ref) {
      const entry = byId.get(front);
      return dead || !entry ? null : locate(entry, ref);
    },

    read(strokes) {
      /** @type {Reading} */
      const nothing = { on: "nothing", said: "", short: "nothing" };
      try {
        const entry = byId.get(front);
        if (dead || !entry || !entry.view) return nothing;
        const { view, host } = entry;
        // A view that cannot say, or fails, answers for no place: a mark is never an error.
        const ask = (how, given) => {
          if (typeof view[how] !== "function") return null;
          try {
            return view[how](given);
          } catch (error) {
            console.error(`[desk] the ${entry.id} view could not say what a mark lies on`, error);
            return null;
          }
        };
        // A mark is in the surface's pixels and a view answers in its own, which scroll with its host:
        // `locate` the other way round.
        const left = host.scrollLeft || 0;
        const top = host.scrollTop || 0;
        const found = readMark(strokes, {
          at: (point) => ask("at", { x: point.x + left, y: point.y + top }),
          over: (box) => ask("over", { x: box.x + left, y: box.y + top, w: box.w, h: box.h }),
          locate: (ref) => locate(entry, ref),
          // Two places a flat line lies under, as one where the view takes them as the ends of one run.
          between: (ref, also) => {
            if (typeof view.between !== "function") return null;
            try {
              return view.between(ref, also);
            } catch (error) {
              console.error(`[desk] the ${entry.id} view could not say what lies between two places`, error);
              return null;
            }
          },
        });
        if (!found) return nothing;
        // The two ends of a line are told together where the instrument can; where one of them names nothing
        // any more, the other is the mark's one place.
        let { ref, also } = found;
        let words = null;
        for (const [place, second] of also ? [[ref, also], [ref], [also]] : [[ref]]) {
          words = told(entry, place, second);
          if (!words) continue;
          [ref, also] = [place, second];
          break;
        }
        const places = also ? `${ref} and ${also}` : ref;
        // An instrument with no words of its own for a place is named, and the place as its view names it: to
        // the person, who says no ref and is shown none, it is a place on that instrument and no more.
        const on = `on the ${entry.kit.title.toLowerCase()}`;
        const place = `a place ${on}`;
        const { said, short, takes, aloud } = words ?? { said: `${places} ${on}`, short: place, aloud: place };
        // Everything of a reading may be said to her, the place's own name too: all of it passes the mask
        // (`mask`, not `safe`, which ends a text with a line of its own for what it hid).
        const hide = (text) => mask(text).text;
        /** @type {Reading} */
        const reading = { on: "canvas", instrument: entry.id, ref: hide(ref) };
        if (also && hide(also) !== reading.ref) reading.also = hide(also);
        if (takes) reading.takes = line(hide(takes));
        reading.said = line(hide(said));
        // The instrument's words for the person, where it has some, pass the same mask as its words for her.
        const spoken = typeof aloud === "string" ? line(hide(aloud)) : "";
        // The instrument fits the few words before the mask, and what stands for a hidden number is longer
        // than most numbers. Where that makes them longer than their room, what stands for the number is
        // shortened, so that the cut does not fall in it or in the phrase after it. Few words that are also
        // said to the person (a place with no words of its own for them) stay one text, cut at its end.
        const few = hide(short || place);
        reading.short = line(spoken && few.length > SHORT ? few.replaceAll(HIDDEN, NUMBER) : few, SHORT);
        if (spoken) reading.aloud = spoken;
        return reading;
      } catch (error) {
        console.error("[desk] a mark could not be read", error);
        return nothing;
      }
    },

    setInteractive(may) {
      interactive = Boolean(may);
      for (const entry of entries) if (entry.view) entry.view.setInteractive(interactive);
    },

    brief(max = BRIEF) {
      const head = `In front: ${byId.get(front)?.kit.title ?? front}.`;
      const each = Math.max(80, Math.floor((max - head.length) / Math.max(1, entries.length)) - 1);
      const lines = [head];
      for (const entry of entries) {
        mirror(entry);
        const text = entry.truth.brief(each).trim();
        if (text) lines.push(text);
      }
      // Runs of spaces are written as one before the mask reads the lines, so that whoever lays them out again
      // cannot make one number of two.
      return safe(lines.join("\n").replace(/[ \t]+/g, " "), { max });
    },

    words() {
      const all = new Set();
      for (const entry of entries) for (const word of entry.truth.words()) all.add(word);
      return [...all];
    },

    on(type, listener) {
      const set = listeners[type];
      if (!set) return () => {};
      set.add(listener);
      return () => set.delete(listener);
    },

    ready: () => Promise.all(entries.map((entry) => entry.ready)).then(() => {}),

    destroy() {
      if (dead) return;
      performer.flush();
      dead = true;
      holding = false;
      ringing += 1;
      for (const { resolve } of waiting.splice(0)) resolve(refusal("The canvas is closed."));
      sweep();
      // Where calls in line kept her place she lets go now, while the views are there to be told.
      performer.rest();
      settleTrail();
      for (const type of MOVES) surface.removeEventListener(type, moved, { capture: true });
      for (const stop of unwatch.splice(0)) stop();
      ringed = null;
      rested = null;
      for (const entry of entries) {
        if (entry.view) entry.view.unmount();
        entry.tab.remove();
        entry.host.remove();
      }
      cursor.destroy();
      doing = null;
      work.dataset.state = "idle";
      said.textContent = "";
      if (said === words) words.remove();
      for (const set of Object.values(listeners)) set.clear();
    },
  };
}
