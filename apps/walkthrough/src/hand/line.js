/**
 * Her line: the one line over the board on a phone or a tablet, where her
 * picture stands on the screen that holds the call. It says, first that
 * applies: that the other screen is out of reach; where her walkthrough is
 * while it plays behind the tab in front, with the way to it; who is
 * building or changing what, on a project started here; and how the call
 * stands. Before the board is open it says what the page is waiting
 * for. What she says is not here: her words stay on the screen she is on.
 *
 * It is worked out from what it is given, and draws nothing.
 */
import { callChip, callNotice, lostNotice, walkNotice } from "../sentences.js";

/**
 * @typedef {"code"|"joining"|"connecting"|"live"|"lost"|"ended"} Link how this page stands to the other
 *   screen: it needs a code; a code is being given; it is let in and has not heard yet; it is told the board;
 *   the other screen is out of reach; or the board is shown here no more
 */

/**
 * @param {object} given
 * @param {Link} given.link
 * @param {boolean} [given.heard] whether this page has been told the board at all: until it has, it knows
 *   nothing of the call
 * @param {number} [given.lostFor] how long the other screen has been out of reach, in milliseconds
 * @param {import("../sentences.js").CallState} [given.call] how the call stands on the other screen
 * @param {string} [given.name] the persona of that call
 * @param {{stop: number, stops: number, where: string|null}|null} [given.playing] her walkthrough while it
 *   plays behind the tab in front: the stop she is on, from 1, how many it has, and the file that stop is in
 * @param {string|null} [given.work] the one line of a build or a change at work on a project started here
 * @returns {{words: string, tone: "plain"|"caution"|"work", act: null|"follow"|"retry", chip: string}} the line's
 *   words; whether it is a caution, or the work's line, which keeps its row on a phone on its side; what its one button does (`follow` goes to her stop, `retry` looks for the
 *   other screen at once), or `null` for no button; and the few words that stand for the line on a phone on
 *   its side, where it has no row of its own
 */
export function herLine({ link, heard = true, lostFor = 0, call = "idle", name = "", playing = null, work = null }) {
  const plain = (words, chip = "") => ({ words, tone: "plain", act: null, chip });
  if (link === "code") return plain("Type the code that is on the other screen.");
  if (link === "ended") return { words: "The board is closed here.", tone: "caution", act: null, chip: "" };
  const lost = link === "lost" ? lostNotice(lostFor) : null;
  if (lost) return { words: lost.words, tone: "caution", act: lost.retry ? "retry" : null, chip: "" };
  if (link === "joining" || link === "connecting" || !heard) return plain("Opening the board…");
  const chip = callChip(call, name);
  if (playing) return { words: walkNotice({ name, stop: playing.stop, stops: playing.stops, where: playing.where }), tone: "plain", act: "follow", chip };
  if (typeof work === "string" && work !== "") return { words: work, tone: "work", act: null, chip };
  return plain(callNotice(call, name), chip);
}
