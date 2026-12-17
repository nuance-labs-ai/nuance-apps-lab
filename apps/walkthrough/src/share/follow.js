/**
 * The handheld's reading of the board's feed: the facts of the other
 * screen's board, read as a stream, and read again from where it stopped
 * whenever the connection goes, the device sleeps, or the server falls
 * quiet.
 *
 * Each time it connects, the server first says what stands (`hello`) and
 * sends the facts this device lacks: all of them the first time, and after
 * the board began again in its absence; the newer ones otherwise. What this
 * device held that stands no longer is handed on to be taken away. After
 * that, facts come as the other screen's page says them, and the feed's
 * last word is why it ended.
 *
 * It keeps the mark (the last fact taken) and the keys held, and draws
 * nothing.
 */
import { readEvents } from "../events.js";
import { markText } from "./ledger.js";

/** Where the feed is asked for. */
const FEED = "/feed";
/**
 * How long the feed may be silent before the device asks again: the server sends a beat every 5 seconds, so
 * this is two beats and a margin. A connection that died without a word is known by it.
 */
const QUIET_MS = 12_000;
/** How long an asking may go without a first word from the server. */
const FIRST_MS = 10_000;
/** How long the page may be out of sight before a feed that looks live is asked for again as it comes back. */
const ASLEEP_MS = 5_000;
/** How long the device waits before it asks again, at first and at most. */
const RETRY_MS = [300, 5_000];

/**
 * @typedef {"connecting"|"live"|"lost"|"ended"} State `connecting` until the first hello; `live` while the feed
 *   is read; `lost` from a feed that broke until it is read again; `ended` once the device is told it is let
 *   in no longer, or that the board is shown no more: it has stopped asking
 *
 * @typedef {object} Batch facts to tell the board, in the order they are given
 * @property {object[]} facts each with the `seq` and `epoch` the server counted it by
 * @property {boolean} fresh the board began again, or this device holds nothing: what it holds is to be let
 *   go before these are told
 * @property {boolean} late the facts did not come as they happened: they are what stands, not news
 * @property {string[]} gone the keys held here that stand no longer
 */

/**
 * @param {object} options
 * @param {(route: string, init: RequestInit) => Promise<Response>} options.fetch how the other screen's listener
 *   is asked: the device's own (`device.js`), which carries its token. The follower asks it for the feed from
 *   its mark (`/feed?since=<epoch>:<seq>`), or for all of it
 * @param {(batch: Batch) => void} options.onFacts
 * @param {(hello: {device: {id: string, name: string}|null, project: {name: string}|null}) => void} [options.onHello]
 *   the server said who this device is and which project is on the board, before the facts of that hello
 * @param {(state: State) => void} [options.onState]
 * @param {(why: string) => void} [options.onEnd] the feed ended for good: the server's word for why
 *   (`stopped`, `removed`, `taken`, `left`, `moved`, `idle`, `guessed`, or `another` when the feed
 *   gave way to another tab of this device's), or `refused` when the server answered that this device is not
 *   let in
 * @param {{addEventListener?: Function, removeEventListener?: Function}} [options.page] where the device says
 *   that it is back on the network, or that the page is shown again
 * @param {{hidden?: boolean, addEventListener?: Function, removeEventListener?: Function}} [options.document]
 * @param {typeof globalThis.setTimeout} [options.setTimeout]
 * @param {typeof globalThis.clearTimeout} [options.clearTimeout]
 * @param {() => number} [options.now]
 * @returns {{start: () => void, stop: () => void, again: () => void, forget: () => void,
 *   mark: () => import("./ledger.js").Mark|null, state: State|""}}
 *   `start` begins asking and `stop` ends it. `again` asks at once in place of waiting, for a person who
 *   pressed for it. `forget` is for whoever let go of the board it was told: nothing is held any more, so the
 *   next asking is for everything that stands. `mark` is the last fact taken. `state` is "" before `start`
 */
export function createFollower({
  fetch,
  onFacts,
  onHello = () => {},
  onState = () => {},
  onEnd = () => {},
  page = globalThis,
  document = globalThis.document,
  setTimeout = globalThis.setTimeout,
  clearTimeout = globalThis.clearTimeout,
  now = Date.now,
}) {
  /** @type {import("./ledger.js").Mark|null} */
  let mark = null;
  /** The keys of the facts held, with the count of each. */
  const held = new Map();
  let running = false;
  /** What lets go of the asking under way. */
  let stopper = null;
  let retry = RETRY_MS[0];
  let again = 0;
  let watch = 0;
  /** @type {State|""} */
  let state = "";
  /** When the page went out of sight; 0 while it is in sight. */
  let hiddenAt = 0;

  const set = (next) => {
    if (state === next) return;
    state = next;
    onState(next);
  };

  /** The device is let in no longer, or the board is shown no more: nothing is asked again. */
  function finish(why) {
    running = false;
    clearTimeout(again);
    clearTimeout(watch);
    stopper?.abort();
    unlisten();
    set("ended");
    onEnd(why);
  }

  /** A fact was taken: the keys it takes away are held no more, and its own key is. */
  function hold(fact) {
    for (const name of Array.isArray(fact.drops) ? fact.drops : []) {
      for (const key of [...held.keys()]) if (key === name || (name.endsWith(":") && key.startsWith(name))) held.delete(key);
    }
    if (typeof fact.key === "string" && fact.key !== "") held.set(fact.key, fact.seq);
  }

  /** One event of the feed: what stands with what is lacking, facts as they happen, or the feed's end. */
  function take(event) {
    const facts = Array.isArray(event.facts) ? event.facts : [];
    if (event.type === "hello") {
      const fresh = event.fresh === true;
      const standing = new Set((Array.isArray(event.index) ? event.index : []).map(([key]) => key));
      const gone = fresh ? [] : [...held.keys()].filter((key) => !standing.has(key));
      if (fresh) held.clear();
      for (const key of gone) held.delete(key);
      for (const fact of facts) hold(fact);
      mark = { epoch: event.epoch, seq: event.seq };
      retry = RETRY_MS[0];
      onHello({ device: event.device ?? null, project: event.project ?? null });
      // A device that comes back to a board that did not change is told nothing.
      if (fresh || facts.length > 0 || gone.length > 0) onFacts({ facts, fresh, late: true, gone });
      set("live");
    } else if (event.type === "facts") {
      // A fact from another epoch is news whatever its count: the board began again.
      const news = facts.filter((fact) => !mark || fact.epoch !== mark.epoch || fact.seq > mark.seq);
      for (const fact of news) {
        hold(fact);
        mark = { epoch: fact.epoch, seq: fact.seq };
      }
      if (news.length > 0) onFacts({ facts: news, fresh: false, late: false, gone: [] });
    } else if (event.type === "end") finish(typeof event.why === "string" && event.why !== "" ? event.why : "stopped");
  }

  /** Ask for the feed from the mark, and read it for as long as it lasts. */
  async function run() {
    if (!running) return;
    clearTimeout(again);
    stopper?.abort();
    const mine = new AbortController();
    stopper = mine;
    if (state === "") set("connecting");
    /** The feed has said nothing for too long: it is let go, and asked for again. */
    const within = (ms) => {
      clearTimeout(watch);
      watch = setTimeout(() => mine.abort(), ms);
    };
    try {
      within(FIRST_MS);
      const response = await fetch(mark ? `${FEED}?since=${encodeURIComponent(markText(mark))}` : FEED, { signal: mine.signal });
      // This device is not let in, or no longer: asking again would be told the same.
      if (response.status === 401 || response.status === 403 || response.status === 410) {
        if (running && stopper === mine) finish("refused");
        return;
      }
      if (!response.ok || !response.body) throw new Error(`the feed answered ${response.status}`);
      await readEvents(response, (event) => running && stopper === mine && take(event), () => within(QUIET_MS));
    } catch {
      // The connection went, or was let go: it is asked for again below.
    }
    if (!running || stopper !== mine) return;
    clearTimeout(watch);
    set("lost");
    again = setTimeout(() => void run(), retry);
    retry = Math.min(retry * 2, RETRY_MS[1]);
  }

  /** Ask now, in place of waiting for the next turn. */
  function hurry() {
    retry = RETRY_MS[0];
    void run();
  }

  /**
   * The page is shown again. A feed that is lost is asked for now, not when its turn comes. So is any feed
   * after the page was out of sight for a while: a phone that slept may hold a connection that is no longer
   * there, and asking again from the mark costs one short answer. Until that answer fails, a feed that looked
   * live is not called lost. A page that is shown as it loads has its first asking under way, and keeps it.
   */
  const shown = () => {
    if (document?.hidden) {
      hiddenAt = hiddenAt || now();
      return;
    }
    const slept = hiddenAt > 0 && now() - hiddenAt >= ASLEEP_MS;
    hiddenAt = 0;
    if (running && (state === "lost" || slept)) hurry();
  };
  /** The device is back on a network: whatever connection it held was on the one it left. */
  const online = () => {
    if (running) hurry();
  };

  function unlisten() {
    page?.removeEventListener?.("online", online);
    page?.removeEventListener?.("pageshow", shown);
    document?.removeEventListener?.("visibilitychange", shown);
  }

  return {
    start() {
      if (running) return;
      running = true;
      state = "";
      page?.addEventListener?.("online", online);
      page?.addEventListener?.("pageshow", shown);
      document?.addEventListener?.("visibilitychange", shown);
      void run();
    },
    stop() {
      running = false;
      clearTimeout(again);
      clearTimeout(watch);
      stopper?.abort();
      unlisten();
    },
    again() {
      if (running) hurry();
    },
    forget() {
      mark = null;
      held.clear();
    },
    mark: () => mark,
    get state() {
      return state;
    },
  };
}
