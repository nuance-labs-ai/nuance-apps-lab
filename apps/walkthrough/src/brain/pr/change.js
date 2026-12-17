/**
 * A pull request's change, read from the store between its merge base and its head: every file of it, inside the
 * project's folder or outside it, as one row, with its kind, its lines in and out, its place on the map, its hunks,
 * and why it cannot be read when it cannot. Two passes over the whole repository (`--numstat -z` and one `-U0`), in
 * git's order and paired file by file; paths in the project's form (`paths.js`).
 *
 * The rows are the server's facts about the change; the paths and the lines in them are the author's text.
 */
import { partOf } from "../map.js";
import { FILE_MAX, unlistedWhy } from "../workspace.js";
import { StoreError } from "./git.js";
import { fromRepo } from "./paths.js";
import { NOTE_WORDS } from "./words.js";

/** Past this many files the change is grouped by top folder. */
const FOLDERS_PAST = 2_000;
/** Rows a page of the index. */
export const PAGE_ROWS = 200;

/**
 * @typedef {"lock"|"binary"|"large"|"secret"|"generated"} Note why a file of the change cannot be read here
 * @typedef {{n: number, old: {start: number, count: number}, now: {start: number, count: number}, out: string[], in: string[]}} Hunk
 * @typedef {object} Row one file of the change
 * @property {string} path in the project's form: a gone file's Before path, any other's Now path
 * @property {string} [from] a moved file's Before path, in the project's form
 * @property {"new"|"changed"|"moved"|"gone"} kind
 * @property {number} in
 * @property {number} out
 * @property {string} group its group's id
 * @property {string|null} part its part of the map; `null` outside the folder, or in none
 * @property {Note} [note]
 * @property {number} hunks
 * @property {true} [outside] it lies outside the project's folder
 * @property {string} [shown] an outside row's path from the repository's top, for the board alone
 * @property {string} [fromShown] a climbing `from`'s path from the repository's top, for the board alone
 * @typedef {{id: string, name: string, files: number, in: number, out: number, unread: number, outside?: true}} Group
 * @typedef {object} Change
 * @property {Row[]} files in git's order
 * @property {Map<string, Row>} byPath
 * @property {Map<string, Row>} byFrom
 * @property {(path: string) => Hunk[]|null} hunks a row's hunks by its `path`; `null` for no row
 * @property {"part"|"folder"} grouping
 * @property {Group[]} groups the inside groups by size, then the outside group
 * @property {{files: number, in: number, out: number, outside: number, kinds: {new: number, changed: number, moved: number, gone: number}}} totals
 */

const GENERATED = [/(^|\/)(dist|build)\//, /\.pb\.[^/]+$/, /_pb2\.py$/, /(^|\/)__snapshots__\//, /\.snap$/];
const TESTS = [/(^|\/)(test|tests|__tests__|spec)\//, /\.(test|spec)\.[a-z]+$/, /(^|\/)test_[^/]+\.py$/, /_test\.(py|go)$/];
/** The order Not walked lists the notes in. */
const NOTES = ["lock", "binary", "large", "secret", "generated"];
/** How Not walked names each note. */
/** Why a file can't be read here, by its note: the change's words for it, which every reader of the server takes from here. */
export { NOTE_WORDS };

/** Whether a row is a test file: asked of an inside row's path, of an outside row's path from the top. */
export const isTest = (row) => TESTS.some((pattern) => pattern.test(row.shown ?? row.path));

/** `numstat -z`'s entries: each file's lines in and out (`null` for not text), its path, and a move's Before path. */
function numstatOf(text) {
  const tokens = text.split("\0");
  const entries = [];
  for (let at = 0; at < tokens.length; at += 1) {
    const found = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(tokens[at]);
    if (!found) continue;
    const count = (value) => (value === "-" ? null : Number(value));
    if (found[3] !== "") entries.push({ in: count(found[1]), out: count(found[2]), path: found[3] });
    else {
      entries.push({ in: count(found[1]), out: count(found[2]), from: tokens[at + 1], path: tokens[at + 2] });
      at += 2;
    }
  }
  return entries;
}

const HUNK_HEAD = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/** One file's part of a `-U0` patch: its kind, and its hunks with the lines of both sides. */
function chunkOf(lines) {
  let kind = "changed";
  const hunks = [];
  let hunk = null;
  for (const line of lines) {
    if (hunk === null && line.startsWith("new file mode")) kind = "new";
    else if (hunk === null && line.startsWith("deleted file mode")) kind = "gone";
    else if (hunk === null && line.startsWith("rename from ")) kind = "moved";
    const head = HUNK_HEAD.exec(line);
    if (head) {
      const count = (value) => (value === undefined ? 1 : Number(value));
      hunk = { n: hunks.length + 1, old: { start: Number(head[1]), count: count(head[2]) }, now: { start: Number(head[3]), count: count(head[4]) }, out: [], in: [] };
      hunks.push(hunk);
    } else if (hunk && line.startsWith("-")) hunk.out.push(line.slice(1));
    else if (hunk && line.startsWith("+")) hunk.in.push(line.slice(1));
  }
  return { kind, hunks };
}

/**
 * A `-U0` patch, file by file, in git's order. A file whose type changed (to a link or a submodule, or back) is
 * written by git as its deletion and then its addition under one header: one file, as `--numstat` counts it.
 */
function chunksOf(text) {
  const chunks = [];
  for (const line of text.split("\n")) {
    if (line.startsWith("diff --git ")) chunks.push({ header: line, lines: [] });
    else if (chunks.length > 0) chunks[chunks.length - 1].lines.push(line);
  }
  const files = [];
  for (const chunk of chunks.map((one) => ({ header: one.header, ...chunkOf(one.lines) }))) {
    const last = files[files.length - 1];
    if (last?.kind === "gone" && chunk.kind === "new" && last.header === chunk.header) {
      last.kind = "changed";
      for (const hunk of chunk.hunks) last.hunks.push({ ...hunk, n: last.hunks.length + 1 });
    } else files.push(chunk);
  }
  return files;
}

/**
 * The change of `base..head`.
 *
 * @param {object} options
 * @param {import("./git.js").Store} options.store
 * @param {string} options.base the merge base
 * @param {string} options.head
 * @param {{parts: object[]}|null} options.map the project's map in force, in the project's form; `null` for none
 * @param {string} options.prefix the project's folder in its repository
 * @param {string} options.name the project's name
 * @returns {Promise<Change>}
 */
export async function changeOf({ store, base, head, map, prefix, name }) {
  const [numbers, patch] = await Promise.all([store.numstat(base, head), store.patch(base, head)]);
  const entries = numstatOf(numbers);
  const chunks = chunksOf(patch);
  if (entries.length !== chunks.length) throw new StoreError(`the two passes disagree: ${entries.length} and ${chunks.length}`);
  const reader = store.reader();
  const [now, before] = await Promise.all([reader.tree(head), reader.tree(base)]);
  const sizes = { now: new Map(now.map((file) => [file.path, file.size])), before: new Map(before.map((file) => [file.path, file.size])) };
  const grouping = entries.length > FOLDERS_PAST || !map ? "folder" : "part";
  const partIds = new Set((map?.parts ?? []).map((part) => part.id));

  const rows = [];
  const hunksBy = new Map();
  entries.forEach((entry, at) => {
    const { kind, hunks } = chunks[at];
    const place = fromRepo(prefix, entry.path);
    const row = { path: place.path, kind: entry.from && kind === "changed" ? "moved" : kind, in: entry.in ?? 0, out: entry.out ?? 0, group: "", part: null, hunks: 0 };
    if (entry.from) {
      const from = fromRepo(prefix, entry.from);
      row.from = from.path;
      if (from.outside) row.fromShown = entry.from;
    }
    if (place.outside) Object.assign(row, { outside: true, shown: entry.path });
    else if (map) row.part = partOf(map, row.path);
    const asked = row.shown ?? row.path;
    const size = (row.kind === "gone" ? sizes.before : sizes.now).get(entry.path) ?? 0;
    // A moved file is read at both its names: a secret's file moved to a name that is not one keeps its Before lines out.
    const why = unlistedWhy(asked) ?? (row.from !== undefined ? unlistedWhy(row.fromShown ?? row.from) : null);
    // Size comes before text: git's patch carries no lines of a file past FILE_MAX, and counts it as not text.
    const note = why ?? (size > FILE_MAX ? "large" : entry.in === null ? "binary" : GENERATED.some((pattern) => pattern.test(asked)) ? "generated" : null);
    if (note) row.note = note;
    else row.hunks = hunks.length;
    hunksBy.set(row.path, note ? [] : hunks);
    rows.push(row);
  });

  // Groups: by part, or by top folder; every outside row in one group of its own, last.
  const folders = new Set(rows.filter((row) => !row.outside && row.path.includes("/")).map((row) => row.path.split("/")[0]));
  const outsideId = partIds.has("outside") || folders.has("outside") ? "../" : "outside";
  const names = new Map((map?.parts ?? []).map((part) => [part.id, part.name]));
  const inside = new Map();
  for (const row of rows) {
    if (row.outside) row.group = outsideId;
    else if (grouping === "part") row.group = row.part ?? "";
    else row.group = row.path.includes("/") ? row.path.split("/")[0] : "";
  }
  const grouped = (id, nameOf, extra = {}) => ({ id, name: nameOf, files: 0, in: 0, out: 0, unread: 0, ...extra });
  for (const row of rows) {
    if (row.outside) continue;
    if (!inside.has(row.group)) {
      const said = grouping === "part" ? (row.group === "" ? "In no part" : (names.get(row.group) ?? row.group)) : row.group === "" ? "The top folder" : row.group;
      inside.set(row.group, grouped(row.group, said));
    }
  }
  const outside = rows.some((row) => row.outside) ? grouped(outsideId, `Outside ${name}`, { outside: true }) : null;
  for (const row of rows) {
    const group = row.outside ? outside : inside.get(row.group);
    group.files += 1;
    group.in += row.in;
    group.out += row.out;
    if (row.note) group.unread += 1;
  }
  const bySize = [...inside.values()].sort((a, b) => b.files - a.files || (a.id === "" ? 1 : b.id === "" ? -1 : a.name.localeCompare(b.name)));
  const groups = outside ? [...bySize, outside] : bySize;

  const kinds = { new: 0, changed: 0, moved: 0, gone: 0 };
  for (const row of rows) kinds[row.kind] += 1;
  const sum = (key) => rows.reduce((total, row) => total + row[key], 0);
  return {
    files: rows,
    byPath: new Map(rows.map((row) => [row.path, row])),
    byFrom: new Map(rows.filter((row) => row.from !== undefined).map((row) => [row.from, row])),
    hunks: (path) => hunksBy.get(path) ?? null,
    grouping,
    groups,
    totals: { files: rows.length, in: sum("in"), out: sum("out"), outside: rows.filter((row) => row.outside).length, kinds },
  };
}

/**
 * The row a path names at a side: on Now its `path`; on Before a moved file's `from`, or else the `path` of a row
 * that was not moved.
 *
 * @param {Change} change
 * @param {string} path
 * @param {"before"|"now"} side
 * @returns {Row|null}
 */
export function rowAt(change, path, side) {
  if (side === "now") return change.byPath.get(path) ?? null;
  const moved = change.byFrom.get(path);
  if (moved) return moved;
  const row = change.byPath.get(path);
  return row && row.kind !== "moved" ? row : null;
}

/**
 * @typedef {{number: number, head: string, files: number, outside: number, page: number, pages: number, grouping: string, groups: Group[], rows: Row[]}} IndexPage
 */

/**
 * One page of the change's index: 200 rows, in git's order.
 *
 * @param {Change} change
 * @param {{number: number, head: string}} pin the pull request's number and its pinned head
 * @param {number} page from 1; past the last, the last
 * @returns {IndexPage}
 */
export function pageOf(change, { number, head }, page) {
  const pages = Math.max(1, Math.ceil(change.files.length / PAGE_ROWS));
  const at = Math.min(pages, Math.max(1, Number.isInteger(page) ? page : 1));
  return {
    number,
    head: head.slice(0, 7),
    files: change.totals.files,
    outside: change.totals.outside,
    page: at,
    pages,
    grouping: change.grouping,
    groups: change.groups,
    rows: change.files.slice((at - 1) * PAGE_ROWS, at * PAGE_ROWS),
  };
}

/**
 * One file's hunks, by its row's `path`.
 *
 * @param {Change} change
 * @param {string} path
 * @returns {{path: string, kind: string, from?: string, note?: Note, outside?: true, shown?: string, fromShown?: string, hunks: Hunk[]}|null}
 */
export function fileOf(change, path) {
  const row = change.byPath.get(path);
  if (!row) return null;
  const { group, part, in: _in, out, hunks, ...file } = row;
  return { ...file, hunks: change.hunks(path) };
}

/**
 * @typedef {{kind: "read"|"note"|"group"|"outside", note?: Note, group?: string, name: string, count: number, paths: string[], shown?: string[]}} Left
 * @typedef {{total: number, lit: number, left: number, groups: Left[]}} NotWalked
 */

/**
 * What the walks left out: every file of the change that no stop lit, once each. Inside rows read whole come
 * first, then the noted ones by their note, then the rest by group; every outside row is last, under its own
 * heading.
 *
 * @param {Change} change
 * @param {{lit: Set<string>, whole: Set<string>}} walked rows by `path`: lit by a stop, and read whole
 * @returns {NotWalked}
 */
export function notWalkedOf(change, { lit, whole }) {
  const left = change.files.filter((row) => !lit.has(row.path));
  const entries = [];
  const add = (entry, rows) => rows.length > 0 && entries.push({ ...entry, count: rows.length, paths: rows.map((row) => row.path) });
  const inside = left.filter((row) => !row.outside);
  const read = inside.filter((row) => whole.has(row.path));
  add({ kind: "read", name: "read whole but not walked" }, read);
  const rest = inside.filter((row) => !whole.has(row.path));
  for (const note of NOTES) add({ kind: "note", note, name: NOTE_WORDS[note] }, rest.filter((row) => row.note === note));
  for (const group of change.groups) {
    if (group.outside) continue;
    add({ kind: "group", group: group.id, name: group.name }, rest.filter((row) => !row.note && row.group === group.id));
  }
  const outside = left.filter((row) => row.outside);
  if (outside.length > 0) entries.push({ kind: "outside", name: "outside this project's folder", count: outside.length, paths: outside.map((row) => row.path), shown: outside.map((row) => row.shown) });
  const lighted = change.files.length - left.length;
  return { total: change.files.length, lit: lighted, left: left.length, groups: entries };
}

/**
 * The groups whose code changed with no test file changed beside it.
 *
 * @param {Change} change
 * @returns {{group: string, name: string, files: number}[]}
 */
export function untestedOf(change) {
  const untested = [];
  for (const group of change.groups) {
    const rows = change.files.filter((row) => row.group === group.id);
    const code = rows.filter((row) => !row.note && !isTest(row));
    if (code.length > 0 && !rows.some(isTest)) untested.push({ group: group.id, name: group.name, files: code.length });
  }
  return untested;
}
