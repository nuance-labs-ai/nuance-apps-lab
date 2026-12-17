/**
 * The row that shows what the page heard, as either kind of session writes it.
 *
 * The person's words stand first, and what a mark of their vanishing pen was
 * read as stands last: the row is one line cut at its start, so its end is
 * what is seen. A mark stays there beside what the person says next, until
 * the persona next speaks, or until a remark begins that the mark is too old
 * for, or that finds another instrument in front than the one the mark was
 * made on: the row never shows beside their words a mark that no longer says
 * what "this" means. A live session and a scripted one keep the row by these
 * same rules, so a demo shows what a call would. Taking the row off the page when she
 * has answered is the session's own to do, and a live session does.
 *
 * No DOM and no timer: it writes through the session's own `show`, when the
 * session tells it something.
 */
import { MARK_MS } from "../prompt.js";

/**
 * Words the person stopped saying no longer ago than this were said with a mark they make: as long as the
 * attention model takes a press after a remark to be pointing at what the remark was about.
 */
export const WITH_MS = 1_500;

/**
 * @typedef {object} Heard
 * @property {(at?: number) => void} begin
 *   A remark of the person's begins, at `at` on the session's clock (now, when left out). The remark before it
 *   is not what a mark made now stands beside, and a mark over twenty seconds old by then, or made on an
 *   instrument that is no longer in front, is not what these words are about. Writes nothing: the row changes
 *   at the remark's first word.
 * @property {(text: string) => void} words the person's remark as far as it has been heard; written at once
 * @property {(short: string, how?: {spoken?: boolean, stays?: boolean, on?: string | null, ref?: string | null, also?: string | null}) => void} mark
 *   The page read a mark as `short`, the few words that are shown; written at once. `spoken`: the person is
 *   speaking, or has just been, so the words on show were said with it and stay before it, as they do for the
 *   mark that stands beside them already, made again. `stays`: false for a mark on no place, which is shown
 *   by itself and not beside what is said next. `on`: the instrument the mark was made on, or null for one
 *   made on none (her own panel). `ref` and `also`: the place itself and its second place, as the mark's
 *   reading names them, or null for a mark that has none. They are never shown: the few words name a place as
 *   a person sees it, so two places may share them (two notes that say the same, two lines of the person's in
 *   one part of the board), and it is by these that a mark is known for the one made before. A mark given
 *   with no place is known by its few words alone.
 * @property {() => void} answered
 *   She speaks: a mark made before this has had its answer, and is not beside what the person says next. The
 *   words on show stay what a mark made within a moment of them stands beside. Writes nothing.
 * @property {() => void} clear
 *   The session has taken the row off the page: nothing that stood in it is what a later mark stands beside.
 *   Writes nothing.
 */

/**
 * @param {object} parts
 * @param {(showing: {heard: string}) => void} parts.show the session's own
 * @param {() => number} parts.now the session's clock, in milliseconds
 * @param {() => (string | null | undefined)} [parts.front] the instrument in front, as the desk says it; where it
 *   is not given, or cannot say, a mark is taken to have its instrument in front still
 * @returns {Heard}
 */
export function createHeard({ show, now, front }) {
  /** The person's newest remark, as far as it has been heard. None before a remark's first word. */
  let remark = "";
  /**
   * What the person's newest mark was read as, in a few words, when, and where: the instrument it was made on
   * (null for one made on none) and the place as its reading names it. Null with no mark there.
   * @type {{short: string, at: number, on: string | null, ref: string | null, also: string | null} | null}
   */
  let beside = null;

  /** A name as it is kept: a text that names something, or null. */
  const named = (name) => (typeof name === "string" && name ? name : null);

  /** Whether a mark is the one on show made again: the same place, read as the same few words. */
  const again = (made) => beside !== null && beside.short === made.short && beside.on === made.on && beside.ref === made.ref && beside.also === made.also;

  /** Another instrument is in front than the one the mark on show was made on. */
  const away = () => {
    if (beside === null || beside.on === null || typeof front !== "function") return false;
    try {
      const inFront = front();
      return typeof inFront === "string" && inFront !== "" && inFront !== beside.on;
    } catch {
      return false;
    }
  };

  /** The one thing that writes the row. */
  const write = () => {
    const mark = beside?.short ?? "";
    show({ heard: !mark ? remark : remark ? `${remark} · marked ${mark}` : `Marked ${mark}` });
  };

  return {
    begin(at = now()) {
      remark = "";
      if (beside !== null && (at - beside.at > MARK_MS || away())) beside = null;
    },
    words(text) {
      remark = text;
      write();
    },
    mark(short, { spoken = false, stays = true, on = null, ref = null, also = null } = {}) {
      const made = { short, at: now(), on: named(on), ref: named(ref), also: named(also) };
      // Words that ended a while ago were not said with this mark, unless it is the one that stands beside them already.
      if (!stays || !(spoken || again(made))) remark = "";
      beside = made;
      write();
      if (!stays) beside = null;
    },
    answered() {
      beside = null;
    },
    clear() {
      remark = "";
      beside = null;
    },
  };
}
