/**
 * The board's top edge: a strip that says, in a sentence, what the model is
 * doing while a question is at work, with the button that cancels the
 * question; under it a line of the same kind for a drawing of the map that
 * the page asked for, with its own Cancel; and under that the notices about
 * the board's own subject, one for each key. What the strips say, and
 * anything else the board has to tell, is also said to assistive technology,
 * one sentence at a time, and taken back when the work or the notice it was
 * about is over. A strip's sentence waits its turn after whatever was said
 * last, so a sentence the board says once is not written over as it is said.
 */

/** How soon, at the soonest, a new sentence of the model's work is said to assistive technology after the last sentence said. */
const SAY_EVERY_MS = 1_500;
/** What the strip says while a question is at work and nothing more is known. */
const WORKING = "Working on your question…";
/** The key of the notice that says a question did not work: its mark is a cross, it wears caution, and it is said at once. */
const FAILED = "question";

const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/**
 * @typedef {object} Work what the model is doing for the question at work
 * @property {string} [line] the sentence for it; without one the strip says only that a question is at work
 * @property {string} [who] the name `line` starts with, set apart in a heavier weight
 * @property {() => void} [onCancel] what the strip's Cancel button does; without it there is no button
 * @property {boolean} [waiting] whether the sentence is about a question that waits behind the one at work:
 *   the button then cancels that one, and is named for it
 */

/**
 * @param {object} options
 * @param {HTMLElement} options.strip the strip; this module fills it, and shows it by `data-on`
 * @param {HTMLElement} options.before the element the notices stand in front of: the board's surface
 * @returns {{work: (state: Work|null) => void, busy: (working: boolean) => void,
 *   drawing: (state: Work|null) => void, notice: (key: string, text: string|null, kind?: "info"|"caution") => void,
 *   say: (text: string) => void, unsay: (text: string) => void, holdsFocus: () => boolean}}
 *   `work` shows what the model is doing for a question, or with `null` that it is doing nothing; `busy` says
 *   whether a question is at work, for when no more than that is known; `drawing` shows, on a line of its
 *   own, what the model is doing for a drawing of the map the page asked for, or takes the line away with
 *   `null`; `notice` shows `text` as the notice of `key`, or takes that notice away with `null`; `say` tells
 *   assistive technology a sentence that is already shown where it happened, and `unsay` takes that sentence
 *   back where it still stands, once it is no longer so; `holdsFocus` is whether the keyboard's focus is on
 *   a strip's button
 */
export function createEdge({ strip, before }) {
  let working = false;
  /** When a sentence was last said to assistive technology, whichever it was. */
  let saidAt = 0;

  const said = make("p", "visually-hidden");
  said.setAttribute("role", "status");
  const notices = make("div", "banners board-notices");
  notices.hidden = true;
  // The line for the map's drawing is a strip of its own, under the question's.
  const line = make("p", "board-work board-drawing");
  strip.after(line);
  before.before(said, notices);

  function say(text) {
    saidAt = Date.now();
    // A new element each time, so the same sentence is said again when it happens again.
    said.replaceChildren(make("span", "", text));
  }

  /** What was said of something that is no longer so is taken back, so nobody reading the board later finds it. */
  function unsay(text) {
    if (text !== "" && said.textContent === text) said.replaceChildren();
  }

  // ───────────── the model at work ─────────────

  /**
   * One strip: a dot, a sentence and the button that cancels what the sentence is about. `named` is what the
   * button is called, given the strip's state; `resting` is what the strip says when its state has no line.
   */
  function worker(node, named, resting) {
    /** @type {Work|null} */
    let state = null;
    let spoken = "";
    let waiting = 0;

    const dot = make("span", "dot on breathes");
    dot.setAttribute("aria-hidden", "true");
    // The words change many times a minute: they are shown here and said through `said`, in turn.
    const words = make("span", "board-work-words count");
    words.setAttribute("aria-hidden", "true");
    const cancel = make("button", "btn text small board-work-cancel", "Cancel");
    cancel.type = "button";
    cancel.addEventListener("click", () => state?.onCancel?.());
    node.replaceChildren(dot, words, cancel);

    /**
     * Say the strip's sentence, unless a sentence was said a moment ago, the strip's or any other: then the
     * newest is said when its turn comes.
     */
    function sayInTurn() {
      if (waiting) return;
      waiting = setTimeout(
        () => {
          waiting = 0;
          const sentence = state?.line ?? "";
          if (sentence === "" || sentence === spoken) return;
          // Something else was said while this one waited: it waits its turn again.
          if (Date.now() < saidAt + SAY_EVERY_MS) return sayInTurn();
          spoken = sentence;
          say(sentence);
        },
        Math.max(0, saidAt + SAY_EVERY_MS - Date.now()),
      );
    }

    return {
      /** Draw `next`; `on` says the strip shows even with no state, as while a question is known only to be at work. */
      draw(next, on = false) {
        state = next ?? null;
        const sentence = state?.line || resting;
        const who = state?.who && sentence.startsWith(state.who) ? state.who : "";
        words.replaceChildren(...(who ? [make("strong", "", who), sentence.slice(who.length)] : [sentence]));
        cancel.hidden = !state?.onCancel;
        cancel.setAttribute("aria-label", named(state));
        node.dataset.on = String(on || state !== null);
        if (state?.line) sayInTurn();
        else {
          clearTimeout(waiting);
          waiting = 0;
          unsay(spoken);
          spoken = "";
        }
      },
      get state() {
        return state;
      },
    };
  }

  const question = worker(strip, (state) => (state?.waiting ? "Cancel the waiting question" : "Cancel the question at work"), WORKING);
  const map = worker(line, () => "Cancel the map's drawing", "Drawing the map…");

  // ───────────── the notices ─────────────

  /** Each notice's banner, by its key. A banner is kept while its notice stands, so it is said once. */
  const banners = new Map();

  function notice(key, text, kind = "info") {
    const failed = key === FAILED;
    let banner = banners.get(key);
    if (!text) {
      if (banner) unsay(banner.lastChild.textContent);
      banner?.remove();
      banners.delete(key);
    } else {
      if (!banner) {
        banner = make("div", "banner");
        banner.dataset.key = key;
        // What failed is said at once, by the banner itself; any other notice waits its turn with the rest.
        if (failed) banner.setAttribute("role", "alert");
        const mark = make("span", "banner-mark");
        mark.setAttribute("aria-hidden", "true");
        banner.append(mark, make("p"));
        banners.set(key, banner);
        // What did not work stands first.
        if (failed) notices.prepend(banner);
        else notices.append(banner);
      }
      banner.classList.toggle("caution", kind === "caution" || failed);
      banner.firstChild.textContent = failed ? "✕" : kind === "caution" ? "▲" : "●";
      if (banner.lastChild.textContent !== text) {
        banner.lastChild.textContent = text;
        if (!failed) say(text);
      }
    }
    notices.hidden = banners.size === 0;
    // Which notices stand, for the stylesheet: one of them gives its room to the board during a call.
    notices.dataset.keys = [...banners.keys()].join(" ");
  }

  question.draw(null, working);
  map.draw(null);

  return {
    work(next) {
      question.draw(next, working);
    },
    busy(on) {
      working = on;
      question.draw(question.state, working);
    },
    drawing(next) {
      map.draw(next);
    },
    notice,
    say,
    unsay,
    holdsFocus: () => strip.contains(document.activeElement) || line.contains(document.activeElement),
  };
}
