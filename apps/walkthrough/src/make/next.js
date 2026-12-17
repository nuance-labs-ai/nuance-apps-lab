/**
 * Something new, asked for in a call that explains: a project opened to
 * read, or the server's own. A call's instructions and tools are fixed as it
 * starts, so nothing is made in it: the page keeps the person's words, and
 * on "start it now" (or the press under her picture) ends the call and loads
 * the page for something new with them. The page acts on the words as they
 * settle, with lines of its own for her: the explaining call is sent nothing
 * new.
 *
 * The words cross the page load in this tab's session storage, written once
 * and taken once, never in the address.
 */
import { TOLD } from "../desk.js";
import { PLEDGE_MS } from "../pledge.js";
import { phraseOf } from "../phrases.js";
import { settledWords } from "../transcript.js";
import { buildPhraseOf, plain } from "./phrases.js";
import { NEXT } from "./words.js";

/** Where the words wait across the load: this tab's session storage, under this key. */
export const NEXT_KEY = "walkthrough-next";
/** The most characters of the person's words that are kept. */
export const WORDS_MAX = 200;
/** How long after her ending line is told the call ends, if the end of her saying it is not heard first. */
const END_MS = 6_000;
/** How long a second hand-off for words the page answered is still for those words. */
const ANSWERED_MS = 10_000;
/** How long after the offer a bare "start it" is still its answer, if no question went to the model in between. */
const TAKE_MS = 120_000;

/** The phrases, in the words as the person says them, and as plain words. */
const PHRASE_SAID = /\b(?:make|build|start)\s+something\s+new\b|\bstart\s+a\s+new\s+project\b/i;
const PHRASE = /\b(?:make something new|build something new|start something new|start a new project)\b/;
/** Words that lead into a sentence and carry none of it. */
const FILLERS = "(?:actually|so|um|uh|well|okay|ok|oh|and|but|hey|right|alright|all right|yeah|yes|now|then|hmm|sam|sonia|mira)";
/** A sentence that begins so asks about making, and asks for nothing. */
const ASKS_ABOUT = /^(?:how|what|why|where|when|who|which|whose|does|did|is|was|are|were|has|have|if|whether|should|do you|would it|explain|show me|walk me through|tell me|the)\b/;
/** The words of a request that may come right before the phrase: a sentence asks to start something only so. */
const LEADS = "(?:i want to|i wanna|i would like to|id like to|id love to|i want us to|i want you to|lets|let us|can we|could we|can you|could you|would you|will you|we should|we could|please)";
/** Hedges and lead-ins that may come before a request, or between its words and the phrase. */
const HEDGES = "(?:i think|i guess|maybe|perhaps|honestly|really|just|now|actually|probably|first|next|for now|after this|after that|before that|before this|before we go on)";
/** A clause that asks for the phrase: hedges, a request's words, hedges, then the phrase; or a request joined to it by "and". */
const ASKS_FOR = new RegExp(`^(?:${HEDGES} )*(?:${LEADS} (?:${HEDGES} )*)?${PHRASE.source}|^(?:${HEDGES} )*${LEADS} (?:[a-z]+ ){1,3}and ${PHRASE.source}`);
/** A later sentence that is a question, left for the model. */
const QUESTION = /\?\s*$|^\W*(?:how|what|why|where|when|who|which|whose|does|did|is|was|are|were|has|have|can|could|would|should|do|will)\b/i;
/** Words after the phrase that say what the new thing is: kept with the phrase's own "something new". */
const SAYS_WHAT = /^\s+(?:for|that|which|to|with|about|where|so)\b/i;
/**
 * Words after the phrase, with no stop between, that name a thing: they begin with "a" or "an", they end in no time
 * or manner ("a bit later", "an hour from now", "a little differently"), and they are not, in three words or fewer, a
 * time, an amount or a manner alone ("a second", "a long time", "a different way"). "A day planner" and "a clock that
 * tells the time" are things.
 */
const NAMES_THING = /^\s+an?\s+\S/i;
/** A time or a manner at the end of the words after the phrase. */
const ENDS_WHEN = /(?:\bfrom now|\b(?:later|sooner|earlier|ago|differently))\W*$/i;
/** Three words or fewer after the phrase that are a time, an amount or a manner and nothing else. */
const ONLY_WHEN = /^\s+an?(?:\s+\S+)?\s+(?:bit|little|tad|second|sec|moment|minute|hour|day|week|month|year|while|time|way|few|couple|lot)\W*$/i;
/** A word before the phrase that says not to. */
const NOT = /\b(?:dont|do not|not|never|wont|no need to|without|instead of|doesnt|didnt|cant|cannot|shouldnt)\b/;
/**
 * "Start it now" and "start it", with the words around a request that carry none of it; and "start now", "started now",
 * "starting now", "start that now", as the hearing gives "start it now".
 */
const START_LEAD = "(?:ok|okay|yes|yeah|yep|sure|so|um|uh|oh|hmm|well|alright|all right|right|then|great|good|fine|please|lets|let us|go ahead and|can you|could you|will you|just|now|sam|sonia|mira)";
const START_TAIL = "(?:please|then|thanks|thank you|sam|sonia|mira)";
const STARTS = new RegExp(`^(?:${START_LEAD} )*(?:start it(?: now)?|start that now|start now|started now|starting now)(?: ${START_TAIL})*$`);
/** Fillers and closers at the head of the kept words, as said; her name only when a stop or a comma follows it. */
const KEPT_LEAD = /^(?:(?:actually|so|um|uh|well|okay|ok|and|like|oh|please|yeah|yes|then|right now|thanks|thank you)\b[\s,.;:!–—-]*|(?:sam|sonia|mira)[,.;:!–—-]+\s*)+/i;
/** Closers at the end of the kept words, as said ("…, please."): set aside, the stop kept. Her name only after a comma. */
const KEPT_TAIL = /(?:[\s,;:–—-]+(?:please|thanks|thank you|then|right now|okay|ok|yeah)|,\s*(?:sam|sonia|mira))+(?=[.!…]*$)/i;
/** A sentence after the phrase that is only a closer ("Thanks.", "Yeah.", her name): it says nothing of the thing. */
const ONLY_CLOSER = /^(?:(?:please|thanks|thank you|then|right now|now|okay|ok|yeah|yes|yep|sure|great|cool|sam|sonia|mira) ?)+$/;
/** A sentence after the phrase that takes the request back. */
const TAKE_BACK = /^(?:never ?mind|forget it|forget that|scratch that|cancel (?:it|that)|no thanks|lets not)\b/;
/** What follows a "no" or a "wait" that takes the request back rather than correcting its words. */
const BACK_REST = /^(?:keep|go on|carry on|continue|forget|lets not|dont|never ?mind|not now)\b/;

/** The sentences of what was said, each with the stops that end it. */
const sentencesOf = (text) => String(text ?? "").match(/(?:[^.!?]|[.!?]+(?=[^\s.!?]))+(?:[.!?]+|$)/g) ?? [];

/**
 * Whether a sentence that holds the phrase asks to start something: the clause that holds it, after a lead-in that
 * ends in a comma and with fillers set aside, opens with the phrase, or with a request's words before it ("I want
 * to", "let's", "can we") with hedges among them ("I think", "maybe"), or with a request joined to it by "and"; no
 * word before the phrase says not to; and the sentence is no question about making.
 *
 * @param {string} sentence
 */
function asksToStart(sentence) {
  // The clause that holds the phrase: what comes before a colon or a dash may say what the new thing is, and what
  // comes before a comma may lead in to it.
  const part = sentence.split(/[:;–—]|\s-\s/).find((one) => PHRASE.test(plain(one))) ?? "";
  const clause = part.split(",").find((one) => PHRASE.test(plain(one))) ?? "";
  const words = plain(clause)
    .replace(new RegExp(`^(?:${FILLERS} )*`), "")
    .replace(/\b(?:really|maybe|perhaps|honestly|probably) /g, "");
  const before = words.slice(0, Math.max(0, words.search(PHRASE)));
  return !ASKS_ABOUT.test(plain(sentence).replace(new RegExp(`^(?:${FILLERS} )*`), "")) && !NOT.test(before) && ASKS_FOR.test(words);
}

/** Whether a sentence after the phrase's takes the request back: "Never mind.", "Wait, no.", "No, keep explaining." */
function takesBack(sentence) {
  if (TAKE_BACK.test(plain(sentence))) return true;
  const back = buildPhraseOf(sentence, { cancel: true });
  return back?.do === "cancel" && (plain(back.rest) === "" || BACK_REST.test(plain(back.rest)));
}

/** Whether a sentence after the phrase's is the model's or the board's: a question, or a phrase of the board. */
const leftOver = (sentence) => QUESTION.test(sentence.trim()) || phraseOf(sentence) !== null;

/**
 * The words kept for the new call: the sentences after the last one that holds the phrase, whole; with none, what
 * follows the phrase in its own sentence after a colon, a comma or a dash. Fillers at their head are set aside,
 * the first letter is a capital, and they are cut at a word to `WORDS_MAX` characters. `""` when nothing is worth
 * keeping.
 *
 * @param {string} text what the person said
 * @returns {string}
 */
export function keptWords(text) {
  return kept(text)?.words ?? "";
}

/**
 * The words kept, whether something after them is left for the model or the board, and whether a start was said
 * after them; `null` when a sentence after the phrase's takes the request back. Sentences that are only a closer are
 * set aside.
 */
function kept(text) {
  const sentences = sentencesOf(text);
  let at = -1;
  sentences.forEach((sentence, n) => {
    if (PHRASE.test(plain(sentence))) at = n;
  });
  if (at === -1) return { words: "", more: false, starts: false };
  const words = [];
  let more = false;
  let starts = false;
  for (const sentence of sentences.slice(at + 1)) {
    if (plain(sentence) === "" || ONLY_CLOSER.test(plain(sentence))) continue;
    if (takesBack(sentence)) return null;
    if (startsIt(sentence)) {
      starts = true;
      break;
    }
    if (leftOver(sentence)) {
      more = true;
      break;
    }
    words.push(sentence);
  }
  let said = words.join(" ").trim();
  if (said === "" && !more) said = ownWords(sentences[at]);
  return { words: bound(said), more, starts };
}

/**
 * What the phrase's own sentence says of the new thing: what follows the phrase after a colon, a comma, a dash or
 * "and"; else the phrase with what follows it when that says what it is ("something new for the club"); else what
 * follows it when that names a thing ("something new a countdown to the wedding", heard with no stop); else what
 * comes before a colon or a dash ahead of the phrase. The sentence asked for it: a question mark at its end is the
 * request's, and is not kept.
 *
 * @param {string} own
 */
function ownWords(own) {
  const found = PHRASE_SAID.exec(own);
  if (!found) return "";
  const after = own.slice(found.index + found[0].length).replace(/\s*\?+\s*$/, "");
  if (/^\s*[:,–—-]/.test(after)) return after.replace(/^\s*[:,–—-]+\s*/, "").trim();
  if (/^\s+and\s/i.test(after)) return after.replace(/^\s+and\s+/i, "").trim();
  if (SAYS_WHAT.test(after)) return `${own.slice(found.index, found.index + found[0].length)}${after}`.replace(/^\S+\s+/, "").trim();
  if (NAMES_THING.test(after) && !ENDS_WHEN.test(after) && !ONLY_WHEN.test(after)) return after.trim();
  const before = own.slice(0, found.index);
  const cut = Math.max(before.lastIndexOf(":"), before.lastIndexOf("–"), before.lastIndexOf("—"), before.lastIndexOf(" - "));
  return cut > 0 ? before.slice(0, cut).trim() : "";
}

/** Fillers at the head set aside, a capital first, and cut at a word to `WORDS_MAX` characters; `""` for none. */
function bound(text) {
  let kept = text;
  kept = kept.replace(KEPT_LEAD, "").replace(KEPT_TAIL, "").replace(/\s+/g, " ").trim();
  if (!/\p{L}|\p{N}/u.test(kept)) return "";
  kept = kept.charAt(0).toUpperCase() + kept.slice(1);
  if (kept.length > WORDS_MAX) {
    const cut = kept.slice(0, WORDS_MAX - 1);
    kept = `${cut.slice(0, cut.lastIndexOf(" ") > 0 ? cut.lastIndexOf(" ") : cut.length).replace(/[\s,.;:–—-]+$/, "")}…`;
  }
  return kept;
}

/**
 * Whether `text` asks for something new to be started, and the words it keeps for it. Any length: the phrase is
 * found in it, in a sentence that asks to start something.
 *
 * @param {string} text what the person said or typed
 * @returns {{words: string, more: boolean, starts: boolean}|null} `more`: a question or a board's phrase was said after
 *   the words, and is the model's or the board's; `starts`: "start it now" was said after them, in the same breath.
 *   `null` too when a sentence after the phrase takes it back
 */
export function wantsNew(text) {
  const holding = sentencesOf(text).filter((sentence) => PHRASE.test(plain(sentence)));
  if (holding.length === 0 || !asksToStart(holding[holding.length - 1])) return null;
  return kept(text);
}

/**
 * Whether `text` is "start it now" or "start it", the whole of what was said.
 *
 * @param {string} text
 * @returns {boolean}
 */
export const startsIt = (text) => STARTS.test(plain(text));

/** Whether `text` is "start it now": it stays the offer's while the offer's notice stands. */
const startsNow = (text) => startsIt(text) && /\b(?:start it now|start that now|start now|started now|starting now)\b/.test(plain(text));

/**
 * Keep the words for the page for something new, once, in this tab's session storage. A browser that keeps nothing
 * loads that page plainly.
 *
 * @param {Pick<Storage, "setItem"|"removeItem">|null|undefined} storage
 * @param {string} words
 */
export function keep(storage, words) {
  try {
    if (typeof words === "string" && words !== "") storage?.setItem(NEXT_KEY, words.slice(0, WORDS_MAX));
    else storage?.removeItem(NEXT_KEY);
  } catch {
    // Nothing kept: the page for something new opens with nothing.
  }
}

/**
 * Take the words kept for this page: read once and removed, so a reload opens it plainly.
 *
 * @param {Pick<Storage, "getItem"|"removeItem">|null|undefined} storage
 * @returns {string} `""` for none
 */
export function take(storage) {
  try {
    const words = storage?.getItem(NEXT_KEY) ?? null;
    storage?.removeItem(NEXT_KEY);
    return typeof words === "string" && words.trim() !== "" && words.length <= WORDS_MAX ? words.trim() : "";
  } catch {
    return "";
  }
}

/**
 * @typedef {{result: (delegations: string[], text: string) => void}} Tell how the persona hears from the page
 * @typedef {{words: string, live: boolean}} Shown what stands under her picture while the offer does
 */

/**
 * The offer, on a page that explains. Its one owner: whether the server makes things, whether a call is on, the
 * words kept, the words acted on with her line for them, and the leaving.
 *
 * @param {object} options
 * @param {() => Tell|null} options.tell the call that is on
 * @param {(shown: Shown|null) => void} options.notice draw what stands under her picture, or take it away
 * @param {(words: string) => void} options.leave end the call that is on, if one is, and load the page for something
 *   new with `words`
 * @param {(words: string) => void} [options.spend] the person's spoken `words` were answered by the page: no request to
 *   the model is to carry them
 * @param {() => number} [options.now]
 * @param {typeof setTimeout} [options.setTimeout]
 * @param {typeof clearTimeout} [options.clearTimeout]
 * @param {number} [options.pledgeMs] how long her line waits for her hand-off before it is news
 * @param {number} [options.endMs] how long after her ending line the call ends at the latest
 */
export function createNext({ tell, notice, leave, spend = () => {}, now = Date.now, setTimeout: later = globalThis.setTimeout, clearTimeout: cancel = globalThis.clearTimeout, pledgeMs = PLEDGE_MS, endMs = END_MS }) {
  const state = { open: /** @type {boolean|null} */ (null), live: false, offer: /** @type {{words: string}|null} */ (null), leaving: false };
  /** The words acted on, with her line for them, whether it was told, and whether it starts the new call. */
  let acted = null;
  let pledge = null;
  let ending = null;
  let gone = false;
  /** Until when a bare "start it" is the offer's: two minutes from it, and no longer once talk went to the model. */
  let takeUntil = 0;

  const show = () => notice(state.offer ? { words: state.offer.words, live: state.live } : null);
  const same = (words) => acted !== null && settledWords(acted.words) === settledWords(words) && now() - acted.at < ANSWERED_MS;

  function finish() {
    if (gone) return;
    gone = true;
    cancel(pledge);
    cancel(ending);
    const words = state.offer?.words ?? "";
    state.offer = null;
    state.leaving = false;
    show();
    leave(words);
  }

  /** The ending is called off: the offer stands, with its press. */
  function stay() {
    cancel(ending);
    state.leaving = false;
    acted = null;
    show();
  }

  /** Her line was told: a start then ends the call once she has said it, or after a while. */
  function told() {
    acted.told = true;
    cancel(pledge);
    if (!acted.typed) spend(acted.words);
    if (!acted.starts) return;
    state.leaving = true;
    ending = later(finish, endMs);
  }

  /**
   * What `text` asks of the offer: her line for it, whether it starts the new call, and whether something said after
   * the words is the model's; `null` for talk.
   */
  function act(text) {
    if (!state.live || state.leaving || gone || text === "") return null;
    if (state.offer && startsIt(text) && (now() < takeUntil || startsNow(text))) return { line: NEXT.ending, starts: true, more: false };
    const wanted = wantsNew(text);
    if (!wanted) return null;
    if (state.open !== true) return { line: NEXT.closed, starts: false, more: wanted.more };
    state.offer = { words: wanted.words };
    takeUntil = now() + TAKE_MS;
    show();
    // "Start it now" in the same breath starts it with the words before it.
    return wanted.starts ? { line: NEXT.ending, starts: true, more: wanted.more } : { line: NEXT.offer, starts: false, more: wanted.more };
  }

  /** Whether `done` is the same line, again, for words whose line was told a moment ago: a corrected transcript. */
  const again = (done) => acted !== null && acted.told && !acted.starts && !done.starts && done.line === acted.line && now() - acted.at < ANSWERED_MS;

  /** The person's words as the call settled them: a phrase is acted on now, her line waiting for her hand-off. */
  function hear(words) {
    const text = settledWords(words);
    if (same(text)) return false;
    // "No" or "wait" while the call is ending keeps it: the offer stands, and the model answers.
    if (state.leaving && !gone && buildPhraseOf(text, { cancel: true })?.do === "cancel") {
      stay();
      return false;
    }
    const done = act(text);
    if (!done) return false;
    // Words told their line a moment ago, heard again as the call corrected them: the offer has their words now.
    if (again(done)) {
      acted.words = text;
      acted.more = done.more;
      return true;
    }
    cancel(pledge);
    acted = { words: text, line: done.line, starts: done.starts, more: done.more, told: false, at: now() };
    const mine = acted;
    pledge = later(() => {
      if (acted !== mine || mine.told) return;
      tell()?.result([], mine.line);
      told();
    }, pledgeMs);
    return true;
  }

  return {
    get state() {
      return { ...state, offer: state.offer && { ...state.offer } };
    },
    /** Whether the server makes things (`GET /make`): only then is anything kept. */
    gate(open) {
      state.open = open === true;
    },
    /**
     * A call began or ended. One that ended another way, its ending line included, leaves the offer standing with
     * its press to start it.
     */
    setLive(live) {
      state.live = live;
      if (!live) {
        cancel(pledge);
        if (acted && !acted.told) acted = null;
        // A call the person ended while it was ending loads nothing: the offer stands with its press.
        if (state.leaving) stay();
      }
      show();
    },
    /**
     * The person's words as the call settled them: a phrase is acted on now, and her line waits for her hand-off for
     * them, then is news.
     *
     * @param {string} words
     * @returns {boolean} whether the page acted on them
     */
    said: hear,
    /**
     * Typed words: a phrase is acted on as a spoken one is, and her line is given now (the page gives it).
     *
     * @param {string} words
     * @returns {string|null} her line; `null` for words that are not the offer's
     */
    typed(words) {
      const text = String(words ?? "").trim();
      // A question typed after the words is the model's: the offer stands, and her line comes as news.
      if (wantsNew(text)?.more) {
        hear(text);
        return null;
      }
      const done = act(text);
      if (!done) {
        if (text !== "") takeUntil = 0;
        return null;
      }
      cancel(pledge);
      acted = { words: text, line: done.line, starts: done.starts, more: false, told: false, at: now(), typed: true };
      told();
      return done.line;
    },
    /**
     * Whether the page answers this hand-off itself: the words it acted on as they settled get her line once; a
     * second hand-off for them is covered. A question said after them is the model's, and so is a hand-off with
     * nothing new said once her line was told.
     *
     * @param {string[]} said what the person said since the desk last looked
     * @param {string|null} delegation
     * @returns {boolean}
     */
    own(said, delegation) {
      const last = settledWords(said.at(-1) ?? "");
      if (last !== "" && !same(last) && !hear(last)) {
        // Talk went to the model: "start it" after it is the model's too.
        takeUntil = 0;
        return false;
      }
      if (acted === null || (last === "" && (acted.told || now() - acted.at >= ANSWERED_MS))) return false;
      if (last !== "" && acted.more) return false;
      if (acted.told) {
        if (!acted.typed) spend(acted.words);
        if (delegation) tell()?.result([delegation], TOLD.covered);
        return true;
      }
      tell()?.result(delegation ? [delegation] : [], acted.line);
      told();
      return true;
    },
    /**
     * Her reply ended: once she has said her ending line, the call ends.
     *
     * @param {string} reply what she said, as far as she got
     */
    spoke(reply) {
      if (state.leaving && /\bother side\b|\bending this call\b/i.test(String(reply ?? ""))) finish();
    },
    /** The press under her picture: the call ends now, with no line, and the page for something new loads. */
    press() {
      if (state.offer) finish();
    },
  };
}
