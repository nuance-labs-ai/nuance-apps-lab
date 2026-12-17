/**
 * The wait: for the length of one question, whether the page has taken the
 * board to the map, so that what the model reads is seen there.
 *
 * While the model works on a question the parts it reads wear a ring on the
 * map (`atlas.js`), and a ring is seen only where the map is up. So at the
 * first ring of a question the page may bring the map to the front by
 * itself: only while nobody has the board, once for that question, and back
 * to where it took the board from if nothing came of the wait.
 *
 * Two things keep the board from going there and back more than the eye can
 * follow. A map the page has brought up stays up for a least time
 * (`STAYS_MS`): where the question ends sooner with nothing for the board,
 * the way back is owed until then. And a question that waits its turn behind
 * the one that ended, or is asked while the way back is owed, takes the map
 * over as it stands: the board goes back when the last of them ends.
 *
 * This module keeps what that rule turns on and nothing else: whether a
 * question is at work, whether the board has been somebody's since it went
 * to work, whether the question's first ring has been lit, where the page
 * took the board from, for as long as it holds it at the map, since when,
 * and the way back it owes. It draws nothing and moves nothing. The board
 * (`../board.js`) tells it what happens, says whether the board is free and
 * where it stands, and makes the two moves.
 */

/** How long a map the page brought to the front stays there at the least, in milliseconds: an answer that comes sooner does not make the map a blink. */
export const STAYS_MS = 2_000;

/**
 * @template Left where the board stood, as the board that is asked says it
 * @param {object} options
 * @param {() => boolean} options.free whether nobody has the board now, and a ring would be seen on the map
 * @param {() => Left|null} options.stands where the board stands now, to be gone back to; `null` where the map
 *   is in front already, and nothing would move
 * @param {() => void} options.show brings the map to the front, as the page's own move
 * @param {(left: Left) => boolean} options.back takes the board back to where it stood, as the page's own
 *   move, and answers whether it could: what stood there may be gone
 * @param {() => void} [options.onStay] the page held the board and had nowhere to take it back to: it stands
 *   at the map as nobody's
 * @param {() => number} [options.now] the time, in milliseconds
 * @param {typeof globalThis.setTimeout} [options.setTimeout]
 * @param {typeof globalThis.clearTimeout} [options.clearTimeout]
 * @returns {{begin: () => void, ring: () => void, moved: () => boolean, end: (next?: boolean) => void,
 *   settle: () => void, readonly on: boolean, readonly left: Left|null, readonly owes: boolean}}
 *   `begin`: a question went to work; a map the page still has up stays up for it. `ring`: its model read a
 *   file whose part wears a ring; the first time, the page takes the board to the map if it may. `moved`:
 *   somebody else has moved the board (the person, the persona's walkthrough, or something that landed on
 *   it), so it is theirs for this question: the page takes it nowhere, and takes it back nowhere; it answers
 *   whether the page held the board, which now stands at the map as nobody's. `end`: the question ended; a
 *   board the page still holds at the map goes back, at once or when the map has been up for its least time,
 *   unless another question waits its turn (`next`): the map then stays up for that one. `settle` makes a way
 *   back that is owed at once. `on` is whether a question is at work, `left` where the page took the board
 *   from while it holds it, for a board that answers for where it stood meanwhile, and `owes` whether a way
 *   back waits for its time
 */
export function createWait({ free, stands, show, back, onStay = () => {}, now = Date.now, setTimeout: setTimer = globalThis.setTimeout, clearTimeout: clearTimer = globalThis.clearTimeout }) {
  /** Whether a question is at work. */
  let on = false;
  /** Whether the board has been somebody's since the question went to work. */
  let theirs = false;
  /** Whether the question's first ring has been lit: the page takes the board then, or not at all. */
  let rung = false;
  /** Where the page took the board from, while it holds it at the map; `null` at any other time. */
  let left = null;
  /** When the page brought the map up, while it holds the board there. */
  let since = 0;
  /** The timer of the way back that waits for the map to have been up long enough; `null` with none owed. */
  let owed = null;

  /** A way back that waited for its time is no longer owed. */
  function forgive() {
    if (owed === null) return;
    clearTimer(owed);
    owed = null;
  }

  /**
   * The board goes back to where the page took it from. It is let go once it is back: what the way back sets
   * off still finds it answering for where it stood, which is where it is going.
   */
  function goBack() {
    forgive();
    const from = left;
    if (from === null) return;
    const went = back(from);
    left = null;
    if (!went) onStay();
  }

  return {
    begin() {
      on = true;
      theirs = false;
      rung = false;
      // A map the page has up, for the question before this one, stays up for this one: nothing is owed.
      forgive();
    },
    ring() {
      if (!on || rung) return;
      rung = true;
      // A map the page has up already is this question's too: the page made its one move.
      if (left !== null || theirs || !free()) return;
      const from = stands();
      if (from === null) return;
      // Where the board stood is kept before it moves: whatever the move sets off already finds the board
      // answering for that place.
      left = from;
      since = now();
      show();
    },
    moved() {
      const held = left !== null;
      theirs = true;
      left = null;
      forgive();
      return held;
    },
    end(next = false) {
      on = false;
      if (left === null || next) return;
      forgive();
      const short = since + STAYS_MS - now();
      if (short > 0) owed = setTimer(goBack, short);
      else goBack();
    },
    settle() {
      if (owed !== null) goBack();
    },
    get on() {
      return on;
    },
    get left() {
      return left;
    },
    get owes() {
      return owed !== null;
    },
  };
}
