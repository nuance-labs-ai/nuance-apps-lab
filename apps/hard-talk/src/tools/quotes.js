/**
 * Checks that a quote in the debrief is something the person really said.
 *
 * The debrief is the moment the app is built around, and a quote the person
 * never said breaks it. So a quote counts as heard only when its words appear
 * in one of their turns (`user.turn.ended` text) as a run of whole words, in
 * order, with nothing between them. Case, punctuation, spacing and how a
 * number is written ("95,000", "95 thousand", "ninety five thousand") do not
 * matter; anything else does. No near matches: a quote with a word left out
 * ("I can lend you the money" from "I can not lend you the money") is not
 * their words.
 */
import { digitsFor } from "./numbers.js";

/** The fewest words a quote may have and still be checked as their words. */
export const MIN_QUOTE_WORDS = 3;

/** Lower case, letters, digits and apostrophes only, digit groups joined, single spaces. */
export function normalise(text) {
  return String(text ?? "")
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/(\d)[,.](?=\d{3}\b)/g, "$1")
    .replace(/[^a-z0-9' ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const words = (text) => {
  const said = digitsFor(normalise(text));
  return said === "" ? [] : said.split(" ");
};

/** Whether `part` occurs in `whole` as a run of whole words. */
function containsRun(whole, part) {
  for (let start = 0; start + part.length <= whole.length; start += 1) {
    if (part.every((word, i) => whole[start + i] === word)) return true;
  }
  return false;
}

/**
 * The turn a quote came from, or null.
 *
 * @param {string} quote
 * @param {string[]} turns the person's turns, oldest first
 * @returns {{turn: number} | null}
 */
export function findQuote(quote, turns) {
  const quoted = words(quote);
  if (quoted.length < MIN_QUOTE_WORDS) return null;
  for (let i = 0; i < turns.length; i += 1) {
    if (containsRun(words(turns[i]), quoted)) return { turn: i };
  }
  return null;
}
