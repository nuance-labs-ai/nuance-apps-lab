/**
 * The board's DOM half: one SVG that draws a board model and keeps it drawn,
 * shows what the persona is touching, and lets the person move, reword and
 * remove items by hand, and draw on the board in ink.
 *
 * The drawing is in board units inside one group (the world), which a camera
 * transform fits to the panel: everything on the board is in view, with
 * margins, and a few items alone are not blown up to fill it. Pointer positions are read from a plain
 * element laid over the SVG, in that element's own pixels, so they stay right
 * at any camera scale and when the panel is turned in 3D.
 *
 * The person may move and zoom the camera for themselves: a drag of the board
 * itself or a scroll moves it, a pinch or a scroll with Control or Command held
 * zooms it, the arrow keys move it while nothing is selected, and a small set
 * of buttons steps the zoom and brings the whole board back. That is looking,
 * not working: it changes nothing on the board, and it is theirs whether or
 * not they may edit by hand. A view of their own stands until they ask for the
 * whole board again; a place she shows them is brought into it, and her other
 * work is left where it is, with a mark on the way back when it is out of
 * sight.
 *
 * The view draws the camera itself, frame by frame when it travels, and tells
 * whoever listens each time what it draws has moved (`on("moved")`): where a
 * place is (`locate`) is where it is drawn at that moment.
 *
 * The board is a whiteboard too. A small strip of the board's own, at the
 * panel's upper right, holds the person's tools: a pen whose ink stays, an
 * eraser, four inks, undo, and clearing the ink. No tool is up at first, and
 * with none up the board is what it is without them. With the pen up a drag
 * draws a line; with the eraser up it rubs out the lines of ink it crosses,
 * never an item. Each stroke is one change by hand. Ink is kept in the model,
 * beside the items, and is drawn in a layer of its own over them.
 *
 * What the persona draws in ink is drawn along its length, under her hand: a
 * ring or a word grows on the view's own frames over each beat's time, and
 * while her hand is on it the thing is located by its drawn end, a place of no
 * size, so that whoever draws her cursor puts it on the ink's end.
 *
 * A mark the person makes over the board with the page's vanishing pen is
 * read here too: what stands under a point (`at`) and what a box holds
 * (`over`), as the tools name it.
 */
import "./board.css";
import { STEPS, ZOOM, between, inView, panBy, stepZoom, toInclude, typedFor, within, zoomAbout } from "./camera.js";
import { INK, INKS, LETTER, box as inkBox, curve, end as inkEnd, inkNear, inksAt, parse, path as inkPath, spell, thin } from "./ink.js";
import { SIZE, TITLE, bounds, ends, lines, region } from "./layout.js";
import { onTwice } from "../twice.js";
import { GONE } from "./model.js";

/** @typedef {import("../contract.js").Instrument} Instrument */
/** @typedef {import("../contract.js").InstrumentView} InstrumentView */
/** @typedef {import("../contract.js").Beat} Beat */
/** @typedef {import("../contract.js").Hand} Hand */
/** @typedef {import("../contract.js").Ref} Ref */
/** @typedef {import("./layout.js").Box} Box */

const SVG = "http://www.w3.org/2000/svg";
/** The largest the board is drawn: a few items alone do not fill the panel. */
const NEAREST = 1.1;
/** How far inside the panel's edge a ring of hers must lie, in pixels, to count as whole in it: room for the line's own width and for her cursor on it. */
const RING_EDGE = 6;
/** The smallest type on screen, in pixels: text on a board drawn small is set larger in board units to keep it. */
const SMALLEST_TYPE = 12;
const LEADING = 1.25;
/** How far a press must travel, in pixels, before it is a drag and not a click. */
const SLOP = 4;
/** How far from an arrow's line, in pixels, a press still takes hold of it. */
const REACH = 8;
const NUDGE = 8;
/** How long a line the view says to the person stays, in milliseconds. */
const SAID = 6000;
/** The room the view's own controls take in the panel's lower right corner before they are measured, and the gap round them, in pixels. */
const CONTROLS = Object.freeze({ w: 180, h: 34, gap: 12 });
/** How far an arrow key moves the view, in pixels: by itself, and with Shift. The Page keys move it by this share of the panel. */
const STRIDE = Object.freeze({ step: 64, far: 320, page: 0.8 });
/** What the name of a note made by hand is drawn from, after `note-`: letters that spell no word, and no digit a list of ids would read as a number. */
const NAMING = Object.freeze({ letters: "bcdfghjklmnpqrstvwxz", length: 6 });
/** A note made by hand, told by its name: `note-` and the letters drawn here, or `note-` and a number. */
const BY_HAND = new RegExp(`^note-(?:[${NAMING.letters}]{${NAMING.length}}|\\d+)$`);
/** How far from the eraser's way, in pixels, a thing in ink is still rubbed out. */
const RUB = 14;
/** How long a line drawn for a script takes, in milliseconds, where the script gives it no time. */
const SKETCH = 900;
/** What the strip calls each of the person's inks, in the order of `INKS`: the page's own ink first. */
const INK_NAMES = Object.freeze({ none: "The page's ink", red: "Red ink", green: "Green ink", yellow: "Gold ink" });

/**
 * A name for a note made by hand. It is drawn by chance, so that two screens which each make a note at the
 * same moment, each from its own copy of the board, do not give the two notes one name.
 *
 * @param {(id: string) => boolean} taken whether the board already holds something under a name
 * @returns {string}
 */
function noteName(taken) {
  for (;;) {
    const picks = crypto.getRandomValues(new Uint8Array(NAMING.length));
    const id = `note-${[...picks].map((pick) => NAMING.letters[pick % NAMING.letters.length]).join("")}`;
    if (!taken(id)) return id;
  }
}

const el = (name, attrs = {}, children = []) => {
  const node = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attrs)) if (value !== undefined && value !== null) node.setAttribute(key, String(value));
  for (const child of children) if (child) node.appendChild(child);
  return node;
};
const html = (name, className, attrs = {}) => {
  const node = document.createElement(name);
  node.className = className;
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
};
const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
const grow = (box, by) => ({ x: box.x - by, y: box.y - by, w: box.w + by * 2, h: box.h + by * 2 });
const ease = (t) => 1 - (1 - t) ** 3;
const tenth = (n) => Math.round(n * 10) / 10;
const spot = (point) => `${tenth(point.x)} ${tenth(point.y)}`;
/**
 * A line through points as a path's `d`, drawn as a hand's line is (`curve`): bent where the line bends,
 * straight where it does not. One point alone is a dot, which the line's round ends draw.
 */
const trail = (points) => {
  if (points.length < 2) return points.length ? `M${spot(points[0])}L${spot(points[0])}` : "";
  return `M${spot(points[0])}${curve(points).map((part) => (part.straight ? `L${spot(part.to)}` : `C${spot(part.a)} ${spot(part.b)} ${spot(part.to)}`)).join("")}`;
};

/**
 * @returns {InstrumentView}
 */
export function createView() {
  /** @type {HTMLElement | null} */
  let host = null;
  /** @type {Instrument | null} */
  let shown = null;
  /** @type {Hand | null} */
  let hand = null;
  let interactive = false;
  /** @type {Array<() => void>} */
  let cleanup = [];

  // The parts of the drawing, made at mount.
  let root, svg, world, titles, layer, inkLayer, marks, hit, empty, editor;
  /** The line the view says a thing to the person in, and the wait that takes it down again. */
  let says;
  let saying = 0;
  // The view's own controls: the buttons, the scale they say, and the way back to the whole board.
  let zoom, zoomOut, zoomSays, zoomIn, zoomFit;
  // The person's tools: the strip, its pen and eraser, its inks, and its two buttons for undoing and clearing.
  let tools, toolPen, toolRub, toolUndo, toolClear;
  /** @type {HTMLElement[]} */
  let swatches = [];

  /** The tokens the drawing is measured with, read from the page once it is mounted. */
  const token = { body: 18, mid: 16, small: 14, radius: 6, radiusLarge: 10, gap: 32, family: "sans-serif", regular: 400, medium: 500, dur: 180 };
  /** The camera: board units to the host's pixels, `px = offset + unit * scale`. Where the view is, or is going. */
  let camera = { scale: 1, x: 0, y: 0 };
  /** The camera as it is drawn: on its way to `camera` while a move travels. Null until the board is first drawn. */
  /** @type {import("./camera.js").Camera | null} */
  let drawn = null;
  /** A move of the camera that travels: where it set out from, where to and when, how long it takes, and its next frame. */
  let travel = null;
  let gliding = 0;
  /** True when the camera last moved under the person's own hand: what follows such a move is drawn at once. */
  let direct = false;
  /** Whoever is told when what the view draws has moved. @type {Set<() => void>} */
  const watchers = new Set();
  /** The scale at which the view frames the whole board. */
  let framed = 1;
  /**
   * The scale type is sized for: none smaller than the smallest type at it. Framed, it is the camera's own. In
   * a view of the person's it stays as the framing had it until their zoom has left it behind, and then
   * follows the zoom inward a few times in a doubling (`typedFor`), so that words drawn large to be read on a
   * board seen small come back to their own size as the board is brought nearer; further out than the framing
   * they grow smaller with everything else.
   */
  let typed = 1;
  /** The person's own camera, once they have moved or zoomed the board: null while the view frames the whole board. */
  /** @type {import("./camera.js").Camera | null} */
  let own = null;
  /** A drag of the board itself: the pointer, where its press began, and the camera as it stood. */
  let pan = null;
  /** The fingers on the board that move the camera, by pointer: two at the most. The pinch two of them make. */
  /** @type {Map<number, {x: number, y: number}>} */
  const fingers = new Map();
  let pinch = null;
  /** Where a pointer that is no finger last was over the board, for a zoom that says no place of its own. */
  /** @type {{x: number, y: number} | null} */
  let hover = null;
  /** A pinch the browser tells of as one gesture with a scale: the camera as it began, and the point it is about. */
  let gesture = null;
  /** A place she showed while the person was wording an item or held one: brought into view when they have done. @type {Ref | null} */
  let owed = null;
  /** The panel's height as the view last knew it: a panel that has become shorter is told from one that has not. */
  let tall = 0;
  /** True while what she is touching lies outside the person's own view. */
  let away = false;
  /** Each item's drawing: its group, what its content was drawn from, and where it is drawn now. */
  /** @type {Map<string, {g: SVGGElement, body: SVGGElement, key: string, box: Box | null}>} */
  const nodes = new Map();
  /** @type {Map<string, SVGTextElement>} */
  const headings = new Map();
  /** A move under way: where each moving item started, and when. */
  let motion = null;
  let frame = 0;
  /** What the person is dragging: the item, where the press began, and how far it has gone in board units. */
  let drag = null;
  /** The tool the person has up: none, the pen (`draw`) or the eraser (`rub`). With none up the board is what it is without tools. */
  /** @type {"none" | "draw" | "rub"} */
  let tool = "none";
  /** The ink the pen draws in: one of `INKS`. */
  let ink = INKS[0];
  /**
   * A stroke under way: its pointer and its tool. The pen's has its points so far, in board units, and the
   * path of its own they are drawn in while it is made; the eraser's has where it last was and the ids of
   * the ink it has crossed.
   * @type {{pointer: number, tool: "draw" | "rub", points: {x: number, y: number}[], d: string, path: SVGPathElement | null, last: {x: number, y: number}, took: Set<string>} | null}
   */
  let stroke = null;
  /** A line being drawn for a script, before it is handed over: the change, its path, when it began and how long it takes. */
  let sketching = null;
  /**
   * True once the strip's Undo has taken a line of the person's off by rubbing it out, until their hand next
   * changes the board: that rubbing-out is then their newest step, and Undo must not bring the line back.
   */
  let viaLine = false;
  /** True while the strip's Undo rubs a line out: the one change by hand that leaves `viaLine` set. */
  let unlining = false;
  /** True when the board was drawn again while a line was being drawn: its framing waits for the pen to lift. */
  let late = false;
  /** Each thing in ink's drawing: its node, and what the node was drawn from. */
  /** @type {Map<string, {node: SVGElement, key: string}>} */
  const inked = new Map();
  /** How much of each thing in ink is drawn at this moment, by its id: 1 when it is whole. */
  /** @type {Map<string, number>} */
  const drew = new Map();
  /**
   * What was drawn of each thing in ink before the board last changed. A line her hand goes on drawing is
   * taken back to it and grown from there, where the view is told of her hand in the task of that change.
   * @type {Map<string, number> | null}
   */
  let before = null;
  /**
   * A line that grows under her hand: the thing, how much of it was drawn as this part began and how much
   * the part ends at, when it began and how long it takes, how much is drawn now, and the frame and the
   * timer it is drawn by.
   * @type {{id: string, from: number, to: number, at: number, start: number, ms: number, frame: number, timer: ReturnType<typeof setTimeout>} | null}
   */
  let growing = null;
  /**
   * The place her hand was taken to, to draw there, or is drawing along. While the board holds a thing in
   * ink under it, that thing is where its drawn end is. @type {Ref | null}
   */
  let tracing = null;
  /** How much of the thing her hand is drawing was drawn when its end was last asked for: whoever draws her cursor has it there. */
  let led = -1;
  /** True on a copy of the canvas held in the hand: ink is drawn there as the board's text has it, and never grown. */
  let handheld = false;
  /** What the persona is touching, until she lets go. */
  /** @type {{ref: Ref, kind: string, box: Box | null} | null} */
  let touch = null;
  let still = false;
  /** @type {CanvasRenderingContext2D | null} */
  let pen = null;
  /** @type {Map<string, number>} */
  const widths = new Map();

  // ---- measuring and setting text ------------------------------------------------

  function measure(text, size, weight) {
    const key = `${weight} ${size}|${text}`;
    const known = widths.get(key);
    if (known !== undefined) return known;
    let width = text.length * size * 0.52;
    if (pen) {
      pen.font = `${weight} ${size}px ${token.family}`;
      width = pen.measureText(text).width;
    }
    if (widths.size > 4000) widths.clear();
    widths.set(key, width);
    return width;
  }

  /** The type sizes to try, largest first, none smaller on screen than the smallest type. */
  function sizes(...wanted) {
    const floor = Math.round((SMALLEST_TYPE / typed) * 10) / 10;
    return [...new Set(wanted.map((size) => Math.max(size, floor)))];
  }

  /**
   * Text set in a box: the largest size at which it fits, cut with an ellipsis when none does.
   *
   * @returns {SVGTextElement | null}
   */
  function setText(text, box, how = {}) {
    if (!text) return null;
    const weight = how.weight ?? token.regular;
    const tries = how.sizes ?? sizes(token.body, token.mid, token.small);
    let size = tries[0];
    let made = { lines: [text], cut: false };
    for (const candidate of tries) {
      size = candidate;
      const room = Math.max(1, Math.floor(box.h / (size * LEADING) + 0.1));
      made = lines(text, box.w, (part) => measure(part, size, weight), candidate === tries[tries.length - 1] ? room : Infinity);
      if (made.lines.length <= room) break;
    }
    const step = size * LEADING;
    const top = how.valign === "top" ? box.y : box.y + (box.h - made.lines.length * step) / 2;
    const anchor = how.align === "start" ? "start" : "middle";
    const x = anchor === "start" ? box.x : box.x + box.w / 2;
    return el(
      "text",
      { class: `board-text ${how.className ?? ""}`, "font-size": size, "font-weight": weight, "text-anchor": anchor },
      made.lines.map((line, index) => {
        const span = el("tspan", { x, y: top + index * step + step / 2 + size * 0.35 });
        span.textContent = line;
        return span;
      }),
    );
  }

  // ---- drawing one item ------------------------------------------------------------

  /** What an item's drawing depends on, apart from where it is and its colour. */
  function keyOf(item) {
    return [item.kind, item.w, item.h, item.text, item.strong ? 1 : 0, sizes(0)[0]].join("\u0001");
  }

  function drawShape(item) {
    const { w, h, kind } = item;
    const pad = 12;
    const inner = { x: pad, y: pad, w: Math.max(8, w - pad * 2), h: Math.max(8, h - pad * 2) };
    const r = token.radius;
    if (kind === "sticky") {
      return [
        el("rect", { class: "board-base", width: w, height: h, rx: r }),
        el("rect", { class: "board-wash board-wash-strong board-edge-soft", width: w, height: h, rx: r }),
        setText(item.text, inner),
      ];
    }
    if (kind === "card") {
      const room = { x: 22, y: 8, w: Math.max(8, w - 34), h: Math.max(8, h - 16) };
      return [
        el("rect", { class: "board-base board-edge-line", width: w, height: h, rx: token.radiusLarge }),
        el("line", { class: "board-tag", x1: 10, y1: 12, x2: 10, y2: h - 12 }),
        setText(item.text, room, { align: "start", sizes: sizes(token.mid, token.small) }),
      ];
    }
    if (kind === "text") {
      const room = { x: 2, y: 0, w: Math.max(8, w - 4), h };
      return [
        el("rect", { class: "board-hold", width: w, height: h }),
        setText(item.text, room, { align: "start", weight: item.strong ? token.medium : token.regular, className: item.strong ? "board-text-strong" : "" }),
      ];
    }
    if (kind === "ellipse") {
      const room = { x: w * 0.16, y: h * 0.2, w: w * 0.68, h: h * 0.6 };
      return [
        el("ellipse", { class: "board-base", cx: w / 2, cy: h / 2, rx: w / 2, ry: h / 2 }),
        el("ellipse", { class: "board-wash board-edge", cx: w / 2, cy: h / 2, rx: w / 2, ry: h / 2 }),
        setText(item.text, room, { sizes: sizes(token.mid, token.small) }),
      ];
    }
    if (kind === "diamond") {
      const points = `${w / 2},0 ${w},${h / 2} ${w / 2},${h} 0,${h / 2}`;
      const room = { x: w * 0.2, y: h * 0.25, w: w * 0.6, h: h * 0.5 };
      return [
        el("polygon", { class: "board-base", points }),
        el("polygon", { class: "board-wash board-edge", points }),
        setText(item.text, room, { sizes: sizes(token.mid, token.small) }),
      ];
    }
    if (kind === "frame") {
      const small = sizes(token.small);
      const room = { x: 14, y: 8, w: Math.max(8, w - 28), h: small[0] * LEADING };
      const label = setText(item.text, room, { align: "start", valign: "top", weight: token.medium, sizes: small, className: "board-text-quiet" });
      return [el("rect", { class: "board-frame", width: w, height: h, rx: token.radiusLarge }), label];
    }
    if (kind === "image") {
      const caption = Math.min(h * 0.5, sizes(token.small)[0] * LEADING * 2 + 4);
      const cx = w / 2;
      const cy = (h - caption) / 2 + 2;
      const size = clamp(Math.min(w, h - caption) * 0.42, 14, 44);
      return [
        el("rect", { class: "board-picture", width: w, height: h, rx: r }),
        el("g", { class: "board-glyph", transform: `translate(${cx - size * 0.7} ${cy - size * 0.5})` }, [
          el("rect", { width: size * 1.4, height: size, rx: Math.min(4, size / 6) }),
          el("circle", { cx: size * 0.38, cy: size * 0.32, r: size * 0.11 }),
          // Two hills under a sun: the mark of a picture that is not there yet.
          el("polyline", {
            points: [[0.1, 0.86], [0.5, 0.46], [0.78, 0.7], [0.98, 0.52], [1.3, 0.86]].map(([x, y]) => `${size * x},${size * y}`).join(" "),
          }),
        ]),
        setText(item.text, { x: pad, y: h - caption - 6, w: w - pad * 2, h: caption }, { sizes: sizes(token.small), className: "board-text-quiet" }),
      ];
    }
    return [
      el("rect", { class: "board-base", width: w, height: h, rx: r }),
      el("rect", { class: "board-wash board-edge", width: w, height: h, rx: r }),
      setText(item.text, inner, { sizes: sizes(token.mid, token.small) }),
    ];
  }

  function drawArrow() {
    return [
      el("path", { class: "board-arrow-glow" }),
      el("path", { class: "board-arrow-line", pathLength: 1 }),
      el("path", { class: "board-arrow-head" }),
      el("text", { class: "board-text board-arrow-label", "text-anchor": "middle", "font-weight": token.regular }),
    ];
  }

  // ---- where things are ------------------------------------------------------------

  const state = () => /** @type {any} */ (shown.state());
  /** The thing in ink a board holds under an id, or null. */
  const inkOf = (board, id) => (board.ink ?? []).find((entry) => entry.id === id) ?? null;

  /** Where an item is drawn now: mid-move and mid-drag included. */
  function drawnBox(id) {
    const node = nodes.get(id);
    return node && node.box ? node.box : null;
  }

  /** Where a group's items are drawn now, so a light on the group travels with it; null for any other ref. */
  function drawnGroup(ref) {
    if (!ref.startsWith("group:")) return null;
    const board = state();
    return bounds(board.order.filter((id) => board.items[id].group === ref.slice(6) && board.items[id].kind !== "arrow").map(drawnBox).filter(Boolean));
  }

  /** An arrow's line between its ends as they are drawn now. */
  function arrowLine(item) {
    const from = drawnBox(item.from);
    const to = drawnBox(item.to);
    const board = state();
    if (!from || !to || !board.items[item.from] || !board.items[item.to]) return null;
    return ends({ ...from, kind: board.items[item.from].kind }, { ...to, kind: board.items[item.to].kind }, 8);
  }

  /** A ref's box on the board, in board units: where it will be once any move under way has ended. */
  function boardBox(ref) {
    const board = state();
    if (ref.startsWith("region:")) return region(ref.slice(7));
    const name = ref.startsWith("group:") ? ref.slice(6) : ref;
    const item = !ref.startsWith("group:") && board.items[name];
    if (item && item.kind !== "arrow") return { x: item.x, y: item.y, w: item.w, h: item.h };
    if (item) {
      const from = board.items[item.from];
      const to = board.items[item.to];
      const line = from && to ? ends(from, to, 8) : null;
      return line ? grow(bounds([{ x: line.x1, y: line.y1, w: 0, h: 0 }, { x: line.x2, y: line.y2, w: 0, h: 0 }]), 6) : null;
    }
    // A thing in ink is a place too: where its line runs, its ring goes or its word stands.
    const drawing = ref.startsWith("group:") ? null : inkOf(board, name);
    if (drawing) return inkBox(board, drawing);
    const entry = board.groups[name];
    if (!entry) return null;
    if (entry.box) return entry.box;
    return bounds(board.order.map((id) => board.items[id]).filter((member) => member.group === name && member.kind !== "arrow"));
  }

  /** A box of the board in the panel's pixels: where the camera is going, or (`by`) as another camera draws it. */
  const toPixels = (box, by = camera) => ({ x: by.x + box.x * by.scale, y: by.y + box.y * by.scale, w: box.w * by.scale, h: box.h * by.scale });

  // ---- the camera ------------------------------------------------------------------

  function frameBoard() {
    const board = state();
    const width = root.clientWidth;
    const height = root.clientHeight;
    /** @type {Box[]} */
    const boxes = [];
    for (const id of board.order) {
      const item = board.items[id];
      if (item.kind !== "arrow") boxes.push(item);
    }
    for (const [id, entry] of Object.entries(board.groups)) {
      const box = boardBox(`group:${id}`);
      if (!box) continue;
      boxes.push(entry.title ? { x: box.x, y: box.y - TITLE, w: box.w, h: box.h + TITLE } : box);
    }
    /** @type {Box[]} */
    const rings = [];
    for (const entry of board.ink ?? []) {
      const box = inkBox(board, entry);
      if (box) (entry.round !== undefined ? rings : boxes).push(box);
    }
    const taken = corner();
    const frame = (/** @type {Box[]} */ these) => {
      const all = bounds(these);
      if (!all || !width || !height) return { scale: 1, x: 0, y: 0 };
      const margin = Math.min(token.gap, width * 0.04, height * 0.06);
      const fit = (tall) => {
        const scale = Math.min(NEAREST, (width - margin * 2) / Math.max(1, all.w), (tall - margin * 2) / Math.max(1, all.h));
        return { scale, x: (width - all.w * scale) / 2 - all.x * scale, y: (tall - all.h * scale) / 2 - all.y * scale };
      };
      const whole = fit(height);
      // The view's controls stand in the panel's lower right corner. Where something on the board would lie
      // under them, the board is framed in the room above them.
      const covered = these.some((box) => whole.x + (box.x + box.w) * whole.scale > width - taken.w && whole.y + (box.y + box.h) * whole.scale > height - taken.h);
      return covered ? fit(height - taken.h + CONTROLS.gap) : whole;
    };
    // A ring lies round a thing that is framed, most often within the framing's own margin. It is counted only
    // where it would not be whole in the panel, clear of the view's controls, without being counted: counted
    // always, the whole board would hop by half the ring's reach as she puts one, before her hand has drawn it.
    const plain = frame(boxes);
    if (!rings.length || !width || !height) return plain;
    const whole = (/** @type {Box} */ box) => {
      const [left, top] = [plain.x + box.x * plain.scale, plain.y + box.y * plain.scale];
      const [right, foot] = [left + box.w * plain.scale, top + box.h * plain.scale];
      return left >= RING_EDGE && top >= RING_EDGE && right <= width - RING_EDGE && foot <= height - RING_EDGE && !(right > width - taken.w && foot > height - taken.h);
    };
    return rings.every(whole) ? plain : frame([...boxes, ...rings]);
  }

  const panel = () => ({ w: root.clientWidth, h: root.clientHeight });
  const middle = () => ({ x: root.clientWidth / 2, y: root.clientHeight / 2 });
  const WHOLE = { x: 0, y: 0, w: SIZE.w, h: SIZE.h };
  /** The room the view's controls take in the panel's lower right corner, with the gap round them. */
  const corner = () => ({ w: ((zoom && zoom.offsetWidth) || CONTROLS.w) + CONTROLS.gap * 2, h: ((zoom && zoom.offsetHeight) || CONTROLS.h) + CONTROLS.gap * 2 });
  /** With nothing on it, no item and no ink, the board has nothing to look round, and shows no controls to come back by. */
  const bare = () => state().order.length === 0 && !state().ink;
  const same = (a, b) => a.scale === b.scale && a.x === b.x && a.y === b.y;
  /** How far out and in the person's own view may be: as far out as the framing, where that is further than the zoom's own limit. */
  const limits = () => ({ least: Math.min(ZOOM.least, framed), most: ZOOM.most });

  /** Tells whoever listens that what the view draws has moved: the board under its camera, or the end of a line her hand is drawing. */
  function moved() {
    for (const watcher of [...watchers]) {
      try {
        watcher();
      } catch (error) {
        console.error("[board] a listener for the view's moves failed", error);
      }
    }
  }

  /** Draws the board through a camera, and tells whoever listens that what is drawn has moved. */
  function paint(through) {
    drawn = through;
    world.style.transform = `translate(${drawn.x}px, ${drawn.y}px) scale(${drawn.scale})`;
    moved();
  }

  /** One frame of a move that travels. */
  function glide(now) {
    gliding = 0;
    if (!travel || !root) return;
    const { from, to, start, ms } = travel;
    const t = ms > 0 ? clamp((now - start) / ms, 0, 1) : 1;
    if (t >= 1) travel = null;
    paint(t >= 1 ? to : between(from, to, ease(t)));
    if (travel) gliding = requestAnimationFrame(glide);
  }

  /** Brings the drawing to where the camera is: at once, or travelling there a frame at a time. */
  function arrive(atOnce) {
    const there = drawn !== null && same(drawn, camera);
    if (atOnce || there) {
      travel = null;
      if (!there) paint(camera);
      return;
    }
    // On its way there already, it goes on as it was going.
    if (travel && same(travel.to, camera)) return;
    travel = { from: drawn, to: camera, start: performance.now(), ms: token.dur * 2 };
    if (!gliding) gliding = requestAnimationFrame(glide);
  }

  /**
   * Gives the person a camera of their own, or (with null) the whole board again. A camera that follows their
   * hand is taken at once; one a button or a key asks for is travelled to.
   */
  function look(next, travels = false) {
    if (!root) return;
    // An item that is held is carried in the view it was picked up in: the view stays until it is let go.
    // So does it under a line that is being drawn.
    if (drag || stroke) return;
    // Words being typed are set by a move of the view. A place she showed meanwhile is brought into the
    // view once it has moved, not before: the move is the person's own.
    const wanted = owed;
    owed = null;
    closeEditor(true);
    own = next ? within(next, WHOLE, panel(), undefined, limits()) : null;
    direct = !travels;
    sync();
    if (wanted) view.reveal(wanted, { shown: true });
  }

  /** The zoom buttons and keys: one step of the ladder about the panel's middle. */
  function step(direction) {
    // Further out than the ladder's first step there is no step out to take.
    if (direction < 0 && camera.scale <= STEPS[0]) return;
    look(zoomAbout(camera, middle(), stepZoom(camera.scale, direction) / camera.scale, limits()), true);
  }

  /** Whether what she is touching lies outside the person's own view. */
  function outside() {
    const where = touch ? boardBox(touch.ref) ?? touch.box : null;
    return Boolean(own && where && !inView(camera, where, panel()));
  }

  /** One of the controls is turned on or off. Off, it keeps its place under the keyboard and takes no press. */
  const able = (button, on) => button.setAttribute("aria-disabled", String(!on));

  /** What the controls say of the camera as it is. */
  function tell() {
    if (!zoom) return;
    zoom.hidden = bare();
    const level = `${Math.round(camera.scale * 100)}%`;
    zoomSays.textContent = level;
    zoomSays.setAttribute("aria-label", `Zoom ${level}. Zoom to 100%`);
    able(zoomOut, camera.scale > STEPS[0] + 1e-3);
    able(zoomIn, camera.scale < ZOOM.most - 1e-3);
    able(zoomFit, Boolean(own));
    zoomFit.toggleAttribute("data-away", away);
    const back = away ? "She is working outside this view. Show the whole board" : "Show the whole board";
    zoomFit.setAttribute("aria-label", back);
    zoomFit.title = back;
  }

  // ---- drawing the board -------------------------------------------------------------

  function place(id) {
    const node = nodes.get(id);
    const item = state().items[id];
    if (!node || !item) return;
    if (item.kind !== "arrow") {
      if (node.box) node.g.setAttribute("transform", `translate(${node.box.x} ${node.box.y})`);
      return;
    }
    const line = arrowLine(item);
    const [glow, path, head, label] = node.body.children;
    node.g.toggleAttribute("data-hidden", !line);
    if (!line) {
      node.box = null;
      return;
    }
    const long = Math.hypot(line.x2 - line.x1, line.y2 - line.y1) || 1;
    const ux = (line.x2 - line.x1) / long;
    const uy = (line.y2 - line.y1) / long;
    const tip = Math.min(13, long * 0.6);
    const neck = { x: line.x2 - ux * tip, y: line.y2 - uy * tip };
    glow.setAttribute("d", `M${line.x1} ${line.y1}L${line.x2} ${line.y2}`);
    path.setAttribute("d", `M${line.x1} ${line.y1}L${neck.x + ux * 2} ${neck.y + uy * 2}`);
    head.setAttribute("d", `M${line.x2} ${line.y2}L${neck.x - uy * 5.5} ${neck.y + ux * 5.5}L${neck.x + uy * 5.5} ${neck.y - ux * 5.5}Z`);
    // The label rides beside the line, on its upper side, far enough off that the line never strikes it through.
    const size = sizes(token.small)[0];
    const words = item.text ? lines(item.text, Math.max(80, long), (part) => measure(part, size, token.regular), 1).lines[0] : "";
    const side = ux > 0 || (ux === 0 && uy > 0) ? 1 : -1;
    const nx = uy * side;
    const ny = -ux * side;
    const off = size * 0.7 + (Math.abs(nx) * measure(words, size, token.regular)) / 2;
    label.textContent = words;
    label.setAttribute("font-size", size);
    label.setAttribute("x", (line.x1 + line.x2) / 2 + nx * off);
    label.setAttribute("y", (line.y1 + line.y2) / 2 + ny * off + size * 0.35);
    node.box = grow(bounds([{ x: line.x1, y: line.y1, w: 0, h: 0 }, { x: line.x2, y: line.y2, w: 0, h: 0 }]), 6);
  }

  function placeAll() {
    const board = state();
    for (const id of board.order) if (board.items[id].kind !== "arrow") place(id);
    for (const id of board.order) if (board.items[id].kind === "arrow") place(id);
    drawHeadings();
    drawInk();
    drawMarks();
  }

  /** The board with a ringed item where it is drawn at this moment: a ring goes with an item that is moved or carried. */
  function asDrawn(board, entry) {
    const item = entry.round === undefined ? null : board.items[entry.round];
    const at = item ? drawnBox(entry.round) : null;
    return at && (at.x !== item.x || at.y !== item.y) ? { ...board, items: { ...board.items, [entry.round]: { ...item, x: at.x, y: at.y } } } : board;
  }

  /** How much of a thing in ink is to be seen: as the model has it, or, of the line that grows under her hand, as far as it has grown. */
  const shareOf = (entry) => (growing && growing.id === entry.id ? growing.at : typeof entry.upto === "number" ? clamp(entry.upto, 0, 1) : 1);

  /** The letters of a word that are written when a share of it is. */
  const lettersOf = (entry, part) => (part < 1 ? entry.text.slice(0, Math.ceil(entry.text.length * part)) : entry.text);

  /** Shows a share of a thing in ink: of a line or a ring that much of its length from its start, of a word its letters so far. */
  function showPart(entry, drawing, part) {
    const { node } = drawing;
    drew.set(entry.id, part);
    if (entry.points === undefined && entry.round === undefined) {
      const letters = lettersOf(entry, part);
      if (node.textContent !== letters) node.textContent = letters;
      node.toggleAttribute("data-hidden", !drawing.key || !letters);
      return;
    }
    // Part drawn, it shows that share of its length from its start; whole, it keeps no dash from its growing.
    node.style.strokeDasharray = part < 1 ? "1 2" : "";
    node.style.strokeDashoffset = part < 1 ? String(1 - part) : "";
    node.toggleAttribute("data-hidden", part <= 0 || !drawing.key);
  }

  /**
   * Draws the board's ink as the model has it: a node a thing, the oldest at the back, with no coming in and
   * no going out. A line and a ring are a path through their points, a word is its letters. A ring is drawn
   * round its item where the item is drawn now, so it travels with an item that is moved or carried. A thing
   * the model has part drawn is drawn that far, and the line that grows under her hand as far as it has grown.
   */
  function drawInk() {
    const board = state();
    const ink = board.ink ?? [];
    const live = new Set();
    for (const entry of ink) {
      live.add(entry.id);
      const word = entry.points === undefined && entry.round === undefined;
      let drawing = inked.get(entry.id);
      if (drawing && (drawing.node.tagName.toLowerCase() === "text") !== word) {
        drawing.node.remove();
        drawing = undefined;
      }
      if (!drawing) {
        const node = word ? el("text", { class: "board-text board-ink-word", "font-size": LETTER.size, "font-weight": token.medium }) : el("path", { class: "board-ink-line", pathLength: 1 });
        node.setAttribute("data-id", entry.id);
        drawing = { node, key: "" };
        inked.set(entry.id, drawing);
      }
      const { node } = drawing;
      // A line that is drawn as it stands is left alone: the ink is drawn again at every frame of a move.
      if (entry.points !== undefined && drawing.key === entry.points) continue;
      node.setAttribute("data-by", entry.by);
      if (entry.points !== undefined) node.setAttribute("data-color", entry.color || INKS[0]);
      if (word) {
        const at = inkBox(board, entry);
        const key = at ? `${at.x} ${at.y}` : "";
        if (key !== drawing.key) {
          drawing.key = key;
          if (at) {
            node.setAttribute("x", at.x);
            node.setAttribute("y", at.y + LETTER.foot);
          }
        }
      } else {
        // A line's points are its own; a ring's are reckoned from what it rings, each time it is drawn.
        const key = entry.points ?? trail(inkPath(asDrawn(board, entry), entry) ?? []);
        if (key !== drawing.key) {
          drawing.key = key;
          node.setAttribute("d", entry.points !== undefined ? trail(parse(entry.points)) : key);
        }
      }
      showPart(entry, drawing, shareOf(entry));
    }
    for (const [id, drawing] of inked) {
      if (live.has(id)) continue;
      drawing.node.remove();
      inked.delete(id);
      drew.delete(id);
    }
    // Back to front, as the model orders them; a line still being drawn lies over them all.
    let cursor = inkLayer.firstChild;
    for (const entry of ink) {
      const node = inked.get(entry.id).node;
      if (node === cursor) cursor = cursor.nextSibling;
      else inkLayer.insertBefore(node, cursor);
    }
  }

  // ---- a line that grows under her hand ------------------------------------------------

  /**
   * Where the drawn end of a thing in ink is, in board units, with a share of it drawn: of a line and a ring
   * along the line as it is drawn, of a word at the foot of the last of its letters that is written.
   */
  function endOf(entry, share) {
    const board = state();
    if (entry.points !== undefined || entry.round !== undefined) return inkEnd(asDrawn(board, entry), entry, share);
    const at = inkBox(board, entry);
    return at ? { x: at.x + measure(lettersOf(entry, share).trimEnd(), LETTER.size, token.medium), y: at.y + LETTER.foot } : null;
  }

  /** The growing line is drawn as far as a share of it, and whoever draws her cursor is told that its end has moved. */
  function growTo(share) {
    const entry = inkOf(state(), growing.id);
    const drawing = inked.get(growing.id);
    growing.at = share;
    if (entry && drawing) showPart(entry, drawing, share);
    moved();
  }

  /** One frame of a line that grows: as much of its part as the time that has passed. */
  function growFrame(now) {
    if (!growing) return;
    growing.frame = 0;
    const gone = clamp((now - growing.start) / growing.ms, 0, 1);
    if (gone >= 1) {
      grown();
      return;
    }
    growTo(growing.from + (growing.to - growing.from) * gone);
    growing.frame = requestAnimationFrame(growFrame);
  }

  /**
   * The part her hand was drawing is whole: at the frame that comes when its time is up, and by the clock at
   * that time where no frame came, so that the part is drawn and its end told before her hand is taken on.
   */
  function grown() {
    if (!growing) return;
    const { to } = growing;
    growTo(to);
    stopGrowing();
  }

  /** The growing stops where it is: what is drawn of the thing from now on is what the model has of it. */
  function stopGrowing() {
    if (!growing) return;
    if (growing.frame) cancelAnimationFrame(growing.frame);
    clearTimeout(growing.timer);
    growing = null;
  }

  /**
   * Her hand draws a line on, for a beat's time: what is drawn of the thing grows from what was drawn of it
   * before the change to what the model now has, evenly, by the time that has passed, on the view's frames.
   * The board was drawn as the model has it in the task of the change; here, in the same task, the thing is
   * taken back to what was drawn, so that none of the part is seen before her hand draws it. With less motion
   * asked for or no time it stands as the model has it. A thing that is not on the board, or of which no more
   * is to be drawn, grows nothing; nor does anything on a copy held in the hand.
   *
   * @param {string} id @param {number} ms
   * @param {Map<string, number> | null} had what was drawn of each thing before a change made in this task
   */
  function trace(id, ms, had) {
    const entry = inkOf(state(), id);
    const drawing = inked.get(id);
    if (!entry || !drawing || handheld || still || !(ms > 0)) return;
    // Told of her hand with no change before it, a line that grows goes on as it was growing.
    if (!had && growing && growing.id === id) return;
    const to = typeof entry.upto === "number" ? clamp(entry.upto, 0, 1) : 1;
    const from = had ? had.get(id) ?? 0 : drew.get(id) ?? to;
    stopGrowing();
    if (!(from < to)) return;
    growing = { id, from, to, at: from, start: performance.now(), ms, frame: 0, timer: setTimeout(grown, ms) };
    showPart(entry, drawing, from);
    growing.frame = requestAnimationFrame(growFrame);
  }

  /**
   * Her hand leaves the line it was drawing, for another thing or for none. A part still growing is drawn
   * whole first; and where the line's end is not where it was last asked for (the board changed under her
   * hand and drew the rest of it at once), whoever draws her cursor is told, while the line is still where
   * her hand is: her cursor is then on the ink's end, not behind it.
   */
  function leave() {
    if (growing) {
      grown();
      return;
    }
    const entry = tracing === null ? null : inkOf(state(), tracing);
    if (entry && shareOf(entry) !== led) moved();
  }

  function drawHeadings() {
    const board = state();
    const live = new Set();
    for (const [id, entry] of Object.entries(board.groups)) {
      if (!entry.title) continue;
      // A heading sits over its group as the group is drawn now, so it travels with a group being moved.
      const members = board.order.filter((member) => board.items[member].group === id && board.items[member].kind !== "arrow");
      const drawn = bounds(members.map(drawnBox).filter(Boolean));
      const box = entry.box && !drag && !motion ? entry.box : drawn ?? entry.box;
      if (!box) continue;
      live.add(id);
      let text = headings.get(id);
      if (!text) {
        text = el("text", { class: "board-text board-title", "font-weight": token.medium });
        headings.set(id, text);
        titles.appendChild(text);
      }
      const size = sizes(token.body)[0];
      text.textContent = lines(entry.title, Math.max(160, box.w), (part) => measure(part, size, token.medium), 1).lines[0];
      text.setAttribute("font-size", size);
      text.setAttribute("x", box.x + 2);
      text.setAttribute("y", box.y - 16);
    }
    for (const [id, text] of headings) {
      if (live.has(id)) continue;
      text.remove();
      headings.delete(id);
    }
  }

  /**
   * The ring round what the person has selected, and the light on what the persona is touching. A shape is
   * marked by a box round it; an arrow is marked along its own line, since a box round a slanted line would
   * cover half the board.
   */
  function drawMarks() {
    const board = state();
    const [light, ring] = marks.children;
    for (const lit of layer.querySelectorAll("[data-lit], [data-picked]")) {
      lit.removeAttribute("data-lit");
      lit.removeAttribute("data-picked");
    }
    const arrow = (ref) => (board.items[ref] && board.items[ref].kind === "arrow" ? nodes.get(ref) : null);

    const picked = shown.selection();
    const pickedArrow = picked ? arrow(picked) : null;
    const pickedBox = picked && !pickedArrow ? (board.items[picked] ? drawnBox(picked) : drawnGroup(picked) ?? boardBox(picked)) : null;
    if (pickedArrow) pickedArrow.g.setAttribute("data-picked", "");
    ring.toggleAttribute("data-on", Boolean(pickedBox));
    if (pickedBox) setRect(ring, grow(pickedBox, 5));

    const litArrow = touch ? arrow(touch.ref) : null;
    // A thing in ink is not lit: what she draws is her drawing, and no box in her colour goes round it.
    const lit = touch && !litArrow && !inkOf(board, touch.ref) ? (board.items[touch.ref] ? drawnBox(touch.ref) : null) ?? touch.box ?? drawnGroup(touch.ref) ?? boardBox(touch.ref) : null;
    if (litArrow) litArrow.g.setAttribute("data-lit", "");
    light.toggleAttribute("data-on", Boolean(lit));
    if (lit) {
      setRect(light, grow(lit, touch.kind === "aim" ? 10 : 7));
      light.setAttribute("data-kind", touch.kind);
    }
  }

  function setRect(rect, box) {
    rect.setAttribute("x", box.x);
    rect.setAttribute("y", box.y);
    rect.setAttribute("width", Math.max(0, box.w));
    rect.setAttribute("height", Math.max(0, box.h));
  }

  function tick(now) {
    frame = 0;
    if (!motion || !shown) return;
    const t = clamp((now - motion.start) / motion.ms, 0, 1);
    const board = state();
    for (const [id, from] of motion.from) {
      const node = nodes.get(id);
      const item = board.items[id];
      if (!node || !item || (drag && drag.id === id)) continue;
      const k = ease(t);
      node.box = { x: from.x + (item.x - from.x) * k, y: from.y + (item.y - from.y) * k, w: item.w, h: item.h };
    }
    if (t >= 1) motion = null;
    placeAll();
    if (motion) frame = requestAnimationFrame(tick);
  }

  /**
   * Draws the model as it is now: new items come in, gone ones leave, moved ones travel to their place. With
   * `rest` the board stays where it stands: what changed is drawn, and nothing is framed anew.
   */
  function sync(rest = false) {
    if (!shown || !root) return;
    const board = state();
    const first = !root.hasAttribute("data-drawn");
    let anew = !rest || first;
    // A view of the person's own is a view of something. An empty board takes none, so that her first drawing
    // on it is in sight; emptied under one, the board is framed again.
    if (own && bare()) {
      own = null;
      direct = false;
      anew = true;
    }
    if (anew) {
      const next = frameBoard();
      framed = next.scale;
      // No camera is taken while an item is carried or a line is drawn: the board does not move under a hand.
      if (!drag && !stroke) camera = own ? within(own, WHOLE, panel(), undefined, limits()) : next;
      else if (stroke) late = true;
      // The words keep the size they are set in until the zoom has left them behind: not at every move of it.
      typed = own ? typedFor(typed, Math.max(camera.scale, framed), framed) : framed;
    }
    // Whether her hand is out of the person's view is asked again whenever the view may have moved.
    away = outside();
    tell();
    tellTools();
    empty.hidden = !bare();
    svg.setAttribute("aria-label", shown.brief(200));

    /** @type {Map<string, Box>} */
    const from = new Map();
    for (const id of board.order) {
      const item = board.items[id];
      let node = nodes.get(id);
      if (!node) {
        const body = el("g", { class: "board-body" });
        const g = el("g", { class: "board-item", "data-id": id }, [body]);
        if (!first && !still) {
          g.classList.add("board-item-in");
          g.addEventListener("animationend", () => g.classList.remove("board-item-in"), { once: true });
        }
        node = { g, body, key: "", box: null };
        nodes.set(id, node);
      }
      node.g.setAttribute("data-kind", item.kind);
      node.g.setAttribute("data-color", item.color || "none");
      const key = keyOf(item);
      if (node.key !== key) {
        node.key = key;
        node.body.replaceChildren(...(item.kind === "arrow" ? drawArrow() : drawShape(item)).filter(Boolean));
      }
      if (item.kind === "arrow") continue;
      const target = { x: item.x, y: item.y, w: item.w, h: item.h };
      const dragged = drag && drag.id === id;
      if (node.box && !dragged && !still && (node.box.x !== item.x || node.box.y !== item.y)) from.set(id, node.box);
      else if (!dragged) node.box = target;
    }

    // What left the model leaves the drawing, shrinking away unless motion is off.
    for (const [id, node] of nodes) {
      if (board.items[id]) continue;
      nodes.delete(id);
      if (still || first) {
        node.g.remove();
        continue;
      }
      node.g.setAttribute("data-out", "");
      const gone = () => node.g.remove();
      node.g.addEventListener("animationend", gone, { once: true });
      setTimeout(gone, token.dur * 2);
    }

    // Back to front, as the model orders them; a node already in its place is left alone so its animation is not restarted.
    let cursor = layer.firstChild;
    for (const id of board.order) {
      const g = nodes.get(id).g;
      while (cursor && cursor.hasAttribute("data-out")) cursor = cursor.nextSibling;
      if (g === cursor) cursor = cursor.nextSibling;
      else layer.insertBefore(g, cursor);
    }

    if (from.size) {
      motion = { from, start: performance.now(), ms: token.dur * 1.5 };
      if (!frame) frame = requestAnimationFrame(tick);
    }
    placeAll();
    // Until the board has a size there is nothing to see, so the first real framing is not played as a move.
    arrive(first || still || direct);
    if (root.clientWidth && root.clientHeight) root.setAttribute("data-drawn", "");
  }

  // ---- the person's hands -------------------------------------------------------------

  /** A pointer's place on the board, in board units. */
  const pointOf = (event) => ({ x: (event.offsetX - camera.x) / camera.scale, y: (event.offsetY - camera.y) / camera.scale });

  /** The front-most item under a point, or null: an arrow within `reach` board units of its line. */
  function itemAt(point, reach = REACH / camera.scale) {
    const board = state();
    for (let index = board.order.length - 1; index >= 0; index -= 1) {
      const id = board.order[index];
      const item = board.items[id];
      if (item.kind === "arrow") {
        const line = arrowLine(item);
        if (!line) continue;
        const dx = line.x2 - line.x1;
        const dy = line.y2 - line.y1;
        const along = clamp(((point.x - line.x1) * dx + (point.y - line.y1) * dy) / (dx * dx + dy * dy || 1), 0, 1);
        if (Math.hypot(point.x - line.x1 - dx * along, point.y - line.y1 - dy * along) <= reach) return id;
        continue;
      }
      const box = drawnBox(id) ?? item;
      const inside = point.x >= box.x && point.x <= box.x + box.w && point.y >= box.y && point.y <= box.y + box.h;
      // A frame is taken hold of by its edge or its label, so what lies inside it can still be reached.
      const edge = item.kind === "frame" && point.x > box.x + reach && point.x < box.x + box.w - reach && point.y > box.y + 28 && point.y < box.y + box.h - reach;
      if (inside && !edge) return id;
    }
    return null;
  }

  function select(id) {
    shown.select(id);
    drawMarks();
  }

  /**
   * Two fingers on the board take the camera between them, whatever one of them was doing: an item it was
   * moving goes back where it was, unchanged, and a line it was drawing is given up.
   */
  function beginPinch() {
    endDrag(false);
    endStroke(false);
    endPan();
    const [a, b] = [...fingers.values()];
    pinch = { apart: Math.hypot(a.x - b.x, a.y - b.y) || 1, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, from: camera };
  }

  function movePinch() {
    const [a, b] = [...fingers.values()];
    if (!a || !b) return;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    // What lay between the fingers stays between them as they part and travel.
    const zoomed = zoomAbout(pinch.from, pinch.mid, (Math.hypot(a.x - b.x, a.y - b.y) || 1) / pinch.apart, limits());
    look(panBy(zoomed, mid.x - pinch.mid.x, mid.y - pinch.mid.y));
  }

  /** Keeps a pointer's moves coming to the board when it leaves it. A pointer that is no longer down has none to keep. */
  function hold(pointer) {
    try {
      hit.setPointerCapture(pointer);
    } catch {
      // The press ended before it could be held: its moves stop at the board's edge.
    }
  }

  /**
   * Lets a pointer's moves go where they will again. A finger is kept: it is the board's until it lifts,
   * whatever it was doing, so that its lifting is heard wherever it has gone.
   */
  function release(pointer) {
    if (!fingers.has(pointer) && hit.hasPointerCapture(pointer)) hit.releasePointerCapture(pointer);
  }

  function endPan() {
    if (!pan) return;
    release(pan.pointer);
    pan = null;
    hit.removeAttribute("data-panning");
  }

  /**
   * Every finger the board still counts is let go of: none of them is down any more. What one of them was
   * doing ends, and an item it was moving goes back where it was.
   */
  function forget() {
    if (!fingers.size) return;
    if (drag && fingers.has(drag.pointer)) endDrag(false);
    if (stroke && fingers.has(stroke.pointer)) endStroke(false);
    if (pan && fingers.has(pan.pointer)) endPan();
    fingers.clear();
    pinch = null;
  }

  /** A pointer has left the board: a pinch that loses a finger goes on as a drag of the board by the other. */
  function onGone(event) {
    const finger = fingers.delete(event.pointerId);
    if (pinch && finger) {
      pinch = null;
      const [left] = [...fingers.entries()];
      if (left) {
        pan = { pointer: left[0], startX: left[1].x, startY: left[1].y, from: camera, moved: true };
        hit.setAttribute("data-panning", "");
      }
    }
    if (pan && pan.pointer === event.pointerId) endPan();
  }

  /** Where in the panel a pointer is, in the panel's own pixels, whether it is over the board or over the view's controls. */
  function panelPoint(event) {
    let x = event.offsetX;
    let y = event.offsetY;
    for (let at = event.target; at && at !== hit && at !== root; at = at.offsetParent) {
      x += at.offsetLeft;
      y += at.offsetTop;
    }
    return { x, y };
  }

  function onWheel(event) {
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? root.clientHeight : 1;
    // A pinch on a trackpad arrives as a scroll with Control held.
    if (event.ctrlKey || event.metaKey) look(zoomAbout(camera, panelPoint(event), Math.exp(-clamp(event.deltaY * unit, -60, 60) * 0.01), limits()));
    // A wheel that turns one way only goes sideways with Shift held.
    else if (event.shiftKey && !event.deltaX) look(panBy(camera, -event.deltaY * unit, 0));
    else look(panBy(camera, -event.deltaX * unit, -event.deltaY * unit));
  }

  /**
   * A pinch on a trackpad where the browser tells of it as one gesture with a scale of its own: the camera
   * zooms about the pointer, and the page itself is left as it is.
   */
  function onGesture(event) {
    event.preventDefault();
    if (event.type === "gestureend") gesture = null;
    // Fingers on a touch screen are heard as pointers: their pinch is not taken twice.
    else if (fingers.size) gesture = null;
    else if (event.type === "gesturestart") gesture = { from: camera, at: hover ?? middle() };
    else if (gesture && Number.isFinite(event.scale) && event.scale > 0) look(zoomAbout(gesture.from, gesture.at, event.scale, limits()));
  }

  function onDown(event) {
    if (event.pointerType === "touch") {
      // The first finger of a touch: none before it can still be down, whatever was heard of their lifting.
      if (event.isPrimary) forget();
      // The camera is two fingers' at the most: one more is nobody's.
      if (fingers.size >= 2) return;
      fingers.set(event.pointerId, { x: event.offsetX, y: event.offsetY });
      hold(event.pointerId);
      if (fingers.size === 2) return beginPinch();
    }
    if (event.button !== 0 && event.button !== 1) return;
    // The middle button would start the browser's own scrolling.
    if (event.button === 1) event.preventDefault();
    // With a tool up the main button draws or rubs out: nothing is selected, no item is carried and the
    // camera is not taken. One stroke at a time.
    if (interactive && tool !== "none" && event.button === 0) {
      if (!stroke) beginStroke(event);
      return;
    }
    const id = interactive && event.button === 0 ? itemAt(pointOf(event)) : null;
    if (interactive) {
      closeEditor(true);
      if (event.button === 0) select(id);
    }
    if (!id) {
      // A press on the board itself takes hold of the camera.
      hold(event.pointerId);
      pan = { pointer: event.pointerId, startX: event.offsetX, startY: event.offsetY, from: camera, moved: false };
      return;
    }
    if (state().items[id].kind === "arrow") return;
    hold(event.pointerId);
    const box = drawnBox(id);
    // A frame stays behind what it holds; anything else comes to the front when it is moved.
    drag = { id, pointer: event.pointerId, startX: event.offsetX, startY: event.offsetY, from: { ...box }, moved: false, lift: state().items[id].kind !== "frame" };
  }

  function onMove(event) {
    if (event.pointerType !== "touch") hover = { x: event.offsetX, y: event.offsetY };
    if (fingers.has(event.pointerId)) fingers.set(event.pointerId, { x: event.offsetX, y: event.offsetY });
    if (pinch) {
      if (fingers.has(event.pointerId)) movePinch();
      return;
    }
    if (stroke && stroke.pointer === event.pointerId) {
      // Every place the browser has for the pointer since its last move, where it keeps them.
      const places = typeof event.getCoalescedEvents === "function" ? event.getCoalescedEvents() : [];
      for (const each of places.length ? places : [event]) if (Number.isFinite(each.offsetX) && Number.isFinite(each.offsetY)) extendStroke(inkPoint(each));
      return;
    }
    if (pan && pan.pointer === event.pointerId) {
      const dx = event.offsetX - pan.startX;
      const dy = event.offsetY - pan.startY;
      if (!pan.moved && Math.hypot(dx, dy) < SLOP) return;
      if (!pan.moved) {
        pan.moved = true;
        hit.setAttribute("data-panning", "");
      }
      look(panBy(pan.from, dx, dy));
      return;
    }
    if (!interactive) return;
    if (!drag || drag.pointer !== event.pointerId) {
      // With a tool up an item under the pointer is not one to take hold of.
      hit.toggleAttribute("data-over", tool === "none" && Boolean(itemAt(pointOf(event))));
      return;
    }
    const dx = event.offsetX - drag.startX;
    const dy = event.offsetY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < SLOP) return;
    const node = nodes.get(drag.id);
    if (!node) return;
    if (!drag.moved) {
      drag.moved = true;
      hit.setAttribute("data-dragging", "");
      node.g.setAttribute("data-held", "");
      // What is picked up is carried over everything else.
      if (drag.lift) layer.appendChild(node.g);
    }
    node.box = {
      ...drag.from,
      x: clamp(drag.from.x + dx / camera.scale, 0, SIZE.w - drag.from.w),
      y: clamp(drag.from.y + dy / camera.scale, 0, SIZE.h - drag.from.h),
    };
    placeAll();
  }

  function endDrag(commit) {
    if (!drag) return;
    const { id, moved, pointer, lift } = drag;
    const node = nodes.get(id);
    drag = null;
    hit.removeAttribute("data-dragging");
    release(pointer);
    if (node) node.g.removeAttribute("data-held");
    if (moved && commit && node && node.box && hand) {
      // A drop says where the item is put, not how far it went: it lands where the person let go of it,
      // wherever another hand has moved it since they picked it up.
      hand({ op: "put", id, x: Math.round(node.box.x), y: Math.round(node.box.y), ...(lift ? { front: true } : {}) });
    }
    // Whatever the model made of it, the drawing follows the model.
    if (node && state().items[id]) node.box = null;
    sync();
    repay();
  }

  // ---- the person's ink -----------------------------------------------------------------

  /**
   * A pointer's place for a stroke, in board units: through the camera as it is drawn at this moment, not
   * where it is going, so that a line begun while the view travels lies under the pointer. The ground is
   * drawn past the board's own edge, so the place may lie beside the board.
   */
  function inkPoint(event) {
    const by = drawn ?? camera;
    return { x: (event.offsetX - by.x) / by.scale, y: (event.offsetY - by.y) / by.scale };
  }

  /** With a tool up, a press of the main button begins a stroke: a line of ink, or a rubbing-out. */
  function beginStroke(event) {
    closeEditor(true);
    hold(event.pointerId);
    const at = inkPoint(event);
    stroke = { pointer: event.pointerId, tool: tool === "rub" ? "rub" : "draw", points: [], d: "", path: null, last: at, took: new Set() };
    if (stroke.tool === "draw") {
      stroke.path = /** @type {SVGPathElement} */ (el("path", { class: "board-ink-line", "data-by": "user", "data-color": ink, "data-fresh": "" }));
      inkLayer.appendChild(stroke.path);
      // A line is under the pen: the empty board no longer says that nothing is on it.
      empty.hidden = true;
    }
    extendStroke(at);
  }

  /**
   * The stroke under way goes on to a place. The eraser rubs where the pointer is, and beside the board
   * there is nothing to rub. The pen's line is kept on the board: it begins where the pointer first comes
   * onto the board, and from then on a place beside the board is drawn at the board's edge.
   */
  function extendStroke(place) {
    if (stroke.tool === "rub") {
      rub(stroke.last, place);
      stroke.last = place;
      return;
    }
    const at = { x: clamp(place.x, 0, SIZE.w), y: clamp(place.y, 0, SIZE.h) };
    const last = stroke.points[stroke.points.length - 1];
    if (last ? last.x === at.x && last.y === at.y : at.x !== place.x || at.y !== place.y) return;
    stroke.points.push(at);
    // While it is made the line runs straight from each place the pointer was to the next: they lie close.
    const to = spot(at);
    stroke.d += last ? `L${to}` : `M${to}`;
    // A press that has not moved yet is a dot: a line of no length, which its round ends draw.
    stroke.path.setAttribute("d", last ? stroke.d : `${stroke.d}L${to}`);
  }

  /**
   * The eraser passes from one place of the board to another: every thing in ink within its reach of that
   * way is to go, and is drawn faint until the lift. A line takes the rings round it and the words beside it.
   */
  function rub(from, to) {
    const board = state();
    const reach = RUB / (drawn ?? camera).scale;
    // Places along the way no further apart than half its reach: nothing it passes over slips between two.
    // Where it set out from was read as it came there.
    const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / (reach / 2)));
    for (let n = 1; n <= steps; n += 1) {
      const at = { x: from.x + ((to.x - from.x) * n) / steps, y: from.y + ((to.y - from.y) * n) / steps };
      for (const entry of inksAt(board, at, reach)) stroke.took.add(entry.id);
    }
    for (const entry of board.ink ?? []) {
      const drawing = inked.get(entry.id);
      if (drawing) drawing.node.toggleAttribute("data-rubbed", stroke.took.has(entry.id) || stroke.took.has(entry.round) || stroke.took.has(entry.beside));
    }
  }

  /**
   * A stroke's places as a line's text: thinned, in whole board units, a place that falls on the one before it
   * left out. It is thinned by what is a pixel and a half as the board is drawn, where that is less than the
   * ink's own measure, so that a line drawn on a board brought nearer is kept as closely as it was seen; and
   * by no less than half that measure, under which whole units cannot tell two places apart.
   */
  function lineOf(points) {
    const within = clamp(INK.within / (drawn ?? camera).scale, INK.within / 2, INK.within);
    const kept = parse(spell(thin(points, { within })));
    return spell(kept.filter((point, at) => at === 0 || point.x !== kept[at - 1].x || point.y !== kept[at - 1].y));
  }

  /** Hands a line of ink over. One the board refuses is not drawn, and the person is told why in the view's own line. */
  function offer(op) {
    const made = hand(op);
    const why = made && !made.ok ? String(made.why || made.said || "").split("\n")[0] : "";
    if (why) say(why);
    return made;
  }

  /**
   * The stroke under way ends. Lifted (`commit`), it is handed over as one change by hand: the pen's line,
   * thinned by distance and then by count, or the ink the eraser crossed. Given up, it leaves nothing.
   */
  function endStroke(commit) {
    if (!stroke) return;
    const { pointer, points, path, took } = stroke;
    const drew = stroke.tool === "draw";
    stroke = null;
    release(pointer);
    // The stroke's own path goes in the same task as the model's line is drawn.
    if (path) path.remove();
    for (const drawing of inked.values()) drawing.node.removeAttribute("data-rubbed");
    const waited = late;
    late = false;
    if (commit && hand) {
      const ids = (state().ink ?? []).map((entry) => entry.id).filter((id) => took.has(id));
      // A press that never came onto the board drew nothing, and an eraser that crossed nothing rubbed nothing out.
      if (drew && points.length) offer({ op: "ink", points: lineOf(points), color: ink });
      else if (ids.length) hand({ op: "ink", ids, remove: true });
    }
    // A framing that waited for the pen to lift is made now.
    if (waited) sync();
    // Given up, or lifted with nothing drawn, an empty board says so again.
    if (empty) empty.hidden = !bare();
    repay();
  }

  /**
   * Takes a tool up, or with `none` puts it down: the pen draws, the eraser rubs out. A stroke under way is
   * given up, words being typed are set, and nothing stays selected: with a tool up a press picks nothing.
   */
  function setTool(next) {
    endStroke(false);
    closeEditor(true);
    tool = interactive ? next : "none";
    if (tool !== "none") select(null);
    hit.removeAttribute("data-over");
    tellTool();
  }

  /** The board and the strip say which tool is up: the pointer over the board is drawn by it, and its button is pressed. */
  function tellTool() {
    root.dataset.tool = tool;
    toolPen.setAttribute("aria-pressed", String(tool === "draw"));
    toolRub.setAttribute("aria-pressed", String(tool === "rub"));
  }

  /** Chooses the ink the pen draws in. The ink chosen is its group's one tab stop. */
  function setInk(next) {
    ink = INKS.includes(next) ? next : INKS[0];
    for (const swatch of swatches) {
      const chosen = swatch.getAttribute("data-color") === ink;
      swatch.setAttribute("aria-checked", String(chosen));
      swatch.tabIndex = chosen ? 0 : -1;
    }
  }

  /** An ink is chosen to draw with: the pen is taken up in it. */
  function pickInk(next) {
    setInk(next);
    if (tool !== "draw") setTool("draw");
  }

  /** As in any group of radio buttons, the arrows, Home and End go to an ink and choose it. */
  function onInkKey(event) {
    const at = swatches.indexOf(event.target);
    // With a modifier held, the key is the browser's own.
    if (at < 0 || event.altKey || event.ctrlKey || event.metaKey) return;
    const steps = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: swatches.length - 1 };
    if (!Object.hasOwn(steps, event.key)) return;
    event.preventDefault();
    const to = swatches[(steps[event.key] + swatches.length) % swatches.length];
    pickInk(to.getAttribute("data-color"));
    to.focus();
  }

  /**
   * The strip's Undo is the person's own. It takes back their newest change on the board where that is the
   * board's newest step (`own`: the desk takes no work of hers for it). Where the newest step is her work, or
   * there is no step to take, their newest line is rubbed out instead, as one more change by hand. A line
   * taken off so is not brought back by the next press, which takes the line before it. The strip has no way
   * to put a change back: the change is named as the other views name theirs, one of the two a hand makes on
   * every instrument.
   */
  function undoOwn(redo = false) {
    if (!hand) return;
    if (!viaLine) {
      const made = hand({ op: redo ? "redo" : "undo", own: true });
      if (made && made.ok) return;
    }
    const line = [...(state().ink ?? [])].reverse().find((entry) => entry.by === "user" && entry.points !== undefined);
    if (!line) {
      say("Nothing of yours to undo.");
      return;
    }
    unlining = true;
    const taken = hand({ op: "ink", ids: [line.id], remove: true });
    unlining = false;
    if (taken && taken.ok) viaLine = true;
  }

  /** Clear takes every thing in ink off the board, her rings and words too, as the person's one step. */
  function clearInk() {
    if (hand) hand({ op: "ink", ids: ["all"], remove: true });
  }

  /** What the strip says of the board as it is: Clear has something to take, or nothing. */
  function tellTools() {
    if (tools) able(toolClear, Boolean(state().ink));
  }

  /** One frame of a line drawn for a script: as much of it as its time so far. */
  function sketchFrame(now) {
    if (!sketching) return;
    sketching.frame = 0;
    const share = clamp((now - sketching.start) / sketching.ms, 0, 1);
    if (share >= 1) {
      endSketch();
      return;
    }
    sketching.path.style.strokeDashoffset = String(1 - share);
    sketching.path.toggleAttribute("data-hidden", share <= 0);
    sketching.frame = requestAnimationFrame(sketchFrame);
  }

  /** The line drawn for a script is handed over, as a lift hands a stroke over, and the script is answered. */
  function endSketch() {
    if (!sketching) return;
    const { op, path, frame, timer, resolve } = sketching;
    sketching = null;
    if (frame) cancelAnimationFrame(frame);
    clearTimeout(timer);
    path.remove();
    const made = offer(op);
    // A line that was not taken leaves an empty board saying so again.
    if (empty) empty.hidden = !bare();
    resolve(made);
  }

  /** The keys that zoom the camera: in, out, the whole board. */
  const viewKey = (event) => (event.metaKey || event.ctrlKey || event.altKey ? null : { "+": 1, "=": 1, "-": -1, _: -1, 0: 0 }[event.key] ?? null);

  /** The item the arrow keys nudge: the one selected, where the person may edit by hand and it is no arrow. */
  function nudged() {
    const picked = interactive && shown ? shown.selection() : null;
    const item = picked ? state().items[picked] : null;
    return item && item.kind !== "arrow" ? picked : null;
  }

  /**
   * How far a key moves the camera, in pixels, or null for a key that does not: the arrows while there is
   * nothing selected for them to nudge, and the Page keys by most of a panel.
   */
  function viewMove(event) {
    if (!root || event.metaKey || event.ctrlKey || event.altKey) return null;
    const far = event.shiftKey ? STRIDE.far : STRIDE.step;
    const page = root.clientHeight * STRIDE.page;
    const by = { ArrowLeft: [far, 0], ArrowRight: [-far, 0], ArrowUp: [0, far], ArrowDown: [0, -far], PageUp: [0, page], PageDown: [0, -page] }[event.key];
    if (!by || (event.key.startsWith("Arrow") && nudged())) return null;
    return by;
  }

  /** A key that moves or zooms the camera is taken, on the board or on the view's controls. Answers whether it was one. */
  function onViewKey(event) {
    const by = viewMove(event);
    const to = by ? null : viewKey(event);
    if (by) look(panBy(camera, by[0], by[1]), true);
    else if (to === 0) look(null, true);
    else if (to !== null) step(to);
    else return false;
    event.preventDefault();
    event.stopPropagation();
    return true;
  }

  function onKey(event) {
    if (event.target !== hit || onViewKey(event)) return;
    if (!interactive) return;
    const picked = shown.selection();
    const item = picked && state().items[picked];
    if (event.key === "Escape") {
      if (stroke) endStroke(false);
      else if (drag) endDrag(false);
      else select(null);
    } else if ((event.key === "Delete" || event.key === "Backspace") && item) {
      hand({ op: "change", ids: [picked], remove: true });
    } else if ((event.key === "Enter" || event.key === "F2") && item) {
      openEditor(picked);
    } else if (event.key.startsWith("Arrow") && item && item.kind !== "arrow") {
      const far = event.shiftKey ? NUDGE * 5 : NUDGE;
      const dx = event.key === "ArrowLeft" ? -far : event.key === "ArrowRight" ? far : 0;
      const dy = event.key === "ArrowUp" ? -far : event.key === "ArrowDown" ? far : 0;
      hand({ op: "put", id: picked, x: item.x + dx, y: item.y + dy });
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  function onDouble(event) {
    // With a tool up two presses close together are two dots, or two rubs: no note.
    if (!interactive || tool !== "none") return;
    const point = pointOf(event);
    let id = itemAt(point);
    if (!id) {
      // A double-click on empty board starts a new sticky note there.
      const board = state();
      id = noteName((name) => Object.hasOwn(board.items, name) || Object.hasOwn(board.groups, name));
      const made = hand({ op: "put", id, kind: "sticky", text: "", x: Math.round(point.x - 80), y: Math.round(point.y - 60) });
      if (!made || !made.ok) return;
    }
    select(id);
    openEditor(id);
  }

  function openEditor(id) {
    closeEditor(true);
    const item = state().items[id];
    if (!item || !boardBox(id)) return;
    // A note made by hand has a name drawn by chance, which says nothing read aloud.
    const label = BY_HAND.test(id) ? "The words on this note" : `The words on ${id}`;
    editor = /** @type {HTMLTextAreaElement} */ (html("textarea", "board-editor", { "aria-label": label, maxlength: 280, spellcheck: "false" }));
    editor.value = item.text;
    editor.dataset.id = id;
    placeEditor();
    editor.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Escape") closeEditor(false);
      else if (event.key === "Enter" && !event.shiftKey) closeEditor(true);
      else return;
      event.preventDefault();
      if (interactive) hit.focus({ preventScroll: true });
    });
    editor.addEventListener("blur", () => closeEditor(true));
    const node = nodes.get(id);
    if (node) node.g.setAttribute("data-editing", "");
    root.appendChild(editor);
    editor.focus({ preventScroll: true });
    editor.select();
  }

  /**
   * Puts the open editor over its item, as the camera draws the item. `inside` keeps the whole editor in the
   * panel where it would run past an edge: for a panel that has become shorter under it.
   */
  function placeEditor(inside = false) {
    const item = editor ? state().items[editor.dataset.id] : null;
    const box = item ? boardBox(editor.dataset.id) : null;
    if (!item || !box) return;
    const arrow = item.kind === "arrow";
    const at = toPixels(arrow ? grow({ x: box.x + box.w / 2, y: box.y + box.h / 2, w: 0, h: 0 }, 90) : box);
    const size = { w: Math.max(120, at.w), h: arrow ? 40 : Math.max(40, at.h) };
    const top = arrow ? at.y + at.h / 2 - 20 : at.y;
    editor.style.left = `${inside ? clamp(at.x, 0, Math.max(0, root.clientWidth - size.w)) : at.x}px`;
    editor.style.top = `${inside ? clamp(top, 0, Math.max(0, root.clientHeight - size.h)) : top}px`;
    editor.style.width = `${size.w}px`;
    editor.style.height = `${size.h}px`;
    editor.style.fontSize = `${Math.max(SMALLEST_TYPE / typed, token.body) * camera.scale}px`;
  }

  /**
   * The panel has taken another size. Under an open editor the item being worded keeps its editor over it;
   * where the panel has become shorter (a keyboard has come up over the board), the item is brought into
   * what is left of the panel first, so that what is typed is in sight.
   */
  function resized() {
    // A panel that is not drawn at all (its instrument is not in front) has no height to compare.
    const shorter = root.clientHeight > 0 && root.clientHeight < tall;
    if (root.clientHeight > 0) tall = root.clientHeight;
    const box = editor && shorter ? boardBox(editor.dataset.id) : null;
    // A view of the person's own gives way just far enough; a framed board is framed again in the room left.
    if (own && box) own = toInclude(own, box, panel(), undefined, corner());
    sync();
    if (!editor) return;
    // The drawing is where the editor is put at once: the words are not typed beside their item while it travels.
    if (shorter) arrive(true);
    placeEditor(shorter);
  }

  function closeEditor(keep) {
    if (!editor) return;
    const field = editor;
    editor = null;
    const id = field.dataset.id;
    const text = field.value.trim();
    field.remove();
    const node = nodes.get(id);
    if (node) node.g.removeAttribute("data-editing");
    const item = shown && state().items[id];
    if (item && hand) {
      if (keep && text !== item.text) hand({ op: "put", id, text });
      // A note begun by a double-click and left empty is taken away again.
      else if (!item.text && !text && BY_HAND.test(id)) hand({ op: "change", ids: [id], remove: true });
    }
    repay();
  }

  /** The person's hands are free again: a place she showed meanwhile is brought into view now. */
  function repay() {
    const wanted = owed;
    owed = null;
    if (wanted && root) view.reveal(wanted, { shown: true });
  }

  /** Says a thing to the person in a line of the view's own, for a few seconds. */
  function say(words) {
    clearTimeout(saying);
    says.textContent = words;
    says.hidden = false;
    saying = setTimeout(() => {
      if (says) says.hidden = true;
    }, SAID);
  }

  /**
   * The board has changed. An item that left it while the person was wording it takes its editor with it:
   * the words have nothing to be set on, and the person is told why they went. A change that is the person's
   * ink alone is drawn where the board stands: the board does not move under a pen.
   *
   * @param {{by?: string, changed?: Ref[]}} [event] who changed it, and what
   */
  function onChange(event) {
    if (editor && !state().items[editor.dataset.id]) {
      closeEditor(false);
      say(GONE);
    }
    // What is drawn of each thing in ink until now is kept for her hand, for as long as this task lasts: told
    // of her hand in it, the view grows her line on from there. The board itself is drawn as the model has it,
    // the line that was growing too.
    const had = new Map(drew);
    before = had;
    queueMicrotask(() => {
      if (before === had) before = null;
    });
    stopGrowing();
    const theirs = Boolean(event) && event.by === "user";
    // Their hand has changed the board: Undo reaches that change first.
    if (theirs && !unlining) viaLine = false;
    const board = state();
    const changed = event && Array.isArray(event.changed) ? event.changed : [];
    // Ink that is there now, and ink that was drawn until now.
    sync(theirs && changed.length > 0 && changed.every((ref) => inked.has(ref) || Boolean(inkOf(board, ref))));
  }

  // ---- the view --------------------------------------------------------------------

  /** @type {InstrumentView} */
  const view = {
    mount(target, model, by) {
      if (host) view.unmount();
      host = target;
      shown = model;
      hand = by;

      root = html("div", "board-root");
      svg = el("svg", { class: "board-svg", role: "img" });
      // The pattern's id is this view's own, so two boards on one page do not share it.
      const dotsId = `board-dots-${Math.random().toString(36).slice(2, 8)}`;
      const dots = el("pattern", { id: dotsId, width: 40, height: 40, patternUnits: "userSpaceOnUse" }, [el("circle", { class: "board-dot", cx: 20, cy: 20, r: 1.6 })]);
      const ground = el("rect", { class: "board-ground", x: -SIZE.w * 2, y: -SIZE.h * 2, width: SIZE.w * 5, height: SIZE.h * 5, fill: `url(#${dots.id})` });
      titles = el("g", { class: "board-titles" });
      layer = el("g", { class: "board-items" });
      // The ink lies over the items and under the marks: a line drawn across a note is seen on it.
      inkLayer = el("g", { class: "board-ink" });
      marks = el("g", { class: "board-marks" }, [el("rect", { class: "board-touch", rx: token.radiusLarge }), el("rect", { class: "board-pick", rx: token.radiusLarge })]);
      world = el("g", { class: "board-world" }, [ground, titles, layer, inkLayer, marks]);
      svg.append(el("defs", {}, [dots]), world);
      hit = html("div", "board-hit");
      empty = html("p", "board-empty");
      empty.append(html("span", "board-empty-line"), html("span", "board-empty-hint"));
      empty.firstChild.textContent = "Nothing on the board yet.";
      // The hint names the press the person has, a pointer's or a finger's: the styles show one of the two.
      const pointer = html("span", "board-empty-pointer");
      pointer.textContent = "Double-click to add a note.";
      const finger = html("span", "board-empty-finger");
      finger.textContent = "Double-tap to add a note.";
      empty.lastChild.append(pointer, finger);
      const button = (name, label, text, press) => {
        const made = html("button", `board-zoom-button ${name}`, { type: "button", "aria-label": label, title: label });
        made.textContent = text;
        made.addEventListener("click", () => {
          if (made.getAttribute("aria-disabled") !== "true") press();
        });
        return made;
      };
      zoomOut = button("board-zoom-out", "Zoom out", "\u2212", () => step(-1));
      zoomSays = button("board-zoom-says", "Zoom to 100%", "100%", () => look(zoomAbout(camera, middle(), 1 / camera.scale), true));
      zoomIn = button("board-zoom-in", "Zoom in", "+", () => step(1));
      zoomFit = button("board-zoom-fit", "Show the whole board", "Fit", () => look(null, true));
      zoom = html("div", "board-zoom", { role: "group", "aria-label": "The board's view" });
      zoom.append(zoomOut, zoomSays, zoomIn, zoomFit);
      // The person's tools, in a strip at the panel's upper right: each named by its own word, with what it does in its title.
      const tap = (name, text, title, press) => {
        const made = html("button", `board-tool ${name}`, { type: "button", title });
        made.textContent = text;
        made.addEventListener("click", () => {
          if (made.getAttribute("aria-disabled") !== "true") press();
        });
        return made;
      };
      toolPen = tap("board-tool-pen", "Pen", "The board's pen: its ink stays", () => setTool(tool === "draw" ? "none" : "draw"));
      toolRub = tap("board-tool-rub", "Eraser", "Rubs out the lines of ink it crosses", () => setTool(tool === "rub" ? "none" : "rub"));
      const inks = html("div", "board-inks", { role: "radiogroup", "aria-label": "Ink" });
      swatches = INKS.map((color) => {
        const swatch = tap("board-swatch", "", INK_NAMES[color], () => pickInk(color));
        for (const [name, value] of Object.entries({ role: "radio", "aria-label": INK_NAMES[color], "data-color": color })) swatch.setAttribute(name, value);
        return swatch;
      });
      inks.append(...swatches);
      inks.addEventListener("keydown", onInkKey);
      toolUndo = tap("board-tool-undo", "Undo", "Undo your last change on the board", () => undoOwn());
      toolClear = tap("board-tool-clear", "Clear", "Take all the ink off the board", clearInk);
      tools = html("div", "board-tools", { role: "toolbar", "aria-label": "Draw on the board" });
      tools.append(toolPen, toolRub, inks, toolUndo, toolClear);
      tellTool();
      setInk(ink);
      says = html("p", "board-says", { role: "status" });
      says.hidden = true;
      root.append(svg, empty, hit, zoom, tools, says);
      host.appendChild(root);

      const style = getComputedStyle(root);
      const px = (name, fallback) => {
        const value = parseFloat(style.getPropertyValue(name));
        return Number.isFinite(value) ? value : fallback;
      };
      token.body = px("--fs-2xl", token.body);
      token.mid = px("--fs-xl", token.mid);
      token.small = px("--fs-lg", token.small);
      token.radius = px("--r-sm", token.radius);
      token.radiusLarge = px("--r-md", token.radiusLarge);
      token.gap = px("--sp-6", token.gap);
      token.regular = px("--w-regular", token.regular);
      token.medium = px("--w-medium", token.medium);
      token.dur = px("--dur", token.dur);
      token.family = style.fontFamily || token.family;
      for (const rect of marks.children) rect.setAttribute("rx", token.radiusLarge);
      pen = document.createElement("canvas").getContext("2d");

      const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
      const onCalm = () => {
        still = calm.matches;
      };
      onCalm();
      calm.addEventListener("change", onCalm);
      tall = root.clientHeight;
      const watch = new ResizeObserver(resized);
      watch.observe(root);
      const stop = shown.on("change", onChange);
      const onUp = (event) => {
        if (drag && drag.pointer === event.pointerId) endDrag(true);
        if (stroke && stroke.pointer === event.pointerId) endStroke(true);
        onGone(event);
      };
      const onCancel = (event) => {
        if (drag && drag.pointer === event.pointerId) endDrag(false);
        if (stroke && stroke.pointer === event.pointerId) endStroke(false);
        onGone(event);
      };
      const onLeave = (event) => {
        hit.removeAttribute("data-over");
        if (event.pointerType !== "touch") hover = null;
      };
      hit.addEventListener("pointerdown", onDown);
      hit.addEventListener("pointermove", onMove);
      hit.addEventListener("pointerup", onUp);
      hit.addEventListener("pointercancel", onCancel);
      // A pointer the board has stopped hearing from is no longer its own: what it was doing is given up.
      hit.addEventListener("lostpointercapture", onCancel);
      hit.addEventListener("pointerleave", onLeave);
      // After the board's own pointer listeners: a finger's second tap has been dealt with when it is told.
      const untwice = onTwice(hit, onDouble);
      hit.addEventListener("keydown", onKey);
      // The keys and the wheel move the view from its controls as they do from the board.
      zoom.addEventListener("keydown", onViewKey);
      for (const under of [hit, zoom, tools]) under.addEventListener("wheel", onWheel, { passive: false });
      for (const type of ["gesturestart", "gesturechange", "gestureend"]) root.addEventListener(type, onGesture, { passive: false });
      cleanup = [stop, untwice, () => watch.disconnect(), () => calm.removeEventListener("change", onCalm)];

      view.setInteractive(interactive);
      sync();
    },

    unmount() {
      owed = null;
      closeEditor(false);
      // A line being drawn for a script is handed over before the view goes: the script is answered.
      endSketch();
      endStroke(false);
      for (const undo of cleanup) undo();
      cleanup = [];
      if (frame) cancelAnimationFrame(frame);
      if (gliding) cancelAnimationFrame(gliding);
      clearTimeout(saying);
      says = null;
      frame = 0;
      gliding = 0;
      travel = null;
      drawn = null;
      direct = false;
      motion = null;
      drag = null;
      touch = null;
      own = null;
      pan = null;
      pinch = null;
      gesture = null;
      hover = null;
      away = false;
      fingers.clear();
      zoom = null;
      tools = null;
      swatches = [];
      tool = "none";
      viaLine = false;
      late = false;
      stopGrowing();
      before = null;
      tracing = null;
      led = -1;
      nodes.clear();
      inked.clear();
      drew.clear();
      headings.clear();
      if (root) root.remove();
      root = null;
      host = null;
      shown = null;
      hand = null;
    },

    locate(ref) {
      if (!shown || !root || typeof ref !== "string") return null;
      // The thing in ink her hand is at is where its drawn end is, a place of no size: from the beat that takes
      // her to it, through its last part and after its last frame, until she lets go or goes to another thing.
      // Her cursor is so put on the ink's end and never into the thing's box.
      const drawing = tracing === ref ? inkOf(state(), ref) : null;
      if (drawing) led = shareOf(drawing);
      const end = drawing ? endOf(drawing, led) : null;
      // A group she is only now going to has no box in the model until its first beat is applied.
      const box = drawing ? end && { x: end.x, y: end.y, w: 0, h: 0 } : boardBox(ref) ?? (touch && touch.ref === ref ? touch.box : null);
      if (!box) return null;
      // Where the ref will be once any move of its own has ended, so a cursor sent there does not chase it,
      // through the camera as it is drawn at this moment.
      const at = toPixels(box, drawn ?? camera);
      const within = at.x + at.w > 0 && at.y + at.h > 0 && at.x < root.clientWidth && at.y < root.clientHeight;
      return within ? at : null;
    },

    // What stands under a point of the panel, as the tools name it: `locate` turned round. The thing in ink
    // nearest it, within reach of its path; else the front-most item; else the group whose heading stands there.
    at(point) {
      if (!shown || !root || !point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
      const by = drawn ?? camera;
      const place = { x: (point.x - by.x) / by.scale, y: (point.y - by.y) / by.scale };
      const board = state();
      const reach = REACH / by.scale;
      // Ink of which nothing is drawn yet is not there to be marked.
      const ink = inkNear({ ...board, ink: (board.ink ?? []).filter((entry) => shareOf(entry) > 0) }, place, reach);
      if (ink) return ink.id;
      const item = itemAt(place, reach);
      if (item) return item;
      for (const [id, entry] of Object.entries(board.groups)) {
        const box = entry.title ? boardBox(`group:${id}`) : null;
        if (box && place.x >= box.x && place.x <= box.x + box.w && place.y >= box.y - TITLE && place.y <= box.y) return `group:${id}`;
      }
      return null;
    },

    // What a box of the panel holds, as one place. The items whose middles lie in it, arrows left out: all of
    // one group's, two or more, are the group; one is that item; of several, the one nearest the box's middle.
    // A frame is held when the whole of it is, and what lies in it then goes without saying. With no item, the
    // thing in ink whose own box's middle lies in it, and of several (a line, and her ring round that line) the
    // one whose box the box fits best. With nothing, what stands at its middle.
    over(box) {
      if (!shown || !root || !box || ![box.x, box.y, box.w, box.h].every(Number.isFinite)) return null;
      const by = drawn ?? camera;
      const held = { x: (box.x - by.x) / by.scale, y: (box.y - by.y) / by.scale, w: box.w / by.scale, h: box.h / by.scale };
      const board = state();
      const middle = (each) => ({ x: each.x + each.w / 2, y: each.y + each.h / 2 });
      const holds = (around, point) => point.x >= around.x && point.x <= around.x + around.w && point.y >= around.y && point.y <= around.y + around.h;
      const away = (each) => Math.hypot(middle(each).x - middle(held).x, middle(each).y - middle(held).y);
      const things = board.order.filter((id) => board.items[id].kind !== "arrow").map((id) => ({ id, item: board.items[id], box: drawnBox(id) ?? board.items[id] }));
      const frames = things.filter(({ item, box: its }) => item.kind === "frame" && its.x >= held.x && its.y >= held.y && its.x + its.w <= held.x + held.w && its.y + its.h <= held.y + held.h);
      const items = [...frames, ...things.filter(({ item, box: its }) => item.kind !== "frame" && holds(held, middle(its)) && !frames.some((frame) => holds(frame.box, middle(its))))];
      if (items.length === 1) return items[0].id;
      if (items.length) {
        const [{ item: first }] = items;
        if (first.group && items.every(({ item }) => item.group === first.group) && items.length === things.filter(({ item }) => item.group === first.group).length) return `group:${first.group}`;
        return items.reduce((nearest, each) => (away(each.box) < away(nearest.box) ? each : nearest)).id;
      }
      const inks = (board.ink ?? []).filter((entry) => shareOf(entry) > 0).map((entry) => ({ id: entry.id, box: inkBox(board, entry) })).filter((each) => each.box && holds(held, middle(each.box)));
      // How far a thing's box is from being the box itself: the front-most of two as near.
      const misfit = (each) => Math.abs(each.box.w - held.w) + Math.abs(each.box.h - held.h);
      if (inks.length) return inks.reduce((best, each) => (misfit(each) <= misfit(best) ? each : best)).id;
      return view.at({ x: box.x + box.w / 2, y: box.y + box.h / 2 });
    },

    has(ref) {
      if (!shown || !root || typeof ref !== "string") return false;
      return Boolean(boardBox(ref) ?? (touch && touch.ref === ref ? touch.box : null));
    },

    // Framed by the view, the whole board is in sight and there is nowhere to go. In a view of the person's
    // own, a place she shows them is brought into it, clear of the view's controls; her other work is left
    // where it is.
    reveal(ref, how) {
      if (!root || !own || typeof ref !== "string") return;
      const box = boardBox(ref) ?? (touch && touch.ref === ref ? touch.box : null);
      if (!box || !how || !how.shown) return;
      // The person is in the middle of a word or of a line, or holds an item: their view stays as it is until they have done.
      if (editor || drag || stroke) {
        owed = ref;
        return;
      }
      look(toInclude(camera, box, panel(), undefined, corner()), true);
    },

    looking(event) {
      if (!root || !(event.target instanceof Node)) return false;
      // Choosing a tool or an ink changes nothing on the board: what Undo and Clear change, the change itself tells.
      if (zoom.contains(event.target) || tools.contains(event.target)) return true;
      if (event.target !== hit) return false;
      if (event.type === "keydown") return viewKey(event) !== null || viewMove(event) !== null;
      if (event.type !== "pointerdown") return false;
      // A finger that lands beside one the board already has makes a pinch of the two, wherever it lands.
      const second = event.pointerType === "touch" && !event.isPrimary && fingers.size > 0;
      // So does the middle button move the camera wherever it lands.
      if (event.button === 1 || second || !interactive) return true;
      // With a tool up the main button draws or rubs out, item under it or none: a hand on the work.
      if (tool !== "none" && event.button === 0) return false;
      // With none up, a press on bare board takes hold of the camera.
      return itemAt(pointOf(event)) === null;
    },

    on(type, listener) {
      if (type !== "moved") return () => {};
      watchers.add(listener);
      return () => watchers.delete(listener);
    },

    setInteractive(on) {
      interactive = Boolean(on);
      if (!root) return;
      if (!interactive) {
        endDrag(false);
        closeEditor(true);
        // Where the board may not be changed by hand no tool is up, and the strip is not shown.
        setTool("none");
        if (document.activeElement === hit) hit.blur();
      }
      tools.hidden = !interactive;
      root.toggleAttribute("data-interactive", interactive);
      hit.removeAttribute("data-over");
      if (interactive) {
        hit.setAttribute("tabindex", "0");
        hit.setAttribute("role", "application");
        hit.setAttribute("aria-label", "Board. Drag an item to move it, press it twice to change its words, Delete removes the selected item.");
      } else {
        for (const name of ["tabindex", "role", "aria-label"]) hit.removeAttribute(name);
      }
    },

    // On a copy of the canvas held in the hand the board's text comes in steps of its own, out of step with
    // what is told of her hand: ink is drawn there as the text has it at each change, and is never grown. A
    // line her hand is at is still located by the end of what that text has drawn of it.
    setLooking(on) {
      handheld = Boolean(on);
      if (!handheld || !growing) return;
      stopGrowing();
      drawInk();
    },

    // A line a script draws for a demo's person: seen being drawn along its points, then made as a stroke
    // of the pen is. It asks no pointer and leaves the tool that is up as it is.
    sketch(op, how = {}) {
      return new Promise((resolve) => {
        if (!root || !hand) {
          resolve({ ok: false, said: "", warnings: [], changed: [], beats: [], why: "The board is not on screen." });
          return;
        }
        // One line at a time: a line still being drawn is handed over first.
        endSketch();
        const points = op && op.op === "ink" ? parse(op.points) : [];
        const ms = still ? 0 : Math.max(0, Number(how.ms ?? SKETCH) || 0);
        // What is no line to draw along, and every line where less motion is asked for, is made at once.
        if (points.length < 2 || ms <= 0) {
          resolve(offer(op));
          return;
        }
        const color = typeof op.color === "string" && INKS.includes(op.color) ? op.color : INKS[0];
        const path = /** @type {SVGPathElement} */ (el("path", { class: "board-ink-line", "data-by": "user", "data-color": color, "data-fresh": "", "data-hidden": "", pathLength: 1, d: trail(points) }));
        path.style.strokeDasharray = "1 2";
        path.style.strokeDashoffset = "1";
        inkLayer.appendChild(path);
        // A line is being drawn: the empty board no longer says that nothing is on it.
        empty.hidden = true;
        // It is drawn on frames while frames come, and ends on a timer at its time: with no frame (a tab
        // behind another) the line is whole at the end.
        sketching = { op, path, start: performance.now(), ms, resolve, timer: setTimeout(endSketch, ms), frame: requestAnimationFrame(sketchFrame) };
      });
    },

    perform(beat, ms) {
      if (!root) return;
      const light = marks.firstChild;
      // What was drawn before the board changed in this task, if it did.
      const had = before;
      before = null;
      // Her hand draws along a thing in ink, or is taken to one it is about to draw: of which a part is drawn,
      // or (on a copy whose text is still on its way) which is not on the board yet. Any other beat, and her
      // letting go, leaves the line she was at.
      const drawing = beat && beat.kind === "aim" && typeof beat.ref === "string" ? inkOf(state(), beat.ref) : null;
      const next = beat && (beat.kind === "trace" || (beat.kind === "aim" && (drawing ? drawing.upto !== undefined : typeof beat.ref === "string" && !boardBox(beat.ref)))) ? beat.ref : null;
      if (next !== tracing) leave();
      tracing = next;
      if (!beat) {
        touch = null;
        drawMarks();
        away = false;
        tell();
        return;
      }
      const planned = beat.op && beat.op.box && typeof beat.op.box === "object" ? /** @type {Box} */ (beat.op.box) : null;
      touch = { ref: beat.ref, kind: beat.kind, box: planned };
      drawMarks();
      away = outside();
      tell();
      // The light lands afresh on each beat, so the eye is drawn to where she has moved.
      light.removeAttribute("data-fresh");
      void light.getBoundingClientRect();
      light.setAttribute("data-fresh", "");
      if (beat.kind === "trace") trace(beat.ref, ms, had);
    },
  };
  return view;
}
