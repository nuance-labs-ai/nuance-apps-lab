/**
 * The page's side of a call on the page for something new: what stands on
 * its board, with nothing drawn. The view (`view.js`) draws it; the page
 * (`../app.js`) gives it the server's events, what the person said, and the
 * presses and phrases it acts on.
 *
 * It is the one owner of that state: whether this page may start a call at
 * all, the sketch and the one being made, the brief's chips, the decision
 * that stands and how it was answered, the plan, what the foot says, and the
 * position the view is at. It keeps nothing past the page: a reload starts
 * it afresh, as the server's own memory of the call is lost with its thread.
 */
import { cardKind } from "./cards.js";
import { clockWords } from "./keeping.js";
import { choiceOf, choiceWords, phraseOf, plain } from "./phrases.js";

/** The positions of the making view's control, in order. */
export const POSITIONS = Object.freeze(["page", "map", "flow", "code"]);
/** The kinds of the brief's chips, in the order they stand; `next` and `decided` are the record's (`keeping.js`). */
const KINDS = ["what", "for", "limits", "later", "decided", "next"];
/** The kinds of which every line stands, where a new one of another kind replaces the old. */
const GATHER = ["later", "decided"];

/**
 * @typedef {{name: string, gets: string, costs: string}} Option
 * @typedef {{topic: string, options: Option[], pick: number, notHere: {thing: string, why: string, word: string}|null,
 *   chosen: number|null, who: "you"|"sam"|null, pointed: number|null}} Decision
 * @typedef {{things: {id: string, name: string, says: string, area: "see"|"knows"}[], later: string[], minutes: number}} Plan
 * @typedef {{words: string|null, chosen: number|null}|null} Heard what the person said last, and the card it chose;
 *   `words` is `null` for a press on a card, which says nothing
 *
 * @typedef {object} State
 * @property {{open: boolean, why: string}|null} gate whether this page may start a call, once the server said
 * @property {boolean} live whether a call is on
 * @property {"page"|"map"|"flow"|"code"} position
 * @property {{words: string, name: string}|null} sketching a sketch on its way: the person's words that asked
 *   for it, and its name once that is written
 * @property {{n: number, name: string, content: string, parts: string[]}|null} sketch the last that landed
 * @property {{words: string, why: "failed"|"cancelled"}|null} missed a sketch that was on its way and will not
 *   come: the person's words that asked for it, and whether it was refused or cancelled; until another comes
 * @property {string} name the name for now
 * @property {{kind: string, quote: string}[]} brief in the order of `KINDS`
 * @property {Decision|null} decision the one that stands
 * @property {{name: string, who: "you"|"sam"}[]} decided the ones answered, which a later card took the place of
 * @property {Plan|null} plan
 * @property {string[]} settled
 * @property {Heard} heard
 * @property {"choice"|"build"|"point"|"pick"|"change"|"after"|"bring"|"broke"|"cut"|null} asking what the foot asks for, until
 *   the person speaks
 * @property {Pick|null} pick the thing picked on the made page, which goes with what the person says next
 * @property {boolean} pointing Point is on: a press on the made page picks what stands there
 *
 * @typedef {{part: string|null, label: string, text: string, box: {x: number, y: number, width: number, height: number}|null,
 *   name: string}} Pick what the made page said stands where the person pressed: `label` and `text` are the page's own
 *   words, shown only as the page's; `name` is the board's own name for it (the plan's thing's, or a spot's)
 */

/**
 * @param {object} [options]
 * @param {(state: State) => void} [options.onChange] the state changed
 * @param {() => (import("./build.js").State|null)} [options.build] the build beside it, from the go-ahead on: what
 *   it draws under the pane decides the card, and so the go-ahead's window
 */
export function createPending({ onChange = () => {}, build = () => null, backYes = () => false } = {}) {
  /** The person's words carried from the call that asked for something new: the brief's first line, until the model's. */
  let wanted = "";
  /** @type {State} */
  let state = fresh(null);

  function fresh(gate) {
    return { gate, live: false, position: "page", sketching: null, missed: null, sketch: null, name: "", brief: wanted ? [{ kind: "what", quote: wanted }] : [], decision: null, plan: null, settled: [], heard: null, asking: null, decided: [], pick: null, pointing: false };
  }
  const change = (next) => {
    state = { ...state, ...next };
    onChange(state);
  };
  /** What was decided, with the decision that stands once it is answered: a card that takes its place keeps it. */
  const decidedNow = () => {
    const { decision } = state;
    return decision && decision.chosen !== null ? [...state.decided, { name: decision.options[decision.chosen - 1].name, who: decision.who }] : state.decided;
  };

  /** The window of the phrases: what stands on the board that a phrase may answer. */
  const windowOf = () => ({
    options: state.decision && state.decision.chosen === null ? state.decision.options : null,
    pointed: state.decision?.pointed ?? null,
    plan: cardOf(state, build()).kind === "plan",
    pick: state.decision?.pick ?? 0,
    backYes: backYes(),
  });

  /**
   * Act on a phrase, or a press that is one (a card, Build it). `said` is what the person said for it, for the
   * foot; a press says nothing.
   *
   * @param {import("./phrases.js").Phrase|null} phrase
   * @param {string} [said]
   */
  function act(phrase, said = "") {
    if (!phrase) return null;
    if (phrase.do === "build") {
      if (!windowOf().plan) return null;
      // The go-ahead is the builder's from here: her line comes once the server has answered it. A press says
      // nothing to be heard: the edge and the pill say where the build stands.
      change({ heard: said ? { words: said, chosen: null } : null, asking: null });
      return { phrase, line: null, typed: null };
    }
    const decision = state.decision;
    if (!decision || decision.chosen !== null) return null;
    const choice = choiceOf(phrase, decision);
    if (!choice || choice.n < 1 || choice.n > decision.options.length) return null;
    const name = decision.options[choice.n - 1].name;
    // The clock's two cards have the page's own lines, whoever chose.
    const words = clockWords(name) ? { ...choiceWords(choice, name), line: clockWords(name) } : choiceWords(choice, name);
    change({ decision: { ...decision, chosen: choice.n, who: choice.who }, heard: { words: said || null, chosen: choice.n }, asking: null });
    return { phrase, ...words };
  }

  return {
    get state() {
      return state;
    },
    /** The window of the phrases as it stands: what a phrase may answer now. */
    window: () => windowOf(),
    /** Words the page acted on for a build: the foot shows them as heard. */
    heard(words) {
      const said = String(words ?? "").replace(/^[\s,.;:]+/, "").trim();
      if (said !== "") change({ heard: { words: said.charAt(0).toUpperCase() + said.slice(1), chosen: null }, asking: null });
    },
    /**
     * What the foot asks for now, until the person speaks: what to change about a pick, what to say after a change,
     * "after" while Before is on, "bring it back" after a going back, a number after a page that didn't open.
     *
     * @param {"pick"|"change"|"after"|"bring"|"broke"|"cut"|null} what
     */
    ask(what) {
      if (state.asking !== what) change({ asking: what });
    },
    /** Point on or off: while it is on, a press on the made page picks what stands there. */
    aim(on) {
      // Point on asks for a pick, until the person speaks or picks; off, it asks for none.
      if (state.pointing !== on) change({ pointing: on, asking: on ? "point" : state.asking === "point" ? null : state.asking });
    },
    /** The made page said what stands where the person pressed: it goes with what they say next. */
    picked(pick) {
      change({ pick, asking: "pick" });
    },
    /** The pick is let go, by the person or because it went with what they said. */
    letGo() {
      if (state.pick) change({ pick: null, asking: state.asking === "pick" ? (state.pointing ? "point" : null) : state.asking });
    },
    /** The words heard last are let go of: the foot says them no more. */
    forget() {
      if (state.heard) change({ heard: null });
    },
    /** The words heard last went to the model with the pick: the foot says so. */
    heardWith(name) {
      if (state.heard?.words) change({ heard: { ...state.heard, thing: name } });
    },
    /** What the server said of whether this page may start a call (`GET /make`). */
    gate(open, why = "") {
      change({ gate: { open, why } });
    },
    /** A call came on, or went. A new call starts from a clean board, as its thread does. */
    setLive(live, afresh = false) {
      change(afresh ? { ...freshBoard(), live } : { live });
    },
    /**
     * The person's words, carried from another call: the brief's first line, **WHAT**, as they said them, and again on
     * a fresh board, until the model's own line of that kind takes its place.
     *
     * @param {string} words
     */
    want(words) {
      wanted = typeof words === "string" ? words.trim() : "";
      if (wanted && !state.brief.some((line) => line.kind === "what")) change({ brief: [{ kind: "what", quote: wanted }, ...state.brief] });
    },
    /** The person moved the view's control, or a phrase did. */
    turn(position) {
      if (POSITIONS.includes(position) && position !== state.position) change({ position });
    },
    /**
     * The person said something, as it was settled. A phrase is acted on here, once; anything else is shown as
     * heard, and is the model's to answer.
     *
     * @param {string} words
     * @returns {{phrase: import("./phrases.js").Phrase, line: string, typed: string|null}|null} what the page did,
     *   with her line and the words the model is sent; `null` for words that were no phrase in their window
     */
    hear(words) {
      // The hearing puts a comma or a stop before a short answer (", two"): the foot shows the words alone, as a
      // sentence starts.
      const bare = String(words ?? "").replace(/^[\s,.;:]+/, "").trim();
      const said = bare === String(words ?? "").trim() ? bare : bare.charAt(0).toUpperCase() + bare.slice(1);
      if (said === "") return null;
      const acted = act(phraseOf(said, windowOf()), said);
      if (!acted) change({ heard: { words: said, chosen: null }, asking: null });
      return acted;
    },
    act,
    /**
     * The person's choice of the card named `name` did not reach the model: the decision is open again, as the
     * server still has it, and the foot asks for a choice.
     *
     * @param {string} name
     */
    unchoose(name) {
      const { decision } = state;
      if (!decision || decision.chosen === null || decision.options[decision.chosen - 1].name !== name) return;
      change({ decision: { ...decision, chosen: null, who: null }, heard: state.heard ? { ...state.heard, chosen: null } : null, asking: "choice" });
    },
    /** The card the person points at in the open decision, by the pointer or the keyboard; `null` for none. */
    point(n) {
      if (!state.decision || state.decision.chosen !== null || state.decision.pointed === n) return;
      change({ decision: { ...state.decision, pointed: n } });
    },
    /**
     * One of the server's events for this page (`brain/make/tools.js`, and the sketch's draft as `brain/turn.js`
     * streams it). `words` is what the person said last, which heads a sketch's blank sheet.
     *
     * @param {object} event
     * @param {string} [words]
     * @returns {boolean} whether it was making's
     */
    take(event, words = "") {
      if (event.type === "board") {
        if (event.op === "open") change({ sketching: { words: words || state.heard?.words || "", name: "" }, missed: null });
        else if (event.op === "draft" && state.sketching && typeof event.title === "string") change({ sketching: { ...state.sketching, name: event.title } });
        else if (event.op === "failed" && state.sketching) change({ sketching: null, missed: { words: state.sketching.words, why: "failed" } });
        return true;
      }
      if (event.type === "sketch" && event.op === "done") {
        change({ sketching: null, missed: null, sketch: { n: event.n, name: event.name, content: event.content, parts: event.parts ?? [] }, name: event.name, position: state.plan ? state.position : "page" });
        return true;
      }
      if (event.type === "brief") {
        const kept = GATHER.includes(event.kind) ? state.brief : state.brief.filter((line) => line.kind !== event.kind);
        const brief = [...kept, { kind: event.kind, quote: event.quote }].sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
        change({ brief });
        return true;
      }
      if (event.type === "decide" && event.op === "open") {
        // The same decision put again is the one that stands, mended: the person's answer to it holds while the
        // card they chose is among its options, wherever it now stands, since the server reads that card by name.
        const was = state.decision;
        const mended = was !== null && plain(was.topic) === plain(event.topic);
        const name = mended && was.chosen !== null ? plain(was.options[was.chosen - 1].name) : null;
        const kept = name === null ? 0 : event.options.findIndex((option) => plain(option.name) === name) + 1;
        change({
          decided: mended ? state.decided : decidedNow(),
          decision: { topic: event.topic, options: event.options, pick: event.pick, notHere: event.notHere ?? null, chosen: kept || null, who: kept ? was.who : null, pointed: null },
          plan: null,
          asking: kept ? null : "choice",
        });
        return true;
      }
      if (event.type === "decide" && event.op === "chosen") {
        if (state.decision) change({ decision: { ...state.decision, chosen: event.n, who: "you" } });
        return true;
      }
      if (event.type === "plan") {
        change({ decided: decidedNow(), plan: { things: event.things, later: event.later ?? [], minutes: event.minutes }, settled: event.settled ?? [], decision: null, asking: "build" });
        return true;
      }
      if (event.type === "settle") {
        change({ settled: [...state.settled, event.what] });
        return true;
      }
      return false;
    },
    /**
     * A question ended without an answer: a sketch on its way will not come.
     *
     * @param {boolean} [cancelled] the person stopped it
     */
    dropped(cancelled = false) {
      if (state.sketching) change({ sketching: null, missed: { words: state.sketching.words, why: cancelled ? "cancelled" : "failed" } });
    },
  };

  /** Everything a call put on the board, gone: what a fresh call starts from. */
  function freshBoard() {
    const { gate, position } = state;
    return { ...fresh(gate), position: position === "map" || position === "flow" || position === "code" ? position : "page" };
  }
}

/**
 * The card under the pane: the build's own (Built, a decision of the page's, a cut), the decision that stands (also
 * over a Built card or a cut, while it is not answered), the plan's Build it, or none. It is the one rule for what is drawn there and for the go-ahead's window, which stands
 * exactly while the card Build it is drawn: never while a build is at work or held, nor while the page has lost the
 * server in the middle of one, whose work is kept there.
 *
 * @param {State} state
 * @param {import("./build.js").State|null} [built] the build, once there is one
 * @returns {{kind: "built"|"decision"|"cut"|"plan"|"", own: boolean}} `own` for a card of the build's
 */
export function cardOf(state, built = null) {
  const own = built ? cardKind(built) : null;
  // A decision put on a finished project is the person's to answer: its cards stand in the Built card's place, or
  // the cut's, until it is answered. A decision of the page's own (a thing that didn't show) gives way to none.
  const asked = Boolean(state.decision) && state.decision.chosen === null && (own === "built" || own === "cut");
  if (own && !asked) return { kind: own, own: true };
  const working = built && (["starting", "building", "held"].includes(built.phase) || built.awaiting || (built.phase === "failed" && built.refusal?.code === "unreached"));
  const kind = working ? "" : state.decision ? "decision" : state.plan || (built?.project && built.plan?.things.length > 0) ? "plan" : "";
  return { kind, own: false };
}

/**
 * What the foot of the board says: what the person said last, and what it chose; or, until they speak again,
 * what can be said while a decision or the plan stands. `null` with nothing to say.
 *
 * @param {State} state
 * @returns {{kind: "heard", words: string, chosen: number|null}|{kind: "pressed", chosen: number}
 *   |{kind: "say", what: "choice"|"build", count: number}|null} `pressed` for a press on a card, which says nothing to
 *   be heard
 */
export function footOf(state) {
  if (!state.live) return heardOf(state.heard);
  // What can be said is said only while a call is on to hear it.
  if (state.asking === "choice" && state.decision && state.decision.chosen === null) return { kind: "say", what: "choice", count: state.decision.options.length };
  if (state.asking === "build" && state.plan) return { kind: "say", what: "build", count: 0 };
  // Point on and nothing picked yet: how to pick, a press or the arrow keys, said where it is seen and not in a tooltip.
  if (state.asking === "point" && state.pointing && !state.pick) return { kind: "say", what: "point", count: 0 };
  if (state.asking === "pick" && state.pick) return { kind: "say", what: "pick", count: 0, thing: state.pick.name };
  if (["change", "after", "bring", "broke", "cut"].includes(state.asking)) return { kind: "say", what: state.asking, count: 0 };
  return heardOf(state.heard);
}

/** What the foot says of the person's last words or press. */
function heardOf(heard) {
  if (!heard) return null;
  if (heard.words === null) return { kind: "pressed", chosen: heard.chosen };
  return { kind: "heard", words: heard.words, chosen: heard.chosen, ...(heard.thing ? { thing: heard.thing } : {}) };
}
