/**
 * What the server keeps of a call on the page for something new, in memory
 * only: what the person has said in it, the sketch's name and marked parts,
 * the brief in the person's own words, the one decision that stands and the
 * ones answered, the plan and what the builder settled.
 *
 * Its one owner is the making thread it belongs to (`threads.make`). The
 * model changes it only through the tools (`tools.js`), each of which asks
 * here first and is refused here in words the model can act on; the page's
 * typed choice reaches it as a line of the talk (`hear`). Nothing of it is
 * written anywhere: it goes with the thread. Each line it keeps of the brief
 * and each decision answered is told to `keep` as it is kept, which on a
 * started project is its record's (`record.js`).
 */

/**
 * The kinds of a brief's line. `later` and `decided` may be several; each of the others is one line, replaced by a
 * new one. `next` is the wish the person put off when they chose to leave it for the next call; `decided` is a
 * choice they made in a sentence of their own where no decision stood.
 */
export const BRIEF_KINDS = Object.freeze(["what", "for", "limits", "later", "next", "decided"]);
/** The kinds of which several lines stand. */
const GATHERED = Object.freeze(["later", "decided"]);
/** The most lines kept for later, settled lines, options of a decision, and things in a plan. */
export const LATER_MAX = 4;
export const SETTLED_MAX = 8;
export const OPTIONS_MIN = 2;
export const OPTIONS_MAX = 3;
export const THINGS_MAX = 12;
/**
 * The turns begun by the person's words in which the two questions come first (who it is for, and whether anyone
 * relies on it for something that matters): a decision and the plan wait through them, until the brief holds both
 * answers.
 */
export const ASKING_TURNS = 2;
/** The longest quote, option field, settled line and thing's line, in characters. */
const QUOTE_MAX = 160;
const FIELD_MAX = 120;
const SETTLED_LINE_MAX = 80;
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
/** The fewest words a quote of what it is or what it must not be may have; and the words too slight to stand alone. */
const QUOTE_WORDS_MIN = { what: 2, limits: 2, decided: 2 };
const SLIGHT = new Set(["a", "an", "the", "i", "it", "to", "of", "and", "or", "so", "yes", "no", "ok", "okay", "um", "uh", "oh", "well", "choose"]);

/** The words the page sends for a choice (`src/make/words.js`), as the server reads them back: the card's name. */
const YOURS = /^i choose \d\s*:\s*(.+)$/i;
const HERS = /^you decide\s*:\s*i take your pick,\s*\d\s*:\s*(.+)$/i;

/** Words as they are compared: small letters, no punctuation, one space between words. */
/** Whether a quote has enough of the person's words in it to stand on the brief for `kind`. */
const enough = (kind, quote) => {
  const words = plainOf(quote).split(" ").filter(Boolean);
  if (words.length < (QUOTE_WORDS_MIN[kind] ?? 1)) return false;
  return !(words.length === 1 && SLIGHT.has(words[0]));
};

/** A word as the person said it, with its place in their line: letters, digits and the apostrophes inside a word. */
const WORD = /[\p{L}\p{N}‘’'`]+/gu;
/** A control character: never in a quote, whoever wrote it. */
const CONTROL = /\p{Cc}/u;

/**
 * Where `needle` (plain words) stands in `line`, as the person's own text from its first word to its last; or "".
 *
 * @param {string} line
 * @param {string[]} needle
 */
function spanIn(line, needle) {
  const words = [...String(line).matchAll(WORD)].map((match) => ({ plain: plainOf(match[0]), from: match.index, to: match.index + match[0].length })).filter((word) => word.plain !== "");
  for (let at = 0; at + needle.length <= words.length; at += 1) {
    if (!needle.every((word, n) => words[at + n].plain === word)) continue;
    return line.slice(words[at].from, words[at + needle.length - 1].to).replace(/\p{Cc}+/gu, " ").replace(/\s+/g, " ");
  }
  return "";
}

export const plainOf = (text) =>
  String(text ?? "")
    .toLowerCase()
    .replace(/[‘’'`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/**
 * Words the model wrote that the page may put in a line of hers: no seven digits in a row, no path, no model's or
 * company's name (`src/make/words.js`).
 */
const sayable = (value) => typeof value !== "string" || speakable(value);
const text = (value, max) => typeof value === "string" && value.trim() !== "" && value.length <= max;
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

import { FILE_NAME, speakable } from "../../make/words.js";
import { pageWords } from "./title.js";

/**
 * @typedef {{name: string, gets: string, costs: string}} Option
 * @typedef {{topic: string, options: Option[], pick: number, notHere?: {thing: string, why: string, word: string},
 *   chosen?: number, who?: "you"|"sam", quote?: string, how?: "card"|"sentence"}} Decision `pick` and `chosen` count
 *   from 1; `how`: answered by the page's words for a card, or in a sentence the model recorded
 * @typedef {{id: string, name: string, says: string, area: "see"|"knows"}} Thing
 * @typedef {{things: Thing[], later: string[], minutes: number}} Plan
 * @typedef {{ok: true}|{ok: false, why: string}} Done
 */

/** Why words that may reach her lines were refused. */
const UNSAYABLE = "Write it as the person would say it: no number of seven digits or more, no path or slash, and no model's or company's name.";

/** Why a decision or the plan waits for the two questions, with what to do now and when it may stand. */
const WAITS = (what) =>
  `Not yet: ${what} waits while you ask the person your two questions, who it is for and whether anyone relies on it for something that matters. ` +
  `For now, sketch and keep the brief in their words, and leave ${what} out of your final message. ` +
  `It may stand once the brief holds who it is for and what it must never do, or from the person's third turn on.`;

/** What a thread on a made project is told every turn, in the words her own instructions there have. */
const MADE = "This project is made already. Who it is for, and whether anyone relies on it, were asked when it was made: do not ask them again.";

/** @returns {Done} */
const no = (why) => ({ ok: false, why });
const yes = { ok: true };

/**
 * The pending state of one making thread.
 *
 * @param {object} [options]
 * @param {boolean} [options.started] the thread is of a call on a project that is started already: the two
 *   questions were asked when it was made and are not asked again, and its first look is the project itself
 * @param {(fact: import("./record.js").Fact) => void} [options.keep] told each line of the brief, each decision
 *   answered and each word of something that cannot be built here, as it is kept
 */
export function createPending({ started = false, keep = () => {} } = {}) {
  /** The person's lines of this call, each as it was carried. */
  const heard = [];
  /** The turns so far that carried a line of the person's, the page's typed words for a choice among them. */
  let turns = 0;
  /** What the turn under way added, until it ends: whether it counted, and where its lines begin in `heard`. */
  let open = null;
  let sketches = 0;
  let name = "";
  /** @type {string[]} */
  let parts = [];
  /** @type {{kind: string, quote: string}[]} */
  const brief = [];
  /** @type {Decision|null} */
  let decision = null;
  /** @type {Decision[]} */
  const decisions = [];
  /** @type {Plan|null} */
  let plan = null;
  const settled = [];
  /** The person's last words when each decision was put, by its topic: the wish that raised it. */
  const raisedBy = new Map();
  /** The wish that raised the decision the turn under way answered by a card; "" for none. */
  let answered = "";

  /**
   * The person's own words for `quote`, as they said them in one line, when it is there, case, punctuation and
   * spacing aside; or "". What is kept is theirs, never the model's spelling of it.
   */
  function own(quote) {
    if (typeof quote !== "string" || CONTROL.test(quote)) return "";
    const needle = plainOf(quote).split(" ").filter(Boolean);
    if (needle.length === 0) return "";
    for (const line of heard) {
      const span = spanIn(line, needle);
      if (span.length > QUOTE_MAX) return "";
      // A capital the line gave only for starting a sentence, which the quote does not have, is not kept.
      if (span) return /^\p{Ll}/u.test(quote.trim()) && span.charAt(0) === quote.trim().charAt(0).toUpperCase() ? span.charAt(0).toLowerCase() + span.slice(1) : span;
    }
    return "";
  }
  /** Whether `quote` is in one line the person said. */
  const quoted = (quote) => own(quote) !== "";

  /** Whether the two questions still come first: a decision and the plan wait. */
  function asking() {
    if (started || turns > ASKING_TURNS) return false;
    return !(brief.some((line) => line.kind === "for") && brief.some((line) => line.kind === "limits"));
  }

  /** The standing decision is answered: who chose, and which. */
  function close(chosen, who, quote, how = "card") {
    decision = { ...decision, chosen, who, how, ...(quote ? { quote } : {}) };
    decisions.push(decision);
    keep({ type: "decision", decision, how });
    decision = null;
  }

  return {
    /**
     * The lines one turn carried; a turn with a line of the person's is one of theirs. A line the page wrote for a choice answers the decision that
     * stands: "I choose 2: …" for the person, "You decide: I take your pick, 1: …" for her. The card is the one
     * the line names, wherever it stands now (the decision may have been put again, in another order); a line
     * naming no card of it is set aside. With none standing, it answers again the last one answered, while no
     * plan stands on it: the page had shown that one open again, when the request that first carried the answer
     * failed after it was heard here.
     *
     * @param {{who: string, text: string}[]} lines
     */
    hear(lines) {
      answered = "";
      const counted = lines.some((line) => line.who === "person");
      if (counted) turns += 1;
      open = { counted, from: heard.length };
      // The words the page acted on for a choice, spoken: the person's own for the card it chose (`choice`).
      // A line longer than any quote, or with a control character, keeps no quote, as a press keeps none.
      const choice = lines.filter((line) => line.who === "person" && line.choice === true && !line.typed).pop()?.text;
      const spoken = typeof choice === "string" && text(choice, QUOTE_MAX) && !CONTROL.test(choice) ? choice.trim() : undefined;
      for (const line of lines) {
        if (line.who !== "person") continue;
        const mine = line.typed ? YOURS.exec(line.text.trim()) : null;
        const hers = line.typed ? HERS.exec(line.text.trim()) : null;
        // The page's words for a choice hold a card's name, which the model wrote: they close the decision and are
        // never the person's to quote.
        if (!mine && !hers) {
          heard.push(line.text);
          continue;
        }
        const name = plainOf((mine ?? hers)[1]);
        const who = mine ? "you" : "sam";
        const last = decision ?? (plan === null && decisions.length > 0 ? decisions[decisions.length - 1] : null);
        const n = last ? last.options.findIndex((option) => plainOf(option.name) === name) + 1 : 0;
        if (n === 0) continue;
        // Her pick, when told to choose, is never the person's to quote.
        const quote = who === "you" && spoken ? spoken : undefined;
        answered = raisedBy.get(plainOf(last.topic)) ?? "";
        if (decision) close(n, who, quote);
        else {
          decisions[decisions.length - 1] = { topic: last.topic, options: last.options, pick: last.pick, ...(last.notHere ? { notHere: last.notHere } : {}), chosen: n, who, how: "card", ...(quote ? { quote } : {}) };
          keep({ type: "decision", decision: decisions[decisions.length - 1], how: "card", again: true });
        }
      }
    },
    /**
     * The turn that last heard ended. When its answer never reached the page (it failed, or the page let go),
     * the page sends its lines again with the next question, so the turn is taken back: its count and the lines
     * it added. What its tools put stands.
     *
     * @param {boolean} delivered
     */
    ended(delivered) {
      if (open && !delivered) {
        if (open.counted) turns -= 1;
        heard.length = open.from;
      }
      open = null;
    },
    quoted,
    /**
     * The person's words that raised the decision the turn under way answered with a card: a change that begins with
     * that answer is titled by them, never by the card's name ("Start now"). "" for none.
     *
     * @returns {string}
     */
    wish: () => answered,
    /**
     * A sketch is on the board: its name for now and the parts it marks.
     *
     * @param {{name: string, parts: string[]}} sketch
     * @returns {number} its number
     */
    sketch(sketch) {
      sketches += 1;
      name = sketch.name;
      parts = sketch.parts;
      return sketches;
    },
    /**
     * @param {string} kind
     * @param {string} quote
     * @param {string} [strikes] with `decided`: the settled line the person's choice overrules
     * @returns {Done}
     */
    brief(kind, quote, strikes) {
      if (!BRIEF_KINDS.includes(kind)) return no(`kind must be one of ${BRIEF_KINDS.join(", ")}`);
      if (strikes !== undefined && (kind !== "decided" || !text(strikes, SETTLED_LINE_MAX))) return no(`strikes is for decided: the settled line it overrules, ${SETTLED_LINE_MAX} characters at most.`);
      if (!text(quote, QUOTE_MAX)) return no(`quote must be the person's words, ${QUOTE_MAX} characters at most`);
      if (!enough(kind, quote)) return no(`“${quote.trim()}” is too little to stand for ${kind}: quote more of the person's own words.`);
      const words = own(quote);
      if (!words) return no(`“${quote.trim()}” is not in what the person said in this call. Quote their own words, as they said them.`);
      if (GATHERED.includes(kind)) {
        if (brief.filter((line) => line.kind === kind).length >= LATER_MAX) return no(`${LATER_MAX} ${kind} lines at most.`);
      } else {
        const at = brief.findIndex((line) => line.kind === kind);
        if (at !== -1) brief.splice(at, 1);
      }
      brief.push({ kind, quote: words });
      if (strikes !== undefined) {
        const at = settled.findIndex((line) => plainOf(line) === plainOf(strikes));
        if (at !== -1) settled.splice(at, 1);
      }
      keep({ type: "brief", kind, quote: words, ...(strikes !== undefined ? { strikes: strikes.trim() } : {}) });
      return yes;
    },
    /**
     * Put a decision before the person, or record the answer they gave in a sentence.
     *
     * @param {unknown} input
     * @param {{kept?: boolean}} [project] whether the project keeps steps with files: only then may a card go back
     * @returns {{ok: true, decision: Decision, answered: boolean}|{ok: false, why: string}}
     */
    decide(input, { kept = started } = {}) {
      if (!isObject(input) || !text(input.topic, FIELD_MAX)) return no("topic is missing: a few words for what is to be decided");
      const topic = input.topic.trim();
      if (!sayable(topic)) return no(UNSAYABLE);
      if (input.chosen !== undefined) {
        if (!decision) return no("No decision stands, so there is nothing to answer.");
        if (plainOf(decision.topic) !== plainOf(topic)) return no(`The decision that stands is “${decision.topic}”.`);
        if (!Number.isInteger(input.chosen) || input.chosen < 1 || input.chosen > decision.options.length) return no(`chosen must be the number of an option, 1 to ${decision.options.length}`);
        const words = text(input.quote, QUOTE_MAX) ? own(input.quote) : "";
        if (!words) return no("quote must be the person's own words for their choice, as they said them in this call.");
        const n = input.chosen;
        close(n, "you", words, "sentence");
        return { ok: true, decision: decisions[decisions.length - 1], answered: true };
      }
      if (decision && plainOf(decision.topic) !== plainOf(topic)) return no("A decision is open. Wait for the person's answer.");
      const options = input.options;
      // A card that goes back names a step of a started project: never before one is started.
      const backs = Array.isArray(options) ? options.filter((option) => isObject(option) && option.back !== undefined) : [];
      if (backs.length > 0 && !kept) return no("back is for a started project's steps: there are none yet.");
      if (!backs.every((option) => Number.isInteger(option.back) && option.back >= 1 && option.back <= 999_999)) return no("back must be the number of a step, as the board lists them.");
      if (backs.length > 1) return no("One card at most goes back; the others leave the project as it is.");
      // The decision that stands, put again, was let on already.
      if (!decision && asking()) return no(WAITS("a decision"));
      const whole = (option) => isObject(option) && text(option.name, FIELD_MAX) && text(option.gets, FIELD_MAX) && text(option.costs, FIELD_MAX);
      if (!Array.isArray(options) || options.length < OPTIONS_MIN || options.length > OPTIONS_MAX || !options.every(whole)) {
        return no("Give two or three options, each with a name, what the person gets and what it costs.");
      }
      if (!options.every((option) => [option.name, option.gets, option.costs].every(sayable))) return no(UNSAYABLE);
      if (!Number.isInteger(input.pick) || input.pick < 1 || input.pick > options.length) return no(`pick must be the number of the option you would take, 1 to ${options.length}`);
      let notHere;
      if (input.notHere !== undefined) {
        const line = input.notHere;
        if (!isObject(line) || !text(line.thing, FIELD_MAX) || !text(line.why, FIELD_MAX) || !text(line.word, QUOTE_MAX)) return no("notHere needs the thing, why it cannot be built here, and the person's word for it.");
        if (![line.thing, line.why, line.word].every(sayable)) return no(UNSAYABLE);
        const word = own(line.word);
        if (!word) return no(`“${line.word.trim()}” is not in what the person said in this call. Quote their own words, as they said them.`);
        notHere = { thing: line.thing.trim(), why: line.why.trim(), word };
        keep({ type: "later", words: notHere.word, why: notHere.why });
      }
      // The wish is the person's: a choice's typed words and the page's own (a finish, a try again, a mend) are not.
      const wished = [...heard].reverse().find((line) => !YOURS.test(line.trim()) && !HERS.test(line.trim()) && !pageWords(line));
      if (typeof wished === "string" && wished.trim() !== "") raisedBy.set(plainOf(topic), wished.trim());
      decision = {
        topic,
        options: options.map((option) => ({ name: option.name.trim(), gets: option.gets.trim(), costs: option.costs.trim(), ...(option.back !== undefined ? { back: option.back } : {}) })),
        pick: input.pick,
        ...(notHere ? { notHere } : {}),
      };
      return { ok: true, decision, answered: false };
    },
    /**
     * @param {unknown} input
     * @returns {{ok: true, plan: Plan, settled: string[]}|{ok: false, why: string}}
     */
    plan(input) {
      if (decision) return no("A decision is open. The plan waits for the person's answer.");
      if (asking()) return no(WAITS("the plan"));
      if (!isObject(input) || !Array.isArray(input.things) || input.things.length === 0 || input.things.length > THINGS_MAX) return no(`things must be a list of 1 to ${THINGS_MAX} things the person will have`);
      const things = [];
      for (const [at, thing] of input.things.entries()) {
        if (!isObject(thing) || typeof thing.id !== "string" || !ID.test(thing.id)) return no(`thing ${at + 1}: id must be small letters, digits and dashes, the data-part it marks`);
        if (!text(thing.name, FIELD_MAX) || !text(thing.says, FIELD_MAX)) return no(`thing ${at + 1} needs a name and what it shows, in the person's words`);
        if (thing.area !== "see" && thing.area !== "knows") return no(`thing ${at + 1}: area must be see (what the person sees) or knows (what it knows)`);
        for (const words of [thing.name, thing.says]) if (FILE_NAME.test(words)) return no(`A plan names things the person sees, never files or paths: “${words}”.`);
        if (!sayable(thing.name) || !sayable(thing.says)) return no(UNSAYABLE);
        things.push({ id: thing.id, name: thing.name.trim(), says: thing.says.trim(), area: thing.area });
      }
      const ids = things.map((thing) => thing.id);
      if (new Set(ids).size !== ids.length) return no("Each thing has an id of its own.");
      if (parts.length > 0 && (ids.length !== parts.length || ids.some((id) => !parts.includes(id)))) {
        return no(`The plan's things are the sketch's marked parts: the sketch has ${parts.join(", ")}; the plan has ${ids.join(", ")}.`);
      }
      const later = Array.isArray(input.later) ? input.later : [];
      if (!later.every((line) => text(line, FIELD_MAX)) || later.length > LATER_MAX) return no(`later is a list of at most ${LATER_MAX} short lines`);
      for (const words of later) if (FILE_NAME.test(words)) return no(`A plan names things the person sees, never files or paths: “${words}”.`);
      if (!later.every(sayable)) return no(UNSAYABLE);
      const given = Array.isArray(input.settled) ? input.settled : [];
      if (!given.every((line) => text(line, SETTLED_LINE_MAX)) || given.length > SETTLED_MAX) return no(`settled is a list of at most ${SETTLED_MAX} lines of ${SETTLED_LINE_MAX} characters`);
      if (!given.every(sayable)) return no(UNSAYABLE);
      if (!Number.isInteger(input.minutes) || input.minutes < 1 || input.minutes > 30) return no("minutes is how long building it would take, 1 to 30");
      plan = { things, later: later.map((line) => line.trim()), minutes: input.minutes };
      settled.length = 0;
      settled.push(...given.map((line) => line.trim()));
      return { ok: true, plan, settled: [...settled] };
    },
    /** @returns {Done} */
    settle(what) {
      if (!plan) return no("Put the plan first, then what you settled.");
      if (!text(what, SETTLED_LINE_MAX)) return no(`what is one short line, ${SETTLED_LINE_MAX} characters at most`);
      if (!sayable(what)) return no(UNSAYABLE);
      if (settled.length >= SETTLED_MAX) return no(`${SETTLED_MAX} settled lines at most.`);
      settled.push(what.trim());
      return yes;
    },
    /** What stands now, for the model's next turn: a few plain lines. */
    summary() {
      const lines = [];
      if (sketches > 0) lines.push(`Sketch ${sketches} is on the board, called ${name} for now, marking: ${parts.join(", ") || "nothing"}.`);
      else if (!started) lines.push("No sketch is on the board yet.");
      if (brief.length > 0) lines.push(`The brief, in the person's words: ${brief.map((line) => `${line.kind} “${line.quote}”`).join("; ")}.`);
      for (const done of decisions) lines.push(`Decided: ${done.topic}: ${done.chosen}, ${done.options[done.chosen - 1].name}, ${done.who === "sam" ? "your pick, the person said you decide" : "the person's choice"}.`);
      if (decision) lines.push(`A decision stands, waiting for the person: ${decision.topic}.`);
      else if (asking()) lines.push("Your two questions come first this turn: a decision and the plan wait, unless the brief comes to hold who it is for and what it must never do.");
      if (started) lines.push(MADE);
      if (plan) lines.push(`The plan stands: ${plan.things.map((thing) => thing.name).join(", ")}.${settled.length ? ` You settled: ${settled.join("; ")}.` : ""}`);
      return lines.join("\n");
    },
    /** What is kept, as a test or the server's log reads it. */
    get state() {
      return { heard: [...heard], turns, sketches, name, parts: [...parts], brief: brief.map((line) => ({ ...line })), decision, decisions: [...decisions], plan, settled: [...settled] };
    },
  };
}
