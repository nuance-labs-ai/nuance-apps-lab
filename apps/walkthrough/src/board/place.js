/**
 * The place: the one view of the project on the board, seen from three
 * altitudes. The Map shows the project's parts in their areas and the links
 * between them, the Flow one walkthrough as a chart of its stops, the Code
 * the files and a file's lines. One place serves the Project tab, every
 * walkthrough's tab and every draft's; a walkthrough is laid on it as a
 * trace.
 *
 * Where the place stands (the altitude, the pick, each tab's view, who has
 * the board) is kept by `bearings.js`, which draws nothing. This module
 * draws it: the row over the pane, with the altitude control and the marks
 * its segments wear, the words for where the subject is (the project's name
 * among them, which is the way to another project where one may be opened)
 * and the altitude's tools; the pane, which keeps the three levels alive and
 * shows one, or two while a move from one to another lasts; the cue to what
 * is out of sight; and, under the pane, the card under the map or a
 * walkthrough's stop and its foot. It draws no level itself: it hands the
 * level on screen a `View`, and a level that does not show is never asked to
 * draw. A level whose diagram the person can draw larger has a control for
 * that (`zoom.js`), and the place says where it stands: first among the
 * level's tools, or over the pane's lower left corner on a narrow board.
 *
 * A move from one level to another says where what arrives came from
 * (`thread.js`): the lower of the two is a sheet that opens out of the block
 * of the higher one that it belongs to (a part's card, a step) and closes
 * back into it, whoever made the move. The place asks the two levels where
 * the move's subject stands in each: in the level that is left before
 * anything changes, and in the one that arrives once it has drawn. Where
 * either has no answer nothing came out of anything, and the one level
 * goes before the other comes. The level that leaves keeps the box it had
 * until it is gone, whatever the pane's height does under a card that
 * comes or goes; and where the board's edge changes the pane's height in
 * the task that makes the move, the box it had before that (`steady`).
 *
 * Her stop in a file of another part, with the Code in front before and
 * after, goes by way of the map: the Code closes into the part it leaves,
 * the map is seen with her path's link, and the Code opens out of the part
 * it comes to. For that the Map is drawn under the Code, and once before,
 * out of sight, where it has no picture for the pane yet: the one case in
 * which a level that is not in front draws.
 *
 * A level may look for something by itself when it is asked to (`seek`:
 * the Map, for the part the model read last). The place has it look once
 * for all that is asked in a task, and only at rest and on screen, so that
 * nothing a move was measured from is scrolled away under it; and it keeps
 * where the Map stood before it first looked, to give that back (`unseek`).
 */
import { calm, pace } from "../motion.js";
import { drawnBy } from "../pagescale.js";
import { createSegmented } from "../segmented.js";
import { ALTITUDES, createBearings, whereOf } from "./bearings.js";
import { WAY, createThread } from "./thread.js";

/** @typedef {import("../guide.js").Walk} Walk */
/** @typedef {import("../brain/ask.js").Showing} Showing */

/**
 * @typedef {"map"|"flow"|"code"} Altitude
 *
 * @typedef {{kind: "part", id: string} | {kind: "link", from: string, to: string}
 *   | {kind: "stop", walk: string, stop: number} | {kind: "lines", path: string, start: number, end: number, at?: "before"|"now"}} Pick
 *   the one thing the person pointed at for their next question: a part or a link, by the ids the map gives
 *   its parts; a stop, by its walkthrough's id and its number, from 1; or lines of a file
 *
 * @typedef {{part: string|null, file: string|null, lines: {start: number, end: number}|null}} Spot the
 *   person's own place on a tab: the part they went into, the file they are on, and the lines they went to
 *   there
 *
 * @typedef {import("../map.js").Standing & {pending?: boolean}} Standing how the map in force stands, as the
 *   map's store says it (whether a model drew it, whether it was made from the code as it is now, whether a
 *   drawing is under way and whose, and how the last one failed), and `pending`, which the page adds: a press
 *   for a drawing is being kept until the questions are done. The place hands it to the levels as it was given
 *
 * @typedef {ReturnType<typeof import("../map/flow.js").traceOf>} Trace a walkthrough placed on the map in
 *   force: each part's stops and state, each link's, each step's and each move's
 *
 * @typedef {ReturnType<typeof import("./walk.js").createFoot>} Foot what stands under the pane with a
 *   walkthrough: the stop's card and the foot
 */

/**
 * @typedef {object} View what a level is asked to draw
 * @property {Altitude} altitude
 * @property {import("../brain/map.js").ProjectMap|null} map the map in force
 * @property {Standing} standing
 * @property {Walk|null} walk the walkthrough laid on; `null` on the Project tab
 * @property {{title: string, labels: string[]}|null} draft a walkthrough being made, laid on
 * @property {Walk[]} walks every walkthrough on the board, for the Flow page
 * @property {number} at the walkthrough's stop, from 0
 * @property {string} phase the guide's phase for it, or `apart` for a walkthrough the guide is not on
 * @property {boolean} taken whether the person has the board on this tab
 * @property {"persona"|"person"|null} driver who drives the board while the walkthrough plays: the persona
 *   while the board follows her, the person once they have it; `null` while nothing plays
 * @property {"persona"|"person"} lens whose the altitude is: the persona's on a walkthrough's tab, where each
 *   stop she plays takes the pane to the altitude that suits it, until the person chooses an altitude there;
 *   the person's from then on, and wherever no walkthrough is laid on
 * @property {Altitude|null} hers the altitude the persona's stop would be shown at, while she plays the
 *   walkthrough laid on, the board follows her and the person watches from another altitude of their choosing:
 *   the way back to her view, for the altitude control to mark. `null` at any other time
 * @property {Spot} spot the person's place on this tab; nowhere while the board follows a walkthrough
 * @property {Pick|null} pick
 * @property {boolean} afar whether the pick was made from afar: on a phone or a tablet that shows this board.
 *   It is marked where it stands, and is not where the person is on this screen
 * @property {Trace|null} trace from `traceOf`, with a walkthrough laid on: the levels read each stop's state
 *   from it and work none out for themselves. With no map its parts and links are empty
 * @property {boolean} live whether a call is on
 * @property {string|null} why why the guide paused the walkthrough laid on, while it is paused
 * @property {boolean} elsewhere whether the guide is playing another walkthrough than the one laid on
 * @property {{walk: Walk|null, at: number, phase: string, why: string|null}} guide what the guide is doing,
 *   whichever walkthrough it is on
 * @property {Set<number>} heard the stops of the walkthrough laid on that the guide moved on from, from 0
 * @property {{file: string|null, part: string|null, lit: {start: number, end: number}|null,
 *   see: {start: number, end: number}|null, marked: {start: number, end: number, note: string}|null,
 *   top: number|undefined}} code what the Code altitude shows (`codeOf` in `bearings.js`), and how far the
 *   person's file was scrolled when it left the screen, as the Code level counts it
 * @property {string} persona the persona's name
 * @property {string} model the model's name as the page shows it; empty while it names none
 * @property {{name: string, files: number, more?: number, atLeast?: boolean}} project the code's own name, how
 *   many of its files are listed, and how many it has past those
 * @property {boolean} asking whether a question is at work or waiting
 */

/**
 * @typedef {object} Level one altitude's drawing: the Map, the Flow or the Code
 * @property {HTMLElement} node
 * @property {HTMLElement[]} tools its tools for the place's row
 * @property {(view: View, how?: {arriving: boolean}) => void} show draws the view, changing only what changed;
 *   `arriving` says the level has just come on screen, and is about to be moved into place as a whole
 * @property {() => void} reveal brings what is in play or picked into sight
 * @property {() => HTMLElement} focusTarget where the keyboard lands on arriving
 * @property {(tell: (cue: {label: string}|null) => void) => void} [onCue] for a level that works out its own
 *   cue to what is out of sight: `tell` is given what the cue says, or `null` when nothing is out of sight
 * @property {() => void} [follow] what a press on such a cue does; without it the press is `reveal`
 * @property {(tell: () => void) => void} [onDrawn] for a level that draws late (a file that has to be
 *   read): `tell` is called once what it was asked for is on screen
 * @property {() => HTMLElement|null} [inPlay] the element of what is in play at this level (the part, the cell
 *   or the step of the stop in play), for the cue to what is out of sight; without it the place looks for a
 *   `button[data-state="current"]` inside the level
 * @property {string|null} [path] the file whose lines the Code level has on screen
 * @property {import("./zoom.js").Zoom} [zoom] for a level whose diagram the person can draw larger and smaller:
 *   the zoom, whose control the place stands
 * @property {(tell: (text: string) => void) => void} [onSaid] for a level that has a sentence for the board's
 *   status line (the size its diagram was stepped to): `tell` is given the sentence
 * @property {(subject: Subject) => import("./thread.js").Anchor|null} [anchor] where the subject of a move
 *   stands at this level, for the move to come out of it or go back into it: the Map a part's card, the Flow
 *   a stop's step, the Code the lines it shows of it. Without it, and where it has no answer, nothing travels
 * @property {(how?: {fresh?: boolean}) => void} [still] the level is about to be measured and moved as a
 *   whole: a mark that travels inside it is dropped, and what it would do on hearing of its pane's size, a
 *   frame from now and in the middle of the move, it does now. What slides inside it goes on, and its anchor
 *   says where that comes to rest; but in a level that has just come into the pane (`fresh`), which nobody
 *   saw where it slid from, it ends where it stands
 * @property {(timing?: {delay?: number, duration?: number, from?: string|null}) => void} [hop] for the Map
 *   level: her stop has come to its part from another, and the level says the way between the two, setting
 *   off after `delay` milliseconds and taking `duration`; from the part named `from`, where the board has
 *   just left a file of that part for her stop
 * @property {(state: {now: string|null, before: string[], seek: string|null}) => void} [reading] for a level
 *   that marks the parts the model is reading: the one it is on, the ones before it, and the one of them the
 *   level is to look for by itself (`seek`), or none
 * @property {() => void} [seek] for such a level: brings the part it was told to look for into sight
 *   (`reading`), and does nothing while it was told of none
 * @property {() => void} [fit] for a level whose picture takes long to lay out for a pane of another size:
 *   the picture for the pane as it now is is worked out and kept, and nothing is drawn. The place asks as
 *   the level is taken off the pane, and of the Map as it makes it ready out of sight
 * @property {(view: View) => boolean} [fits] for the Map level: whether showing it the view would lay
 *   nothing out in the box it now has
 * @property {() => (() => void)} [standing] for the Map level: where its own scroll stands, as the way to put
 *   it back there once the level has been shown under another and scrolled for that alone
 */

/**
 * @typedef {{part: string|null, stop: number|null}} Subject what a move between two levels is about: the part
 *   and the stop (from 0) that the lower of the two levels shows
 */

/**
 * @typedef {{kind: "project"} | {kind: "walk", walk: Walk}
 *   | {kind: "draft", call: string, draft: {title: string, labels: string[]}}} Laid what a tab lays on the
 *   place: nothing, a walkthrough, or one that is still being made, by the call that makes it
 *
 * @typedef {{part: string} | {link: {from: string, to: string}} | {stop: number}
 *   | {file: string, lines?: {start: number, end: number}}} Target where to go: a part or a link of the map, by
 *   the parts' ids; a stop of the walkthrough laid on, by its number, from 1 as a pick's is; or a file, and
 *   lines in it
 *
 * @typedef {"person"|"persona"|"page"} Mover whose move a change of the pane is. The person's takes the board
 *   where it goes somewhere; where it changes the altitude it makes the altitude theirs, or gives it back to
 *   the persona when it is the altitude her stop would be shown at. The persona's moves the pane only while
 *   the board follows her and the altitude is hers; the page's own (a tab that comes forward at the altitude
 *   that shows what arrived) is nobody's press
 *
 * @typedef {object} Place
 * @property {HTMLElement} node the place, for the board's surface
 * @property {(tab: Laid) => void} lay shows the place as a tab has it: that tab's view, at the altitude the
 *   place is at
 * @property {(state: {walk: Walk|null, at: number, phase: string, why: string|null}) => void} guided the guide
 *   changed what it is doing; a stop it moved on from while it was explained or read is kept as heard
 * @property {(to: Altitude|"up"|"down", by?: Mover) => boolean} turn changes the altitude; `up` and `down` go
 *   one altitude, to the nearest that has something of this subject, and down goes into a pick that is in the
 *   pane. The person's own change never takes the board; it makes the altitude theirs, unless it is the one
 *   the walkthrough's stop would be shown at, which gives the altitude back to the persona. Answers whether
 *   the pane moved
 * @property {(target: Target, by?: Mover) => boolean} go goes down to the code at `target`: into a part, to
 *   the place where a link is shown, to a stop's lines, or to a file
 * @property {(next: Pick|null, by?: "person"|"page"|"hand") => void} pick points at `next`, or lets the pick go
 *   with `null`; the page's own change (a question took the pick, or gave it back) is nobody's press, and a
 *   pick made from afar (`hand`: on a phone or a tablet that shows this board) takes no board here
 * @property {() => boolean} take the person takes the board on the walkthrough's tab
 * @property {(afresh?: boolean) => boolean} handBack the board follows the walkthrough again: from the altitude
 *   the person chose to watch it from, or with the altitude the persona's, at the one its stop is shown at.
 *   `afresh` is for a walkthrough taken up from a stop that was asked for: the altitude is the persona's to
 *   choose again
 * @property {(map: import("../brain/map.js").ProjectMap|null, standing: Standing) => void} setMap the map in
 *   force changed
 * @property {(walk: Walk) => void} forget none of `walk`'s stops is heard: it starts over
 * @property {(walk: Walk) => {heard: number[], ended: boolean}} progress how far `walk` has been played: the
 *   stops heard, and whether it was played out
 * @property {(walk: Walk, said: {heard: number[], ended: boolean}) => void} recall takes how far `walk` has
 *   been played as the board that plays it says
 * @property {() => Showing|null} showing what is in front of the person, for a question to carry
 * @property {() => Showing|null} rests where the person is, for the persona to be told: as `showing`, but
 *   for a pick that is not in the pane at the altitude the place is at, or was made on another tab
 * @property {() => {altitude: Altitude, tab: Laid, taken: boolean, driver: "persona"|"person"|null,
 *   lens: "persona"|"person", pick: Pick|null, spot: Spot}} state where the place stands now
 * @property {(act: () => void) => void} pressed runs a press on the page that moves the guide, so a stop the
 *   guide leaves by it is not taken for one the persona led in to
 * @property {(act: () => void) => void} once runs several of the place's moves as one: the pane is drawn once,
 *   when the last is made, and moves from what was on screen to where they leave it. For whoever lays a tab
 *   on and has it seen from another altitude in one go: the level that was on screen is then never shown
 *   the tab it gives way to
 * @property {(act: () => void) => void} steady runs something that may change the pane's size from outside
 *   the place (a strip that goes from the board's edge) and move the pane in the same task: the level on
 *   screen keeps the box it has until the move that leaves it is over, and hears of no new size while it is
 *   still seen. With no such move it has the pane's own box again as `act` ends
 * @property {() => boolean} touch the person changed how the pane is drawn without going anywhere (the map
 *   as a list, the files in the code's place): while the persona drives, that takes the board
 * @property {() => boolean} close the person closed the file open on the Project tab
 * @property {(live: boolean) => void} setLive whether a call is on
 * @property {(walks: Walk[]) => void} setWalks every walkthrough on the board
 * @property {(asking: boolean) => void} setAsking whether a question is at work or waiting
 * @property {() => void} news marks the Map segment as holding something new, until the map is shown
 * @property {() => void} redraw draws the place again: a name it writes changed
 * @property {() => void} seek has the level in front bring into sight what it looks for by itself (`Level.seek`),
 *   once for all that is asked in one task: when the task is over where the pane is at rest, and once it
 *   rests where it moves, so that nothing a move was measured from is scrolled away under it; a place that
 *   is out of sight looks once it is on screen. Where the level stood before it first looked is kept, to be
 *   given back
 * @property {(keep?: boolean) => void} unseek the level is to look for nothing more by itself, and a look
 *   that was owed is not made. What it scrolled while it looked was for that alone, and is given back: the
 *   Map is where it stood before if it is still in front, and is found there the next time it comes if it
 *   is not. With `keep`, what is on screen stays as it is: it is somebody's now
 * @property {() => HTMLElement} focus gives the keyboard's focus to the altitude control: to the segment of the
 *   altitude the place is at, which it answers
 * @property {() => boolean} keyed whether the keyboard's focus is on the altitude control
 * @property {{busy: () => boolean, settle: () => void}} motion for a script that needs the page at rest:
 *   whether anything on the pane moves, and the way to end every move at once, each where it was going
 */

/** How much of a thing may lie past its scroller's edge before it counts as out of sight, in pixels. */
const EDGE = 6;
/** Under this width a board is narrow: the cue and a diagram's size control float over the pane's lower corners. */
const NARROW = 600;
/** How far a sheet has closed, as a share of its time, when what it uncovers has something of its own to show. */
const UNCOVERED = 0.4;
/** How many places were made: each names its own elements, for a segment to be described by one of them. */
let places = 0;

const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
/** Write `text` into `node` only when it differs, so nothing that reads the page hears the same words again. */
const put = (node, text) => {
  if (node.textContent !== text) node.textContent = text;
};
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/** The mark of a name that opens something under it: a small chevron, drawn, with no word to read. */
function chevron() {
  const space = "http://www.w3.org/2000/svg";
  const mark = document.createElementNS(space, "svg");
  mark.setAttribute("class", "where-open-mark");
  mark.setAttribute("viewBox", "0 0 12 12");
  mark.setAttribute("aria-hidden", "true");
  const line = document.createElementNS(space, "path");
  line.setAttribute("d", "M3 4.5l3 3 3-3");
  mark.append(line);
  return mark;
}

/**
 * What a move between two levels is about, read from the view that the lower of the two (`sheet`) shows. In
 * the Code that is the part its file is in, and the stop whose lines it shows: the stop in play where its
 * lines are lit, the stop the person picked and went down into where those lines wear its mark, and the stop
 * in play again while the board follows a stop on a part. On the Flow it is the stop the chart brings into
 * sight (the person's own picked stop once they have the board, else the stop in play) and that stop's part.
 *
 * @param {View|null} view
 * @param {Altitude} sheet
 * @returns {Subject}
 */
export function subjectOf(view, sheet) {
  if (!view) return { part: null, stop: null };
  const { walk, pick, code } = view;
  const picked = walk && pick?.kind === "stop" && pick.walk === walk.id ? pick.stop - 1 : null;
  if (sheet === "code") {
    const marks = picked !== null && code.marked !== null && walk.stops[picked]?.path === code.file;
    return { part: code.part ?? null, stop: !walk ? null : code.lit ? view.at : marks ? picked : view.taken ? null : view.at };
  }
  const stop = !walk ? null : view.taken && picked !== null ? picked : view.at;
  return { part: stop === null ? null : (view.trace?.places?.[stop] ?? null), stop };
}

/**
 * What stands under the pane, by name, as the place says it on itself (`data-under`). On the Project tab, at
 * the map: the card under the map (`about`). With a walkthrough, at every altitude: the stop's card
 * (`telling`), or the card under the map in its place while a part or a link is picked at the map, and then
 * the foot (`foot`). A part or a link pointed at from afar is marked where it stands and has no card here
 * while the board follows the walkthrough: the stop's card stays, and the screen it was pointed at on has
 * the card of what was pointed at.
 *
 * @param {Pick<View, "altitude"|"walk"|"pick"|"afar"|"taken">} view
 * @returns {string} the names, with a space between them: "", "about", "telling foot" or "about foot"
 */
export function underOf(view) {
  const pointed = (view.pick?.kind === "part" || view.pick?.kind === "link") && !(view.afar && view.walk && !view.taken);
  const about = view.altitude === "map" && (!view.walk || pointed);
  return [about ? "about" : "", view.walk && !about ? "telling" : "", view.walk ? "foot" : ""].filter(Boolean).join(" ");
}

/**
 * @param {object} options
 * @param {{map: Level, flow: Level, code: Level}} options.levels the three levels; the place keeps all three
 *   alive and shows one, or two while a move from one to another lasts
 * @param {HTMLElement} options.card the card under the map, from the atlas
 * @param {Foot} options.foot the stop's card and the foot, under the pane with a walkthrough
 * @param {() => string} [options.personaName]
 * @param {() => string} [options.modelName] the model's name as the page shows it; empty while it names none
 * @param {() => {name: string, files: number, more?: number, atLeast?: boolean}} [options.project] the code's
 *   own name, how many of its files are listed, and how many it has past those
 * @param {() => boolean} [options.opens] whether another project may be opened from here now: the project's
 *   name in the row is then a button, on the Project tab
 * @param {(control: HTMLElement) => void} [options.onOpen] the person pressed the project's name: `control`
 *   is the button, for the focus to come back to
 * @param {(showing: Showing|null) => void} [options.onShowing] what the board shows changed, the altitude it
 *   is shown from, or where the person is (`rests`), as when a file they went to has come on screen
 * @param {(pick: Pick|null) => void} [options.onPick] the pick changed
 * @param {(who: "persona"|"person"|null, taken: boolean) => void} [options.onDriver] who drives the board
 *   changed, whether the person has it, or whose the altitude is
 * @param {(text: string) => void} [options.onSay] a sentence for the board's status line
 * @param {boolean} [options.apart] the place is on a board apart from the call (`bearings.js`)
 * @returns {Place}
 */
export function createPlace({
  levels,
  card,
  foot,
  apart = false,
  personaName = () => "",
  modelName = () => "",
  project = () => ({ name: "", files: 0 }),
  opens = () => false,
  onOpen = () => {},
  onShowing = () => {},
  onPick = () => {},
  onDriver = () => {},
  onSay = () => {},
}) {
  // ───────────── the row ─────────────

  const control = make("div", "segmented small altitude");
  control.setAttribute("role", "radiogroup");
  control.setAttribute("aria-label", "Altitude");
  const id = (places += 1);
  // A segment's mark is a dot for the eye, and its words are the segment's description: its name stays the
  // altitude's own ("Map"), which is what a script, or a person who asks for it by voice, presses it by.
  /** The mark the Map segment wears while it holds a map nobody has looked at. */
  const fresh = make("span", "pane-news");
  fresh.hidden = true;
  const dot = make("span", "dot on");
  dot.setAttribute("aria-hidden", "true");
  fresh.append(dot);
  const freshWords = make("span", "", "New map");
  /**
   * The mark of the persona's view, on the segment her stop would be shown at while the person watches from
   * another: choosing that segment gives the view back to her. It is no control of its own.
   */
  const hers = make("span", "dot persona-view");
  hers.setAttribute("aria-hidden", "true");
  hers.hidden = true;
  const hersWords = make("span");
  for (const [words, name] of [[freshWords, "new"], [hersWords, "hers"]]) {
    words.id = `altitude-${name}-${id}`;
    words.hidden = true;
  }
  const radios = Object.fromEntries(
    ALTITUDES.map((altitude) => {
      const radio = make("button", "", capital(altitude));
      radio.type = "button";
      radio.setAttribute("role", "radio");
      radio.setAttribute("aria-checked", String(altitude === "code"));
      radio.dataset.altitude = altitude;
      return [altitude, radio];
    }),
  );
  radios.map.append(fresh);
  control.append(...Object.values(radios));

  const whereName = make("span", "where-name");
  const whereMore = make("span", "where-more");
  // Where another project may be opened, the project's name is the button that leads to it: the same words,
  // with a mark that says they open something. It heads the row on the Project tab whatever the row then
  // names: in place of the name where that is the project's own, and before a part's or a file's.
  const openName = make("span", "where-name");
  const whereOpen = make("button", "where-open");
  whereOpen.type = "button";
  whereOpen.hidden = true;
  whereOpen.setAttribute("aria-haspopup", "dialog");
  whereOpen.setAttribute("aria-expanded", "false");
  whereOpen.append(openName, chevron());
  whereOpen.addEventListener("click", () => onOpen(whereOpen));
  const where = make("p", "where");
  where.append(whereOpen, whereName, whereMore);

  /**
   * Each altitude's tools stand in a group of their own, so a tool is never moved: moving it would take the
   * focus from it. A diagram's size control is the first of them on a board with the room.
   */
  const toolsOf = Object.fromEntries(
    ALTITUDES.map((altitude) => {
      const group = make("div", "place-tools-of");
      group.dataset.level = altitude;
      group.append(...(levels[altitude].zoom ? [levels[altitude].zoom.control] : []), ...levels[altitude].tools);
      return [altitude, group];
    }),
  );
  const cue = make("button", "btn text small cue");
  cue.type = "button";
  cue.hidden = true;
  const tools = make("div", "place-tools");
  tools.append(...Object.values(toolsOf), cue);

  const row = make("div", "place-row");
  row.append(control, where, tools);
  row.append(freshWords, hersWords);

  // ───────────── the pane ─────────────

  const wrappers = Object.fromEntries(
    ALTITUDES.map((altitude) => {
      const wrapper = make("div", "level");
      wrapper.dataset.level = altitude;
      wrapper.hidden = altitude !== "code";
      wrapper.append(levels[altitude].node);
      return [altitude, wrapper];
    }),
  );
  const pane = make("div", "place-pane");
  pane.append(...Object.values(wrappers));

  // What stands under the pane is said on the place itself (`data-under`), and the stylesheet draws only what
  // is named there: the card, the stop's card and the foot are other modules' to fill, and none of them can
  // show itself where the place has not put it.
  const node = make("div", "place");
  node.dataset.under = "";
  node.append(row, pane, card, foot.card, foot.foot);

  // ───────────── what is kept ─────────────

  const bearings = createBearings({
    apart,
    personaName,
    top: () => levels.code.top,
    onChange: changed,
  });

  /** The levels as a stack, the Map under the Flow under the Code, and the moves between them that say where a thing came from. */
  const thread = createThread({ pane, wrappers, order: ALTITUDES, onLeft: left, onRest: rested });

  /** The altitude whose level is on screen. */
  let shown = "code";
  /** Whether a question is at work or waiting, for a level that says so. */
  let asking = false;
  /** What the page was last told the board shows, where the person is, who has it and what is picked, to tell it only of a change. */
  const told = { showing: '["code",null]', rests: "null", pick: "null", driver: "null false person" };
  /** Each level's scrolled elements and where each was last seen: a level that leaves the screen loses its scroll. */
  const scrolls = Object.fromEntries(ALTITUDES.map((altitude) => [altitude, new Map()]));
  /**
   * What the Code is still owed while her stop goes by way of the map: the view it has yet to be shown is
   * the newest one, and `reveal` says whether its lines are then to be brought into sight. `null` with
   * nothing owed.
   */
  let debt = null;
  /** Whether her stop is on its way over the map: from when the way sets off until a move takes it over, or nothing moves. */
  let crossing = false;
  /** Whether the level in front is still to bring into sight what it looks for by itself: asked in the task under way, or while the pane moved. */
  let seeking = false;
  /**
   * Where the Map stood before it first looked for something by itself, while what it scrolled since is for
   * that alone: the way to put its scroll back there, and where the place had kept it. `null` at any other time.
   */
  let lent = null;
  /**
   * The way to put the Map's own scroll back where it stood before the Map was shown under the Code for a way
   * over it; `null` when it was not, and once the Map is in front, where it keeps the scroll it shows.
   */
  let stood = null;
  /**
   * The level that was on screen when a move was made in the task under way, and how tall the pane then was:
   * nothing of that move has been seen yet, so a second one in the same task sets off from there. `null`
   * once the task is over.
   */
  let unseen = null;
  /**
   * How tall the pane was before something outside the place changed its size, while the level on screen is
   * held at that (`steady`): a move made meanwhile sets off from there. `null` at any other time.
   */
  let steadied = null;
  /** What the Map was last made ready for, out of sight, and whether that is about to be looked at again. */
  let warmed = { map: null, width: 0, height: 0, live: false };
  let warming = false;
  /** What the place's moves did while several are made as one (`once`), to be drawn together; `null` at any other time. */
  let joined = null;
  /** What the Code level's own cue last said: a level that works out none of its own is given one here. */
  let own = null;
  /** The view that was last drawn. */
  let last = null;
  let frame = 0;

  // ───────────── the move between two levels ─────────────

  /** Whether the pane can move at all: motion is welcome, and the levels can be animated. */
  const moves = () => !calm() && typeof wrappers.code.animate === "function";

  /** An element is left with no `style` of the place's: one that was written and taken back leaves the attribute empty. */
  const bare = (wrapper) => {
    if (wrapper.getAttribute("style") === "") wrapper.removeAttribute("style");
  };

  /**
   * A level that leaves keeps the box it had until it is gone: the pane changes height where a card under
   * it comes or goes, and may change width under a window that is resized or a tablet that is turned, and
   * nothing in the level hears of a new size while it is still seen.
   *
   * @param {Altitude} altitude
   * @param {number} tall the pane's height before anything changed, in the page's own px
   */
  function hold(altitude, tall) {
    const wide = pane.clientWidth;
    if (tall > 0 && wide > 0) Object.assign(wrappers[altitude].style, { width: `${wide}px`, height: `${tall}px`, right: "auto", bottom: "auto" });
  }

  /** A level that arrives, or is gone, has the pane's own box again. */
  function release(altitude) {
    const wrapper = wrappers[altitude];
    if (!wrapper.style.height && !wrapper.style.bottom) return;
    wrapper.style.width = wrapper.style.height = wrapper.style.right = wrapper.style.bottom = "";
    bare(wrapper);
  }

  /**
   * A level that left is about to be taken off the pane. The keyboard may have come into it while it left (a
   * Tab in the middle of the move): the focus goes to the level in front, or to the altitude control, and
   * never falls to the page with what is hidden. The level has the pane's own box again, and where laying it
   * out takes long it works its picture out for the pane as it now is, so that it has that done when it is
   * next asked for.
   */
  function left(altitude) {
    const held = document.activeElement;
    if (held && held !== document.body && wrappers[altitude].contains(held)) ((altitude === shown ? null : levels[shown].focusTarget()) ?? segmented.picked()).focus({ preventScroll: true });
    if (altitude === "map") unscroll();
    release(altitude);
    levels[altitude].fit?.();
  }

  /**
   * The Map that was scrolled under the Code, for a way over it, is put back where it stood: its next
   * arrival in front brings her stop into sight from where a page that cuts would.
   */
  function unscroll() {
    stood?.();
    stood = null;
  }

  /**
   * The level in front brings into sight what it looks for by itself, where that is owed, the pane is at
   * rest and it is on screen: a board that is out of sight has no pane to look in, and looks once it has
   * one. Where the Map stands as it first does so is kept: what it scrolls from here is not the person's.
   */
  function sought() {
    if (!seeking || thread.busy() || pane.clientHeight === 0) return;
    seeking = false;
    if (shown === "map" && typeof levels.map.seek === "function") lent ??= { put: levels.map.standing?.() ?? (() => {}), kept: [...scrolls.map] };
    levels[shown].seek?.();
  }

  /** Nothing moves any more: what the level was to look for is looked for, the cue is worked out for the level as it stands, and the Map is made ready. */
  function rested() {
    crossing = false;
    sought();
    watch();
    warm();
  }

  /** The Code is shown the view it was owed: its box, its file, its seat and its list, all of it unseen. */
  function pay() {
    if (!debt) return;
    const { reveal } = debt;
    debt = null;
    release("code");
    // A level measures itself as it draws: it is drawn at rest for as long, wherever its flight has it.
    thread.rested("code", () => {
      levels.code.show(last, { arriving: true });
      if (reveal) levels.code.reveal();
    });
  }

  /**
   * Her stop went from a file of one part to a file of another while the Code stays in front: it goes by way
   * of the map. The Map is drawn under the Code, as her stop has it; the Code closes into the card of the
   * part it leaves with the last file still on it, is shown its new view once it is closed, and opens out of
   * the card of the part it comes to, while a dot runs her path's link between the two.
   *
   * @param {View} was the view the Code shows
   * @param {View} view the view it is owed
   * @param {import("./thread.js").Box|null} lines where the Code shows the subject it leaves, measured before
   *   anything changed
   * @param {boolean} reveal whether the Code's lines are to be brought into sight once it is shown the view
   * @returns {boolean} whether there was a way over the map: it is laid out for this pane as a picture, and
   *   both parts have a card on it
   */
  function across(was, view, lines, reveal) {
    const map = levels.map;
    const came = wrappers.map.hidden;
    if (came) {
      wrappers.map.hidden = false;
      comeBack("map");
    }
    const [gone, next] = [subjectOf(was, "code"), subjectOf(view, "code")];
    const ready = Boolean(lines) && map.fits?.(view) === true;
    if (ready) {
      // What the way scrolls of the Map is for the way alone.
      stood ??= map.standing?.() ?? null;
      map.show(view);
      map.reveal();
    }
    const cards = ready ? [gone, next].map((subject) => thread.measure("map", map.anchor?.(subject) ?? null)) : [];
    const swap = () => {
      pay();
      levels.code.still?.({ fresh: true });
      return { block: thread.measure("map", map.anchor?.(next) ?? null), landing: thread.measure("code", levels.code.anchor?.(next) ?? null) };
    };
    if (!(cards[0] && cards[1] && thread.hop({ sheet: "code", ground: "map", out: { block: cards[0], landing: lines }, swap }))) {
      if (came) {
        unscroll();
        wrappers.map.hidden = true;
      }
      release("code");
      return false;
    }
    debt = { reveal };
    crossing = true;
    const whole = pace(pane, "--dur-across").duration;
    map.hop?.({ delay: Math.round(WAY.dot.from * whole), duration: Math.round((WAY.dot.to - WAY.dot.from) * whole), from: gone.part });
    return true;
  }

  /**
   * Has the Map ready where it is not in front and may come there by itself: for her next stop on it and
   * for a way over it, where a walkthrough is laid on; and for a question's first read, while one is at
   * work, which may bring it to the front on a tab with none (never on a board apart from the call, which
   * does not move for what the model reads). In a task of its own while nothing moves, once
   * for the pane as it then is (the map, the pane's size, a call or none). Where it has no picture for this
   * pane it is drawn once, out of sight; and the picture for the pane's height as it now is is worked out
   * and kept, so that an arrival there has nothing long to do. On a tab with no walkthrough the Map has a
   * pane of its own height, with its card under it: it is drawn there for that pane, as it will be seen.
   * Only where the pane can move at all: a page that cuts never asks a level that does not show to draw.
   */
  function warm() {
    if (warming || !moves() || typeof levels.map.fits !== "function") return;
    warming = true;
    setTimeout(() => {
      warming = false;
      const view = last;
      if (!(view?.walk || (asking && !apart)) || !view.map || shown === "map" || thread.busy() || !wrappers.map.hidden || !moves()) return;
      // What the Map would be shown, and what would stand under its pane: under a walkthrough the same as now.
      const seen = view.walk ? view : { ...view, altitude: "map" };
      const under = node.dataset.under;
      node.dataset.under = underOf(seen);
      const wrapper = wrappers.map;
      try {
        const now = { map: view.map, width: pane.clientWidth, height: pane.clientHeight, live: view.live };
        if (now.width === 0 || Object.keys(now).every((key) => now[key] === warmed[key])) return;
        warmed = now;
        wrapper.style.visibility = "hidden";
        wrapper.hidden = false;
        // A map that is drawn here for the first time brings what is marked into sight: that is not where
        // anyone left it, and it is found, the next time it is in front, where it stood.
        const back = levels.map.standing?.();
        if (seen !== view || !levels.map.fits(view)) levels.map.show(seen);
        levels.map.fit?.();
        back?.();
      } finally {
        wrapper.hidden = true;
        wrapper.style.visibility = "";
        bare(wrapper);
        node.dataset.under = under;
      }
    }, 0);
  }

  // A level's own scroll is its own to keep, and a level that is not drawn forgets it: the place remembers
  // where each scrolled element stood, and puts it back as the level comes back.
  pane.addEventListener(
    "scroll",
    ({ target }) => {
      if (wrappers[shown].contains(target)) scrolls[shown].set(target, [target.scrollTop, target.scrollLeft]);
      watch();
    },
    { capture: true, passive: true },
  );
  function comeBack(altitude) {
    for (const [scrolled, [top, left]] of scrolls[altitude]) {
      if (!scrolled.isConnected) scrolls[altitude].delete(scrolled);
      else [scrolled.scrollTop, scrolled.scrollLeft] = [top, left];
    }
  }

  // ───────────── the cue to what is out of sight ─────────────

  /**
   * Which way the stop in play lies on the map or the chart when it has scrolled out of sight, in the cue's
   * words. A level says which element that is, or marks what is in play with `data-state="current"`.
   */
  function aim(view) {
    const level = levels[view.altitude];
    // What is in play is a button (a part, a cell, a step): the lines drawn behind it may wear its state too.
    const found = level.inPlay ? [level.inPlay()].filter(Boolean) : [...wrappers[view.altitude].querySelectorAll('button[data-state="current"]')];
    const marks = found.filter((mark) => mark.getClientRects().length > 0);
    if (marks.length === 0) return null;
    // What can be seen of the level: the pane, less whatever a scroller inside it clips.
    const sides = (mark) => {
      const rect = mark.getBoundingClientRect();
      const seen = pane.getBoundingClientRect();
      const sight = { top: seen.top, bottom: seen.bottom, left: seen.left, right: seen.right };
      for (let at = mark.parentElement; at && at !== pane; at = at.parentElement) {
        if (getComputedStyle(at).overflow === "visible") continue;
        const box = at.getBoundingClientRect();
        sight.top = Math.max(sight.top, box.top);
        sight.bottom = Math.min(sight.bottom, box.bottom);
        sight.left = Math.max(sight.left, box.left);
        sight.right = Math.min(sight.right, box.right);
      }
      const edge = EDGE * drawnBy(pane);
      if (rect.top >= sight.bottom - edge) return "is below ↓";
      if (rect.bottom <= sight.top + edge) return "is above ↑";
      if (rect.left >= sight.right - edge) return "is to the right →";
      if (rect.right <= sight.left + edge) return "is to the left ←";
      return "";
    };
    const ways = marks.map(sides);
    // One mark in sight is enough: a stop in play may be marked on its part and on the path's link.
    return ways.includes("") ? null : { label: `Stop ${view.at + 1} ${ways[0]}` };
  }

  /** Show the cue the level on screen needs, or none. */
  function prompt() {
    const view = last;
    if (!view) return;
    // In the code the view itself says when lit lines run out of sight. On the map and the chart the cue
    // says where the stop in play is whenever it is out of sight, whoever has the board: while the board
    // follows, her next stop brings the pane to it, and until then the person may have moved the pane or
    // drawn the picture larger. A level that is still on its way into place stands nowhere yet.
    const next = view.altitude === "code" ? own : view.walk && !thread.busy() ? aim(view) : null;
    // The button goes when what it led to is in sight: the focus it held goes to the level.
    if (!next && document.activeElement === cue) levels[shown].focusTarget()?.focus({ preventScroll: true });
    cue.hidden = !next;
    if (next) put(cue, next.label);
  }
  /** Work the cue out once a frame: scrolling asks for it many times over. */
  function watch() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      prompt();
    });
  }
  cue.addEventListener("click", () => {
    const level = levels[shown];
    if (level.follow) level.follow();
    else level.reveal();
    watch();
  });
  levels.code.onCue?.((next) => {
    own = next;
    watch();
  });
  // A file that has been read is on screen only now: what the board shows, and where the person is, is told again.
  for (const level of Object.values(levels)) level.onDrawn?.(() => report([]));

  /**
   * Stands the cue and each diagram's size control where the board's width puts them. On a board with room
   * the cue is the last thing in the row, and a size control the first of its altitude's tools; on a narrow
   * one each is a plate over a lower corner of the pane, the cue's on the right and the control's on the
   * left, inside its level, so it comes and goes with it. Each is one node, moved only when its home changes.
   */
  function stand() {
    const narrow = node.clientWidth > 0 && node.clientWidth < NARROW;
    const home = narrow ? pane : tools;
    if (cue.parentElement !== home) home.append(cue);
    for (const altitude of ALTITUDES) {
      const { zoom } = levels[altitude];
      if (!zoom) continue;
      if (narrow && zoom.control.parentElement !== wrappers[altitude]) wrappers[altitude].append(zoom.control);
      if (!narrow && zoom.control.parentElement !== toolsOf[altitude]) toolsOf[altitude].prepend(zoom.control);
      zoom.float(narrow);
    }
  }
  new ResizeObserver(() => {
    stand();
    sought();
    watch();
  }).observe(node);
  // The cue's plate lies over the diagram's corner on a narrow board: a wheel with Ctrl or Cmd over it is the
  // diagram's, as it is over the size control's plate, and not the browser's to zoom the page with.
  cue.addEventListener("wheel", (event) => cue.parentElement === pane && levels[shown].zoom?.wheel(event), { passive: false });
  // The size a diagram was stepped to is said on the board's status line.
  for (const level of Object.values(levels)) level.onSaid?.((text) => onSay(text));

  // ───────────── drawing ─────────────

  /** Tell the page what changed: what the board shows, what is picked, who has the board, and what is to be said. */
  function report(said) {
    const state = bearings.state();
    const showing = place.showing();
    // The altitude is part of what the board shows, though a question carries it only with a walkthrough's stop.
    // Where the person is may change while what a question would carry does not: with something picked, the
    // file they went down into, once its lines are on screen.
    const next = { showing: JSON.stringify([state.altitude, showing]), rests: JSON.stringify(place.rests()), pick: JSON.stringify(state.pick), driver: `${state.driver} ${state.taken} ${state.lens}` };
    if (next.pick !== told.pick) {
      told.pick = next.pick;
      onPick(state.pick);
    }
    if (next.driver !== told.driver) {
      told.driver = next.driver;
      onDriver(state.driver, state.taken);
    }
    if (next.showing !== told.showing || next.rests !== told.rests) {
      told.showing = next.showing;
      told.rests = next.rests;
      onShowing(showing);
    }
    for (const text of said) onSay(text);
  }

  /** Each segment's marks, and their words as its description: a map nobody has looked at, and the persona's view. */
  function mark() {
    const view = last;
    const hersAt = view?.hers ?? null;
    if (hersAt && hers.parentElement !== radios[hersAt]) radios[hersAt].append(hers);
    hers.hidden = hersAt === null;
    const words = hersAt ? `${view.persona}'s view` : "";
    put(hersWords, words);
    for (const altitude of ALTITUDES) {
      const radio = radios[altitude];
      const said = [altitude === "map" && !fresh.hidden ? freshWords.id : "", altitude === hersAt ? hersWords.id : ""].filter(Boolean);
      if (said.length > 0) radio.setAttribute("aria-describedby", said.join(" "));
      else radio.removeAttribute("aria-describedby");
      // The words are a pointer's hover away too.
      if (altitude === hersAt) radio.title = words;
      else radio.removeAttribute("title");
    }
  }

  /**
   * Where the place stands changed: it is drawn, or, while several moves are made as one, drawn once they
   * all are.
   *
   * @param {Partial<import("./bearings.js").Change>} [change]
   */
  function changed(change = {}) {
    if (joined) joined.push(change);
    else draw(change);
  }

  /**
   * Draw where the place stands. What a move starts from is read first, before anything changes; then the
   * marks and the row's words change, at once; then the level on screen is given the view; and when the
   * altitude changed, the pane moves from the last level to it.
   *
   * @param {Partial<import("./bearings.js").Change>} change
   */
  function draw({ by = null, reveal = false, arrived = "", said = [] } = {}) {
    const view = { ...bearings.view(), persona: personaName(), model: modelName(), project: project(), asking };
    const { altitude } = view;
    const was = last;
    // A move made earlier in this task has not been seen: the pane is still what was on screen before it,
    // and is taken from there.
    if (unseen && shown !== altitude) {
      thread.cut([unseen.from]);
      shown = unseen.from;
    }
    const from = shown;
    const turns = from !== altitude;
    const swaps = !turns && altitude === "code" && was !== null && was.code.file !== view.code.file;
    // Her stop in a file of another part goes by way of the map.
    const over = swaps && by === "persona" && moves() && Boolean(was.code.file && view.code.file && was.code.part && view.code.part) && was.code.part !== view.code.part;
    /** Whether this draw puts something else in the Code's place while the Code stays in front: another file, or another tab's view. */
    const replaces = !turns && altitude === "code" && was !== null && (swaps || was.walk !== view.walk || was.draft !== view.draft);
    // What the Code is owed is made good before anything is measured where this draw has a move of its own
    // to make from it: to another altitude, or by way of the map again. A draw that puts something else in
    // the Code's place owes it nothing more, and one that changes neither the altitude nor the file leaves it
    // owed: then the view it is owed is this one.
    if (debt && (turns || over)) pay();
    else if (debt && replaces) {
      debt = null;
      release("code");
    }
    // A way over the map that this draw takes somewhere else with no move of its own (another tab at the
    // same altitude, the person's own file, her stop in another file of the part it was coming to) is over:
    // the Code is at rest with what it is about to be shown, and nothing of another view is seen to come out
    // of a card.
    if (turns) crossing = false;
    else if (crossing && replaces && !over) thread.settle();

    // Before anything changes: how tall the pane is, and where the move's subject stands in the level that
    // is about to be left. Going down the move is about what the level that arrives shows; going up, about
    // what the level that leaves showed.
    const tall = unseen?.tall ?? steadied?.tall ?? pane.clientHeight;
    const down = ALTITUDES.indexOf(altitude) > ALTITUDES.indexOf(from);
    const sheet = down ? altitude : from;
    // What the level that leaves showed is nothing to close into once it is gone from the board: a
    // walkthrough that is no longer on it, or the Project tab's own file, closed by the same move (the board
    // was cleared). Nothing came out of anything, and the one level goes before the other comes.
    const gone = was !== null && (was.walk ? was.walk !== view.walk && !view.walks.includes(was.walk) : !view.walk && was.code.file !== null && view.code.file === null);
    const subject = turns ? subjectOf(down ? view : gone ? null : (was ?? view), sheet) : null;
    let leaving = null;
    if (turns) {
      levels[from].still?.();
      leaving = thread.measure(from, levels[from].anchor?.(subject) ?? null);
      hold(from, tall);
    } else if (unseen) release(altitude);
    // By way of the map, what the Code shows of the part it leaves is measured now, and the Code keeps its
    // box while it closes.
    let lines = null;
    if (over) {
      levels.code.still?.();
      lines = thread.measure("code", levels.code.anchor?.(subjectOf(was, "code")) ?? null);
      hold("code", tall);
    }
    last = view;

    node.dataset.altitude = altitude;
    node.dataset.tab = view.walk ? "walk" : view.draft ? "draft" : "project";
    if (view.walk) node.dataset.phase = view.phase;
    else delete node.dataset.phase;
    node.dataset.taken = String(view.taken);
    segmented.check(radios[altitude]);
    if (altitude === "map") fresh.hidden = true;
    mark();

    const words = whereOf(view, view.project);
    put(whereName, words.name);
    put(whereMore, words.more);
    // The project's name is a button on the Project tab alone, and only while it has a name to show. The
    // person who went into a part or a file there still has the way to another project.
    const pressed = words.head !== "" && !view.walk && !view.draft && opens();
    // A button that goes while the keyboard is on it hands the focus to the altitude control beside it.
    const going = !pressed && document.activeElement === whereOpen;
    // The name is drawn once: as the button where it is the project's own, after the button where it is not.
    whereName.hidden = pressed && words.project;
    whereOpen.hidden = !pressed;
    if (pressed) {
      where.dataset.opens = words.project ? "true" : "ahead";
      put(openName, words.head);
      whereOpen.setAttribute("aria-label", `Open a project. On the board: ${words.head}`);
    } else delete where.dataset.opens;
    if (going) radios[altitude].focus({ preventScroll: true });
    whereName.classList.toggle("mono", words.code);
    whereMore.classList.toggle("mono", words.moreCode);
    // The whole path of a file is said where the pointer rests on the row's words: on the name alone where
    // the button stands before it, which names something else.
    const [titled, untitled] = pressed ? [whereName, where] : [where, whereName];
    if (words.title) titled.setAttribute("title", words.title);
    else titled.removeAttribute("title");
    untitled.removeAttribute("title");

    const held = document.activeElement === document.body ? null : document.activeElement;
    for (const level of ALTITUDES) toolsOf[level].hidden = level !== altitude;

    // Where the stop's card gives its place to another, that one is filled only as the level draws. The
    // place names it then, after all that is measured here: the pane is at no time without both, which would
    // make it taller for a moment and cut the scroll of one that stood at its foot.
    const under = underOf(view);
    const given = node.dataset.under.includes("telling") && !under.includes("telling");
    if (!given) node.dataset.under = under;
    if (view.walk) foot.show(view);

    /** Whether the level that arrives was not in the pane: one that was is taken over where it is drawn. */
    const absent = turns && wrappers[altitude].hidden;
    if (turns) {
      // The level that arrives has the pane's own box, whatever it kept while it was leaving, and its
      // scroll back where it lost it. A Map that comes to the front in the middle of a way over it keeps
      // the scroll it shows.
      if (altitude === "map") stood = null;
      release(altitude);
      wrappers[altitude].hidden = false;
      if (absent) comeBack(altitude);
    }
    // A level draws for the room its control leaves it: the control stands before the level draws.
    stand();
    node.dataset.under = under;
    const hops = over && across(was, view, lines, reveal);
    if (!hops && !debt) {
      // A level that is on its way into place is told so: what it would say of a file that came is the move's
      // to say. It measures itself as it draws, and so is drawn at rest for as long, wherever its flight has it.
      const arriving = turns || thread.busy(altitude);
      thread.rested(altitude, () => {
        levels[altitude].show(view, { arriving });
        // What is in play or picked is brought into sight before the pane moves: a move is measured from where
        // its block then stands.
        if (reveal) levels[altitude].reveal();
      });
    }
    /** Whether the keyboard was moved for a move that was not the person's. */
    let handed = false;
    /** How long the level is still being uncovered by the one that leaves it, for what it then has to show. */
    let uncovered = 0;
    if (turns) {
      shown = altitude;
      // The keyboard's focus leaves with the level that held it. The person's own move lands it in the level
      // they went to; a move that is not theirs hands it to the altitude control, so it never falls to the page.
      if (held && (wrappers[from].contains(held) || toolsOf[from].contains(held))) {
        handed = by !== "person";
        (handed ? radios[altitude] : levels[altitude].focusTarget())?.focus({ preventScroll: true });
      }
      // Where the subject stands in the level that arrived, now that it has drawn and brought it into sight.
      levels[altitude].still?.({ fresh: absent });
      const arrived = thread.measure(altitude, levels[altitude].anchor?.(subject) ?? null);
      const [block, landing] = down ? [leaving, arrived] : [arrived, leaving];
      // The lower level opens out of its block or closes into it; with no block the one goes before the
      // other comes; and where nothing can move the pane is at its level at once.
      const sheeted = thread.move({ from, to: altitude, block, landing, tone: by ?? "page" });
      const travels = sheeted || thread.fade({ from, to: altitude });
      if (!travels) thread.cut([altitude]);
      else if (!unseen && !wrappers[from].hidden) {
        // A level that the move took off the pane at once (it showed nothing) is not what was on screen:
        // a second move in this task sets off from the level in front.
        unseen = { from, tall };
        queueMicrotask(() => (unseen = null));
      }
      if (sheeted && !down && thread.busy(from)) uncovered = pace(pane, "--dur-travel").duration * UNCOVERED;
    }
    // Her stop that came to a part from another: the level says the way between the two.
    if (by === "persona" && !hops) levels[altitude].hop?.({ delay: uncovered });
    watch();
    if (!thread.busy()) warm();
    // The altitude is said for the person's own move, and for another's only where the keyboard went with it.
    report(arrived && (by === "person" || handed) ? [arrived, ...said] : said);
  }

  const segmented = createSegmented({ group: control, onPick: (radio) => void bearings.turn(radio.dataset.altitude, "person") });

  // ───────────── the keys ─────────────

  // Escape lets a pick go first, wherever the keyboard is, and with nothing picked goes up one altitude from
  // inside the place; − and = go up and down from inside it. A field keeps its keys for itself.
  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || node.getClientRects().length === 0) return;
    const held = document.activeElement;
    if (held?.closest?.("input, textarea, select, [contenteditable]")) return;
    const inside = node.contains(held);
    if (event.key === "Escape") {
      if (bearings.escape(inside)) event.preventDefault();
    } else if (inside && (event.key === "-" || event.key === "−")) {
      if (bearings.turn("up", "person")) event.preventDefault();
    } else if (inside && (event.key === "=" || event.key === "+")) {
      if (bearings.turn("down", "person")) event.preventDefault();
    }
  });

  /** The file whose lines the Code level has on screen, where it says; `undefined` where that is not known. */
  const onScreen = () => (shown === "code" && "path" in levels.code ? levels.code.path : undefined);

  /** @type {Place} */
  const place = {
    node,
    lay: (tab) => bearings.lay(tab),
    guided: (state) => bearings.guided(state),
    turn: (to, by = "person") => bearings.turn(to, by),
    go: (target, by = "person") => bearings.go(target, by),
    pick: (next, by = "person") => bearings.pick(next, by),
    take: () => bearings.take(),
    handBack: (afresh = false) => bearings.handBack(afresh),
    setMap: (map, standing) => bearings.setMap(map, standing),
    forget: (walk) => bearings.forget(walk),
    progress: (walk) => bearings.progress(walk),
    recall: (walk, said) => bearings.recall(walk, said),
    // A file that is on its way, did not load or is gone has no lines on screen, so it is not showing.
    showing: () => bearings.showing(onScreen()),
    rests: () => bearings.rests(onScreen()),
    state: () => bearings.state(),
    pressed: (act) => bearings.pressed(act),
    touch: () => bearings.touch(),
    close: () => bearings.close(),
    setLive: (live) => bearings.setLive(live),
    setWalks: (walks) => bearings.setWalks(walks),
    setAsking(on) {
      if (asking === on) return;
      asking = on;
      changed();
    },
    news() {
      fresh.hidden = shown === "map" && node.getClientRects().length > 0;
      mark();
    },
    redraw: () => changed(),
    once(act) {
      if (joined) return void act();
      const from = bearings.state().altitude;
      joined = [];
      try {
        act();
      } finally {
        const made = joined;
        joined = null;
        // Whose move it is and what is said of where it arrived are the last move's to say; what is to be
        // brought into sight and what is to be said are all of theirs.
        const last = (name) => made.reduce((found, one) => one[name] || found, null);
        if (made.length > 0) draw({ by: last("by"), reveal: made.some((one) => one.reveal), arrived: bearings.state().altitude === from ? "" : (last("arrived") ?? ""), said: made.flatMap((one) => one.said ?? []) });
      }
    },
    steady(act) {
      if (steadied) return void act();
      const level = shown;
      const tall = pane.clientHeight;
      hold(level, tall);
      steadied = { tall };
      try {
        act();
      } finally {
        steadied = null;
        // A level that no move is taking off the pane has the pane's own box again.
        if (shown === level && !thread.busy(level)) release(level);
      }
    },
    seek() {
      if (seeking) return;
      seeking = true;
      queueMicrotask(sought);
    },
    unseek(keep = false) {
      seeking = false;
      const was = lent;
      lent = null;
      if (!was || keep) return;
      // A Map that has left the front is found where it stood the next time it comes; one that is in front
      // is put there.
      scrolls.map.clear();
      for (const [scrolled, at] of was.kept) scrolls.map.set(scrolled, at);
      if (shown === "map") was.put();
    },
    focus() {
      const to = segmented.picked();
      to.focus({ preventScroll: true });
      return to;
    },
    keyed: () => control.contains(document.activeElement),
    motion: { busy: () => thread.busy(), settle: () => thread.settle() },
  };
  draw();
  return place;
}
