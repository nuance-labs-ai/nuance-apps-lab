/**
 * The code instrument's model: a small project of text files, which file is
 * in front, which page the preview shows, and what the preview last reported.
 * Plain data and pure changes: no DOM, no network.
 *
 * The ops it takes:
 *
 *   {op: "write", path, content, base?}       creates or replaces one whole file, and brings it to the front.
 *                                             `base` is what the file held when its writer began: a person's
 *                                             typing says it, and is made only where the file still holds that
 *   {op: "patch", path, find, replace, all?}  replaces an exact piece of text
 *   {op: "splice", path, at, drop, text}      replaces `drop` characters at offset `at`: one place of a patch
 *   {op: "rename", path, to}
 *   {op: "remove", path}
 *   {op: "set", files, order?, front?, entry?, run?}  the whole project at once: how an undo is performed
 *   {op: "show", path}                        brings a file to the front; not an undo step
 *   {op: "ran", loaded, console, error?, entry?, at?}  what the preview reported; not an undo step
 *   {op: "look"}                              changes nothing: a beat on which she only looks at a place, or the
 *                                             preview reloads
 *
 * A change made aside (`apply(op, {aside: true})`, and `undo` and `redo` likewise) was made away from this
 * screen, on a copy of the canvas: it leaves the file in front where it is for as long as that file is
 * there, and its change event says `aside`, so that a view runs nothing for it. A write made aside to a
 * file that is there says its `base`, as typing does: without one it is refused, since its writer cannot
 * be known to have seen what the file holds here.
 */

import { fitted, own } from "../few.js";

/** @typedef {import("../contract.js").Instrument} Instrument */
/** @typedef {import("../contract.js").Op} Op */
/** @typedef {import("../contract.js").OpResult} OpResult */
/** @typedef {import("../contract.js").Beat} Beat */
/** @typedef {import("../contract.js").Actor} Actor */
/** @typedef {import("../contract.js").Ref} Ref */

/**
 * @typedef {object} ConsoleLine
 * @property {"log" | "info" | "warn" | "error"} level
 * @property {string} text
 *
 * @typedef {object} Run what the preview reported the last time it was run
 * @property {number} at which run this was: 1 for the first
 * @property {string} entry the page that was loaded
 * @property {boolean} loaded
 * @property {ConsoleLine[]} console
 * @property {string} [error] the first error, when there was one
 * @property {boolean} stale a file changed after it
 *
 * @typedef {object} CodeState
 * @property {1} v
 * @property {Record<string, string>} files each file's whole text, by path
 * @property {string[]} order the paths, as the file list shows them
 * @property {string | null} front the file in the editor
 * @property {string} entry the page the preview shows
 * @property {Run | null} run
 */

export const LIMITS = Object.freeze({
  /** Files in a project. */
  files: 12,
  /** Characters in a file. */
  chars: 60_000,
  /** Characters in a path. */
  path: 40,
  /** Undo steps kept. */
  steps: 50,
  /** Console lines kept from a run, and the characters kept of each. */
  console: 40,
  line: 300,
  /** The most typing beats one write is performed in. */
  typed: 30,
  /** Places of one patch that are performed one by one; more are performed together. */
  places: 8,
  /** Lines in one page of a read. */
  page: 600,
});

const PATH = /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)?$/;
const LEVELS = ["log", "info", "warn", "error"];

/** @type {CodeState} */
const EMPTY = freeze({ v: 1, files: {}, order: [], front: null, entry: "index.html", run: null });

/** @template T @param {T} value @returns {T} */
function freeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const inner of Object.values(value)) freeze(inner);
  }
  return value;
}

const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** "4", "4 and 9", "4, 9 and 17", "4, 9, 17 and 2 more". */
function listed(items, most = 6) {
  const shown = items.slice(0, most).map(String);
  if (items.length > most) shown.push(`${items.length - most} more`);
  if (shown.length < 2) return shown.join("");
  return `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}`;
}

/** How many lines a text has; a line break at the very end does not start a new one. */
export function lineCount(text) {
  if (text === "") return 0;
  const breaks = text.split("\n").length;
  return text.endsWith("\n") ? breaks - 1 : breaks;
}

/** The line an offset falls on, counting from 1. */
function lineAt(text, offset) {
  let line = 1;
  for (let at = text.indexOf("\n"); at !== -1 && at < offset; at = text.indexOf("\n", at + 1)) line += 1;
  return line;
}

/** A path short enough to quote in the first line of a refusal: its last `most` characters at the most. */
function short(path, most = 28) {
  const text = String(path).replace(/\s+/g, " ");
  return text.length > most ? `…${text.slice(text.length - most + 1)}` : text;
}

const linesRef = (path, from, to) => (to > from ? `${path}:${from}-${to}` : `${path}:${from}`);

/**
 * Why typing is not written into a file that no longer holds what the typing began from, in one line: the
 * model refuses the write with it, and the view says it when it lets such typing go.
 *
 * @param {string} path the file
 * @param {boolean} gone whether the file is no longer in the project
 * @returns {string}
 */
export function unwritten(path, gone) {
  return gone ? `${short(path, 25)} is no longer there, so what was typed was not written.` : `${short(path, 22)} changed while that was typed, so it was not written over.`;
}

/**
 * Why nothing is written over a file by a write that was meant to make a new one, or that does not say what
 * it began from, in one line: the model refuses such a write made aside with it, and the view says it of a
 * new file named as one that is there.
 *
 * @param {string} path the file
 * @returns {string}
 */
export function already(path) {
  return `${short(path, 30)} is already there, so it was not written over.`;
}

/**
 * A path as the project keeps it, or what is wrong with it.
 *
 * @param {unknown} value
 * @returns {{path: string} | {fault: string}}
 */
export function readPath(value) {
  if (typeof value !== "string" || !value.trim()) return { fault: "A file needs a path, such as app.js." };
  const path = value.trim().replace(/^\.\//, "");
  if (path.length > LIMITS.path) return { fault: `A path is at most ${LIMITS.path} characters.\nShorten it: ${short(path)}` };
  // A part of only dots is no name; the one name that no object can hold as its own is none either.
  if (!PATH.test(path) || path.split("/").some((part) => /^\.+$/.test(part) || part === "__proto__")) {
    return { fault: "A path is letters, digits, dot, dash and underscore, one folder at most.\nSuch as app.js or js/app.js." };
  }
  return { path };
}

/** @returns {OpResult} */
function refusal(why) {
  return { ok: false, said: why.split("\n")[0], warnings: [], changed: [], beats: [], why };
}

function noFile(state, path) {
  const files = state.order.length ? `Files: ${state.order.join(", ")}.` : "The project has no files yet.";
  return refusal(`No file ${short(path)}.\n${files}`);
}

/** The page the preview shows: the one asked for when it is there, else index.html, else the first page. */
export function entryOf(state, asked) {
  for (const path of [asked, state.entry, "index.html"]) {
    if (typeof path === "string" && Object.hasOwn(state.files, path)) return path;
  }
  for (const path of state.order) if (/\.html?$/i.test(path)) return path;
  return null;
}

/** A run's console as the state keeps it: levelled, cut and capped. */
function readConsole(value) {
  const lines = [];
  for (const item of Array.isArray(value) ? value : []) {
    let level = "log";
    let text = "";
    if (typeof item === "string") {
      const match = /^(log|info|warn|error|debug):\s?([\s\S]*)$/.exec(item);
      level = match ? match[1] : "log";
      text = match ? match[2] : item;
    } else if (item && typeof item === "object") {
      level = String(item.level ?? "log");
      text = String(item.text ?? "");
    } else {
      continue;
    }
    if (!LEVELS.includes(level)) level = "log";
    text = text.replace(/\s+/g, " ").trim();
    if (text.length > LIMITS.line) text = `${text.slice(0, LIMITS.line - 1)}…`;
    lines.push({ level, text });
  }
  return { lines: lines.slice(0, LIMITS.console), dropped: Math.max(0, lines.length - LIMITS.console) };
}

/** A saved or given project as a state, or what is wrong with it. */
function readProject(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { fault: "A project is an object with files." };
  const given = raw.files && typeof raw.files === "object" && !Array.isArray(raw.files) ? raw.files : null;
  if (!given) return { fault: "A project needs files: each path with its text." };
  /** @type {Record<string, string>} */
  const files = {};
  for (const [name, text] of Object.entries(given)) {
    const read = readPath(name);
    if ("fault" in read) return read;
    if (typeof text !== "string") return { fault: `${short(name)} has no text.` };
    if (text.length > LIMITS.chars) return { fault: `${short(name)} is over ${LIMITS.chars.toLocaleString("en-US")} characters.` };
    files[read.path] = text.replace(/\r\n?/g, "\n");
  }
  const paths = Object.keys(files);
  if (paths.length > LIMITS.files) return { fault: `A project holds at most ${LIMITS.files} files.` };
  const wanted = Array.isArray(raw.order) ? raw.order.filter((path) => typeof path === "string" && Object.hasOwn(files, path)) : [];
  const order = [...new Set(wanted)];
  for (const path of paths) if (!order.includes(path)) order.push(path);
  const front = typeof raw.front === "string" && Object.hasOwn(files, raw.front) ? raw.front : (order[0] ?? null);
  const entry = typeof raw.entry === "string" && !("fault" in readPath(raw.entry)) ? raw.entry : "index.html";
  let run = null;
  if (raw.run && typeof raw.run === "object") {
    const { lines } = readConsole(raw.run.console);
    run = {
      at: Number.isInteger(raw.run.at) && raw.run.at > 0 ? raw.run.at : 1,
      entry: typeof raw.run.entry === "string" ? raw.run.entry : entry,
      loaded: raw.run.loaded === true,
      console: lines,
      ...(typeof raw.run.error === "string" && raw.run.error ? { error: raw.run.error.slice(0, LIMITS.line) } : {}),
      stale: raw.run.stale === true,
    };
  }
  return { state: freeze({ v: 1, files, order, front, entry, run }) };
}

/** The paths whose text differs between two states, and the ones only one of them has. */
function differing(before, after) {
  const paths = new Set([...before.order, ...after.order]);
  return [...paths].filter((path) => before.files[path] !== after.files[path]);
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const stale = (run) => (run && !run.stale ? { ...run, stale: true } : run);

/** A share of a change's time, in characters, for the beats that type nothing. */
const share = (chars, part, least) => Math.max(least, Math.round(chars * part));

/** @returns {Beat} the beat on which the preview reloads */
function reloadBeat(chars) {
  return { op: { op: "look" }, ref: "preview", kind: "reload", weight: share(chars, 0.12, 12), label: "Reloading the preview" };
}

/** How alike two lines are, 0 to 1: the share of two-letter pieces they have in common. */
function alike(a, b) {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const pieces = new Map();
  for (let i = 0; i < a.length - 1; i += 1) pieces.set(a.slice(i, i + 2), (pieces.get(a.slice(i, i + 2)) ?? 0) + 1);
  let shared = 0;
  for (let i = 0; i < b.length - 1; i += 1) {
    const piece = b.slice(i, i + 2);
    const left = pieces.get(piece) ?? 0;
    if (left > 0) {
      pieces.set(piece, left - 1);
      shared += 1;
    }
  }
  return (2 * shared) / (a.length + b.length - 2);
}

/**
 * A file's lines `from` to `to` with their numbers, for a reader. Each begins with a space, so that a line's
 * number never stands right after digits that end the line above it: the two would read as one number.
 */
function numbered(text, from, to) {
  const lines = text.split("\n");
  const width = String(to).length + 1;
  const out = [];
  for (let line = from; line <= to; line += 1) {
    const raw = lines[line - 1] ?? "";
    const cut = raw.length > LIMITS.line ? `${raw.slice(0, LIMITS.line)} … (${raw.length - LIMITS.line} more characters)` : raw;
    out.push(`${String(line).padStart(width)}| ${cut}`);
  }
  return out;
}

/** The lines of a file nearest to a text that was not found in it, or null when nothing is close. */
function nearest(text, find) {
  const lines = text.split("\n");
  const wanted = find.split("\n").map((line) => line.trim()).filter(Boolean);
  if (!wanted.length) return null;
  const probe = wanted.reduce((longest, line) => (line.length > longest.length ? line : longest));
  let best = -1;
  let score = 0.34;
  lines.forEach((line, at) => {
    const likeness = alike(line.trim(), probe);
    if (likeness > score) {
      score = likeness;
      best = at;
    }
  });
  if (best === -1) return null;
  const count = lineCount(text);
  const from = Math.max(1, best + 1 - wanted.indexOf(probe) - 1);
  const to = Math.min(count, from + Math.min(wanted.length, 8) + 1);
  return { from, to, lines: numbered(text, from, to) };
}

/** Where `find` is in `text`: the offsets of its matches, left to right, none overlapping. */
function matches(text, find) {
  const found = [];
  for (let at = text.indexOf(find); at !== -1; at = text.indexOf(find, at + find.length)) found.push(at);
  return found;
}

function previewWords(state) {
  const run = state.run;
  if (!run) return "not run yet";
  if (run.stale) return "not run since the last change";
  const errors = run.console.filter((line) => line.level === "error").length;
  const page = run.entry === "index.html" ? "" : ` (${run.entry})`;
  return `${run.loaded ? "loaded" : "did not load"}, ${plural(errors, "error")}${page}`;
}

function outlineOf(state, selection) {
  const count = state.order.length;
  if (!count) return "code · no files yet · the preview shows index.html once it is written";
  const head = [
    `code · ${plural(count, "file")}`,
    `preview: ${previewWords(state)}`,
    state.front ? `${state.front} in front` : "",
    selection ? `the user has ${selection} selected` : "",
  ];
  const sizes = state.order.map((path) => `${path} ${plural(lineCount(state.files[path]), "line")}`);
  return `${head.filter(Boolean).join(" · ")}\n${sizes.join(" · ")}`;
}

/** A text cut to `max` characters, with a last line that says it was cut. */
function fit(text, max) {
  if (text.length <= max) return text;
  const note = "\n… cut here: read a smaller part";
  return `${text.slice(0, Math.max(0, max - note.length))}${note}`.slice(0, max);
}

/**
 * One file's lines for a reader, as many as `room` characters hold. A span of lines is written in words, "lines
 * 899 to 1077", and the place to read on from as one number: two line numbers with a dash between can read as
 * a number to call.
 *
 * @returns {{text: string, to: number}} the section, and the last line it shows
 */
function fileSection(path, text, from, to, room) {
  const count = lineCount(text);
  if (!count) return { text: `full, ${path}: the file is empty`, to: 0 };
  const first = Math.min(Math.max(1, from), count);
  const last = Math.min(Math.max(first, to), count, first + LIMITS.page - 1);
  const head = (shown) => `full, ${path}, lines ${first} to ${shown} (line numbers are not part of the file):`;
  const tail = (shown) =>
    shown >= count ? `lines ${first} to ${shown} of ${count}: the end of the file` : `lines ${first} to ${shown} of ${count}: read ${path}:${shown + 1} for the next`;
  const lines = numbered(text, first, last);
  let used = head(last).length + 1 + 90;
  let shown = first - 1;
  const kept = [];
  for (const line of lines) {
    if (kept.length && used + line.length + 1 > room) break;
    kept.push(line);
    used += line.length + 1;
    shown += 1;
  }
  return { text: [head(shown), ...kept, tail(shown)].join("\n"), to: shown };
}

function consoleSection(state) {
  const run = state.run;
  if (!run) return "full, console: the preview has not been run yet";
  const head = `full, console (run ${run.at} of ${run.entry}${run.stale ? ", before the last change" : ""}): ${run.loaded ? "loaded" : "did not load"}, ${plural(run.console.length, "line")}`;
  const lines = run.console.map((line) => `${line.level}: ${line.text}`);
  return [head, ...(run.error ? [`first error: ${run.error}`] : []), ...lines].join("\n");
}

/**
 * How much of a place is told: the few words for the person, the line for the persona when no length is asked
 * for, one line of a file as it reads, and the least of a file's path that two stretches of its lines leave
 * room for in the few words.
 */
const TOLD = Object.freeze({ short: 28, said: 160, reads: 80, path: 8 });

/** A text on one line, cut to `max` characters. */
const cut = (text, max) => {
  const flat = String(text).replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, Math.max(0, max - 1)).trimEnd()}…` : flat;
};

/**
 * One place of the project in words. A file's lines are also given as `code_patch` can be told them: the
 * path, which is all of a place that tool takes, and the lines by number. Null for a ref that names nothing
 * in the project now.
 *
 * The console's lines are called messages here, and a file's lines are counted after their numbers: the mask
 * that every word to the persona passes is strict about figures that follow the word "line". To the person a
 * line is said as a person says one, and never as the tools spell it: "line 3 of app.js" aloud, and in the
 * few words the file first, "app.js, line 3", where a path too long for them gives way at its start, since
 * its end is the file's name.
 *
 * @param {CodeState} state
 * @param {Ref} ref
 * @returns {{said: string, short: string, name: import("../few.js").Phrase, path?: string, lines?: string, takes?: string, aloud?: string} | null}
 *   `name` is the place by itself, for where two places share the few words: its file, for a line. `path` is
 *   given for a file and for lines of one: the file. `lines` is given for lines of a file: the lines as they
 *   are said after it, "3", "1 to 4"
 */
function placeTold(state, ref) {
  const text = typeof ref === "string" ? ref.trim() : "";
  const run = state.run;
  if (text === "preview") {
    const errors = run ? run.console.filter((line) => line.level === "error").length : 0;
    const first = run && run.error ? `, the first: ${run.error}` : "";
    const ran = !run ? "not run yet" : run.stale ? "not run since the last change" : run.loaded ? `loaded with ${plural(errors, "error")}${errors ? first : ""}` : `which did not load${first}`;
    return { said: `the preview of the code, ${ran}`, short: "the preview", name: ["the preview"] };
  }
  if (text === "console") {
    const lines = run ? run.console : [];
    const last = lines[lines.length - 1];
    const held = last ? `${plural(lines.length, "message")}, the last: ${last.level === "log" ? "" : `${last.level}: `}${last.text}` : "empty";
    return { said: `the console of the code, ${held}`, short: "the console", name: ["the console"] };
  }
  const match = /^(.+?)(?::(\d+)(?:-(\d+))?)?$/.exec(text);
  const read = readPath(match ? match[1] : text);
  if (!("path" in read) || !Object.hasOwn(state.files, read.path)) return null;
  const path = read.path;
  const file = state.files[path];
  const name = [own(path, short)];
  if (!match || !match[2]) return { said: `the file ${path}, ${plural(lineCount(file), "line")}`, short: path, name, path };
  // The editor draws the room after a last line break as a line of its own, so a mark can lie on it.
  const lines = file.split("\n");
  const from = Number(match[2]);
  const to = Math.min(lines.length, Math.max(from, Number(match[3] ?? match[2])));
  if (from < 1 || from > lines.length) return null;
  if (to === from) {
    const reads = cut(lines[from - 1], TOLD.reads);
    const holds = reads ? `which reads ${reads}` : "which is empty";
    return { said: `${path}:${from}, ${holds}`, short: fitted([...name, `, line ${from}`], TOLD.short), name, path, lines: `${from}`, takes: `${path}, ${from}`, aloud: `line ${from} of ${path}, ${holds}` };
  }
  const stretch = `${from} to ${to}`;
  return { said: `${linesRef(path, from, to)}, ${to - from + 1} lines of ${path}`, short: fitted([...name, `, lines ${stretch}`], TOLD.short), name, path, lines: stretch, takes: `${path}, ${from} to ${to}`, aloud: `lines ${stretch} of ${path}` };
}

/**
 * The few words for two places of one mark. Two stretches of one file's lines are told with the file named
 * once, and so are a file and lines of it, its lines after it: the file's name twice reads as two files. Any
 * other two are told as each is told alone, and where that is too long, each by its name, the two sharing
 * the room. Two that have no other words for the person are said to them in these few, so those stay one
 * text, cut as one.
 *
 * @param {NonNullable<ReturnType<typeof placeTold>>} first @param {NonNullable<ReturnType<typeof placeTold>>} second
 * @returns {string} "app.js, lines 1 and 3", "index.html and line 4", "app.js and the console"
 */
function twoShort(first, second) {
  const both = `${first.short} and ${second.short}`;
  if (!first.aloud && !second.aloud) return cut(both, TOLD.short);
  // What follows a file's name is told where it leaves the name its room, and is counted where it does not.
  const after = (place, rest) => fitted([...place.name, rest.length + Math.min(place.path.length, TOLD.path) <= TOLD.short ? rest : ", 2 places"], TOLD.short);
  if (first.lines && second.lines && first.path === second.path) return after(first, `, lines ${first.lines} and ${second.lines}`);
  const [file, part] = first.lines ? [second, first] : [first, second];
  if (part.lines && !file.lines && file.path === part.path) return after(file, ` and ${part.lines.includes(" ") ? "lines" : "line"} ${part.lines}`);
  return both.length <= TOLD.short ? both : fitted([...first.name, " and ", ...second.name], TOLD.short);
}

/**
 * A place of the project in words, for a mark the person made on it: `Instrument.tell`.
 *
 * @param {CodeState} state
 * @param {Ref} ref
 * @param {{also?: Ref, max?: number}} how
 * @returns {{said: string, short: string, takes?: string, aloud?: string} | null}
 */
function tellOf(state, ref, how) {
  const max = Number.isFinite(how.max) && how.max > 0 ? Math.trunc(how.max) : TOLD.said;
  const first = placeTold(state, ref);
  if (!first) return null;
  const second = typeof how.also === "string" && how.also !== ref ? placeTold(state, how.also) : null;
  if (!second) return { said: cut(first.said, max), short: cut(first.short, TOLD.short), ...(first.takes ? { takes: first.takes } : {}), ...(first.aloud ? { aloud: cut(first.aloud, max) } : {}) };
  // Two places of one mark: a line drawn from one to the other, or under both.
  const takes = first.takes || second.takes ? { takes: `${first.takes ?? ref} and ${second.takes ?? how.also}` } : {};
  // Where either has words of its own for the person, the two are said to the person together in those.
  const aloud = first.aloud || second.aloud ? { aloud: cut(`${first.aloud ?? first.said}; and ${second.aloud ?? second.said}`, max) } : {};
  return { said: cut(`${first.said}; and ${second.said}`, max), short: twoShort(first, second), ...takes, ...aloud };
}

/**
 * @returns {Instrument & {history: () => {undo: number, redo: number, last?: {by: Actor, batch: string, said: string}}}}
 */
export function createCode() {
  /** @type {CodeState} */
  let state = EMPTY;
  /** @type {Ref | null} */
  let selection = null;
  /** @type {{before: CodeState, by: Actor, batch: string, said: string[]}[]} */
  const past = [];
  /** @type {{before: CodeState, after: CodeState, by: Actor, batch: string, said: string[]}[]} */
  const undone = [];
  const listeners = new Set();
  let unnamed = 0;

  const emit = (by, batch, changed, aside = false) => {
    for (const listener of [...listeners]) listener({ by, batch, changed, ...(aside ? { aside: true } : {}) });
  };

  /**
   * The state a change made aside comes to: `next` with the file that was in front still in front, where it
   * is still there. A change that would only have brought another file in front comes to no change.
   *
   * @param {CodeState} next what the change comes to by itself
   * @param {CodeState} was the state before it
   * @returns {CodeState}
   */
  function inPlace(next, was) {
    if (next === was || next.front === was.front || was.front === null || !Object.hasOwn(next.files, was.front)) return next;
    const kept = freeze({ ...next, front: was.front });
    return Object.keys(kept).every((key) => kept[key] === was[key]) ? was : kept;
  }

  /**
   * What an op comes to on the state as it is: a refusal, or the next state and how to perform getting there.
   * `edit` is false for a change that is not an undo step.
   *
   * @returns {OpResult | {next: CodeState, edit: boolean, said: string, warnings: string[], changed: Ref[], beats: Beat[]}}
   */
  function change(op) {
    switch (op.op) {
      case "write":
        return write(op);
      case "patch":
        return patch(op);
      case "splice":
        return splice(op);
      case "rename":
        return rename(op);
      case "remove":
        return remove(op);
      case "set":
        return set(op);
      case "show":
        return show(op);
      case "ran":
        return ran(op);
      case "look":
        return { next: state, edit: false, said: "Nothing changed.", warnings: [], changed: [], beats: [] };
      default:
        return refusal(`"${short(op.op)}" is not a change the code takes.\nIt takes write, patch, rename, remove and show.`);
    }
  }

  const withFile = (path, text, more = {}) => {
    const fresh = !Object.hasOwn(state.files, path);
    return freeze({
      ...state,
      files: { ...state.files, [path]: text },
      order: fresh ? [...state.order, path] : state.order,
      front: path,
      run: stale(state.run),
      ...more,
    });
  };

  function write(op) {
    const read = readPath(op.path);
    if ("fault" in read) return refusal(read.fault);
    const path = read.path;
    if (typeof op.content !== "string") return refusal("A write needs content: the file's whole text.");
    const content = op.content.replace(/\r\n?/g, "\n");
    if (content.includes("\u0000")) return refusal("A file is text only.\nWrite HTML, CSS or JavaScript.");
    const fresh = !Object.hasOwn(state.files, path);
    if (content.length > LIMITS.chars || (fresh && state.order.length >= LIMITS.files)) {
      const fix = content.length > LIMITS.chars ? "Split this file in two." : "Remove a file first, or put the code in a file that is there.";
      return refusal(`A project holds at most ${LIMITS.files} files of ${LIMITS.chars.toLocaleString("en-US")} characters.\n${fix}`);
    }
    const old = fresh ? "" : state.files[path];
    // A write that says what its writer began from is made only on that: on anything else it would take away
    // what was written meanwhile, unseen by whoever wrote this.
    if (typeof op.base === "string") {
      if (fresh) return refusal(`${unwritten(path, true)}\nAdd the file again to keep it.`);
      if (old !== op.base.replace(/\r\n?/g, "\n")) return refusal(`${unwritten(path, false)}\nThe file is shown as it is now: type it again there.`);
    }
    const count = lineCount(content);
    if (!fresh && old === content) {
      if (state.front === path) return { next: state, edit: false, said: `No change: ${path} already has this text.`, warnings: [], changed: [], beats: [] };
      const shown = show({ path });
      return { ...shown, said: `No change: ${path} already has this text.` };
    }
    const said = fresh && content === "" ? `Added ${path}, an empty file.` : `Wrote ${path}, ${plural(count, "line")}.`;

    // The lines the file keeps at its head stay where they are; the rest is typed after them.
    const parts = content.split("\n");
    const olds = old.split("\n");
    let head = 0;
    if (old !== "") while (head < count && head < olds.length && olds[head] === parts[head]) head += 1;
    const upTo = (line) => (line >= count ? content : parts.slice(0, line).join("\n"));
    const chars = Math.max(1, content.length - upTo(head).length);
    /** @type {Beat[]} */
    const beats = [
      {
        op: { op: "write", path, content: upTo(head) },
        ref: head ? linesRef(path, head, head) : path,
        kind: "aim",
        weight: share(chars, 0.06, 8),
        label: fresh ? `Opening a new file, ${path}` : `Opening ${path}`,
      },
    ];
    const rest = count - head;
    const stride = Math.max(1, Math.ceil(rest / LIMITS.typed));
    for (let from = head + 1; from <= count; from += stride) {
      const to = Math.min(count, from + stride - 1);
      const text = upTo(to);
      beats.push({
        op: { op: "write", path, content: text },
        ref: linesRef(path, from, to),
        kind: "type",
        weight: Math.max(1, text.length - upTo(from - 1).length),
        label: `Writing ${path}`,
      });
    }
    beats.push(reloadBeat(chars));
    return { next: withFile(path, content), edit: true, said, warnings: [], changed: [path], beats };
  }

  function patch(op) {
    const read = readPath(op.path);
    if ("fault" in read) return refusal(read.fault);
    const path = read.path;
    if (!Object.hasOwn(state.files, path)) return noFile(state, path);
    if (typeof op.find !== "string" || op.find === "") return refusal("find is empty.\nSend the exact text to replace.");
    if (typeof op.replace !== "string") return refusal("replace is missing.\nSend the new text, or an empty text to delete what find matches.");
    const find = op.find.replace(/\r\n?/g, "\n");
    const replace = op.replace.replace(/\r\n?/g, "\n");
    const text = state.files[path];
    const unchanged = (said) => ({ next: state, edit: false, said, warnings: [], changed: [], beats: [] });
    if (find === replace) return unchanged("No change: find and replace are the same text.");
    const found = matches(text, find);
    if (!found.length) {
      // A repeat finds only the new text. A text of a few characters is in most files, and proves nothing.
      if (replace.trim().length >= 4 && text.includes(replace)) return unchanged("Already applied: the new text is there.");
      const near = nearest(text, find);
      if (!near) return refusal(`Not found in ${short(path)}, and nothing in it is close.\nRead the file, then send find exactly as the file has it.`);
      return refusal(`Not found in ${short(path)}. Nearest, lines ${near.from} to ${near.to}:\n${near.lines.join("\n")}`);
    }
    if (found.length > 1 && op.all !== true) {
      const where = found.map((at) => lineAt(text, at));
      return refusal(
        `find matches ${found.length} places in ${short(path)}.\nThey start on lines ${listed(where)}. Make find longer so it is the only match, or set all to true.`,
      );
    }

    // Each place's offset in the text as it stands once the places before it are replaced.
    const places = found.map((at, index) => at + index * (replace.length - find.length));
    let next = text;
    for (const at of places) next = `${next.slice(0, at)}${replace}${next.slice(at + find.length)}`;
    if (next.length > LIMITS.chars) {
      return refusal(`That would make ${short(path)} longer than ${LIMITS.chars.toLocaleString("en-US")} characters.\nSplit the file in two.`);
    }
    const starts = places.map((at) => lineAt(next, at));
    const said = `Replaced ${plural(places.length, "place")} in ${path}, at ${starts.length === 1 ? "line" : "lines"} ${listed(starts)}.`;
    const chars = Math.max(1, places.length * Math.max(find.length, replace.length));
    const spans = (body, at, length) => {
      const from = lineAt(body, at);
      return linesRef(path, from, Math.max(from, lineAt(body, at + Math.max(0, length - 1))));
    };
    /** @type {Beat[]} */
    const beats = [];
    if (places.length <= LIMITS.places) {
      let body = text;
      for (const at of places) {
        const line = lineAt(body, at);
        beats.push({ op: { op: "show", path }, ref: spans(body, at, find.length), kind: "aim", weight: share(chars, 0.2, 8), label: `Finding line ${line} of ${path}` });
        body = `${body.slice(0, at)}${replace}${body.slice(at + find.length)}`;
        beats.push({
          op: { op: "splice", path, at, drop: find.length, text: replace },
          ref: spans(body, at, replace.length),
          kind: replace === "" ? "remove" : "type",
          weight: Math.max(1, Math.max(find.length, replace.length)),
          label: `Changing line ${line} of ${path}`,
        });
      }
    } else {
      beats.push({ op: { op: "show", path }, ref: spans(text, found[0], find.length), kind: "aim", weight: share(chars, 0.1, 8), label: `Finding ${found.length} places in ${path}` });
      beats.push({ op: { op: "patch", path, find, replace, all: true }, ref: spans(next, places[0], replace.length), kind: "type", weight: chars, label: `Changing ${found.length} places in ${path}` });
    }
    beats.push(reloadBeat(chars));
    return { next: withFile(path, next), edit: true, said, warnings: [], changed: [path], beats };
  }

  function splice(op) {
    const read = readPath(op.path);
    if ("fault" in read) return refusal(read.fault);
    const path = read.path;
    if (!Object.hasOwn(state.files, path)) return noFile(state, path);
    if (typeof op.text !== "string") return refusal("A splice needs text: what goes in at that place.");
    const text = state.files[path];
    const at = Math.min(text.length, Math.max(0, Number.isFinite(op.at) ? Math.trunc(op.at) : 0));
    const drop = Math.min(text.length - at, Math.max(0, Number.isFinite(op.drop) ? Math.trunc(op.drop) : 0));
    const put = op.text.replace(/\r\n?/g, "\n");
    const next = `${text.slice(0, at)}${put}${text.slice(at + drop)}`;
    if (next.length > LIMITS.chars) {
      return refusal(`That would make ${short(path)} longer than ${LIMITS.chars.toLocaleString("en-US")} characters.\nSplit the file in two.`);
    }
    if (next === text && state.front === path) return { next: state, edit: false, said: `No change: ${path} already has this text.`, warnings: [], changed: [], beats: [] };
    const line = lineAt(next, at);
    const chars = Math.max(1, drop, put.length);
    const ref = linesRef(path, line, Math.max(line, lineAt(next, at + Math.max(0, put.length - 1))));
    /** @type {Beat[]} */
    const beats = [
      { op: { op: "splice", path, at, drop, text: put }, ref, kind: put === "" ? "remove" : "type", weight: chars, label: `Changing line ${line} of ${path}` },
      reloadBeat(chars),
    ];
    return { next: withFile(path, next), edit: true, said: `Changed ${path} at line ${line}.`, warnings: [], changed: [path], beats };
  }

  function rename(op) {
    const from = readPath(op.path);
    if ("fault" in from) return refusal(from.fault);
    const to = readPath(op.to);
    if ("fault" in to) return refusal(to.fault);
    const path = from.path;
    const name = to.path;
    if (!Object.hasOwn(state.files, path)) {
      if (Object.hasOwn(state.files, name)) return { next: state, edit: false, said: `Already renamed: ${name} is there.`, warnings: [], changed: [], beats: [] };
      return noFile(state, path);
    }
    if (path === name) return { next: state, edit: false, said: `No change: the file is already called ${name}.`, warnings: [], changed: [], beats: [] };
    if (Object.hasOwn(state.files, name)) return refusal(`${short(name)} is already there.\nRemove it first, or pick another name.`);
    /** @type {Record<string, string>} */
    const files = {};
    for (const each of state.order) files[each === path ? name : each] = state.files[each];
    const next = freeze({
      ...state,
      files,
      order: state.order.map((each) => (each === path ? name : each)),
      front: state.front === path ? name : state.front,
      entry: state.entry === path ? name : state.entry,
      run: stale(state.run),
    });
    const naming = state.order.filter((each) => each !== path && state.files[each].includes(path));
    const warnings = naming.length ? [`${listed(naming)} still ${naming.length === 1 ? "names" : "name"} ${path}: change it to ${name} there.`] : [];
    /** @type {Beat[]} */
    const beats = [{ op: { op: "rename", path, to: name }, ref: name, kind: "move", weight: 8, label: `Renaming ${path} to ${name}` }, reloadBeat(1)];
    return { next, edit: true, said: `Renamed ${path} to ${name}.`, warnings, changed: [path, name], beats };
  }

  function remove(op) {
    const read = readPath(op.path);
    if ("fault" in read) return refusal(read.fault);
    const path = read.path;
    if (!Object.hasOwn(state.files, path)) return { next: state, edit: false, said: `Already gone: there is no ${path}.`, warnings: [], changed: [], beats: [] };
    const at = state.order.indexOf(path);
    const order = state.order.filter((each) => each !== path);
    /** @type {Record<string, string>} */
    const files = {};
    for (const each of order) files[each] = state.files[each];
    const front = state.front === path ? (order[at] ?? order[at - 1] ?? null) : state.front;
    const next = freeze({ ...state, files, order, front, run: stale(state.run) });
    const naming = order.filter((each) => files[each].includes(path));
    const warnings = naming.length ? [`${listed(naming)} still ${naming.length === 1 ? "names" : "name"} ${path}.`] : [];
    /** @type {Beat[]} */
    const beats = [];
    beats.push({ op: { op: "look" }, ref: path, kind: "aim", weight: 6, label: `Finding ${path}` });
    beats.push({ op: { op: "remove", path }, ref: front ?? "preview", kind: "remove", weight: 8, label: `Removing ${path}` });
    beats.push(reloadBeat(1));
    const left = order.length ? `${plural(order.length, "file")} left.` : "The project is empty now.";
    return { next, edit: true, said: `Removed ${path}. ${left}`, warnings, changed: [path], beats };
  }

  function set(op) {
    const read = readProject({ v: 1, files: op.files, order: op.order, front: op.front, entry: op.entry, run: op.run });
    if ("fault" in read) return refusal(read.fault);
    const next = read.state;
    if (same(next, state)) return { next: state, edit: false, said: "No change: the project is already so.", warnings: [], changed: [], beats: [] };
    const changed = differing(state, next);
    /** @type {Beat[]} */
    const beats = [
      {
        op: { op: "set", files: next.files, order: next.order, front: next.front, entry: next.entry, run: next.run },
        ref: next.front ?? "preview",
        kind: "move",
        weight: Math.max(1, changed.length),
        label: "Putting the project back",
      },
      reloadBeat(1),
    ];
    const said = next.order.length ? `Set the project: ${plural(next.order.length, "file")}.` : "Set the project: no files.";
    return { next, edit: true, said, warnings: [], changed, beats };
  }

  function show(op) {
    const read = readPath(op.path);
    if ("fault" in read) return refusal(read.fault);
    const path = read.path;
    if (!Object.hasOwn(state.files, path)) return noFile(state, path);
    if (state.front === path) return { next: state, edit: false, said: `${path} is in front.`, warnings: [], changed: [], beats: [] };
    /** @type {Beat[]} */
    const beats = [{ op: { op: "show", path }, ref: path, kind: "aim", weight: 1, label: `Opening ${path}` }];
    return { next: freeze({ ...state, front: path }), edit: false, said: `Showing ${path}.`, warnings: [], changed: [path], beats };
  }

  function ran(op) {
    if (!state.order.length) return refusal("Nothing to run yet: the project has no files.\nWrite index.html first.");
    let asked;
    if (op.entry !== undefined && op.entry !== null && op.entry !== "") {
      const read = readPath(op.entry);
      if ("fault" in read) return refusal(read.fault);
      if (!Object.hasOwn(state.files, read.path)) return noFile(state, read.path);
      asked = read.path;
    }
    const entry = asked ?? (Object.hasOwn(state.files, "index.html") ? "index.html" : entryOf(state));
    if (!entry) return refusal("No page to run: the project has no index.html.\nWrite index.html; it is what the preview shows.");
    const { lines, dropped } = readConsole(op.console);
    const at = Number.isInteger(op.at) && op.at > 0 ? op.at : (state.run ? state.run.at : 0) + 1;
    const error = typeof op.error === "string" && op.error.trim() ? op.error.replace(/\s+/g, " ").trim().slice(0, LIMITS.line) : "";
    /** @type {Run} */
    const run = { at, entry, loaded: op.loaded === true, console: lines, ...(error ? { error } : {}), stale: false };
    const errors = lines.filter((line) => line.level === "error").length;
    const said = `Ran ${entry}: ${run.loaded ? "loaded" : "did not load"}, ${plural(lines.length, "console line")}, ${plural(errors, "error")}.`;
    const warnings = dropped ? [`Kept the first ${LIMITS.console} console lines of ${LIMITS.console + dropped}.`] : [];
    const next = freeze({ ...state, entry, run });
    if (same(next, state)) return { next: state, edit: false, said, warnings, changed: [], beats: [] };
    /** @type {Beat[]} */
    const beats = [
      {
        op: { op: "ran", entry, loaded: run.loaded, console: lines, ...(error ? { error } : {}), at },
        ref: "console",
        kind: "scan",
        weight: Math.max(1, lines.length),
        label: lines.length ? `Reading the console: ${plural(lines.length, "line")}` : "Reading the console",
      },
    ];
    return { next, edit: false, said, warnings, changed: ["preview", "console"], beats };
  }

  /** The newest undo step is added to, or a new one is made; what was undone can no longer be put back. */
  function remember(before, by, batch, said, named) {
    const newest = past[past.length - 1];
    if (named && newest && newest.batch === batch && newest.by === by) {
      newest.said.push(said);
    } else {
      past.push({ before, by, batch, said: [said] });
      if (past.length > LIMITS.steps) past.shift();
    }
    undone.length = 0;
  }

  const stepSaid = (step) => (step.said.length > 1 ? `${step.said[0]} (and ${plural(step.said.length - 1, "more change")})` : step.said[0]);

  const projectNow = () => (state.order.length ? `The project has ${plural(state.order.length, "file")} now.` : "The project is empty now.");

  /** The beats that take a shown model from `before` to the state as it is now. */
  const backBeats = (before, label) => {
    const changed = differing(before, state);
    /** @type {Beat[]} */
    const beats = [
      {
        op: { op: "set", files: state.files, order: state.order, front: state.front, entry: state.entry, run: state.run },
        ref: changed.find((path) => Object.hasOwn(state.files, path)) ?? state.front ?? "preview",
        kind: "move",
        weight: Math.max(1, changed.length),
        label,
      },
      reloadBeat(1),
    ];
    return { changed, beats };
  };

  return {
    id: "code",

    state: () => state,

    /**
     * The project's places: each thing a person or a call sets, under a name of its own. Each file's text,
     * and the page the preview shows. The order of the file list, the file in front and what the preview
     * last reported are not places: they say what is shown, not what is there.
     *
     * @returns {Record<string, string>}
     */
    places() {
      /** @type {Record<string, string>} */
      const found = { entry: state.entry };
      for (const path of state.order) found[`file:${path}`] = state.files[path];
      return found;
    },

    /**
     * A place in a worker's words: the file by its path, as the tools take it.
     * @param {string} place a name from `places`
     * @returns {string}
     */
    named: (place) => (place === "entry" ? "the page the preview shows" : place.startsWith("file:") ? place.slice(5) : place),

    apply(op, how = {}) {
      const by = how.by === "user" ? "user" : "persona";
      const aside = how.aside === true;
      const named = typeof how.batch === "string" && how.batch !== "";
      const batch = named ? how.batch : `${by}-${(unnamed += 1)}`;
      if (!op || typeof op !== "object" || typeof op.op !== "string") return refusal("A change is an object with an op, such as write or patch.");
      if (aside && op.op === "write" && typeof op.base !== "string") {
        const read = readPath(op.path);
        if ("path" in read && Object.hasOwn(state.files, read.path)) return refusal(`${already(read.path)}\nA write made away from this screen to a file that is there says what the file held when it began (base).`);
      }
      let made;
      try {
        made = change(op);
      } catch {
        made = refusal("That change could not be made.\nSend it again in a simpler form.");
      }
      if (!("next" in made)) return made;
      const { next: whole, edit, ...result } = made;
      const next = aside ? inPlace(whole, state) : whole;
      if (next !== state) {
        const before = state;
        state = next;
        if (edit) remember(before, by, batch, result.said, named);
        emit(by, batch, result.changed, aside);
      }
      return { ok: true, ...result };
    },

    snapshot(how = {}) {
      const max = Number.isFinite(how.max) && how.max > 0 ? Math.trunc(how.max) : 6000;
      const outline = outlineOf(state, selection);
      if (how.detail !== "full") return fit(outline, max);
      const room = Math.max(200, max - outline.length - 2);
      const target = typeof how.target === "string" ? how.target.trim() : "";
      if (target === "console" || target === "preview") return fit(`${outline}\n\n${consoleSection(state)}`, max);
      if (target) {
        const match = /^(.+?)(?::(\d+)(?:-(\d+))?)?$/.exec(target);
        const read = readPath(match ? match[1] : target);
        const path = "path" in read ? read.path : "";
        if (!path || !Object.hasOwn(state.files, path)) return fit(`No file ${short(target)}.\n${outline}`, max);
        const from = match && match[2] ? Number(match[2]) : 1;
        const to = match && match[3] ? Number(match[3]) : match && match[2] ? from + LIMITS.page - 1 : Infinity;
        return fit(`${outline}\n\n${fileSection(path, state.files[path], from, to, room).text}`, max);
      }
      // The whole project: the file in front first, then the rest, as far as one page goes.
      const paths = state.front ? [state.front, ...state.order.filter((path) => path !== state.front)] : [...state.order];
      const sections = [];
      const left = [];
      let used = 0;
      for (const path of paths) {
        if (used > room - 240) {
          left.push(path);
          continue;
        }
        const section = fileSection(path, state.files[path], 1, Infinity, room - used);
        sections.push(section.text);
        used += section.text.length + 2;
      }
      if (left.length) sections.push(`not shown: ${left.map((path) => `${path} (${plural(lineCount(state.files[path]), "line")})`).join(", ")}: read each by its name`);
      return fit([outline, ...sections].join("\n\n"), max);
    },

    brief(max = 300) {
      const count = state.order.length;
      if (!count) return fit("Code: no files yet.", max);
      const tail = [`Preview: ${previewWords(state)}.`, selection ? `The user has ${selection} selected.` : ""].filter(Boolean).join(" ");
      const front = state.front ? `; ${state.front} in front` : "";
      const forms = [
        `Code: ${plural(count, "file")} (${state.order.map((path) => `${path} ${lineCount(state.files[path])}`).join(", ")} lines)${front}. ${tail}`,
        `Code: ${plural(count, "file")} (${state.order.join(", ")})${front}. ${tail}`,
        `Code: ${plural(count, "file")}${front}. ${tail}`,
        `Code: ${plural(count, "file")}${front}.`,
      ];
      const fits = forms.find((form) => form.length <= max);
      return fits ?? forms[forms.length - 1].slice(0, Math.max(0, max));
    },

    tell(ref, how) {
      return tellOf(state, ref, how ?? {});
    },

    words() {
      const seen = new Set();
      const take = (text) => {
        for (const run of text.match(/[A-Za-z][A-Za-z0-9]*/g) ?? []) {
          for (const word of run.replace(/([a-z0-9])([A-Z])/g, "$1 $2").split(" ")) {
            const lower = word.toLowerCase();
            if (lower.length > 1 && seen.size < 600) seen.add(lower);
          }
        }
      };
      for (const path of state.order) take(path);
      for (const path of state.order) take(state.files[path]);
      return [...seen];
    },

    selection: () => selection,

    select(ref) {
      selection = typeof ref === "string" && ref.trim() ? ref.trim().slice(0, 80) : null;
    },

    undo(steps = 1, how = {}) {
      const by = how.by === "user" ? "user" : "persona";
      const wanted = Math.min(LIMITS.steps, Math.max(1, Number.isFinite(steps) ? Math.trunc(steps) : 1));
      if (!past.length) return refusal("Nothing to undo on code.");
      const before = state;
      const took = [];
      while (took.length < wanted && past.length) {
        const step = past[past.length - 1];
        if (by === "persona" && step.by === "user") break;
        past.pop();
        undone.push({ ...step, after: state, tookBack: by });
        state = step.before;
        took.push(step);
      }
      if (!took.length) return refusal("The user changed this by hand after you. Ask before undoing their edit.");
      const aside = how.aside === true;
      if (aside) state = inPlace(state, before);
      const warnings = [];
      if (took.length < wanted) {
        warnings.push(past.length ? "Stopped at a change the user made by hand: ask before undoing it." : `Only ${plural(took.length, "request")} could be undone: that was the first.`);
      }
      const { changed, beats } = backBeats(before, "Undoing");
      const said = `Undid ${plural(took.length, "request")} on code: "${stepSaid(took[0])}". ${projectNow()}`;
      emit(by, `undo-${(unnamed += 1)}`, changed, aside);
      return { ok: true, said, steps: took.length, requests: took.map((step) => ({ by: step.by, batch: step.batch })), warnings, changed, beats };
    },

    redo(steps = 1, how = {}) {
      const by = how.by === "user" ? "user" : "persona";
      const wanted = Math.min(LIMITS.steps, Math.max(1, Number.isFinite(steps) ? Math.trunc(steps) : 1));
      if (!undone.length) return refusal("Nothing to put back on code.");
      // What the person took back by hand is theirs to put back.
      const theirs = () => by === "persona" && undone[undone.length - 1].tookBack === "user";
      if (theirs()) return refusal("The user took that back by hand. Ask before putting it back.");
      const before = state;
      const took = [];
      while (took.length < wanted && undone.length && !theirs()) {
        const step = undone.pop();
        past.push({ before: state, by: step.by, batch: step.batch, said: step.said });
        state = step.after;
        took.push(step);
      }
      const aside = how.aside === true;
      if (aside) state = inPlace(state, before);
      const { changed, beats } = backBeats(before, "Putting it back");
      const said = `Put back ${plural(took.length, "request")} on code: "${stepSaid(took[0])}". ${projectNow()}`;
      emit(took[0].by, `redo-${(unnamed += 1)}`, changed, aside);
      return { ok: true, said, steps: took.length, warnings: took.length < wanted && undone.length ? ["Stopped at what the user took back by hand: ask before putting it back."] : [], changed, beats };
    },

    history() {
      const newest = past[past.length - 1];
      return {
        undo: past.length,
        redo: undone.length,
        ...(newest ? { last: { by: newest.by, batch: newest.batch, said: stepSaid(newest) } } : {}),
      };
    },

    serialize: () => JSON.stringify(state),

    restore(text, how = {}) {
      let raw;
      try {
        raw = JSON.parse(text);
      } catch {
        return refusal("That is not a saved code project.");
      }
      if (!raw || typeof raw !== "object" || raw.v !== 1) return refusal("That is not a saved code project.");
      const read = readProject(raw);
      if ("fault" in read) return refusal(`That saved code project cannot be read.\n${read.fault}`);
      const changed = [...new Set([...state.order, ...read.state.order])];
      state = read.state;
      past.length = 0;
      undone.length = 0;
      selection = null;
      emit("user", "restore", changed, how.aside === true);
      const said = state.order.length ? `Restored the project: ${plural(state.order.length, "file")}.` : "Restored an empty project.";
      return { ok: true, said, warnings: [], changed, beats: [] };
    },

    on(type, fn) {
      if (type !== "change" || typeof fn !== "function") return () => {};
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
