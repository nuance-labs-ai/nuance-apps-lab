/**
 * Code on the board: one file with its line numbers.
 *
 * A range of its lines is lit while a stop of a walkthrough is explained. The
 * view puts them in sight, says when they run past its edge, and leaves them
 * where the person scrolled to. The lines the person picks, by selecting text
 * or by pressing line numbers, are told to whoever keeps the pick; the view
 * wears the pick it is given, in the file the pick is in, and goes on wearing
 * it when that file is shown again.
 *
 * The view has no row of its own: it hands its tools (the hint, the pick in
 * words, the button that lets it go, the way to ask about it) and its cue to
 * lit lines that are out of sight to whoever lays the row out.
 *
 * It says in its own pane what it is waiting for and what went wrong: a file
 * that is slow to arrive, one that did not load, one that is no longer there,
 * and a stop whose lines the file no longer has.
 *
 * The stylesheet sets the code's size, and sets it larger while a call is
 * on. The view counts in lines of whatever height is in force, and when the
 * size changes it holds the place it had: the lit lines, or the line that
 * was at its top edge.
 */
import { droppedName } from "./dropped.js";
import { DIM, calm, fromFirstFrame, matrixOf, pace } from "./motion.js";
import { drawnBy } from "./pagescale.js";
import { clipped, coloured, indentOf, indented } from "./syntax.js";

/** How many characters of one line are drawn before the rest waits behind a button. */
const LINE_MAX = 2_000;
/** How long a file may take to arrive before the view says it is loading. */
const SLOW_MS = 300;
/** The room kept over the first lit line, in lines: one whole line of what comes before it, and a little air. */
const LEAD = 1.2;
/** How much of a lit line may lie past the view's edge before the line counts as out of sight, as a share of a line. */
const EDGE = 0.3;
/** How long after a line number is pressed a selection that closes up is the press's own doing, not a click in the code. */
const PRESS_MS = 400;
/** How many lines past the view, each way, have their numbers held at its leading edge while the code is scrolled sideways. */
const HELD_PAST = 80;
/** How far off lines that are more than a screen away come in from, as a share of the view's height. */
const FAR = 0.5;
/** How much of their time lines that travel take to show whole: they are read while they still move. */
const SHOWN = 0.4;

const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const button = (className, text, onClick) => {
  const node = make("button", className, text);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
};
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/** A file as a sentence names it: a file the person attached by its own name, any other by its path. */
const named = (path) => droppedName(path) ?? path;

/** How many views were made: each names its own elements, for one to describe another. */
let views = 0;

/**
 * A range of lines in words: "line 12", "lines 12–18".
 *
 * @param {number} start
 * @param {number} end
 * @param {string} [between] what stands between the two numbers; " to " where the words are spoken
 * @returns {string}
 */
export function lineRange(start, end, between = "–") {
  return start === end ? `line ${start}` : `lines ${start}${between}${end}`;
}

/**
 * The rooms a view keeps around lit lines, for code set on a line `line` pixels tall.
 *
 * @param {number} line the height of one line of the code
 * @returns {{lead: number, edge: number}} `lead` is kept over the first lit line, and holds one whole line of
 *   what comes before it; `edge` is how much of a lit line may lie past the view's edge before the line counts
 *   as out of sight
 */
export const roomsOf = (line) => ({ lead: LEAD * line, edge: EDGE * line });

/**
 * Where a view stands in a file's lines, as one number: the line its top edge is on, counted from 0, and the
 * share of that line that is over the edge. 12.5 is half way down the thirteenth line. The room over the
 * first line is counted as that line's, so a view that is not scrolled stands at 0; a view scrolled past the
 * last line stands more than a whole line into it.
 *
 * @param {number} top how far the view is scrolled, in pixels
 * @param {number} count how many lines there are
 * @param {(at: number) => number} endOf where line `at` ends, in pixels from the top of what is scrolled: a
 *   line starts where the one before it ends, and the first at 0
 * @returns {number}
 */
export function seatOf(top, count, endOf) {
  if (count === 0) return 0;
  // The first line that ends past the view's top edge, found by halving.
  let low = 0;
  let high = count - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (endOf(middle) <= top) low = middle + 1;
    else high = middle;
  }
  const start = low === 0 ? 0 : endOf(low - 1);
  const span = endOf(low) - start;
  return low + (span > 0 ? Math.max(0, top - start) / span : 0);
}

/**
 * How far a view is scrolled when it stands at `seat`: what `seatOf` undoes, in lines of whatever height they
 * now have.
 *
 * @param {number} seat a place in the lines, as `seatOf` gives it
 * @param {number} count how many lines there are
 * @param {(at: number) => number} endOf where line `at` ends, as `seatOf` takes it
 * @returns {number} pixels
 */
export function offsetOf(seat, count, endOf) {
  if (count === 0) return 0;
  const at = Math.min(Math.max(Math.floor(seat), 0), count - 1);
  const start = at === 0 ? 0 : endOf(at - 1);
  return start + Math.max(0, seat - at) * (endOf(at) - start);
}

/**
 * @typedef {{start: number, end: number}} Lines a range of lines, counted from 1, both ends included
 * @typedef {{path: string, start?: number, end?: number, text?: string, about?: string, top?: number, see?: Lines|null, fades?: boolean}} Target
 *   what to show: a file, the lines to light in it, the file's text when the caller holds the copy to draw
 *   from, and what the lit lines are about, for whoever cannot see them ("stop 2 of 6, The desk takes it").
 *   `top` is a place in the lines to take back, as the view's `top` gave it, for a file shown again where it
 *   was left; `see` is lines to bring into sight without lighting them. With neither, the view goes to the
 *   lit lines. `fades` says the file takes another's place where the view stands in sight: its lines come
 *   in from part of their ink; without it the file is there at once
 */

/**
 * @param {object} options
 * @param {(path: string) => Promise<string|null>} options.read a file's text; `null` when the file is gone, and
 *   a rejection when it could not be fetched
 * @param {{failed?: () => string, gone?: () => string}} [options.advice] the sentence that follows "did not
 *   load" and "is no longer in this project": what happens instead, or what to do
 * @param {(path: string) => string} [options.elsewhere] the sentence that stands in the place of a file whose
 *   text this page is not given, and so does not ask for; empty for any other file
 * @param {() => string} [options.model] the model's name as the page shows it, for the caution about lines
 *   the file no longer has; empty when the page has not named one
 * @param {(pick: ({path: string} & Lines)|null) => void} [options.onPick] the person picked lines here, or
 *   let the picked ones go
 * @param {(() => void)|null} [options.onAsk] the person wants to ask about the picked lines; the button for
 *   it is made only when this is given
 * @param {(cue: {to: "more"|"back", label: string}|null) => void} [options.onCue] part of the lit lines went
 *   out of sight, or came back: what a button that leads to them says; `null` when they are all in sight
 * @returns {{node: HTMLElement, tools: HTMLElement[], show: (target: Target) => Promise<void>, path: string|null,
 *   lit: Lines|null, top: number, selection: () => Lines|null,
 *   pick: (lines: (Lines & {path: string, note?: string})|null) => void, reveal: () => void, settle: () => void,
 *   follow: () => void, focus: () => void, body: HTMLElement}}
 *   `node` is the view; `tools` are its tools, for a row; `show` draws a file and lights lines in it; `path` is
 *   the file whose lines are on screen; `lit` is the lines lit in it; `top` is how far the code is scrolled,
 *   in lines (`seatOf`), so that it holds whatever size the code is set in when it is taken back;
 *   `selection` is the lines the person picked here; `pick` gives the view the pick to wear, lines of a file
 *   and what a pill says of them when they are not lines the person selected, or takes it away with `null`;
 *   `reveal` brings the lit lines, or with none the picked ones, back into sight; `settle` does so only when
 *   the view lost its place without the person moving it, as when it was taken off the page and put back;
 *   `follow` does what the cue last given to `onCue` says, reading on or going back; `focus` puts the
 *   keyboard's focus on the code, which is `body`. For whoever moves the board: `walked` gives the view the
 *   lines of the stops already heard, `marked` says where the lit or picked lines stand, `rested` runs a
 *   reading of them with the lines where their slide ends, and `still` ends the view's own slide
 */
export function createCodeView({ read, advice = {}, elsewhere = () => "", model = () => "", onPick = () => {}, onAsk = null, onCue = () => {} }) {
  const id = (views += 1);

  // ───────────── the tools, for a row ─────────────

  // The hint in both of its wordings: the stylesheet shows the one for the pointer the page is pressed with.
  const invite = make("span", "code-hint");
  invite.append(make("span", "code-hint-mouse", "Select lines to ask about them"), make("span", "code-hint-finger", "Tap a line\u2019s number to ask about it"));
  const pickWords = make("span", "pill code-pick");
  const forgetButton = button("btn text icon code-forget", "✕", () => {
    choose(null);
    // The button goes with the pick: the focus it held goes to the code.
    body.focus({ preventScroll: true });
  });
  // The button's words after its verb stand apart, for a row short of room to go without them: the pill beside
  // the button names the lines. Its name is whole either way.
  const askButton = onAsk ? button("btn text small code-ask", "", () => onAsk()) : null;
  if (askButton) {
    askButton.setAttribute("aria-label", "Ask about these lines");
    const words = make("span", "", "Ask");
    words.append(make("span", "code-ask-rest", " about these lines"));
    askButton.append(words);
  }
  const tools = [invite, pickWords, forgetButton, ...(askButton ? [askButton] : [])];

  // A stop whose lines the file no longer has.
  const stale = make("p", "banner caution code-stale");
  const staleMark = make("span", "banner-mark", "!");
  staleMark.setAttribute("aria-hidden", "true");
  const staleWords = make("span");
  stale.append(staleMark, staleWords);
  stale.hidden = true;

  // ───────────── the code ─────────────

  const body = make("div", "code-body");
  body.tabIndex = 0;
  body.setAttribute("role", "region");
  body.setAttribute("aria-label", "Code");
  // Which lines are lit, for whoever cannot see the wash.
  const litNote = make("p", "visually-hidden");
  litNote.id = `code-lit-${id}`;
  body.setAttribute("aria-describedby", litNote.id);
  const startMark = make("span", "visually-hidden code-mark", "Lit lines start. ");
  const endMark = make("span", "visually-hidden code-mark", " Lit lines end.");

  // The stylesheet makes it as tall as a line of the code, and as wide as the code's type is high.
  const gauge = make("div", "code-gauge");
  gauge.setAttribute("aria-hidden", "true");

  const node = make("div", "code");
  node.append(stale, body, litNote, gauge);

  /** What is drawn. `path` is `null` while no file's lines are on screen. */
  let shown = { path: null, text: null, pre: null, lines: [], lit: null };
  /** What was last asked for, to ask for again. */
  let wanted = null;
  /** The newest request to show something: an older one that finishes late is dropped. */
  let asked = 0;
  /** The pick the view was given to wear: lines of one file, which may not be the one on screen. */
  let worn = null;
  /** The lines of stops already heard that the view was given to mark, in one file, and the ones marked on screen. */
  let walked = { path: null, ranges: [] };
  let went = [];
  /** The lines marked as picked in the file on screen: `anchor` is the line the pick began on, and `live` says the browser's selection still draws it. */
  let pick = null;
  /** The body's size when the view was last put on the lit lines, and whether the person has scrolled since; `null` when it has yet to be put. */
  let placed = null;
  /** Where the view is to go once it has a size: an offset to take back, or lines to bring into sight. */
  let due = null;
  /** The body's scroll offset as last seen, to tell the person's scrolling from the view's own. */
  let known = 0;
  /** Where the view stood in the file's lines (`seatOf`) when it was last seen laid out: where it is held when the code changes size. */
  let seat = 0;
  /** The size the code was last seen set in: the height of its line and of its type. `null` until it is seen laid out. */
  let size = null;
  /** The pointer that last pressed in the code: a finger has no Shift to hold. */
  let pointer = "mouse";
  /** When a line number was last pressed. */
  let pressed = 0;
  /** The lines, from one index up to another, whose numbers are held at the view's leading edge. */
  let held = { from: 0, to: 0 };
  /** What the button that leads to the lit lines last said, to tell a caller only of a change. */
  let cued = "";
  let frame = 0;

  // ───────────── the place the view has ─────────────

  /** Where a line of the file on screen ends, from the top of what is scrolled. */
  const endOf = (at) => shown.lines[at].offsetTop + shown.lines[at].offsetHeight;

  /** Note where the view stands: how far it is scrolled, and where that is in the file's lines. */
  function stand() {
    known = body.scrollTop;
    if (body.clientHeight > 0) seat = seatOf(known, shown.lines.length, endOf);
  }

  /**
   * See whether the code is set in another size than when the view last looked, and if it is, hold the place
   * the view had: the lit lines where the view put them and the person has not scrolled since, else the line
   * that was at its top edge. The size changes at once and so does the view: nothing slides.
   */
  function sized() {
    const now = { line: gauge.offsetHeight, type: gauge.offsetWidth };
    // A view that is not laid out has no size: the one it was last seen in stands.
    if (now.line === 0) return;
    const was = size;
    size = now;
    if (!was || (was.line === now.line && was.type === now.type) || !shown.pre) return;
    if (shown.lit && !placed?.moved) place(shown.lit, "cut");
    else {
      body.scrollTop = offsetOf(seat, shown.lines.length, endOf);
      known = body.scrollTop;
      cue();
    }
    hold();
  }

  // ───────────── drawing a file ─────────────

  /**
   * One line's text, coloured, with its indent set apart so that a line that wraps starts beside its number.
   * A blank line holds a break, so a copy of the code keeps it.
   */
  function write(words, runs, whole) {
    const { runs: drawn, more } = whole ? { runs, more: 0 } : clipped(runs, LINE_MAX);
    words.replaceChildren(...indented(drawn).map(([kind, part]) => (kind ? make("span", kind, part) : part)));
    if (drawn.length === 0) words.append(document.createElement("br"));
    if (more > 0) {
      const rest = button("btn text small code-more", `… ${more.toLocaleString("en-US")} more characters`, () => {
        // The button goes when the rest is drawn: the focus it held goes to the code.
        body.focus({ preventScroll: true });
        write(words, runs, true);
      });
      words.append(rest);
    }
  }

  function fill(path, text) {
    const pre = make("pre");
    const lines = coloured(text, path).map((runs, at) => {
      const line = make("div", "ln");
      line.dataset.line = String(at + 1);
      // How far the line is indented, so a line that wraps hangs under its own start.
      line.style.setProperty("--indent", String(indentOf(runs)));
      const number = make("span", "no", String(at + 1));
      number.setAttribute("aria-hidden", "true");
      const words = make("span", "tx");
      write(words, runs, false);
      line.append(number, words);
      return line;
    });
    pre.append(...lines);
    body.replaceChildren(pre);
    body.setAttribute("aria-label", named(path));
    body.scrollTop = 0;
    body.scrollLeft = 0;
    known = 0;
    seat = 0;
    placed = null;
    due = null;
    held = { from: 0, to: 0 };
    pick = null;
    shown = { path, text, pre, lines, lit: null };
    went = [];
    // The pick the view was given is worn again where its file is shown again.
    wear();
    // And so is the way walked: the lines of the stops already heard.
    trail();
    tell();
  }

  /** Mark the lines of the stops already heard, where the file on screen is the one they are in. */
  function trail() {
    for (const line of went) line.classList.remove("went");
    went = [];
    if (walked.path === null || walked.path !== shown.path) return;
    for (const { start, end } of walked.ranges) {
      for (let at = Math.max(1, start); at <= Math.min(end, shown.lines.length); at += 1) {
        shown.lines[at - 1].classList.add("went");
        went.push(shown.lines[at - 1]);
      }
    }
  }

  /**
   * A file that takes another's place comes in where it stands, from part of its ink to whole in even steps
   * of the page's own time: nothing travels, and the view is never blank. Where motion is not welcome it is
   * there at once.
   */
  function enter() {
    if (!shown.pre?.animate || calm()) return;
    fromFirstFrame([shown.pre.animate([{ opacity: DIM }, { opacity: 1 }], { duration: pace(node, "--dur").duration })]);
  }

  /**
   * While the code is scrolled sideways, the numbers of the lines in and near the view stay at its leading
   * edge. Only those: a browser may give each thing that is held a layer of its own, and a long file has
   * thousands of lines.
   */
  function hold() {
    const { lines } = shown;
    let from = 0;
    let to = 0;
    if (body.scrollLeft > 0 && lines.length > 0) {
      // The first line that reaches into the view.
      const low = Math.min(Math.floor(seatOf(body.scrollTop, lines.length, endOf)), lines.length - 1);
      from = Math.max(0, low - HELD_PAST);
      to = Math.min(lines.length, low + Math.ceil(body.clientHeight / lines[low].offsetHeight) + HELD_PAST);
    }
    if (from === held.from && to === held.to) return;
    for (let at = held.from; at < held.to; at += 1) if (at < from || at >= to) lines[at]?.classList.remove("held");
    for (let at = from; at < to; at += 1) if (at < held.from || at >= held.to) lines[at].classList.add("held");
    held = { from, to };
  }

  /** Put a sentence, or a banner, where the code goes. No file's lines are on screen after it. */
  function say(note) {
    unlight();
    mark(null);
    body.replaceChildren(note);
    body.setAttribute("aria-label", "Code");
    body.scrollTop = 0;
    known = 0;
    seat = 0;
    placed = null;
    due = null;
    held = { from: 0, to: 0 };
    shown = { path: null, text: null, pre: null, lines: [], lit: null };
    tell();
    cue();
  }

  function failed(path) {
    const banner = make("div", "banner caution");
    banner.setAttribute("role", "alert");
    const sign = make("span", "banner-mark", "✕");
    sign.setAttribute("aria-hidden", "true");
    const again = button("btn text small", "Try again", () => {
      // The button goes when the file is asked for again: the focus it held goes to the code.
      body.focus({ preventScroll: true });
      void view.show(wanted);
    });
    banner.append(sign, make("p", "", [`${named(path)} did not load.`, advice.failed?.()].filter(Boolean).join(" ")), again);
    say(banner);
  }

  function gone(path) {
    say(make("p", "fine code-note", `${named(path)} is no longer in this project. ${advice.gone?.() ?? "Pick another from the list."}`));
  }

  // ───────────── the lit lines ─────────────

  function unlight() {
    if (shown.lit) for (let at = shown.lit.start; at <= shown.lit.end; at += 1) shown.lines[at - 1].classList.remove("lit");
    startMark.remove();
    endMark.remove();
    shown.lit = null;
    node.classList.remove("has-lit");
    stale.hidden = true;
    litNote.textContent = "";
  }

  /**
   * Light `range`, or nothing. `how` says how the view gets to the lines: `glide` slides to lines that are
   * close by, `cut` shows them at once, and `stay` leaves the view where it is.
   */
  function light(range, about, how) {
    unlight();
    const first = range && shown.lines[range.start - 1];
    const last = range && shown.lines[range.end - 1];
    if (!first || !last) {
      if (shown.pre) shown.pre.style.paddingBottom = "";
      placed = null;
      if (range && shown.pre) {
        // The file no longer has these lines. Nothing is lit, so the file stays whole, and the row over it says why.
        const name = model();
        staleWords.textContent = `This file changed after ${name ? `${name} read it` : "it was read"}, so the lit lines may be off. Ask again for a fresh walkthrough.`;
        stale.hidden = false;
      }
      return cue();
    }
    for (let at = range.start; at <= range.end; at += 1) shown.lines[at - 1].classList.add("lit");
    first.prepend(startMark);
    last.append(endMark);
    shown.lit = range;
    node.classList.add("has-lit");
    litNote.textContent = `${capital(lineRange(range.start, range.end, " to "))} ${range.start === range.end ? "is" : "are"} lit${about ? `: ${about}` : ""}.`;
    if (how === "stay") cue();
    else place(range, how);
  }

  /**
   * Slide the code from where it was to where it now is, where motion is welcome: the whole way when that is
   * no farther than one screen, and from half a screen off on that side, as it shows, when it is farther: the
   * way is told, and the lines between are not. A slide that is under way goes on from where the code is drawn.
   */
  function glide(delta, room) {
    if (delta === 0 || !shown.pre?.animate || calm()) return;
    // How far the code is still drawn from where it stood before this slide: read as the new slide is made.
    const lag = matrixOf(getComputedStyle(shown.pre).transform)?.y ?? 0;
    for (const run of shown.pre.getAnimations?.() ?? []) run.cancel();
    const near = Math.abs(delta + lag) <= room;
    const from = near ? delta + lag : Math.sign(delta) * room * FAR;
    const step = pace(node, "--dur-step");
    const runs = [shown.pre.animate([{ transform: `translateY(${from}px)` }, { transform: "none" }], step)];
    if (!near) runs.push(shown.pre.animate([{ opacity: DIM }, { opacity: 1, offset: SHOWN }, { opacity: 1 }], { duration: step.duration }));
    fromFirstFrame(runs);
  }

  /**
   * Put the view's top edge on the top of line `at`, counted from 0. Under a page drawn larger a line stands a
   * fraction of a px from where its whole-px offset says, and the view's edge would show a sliver of the line
   * before: the edge is moved down onto the line it was put at.
   */
  function edge(at) {
    const line = shown.lines[at];
    body.scrollTop = line.offsetTop;
    const sliver = (line.getBoundingClientRect().top - body.getBoundingClientRect().top) / drawnBy(body) - body.clientTop;
    if (sliver > 0.05 && sliver < 2) body.scrollTop = line.offsetTop + Math.ceil(sliver);
  }

  /**
   * Put `range` in the upper part of the view, with a little of what comes before it. The lit lines are held
   * there when the view changes size, until the person scrolls; any other lines are where the person went, and
   * are left to them.
   *
   * @returns {boolean} whether the view had a size to put them in
   */
  function place(range, how) {
    const { pre, lines } = shown;
    const first = range && lines[range.start - 1];
    const last = range && lines[Math.min(range.end, lines.length) - 1];
    if (!first || !last) return true;
    const from = body.scrollTop;
    pre.style.paddingBottom = "";
    const room = body.clientHeight;
    // A view that is not laid out has nowhere to put them: it is put when it next has a size.
    if (room === 0) {
      placed = null;
      return false;
    }
    // Lines that fit sit a third of the spare room down, and never so low that their end is cut; lines taller
    // than the view start at its top.
    const spare = room - (last.offsetTop + last.offsetHeight - first.offsetTop);
    const least = roomsOf(gauge.offsetHeight).lead;
    const lead = spare <= 0 ? least : Math.min(spare, Math.max(least, spare / 3));
    // The view's top edge falls between two lines, never through one: over the lines stand as many whole
    // lines as that room holds. Where it holds every line before them, the file's own top is the edge.
    let at = range.start - 1;
    while (at > 0 && first.offsetTop - lines[at - 1].offsetTop <= lead) at -= 1;
    const top = at === 0 ? Math.max(0, first.offsetTop - lead) : lines[at].offsetTop;
    // Lines near a file's end sit in the upper part too: the file is given the room under it that this takes, and no more.
    const short = top - (body.scrollHeight - room);
    if (short > 0) pre.style.paddingBottom = `${parseFloat(getComputedStyle(pre).paddingBottom) + short}px`;
    body.scrollLeft = 0;
    if (at > 0) edge(at);
    else body.scrollTop = top;
    stand();
    placed = { width: body.clientWidth, height: room, moved: range !== shown.lit };
    if (how === "glide") glide(known - from, room);
    cue();
    return true;
  }

  /** Go where a target asked: back to the offset it gave, or to the lines it named. */
  function go(to) {
    if (typeof to.top === "number") {
      if (body.clientHeight === 0) return false;
      body.scrollTop = offsetOf(to.top, shown.lines.length, endOf);
      stand();
      placed = { width: body.clientWidth, height: body.clientHeight, moved: true };
      cue();
      return true;
    }
    return place(to.see, "cut");
  }

  /** Light a target's lines and put the view where the target asks. */
  function arrive(target, range, how) {
    const own = typeof target.top === "number" || Boolean(target.see);
    light(range, target.about ?? "", own ? "stay" : how);
    due = own && !go(target) ? { top: target.top, see: target.see } : null;
  }

  /** Which way the lit lines lie when part of them is out of sight, and what the button that leads to them says. */
  function aim() {
    const { lines, lit } = shown;
    const room = body.clientHeight;
    if (!lit || room === 0) return null;
    const { edge } = roomsOf(gauge.offsetHeight);
    const top = body.scrollTop;
    const bottom = top + room;
    const first = lines[lit.start - 1];
    const last = lines[lit.end - 1];
    const start = first.offsetTop;
    const end = last.offsetTop + last.offsetHeight;
    if (start >= bottom) return { to: "back", label: "Back to the lit lines ↓" };
    if (end <= top) return { to: "back", label: "Back to the lit lines ↑" };
    let below = 0;
    for (let at = lit.end; at >= lit.start; at -= 1) {
      const line = lines[at - 1];
      if (line.offsetTop + line.offsetHeight <= bottom + edge) break;
      below += 1;
    }
    if (below > 0) return { to: "more", label: `${below} more lit ${below === 1 ? "line" : "lines"} ↓` };
    return start < top - edge ? { to: "back", label: "Back to the lit lines ↑" } : null;
  }

  /** Work out, once a frame, whether a button that leads to the lit lines is needed, and what it says. */
  function cue() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const next = aim();
      if (cued === (next?.label ?? "")) return;
      cued = next?.label ?? "";
      onCue(next);
    });
  }

  function follow() {
    sized();
    const next = aim();
    if (!next) return;
    if (next.to === "back") return void place(shown.lit, "glide");
    // On to the lit lines below, keeping the last rows that were read in view. The person asked to read on, so
    // the view stays where this leaves it.
    const last = shown.lines[shown.lit.end - 1];
    const room = body.clientHeight;
    const from = body.scrollTop;
    const { lead } = roomsOf(gauge.offsetHeight);
    const to = Math.min(from + room - 2 * lead, last.offsetTop + last.offsetHeight - room + lead);
    // The view's top edge falls between two lines, never through one: on the top of the line that offset is
    // in. A line taller than the view would hold the edge where it stands: the view then goes on through it.
    const at = Math.min(Math.floor(seatOf(to, shown.lines.length, endOf)), shown.lines.length - 1);
    if (at > 0 && shown.lines[at].offsetTop > from) edge(at);
    else body.scrollTop = to;
    stand();
    if (placed) placed.moved = true;
    glide(known - from, room);
    cue();
  }

  body.addEventListener(
    "scroll",
    () => {
      // A scroll that comes as the code changes size is not where the view stands: the place it had is put back first.
      sized();
      // The view's own moves are known before their scroll event comes: any other move is the person's.
      // But for one that comes with another size of the view: a browser moves a view whose offset no longer
      // fits the size the page gave it (a window resized, the page's scale changed), and says so with a
      // scroll before the new size is observed. The observer that follows puts the lit lines back.
      const resizing = placed && (body.clientWidth !== placed.width || body.clientHeight !== placed.height);
      if (placed && !resizing && Math.abs(body.scrollTop - known) > 1) placed.moved = true;
      stand();
      hold();
      cue();
    },
    { passive: true },
  );

  // When the view changes size, the lit lines are put in their place again, unless the person has scrolled away
  // from it. A size that is the one they were placed at is the placing's own doing, and is left alone. A view
  // that had no size when it was asked to go somewhere goes there now.
  new ResizeObserver(() => {
    sized();
    if (due && body.clientHeight > 0) {
      const to = due;
      due = null;
      go(to);
    } else {
      const resized = placed && (body.clientWidth !== placed.width || body.clientHeight !== placed.height);
      if (shown.lit && (!placed || (resized && !placed.moved))) place(shown.lit, "cut");
      else cue();
    }
    hold();
  }).observe(body);
  new ResizeObserver(sized).observe(gauge);

  // ───────────── the picked lines ─────────────

  /** What the tools say about the pick. */
  function tell() {
    const one = pick !== null && pick.start === pick.end;
    pickWords.hidden = !pick;
    forgetButton.hidden = !pick;
    if (askButton) askButton.hidden = !pick;
    invite.hidden = pick !== null || shown.path === null;
    // Lines the person selected are said as that; a pick of another kind that the lines stand for says its own.
    const given = pick && worn?.note && worn.path === shown.path && worn.start === pick.start && worn.end === pick.end ? worn.note : "";
    pickWords.textContent = pick ? given || `${capital(lineRange(pick.start, pick.end))} selected` : "";
    forgetButton.setAttribute("aria-label", given ? "Forget this" : one ? "Forget this line" : "Forget these lines");
  }

  /**
   * Mark `lines` as the picked ones in the file on screen, or none with `null`. A `live` pick is one the
   * browser's selection draws.
   *
   * @returns {boolean} whether the marked lines changed
   */
  function mark(lines, live = false) {
    const was = pick;
    const next = lines && shown.path !== null ? { start: Math.max(1, lines.start), end: Math.min(shown.lines.length, lines.end) } : null;
    pick = next && next.start <= next.end ? { ...next, anchor: lines.anchor ?? next.start, live } : null;
    // While the selection draws the pick its wash is the selection's own, so the two are never laid over each other.
    node.classList.toggle("selecting", pick !== null && live);
    node.classList.toggle("has-pick", pick !== null);
    // Picking is the person's own move, as scrolling is. A pick brings in tools of its own (in the row, and by
    // the typed box), which change the code's room; the lit lines are not put in their place again for that, or
    // the lines would move under the pointer that is picking them.
    if (pick && placed) placed.moved = true;
    if (was?.start === pick?.start && was?.end === pick?.end) return false;
    const from = Math.min(was?.start ?? Infinity, pick?.start ?? Infinity);
    const to = Math.max(was?.end ?? 0, pick?.end ?? 0);
    for (let at = from; at <= to; at += 1) shown.lines[at - 1]?.classList.toggle("picked", pick !== null && at >= pick.start && at <= pick.end);
    tell();
    return true;
  }

  /** The person picked `lines` here, or let the picked ones go: the marks follow at once, and the pick's keeper is told. */
  function choose(lines, live = false) {
    if (!lines && selected()) document.getSelection().removeAllRanges();
    if (mark(lines, live)) onPick(pick ? { path: shown.path, start: pick.start, end: pick.end } : null);
  }

  /** Wear the pick the view was given, where the file on screen is the one it is in. */
  function wear() {
    const here = worn !== null && worn.path === shown.path;
    // Lines the browser's selection is drawing are left to it.
    if (here && pick?.live && pick.start === worn.start && pick.end === worn.end) return tell();
    if (!here && selected()) document.getSelection().removeAllRanges();
    if (!mark(here ? { start: worn.start, end: worn.end } : null)) tell();
  }

  /**
   * The line an end of the browser's selection is on. A selection that ends before a line's first character
   * does not take that line in, and one that starts after a line's last character starts on the next.
   */
  function lineAt(container, offset, ending) {
    const line = (container.nodeType === 1 ? container : container.parentElement)?.closest(".ln");
    if (!line) {
      // On what holds the lines: between two of them, or before or after them all.
      const before = container === shown.pre ? offset : container === body && offset > 0 ? shown.lines.length : 0;
      return ending ? before : before + 1;
    }
    const at = Number(line.dataset.line);
    const words = line.querySelector(".tx");
    const probe = document.createRange();
    if (ending) {
      probe.setStart(words, 0);
      probe.setEnd(container, offset);
      return probe.toString() === "" ? at - 1 : at;
    }
    probe.setEnd(words, words.childNodes.length);
    probe.setStart(container, offset);
    return probe.toString() === "" ? at + 1 : at;
  }

  /** The lines the browser's selection covers in this view, or `null` when it covers none here. */
  function selected() {
    const selection = document.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed || shown.path === null) return null;
    const range = selection.getRangeAt(0);
    if (!body.contains(range.startContainer) || !body.contains(range.endContainer)) return null;
    const start = lineAt(range.startContainer, range.startOffset, false);
    const end = lineAt(range.endContainer, range.endOffset, true);
    return start >= 1 && end >= start ? { start, end } : null;
  }

  document.addEventListener("selectionchange", () => {
    const lines = selected();
    if (lines) return choose(lines, true);
    if (!pick) return;
    // The selection closed up. Inside the code that is a plain click there, which lets the lines go; anywhere
    // else, as when the typed box takes the caret, the lines are kept.
    const selection = document.getSelection();
    const here = Boolean(selection) && selection.rangeCount > 0 && body.contains(selection.anchorNode);
    if (here && performance.now() - pressed > PRESS_MS) choose(null);
    else mark(pick, false);
  });

  body.addEventListener("pointerdown", (event) => {
    pointer = event.pointerType || "mouse";
  });
  // A press on a line number leaves the browser's selection as it is: the press sets the pick itself.
  body.addEventListener("mousedown", (event) => {
    if (event.target.closest(".no")) event.preventDefault();
  });
  // A line's number picks the line. Shift, or a second tap of a finger, takes the pick as far as that line; the
  // one picked line pressed again is let go.
  body.addEventListener("click", (event) => {
    const number = event.target.closest(".no");
    if (!number || shown.path === null) return;
    const at = Number(number.parentElement.dataset.line);
    const one = pick !== null && pick.start === pick.end;
    const further = pick !== null && at !== pick.anchor && (event.shiftKey || (pointer !== "mouse" && one && !pick.live));
    pressed = performance.now();
    if (selected()) document.getSelection().removeAllRanges();
    if (further) choose({ start: Math.min(pick.anchor, at), end: Math.max(pick.anchor, at), anchor: pick.anchor });
    else if (one && pick.start === at && !pick.live) choose(null);
    else choose({ start: at, end: at });
  });

  tell();

  const view = {
    node,
    tools,
    body,
    /**
     * Show `target.path`, with its lines `start` to `end` lit when given. A file already on screen is lit at
     * once and then read again, and drawn again if its text has changed.
     *
     * @param {Target} target
     */
    async show(target) {
      sized();
      const { path, start, end, text } = target;
      const mine = (asked += 1);
      const range = start ? { start, end: end ?? start } : null;
      wanted = target;
      // A file this page is not given is not asked for: the sentence for it stands in its place.
      const away = elsewhere(path);
      if (away) return say(make("p", "fine code-note", away));

      if (shown.path === path && (text === undefined || text === shown.text)) {
        arrive(target, range, "glide");
        if (text !== undefined) return;
        let fresh;
        try {
          fresh = await read(path);
        } catch {
          // The copy on screen stands until the file can be read again.
          return;
        }
        if (mine !== asked || fresh === shown.text) return;
        if (fresh === null) return gone(path);
        const top = body.scrollTop;
        fill(path, fresh);
        body.scrollTop = top;
        stand();
        return light(range, target.about ?? "", "cut");
      }

      if (shown.path === path) {
        // The same file from another copy of its text: drawn again where it stood.
        const top = body.scrollTop;
        fill(path, text);
        body.scrollTop = top;
        stand();
        return arrive(target, range, "cut");
      }

      // Another file. The last file's marks go at once, so no lines are lit under a name they do not belong
      // to; the last file's lines stand a moment longer, so a file that comes quickly is not flashed in over
      // a blank. The pick is not let go: it is worn again when its file is shown again.
      unlight();
      mark(null);
      shown = { ...shown, path: null };
      tell();
      cue();
      let got = text;
      if (got === undefined) {
        const slow = setTimeout(() => mine === asked && say(make("p", "fine code-note", `Loading ${named(path)}…`)), SLOW_MS);
        try {
          got = await read(path);
        } catch {
          got = undefined;
        }
        clearTimeout(slow);
        if (mine !== asked) return;
        if (got === undefined) return failed(path);
      }
      if (got === null) return gone(path);
      fill(path, got);
      arrive(target, range, "cut");
      if (target.fades) enter();
    },
    /** The file whose lines are on screen, or `null`. */
    get path() {
      return shown.path;
    },
    /** The lines lit in the file on screen, or `null`. */
    get lit() {
      return shown.lit;
    },
    /**
     * How far down the code is scrolled, in lines (`seatOf`). The view looks at the size it is set in first, so
     * the place it says is one it holds. A view that is not laid out has lost its place, and says 0.
     */
    get top() {
      sized();
      return body.clientHeight > 0 ? seatOf(body.scrollTop, shown.lines.length, endOf) : 0;
    },
    /** The lines the person picked in this view, by the browser's selection or kept from it, or `null`. */
    selection() {
      const lines = selected() ?? pick;
      return lines ? { start: lines.start, end: lines.end } : null;
    },
    /**
     * Give the view the pick to wear, or take it away with `null`. Lines of another file than the one on screen
     * are kept, and marked when that file is shown. `note` is what the tools say of lines that stand for a
     * pick of another kind (a stop's lines, the line a link is shown at).
     *
     * @param {(Lines & {path: string, note?: string})|null} lines
     */
    pick(lines) {
      worn = lines ? { path: lines.path, start: lines.start, end: lines.end, note: lines.note ?? "" } : null;
      wear();
    },
    reveal() {
      sized();
      if (shown.lit) place(shown.lit, "glide");
      else if (pick) place(pick, "glide");
    },
    settle() {
      sized();
      if (shown.lit && (!placed || Math.abs(body.scrollTop - known) > 1)) place(shown.lit, "cut");
      else cue();
    },
    follow,
    focus() {
      body.focus({ preventScroll: true });
    },
    /**
     * Give the view the lines of the stops already heard, in one file, to mark as the way walked: a file's own
     * are marked while it is on screen, and again when it is shown again.
     *
     * @param {string|null} path
     * @param {Lines[]} ranges
     */
    walked(path, ranges) {
      walked = { path, ranges };
      trail();
    },
    /**
     * Where what the view shows stands, for whoever moves the board: the first and the last of the lit lines,
     * or with none of the picked ones; `null` with neither, or with no file's lines on screen.
     *
     * @returns {{first: HTMLElement, last: HTMLElement}|null}
     */
    marked() {
      const lines = shown.lit ?? pick;
      const [first, last] = lines ? [shown.lines[lines.start - 1], shown.lines[lines.end - 1]] : [];
      return first && last ? { first, last } : null;
    },
    /**
     * Runs `act` with the lines drawn where they come to rest, though they slide: for whoever measures where
     * they stand while the slide goes on. Nothing of that moment is drawn: the slide is covered for the length
     * of the call, in one task, and goes on as it was.
     *
     * @template T
     * @param {() => T} act
     * @returns {T}
     */
    rested(act) {
      if (!shown.pre?.animate || (shown.pre.getAnimations?.() ?? []).length === 0) return act();
      const cover = shown.pre.animate([{ transform: "none" }, { transform: "none" }], { duration: 1, fill: "both" });
      try {
        return act();
      } finally {
        cover.cancel();
      }
    },
    /** The view's own slide ends where it stands: for a view that comes on screen, which nobody saw where it slid from. */
    still() {
      for (const run of shown.pre?.getAnimations?.() ?? []) run.cancel();
    },
  };
  return view;
}
