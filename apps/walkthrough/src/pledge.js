/**
 * The persona's pledge: she said she is looking, so a hand-off is due.
 *
 * She is told to say that she is looking in the same reply as a hand-off.
 * Now and then the session gives the words and no hand-off, and the person
 * would wait on an answer nobody is working on. This watches for that: a
 * reply that says she is looking, with no hand-off since the person last
 * spoke, and none in the moment after. Then the pledge is broken, and the
 * page is told, so that it can ask for her.
 *
 * Nothing here knows the session or the desk: replies and hand-offs are told
 * to it, and it tells when a pledge was broken.
 */

/** How long after a pledge a hand-off may still come, in milliseconds: one that is late is not missing. */
export const PLEDGE_MS = 2_500;

/** The most words a pledge runs to: a longer reply is an answer or an explanation, whatever it opens with. */
const PLEDGE_WORDS = 20;
/** And on the page for something new, where a promise to make comes inside a say-back and a question. */
const MAKING_WORDS = 32;

/**
 * How a pledge is worded: she is about to look ("let me trace", "I'll take a look", "let me pull that up"),
 * or asks for a moment. "Let me know" is neither.
 */
const WORDS = [
  /\b(?:let me|lemme|i'll|i will|i'm going to|i am going to|i'm gonna)\s+(?:just\s+|quickly\s+|go\s+(?:and\s+)?|take\s+a\s+(?:quick\s+)?)?(?:trace|look|check|pull|dig|find|read|see|walk|go through|figure|work|get|grab|open|run)\b/i,
  /\bgive me (?:a|one|just a) (?:sec|second|moment|minute)\b/i,
  /\bone (?:sec|second|moment)\b/i,
];

/**
 * How a pledge is worded in a call on the page for something new, beside those: she is about to make
 * something ("I'll sketch it while we talk", "let me change that"), or says she has started ("On it",
 * "Starting now").
 */
const MAKING = [
  // "I'll make a note of that" makes nothing: a note, a point or sure is not something made.
  /\b(?:let me|lemme|i'll|i will|i'm going to|i am going to|i'm gonna)\s+(?:just\s+|quickly\s+|go\s+(?:and\s+)?)?(?:sketch|build|make(?!\s+(?:a\s+(?:quick\s+|mental\s+)?)?(?:note|notes|point|sure|sense)\b)|change|add|fix|mend|try again|redo|draw)\b/i,
];
/**
 * A sentence that is only a start: "On it.", "Starting now.", "Okay, sketching it." Inside a longer sentence
 * these words say something else ("rely on it", "starting with one").
 */
const STARTED = /^(?:(?:ok|okay|right|sure|yes|alright),?\s+)?(?:on it|starting(?: now| on it)?|sketching(?: it| that)?(?: now)?)$/i;
/** The sentences of a reply, each without its stop. */
const sentencesOf = (text) => (text.match(/[^.!?…]+[.!?…]*/g) ?? []).map((one) => one.replace(/[.!?…]+$/, "").trim());

/**
 * Whether a reply of the persona's says she is looking, as the line she is told to say with a hand-off does
 * ("Let me trace that through."). A question back to the person is not one, but in a call on the page for
 * something new (`making`) a promise to make something is one even when a question follows it, as one she is
 * told not to ask may: "A tide page. I'll sketch it while we talk. Who's it for?" starts the sketch.
 *
 * @param {string} reply
 * @param {{making?: boolean}} [how]
 * @returns {boolean}
 */
export function pledges(reply, { making = false } = {}) {
  const text = String(reply ?? "").trim();
  if (text === "") return false;
  const words = text.split(/\s+/).length;
  // Her say-back and a question come with a promise to make, so such a reply runs longer.
  if (making && words <= MAKING_WORDS && (MAKING.some((pattern) => pattern.test(text)) || sentencesOf(text).some((one) => STARTED.test(one)))) return true;
  if (words > PLEDGE_WORDS) return false;
  if (text.endsWith("?")) return false;
  return WORDS.some((pattern) => pattern.test(text));
}

/**
 * @param {object} options
 * @param {() => void} options.onBroken she said she was looking and nothing was handed off
 * @param {number} [options.graceMs]
 * @param {typeof globalThis.setTimeout} [options.setTimeout]
 * @param {typeof globalThis.clearTimeout} [options.clearTimeout]
 * @param {boolean} [options.making] the call is on the page for something new: a promise to make something is a pledge too
 */
export function createPledge({ onBroken, graceMs = PLEDGE_MS, setTimeout = globalThis.setTimeout, clearTimeout = globalThis.clearTimeout, making = false }) {
  /** Whether a hand-off has come since the person last spoke. */
  let handed = false;
  let timer = null;
  const drop = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  return {
    /** The person is speaking: what she said before is answered or not by her next reply. */
    spoke() {
      handed = false;
      drop();
    },
    /** A hand-off came. */
    handedOff() {
      handed = true;
      drop();
    },
    /**
     * A reply of hers ended. One that was cut off pledges nothing.
     *
     * @param {string} reply her words
     * @param {boolean} whole whether she said it to its end
     */
    said(reply, whole) {
      if (!whole || handed || timer !== null || !pledges(reply, { making })) return;
      timer = setTimeout(() => {
        timer = null;
        if (!handed) onBroken();
      }, graceMs);
    },
    /** The call is over. */
    close() {
      drop();
    },
  };
}
