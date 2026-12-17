/**
 * The canvas in the hand: the page a phone or a tablet opens to hold a copy of the canvas while the call
 * goes on at the big screen.
 *
 * It draws the same instruments from the same models, restored from what the big screen sends, with the
 * same views. The person may bring any instrument to the front, look round it (another sheet, slide or
 * file; a diagram moved and zoomed), and go back to following the big screen. Her hand is shown where it is.
 *
 * Where the big screen lets devices change the canvas, the person may work on it here by hand. A change is
 * drawn here at once and posted to the big screen, which makes it there as a change by their own hand, or
 * refuses it. What the big screen sends is the canvas; while a change of the person's is on its way, the
 * instrument it was made on is left as they made it, and is put right by what the big screen sends once it
 * has dealt with the change.
 */

import "../styles/tokens.css";
import "../styles/base.css";
import "../desk/desk.css";
import "./page.css";

import { createCursor } from "../desk/cursor.js";
import { KITS } from "../instruments/index.js";
import { LOOKS, handMay } from "./hands.js";
import { createPlace } from "./place.js";
import { QUIET, createStream } from "./stream.js";
import { steady } from "./viewport.js";

/** @typedef {import("../instruments/contract.js").Instrument} Instrument */
/** @typedef {import("../instruments/contract.js").InstrumentView} InstrumentView */
/** @typedef {import("../instruments/contract.js").OpResult} OpResult */

const find = (id) => /** @type {HTMLElement} */ (document.getElementById(id));
const tabs = find("tabs");
const surface = find("surface");
const follow = find("follow");
const says = find("says");
const undo = find("undo");
const redo = find("redo");
const remove = find("remove");
const room = location.pathname.replace(/\/+$/, "");

/**
 * The changes that stay on this device, by instrument: where the person is looking (the sheet, the slide or
 * the file in front), and what the preview here reported when they ran it here.
 */
const HERE = Object.fromEntries(Object.entries(LOOKS).map(([id, names]) => [id, new Set(names)]));
/** @type {OpResult} */
const READ_ONLY = { ok: false, said: "", warnings: [], changed: [], beats: [], why: "The canvas is changed at the big screen. Here it is read." };
/**
 * How long the room may take to take a change, and how long the big screen may then take to answer it,
 * before the instrument is drawn as the big screen has it, in ms.
 */
const REACH = 8000;
const UNANSWERED = 5000;
/** How often, at most, the big screen is told that a hand is at work here, in ms. */
const WORK_EVERY = 400;
/** How long a line about a change of the person's stays at the foot, in ms. */
const NOTICE = 5000;

/**
 * Each instrument: its model, where it is drawn, its tab and, once it has arrived, its view. `own` is what
 * the big screen sent with the person's own sheet, slide or file in front (see place.js).
 * @type {Array<{id: string, title: string, model: Instrument, own: (text: string) => string, host: HTMLElement, tab: HTMLButtonElement, view: InstrumentView | null}>}
 */
const entries = KITS.map((kit) => {
  const tab = document.createElement("button");
  tab.type = "button";
  tab.className = "desk-tab";
  tab.id = `tab-${kit.id}`;
  tab.textContent = kit.title;
  tab.setAttribute("role", "tab");
  tab.setAttribute("aria-controls", `panel-${kit.id}`);
  const host = document.createElement("div");
  host.className = "desk-instrument";
  host.id = `panel-${kit.id}`;
  host.setAttribute("role", "tabpanel");
  host.setAttribute("aria-labelledby", tab.id);
  tabs.append(tab);
  surface.append(host);
  const model = kit.create();
  const place = createPlace(kit);
  return { id: kit.id, title: kit.title, model, own: (text) => place(model, text), host, tab, view: null };
});
const byId = new Map(entries.map((entry) => [entry.id, entry]));
const cursor = createCursor(surface);

/** What the big screen last said of itself. */
const screen = { front: entries[0].id, work: "idle", says: "", calling: false, touch: null, away: false, edit: false };
/**
 * Each instrument as the big screen last sent it: what is put back when the person goes back to following,
 * and when a change of theirs has been dealt with.
 * @type {Map<string, string>}
 */
const drawn = new Map();
/** The instrument in front here, and whether the front follows the big screen's. */
let front = entries[0].id;
let following = true;

// --- The instruments -----------------------------------------------------------------------------------

function show(id) {
  if (!byId.has(id)) return;
  front = id;
  for (const entry of entries) {
    const chosen = entry.id === id;
    entry.tab.setAttribute("aria-selected", String(chosen));
    entry.tab.tabIndex = chosen ? 0 : -1;
    entry.tab.dataset.busy = String(Boolean(screen.touch) && screen.touch.instrument === entry.id);
    entry.host.dataset.front = String(chosen);
    entry.host.inert = !chosen;
    // On a narrow screen the tabs run wider than their strip: the chosen one is not left cut off.
    if (chosen && typeof entry.tab.scrollIntoView === "function") entry.tab.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  point();
}

/** A place's box in the surface's own pixels, or null when it is out of sight. */
function locate(entry, ref) {
  if (!entry.view || !ref) return null;
  let box = null;
  try {
    box = entry.view.locate(ref);
  } catch {
    box = null;
  }
  return box ? { x: box.x - (entry.host.scrollLeft || 0), y: box.y - (entry.host.scrollTop || 0), w: box.w, h: box.h } : null;
}

/**
 * Her cursor, where her hand is on the instrument in front. Out of the person's sight (on another instrument,
 * or at a place they have scrolled or zoomed away from) it is not drawn. A place that is not on the
 * instrument yet is on its way here: she is left where she was until it comes. A view that cannot say which
 * of the two it is: while the person follows, her place was brought into view as her hand went to it, so one
 * that cannot be found is not there yet; while they look round for themselves it is taken as out of sight.
 */
function point(ms = 0) {
  const touch = screen.touch;
  if (!touch) return cursor.state("gone");
  const entry = byId.get(front);
  const here = touch.instrument === front;
  const box = here ? locate(entry, touch.ref) : null;
  const coming = here && !box && Boolean(entry.view) && (typeof entry.view.has === "function" ? !entry.view.has(touch.ref) : following);
  if (!box && !coming) return cursor.state("away");
  cursor.state(screen.work === "held" ? "paused" : "working");
  cursor.go(box, ms);
}

// The person scrolls an instrument or moves their view of it: her cursor is put where her hand is again.
let pointing = false;
for (const type of ["wheel", "pointermove", "pointerup", "scroll"]) {
  surface.addEventListener(
    type,
    () => {
      if (pointing || !screen.touch) return;
      pointing = true;
      requestAnimationFrame(() => {
        pointing = false;
        point();
      });
    },
    { capture: true, passive: true },
  );
}

/**
 * Brings the place her hand is at into view, for a person who follows. A view of their own (a diagram moved
 * or zoomed) gives way to it only where her place is out of sight.
 */
function bring(entry, ref) {
  try {
    entry.view.reveal(ref, { shown: !locate(entry, ref) });
  } catch (error) {
    console.error(`[remote] the ${entry.id} view could not go to ${ref}`, error);
  }
}

/**
 * Her hand moved, or she let go. While the person follows, the place she is at is brought into view. While
 * they look round for themselves her hand is lit where it is, and their view is left where they put it.
 */
function touched(touch) {
  const was = screen.touch;
  screen.touch = touch;
  for (const entry of entries) {
    entry.tab.dataset.busy = String(Boolean(touch) && touch.instrument === entry.id);
    if (!entry.view) continue;
    const here = touch && touch.instrument === entry.id;
    try {
      if (here) {
        if (following) bring(entry, touch.ref);
        entry.view.perform({ op: { op: "touch" }, ref: touch.ref, kind: touch.kind, weight: 1, label: touch.label }, touch.ms);
      } else if (was && was.instrument === entry.id) {
        entry.view.perform(null, 0);
      }
    } catch (error) {
      console.error(`[remote] the ${entry.id} view could not show her hand`, error);
    }
  }
  point(touch ? Math.min(touch.ms, 400) : 0);
}

/** How long a place she shows stays ringed, in ms: as long as on the big screen. And how long a view may take to travel to it first. */
const RING = 6000;
const TRAVEL = 400;
let lastShown = 0;
/**
 * The place she is showing now: its instrument, the place, her words on it, when she showed it, and whether
 * the person has been taken to it.
 * @type {{entry: typeof entries[number], ref: string, note: string, since: number, gone?: boolean} | null}
 */
let showing = null;

/**
 * Goes to the place she is showing and rings it where the view comes to rest, for what is left of its time.
 * While it is ringed the ring stays on the place as the person moves their view, and is not drawn while the
 * place is out of sight.
 */
function ring(shown) {
  const { entry, ref, note, since } = shown;
  if (showing !== shown || !entry.view) return;
  if (performance.now() > since + RING) {
    showing = null;
    return;
  }
  try {
    entry.view.reveal(ref, { shown: true });
  } catch (error) {
    console.error(`[remote] the ${entry.id} view could not go to ${ref}`, error);
  }
  const where = () => (front === entry.id ? locate(entry, ref) : null);
  const same = (a, b) => (a && b ? a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h : a === b);
  setTimeout(() => {
    if (showing !== shown) return;
    let at = where();
    cursor.ring(at, note);
    // Looked for at each frame, so that it goes with the place however the person's view of it moves: a
    // scroll, another instrument in front, a diagram moved or zoomed.
    const keep = () => {
      if (showing !== shown) return;
      const now = where();
      if (!same(at, now)) cursor.ringTo((at = now));
      requestAnimationFrame(keep);
    };
    requestAnimationFrame(keep);
    setTimeout(() => {
      if (showing !== shown) return;
      showing = null;
      cursor.unring();
    }, Math.max(0, since + TRAVEL + RING - performance.now()));
  }, TRAVEL);
}

/**
 * She shows the person a place: its instrument comes in front and the place into view, whatever they were
 * looking at, as on the big screen. Following or not is left as it was. A place shown before its
 * instrument's view has arrived is ringed when the view is there.
 */
function showPlace(shown) {
  if (!shown || shown.n === lastShown || !byId.has(shown.instrument)) return;
  lastShown = shown.n;
  const entry = byId.get(shown.instrument);
  cursor.unring();
  showing = { entry, ref: shown.ref, note: shown.note, since: performance.now() };
  // A person in the middle of typing is not taken from it: they are told, and are taken to the place, while
  // it is still being shown, when they go to its instrument or have stopped typing.
  if (!following && keying()) {
    notice(`She is showing you ${shown.note ? `"${shown.note}"` : "a place"} on the ${entry.title.toLowerCase()}.`);
    return rested();
  }
  go(showing);
}

/**
 * Goes to the place she is showing: its instrument comes in front, with its sheet, slide or file as the big
 * screen has it, and the place is ringed. While a change of the person's own to that instrument is on its
 * way the instrument is left as they made it, and the place is gone to when the change has been dealt with.
 */
function go(shown) {
  const { entry } = shown;
  if (showing !== shown || performance.now() > shown.since + RING) return;
  // With a change of theirs still on its way the person stays where they are until it has been dealt with.
  if (unanswered(entry.id)) return;
  shown.gone = true;
  if (!following && drawn.has(entry.id)) restore(entry, drawn.get(entry.id), false);
  show(entry.id);
  ring(shown);
}

/**
 * An instrument as the big screen draws it. While the person looks round for themselves, the sheet, slide
 * or file they have in front stays in front of them, and its view keeps its place; following, and for a
 * place she shows them, the big screen's own is in front.
 */
function restore(entry, text, own = !following) {
  // A view that cannot draw what its model now holds stops nothing else: what was being done for the person
  // (a change given up and said, the next instrument put right) goes on.
  try {
    const made = entry.model.restore(own ? entry.own(text) : text);
    if (!made.ok) console.error(`[remote] the ${entry.id} could not be read: ${made.why}`);
  } catch (error) {
    console.error(`[remote] the ${entry.id} could not be drawn again`, error);
  }
}

// --- The person's own changes -------------------------------------------------------------------------------

/** The name the room gave this device's stream: a change says whose it is by it. */
let me = "";
/**
 * Counts this device's changes; the newest the big screen has dealt with; the newest that was drawn here as
 * it was made (a step taken back or put back is asked of the big screen and draws nothing here); the newest
 * posted for each instrument.
 */
let sent = 0;
let answered = 0;
let drew = 0;
/** @type {Map<string, number>} */
const waiting = new Map();
/** The posts, one after the other, so that the big screen makes the changes in the order they were made here. */
let posting = Promise.resolve();
let noticed = 0;

/** Whether the person is typing: the focus is in something on the canvas that takes text. */
function typing() {
  const el = document.activeElement;
  return Boolean(el && typeof surface.contains === "function" && surface.contains(el) && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable));
}

/**
 * How long after a key on the canvas the person is still taken to be at the keys, in ms: someone entering a
 * column types the next entry straight on, with the caret in no field between two entries, and a key of
 * theirs must not land on a sheet, slide or file they were taken to meanwhile.
 */
const REST = 1500;
/** When a key was last pressed on the canvas, and the wait for the keys to rest. */
let keyed = -Infinity;
let resting = 0;

/** Whether the person is at the keys: typing, or a key of theirs on the canvas is only just past. */
function keying() {
  return typing() || performance.now() - keyed < REST;
}

/**
 * Waits for the keys to rest, then goes to the place she is showing if it is still being shown. With the
 * caret in a field nothing is waited for here: the field's losing the focus asks again.
 */
function rested() {
  clearTimeout(resting);
  const shown = showing;
  if (!shown || shown.gone || typing()) return;
  resting = setTimeout(() => {
    if (showing !== shown || shown.gone || typing()) return;
    if (keying()) return rested();
    go(shown);
  }, Math.max(0, keyed + REST - performance.now()) + 1);
}

/** A line at the foot about a change of the person's, for a few seconds. */
function notice(words) {
  const mine = (noticed += 1);
  says.textContent = words;
  document.body.dataset.notice = "true";
  setTimeout(() => {
    if (mine !== noticed) return;
    delete document.body.dataset.notice;
    say();
  }, NOTICE);
}

/** Whether a change of the person's to an instrument is still on its way to the big screen. */
const unanswered = (id) => (waiting.get(id) ?? 0) > answered;

/**
 * An instrument is drawn as the big screen has it, unless a change of the person's to it is still on its way.
 * One that arrives for the first time has no place of the person's to keep.
 */
function take(entry, text) {
  const first = !drawn.has(entry.id);
  drawn.set(entry.id, text);
  if (!unanswered(entry.id)) restore(entry, text, !following && !first);
}

/** The big screen has dealt with changes: each instrument that was left as the person made it is put right. */
function settle() {
  for (const [id, seq] of waiting) {
    if (seq > answered) continue;
    waiting.delete(id);
    const entry = byId.get(id);
    if (entry && drawn.has(id) && entry.model.serialize() !== drawn.get(id)) restore(entry, drawn.get(id));
    free(entry);
  }
}

/**
 * The person's own change to an instrument has been dealt with, made or not: a place she is showing there,
 * that they were kept from, is gone to. Not while they are at the keys: then it waits until the caret has left
 * the field and the keys have rested, or they go by the tab.
 */
function free(entry) {
  if (!showing || showing.entry !== entry || showing.gone) return;
  if (keying()) rested();
  else go(showing);
}

/**
 * A change of the person's is given up: the instrument is drawn as the big screen has it, and they are told.
 * Where a newer change to the same instrument is still on its way the instrument is put right when that one
 * has been dealt with; a change the room refused is said all the same (`always`).
 */
function giveUp(id, seq, words, always = false) {
  const newest = waiting.get(id) ?? 0;
  if (seq <= answered || newest < seq || (newest > seq && !always)) return;
  if (newest === seq) {
    waiting.delete(id);
    const entry = byId.get(id);
    if (entry && drawn.has(id)) restore(entry, drawn.get(id));
    if (entry) free(entry);
  }
  notice(words);
}

/** Counts the times what was on its way was given up as a whole: a post that waited its turn through one is not sent. */
let given = 0;

/**
 * The room gave no answer to a change's post. Nothing made after it has reached the room, and none of it is
 * sent later: every instrument changed from that change on is drawn as the big screen has it, and the person
 * is told once. Whether the room took the change before its answer was lost cannot be known here, so it is
 * said as what may be; and only what was drawn here is said to be taken back.
 * @param {number} seq @param {string} [step] the button's name, for a step asked of the big screen
 */
function lose(seq, step = "") {
  if (seq <= answered) return;
  given += 1;
  let lost = false;
  for (const [id, newest] of [...waiting]) {
    if (newest < seq) continue;
    lost = true;
    waiting.delete(id);
    const entry = byId.get(id);
    if (entry && drawn.has(id)) restore(entry, drawn.get(id));
    if (entry) free(entry);
  }
  if (!lost) return;
  const more = sent > seq;
  if (drew >= seq) notice(`${more ? "What you changed" : "That change"} may not have reached the big screen, and is taken back here.`);
  else notice(`${more || !step ? "What you asked" : step} may not have reached the big screen.`);
}

/** Posts to the room, giving up a request the room does not take in time. */
async function send(body) {
  const gate = typeof AbortController === "function" ? new AbortController() : null;
  const late = setTimeout(() => gate && gate.abort(), REACH);
  try {
    return await fetch(`${room}/hand`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), ...(gate ? { signal: gate.signal } : {}) });
  } finally {
    clearTimeout(late);
  }
}

function post(id, op) {
  const seq = (sent += 1);
  const viewer = me;
  const turn = given;
  waiting.set(id, seq);
  posting = posting.then(async () => {
    // Given up while it waited its turn (the room was not reached, or the canvas may no longer be changed): not sent.
    if (turn !== given) return;
    try {
      const res = await send({ viewer, seq, instrument: id, op });
      // Taken by the room: from now the big screen has a few seconds to answer it. A change that waits its
      // turn behind a slow one is not counted late for that.
      if (res.ok) return void setTimeout(() => giveUp(id, seq, "The big screen has not answered that change. It is drawn here as the big screen has it."), UNANSWERED);
      // Given up as a whole while it was on its way, and said then: the room's refusal of it says nothing more.
      if (turn !== given) return;
      const answer = await res.json().catch(() => ({}));
      giveUp(id, seq, res.status === 403 ? "The canvas is shared to be read: that change was not made." : `That change was not made${answer.error ? `: ${answer.error}` : ""}. It is taken back here.`, true);
    } catch {
      lose(seq, op.op === "undo" ? "Undo" : op.op === "redo" ? "Redo" : "");
    }
    // Whatever fails in dealing with one change (a view that cannot draw its instrument again), the next is posted all the same.
  }).catch((error) => console.error(`[remote] a change to the ${id} could not be dealt with`, error));
}

/**
 * A hand at work on the canvas here that has changed nothing yet (keys in a cell not yet entered, a note
 * being dragged) is said to the big screen, so that her work gives way to it as it does to a hand there.
 */
let worked = -Infinity;
function atWork(kind) {
  if (!screen.edit || !reached || !me || performance.now() - worked < WORK_EVERY) return;
  worked = performance.now();
  send({ viewer: me, work: kind }).catch(() => {});
}

/**
 * How a view here makes a change by hand. Where the person is looking stays here. Anything else is the
 * canvas's: read-only unless the big screen lets devices change it; then it is made here at once, so that
 * the person sees what they did, and posted to the big screen.
 * @param {typeof entries[number]} entry
 * @returns {(op: {op: string, [key: string]: unknown}) => OpResult}
 */
const handOf = (entry) => (op) => {
  if (!op || typeof op.op !== "string") return READ_ONLY;
  if (HERE[entry.id].has(op.op)) return entry.model.apply(op, { by: "user" });
  if (!screen.edit || !reached || !me || !handMay(entry.id, op)) {
    // A view that may no longer be edited hands over what the person had not finished: it is not made.
    if (closing) dropped = true;
    return READ_ONLY;
  }
  unsent = false;
  // What is taken back is the big screen's to know: this copy keeps no steps from before it was last drawn.
  if (op.op === "undo" || op.op === "redo") {
    post(entry.id, op);
    return { ok: true, said: "", warnings: [], changed: [], beats: [] };
  }
  const made = entry.model.apply(op, { by: "user", batch: `here:${sent + 1}` });
  if (made.ok) {
    post(entry.id, op);
    drew = sent;
  }
  return made;
};

/**
 * Whether the person has typed into a field on the canvas since a view last handed a change over, with the
 * caret still in it: what a view drops without handing it over when it may no longer be edited.
 */
let unsent = false;
/**
 * How long after a field on the canvas loses the focus the person is taken to have stopped typing, in ms: a
 * view that hands over what was typed as the field is left, or puts the caret in another field, has done so
 * by then.
 */
const RESTED = 100;
surface.addEventListener("input", () => (unsent = true), { capture: true, passive: true });
surface.addEventListener(
  "focusout",
  () => {
    unsent = false;
    // A place she is showing, that the person was kept from while they typed, is gone to once they have stopped.
    const shown = showing;
    if (shown && !shown.gone) setTimeout(() => !shown.gone && (keying() ? rested() : go(shown)), RESTED);
  },
  { capture: true, passive: true },
);

/** Whether the stream is up: while the big screen cannot be reached nothing is changed here. */
let reached = false;
/** True while the views are being told they may no longer be edited, and whether one of them had a change to hand over then. */
let closing = false;
let dropped = false;

/** The views take the person's hand where the big screen lets devices change the canvas and can be reached. */
function allow() {
  const on = screen.edit && reached;
  document.body.dataset.edit = String(on);
  for (const entry of entries) if (entry.view) entry.view.setInteractive(on);
}

/**
 * Whether the person may work on the canvas here, as the big screen says. When they no longer may, what they
 * had not yet handed over, and what was still on its way, is not made: everything is drawn as the big screen
 * has it, and they are told.
 * @param {boolean} on @param {string} [why] what is said when something of theirs was not made
 */
function setEditable(on, why = "The canvas is now shared to be read.") {
  const unmade = !on && [...waiting.values()].some((seq) => seq > answered);
  const typed = !on && unsent;
  screen.edit = on;
  closing = !on;
  dropped = false;
  allow();
  closing = false;
  if (on) return;
  unsent = false;
  given += 1;
  waiting.clear();
  for (const entry of entries) if (drawn.has(entry.id)) restore(entry, drawn.get(entry.id));
  if (unmade || dropped || typed) notice(`${why} What you were changing was not made.`);
}

for (const [index, kit] of KITS.entries()) {
  const entry = entries[index];
  kit
    .view()
    .then((view) => {
      view.mount(entry.host, entry.model, handOf(entry));
      view.setInteractive(screen.edit && reached);
      // Where it may not be changed it may still be looked round: another sheet, slide or file, a scroll.
      if (typeof view.setLooking === "function") view.setLooking(true);
      entry.view = view;
      // A view whose own picture moves (a diagram's, by a key or on its way somewhere) says so: her cursor goes with her place.
      if (typeof view.on === "function") view.on("moved", () => screen.touch && point());
      if (screen.touch && screen.touch.instrument === entry.id) touched(screen.touch);
      if (showing && showing.entry === entry) ring(showing);
    })
    .catch((error) => console.error(`[remote] the ${entry.id} view did not arrive`, error));
}

// --- The tabs, and following the big screen ------------------------------------------------------------------

function setFollowing(on) {
  following = on;
  // The page's styles go by it: while the person follows, a page in a frame on the canvas takes no press.
  document.body.dataset.following = String(on);
  follow.setAttribute("aria-pressed", String(on));
  follow.textContent = on ? "Following" : "Follow";
  if (!on) return;
  // What they chose to look at gives way to what the big screen has in front: its instrument, its sheet, slide
  // or file, and the place her hand is at.
  for (const entry of entries) {
    if (drawn.has(entry.id) && !unanswered(entry.id) && entry.model.serialize() !== drawn.get(entry.id)) restore(entry, drawn.get(entry.id), false);
  }
  show(screen.front);
  if (screen.touch) touched(screen.touch);
}

for (const entry of entries) {
  entry.tab.addEventListener("click", () => {
    // A tab of their own choosing is theirs: the front stays until they follow again.
    if (entry.id !== screen.front) setFollowing(false);
    show(entry.id);
    // A place she is showing there, that they were not taken to, is where they are going.
    if (showing && showing.entry === entry && !showing.gone) go(showing);
  });
}
tabs.addEventListener("keydown", (event) => {
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  const at = entries.findIndex((entry) => entry.id === front);
  const next = entries[(at + (event.key === "ArrowRight" ? 1 : entries.length - 1)) % entries.length];
  event.preventDefault();
  next.tab.click();
  next.tab.focus();
});
follow.addEventListener("click", () => setFollowing(!following));

// Taking back and putting back, on the instrument in front: asked of the big screen, which keeps the steps.
for (const [button, name] of [[undo, "undo"], [redo, "redo"]]) {
  if (button) button.addEventListener("click", () => handOf(byId.get(front))({ op: name }));
}
// A finger has no Delete key: the button presses it on whatever on the canvas has the focus (the cells
// chosen, the note chosen), which deletes as the key does there. In a field being typed in it does nothing.
if (remove) {
  remove.addEventListener("click", () => {
    const el = document.activeElement;
    if (!el || !surface.contains(el) || typing() || typeof KeyboardEvent !== "function") return;
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", code: "Delete", bubbles: true, cancelable: true }));
  });
}
// A press on one of these leaves the focus where it is: on what is chosen, or in the field being typed in.
for (const button of [undo, redo, remove]) if (button) button.addEventListener("mousedown", (event) => event.preventDefault());

// A hand at work on the canvas: keys anywhere on it, and a press held where the view can say that it is
// work and not a look round (a note dragged, not a diagram moved). A finger that scrolls is neither.
/** Whether the press under way is work, by the view's own word. */
let pressing = false;
/**
 * A finger's press that is work by the view's word and not said yet: it waits a moment, as it does at the big
 * screen, since a second finger that lands meanwhile makes a pinch of the two, which is a look.
 */
let alone = 0;
const ALONE_MS = 250;
const counted = (counts) => {
  if (!alone) return;
  clearTimeout(alone);
  alone = 0;
  if (counts) atWork("pointer");
};
const only = (event) => {
  const view = byId.get(front).view;
  return Boolean(view && typeof view.looking === "function" && view.looking(event));
};
surface.addEventListener(
  "keydown",
  (event) => {
    if (["Shift", "Control", "Meta", "Alt", "AltGraph"].includes(event.key) || only(event)) return;
    keyed = performance.now();
    atWork("key");
  },
  { capture: true, passive: true },
);
surface.addEventListener(
  "pointerdown",
  (event) => {
    const view = byId.get(front).view;
    // A press beside a finger that still waits makes a pinch of the two: neither is work.
    if (alone) {
      counted(false);
      pressing = false;
      return;
    }
    pressing = Boolean(view && typeof view.looking === "function" && !view.looking(event));
    if (!pressing) return;
    if (event.pointerType === "touch") alone = setTimeout(() => counted(true), ALONE_MS);
    else atWork("pointer");
  },
  { capture: true, passive: true },
);
surface.addEventListener("pointermove", () => pressing && !alone && atWork("pointer"), { capture: true, passive: true });
// A finger that lifts before it was said made a tap: work, where the view said so. One the browser took away made nothing.
surface.addEventListener("pointerup", () => { counted(pressing); pressing = false; }, { capture: true, passive: true });
surface.addEventListener("pointercancel", () => { counted(false); pressing = false; }, { capture: true, passive: true });
// A finger, a pointer or a key on the canvas takes the view: what they scroll to, choose, zoom or type in is
// theirs until they follow again, and her work does not move it from under them. A press is heard as a
// pointer's and, where a browser gives a finger on a frame no pointer of this page's, as a touch's or a mouse's.
for (const type of ["pointerdown", "touchstart", "mousedown", "wheel", "keydown"]) {
  surface.addEventListener(type, () => following && setFollowing(false), { capture: true, passive: true });
}

// --- What the page says of the call -----------------------------------------------------------------------------

function say(state = document.body.dataset.state) {
  document.body.dataset.state = state;
  document.body.dataset.work = screen.calling ? screen.work : "idle";
  if (document.body.dataset.notice) return;
  const line =
    state === "connecting"
      ? "Connecting to the big screen…"
      : state === "lost"
        ? "Reaching the big screen again…"
        : state === "closed"
          ? "The canvas is no longer shared."
          : state === "full"
            ? "This canvas has all the devices it takes. This one joins when a place is free."
            : state === "away"
              ? "The big screen has stopped sending."
              : !reached
                ? "Fetching the canvas from the big screen…"
                : !screen.calling
                ? screen.edit
                  ? "What you change here is changed on the big screen."
                  : "The canvas, as it is on the big screen."
                : screen.work === "held"
                  ? screen.says || "Paused"
                  : screen.says || (screen.touch ? screen.touch.label : "") || (screen.work === "running" ? "Working" : "Mira is listening.");
  if (says.textContent !== line) says.textContent = line;
}

// --- The screen: what is left of it with the device's keyboard up ------------------------------------------------

// A tap on a small field does not zoom the page in (see viewport.js).
steady(document.querySelector('meta[name="viewport"]'));

// The page fills what can be seen of the screen, so that what is being typed into is not under the keyboard.
const seen = window.visualViewport;
if (seen) {
  const fit = () => {
    // A page the person has zoomed is seen in part, with no keyboard up: it keeps the size it had.
    if (seen.scale > 1.01) return;
    document.body.style.setProperty("--seen-height", `${Math.round(seen.height)}px`);
    document.body.style.setProperty("--seen-top", `${Math.round(seen.offsetTop)}px`);
  };
  seen.addEventListener("resize", fit);
  seen.addEventListener("scroll", fit);
  fit();
}

// --- The stream -----------------------------------------------------------------------------------------------

/** What the room sends of the canvas: all of it as a stream begins, then what has changed. */
function canvas(data) {
  let sentUs;
  try {
    sentUs = JSON.parse(data);
  } catch {
    return;
  }
  let unmade = false;
  if (sentUs.whole) {
    // A stream begun (again): the room gives it a name of its own, and what was posted under another name is
    // not answered. Everything is drawn as the big screen has it, and the person is told if something of
    // theirs was still on its way.
    if (typeof sentUs.you === "string") me = sentUs.you;
    unmade = [...waiting.values()].some((seq) => seq > answered);
    given += 1;
    waiting.clear();
    answered = sent;
    reached = true;
  }
  if (sentUs.acks && typeof sentUs.acks[me] === "number") answered = Math.max(answered, sentUs.acks[me]);
  for (const [id, text] of Object.entries(sentUs.instruments ?? {})) {
    const entry = byId.get(id);
    if (entry && typeof text === "string") take(entry, text);
  }
  settle();
  for (const refusal of Array.isArray(sentUs.refused) ? sentUs.refused : []) {
    if (refusal && refusal.viewer === me) notice(`Not made on the big screen${refusal.why ? `: ${refusal.why}` : "."}`);
  }
  if (typeof sentUs.edit === "boolean" && sentUs.edit !== screen.edit) setEditable(sentUs.edit);
  else if (sentUs.whole) allow();
  if (unmade) notice("The big screen was reached again. What you changed just before may not have been made.");
  for (const name of ["work", "says", "calling"]) if (name in sentUs) screen[name] = sentUs[name];
  if (typeof sentUs.front === "string" && byId.has(sentUs.front)) {
    screen.front = sentUs.front;
    if (following) show(screen.front);
  }
  if ("touch" in sentUs) touched(sentUs.touch);
  else {
    // Her hand rests while the instrument under it was drawn again: for a person who follows, her place stays in view.
    const under = screen.touch ? byId.get(screen.touch.instrument) : null;
    if (following && under && under.view && sentUs.instruments && under.id in sentUs.instruments) bring(under, screen.touch.ref);
    point();
  }
  if (sentUs.shown && !sentUs.whole) showPlace(sentUs.shown);
  say(screen.away ? "away" : "open");
}

createStream({
  room,
  quiet: QUIET,
  hear: {
    canvas,
    away(data) {
      try {
        screen.away = Boolean(JSON.parse(data).away);
      } catch {
        screen.away = false;
      }
      say(screen.away ? "away" : "open");
    },
  },
  tell(state) {
    if (state === "open") return say(screen.away ? "away" : "open");
    if (state === "closed") {
      // Nothing more comes: her hand is let go, and nothing here is changed any more.
      touched(null);
      setEditable(false, "The canvas is no longer shared.");
      // There is nothing to follow any more.
      setFollowing(false);
      follow.disabled = true;
    } else {
      // The big screen cannot be reached: nothing is changed here until the canvas has come whole again. What
      // the person had not handed over is not made, and they are told.
      const typed = unsent;
      reached = false;
      closing = true;
      dropped = false;
      allow();
      closing = false;
      unsent = false;
      if (dropped || typed) notice("The big screen cannot be reached. What you were typing was not made.");
    }
    say(state);
  },
});

document.body.dataset.following = String(following);
show(front);
say("connecting");
