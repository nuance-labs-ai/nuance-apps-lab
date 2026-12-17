/**
 * The persona's cursor: a small mark in her colour with her name, drawn over
 * the surface as its child, so it turns with the canvas when the stage folds
 * back. It glides to where she is working, shows that the work is paused, and
 * fades when she lets go. It also draws the ring she puts round a place she
 * is pointing at, and keeps the ring round that place as the person's view of
 * it moves. Places are boxes in the surface's own pixels. Four leads of no
 * size stand at the surface's corners, for asking where the surface is drawn.
 */

/** @typedef {{x: number, y: number, w: number, h: number}} Box */

/** The mark's tip is its top left corner: the path starts there. */
const MARK =
  '<svg class="desk-cursor-mark" viewBox="0 0 24 24" focusable="false">' +
  '<path d="M1.5 1.5 L1.5 19.5 L6.6 15 L10.2 22.5 L13.6 20.9 L10.1 13.6 L17 13.6 Z" /></svg>';

/** How far into a place her cursor points: inside its lower right, and never deep into a large one. */
const INTO = Object.freeze({ across: 0.8, down: 0.7, most: Object.freeze([240, 72]) });
/** The room her name needs beside and under the tip, so it is turned round before it leaves the surface. */
const FLAG = Object.freeze([168, 64]);
/** The room a ring's words need: across, for eight words, and above the ring. */
const NOTE = Object.freeze([320, 44]);
/** Where she comes in from before she has been anywhere: under the instruments' tabs. */
const DOOR = Object.freeze([28, 20]);
const EDGE = 6;
/** The surface's four corners, each as shares of its width and its height: upper left, upper right, lower right, lower left. */
const CORNERS = Object.freeze([Object.freeze([0, 0]), Object.freeze([1, 0]), Object.freeze([1, 1]), Object.freeze([0, 1])]);

/**
 * @param {HTMLElement} surface where the instruments are drawn
 * @param {{name?: string}} [how]
 */
export function createCursor(surface, { name = "Mira" } = {}) {
  const doc = surface.ownerDocument;
  const make = (tag, className, text) => {
    const el = doc.createElement(tag);
    el.className = className;
    if (text) el.textContent = text;
    return el;
  };

  const over = make("div", "desk-over");
  over.setAttribute("aria-hidden", "true");

  const ring = make("div", "desk-ring");
  const note = make("span", "desk-ring-note");
  ring.append(note);
  ring.dataset.on = "false";

  const cursor = make("div", "desk-cursor");
  cursor.innerHTML = MARK;
  const flag = make("span", "desk-cursor-flag");
  const pause = make("span", "desk-cursor-pause");
  pause.append(make("span", "desk-cursor-bars"), make("span", "desk-cursor-word", "Paused"));
  flag.append(make("span", "desk-cursor-name", name), pause);
  cursor.append(flag);
  cursor.dataset.state = "gone";

  // A lead has no size and draws nothing. The layer is the surface's whole box and never scrolls, so a lead at
  // a corner of the layer is at that corner of the surface, and the browser can say where it is drawn through
  // whatever turns the canvas.
  const leads = CORNERS.map(([across, down]) => {
    const lead = make("i", "desk-lead");
    lead.style.left = `${across * 100}%`;
    lead.style.top = `${down * 100}%`;
    return lead;
  });

  over.append(ring, cursor, ...leads);
  surface.append(over);

  let at = { x: DOOR[0], y: DOOR[1] };
  let been = false;

  const place = (ms) => {
    cursor.style.setProperty("--desk-glide", `${Math.round(ms)}ms`);
    cursor.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px)`;
    const wide = surface.clientWidth || 0;
    const tall = surface.clientHeight || 0;
    cursor.dataset.side = wide && at.x > wide - FLAG[0] ? "left" : "right";
    cursor.dataset.rise = tall && at.y > tall - FLAG[1] ? "up" : "down";
  };

  /** The point in a box her cursor's tip goes to, kept on the surface. A place she rings is pointed at by its corner. */
  const tip = (box, corner = false) => {
    const wide = surface.clientWidth || Infinity;
    const tall = surface.clientHeight || Infinity;
    const x = box.x + (corner ? box.w - EDGE : Math.min(box.w * INTO.across, INTO.most[0]));
    const y = box.y + (corner ? box.h - EDGE : Math.min(box.h * INTO.down, INTO.most[1]));
    return { x: Math.min(Math.max(x, EDGE), wide - EDGE), y: Math.min(Math.max(y, EDGE), tall - EDGE) };
  };

  /**
   * Puts the ring round a box, with its words on the side that has room. With no box its place is out of the
   * person's sight: the ring is not drawn until it has one again.
   */
  const put = (box) => {
    ring.hidden = !box;
    if (!box) return;
    ring.style.left = `${Math.round(box.x)}px`;
    ring.style.top = `${Math.round(box.y)}px`;
    ring.style.width = `${Math.round(box.w)}px`;
    ring.style.height = `${Math.round(box.h)}px`;
    // The words stand over the place, where her cursor never is; under it when there is no room above.
    ring.dataset.rise = box.y < NOTE[1] ? "down" : "up";
    const wide = surface.clientWidth || 0;
    ring.dataset.side = wide && box.x > wide - NOTE[0] ? "left" : "right";
  };

  place(0);

  return {
    /**
     * Her cursor goes to a place, taking `ms`. With no box it stays where it is.
     *
     * @param {Box | null} box
     * @param {number} ms
     * @param {boolean} [corner] true for a place she rings: the tip goes to its lower right corner, clear of the note
     */
    go(box, ms, corner = false) {
      if (!box) return;
      at = tip(box, corner);
      been = true;
      place(ms);
    },

    /**
     * How far the cursor is from a place: 0 beside it, 1 the surface's diagonal away.
     *
     * @param {Box} box
     * @returns {number}
     */
    reach(box) {
      const to = tip(box);
      const across = Math.hypot(surface.clientWidth || 0, surface.clientHeight || 0);
      if (!across || !been) return 0.5;
      return Math.min(1, Math.hypot(to.x - at.x, to.y - at.y) / across);
    },

    /**
     * How the cursor is drawn: at work, paused while the work is held, gone (she let go: it rests a moment,
     * then fades), or away (she is on an instrument that is not in front: it is not drawn at all).
     *
     * @param {"working" | "paused" | "gone" | "away"} state
     */
    state(state) {
      cursor.dataset.state = state;
    },

    /**
     * Rings a place for the person, with a few words beside it. With no box the place is out of their sight:
     * the ring is up, and is drawn when `ringTo` gives it a place.
     *
     * @param {Box | null} box
     * @param {string} [words]
     */
    ring(box, words = "") {
      note.textContent = words;
      note.hidden = !words;
      put(box);
      // Taken off and put back, so the pulse starts again when she points twice.
      ring.dataset.on = "false";
      void ring.offsetWidth;
      ring.dataset.on = "true";
    },

    /**
     * The ring goes with its place as the person's view of the place moves: it is put where the place is now,
     * and is not drawn while the place is out of their sight. Nothing happens while no ring is up.
     *
     * @param {Box | null} box
     */
    ringTo(box) {
      if (ring.dataset.on === "true") put(box);
    },

    unring() {
      ring.dataset.on = "false";
    },

    /**
     * Where the surface's four corners are drawn at this moment, as points of the window: upper left, upper
     * right, lower right, lower left. All four at one point while the surface is not drawn.
     *
     * @returns {{x: number, y: number}[]}
     */
    corners() {
      return leads.map((lead) => {
        const box = lead.getBoundingClientRect();
        return { x: box.left, y: box.top };
      });
    },

    /**
     * How far apart those corners stand on the surface itself, in its own layout pixels. The browser lays a
     * box out in fractions of a pixel and tells its `clientWidth` in whole ones, and the leads stand at the
     * true corners: the size is asked as it is laid out, so that a place read by the corners is not off by
     * the fraction at the far edge. Where the browser cannot say, the whole pixels are the size.
     *
     * @returns {{w: number, h: number}}
     */
    size() {
      const view = doc.defaultView;
      const laid = view && typeof view.getComputedStyle === "function" ? view.getComputedStyle(over) : null;
      const [wide, tall] = [parseFloat(laid?.width), parseFloat(laid?.height)];
      return { w: wide > 0 ? wide : surface.clientWidth || 0, h: tall > 0 ? tall : surface.clientHeight || 0 };
    },

    destroy() {
      over.remove();
    },
  };
}
