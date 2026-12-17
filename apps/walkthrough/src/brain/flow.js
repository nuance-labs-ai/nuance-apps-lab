/**
 * A walkthrough's flow: which of its stops leads to which.
 *
 * Stops are numbered from 1, in the order they are told. A stop follows the
 * one before it unless it says otherwise with `after`: the earlier stops
 * that lead to it, each with the condition under which it does, when there
 * is one. That is enough to say where the code branches and where it comes
 * back together, and nothing can lead back to an earlier stop. This module
 * is the check of one stop's `after`, and what is read from all of them
 * together. It keeps nothing, and runs in the page as it does on the server.
 */
import { spokenLine } from "./spoken.js";

/** The most stops one stop may come after, and the longest condition, in characters. */
export const AFTER_MAX = 3;
export const WHEN_MAX = 60;

/**
 * @typedef {{stop: number, when?: string}} Lead an earlier stop that leads to this one, by its number from 1,
 *   and the condition under which it does, in a few plain words, when there is one
 * @typedef {{from: number, to: number, when: string|null}} Move control going from one stop to another, each by
 *   its number from 1; `when` is `null` for a move that has no condition
 * @typedef {{moves: Move[], decisions: number[]}} Flow every move of a walkthrough, and the numbers of the stops
 *   that are decisions: the ones that two or more moves leave under a condition
 */

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const no = (why) => ({ ok: false, why });

/**
 * A stop's `after` as the stops that lead to it, or why it is not that, in
 * words the model can act on. Each is an earlier stop named once, at most
 * `AFTER_MAX` of them, and each condition is a few words that may be shown
 * and said.
 *
 * @param {unknown} raw the stop's `after`
 * @param {number} number the stop's own number, from 1
 * @returns {{ok: true, after: Lead[]} | {ok: false, why: string}} `after` is empty for a stop that names none:
 *   it follows the one before it
 */
export function afterFrom(raw, number) {
  if (raw === undefined || raw === null) return { ok: true, after: [] };
  const where = `stop ${number}`;
  if (!Array.isArray(raw)) return no(`${where}: after must be a list of earlier stops, like [{"stop": 2, "when": "if the question is running"}]`);
  if (raw.length === 0) return { ok: true, after: [] };
  if (number === 1) return no("stop 1 is where the walkthrough starts, so nothing leads to it; leave out its after");
  if (raw.length > AFTER_MAX) return no(`${where} comes after ${raw.length} stops; at most ${AFTER_MAX}, so keep the ones the code really reaches it from`);
  const after = [];
  const named = new Set();
  for (const lead of raw) {
    if (!isObject(lead) || !Number.isInteger(lead.stop)) return no(`${where}: each entry of after needs "stop", the number of an earlier stop`);
    if (lead.stop === number) return no(`${where} cannot come after itself; name an earlier stop, or leave out after`);
    if (lead.stop < 1 || lead.stop > number) {
      return no(`${where} can only come after an earlier stop, 1 to ${number - 1}, and it names stop ${lead.stop}; list the stops in the order control reaches them`);
    }
    if (named.has(lead.stop)) return no(`${where} names stop ${lead.stop} twice in after; name it once, with one condition`);
    named.add(lead.stop);
    const { when } = lead;
    if (when === undefined || when === null || (typeof when === "string" && when.trim() === "")) {
      after.push({ stop: lead.stop });
      continue;
    }
    if (typeof when !== "string") return no(`${where}: when must be a few plain words, like "if the question is running"`);
    const words = when.replace(/\s+/g, " ").trim();
    if (words.length > WHEN_MAX) return no(`${where}: when is ${words.length} characters long; a few plain words, at most ${WHEN_MAX}`);
    // The condition is read on the board and may be said: markup and a line naming the page's model are left out.
    const { line } = spokenLine(words);
    if (line === "") return no(`${where}: nothing in when can be shown; write a few plain words, like "if the question is running"`);
    after.push({ stop: lead.stop, when: line });
  }
  return { ok: true, after };
}

/**
 * How control moves through a walkthrough: into each stop from the stops it
 * comes after, or from the one before it when it names none.
 *
 * @param {{after?: Lead[]}[]} stops the stops, in the order they are told
 * @returns {Flow}
 */
export function flowOf(stops) {
  const moves = [];
  stops.forEach((stop, at) => {
    const number = at + 1;
    const named = Array.isArray(stop?.after) && stop.after.length > 0;
    const leads = named ? stop.after : number > 1 ? [{ stop: number - 1 }] : [];
    for (const lead of leads) moves.push({ from: lead.stop, to: number, when: lead.when ?? null });
  });
  /** How many moves leave each stop under a condition. */
  const conditional = new Map();
  for (const move of moves) {
    if (move.when !== null) conditional.set(move.from, (conditional.get(move.from) ?? 0) + 1);
  }
  const decisions = [...conditional].filter(([, count]) => count >= 2).map(([stop]) => stop);
  return { moves, decisions: decisions.sort((a, b) => a - b) };
}
