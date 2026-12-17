/**
 * The record on the page, as pure functions: the phrases the page acts on
 * for it ("keep it", "what did you do?", "keep that", and the cut's "finish
 * it" and "take it back"), her lines for them, the steps of this call, the
 * day's closing line, the clock's two cards, the time a call has left, which
 * card stands under the Page, the brief's chips drawn from the record,
 * and what the cut's card says.
 *
 * Nothing here is made up: every word comes from the facts the server gave
 * (`GET /record`, `story.js` `Facts`), the steps (`GET /changes`) or what
 * the person said in this call.
 */
import { changedOf, brokeOf } from "./build.js";
import { plain } from "./plain.js";
import { NEXT_TIME, START_NOW, brief, dayWord, gotOf, lastGotOf, onceOf, sayable, wishOf } from "./story.js";
import { RECORD, RECORD_LINES, inSentence, ownTitle, spokenTitle, theirs } from "./words.js";

/** The most chips of the record's choices, the person's and hers each, the newest: the whole lists are at the Flow. */
const CHIPS_MAX = 3;
/** The most words a phrase may be, once the words around it are set aside. */
const WORDS_MAX = 8;
/** Words that lead into a phrase and carry none of it, and words that trail one. */
const LEAD = /^(?:(?:ok|okay|yes|yeah|yep|sure|so|um|uh|oh|well|alright|all right|right|and|then|hmm|sam|sonia|mira|please|just|great|good|perfect|lets do|lets) )+/;
const TAIL = / (?:please|then|thanks|thank you|for me|sam|sonia|mira|now)$/;
/** What is left of a line once the words around it are set aside, as plain words; a phrase said twice, once. */
const core = (text) => {
  let said = plain(text);
  for (let next = said.replace(LEAD, ""); next !== said; next = said.replace(LEAD, "")) said = next;
  for (let next = said.replace(TAIL, ""); next !== said; next = said.replace(TAIL, "")) said = next;
  const half = said.split(" ");
  const once = half.slice(0, half.length / 2).join(" ");
  return half.length % 2 === 0 && half.length > 0 && once === half.slice(half.length / 2).join(" ") ? once : said;
};
/** Whether a line asks: a question about a card is talk, never the card ("Take it back?", "Finish it? Hmm."). */
const asks = (text) => String(text ?? "").includes("?");

const KEEP = /^(?:keep it|save it|save that|save this|keep this|keep it please|save it please)$/;
const DID = /^(?:what did you do|what did you do today|what have you done|what have you done today|what did we do|what did we do today|what did you do in this call|what have we done today)$/;
const KEEP_THAT = /^(?:keep that|ill keep that|lets keep that|keep that one|id like to keep that|i want to keep that)$/;
/**
 * "take that" as the hearing may give "keep that" (or as a person takes an offer); never "take that back/out". Taken
 * only where nothing else could be meant: no thing picked, and the cut's cards not standing.
 */
const TAKE_THAT = /^(?:take that|ill take that|take that one|i take that)$/;
const FINISH = /^(?:finish it|finish that|finish it off|finish that off|finish the change|one|1|first|the first|the first one|first one|number one)$/;
const TAKE = /^(?:take it back|take that back|take it out|two|2|second|the second|the second one|second one|number two)$/;

/**
 * @typedef {object} KeepWindow what stands for the record's phrases now
 * @property {boolean} [started] a project started here is open, and its first build kept or cut
 * @property {boolean} [idle] nothing is at work: no turn sent, no change, no going back asked
 * @property {boolean} [story] "The story so far" is on the board: the card under the Page, or the Flow
 * @property {boolean} [chose] a line she chose when told to stands (SAM CHOSE)
 * @property {boolean} [cut] the cut's two cards stand
 * @property {boolean} [picked] a thing of the page is picked, on the computer or a phone
 * @property {boolean} [open] a decision of the call's stands: its cards take their own names ("Keep it")
 * @typedef {{do: "keep"|"did"|"keepThat"|"finish"|"takeBack"}} KeepPhrase
 */

/**
 * What `text` asks of the record, when it is one of its phrases and its window stands; `null` for talk.
 *
 * @param {string} text as heard or typed
 * @param {KeepWindow} window
 * @returns {KeepPhrase|null}
 */
export function keepingOf(text, { started = false, idle = false, story = false, chose = false, cut = false, open = false, picked = false } = {}) {
  const said = core(text);
  if (said === "" || said.split(" ").length > WORDS_MAX) return null;
  if (cut && !asks(text) && FINISH.test(said)) return { do: "finish" };
  if (cut && !asks(text) && TAKE.test(said)) return { do: "takeBack" };
  if (story && chose && !asks(text) && (KEEP_THAT.test(said) || (!cut && !picked && TAKE_THAT.test(said)))) return { do: "keepThat" };
  if (started && idle && !open && KEEP.test(said)) return { do: "keep" };
  if (started && idle && DID.test(said)) return { do: "did" };
  return null;
}

/** The longest words a keep is quoted in. */
const SAID_MAX = 80;

/**
 * The words a "keep that" was said in, as said, when they are one of its phrases: the record quotes them. `""` for any
 * other words (or none), of which the record keeps no quote.
 *
 * @param {string} text as heard or typed
 * @returns {string}
 */
export function keptWords(text) {
  const said = String(text ?? "").replace(/\s+/g, " ").trim();
  if (said === "" || said.length > SAID_MAX || /\p{Cc}/u.test(said) || asks(said)) return "";
  const words = core(said);
  return KEEP_THAT.test(words) || TAKE_THAT.test(words) ? said : "";
}

/** The kinds of step that made something of the project's, as "what did you do?" names them. */
const MADE = new Set(["built", "change", "held", "cut"]);

/**
 * What this call did: its steps that made something, in the order made, the newest three; and whether a going back of
 * this call took one of them back.
 *
 * @param {{n: number, title: string, kind: string, at?: number, back?: {how?: string, from?: number}}[]} steps the
 *   last first, as `GET /changes` gives them
 * @param {number} since when the call went live
 * @returns {{titles: string[], tookBack: boolean}}
 */
export function didOf(steps, since) {
  const all = [...(steps ?? [])].reverse();
  const ours = all.filter((step) => Number.isFinite(step.at) && step.at >= since);
  // A step that finished a change a call cut off is that change, finished: a cut and its finish are one thing. A going
  // back stands between them as it was given; the person's own edits and a change made outside do not.
  const once = onceOf(all.filter((step) => step.kind !== "edits" && step.kind !== "outside")).filter((step) => MADE.has(step.kind));
  const made = once.filter((step) => Number.isFinite(step.at) && step.at >= since);
  const ns = new Set(ours.filter((step) => MADE.has(step.kind)).map((step) => step.n));
  const tookBack = ours.some((step) => step.kind === "back" && step.back?.how !== "bring" && ns.has(step.back?.from));
  return { titles: made.slice(-3).map((step) => (step.finished && wishOf(step.title) ? `finished ${wishOf(step.title)}` : titleOf(step.title))), tookBack };
}

/**
 * A step's title as she says it: the person's words, without a hold's or a cut's head; a first build is "the first
 * build"; a mend is the mend of what it mends, never its "Mended:" head; a change the server cut off itself is not said.
 */
const titleOf = (title) => {
  const bare = String(title ?? "").replace(/^(?:Held|Cut off):\s*/, "");
  if (/^Built [a-z0-9-]+$/.test(bare)) return "the first build";
  if (bare === "Mended the page") return "the mend";
  const own = ownTitle(title);
  if (own === "") return "";
  return /^Mended:/.test(bare) ? `the mend of ${inSentence(spokenTitle(own))}` : spokenTitle(bare);
};

/** Names in one breath: "a, b and c". */
const listed = (names) => (names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);
const first = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * Her line for "what did you do?": this call's step titles, three at most, led in so that a title (the person's wish)
 * is never heard as an order ("So far in this call, make the heading bigger; then add the days."), and that one was
 * taken back.
 *
 * @param {{titles: string[], tookBack: boolean}} did
 * @param {import("./story.js").Facts|null} [facts] what the project keeps: with nothing done, the last day's
 * @returns {string}
 */
export function didLine({ titles, tookBack }, facts = null) {
  const names = titles.map((title) => sayable(String(title ?? "").replace(/[\s.!?]+$/, ""))).filter(Boolean);
  // Nothing in this call: what the last day got, as her opening said it, when the record knows.
  const got = titles.length === 0 && facts && facts.shown !== false ? lastGotOf(facts) : "";
  // Steps of this call she may not name are counted, never said to be nothing.
  const said = names.length > 0 ? RECORD_LINES.did(names) : titles.length > 0 ? RECORD_LINES.didCount(titles.length) : "";
  if (said === "") return got ? RECORD_LINES.nothingYet(got) : RECORD_LINES.nothingDone;
  return [said, ...(tookBack ? [RECORD_LINES.tookBack] : [])].join(" ");
}

/**
 * The day's closing line: what was built today, the newest first (two at most, and how many more), what is next in one breath,
 * and that it is all kept. A part with nothing is left out; with nothing built today and nothing next there is no line
 * (`""`). Given with Next time's line, it says no next: the wish just put off is "on the list".
 *
 * @param {import("./story.js").Facts|null} facts
 * @param {number} now
 * @param {{next?: boolean}} [options]
 * @returns {string}
 */
export function closingOf(facts, now, { next: withNext = true } = {}) {
  if (!facts) return "";
  const built = onceOf(facts.built ?? []);
  const today = built.filter((step) => dayWord(step.at, now) === "today").reverse();
  // A first build is its things; a change is its wish, never the things it touched as if they were new.
  const got = gotOf(today.flatMap((step) => (step === built[0] ? step.things.map(sayable) : [wishOf(step.title)])));
  const next = withNext && facts.next ? brief(sayable(theirs(String(facts.next.words ?? "").replace(/[\s.!?]+$/, "")))) : "";
  if (!got && !next) return "";
  return RECORD_LINES.closing(got, next);
}

/**
 * Whether a decision's cards are the clock's: two, named Next time and Start now, in any order or case.
 *
 * @param {{name: string}[]|null|undefined} options
 */
export function clockCards(options) {
  if (!Array.isArray(options) || options.length !== 2) return false;
  const names = options.map((option) => plain(option.name)).sort();
  return names[0] === plain(NEXT_TIME) && names[1] === plain(START_NOW);
}

/**
 * Her line for one of the clock's cards, chosen by anyone: the page's own, never "{Number}: {name}.".
 *
 * @param {string} name
 * @returns {string|null} `null` for a card that is not one of the clock's
 */
export function clockWords(name) {
  if (plain(name) === plain(NEXT_TIME)) return RECORD_LINES.nextTime;
  if (plain(name) === plain(START_NOW)) return RECORD_LINES.startNow;
  return null;
}

/**
 * The whole seconds a call has left by the page's clock, or `null` while it does not know (never 0 for unknown).
 *
 * @param {number} endsAt milliseconds, 0 for unknown
 * @param {number} now
 * @returns {number|null}
 */
export function leftOf(endsAt, now) {
  if (!Number.isFinite(endsAt) || endsAt <= 0) return null;
  return Math.max(0, Math.round((endsAt - now) / 1000));
}

/**
 * When a call ends: the earlier of the runtime's end and the server's shorter one (`call_seconds`), either 0 for none.
 *
 * @param {number} runtime
 * @param {number} cap
 */
export function boundOf(runtime, cap) {
  const ends = [runtime, cap].filter((at) => Number.isFinite(at) && at > 0);
  return ends.length === 0 ? 0 : Math.min(...ends);
}

/**
 * Whether the short story is the card under the Page: on a project opened again, while its card would be the
 * Built one, until the call's first change or going back. A cut, a page that didn't open, a held build and a change's
 * own card keep their place; so does a decision that stands.
 *
 * @param {import("./build.js").State|null} built
 * @param {{up: boolean, facts: object|null}} kept
 * @param {boolean} [sections] whether the story has anything to say
 */
export function storyStands(built, kept, sections = true) {
  if (!built?.project || !kept?.up || !kept.facts || !sections) return false;
  if (built.phase !== "built" || built.back || changedOf(built) || brokeOf(built) || built.awaiting || built.sent) return false;
  return true;
}

/**
 * The brief's chips: the record's lines (a changed one with its old words struck and the day it changed) with this
 * call's over them, what the person decided, and what she chose when told to. A `next` line has no chip: it stands
 * under NEXT in the story. The clock's two cards are never a decision.
 *
 * @param {object} given
 * @param {{kind: string, quote: string}[]} given.brief this call's brief lines
 * @param {{name: string, who: "you"|"sam"}[]} given.decided this call's answered cards
 * @param {import("./story.js").Facts|null} given.facts
 * @param {number} given.now
 * @param {string} given.persona
 * @returns {{kind: string, words: string, tone: ""|"yours"|"hers", was?: string, changed?: string}[]}
 */
export function chipsOf({ brief, decided, facts, now, persona }) {
  const quoted = (text) => `“${text}”`;
  const chips = [];
  const words = { what: "What", for: "For", limits: "Limits", later: "Later" };
  for (const kind of ["what", "for", "limits"]) {
    const call = [...brief].reverse().find((line) => line.kind === kind);
    const kept = facts?.brief?.find((line) => line.kind === kind) ?? null;
    if (call) {
      const was = kept && plain(kept.quote) !== plain(call.quote) ? kept.quote : kept?.was && plain(kept.quote) === plain(call.quote) ? kept.was.quote : "";
      const day = kept && plain(kept.quote) === plain(call.quote) ? dayWord(kept.at, now) : "today";
      chips.push({ kind: words[kind], words: quoted(call.quote), tone: "", ...(was ? { was: quoted(was), changed: RECORD.changed(day || "today") } : {}) });
    } else if (kept) chips.push({ kind: words[kind], words: quoted(kept.quote), tone: "", ...(kept.was ? { was: quoted(kept.was.quote), ...(dayWord(kept.at, now) ? { changed: RECORD.changed(dayWord(kept.at, now)) } : {}) } : {}) });
  }
  for (const line of brief.filter((one) => one.kind === "later")) chips.push({ kind: words.later, words: quoted(line.quote), tone: "" });
  const seen = new Set();
  const once = (text) => !seen.has(plain(text)) && seen.add(plain(text));
  for (const one of (facts?.decided ?? []).slice(-CHIPS_MAX)) {
    const text = one.how === "sentence" && one.topic === null ? quoted(one.chosen) : inSentence(one.chosen).toLowerCase();
    if (once(one.chosen)) chips.push({ kind: RECORD.youDecided, words: text, tone: "yours" });
  }
  for (const line of brief.filter((one) => one.kind === "decided")) if (once(line.quote)) chips.push({ kind: RECORD.youDecided, words: quoted(line.quote), tone: "yours" });
  for (const one of decided.filter((card) => clockWords(card.name) === null)) {
    if (one.who === "sam" ? !once(`hers ${one.name}`) : !once(one.name)) continue;
    chips.push({ kind: one.who === "sam" ? `${persona} chose` : RECORD.youDecided, words: one.name.toLowerCase(), tone: one.who === "sam" ? "hers" : "yours" });
  }
  for (const one of (facts?.chose ?? []).slice(-CHIPS_MAX)) if (once(`hers ${one.chosen}`) && !seen.has(plain(one.chosen))) chips.push({ kind: one.by ? `${one.by} chose` : RECORD.chose, words: inSentence(one.chosen).toLowerCase(), tone: "hers" });
  return chips;
}

/**
 * What the cut's card says of the step the project is at: its title, what of it is in and, for a first build only,
 * what is not; and her pick (Finish it, unless nothing of it is in). The record's `cut` speaks when it names the step
 * the project is at; else the build's own, as the call that cut it saw it.
 *
 * @param {import("./build.js").State} built
 * @param {import("./story.js").Facts|null} facts
 * @returns {{title: string, in: string[], notIn: string[], first: boolean, pick: 1|2}}
 */
export function cutOf(built, facts) {
  const record = facts?.cut && facts.cut.n === built.at ? facts.cut : null;
  // Only the person's words: a first build's title and a cut the server made itself have none.
  const title = ownTitle(String(record?.title ?? built.cut?.title ?? "").replace(/^Cut off:\s*/, ""));
  const first = record ? record.first : built.kind === "build";
  const inside = record ? record.in : (built.cut?.in ?? []);
  const outside = record ? (record.notIn ?? []) : first ? (built.cut?.out ?? []) : [];
  return { title, in: inside, notIn: outside, first, pick: inside.length > 0 ? 1 : 2 };
}
