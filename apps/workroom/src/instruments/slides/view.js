/**
 * The deck on the canvas: a strip of thumbnails and the slide in front. Draws a deck model, shows where
 * the persona is working on it, and lets the person edit it by hand.
 *
 * Every slide is drawn by one function from its layout and fields, as HTML and inline SVG: the slide in
 * front at its own size, the thumbnails as the same drawing scaled down.
 */
import "./slides.css";
import { GONE, LIMITS, SHOWS, parseRef } from "./model.js";

/** @typedef {import("../contract.js").Instrument} Instrument */
/** @typedef {import("../contract.js").InstrumentView} InstrumentView */
/** @typedef {import("../contract.js").Hand} Hand */
/** @typedef {import("../contract.js").Beat} Beat */
/** @typedef {import("../contract.js").Ref} Ref */
/** @typedef {import("./model.js").Deck} Deck */
/** @typedef {import("./model.js").Slide} Slide */

/** The width, in pixels, a thumbnail's slide is drawn at before it is scaled down, and the width a slide is measured at. */
const MINI = 640;
/** How many steps smaller a slide's type may be set so that what it holds fits. */
const FITS = 6;
/** The share of a beat in which its text is typed on; the rest is the pause before the next. */
const TYPING = 0.8;
/** Beats shorter than this, in milliseconds, show their text at once. */
const TOO_SHORT = 160;
/** How long a line the view says to the person stays, in milliseconds. */
const SAID = 6000;
/**
 * A box is round the whole of a thing when it holds the thing's middle and is this share of it or more each
 * way: a ring a hand draws round a slide or a list is read a little drawn in, and still means the whole.
 */
const WHOLE = 0.8;

const LAYOUT_NAMES = Object.freeze({
  title: "Title",
  bullets: "Bullets",
  two_columns: "Two columns",
  section: "Section",
  quote: "Quote",
  big_number: "Big number",
  picture: "Picture",
  blank: "Blank",
});

/** What an empty field says when the person may fill it in. */
const HINTS = Object.freeze({ title: "Title", subtitle: "Subtitle", bullets: "New line", right: "New line", image: "What the picture shows" });

const SVG = "http://www.w3.org/2000/svg";
const FRAME = Object.freeze(["rect", { x: "1.5", y: "1.5", width: "45", height: "33", rx: "4" }]);
/** The mark for a picture that is not there yet: a frame, a sun and two hills. */
const PICTURE = Object.freeze([FRAME, ["circle", { cx: "15", cy: "12.5", r: "3.5" }], ["path", { d: "M5 29.5l12-11 8 7 6-5 12 9" }]]);
/** The mark for a deck with no slides: a slide with a title and two lines. */
const SLIDE = Object.freeze([FRAME, ["path", { d: "M9 12h13M9 20h30M9 26h21" }]]);

/** @returns {InstrumentView} */
export function createView() {
  /** @type {HTMLElement | null} */
  let host = null;
  /** @type {Instrument | null} */
  let shown = null;
  /** @type {Hand | null} */
  let hand = null;
  /** @type {(() => void) | null} */
  let unlisten = null;
  /** @type {ResizeObserver | null} */
  let watcher = null;

  let interactive = false;
  /**
   * Whether the person looks round the deck for themselves (brings another slide in front, scrolls the
   * thumbnails), as on a copy of the canvas, whether or not they may edit it. Their view is then theirs: her
   * hand is lit where it is and moves neither the slide in front nor the thumbnails; whoever holds the view
   * asks it to `reveal` her place.
   */
  let looking = false;
  /** The number of the slide in the main view. It follows the deck's front and the person's own choice. */
  let viewing = 0;
  /** The id of the slide the deck had in front when it was last drawn: the main view follows the front to another slide, not to another number. */
  let front = "";
  let drawn = false;
  /** @type {{beat: Beat, ms: number, at: number} | null} the beat the persona is on */
  let active = null;
  let typing = 0;
  /**
   * The field the person is typing in: its slide by id, so that it is the same field wherever the slide now
   * stands, and its text as they found it.
   * @type {{id: string, part: string, index: number | null, was: string} | null}
   */
  let editing = null;
  /** True while the slide in front is drawn again: a field that loses the focus then was not left by the person. */
  let redrawing = false;
  /** What the main view last drew, as text, and the number it drew it at: a deck that changes neither leaves the slide in front as it is. */
  let face = { key: "", n: 0 };
  /** @type {{li: HTMLElement, id: string, from: number, to: number, y: number, moved: boolean, step: number} | null} */
  let drag = null;
  /** The redraw after a drop does not fly the thumbnails: the person has already put them where they are. */
  let dropped = false;
  /** The click that ends a drag is not a pick. */
  let swallow = false;
  /** @type {{part: string, index: number} | null} set while the person's own edit is applied; names a list line it removed */
  let committing = null;
  /** @type {Map<string, number>} how much smaller each slide's type is set, by what it holds */
  const fits = new Map();
  /** The wait that takes down the line the view says a thing to the person in. */
  let saying = 0;

  const root = h("div", { class: "slides", "data-interactive": "false", "data-empty": "true" });
  const list = h("ol", { class: "slides-list" });
  const strip = h("nav", { class: "slides-strip", "aria-label": "Slides" }, list);
  const frame = h("div", { class: "slides-frame" });
  const where = h("span", { class: "slides-where" });
  const kind = h("span", { class: "slides-kind" });
  const notes = h("span", { class: "slides-notes", "data-part": "notes", hidden: "" });
  const foot = h("p", { class: "slides-foot" }, where, kind, notes);
  const empty = h(
    "div",
    { class: "slides-none" },
    glyph("slides-none-mark", SLIDE),
    h("p", { class: "slides-none-title" }, "No slides yet"),
    h("p", { class: "slides-none-more" }, "Ask for a deck and it is built here, one slide at a time."),
  );
  const view = h("div", { class: "slides-view" }, h("div", { class: "slides-fit" }, frame, foot), empty);
  const says = h("p", { class: "slides-says", role: "status", hidden: "" });
  const main = h("section", { class: "slides-main", "aria-label": "The slide in front" }, view, says);
  const measure = h("div", { class: "slides-measure", "aria-hidden": "true" });
  root.append(strip, main, measure);

  list.addEventListener("click", onPick);
  list.addEventListener("keydown", onThumbKey);
  list.addEventListener("pointerdown", onDragStart);
  frame.addEventListener("focusin", onFocus);
  frame.addEventListener("focusout", onBlur);
  frame.addEventListener("keydown", onEditKey);
  // Taking back and putting back by hand, from anywhere in the slides but a field being typed in, which
  // takes back its own typing.
  root.addEventListener("keydown", (event) => {
    if (!interactive || !hand || !(event.metaKey || event.ctrlKey) || String(event.key).toLowerCase() !== "z" || fieldOf(event.target)) return;
    event.preventDefault();
    hand({ op: event.shiftKey ? "redo" : "undo" });
  });
  frame.addEventListener("paste", onPaste);
  frame.addEventListener("beforeinput", onBeforeInput);

  /** @type {InstrumentView} */
  const api = {
    mount(el, model, by) {
      if (host) api.unmount();
      host = el;
      shown = model;
      hand = by;
      const deck = state();
      front = ahead(deck);
      viewing = deck.front;
      drawn = false;
      el.append(root);
      unlisten = model.on("change", onChange);
      if (typeof ResizeObserver === "function") {
        watcher = new ResizeObserver(scaleThumbs);
        watcher.observe(strip);
      }
      draw();
      const li = thumb(viewing);
      if (li) follow(li, false);
    },

    unmount() {
      cancelAnimationFrame(typing);
      clearTimeout(saying);
      says.hidden = true;
      endDrag();
      if (unlisten) unlisten();
      if (watcher) watcher.disconnect();
      unlisten = null;
      watcher = null;
      active = null;
      editing = null;
      root.remove();
      list.replaceChildren();
      frame.replaceChildren();
      frame.removeAttribute("data-id");
      face = { key: "", n: 0 };
      host = null;
      shown = null;
      hand = null;
    },

    locate(ref) {
      const el = host ? target(parseRef(ref)) : null;
      if (!el || !host) return null;
      if (el !== strip && strip.contains(el)) {
        // A thumbnail the strip has scrolled out of sight is nowhere to point at.
        const top = boxIn(el, strip);
        if (!top || top.y + top.h <= 0 || top.y >= strip.clientHeight || top.x + top.w <= 0 || top.x >= strip.clientWidth) return null;
      }
      return boxIn(el, host);
    },

    /**
     * The place under a point of the host's own pixels: a part of the slide in front ("3#title",
     * "3#bullets.2"), a list of its lines ("3#bullets"), its notes ("3#notes"), the slide ("3"), or a
     * thumbnail's slide ("5"). Null on none: the strip between two thumbnails, the foot, bare page.
     */
    at(point) {
      if (!host || !shown) return null;
      const within = host;
      /** @param {HTMLElement} el its box, when the point is in it */
      const holds = (el) => {
        const box = boxIn(el, within);
        return box && point.x >= box.x && point.x < box.x + box.w && point.y >= box.y && point.y < box.y + box.h ? box : null;
      };
      if (holds(strip)) {
        // A thumbnail is its slide. What is drawn small inside it is not asked: it is scaled, and layout does not say so.
        for (const li of /** @type {HTMLElement[]} */ ([...list.children])) if (li.dataset.n && holds(/** @type {HTMLElement} */ (li.children[1]))) return String(li.dataset.n);
        return null;
      }
      if (!viewing) return null;
      if (!notes.hidden && holds(notes)) return `${viewing}#notes`;
      if (!holds(frame)) return null;
      // The smallest thing the point is in: a line before its list, a list before the slide.
      /** @type {{el: HTMLElement, size: number} | null} */
      let found = null;
      for (const el of placed()) {
        const box = holds(el);
        if (box && (!found || box.w * box.h < found.size)) found = { el, size: box.w * box.h };
      }
      return found ? placeOn(found.el) : String(viewing);
    },

    /**
     * What a box of the host's own pixels holds, as one ref. A box round the whole slide is the slide. Else
     * the part whose middle lies in it; a list, when all it holds are lines of that list (one line alone is
     * that line, unless the box is round the whole list); the slide, when it holds parts of more than one
     * kind. With no part's middle in it, the place at its own middle.
     */
    over(box) {
      if (!host || !shown) return null;
      const within = host;
      /** @param {HTMLElement} el whether its middle lies in the box, and whether the box is round the whole of it */
      const reach = (el) => {
        const own = boxIn(el, within);
        if (!own) return { holds: false, whole: false };
        const x = own.x + own.w / 2;
        const y = own.y + own.h / 2;
        const holds = x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h;
        return { holds, whole: holds && box.w >= own.w * WHOLE && box.h >= own.h * WHOLE };
      };
      if (viewing && reach(frame).whole) return String(viewing);
      // A list is told by its lines: its own middle says nothing of how many of them the box holds.
      const held = viewing ? placed().filter((el) => !el.dataset.list && !spare(el) && reach(el).holds) : [];
      if (!held.length) return api.at({ x: box.x + box.w / 2, y: box.y + box.h / 2 });
      const lines = held.every((el) => el.dataset.index && el.dataset.part === held[0].dataset.part) ? /** @type {HTMLElement | null} */ (frame.querySelector(`[data-list="${held[0].dataset.part}"]`)) : null;
      if (lines && (held.length > 1 || reach(lines).whole)) return placeOn(lines);
      return held.length === 1 ? placeOn(held[0]) : String(viewing);
    },

    reveal(ref) {
      const at = parseRef(ref);
      if (!shown || !at) return;
      // A person in the middle of typing keeps the slide they are typing on in front: the place is then its thumbnail.
      const inField = Boolean(editing) && fieldOf(document.activeElement) !== null;
      if ("slide" in at && at.slide <= state().slides.length && at.part !== "thumb" && at.slide !== viewing && !inField) bring(at.slide);
      const li = "slide" in at ? thumb(at.slide) : null;
      if (li) follow(li);
    },

    setInteractive(on) {
      if (interactive === Boolean(on)) return;
      interactive = Boolean(on);
      root.dataset.interactive = String(interactive);
      if (!interactive) {
        endDrag();
        if (root.contains(document.activeElement)) /** @type {HTMLElement} */ (document.activeElement).blur();
      }
      if (shown) draw();
    },

    setLooking(on) {
      if (looking === Boolean(on)) return;
      looking = Boolean(on);
      root.dataset.looking = String(looking);
      if (shown) draw();
    },

    perform(beat, ms) {
      active = beat ? { beat, ms: Number.isFinite(ms) && ms > 0 ? ms : 0, at: performance.now() } : null;
      if (!shown) return;
      // While the canvas is hers, the main view goes to the slide she is on. A person looking round the deck
      // for themselves keeps the slide they chose.
      const at = beat && !interactive && !looking ? parseRef(beat.ref) : null;
      if (at && "slide" in at && at.slide !== viewing && at.slide <= state().slides.length && beat && beat.op.op !== "delete_slide") {
        viewing = at.slide;
        draw();
      } else {
        light();
      }
    },
  };
  return api;

  /* ---- Drawing ---------------------------------------------------------------------------------------- */

  /** @returns {Deck} */
  function state() {
    return /** @type {Deck} */ (/** @type {Instrument} */ (shown).state());
  }

  function onChange() {
    const deck = state();
    // The slide in the main view is known by its id: it stays in view when slides before it come and go.
    const at = deck.slides.findIndex((slide) => slide.id === frame.dataset.id);
    if (at >= 0) viewing = at + 1;
    // The main view goes where the deck's front goes, unless the person is in the middle of typing. A front
    // that stands at another number with the same slide has gone nowhere.
    if (ahead(deck) !== front && !editing) viewing = deck.front;
    front = ahead(deck);
    draw();
  }

  /** The id of the slide a deck has in front; "" for a deck with none. */
  function ahead(/** @type {Deck} */ deck) {
    const slide = deck.slides[deck.front - 1];
    return slide ? slide.id : "";
  }

  function draw() {
    const deck = state();
    viewing = deck.slides.length ? Math.min(Math.max(viewing || deck.front || 1, 1), deck.slides.length) : 0;
    drawStrip(deck);
    drawMain(deck);
    drawn = true;
    light();
  }

  /**
   * Puts what the main view shows in its frame. A field in the frame that held the focus loses it to the
   * drawing, not to the person: what they typed there is not handed over for it.
   *
   * @param {...HTMLElement} nodes
   */
  function put(...nodes) {
    redrawing = true;
    try {
      frame.replaceChildren(...nodes);
    } finally {
      redrawing = false;
    }
  }

  /**
   * The slide in front. It is drawn again only when what it shows has changed: a deck whose other slides
   * change leaves it, and a field of it that a person is typing in, as they are.
   *
   * @param {Deck} deck
   */
  function drawMain(deck) {
    const slide = deck.slides[viewing - 1];
    root.dataset.empty = String(!slide);
    if (!slide) {
      const held = holdEdit();
      put();
      frame.removeAttribute("data-id");
      face = { key: "", n: 0 };
      restoreEdit(held, null);
      return;
    }
    const fit = fitOf(slide, deck.theme);
    const key = JSON.stringify([slide.id, deck.theme, fit, interactive, slide.layout, slide.title, slide.subtitle, slide.bullets, slide.right, slide.image]);
    if (key !== face.key) {
      const held = holdEdit();
      const el = drawSlide(slide, viewing, deck.theme, { fit, edit: interactive });
      if (frame.dataset.id !== slide.id && drawn) el.classList.add("slides-arrive");
      put(el);
      frame.dataset.id = slide.id;
      restoreEdit(held, committing);
    } else if (viewing !== face.n) {
      renumber(viewing);
    }
    face = { key, n: viewing };
    // The field a person is typing in stays what they have selected, at the number its slide stands at now
    // and after a deck that was read again whole has forgotten it.
    if (editing && editing.id === slide.id && shown) shown.select(refOf(viewing, editing.part, editing.index));
    where.textContent = `Slide ${viewing} of ${deck.slides.length}`;
    kind.textContent = LAYOUT_NAMES[/** @type {keyof typeof LAYOUT_NAMES} */ (slide.layout)] ?? slide.layout;
    notes.hidden = !slide.notes;
    notes.textContent = slide.notes;
    notes.title = slide.notes;
  }

  /** @param {Deck} deck */
  function drawStrip(deck) {
    /** @type {Map<string, number>} where each thumbnail was, to move it from there to where it now is */
    const tops = new Map();
    /** @type {Map<string, HTMLElement>} */
    const had = new Map();
    for (const li of /** @type {HTMLElement[]} */ ([...list.children])) {
      if (!li.dataset.id) continue;
      tops.set(li.dataset.id, li.offsetTop);
      had.set(li.dataset.id, li);
    }
    /** @type {HTMLElement[]} */
    const order = [];
    deck.slides.forEach((slide, i) => {
      const li = had.get(slide.id) ?? makeThumb(slide.id);
      had.delete(slide.id);
      fillThumb(li, slide, i + 1, deck.theme);
      order.push(li);
    });
    for (const li of had.values()) fold(li);
    // A thumbnail that is moved among its fellows loses the focus as it is taken out and put in: it is given
    // back, so that the next key is still the slides'.
    const held = list.contains(document.activeElement) ? /** @type {HTMLElement} */ (document.activeElement) : null;
    order.forEach((li, i) => {
      if (list.children[i] !== li) list.insertBefore(li, list.children[i] ?? null);
    });
    if (held && held !== document.activeElement && list.contains(held)) held.focus({ preventScroll: true });
    scaleThumbs();

    const moves = drawn && !dropped && !still() && typeof root.animate === "function";
    dropped = false;
    if (!moves) return;
    const { dur, ease } = motion();
    for (const li of order) {
      const was = tops.get(/** @type {string} */ (li.dataset.id));
      if (was === undefined) {
        li.animate([{ opacity: 0, transform: "scale(0.9)" }, { opacity: 1, transform: "none" }], { duration: dur * 2, easing: ease });
      } else if (was !== li.offsetTop) {
        li.animate([{ transform: `translateY(${was - li.offsetTop}px)` }, { transform: "none" }], { duration: dur * 2, easing: ease });
      }
    }
  }

  /** @param {string} id */
  function makeThumb(id) {
    const cross = document.createElementNS(SVG, "svg");
    cross.setAttribute("viewBox", "0 0 12 12");
    cross.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("d", "M3 3l6 6M9 3l-6 6");
    cross.append(path);
    return h(
      "li",
      { class: "slides-thumb", "data-id": id },
      h("span", { class: "slides-n", "aria-hidden": "true" }),
      h("button", { class: "slides-pick", type: "button" }, h("span", { class: "slides-mini", "aria-hidden": "true" })),
      h("button", { class: "slides-drop", type: "button" }, cross),
    );
  }

  /**
   * @param {HTMLElement & {slide?: Slide, theme?: string}} li
   * @param {Slide} slide
   * @param {number} n
   * @param {string} theme
   */
  function fillThumb(li, slide, n, theme) {
    const pick = /** @type {HTMLElement} */ (li.children[1]);
    const drop = /** @type {HTMLElement} */ (li.children[2]);
    const current = n === viewing;
    if (li.slide !== slide || li.theme !== theme || li.dataset.n !== String(n)) {
      li.slide = slide;
      li.theme = theme;
      li.dataset.n = String(n);
      li.style.setProperty("--slides-i", String(n));
      li.children[0].textContent = String(n);
      pick.children[0].replaceChildren(drawSlide(slide, n, theme, { fit: fitOf(slide, theme), edit: false }));
      pick.setAttribute("aria-label", `Slide ${n}${slide.title ? `: ${slide.title}` : ""}`);
      drop.setAttribute("aria-label", `Delete slide ${n}`);
    }
    if (current) pick.setAttribute("aria-current", "true");
    else pick.removeAttribute("aria-current");
    li.classList.toggle("slides-current", current);
    pick.tabIndex = (interactive || looking) && current ? 0 : -1;
    drop.tabIndex = -1;
    if (interactive || looking) pick.removeAttribute("aria-disabled");
    else pick.setAttribute("aria-disabled", "true");
    drop.hidden = !interactive;
  }

  /** A thumbnail whose slide is gone folds shut where it stood. */
  function fold(/** @type {HTMLElement} */ li) {
    if (still() || typeof li.animate !== "function") {
      li.remove();
      return;
    }
    li.style.insetBlockStart = `${li.offsetTop}px`;
    li.style.insetInlineStart = `${li.offsetLeft}px`;
    li.style.inlineSize = `${li.offsetWidth}px`;
    li.removeAttribute("data-id");
    li.removeAttribute("data-n");
    li.classList.add("slides-gone");
    list.append(li);
    const { dur, ease } = motion();
    const done = () => li.remove();
    li.animate([{ opacity: 1, transform: "scaleY(1)" }, { opacity: 0, transform: "scaleY(0.15)" }], { duration: dur * 2, easing: ease, fill: "forwards" }).finished.then(done, done);
  }

  /** Thumbnails are the slide drawn at one width and scaled to the strip's. */
  function scaleThumbs() {
    const pick = /** @type {HTMLElement | null} */ (list.querySelector(".slides-pick"));
    if (pick && pick.clientWidth) list.style.setProperty("--slides-mini-k", String(pick.clientWidth / MINI));
  }

  /**
   * How many steps smaller a slide's type is set so that it fits: found by drawing it out of sight.
   *
   * @param {Slide} slide
   * @param {string} theme
   */
  function fitOf(slide, theme) {
    const key = JSON.stringify([theme, slide.layout, slide.title, slide.subtitle, slide.bullets, slide.right, slide.image]);
    const known = fits.get(key);
    if (known !== undefined) return known;
    const el = drawSlide(slide, 1, theme, { fit: 0, edit: false });
    measure.replaceChildren(el);
    const body = /** @type {HTMLElement} */ (el.firstElementChild);
    let fit = 0;
    if (body.clientHeight) {
      while (fit < FITS - 1 && (body.scrollHeight > body.clientHeight + 1 || body.scrollWidth > body.clientWidth + 1)) {
        fit += 1;
        el.dataset.fit = String(fit);
      }
      if (fits.size > 400) fits.clear();
      fits.set(key, fit);
    }
    measure.replaceChildren();
    return fit;
  }

  /**
   * One slide as an element.
   *
   * @param {Slide} slide
   * @param {number} n
   * @param {string} theme
   * @param {{fit: number, edit: boolean}} how `edit` makes its text fields ones the person can type in
   */
  function drawSlide(slide, n, theme, how) {
    // The ink theme is the tokens' dark set, whatever scheme the page is in.
    const el = h("div", { class: theme === "ink" ? "slides-slide island" : "slides-slide", "data-layout": slide.layout, "data-theme": theme, "data-fit": String(how.fit) });
    const body = h("div", { class: "slides-body" });
    el.append(body);

    /** @param {string} tag @param {"title" | "subtitle"} name */
    const text = (tag, name) => {
      const value = slide[name];
      const field = h(tag, { class: name === "title" ? "slides-title" : "slides-sub", "data-part": name }, value);
      if (name === "title") field.dataset.len = slide.layout === "big_number" ? bucket(value.length, [5, 9, 16]) : bucket(value.length, [48, 96]);
      if (how.edit) editable(field, nameOf(n, name, null), HINTS[name]);
      return field;
    };
    /** @param {"bullets" | "right"} name */
    const lines = (name) => {
      const ul = h("ul", { class: "slides-lines", "data-list": name });
      /** @param {string} value @param {number} index */
      const line = (value, index) => {
        const span = h("span", { class: "slides-line" }, value);
        if (how.edit) editable(span, nameOf(n, name, index), HINTS[name]);
        return h("li", { "data-part": name, "data-index": String(index) }, span);
      };
      slide[name].forEach((value, i) => ul.append(line(value, i + 1)));
      if (how.edit && slide[name].length < LIMITS.lines) {
        const more = line("", slide[name].length + 1);
        more.classList.add("slides-more");
        ul.append(more);
      }
      return ul;
    };
    const picture = () => {
      const caption = h("figcaption", { class: "slides-cap" }, slide.image);
      if (how.edit) editable(caption, nameOf(n, "image", null), HINTS.image);
      return h("figure", { class: "slides-pic", "data-part": "image" }, glyph("slides-pic-mark", PICTURE), caption);
    };
    const subtitle = () => (slide.subtitle ? [text("p", "subtitle")] : []);

    switch (slide.layout) {
      case "title":
      case "section":
        body.append(h("span", { class: "slides-bar", "aria-hidden": "true" }), text("h3", "title"), text("p", "subtitle"));
        break;
      case "quote":
        body.append(h("span", { class: "slides-quote", "aria-hidden": "true" }, "“"), text("h3", "title"), text("p", "subtitle"));
        break;
      case "big_number":
        body.append(text("h3", "title"), text("p", "subtitle"));
        break;
      case "bullets":
        body.append(
          h("header", { class: "slides-head" }, text("h3", "title"), ...subtitle()),
          h("div", { class: "slides-cols" }, lines("bullets"), ...(slide.image ? [picture()] : [])),
        );
        break;
      case "two_columns":
        body.append(
          h("header", { class: "slides-head" }, text("h3", "title")),
          h("div", { class: "slides-cols" }, lines("bullets"), h("span", { class: "slides-split", "aria-hidden": "true" }), lines("right")),
        );
        break;
      case "picture":
        body.append(h("header", { class: "slides-head" }, text("h3", "title"), ...subtitle()), picture());
        break;
      default:
        break;
    }
    if (SHOWS[slide.layout].includes("bullets") || slide.layout === "picture" || slide.layout === "big_number" || slide.layout === "quote") {
      el.append(h("span", { class: "slides-page", "aria-hidden": "true" }, String(n)));
    }
    return el;
  }

  /**
   * The slide in front stands at another number: its page number and the names of its fields say so. Nothing
   * else of it is touched, so a field a person is typing in keeps their text and their caret.
   *
   * @param {number} n
   */
  function renumber(n) {
    const page = frame.querySelector(".slides-page");
    if (page) page.textContent = String(n);
    for (const field of /** @type {HTMLElement[]} */ ([...frame.querySelectorAll("[contenteditable]")])) {
      const on = fieldOf(field);
      if (on) field.setAttribute("aria-label", nameOf(n, on.part, on.index));
    }
  }

  /* ---- Where things are -------------------------------------------------------------------------------- */

  /** @param {number} n @returns {HTMLElement | null} */
  function thumb(n) {
    return list.querySelector(`.slides-thumb[data-n="${n}"]`);
  }

  /**
   * The element a ref names: a place on the slide in front, or else the slide's thumbnail.
   *
   * @param {ReturnType<typeof parseRef>} at
   * @returns {HTMLElement | null}
   */
  function target(at) {
    if (!at) return null;
    if ("deck" in at) return strip;
    const li = thumb(at.slide);
    if (at.part === "thumb" || at.slide !== viewing) return li ? /** @type {HTMLElement} */ (li.children[1]) : null;
    if (at.part === null) return frame;
    if (at.part === "notes") return notes.hidden ? frame : notes;
    const found =
      at.index !== null
        ? frame.querySelector(`[data-part="${at.part}"][data-index="${at.index}"]`)
        : frame.querySelector(`[data-part="${at.part}"], [data-list="${at.part}"]`);
    return /** @type {HTMLElement | null} */ (found) ?? frame;
  }

  /**
   * What the slide in front draws that is a place: its fields, each line of a list, and the lists.
   *
   * @returns {HTMLElement[]}
   */
  function placed() {
    return /** @type {HTMLElement[]} */ ([...frame.querySelectorAll("[data-part], [data-list]")]);
  }

  /** Whether a line is the empty one a list ends with while the person may edit: room in the list, and no line of the deck. */
  function spare(/** @type {HTMLElement} */ el) {
    return el.classList.contains("slides-more");
  }

  /** The ref of one of those: `target` turned round. The spare line is its list. */
  function placeOn(/** @type {HTMLElement} */ el) {
    const list = el.dataset.list ?? (spare(el) ? el.dataset.part : undefined);
    return list ? `${viewing}#${list}` : refOf(viewing, String(el.dataset.part), el.dataset.index ? Number(el.dataset.index) : null);
  }

  /** The text a ref names, in the deck. */
  function textAt(/** @type {ReturnType<typeof parseRef>} */ at) {
    if (!at || "deck" in at || !at.part || at.part === "thumb") return "";
    const slide = state().slides[at.slide - 1];
    if (!slide) return "";
    const value = slide[/** @type {"title" | "bullets"} */ (at.part)];
    return typeof value === "string" ? value : at.index ? value[at.index - 1] ?? "" : "";
  }

  /** Keeps a thumbnail in sight. The strip runs down the side, or along the top of a narrow canvas. */
  function follow(/** @type {HTMLElement} */ li, glide = true) {
    const within = (start, size, at, room) => (start - 12 < at ? start - 12 : start + size + 12 > at + room ? start + size + 12 - room : at);
    const top = within(li.offsetTop, li.offsetHeight, strip.scrollTop, strip.clientHeight);
    const left = strip.scrollWidth > strip.clientWidth ? within(li.offsetLeft, li.offsetWidth, strip.scrollLeft, strip.clientWidth) : strip.scrollLeft;
    if (top !== strip.scrollTop || left !== strip.scrollLeft) strip.scrollTo({ top, left, behavior: glide && !still() ? "smooth" : "auto" });
  }

  /* ---- The persona's hand ------------------------------------------------------------------------------ */

  /** Lights what the beat under way touches. Safe to call again after any redraw. */
  function light() {
    cancelAnimationFrame(typing);
    for (const el of root.querySelectorAll(".slides-lit")) el.classList.remove("slides-lit");
    for (const el of root.querySelectorAll(".slides-busy")) el.classList.remove("slides-busy");
    for (const el of root.querySelectorAll("[data-typed]")) settle(/** @type {HTMLElement} */ (el));
    const at = active ? parseRef(active.beat.ref) : null;
    list.classList.toggle("slides-wash", Boolean(active && at && "deck" in at && active.beat.kind === "style"));
    if (!active || !at) return;
    if ("deck" in at) {
      strip.classList.add("slides-lit");
      if (viewing) frame.classList.add("slides-lit");
      return;
    }
    if (active.beat.op.op === "delete_slide") {
      // The slide she is deleting is the one folding shut; the slide now at its number is not hers.
      for (const el of list.querySelectorAll(".slides-gone")) el.classList.add("slides-busy");
      return;
    }
    const li = thumb(at.slide);
    if (li) {
      li.classList.add("slides-busy");
      if (!looking) follow(li);
    }
    if (at.slide !== viewing) return;
    const el = at.part === "thumb" ? frame : target(at);
    if (el) el.classList.add("slides-lit");
    if (active.beat.kind === "type" && active.ms >= TOO_SHORT && !still()) type();
  }

  /** Types a field's text on over the first part of the beat: what is not yet typed keeps its room. */
  function type() {
    const tick = () => {
      if (!active || active.beat.kind !== "type") return;
      const at = parseRef(active.beat.ref);
      const share = Math.min(1, (performance.now() - active.at) / (active.ms * TYPING));
      const el = at && "slide" in at && at.slide === viewing && at.part && at.part !== "thumb" ? target(at) : null;
      const holder = el && el !== frame ? /** @type {HTMLElement} */ (el.querySelector(".slides-line") ?? el) : null;
      if (holder && holder !== document.activeElement) {
        const full = textAt(at);
        const count = Math.floor(full.length * share);
        if (share >= 1) settle(holder);
        else if (holder.dataset.typed !== String(count)) {
          holder.dataset.typed = String(count);
          holder.replaceChildren(full.slice(0, count), h("i", { class: "slides-caret" }), h("span", { class: "slides-untyped" }, full.slice(count)));
        }
      }
      if (share < 1) typing = requestAnimationFrame(tick);
    };
    tick();
  }

  /** A field that was being typed on shows all of its text again. */
  function settle(/** @type {HTMLElement} */ holder) {
    if (holder.dataset.typed === undefined) return;
    delete holder.dataset.typed;
    holder.textContent = holder.textContent;
  }

  /* ---- The person's hand: the strip -------------------------------------------------------------------- */

  /** @param {Event} event @returns {{li: HTMLElement, n: number, id: string} | null} the thumbnail an event is on: its slide's number and id */
  function thumbOf(event) {
    const li = /** @type {HTMLElement | null} */ (/** @type {Element} */ (event.target).closest(".slides-thumb[data-n]"));
    return li ? { li, n: Number(li.dataset.n), id: String(li.dataset.id) } : null;
  }

  /**
   * Brings a slide into the main view. For a person looking round the deck it is the deck's front here too,
   * as a sheet or a file of their own is: whoever holds the deck then knows their place, and can keep it in
   * front of them or put the big screen's back.
   *
   * @param {number} n
   */
  function bring(n) {
    viewing = n;
    const was = state().front;
    if (looking && hand) hand({ op: "show", slide: n });
    // A front that changed has drawn the deck already.
    if (state().front === was) draw();
  }

  /** @param {number} n */
  function show(n) {
    if (!shown) return;
    shown.select(String(n));
    bring(n);
    const li = thumb(n);
    if (li) follow(li);
  }

  /** @param {MouseEvent} event */
  function onPick(event) {
    const on = thumbOf(event);
    if (!(interactive || looking) || !on || !hand) return;
    if (swallow) {
      swallow = false;
      return;
    }
    if (/** @type {Element} */ (event.target).closest(".slides-drop")) {
      if (interactive) hand({ op: "delete_slide", slide: on.n, meant: on.id });
    } else show(on.n);
  }

  /** @param {KeyboardEvent} event */
  function onThumbKey(event) {
    const on = thumbOf(event);
    if (!(interactive || looking) || !on || !hand) return;
    const total = state().slides.length;
    const step = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    // Looking round the deck goes from slide to slide; moving and deleting slides is editing it.
    if (!interactive && (!step || event.altKey)) return;
    if (step) {
      const to = on.n + step;
      if (to < 1 || to > total) return;
      event.preventDefault();
      if (event.altKey) hand({ op: "move_slide", slide: on.n, meant: on.id, to });
      else show(to);
      focusThumb(to);
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      hand({ op: "delete_slide", slide: on.n, meant: on.id });
      focusThumb(Math.min(on.n, state().slides.length));
    }
  }

  /** @param {number} n */
  function focusThumb(n) {
    const li = thumb(n);
    if (li) /** @type {HTMLElement} */ (li.children[1]).focus();
  }

  /** @param {PointerEvent} event */
  function onDragStart(event) {
    const on = thumbOf(event);
    if (!interactive || !on || event.button !== 0 || /** @type {Element} */ (event.target).closest(".slides-drop")) return;
    const next = /** @type {HTMLElement | null} */ (on.li.nextElementSibling ?? on.li.previousElementSibling);
    drag = { li: on.li, id: on.id, from: on.n, to: on.n, y: event.clientY, moved: false, step: next ? Math.abs(next.offsetTop - on.li.offsetTop) : 0 };
    document.addEventListener("pointermove", onDragMove);
    document.addEventListener("pointerup", onDragEnd);
    document.addEventListener("pointercancel", endDrag);
  }

  /** @param {PointerEvent} event */
  function onDragMove(event) {
    if (!drag) return;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.abs(dy) < 5) return;
    drag.moved = true;
    const total = state().slides.length;
    drag.to = drag.step ? Math.min(total, Math.max(1, drag.from + Math.round(dy / drag.step))) : drag.from;
    drag.li.classList.add("slides-dragging");
    drag.li.style.transform = `translateY(${dy}px)`;
    // The thumbnails between where it was and where it would land make room.
    for (const li of /** @type {HTMLElement[]} */ ([...list.querySelectorAll(".slides-thumb[data-n]")])) {
      if (li === drag.li) continue;
      const n = Number(li.dataset.n);
      const shift = n > drag.from && n <= drag.to ? -drag.step : n < drag.from && n >= drag.to ? drag.step : 0;
      li.style.transform = shift ? `translateY(${shift}px)` : "";
    }
  }

  function onDragEnd() {
    const done = drag;
    endDrag();
    if (!done || !done.moved) return;
    swallow = true;
    setTimeout(() => {
      swallow = false;
    }, 0);
    if (done.to === done.from || !hand) return;
    // The slide is moved as many places as it was dragged, from where it stands now: slides may have come
    // and gone before it since it was picked up.
    const slides = state().slides;
    const at = slides.findIndex((slide) => slide.id === done.id) + 1;
    const to = Math.min(slides.length, Math.max(1, at + done.to - done.from));
    if (!at || to === at) return;
    dropped = true;
    hand({ op: "move_slide", slide: at, meant: done.id, to });
    dropped = false;
  }

  function endDrag() {
    document.removeEventListener("pointermove", onDragMove);
    document.removeEventListener("pointerup", onDragEnd);
    document.removeEventListener("pointercancel", endDrag);
    if (drag && drag.moved) {
      list.classList.add("slides-settled");
      requestAnimationFrame(() => list.classList.remove("slides-settled"));
    }
    for (const li of /** @type {HTMLElement[]} */ ([...list.children])) {
      li.style.transform = "";
      li.classList.remove("slides-dragging");
    }
    drag = null;
  }

  /* ---- The person's hand: text on the slide ------------------------------------------------------------ */

  /** @param {HTMLElement} field @param {string} label @param {string} hint */
  function editable(field, label, hint) {
    field.setAttribute("contenteditable", "plaintext-only");
    if (field.contentEditable !== "plaintext-only") field.setAttribute("contenteditable", "true");
    field.setAttribute("role", "textbox");
    field.setAttribute("aria-label", label);
    field.setAttribute("spellcheck", "false");
    field.dataset.hint = hint;
  }

  /**
   * The field a node is in: which part of the slide in front it is, which line of a list, and its ref.
   *
   * @param {EventTarget | null} node
   * @returns {{field: HTMLElement, part: string, index: number | null, ref: Ref} | null}
   */
  function fieldOf(node) {
    const field = node instanceof Element ? /** @type {HTMLElement | null} */ (node.closest("[contenteditable]")) : null;
    const holder = field ? /** @type {HTMLElement | null} */ (field.closest("[data-part]")) : null;
    if (!field || !holder || !frame.contains(field)) return null;
    const part = String(holder.dataset.part);
    const index = holder.dataset.index ? Number(holder.dataset.index) : null;
    return { field, part, index, ref: refOf(viewing, part, index) };
  }

  /** Whether a field of the slide in front is the one the person is typing in. */
  function inHand(/** @type {{part: string, index: number | null}} */ on) {
    return Boolean(editing) && editing.id === frame.dataset.id && editing.part === on.part && editing.index === on.index;
  }

  /** @param {FocusEvent} event */
  function onFocus(event) {
    const on = fieldOf(event.target);
    if (!on || !shown) return;
    settle(on.field);
    editing = { id: String(frame.dataset.id), part: on.part, index: on.index, was: textAt(parseRef(on.ref)) };
    shown.select(on.ref);
  }

  /** @param {FocusEvent} event */
  function onBlur(event) {
    if (redrawing) return;
    const on = fieldOf(event.target);
    if (!on || !editing || !inHand(on)) return;
    const edit = editing;
    const text = clean(on.field.textContent);
    editing = null;
    // Committed after the focus has landed, so the field the person went to is the one kept through the redraw.
    if (text !== edit.was) setTimeout(() => commit(edit, text), 0);
  }

  /** @param {KeyboardEvent} event */
  function onEditKey(event) {
    const on = fieldOf(event.target);
    if (!on || event.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      on.field.textContent = editing ? editing.was : on.field.textContent;
      on.field.blur();
    } else if (event.key === "Enter") {
      event.preventDefault();
      const text = clean(on.field.textContent);
      const edit = inHand(on) ? editing : null;
      const changed = edit && text !== edit.was;
      editing = null;
      if (on.index !== null) {
        // In a list, Enter goes on to the next line: the one below, or a new one.
        if (changed) commit(edit, text);
        const next = frame.querySelector(`[data-part="${on.part}"][data-index="${text ? on.index + 1 : on.index}"] [contenteditable]`);
        if (next) /** @type {HTMLElement} */ (next).focus();
      } else {
        on.field.blur();
        if (changed) commit(edit, text);
      }
    }
  }

  /** @param {ClipboardEvent} event */
  function onPaste(event) {
    if (!fieldOf(event.target) || !event.clipboardData) return;
    event.preventDefault();
    document.execCommand("insertText", false, clean(event.clipboardData.getData("text/plain")));
  }

  /** @param {InputEvent} event */
  function onBeforeInput(event) {
    if (fieldOf(event.target) && (event.inputType === "insertParagraph" || event.inputType === "insertLineBreak")) event.preventDefault();
  }

  /**
   * Makes the person's text the deck's, through the hand. The change says which slide it means by the
   * slide's id as well as its number: the slide may stand elsewhere by now, here or where the change is made.
   *
   * @param {{id: string, part: string, index: number | null}} edit the field the text was typed in
   * @param {string} text
   */
  function commit(edit, text) {
    if (!hand || !shown) return;
    const slides = state().slides;
    const n = slides.findIndex((slide) => slide.id === edit.id) + 1;
    // Its slide is gone: there is nothing left to set, and the person is told where their words went.
    if (!n) {
      say(GONE);
      return;
    }
    /** @type {unknown} */
    let value = text;
    if (edit.index !== null) {
      const lines = slides[n - 1][/** @type {"bullets" | "right"} */ (edit.part)].slice();
      if (edit.index > lines.length) {
        if (text) lines.push(text);
      } else if (text) lines[edit.index - 1] = text;
      else lines.splice(edit.index - 1, 1);
      value = lines;
    }
    const inFront = frame.dataset.id;
    committing = { part: edit.part, index: edit.index !== null && !text ? edit.index : 0 };
    try {
      const made = hand({ op: "set_slide", slide: n, meant: edit.id, [edit.part]: value });
      // The slide went as the words were handed over: they were set on nothing.
      if (made && !made.ok && !state().slides.some((slide) => slide.id === edit.id)) say(GONE);
      // The deck brings a slide that is changed in front. One changed after the person has gone on to
      // another slide does not take them back to it.
      const stays = inFront === edit.id ? 0 : state().slides.findIndex((slide) => slide.id === inFront) + 1;
      // Whatever came of the change, the field shows what the deck now holds.
      face = { key: "", n: 0 };
      if (stays && stays !== viewing) bring(stays);
      else draw();
    } finally {
      committing = null;
    }
  }

  /**
   * What the person has typed so far in a field of the slide in front and where their caret is, to put back
   * when the slide is drawn again. `typed` is whether the text is theirs: a field they only stand in shows
   * the deck's own text, as it changes.
   */
  function holdEdit() {
    const on = fieldOf(document.activeElement);
    if (!on) return null;
    const selection = document.getSelection();
    const inside = selection && selection.rangeCount && on.field.contains(selection.anchorNode);
    const text = on.field.textContent ?? "";
    const edit = inHand(on) ? editing : null;
    return { id: frame.dataset.id, part: on.part, index: on.index, text, edit, typed: Boolean(edit) && text !== edit.was, from: inside ? selection.anchorOffset : -1, to: inside ? selection.focusOffset : -1 };
  }

  /**
   * Puts the person back in the field they were in once the slide in front is drawn again, with the text
   * they had typed and their caret. Where that field is not there any more (its slide has left the front, or
   * does not show it), what they had typed is handed over as it stands, to the slide it was typed on.
   *
   * @param {ReturnType<typeof holdEdit>} held
   * @param {{part: string, index: number} | null} own the person's own edit made this redraw: the deck's text is theirs already
   */
  function restoreEdit(held, own) {
    if (!held) return;
    let index = held.index;
    // A line above the caret's was removed: the caret's line is one up now.
    if (own && own.index && held.part === own.part && index !== null && index > own.index) index -= 1;
    const el = interactive && frame.dataset.id === held.id ? target(parseRef(refOf(viewing, held.part, index))) : null;
    const field = el && el !== frame ? /** @type {HTMLElement | null} */ (el.matches("[contenteditable]") ? el : el.querySelector("[contenteditable]")) : null;
    if (!field) {
      const edit = held.edit;
      if (edit && editing === edit) editing = null;
      if (edit && held.typed && interactive) setTimeout(() => commit(edit, clean(held.text)), 0);
      return;
    }
    if (!own && held.typed) field.textContent = held.text;
    field.focus();
    const node = field.firstChild;
    const selection = document.getSelection();
    if (node && selection && held.from >= 0) {
      const size = (node.textContent ?? "").length;
      selection.setBaseAndExtent(node, Math.min(held.from, size), node, Math.min(held.to, size));
    }
  }

  /* ---- Small things -------------------------------------------------------------------------------------- */

  /** Says a thing to the person in a line of the view's own, for a few seconds. */
  function say(/** @type {string} */ words) {
    clearTimeout(saying);
    says.textContent = words;
    says.hidden = false;
    saying = setTimeout(() => {
      says.hidden = true;
    }, SAID);
  }

  /** Whether motion should be skipped. */
  function still() {
    return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  /** The tokens' own duration and curve, for moves made from here. */
  function motion() {
    const css = getComputedStyle(root);
    return { dur: parseFloat(css.getPropertyValue("--dur")) || 180, ease: css.getPropertyValue("--ease").trim() || "ease" };
  }
}

/**
 * A field's ref: the part of a slide it is, and which line of a list.
 *
 * @param {number} n the slide's number
 * @param {string} part
 * @param {number | null} index
 * @returns {Ref}
 */
function refOf(n, part, index) {
  return `${n}#${part}${index === null ? "" : `.${index}`}`;
}

/**
 * What a field of a slide is called, for someone who cannot see it.
 *
 * @param {number} n the slide's number
 * @param {string} part
 * @param {number | null} index
 */
function nameOf(n, part, index) {
  if (part === "image") return `Slide ${n} picture`;
  return index === null ? `Slide ${n} ${part}` : `Slide ${n}, ${part === "right" ? "right column, " : ""}line ${index}`;
}

/**
 * An element's box in an ancestor's own pixels, from layout alone, so that it is the same whether or not
 * the canvas is turned in 3D.
 *
 * @param {HTMLElement} el
 * @param {HTMLElement} within
 * @returns {{x: number, y: number, w: number, h: number} | null}
 */
function boxIn(el, within) {
  if (!within.contains(el) || !el.offsetWidth) return null;
  const a = placeOf(el);
  const b = placeOf(within);
  return { x: a.x - b.x - within.clientLeft, y: a.y - b.y - within.clientTop, w: el.offsetWidth, h: el.offsetHeight };
}

/** Where an element's corner is on the page as laid out: offsets summed up the tree, less what its ancestors have scrolled. */
function placeOf(/** @type {HTMLElement} */ el) {
  let x = 0;
  let y = 0;
  for (let at = /** @type {HTMLElement | null} */ (el); at; at = /** @type {HTMLElement | null} */ (at.offsetParent)) {
    x += at.offsetLeft + (at === el ? 0 : at.clientLeft);
    y += at.offsetTop + (at === el ? 0 : at.clientTop);
  }
  for (let up = el.parentElement; up; up = up.parentElement) {
    x -= up.scrollLeft;
    y -= up.scrollTop;
  }
  return { x, y };
}

/**
 * @param {string} tag
 * @param {Record<string, string>} [attrs]
 * @param {...(Node | string)} children
 * @returns {HTMLElement}
 */
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  el.append(...children);
  return el;
}

/** A small line drawing, in the colour of the text around it. */
function glyph(/** @type {string} */ name, /** @type {readonly (readonly [string, Record<string, string>])[]} */ shapes) {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", name);
  svg.setAttribute("viewBox", "0 0 48 36");
  svg.setAttribute("aria-hidden", "true");
  for (const [tag, attrs] of shapes) {
    const shape = document.createElementNS(SVG, tag);
    for (const [key, value] of Object.entries(attrs)) shape.setAttribute(key, value);
    svg.append(shape);
  }
  return svg;
}

/** @param {number} length @param {number[]} steps @returns {string} which size class a text of this length is in, from 1 */
function bucket(length, steps) {
  let at = 1;
  for (const step of steps) if (length > step) at += 1;
  return String(at);
}

/** @param {string | null} text what the person typed, as one line */
function clean(text) {
  return String(text ?? "").replace(/\s+/g, " ").trim();
}
