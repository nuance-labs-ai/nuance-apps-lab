/**
 * The Flow level: one walkthrough seen as a chart of its stops, with what
 * leads to each, the part each is in, and where the code decides.
 *
 * With a walkthrough laid on the board it draws that walkthrough's chart
 * (`../map/chart.js` places it): a card for every stop, the thread between
 * them, the condition each way is taken on, and the name of each part the
 * walkthrough enters. The stop in play is gold and the stops heard are
 * ticked, as the trace it is given says. A press on a step picks it, and a
 * second press goes down to its lines. With a walkthrough that is still
 * being made it shows the stops' names as they are settled. With neither, it
 * says what the altitude is for, lists the walkthroughs there are, and gives
 * questions that lead to one.
 *
 * The level draws the view it is given and decides nothing: a press is
 * passed on, and the next view says what came of it. The chart is laid out
 * for the pane's own width, and again when that changes; a change of state
 * touches only the marks.
 *
 * While a call is on, on a board that is not narrow, the chart is drawn
 * larger than it is laid out, to be read from across a room: by one scale
 * for everything in it, as large as its pane has room for
 * (`../map/scale.js`). It is laid out again when the call starts or ends
 * and when the pane has more height than it was laid out for; a pane that
 * gets shorter, as when a card opens under it, keeps the chart as it is, so
 * that nothing moves under a press.
 *
 * The person can draw the chart larger or smaller still, and move about in
 * it (`zoom.js`): their zoom is one more factor in that same scale, and the
 * chart is not laid out again for it. The pane scrolls both ways, as it
 * always did.
 */
import { drawnBy } from "../pagescale.js";
import { copyText } from "../clipboard.js";
import { lineRange } from "../code.js";
import { FACES, chart } from "../map/chart.js";
import { scaled, talks } from "../map/scale.js";
import { count } from "../names.js";
import { offerQuestion } from "../sentences.js";
import { asMarkdown, fileLabels, markdownName, stepName } from "./walk.js";
import { createZoom } from "./zoom.js";

/** @typedef {import("./place.js").View} View */
/** @typedef {import("./place.js").Level} Level */
/** @typedef {import("./place.js").Pick} Pick */

/** How long "Copied" and a failed copy's sentence stay up. */
const COPIED_MS = 1_500;
const FAILED_MS = 6_000;
/** How round a thread's corners are, and how long its head is: at rest, and on the way in play. */
const CORNER = 6;
const HEAD = { rest: 7, current: 9 };
/** How far short of a card's head a thread's line ends, under its head. */
const TUCK = 6;
/** How close to its end a draft's scroll has to be for it to follow the stops as they are added, in pixels. */
const FOLLOWING = 24;
/** The order threads are drawn in: the way in play over the ways heard, over the ways to come. */
const OVER = { coming: 0, heard: 1, current: 2 };
/** How much over a card is shown with it when it is brought into sight: the words that stand there. As the chart is laid out. */
const WORDS_OVER = 28;
/** How much of the pane is left under a step that a shorter pane keeps whole. As the chart is laid out. */
const UNDER = 8;
/** How far past a pane's edge a step may reach and still stand whole in it: a chart drawn larger stands its steps on fractions of a pixel. */
const EDGE = 1;
/** The size the words on the thread are laid out in, and the size from which the page sets its first ink light. */
const WORDS = 12;
const LIGHT_FROM = 14;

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
const drawn = (tag, attributes = {}) => {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  return node;
};
/** Write `text` into `node` only when it differs, so nothing that reads the page hears the same words again. */
const put = (node, text) => {
  if (node.textContent !== text) node.textContent = text;
};

/** How many levels were made: each names its own elements, for one to label another. */
let levels = 0;

/** A line through `points`, its corners rounded, ending `short` before its last point. */
function pathThrough(points, short) {
  const last = points[points.length - 1];
  const before = points[points.length - 2];
  const reach = Math.hypot(last.x - before.x, last.y - before.y);
  const cut = Math.min(short, Math.max(0, reach - 1));
  const end = { x: last.x - (Math.sign(last.x - before.x) || 0) * cut, y: last.y - (Math.sign(last.y - before.y) || 0) * cut };
  const through = [...points.slice(0, -1), end];
  let d = `M${through[0].x} ${through[0].y}`;
  for (let i = 1; i < through.length; i += 1) {
    const { x, y } = through[i];
    const next = through[i + 1];
    if (!next) {
      d += ` L${x} ${y}`;
      break;
    }
    const was = through[i - 1];
    const a = Math.min(CORNER, Math.hypot(x - was.x, y - was.y) / 2);
    const b = Math.min(CORNER, Math.hypot(next.x - x, next.y - y) / 2);
    d += ` L${x - Math.sign(x - was.x) * a} ${y - Math.sign(y - was.y) * a} Q${x} ${y} ${x + Math.sign(next.x - x) * b} ${y + Math.sign(next.y - y) * b}`;
  }
  return d;
}

/**
 * Where a stop in a file is, as its step says it in the room its card has: the file and its lines; where those
 * do not fit, the lines alone under their own word ("line 258"), since the file's name gives way before the
 * word does and a bare number says too little; and in a room too narrow for that, the file alone, so that no
 * number is cut.
 *
 * @param {object} given
 * @param {string} given.file the file as the walkthrough's steps name it (`fileLabels`)
 * @param {number} given.start the stop's first line
 * @param {number} given.end its last
 * @param {number} given.room how wide the words may be, in pixels
 * @param {(text: string) => number} given.wide the width of `text` in the face a step sets it in
 * @returns {{text: string, whole: string}} the words to write, and the whole of them
 */
export function stepWhere({ file, start, end, room, wide }) {
  const lines = lineRange(start, end);
  const whole = `${file} · ${lines}`;
  const fits = (text) => Math.ceil(wide(text)) <= room;
  return { text: fits(whole) ? whole : fits(lines) ? lines : file, whole };
}

/** A thread's head: a filled point, `size` long, at the head of the card the thread reaches. */
const headAt = ({ x, y }, size) => `M${x} ${y} L${x - size / 2} ${y - size} L${x + size / 2} ${y - size} Z`;

/** A way to measure words where none was given: a canvas of the level's own, made when first asked. */
function ownMeasure() {
  let pen = null;
  return (text, font) => {
    pen ??= document.createElement("canvas").getContext("2d");
    pen.font = font;
    return pen.measureText(text).width;
  };
}

/**
 * @param {object} options
 * @param {(text: string, font: string) => number} [options.measure] the width of `text` set in `font`, a CSS
 *   font as a canvas takes it. The level names the page's own families in it, read from the tokens
 * @param {string[]} [options.questions] the questions the page suggests, for the level with no walkthrough
 *   laid on
 * @param {(() => string)|string} [options.personaName] the persona's name, read each time the level is drawn
 * @param {(pick: Pick|null) => void} [options.onPick] the person picked a stop, or let their pick go
 * @param {(target: {stop: number}) => void} [options.onGo] the person asked to go down to a stop's lines;
 *   `stop` counts from 1
 * @param {((text: string) => unknown)|null} [options.onAsk] the person pressed a question; answers `true` when
 *   it was taken. `null` where nothing is asked from this board: the questions are things to say aloud, and
 *   none is pressed
 * @param {(walkId: string) => void} [options.onOpen] the person pressed a walkthrough's row, to open it here
 * @param {(what: "copy"|"download") => void} [options.onKeep] the walkthrough was copied, or handed to the
 *   browser to save
 * @returns {Level & {inPlay: () => HTMLElement|null}} the level, and the step of the stop in play, which
 *   also says so in `data-state="current"`
 */
export function createFlow({
  measure = ownMeasure(),
  questions = [],
  personaName = "",
  onPick = () => {},
  onGo = () => {},
  onAsk = () => false,
  onOpen = () => {},
  onKeep = () => {},
} = {}) {
  const named = () => (typeof personaName === "function" ? personaName() : String(personaName ?? ""));
  const id = (levels += 1);

  /** The view last given. */
  let view = null;
  /** What the pane holds: a walkthrough's `chart`, a `draft`'s stops, or the `page` with no walkthrough laid on. */
  let mode = "";
  /**
   * The chart as it is laid out: for which walkthrough, map and pane (its width inside, its width with a
   * scroll bar, and its height), whether for a call (`talk`), how many times larger than that the board
   * draws it, the size it is laid out at (`own`), and each step's and thread's elements.
   */
  let laid = { walk: null, map: null, width: 0, outer: 0, height: 0, talk: false, scale: 1, own: { width: 0, height: 0 }, steps: [], threads: [] };
  /** Whether the chart is being laid out: what draws it at a size then leaves the rest to the draw under way. */
  let laying = false;
  /** What the size the chart was stepped to is said through, once the place has given the way. */
  let say = () => {};
  /** The walkthrough and the stop the chart was last marked at, to tell a stop that moved. */
  let marked = { walk: null, at: -1 };
  /** The pane's scroll as last seen while it had a size: a pane that is taken off the page loses its own. */
  let scroll = { left: 0, top: 0 };
  /** Whether the pane had a size when last looked at, and how tall it was. */
  let seen = false;
  let tall = 0;
  let keepTimer = 0;

  // ───────────── the pane ─────────────

  const lines = drawn("svg", { class: "flow-lines", "aria-hidden": "true" });
  const list = make("ol", "flow-steps");
  // The words on the thread are for the eye: each step's name says them to whoever cannot see the chart.
  const words = make("div", "flow-words");
  words.setAttribute("aria-hidden", "true");
  // The chart at the size it is laid out, and the room it takes in the pane at the size it is drawn.
  const sheet = make("div", "flow-chart");
  sheet.append(lines, list, words);
  const world = make("div", "flow-world");
  world.append(sheet);
  const making = make("ol", "flow-making");
  const page = make("div", "flow-none");
  const pane = make("div", "flow-pane");
  pane.tabIndex = -1;
  pane.append(world, making, page);
  // What keeping the walkthrough came to: why a copy did not happen, in sight over the pane; that one did, for
  // a screen reader, since the button's name does not change with its face.
  const notice = make("div", "flow-notice");
  notice.setAttribute("role", "status");
  const node = make("div", "flow");
  node.append(notice, pane);
  for (const part of [world, making, page]) part.hidden = true;

  /**
   * The person's own zoom on the chart: how many times the size the board draws it at. The pan is the pane's
   * own scroll.
   */
  const charted = () => mode === "chart" && laid.walk !== null;
  const lens = createZoom({
    pane,
    sheet: () => (charted() ? sheet : null),
    own: () => (charted() ? { width: laid.own.width * laid.scale, height: laid.own.height * laid.scale } : null),
    room() {
      const edges = getComputedStyle(pane);
      return { width: pane.clientWidth - (parseFloat(edges.paddingLeft) || 0) - (parseFloat(edges.paddingRight) || 0), height: roomIn(pane.clientHeight) };
    },
    scale: () => laid.scale,
    draw(zoom) {
      size();
      // Back at the board's own size, a chart that was kept while it was not is laid out for the pane as it is.
      if (zoom === 1 && !laying) showChart();
    },
    home: () => reveal(),
    what: "chart",
    onSay: (text) => say(text),
  });
  lens.control.hidden = true;

  /**
   * Gives a chart its room in the pane, in whole pixels, and draws it at its size: the talk scale and the
   * person's zoom together. The chart keeps the size it is laid out at (`own`), and is drawn larger from its
   * top left corner, so what is pressed is where it is seen.
   */
  function size(own = laid.own, scale = laid.scale) {
    const by = scale * lens.zoom();
    world.style.width = `${Math.ceil(own.width * by)}px`;
    world.style.height = `${Math.ceil(own.height * by)}px`;
    world.dataset.scale = String(scale);
    world.dataset.zoom = String(lens.zoom());
    Object.assign(sheet.style, { width: `${own.width}px`, height: `${own.height}px`, transform: by === 1 ? "" : `scale(${by})` });
  }

  /** The page's own families for the chart's two faces, read from its tokens; a face the tokens do not name keeps its generic family. */
  let families = null;
  function faced(text, font) {
    if (!families) {
      const tokens = getComputedStyle(node);
      const read = (token) => tokens.getPropertyValue(token).replace(/\s+/g, " ").trim();
      const [ui, mono] = [read("--font-ui"), read("--font-mono")];
      // Tokens that cannot be read yet, as before the level is in the page, are asked for again next time.
      if (ui && mono) families = { "sans-serif": ui, monospace: mono };
    }
    return measure(text, families ? font.replace(/(sans-serif|monospace)$/, (generic) => families[generic]) : font);
  }

  // ───────────── keeping the walkthrough ─────────────

  const copy = button("btn text small flow-copy", "Copy", onCopy);
  copy.setAttribute("aria-label", "Copy the walkthrough");
  const save = button("btn text small", "Download", onSave);
  save.setAttribute("aria-label", "Download the walkthrough");
  const keep = make("div", "flow-keep");
  keep.append(copy, save);
  keep.hidden = true;

  /** What Copy's press came to, shown for a while: "Copied" on the button, or a caution over the pane saying why not. */
  function copied(done) {
    clearTimeout(keepTimer);
    put(copy, done ? "Copied" : "Copy");
    if (done) notice.replaceChildren(make("span", "visually-hidden", "Copied."));
    else {
      const banner = make("div", "banner caution");
      const cross = make("span", "banner-mark", "✕");
      cross.setAttribute("aria-hidden", "true");
      banner.append(cross, make("p", "", "Couldn't copy. Download it instead."));
      notice.replaceChildren(banner);
    }
    keepTimer = setTimeout(
      () => {
        put(copy, "Copy");
        notice.replaceChildren();
      },
      done ? COPIED_MS : FAILED_MS,
    );
  }

  async function onCopy() {
    if (!view?.walk) return;
    const done = await copyText(asMarkdown(view.walk, view.map), node);
    copied(done);
    if (done) onKeep("copy");
  }

  function onSave() {
    if (!view?.walk) return;
    const link = make("a");
    link.href = URL.createObjectURL(new Blob([asMarkdown(view.walk, view.map)], { type: "text/markdown" }));
    link.download = markdownName(view.walk);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1_000);
    onKeep("download");
  }

  // ───────────── a walkthrough's chart ─────────────

  /** The person's pick, when it is a stop of the walkthrough laid on: the stop's place in the list, else -1. */
  const pickedAt = () => (view?.walk && view.pick?.kind === "stop" && view.pick.walk === view.walk.id ? view.pick.stop - 1 : -1);

  /** A press on a step: the first picks it, the second goes down to its lines. */
  function press(at) {
    if (pickedAt() === at) onGo({ stop: at + 1 });
    else onPick({ kind: "stop", walk: view.walk.id, stop: at + 1 });
  }

  /** The keys of the chart: Up and Down move through the stops in the order told, Space picks, Enter goes down. */
  function onKey(event, at) {
    const last = laid.steps.length - 1;
    const to = { ArrowDown: Math.min(at + 1, last), ArrowUp: Math.max(at - 1, 0), Home: 0, End: last }[event.key];
    if (to !== undefined) {
      event.preventDefault();
      laid.steps[to].entry.focus();
    } else if (event.key === " ") {
      event.preventDefault();
      if (pickedAt() === at) onPick(null);
      else onPick({ kind: "stop", walk: view.walk.id, stop: at + 1 });
    } else if (event.key === "Enter") {
      event.preventDefault();
      // Enter goes down to the stop's lines. A stop that is not picked is picked on the way, as a second
      // press finds it, so its lines are marked as the pick's when the code shows them.
      if (pickedAt() !== at) onPick({ kind: "stop", walk: view.walk.id, stop: at + 1 });
      onGo({ stop: at + 1 });
    }
  }

  /** The step the Tab key stops at: the one that holds the focus, else the picked one, else the one in play. */
  function stopAt() {
    const held = laid.steps.findIndex(({ entry }) => entry === document.activeElement);
    const at = held !== -1 ? held : pickedAt() !== -1 ? pickedAt() : (view?.at ?? 0);
    return Math.min(Math.max(at, 0), laid.steps.length - 1);
  }

  /** The height a chart has in a pane `tall` high: less the margins the stylesheet keeps over and under the chart. */
  function roomIn(tall) {
    const edges = getComputedStyle(world);
    return tall - (parseFloat(edges.marginTop) || 0) - (parseFloat(edges.marginBottom) || 0);
  }

  /**
   * Lay the chart out for the pane, and build its elements: for the pane's width, or in a call for the width
   * the chart has in the pane at the scale it is then drawn at. Answers whether there was a width to lay it
   * out in.
   */
  function lay() {
    const width = pane.clientWidth;
    if (width === 0) return false;
    const { walk, map } = view;
    const of = walk.stops.length;
    const talk = talks(view.live, width);
    // A scroll bar that comes or goes changes the pane's width inside and nothing else: the chart then keeps
    // the scale it has, or takes a smaller one, so it cannot go back and forth between two sizes. It keeps
    // the height it was laid out for as well: a pane that a card under it made shorter, and so gave a scroll
    // bar, is not drawn smaller under the press that opened the card.
    const same = laid.talk && laid.walk === walk && laid.map === map && laid.outer === pane.offsetWidth && laid.height >= pane.clientHeight;
    const tall = same ? laid.height : pane.clientHeight;
    const made = talk
      ? scaled({ stops: walk.stops, map, pane: { width, height: roomIn(tall) }, measure: faced, ...(same ? { most: laid.scale } : {}) })
      : { ...chart({ stops: walk.stops, map, width, measure: faced }), scale: 1 };
    const { scale } = made;
    const held = laid.walk === walk ? laid.steps.findIndex(({ entry }) => entry === document.activeElement) : -1;
    // Another walkthrough's chart, and a call that starts or ends, are drawn at the board's own size.
    if (laid.walk !== walk || laid.talk !== talk) lens.reset();
    const own = { width: made.width, height: made.height };
    size(own, scale);
    // Words in the first ink that the board draws at 14px or more are set light, as the page's own are. The
    // person's zoom does not count: the weight would change under the fingers.
    sheet.dataset.light = String(WORDS * scale >= LIGHT_FROM);
    list.setAttribute("aria-label", `${walk.title}: ${count(of, "stop")}`);

    const steps = made.cards.map((card, at) => {
      const stop = walk.stops[at];
      const entry = button("step", "", () => press(at));
      entry.dataset.stop = String(card.stop);
      entry.dataset.rows = String(card.rows);
      Object.assign(entry.style, { left: `${card.x}px`, top: `${card.y}px`, width: `${card.width}px`, height: `${card.height}px` });
      entry.addEventListener("keydown", (event) => onKey(event, at));
      // The step the keyboard came to is brought whole into the pane: a browser leaves one that the pane's
      // edge cuts as it is.
      entry.addEventListener("focus", () => entry.matches(":focus-visible") && lens.show(entry));
      // Space is taken on its way down: on its way up a button would press itself.
      entry.addEventListener("keyup", (event) => event.key === " " && event.preventDefault());
      const number = make("span", "stop-n");
      number.setAttribute("aria-hidden", "true");
      // A file and its lines are set in the code's face; "On the map" is in the page's own.
      const where = make("span", typeof stop.path === "string" ? "step-where" : "step-where on-map", card.where);
      entry.append(number, make("span", "step-label", stop.label), where);
      const item = make("li");
      item.append(entry);
      return { entry, number, where, name: stepName(walk, at, map) };
    });
    list.replaceChildren(...steps.map(({ entry }) => entry.parentElement));
    // A card of one row holds the whole of where its stop is: the chart gave it one row because that fits.
    // On two rows a stop in a file is fitted to the room its card turns out to have.
    const files = fileLabels(walk.stops);
    steps.forEach(({ where }, at) => {
      const { path, start, end } = walk.stops[at];
      if (made.cards[at].rows !== 2 || typeof path !== "string" || !Number.isInteger(start) || !Number.isInteger(end)) return;
      const { text, whole } = stepWhere({ file: files[at], start, end, room: where.clientWidth, wide: (words) => faced(words, FACES.code) });
      put(where, text);
      // What gave way is a pointer's hover away. A finger has no hover: the step's name says the file and its
      // lines to whoever cannot see them, and the stop's card says them once the step is picked.
      if (text === whole) where.removeAttribute("title");
      else where.title = whole;
    });

    const threads = made.threads.map((thread) => {
      const group = drawn("g", { class: "thread", "data-from": thread.from, "data-to": thread.to });
      const head = drawn("path", { class: "thread-head" });
      group.append(drawn("path", { class: "thread-line", d: pathThrough(thread.points, TUCK) }), head);
      return { group, head, end: thread.points[thread.points.length - 1] };
    });
    lines.replaceChildren(...threads.map(({ group }) => group));

    words.replaceChildren(
      ...made.whens.map((when) => {
        const box = make("span", "flow-when", when.text);
        box.dataset.side = when.side;
        box.dataset.align = when.align;
        Object.assign(box.style, { left: `${when.x}px`, top: `${when.y}px`, width: `${when.width}px`, height: `${when.lines * 16}px` });
        return box;
      }),
      ...made.enters.map((enter) => {
        const box = make("span", "flow-enter");
        Object.assign(box.style, { left: `${enter.x}px`, top: `${enter.y}px`, width: `${enter.width}px`, height: `${enter.lines * 16}px` });
        const said = make("span", "flow-enter-words");
        said.append(make("span", "label", enter.part));
        box.append(said);
        return box;
      }),
    );

    laid = { walk, map, width, outer: pane.offsetWidth, height: tall, talk, scale, own, steps, threads };
    // The zoom is kept inside the new chart's reach, and the draw under way draws it.
    laying = true;
    lens.refresh();
    laying = false;
    if (held !== -1) steps[held]?.entry.focus({ preventScroll: true });
    return true;
  }

  /** Each step's and each thread's state, and the person's pick. Only what changed is touched. */
  function mark() {
    const { trace } = view;
    const picked = pickedAt();
    const tab = stopAt();
    laid.steps.forEach(({ entry, number, name }, at) => {
      const is = trace.steps[at] ?? "coming";
      if (entry.dataset.state !== is) {
        entry.dataset.state = is;
        if (is === "current") entry.setAttribute("aria-current", "step");
        else entry.removeAttribute("aria-current");
        put(number, is === "heard" ? "✓" : String(at + 1));
        entry.setAttribute("aria-label", is === "heard" ? `${name} Heard.` : name);
      }
      if (entry.getAttribute("aria-pressed") !== String(at === picked)) entry.setAttribute("aria-pressed", String(at === picked));
      entry.tabIndex = at === tab ? 0 : -1;
    });
    let reordered = false;
    laid.threads.forEach(({ group, head, end }, k) => {
      const is = trace.moves[k]?.state ?? "coming";
      if (group.dataset.move === is) return;
      group.dataset.move = is;
      head.setAttribute("d", headAt(end, is === "current" ? HEAD.current : HEAD.rest));
      reordered = true;
    });
    // A way that is heard or in play is drawn over the ones that are not, where they share a bar.
    if (reordered) lines.append(...[...laid.threads].sort((a, b) => OVER[a.group.dataset.move] - OVER[b.group.dataset.move]).map(({ group }) => group));
  }

  /**
   * Bring a step into the pane's sight, by moving the pane alone: up or down only when the step is not
   * whole in it. Across a chart that is wider than its pane, the step goes to the middle at the board's own
   * size, where only a chart that branches on a narrow board is so wide; in a chart the person has drawn
   * larger, only a step the pane's sides cut is moved, and one that is whole in sight stays where it is.
   */
  function bring(at) {
    const entry = laid.steps[at]?.entry;
    if (!entry || pane.clientWidth === 0) return;
    // The rects are in the window's px, and the pane scrolls in the page's own.
    const by = drawnBy(pane);
    const box = pane.getBoundingClientRect();
    const card = entry.getBoundingClientRect();
    // What a control that floats over the pane's lower corner covers is no room to show a step in.
    const foot = box.bottom - lens.plate() * by;
    if (card.top - WORDS_OVER * laid.scale * lens.zoom() * by < box.top || card.bottom > foot) pane.scrollTop += (card.top - box.top - (foot - box.top - card.height) / 2) / by;
    if (pane.scrollWidth > pane.clientWidth && (lens.zoom() === 1 || card.left < box.left || card.right > box.right)) pane.scrollLeft += (card.left - box.left - (box.width - card.width) / 2) / by;
    scroll = { left: pane.scrollLeft, top: pane.scrollTop };
  }

  /** The stop in play, brought into sight. */
  function reveal() {
    if (mode === "chart" && laid.walk === view?.walk) bring(view.at);
  }

  /** What the chart shows as it comes into sight: the step the person picked, once they have the board; else the stop in play. */
  function arrive() {
    const picked = pickedAt();
    bring(view.taken && picked !== -1 ? picked : view.at);
  }

  /**
   * A pane that got shorter, as when a card opens under it, keeps whole the step the eye is on: the one the
   * person picked, else the stop in play while the board follows. Only a step the shorter pane cut is
   * moved, and only as far as shows it: one that was out of sight stays where the person left it. A step
   * that stood whole in the pane to within a pixel was in sight.
   *
   * @param {number} was how tall the pane was
   */
  function hold(was) {
    const picked = pickedAt();
    const entry = laid.steps[picked !== -1 ? picked : view.taken ? -1 : view.at]?.entry;
    if (!entry || laid.walk !== view.walk) return;
    // Where the step stands under the pane's top, in the page's own px, as the pane's heights are.
    const by = drawnBy(pane);
    const box = pane.getBoundingClientRect();
    const card = entry.getBoundingClientRect();
    const [top, bottom] = [(card.top - box.top) / by, (card.bottom - box.top) / by];
    const cut = bottom - pane.clientHeight;
    if (cut <= 0 || bottom > was + EDGE || top < -EDGE) return;
    pane.scrollTop += Math.min(cut + UNDER * laid.scale * lens.zoom(), top);
    scroll = { left: pane.scrollLeft, top: pane.scrollTop };
  }

  function showChart() {
    const { walk, map } = view;
    const width = pane.clientWidth;
    // A pane with no width, as when another level shows, keeps the chart it has: only its marks change. So
    // does a pane that only lost height. In a call the chart is as large as the pane's height lets it be, so
    // it is laid out again for a pane that has more height than it was laid out for. A chart the person has
    // drawn larger or smaller keeps its layout until the pane itself changes: a scroll bar that came with the
    // zoom, and a pane that only changed height, change nothing.
    const zoomed = lens.zoom() !== 1;
    const narrower = zoomed ? laid.outer !== pane.offsetWidth : laid.width !== width;
    const resized = width > 0 && (narrower || laid.talk !== talks(view.live, width) || (laid.talk && !zoomed && pane.clientHeight > laid.height));
    const another = laid.walk !== walk;
    const fresh = another || laid.map !== map || resized;
    // The same chart laid out again at a zoom of the person's keeps at the pane's middle what stood there.
    const back = fresh && zoomed && !another ? lens.hold() : null;
    if (fresh && !lay()) return;
    mark();
    // While the board follows the walkthrough the stop in play is kept in sight; once the person has the
    // board, her stops move the gold and not the pane.
    const moved = marked.walk !== walk || marked.at !== view.at;
    marked = { walk, at: view.at };
    if (back && lens.zoom() !== 1) back();
    else if (fresh) arrive();
    else if (moved && !view.taken) reveal();
  }

  // ───────────── a walkthrough that is still being made ─────────────

  /** The stops' names as they are settled on, down a thread: the one being settled now is the last. */
  function showDraft() {
    const { title: called = "", labels = [] } = view.draft;
    const following = pane.scrollHeight - pane.scrollTop - pane.clientHeight <= FOLLOWING;
    making.setAttribute("aria-label", called ? `${called}: the stops chosen so far` : "The stops chosen so far");
    while (making.children.length > labels.length) making.lastElementChild.remove();
    for (const [index, text] of labels.entries()) {
      let item = making.children[index];
      if (!item) {
        item = make("li", "flow-made");
        item.append(make("span", "stop-n", String(index + 1)), make("span", "step-label"));
        making.append(item);
      }
      put(item.querySelector(".step-label"), text);
      // The ones before the last step back, by ink alone.
      item.classList.toggle("settled", index < labels.length - 1);
    }
    if (following) pane.scrollTop = pane.scrollHeight;
  }

  // ───────────── with no walkthrough laid on ─────────────

  const title = make("h3", "flow-none-title");
  title.tabIndex = -1;
  const about = make("p", "fine flow-none-about");
  const walksLabel = make("p", "label flow-none-label", "On the board");
  walksLabel.id = `flow-walks-${id}`;
  const walksList = make("ul", "group flow-rows");
  walksList.setAttribute("aria-labelledby", walksLabel.id);
  const triesLabel = make("p", "label flow-none-label");
  triesLabel.id = `flow-tries-${id}`;
  const triesList = make("ul", "group flow-rows");
  triesList.setAttribute("aria-labelledby", triesLabel.id);
  // What a press on a question answers with, before a call: said where it was pressed.
  const answer = make("div", "flow-answer");
  answer.setAttribute("role", "status");
  page.append(title, about, walksLabel, walksList, triesLabel, triesList, answer);
  /** What the two lists were last drawn from, to draw them again only when that changes. */
  let listed = { walks: "", tries: "", live: null };

  /** A row of a list on the page: a cell with the mark that says it can be pressed. */
  function row(text, onPress, sub) {
    const cell = button("cell", text, onPress);
    if (sub) cell.append(make("span", "cell-sub", sub));
    const go = make("span", "cell-go");
    go.setAttribute("aria-hidden", "true");
    cell.append(go);
    const item = make("li");
    item.append(cell);
    return item;
  }

  /** A question was pressed. Before a call it is an example: the page says what to do first. */
  function ask(question) {
    if (!onAsk) return;
    const taken = onAsk(question) === true;
    if (view?.live || taken) return;
    const banner = make("div", "banner");
    const dot = make("span", "banner-mark", "●");
    dot.setAttribute("aria-hidden", "true");
    // The stylesheet shows the one that is true of the call: not started, or on its way.
    const says = make("p");
    says.append(make("span", "flow-answer-rest", "Press Start first. Then pick a question, or just ask."), make("span", "flow-answer-joining", "The call is starting. Pick a question once it's on, or just ask."));
    banner.append(dot, says);
    answer.replaceChildren(banner);
  }

  /** The part the person points at or stands on, as the page names it, or `null`. */
  function subject() {
    const pointed = view.pick?.kind === "part" ? view.pick.id : view.spot?.part;
    const part = pointed && Array.isArray(view.map?.parts) ? view.map.parts.find((one) => one.id === pointed) : null;
    return part?.name ? { kind: "part", name: part.name } : null;
  }

  function showPage() {
    const walks = view.walks ?? [];
    const name = named();
    put(title, walks.length > 0 ? "Pick a walkthrough" : "No walkthrough yet");
    put(
      about,
      walks.length > 0
        ? "Each one's stops are drawn here, with what leads to each and where the code decides."
        : `Ask how something works, and ${name || "the answer"} ${name ? "walks you through the answer" : "is walked through here"}. Its stops are drawn here, with what leads to each and where the code decides.`,
    );
    walksLabel.hidden = walksList.hidden = walks.length === 0;
    const held = page.contains(document.activeElement) ? document.activeElement.dataset.key : undefined;
    const walksNow = JSON.stringify(walks.map((walk) => [walk.id, walk.title, walk.stops.length]));
    if (walksNow !== listed.walks) {
      walksList.replaceChildren(
        ...walks.map((walk) => {
          const item = row(walk.title, () => onOpen(walk.id), count(walk.stops.length, "stop"));
          item.firstElementChild.dataset.key = `walk:${walk.id}`;
          return item;
        }),
      );
    }
    // The questions the welcome gives, and before them the one about what the person points at or stands on:
    // the question that takes the persona up on an offer to walk through it.
    const pointed = subject();
    const tries = [...(pointed ? [offerQuestion(pointed)] : []), ...questions];
    const triesNow = JSON.stringify(tries);
    if (triesNow !== listed.tries) {
      triesList.replaceChildren(
        ...tries.map((question) => {
          const item = row(question, () => ask(question));
          item.firstElementChild.dataset.key = `ask:${question}`;
          return item;
        }),
      );
    }
    triesLabel.hidden = triesList.hidden = tries.length === 0;
    if (view.live !== listed.live || triesNow !== listed.tries) {
      // Before a call the questions are examples of what to ask; in one, each asks itself when pressed.
      put(triesLabel, view.live ? (onAsk ? "Try asking" : "Try asking, out loud") : "Once you're talking, try");
      const pressed = view.live && Boolean(onAsk);
      for (const cell of triesList.querySelectorAll(".cell")) {
        cell.setAttribute("aria-disabled", String(!pressed));
        cell.lastElementChild.hidden = !pressed;
      }
      // What a press was answered with was true of the state the call has now left.
      if (view.live !== listed.live) answer.replaceChildren();
    }
    listed = { walks: walksNow, tries: triesNow, live: view.live };
    // A row that was drawn again keeps the focus it held.
    if (held && !page.contains(document.activeElement)) [...page.querySelectorAll("[data-key]")].find((cell) => cell.dataset.key === held)?.focus({ preventScroll: true });
  }

  // ───────────── the pane's own size and scroll ─────────────

  pane.addEventListener(
    "scroll",
    () => {
      if (pane.clientWidth > 0) scroll = { left: pane.scrollLeft, top: pane.scrollTop };
    },
    { passive: true },
  );
  /** The pane is looked at as it now is: one that came back on the page, and one that is another size. */
  function sized() {
    const there = pane.clientWidth > 0;
    const back = there && !seen;
    const was = tall;
    seen = there;
    tall = pane.clientHeight;
    if (!there || !view) return;
    // A pane that comes back on the page has lost its scroll: it is put back, and then what is marked is in sight.
    if (back) [pane.scrollLeft, pane.scrollTop] = [scroll.left, scroll.top];
    if (mode !== "chart") return;
    showChart();
    if (back) arrive();
    else if (tall < was) hold(was);
  }
  new ResizeObserver(sized).observe(pane);

  return {
    node,
    tools: [keep],
    zoom: lens,
    onSaid(tell) {
      say = tell;
    },
    /**
     * Draw `view`: its walkthrough's chart, its draft's stops, or the page with neither.
     *
     * @param {View} next
     */
    show(next) {
      view = next;
      const now = next.walk ? "chart" : next.draft ? "draft" : "page";
      if (now !== mode) {
        mode = now;
        world.hidden = now !== "chart";
        making.hidden = now !== "draft";
        page.hidden = now !== "page";
        pane.scrollTop = pane.scrollLeft = 0;
        scroll = { left: 0, top: 0 };
      }
      keep.hidden = now !== "chart";
      // The size is the chart's: the stops of one that is being made, and the page with none, have none to
      // change, and keep the browser's own gestures (`data-mode`, on the pane).
      lens.control.hidden = now !== "chart";
      pane.dataset.mode = now;
      if (now === "chart") showChart();
      else if (now === "draft") showDraft();
      else showPage();
      if (now !== "chart") lens.refresh();
    },
    /** Bring the stop in play into the pane's sight, by moving the pane alone. */
    reveal,
    /**
     * The level is about to be measured and moved as a whole: it looks at its pane now, while it stands at
     * rest, so that its own observer, which hears of the pane a frame later and in the middle of the move,
     * finds nothing to do.
     */
    still: sized,
    /** The step of the stop in play, for whoever leads back to it once it is out of sight; `null` where no chart is drawn. */
    inPlay: () => (mode === "chart" && laid.walk === view?.walk ? (laid.steps[view.at]?.entry ?? null) : null),
    /**
     * Where a stop stands at this level, for a move that comes out of it or goes back into it: its step on
     * the chart; `null` where no chart is drawn.
     *
     * @param {{stop: number|null}} subject the stop, from 0
     * @returns {HTMLElement|null}
     */
    anchor: ({ stop }) => (mode === "chart" && laid.walk === view?.walk && Number.isInteger(stop) ? (laid.steps[stop]?.entry ?? null) : null),
    /** Where the keyboard lands on arriving: the step the Tab key stops at, or the page's title. */
    focusTarget() {
      if (mode === "chart" && laid.steps.length > 0) return laid.steps[stopAt()].entry;
      return mode === "page" ? title : pane;
    },
  };
}
