/**
 * The page's copy of the project's map: the map in force, and how it stands.
 *
 * The server always has a map to give: the one a model drew, or the sketch a
 * scan of the imports makes until then. This module reads it (`GET /map`),
 * asks for a drawing when the page wants one (`POST /map`) and follows that
 * drawing's events, and takes the `map` events of a question whose answer
 * draws the map itself. The newest map it hears of, from either stream, is
 * the map in force.
 *
 * It keeps one thing, the map with its standing, and tells its one listener
 * whenever either changes. It draws nothing.
 */
import { SCANNED, partOf } from "./brain/map.js";
import { createEventReader } from "./events.js";

/** How long the page waits before it asks again for a map that is being drawn somewhere else. */
const ASK_AGAIN_MS = 3_000;

/**
 * @typedef {import("./brain/map.js").ProjectMap} ProjectMap
 *
 * @typedef {object} Standing how the map in force stands
 * @property {boolean} drawn whether a model drew it; otherwise it is the scan's sketch
 * @property {boolean} current whether it was made from the code as it is now
 * @property {boolean} making whether a drawing is under way: the page's own, one inside a question, or another page's
 * @property {boolean} elsewhere whether that drawing is one this page did not start and cannot cancel
 * @property {"failed"|"busy"|null} failed how the last drawing this page asked for went wrong: `busy` when the
 *   server or the model had too many requests; `null` once another drawing starts or a map lands
 *
 * @typedef {"loaded"|"drawn"|"redrawn"|"standing"} Why what changed: a map was read from the server; a model's
 *   drawing took the sketch's place; a newer drawing took an older one's; or only how the map stands
 */

/**
 * @param {object} options
 * @param {typeof globalThis.fetch} [options.fetch] how the server is asked. The page gives its project's own
 *   (`project.js`), which names the project in each address: the store asks for `/map`, whose map it is
 * @param {(map: ProjectMap|null, standing: Standing, why: Why) => void} [options.onChange] the map in force, or
 *   how it stands, changed
 * @param {(event: object) => void} [options.onDrawing] one event of a drawing the page asked for, as the server
 *   streams them: `start`, the `map` events, then `done` or `error`. One the person cancels, or whose stream
 *   breaks, ends in an `error` in the server's own words (`code: "stopped"` or `"failed"`). A drawing the
 *   server would not take (too many requests, another drawing under way) sends no event: `standing` says it
 * @param {typeof globalThis.setTimeout} [options.setTimeout]
 * @param {typeof globalThis.clearTimeout} [options.clearTimeout]
 * @returns {{get: () => {map: ProjectMap|null, standing: Standing}, load: () => Promise<void>,
 *   draw: (how?: {redraw?: boolean}) => {cancel: () => void}, take: (event: object) => void,
 *   partOf: (path: string) => string|null, set: (map: ProjectMap, standing?: Partial<Standing>) => void,
 *   drawing: (event: object) => void}}
 *   `get` is the map in force and how it stands. `load` reads the map from the server, and goes on asking while
 *   it is being drawn elsewhere; it settles when the first answer is in, and never rejects. `draw` asks the
 *   server for a drawing (`redraw` for one of a map that is current) and answers the way to cancel it; while one
 *   is under way it answers that one. `take` is given every event of a question's stream: it reads the `map`
 *   ones, and how the question ended. `partOf` is the part that holds a file, or `null`. `set` puts a map in
 *   force as if the server had answered with it, changing of its standing only what is given, and `drawing`
 *   takes one event of the page's own drawing: both are how a script stages the map without a server
 */
export function createMapStore({ fetch = globalThis.fetch, onChange = () => {}, onDrawing = () => {}, setTimeout = globalThis.setTimeout, clearTimeout = globalThis.clearTimeout } = {}) {
  /** @type {ProjectMap|null} */
  let map = null;
  /** @type {Standing} */
  let standing = { drawn: false, current: true, making: false, elsewhere: false, failed: null };
  /** The page's own drawing while it runs: the way to stop it, and whether the person did. */
  let own = null;
  /** Whether a question is drawing the map. */
  let asked = false;
  let again = null;

  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  /** Takes a map, or a change in how the one in force stands, and tells the listener if anything changed. */
  function put(next, changes, read = false) {
    const before = { map, standing };
    const landed = next !== map && !same(next, map);
    if (landed) map = next;
    const drawn = map !== null && map.made?.by !== SCANNED;
    standing = { ...standing, ...changes, drawn };
    // A map that lands settles whatever went wrong before it.
    if (landed && !("failed" in changes)) standing.failed = null;
    if (!landed && same(before.standing, standing)) return;
    const why = !landed ? "standing" : read || !drawn || before.map === null ? "loaded" : before.standing.drawn ? "redrawn" : "drawn";
    onChange(map, standing, why);
  }

  const waiting = () => {
    clearTimeout(again);
    again = setTimeout(() => void load(), ASK_AGAIN_MS);
  };

  async function load() {
    clearTimeout(again);
    let answer;
    try {
      const response = await fetch("/map");
      if (!response.ok) return;
      answer = await response.json();
    } catch {
      return;
    }
    if (!answer?.map) return;
    // The server's `making` counts this page's own drawing and a question's: only another's is elsewhere.
    const elsewhere = Boolean(answer.making) && !own && !asked;
    // A map another page drew is news here, like one this page drew; the first one read is not.
    put(answer.map, { current: answer.current !== false, making: Boolean(own) || asked || elsewhere, elsewhere }, map === null || !standing.elsewhere);
    if (elsewhere) waiting();
  }

  /** One event of the page's own drawing. */
  function drawing(event) {
    if (event?.type === "map" && event.op === "done" && event.map) put(event.map, { current: event.current !== false });
    if (event?.type === "done") put(map, { making: asked, elsewhere: false });
    // Too many requests comes two ways: the server refuses the drawing (429), or the model's own limit ends it
    // inside the stream (`busy`). Both are a drawing that could not be made just now.
    if (event?.type === "error") put(map, { making: asked, elsewhere: false, failed: event.code === "stopped" ? null : event.code === "busy" ? "busy" : "failed" });
    onDrawing(event);
  }

  function draw({ redraw = false } = {}) {
    if (own) return own.handle;
    const stopper = new AbortController();
    const mine = { stopped: false, handle: { cancel() {} } };
    mine.handle.cancel = () => {
      mine.stopped = true;
      stopper.abort();
    };
    own = mine;
    clearTimeout(again);
    put(map, { making: true, elsewhere: false, failed: null });
    /** Whether the server's stream has said anything, and whether it has said how the drawing ended. */
    let [began, ended] = [false, false];
    /**
     * The drawing is over and the stream did not say how. One the server never took is no drawing: only the
     * map's standing says what happened. One that had begun ends in the stream's own words for it.
     */
    const over = (failed) => {
      if (own === mine) own = null;
      if (ended) return;
      ended = true;
      if (began) drawing(mine.stopped ? { type: "error", code: "stopped", message: "Stopped." } : { type: "error", code: "failed", message: "The map's drawing ended before it was done." });
      else put(map, { making: asked, elsewhere: false, failed: mine.stopped ? null : failed });
    };
    (async () => {
      try {
        const response = await fetch("/map", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ redraw }), signal: stopper.signal });
        if (response.status === 409) {
          // Somebody else's drawing is under way: this page waits for it, and asks for none of its own.
          own = null;
          ended = true;
          put(map, { making: true, elsewhere: true });
          return waiting();
        }
        if (!response.ok || !response.body) return over(response.status === 429 ? "busy" : "failed");
        const reader = createEventReader((event) => {
          began = true;
          if (event.type === "done" || event.type === "error") {
            ended = true;
            if (own === mine) own = null;
          }
          drawing(event);
        });
        const decoder = new TextDecoder();
        const stream = response.body.getReader();
        for (;;) {
          const { done, value } = await stream.read();
          if (done) break;
          reader.push(decoder.decode(value, { stream: true }));
        }
        over("failed");
      } catch {
        over("failed");
      }
    })();
    return mine.handle;
  }

  function take(event) {
    if (event?.type === "map") {
      if (event.op === "open") {
        asked = true;
        put(map, { making: true, elsewhere: false });
      } else if (event.op === "done" && event.map) {
        asked = false;
        put(event.map, { current: event.current !== false, making: Boolean(own), elsewhere: false });
      } else if (event.op === "failed") {
        asked = false;
        put(map, { making: Boolean(own) });
      }
      return;
    }
    // However the question ends, it is drawing nothing any more.
    if ((event?.type === "done" || event?.type === "error") && asked) {
      asked = false;
      put(map, { making: Boolean(own) });
    }
  }

  return {
    get: () => ({ map, standing }),
    load,
    draw,
    take,
    partOf: (path) => partOf(map, path),
    set(next, changes = {}) {
      // Only what is said changes: whether it was drawn is read from the map itself.
      const said = Object.fromEntries(["current", "making", "elsewhere", "failed"].filter((key) => key in changes).map((key) => [key, changes[key]]));
      put(next, said, true);
    },
    drawing,
  };
}
