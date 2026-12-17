/**
 * The ledger: what stands on a board, kept as facts.
 *
 * A fact is one thing a board is told. One that says a state carries a
 * `key`, and the newest fact of a key stands in the place of the one before
 * it; one that is a move carries none, and is kept by nobody. A fact may
 * also name keys that stand no longer (`drops`: a key, or a prefix that ends
 * in ":"), and one that `resets` begins a new epoch: whoever follows the
 * ledger knows by the epoch that what they hold is from before.
 *
 * Every fact taken is counted (`seq`), and a follower's mark is the epoch
 * and the count of the last fact it took. Given a mark, the ledger says what
 * stands and which facts the follower lacks.
 *
 * It reads nothing in a fact but `type`, `key`, `drops` and `resets`, so the
 * same ledger keeps the page's own record, the server's copy of it, and a
 * test's.
 */

const encoder = new TextEncoder();

/**
 * What a fact weighs: the bytes of its JSON as it crosses a network.
 *
 * @param {string} json
 * @returns {number}
 */
export const weigh = (json) => encoder.encode(json).length;

/**
 * @typedef {{epoch: number, seq: number}} Mark the last fact a follower took: the epoch it belongs to and its
 *   count
 */

/**
 * A mark as an address carries it: "<epoch>:<seq>", and nothing for no mark.
 *
 * @param {Mark|null} mark
 * @returns {string}
 */
export const markText = (mark) => (mark ? `${mark.epoch}:${mark.seq}` : "");

/**
 * The mark an address carries.
 *
 * @param {unknown} text
 * @returns {Mark|null} `null` for what is written as no mark
 */
export function markOf(text) {
  const found = /^(\d{1,15}):(\d{1,15})$/.exec(typeof text === "string" ? text : "");
  return found ? { epoch: Number(found[1]), seq: Number(found[2]) } : null;
}

/**
 * @typedef {object} Entry a fact that stands
 * @property {string} key
 * @property {number} first when its key first stood, among the keys: the order things came onto the board
 * @property {number} seq the count at which this fact took the key
 * @property {object} fact the fact as it is sent on, with its `seq` and `epoch`
 * @property {string} json the fact as it was given, to know one that says nothing new
 * @property {number} bytes
 */

/**
 * @param {object} [options]
 * @param {number} [options.maxBytes] the most the facts that stand may weigh together
 * @param {number} [options.factMaxBytes] the most one fact may weigh
 * @param {string} [options.spare] the prefix of the keys given up, oldest first, to make room for a fact: what
 *   a follower can read for itself
 * @param {number} [options.epoch] the first epoch's number: the clock's, so that a ledger made after another
 *   (a server that started again) is never taken for it
 */
export function createLedger({ maxBytes = 24_000_000, factMaxBytes = 4_000_000, spare = "texts:", epoch: firstEpoch = Date.now() } = {}) {
  let epoch = firstEpoch;
  let seq = 0;
  let bytes = 0;
  /** How many keys have ever stood: a key's place among them is the order it came onto the board. */
  let keys = 0;
  /** @type {Map<string, Entry>} */
  const standing = new Map();

  /**
   * Take one fact that was found to be one, or refuse it whole. A keyed fact that would leave more standing
   * than the ledger may hold, with every spare key given up, changes nothing.
   *
   * @returns {object|null} the fact to send on, or `null` when it does not fit
   */
  function take(plain, key, json, size) {
    const was = { epoch, seq, bytes, keys };
    /** The entries this fact takes away, to put back when it does not fit. */
    const taken = [];
    const drop = (name) => {
      const entry = standing.get(name);
      if (!entry) return;
      taken.push(entry);
      bytes -= entry.bytes;
      standing.delete(name);
    };
    if (plain.resets === true) epoch += 1;
    for (const name of Array.isArray(plain.drops) ? plain.drops : []) {
      if (typeof name !== "string") continue;
      // A name that ends in ":" is every key that begins with it.
      if (name.endsWith(":")) for (const other of [...standing.keys()]) if (other.startsWith(name)) drop(other);
      drop(name);
    }
    seq += 1;
    const fact = { ...plain, seq, epoch };
    if (key === null) return fact;
    const before = standing.get(key);
    drop(key);
    if (!before) keys += 1;
    standing.set(key, { key, first: before?.first ?? keys, seq, fact, json, bytes: size });
    bytes += size;
    for (const entry of [...standing.values()].sort((a, b) => a.seq - b.seq)) {
      if (bytes <= maxBytes) break;
      if (entry.key !== key && entry.key.startsWith(spare)) drop(entry.key);
    }
    if (bytes <= maxBytes) return fact;
    standing.delete(key);
    for (const entry of taken) standing.set(entry.key, entry);
    ({ epoch, seq, bytes, keys } = was);
    return null;
  }

  return {
    /**
     * Take facts in the order they happened.
     *
     * @param {unknown} facts
     * @returns {{said: object[], refused: unknown[]}} `said` are the facts to send on, each with its `seq` and
     *   the `epoch` it belongs to: a keyed fact that says what already stands is in neither list. `refused` are
     *   the ones that were not taken: what is no fact, a fact too large, and a state there is no room for
     */
    put(facts) {
      const said = [];
      const refused = [];
      for (const given of Array.isArray(facts) ? facts : []) {
        if (given === null || typeof given !== "object" || Array.isArray(given) || typeof given.type !== "string") {
          refused.push(given);
          continue;
        }
        const { seq: _count, epoch: _from, ...plain } = given;
        const json = JSON.stringify(plain);
        const key = typeof plain.key === "string" && plain.key !== "" ? plain.key : null;
        if (key !== null && standing.get(key)?.json === json) continue;
        const size = weigh(json);
        const fact = size > factMaxBytes ? null : take(plain, key, json, size);
        if (fact) said.push(fact);
        else refused.push(plain);
      }
      return { said, refused };
    },
    /**
     * What a follower needs, given the last fact it took.
     *
     * @param {Mark|null} [mark] `null` for one that holds nothing
     * @returns {{hello: {epoch: number, seq: number, fresh: boolean, index: [string, number][]}, facts: object[]}}
     *   `fresh` says the follower is to let go of all it holds. `index` is every key that stands, with the
     *   count of its fact. `facts` are the ones it lacks: all that stand, in the order their keys came onto
     *   the board, for a fresh follower; the ones newer than its mark, in the order they happened, for another
     */
    since(mark = null) {
      const all = [...standing.values()].sort((a, b) => a.first - b.first);
      const known = mark !== null && typeof mark === "object" && mark.epoch === epoch && Number.isInteger(mark.seq) && mark.seq >= 0 && mark.seq <= seq;
      const lacking = known ? all.filter((entry) => entry.seq > mark.seq).sort((a, b) => a.seq - b.seq) : all;
      return { hello: { epoch, seq, fresh: !known, index: all.map((entry) => [entry.key, entry.seq]) }, facts: lacking.map((entry) => entry.fact) };
    },
    /** Forget everything, and begin a new epoch: what a follower holds is from before. */
    reset() {
      standing.clear();
      bytes = 0;
      epoch += 1;
      seq = 0;
    },
    /** The fact that stands under `key`, or `null`. */
    at: (key) => standing.get(key)?.fact ?? null,
    get epoch() {
      return epoch;
    },
    get seq() {
      return seq;
    },
    get bytes() {
      return bytes;
    },
    get size() {
      return standing.size;
    },
  };
}
