/**
 * A diagram's zoom and pan: the person's own lens on a picture the board
 * draws (the map's picture, a walkthrough's chart, a drawing in its frame).
 *
 * The zoom is how many times the size the board draws it at the diagram is
 * drawn for the person: 1 is the board's own size. This module keeps that
 * one number for one diagram and turns the person's moves into it: a pinch,
 * the wheel with Cmd or Ctrl, a double press on the ground, the keys with
 * Cmd or Ctrl, and the control's three buttons (Smaller; the size as a
 * percent, which goes back to the board's own; Larger). The pan is the
 * pane's own scroll, which a wheel, a finger and the keyboard move as they
 * always did: this module writes it only for a mouse's drag, to keep the
 * point that was zoomed about where it was, and to bring into the pane what
 * its owner asks it to.
 *
 * It draws nothing but its control. Whoever owns the diagram is told the
 * zoom (`draw`) and draws the diagram at that size, at once; the point
 * under the pointer is then put back by the pane's scroll, measured from
 * where the diagram's own element stands before and after. So nothing here
 * knows a layout or a margin, and of the page's scale only `drawnBy`: a
 * rect and a pointer are in the window's px, a scroll offset and a client
 * size in the page's own.
 *
 * The zoom takes no board and is told to nobody: it is how the person
 * looks, as a scroll is.
 */
import { curveOf, milliseconds } from "../motion.js";
import { drawnBy } from "../pagescale.js";

/** @typedef {{x: number, y: number}} Point */
/** @typedef {{least: number, most: number}} Reach how far a zoom may go, both ways */

/** The most a diagram is drawn at, as a multiple of the size it is laid out at: the board's own scale and the zoom together. */
export const MOST = 4;
/** The least a diagram is drawn at, as a multiple of the board's own size, however large it is for its pane: under a half its words are not read. */
export const LEAST = 0.5;
/** The sizes the control and the keys step through, as multiples of the board's own size. */
export const RUNGS = [0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 2.5, 3, 4];

/** How near to the board's own size a zoom is taken for it: a pinch that ends a hair off 1 is at 1. */
const NEAR = 0.02;
/**
 * What a turn of the wheel counts: the zoom grows e-fold for every 100px of travel, one event counts for 24px
 * at most, and a wheel that counts in lines or in pages has 16px and 400px to each.
 */
const WHEEL = { rate: 0.01, most: 24, line: 16, page: 400 };
/** How long after a turn of the wheel the next one still belongs to the same run, about the same point. */
const RUN_MS = 300;
/** How far a press may move before it is a drag, in the window's px: a mouse's, a pen's, and a finger's tap. */
const SLOP = { mouse: 4, pen: 6, touch: 10 };
/**
 * How long, and how far apart, two taps of a finger are one double tap; for how long after one a double click
 * is the same press said again; and what a double press on the ground goes in to.
 */
const DOUBLE = { ms: 300, px: 24, once: 600, to: 2 };
/** The room kept around what is brought into the pane, and under a control that floats over the pane's corner, in the pane's own px. */
const KEEP = 8;
/** The keys that change the size, with Cmd or Ctrl held: a rung larger, a rung smaller, and 0 for the board's own size. */
const KEYS = new Map([["=", 1], ["+", 1], ["-", -1], ["−", -1], ["_", -1], ["0", 0]]);

const clamp = (value, least, most) => Math.min(most, Math.max(least, value));

/**
 * How far a diagram's zoom reaches. The least is the zoom at which the whole diagram is in its room: never
 * more than 1, since a diagram that is whole at the board's own size is not drawn smaller, and never less
 * than `LEAST`. The most keeps the diagram at `MOST` times the size it is laid out at, counting the scale
 * the board already draws it by, and is never less than 1.
 *
 * @param {object} given
 * @param {{width: number, height: number}} given.own the diagram's size at zoom 1, as the board draws it
 * @param {{width: number, height: number}} given.room the room its pane has for it
 * @param {number} [given.scale] how many times larger than it is laid out the board draws it at zoom 1
 * @returns {Reach}
 */
export function reach({ own, room, scale = 1 }) {
  const whole = Math.min(room.width / own.width, room.height / own.height);
  const least = Number.isFinite(whole) && whole > 0 ? Math.min(1, Math.max(LEAST, Math.floor(whole * 100) / 100)) : 1;
  return { least, most: Math.max(1, MOST / scale) };
}

/**
 * The next size up or down from `zoom`: the nearest rung that way, with the two ends of the reach as rungs of
 * their own.
 *
 * @param {number} zoom
 * @param {1|-1} way
 * @param {Reach} within
 * @returns {number}
 */
export function rung(zoom, way, { least, most }) {
  const stops = [...new Set([least, ...RUNGS.filter((one) => one > least && one < most), most])].sort((a, b) => a - b);
  if (way > 0) return stops.find((one) => one > zoom + NEAR / 2) ?? most;
  const under = stops.filter((one) => one < zoom - NEAR / 2);
  return under.length > 0 ? under[under.length - 1] : least;
}

/**
 * The zoom a turn of the wheel leads to.
 *
 * @param {number} zoom
 * @param {{deltaY: number, deltaMode: number}} wheel
 * @returns {number}
 */
export function wheeled(zoom, { deltaY, deltaMode }) {
  const travel = deltaMode === 1 ? deltaY * WHEEL.line : deltaMode === 2 ? deltaY * WHEEL.page : deltaY;
  return zoom * Math.exp(-clamp(travel, -WHEEL.most, WHEEL.most) * WHEEL.rate);
}

/**
 * What a double press on the ground goes to: to the board's own size from under it and from over it, and
 * from the board's own size in to `to`, as far as the reach lets it.
 *
 * @param {number} zoom
 * @param {Reach} within
 * @param {number} [to]
 * @returns {number}
 */
export function doubled(zoom, { most }, to = DOUBLE.to) {
  return Math.abs(zoom - 1) > NEAR ? 1 : Math.min(to, most);
}

/**
 * The zoom as the control writes it: "150%".
 *
 * @param {number} zoom
 * @returns {string}
 */
export const percent = (zoom) => `${Math.round(zoom * 100)}%`;

/** A drawn mark for a button: one stroked path on the 20px grid the page's other marks are drawn on. */
function glyph(d) {
  const space = "http://www.w3.org/2000/svg";
  const mark = document.createElementNS(space, "svg");
  mark.setAttribute("viewBox", "0 0 20 20");
  mark.setAttribute("aria-hidden", "true");
  const line = document.createElementNS(space, "path");
  line.setAttribute("d", d);
  mark.append(line);
  return mark;
}

/**
 * @typedef {object} Zoom one diagram's zoom, as the level that owns the diagram and whoever stands its control
 *   use it
 * @property {HTMLElement} control the control of three. Whoever stands it somewhere says so with `float`
 * @property {() => number} zoom how many times the board's own size the diagram is drawn
 * @property {(zoom: number, about?: Point, animate?: boolean) => boolean} to goes to a zoom about a point of
 *   the window (the pane's middle with none): in the page's own time, or at once with `animate` false. Answers
 *   whether the zoom changes
 * @property {(way: 1|-1) => boolean} step goes one rung larger or smaller, and says the size
 * @property {() => void} fit goes back to the board's own size, and then to where the board would put the pane
 * @property {() => void} reset the diagram is another one, to be drawn at the board's own size: nothing is
 *   drawn here, the owner draws it
 * @property {() => void} refresh the diagram or its pane changed size: the zoom is kept inside its reach, and
 *   the control says what can be pressed
 * @property {(node: Element, room?: {keep?: number}) => void} show brings `node` whole into the pane by the
 *   least scroll, both ways, with `keep` px of the pane's own around it, clear of a control that floats there
 * @property {() => Reach} within how far the zoom reaches now
 * @property {(on: boolean) => void} float says whether the control floats over the pane's lower left corner,
 *   as a plate, or stands in a row of tools
 * @property {() => number} plate how much of the pane's foot the control covers, in the pane's own px: its
 *   plate and the room under it while it floats there in sight, and nothing otherwise
 * @property {() => (() => void)} hold notes which point of the diagram stands at the pane's middle, and
 *   answers the way to put it back there once the diagram has been drawn again
 * @property {(event: WheelEvent) => void} wheel takes a turn of the wheel that was heard on something that
 *   lies over the pane and is no part of it (another's plate), as the pane takes its own: with Ctrl or Cmd
 *   it zooms about the pointer and is kept from the browser, and a plain one is left alone
 */

/**
 * @param {object} options
 * @param {HTMLElement} options.pane the scroller the diagram stands in: its scroll is the pan
 * @param {() => Element|null} options.sheet the element that is the diagram as drawn: where it stands says
 *   where every point of the diagram is. `null` while there is no diagram
 * @param {() => {width: number, height: number}|null} options.own the diagram's size at zoom 1, in the pane's
 *   own px; `null` while there is no diagram, and every gesture is then left alone
 * @param {() => {width: number, height: number}} options.room the room the pane has for the diagram, in its
 *   own px
 * @param {() => number} [options.scale] how many times larger than it is laid out the board draws the diagram
 *   at zoom 1
 * @param {(zoom: number) => void} options.draw draws the diagram at `zoom`, at once
 * @param {() => void} [options.home] puts the pane where the board would, once the zoom is back at 1
 * @param {"map"|"chart"|"drawing"} options.what what the diagram is called, in the control's names and in
 *   what is said of its size
 * @param {(target: Element) => boolean} [options.ground] whether a press there is on the diagram's ground: a
 *   double press zooms only there
 * @param {() => number} [options.double] the zoom a double press goes in to from the board's own size
 * @param {((at: Point) => void)|null} [options.onTap] a press that was no drag, for a diagram that cannot
 *   hear presses itself (a frame): the diagram's point that was pressed, as parts of its width and height
 * @param {(text: string) => void} [options.onSay] a sentence for the board's status line: the size, after a
 *   step by the control, the keys or a double press
 * @returns {Zoom}
 */
export function createZoom({ pane, sheet, own, room, scale = () => 1, draw, home = () => {}, what, ground = (target) => !target.closest?.("button, a"), double = () => DOUBLE.to, onTap = null, onSay = () => {} }) {
  let zoom = 1;
  /** Whether the control floats over the pane's lower left corner, as a plate. */
  let floating = false;
  /** The frame a move to a size waits for, and the size it is on its way to; 0 and `null` with no move under way. */
  let tween = 0;
  let heading = null;
  const settle = () => {
    if (tween && typeof cancelAnimationFrame === "function") cancelAnimationFrame(tween);
    [tween, heading] = [0, null];
  };
  /** The size the diagram is at, or is on its way to: a press that comes while it moves goes on from there. */
  const aimed = () => heading ?? zoom;

  // ───────────── the control ─────────────

  const button = (className, name) => {
    const one = document.createElement("button");
    one.type = "button";
    one.className = className;
    if (name) one.setAttribute("aria-label", name);
    return one;
  };
  const smaller = button("btn text icon zoom-out", "Smaller");
  const size = button("btn text small zoom-fit count");
  const larger = button("btn text icon zoom-in", "Larger");
  smaller.append(glyph("M5 10h10"));
  larger.append(glyph("M5 10h10M10 5v10"));
  const control = document.createElement("div");
  control.className = "zoom";
  control.setAttribute("role", "group");
  control.setAttribute("aria-label", `Size of the ${what}`);
  control.dataset.floats = "false";
  control.append(smaller, size, larger);
  smaller.addEventListener("click", () => step(-1));
  larger.addEventListener("click", () => step(1));
  size.addEventListener("click", () => fit());
  // Whether the keyboard is on the control (`data-keyed`): a plate at the board's own size shows for it alone.
  // A finger's or a mouse's press leaves the focus on the button it pressed, and is no keyboard.
  control.dataset.keyed = "false";
  control.addEventListener("focusin", (event) => (control.dataset.keyed = String(Boolean(event.target.matches?.(":focus-visible")))));
  control.addEventListener("keydown", () => (control.dataset.keyed = "true"));
  control.addEventListener("focusout", (event) => {
    if (!control.contains(event.relatedTarget ?? null)) control.dataset.keyed = "false";
  });

  /** How tall the control's plate is with the room under it: a small control, its two hairlines, and the room. */
  const plateTall = () => (parseFloat(getComputedStyle(control).getPropertyValue("--h-sm")) || 44) + 2 + KEEP;
  const plate = () => (floating && zoom !== 1 && !control.hidden ? plateTall() : 0);

  /** The diagram's size at zoom 1, while there is one that has a size. */
  const drawn = () => {
    const at = own();
    return at && at.width > 0 && at.height > 0 ? at : null;
  };
  const within = () => {
    const at = drawn();
    if (!at) return { least: 1, most: 1 };
    // Where the control floats, the whole diagram stands over it: the plate's height is no room.
    const has = room();
    return reach({ own: at, room: { width: has.width, height: has.height - (floating ? plateTall() : 0) }, scale: scale() });
  };
  const pans = () => Boolean(drawn()) && (pane.scrollWidth > pane.clientWidth + 1 || pane.scrollHeight > pane.clientHeight + 1);
  const sizeLine = (at) => `The ${what} is at ${percent(at)}.`;

  /** Writes what the zoom has come to where others read it: on the pane, and on the control's three buttons. */
  function changed() {
    const { least, most } = within();
    const said = percent(zoom);
    pane.dataset.zoomed = String(Boolean(drawn()) && zoom !== 1);
    pane.dataset.pans = String(pans());
    control.dataset.home = String(zoom === 1);
    if (size.textContent !== said) size.textContent = said;
    size.setAttribute("aria-label", zoom === 1 ? `Size of the ${what}: ${said}, as the board draws it` : `Size of the ${what}: ${said}. Back to the board's own size`);
    // At an end a button stays where it is and stays focusable: it says it cannot be pressed, and ignores the press.
    smaller.setAttribute("aria-disabled", String(zoom <= least + NEAR / 2));
    larger.setAttribute("aria-disabled", String(zoom >= most - NEAR / 2));
    size.setAttribute("aria-disabled", String(zoom === 1));
  }

  // ───────────── the zoom, about a point ─────────────

  /** The middle of what the pane shows, in the window's px. */
  function middle() {
    const [box, by] = [pane.getBoundingClientRect(), drawnBy(pane)];
    return { x: box.left + (pane.clientLeft + pane.clientWidth / 2) * by, y: box.top + (pane.clientTop + pane.clientHeight / 2) * by };
  }

  /** Whether a point of the window is on the pane's own ground: clear of a scroll bar that takes room at its side or its foot. */
  function inside(point) {
    const [box, by] = [pane.getBoundingClientRect(), drawnBy(pane)];
    const [left, top] = [box.left + pane.clientLeft * by, box.top + pane.clientTop * by];
    return point.x >= left && point.x < left + pane.clientWidth * by && point.y >= top && point.y < top + pane.clientHeight * by;
  }

  /** Where a point of the window is on the diagram, as parts of the diagram's width and height; `null` with none drawn. */
  function placeOf(point) {
    const rect = sheet()?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return null;
    return { x: (point.x - rect.left) / rect.width, y: (point.y - rect.top) / rect.height };
  }

  /** Scrolls the pane so that the diagram's point `at` stands at `about`, a point of the window, as nearly as its scroll reaches. */
  function put(at, about) {
    const rect = sheet()?.getBoundingClientRect();
    if (!rect || !at) return;
    // The rect and the point are in the window's px, and the pane scrolls in the page's own.
    const by = drawnBy(pane);
    slide("scrollLeft", pane.scrollLeft + (rect.left + at.x * rect.width - about.x) / by);
    slide("scrollTop", pane.scrollTop + (rect.top + at.y * rect.height - about.y) / by);
  }

  /**
   * Scrolls the pane to `value` along one axis. A browser that cuts the part of a px off an offset (Safari)
   * is given the nearest whole px, so a run of steps does not creep one way.
   */
  function slide(axis, value) {
    pane[axis] = value;
    if (Math.abs(pane[axis] - value) >= 0.5) pane[axis] = Math.round(value);
  }

  /**
   * Draws the diagram at `next`, kept inside its reach, with its point `at` standing at `about`: the point
   * that is there now, unless a gesture names the one it began on, which then stays under the fingers
   * however the steps before it were rounded.
   *
   * @returns {boolean} whether the zoom changed
   */
  function set(next, about = middle(), at = placeOf(about)) {
    const { least, most } = within();
    let to = clamp(next, least, most);
    if (Math.abs(to - 1) < NEAR) to = 1;
    const moved = to !== zoom;
    if (moved) {
      zoom = to;
      draw(zoom);
    }
    put(at, about);
    if (moved) changed();
    return moved;
  }

  /**
   * Goes to `next` about a point of the window: in the page's own time and curve, in equal ratios, where
   * motion is welcome, and at once where it is not. `then` runs once the diagram is there.
   */
  function go(next, about = middle(), animate = true, then = () => {}) {
    settle();
    const { least, most } = within();
    const [from, goal] = [zoom, clamp(next, least, most)];
    const tokens = animate && goal !== from && !matchMedia("(prefers-reduced-motion: reduce)").matches ? getComputedStyle(pane) : null;
    const time = tokens ? milliseconds(tokens.getPropertyValue("--dur")) : 0;
    if (!(time > 0)) {
      set(goal, about);
      then();
      return goal !== from;
    }
    const ease = curveOf(tokens.getPropertyValue("--ease"));
    const at = placeOf(about);
    const began = performance.now();
    const frame = (now) => {
      const part = clamp((now - began) / time, 0, 1);
      // Equal steps of a ratio look like equal steps of size.
      set(part === 1 ? goal : from * (goal / from) ** ease(part), about, at);
      if (part < 1) return void (tween = requestAnimationFrame(frame));
      [tween, heading] = [0, null];
      then();
    };
    [tween, heading] = [requestAnimationFrame(frame), goal];
    return true;
  }

  function step(way) {
    const from = aimed();
    const goal = rung(from, way, within());
    if (goal === from || !drawn()) return false;
    onSay(sizeLine(goal));
    return go(goal);
  }

  function fit() {
    if (aimed() === 1 || !drawn()) return;
    onSay(sizeLine(1));
    go(1, middle(), true, home);
  }

  /** A double press on the ground, at a point of the window. */
  function twice(about) {
    const from = aimed();
    const goal = doubled(from, within(), double());
    if (goal !== from) onSay(sizeLine(goal));
    go(goal, about);
  }

  function refresh() {
    const { least, most } = within();
    // A pane that shows no diagram now keeps the zoom of the one it will show again.
    if (drawn() && (zoom < least || zoom > most)) set(zoom);
    changed();
  }

  // ───────────── the wheel, and a pinch on a trackpad ─────────────

  // The wheel with Ctrl or Cmd zooms about the pointer, and a trackpad's pinch is that same event (Chromium,
  // Firefox): the browser's own zoom is left out of it over a diagram. A plain wheel scrolls the pane.
  /**
   * One run of the wheel: the point it zooms about and the diagram's point that was there, which one run
   * keeps; when it last turned; the size its steps add up to; and the size the diagram was drawn at for it.
   * A pinch comes as many small steps: each is taken from the run's own size, not from the size shown, which
   * rests on the board's own while the run is within a hair of it and would lose every step that small.
   */
  let turning = null;
  function turn(event) {
    if (!(event.ctrlKey || event.metaKey) || !drawn()) return;
    event.preventDefault();
    settle();
    const about = { x: event.clientX, y: event.clientY };
    const now = performance.now();
    // A run ends with its time, with a pointer that moved, and with a size that something else changed.
    if (!turning || now - turning.time > RUN_MS || Math.hypot(about.x - turning.about.x, about.y - turning.about.y) > 1 || zoom !== turning.shown) turning = { about, at: placeOf(about), size: zoom };
    turning.time = now;
    const { least, most } = within();
    turning.size = clamp(wheeled(turning.size, event), least, most);
    set(turning.size, about, turning.at);
    turning.shown = zoom;
  }
  pane.addEventListener("wheel", turn, { passive: false });
  // A control that floats over the pane's corner lies where the diagram is: a wheel over its plate is the
  // diagram's too, and not the browser's to zoom the page with. In a row of tools it is no part of the pane.
  control.addEventListener("wheel", (event) => floating && turn(event), { passive: false });

  // Safari says a trackpad's pinch with events of its own, whose `scale` counts from the pinch's start. A
  // phone says a finger's pinch that way too, beside its touches: only one with no finger down is taken here.
  /** How many fingers are on the pane, as its touch events last said. */
  let fingers = 0;
  /** The trackpad's pinch under way: the zoom it began at, and the diagram's point it began on. */
  let squeeze = null;
  const pointOf = (event) => (Number.isFinite(event.clientX) && (event.clientX || event.clientY) ? { x: event.clientX, y: event.clientY } : middle());
  pane.addEventListener("gesturestart", (event) => {
    if (!drawn() || fingers > 0) return;
    event.preventDefault();
    settle();
    squeeze = { zoom, at: placeOf(pointOf(event)) };
  });
  pane.addEventListener("gesturechange", (event) => {
    if (!squeeze || fingers > 0) return;
    event.preventDefault();
    set(squeeze.zoom * event.scale, pointOf(event), squeeze.at);
  });
  pane.addEventListener("gestureend", (event) => {
    if (!squeeze) return;
    event.preventDefault();
    squeeze = null;
  });

  // ───────────── a drag, by a mouse or a pen ─────────────

  // A press that moves far enough, on the ground or on a part, moves the diagram where its pane can scroll:
  // the point pressed stays under the pointer, and the press that ends it presses nothing. A finger's pan is
  // the browser's own.
  /** The press under way: its pointer, where it went down, how far it may wobble, and once it is a drag the diagram's point that was pressed. */
  let press = null;
  /** Whether the click that follows is the end of a drag, and no press on what lies under it. */
  let swallow = false;
  pane.addEventListener("pointerdown", (event) => {
    swallow = false;
    if (event.pointerType === "touch" || event.button !== 0 || !drawn() || !inside({ x: event.clientX, y: event.clientY })) return;
    settle();
    press = { id: event.pointerId, x: event.clientX, y: event.clientY, slop: SLOP[event.pointerType] ?? SLOP.mouse, at: null };
  });
  pane.addEventListener("pointermove", (event) => {
    if (!press || event.pointerId !== press.id) return;
    // A press let go where the pane did not hear it is over.
    if (!(event.buttons & 1)) return void lift(event);
    if (!press.at) {
      // With nowhere to go there is no drag, and a press that wobbles is still a press.
      if (!pans() || Math.hypot(event.clientX - press.x, event.clientY - press.y) < press.slop) return;
      press.at = placeOf(press);
      swallow = true;
      pane.dataset.dragging = "true";
      // The pointer is the pane's from here: the drag goes on outside it, and no part under it is pressed.
      try {
        pane.setPointerCapture(event.pointerId);
      } catch {
        // A pointer that is gone already has nothing to capture.
      }
    }
    put(press.at, { x: event.clientX, y: event.clientY });
  });
  function lift(event) {
    if (!press || event.pointerId !== press.id) return;
    // The click a drag ends with comes at once, if it comes: a later one is a press of its own.
    if (press.at) setTimeout(() => (swallow = false), 0);
    press = null;
    delete pane.dataset.dragging;
  }
  pane.addEventListener("pointerup", lift);
  pane.addEventListener("pointercancel", lift);
  // Heard before the diagram's own buttons hear it: the click that ends a drag goes no further, and any
  // other is told to a diagram that cannot hear presses itself.
  pane.addEventListener(
    "click",
    (event) => {
      if (swallow) {
        swallow = false;
        event.stopImmediatePropagation();
        event.preventDefault();
      } else if (onTap && drawn()) {
        const at = placeOf({ x: event.clientX, y: event.clientY });
        if (at) onTap(at);
      }
    },
    true,
  );
  /** When a finger's double tap was last answered: a browser that also says it as a double click is not answered twice. */
  let answered = -Infinity;
  pane.addEventListener("dblclick", (event) => {
    if (!drawn() || !ground(event.target) || performance.now() - answered < DOUBLE.once) return;
    event.preventDefault();
    twice({ x: event.clientX, y: event.clientY });
  });

  // ───────────── a finger: a pinch, and a double tap ─────────────

  // One finger pans, by the browser, with its own momentum (the pane's `touch-action`, zoom.css). Two fingers
  // that land before it has begun to pan are a pinch, and this module's: the point under their first middle
  // stays under their middle, which is the pinch and the two-finger pan in one. A touchstart the browser will
  // not let go of leaves the gesture to the browser.
  /** The pinch under way: the zoom it began at, how far apart the fingers then were, and the diagram's point under their middle. */
  let pinch = null;
  /** After a pinch, the diagram's point under the one finger that stays down: it pans, by this module, until it lifts. */
  let lone = null;
  /** The one finger that is down: where it landed, on what, and whether it has moved; and the last tap on the ground. */
  let tap = null;
  let last = null;
  const span = ([a, b]) => ({ far: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1, mid: { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 } });
  pane.addEventListener(
    "touchstart",
    (event) => {
      fingers = event.touches.length;
      tap = fingers === 1 ? { x: event.touches[0].clientX, y: event.touches[0].clientY, target: event.target, moved: false } : null;
      if (fingers !== 2 || !drawn() || !event.cancelable) return;
      event.preventDefault();
      settle();
      const now = span(event.touches);
      pinch = { zoom, far: now.far, at: placeOf(now.mid) };
      lone = null;
    },
    { passive: false },
  );
  pane.addEventListener(
    "touchmove",
    (event) => {
      const [first] = event.touches;
      if (tap && event.touches.length === 1 && Math.hypot(first.clientX - tap.x, first.clientY - tap.y) > SLOP.touch) tap.moved = true;
      if (!pinch) return;
      if (event.cancelable) event.preventDefault();
      if (event.touches.length >= 2) {
        const now = span(event.touches);
        set((pinch.zoom * now.far) / pinch.far, now.mid, pinch.at);
      } else if (first) put(lone, { x: first.clientX, y: first.clientY });
    },
    { passive: false },
  );
  const lifted = (event) => {
    fingers = event.touches.length;
    if (pinch) {
      // Fingers that stay go on from where they are: two pinch on, and one pans. No click follows a pinch.
      if (fingers >= 2) {
        const now = span(event.touches);
        pinch = { zoom, far: now.far, at: placeOf(now.mid) };
      } else if (fingers === 1) lone = placeOf({ x: event.touches[0].clientX, y: event.touches[0].clientY });
      else pinch = null;
      if (event.cancelable) event.preventDefault();
      tap = null;
      return;
    }
    // The browser's own double tap is ruled out over a diagram, so two taps on the ground are counted here.
    const was = tap;
    tap = null;
    if (event.type !== "touchend" || fingers > 0 || !was || was.moved || !drawn() || !ground(was.target)) return void (last = null);
    const now = performance.now();
    if (last && now - last.time < DOUBLE.ms && Math.hypot(was.x - last.x, was.y - last.y) < DOUBLE.px) {
      [last, answered] = [null, now];
      // The second tap is the zoom's: no click follows it, to press what the zoom has moved under the finger.
      if (event.cancelable) event.preventDefault();
      twice(was);
    } else last = { x: was.x, y: was.y, time: now };
  };
  pane.addEventListener("touchend", lifted, { passive: false });
  pane.addEventListener("touchcancel", lifted, { passive: false });

  // ───────────── the keys ─────────────

  // With Cmd or Ctrl, as the wheel: = and + go one rung in, − one rung out, 0 back to the board's own size.
  // They are the diagram's while the keyboard is inside its pane, and the browser's everywhere else; the bare
  // keys are not this module's.
  pane.addEventListener("keydown", (event) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey || !drawn()) return;
    const way = KEYS.get(event.key);
    if (way === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    if (way === 0) fit();
    else step(way);
  });

  // The pane's size says how far the zoom reaches: a pane that changes keeps the zoom inside its new reach,
  // and the control says what can still be pressed.
  if (typeof ResizeObserver === "function") new ResizeObserver(() => refresh()).observe(pane);

  changed();
  return {
    control,
    zoom: () => zoom,
    to: (next, about, animate = true) => go(next, about, animate),
    step,
    fit,
    reset() {
      settle();
      [turning, squeeze, pinch, lone, press] = [null, null, null, null, null];
      // A drag that was under way is over with the diagram it moved, and the next click is a press.
      swallow = false;
      delete pane.dataset.dragging;
      if (zoom === 1) return;
      zoom = 1;
      changed();
    },
    refresh,
    show(node, { keep = KEEP } = {}) {
      // The rects are in the window's px, and the pane scrolls in the page's own.
      const by = drawnBy(pane);
      const [around, at] = [pane.getBoundingClientRect(), node.getBoundingClientRect()];
      const [left, top] = [around.left + (pane.clientLeft + keep) * by, around.top + (pane.clientTop + keep) * by];
      const [right, bottom] = [around.left + (pane.clientLeft + pane.clientWidth - keep) * by, around.top + (pane.clientTop + pane.clientHeight - keep - plate()) * by];
      // What is cut at its start, or larger than the room, is shown from its start; what is cut at its end, to its end.
      const along = (start, end, from, to) => (start < from || end - start > to - from ? start - from : end > to ? end - to : 0);
      const [across, down] = [along(at.left, at.right, left, right), along(at.top, at.bottom, top, bottom)];
      if (across) slide("scrollLeft", pane.scrollLeft + across / by);
      if (down) slide("scrollTop", pane.scrollTop + down / by);
    },
    within,
    float(on) {
      if (floating === on) return;
      floating = on;
      control.dataset.floats = String(on);
      refresh();
    },
    plate,
    hold() {
      const at = placeOf(middle());
      return () => put(at, middle());
    },
    wheel: turn,
  };
}
