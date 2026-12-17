/**
 * The made page on the board: the project's page in a frame, from its
 * listener (`brain/make/listener.js`), at the loopback's number, where the
 * page has no origin at all (no cookies, no storage of its own), framed or
 * in a tab.
 *
 * What the page says of itself comes as one message, the check the listener
 * adds to it: taken only from this frame, at the frame's own origin
 * (`"null"`), once for each time the frame loads, and kept as the page's
 * word. A load with no check after it is a page that went to another
 * address: the frame is emptied, and the board says so.
 *
 * The frame is inert until Try it: a cover over it takes the presses, so the
 * person can look without setting anything off, and lets the wheel and a
 * finger scroll the page. Open in a tab opens the address the frame has.
 * With Point on, a press on the cover asks the page what stands there.
 *
 * The board asks the page where things stand (`ask`), and draws its own marks
 * over the frame from the answers (`marks`): the page itself is never asked
 * to draw. Before shows an earlier step of the project in the same frame,
 * whose check is not the page's now and is not taken.
 */

/** How long a frame that loaded is given to say it is the made page. */
export const HELLO_MS = 3_000;
/**
 * Whether a message is the made page's check: from this frame, at the frame's own origin (`"null"` for a page
 * with no origin), and the check's own shape.
 *
 * @param {{origin: string, source: unknown, data: unknown}} event
 * @param {{window: unknown, origin: string}} frame the frame's window and the origin of the address it was given
 * @returns {import("./build.js").Check|null}
 */
export function checkOf(event, frame) {
  if (!frame.window || event.source !== frame.window || event.origin !== frame.origin) return null;
  const data = event.data;
  if (!data || typeof data !== "object" || data.source !== "walkthrough-made" || data.type !== "check" || typeof data.ok !== "boolean" || !Array.isArray(data.parts)) return null;
  const parts = data.parts.filter((part) => part && typeof part.id === "string" && part.id.length <= 40).slice(0, 64);
  const fault =
    data.fault && typeof data.fault === "object"
      ? { message: String(data.fault.message ?? "").slice(0, 200), file: typeof data.fault.file === "string" ? data.fault.file.slice(0, 240) : null, line: Number.isInteger(data.fault.line) ? data.fault.line : null }
      : null;
  return { ok: data.ok, drew: parts.filter((part) => part.drew === true).map((part) => part.id), of: parts.map((part) => part.id), fault, labels: Object.fromEntries(parts.map((part) => [part.id, String(part.label ?? "").slice(0, 80)])) };
}

/**
 * The address to open the page at: the listener's, where the page has no origin; its messages say so as "null".
 *
 * @param {{url: string, step?: string}} listener
 * @returns {{url: string, origin: string, step: string|null}} `step` is where an earlier step of the project is
 *   served: `<step><n>/` (Before)
 */
export const addressOf = (listener) => ({ url: listener.url, origin: "null", step: typeof listener.step === "string" ? listener.step : null });

import { drawnBy } from "../pagescale.js";

/**
 * Whether a message is the made page's answer to the board's ask `ask`: from this frame, at its own origin.
 *
 * @param {{origin: string, source: unknown, data: unknown}} event
 * @param {{window: unknown, origin: string}} frame
 * @returns {object|null}
 */
export function answerOf(event, frame) {
  if (!frame.window || event.source !== frame.window || event.origin !== frame.origin) return null;
  const data = event.data;
  if (!data || typeof data !== "object" || data.source !== "walkthrough-made" || typeof data.ask !== "string") return null;
  if (data.type === "point") return { type: "point", ask: data.ask, part: typeof data.part === "string" && data.part.length <= 40 ? data.part : null, label: String(data.label ?? "").slice(0, 80), text: String(data.text ?? "").slice(0, 80), box: boxOf(data.box) };
  if (data.type === "boxes") {
    const parts = {};
    for (const [id, boxes] of Object.entries(data.parts && typeof data.parts === "object" ? data.parts : {}).slice(0, 16)) parts[id] = (Array.isArray(boxes) ? boxes : []).map(boxOf).filter(Boolean).slice(0, 32);
    const words = (Array.isArray(data.words) ? data.words : []).slice(0, 8).map((boxes) => (Array.isArray(boxes) ? boxes : []).map(boxOf).filter(Boolean).slice(0, 32));
    const scroll = data.scroll && typeof data.scroll === "object" && [data.scroll.x, data.scroll.y].every((n) => Number.isFinite(Number(n))) ? { x: Number(data.scroll.x), y: Number(data.scroll.y) } : null;
    return { type: "boxes", ask: data.ask, parts, words, ...(scroll ? { scroll } : {}) };
  }
  return null;
}

/**
 * Whether a message is the made page's word that it moved on its own (its script scrolled it, content came, a part
 * moved): from this frame, at its own origin.
 *
 * @param {{origin: string, source: unknown, data: unknown}} event
 * @param {{window: unknown, origin: string}} frame
 * @returns {boolean}
 */
export function movedOf(event, frame) {
  if (!frame.window || event.source !== frame.window || event.origin !== frame.origin) return false;
  const data = event.data;
  return Boolean(data) && typeof data === "object" && data.source === "walkthrough-made" && data.type === "moved";
}

/** A box as the page said it, in its own px; `null` for anything that is not one. */
function boxOf(box) {
  if (!box || typeof box !== "object") return null;
  const [x, y, width, height] = [box.x, box.y, box.width, box.height].map(Number);
  return [x, y, width, height].every(Number.isFinite) && width >= 0 && height >= 0 ? { x, y, width, height } : null;
}

/** The most marks the board draws over the page, as the contract's answer holds at most. */
const MARKS_MAX = 32;
/**
 * How far inside the frame's top and bottom a mark the board scrolled to stands (its tag stands over it), and how long
 * the page is given to move.
 */
const REVEAL_PX = 32;
const REVEAL_FOOT_PX = 10;
/** How much of a thing must stand in the frame's sight, each way, for it to be marked: a sliver points at nothing seen. */
const SEEN_PX = 16;
const MOVED_MS = 80;
/** How many px a wheel's line, and its page, move the made page: the units a wheel may count in. */
const LINE_PX = 40;

const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/**
 * @param {object} options
 * @param {(check: import("./build.js").Check) => void} options.onCheck the made page said what drew
 * @param {() => void} options.onAway the made page went to another address: the frame was emptied
 * @param {string} options.title what the frame is called, for assistive technology
 * @param {(at: {x: number, y: number}) => void} [options.onPress] a press on the cover while Point is on, in the page's
 *   own px
 * @param {() => void} [options.onMoved] the page was scrolled, loaded again, or said it moved on its own: where things
 *   stand has moved
 */
export function createMade({ onCheck, onAway, title, onPress = () => {}, onMoved = () => {} }) {
  const node = make("div", "make-made");
  const frame = make("iframe", "make-made-frame");
  // The listener's own policy keeps the page to its files; on the loopback's number it takes the origin away too.
  frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms");
  frame.setAttribute("referrerpolicy", "no-referrer");
  frame.title = title;
  const cover = make("div", "make-made-cover");
  cover.setAttribute("aria-hidden", "true");
  // The board's own marks over the page: a ring, an outline, a line under words. They take no press.
  const layer = make("div", "make-marks");
  layer.setAttribute("aria-hidden", "true");
  node.append(frame, layer, cover);
  let pointing = false;
  cover.addEventListener("click", (event) => {
    if (!pointing) return;
    const box = cover.getBoundingClientRect();
    const scale = drawnBy(cover) || 1;
    onPress({ x: (event.clientX - box.left) / scale, y: (event.clientY - box.top) / scale });
  });
  // The cover keeps presses from the page until Try it, but not the wheel or a finger: those scroll the page, through
  // the app's own script in it (`brain/make/check.js`), in the page's own px.
  const scroll = (dx, dy) => {
    const scale = drawnBy(cover) || 1;
    frame.contentWindow?.postMessage({ source: "walkthrough-board", type: "scroll", dx: dx / scale, dy: dy / scale }, "*");
    onMoved();
  };
  cover.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      const unit = event.deltaMode === 1 ? LINE_PX : event.deltaMode === 2 ? frame.clientHeight || 400 : 1;
      scroll(event.deltaX * unit, event.deltaY * unit);
    },
    { passive: false },
  );
  let touched = null;
  cover.addEventListener("touchstart", (event) => (touched = event.touches[0] ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null), { passive: true });
  cover.addEventListener(
    "touchmove",
    (event) => {
      const touch = event.touches[0];
      if (!touched || !touch) return;
      event.preventDefault();
      scroll(touched.x - touch.clientX, touched.y - touch.clientY);
      touched = { x: touch.clientX, y: touch.clientY };
    },
    { passive: false },
  );
  node.dataset.trying = "false";
  // Where things stand moves with the frame's size: the marks are asked for again.
  if (typeof globalThis.ResizeObserver === "function") new globalThis.ResizeObserver(() => onMoved()).observe(frame);

  /** The address the frame was given, and its origin as the page's messages say it. */
  let at = null;
  let loads = 0;
  let heard = 0;
  let away = false;
  /** Whether the page spoke while out of sight, and is to be loaded again once seen. */
  let stale = false;
  /** Before: an earlier step is in the frame, and its word is not the page's now. */
  let before = false;
  /**
   * The address of the page now whose word was heard last: a page given a new address answers for the old one until
   * it has loaded and said so.
   */
  let spoke = null;
  /**
   * How far the page now is scrolled, as it last said, and whether the next page the frame loads is to be scrolled
   * there: Before and After are shown at the same place.
   */
  let kept = null;
  let restore = false;
  /** The board's asks that wait for the page's answer, by their id. */
  const asks = new Map();
  let asked = 0;

  globalThis.addEventListener?.("message", (event) => {
    if (!at) return;
    const answer = answerOf(event, { window: frame.contentWindow, origin: at.origin });
    if (answer && asks.has(answer.ask)) {
      const resolve = asks.get(answer.ask);
      asks.delete(answer.ask);
      // An earlier step's page answers nothing of the page now: no pick from it, no marks over it.
      if (!before && answer.scroll) kept = answer.scroll;
      resolve(before ? null : answer);
      return;
    }
    // The page moved on its own, once it has said it is the made page: where things stand is asked again.
    if (movedOf(event, { window: frame.contentWindow, origin: at.origin })) {
      if (heard === loads) onMoved();
      return;
    }
    const check = checkOf(event, { window: frame.contentWindow, origin: at.origin });
    // One word for each time the frame loads: a page that posts more is heard once.
    if (!check || heard === loads) return;
    heard = loads;
    // Before after After, or After after Before: the page that loaded is scrolled where the other stood.
    if (restore && kept && (kept.x !== 0 || kept.y !== 0)) frame.contentWindow?.postMessage({ source: "walkthrough-board", type: "scroll", dx: kept.x, dy: kept.y }, "*");
    restore = false;
    onMoved();
    // An earlier step's word says nothing of the page now.
    if (before) return;
    spoke = frame.getAttribute("src");
    // A frame out of sight has no size, and nothing in it drew: its word waits for the page to be seen.
    if (frame.getClientRects().length === 0) {
      stale = true;
      return;
    }
    onCheck(check);
  });
  frame.addEventListener("load", () => {
    if (!at || away) return;
    loads += 1;
    const load = loads;
    setTimeout(() => {
      // A load that no check answered was the page led somewhere else: what it shows is not the project's.
      if (at && load === loads && heard < load) {
        away = true;
        frame.removeAttribute("src");
        node.dataset.away = "true";
        onAway();
      }
    }, HELLO_MS);
  });

  return {
    node,
    frame,
    /**
     * Show the page at `address`, loaded afresh for the `served`th file: each file that lands is a new look.
     *
     * @param {{url: string, origin: string}} address
     * @param {number} served
     */
    show(address, served, step = null) {
      const back = step !== null && Boolean(address.step);
      // Before opens where After stands: its address carries the place, and the page's script scrolls there before it
      // has drawn (`brain/make/check.js`). After again is scrolled there once its page has said it loaded.
      const place = back && kept && (kept.x !== 0 || kept.y !== 0) ? `?at=${Math.max(0, kept.x)},${Math.max(0, kept.y)}` : "";
      const src = back ? `${address.step}${step}/${place}` : `${address.url}?v=${served}`;
      const was = before;
      before = back;
      if (before !== was) restore = !before;
      node.dataset.before = String(before);
      if (at?.url === address.url && frame.getAttribute("src") === src && !away) return;
      at = address;
      away = false;
      node.dataset.away = "false";
      frame.setAttribute("src", src);
    },
    /**
     * Ask the page something of where things stand: what is at a point (`point`, `{x, y}`) or where marked things and
     * words are (`boxes`, `{parts, words}`). Its answer, or `null` when none comes in a moment.
     *
     * @param {"point"|"boxes"} type
     * @param {object} what
     * @returns {Promise<object|null>}
     */
    ask(type, what) {
      const target = frame.contentWindow;
      // Asked only of a page that has said, since it last loaded, that it is the made page: an ask goes to whatever
      // document the frame holds (a page with no origin is reached at "*" alone), and one the page led elsewhere is not it.
      if (!at || before || heard < loads || !target || typeof target.postMessage !== "function") return Promise.resolve(null);
      asked += 1;
      const ask = `b${asked}`;
      return new Promise((resolve) => {
        asks.set(ask, resolve);
        target.postMessage({ source: "walkthrough-board", type, ask, ...what }, "*");
        setTimeout(() => {
          if (!asks.has(ask)) return;
          asks.delete(ask);
          resolve(null);
        }, 1_500);
      });
    },
    /**
     * Draw the board's marks over the page: each a box in the page's px, its tone (`ring`, `picked`, `changed`,
     * `line`) and the word on its tag, if any.
     *
     * @param {{tone: string, label: string, box: {x: number, y: number, width: number, height: number}}[]} marks
     */
    marks(marks) {
      layer.replaceChildren(
        ...marks.filter((mark) => this.inSight(mark.box)).slice(0, MARKS_MAX).map((mark) => {
          const one = make("div", "make-mark");
          one.dataset.tone = mark.tone;
          // A thing partly in sight is marked where it is seen: the mark never stands past the frame's edge.
          const [width, height] = [frame.clientWidth, frame.clientHeight];
          const [x, y] = [width > 0 ? Math.max(0, mark.box.x) : mark.box.x, height > 0 ? Math.max(0, mark.box.y) : mark.box.y];
          const right = width > 0 ? Math.min(width, mark.box.x + mark.box.width) : mark.box.x + mark.box.width;
          const bottom = height > 0 ? Math.min(height, mark.box.y + mark.box.height) : mark.box.y + mark.box.height;
          Object.assign(one.style, { left: `${x}px`, top: `${y}px`, width: `${right - x}px`, height: `${bottom - y}px` });
          if (mark.label) one.append(make("span", "make-mark-tag", mark.label));
          return one;
        }),
      );
    },
    /**
     * Whether a box of the page's stands in the frame's sight: whole, or, for one taller or wider than the frame, across
     * what is seen. A mark cut by the frame's edge would point at nothing seen.
     *
     * @param {{x: number, y: number, width: number, height: number}} box
     */
    inSight(box) {
      const [width, height] = [frame.clientWidth, frame.clientHeight];
      if (!(width > 0 && height > 0)) return true;
      const seen = (from, size, room) => Math.min(room, from + size) - Math.max(0, from) >= Math.min(SEEN_PX, size);
      return seen(box.y, box.height, height) && seen(box.x, box.width, width);
    },
    /**
     * Whether a box of the page's stands wholly in the frame's sight, with room for its mark's tag over it.
     *
     * @param {{x: number, y: number, width: number, height: number}} box
     */
    wholly(box) {
      const [width, height] = [frame.clientWidth, frame.clientHeight];
      if (!(width > 0 && height > 0)) return true;
      return box.y >= REVEAL_PX && box.y + box.height <= height - REVEAL_FOOT_PX && box.x >= 0 && box.x + box.width <= width;
    },
    /**
     * Scroll the page by the least that brings `box` wholly into sight, its tag with it; one taller than the frame stands
     * at its top. The marks are asked for again once it has moved.
     *
     * @param {{x: number, y: number, width: number, height: number}} box
     */
    reveal(box) {
      if (before || this.wholly(box)) return;
      const [width, height] = [frame.clientWidth, frame.clientHeight];
      const least = (from, size, room, head, foot) => (from < head || size > room - head - foot ? from - head : from + size > room - foot ? from + size - (room - foot) : 0);
      const dy = least(box.y, box.height, height, REVEAL_PX, REVEAL_FOOT_PX);
      const dx = least(box.x, box.width, width, 0, 0);
      if (dx === 0 && dy === 0) return;
      frame.contentWindow?.postMessage({ source: "walkthrough-board", type: "scroll", dx, dy }, "*");
      setTimeout(() => onMoved(), MOVED_MS);
    },
    /**
     * Lay another layer of the board's over the page, under its marks and the cover: it is drawn in the page's own px,
     * as the marks are, and takes no press.
     *
     * @param {HTMLElement} other
     */
    lay(other) {
      layer.before(other);
    },
    /** Point on (`true`): a press on the page asks what stands there, and picks nothing else. */
    point(on) {
      pointing = on;
      node.dataset.pointing = String(on);
    },
    /** The frame is in sight again: a page that spoke while it was not is loaded again, to be measured drawn. */
    seen() {
      if (!stale || !at) return;
      stale = false;
      frame.setAttribute("src", frame.getAttribute("src"));
    },
    /** Take the page off the board. */
    clear() {
      at = null;
      frame.removeAttribute("src");
    },
    /** Presses go to the made page (`true`), or are kept from it. */
    trying(on) {
      node.dataset.trying = String(on);
      cover.hidden = on;
    },
    /** The address the frame has, for Open in a tab: `null` while it has none. */
    get url() {
      return at?.url ?? null;
    },
    /** The address of the page now that last said it loaded: what the board scrolled is that page's. */
    get spoke() {
      return spoke;
    },
  };
}
