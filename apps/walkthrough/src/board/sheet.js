/**
 * A sheet that lies over the board: how it opens and shuts, and where the
 * keyboard goes meanwhile.
 *
 * The sheet is a dialog on glass, in the board and over nothing else.
 * While it is open it holds the keyboard's focus: Tab goes round inside it,
 * Escape shuts it and is the sheet's alone, and so does a press anywhere
 * but on it. When it shuts, the focus goes back to what opened it, unless
 * the press put it somewhere else.
 *
 * Whoever makes a sheet makes its glass and its plate and what stands on
 * them; this module keeps whether it is open, and draws nothing.
 */

/** A time as a stylesheet writes it, "180ms" or ".18s", in milliseconds. */
const milliseconds = (time) => (parseFloat(time) || 0) * (time.trim().endsWith("ms") ? 1 : 1000);

/**
 * @param {object} options
 * @param {HTMLElement} options.host the board: it takes the keyboard's focus when what opened the sheet is gone
 * @param {HTMLElement} options.layer the glass, which is shown and hidden
 * @param {HTMLElement} options.sheet the plate on it: the dialog
 * @param {() => void} [options.onClose] the sheet is being shut, by whichever way
 * @returns {{shown: () => boolean, show: (from: HTMLElement, first?: HTMLElement) => void, close: () => void}}
 *   `show` opens the sheet for a press on `from`, which is told that it is open (`aria-expanded`) and gets the
 *   focus back when it shuts; `first` is what the keyboard starts on, the sheet itself when left out. `close`
 *   shuts it; `shown` is whether it is open
 */
export function createSheet({ host, layer, sheet, onClose = () => {} }) {
  /** What opened the sheet, while it is open. */
  let from = null;
  /** The sheet's coming into place, while it lasts. */
  let arriving = null;

  /** What the keyboard can stop on inside the sheet, in order. */
  const stops = () => [...sheet.querySelectorAll("button, input, a")].filter((node) => node.getClientRects().length > 0);

  /**
   * The keys while the sheet is open, wherever the keyboard is. Escape closes it, and is the sheet's alone:
   * the board under it lets nothing go and goes nowhere. Tab goes round inside the sheet, moved by hand: a
   * browser that stops Tab on fields alone would otherwise step out to a field of the page under the glass.
   */
  const keys = (event) => {
    if (event.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      return close();
    }
    if (event.key !== "Tab") return;
    event.preventDefault();
    const inside = stops();
    const at = inside.indexOf(document.activeElement);
    const next = event.shiftKey ? (at <= 0 ? inside.length - 1 : at - 1) : (at + 1) % inside.length;
    // The stop is brought into sight here and now, clear of the head by the sheet's scroll padding: a browser
    // may leave the scroll a focus asks for until after the key has been handled.
    inside[next]?.focus({ preventScroll: true });
    inside[next]?.scrollIntoView({ block: "nearest" });
  };

  /** The sheet comes into place in the page's own time and curve; where motion is not welcome it is a cut. */
  function arrive() {
    if (!layer.animate || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const tokens = getComputedStyle(layer);
    const timing = { duration: milliseconds(tokens.getPropertyValue("--dur")), easing: tokens.getPropertyValue("--ease").trim() || "ease-out" };
    const runs = [layer.animate([{ opacity: 0 }, { opacity: 1 }], timing), sheet.animate([{ transform: "translateY(-8px)" }, { transform: "none" }], timing)];
    arriving = { end: () => runs.forEach((run) => run.cancel()) };
  }

  /** Whether the press under way began on the sheet: one that is let go outside it, as a selection dragged out of a field is, is no press outside. */
  let within = false;
  const pressed = (event) => {
    within = sheet.contains(event.target);
  };
  /** A press anywhere but on the sheet closes it. */
  const outside = (event) => {
    if (!within && !sheet.contains(event.target)) close();
  };

  function close() {
    if (!from) return;
    const opener = from;
    const held = document.activeElement;
    from = null;
    arriving?.end();
    arriving = null;
    onClose();
    document.removeEventListener("keydown", keys, true);
    document.removeEventListener("pointerdown", pressed, true);
    document.removeEventListener("click", outside, true);
    layer.hidden = true;
    opener.setAttribute("aria-expanded", "false");
    // The focus goes back to what opened the sheet, or to the board when that is no longer drawn. A press
    // outside that put the focus on something else leaves it there.
    const fell = !held || held === document.body || held === host || layer.contains(held);
    if (fell) (opener.getClientRects().length > 0 ? opener : host).focus({ preventScroll: true });
  }

  return {
    shown: () => from !== null,
    show(opener, first = sheet) {
      if (from) return;
      from = opener;
      layer.hidden = false;
      sheet.scrollTop = 0;
      opener.setAttribute("aria-expanded", "true");
      within = false;
      document.addEventListener("keydown", keys, true);
      document.addEventListener("pointerdown", pressed, true);
      document.addEventListener("click", outside, true);
      first.focus({ preventScroll: true });
      arrive();
    },
    close,
  };
}
