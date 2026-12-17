/**
 * The deck: a list of slides, each a layout and its fields, and the changes it takes. No DOM.
 *
 * Nothing on a slide is placed by coordinates: the layout places it. A picture is a placeholder that
 * holds a few words on what it should show.
 *
 * The ops (`apply`):
 *   {op: "set_slide", slide, meant?, insert?, id?, layout?, title?, subtitle?, bullets?, right?, image?, notes?}
 *   {op: "move_slide", slide, meant?, to}
 *   {op: "delete_slide", slide, meant?}
 *   {op: "duplicate_slide", slide, id?}
 *   {op: "set_theme", theme}
 *   {op: "show", slide}          which slide is in front; not an undo step
 *   {op: "restore", deck}        the whole deck at once; what an undo's beat carries
 *
 * A slide's number is where it stands, and changes as slides come and go before it. A change by hand to a
 * slide that is there (`set_slide`, `move_slide`, `delete_slide`) says which slide it means as well, by the
 * slide's id: `meant`. Such a change is made on that slide wherever it stands by now, whatever number came
 * with it, and is refused when the slide is gone. A change with no `meant` goes by its number alone.
 *
 * The refs: "3" a slide, "3#title", "3#subtitle", "3#bullets", "3#bullets.2" (the second line),
 * "3#right", "3#right.1", "3#image", "3#notes", "3#thumb" (its place in the strip), and "deck".
 */

/** @typedef {import("../contract.js").Instrument} Instrument */
/** @typedef {import("../contract.js").Op} Op */
/** @typedef {import("../contract.js").OpResult} OpResult */
/** @typedef {import("../contract.js").Beat} Beat */
/** @typedef {import("../contract.js").Ref} Ref */
/** @typedef {import("../contract.js").Actor} Actor */

/**
 * @typedef {object} Slide
 * @property {string} id stays with the slide when it moves
 * @property {string} layout one of LAYOUTS
 * @property {string} title
 * @property {string} subtitle
 * @property {readonly string[]} bullets
 * @property {readonly string[]} right the second column's lines
 * @property {string} image what the picture placeholder should show; empty for none
 * @property {string} notes speaker notes, not drawn on the slide
 */

/**
 * @typedef {object} Deck
 * @property {1} v
 * @property {string} theme one of THEMES
 * @property {number} front the number of the slide in front, from 1; 0 when the deck is empty
 * @property {readonly Slide[]} slides
 * @property {number} [numbered] the highest number the deck's own count of ids has reached (`s7`), kept
 *   while it is above every id the deck holds. A new slide is numbered past it, so that the id of a slide
 *   that was deleted is not given to another: a change that names the deleted one never finds a newer slide
 */

export const LAYOUTS = Object.freeze(["title", "bullets", "two_columns", "section", "quote", "big_number", "picture", "blank"]);
export const THEMES = Object.freeze(["paper", "ink", "warm", "bold"]);

/** What a person is told of a slide that was deleted while they were changing it. */
export const GONE = "That slide was deleted.";

/** How much a deck holds. */
export const LIMITS = Object.freeze({ slides: 40, lines: 6, line: 160, notes: 1000, undo: 50 });

/** The fields each layout draws. A slide keeps the others, for when its layout changes. */
export const SHOWS = Object.freeze({
  title: Object.freeze(["title", "subtitle"]),
  bullets: Object.freeze(["title", "subtitle", "bullets", "image"]),
  two_columns: Object.freeze(["title", "bullets", "right"]),
  section: Object.freeze(["title", "subtitle"]),
  quote: Object.freeze(["title", "subtitle"]),
  big_number: Object.freeze(["title", "subtitle"]),
  picture: Object.freeze(["title", "subtitle", "image"]),
  blank: Object.freeze([]),
});

/** The changes that are made to one slide that is there: the ones that may say which slide they mean by its id. */
const TO_ONE = Object.freeze(["set_slide", "move_slide", "delete_slide"]);
const TEXTS = Object.freeze(["title", "subtitle", "image", "notes"]);
const LISTS = Object.freeze(["bullets", "right"]);
const PARTS = Object.freeze(["title", "subtitle", "bullets", "right", "image", "notes", "thumb"]);

/** @type {Deck} */
const EMPTY = Object.freeze({ v: 1, theme: "paper", front: 0, slides: Object.freeze([]) });

/**
 * A ref, read. `index` counts a list's lines from 1.
 *
 * @param {unknown} ref
 * @returns {{slide: number, part: string | null, index: number | null} | {deck: true} | null}
 */
export function parseRef(ref) {
  if (typeof ref !== "string") return null;
  const text = ref.trim();
  if (text === "deck") return { deck: true };
  const match = /^(\d{1,3})(?:#([a-z]+)(?:\.(\d{1,2}))?)?$/.exec(text);
  if (!match) return null;
  const slide = Number(match[1]);
  const part = match[2] ?? null;
  const index = match[3] === undefined ? null : Number(match[3]);
  if (slide < 1) return null;
  if (part !== null && !PARTS.includes(part)) return null;
  if (index !== null && (!LISTS.includes(/** @type {string} */ (part)) || index < 1)) return null;
  return { slide, part, index };
}

/**
 * One slide as the worker reads it: a line per field that holds something.
 *
 * @param {Slide} slide
 * @param {number} n its number
 * @returns {string}
 */
export function slideText(slide, n) {
  const lines = [`slide ${n} (${slide.layout}):`];
  if (slide.title) lines.push(`title: ${slide.title}`);
  if (slide.subtitle) lines.push(`subtitle: ${slide.subtitle}`);
  if (slide.bullets.length) lines.push(`bullets: ${slide.bullets.join(" · ")}`);
  if (slide.right.length) lines.push(`right: ${slide.right.join(" · ")}`);
  if (slide.image) lines.push(`image: ${slide.image}`);
  if (slide.notes) lines.push(`notes: ${slide.notes}`);
  if (lines.length === 1) lines.push("(nothing on it yet)");
  return lines.join("\n");
}

/**
 * The deck a change made aside comes to: `after`, with the slide that was in front in `before` still in
 * front, wherever it now stands. A hand that is not at this screen does not turn this screen's slide. Where
 * that slide is gone the change's own front stands.
 */
function stay(before, after) {
  const slide = before.slides[before.front - 1];
  const at = slide ? after.slides.findIndex((each) => each.id === slide.id) : -1;
  return at < 0 || after.front === at + 1 ? after : freeze({ ...after, front: at + 1 });
}

/** @returns {Instrument} */
export function createSlides() {
  /** @type {Deck} */
  let deck = EMPTY;
  /** @type {Ref | null} */
  let selected = null;
  /** @type {{before: Deck, after: Deck, by: Actor, batch: string, did: string[]}[]} */
  let past = [];
  /** @type {typeof past} */
  let future = [];
  /** Who took each undone step back. @type {WeakMap<object, "user" | "persona">} */
  const tookBack = new WeakMap();
  let solo = 0;
  /**
   * The highest number this model's count of slide ids has reached, whatever deck it holds now. An undo puts
   * back a deck that never heard of a slide added since: the id of that slide is not given to another, so a
   * change that names it finds no newer slide. It is kept beside the deck and not in the deck's text, which
   * an undo leaves exactly as it was; a deck read from text starts the count from the text.
   */
  let reached = 0;
  /** @type {Set<(event: {by: Actor, batch: string, changed: Ref[]}) => void>} */
  const listeners = new Set();

  /** @param {Actor} by @param {string} batch @param {Ref[]} changed */
  const tell = (by, batch, changed) => {
    for (const listener of [...listeners]) listener({ by, batch, changed });
  };

  /** @param {number} steps */
  const count = (steps) => (Number.isInteger(steps) && /** @type {number} */ (steps) > 0 ? Math.min(/** @type {number} */ (steps), LIMITS.undo) : 1);

  return {
    id: "slides",

    state: () => deck,

    /**
     * The deck's places: each thing a person or a call sets, under a name of its own. Each field of each
     * slide and the number it stands at, the slide told by its id so that it is the same place wherever it
     * stands; the theme. Which slide is in front says where someone is looking: it is not a place.
     *
     * @returns {Record<string, string | number>}
     */
    places() {
      /** @type {Record<string, string | number>} */
      const found = { theme: deck.theme };
      deck.slides.forEach((slide, at) => {
        found[`${slide.id}#number`] = at + 1;
        for (const name of ["layout", ...TEXTS]) found[`${slide.id}#${name}`] = slide[name];
        for (const name of LISTS) found[`${slide.id}#${name}`] = slide[name].join("\n");
      });
      return found;
    },

    /**
     * A place in a worker's words: the slide by the number it stands at now, as the tools take it.
     * @param {string} place a name from `places`
     * @returns {string}
     */
    named(place) {
      if (place === "theme") return "the theme";
      const [id, field] = place.split("#");
      const at = deck.slides.findIndex((slide) => slide.id === id);
      if (at < 0) return "a slide that is gone";
      return field === "number" ? `where slide ${at + 1} stands in the deck` : `slide ${at + 1}'s ${field}`;
    },

    apply(op, how = {}) {
      const by = how.by === "user" ? "user" : "persona";
      const result = change(deck, op, reached);
      if (!result.ok || result.deck === deck) return answer(result);
      const before = deck;
      deck = how.aside === true ? stay(before, result.deck) : result.deck;
      reached = Math.max(reached, deck.numbered ?? 0, counted(deck.slides));
      const batch = typeof how.batch === "string" && how.batch ? how.batch : `solo-${++solo}`;
      if (result.step) {
        const newest = past[past.length - 1];
        if (newest && newest.batch === batch && newest.by === by) {
          newest.after = deck;
          newest.did.push(result.did);
        } else {
          past.push({ before, after: deck, by, batch, did: [result.did] });
          if (past.length > LIMITS.undo) past.shift();
        }
        future = [];
      }
      tell(by, batch, result.changed);
      return answer(result);
    },

    snapshot(how = {}) {
      const max = Number.isFinite(how.max) && /** @type {number} */ (how.max) > 0 ? Math.floor(/** @type {number} */ (how.max)) : 6000;
      const text = how.detail === "full" ? full(deck, selection(), how.target, max) : outline(deck, selection(), how.target, max);
      return text.length > max ? `${text.slice(0, Math.max(0, max - 1))}…` : text;
    },

    brief(max = 300) {
      return brief(deck, selection(), Number.isFinite(max) && max > 0 ? Math.floor(max) : 300);
    },

    tell(ref, how) {
      return tellOf(deck, ref, how ?? {});
    },

    words() {
      const seen = new Set();
      for (const slide of deck.slides) {
        for (const text of [slide.title, slide.subtitle, slide.image, slide.notes, ...slide.bullets, ...slide.right]) {
          for (const word of wordsOf(text)) seen.add(word);
        }
      }
      return [...seen];
    },

    selection,

    select(ref) {
      selected = ref === null || !parseRef(ref) ? null : String(ref).trim();
    },

    undo(steps = 1, how = {}) {
      const by = how.by === "user" ? "user" : "persona";
      if (!past.length) return refusal("Nothing to undo on slides: no change is left to take back.");
      const wanted = count(steps);
      const before = deck;
      /** @type {typeof past} */
      const undone = [];
      while (undone.length < wanted && past.length) {
        const step = past[past.length - 1];
        if (by === "persona" && step.by === "user") break;
        past.pop();
        future.push(step);
        tookBack.set(step, by);
        deck = step.before;
        undone.push(step);
      }
      if (!undone.length) return refusal("The user changed this by hand after you. Ask before undoing their edit.");
      if (how.aside === true) deck = stay(before, deck);
      const warnings = [];
      if (undone.length < wanted && past.length) warnings.push(`Stopped after ${undone.length}: the change before that is the user's own.`);
      else if (undone.length < wanted) warnings.push(`Only ${undone.length} to undo.`);
      const changed = differing(before, deck);
      tell(by, undone[0].batch, changed);
      return {
        ok: true,
        said: `Undid ${requests(undone.length)} on slides: ${stepWords(undone[0])}. ${holding(deck)}`,
        steps: undone.length,
        requests: undone.map((step) => ({ by: step.by, batch: step.batch })),
        warnings,
        changed,
        beats: [reload(deck, "Undoing")],
      };
    },

    redo(steps = 1, how = {}) {
      const by = how.by === "user" ? "user" : "persona";
      if (!future.length) return refusal("Nothing to redo on slides: nothing was undone.");
      // What the person took back by hand is theirs to put back.
      const theirs = () => by === "persona" && tookBack.get(future[future.length - 1]) === "user";
      if (theirs()) return refusal("The user took that back by hand. Ask before putting it back.");
      const wanted = count(steps);
      const before = deck;
      /** @type {typeof past} */
      const redone = [];
      while (redone.length < wanted && future.length && !theirs()) {
        const step = /** @type {typeof past[number]} */ (future.pop());
        past.push(step);
        deck = step.after;
        redone.push(step);
      }
      if (how.aside === true) deck = stay(before, deck);
      const changed = differing(before, deck);
      const newest = redone[redone.length - 1];
      tell(newest.by, newest.batch, changed);
      return {
        ok: true,
        said: `Put back ${requests(redone.length)} on slides: ${stepWords(newest)}. ${holding(deck)}`,
        steps: redone.length,
        warnings: redone.length < wanted ? [future.length ? "Stopped at what the user took back by hand: ask before putting it back." : `Only ${redone.length} to put back.`] : [],
        changed,
        beats: [reload(deck, "Putting it back")],
      };
    },

    serialize: () => JSON.stringify(deck),

    restore(text) {
      let value;
      try {
        value = JSON.parse(String(text));
      } catch {
        return refusal("That is not a saved deck: the text is not JSON.");
      }
      const read = readDeck(value);
      if ("error" in read) return refusal(read.error);
      deck = read.deck;
      reached = Math.max(deck.numbered ?? 0, counted(deck.slides));
      past = [];
      future = [];
      selected = null;
      tell("user", "restore", ["deck"]);
      return { ok: true, said: `Restored the deck. ${holding(deck)}`, warnings: [], changed: ["deck"], beats: [] };
    },

    on(type, fn) {
      if (type !== "change" || typeof fn !== "function") return () => {};
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };

  /** The person's selection, while the place it names is still there. */
  function selection() {
    const at = parseRef(selected);
    if (!at || "deck" in at) return null;
    const slide = deck.slides[at.slide - 1];
    if (!slide) return null;
    if (at.index !== null && at.index > slide[/** @type {"bullets" | "right"} */ (at.part)].length) return null;
    return selected;
  }
}

/* ---- Changes ---------------------------------------------------------------------------------------- */

/**
 * @typedef {object} Change what an op comes to, before the instrument records it
 * @property {boolean} ok
 * @property {Deck} deck the deck afterwards; the same object when nothing changed
 * @property {boolean} step whether it is something undo takes back
 * @property {string} did the change in a few words, for the line an undo says: "moved slide 5 to 2"
 * @property {string} said
 * @property {string[]} warnings
 * @property {Ref[]} changed
 * @property {Beat[]} beats
 * @property {string} [why]
 */

/** @param {Change} change @returns {OpResult} */
function answer(change) {
  /** @type {OpResult} */
  const result = { ok: change.ok, said: change.said, warnings: change.warnings, changed: change.changed, beats: change.beats };
  if (change.why) result.why = change.why;
  return result;
}

/** @param {string} why @returns {OpResult} */
function refusal(why) {
  return { ok: false, said: why.split("\n")[0], warnings: [], changed: [], beats: [], why };
}

/**
 * @param {Deck} deck
 * @param {unknown} op
 * @param {number} [reached] how far the count of ids has gone beyond what the deck itself says: a new slide is numbered past it
 * @returns {Change}
 */
function change(deck, op, reached = 0) {
  /** @param {string} why @returns {Change} */
  const refuse = (why) => ({ ok: false, deck, step: false, did: "", said: why.split("\n")[0], warnings: [], changed: [], beats: [], why });
  /** @param {string} said @param {string[]} [warnings] @returns {Change} */
  const same = (said, warnings = []) => ({ ok: true, deck, step: false, did: "", said, warnings, changed: [], beats: [] });

  if (!op || typeof op !== "object" || Array.isArray(op)) return refuse("A change to slides is an object with an op.");
  let o = /** @type {Record<string, unknown>} */ (op);
  const total = deck.slides.length;
  const has = total ? `the deck has ${total}` : "the deck is empty";
  /** The deck as a new slide's id is counted from. */
  const counting = { slides: deck.slides, numbered: Math.max(deck.numbered ?? 0, reached) };

  // A change that says which slide it means is made on that slide, where it stands now. It is never a new slide.
  const byId = o.meant !== undefined && TO_ONE.includes(/** @type {string} */ (o.op));
  if (byId) {
    const at = deck.slides.findIndex((slide) => slide.id === o.meant);
    if (at < 0) return refuse(GONE);
    o = { ...o, slide: at + 1, insert: false };
  }

  /** A slide number that names a slide that is there, or the refusal. */
  const existing = (/** @type {unknown} */ value, /** @type {string} */ name) => {
    const n = whole(value);
    if (n === null || n < 1) return { error: `${name} is a slide's number, from 1.` };
    if (n > total) return { error: `No slide ${n}: ${has}.` };
    return { n };
  };

  switch (o.op) {
    case "set_slide": {
      const n = whole(o.slide);
      if (n === null || n < 1 || n > LIMITS.slides) return refuse(`slide is a whole number from 1 to ${LIMITS.slides}.`);
      const insert = o.insert === true;
      if (n > total + 1) return refuse(`No slide ${n} yet: ${has}. Use ${total + 1} to add one.`);
      const adding = insert || n === total + 1;
      if (adding && total >= LIMITS.slides) return refuse(`The deck is full at ${LIMITS.slides} slides. Delete one first.`);

      /** @type {string[]} */
      const warnings = [];
      const given = readFields(o, warnings);
      if ("error" in given) return refuse(given.error);
      const old = adding ? null : deck.slides[n - 1];
      /** @type {Slide} */
      const slide = make({
        ...(old ?? BLANK),
        ...given.fields,
        id: old ? old.id : freeId(counting, o.id),
        layout: given.fields.layout ?? (old ? old.layout : guessLayout(n, given.fields)),
      });
      for (const field of Object.keys(given.fields)) {
        if (field === "layout" || field === "notes") continue;
        const value = slide[/** @type {keyof Slide} */ (field)];
        if (value.length && !SHOWS[slide.layout].includes(field)) warnings.push(`${field} is kept but ${slide.layout} does not show it.`);
      }

      // Lines left out for the limit are said first: the slide is not like what was sent.
      const kept = given.over.map((name) => `its first ${LIMITS.lines} ${name === "right" ? "lines on the right" : "bullets"}`).join(" and ");
      if (old && alike(old, slide)) return same(kept ? `Slide ${n} keeps ${kept}, the most a slide holds; nothing changed.` : `Slide ${n} is already like that; nothing changed.`, warnings);
      if (insert && deck.slides[n - 1] && holds(slide) && alike(deck.slides[n - 1], slide)) {
        return same(`Slide ${n} is already that slide; nothing inserted.`, warnings);
      }

      const slides = deck.slides.slice();
      if (adding) slides.splice(n - 1, 0, slide);
      else slides[n - 1] = slide;
      const next = freeze({ ...deck, slides, front: n }, deck);
      const moved = insert && n <= total ? `; slides ${span(n, total)} moved down one` : "";
      const verb = insert ? "Inserted" : adding ? "Added" : "Set";
      return {
        ok: true,
        deck: next,
        step: true,
        did: `${verb.toLowerCase()} slide ${n}`,
        said: `${verb} slide ${n} (${slide.layout}): ${summary(slide)}${moved}.`,
        warnings,
        changed: old ? partsChanged(n, old, slide) : numbers(n, insert ? slides.length : n),
        beats: slideBeats(n, old, slide, insert),
      };
    }

    case "move_slide": {
      const from = existing(o.slide, "slide");
      if ("error" in from) return refuse(from.error);
      // The deck may have grown shorter since a hand chose the place: a place past its end is its end.
      const to = existing(byId && /** @type {number} */ (whole(o.to)) > total ? total : o.to, "to");
      if ("error" in to) return refuse(to.error);
      if (from.n === to.n) return same(`Slide ${from.n} is already at ${to.n}; nothing moved.`);
      const slides = deck.slides.slice();
      const [slide] = slides.splice(from.n - 1, 1);
      slides.splice(to.n - 1, 0, slide);
      return {
        ok: true,
        deck: freeze({ ...deck, slides, front: to.n }, deck),
        step: true,
        did: `moved slide ${from.n} to ${to.n}`,
        said: `Moved slide ${from.n} to ${to.n}.`,
        warnings: [],
        changed: numbers(Math.min(from.n, to.n), Math.max(from.n, to.n)),
        beats: [{ op: { op: "move_slide", slide: from.n, to: to.n }, ref: `${to.n}#thumb`, kind: "move", weight: 6, label: `Moving slide ${from.n} to ${to.n}` }],
      };
    }

    case "delete_slide": {
      const at = existing(o.slide, "slide");
      if ("error" in at) return refuse(at.error);
      const gone = deck.slides[at.n - 1];
      const slides = deck.slides.filter((_, i) => i !== at.n - 1);
      const front = deck.front > at.n ? deck.front - 1 : Math.min(deck.front, slides.length);
      const next = freeze({ ...deck, slides, front }, deck);
      return {
        ok: true,
        deck: next,
        step: true,
        did: `deleted slide ${at.n}`,
        said: `Deleted slide ${at.n}${gone.title ? ` (${quoted(gone.title, 40)})` : ""}. ${holding(next)}`,
        warnings: [],
        changed: slides.length >= at.n ? numbers(at.n, slides.length) : ["deck"],
        beats: [{ op: { op: "delete_slide", slide: at.n }, ref: `${at.n}#thumb`, kind: "remove", weight: 4, label: `Deleting slide ${at.n}` }],
      };
    }

    case "duplicate_slide": {
      const at = existing(o.slide, "slide");
      if ("error" in at) return refuse(at.error);
      if (total >= LIMITS.slides) return refuse(`The deck is full at ${LIMITS.slides} slides. Delete one first.`);
      const id = freeId(counting, o.id);
      const slides = deck.slides.slice();
      slides.splice(at.n, 0, make({ ...deck.slides[at.n - 1], id }));
      return {
        ok: true,
        deck: freeze({ ...deck, slides, front: at.n + 1 }, deck),
        step: true,
        did: `duplicated slide ${at.n}`,
        said: `Duplicated slide ${at.n} as slide ${at.n + 1}.`,
        warnings: [],
        changed: numbers(at.n + 1, slides.length),
        beats: [{ op: { op: "duplicate_slide", slide: at.n, id }, ref: `${at.n + 1}#thumb`, kind: "place", weight: 6, label: `Copying slide ${at.n}` }],
      };
    }

    case "set_theme": {
      if (typeof o.theme !== "string" || !THEMES.includes(o.theme)) return refuse(`theme is one of: ${THEMES.join(", ")}.`);
      if (o.theme === deck.theme) return same(`The theme is already ${o.theme}; nothing changed.`);
      return {
        ok: true,
        deck: freeze({ ...deck, theme: o.theme }, deck),
        step: true,
        did: `set the theme to ${o.theme}`,
        said: `Set the theme to ${o.theme}.`,
        warnings: [],
        changed: ["deck"],
        beats: [{ op: { op: "set_theme", theme: o.theme }, ref: "deck", kind: "style", weight: 6, label: `Setting the theme to ${o.theme}` }],
      };
    }

    case "show": {
      const at = existing(o.slide, "slide");
      if ("error" in at) return refuse(at.error);
      if (deck.front === at.n) return same(`Slide ${at.n} is in front.`);
      return {
        ok: true,
        deck: freeze({ ...deck, front: at.n }, deck),
        step: false,
        did: "",
        said: `Showing slide ${at.n}.`,
        warnings: [],
        changed: [String(at.n)],
        beats: [{ op: { op: "show", slide: at.n }, ref: String(at.n), kind: "aim", weight: 2, label: `Showing slide ${at.n}` }],
      };
    }

    case "restore": {
      const read = readDeck(o.deck);
      if ("error" in read) return refuse(read.error);
      if (JSON.stringify(read.deck) === JSON.stringify(deck)) return same("The deck is already like that; nothing changed.");
      return {
        ok: true,
        deck: read.deck,
        step: true,
        did: "put the deck back",
        said: `Put the deck back. ${holding(read.deck)}`,
        warnings: [],
        changed: differing(deck, read.deck),
        beats: [reload(read.deck, "Putting the deck back")],
      };
    }

    default:
      return refuse(`slides has no op ${quoted(String(o.op), 24)}.`);
  }
}

/** @type {Omit<Slide, "id" | "layout">} */
const BLANK = Object.freeze({ title: "", subtitle: "", bullets: Object.freeze([]), right: Object.freeze([]), image: "", notes: "" });

/** A slide with its fields in one order, so two decks that hold the same things are the same text. */
function make(/** @type {Slide} */ s) {
  return Object.freeze({ id: s.id, layout: s.layout, title: s.title, subtitle: s.subtitle, bullets: s.bullets, right: s.right, image: s.image, notes: s.notes });
}

/**
 * The fields an op gives, cleaned: text trimmed and cut to length, lists cut to their limit.
 *
 * @param {Record<string, unknown>} o
 * @param {string[]} warnings added to when something was cut
 * @returns {{fields: Partial<Slide>, over: string[]} | {error: string}} `over` names the lists that held more lines than a slide does
 */
function readFields(o, warnings) {
  /** @type {Record<string, unknown>} */
  const fields = {};
  /** @type {string[]} */
  const over = [];
  if (o.layout !== undefined && o.layout !== null) {
    if (typeof o.layout !== "string" || !LAYOUTS.includes(o.layout)) return { error: `That is not a layout. The layouts are:\n${LAYOUTS.join(", ")}.` };
    fields.layout = o.layout;
  }
  for (const name of TEXTS) {
    const value = o[name];
    if (value === undefined || value === null) continue;
    if (typeof value !== "string" && typeof value !== "number") return { error: `${name} is text.` };
    const limit = name === "notes" ? LIMITS.notes : LIMITS.line;
    const text = name === "notes" ? String(value).replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim() : oneLine(value);
    if (text.length > limit) warnings.push(`${name} was cut to ${limit} characters.`);
    fields[name] = cut(text, limit);
  }
  for (const name of LISTS) {
    const value = o[name];
    if (value === undefined || value === null) continue;
    if (!Array.isArray(value) || value.some((line) => typeof line !== "string" && typeof line !== "number")) {
      return { error: `${name} is a list of short lines of text.` };
    }
    const lines = value.map(unmarked).filter(Boolean);
    if (lines.length > LIMITS.lines) {
      warnings.push(`${name}: kept the first ${LIMITS.lines} of ${lines.length} lines.`);
      over.push(name);
    }
    if (lines.some((line) => line.length > LIMITS.line)) warnings.push(`${name}: lines were cut to ${LIMITS.line} characters.`);
    fields[name] = Object.freeze(lines.slice(0, LIMITS.lines).map((line) => cut(line, LIMITS.line)));
  }
  return { fields: /** @type {Partial<Slide>} */ (fields), over };
}

/** A new slide's layout when the op names none: the one that shows what it was given. */
function guessLayout(n, /** @type {Partial<Slide>} */ fields) {
  if (fields.right && fields.right.length) return "two_columns";
  if (fields.bullets && fields.bullets.length) return "bullets";
  if (fields.image) return "picture";
  return n === 1 ? "title" : "bullets";
}

/**
 * How a change to one slide is performed: the slide lands, then each field that differs arrives in the
 * order a reader meets them, a list one line at a time.
 *
 * @param {number} n
 * @param {Slide | null} old the slide before; null for a new one
 * @param {Slide} slide
 * @param {boolean} insert
 * @returns {Beat[]}
 */
function slideBeats(n, old, slide, insert) {
  /** @type {Beat[]} */
  const beats = [];
  const from = old ?? { ...BLANK, layout: slide.layout };
  /** @param {Record<string, unknown>} fields @param {string} ref @param {Beat["kind"]} kind @param {number} weight @param {string} label */
  const beat = (fields, ref, kind, weight, label) => beats.push({ op: { op: "set_slide", slide: n, ...fields }, ref, kind, weight, label });

  if (!old) {
    beat({ ...(insert ? { insert: true } : {}), id: slide.id, layout: slide.layout }, `${n}#thumb`, "place", 6, `${insert ? "Inserting" : "Adding"} slide ${n}`);
  } else if (old.layout !== slide.layout) {
    beat({ layout: slide.layout }, String(n), "style", 6, `Changing slide ${n} to ${slide.layout.replace("_", " ")}`);
  }
  for (const name of ["title", "subtitle"]) {
    const text = slide[/** @type {"title" | "subtitle"} */ (name)];
    if (text === from[name]) continue;
    beat({ [name]: text }, `${n}#${name}`, text ? "type" : "remove", Math.max(4, text.length), `${text ? "Writing" : "Clearing"} slide ${n}'s ${name}`);
  }
  for (const name of LISTS) {
    const lines = slide[/** @type {"bullets" | "right"} */ (name)];
    let shown = from[name];
    if (!lines.length) {
      if (shown.length) beat({ [name]: [] }, `${n}#${name}`, "remove", 4, `Clearing slide ${n}'s ${name === "right" ? "right column" : "bullets"}`);
      continue;
    }
    for (let i = 0; i < lines.length; i += 1) {
      const next = i === lines.length - 1 ? lines : lines.slice(0, i + 1).concat(shown.slice(i + 1));
      if (sameLines(next, shown)) continue;
      shown = next;
      beat({ [name]: next }, `${n}#${name}.${i + 1}`, "type", Math.max(4, lines[i].length), `Writing slide ${n}, ${name === "right" ? "right " : ""}line ${i + 1}`);
    }
  }
  if (slide.image !== from.image) {
    beat({ image: slide.image }, `${n}#image`, slide.image ? "place" : "remove", 8, `${slide.image ? "Placing" : "Removing"} slide ${n}'s picture`);
  }
  if (slide.notes !== from.notes) {
    beat({ notes: slide.notes }, `${n}#notes`, slide.notes ? "type" : "remove", Math.max(4, Math.round(slide.notes.length / 4)), `${slide.notes ? "Writing" : "Clearing"} slide ${n}'s notes`);
  }
  return beats;
}

/** @param {Deck} deck @param {string} label @returns {Beat} */
function reload(deck, label) {
  return { op: { op: "restore", deck }, ref: deck.front ? String(deck.front) : "deck", kind: "reload", weight: 6, label };
}

/**
 * A deck read from anywhere: a saved text, an undo's beat. Whatever is wrong in a slide is dropped, so a
 * deck that was saved by an older page still opens.
 *
 * @param {unknown} value
 * @returns {{deck: Deck} | {error: string}}
 */
function readDeck(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { error: "That is not a saved deck: it is not an object." };
  const v = /** @type {Record<string, unknown>} */ (value);
  if (v.v !== 1) return { error: "That is not a saved deck of this version (v 1)." };
  if (!Array.isArray(v.slides)) return { error: "That is not a saved deck: it has no list of slides." };
  /** @type {Slide[]} */
  const slides = [];
  const ids = new Set();
  for (const raw of v.slides.slice(0, LIMITS.slides)) {
    const source = raw && typeof raw === "object" && !Array.isArray(raw) ? /** @type {Record<string, unknown>} */ (raw) : {};
    /** @type {Record<string, unknown>} */
    const kept = {};
    for (const name of [...TEXTS, ...LISTS, "layout"]) {
      const one = readFields({ [name]: source[name] }, []);
      if ("fields" in one) Object.assign(kept, one.fields);
    }
    let id = typeof source.id === "string" && /^[\w-]{1,24}$/.test(source.id) && !ids.has(source.id) ? source.id : "";
    if (!id) id = freeId({ ...EMPTY, slides }, undefined);
    ids.add(id);
    slides.push(make({ ...BLANK, layout: "bullets", ...kept, id }));
  }
  const front = whole(v.front);
  return {
    deck: freeze(
      {
        v: 1,
        theme: typeof v.theme === "string" && THEMES.includes(v.theme) ? v.theme : "paper",
        front: slides.length ? Math.min(Math.max(front ?? 1, 1), slides.length) : 0,
        slides,
      },
      { slides, numbered: Math.max(0, whole(v.numbered) ?? 0) },
    ),
  };
}

/* ---- What the worker and the persona read --------------------------------------------------------------- */

/**
 * @param {Deck} deck
 * @param {Ref | null} selected
 * @returns {string}
 */
function header(deck, selected) {
  const total = deck.slides.length;
  const parts = ["slides", total ? plural(total, "slide") : "no slides yet", `theme ${deck.theme}`];
  if (total) parts.push(`slide ${deck.front} in front`);
  if (selected) parts.push(`the user has ${selectionWords(selected)} selected`);
  return parts.join(" · ");
}

/** @param {Slide} slide @param {number} n @param {number} titleMax */
function outlineLine(slide, n, titleMax) {
  let line = `${n} ${slide.layout}: ${slide.title ? cut(slide.title, titleMax, "…") : "(no title)"}`;
  const shows = SHOWS[slide.layout];
  if (slide.subtitle && shows.includes("subtitle")) line += ` / ${cut(slide.subtitle, titleMax, "…")}`;
  if (slide.layout === "two_columns") line += ` (${slide.bullets.length} | ${slide.right.length})`;
  else if (slide.bullets.length && shows.includes("bullets")) line += ` (${slide.bullets.length})`;
  if (slide.image && shows.includes("image")) line += " [picture]";
  if (slide.notes) line += " [notes]";
  return line;
}

/**
 * The slides a target names: "3", "2-5", or a place on one slide. The whole deck when there is no target.
 *
 * @param {Deck} deck
 * @param {unknown} target
 * @returns {{from: number, to: number, miss?: string}}
 */
function range(deck, target) {
  const total = deck.slides.length;
  const all = { from: 1, to: total };
  if (target === undefined || target === null || target === "" || target === "deck") return all;
  const text = String(target).trim();
  const pair = /^(\d{1,3})\s*(?:-|to)\s*(\d{1,3})$/.exec(text);
  const one = pair ? null : parseRef(text);
  const from = pair ? Number(pair[1]) : one && "slide" in one ? one.slide : 0;
  const to = pair ? Number(pair[2]) : from;
  if (!from || from > to) return { ...all, miss: `${quoted(text, 24)} is not a slide number such as 3 or a range such as 2-5.` };
  if (from > total) return { ...all, miss: total ? `No slide ${from}: the deck has ${total}.` : `No slide ${from}: the deck is empty.` };
  return { from, to: Math.min(to, total) };
}

/**
 * @param {Deck} deck
 * @param {Ref | null} selected
 * @param {unknown} target
 * @param {number} max
 * @returns {string}
 */
function outline(deck, selected, target, max) {
  const head = header(deck, selected);
  const { from, to, miss } = range(deck, target);
  const lead = miss ? `${head}\n${miss}` : head;
  if (!deck.slides.length) return lead;
  for (const titleMax of [LIMITS.line, 48, 24]) {
    const lines = [];
    for (let n = from; n <= to; n += 1) lines.push(outlineLine(deck.slides[n - 1], n, titleMax));
    const text = `${lead}\n${lines.join("\n")}`;
    if (text.length <= max) return text;
    if (titleMax !== 24) continue;
    // Still too long with short titles: list what fits and say how to read the rest.
    const kept = [];
    let size = lead.length;
    for (const line of lines) {
      if (size + line.length + 1 > max - 60) break;
      kept.push(line);
      size += line.length + 1;
    }
    const next = from + kept.length;
    return `${lead}\n${kept.join("\n")}${kept.length ? "\n" : ""}slides ${span(next, to)} not listed: read ${next}-${to} for them`;
  }
  return lead;
}

/**
 * @param {Deck} deck
 * @param {Ref | null} selected
 * @param {unknown} target
 * @param {number} max
 * @returns {string}
 */
function full(deck, selected, target, max) {
  const head = header(deck, selected);
  const { from, to, miss } = range(deck, target);
  const lead = miss ? `${head}\n${miss}` : head;
  if (!deck.slides.length) return lead;
  const blocks = [];
  let size = lead.length;
  let n = from;
  for (; n <= to; n += 1) {
    const block = `full, ${slideText(deck.slides[n - 1], n)}`;
    if (blocks.length && size + block.length + 2 > max - 60) break;
    blocks.push(block);
    size += block.length + 2;
  }
  const tail = n <= to ? `\nslides ${span(from, n - 1)} of ${to} shown: read ${n}-${to} for the rest` : "";
  return `${lead}\n${blocks.join("\n")}${tail}`;
}

/**
 * @param {Deck} deck
 * @param {Ref | null} selected
 * @param {number} max
 * @returns {string}
 */
function brief(deck, selected, max) {
  const total = deck.slides.length;
  if (!total) return cut("Slides: no slides yet.", max, "…");
  const tail = selected ? ` The user selected ${selectionWords(selected)}.` : "";
  let text = `Slides: ${plural(total, "slide")}, theme ${deck.theme}, slide ${deck.front} in front.`;
  for (let n = 1; n <= total; n += 1) {
    const slide = deck.slides[n - 1];
    const name = slide.title ? cut(slide.title, 40, "…") : `(${slide.layout})`;
    const piece = ` ${n} ${name}${/[.!?…]$/.test(name) ? "" : "."}`;
    const rest = total - n;
    const more = rest ? ` And ${rest} more.` : "";
    if (text.length + piece.length + more.length + tail.length > max) {
      text += ` And ${total - n + 1} more.`;
      break;
    }
    text += piece;
  }
  return cut(text + tail, max, "…");
}

/** @param {Ref} ref */
function selectionWords(ref) {
  const at = parseRef(ref);
  if (!at || "deck" in at) return "the deck";
  if (at.part === null || at.part === "thumb") return `slide ${at.slide}`;
  if (at.index !== null) return `slide ${at.slide}'s ${at.part === "right" ? "right column, line" : "bullet"} ${at.index}`;
  if (at.part === "right") return `slide ${at.slide}'s right column`;
  if (at.part === "image") return `slide ${at.slide}'s picture`;
  return `slide ${at.slide}'s ${at.part}`;
}

/** How long the few words for the person may be, and the line for the persona when no length is asked for. */
const TOLD = Object.freeze({ short: 28, said: 160 });

/**
 * One place of the deck in words, and in the fields `slides_write` takes: the slide's number and the field's
 * name, since that tool takes no ref. Null for a ref that names nothing in the deck now.
 *
 * @param {Deck} deck
 * @param {Ref} ref
 * @returns {{said: string, short: string, takes?: string} | null}
 */
function placeTold(deck, ref) {
  const at = parseRef(ref);
  if (!at) return null;
  if ("deck" in at) return { said: `the deck, ${deck.slides.length ? plural(deck.slides.length, "slide") : "no slides yet"}`, short: "the deck" };
  const slide = deck.slides[at.slide - 1];
  if (!slide) return null;
  const n = at.slide;
  if (at.part === null || at.part === "thumb") {
    const title = oneLine(slide.title);
    return { said: `slide ${n}, a ${slide.layout.replace(/_/g, " ")} slide ${title ? `titled ${title}` : "with no title"}`, short: `slide ${n}`, takes: `slide ${n}` };
  }
  if (at.part === "bullets" || at.part === "right") {
    const lines = slide[at.part];
    const right = at.part === "right";
    if (at.index === null) {
      const held = right ? (lines.length ? plural(lines.length, "bullet") : "empty") : lines.length ? `${lines.length} of them` : "none yet";
      return { said: `slide ${n}'s ${right ? "right column" : "bullets"}, ${held}`, short: `slide ${n}'s ${right ? "right column" : "bullets"}`, takes: `slide ${n}, ${at.part}` };
    }
    if (at.index > lines.length) return null;
    const says = `which says ${oneLine(lines[at.index - 1])}`;
    return right
      ? { said: `slide ${n}'s right column, bullet ${at.index}, ${says}`, short: `slide ${n}'s right bullet ${at.index}`, takes: `slide ${n}, right ${at.index}` }
      : { said: `slide ${n}'s bullet ${at.index}, ${says}`, short: `slide ${n}'s bullet ${at.index}`, takes: `slide ${n}, bullet ${at.index}` };
  }
  const takes = `slide ${n}, ${at.part}`;
  // Notes may run to a thousand characters over several lines: the place is told, and what it holds is read.
  if (at.part === "notes") return { said: `slide ${n}'s notes${slide.notes ? "" : ", which are empty"}`, short: `slide ${n}'s notes`, takes };
  const text = oneLine(slide[/** @type {"title" | "subtitle" | "image"} */ (at.part)]);
  if (at.part === "image") return { said: `slide ${n}'s picture, ${text ? `which is to show ${text}` : "which is empty"}`, short: `slide ${n}'s picture`, takes };
  return { said: `slide ${n}'s ${at.part}, ${text ? `which says ${text}` : "which is empty"}`, short: `slide ${n}'s ${at.part}`, takes };
}

/**
 * A place of the deck in words, for a mark the person made on it: `Instrument.tell`.
 *
 * @param {Deck} deck
 * @param {Ref} ref
 * @param {{also?: Ref, max?: number}} how
 * @returns {{said: string, short: string, takes?: string} | null}
 */
function tellOf(deck, ref, how) {
  const max = Number.isFinite(how.max) && /** @type {number} */ (how.max) > 0 ? Math.floor(/** @type {number} */ (how.max)) : TOLD.said;
  const first = placeTold(deck, ref);
  if (!first) return null;
  const second = typeof how.also === "string" && how.also !== ref ? placeTold(deck, how.also) : null;
  if (!second) return { ...first, said: cut(first.said, max, "…"), short: cut(first.short, TOLD.short, "…") };
  // Two places of one mark: a line drawn from one to the other, or under both. Two parts of one slide are
  // told to the person with the slide named once.
  const own = /^slide \d+'s /.exec(first.short)?.[0];
  const short = own && second.short.startsWith(own) ? `${first.short} and ${second.short.slice(own.length)}` : `${first.short} and ${second.short}`;
  const takes = first.takes || second.takes ? { takes: `${first.takes ?? ref} and ${second.takes ?? how.also}` } : {};
  return { said: cut(`${first.said}; and ${second.said}`, max, "…"), short: cut(short, TOLD.short, "…"), ...takes };
}

/** @param {Slide} slide what a slide holds, in a few words for a result line */
function summary(slide) {
  const parts = [slide.title ? quoted(slide.title, 60) : "no title"];
  const shows = SHOWS[slide.layout];
  if (slide.layout === "two_columns") parts.push(`${slide.bullets.length} | ${slide.right.length} lines`);
  else if (slide.bullets.length && shows.includes("bullets")) parts.push(plural(slide.bullets.length, "bullet"));
  if (slide.image && shows.includes("image")) parts.push("a picture");
  if (slide.notes) parts.push("notes");
  return parts.join(", ");
}

/** @param {Deck} deck */
function holding(deck) {
  return deck.slides.length ? `The deck has ${plural(deck.slides.length, "slide")} now.` : "The deck is empty now.";
}

/** @param {{did: string[]}} step one undo step, in words */
function stepWords(step) {
  const { did } = step;
  return did.length === 1 ? did[0] : `${did.length} changes, from "${did[0]}" to "${did[did.length - 1]}"`;
}

/* ---- Small things ------------------------------------------------------------------------------------- */

/** @param {unknown} value @returns {number | null} a whole number, also when written as text */
function whole(value) {
  const n = typeof value === "string" && /^\s*\d{1,4}\s*$/.test(value) ? Number(value) : value;
  return typeof n === "number" && Number.isInteger(n) ? n : null;
}

/** @param {unknown} value */
function oneLine(value) {
  return String(value).replace(/\s+/g, " ").trim();
}

/** A list's line without the bullet mark a writer may have put before it. */
function unmarked(/** @type {unknown} */ value) {
  let text = oneLine(value);
  for (;;) {
    const bare = text.replace(/^[-*•·–—]\s+/, "");
    if (bare === text) return text;
    text = bare;
  }
}

/** @param {string} text @param {number} max @param {string} [mark] */
function cut(text, max, mark = "") {
  return text.length <= max ? text : `${text.slice(0, max - mark.length).trimEnd()}${mark}`;
}

/** @param {string} text @param {number} max */
function quoted(text, max) {
  return `"${cut(text, max, "…")}"`;
}

/** @param {number} n @param {string} word */
function plural(n, word) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** @param {number} n */
function requests(n) {
  return plural(n, "request");
}

/** @param {number} from @param {number} to */
function span(from, to) {
  return from === to ? String(from) : `${from} to ${to}`;
}

/** @param {number} from @param {number} to @returns {Ref[]} */
function numbers(from, to) {
  const refs = [];
  for (let n = from; n <= to; n += 1) refs.push(String(n));
  return refs;
}

/** @param {readonly string[]} a @param {readonly string[]} b */
function sameLines(a, b) {
  return a.length === b.length && a.every((line, i) => line === b[i]);
}

/** Whether two slides hold the same things, whatever their ids. */
function alike(/** @type {Slide} */ a, /** @type {Slide} */ b) {
  return a.layout === b.layout && TEXTS.every((name) => a[name] === b[name]) && LISTS.every((name) => sameLines(a[name], b[name]));
}

/** Whether a slide holds anything at all. */
function holds(/** @type {Slide} */ slide) {
  return TEXTS.some((name) => slide[name]) || LISTS.some((name) => slide[name].length);
}

/** @param {number} n @param {Slide} old @param {Slide} slide @returns {Ref[]} the places on one slide that differ */
function partsChanged(n, old, slide) {
  /** @type {Ref[]} */
  const refs = [];
  if (old.layout !== slide.layout) refs.push(String(n));
  for (const name of TEXTS) if (old[name] !== slide[name]) refs.push(`${n}#${name}`);
  for (const name of LISTS) {
    const a = old[name];
    const b = slide[name];
    for (let i = 0; i < Math.max(a.length, b.length); i += 1) if (a[i] !== b[i]) refs.push(`${n}#${name}.${i + 1}`);
  }
  return refs;
}

/** @param {Deck} a @param {Deck} b @returns {Ref[]} the slide numbers that differ between two decks */
function differing(a, b) {
  /** @type {Ref[]} */
  const refs = a.theme === b.theme ? [] : ["deck"];
  for (let i = 0; i < Math.max(a.slides.length, b.slides.length); i += 1) {
    const one = a.slides[i];
    const other = b.slides[i];
    if (!one || !other || one.id !== other.id || !alike(one, other)) refs.push(String(i + 1));
  }
  return refs.length ? refs : ["deck"];
}

/** The highest number among the ids of the deck's own count (`s7`); 0 when it holds none. */
function counted(/** @type {readonly Slide[]} */ slides) {
  let top = 0;
  for (const slide of slides) {
    const match = /^s(\d+)$/.exec(slide.id);
    if (match) top = Math.max(top, Number(match[1]));
  }
  return top;
}

/**
 * An id for a new slide: the one asked for when it is free, or the next in the deck's own count, past
 * every number that count has reached.
 */
function freeId(/** @type {{slides: readonly Slide[], numbered?: number}} */ deck, /** @type {unknown} */ asked) {
  if (typeof asked === "string" && /^[\w-]{1,24}$/.test(asked) && !deck.slides.some((slide) => slide.id === asked)) return asked;
  return `s${Math.max(deck.numbered ?? 0, counted(deck.slides)) + 1}`;
}

/**
 * A deck as the model keeps it. The count of its ids goes on from where the deck it was made from (`from`)
 * had reached, and is written on the deck (`numbered`) only while it is above every id the deck holds.
 *
 * @param {{v: 1, theme: string, front: number, slides: readonly Slide[], numbered?: number}} deck
 * @param {{slides: readonly Slide[], numbered?: number}} [from]
 * @returns {Deck}
 */
function freeze(deck, from = deck) {
  const { numbered: _was, ...rest } = deck;
  const reached = Math.max(from.numbered ?? 0, counted(from.slides));
  return Object.freeze({ ...rest, slides: Object.freeze(deck.slides.slice()), ...(reached > counted(deck.slides) ? { numbered: reached } : {}) });
}

/** A text's words: lower case, without punctuation. */
function wordsOf(/** @type {string} */ text) {
  return text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[^\p{L}\p{N}'\- ]+/gu, " ")
    .split(/\s+/)
    .map((word) => word.replace(/^['-]+|['-]+$/g, ""))
    .filter(Boolean);
}
