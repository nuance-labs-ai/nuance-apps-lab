/**
 * Her partner's answer that comes late.
 *
 * The session has the persona say an answer by itself only while its hand-off is fresh. Where no progress note is
 * told, an answer told long after its hand-off is met with silence: she stays quiet on it, and on what she is asked
 * next. So such an answer is asked for as well, in the same go: one reply, with the line in the request. An answer
 * that was in time after all is then still said once.
 */
import { ON_THE_BOARD } from "./brain/spoken.js";
import { TOLD } from "./desk.js";

/** How long after its hand-off an answer is asked for as well, in ms: inside what the session still says by itself. */
export const LATE_MS = 12_000;

/** How many hand-offs are timed at once: a call has a few open at most. */
const KEPT = 40;

/** What she is asked when a line for the person comes late. */
export const lateAsk = (line) => `Your partner is back with this. Say it to the person in your own words, and nothing more: ${line}`;

/**
 * Whether a late `line` is one to ask for. On a making call her lines have their own way, and a call that tells
 * progress notes has her say a late answer by itself. The desk's sentences for a hand-off it covered, or one the
 * person stopped, are news for her and nothing to say; that a request failed is for the person to hear.
 *
 * @param {{making: boolean, pulls: boolean, line: string}} given `making`: the page has its maker; `pulls`: the
 *   call's project can open pull requests, so no progress note is told
 * @returns {boolean}
 */
export function asksFor({ making, pulls, line }) {
  return !making && pulls && line !== TOLD.covered && line !== TOLD.stopped;
}

/**
 * @typedef {object} Teller
 * @property {(delegations: string[], line: string, onRefused?: () => void) => void} result the line under the hand-offs it answers
 * @property {(text: string, onRefused?: (code?: string) => void) => void} offer asks the persona for one reply, from `text`
 */

/**
 * One call's count of when each of its hand-offs came, and the teller that asks for her reply when the answer to
 * one comes late. The session numbers its hand-offs from one in every call, so each call has a count of its own.
 *
 * @param {object} [options]
 * @param {() => number} [options.now]
 */
export function createLate({ now = Date.now } = {}) {
  /** @type {Map<string, number>} */
  const came = new Map();
  return {
    /** The persona handed `delegation` off, now. What is no id is no hand-off, and a second saying changes nothing. */
    handed(delegation) {
      if (typeof delegation !== "string" || came.has(delegation)) return;
      came.set(delegation, now());
      if (came.size > KEPT) came.delete(came.keys().next().value);
    },
    /**
     * `tell`, whose line told `LATE_MS` or more after the first hand-off it answers is asked for as one reply too.
     *
     * @template {Teller} T
     * @param {T} tell
     * @param {(line: string) => boolean} when whether a late `line` is one to ask for
     * @param {(ms: number) => void} [asked] told how long the answer took, when it is asked for
     * @returns {T}
     */
    teller(tell, when, asked) {
      return {
        ...tell,
        result(...given) {
          // Told with what the desk gave and no more: the call's own way with a refused answer is its to keep.
          tell.result(...given);
          const [delegations, line] = given;
          const at = came.get(delegations[0]);
          for (const delegation of delegations) came.delete(delegation);
          if (at === undefined) return;
          const waited = now() - at;
          if (waited < LATE_MS || !when(line)) return;
          asked?.(waited);
          // Words the session will not take are asked for once more as the line that points at the board; a request
          // refused for any other reason stands as it was told.
          tell.offer(lateAsk(line), (code) => {
            if (code === "instructions_refused") tell.offer(lateAsk(ON_THE_BOARD));
          });
        },
      };
    },
  };
}
