/**
 * The words the page acts on by itself on the page for something new, each
 * only while what it answers stands on the board: a card's number or name
 * and "you decide" while a decision is open, "that one" while a card is
 * pointed at too, and "build it" while the plan's card stands, also as the
 * hearing gives it when it gives it loosely ("build okay", "Build."). Out of
 * its window each is talk, for her to answer or hand off.
 *
 * A phrase is the whole of what was said, eight words at most once the words
 * around it are set aside ("okay", "let's do", "please"), in any case, and
 * with whatever stop or comma the hearing put before it: the real calls heard
 * ", two" and ". Build it". "The second one" is a phrase here, and nowhere
 * else.
 */
import { phraseOf as boardPhraseOf } from "../phrases.js";
import { plain } from "./plain.js";
import { LINES, TYPED } from "./words.js";

/** The most words a phrase may be, once the words around it are set aside. */
const WORDS_MAX = 8;

/**
 * @typedef {{options: {name: string, back?: number}[]|null, pointed: number|null, plan: boolean, pick?: number, backYes?: boolean}}
 *   Window what stands on the board: the options of a decision that is open and not yet answered (`null` for none), the
 *   card the person points at in it (from 1; `null` for none), whether the plan's card stands, her pick, and whether a
 *   bare yes takes that pick now: the 20 seconds after she asked whether to go back to a step, until she says more
 * @typedef {{do: "choose", n: number} | {do: "defer"} | {do: "that"} | {do: "build"}} Phrase what the person
 *   asked: a card by its number, her pick, the card pointed at, or to build it
 */

export { plain };

/** Words that lead into an answer and carry none of it. */
const LEAD =
  "(?:ok|okay|yes|yeah|yep|yup|sure|so|um|uh|oh|well|alright|all right|right|and|then|hmm|let me see|lets do|lets go with|lets go for|lets|go with|go for|ill take|ill go with|i choose|i pick|i want|i will take|id like|sam|sonia|mira)";
/** Words that trail one. */
const TAIL = "(?:please|then|thanks|thank you|i think|for now|i guess|sam|sonia|mira)";

/** What is left of what was said once the words around it are set aside. */
const core = (text) => new RegExp(`^(?:${LEAD} )*(.*?)(?: ${TAIL})*$`).exec(plain(text))?.[1] ?? "";
/** The words around "build it" asked as a question that leave it the go-ahead: a yes, an okay, a name, a courtesy. */
const ASK_LEAD = "(?:ok|okay|yes|yeah|sure|sam|sonia|mira)";
const ASK_TAIL = "(?:please|thanks|thank you|sam|sonia|mira)";
/** What is left of a question once only those are set aside: "so", "then", "hmm" or "I guess" make it a doubt. */
const asked = (text) => new RegExp(`^(?:${ASK_LEAD} )*(.*?)(?: ${ASK_TAIL})*$`).exec(plain(text))?.[1] ?? "";

/** Whether what was said is only words that lead into an answer ("Um.", "Oh.", "Right.", "Okay so."): it answers nothing. */
export const leadsOnly = (text) => new RegExp(`^${LEAD}(?: ${LEAD})*$`).test(plain(text));

const NUMBERS = [
  [1, "one|1|first|the first|first one|the first one|number one|number 1|option one|option 1|card one|card 1"],
  [2, "two|2|second|the second|second one|the second one|number two|number 2|option two|option 2|card two|card 2"],
  [3, "three|3|third|the third|third one|the third one|number three|number 3|option three|option 3|card three|card 3"],
].map(([n, words]) => [n, new RegExp(`^(?:${words})$`)]);
const DEFER = /^(?:you decide|you choose|you pick|your pick|your choice|your call|whatever you think|whichever you think|up to you|its up to you|you say)$/;
const THAT = /^(?:that one|this one|that|this|the one i(?:m| am) pointing at)$/;
/** A yes to her ask whether to go back to a step: a yes, maybe "go back", "do it" or "please" after it. */
const YES_BACK = /^(?:(?:yes|yeah|yep|yup|okay|ok|sure|alright|all right|right) ?)+(?:go back|do it|go ahead|please|thanks)?$|^(?:go back|do it|go ahead)(?: please)?$/;
const BUILD = /^(?:build it|build it now|go ahead and build it|build it please|lets build it|now build it)$/;
/** The words that lead into a loose go-ahead: an agreeing word, a link, a persona's name, "just", or a remark that agrees ("sounds good", "thats perfect"). */
const GO_LEAD = "(?:ok|okay|yes|yeah|yep|yup|sure|alright|all right|right|so|and|then|now|go ahead|lets go|lets|please|sam|sonia|mira|just|(?:(?:sounds|looks|that sounds|that looks|it looks|thats|that is|its) )?(?:good|great|perfect|fine|cool|nice|lovely))";
/** "I said" leads into one only at the line's head, or after a yes or an okay: after "and", "then" or "so" it tells what was said. */
const I_SAID = "(?:(?:ok|okay|yes|yeah|yep|yup) )*i said";
/** The words that may trail one. */
const GO_TAIL = "(?:now|then|please|thanks|thank you|ok|okay|yes|yeah|sure|alright|right|sam|sonia|mira)";
/**
 * The go-ahead as the hearing gives it loosely (a real call heard "Build it." as "build Okay."), in plain words: lead-ins,
 * then "build", then at most "it", "that" or "this" (maybe "all"), then trailing words. No word of it asks for anything
 * else, turns it down, puts it off, or makes "build" a noun.
 */
const GO = new RegExp(`^(?:${I_SAID} )?(?:${GO_LEAD} )*build(?: (?:it|that|this)(?: all)?)?(?: ${GO_TAIL})*$`);
/**
 * An agreeing word said into a bare "build", as heard, straight or with a pause or a dash between ("Nice build.",
 * "Nice… build", "Great - build"): a remark on a build, not a go-ahead. A stop or a comma between makes it two.
 */
const REMARK = /\b(?:good|great|perfect|fine|cool|nice|lovely)(?:\s+|\s*(?:(?:\.\s*){2,}|…|(?:[-–—]\s*)+)\s*)build\b(?!\s*-?\s*(?:it|that|this)\b)/i;
/** "Just build that" (or "this"), in plain words: only a part of the plan, not the go-ahead for all of it. */
const NARROWS = /\bjust\b.* build (?:that|this)\b/;
/** Words that may follow a question mark in the middle of a line and leave it the question it was: a courtesy, a yes, a name. */
const AFTER_ASKED = /^(?:(?:please|thanks|thank you|ok|okay|yes|yeah|sure|right|sam|sonia|mira) ?)*$/;
/**
 * The line the go-ahead is read from, as heard: the whole of it, or the question it holds when only courtesies follow
 * its question mark ("Build it now? Okay." is "Build it now?"); `null` for a line with a question mark before its last
 * word and more than courtesies after it ("Build it? Hmm, wait for the chart", "Okay? Build it?"), a doubt.
 */
function askedLine(text) {
  const raw = String(text ?? "");
  // The first question mark with a word after it.
  const mark = raw.search(/\?(?=[\s\S]*[a-z0-9])/i);
  if (mark === -1) return raw;
  return AFTER_ASKED.test(plain(raw.slice(mark + 1))) ? raw.slice(0, mark + 1) : null;
}
/** A line in the go-ahead's shape, eight words at most, as heard (`text`): the go-ahead, however it was heard. */
function goes(text) {
  const words = plain(text);
  return words.split(" ").length <= WORDS_MAX && GO.test(words) && !REMARK.test(String(text)) && !NARROWS.test(words);
}

/**
 * What `text` asks of the board, when it is a phrase of the page's and its window stands.
 *
 * @param {string} text what the person said or typed, as it was heard
 * @param {Window} window
 * @returns {Phrase|null} `null` for anything else, which is talk
 */
export function phraseOf(text, { options = null, pointed = null, plan = false, pick = 0, backYes = false } = {}) {
  // "Build it" as a whole, led into by a yes or an okay: set aside the same words as anything else.
  const said = core(text);
  // The go-ahead is mostly words `core` sets aside ("build okay"): it is read from the whole of what was said. A
  // question is a doubt ("Build all that?", "So, build it now?"), the go-ahead only in the exact forms below with a
  // yes, a name or a courtesy around them ("Okay, build it?"); a question mark inside the line is one too.
  const line = askedLine(text);
  const question = line !== null && /\?[\s.!…]*$/.test(line);
  if (plan && line !== null && !question && goes(line)) return { do: "build" };
  // She asked once whether to go back to a step the person named: in the 20 seconds after her ask, and only until she
  // says anything else, a yes takes her pick, which goes back.
  if (backYes && options && options.some((option) => Number.isInteger(option.back)) && pick >= 1 && pick <= options.length && !question && YES_BACK.test(plain(text))) return { do: "choose", n: pick };
  if (said === "" || said.split(" ").length > WORDS_MAX) return null;
  if (plan && line !== null && BUILD.test(question ? asked(line) : said)) return { do: "build" };
  if (!options) return null;
  if (DEFER.test(said)) return { do: "defer" };
  if (THAT.test(said)) return pointed !== null && pointed >= 1 && pointed <= options.length ? { do: "that" } : null;
  const number = NUMBERS.find(([, pattern]) => pattern.test(said))?.[0];
  if (number !== undefined) return number <= options.length ? { do: "choose", n: number } : null;
  // A card by its name, with or without the article it starts with.
  const bare = (name) => plain(name).replace(/^(?:the|a|an) /, "");
  const named = options.findIndex((option) => [plain(option.name), bare(option.name)].includes(said) || bare(option.name) === said.replace(/^(?:the|a|an) /, ""));
  return named === -1 ? null : { do: "choose", n: named + 1 };
}

/**
 * The card a phrase chose, and who chose it: the person for a number, a name or the card pointed at; her for
 * "you decide". `null` for a phrase that chooses no card.
 *
 * @param {Phrase} phrase
 * @param {{pick: number, pointed: number|null}} decision her pick and the card pointed at, each from 1
 * @returns {{n: number, who: "you"|"sam"}|null}
 */
export function choiceOf(phrase, { pick, pointed }) {
  if (phrase.do === "choose") return { n: phrase.n, who: "you" };
  if (phrase.do === "that") return pointed ? { n: pointed, who: "you" } : null;
  if (phrase.do === "defer") return { n: pick, who: "sam" };
  return null;
}

/**
 * Her line for a card chosen, and the words the model is sent for it, as if typed.
 *
 * @param {{n: number, who: "you"|"sam"}} choice
 * @param {string} name the card's name
 * @returns {{line: string, typed: string}}
 */
export function choiceWords({ n, who }, name) {
  return who === "sam" ? { line: LINES.hers(n, name), typed: TYPED.hers(n, name) } : { line: LINES.chosen(n, name), typed: TYPED.chosen(n, name) };
}

// ───────────── the build's phrases ─────────────

/**
 * @typedef {object} BuildWindow what stands of a build: the moments its phrases answer
 * @property {boolean} [goYes] the 20 seconds after she asked "Build it?", the plan's card standing, nothing at work
 *   and no walkthrough playing or paused: a bare yes is the go-ahead
 * @property {boolean} [cancel] the 10 seconds after a go-ahead, before its first file is written: a line that begins
 *   "no" or "wait" takes it back
 * @property {boolean} [running] a build or a change is at work
 * @property {boolean} [held] a build stands held
 * @property {boolean} [failed] a decision of the page's stands: a thing didn't show, or the page didn't open
 * @property {boolean} [failedYes] the 20 seconds after that decision was put: a bare yes is its first card
 * @property {boolean} [page] the made page is on the Page
 * @property {boolean} [undo] nothing is at work and a step stands to take back
 * @property {boolean} [goBack] the same, and no walkthrough plays or stands paused: "go back" is the walkthrough's then
 * @property {boolean} [bring] straight after a going back, nothing at work
 * @property {boolean} [compare] a change's card stands: Before and After
 * @property {boolean} [seeing] Before is on: going back is to After
 * @property {boolean} [point] Point is offered (`false` on a phone's board, where it is not)
 * @property {boolean} [broke] the page didn't open after a change: its cards are Take it back and Mend it
 * @property {boolean} [picked] a thing on the made page goes with what is said next
 *
 * @typedef {{do: "build"} | {do: "cancel", rest: string} | {do: "hold"} | {do: "carry"} | {do: "stop"} | {do: "where"}
 *   | {do: "posted"} | {do: "try"} | {do: "retry"} | {do: "leave"} | {do: "undo"} | {do: "bring"} | {do: "before"}
 *   | {do: "stop", rest: string}
 *   | {do: "after"} | {do: "point"} | {do: "letGo"}} BuildPhrase what the person asked of the build
 */

/** A bare yes: the go-ahead only in its window. An agreeing word may lead into another ("okay, sounds good"). */
const YES = /^(?:(?:yes|yeah|yep|yup|okay|ok|sure|alright|all right|right|great|perfect) )*(?:yes|yeah|yep|yup|okay|ok|sure|go ahead|do it|sounds good|go for it|lets do it|yes do it|okay do it|please do)$/;
/**
 * The words a line made only of holding and stopping is said with: said alone, repeated, with commas, with a
 * courtesy or a name. Such a line is a stop when it holds a stop word, a hold when it holds a waiting word, and
 * never anything the model is asked.
 */
const HUSH = new Set(["wait", "stop", "hold", "hang", "on", "pause", "cancel", "it", "that", "no", "nope", "okay", "ok", "please", "now", "just", "right", "there", "a", "sec", "second", "moment", "minute", "sam", "sonia", "mira", "oh", "um", "uh"]);
const STOPS = new Set(["stop", "cancel"]);
const WAITS = new Set(["wait", "hold", "hang", "pause"]);
/** A line made only of the hold and stop words: `stop` when it holds a stop word, `hold` when it holds a waiting one. */
function hushOf(words) {
  const said = words.split(" ");
  if (said.length > WORDS_MAX * 2 || !said.every((word) => HUSH.has(word))) return null;
  if (said.some((word) => STOPS.has(word))) return "stop";
  return said.some((word) => WAITS.has(word)) ? "hold" : null;
}
/** Words that carry nothing of a correction: what is left of a take-back made only of them is no correction. */
const COURTESY = /^(?:(?:a|for a)? ?(?:sec|second|moment|minute)|please|now|just|it|that|thanks|thank you|right|there|sam|sonia|mira)(?:[\s,.;:!?-]+|$)/i;
/** What follows a take-back, with the courtesy and time words before it set aside. */
function restOf(text) {
  let rest = String(text).replace(TAKEN_BACK, "");
  for (let next = rest.replace(COURTESY, ""); next !== rest; next = rest.replace(COURTESY, "")) rest = next;
  return rest.trim();
}
const HOLD = /^(?:wait|hold on|hang on|hold it|wait a (?:moment|minute|sec|second)|hold on a (?:moment|minute|sec|second)|hang on a (?:moment|minute|sec|second)|pause)$/;
const CARRY = /^(?:carry on|keep going|go on|continue|go ahead|resume|carry on please|keep at it)$/;
const STOP = /^(?:stop|stop it|stop that|stop building|cancel|cancel it|cancel that|never mind|nevermind)$/;
/**
 * A line that stops the work at its head, as heard: after any lead-in, a stop word ("stop", "cancel", "never mind"),
 * maybe asked ("Can you stop?") and maybe with what it stops ("Stop the change", "Stop changing it"), or "I take it
 * back", then a break or the line's end ("Stop the chart at midnight" asks for a chart that stops). What follows it is
 * the person's next words.
 */
/** A stop word and what it may stop, as one piece of a stop's head. */
const STOP_WORD = String.raw`(?:stop|cancel|never ?mind)\b(?:\s+(?:it|that|this|now|please|there|everything|the change|that change|this change|changing it|changing that|changing|building|the work|what youre doing|what you're doing)\b)*`;
const STOP_HEAD = new RegExp(
  String.raw`^[\s,.;:!?-]*(?:(?:okay|ok|um|uh|oh|ah|er|hmm|well|actually|sorry|so|no|nope|wait|please|sam|sonia|mira)\b[\s,.;:!?-]*)*(?:(?:(?:can|could|would|will) you (?:please |just )?)?${STOP_WORD}(?:[\s,.;:!?-]+${STOP_WORD})*|i take (?:it|that|this) back\b)(?=\s*$|\s*[,.;:!?-]|\s+(?:i|im|no|not|dont|wait|you|youre|thats|its|this|actually)\b)[\s,.;:!?-]*`,
  "i",
);
/** A courtesy or a name after a stop: what follows it is the person's next words. */
const PLEASE = /^(?:please|now|thanks|thank you|sam|sonia|mira)(?:[\s,.;:!?-]+|$)/i;
/** What follows a stop at the head of a line, with the courtesy and time words before it set aside; `null` for no such stop. */
function stopRest(text) {
  const head = STOP_HEAD.exec(String(text));
  if (!head) return null;
  let rest = String(text).slice(head[0].length);
  for (let next = rest.replace(PLEASE, ""); next !== rest; next = rest.replace(PLEASE, "")) rest = next;
  return rest.trim();
}

/**
 * Whether a line is only words of holding and stopping ("Stop.", "Wait.", "Hold on.", "Never mind."), said however the
 * hearing gives them, or whatever a turn at work takes as a stop with nothing after it ("Actually, never mind.", "Can
 * you stop?", "I take it back."): with nothing at work, such a line asks nothing of anyone.
 *
 * @param {string} text
 * @returns {boolean}
 */
export function hushOnly(text) {
  const words = plain(text);
  if (words === "") return false;
  if (hushOf(words)) return true;
  const said = core(text);
  return STOP.test(said) || HOLD.test(said) || stopRest(text) === "";
}
/** Stop words that name the change or take it back: "Cancel that change.", "Never mind the change.", "I take that back.". */
const TAKES_CHANGE = /\b(?:that|the|this|last) change\b|\btake (?:it|that) back\b|\bcancel (?:it|that)\b/;
/**
 * Whether a line of stop words names the change or takes it back. Over a change that has ended it asks for that
 * change to be taken back: it is no hush then, and goes on as words the page did not take.
 *
 * @param {string} text
 * @returns {boolean}
 */
export const takesChange = (text) => TAKES_CHANGE.test(plain(text));
const WHERE = /^(?:where are we|where are we now|where are we at|wheres it at|hows it going|how far along are we|how far along)$/;
/** Whether a line asks where the work stands ("where are we?"), whatever is at work. */
export const asksWhere = (text) => WHERE.test(core(text));
const POSTED = /^(?:keep me posted|keep me updated|keep me in the loop|tell me as it goes|let me know as it goes)$/;
const TRY = /^(?:let me try it|let me try|try it|ill try it|let me have a go|let me play with it)$/;
const RETRY = /^(?:try again|try it again|try that again|try them again|one|1|the first|first|the first one|first one|number one|mend it|have another go)$/;
const LEAVE = /^(?:two|2|the second|second|the second one|second one|number two|leave it|leave it off|leave them off|leave it for now|leave them for now|leave it off for now|leave them off for now)$/;
/** Taking the last step back, as the hearing gives it: "Undo that.", "Undo the last one.", "Okay, undo." */
const UNDO = /^(?:undo|undo (?:that|it|this|that change|this change|the change|the last one|the last change|last change|my last change|your last change|the last thing|what you just did)(?: (?:now|again))?|revert|revert (?:that|it|this)|change it back|put it back how it was)$/;
/** "Take it back", which is also the board's own words for handing it back: while a walkthrough plays it is that. */
const TAKE_BACK_WORDS = /^(?:take (?:it|that|this|the change|that change|that one|the last one|the last change) back|take back (?:that|the|my last) change)$/;
/** One step back: the walkthrough's own words while one plays or stands paused. */
const GO_BACK = /^(?:go back|go back one|go back a step|go back one step|step back|back one step|go back one change|go back to how it was)$/;
const BRING = /^(?:bring it back|bring that back|bring back|bring it back again|bring (?:that|the) change back|bring back (?:that|the) change|redo|redo that|redo it|redo (?:that|the) change|undo the undo|put it back|put that back)$/;
const BEFORE = /^(?:before|show me before|show before|show me the before|what was it before|back to before|show me (?:the old one|how it was|what it was before)|(?:let me|can i) see (?:before|the old one|how it was))$/;
const AFTER = /^(?:after|now after|show me after|show after|show me the after|back to after|(?:let me|can i) see after)$/;
/** While Before is on, going back is going back to the page now: After, never an undo. */
const AFTER_BACK = /^(?:go back|back|go back to after|back to the new one|go back to the new one|the new one|now the new one|show me the change|show the change|show me the new one)$/;
/** The words that may lead into a way back's phrase and carry none of it: a yes, a filler, a courtesy, a name, a no. */
const WAY_LEAD = "(?:ok|okay|yes|yeah|yep|yup|sure|alright|all right|right|so|and|then|um|uh|oh|ah|er|hmm|whoa|well|please|just|lets|no|nope|nah|actually|oops|sorry|ugh|wait|sam|sonia|mira)";
const WAY_TAIL = "(?:please|thanks|thank you|then|now|for me|sorry|i think|i guess|sam|sonia|mira)";
/** A line asked of the way back as said: lead-ins and trailing words set aside, a phrase said twice read once. */
function wayCore(text) {
  const line = askedLine(text);
  if (line === null) return "";
  // A question is a doubt or a question about it, never the way back: "Undo that?", "So go back?", "Can you undo that?".
  if (/\?[\s.!…]*$/.test(line)) return "";
  const words = new RegExp(`^(?:${WAY_LEAD} )*(.*?)(?: ${WAY_TAIL})*$`).exec(plain(line))?.[1] ?? "";
  const half = words.split(" ");
  if (half.length % 2 === 0 && half.length > 0 && half.slice(0, half.length / 2).join(" ") === half.slice(half.length / 2).join(" ")) return half.slice(0, half.length / 2).join(" ");
  return words;
}

/**
 * Which of the way back's phrases a line is by its shape, whatever stands on the board: `undo` (also "take it back"),
 * `goBack`, `bring`, `before` or `after`; `null` for any other line. A question is never one: it is talk.
 *
 * @param {string} text
 * @returns {"undo"|"takeBack"|"goBack"|"bring"|"before"|"after"|null}
 */
export function wayOf(text) {
  const said = wayCore(text);
  if (said === "" || said.split(" ").length > WORDS_MAX) return null;
  if (UNDO.test(said)) return "undo";
  if (TAKE_BACK_WORDS.test(said)) return "takeBack";
  if (GO_BACK.test(said)) return "goBack";
  if (BRING.test(said)) return "bring";
  if (BEFORE.test(said)) return "before";
  if (AFTER.test(said) || AFTER_BACK.test(said)) return "after";
  return null;
}
const POINT = /^(?:point|ill point|let me point|ill point at it|let me point at it|point at it)$/;
const LET_GO = /^(?:let go|let it go|let go of it|forget that one|drop the pick)$/;
/** After a change that broke the page: the first card takes it back, the second mends it. */
const TAKE_BACK = /^(?:one|1|the first|first|the first one|first one|number one)$/;
const MEND = /^(?:two|2|the second|second|the second one|second one|number two|mend it|mend that|fix it|try again|try it again)$/;

/** Words that may lead into a take-back and carry none of it ("Okay, no", "Actually, wait", "Sorry, no"). */
const BACK_WORDS = "okay|ok|um|uh|oh|ah|er|hmm|well|actually|sorry|so";
const BACK_LEAD = String.raw`(?:(?:${BACK_WORDS})\b[\s,.;:!?-]*)*`;
/** "Not yet", "not just yet", "not now", "not right now": a head of a take-back of its own. */
const NOT_YET = String.raw`not (?:just |right )?(?:yet|now)\b`;
/** A line that begins "no", "wait" or "not yet", which takes a go-ahead back in its window, and its first words. */
const TAKEN_BACK = new RegExp(String.raw`^[\s,.;:!?-]*${BACK_LEAD}(?:${NOT_YET}[\s,.;:!?-]*)?(?:(?:no|nope|wait|stop|hold on|hang on)\b[\s,.;:!?-]*)*`, "i");
/**
 * A head that says what was just asked is wrong: "that's wrong", "that is wrong", "that's not right", "that is not
 * right", "wrong", "not that". The hearing can drop the "Stop," before it, so it is a take-back of its own; the line
 * stays the person's words, for the model.
 */
const WRONG = String.raw`(?:that(?:['‘’]s|s| is) (?:wrong|not right)|wrong|not that)\b`;
/**
 * The head of a line that takes a go-ahead back, as heard, after any lead-in: "no" or "nope" only as a word of its
 * own, before a stop, a comma, the line's end or another such word ("No-one…", "Nobody…" and "No one…" take nothing
 * back); "wait", "stop", "hold on", "hang on", "not yet" (or "not now"); or a line that says it is wrong.
 */
const BACK = new RegExp(String.raw`^[\s,.;:!?-]*${BACK_LEAD}(?:(?:no|nope)(?=\s*[,.;:!?]|\s*$|\s+(?:no|nope|wait|stop|hold|hang|dont|don't|not)\b)|wait\b|stop\b|hold on\b|hang on\b|${NOT_YET}|${WRONG})`, "i");
/** The lead-ins of a take-back, as plain words: an agreeing line led into by them still agrees. */
const LED = new RegExp(`^(?:(?:${BACK_WORDS}) )+`);
/** Lines that begin "no" and take nothing back: the person agrees. Repeated "no"s are read as one. */
const AGREES = /^(?:no worries|no problem|no (?:that|it) is (?:fine|ok|okay|good|right)|no thats fine|no its fine|no thats ok|no thats okay|no its ok|no its okay|no carry on|no go ahead|no go on|no keep going|no thats right|no thats good|no all good|no youre fine|no thats great)\b/;
/** A line that ends by letting the work go on: "wait, no, carry on" agrees. */
const GOES_ON = /\b(?:go ahead|carry on|keep going|go on)$/;

/**
 * What `text` asks of a build, when it is one of the build's phrases and its window stands. "Build it" itself is
 * `phraseOf`'s, in the plan's window; a bare yes in the 20 seconds after she asked is the same go-ahead.
 *
 * @param {string} text what the person said or typed, as it was heard
 * @param {BuildWindow} window
 * @returns {BuildPhrase|null} `null` for anything else, which is talk
 */
export function buildPhraseOf(text, window = {}) {
  const words = plain(text);
  if (words === "") return null;
  // In the moments after a go-ahead, before anything is written, "no" or "wait" at the head of a line of any length
  // takes it back: what follows is the person's correction.
  const agrees = AGREES.test(words.replace(LED, "").replace(/^(?:(?:no|nope) )+/, "no ")) || GOES_ON.test(words);
  if (window.cancel && BACK.test(String(text)) && !agrees) return { do: "cancel", rest: restOf(text) };
  // Holding and stopping, said however the hearing gives them, are the page's in every window they answer.
  const hush = hushOf(words);
  if (hush === "stop" && (window.running || window.held)) return { do: "stop" };
  if (hush === "hold" && window.running) return { do: "hold" };
  // A stop at the head of a line, whatever follows it, asked or not: the work stops, and the rest is the person's.
  const rest = window.running || window.held ? stopRest(text) : null;
  if (rest) return { do: "stop", rest };
  if (rest === "") return { do: "stop" };
  const said = core(text);
  if (said === "" || said.split(" ").length > WORDS_MAX) return null;
  // A yes is mostly the words `core` sets aside: it is read with only fillers or a name before it and a courtesy after.
  // "Oh" or "hmm" before an okay takes in what she said rather than agrees ("Oh, okay."): only a yes after them is one.
  const led = /^(?:(?:um|uh|oh|hmm|well|so|sam|sonia|mira) )*/.exec(words)[0];
  const bare = words.slice(led.length).replace(/ (?:please|then|thanks|thank you|sam|sonia|mira)$/, "");
  const yes = YES.test(bare) && (!/\b(?:oh|hmm)\b/.test(led) || /^(?:yes|yeah|yep|yup|sure)\b/.test(bare));
  const way = wayOf(text);
  if (window.broke && (TAKE_BACK.test(said) || way === "undo" || way === "takeBack")) return { do: "undo" };
  if (window.broke && MEND.test(said)) return { do: "retry" };
  if (window.broke && window.failedYes && yes) return { do: "undo" };
  if (window.failed && RETRY.test(said)) return { do: "retry" };
  if (window.failed && window.failedYes && yes) return { do: "retry" };
  if (window.failed && LEAVE.test(said)) return { do: "leave" };
  if (window.goYes && yes) return { do: "build" };
  if (window.running && HOLD.test(said)) return { do: "hold" };
  if ((window.running || window.held) && STOP.test(said)) return { do: "stop" };
  if (window.held && CARRY.test(said)) return { do: "carry" };
  if ((window.running || window.held) && WHERE.test(said)) return { do: "where" };
  if (window.running && POSTED.test(said)) return { do: "posted" };
  // Taking back what is at work is a stop: the change at work is what "undo that" or "go back" can mean then.
  if (window.running && (way === "undo" || way === "takeBack" || way === "goBack")) return { do: "stop" };
  if (window.page && TRY.test(said)) return { do: "try" };
  // While Before is on, going back is to the page now.
  if (window.compare && window.seeing && way === "goBack") return { do: "after" };
  if (window.compare && way === "after" && (window.seeing || AFTER.test(wayCore(text)))) return { do: "after" };
  if (window.compare && way === "before") return { do: "before" };
  if (window.undo && way === "undo") return { do: "undo" };
  // "Take it back" while a walkthrough plays or stands paused is the board's handing back, never an undo.
  if (window.goBack && (way === "takeBack" || way === "goBack")) return { do: "undo" };
  if (window.bring && way === "bring") return { do: "bring" };
  if (window.page && window.point !== false && POINT.test(said)) return { do: "point" };
  if (window.picked && LET_GO.test(said)) return { do: "letGo" };
  return null;
}

/** Words that ask nothing by themselves: a line made only of these, or of the build's phrases, is no wish. */
const FILLER = new Set([...HUSH, "yes", "yeah", "yep", "yup", "sure", "alright", "all", "fine", "good", "great", "cool", "nice", "wow", "mm", "hmm", "mhm", "huh", "thanks", "thank", "you", "so", "and", "well", "go", "ahead", "carry", "keep", "going", "continue", "sounds", "do", "lets", "perfect", "lovely", "got", "i", "see", "where", "are", "we"]);
const FILLED = /^(?:wait|okay|ok|and|also|oh|so|right)[,.\s]+(?:one more thing[,.\s]+)?/i;

/**
 * The words said while a build is at work that wait to be asked once it ends, as the edge shows them next. `null` for a
 * line that asks nothing of anyone: fillers, agreeing words, a phrase of the build, words for a place on the board. The
 * hearing's leading stops and commas go.
 *
 * @param {string} text
 * @returns {string|null}
 */
export function wishOf(text) {
  const raw = String(text ?? "").trim();
  if (raw === "") return null;
  const words = plain(raw);
  if (words === "" || words.split(" ").every((word) => FILLER.has(word))) return null;
  if (buildPhraseOf(raw, { running: true, held: true, page: true }) || wayOf(raw)) return null;
  // Words that ask for a place on the board (the Map, the Page, the code) are about the board, never a change.
  if (downOf(raw) || boardPhraseOf(raw)) return null;
  if (AGREES.test(words.replace(LED, "").replace(/^(?:(?:no|nope) )+/, "no "))) return null;
  const wish = raw.replace(/^[\s,.;:!?-]+/, "").replace(FILLED, "").replace(/[.\s]+$/, "");
  return wish === "" ? null : wish;
}

/** Words that lead into her ask and carry nothing of it: "Just to be sure:", "So,", a persona's name. */
const ASK_LEADS = "(?:just to be sure|to be sure|just to double check|just to check|just checking|so were clear|okay then|ok then|alright then|all right then|right then|okay|ok|so|right|sure|well|alright|all right|great|perfect|cool|nice|lovely|good|got it|sounds good|sam|sonia|mira)";
/** The one head that asks for the go-ahead and nothing else: "Should I", "Want me to", "Happy for me to", "Okay to". */
const ASK_HEAD =
  "(?:(?:should|shall|can|may) (?:i|we)|(?:do )?you (?:still )?want (?:me )?to|are you (?:ready|happy) for me to|is it (?:alright|all right) (?:if i|to)|want me to|want to|would you like me to|ready (?:for me )?to|(?:happy|okay|ok|good|fine)(?: by you)?(?: for me)?(?: if (?:i|we)| to)?|is it (?:okay|ok)(?: if (?:i|we)| for me to| to)|do (?:i|we)|okay to|ok to)";
/** What may follow "build it" in her ask and leave it the ask. */
const ASK_TAILS = "(?: (?:now|right now|then|for you|as it is|as is|anyway))?";
/**
 * Her ask, as plain words: the whole of her question, from its first word to its question mark. "Then build it?"
 * follows from another question, and "just build that" narrows the plan: neither is the ask.
 */
const ASKS = new RegExp(
  `^(?:${ASK_LEADS} )*(?:${ASK_HEAD} )?(?:(?:just )?(?:go ahead and )?build it${ASK_TAILS}|(?:go ahead and )?build (?:this|that)${ASK_TAILS}|(?:just )?go ahead(?: now| then)?|(?:just )?(?:go ahead and )?start building(?: now)?)$`,
);
/**
 * Whether her reply asks for the go-ahead: its last question, as a sentence of its own, is the ask and nothing else,
 * in any of her wordings ("Build it?", "Should I build it now?", "Want me to go ahead?"); a question that asks anything
 * more and ends in the ask's words is no ask ("Is it too early to build it?", "Anything else before I build it?"). What
 * follows it asks nothing ("Build it? Just say yes.") and puts no alternative ("Build it? Or would you rather"), and
 * "Build it, then?" as she said it is a conclusion she checks, not the ask. The 20 seconds of a bare yes start when it
 * ends, or is cut short with the ask said.
 */
export function asksBuild(reply) {
  const text = String(reply ?? "");
  const at = text.lastIndexOf("?");
  if (at === -1) return false;
  const question = text.slice(0, at).split(/[.!?…]/).at(-1).trim();
  return ASKS.test(plain(question)) && !/,\s*then\s*$/i.test(question) && !/^\s*or\b/i.test(text.slice(at + 1));
}
/** Whether her reply asks whether to try a thing again: the 20 seconds of a bare yes to it start when it ends. */
export const asksRetry = (reply) => /\b(?:try (?:it|them|that|\w+) again|again)\b[^.!]*\?\s*$/i.test(String(reply ?? "").trim());
/**
 * Her ask whether to go back, as plain words: the whole of her last question, a head that asks ("Shall I", "Want me
 * to") maybe before it, and what it goes back to ("to before the moon", "to step 2") or nothing after it.
 */
const GO_BACK_ASK = new RegExp(
  `^(?:${ASK_LEADS} )*(?:${ASK_HEAD} )?(?:go back|go back a step|take (?:it|that|them|those) (?:away|out|back)|undo (?:it|that|them))(?: to [a-z0-9 ]{1,60}?)?(?: (?:then|now|for you))?$`,
);
/**
 * Whether her reply asks whether to go back to a step: its last question, as a sentence of its own, is that ask and
 * nothing else, and puts no alternative ("Go back, or keep it?" asks two things). The 20 seconds of a bare yes to it
 * start when it ends.
 */
export function asksGoBack(reply) {
  const text = String(reply ?? "");
  const at = text.lastIndexOf("?");
  if (at === -1 || text.slice(at + 1).trim() !== "") return false;
  const question = text.slice(0, at).split(/[.!?…]/).at(-1).trim();
  const words = plain(question);
  return GO_BACK_ASK.test(words) && !/\bor\b/.test(words);
}
/** Whether her reply asks whether to take a change back: the 20 seconds of a bare yes to it start when it ends. */
export const asksBack = (reply) => /\btake (?:it|that|the change) back\b[^.!]*\?\s*$/i.test(String(reply ?? "").trim());

/**
 * "How is it put together?", "how's it made?", "can I see how it's put together?": the Map of a started project. Taken by
 * its shape, any one word where "put" stands, since the hearing may give another ("how is it good together"); never
 * "coming" or "going", which ask how the work goes along.
 */
const TOGETHER = /^(?:(?:can i|could i|can we|let me|i want to|id like to) see |show me |tell me )?how(?: is| was| does|s)? (?:it|its|it is|this|this is|that|thats|the page|this page)(?: all)? (?:(?!coming |going )[a-z]+ together|made|built)$/;
/** "Show me the page", "the page", "back to the page": the Page of a started project. */
const PAGE = /^(?:(?:show me|show|go to|go back to|back to|take me to|let me see|switch to) )?(?:the )?(?:made )?page$/;

/**
 * Which of the page's own words for a started project's Map and Page `text` is: `together` asks how the made thing is
 * put together (the Map), `page` asks for the Page; `null` for any other line. Their window is the page's to say.
 *
 * @param {string} text what the person said or typed, as it was heard
 * @returns {"together"|"page"|null}
 */
export function downOf(text) {
  const said = core(text);
  if (said === "" || said.split(" ").length > WORDS_MAX) return null;
  if (TOGETHER.test(said)) return "together";
  if (PAGE.test(said)) return "page";
  return null;
}
