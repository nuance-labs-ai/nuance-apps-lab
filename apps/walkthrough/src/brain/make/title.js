/**
 * A step's title, from the person's words: the last thing they said or
 * typed in the turn that wrote it, as they said it, cut at a word. A
 * go-ahead or "carry on" says nothing of what was built, so such a turn's
 * step is "Built {name}". A line the page wrote for a choice ("I choose 2:
 * …") or a try again holds the page's or the model's words, not the person's,
 * and is passed over; the page's mend is titled after the change it mends.
 */

import { BUILD_TYPED, RECORD_TYPED } from "../../make/words.js";

/** The longest title, in characters. */
export const TITLE_MAX = 72;
/** What the person says to have the plan built, or built on: the page's phrases (`src/make/phrases.js`) and its typed words. */
const GO = /^(?:(?:yes|okay|ok|sure|please|right|so)[,.!]?\s+)*(?:(?:go ahead and )?build it(?: now)?|go ahead|do it|sounds good|yes|okay|ok|carry on(?: with the plan)?|keep going)[.!]*$/i;
/** The shape of the page's own words that finish a step a call cut off (`RECORD_TYPED.finish`, `BUILD_TYPED.carry`). */
const FINISH = /^(?:Finish .{1,200}\.|Carry on with the plan\.)$/;

/**
 * Whether a turn was asked to finish the step a call cut off: its last line of the person's is exactly the page's
 * words for that step ("Finish {its wish}.") or "Carry on with the plan.". Other words that begin "Finish " are a
 * wish of the person's own.
 *
 * @param {string[]} words the person's lines of the turn, as it was asked them
 * @param {string} cut the cut step's title, with its "Cut off: "
 */
export const finishes = (words, cut) => {
  const said = String(words.at(-1) ?? "").trim();
  return said === RECORD_TYPED.finish(cut) || said === BUILD_TYPED.carry;
};

/** The page's typed words for a choice. */
const CHOICE = /^(?:i choose \d\s*:|you decide\s*:)/i;
/** The page's typed words for a try again (`BUILD_TYPED.retry`): its own sentence, not the person's. */
const RETRY = /^(?:.{1,80} didn't show on the page\. Try it again\.|The page didn't open\. Try again\.)$/;
/** The page's typed words for mending a change that broke the page (`CHANGE_TYPED.mend`), with that change's title. */
const MEND = /^The page didn't open after (?:“(.{1,80})”|that change)\. Mend it\.$/;

/**
 * Whether a line is the page's own typed words (a finish, a try again, a mend), never a wish of the person's.
 *
 * @param {string} text
 * @returns {boolean}
 */
export const pageWords = (text) => [FINISH, RETRY, MEND].some((words) => words.test(String(text ?? "").trim()));
/** A wish that raised a decision, or "" for none or for the page's own words. */
const wishFrom = (wish) => (typeof wish === "string" && wish.trim() !== "" && !pageWords(wish) ? wish : "");

/**
 * @param {{who: string, text: string, choice?: boolean}[]} lines the turn's lines
 * @param {string} name the project's name
 * @param {string} [wish] the person's words that raised the decision this turn's card answered: the title of a turn
 *   whose only words are that answer
 * @returns {string}
 */
export function titleOf(lines, name, wish = "") {
  const said = lines
    // A card's answer, typed by the page or spoken, names the card: the wish that raised it is the person's.
    .filter((line) => line.who === "person" && line.choice !== true && !CHOICE.test(line.text.trim()) && !RETRY.test(line.text.trim()))
    // A stop or a comma before the first word is the hearing's, never part of a title.
    .map((line) => line.text.replace(/\s+/g, " ").replace(/^[\s.,;:!?…]+/u, "").trim())
    .filter(Boolean);
  const last = said[said.length - 1];
  // A mend is titled after the change it mends, never with the page's own sentence.
  const mend = last === undefined ? null : MEND.exec(last);
  // A mend of a mend mends the same change: its title is not stacked.
  if (mend) return mend[1] ? cutAt(`Mended: ${mend[1].replace(/^(?:Mended:\s*)+/, "")}`) : "Mended the page";
  if (last === undefined && wishFrom(wish) !== "") return cutAt(wishFrom(wish).replace(/\s+/g, " ").trim());
  if (last === undefined || GO.test(last)) return `Built ${name}`;
  return cutAt(last);
}

/** The longest words a record keeps as the person's. */
const QUOTE_MAX = 160;

/**
 * What a change cut off before anything of it was kept asked for, in the person's words: the wish that raised the
 * decision its card answered, else their last line of the turn; at a word within what the record keeps. "" for a turn
 * that asked nothing of its own (a go-ahead, a carry on, the page's own words).
 *
 * @param {{who: string, text: string, choice?: boolean}[]} lines
 * @param {string} [wish]
 * @returns {string}
 */
export function wantedOf(lines, wish = "") {
  const own = lines.filter((line) => line.who === "person" && line.choice !== true && !CHOICE.test(line.text.trim()) && !pageWords(line.text));
  const words = (wishFrom(wish) || (own.at(-1)?.text ?? "")).replace(/\s+/g, " ").replace(/^[\s.,;:!?…]+/u, "").trim();
  if (words === "" || GO.test(words)) return "";
  if (words.length <= QUOTE_MAX) return words;
  const cut = words.slice(0, QUOTE_MAX);
  return cut.slice(0, cut.lastIndexOf(" ")).replace(/[,;:.…\s]+$/u, "");
}

/** A title of at most `TITLE_MAX` characters: one longer is cut at a word, and ends "…". */
function cutAt(text) {
  if (text.length <= TITLE_MAX) return text;
  const cut = text.slice(0, TITLE_MAX + 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > 20 ? cut.slice(0, space) : cut.slice(0, TITLE_MAX)).replace(/[,;:.…\s]+$/u, "")}…`;
}
