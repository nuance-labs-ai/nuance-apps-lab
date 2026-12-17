/**
 * The board's tabs: the first for the project, then one for each thing the
 * model put on the board, in the order they came. A tab says its title over a
 * line that names its kind or its state: the project's says the altitude it
 * is seen from. The first tab stays at the strip's start;
 * the tabs after it scroll sideways when there are more than fit, and the one
 * in front is always brought inside the strip.
 *
 * The tabs follow the tablist pattern: the one in front is the strip's single
 * Tab stop, and the arrow keys, Home and End move to another and bring it to
 * the front. A tab's element is kept for as long as its key is on the board,
 * so a tab that holds the keyboard's focus keeps it when the strip is drawn
 * again.
 */

import { drawnBy } from "../pagescale.js";

/**
 * @typedef {{key: string, title: string, note: string}} Tab what a tab says: its title, and the line under
 *   it (`""` for a tab of one line)
 */

/** How much of the scrolling tabs' ends is faded while tabs lie beyond them, in pixels (board.css fades the same). */
const FADE = 24;
/**
 * How far short of the run's far end its offset may fall and still be at it. A scroll and a client size are
 * whole px of the page's own and an offset is not: under the page's scale the offset at the far end is up to
 * a px and a quarter short of their difference.
 */
const END = 2;

const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/**
 * @param {object} options
 * @param {HTMLElement} options.strip the tablist; this module fills it
 * @param {string} options.panel the id of the element the tabs' content shows in
 * @param {(key: string) => void} options.onPick the person asked for the tab `key`
 * @returns {{draw: (tabs: Tab[], selected: string) => void, rename: (from: string, to: string) => void,
 *   focus: (key: string) => boolean, idOf: (key: string) => string, holdsFocus: (key: string) => boolean}}
 *   `draw` shows `tabs` in their order with `selected` in front; `rename` gives the tab of key `from` the key
 *   `to`, so one that turns into something else keeps its element and its place; `focus` gives a tab the
 *   keyboard's focus and answers whether it took it (a strip that is not drawn cannot); `idOf` is a tab's
 *   element id, for what it labels; `holdsFocus` is whether the keyboard's focus is on the tab of `key`
 */
export function createTabs({ strip, panel, onPick }) {
  /** Each tab's button, by its key. */
  const buttons = new Map();
  /** The keys, in the order the tabs stand in. */
  let keys = [];
  let made = 0;

  // The tabs after the first scroll in a run of their own, so the first is never scrolled away.
  const run = make("div", "tabs-run");
  run.setAttribute("role", "presentation");

  /** A button at an end of the run, for a mouse: the keyboard has the arrow keys, and a finger drags the run. */
  function step(mark, by) {
    const button = make("button", "btn quiet icon tabs-step", mark);
    button.type = "button";
    button.tabIndex = -1;
    button.setAttribute("aria-hidden", "true");
    // A press scrolls the run and leaves the keyboard's focus where it is.
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", () => {
      if (button.getAttribute("aria-disabled") === "true") return;
      const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
      run.scrollBy({ left: by * run.clientWidth * 0.8, behavior: smooth ? "smooth" : "auto" });
    });
    return button;
  }
  const earlier = step("‹", -1);
  const later = step("›", 1);
  strip.replaceChildren(earlier, run, later);

  const keyOf = (button) => keys.find((key) => buttons.get(key) === button);

  function create(key) {
    const button = make("button", "tab");
    button.type = "button";
    button.id = `tab-${(made += 1)}`;
    button.setAttribute("role", "tab");
    button.setAttribute("aria-controls", panel);
    button.append(make("span", "tab-title"), make("span", "tab-note"));
    button.addEventListener("click", () => {
      const key = keyOf(button);
      if (key) onPick(key);
    });
    buttons.set(key, button);
    return button;
  }

  /** Say on the strip which of its ends hide tabs, and let the buttons at its ends move only where there is more. */
  function sync() {
    const most = run.scrollWidth - run.clientWidth;
    const before = run.scrollLeft > 1;
    const after = run.scrollLeft < most - END;
    run.dataset.more = before && after ? "both" : before ? "before" : after ? "after" : "none";
    earlier.hidden = later.hidden = most <= 1;
    earlier.setAttribute("aria-disabled", String(!before));
    later.setAttribute("aria-disabled", String(!after));
  }

  /**
   * Bring the tab in front inside the run by moving the run alone, so nothing else on the page scrolls: clear of
   * the run's faded ends where the run is wide enough for that, whole where it is not, and from its start
   * where even that does not fit.
   */
  function reveal() {
    const chosen = run.querySelector('[aria-selected="true"]');
    if (chosen) {
      // The rects are in the window's px, and the run scrolls in the page's own.
      const by = drawnBy(run);
      const box = run.getBoundingClientRect();
      const tab = chosen.getBoundingClientRect();
      const start = (tab.left - box.left) / by + run.scrollLeft;
      const end = start + tab.width / by;
      const wide = box.width / by;
      // With the tab in view the run is scrolled no less than `low` and no more than `high`.
      let [low, high] = [end + FADE - wide, start - FADE];
      if (low > high) [low, high] = [Math.min(end - wide, start), start];
      run.scrollLeft = Math.min(Math.max(run.scrollLeft, low), high);
    }
    sync();
  }

  run.addEventListener("scroll", sync, { passive: true });
  // The strip changes width with the window, and with the page's arrangement.
  new ResizeObserver(reveal).observe(run);

  // A wheel turned down over the strip moves the tabs sideways, for as long as they can still move that way.
  strip.addEventListener(
    "wheel",
    (event) => {
      if (event.deltaX !== 0 || event.deltaY === 0) return;
      const most = run.scrollWidth - run.clientWidth;
      if (event.deltaY < 0 ? run.scrollLeft <= 0 : run.scrollLeft >= most - END) return;
      event.preventDefault();
      // A wheel that counts in lines moves about three lines of text a notch.
      // A wheel counts in the window's px, as far as it is seen to move.
      run.scrollLeft += (event.deltaMode === 1 ? event.deltaY * 40 : event.deltaY) / drawnBy(run);
    },
    { passive: false },
  );

  // Left and Right, Home and End move to another tab and bring it to the front; the ends wrap.
  strip.addEventListener("keydown", (event) => {
    const at = keys.indexOf(keyOf(event.target));
    if (at === -1) return;
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: keys.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const key = keys[(to + keys.length) % keys.length];
    onPick(key);
    focus(key);
  });

  function focus(key) {
    const button = buttons.get(key);
    button?.focus({ preventScroll: true });
    reveal();
    return Boolean(button) && document.activeElement === button;
  }

  return {
    draw(tabs, selected) {
      keys = tabs.map((tab) => tab.key);
      for (const [key, button] of buttons) {
        if (keys.includes(key)) continue;
        button.remove();
        buttons.delete(key);
      }
      tabs.forEach((tab, at) => {
        const button = buttons.get(tab.key) ?? create(tab.key);
        const [title, note] = button.children;
        if (title.textContent !== tab.title) title.textContent = tab.title;
        if (note.textContent !== tab.note) note.textContent = tab.note;
        note.hidden = tab.note === "";
        button.setAttribute("aria-selected", String(tab.key === selected));
        button.tabIndex = tab.key === selected ? 0 : -1;
        // Only a tab that is out of its place is moved: moving an element takes the keyboard's focus from it.
        if (at === 0) {
          if (strip.firstElementChild !== button) strip.prepend(button);
        } else if (run.children[at - 1] !== button) run.insertBefore(button, run.children[at - 1] ?? null);
      });
      reveal();
      // A title cut short has its whole name as its tooltip; the board shows the name of what is in front too.
      for (const button of buttons.values()) {
        const title = button.firstElementChild;
        if (title.scrollWidth > title.clientWidth) button.title = title.textContent;
        else button.removeAttribute("title");
      }
    },
    rename(from, to) {
      const button = buttons.get(from);
      if (!button || buttons.has(to)) return;
      buttons.delete(from);
      buttons.set(to, button);
      keys = keys.map((key) => (key === from ? to : key));
    },
    focus,
    idOf: (key) => buttons.get(key)?.id ?? "",
    holdsFocus: (key) => buttons.has(key) && document.activeElement === buttons.get(key),
  };
}
