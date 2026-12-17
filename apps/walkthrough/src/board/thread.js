/**
 * The thread: how the board moves, so that the eye is carried from where a
 * thing was to where it is.
 *
 * The board's levels are a stack, the Map under the Flow under the Code. A
 * level over another is a sheet: it opens out of a block of the level under
 * it (a part's card, a step) and closes back into that block. On its block
 * it is drawn small, with what it shows of the block fitted inside it, and
 * it travels as a whole by one transform about its own corner. The level
 * under it is the ground: it is never moved and never faded, and is
 * covered or uncovered. With a sheet runs one zoom frame, four hairlines
 * from the block's outline to the outline of what it becomes (`zoomRect`);
 * and a dot may run a line from one place to the next (`runAlong`). Both
 * are in the ink of whoever moved the board.
 *
 * Three moves are made of this. `move` takes the pane from one level to
 * another as a sheet out of its block or back into it. `fade` takes it
 * there where nothing came out of anything: the level that is left goes,
 * and then the one that arrives comes, from most of its ink, so the pane
 * is never blank between the two. `hop` takes a sheet from one block
 * of its ground to another: it closes into the first, what it shows is
 * changed while it is closed, and it opens out of the second.
 *
 * There is no move to end, only levels. Each level has at most one flight,
 * and the flight's own animation ends it. A new move reads where each
 * level is drawn at that moment and sets it off from there: nothing is
 * queued, nothing waits on a timer, and nothing jumps. A level that left
 * is hidden before its animation is let go; when no flight is left, every
 * level but the one in front is taken away.
 *
 * Only transforms and opacity are animated, by the browser's own
 * animations. A rect is read in the window's px and written in the page's
 * own (`drawnBy`). Where motion is not welcome, and for a level that
 * cannot be animated, nothing here moves and no mark is drawn: each move
 * answers that it did not, and `cut` leaves the page as a finished move
 * would.
 */
import { DIM, calm, fromFirstFrame, matrixOf, pace } from "../motion.js";
import { drawnBy } from "../pagescale.js";

/** @typedef {{x: number, y: number, width: number, height: number}} Box a rect inside a host, in the page's own px, from the host's corner */
/**
 * @typedef {Element|{nodes: Element[], clip?: Element, rested?: <T>(act: () => T) => T}} Anchor where something
 *   stands: an element, or several taken together, as much of them as `clip` shows. Elements that slide inside
 *   their level give `rested`, which runs a reading of them with each where it comes to rest
 */
/** @typedef {"persona"|"person"|"page"} Tone whose move it is, for the ink of what travels */
/** @typedef {{x: number, y: number, s: number, o: number}} Pose how a level is drawn: how far it is moved, how many times its size, and how much of it shows */

/** The least and the most a sheet is drawn at on its block: smaller is a speck, and larger is a second page over the first. */
export const SHEET = Object.freeze({ least: 0.08, most: 0.5 });
/**
 * How much of a sheet's time has gone when it is whole in sight as it opens, while it is still by its block;
 * and for how much of its time it keeps what it shows as it closes, by when it is nearly on its block: it goes
 * as it lands, so the block's own words come back through it.
 */
const SEEN = { open: 0.15, close: 0.45 };
/**
 * The way from one block of the ground to another, as shares of its time: when the sheet is closed on the
 * block it leaves (`closed`), and for how much of that leg it keeps what it shows (`kept`); the stretch in
 * which a dot runs the ground's own line between the two (`dot`); when the sheet sets off from the block it
 * comes to (`opens`), and how much of that leg has gone when it is whole in sight (`seen`). Between the two
 * legs the ground is seen whole and still.
 */
export const WAY = Object.freeze({ closed: 0.35, kept: 0.6, dot: Object.freeze({ from: 0.2, to: 0.58 }), opens: 0.58, seen: 0.25 });
/** For how much of its time a zoom frame is whole, before it goes over the rest. */
const FRAMED = 0.6;
/**
 * A sheet that shows less of itself than this is as good as unseen: nothing is seen to go into a block with it,
 * so it has no frame, and it is taken off the pane at once instead of being closed.
 */
const FAINT = 0.15;
/** A dot shows over the first tenth of its run, and goes over the last fifth. */
const DOT = { shown: 0.1, going: 0.8 };
/** The length a frame's line is laid out at, which the stylesheet gives it: it is drawn longer or shorter by scale alone. */
const UNIT = 100;
/** How thick a frame's line is, which the stylesheet gives it too. */
const WEIGHT = 2;
/** What stands for a block that is out of the pane's sight: a stub at the pane's edge, no larger than this. */
const STUB = { width: 24, height: 16 };
/** No level: what a press reaches while a sheet is on its way between two blocks. */
const NOBODY = "";

const REST = Object.freeze({ x: 0, y: 0, s: 1, o: 1 });
/** A level's place as a transform: moved, then drawn `s` times its size from its own corner. */
const placed = ({ x, y, s }) => `translate(${x}px, ${y}px) scale(${s})`;
const flat = (pose) => pose.x === 0 && pose.y === 0 && pose.s === 1;
const sized = (box) => Boolean(box) && box.width > 0 && box.height > 0;
/** The time in milliseconds, on the clock the page's animations run by. */
const clock = () => performance.now();
/** An element is left with no `style` of a move's: one that was written and taken back leaves the attribute empty. */
const bare = (node) => {
  if (typeof node.getAttribute === "function" && node.getAttribute("style") === "") node.removeAttribute("style");
};

/**
 * What travels in each pane, by the pane: a frame or a dot is its thread's to count and to take away, whoever
 * drew it.
 */
const threads = new WeakMap();

/**
 * Notes a mark with the thread of the pane it is drawn in.
 *
 * @param {Element} host where the mark is drawn
 * @param {() => void} drop takes the mark away at once
 * @returns {() => void} to be called once the mark is gone, however it went
 */
function noted(host, drop) {
  let owner = null;
  for (let at = host; at && !owner; at = at.parentElement) owner = threads.get(at) ?? null;
  owner?.marks.add(drop);
  return () => {
    if (owner?.marks.delete(drop)) owner.gone();
  };
}

/**
 * Where an anchor stands inside `host`: the box that holds its elements, cut to what `clip` shows of them.
 *
 * @param {Element} host
 * @param {Anchor|null|undefined} anchor
 * @returns {Box|null} `null` for an anchor that is not drawn
 */
export function within(host, anchor) {
  const { nodes, clip = null, rested = (act) => act() } = anchor && "nodes" in anchor ? anchor : { nodes: anchor ? [anchor] : [] };
  const rects = rested(() => nodes.filter(Boolean).map((node) => node.getBoundingClientRect()));
  if (rects.length === 0 || rects.every((rect) => rect.width === 0 && rect.height === 0)) return null;
  let [left, top, right, bottom] = [Math.min(...rects.map((rect) => rect.left)), Math.min(...rects.map((rect) => rect.top)), Math.max(...rects.map((rect) => rect.right)), Math.max(...rects.map((rect) => rect.bottom))];
  if (clip) {
    const seen = clip.getBoundingClientRect();
    // What the clip does not show at all stands at its nearest edge, a line thick.
    [left, right] = [Math.min(Math.max(left, seen.left), seen.right), Math.max(Math.min(right, seen.right), seen.left)];
    [top, bottom] = [Math.min(Math.max(top, seen.top), seen.bottom), Math.max(Math.min(bottom, seen.bottom), seen.top)];
  }
  // The rects are in the window's px; a transform is written in the page's own, from the host's own corner,
  // to a hundredth of a px.
  const by = drawnBy(host);
  const around = host.getBoundingClientRect();
  const own = (length) => Math.round((length / by) * 100) / 100;
  return { x: own(left - around.left) - (host.clientLeft || 0), y: own(top - around.top) - (host.clientTop || 0), width: own(right - left), height: own(bottom - top) };
}

/** A box that is out of the room's sight, as a stub at the room's nearest edge; any other as it is. */
function inSight(box, room) {
  if (box.x < room.width && box.x + box.width > 0 && box.y < room.height && box.y + box.height > 0) return box;
  const [width, height] = [Math.min(box.width, STUB.width), Math.min(box.height, STUB.height)];
  const along = (middle, size, most) => Math.min(Math.max(middle, size / 2), Math.max(size / 2, most - size / 2)) - size / 2;
  return { x: along(box.x + box.width / 2, width, room.width), y: along(box.y + box.height / 2, height, room.height), width, height };
}

/**
 * A sheet closed onto its block: drawn as many times smaller as fits what it shows of the block (`landing`)
 * inside the block, middle on middle, and not yet seen.
 *
 * @param {Box} block
 * @param {Box} landing
 * @returns {Pose}
 */
function closedOn(block, landing) {
  const s = Math.min(SHEET.most, Math.max(SHEET.least, Math.min(block.width / landing.width, block.height / landing.height)));
  return { x: block.x + block.width / 2 - s * (landing.x + landing.width / 2), y: block.y + block.height / 2 - s * (landing.y + landing.height / 2), s, o: 0 };
}

/** A box of a level at rest, where a level drawn at `pose` has it. */
const posed = (box, pose) => ({ x: pose.x + pose.s * box.x, y: pose.y + pose.s * box.y, width: pose.s * box.width, height: pose.s * box.height });

/** One of a frame's four lines at a box: where it stands, and how long it is drawn. */
function lineAt(side, box) {
  if (side === "top") return `translate(${box.x}px, ${box.y}px) scaleX(${box.width / UNIT})`;
  if (side === "bottom") return `translate(${box.x}px, ${box.y + box.height - WEIGHT}px) scaleX(${box.width / UNIT})`;
  if (side === "left") return `translate(${box.x}px, ${box.y}px) scaleY(${box.height / UNIT})`;
  return `translate(${box.x + box.width - WEIGHT}px, ${box.y}px) scaleY(${box.height / UNIT})`;
}

/**
 * A zoom frame: four hairlines that run from one box's outline to another's inside `host`, whole for the
 * first of the way and gone at its end. It says that what stands in the second box came out of the first.
 * `host` is a positioned element that clips what is drawn in it.
 *
 * @param {Element} host
 * @param {Box} from
 * @param {Box} to
 * @param {{tone?: Tone, duration: number, easing: string}} how
 * @returns {() => void} takes the frame away at once
 */
export function zoomRect(host, from, to, { tone = "page", duration, easing }) {
  if (calm() || typeof host.animate !== "function") return () => {};
  const frame = document.createElement("div");
  frame.className = "thread-frame";
  frame.dataset.tone = tone;
  frame.setAttribute("aria-hidden", "true");
  const lines = ["top", "bottom", "left", "right"].map((side) => {
    const line = document.createElement("i");
    line.dataset.side = side;
    frame.append(line);
    return [line, side];
  });
  host.append(frame);
  if (typeof frame.animate !== "function") {
    frame.remove();
    return () => {};
  }
  const moving = lines.map(([line, side]) => line.animate([{ transform: lineAt(side, from) }, { transform: lineAt(side, to) }], { duration, easing, fill: "both" }));
  const fade = frame.animate([{ opacity: 1 }, { opacity: 1, offset: FRAMED }, { opacity: 0 }], { duration, fill: "both" });
  fromFirstFrame([...moving, fade]);
  let gone = false;
  let forget = () => {};
  const drop = () => {
    if (gone) return;
    gone = true;
    for (const run of [...moving, fade]) run.cancel();
    frame.remove();
    forget();
  };
  forget = noted(host, drop);
  fade.onfinish = drop;
  return drop;
}

/**
 * A dot that runs through `points` inside `host`, and goes with its run: the way from one place to the next.
 * It runs the whole of its line at one speed, so that every stretch of the way is seen for as long as it is
 * long. In an `svg` host it is a circle of the picture, and the points are the picture's own.
 *
 * @param {Element} host a positioned element, or an `svg`
 * @param {{x: number, y: number}[]} points
 * @param {{tone?: Tone, duration: number, delay?: number, size?: number}} how `size` is the dot's radius in an
 *   `svg` host, in the picture's own units
 * @returns {() => void} takes the dot away at once
 */
export function runAlong(host, points, { tone = "persona", duration, delay = 0, size = 5 }) {
  if (calm() || typeof host.animate !== "function" || points.length < 2) return () => {};
  const drawn = host.namespaceURI === "http://www.w3.org/2000/svg";
  const dot = drawn ? document.createElementNS(host.namespaceURI, "circle") : document.createElement("i");
  dot.setAttribute("class", "thread-dot");
  dot.setAttribute("data-tone", tone);
  dot.setAttribute("aria-hidden", "true");
  if (drawn) dot.setAttribute("r", String(size));
  host.append(dot);
  if (typeof dot.animate !== "function") {
    dot.remove();
    return () => {};
  }
  const legs = points.slice(1).map((point, at) => Math.hypot(point.x - points[at].x, point.y - points[at].y));
  const far = legs.reduce((sum, leg) => sum + leg, 0) || 1;
  let run = 0;
  const way = points.map((point, at) => {
    if (at > 0) run += legs[at - 1];
    return { transform: `translate(${point.x}px, ${point.y}px)`, offset: Math.min(1, run / far) };
  });
  way[way.length - 1].offset = 1;
  const timing = { duration, easing: "linear", delay, fill: "both" };
  const runs = fromFirstFrame([dot.animate(way, timing), dot.animate([{ opacity: 0 }, { opacity: 1, offset: DOT.shown }, { opacity: 1, offset: DOT.going }, { opacity: 0 }], timing)]);
  let over = false;
  let forget = () => {};
  const drop = () => {
    if (over) return;
    over = true;
    for (const one of runs) one.cancel();
    dot.remove();
    forget();
  };
  forget = noted(host, drop);
  runs[1].onfinish = drop;
  return drop;
}

/**
 * The stack of the board's levels, and the moves between them.
 *
 * @param {object} options
 * @param {HTMLElement} options.pane the pane the levels lie in, one over another: it clips them
 * @param {Record<string, HTMLElement>} options.wrappers each level's own element in the pane, by its name
 * @param {readonly string[]} options.order the levels' names, the ground first
 * @param {(name: string) => void} [options.onLeft] a level that left is about to be taken off the pane, while
 *   it still has its size
 * @param {() => void} [options.onRest] nothing moves any more
 * @returns {{
 *   measure: (name: string, anchor: Anchor|null|undefined) => Box|null,
 *   move: (given: {from: string, to: string, block: Box|null, landing: Box|null, tone?: Tone}) => boolean,
 *   fade: (given: {from: string, to: string, under?: boolean}) => boolean,
 *   hop: (given: {sheet: string, ground: string, out: {block: Box|null, landing: Box|null},
 *     swap: () => {block: Box|null, landing: Box|null}|null}) => boolean,
 *   cut: (keep?: string[]) => void, busy: (name?: string) => boolean,
 *   rested: <T>(name: string, act: () => T) => T, settle: () => void}}
 *   `measure` says where an anchor of a level stands in the pane with the level at rest, whatever flight the
 *   level is on; `null` for what is not drawn. `move` takes the pane from one level to another, the one
 *   under as the ground and the one over as a sheet out of `block` (where the subject stands in the ground)
 *   onto `landing` (where it stands in the sheet), and answers whether it could: with no block or no landing
 *   it moves nothing. `fade` takes the pane there with nothing travelling: the level that is left goes out
 *   over the first half of the page's own time, and the one that arrives comes in over the second, from
 *   most of its ink; each from however much of it shows now, and for as much less time. With `under`, a ground
 *   that a sheet in flight stands on goes with the sheet, where it shows, in place of at once. `hop`
 *   takes a sheet from one block of its ground to another: it closes into `out.block`, `swap` is run once it
 *   is closed, to change what the sheet shows and say the block it now comes out of and where the subject
 *   stands in it, and the sheet opens from there. It has no frame: the way between the two blocks is the
 *   ground's own to draw. `swap` is run sooner where the hop is cut, settled or taken over, and never
 *   twice. `cut` ends everything at once, makes a change that was owed, and leaves only the levels named.
 *   `busy` says whether anything moves or is owed, or with a name whether that level is in flight. `rested`
 *   runs `act` with a level drawn where it rests though it is in flight, for a level that is shown something
 *   and measures itself as it draws. `settle` is `cut`, keeping the level in front: for a script that needs
 *   the page at rest
 */
export function createThread({ pane, wrappers, order, onLeft = () => {}, onRest = () => {} }) {
  /**
   * The flight each level is on: its animations, the one that moves it and how long that lasts from when it
   * was made, whether the level stands where it is for it, and whether it ends at rest, away, or closed on a
   * block.
   */
  const flights = new Map();
  /** Every mark that travels in the pane now, whoever drew it: each is the way to take it away. */
  const marks = new Set();
  /** The way to take away the frame of the move under way; `null` with none. */
  let framed = null;
  /** The shadow each sheet has while it is in the air: a box of its own, under the sheet, that moves with it. */
  const edges = new Map();
  /** The level the newest move goes to: the one that is left in the pane once nothing moves. */
  let front = null;
  /** The change a hop still owes its sheet; `null` with none owed. */
  let owed = null;
  /** Whether everything is being ended at once: what goes then is not told of one by one. */
  let cutting = false;

  const rank = (name) => order.indexOf(name);
  const room = () => ({ width: pane.clientWidth, height: pane.clientHeight });
  /** Whether nothing here can move: motion is not welcome, or the levels cannot be animated. */
  const still = (name) => calm() || typeof wrappers[name].animate !== "function";
  const busy = () => flights.size > 0 || marks.size > 0 || owed !== null;

  function edgeOf(name) {
    if (!edges.has(name)) {
      const edge = document.createElement("div");
      edge.className = "thread-edge";
      edge.setAttribute("aria-hidden", "true");
      edge.hidden = true;
      wrappers[name].before(edge);
      edges.set(name, edge);
    }
    return edges.get(name);
  }

  /**
   * Where a level is drawn now: a level in flight where its animations have it, any other at rest. It is
   * read at the moment it is asked for: a browser may move an element on within one task.
   *
   * @returns {Pose}
   */
  function drawnAt(name) {
    if (!flights.has(name)) return REST;
    const style = getComputedStyle(wrappers[name]);
    const opacity = parseFloat(style.opacity);
    const o = Number.isFinite(opacity) ? opacity : 1;
    const matrix = matrixOf(style.transform);
    return matrix && matrix.sx > 0 ? { x: matrix.x, y: matrix.y, s: matrix.sx, o } : { ...REST, o };
  }

  /** Ends a level's flight where the level stands, with nothing done after it. */
  function halt(name) {
    const flight = flights.get(name);
    if (!flight) return;
    flights.delete(name);
    for (const run of flight.runs) run.cancel();
    const edge = edges.get(name);
    if (!edge) return;
    edge.hidden = true;
    edge.style.pointerEvents = "";
    bare(edge);
  }

  /** Takes a level off the pane. Whoever holds it is told first, while it still has its size. */
  function leave(name) {
    if (wrappers[name].hidden) return;
    onLeft(name);
    wrappers[name].hidden = true;
  }

  /**
   * Says which levels a press reaches: at rest every level (`null`), and while the pane moves the level the
   * move goes to and no other, so that nothing which leaves stands between a press and what it is aimed at.
   */
  function reach(to) {
    for (const name of order) {
      wrappers[name].style.pointerEvents = to === null || name === to ? "" : "none";
      bare(wrappers[name]);
    }
  }

  /** Every level but the one in front is taken away once no level moves, and the place is told once nothing does. */
  function tidy() {
    if (flights.size > 0) return;
    if (front !== null) {
      for (const name of order) if (name !== front) leave(name);
      reach(null);
    }
    if (!busy()) onRest();
  }

  /**
   * Runs `act` with a level drawn where it rests, though it is in flight: what the level measures of itself
   * meanwhile is where it stands, not where a move has it. Nothing of that moment is drawn: the flight is
   * covered for the length of the call, in one task, and goes on as it was.
   */
  function rested(name, act) {
    if (!flights.has(name)) return act();
    const cover = wrappers[name].animate([{ transform: "none" }, { transform: "none" }], { duration: 1, fill: "both" });
    try {
      return act();
    } finally {
      cover.cancel();
    }
  }

  /**
   * Makes the change a hop still owes its sheet, with the sheet drawn at rest for as long, and answers what
   * it says of where the sheet now comes from.
   */
  function pay() {
    if (!owed) return null;
    const { sheet, swap } = owed;
    owed = null;
    return rested(sheet, swap);
  }

  /** The frame of the move before is dropped: a new move has its own. */
  function unframe() {
    framed?.();
    framed = null;
  }

  /**
   * Sets a level off from one pose to another, and then to rest, away (which takes it off the pane) or closed
   * on a block (which is where its next leg starts). It is moved by the curve it is given, and shown or let
   * go in even steps of time. A level drawn smaller than the pane has its shadow, a box of its own that goes
   * with it; while it leaves, that box takes the pointer, so a press on what is still drawn of it does
   * nothing. A flight that sets off late holds its first pose until then, and says when it sets off.
   *
   * @param {string} name
   * @param {{from: Pose, target: Pose, duration: number, easing: string, delay?: number}} way
   * @param {Keyframe[]} shows how much of the level shows over that time
   * @param {"rest"|"away"|"closed"} to
   * @param {{then?: () => void, onStart?: () => void}} [after] `then` is what is done at the flight's end in
   *   place of taking the level to rest or away; `onStart` is called as a late flight sets off
   */
  function fly(name, way, shows, to, { then = null, onStart = null } = {}) {
    const wrapper = wrappers[name];
    halt(name);
    const delay = way.delay ?? 0;
    const moves = [{ transform: placed(way.from) }, { transform: placed(way.target) }];
    const timing = { duration: way.duration, easing: way.easing, delay, fill: "both" };
    const even = { duration: way.duration, easing: "linear", delay, fill: "both" };
    const runs = [];
    const flight = { runs, to, flown: null, lasts: delay + way.duration, stands: moves[0].transform === moves[1].transform };
    if (onStart && delay > 0) {
      const lead = wrapper.animate([moves[0], moves[0]], { duration: delay });
      lead.onfinish = () => flights.get(name) === flight && onStart();
      runs.push(lead);
    } else onStart?.();
    const flown = (flight.flown = wrapper.animate(moves, timing));
    runs.push(flown, wrapper.animate(shows, even));
    if (!flat(way.from) || !flat(way.target)) {
      const edge = edgeOf(name);
      if (typeof edge.animate === "function") {
        edge.hidden = false;
        edge.style.pointerEvents = to === "rest" ? "" : "auto";
        bare(edge);
        runs.push(edge.animate(moves, timing), edge.animate(shows, even));
      }
    }
    fromFirstFrame(runs);
    flights.set(name, flight);
    flown.onfinish = () => {
      if (flights.get(name) !== flight) return;
      if (then) return void then();
      // The level is put where the flight left it before the flight is let go: no frame shows it anywhere else.
      if (to === "away") leave(name);
      halt(name);
      tidy();
    };
    return flight;
  }

  /** How long a flight still has to go, in milliseconds, by its own animation's clock. */
  const remaining = (flight) => Math.max(0, flight.lasts - (Number(flight.flown.currentTime) || 0));

  /** A level that opens is whole in sight early, from however much of it shows now. */
  const opening = (o) => [{ opacity: o }, { opacity: 1, offset: SEEN.open }, { opacity: 1 }];
  /** A level that closes keeps what it shows until it is nearly on its block. */
  const closing = (o, kept = SEEN.close) => [{ opacity: o }, { opacity: o, offset: kept }, { opacity: 0 }];

  /**
   * A level over the one the move goes to, which an earlier move left there: one that was on its way off
   * goes on from where it is; one that was not (the ground a sheet was opening over) is taken away at once,
   * for it would be read through what the move uncovers.
   */
  function aside(to, taking) {
    for (const name of order) {
      if (taking.includes(name) || rank(name) < rank(to) || wrappers[name].hidden) continue;
      if (flights.get(name)?.to === "away") continue;
      leave(name);
      halt(name);
    }
  }

  /** Where every level is drawn at this moment. */
  const poses = () => Object.fromEntries(order.map((name) => [name, drawnAt(name)]));

  /** A box measured on a level in flight, as it stands with the level at rest. */
  const atRest = (box, at) => ({ x: (box.x - at.x) / at.s, y: (box.y - at.y) / at.s, width: box.width / at.s, height: box.height / at.s });

  threads.set(pane, {
    marks,
    gone() {
      if (!cutting) tidy();
    },
  });

  const thread = {
    measure(name, anchor) {
      const box = within(pane, anchor);
      return box && flights.has(name) ? atRest(box, drawnAt(name)) : box;
    },
    move({ from, to, block, landing, tone = "page" }) {
      if (still(to) || !sized(block) || !sized(landing)) return false;
      pay();
      const down = rank(to) > rank(from);
      const [ground, sheet] = down ? [from, to] : [to, from];
      const now = poses();
      // A block out of the pane's sight is a stub at the pane's nearest edge: the sheet comes from that side.
      const out = inSight(block, room());
      const closed = closedOn(out, landing);
      const travel = pace(pane, "--dur-travel");
      unframe();
      front = to;
      reach(to);
      // The level the move goes to ends at rest. One that is under what leaves is there at once.
      wrappers[to].hidden = false;
      // A sheet that was in flight goes on from where it is drawn, and so does what is said of it: the frame
      // sets off from where the sheet has what it shows of the block at this moment, not from where that rests.
      const seen = flights.has(sheet) ? posed(landing, now[sheet]) : null;
      if (down) {
        const start = seen ? now[sheet] : closed;
        fly(sheet, { from: start, target: REST, ...travel }, opening(start.o), "rest");
        framed = zoomRect(pane, seen ?? out, landing, { tone, ...travel });
      } else {
        if (now[sheet].o < FAINT) {
          leave(sheet);
          halt(sheet);
        } else {
          fly(sheet, { from: now[sheet], target: closed, ...travel }, closing(now[sheet].o), "away");
          framed = zoomRect(pane, seen ?? landing, out, { tone, ...travel });
        }
        // A ground that was itself on its way off comes back from where it is.
        if (flights.get(ground)?.to === "away") fly(ground, { from: now[ground], target: REST, ...travel }, opening(now[ground].o), "rest");
      }
      aside(to, [sheet, ground]);
      // Where the sheet was taken off and nothing else is in flight, the pane is at its level already.
      tidy();
      return true;
    },
    fade({ from, to, under = false }) {
      if (still(to)) return false;
      pay();
      const now = poses();
      const { duration, easing } = pace(pane, "--dur");
      const half = duration / 2;
      unframe();
      front = to;
      reach(to);
      // What is left goes first, where it is drawn, at the pace of a whole level in half the page's own
      // time: from however much of it shows now, so one that shows nothing is gone at once. A level that
      // was going already is left to go, and one that lay under the others at rest would be read through
      // them. What arrives waits for the levels that go where they stand; a sheet on its way into its block
      // is no page to be read through, and holds nothing up.
      let wait = 0;
      const carried = (name) => under && order.some((over) => rank(over) > rank(name) && flights.has(over) && !wrappers[over].hidden);
      for (const name of order) {
        if (name === to || wrappers[name].hidden) continue;
        const flight = flights.get(name);
        if (flight?.to === "away") wait = Math.max(wait, flight.stands ? remaining(flight) : 0);
        else if ((name === from || flight || carried(name)) && now[name].o > 0) {
          const goes = half * now[name].o;
          fly(name, { from: now[name], target: now[name], duration: goes, easing: "linear" }, [{ opacity: now[name].o }, { opacity: 0 }], "away");
          wait = Math.max(wait, goes);
        } else {
          leave(name);
          halt(name);
        }
      }
      // The level that arrives comes once the last of them has gone, over the other half: from most of its
      // ink, or from however much of it shows now where that is more. Two levels are never read through one
      // another, the pane is not left blank, and a level that is turned round comes straight back.
      const start = flights.has(to) ? now[to] : { ...REST, o: 0 };
      const dim = Math.max(start.o, DIM);
      const comes = (half * (1 - dim)) / (1 - DIM);
      const waits = wait / (wait + comes || 1);
      wrappers[to].hidden = false;
      fly(to, { from: start, target: REST, duration: wait + comes, easing }, wait > 0 ? [{ opacity: start.o }, { opacity: start.o, offset: waits }, { opacity: dim, offset: waits }, { opacity: 1 }] : [{ opacity: dim }, { opacity: 1 }], "rest");
      return true;
    },
    hop({ sheet, ground, out, swap }) {
      if (still(sheet) || !sized(out?.block) || !sized(out?.landing)) return false;
      pay();
      const now = poses();
      const across = pace(pane, "--dur-across");
      const closed = closedOn(inSight(out.block, room()), out.landing);
      unframe();
      front = sheet;
      // No level takes a press until the sheet opens again: what it shows is about to change.
      reach(NOBODY);
      wrappers[ground].hidden = false;
      if (flights.has(ground)) fly(ground, { from: now[ground], target: REST, ...pace(pane, "--dur-travel") }, opening(now[ground].o), "rest");
      aside(ground, [sheet, ground]);
      owed = { sheet, swap };
      /** When the way set off: its first frame, where the browser's clock ran on during the task that made it. */
      let began = clock();
      // The two legs in whole milliseconds, so that the second ends when the way's own time is up, to the frame.
      const [closes, opens] = [Math.round(across.duration * WAY.closed), Math.round(across.duration * WAY.opens)];
      const leg = { duration: closes, easing: across.easing };
      const flight = fly(sheet, { from: now[sheet], target: closed, ...leg }, closing(now[sheet].o, WAY.kept), "closed", {
        then() {
          // The sheet is closed and unseen: what it shows changes now, and it sets off from the block it comes to.
          const next = pay();
          const start = sized(next?.block) && sized(next?.landing) ? closedOn(inSight(next.block, room()), next.landing) : closed;
          const wait = Math.max(0, began + opens - clock());
          fly(sheet, { from: start, target: REST, duration: across.duration - opens, easing: across.easing, delay: wait }, [{ opacity: 0 }, { opacity: 1, offset: WAY.seen }, { opacity: 1 }], "rest", { onStart: () => reach(sheet) });
        },
      });
      if (typeof requestAnimationFrame === "function") {
        requestAnimationFrame(() => {
          if (flights.get(sheet) === flight && flight.runs.some((run) => run.playState === "running")) began = clock();
        });
      }
      return true;
    },
    cut(keep = []) {
      const was = busy();
      cutting = true;
      pay();
      for (const drop of [...marks]) drop();
      framed = null;
      front = null;
      for (const name of order) {
        halt(name);
        if (!keep.includes(name)) leave(name);
      }
      reach(null);
      cutting = false;
      if (was) onRest();
    },
    busy: (name) => (name === undefined ? busy() : flights.has(name)),
    rested,
    settle() {
      if (busy()) thread.cut(front === null ? order.filter((name) => !wrappers[name].hidden) : [front]);
    },
  };
  return thread;
}
