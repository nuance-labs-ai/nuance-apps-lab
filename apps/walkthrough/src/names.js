/**
 * How the page names one thing on the board: a part or a link of the map, a
 * stop of a walkthrough, a file, or lines of one. The board and the server
 * know these by ids, and the person reads names, as the persona hears them.
 * Whatever says such a thing in words (the chip of what goes with the next
 * question, the notebook's line for what went, what the persona is told and
 * what she offers) is given it as a `Named`. How many of a thing there are
 * is said here too, the same way wherever the page counts.
 */

/**
 * @typedef {{kind: "part", name: string}
 *   | {kind: "link", from: string, to: string}
 *   | {kind: "stop", stop: number, label: string, title: string}
 *   | {kind: "file", path: string}
 *   | {kind: "lines", path: string, start: number, end: number}} Named one thing on the board as the page
 *   names it: a part, by its name; a link, by the names of the part it leaves and the part it reaches; a stop,
 *   by its number from 1, its own label and its walkthrough's title; a file; or lines of a file. A name the
 *   page does not have is `""`, and the thing is then said by its kind ("this part")
 */

/** A path's last part: the file's own name. A dropped file is read from a folder of its own, so its name is that too. */
export const fileName = (path) => String(path).split("/").pop();

/**
 * A count with its noun: "3 files", "1 file", "3,912 files".
 *
 * @param {number} n
 * @param {string} one
 * @param {string} [many]
 * @returns {string}
 */
export const count = (n, one, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/**
 * How many files a project has, as the page says it: "81 files". A project of more files than the server
 * lists says how many of them are on the page: "6,000 of 6,500 files", or "6,000 of more than 12,000 files"
 * where the server stopped counting.
 *
 * @param {object} project
 * @param {number} project.files how many files are listed
 * @param {number} [project.more] how many more the project has
 * @param {boolean} [project.atLeast] whether it has more than those, too
 * @returns {string}
 */
export function fileCount({ files, more = 0, atLeast = false }) {
  if (!(more > 0)) return count(files, "file");
  return `${files.toLocaleString("en-US")} of ${atLeast ? "more than " : ""}${(files + more).toLocaleString("en-US")} files`;
}

/**
 * A name as it stands inside a sentence: "The desk" is "the desk", "A request" is "a request". Any other
 * first word is a name's own, and keeps its capital.
 *
 * @param {string} name
 * @returns {string}
 */
export const lower = (name) => String(name).replace(/^(The|A|An) /, (article) => article.toLowerCase());

/**
 * What the board shows, or what the person pointed at there, as the page names it.
 *
 * @param {object|null|undefined} shown a pick of the place (`{kind: "part", id}`, `{kind: "link", from, to}`,
 *   `{kind: "stop", walk, stop}`, `{kind: "lines", path, start, end}`), or what the board shows as a request
 *   carries it (`{kind: "part", id}`, `{kind: "link", from, to}`, `{kind: "walk", id, stop}`,
 *   `{kind: "file", path, start?, end?}`)
 * @param {object} [known] where the names are kept
 * @param {{parts: {id: string, name: string}[]}|null} [known.map] the map in force
 * @param {(id: string) => {title: string, stops: {label: string}[]}|null|undefined} [known.walk] a walkthrough
 *   on the board, by its id
 * @returns {Named|null} `null` for what has no name of this kind: the whole map, a piece, nothing
 */
export function nameOf(shown, { map = null, walk = () => null } = {}) {
  const part = (id) => map?.parts?.find((one) => one.id === id)?.name ?? "";
  switch (shown?.kind) {
    case "part":
      return { kind: "part", name: part(shown.id) };
    case "link":
      return { kind: "link", from: part(shown.from), to: part(shown.to) };
    case "stop":
    case "walk": {
      const held = walk(shown.kind === "stop" ? shown.walk : shown.id);
      return { kind: "stop", stop: shown.stop, label: held?.stops?.[shown.stop - 1]?.label ?? "", title: held?.title ?? "" };
    }
    case "lines":
      return { kind: "lines", path: shown.path, start: shown.start, end: shown.end };
    case "file":
      return shown.start ? { kind: "lines", path: shown.path, start: shown.start, end: shown.end ?? shown.start } : { kind: "file", path: shown.path };
    default:
      return null;
  }
}

/**
 * The lines of a pick as they are said: "lines 175–189", or "line 177".
 *
 * @param {{start: number, end: number}} pick
 * @returns {string}
 */
export const pickedLines = ({ start, end }) => (end > start ? `lines ${start}–${end}` : `line ${start}`);

/**
 * A thing as the object of a sentence about it: "Ask Sam about the desk…", "Sam can walk you through this
 * link.", "Walk me through stop 4."
 *
 * @param {Named} named the thing as the page names it. What the board shows by ids alone is said by its kind
 * @returns {string} "the desk", "this link", "stop 4", "desk.js", "lines 175–189"
 */
export function about(named) {
  switch (named?.kind) {
    case "part":
      return named.name ? lower(named.name) : "this part";
    case "thing":
      return named.name ? lower(named.name) : "this spot";
    case "link":
      return "this link";
    case "stop":
    case "walk":
      return `stop ${named.stop}`;
    case "file":
      return fileName(named.path);
    case "lines":
      return pickedLines(named);
    default:
      return "this";
  }
}

/**
 * What a pick is called on its chip: beside the typed box on the call's page, and under the board on a phone.
 *
 * @param {Named} pick
 * @returns {string} "The server", "The desk → The server", "Stop 4 · A waiting one leaves the queue",
 *   "app.js · lines 175–189"
 */
export function pickName(pick) {
  switch (pick.kind) {
    case "part":
      return pick.name || "A part";
    case "thing":
      return pick.name || "A spot on the page";
    case "link":
      return pick.from && pick.to ? `${pick.from} → ${pick.to}` : "A link";
    case "stop":
      return pick.label ? `Stop ${pick.stop} · ${pick.label}` : `Stop ${pick.stop}`;
    case "file":
      return fileName(pick.path);
    default:
      return `${fileName(pick.path)} · ${pickedLines(pick)}`;
  }
}

/** What the button that lets a pick go is called, by the pick's kind. */
const FORGET = Object.freeze({ part: "Forget this part", link: "Forget this link", stop: "Forget this stop", file: "Forget this file", thing: "Let go of this" });

/**
 * What the button that lets a pick go is called.
 *
 * @param {Named} pick
 * @returns {string} "Forget this part", "Forget these lines"
 */
export const forgetName = (pick) => FORGET[pick.kind] ?? (pick.end > pick.start ? "Forget these lines" : "Forget this line");
