/**
 * A walk's stops on a pull request: a stop with a `side` lights lines of
 * that side at the commit the walk was made on (the walk's `pr.head`), read
 * from the server's store by the row's own path, a path outside the
 * project's folder included. A stop with no side is on this computer's
 * checkout, as every stop was before.
 *
 * A walk keeps the text of each file it names (`walk.texts`), so its lit
 * lines are the lines the model read: a side's text is kept under its side
 * and its path, so one file's Before and Now are two texts.
 */

/**
 * The key a stop's text is kept under in `walk.texts`.
 *
 * @param {{path?: string, side?: "before"|"now"}} stop
 * @returns {string}
 */
export const textKey = (stop) => (stop.side ? `${stop.side}:${stop.path}` : stop.path);

/**
 * Reads the text of every file a walk's stops name, each once: a side's at the walk's pinned head, the
 * checkout's for the rest. A stop with no file (on a part, or the last stop of a walk of the change) reads
 * nothing.
 *
 * @param {{stops: object[], pr?: {head: string}}} walk
 * @param {object} read
 * @param {(path: string) => Promise<string|null>} read.checkout
 * @param {(side: "before"|"now", path: string, head: string|null) => Promise<string|null>} read.side
 * @returns {Promise<Map<string, string>>} each text by its key (`textKey`); one that could not be read is left out
 */
export async function textsOf(walk, read) {
  const stops = new Map();
  for (const stop of walk.stops) if (typeof stop.path === "string") stops.set(textKey(stop), stop);
  const head = walk.pr?.head ?? null;
  const texts = await Promise.all([...stops.values()].map((stop) => (stop.side ? read.side(stop.side, stop.path, head) : read.checkout(stop.path)).catch(() => null)));
  return new Map([...stops.keys()].map((key, at) => [key, texts[at]]).filter(([, text]) => typeof text === "string"));
}

/**
 * What the board shows, as a question carries it on a pull request: a file shown at a side of the open pull
 * request is named by its row of the change, never by its path, which is the author's text; a path outside the
 * project's folder is never sent. Anything else goes as it is.
 *
 * @param {object|null} showing the board's (`board.showing()`); lines picked at a side carry it as `at`
 * @param {object} context
 * @param {{side?: "before"|"now", path?: string}|null} context.stop the stop of the walk in front, if any
 * @param {{path: string, from?: string, kind: string}[]} context.rows the open pull request's index, in its order
 * @param {{number: number, head: string}|null} [context.pr] the pull request the board has open, and the head it pinned:
 *   the server reads a row against its own pin only when the two agree
 * @returns {object|null} `{kind: "change", row, at, start?, end?, number?, head?}` for a file at a side
 */
export function pullShowing(showing, { stop, rows, pr = null }) {
  if (showing?.kind !== "file") return showing;
  // Lines picked at a side are of that side, whatever stop is in front now; a file shown at the stop's side, too.
  const side = showing.at ?? (stop?.side && stop.path === showing.path ? stop.side : null);
  if (side) {
    const at = rows.findIndex((row) => (side === "before" && row.from !== undefined ? row.from : row.path) === showing.path);
    if (at === -1) return null;
    const lines = showing.start ? { start: showing.start, end: showing.end ?? showing.start } : {};
    return { kind: "change", row: at + 1, at: side, ...lines, ...(pr ? { number: pr.number, head: pr.head } : {}) };
  }
  return showing.path.startsWith("../") ? null : showing;
}

/**
 * Where the person rests, as the persona is told it while a pull request is open: a file of the change (a row's
 * path or its from, a path outside the project's folder, or any file before the index is read) is a file of the
 * pull request with no name, since its path is the author's text. Anything else goes as it is.
 *
 * @param {object|null} rest the board's (`board.rests()`)
 * @param {object} context
 * @param {boolean} context.open whether a pull request is open
 * @param {{path: string, from?: string}[]} context.rows its index as read so far
 * @returns {object|null} `{kind: "change"}` for a file of the change
 */
export function pullRest(rest, { open, rows }) {
  if (!open || rest?.kind !== "file") return rest;
  const ofChange = rows.length === 0 || rest.path.startsWith("../") || rows.some((row) => row.path === rest.path || row.from === rest.path);
  return ofChange ? { kind: "change" } : rest;
}
