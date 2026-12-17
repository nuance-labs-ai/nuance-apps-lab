/**
 * A pull request's change on the board: the list of its files, grouped as
 * the card groups them, and one file's change view in the Code pane.
 *
 * The list stands at the head of the Code altitude's files: each group under
 * its name (a part of the map, a top folder, and last the files outside the
 * project's folder), each file with its kind, and a file that was not read
 * with why. A file inside the project's folder is written by its path from
 * that folder; one outside it by its path from the repository's top, as the
 * person's own repository names it.
 *
 * The change view shows a file's hunks: on a narrow pane the lines taken out
 * struck above the lines put in their place, on a wide one the two sides
 * beside each other. Its switch, Before · Now, reads either side whole at the
 * pinned commit; pressed again, the change is back. A gone file has only
 * Before.
 *
 * Everything it shows is other people's text, drawn as text.
 */
import { KINDS, PR } from "./words.js";

/** Past this many files a pull request is large: its list stands folded to its groups, each a press away. */
export const LARGE = 40;

/**
 * Whether the list of a pull request's files stands folded to its groups: a large one is read a part at a time.
 *
 * @param {{files: number}} card
 * @returns {boolean}
 */
export const foldsOf = (card) => card.files > LARGE;

/** A pane at least this wide sets Before and Now side by side. */
export const SIDE_BY_SIDE = 720;

const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/**
 * How a pane of this width lays out a change: Before struck above Now, or the two side by side.
 *
 * @param {number} width the pane's width in pixels
 * @returns {"stacked"|"side"}
 */
export const layoutOf = (width) => (width >= SIDE_BY_SIDE ? "side" : "stacked");

/**
 * How a row of the change's index is written on the board: by its path from the project's folder, or, for one
 * outside it, from the repository's top. A move says where it came from, written the same way.
 *
 * @param {{path: string, outside?: true, shown?: string, from?: string, fromShown?: string}} row
 * @returns {{name: string, from: string}}
 */
export const nameOf = (row) => ({ name: row.outside ? row.shown : row.path, from: row.from === undefined ? "" : (row.fromShown ?? row.from) });

/**
 * The change's files as the list shows them: in the card's groups, in their order (the outside group last), each
 * with its rows in git's order.
 *
 * @param {{id: string, name: string, outside?: true}[]} groups
 * @param {object[]} rows every row of the index read so far
 * @returns {{id: string, name: string, outside: boolean, rows: object[]}[]} groups with no row are left out
 */
export function listOf(groups, rows) {
  const outside = groups.filter((group) => group.outside === true);
  const ordered = [...groups.filter((group) => group.outside !== true), ...outside];
  return ordered
    .map((group) => ({ id: group.id, name: group.name, outside: group.outside === true, rows: rows.filter((row) => (group.outside === true ? row.outside === true : row.outside !== true && row.group === group.id)) }))
    .filter((group) => group.rows.length > 0);
}

/**
 * A hunk's two sides as lines with their numbers.
 *
 * @param {{old: {start: number}, now: {start: number}, out: string[], in: string[]}} hunk
 * @returns {{before: {no: number, text: string}[], now: {no: number, text: string}[]}}
 */
export function sidesOf(hunk) {
  return {
    before: hunk.out.map((text, at) => ({ no: hunk.old.start + at, text })),
    now: hunk.in.map((text, at) => ({ no: hunk.now.start + at, text })),
  };
}

/** Numbered lines of one side, each in the class that says which side it is. */
function linesFor(lines, className) {
  const block = make("div", `pr-lines ${className}`);
  for (const { no, text } of lines) {
    const line = make("div", "pr-line");
    line.append(make("span", "pr-no", String(no)), make("span", "pr-text", text));
    block.append(line);
  }
  return block;
}

/**
 * @param {object} options
 * @param {(side: "before"|"now", path: string) => Promise<string|null>} options.read a side of the open pull
 *   request's file whole, at its pinned commit: by the row's `path` on Now, by its `from` on Before for a move
 * @returns {{node: HTMLElement, show: (shown: {file: object|null, row: object, width: number}) => void,
 *   layout: () => string, side: () => string}}
 */
export function createChangeView({ read }) {
  const node = make("div", "pr-change");
  const title = make("p", "pr-change-title");
  const name = make("bdi", "mono pr-change-name");
  const kind = make("span", "pr-change-kind");
  title.append(name, kind);
  const sides = make("div", "segmented small pr-sides");
  sides.setAttribute("role", "group");
  sides.setAttribute("aria-label", PR.sides);
  const sideButton = (side, words) => {
    const one = make("button", "pr-side", words);
    one.type = "button";
    one.setAttribute("aria-pressed", "false");
    one.addEventListener("click", () => void whole(chosen === side ? "" : side));
    return one;
  };
  const before = sideButton("before", PR.before);
  const now = sideButton("now", PR.now);
  sides.append(before, now);
  const head = make("div", "pr-change-head");
  head.append(title, sides);
  const body = make("div", "pr-change-body");
  node.append(head, body);

  /** What is shown: the file's hunks and its row, and which side is read whole (`""` for the change). */
  let shown = null;
  let chosen = "";

  function draw() {
    const { file, row, width } = shown;
    const words = nameOf(row);
    name.textContent = words.from && words.from !== words.name ? `${words.name} (from ${words.from})` : words.name;
    kind.textContent = row.note ? PR.notRead(row.note) : KINDS[row.kind];
    node.dataset.layout = layoutOf(width);
    node.dataset.kind = row.kind;
    before.hidden = row.kind === "new";
    now.hidden = row.kind === "gone";
    sides.hidden = Boolean(row.note);
    for (const [one, side] of [[before, "before"], [now, "now"]]) {
      one.setAttribute("aria-pressed", String(chosen === side));
      // Before and Now are read once the file's hunks are in.
      one.disabled = file === null;
    }
    if (file === null) return body.replaceChildren(make("p", "pr-only", PR.readingFile));
    if (file.failed) return body.replaceChildren(make("p", "pr-only", PR.fileUnread));
    if (chosen) return;
    const hunks = make("div", "pr-hunks");
    if (row.kind === "gone") hunks.append(make("p", "pr-only", PR.onlyBefore));
    if (row.kind === "moved" && file.hunks.length === 0) hunks.append(make("p", "pr-only", PR.movedOnly));
    for (const hunk of file.hunks) {
      const { before: out, now: put } = sidesOf(hunk);
      const one = make("div", "pr-hunk");
      // A gone file has only Before; a new one only Now. Otherwise both, Before first.
      if (row.kind !== "new") one.append(linesFor(out, "pr-out"));
      if (row.kind !== "gone") one.append(linesFor(put, "pr-in"));
      hunks.append(one);
    }
    body.replaceChildren(hunks);
  }

  /** Reads a side whole and shows it, or with `""` shows the change again. */
  async function whole(side) {
    if (shown?.file == null) return;
    chosen = side;
    if (!side) return draw();
    draw();
    const at = shown;
    const path = side === "before" && at.row.from !== undefined ? at.row.from : at.row.path;
    const text = await read(side, path);
    if (shown !== at || chosen !== side) return;
    const lines = (text ?? "").split("\n");
    if (lines.at(-1) === "") lines.pop();
    body.replaceChildren(linesFor(lines.map((one, index) => ({ no: index + 1, text: one })), side === "before" ? "pr-whole pr-out" : "pr-whole pr-in"));
  }

  return {
    node,
    show(next) {
      if (shown?.row.path !== next.row.path) chosen = "";
      shown = next;
      draw();
    },
    layout: () => node.dataset.layout,
    side: () => chosen,
  };
}
