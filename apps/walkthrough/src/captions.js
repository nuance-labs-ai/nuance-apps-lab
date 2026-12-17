/**
 * The captions: the words being said, for the two rows under the persona's
 * picture. Hers is her reply as it is heard, whole: what the person says
 * over it does not break it in two. Once she has finished it, it stays a
 * moment to be read to its end and then goes, since the notebook has written
 * it down by then; it goes at once when the person says something next.
 * Theirs is the last thing the person said or typed, and it stays until she
 * starts her next reply.
 */

/** How long her reply stays under her picture after she has finished it, in milliseconds. */
const LINGER_MS = 2_000;

/**
 * @typedef {object} Captions
 * @property {string} hers the persona's reply, as heard so far; `""` once it is finished and has been read
 * @property {string} theirs the last thing the person said or typed since her reply began; `""` when there
 *   is nothing
 */

/**
 * @param {object} options
 * @param {(captions: Captions) => void} options.onChange called each time either caption changes
 * @param {typeof globalThis.setTimeout} [options.setTimeout]
 * @param {typeof globalThis.clearTimeout} [options.clearTimeout]
 * @returns {{hear: (event: object) => void, line: (line: import("./transcript.js").Line) => void,
 *   clear: () => void, readonly hers: string}} `hear` takes one of the session's events, for her words; `line`
 *   takes a line of the transcript, new or changed, for the person's; `clear` empties both, when a call is
 *   over; `hers` is her reply as heard so far
 */
export function createCaptions({ onChange, setTimeout: setTimer = globalThis.setTimeout, clearTimeout: clearTimer = globalThis.clearTimeout }) {
  let hers = "";
  /** Whether her reply is still coming. Once it has ended, her next word starts a new one. */
  let replying = false;
  /** The timer that takes her finished reply away. */
  let leaving = null;
  /** The newest line of the transcript, and the newest there was when her reply began. */
  let newest = 0;
  let answered = 0;
  /** What the person said since her reply began, by line: a turn that settles late can move words between lines. */
  const said = new Map();

  function theirs() {
    let last = "";
    for (const words of said.values()) if (words !== "") last = words;
    return last;
  }
  const changed = () => onChange({ hers: hers.trim(), theirs: theirs() });
  const stay = () => {
    clearTimer(leaving);
    leaving = null;
  };

  return {
    hear(event) {
      if (event?.type === "session.output_audio.done") {
        replying = false;
        // Her reply is finished: it stays long enough to be read to its end.
        stay();
        if (hers !== "") {
          leaving = setTimer(() => {
            leaving = null;
            hers = "";
            changed();
          }, LINGER_MS);
        }
      }
      if (event?.type !== "session.output_transcript.delta") return;
      const words = String(event.delta ?? "");
      if (words === "") return;
      stay();
      if (!replying) {
        // She has started to answer: what the person said before this is no longer waiting for her.
        hers = "";
        said.clear();
        answered = newest;
        replying = true;
      }
      hers += words;
      changed();
    },
    line(line) {
      newest = Math.max(newest, line.id);
      // The words of a turn she is already answering can still settle: they stay answered.
      if (line.who !== "person" || line.id <= answered) return;
      said.set(line.id, line.text.trim());
      // The person has the floor after a reply she finished: her words give way to theirs at once.
      if (!replying && line.text.trim() !== "") {
        stay();
        hers = "";
      }
      changed();
    },
    clear() {
      stay();
      hers = "";
      replying = false;
      answered = newest;
      said.clear();
      changed();
    },
    get hers() {
      return hers.trim();
    },
  };
}
