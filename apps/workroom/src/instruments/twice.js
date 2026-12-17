/**
 * A double press, by a pointer or by a finger.
 *
 * A browser tells a pointer's double press itself (`dblclick`). It does not always tell a finger's, so two
 * taps of a finger close in time and place are taken for a double press here, as the second finger lifts:
 * inside the press itself, so that a field it opens may bring the keyboard up. What the browser then sends
 * for the same two taps (its own `dblclick`, and the mouse events it makes up for a tap) is not taken a
 * second time, and takes neither the focus nor the caret from what the double press opened.
 */

/** The times in ms and the distances in px that make two taps a double press. */
export const TWICE = Object.freeze({
  /** The most a tap may last, and the most the finger may move in it. */
  held: 500,
  moved: 10,
  /** The most that may lie between two taps: less than a row of the sheet, so taps at the same height in two rows are two taps. */
  within: 400,
  apart: 24,
  /** For how long after a double tap the browser's own word of it is passed over. */
  echo: 700,
  /**
   * For how long after it the mouse events the browser makes up for the second tap are: one press's worth,
   * and none once the next press has begun.
   */
  made: 350,
});

/**
 * Hears double presses on an element. Listen for it after the element's own pointer listeners: they have
 * then dealt with the second tap before `fn` is called.
 * @param {HTMLElement} el
 * @param {(event: PointerEvent | MouseEvent) => void} fn given the second tap's `pointerup`, or the browser's `dblclick`
 * @param {{now?: () => number}} [how] the clock, for tests
 * @returns {() => void} stops hearing
 */
export function onTwice(el, fn, how = {}) {
  const now = how.now ?? (() => performance.now());
  /** The fingers down, the one whose tap is under way, the tap before it, and when a double tap was last told. */
  let fingers = 0;
  /** @type {{id: number, x: number, y: number, at: number} | null} */
  let down = null;
  /** @type {{x: number, y: number, at: number} | null} */
  let last = null;
  let told = -Infinity;
  /** Whether the mouse events the browser makes up for the second tap are still to come. */
  let owed = false;
  const far = (a, b) => Math.hypot(a.clientX - b.x, a.clientY - b.y);
  const echoes = () => now() - told <= TWICE.echo;

  function onDown(event) {
    if (event.pointerType === "mouse") {
      // A mouse has pressed since the taps: the browser's next word of a double press is the mouse's own.
      told = -Infinity;
      return;
    }
    // The first finger of a touch: none before it can still be down, whatever was heard of their lifting.
    if (event.isPrimary !== false) fingers = 0;
    fingers += 1;
    // Two fingers down are a pinch: neither is a tap, and no tap before them counts.
    if (fingers > 1) {
      down = null;
      last = null;
      return;
    }
    down = { id: event.pointerId, x: event.clientX, y: event.clientY, at: now() };
  }

  function onUp(event) {
    if (event.pointerType === "mouse") return;
    fingers = Math.max(0, fingers - 1);
    const began = down;
    down = null;
    if (!began || began.id !== event.pointerId) return;
    const at = now();
    if (at - began.at > TWICE.held || far(event, began) > TWICE.moved) {
      last = null;
      return;
    }
    if (last && at - last.at <= TWICE.within && far(event, last) <= TWICE.apart) {
      last = null;
      told = at;
      owed = true;
      fn(event);
      return;
    }
    last = { x: event.clientX, y: event.clientY, at };
  }

  function onCancel(event) {
    if (event.pointerType === "mouse") return;
    fingers = Math.max(0, fingers - 1);
    down = null;
    last = null;
  }

  /** The browser's own word of a double press: taken, unless it is of two taps already taken here. */
  function onNative(event) {
    if (!echoes()) fn(event);
  }

  /**
   * A mouse event the browser makes up for the tap that was taken, wherever it lands (a field the double
   * press opened lies under the finger by then): it goes no further, and moves no focus and no caret. One
   * press's worth of them is passed over, the click last.
   */
  function onEcho(event) {
    if (!owed) return;
    if (now() - told > TWICE.made) {
      owed = false;
      return;
    }
    if (event.type === "click") owed = false;
    event.preventDefault();
    event.stopPropagation();
  }

  /**
   * A press that begins anywhere on the page after the double tap is the person's next: a browser makes up a
   * tap's mouse events before the next press begins, so none that follow it are the taken tap's.
   */
  function onPress() {
    owed = false;
  }

  el.addEventListener("pointerdown", onDown);
  el.addEventListener("pointerup", onUp);
  el.addEventListener("pointercancel", onCancel);
  el.addEventListener("dblclick", onNative);
  const page = el.ownerDocument ?? el;
  for (const type of ["mousedown", "mouseup", "click"]) page.addEventListener(type, onEcho, true);
  page.addEventListener("pointerdown", onPress, true);
  return () => {
    el.removeEventListener("pointerdown", onDown);
    el.removeEventListener("pointerup", onUp);
    el.removeEventListener("pointercancel", onCancel);
    el.removeEventListener("dblclick", onNative);
    for (const type of ["mousedown", "mouseup", "click"]) page.removeEventListener(type, onEcho, true);
    page.removeEventListener("pointerdown", onPress, true);
  };
}
