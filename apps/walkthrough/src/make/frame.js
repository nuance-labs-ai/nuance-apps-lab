/**
 * How a line the page gives the persona for words it took itself reaches
 * her: framed so that she says it as it stands and adds nothing. A hand-off
 * the page covers (a second one for words already answered) is answered
 * with the desk's covered sentence, unframed: words that ask her for silence
 * leave her silent for the turns after. The model's own answers and the
 * quiet notes (`tell.context`) are not framed.
 *
 * What the brain is doing is not told to her on a making call: a note gives
 * her a turn with nothing true to say, and one she says nothing on makes her
 * next reply wait.
 *
 * The frame is the one heard in real calls: no quotation marks, no
 * "exactly", nothing longer; and no line it carries begins with a label and
 * a colon, which she would take for more framing.
 */
import { TOLD } from "../desk.js";

/** What comes before every line of the page's. */
export const FRAME = "Say this as it stands, and nothing more: ";
/** The answer to a hand-off the page covers: the desk's own sentence, never framed. */
export const COVERED = TOLD.covered;

/**
 * A line on a making call left as it came: the model's own answer is said in her words, and the desk's covered line
 * goes unframed.
 *
 * @param {string} line
 * @returns {string}
 */
export const silent = (line) => (line === TOLD.covered ? COVERED : line);

/**
 * A line of the page's as she is given it: framed once; the desk's covered line is never framed.
 *
 * @param {string} line
 * @returns {string}
 */
export function framed(line) {
  const text = String(line ?? "");
  if (text === COVERED) return COVERED;
  return text.startsWith(FRAME) || text === "" ? text : `${FRAME}${text}`;
}

/**
 * A call's teller whose results are the page's lines, framed: what the maker and the offer of something new are
 * given. `null` while no call is on.
 *
 * @template {{tell: {result: (delegations: string[], line: string) => void}}} C
 * @param {C|null|undefined} call
 * @returns {C|null}
 */
export function framedCall(call) {
  if (!call) return null;
  return { ...call, tell: covering(call.tell, framed) };
}

/**
 * A teller of a making call: a result goes as `shape` makes it under the first hand-off it answers, and every other
 * hand-off it answers (one adopted into a running request) is covered, unframed, by the call's teller. The result
 * reaches that teller whole, in one call: a run of covered hand-offs (`held.js`) is told it as one answer.
 *
 * @template {{result: (delegations: string[], line: string) => void}} T
 * @param {T} tell
 * @param {(line: string) => string} shape
 * @returns {T}
 */
export function covering(tell, shape) {
  return {
    ...tell,
    result: (delegations, line) => tell.result(delegations, shape(line)),
  };
}

/**
 * A teller whose progress notes go to `skip` in place of the persona while `quiet()`; everything else as it came.
 *
 * @template {{progress: (delegation: string, text: string) => void}} T
 * @param {T} tell
 * @param {() => boolean} quiet
 * @param {(delegation: string, text: string) => void} skip
 * @returns {T}
 */
export function quieted(tell, quiet, skip) {
  return {
    ...tell,
    progress: (delegation, text) => (quiet() ? skip(delegation, text) : tell.progress(delegation, text)),
  };
}

/**
 * The maker's answer to the end of a question (`maker.answer`): the model's own line goes as it came; a line of the
 * page's in its place is framed; `null` stays nothing to say.
 *
 * @param {string|null|Promise<string|null>} said
 * @param {string} line the model's own line for the question
 * @returns {string|null|Promise<string|null>}
 */
export function framedAnswer(said, line) {
  const one = (text) => (typeof text === "string" && text !== line ? framed(text) : text);
  return said && typeof said.then === "function" ? said.then(one) : one(said);
}
