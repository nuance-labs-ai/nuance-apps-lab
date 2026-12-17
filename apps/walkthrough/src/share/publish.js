/**
 * The large screen's sending: keeps what stands on the page's board as facts
 * from the moment the page loads (`ledger.js`), and while the board is shown
 * on a phone or a tablet sends each fact to the server, which passes it on
 * to the devices that follow.
 *
 * One request is on its way at a time. What is said while it is waits for
 * the next request, and of a state said twice in that time only the newest
 * goes: the server is never sent faster than it answers. A request the
 * server did not take goes again.
 *
 * It keeps the facts and the queue, and draws nothing.
 */
import { createLedger, weigh } from "./ledger.js";

/** Where the facts are sent. */
const FEED = "/share/feed";
/** How long the page waits before it sends again what the server did not take, at first and at most. */
const RETRY_MS = [250, 2_000];
/**
 * The most the facts of one request may weigh: everything that may stand on a board, which a sharing begins
 * with, and under what the server takes in one request.
 */
const REQUEST_MAX = 24_000_000;

/**
 * @param {object} [options]
 * @param {(route: string, init: RequestInit) => Promise<Response>} [options.fetch] how the server is asked
 *   about the sharing: the showing's own (`showing.js`), which names the sharing in each request
 * @param {(sent: {facts: number, bytes: number, ms: number}) => void} [options.onSent] one request was taken:
 *   how many facts it carried, what they weighed and how long it took
 * @param {() => void} [options.onGone] the server said the board is shown no more: the sending has stopped
 * @param {number} [options.requestMaxBytes] the most the facts of one request may weigh
 * @param {typeof globalThis.setTimeout} [options.setTimeout]
 * @param {typeof globalThis.clearTimeout} [options.clearTimeout]
 * @returns {{say: (fact: object) => boolean, start: () => void, stop: () => void, standing: () => object[], on: boolean}}
 *   `say` keeps a fact, and sends it while the board is shown: it answers `false` for one that is not kept,
 *   too large or with no room left for it, and such a fact is sent to nobody. `start` begins the sending with
 *   everything that stands, which the server takes in place of whatever it held. `stop` ends it. `standing`
 *   is every fact that stands, in the order their keys came onto the board. `on` is whether it is sending
 */
export function createPublisher({
  fetch = (...request) => globalThis.fetch(...request),
  onSent = () => {},
  onGone = () => {},
  requestMaxBytes = REQUEST_MAX,
  setTimeout = globalThis.setTimeout,
  clearTimeout = globalThis.clearTimeout,
} = {}) {
  const kept = createLedger();
  let on = false;
  /** How many times the sending has begun: a request that ends after another beginning says nothing of it. */
  let begun = 0;
  /** The facts that wait for the request on its way to end, oldest first, each as it is sent. */
  let queue = [];
  let flying = false;
  let due = false;
  /** Whether the next request is the first of a sending: the server lets go of what it held before it. */
  let fresh = false;
  /** How long the next wait is after a request that was not taken, the timer of the one under way, and whether one is. */
  let wait = RETRY_MS[0];
  let again = 0;
  let held = false;

  /** Once the page's own handler has run to its end: everything it told the board goes in one request. */
  function soon() {
    if (due) return;
    due = true;
    queueMicrotask(() => {
      due = false;
      void pump();
    });
  }

  /**
   * The newest fact of a key takes the older one's place in the queue, at the end: the order of what is left
   * is the order it happened in.
   */
  function enqueue({ seq: _count, epoch: _from, ...fact }) {
    const key = typeof fact.key === "string" && fact.key !== "" ? fact.key : null;
    if (key !== null) queue = queue.filter((one) => one.key !== key);
    const json = JSON.stringify(fact);
    queue.push({ key, json, bytes: weigh(json) });
    soon();
  }

  async function pump() {
    if (flying || held || !on || (queue.length === 0 && !fresh)) return;
    flying = true;
    const mine = begun;
    const first = fresh;
    // As many facts from the front as one request holds, and one at least.
    const batch = [];
    let bytes = 0;
    while (queue.length > 0 && (batch.length === 0 || bytes + queue[0].bytes <= requestMaxBytes)) {
      bytes += queue[0].bytes;
      batch.push(queue.shift());
    }
    const body = `{${first ? '"fresh":true,' : ""}"facts":[${batch.map((one) => one.json).join(",")}]}`;
    const started = performance.now();
    let taken = false;
    let gone = false;
    try {
      const response = await fetch(FEED, { method: "POST", headers: { "content-type": "application/json" }, body });
      taken = response.ok;
      // The server shows this board no more: it started again, or the sharing ended elsewhere.
      gone = response.status === 403 || response.status === 404 || response.status === 410;
    } catch {
      taken = false;
    }
    flying = false;
    // The sending was stopped, or begun again, while this request was on its way: what it carried is the new
    // sending's to say, or nobody's.
    if (mine !== begun || !on) return void pump();
    if (gone) {
      on = false;
      queue = [];
      return void onGone();
    }
    if (taken) {
      if (first) fresh = false;
      wait = RETRY_MS[0];
      onSent({ facts: batch.length, bytes, ms: performance.now() - started });
      return void pump();
    }
    // What was not taken goes again, before what was said since, less the states said anew.
    queue = [...batch.filter((one) => one.key === null || !queue.some((later) => later.key === one.key)), ...queue];
    held = true;
    again = setTimeout(() => {
      held = false;
      void pump();
    }, wait);
    wait = Math.min(wait * 2, RETRY_MS[1]);
  }

  return {
    say(fact) {
      const { said, refused } = kept.put([fact]);
      if (on) for (const one of said) enqueue(one);
      return refused.length === 0;
    },
    start() {
      if (on) return;
      on = true;
      begun += 1;
      fresh = true;
      queue = [];
      wait = RETRY_MS[0];
      held = false;
      clearTimeout(again);
      // Everything that stands, in the order it came onto the board. A board with nothing on it still says so.
      for (const fact of kept.since(null).facts) enqueue(fact);
      soon();
    },
    stop() {
      on = false;
      queue = [];
      held = false;
      clearTimeout(again);
    },
    standing: () => kept.since(null).facts,
    get on() {
      return on;
    },
  };
}
