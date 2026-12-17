/**
 * "The story so far" of a started project, and her opening on it, from the
 * facts the server joins of its record and its steps (`GET /record`,
 * `src/brain/make/record.js`). Pure, and shared: the page draws the story on
 * the Flow and in the card under the Page, the server writes it into the
 * project's mirror and makes her opening from the same facts as it mints the
 * call.
 *
 * Nothing here is made up: every word comes from the facts, and a part with
 * nothing in it is left out. Quotation marks mean the person said it: only
 * a line the server checked against what they said is marked `quoted`.
 */
import { RECORD_TYPED, inSentence, ownTitle, spokenTitle, tellable, theirs, wishOf } from "./words.js";

export { wishOf };

/**
 * @typedef {object} Facts what `GET /record` answers
 * @property {{id: string, name: string, started: true}} project
 * @property {boolean} kept whether the project has a record at all, or only its steps
 * @property {{kind: "what"|"for"|"limits", quote: string, at: number, was?: {quote: string, at: number}}[]} brief
 * @property {{topic: string|null, chosen: string, quote?: string, at: number, how: "card"|"sentence"|"keep"}[]} decided
 * @property {{topic: string, chosen: string, at: number, by?: string}[]} chose `by`: the persona who chose
 * @property {{what: string, at: number|null, by?: string}[]} settled `by`: the persona who settled it; none when only a
 *   step says it
 * @property {{n: number, title: string, kind: string, at: number, things: string[]}[]} built
 * @property {number} takenBack
 * @property {{words: string, n: number, at: number}[]} waiting
 * @property {{words: string, quoted: boolean, why?: string}[]} later
 * @property {{words: string, at: number, quoted: boolean}|null} next `quoted`: the person's words; else the words of
 *   the decision Next time answered, kept as it was chosen
 * @property {boolean|null} [shown] whether the made page, as it last checked the project as it stands, drew what the
 *   person sees: `false` it did not open for them, `null` not checked since the project last changed
 * @property {{n: number, title: string, first: boolean, in: string[], notIn: string[]|null}|null} cut
 * @property {number|null} at
 *
 * @typedef {{text: string, quoted?: true, label?: string, said?: string, changed?: string, was?: string, why?: string}} Line
 * @typedef {{key: string, head: string, lines: Line[], foot?: string}} Section
 */

/** The two cards of a change that would not fit in the call's time left, by their names. */
export const NEXT_TIME = "Next time";
export const START_NOW = "Start now";

/** The story's words. */
export const STORY = Object.freeze({
  title: "The story so far",
  brief: "THE BRIEF",
  decided: "YOU DECIDED",
  /** With no persona known for a line, the head says no name. */
  chose: (persona) => (persona ? `${persona.toUpperCase()} CHOSE` : "CHOSE"),
  settled: (persona) => (persona ? `${persona.toUpperCase()} SETTLED` : "SETTLED"),
  built: "BUILT",
  waiting: "WAITING FOR YOU",
  later: "LATER",
  next: "NEXT",
  saidOn: (day) => (day === "today" || day === "yesterday" ? `You said this ${day}` : `You said this on ${day}`),
  changed: (day) => `changed ${day}`,
  keepThat: "Say “keep that” to make it yours",
  /** Her opening's question when nothing is left for later and nothing is next. */
  ask: "What would you like to change?",
  /** A brief line's kind, as its chip says it. */
  kinds: Object.freeze({ what: "What", for: "For", limits: "Limits" }),
});

const DAY_MS = 86_400_000;
const WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: "long" });
const DATE = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "long" });
/** A day as a file read on another day says it: always the date, with its year ("20 November 2026"). */
const DATED = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" });
const dateOf = (at) => (Number.isFinite(at) && at > 0 ? DATED.format(new Date(at)) : "");

/** Midnight of the day `at` falls in, in this computer's own zone. */
const midnight = (at) => {
  const day = new Date(at);
  day.setHours(0, 0, 0, 0);
  return day.getTime();
};

/**
 * A day as the page's reader says it: "today", "yesterday", the weekday within the last week, a date before
 * that; in this computer's own zone. Empty for no time.
 *
 * @param {number|null|undefined} at milliseconds
 * @param {number} now
 * @returns {string}
 */
export function dayWord(at, now) {
  if (!Number.isFinite(at) || at <= 0) return "";
  const days = Math.round((midnight(now) - midnight(at)) / DAY_MS);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return WEEKDAY.format(new Date(at));
  return DATE.format(new Date(at));
}

const first = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const plainOf = (text) =>
  String(text ?? "")
    .toLowerCase()
    .replace(/[‘’'`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const unique = (names) => {
  const seen = new Set();
  return names.filter((name) => {
    const key = plainOf(name);
    if (key === "" || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

/**
 * The story, in sections in a fixed order, each left out when it has nothing. `dates`: every day is a date, never
 * "today" or a weekday, for a file that is read on another day than it was written.
 *
 * @param {Facts} facts
 * @param {{now?: number, dates?: boolean}} [options]
 * @returns {{title: string, sections: Section[]}}
 */
export function storyOf(facts, { now = Date.now(), dates = false } = {}) {
  const day = (at) => (dates ? dateOf(at) : dayWord(at, now));
  const saidOn = (at) => (day(at) ? { said: STORY.saidOn(day(at)) } : {});
  const sections = [
    {
      key: "brief",
      head: STORY.brief,
      lines: facts.brief.map((line) => ({
        label: STORY.kinds[line.kind] ?? first(line.kind),
        text: line.quote,
        quoted: true,
        ...saidOn(line.at),
        ...(line.was ? { was: line.was.quote, ...(day(line.at) ? { changed: STORY.changed(day(line.at)) } : {}) } : {}),
      })),
    },
    {
      key: "decided",
      head: STORY.decided,
      // A card's name is the model's words; only the person's own words for it stand in quotes.
      lines: facts.decided.map((one) =>
        one.how === "sentence" && one.topic === null
          ? { text: one.chosen, quoted: true, ...saidOn(one.at) }
          : { label: one.topic ?? "", text: inSentence(one.chosen), ...(one.quote ? { said: `“${one.quote}”${day(one.at) ? ` · ${STORY.saidOn(day(one.at))}` : ""}` } : {}) },
      ),
    },
    ...byPersona(facts.chose).map(([by, lines], at, all) => ({
      key: "chose",
      head: STORY.chose(by),
      lines: lines.map((one) => ({ label: one.topic, text: inSentence(one.chosen) })),
      // "keep that" takes the newest of her choices: it is said once, under the last.
      ...(at === all.length - 1 ? { foot: STORY.keepThat } : {}),
    })),
    ...byPersona(facts.settled).map(([by, lines]) => ({ key: "settled", head: STORY.settled(by), lines: lines.map((one) => ({ text: one.what })) })),
    { key: "built", head: STORY.built, lines: builtLines(onceOf(facts.built), day) },
    { key: "waiting", head: STORY.waiting, lines: facts.waiting.map((one) => ({ text: one.words })) },
    { key: "later", head: STORY.later, lines: facts.later.map((one) => ({ text: one.words, ...(one.quoted ? { quoted: true } : {}), ...(one.why ? { why: one.why } : {}) })) },
    { key: "next", head: STORY.next, lines: facts.next ? [facts.next.quoted === false ? { text: facts.next.words } : { text: facts.next.words, quoted: true, ...saidOn(facts.next.at) }] : [] },
  ];
  return { title: STORY.title, sections: sections.filter((section) => section.lines.length > 0) };
}

/**
 * Lines grouped by who made them, in the order each persona first comes: a section of the story for each.
 *
 * @template {{by?: string}} T
 * @param {T[]} lines
 * @returns {[string, T[]][]}
 */
function byPersona(lines) {
  const groups = new Map();
  for (const line of lines) {
    const by = typeof line.by === "string" ? line.by.trim() : "";
    groups.set(by, [...(groups.get(by) ?? []), line]);
  }
  return [...groups];
}

/** A step's title without a cut's head. */
const uncut = (title) => String(title ?? "").replace(/^Cut off:\s*/, "");
/**
 * Whether `title` is the page's own words that finish `cut` ("Finish {its wish}."), whole or as a title cut at a word
 * with "…" (as an older copy titled a finishing step).
 */
const finishWords = (cut, title) => {
  const words = RECORD_TYPED.finish(cut.title);
  return title.replace(/\.$/, "") === words.replace(/\.$/, "") || (title.endsWith("…") && title.length > "Finish ".length + 1 && words.startsWith(title.slice(0, -1)));
};
/**
 * Whether `step` finished `cut`, the step just before it: a step that made something, titled as the cut step without
 * its head, or with the page's own words for that cut. A change asked in other words that begin "Finish " is its own.
 */
const finishing = (cut, step) => cut?.kind === "cut" && (step.kind === "change" || step.kind === "built") && (String(step.title) === uncut(cut.title) || finishWords(cut, String(step.title)));

/**
 * The steps that made something, each change once: a step a call cut off that the step just after it finished is one
 * thing with it, the finish named by the cut's wish and kept at its own time (`finished` marks it). A going back given
 * between the two keeps them apart. A first build's finish keeps what the cut build made, then what it made itself.
 *
 * @template {{title: string, kind: string, things?: string[]}} S
 * @param {S[]} built the first first
 * @returns {(S & {finished?: true})[]}
 */
export function onceOf(built) {
  const once = [];
  for (const step of built ?? []) {
    const before = once[once.length - 1];
    if (!finishing(before, step)) once.push(step);
    else {
      const things = once.length === 1 && Array.isArray(step.things) ? { things: unique([...(before.things ?? []), ...step.things]) } : {};
      once[once.length - 1] = { ...step, ...things, title: uncut(before.title), finished: true };
    }
  }
  return once;
}

/** What a step built, in words: its things, else the person's words of its title (a mend as the mend), never a title of the server's own. */
const builtWords = (step) => {
  if (step.things.length > 0) return step.things;
  const wish = wishOf(step.title);
  return wish.startsWith("the mend") ? [wish.replace(/[“”]/g, "")] : ownTitle(step.title) ? [spokenTitle(ownTitle(step.title))] : [];
};

/** The built steps by day, the first first: each day's things and changes in one line. */
function builtLines(built, day) {
  const days = new Map();
  for (const step of built) {
    const label = first(day(step.at) || "");
    const words = builtWords(step);
    if (words.length === 0) continue;
    days.set(label, [...(days.get(label) ?? []), ...words]);
  }
  return [...days].map(([label, words]) => ({ ...(label ? { label } : {}), text: unique(words.map(inSentence)).join(", ") }));
}

/** Names in one breath: "the chart and the times". */
const listed = (names) => (names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);
/**
 * Words she may be given, in a sentence; or none: no path, no file's name, no seven digits in a row, no model's or
 * company's name, no control character.
 *
 * @param {unknown} name
 * @returns {string}
 */
export const sayable = (name) => (tellable(name) ? inSentence(name.trim()) : "");
/** Whether a name is a plural ("the times"), which takes "are". */
const plural = (name) => /[^su]s$/i.test(name.trim().split(/\s+/).pop() ?? "");
/** What of a step is in: "the chart's in", "the page and the chart are in"; "" for nothing. */
const isIn = (names) => (names.length === 0 ? "" : names.length === 1 && !plural(names[0]) ? `${names[0]}'s in` : `${listed(names)} are in`);
const COUNT = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];

/** The most words of a wish she says in her opening or closing line. */
const WISH_WORDS = 8;
/** The most words of her opening: past it, she says less (`bounded`). */
const OPENING_WORDS = 40;

/**
 * A wish as she says it in one breath: cut at a word to eight words, ending "…".
 *
 * @param {string} words
 * @returns {string}
 */
export function brief(words) {
  const all = String(words ?? "").trim().split(/\s+/).filter(Boolean);
  if (all.length <= WISH_WORDS) return all.join(" ");
  return `${all.slice(0, WISH_WORDS).join(" ").replace(/[,;:.…\s]+$/u, "")}…`;
}
/** Every wish quoted in `text` (“…”) said in one breath. */
const briefly = (text) => String(text ?? "").replace(/“([^”]*)”/g, (_, words) => `“${brief(words)}”`);
const wordCount = (text) => text.split(/\s+/).filter(Boolean).length;
/** The first of her lines, the fullest first, that is forty words at most; else the last, the shortest. */
const bounded = (lines) => lines.find((line) => wordCount(line) <= OPENING_WORDS) ?? lines[lines.length - 1];

/**
 * Names and wishes as she says them in one breath: each wish of eight words at most, `max` at most and how many more
 * ("the chart, the times", "four more"). Two that read the same once shortened are named once; the other is counted.
 *
 * @param {string[]} items names and wishes she may say, in the order she says them
 * @param {number} [max]
 * @returns {string[]}
 */
function fewOf(items, max = 2) {
  const all = unique(items.filter(Boolean));
  const named = unique(all.map(briefly)).slice(0, max);
  const more = all.length - named.length;
  return more > 0 ? [...named, `${COUNT[more] ?? more} more`] : named;
}

/**
 * What was got, said in one breath: the newest first as given, two at most and how many more ("the chart, the times
 * and four more"); a wish in it of eight words at most.
 *
 * @param {string[]} items names and wishes she may say, the newest first
 * @param {number} [max] the most named
 * @returns {string} "" for none
 */
export const gotOf = (items, max = 2) => listed(fewOf(items, max));

/**
 * Her opening on a started project, from its facts (the conversation's two lines): after a cut, the question it left;
 * after a hold, that it holds halfway and "Carry on?"; otherwise a welcome back with what was last got, what was left
 * for later and what is next. A part that is empty or that she may not say is left out; what the made page has not
 * shown since it last changed is never said to be got, and a page that did not open for the person is not spoken of
 * (its card waits on the board).
 *
 * @param {Facts} facts
 * @returns {string}
 */
export function openingOf(facts) {
  const built = onceOf(facts.built);
  if (facts.cut) {
    const cut = facts.cut;
    const title = cut.first ? "the build" : briefly(wishOf(cut.title)) || "a change";
    const inside = cut.in.map(sayable);
    const outside = cut.notIn ? fewOf(cut.notIn.map(sayable)) : [];
    const notIn = outside.length === 0 ? "" : outside.length === 1 && !plural(outside[0]) ? `${outside[0]} isn't` : `${listed(outside)} aren't`;
    const said = (max, not) => {
      const shown = fewOf(inside, max);
      return shown.length > 0 ? `: ${isIn(shown)}${not && notIn ? `, ${notIn}` : ""}.` : ".";
    };
    const line = (max, not) => `Welcome back. Last time the call ended halfway through ${title}${said(max, not)} Finish it, or take it back?`;
    // Said in one breath: past forty words, what is not in is left out, then all but one thing in is counted.
    return bounded([line(2, true), line(2, false), line(1, false)]);
  }
  const name = sayable(facts.project.name);
  const welcomeOf = (named) => (named && name ? `Welcome back to ${name}.` : "Welcome back.");
  const welcome = welcomeOf(true);
  const newest = built[built.length - 1] ?? null;
  if (newest?.kind === "held") {
    const what = built[0] === newest ? "the build" : briefly(wishOf(newest.title)) || "a change";
    const line = (named, max) => {
      const inside = isIn(fewOf(newest.things.map(sayable), max));
      return `${welcomeOf(named)} Last time ${what} was held halfway${inside ? `: ${inside}` : ""}. Carry on?`;
    };
    return bounded([line(true, 2), line(true, 1), line(false, 1)]);
  }
  if (newest && facts.shown === false) return welcome;
  const got = (max) => lastGotOf(facts, max);
  // The person's words as hers to say: "my" is "your", and words that speak of the person or of her are left out.
  const later = unique(facts.later.map((one) => sayable(theirs(one.words))).filter(Boolean)).slice(0, 1).map(brief);
  // The wish alone, in one breath: her sentence gives its own mark.
  const next = facts.next ? brief(sayable(theirs(String(facts.next.words ?? "").replace(/[\s.!?]+$/, "")))) : "";
  const said = (left, max = 2, named = true) => {
    const parts = [welcomeOf(named)];
    if (got(max)) parts.push(`Last time you got ${got(max)}${left.length > 0 ? `, and left ${listed(left)} for later` : ""}.`);
    else if (left.length > 0) parts.push(`You left ${listed(left)} for later.`);
    if (next) parts.push(`${first(next)} next?`);
    else if (left.length > 0) parts.push("Start there?");
    // With nothing for later and nothing next, the opening still asks: the call does not begin with a silence.
    else parts.push(STORY.ask);
    return parts.join(" ");
  };
  // An opening said in one breath: past forty words, what was left for later is left out, then all but one thing got
  // is counted, then the welcome leaves out the project's name.
  return bounded([said(later), said([]), said([], 1), said([], 1, false)]);
}

/**
 * What the last day got, as her opening says it: its steps the newest first, two at most and how many more; only
 * what the made page showed since it last changed. "" for nothing.
 *
 * @param {Facts} facts
 * @param {number} [max] the most named
 * @returns {string}
 */
export function lastGotOf(facts, max = 2) {
  const built = onceOf(facts.built);
  const shown = facts.shown === true ? built : built.slice(0, -1);
  const lastDay = shown.length > 0 ? midnight(shown[shown.length - 1].at) : null;
  return gotOf(
    shown
      .filter((step) => midnight(step.at) === lastDay)
      .reverse()
      .flatMap((step) => (step === built[0] ? step.things.map(sayable) : [wishOf(step.title)])),
    max,
  );
}
