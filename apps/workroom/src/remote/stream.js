/**
 * The stream of the canvas from the room to a device, and what the device does when the stream is lost.
 *
 * While the big screen cannot be reached, the browser tries the stream again by itself. Answered with an
 * error it gives the stream up for good: the room is gone, or it has as many devices watching as it takes.
 * The room is then asked which, with a request for the stream's head alone (the room never counts one as a
 * device watching). A room that is gone is not asked again. A room that is full, or that gives no answer,
 * is asked again every few seconds, and the stream is joined when it has a place.
 *
 * A network can also go quiet without breaking: the stream stays open in name and nothing comes. The room
 * sends every stream a beat; a stream that is open and has heard nothing for a few beats is given up and the
 * room asked, as for one the browser gave up.
 */

/** How long a room that had no place, or gave no answer, is left before it is asked again, in ms. */
export const ASK_EVERY = 5000;
/** How long an open stream may say nothing, not even the room's beat, before the big screen is taken as out of reach, in ms. */
export const QUIET = 14_000;
/** How many times as long a stream that has just opened may say nothing: its first canvas may be heavy and the network slow. */
const FIRST = 6;
/** How long the room is given to answer a request for the stream's head, in ms. */
const ANSWER = 8000;

/**
 * @param {object} parts
 * @param {string} parts.room the room's address, with no slash at its end
 * @param {(state: "open" | "lost" | "full" | "closed") => void} parts.tell how the stream stands now: open;
 *   lost and being tried again; kept out of a full room until a place is free; or closed, with nothing more to come
 * @param {Record<string, (data: string) => void>} parts.hear what to do with each kind of event the room sends
 * @param {typeof EventSource} [parts.Source]
 * @param {(url: string, how: RequestInit) => Promise<{status: number}>} [parts.ask]
 * @param {(fn: () => void, ms: number) => unknown} [parts.later]
 * @param {number} [parts.quiet] how long an open stream may say nothing before it is given up, in ms; 0 never gives one up
 * @param {() => number} [parts.now] the time, in ms
 * @returns {{close: () => void}}
 */
export function createStream({ room, tell, hear, Source = EventSource, ask = (url, how) => fetch(url, how), later = (fn, ms) => setTimeout(fn, ms), quiet = 0, now = () => performance.now() }) {
  /** @type {EventSource | null} */
  let source = null;
  /** True once the room has closed or is gone: nothing is asked of it again. */
  let over = false;
  /** Whether a room that says it has a place is joined at once. Not twice running: a stream that is refused each time is not asked for without a pause. */
  let eager = true;
  /** When the stream last said anything, and whether it has said anything but that it is open. */
  let last = now();
  let heard = false;

  function close() {
    over = true;
    if (source) source.close();
    source = null;
  }

  function join() {
    if (over) return;
    const mine = new Source(`${room}/events`);
    source = mine;
    last = now();
    heard = false;
    // Whatever the stream says, the room's beat among it, says that the big screen is in reach.
    for (const type of [...Object.keys(hear), "beat", "open"]) {
      mine.addEventListener(type, () => {
        if (mine !== source) return;
        last = now();
        if (type !== "open") heard = true;
      });
    }
    for (const [type, fn] of Object.entries(hear)) mine.addEventListener(type, (event) => mine === source && fn(/** @type {MessageEvent} */ (event).data));
    mine.addEventListener("closed", () => {
      if (mine !== source) return;
      close();
      tell("closed");
    });
    mine.addEventListener("open", () => {
      if (mine !== source) return;
      eager = true;
      tell("open");
    });
    mine.addEventListener("error", () => {
      if (mine !== source) return;
      // The browser tries again by itself; given up, the stream says so, and the room is asked what became of it.
      if (mine.readyState !== Source.CLOSED) return tell("lost");
      probe();
    });
  }

  async function probe() {
    if (over) return;
    let status = 0;
    try {
      // A room that does not answer in time has given no answer.
      const gate = typeof AbortSignal === "function" && typeof AbortSignal.timeout === "function" ? { signal: AbortSignal.timeout(ANSWER) } : {};
      status = (await ask(`${room}/events`, { method: "HEAD", cache: "no-store", ...gate })).status;
    } catch {
      status = 0;
    }
    if (over) return;
    if (status === 404) {
      close();
      return tell("closed");
    }
    if (status === 200 && eager) {
      eager = false;
      return join();
    }
    if (status !== 200) eager = true;
    tell(status === 503 ? "full" : "lost");
    later(status === 200 ? join : probe, ASK_EVERY);
  }

  /** Looks, now and then, whether an open stream has gone quiet: one that has is given up, and the room asked. */
  function watch() {
    if (over) return;
    // A stream says nothing while its first canvas is still arriving, and the room's beats wait behind it: a
    // heavy canvas on a slow network is given longer before it is taken for a network gone quiet.
    if (source && source.readyState === Source.OPEN && now() - last > (heard ? quiet : quiet * FIRST)) {
      source.close();
      source = null;
      tell("lost");
      probe();
    }
    later(watch, quiet / 2);
  }

  join();
  if (quiet > 0) later(watch, quiet / 2);
  return { close };
}
