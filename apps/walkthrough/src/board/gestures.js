/**
 * The person's gestures inside a part of the page: a press, a wheel that
 * turns, a finger that moves, a pinch, a key. Each says that their hand is
 * on that part now, whatever it does there and whether or not it changes
 * anything: a file that is scrolled, a map that is drawn larger, a segment
 * pressed that was the checked one already.
 *
 * What is told is that a gesture was made, and nothing of it. A pointer that
 * moves or rests is none: the page may have put something else under a
 * pointer that was left where it was, and a pointer crosses a part on its
 * way to another. Neither is a scroll or a focus with no gesture to it:
 * the page scrolls its own levels and hands the focus on by itself. A key
 * held with Ctrl, Alt or Cmd is the browser's or the system's, and so is
 * one of those keys alone.
 */

/** What a hand does: a press of the pointer, of a finger or by a tool that presses for the person; the wheel; a finger on its way; a pinch where the browser says one; a key. */
const GESTURES = ["pointerdown", "click", "wheel", "touchmove", "gesturestart", "keydown"];
/** The keys that are pressed for another key's sake. */
const HELD = ["Shift", "Control", "Alt", "Meta", "AltGraph", "CapsLock", "Fn"];

/** Whether a key is the person's own in the page: not one held for a shortcut of the browser's or the system's. */
const own = (event) => !(event.ctrlKey || event.altKey || event.metaKey || HELD.includes(event.key));

/**
 * Tells of every gesture the person makes inside `node`, as it is made and before anything inside answers it.
 *
 * @param {HTMLElement} node
 * @param {() => void} onGesture a gesture was made inside `node`
 */
export function watchGestures(node, onGesture) {
  for (const kind of GESTURES) {
    node.addEventListener(
      kind,
      (event) => {
        if (kind !== "keydown" || own(event)) onGesture();
      },
      { capture: true, passive: true },
    );
  }
}
