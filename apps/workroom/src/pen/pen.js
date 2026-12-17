/**
 * The vanishing pen: a pen of the person's own whose ink goes by itself.
 *
 * Taken up, it lays its layer over the stage: the pointer there is a pen, and
 * what is under the layer takes no press. A stroke is drawn in the layer as
 * the pointer goes, in the window's measure, so it lies over her panel, the
 * seam and the canvas alike and does not turn when the stage does. Strokes
 * that follow one another closely are one mark. A mark stands for a moment
 * after the pen lifts, fades, and is taken out: nothing of it is left in the
 * page.
 *
 * A mark is read. At each lift the stroke is placed on the canvas's surface
 * as the surface is drawn at that moment, and the mark as far as it is drawn
 * is read: a place of the canvas, her panel, or nothing. Whoever listens is
 * told at each lift, and once more when no stroke has followed. The place is
 * read at the lift and never later: the ink is in the window's measure, and
 * the stage may fold under it.
 *
 * The pen changes nothing on any instrument and puts no signal on the bus: a
 * mark is not the person's hand on the work. Whoever tells the attention
 * model of hands asks the pen what is its own (`owns`, `key`) and leaves
 * that out.
 */
import { ringRound } from "../desk/read.js";

/**
 * The pen's times, in milliseconds, and its one distance, in pixels: a mark stands whole for `stands` after
 * the lift and takes `fades` to go (pen.css fades it over the same time); a stroke begun within `joins` of
 * the last lift is of the same mark; a place nearer than `near` to the last one kept is left out of a stroke;
 * `ring` is how long a script's ring takes to draw.
 */
export const PEN = Object.freeze({ stands: 1_700, fades: 650, joins: 700, near: 1.5, ring: 900 });

/**
 * A ring a script draws passes `pad` pixels outside the place it is drawn round, and has a point for about
 * every `step` pixels of its way: never fewer than `least`, which a small ring has, nor more than `most`.
 */
const RING = Object.freeze({ pad: 10, step: 12, least: 28, most: 96 });

const SVG = "http://www.w3.org/2000/svg";

/** A length as it is written into a path: to a tenth of a pixel. */
const tenth = (value) => Math.round(value * 10) / 10;

/** What a mark on no place is read as. @returns {Reading} */
const nothing = () => ({ on: "nothing", said: "", short: "nothing" });

/** The middle of the box round some points. @param {{x: number, y: number}[]} points */
function middleOf(points) {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const point of points) {
    left = Math.min(left, point.x);
    top = Math.min(top, point.y);
    right = Math.max(right, point.x);
    bottom = Math.max(bottom, point.y);
  }
  return { x: (left + right) / 2, y: (top + bottom) / 2 };
}

/**
 * @typedef {import("../desk/contract.js").Reading} Reading
 *
 * @typedef {object} PenParts
 * @property {HTMLElement} room      #room: carries data-pen while the pen is up
 * @property {HTMLElement} layer     #pen-ink
 * @property {HTMLElement} button    #pen-toggle
 * @property {HTMLElement} persona   #persona: a mark whose middle lies on it, as it is drawn, and not on the surface is on her panel
 * @property {() => import("../desk/contract.js").Plane | null} plane   the desk's
 * @property {(strokes: {x: number, y: number}[][]) => import("../desk/contract.js").Reading} read   the desk's
 * @property {(ref: string) => {x: number, y: number, w: number, h: number} | null} locate   the desk's
 * @property {(el: Element) => boolean} typing whether a letter typed at this element is the element's own
 * @property {() => boolean} [still] true when motion should be skipped; asked at each use
 * @property {string} [name] her name, for the words that show a mark on her panel ("Mira" when not given)
 * @property {{now: () => number, set: (fn: () => void, ms: number) => unknown, clear: (id: unknown) => void, frame: (fn: () => void) => unknown}} [clock]
 *
 * @typedef {object} Pen
 * @property {() => boolean} up
 * @property {(on: boolean) => void} take takes the pen up or puts it away
 * @property {(event: KeyboardEvent) => boolean} key whether a key was the pen's (V, and Escape while it is up): it is then acted on and stopped
 * @property {(el: Element) => boolean} owns whether an element is of the pen's layer: a press there is no hand on the work
 * @property {(type: "mark", fn: (reading: Reading, how: {settled: boolean}) => void) => () => void} on
 *   told what a mark was read as: at each lift of the pen (`settled: false`), and once more when no stroke has
 *   followed for `PEN.joins` (`settled: true`), with the reading the mark is left with
 * @property {(ref: string) => Promise<Reading | null>} mark for a script: a ring round a place, drawn at a hand's
 *   pace, and what was read of it. It ends on the clock's timer at its time and is drawn on frames while
 *   frames come: with no frame the ring is whole at the end. Null when the place is not on screen. It tells
 *   nobody who listens: the script that asked has the answer
 * @property {() => void} destroy
 */

/**
 * A mark: the strokes drawn as one, in one group of the layer's drawing.
 * @typedef {object} Mark
 * @property {SVGGElement} g
 * @property {{x: number, y: number}[][]} strokes each stroke's places, as points of the window, in the order drawn
 * @property {({x: number, y: number}[] | null)[]} places each lifted stroke as places of the canvas's surface, in
 *   the surface's own pixels, as the surface was drawn at that lift; null for a stroke that could not be placed
 * @property {Reading} reading what the mark was read as at its last lift
 * @property {unknown} going the timer that fades the mark and then takes it out, from its last lift; null while a stroke of it is drawn
 * @property {unknown} settling the timer that tells the mark as settled, from its last lift; null once it has, and while a stroke of it is drawn
 */

/**
 * @param {PenParts} parts
 * @returns {Pen}
 */
export function createPen(parts) {
  const { room, layer, button, persona } = parts;
  const name = parts.name ?? "Mira";
  const doc = layer.ownerDocument;
  // The page's own clock, read as each time is asked for: whoever owns the page's time (a test, a film's
  // recorder) owns the pen's.
  const clock = parts.clock ?? {
    now: () => performance.now(),
    set: (fn, ms) => setTimeout(fn, ms),
    clear: (id) => clearTimeout(id),
    frame: (fn) => requestAnimationFrame(fn),
  };
  const still = parts.still ?? (() => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches);

  const listeners = { mark: new Set() };
  /** Whoever listens may fail: that is said in the console, and the mark stands and goes all the same. */
  const emit = (type, ...given) => {
    for (const fn of [...listeners[type]]) {
      try {
        fn(...given);
      } catch (error) {
        console.error(`[pen] a listener for "${type}" failed`, error);
      }
    }
  };

  let up = false;
  /** The layer's one drawing: made as the first mark begins, taken out as the last one goes. @type {SVGSVGElement | null} */
  let svg = null;
  /** The marks that stand, or are being drawn or fading. @type {Set<Mark>} */
  const marks = new Set();
  /**
   * The stroke under way: its pointer (null for one no pointer draws), its mark and its line, where the layer
   * stood in the window at the press, the places kept so far and the line's path as far as they go.
   * @type {{pointer: number | null, mark: Mark, path: SVGPathElement, left: number, top: number, points: {x: number, y: number}[], d: string} | null}
   */
  let stroke = null;
  /** The mark last lifted from, and when: a stroke that soon follows is of it. @type {{mark: Mark, at: number} | null} */
  let lifted = null;
  /** The key the pen took last, while its repeats may still come: held down, a key is one press. */
  let held = null;
  /** The rings a script is drawing: each one's way of giving up where it is. @type {Set<() => void>} */
  const rings = new Set();

  /** The layer is drawn while the pen is up, and for as long as ink is left on it. */
  const show = () => {
    layer.hidden = !up && marks.size === 0;
  };

  /**
   * A new mark, with nothing drawn yet: its group in the layer's one drawing, which is made with the first
   * of them. The layer is drawn from here on, for as long as a mark is left.
   *
   * @returns {Mark}
   */
  function open() {
    if (!svg) {
      svg = /** @type {SVGSVGElement} */ (doc.createElementNS(SVG, "svg"));
      svg.setAttribute("focusable", "false");
      layer.append(svg);
    }
    const mark = { g: /** @type {SVGGElement} */ (doc.createElementNS(SVG, "g")), strokes: [], places: [], reading: nothing(), going: null, settling: null };
    svg.append(mark.g);
    marks.add(mark);
    show();
    return mark;
  }

  /** A new line of a mark, with no way yet. @param {Mark} mark */
  function line(mark) {
    const path = /** @type {SVGPathElement} */ (doc.createElementNS(SVG, "path"));
    mark.g.append(path);
    return path;
  }

  /**
   * A stroke begins at a point of the window. One that begins soon after the last lift goes on with that
   * mark, whose ink stands on and which is not settled yet; any other is a mark of its own.
   *
   * @param {{x: number, y: number}} point
   * @param {number | null} pointer the pointer that draws it
   */
  function begin(point, pointer) {
    let mark = lifted && marks.has(lifted.mark) && clock.now() - lifted.at < PEN.joins ? lifted.mark : null;
    if (mark) {
      clock.clear(mark.going);
      clock.clear(mark.settling);
      mark.going = null;
      mark.settling = null;
    } else mark = open();
    // The layer's own pixels: where it stands is read once, at the press.
    const box = layer.getBoundingClientRect();
    stroke = { pointer, mark, path: line(mark), left: box.left, top: box.top, points: [], d: "" };
    mark.strokes.push(stroke.points);
    extend(point);
  }

  /** The stroke under way goes on to a point of the window, unless that is as good as where it is. */
  function extend(point) {
    const { points } = stroke;
    const last = points[points.length - 1];
    if (last && Math.hypot(point.x - last.x, point.y - last.y) < PEN.near) return;
    points.push({ x: point.x, y: point.y });
    const to = `${tenth(point.x - stroke.left)} ${tenth(point.y - stroke.top)}`;
    stroke.d += last ? ` L${to}` : `M${to}`;
    // A press that has not moved yet is a dot: a line of no length, which its round ends draw.
    stroke.path.setAttribute("d", last ? stroke.d : `${stroke.d} L${to}`);
  }

  /**
   * Whether a point of the window lies on her panel as it is drawn. The browser is asked what stands at the
   * point: it knows the panel's shape through whatever turns the stage. Where it cannot be asked, the box it
   * gives round her panel is: flat that is the panel, and turned in depth it stands off the panel's head and
   * foot by tens of pixels toward the seam.
   *
   * @param {{x: number, y: number}} point
   */
  function onHer(point) {
    if (typeof doc.elementsFromPoint === "function") return doc.elementsFromPoint(point.x, point.y).includes(persona);
    const box = persona.getBoundingClientRect();
    return point.x >= box.left && point.x <= box.right && point.y >= box.top && point.y <= box.bottom;
  }

  /**
   * Places the stroke a mark was just lifted from on the canvas's surface, as the surface is drawn at this
   * moment, and reads the mark as far as it is drawn:
   *
   * - with the middle of all its strokes' places on the surface, what the desk reads of them;
   * - else, with the middle of its points of the window on her panel, her panel;
   * - else, and where a stroke of it could not be placed, nothing.
   *
   * Whatever fails, a mark is never an error: it is then on no place.
   *
   * @param {Mark} mark
   * @returns {Reading}
   */
  function read(mark) {
    const points = mark.strokes[mark.places.length];
    try {
      const seen = parts.plane();
      mark.places.push(seen ? points.map((point) => seen.at(point)) : null);
      if (!seen || mark.places.includes(null)) return nothing();
      const on = middleOf(mark.places.flat());
      if (on.x >= 0 && on.x <= seen.w && on.y >= 0 && on.y <= seen.h) {
        const reading = parts.read(mark.places);
        return reading && typeof reading === "object" ? reading : nothing();
      }
      if (onHer(middleOf(mark.strokes.flat()))) return { on: "persona", said: "your own panel", short: `${name}'s panel` };
      return nothing();
    } catch (error) {
      console.error("[pen] a mark could not be read", error);
      if (mark.places.length < mark.strokes.length) mark.places.push(null);
      return nothing();
    }
  }

  /** No stroke has followed a mark's last lift: it is as it will be, and whoever listens is told so. */
  function settle(mark) {
    mark.settling = null;
    emit("mark", mark.reading, { settled: true });
  }

  /**
   * The pen lifts: the stroke under way is over, and its mark stands, then goes. The mark is read here, with
   * the ink still where the pointer drew it, and whoever listens is told: now, and once more if no stroke
   * follows.
   */
  function lift() {
    if (!stroke) return;
    const { mark, pointer } = stroke;
    stroke = null;
    try {
      if (pointer !== null && layer.hasPointerCapture(pointer)) layer.releasePointerCapture(pointer);
    } catch {
      // The pointer is gone already: there is nothing to let go of.
    }
    lifted = { mark, at: clock.now() };
    mark.going = clock.set(() => fade(mark), PEN.stands);
    mark.settling = clock.set(() => settle(mark), PEN.joins);
    mark.reading = read(mark);
    emit("mark", mark.reading, { settled: false });
  }

  /** A mark has stood its time: it fades, and is taken out when the fade is over. */
  function fade(mark) {
    // With less motion asked for nothing fades: the mark stands whole and goes in one step.
    if (!still()) mark.g.setAttribute("data-going", "");
    mark.going = clock.set(() => clear(mark), PEN.fades);
  }

  /** Takes a mark out, and with the last one everything the pen drew: the page is as it was before it. */
  function clear(mark) {
    clock.clear(mark.going);
    clock.clear(mark.settling);
    mark.going = null;
    mark.settling = null;
    mark.g.remove();
    marks.delete(mark);
    if (lifted?.mark === mark) lifted = null;
    if (marks.size > 0) return;
    svg?.remove();
    svg = null;
    show();
  }

  /**
   * For a script: a ring round a place of the instrument in front, drawn as a hand draws one, and what the
   * page reads of it. The ring is made on the surface, round the place as the desk says it is drawn, and
   * drawn in the window where the surface is seen at this moment. It is a mark of its own, made with the pen
   * up or away: it takes no pointer, joins no stroke of the person's, and whoever listens for marks is told
   * nothing of it.
   *
   * @param {string} ref
   * @returns {Promise<Reading | null>}
   */
  function ring(ref) {
    let box = null;
    let seen = null;
    try {
      box = parts.locate(ref);
      seen = parts.plane();
    } catch (error) {
      console.error("[pen] a place to mark could not be found", error);
    }
    if (!box || !seen) return Promise.resolve(null);
    // About as long as an oval through the place's sides goes round, for how many points its way wants.
    const round = 2 * Math.PI * Math.hypot(box.w / 2 + RING.pad, box.h / 2 + RING.pad) * Math.SQRT1_2;
    const places = ringRound(box, RING.pad, Math.min(RING.most, Math.max(RING.least, Math.round(round / RING.step))));
    const way = places.map((place) => seen.seen(place));
    /** How far along the way each of its points is. */
    const along = [0];
    for (let at = 1; at < way.length; at += 1) along.push(along[at - 1] + Math.hypot(way[at].x - way[at - 1].x, way[at].y - way[at - 1].y));
    const whole = along[along.length - 1];

    const mark = open();
    const path = line(mark);
    const { left, top } = layer.getBoundingClientRect();
    const spot = (point) => `${tenth(point.x - left)} ${tenth(point.y - top)}`;
    /** The line as far as a share of its way: through every point passed, to where the pen is between two. */
    const draw = (share) => {
      const far = whole * Math.min(1, Math.max(0, share));
      let d = `M${spot(way[0])}`;
      let at = 1;
      for (; at < way.length && along[at] <= far; at += 1) d += ` L${spot(way[at])}`;
      if (at < way.length) {
        const part = (far - along[at - 1]) / (along[at] - along[at - 1] || 1);
        d += ` L${spot({ x: way[at - 1].x + (way[at].x - way[at - 1].x) * part, y: way[at - 1].y + (way[at].y - way[at - 1].y) * part })}`;
      }
      path.setAttribute("d", d);
    };

    return new Promise((resolve) => {
      let over = false;
      let timer = null;
      /** The ring is over, drawn whole or given up: its frames draw no more, and whoever asked is answered. */
      const done = (reading) => {
        over = true;
        clock.clear(timer);
        rings.delete(drop);
        resolve(reading);
      };
      /** Given up where it is, when the pen itself is: what is drawn of it goes with the rest. */
      const drop = () => done(null);
      /** The ring is whole. It lifts as any stroke does: read where it lies, it stands, then goes. */
      const end = () => {
        if (over) return;
        draw(1);
        mark.strokes.push(way);
        mark.places.push(places);
        mark.going = clock.set(() => fade(mark), PEN.stands);
        let reading = null;
        try {
          reading = parts.read([places]);
        } catch (error) {
          console.error("[pen] a mark could not be read", error);
        }
        mark.reading = reading && typeof reading === "object" ? reading : nothing();
        done(mark.reading);
      };
      rings.add(drop);
      // Where motion is to be skipped the ring is whole at once, and the script has its answer with no wait.
      if (still()) return end();
      const began = clock.now();
      const frame = () => {
        if (over) return;
        draw((clock.now() - began) / PEN.ring);
        clock.frame(frame);
      };
      draw(0);
      clock.frame(frame);
      // It ends on a timer and not on a frame: a page whose frames stop coming still answers at its time.
      timer = clock.set(end, PEN.ring);
    });
  }

  /** Takes the pen up, or puts it away. */
  function take(on) {
    up = Boolean(on);
    // Put away in the middle of a stroke, the stroke ends where it is, as at a lift.
    if (!up) lift();
    if (up) room.dataset.pen = "up";
    else delete room.dataset.pen;
    button.setAttribute("aria-pressed", String(up));
    show();
  }

  /** The key is the pen's: nothing else hears it, and the browser does nothing of its own with it. */
  const stop = (event) => {
    event.preventDefault();
    event.stopPropagation();
    return true;
  };

  /** Acts on a key that is the pen's and stops it there; answers whether it was. */
  function key(event) {
    const which = event.key === "Escape" ? "Escape" : event.key === "v" || event.key === "V" ? "v" : null;
    // A key held down is one press: the repeats of a key the pen took are the pen's too, and do nothing more.
    if (event.repeat) return which !== null && which === held ? stop(event) : false;
    held = null;
    if (which === null) return false;
    // Escape is the pen's only while it is up.
    if (which === "Escape" && !up) return false;
    // V is the pen's unless it is held with a key that makes it something else (Command+V pastes), is part of
    // a composition, or is a letter where it was typed.
    if (which === "v" && (event.ctrlKey || event.metaKey || event.altKey || event.isComposing || parts.typing(event.target))) return false;
    held = which;
    take(which === "v" ? !up : false);
    return stop(event);
  }

  const onClick = () => take(!up);

  // A press on the layer leaves the keyboard where it is: the caret stays in the box the person was typing in.
  const onMouseDown = (event) => event.preventDefault();

  const onDown = (event) => {
    // The main button, a finger or a stylus; and one stroke at a time, so a second finger draws nothing.
    if (!up || stroke || event.button !== 0) return;
    try {
      layer.setPointerCapture(event.pointerId);
    } catch {
      // A pointer that cannot be kept is followed for as long as it stays over the layer.
    }
    begin({ x: event.clientX, y: event.clientY }, event.pointerId);
  };

  const onMove = (event) => {
    if (!stroke || event.pointerId !== stroke.pointer) return;
    // A mouse that moves with no button down has lifted, and its release was never heard here.
    if (event.pointerType === "mouse" && !event.buttons) return lift();
    // Every place the browser has for the pointer since its last move, where it keeps them.
    const places = event.getCoalescedEvents?.() ?? [];
    for (const each of places.length > 0 ? places : [event]) extend({ x: each.clientX, y: each.clientY });
  };

  const onUp = (event) => {
    if (stroke && event.pointerId === stroke.pointer) lift();
  };

  const heard = [
    [button, "click", onClick],
    [layer, "mousedown", onMouseDown],
    [layer, "pointerdown", onDown],
    [layer, "pointermove", onMove],
    [layer, "pointerup", onUp],
    [layer, "pointercancel", onUp],
    [layer, "lostpointercapture", onUp],
  ];
  for (const [el, type, fn] of heard) el.addEventListener(type, fn);

  take(false);

  return {
    up: () => up,
    take,
    key,
    owns: (el) => layer.contains(el),
    mark: ring,

    on(type, fn) {
      listeners[type].add(fn);
      return () => listeners[type].delete(fn);
    },

    destroy() {
      // Nobody is told of what ends here: a stroke under way, a mark not yet settled, a ring half drawn.
      for (const set of Object.values(listeners)) set.clear();
      take(false);
      for (const drop of [...rings]) drop();
      for (const mark of [...marks]) clear(mark);
      for (const [el, type, fn] of heard) el.removeEventListener(type, fn);
    },
  };
}
