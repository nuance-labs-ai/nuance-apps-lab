/**
 * The two tools a thread of pull requests has beside the code's: `open_pull_request`, which opens one through the
 * same function as the page's Open (`pulls.js`'s `open`) and answers its brief, and `read_change`, which reads the
 * open one's change: its index a page at a time, or one file's hunks.
 *
 * Every path of the change is the author's text, so each stands inside a fence and nowhere else; a refusal names a
 * file by its row of the index, or not at all. What the model was given of the change is kept on the thread, by row,
 * for the walk's read before tell.
 */
import { NOTE_WORDS, rowAt } from "./change.js";
import { fenced } from "./brief.js";
import { FENCE, SAID, count } from "./words.js";

/** The most lines of hunks one `read_change` call returns. */
export const HUNK_LINES_MAX = 400;


/** What a refusal says when no pull request is open. */
export const NONE_OPEN = "No pull request is open. Open one with open_pull_request first.";

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isNumber = (value) => Number.isInteger(value) && value >= 1 && value <= 9_999_999;
const files = (n) => count(n, "file");

/**
 * @typedef {import("../threads.js").Pulls} Pull the thread's pull requests: the open one, and what was read of it
 * @typedef {{error: boolean, content: string}} Ran a tool's answer, before it is made a result
 */

/**
 * The row of a path of the open pull request's change at a side, with its number in the index, from 1.
 *
 * @param {import("./pulls.js").Opened} open
 * @param {string} path
 * @param {"before"|"now"} side
 * @returns {{row: import("./change.js").Row, number: number}|null}
 */
export function rowOf(open, path, side) {
  const row = rowAt(open.change, path, side);
  return row ? { row, number: open.change.files.indexOf(row) + 1 } : null;
}

/** A row of the index, one line: its kind, path, lines, group and hunks, or why it can't be read. */
function rowLine(row, groups) {
  const moved = row.from === undefined ? "" : ` (from ${row.from})`;
  const tail = row.note ? `can't be read: ${NOTE_WORDS[row.note]}` : count(row.hunks, "hunk");
  return `${row.kind} | ${row.path}${moved} | +${row.in} -${row.out} | ${groups.get(row.group) ?? row.group} | ${tail}`;
}

/** A page of the change's index: its counts, and, inside one fence, its groups on the first page and its rows. */
function indexOf(open, pulls, page) {
  const at = pulls.page(open, page);
  const { totals } = open.change;
  const outside = totals.outside > 0 ? `; ${totals.outside} of them outside this project's folder` : "";
  const head = `Pull request ${open.number}: ${files(totals.files)}, ${count(totals.in, "line")} in and ${totals.out} out${outside}. Page ${at.page} of ${at.pages}.`;
  const names = new Map(at.groups.map((group) => [group.id, group.name]));
  const rows = at.rows.map((row) => rowLine(row, names));
  // A folder group's id and name are the author's, so the groups stand inside the fence too.
  const listed = at.page === 1 ? [...at.groups.map((group) => `${group.id === "" ? '""' : group.id}: ${group.name}, ${files(group.files)}`), "", ...rows] : rows;
  const more = at.page < at.pages ? `\nMore follows: call read_change with page ${at.page + 1}.` : "";
  return `${head}\n${fenced(listed.join("\n"), FENCE.names(open.author.first))}${more}`;
}

/**
 * @typedef {{hunk: import("./change.js").Hunk, part: number, parts: number, from: number, to: number}} Piece a hunk, or
 *   part `part` of `parts` of one longer than a call: its lines `from` to `to` (end not included), counting its
 *   taken-out lines first, then its put-in lines
 */

/** A hunk in pieces of at most 400 lines: one piece when it fits. */
function piecesOf(hunk) {
  const size = hunk.out.length + hunk.in.length;
  const parts = Math.max(1, Math.ceil(size / HUNK_LINES_MAX));
  return Array.from({ length: parts }, (_, at) => ({ hunk, part: at + 1, parts, from: at * HUNK_LINES_MAX, to: Math.min(size, (at + 1) * HUNK_LINES_MAX) }));
}

/** The pieces of the `page`th call: as many as 400 lines take, at least one. */
function hunksOn(hunks, page) {
  const pages = [];
  let current = [];
  let lines = 0;
  for (const piece of hunks.flatMap(piecesOf)) {
    const size = piece.to - piece.from;
    if (current.length > 0 && lines + size > HUNK_LINES_MAX) {
      pages.push(current);
      current = [];
      lines = 0;
    }
    current.push(piece);
    lines += size;
  }
  if (current.length > 0) pages.push(current);
  const at = Math.min(pages.length, Math.max(1, Number.isInteger(page) ? page : 1));
  return { pieces: pages[at - 1] ?? [], page: at, pages: pages.length };
}

/** Where a hunk lies on one side: "Before lines 12 to 14", or "Now: none, after line 40". */
const sideOf = (word, { start, count }) => (count === 0 ? `${word}: none, after line ${start}` : `${word} lines ${start} to ${start + count - 1}`);

/** A hunk's name, and which part of it a piece is when it has more than one. */
const nameOf = ({ hunk, part, parts }) => (parts > 1 ? `hunk ${hunk.n}, part ${part} of ${parts}` : `hunk ${hunk.n}`);

/** A piece as the model reads it: where its hunk lies, then each of its lines taken out and put in, with its number. */
function hunkText(piece) {
  const { hunk } = piece;
  const last = Math.max(hunk.old.start + hunk.out.length, hunk.now.start + hunk.in.length);
  const width = String(last).length;
  const lines = [
    ...hunk.out.map((line, at) => `- ${String(hunk.old.start + at).padStart(width)}| ${line}`),
    ...hunk.in.map((line, at) => `+ ${String(hunk.now.start + at).padStart(width)}| ${line}`),
  ].slice(piece.from, piece.to);
  const name = nameOf(piece);
  return [`${name[0].toUpperCase()}${name.slice(1)}: ${sideOf("Before", hunk.old)}, ${sideOf("Now", hunk.now)}`, ...lines].join("\n");
}

/** One file of the change: its hunks, a page at a time, each marked read once all its parts were given; or why it can't be read. */
function fileOf(open, pull, path, page) {
  const row = open.change.byPath.get(path);
  if (!row && rowAt(open.change, path, "before")) return { error: true, content: "That is where a moved file came from: read it by its new path, as the index names it." };
  if (!row) return { error: true, content: "That file is not in the change. Call read_change with no path for the index." };
  const number = open.change.files.indexOf(row) + 1;
  const moved = row.from === undefined ? "" : ` (from ${row.from})`;
  const first = open.author.first;
  if (row.note) {
    return { error: false, content: `Row ${number} of the change: ${row.kind}; it can't be read here (${NOTE_WORDS[row.note]}).\n${fenced(row.path, FENCE.names(first))}` };
  }
  const all = open.change.hunks(row.path) ?? [];
  if (all.length === 0) {
    pull.wholeRead(row.path);
    return { error: false, content: `Row ${number} of the change: ${row.kind}, no lines changed.\n${fenced(`${row.path}${moved}`, FENCE.names(first))}` };
  }
  const on = hunksOn(all, page);
  for (const piece of on.pieces) pull.hunkRead(row.path, piece.hunk.n, piece.part, piece.parts);
  if (all.every((hunk) => pull.read.has(`${row.path}#${hunk.n}`))) pull.wholeRead(row.path);
  const a = on.pieces[0];
  const b = on.pieces[on.pieces.length - 1];
  const partOf = (piece) => (piece.parts > 1 ? ` (part ${piece.part} of ${piece.parts})` : "");
  const which =
    a === b
      ? `hunk ${a.hunk.n} of ${all.length}${a.parts > 1 ? `, part ${a.part} of ${a.parts}` : ""}`
      : `hunks ${a.hunk.n}${partOf(a)} to ${b.hunk.n}${partOf(b)} of ${all.length}`;
  const head = `Row ${number} of the change: ${row.kind}, ${count(all.length, "hunk")}; this call has ${which}.`;
  const body = [`${row.path}${moved}`, ...on.pieces.map(hunkText)].join("\n");
  const more = on.page < on.pages ? `\nMore follows: call read_change with this path and page ${on.page + 1}.` : "";
  return { error: false, content: `${head}\n${fenced(body, FENCE.hunks(first))}${more}` };
}

/**
 * Runs `open_pull_request` and `read_change`.
 *
 * @param {{id: string, name: string, input: unknown}} call
 * @param {object} options
 * @param {object|null} options.pulls the service (`pulls.js`'s `createPulls`), `null` where none was given
 * @param {{id: string, name: string, path: string}} options.project the thread's project
 * @param {Pull} options.pull the thread's pull requests, whose open one an open replaces
 * @param {(event: object) => void} options.emit the turn's events: `pr done` and `pr failed`
 * @returns {Promise<Ran>}
 */
export async function runPr(call, { pulls, project, pull, emit }) {
  const input = isObject(call.input) ? call.input : {};
  if (call.name === "open_pull_request") {
    if (!isNumber(input.number)) return { error: true, content: "number must be a pull request's number, like 645" };
    const said = pulls ? await pulls.open(project, input.number) : { ok: false, why: SAID.off };
    if (!said.ok) {
      emit({ type: "pr", op: "failed", call: call.id, number: input.number, why: said.why });
      return { error: true, content: said.why };
    }
    pull.opened(said.opened);
    emit({ type: "pr", op: "done", call: call.id, number: said.opened.number, card: said.opened.card });
    return { error: false, content: pulls.brief(said.opened) };
  }
  const open = pull.open;
  if (!open) return { error: true, content: NONE_OPEN };
  if (input.path === undefined) return { error: false, content: indexOf(open, pulls, input.page) };
  if (typeof input.path !== "string") return { error: true, content: "path must be a file of the change, as the index names it" };
  return fileOf(open, pull, input.path, input.page);
}
