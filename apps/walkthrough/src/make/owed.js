/**
 * A making call's line owed: a line of the page's (framed) told to her and
 * not yet said. News that names no hand-off and is not itself a line of the
 * page's waits behind it, in the order it came: told while the line is
 * owed, it is read by the reply that says the line "and nothing more", and
 * gets no turn of its own. It is told when the reply in which she says the
 * line ends, finished or cut short; or once `OWED_MS` have passed since the
 * line was told, at the end of a reply she is in then, within `LATE_MS`. A
 * line of the page's and an answer that names a hand-off are never held. A
 * newer line of the page's is the one owed, and one the session refuses is
 * owed no longer.
 *
 * News told, at once or let go, asks for her reply, and so does a line of
 * the page's told under no hand-off: an append that lands while she or the
 * person speaks opens no turn of its own, and a `response.create` after it
 * has her answer it once she is done.
 *
 * One of these is made for each making call, and closed with it.
 */
import { COVERED, FRAME } from "./frame.js";
import { plain } from "./plain.js";

/** How long after the page's line is told the news behind it waits for her to say it. */
export const OWED_MS = 12_000;
/**
 * How long, once the line is owed no longer, what waits stays for the end of a reply she is in: her longest lines run
 * under ten seconds, and a reply cut before any of it sounded never ends.
 */
export const LATE_MS = 10_000;
/** How many of the line's first words, as plain words, her reply holds when she has said it. */
const HEARD_WORDS = 4;
/** Why news is told when it is let go, as the dev log says it. */
const WHY = Object.freeze({ said: "she said the line", time: "she did not say the line in 12 s", refused: "the session refused the page's line" });
/** How much of a line of news the dev log shows. */
const LOGGED = 60;

/**
 * @template {{result: (delegations: string[], line: string, onRefused?: () => void) => void, reply: () => void}} T
 * @param {T} tell the call's own teller
 * @param {object} [options]
 * @param {(...parts: string[]) => void} [options.log] the page's dev log
 * @param {typeof globalThis.setTimeout} [options.setTimeout]
 * @param {typeof globalThis.clearTimeout} [options.clearTimeout]
 * @returns {{tell: T, hear: (event: {type: string, delta?: string}, hers?: string) => void, close: () => void}}
 *   `tell` in the call's teller's place; `hear`, the session's events as the page hears them, with the words of her
 *   reply (`hers`) as it ends; `close`, when the call is over
 */
export function createOwed(tell, { log = () => {}, setTimeout: setTimer = globalThis.setTimeout, clearTimeout: clearTimer = globalThis.clearTimeout } = {}) {
  /** The line told and not yet said: its first words, its timer, and why it is owed no longer once that is so. */
  let owed = null;
  /** News held behind the line, oldest first. */
  let waiting = [];
  /** Whether she is in a reply: its first words came and its end has not. */
  let speaking = false;
  let closed = false;

  /** Nothing is owed any more, for `why` (a key of `WHY`): what waits is told, in the order it came. */
  function letGo(why) {
    if (owed) clearTimer(owed.timer);
    owed = null;
    const told = waiting;
    waiting = [];
    for (const line of told) {
      log(`news told now (${WHY[why]}): ${line.slice(0, LOGGED)}`);
      news(line);
    }
  }

  /** News told now, and her reply asked for. */
  function news(line) {
    tell.result([], line);
    tell.reply();
  }

  /** The line is owed no longer for `why`: what waits goes now, or at the end of the reply she is in, within `LATE_MS`. */
  function due(line, why) {
    if (closed || owed !== line) return;
    line.gone = why;
    if (!speaking) return letGo(why);
    clearTimer(line.timer);
    line.timer = setTimer(() => !closed && owed === line && letGo(why), LATE_MS);
  }

  /** A line of the page's has just been told: it is the one owed now. */
  function owe(line) {
    if (owed) clearTimer(owed.timer);
    const mine = { words: plain(line.slice(FRAME.length)).split(" ").slice(0, HEARD_WORDS).join(" "), gone: null, timer: null };
    mine.timer = setTimer(() => due(mine, "time"), OWED_MS);
    owed = mine;
    return mine;
  }

  return {
    tell: {
      ...tell,
      result(delegations, line) {
        if (closed) return tell.result(delegations, line);
        if (line.startsWith(FRAME)) {
          let mine = null;
          // Refused, the board's sentence is told in its place: under no hand-off it asks for her reply as the line did.
          tell.result(delegations, line, () => {
            if (delegations.length === 0) tell.reply();
            due(mine, "refused");
          });
          mine = owe(line);
          if (delegations.length === 0) tell.reply();
          return;
        }
        // An answer under a hand-off, an empty line and the covered sentence are no news.
        if (delegations.length > 0 || line === "" || line === COVERED) return tell.result(delegations, line);
        if (owed === null) return news(line);
        waiting = [...waiting, line];
        log(`news held behind the page's line: ${line.slice(0, LOGGED)}`);
      },
    },
    hear(event, hers = "") {
      if (closed) return;
      if (event?.type === "session.output_transcript.delta" && String(event.delta ?? "") !== "") speaking = true;
      if (event?.type !== "session.output_audio.done") return;
      speaking = false;
      if (!owed) return;
      if (` ${plain(hers)} `.includes(` ${owed.words} `)) letGo("said");
      else if (owed.gone) letGo(owed.gone);
    },
    close() {
      closed = true;
      if (owed) clearTimer(owed.timer);
      owed = null;
      waiting = [];
    },
  };
}
