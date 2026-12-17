/**
 * The tools a making thread works in its started project with: the reading
 * tools over the project's folder, the four that write there, the plan and
 * settle once the project is started, and the report. Each call is checked
 * here and refused in words the model can act on; one that runs is run one
 * at a time, in the order the model made them.
 *
 * Nothing is written while the thread's hold stands (no project yet: the
 * person has not said to build), in a turn the page marked as a question
 * about how something works, after a decision was put in the turn, or once
 * the person said stop or wait. A write is checked against the path rule
 * (`paths.js`), the plan's things, the limits of a file, a change and a
 * project, the room on the disk, what git ignores, and the text the model
 * last read of the file: a file changed since is never written over. Then
 * the change begins (`change.js`), the file goes to the disk whole
 * (`disk.js`), and the page is told.
 *
 * What arrives of a write before it runs comes through the turn's own events
 * (`../turn.js`); `watch` sees each first, refuses at once a write that is
 * held or a path the rule refuses, says whether a path is new or there, and
 * lets the arriving text through ten times a second at most.
 *
 * A turn the page gave the `small` leave (a change that starts on the
 * persona's say-back) writes and edits only, eight files at most, each in
 * the plan's parts: a file that builds a thing of the plan as the project
 * stands, or a write that names one (a thing the turn added with `plan` is
 * one). Anything else is refused in the leave's own words, which tell the
 * model to end its turn with a decision. The leave adds a limit and lifts
 * none.
 */
import { lstatSync } from "node:fs";
import { join } from "node:path";

import { LIST, READ, SEARCH, listing, numbered } from "../tools.js";
import { speakable } from "../../make/words.js";
import { DiskError } from "./disk.js";
import { GitError } from "./git.js";
import { pathRule } from "./paths.js";
import { partsOf } from "./parts.js";
import { replan, unknownIn } from "./plan.js";
import { ROOM_MIN, roomAt } from "./start.js";
import { DELETE_FILE, EDIT_FILE, MOVE_FILE, PLAN, REPORT, SETTLE, WRITE_FILE, WRITING } from "./tools.js";

/** The limits of a file, a change and a project. */
export const FILE_MAX = 400_000;
export const CHANGE_FILES_MAX = 40;
export const CHANGE_BYTES_MAX = 2_000_000;
export const PROJECT_FILES_MAX = 2_000;
/** How often the text of a file arriving is told to the page. */
const APPEND_MS = 100;
/** The most lines of a report, and the longest. */
const REPORT_LINES_MAX = 8;
const REPORT_LINE_MAX = 160;
/** The longest field of a row of what people read. */
const READ_MAX = 80;

/** Why nothing may be written in a turn, by what holds it. */
export const HELD = Object.freeze({
  start: "Nothing may be written in this turn: the person has not said to build yet.",
  question: "Nothing may be written in this turn: it is a question about how something works. Answer it; a change waits for the person to ask for one.",
  decided: "A decision is on the board: nothing is written until the person answers it. End your turn.",
  stop: "The person said to stop. Nothing more is written in this turn.",
  wait: "The person said to wait. Nothing more is written in this turn.",
});
/** What a call outside the `small` leave is told. */
export const LEAVE = "This change is bigger than was said back. End your turn with decide, saying what it would take.";
/** The most files a change in the `small` leave touches. */
export const LEAVE_FILES_MAX = 8;
/** The leaves a turn may be given, and the tools each lets write. */
const LEAVES = Object.freeze({ small: [WRITE_FILE, EDIT_FILE] });
const NO_FILES = "There are no files yet: nothing is made until the person says to build it.";
const NO_ROOM = "There isn't room on this computer's disk. End your turn.";

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const failed = (call, content) => ({ type: "tool_result", tool_use_id: call.id, is_error: true, content });
const answered = (call, content) => ({ type: "tool_result", tool_use_id: call.id, content });
const lineCount = (text) => (text === "" ? 0 : text.split("\n").length - (text.endsWith("\n") ? 1 : 0));

/**
 * Where `after` differs from `before`, as one stretch of lines: the lines it now holds there (`start`, `count`)
 * and how many were there before (`was`). A whole new file is one stretch from line 1 with nothing before it.
 *
 * @param {string|null} before
 * @param {string} after
 * @returns {{start: number, count: number, was: number}[]}
 */
export function hunksOf(before, after) {
  const now = after === "" ? [] : after.replace(/\n$/, "").split("\n");
  if (before === null) return now.length === 0 ? [] : [{ start: 1, count: now.length, was: 0 }];
  const old = before === "" ? [] : before.replace(/\n$/, "").split("\n");
  let head = 0;
  while (head < old.length && head < now.length && old[head] === now[head]) head += 1;
  let tail = 0;
  while (tail < old.length - head && tail < now.length - head && old[old.length - 1 - tail] === now[now.length - 1 - tail]) tail += 1;
  const count = now.length - head - tail;
  const was = old.length - head - tail;
  return count === 0 && was === 0 ? [] : [{ start: head + 1, count, was }];
}

/**
 * The tools of a making thread that work in its project, for one turn.
 *
 * @param {object} options
 * @param {ReturnType<import("./site.js").createSite>} options.site the thread's project, if it has one, and what its
 *   model read there
 * @param {import("./change.js").Turn|null} options.turn the bench's turn this turn has, on a started project
 * @param {"start"|"question"|null} options.held why nothing may be written in this turn from its start, if anything
 *   holds it: the go-ahead not given when the turn began, or a question the page marked
 * @param {(event: object) => void} options.emit
 * @param {(path: string) => Promise<number>} [options.room]
 * @param {"small"|null} [options.leave] the leave the page gave the turn: `small`, a change that starts on the
 *   persona's say-back
 * @param {string} [options.persona] the persona of the call, who settles what the record keeps as settled
 */
export function createWriting({ site, turn, held, emit, room = roomAt, leave = null, persona }) {
  const place = site.place;
  /** Whether a decision was put in this turn. */
  let decided = false;
  /** The bytes this change has written. */
  let bytes = 0;
  /** Calls refused as they arrived: nothing more of them is told, and they run to a refusal. */
  const dropped = new Map();
  /** Text arriving that waits for its turn to be told: by call. */
  const tails = new Map();

  /** Why a write may not run now, or `null`. */
  function holdOf() {
    if (held) return HELD[held];
    if (decided) return HELD.decided;
    if (turn?.stopping) return HELD.stop;
    if (turn?.holding) return HELD.wait;
    return null;
  }

  /** Why the leave refuses a tool outright, or `null`. */
  const leaveOf = (tool) => (leave && !LEAVES[leave].includes(tool) ? LEAVE : null);

  /**
   * Why the leave refuses a write of `path` naming `things`, or `null`: a file past the leave's count, or one in no
   * part of the plan.
   */
  async function outsideLeave(path, things) {
    if (!leave) return null;
    if (turn.files >= LEAVE_FILES_MAX && !turn.touches(path)) return LEAVE;
    if (things.length > 0) return null;
    const plan = await place.bench.plan();
    if (partsOf(await place.bench.parts(), path, plan).length > 0) return null;
    return `${path} builds none of the plan's things. Name the things it changes with things; if it changes none, ${LEAVE[0].toLowerCase()}${LEAVE.slice(1)}`;
  }

  /** Tell the page what is arriving of a write, as the turn's reader says it, held to the rule. */
  function watch(event) {
    if (event.type === "decide" && event.op === "open") decided = true;
    if (event.type !== "file") return emit(event);
    const { call } = event;
    if (event.op === "open") {
      const why = holdOf() ?? leaveOf(event.tool);
      if (why) {
        dropped.set(call, why);
        return emit({ type: "file", op: "failed", call, why });
      }
      turn?.arriving(call);
      return emit(event);
    }
    if (dropped.has(call)) return undefined;
    if (event.op === "failed") {
      turn?.landed(call);
      tails.delete(call);
      return emit(event);
    }
    if (event.op === "draft" && typeof event.path === "string") {
      const checked = pathRule(event.path);
      if (!checked.ok) {
        dropped.set(call, checked.why);
        turn?.landed(call);
        return emit({ type: "file", op: "failed", call, why: checked.why });
      }
      let was = "new";
      try {
        lstatSync(join(place.disk.root, event.path));
        was = "there";
      } catch {
        // Nothing stands there.
      }
      return emit({ type: "file", op: "draft", call, path: event.path, was });
    }
    if (event.op === "draft" && typeof event.append === "string") {
      const tail = tails.get(call) ?? { text: "", at: 0, timer: null };
      tail.text += event.append;
      tails.set(call, tail);
      const flush = () => {
        tail.timer = null;
        if (tail.text === "" || dropped.has(call) || tails.get(call) !== tail) return;
        emit({ type: "file", op: "draft", call, append: tail.text });
        tail.text = "";
        tail.at = Date.now();
      };
      if (Date.now() - tail.at >= APPEND_MS) flush();
      else tail.timer ??= setTimeout(flush, APPEND_MS - (Date.now() - tail.at));
      return undefined;
    }
    return emit(event);
  }

  /** The text a path holds in the project, or `null`. */
  const current = (path) => place.disk.read(path);

  /** Whether the model may write over the file that stands at `path` with `text`: it read it as it stands. */
  function overWrite(path, text, verb) {
    const known = site.knows(path, text);
    if (known === "unread") return verb === "write" ? `${path} is there already. Read it before you replace it, or change part of it with edit_file.` : `Read ${path} before you change it.`;
    if (known === "changed") return `${path} has changed since you read it. Read it again, then make the change.`;
    if (known === "back") return `${path} has changed since you read it: the project went back. Read it again, then make the change.`;
    return null;
  }

  /** The things of the plan a write says it builds, checked; or why not. */
  async function thingsOf(input) {
    if (input.things === undefined) return { ok: true, things: [] };
    if (!Array.isArray(input.things) || !input.things.every((id) => typeof id === "string")) return { ok: false, why: "things is a list of the plan's ids." };
    const plan = await place.bench.plan();
    const unknown = unknownIn(plan, input.things);
    if (unknown.length > 0) return { ok: false, why: `things: ${unknown[0]} is not a thing of the plan; its things are ${plan.things.map((thing) => thing.id).join(", ") || "none yet"}.` };
    return { ok: true, things: [...new Set(input.things)] };
  }

  /**
   * What every write asks first, the path's own rule aside: the turn may write, the folder is still the started
   * project, the change has room, the disk has.
   */
  async function mayWrite(path, size) {
    const why = holdOf();
    if (why) return why;
    if (!place || !turn) return HELD.start;
    const sure = await place.git.certain();
    if (!sure.ok) return sure.said;
    if (size > FILE_MAX) return `That is ${size.toLocaleString("en-US")} bytes. A file here holds ${FILE_MAX.toLocaleString("en-US")} at most. Split it.`;
    if (bytes + size > CHANGE_BYTES_MAX) return `This change has written ${bytes.toLocaleString("en-US")} bytes, the most one change may. End your turn.`;
    if (turn.files >= CHANGE_FILES_MAX && !turn.touches(path)) return `This change has written ${CHANGE_FILES_MAX} files, the most one change may. End your turn.`;
    if ((await room(place.disk.root)) < ROOM_MIN) return NO_ROOM;
    if (path !== null && (await place.git.ignored(path))) return `${path} is a file git ignores in this project, so it would be in no step. Write it elsewhere, or take its name out of .gitignore first.`;
    return null;
  }

  /** Put `text` at `path` and tell the page: the write after every check. */
  async function put(call, path, text, before, things, runs) {
    await turn.begin();
    turn.writing();
    turn.landed(call.id);
    try {
      await turn.touching([path]);
      const { kind } = await place.disk.write(path, text, turn.draft);
      bytes += Buffer.byteLength(text, "utf8");
      site.saw(path, text);
      place.project.code.again?.();
      turn.wrote({ path, kind }, things, text);
      const done = { type: "file", op: "done", call: call.id, path, kind, lines: lineCount(text), hunks: hunksOf(before, text), things, ...(runs ? { runs: true } : {}) };
      emit(done);
      place.bench.tell(done);
      return kind;
    } finally {
      turn.written();
    }
  }

  async function write(call, input) {
    const checked = pathRule(input.path);
    if (!checked.ok) return { why: checked.why };
    if (typeof input.text !== "string") return { why: "text is missing: the whole file." };
    if (input.text.includes("\u0000")) return { why: "A file is text: no NUL." };
    const why = await mayWrite(input.path, Buffer.byteLength(input.text, "utf8"));
    if (why) return { why };
    const things = await thingsOf(input);
    if (!things.ok) return { why: things.why };
    const outside = await outsideLeave(input.path, things.things);
    if (outside) return { why: outside };
    const before = await current(input.path);
    if (before !== null) {
      const over = overWrite(input.path, before, "write");
      if (over) return { why: over };
    }
    const kind = await put(call, input.path, input.text, before, things.things, checked.runs);
    const read = numbered(input.text);
    const lines = lineCount(input.text);
    return { answer: `Wrote ${input.path}: ${lines} ${lines === 1 ? "line" : "lines"} (${kind === "new" ? "new" : "replaced"}).\n${read.body}` };
  }

  async function edit(call, input) {
    const checked = pathRule(input.path);
    if (!checked.ok) return { why: checked.why };
    if (typeof input.old !== "string" || input.old === "" || typeof input.new !== "string") return { why: "old and new are text; old is not empty." };
    const before = await current(input.path);
    if (before === null) return { why: `There is no file ${input.path}.` };
    const over = overWrite(input.path, before, "edit");
    if (over) return { why: over };
    const times = before.split(input.old).length - 1;
    if (times === 0) return { why: `"${input.old.slice(0, 80)}" is not in ${input.path}. Read the file again.` };
    if (times > 1) return { why: `"${input.old.slice(0, 80)}" is in ${input.path} ${times} times. Give more of the lines around it.` };
    const at = before.indexOf(input.old);
    const after = before.slice(0, at) + input.new + before.slice(at + input.old.length);
    if (after.includes("\u0000")) return { why: "A file is text: no NUL." };
    const why = await mayWrite(input.path, Buffer.byteLength(after, "utf8"));
    if (why) return { why };
    const things = await thingsOf(input);
    if (!things.ok) return { why: things.why };
    const outside = await outsideLeave(input.path, things.things);
    if (outside) return { why: outside };
    await put(call, input.path, after, before, things.things, checked.runs);
    const first = before.slice(0, at).split("\n").length;
    const last = first + Math.max(0, input.new.split("\n").length - 1);
    const read = numbered(after, first, last);
    return { answer: `Changed ${input.path}, lines ${read.from} to ${read.to}.\n${read.body}` };
  }

  async function move(call, input) {
    for (const path of [input.from, input.to]) {
      const checked = pathRule(path);
      if (!checked.ok) return { why: checked.why };
    }
    const why = await mayWrite(input.to, 0);
    if (why) return { why };
    const text = await current(input.from);
    if (text === null) return { why: `There is no file ${input.from}.` };
    const over = overWrite(input.from, text, "move");
    if (over) return { why: over };
    await turn.begin();
    turn.writing();
    turn.landed(call.id);
    try {
      await turn.touching([input.from, input.to]);
      await place.disk.move(input.from, input.to);
      site.moved(input.from, input.to);
      place.project.code.again?.();
      turn.wrote({ path: input.to, kind: "moved", from: input.from }, [], text);
      const done = { type: "file", op: "done", call: call.id, path: input.to, kind: "moved", from: input.from, lines: lineCount(text), hunks: [], things: [] };
      emit(done);
      place.bench.tell(done);
    } finally {
      turn.written();
    }
    return { answer: `Moved ${input.from} to ${input.to}.` };
  }

  async function remove(call, input) {
    const checked = pathRule(input.path);
    if (!checked.ok) return { why: checked.why };
    const why = await mayWrite(null, 0);
    if (why) return { why };
    const text = await current(input.path);
    if (text === null) return { why: `There is no file ${input.path}.` };
    const over = overWrite(input.path, text, "delete");
    if (over) return { why: over };
    await turn.begin();
    turn.writing();
    turn.landed(call.id);
    try {
      await turn.touching([input.path]);
      await place.disk.remove(input.path);
      site.moved(input.path, null);
      place.project.code.again?.();
      turn.wrote({ path: input.path, kind: "gone" }, [], null);
      const done = { type: "file", op: "done", call: call.id, path: input.path, kind: "gone", lines: 0, hunks: hunksOf(text, ""), things: [] };
      emit(done);
      place.bench.tell(done);
    } finally {
      turn.written();
    }
    return { answer: `Deleted ${input.path}. It is in the project's history.` };
  }

  /** The reading tools over the project's folder; none before there is one. */
  async function read(call, input) {
    if (!place) return answered(call, NO_FILES);
    const code = place.project.code;
    if (call.name === LIST) return answered(call, listing(await code.files(), typeof input.path === "string" ? input.path.trim() : ""));
    if (call.name === SEARCH) {
      if (typeof input.query !== "string" || input.query.trim() === "") return failed(call, "query is missing");
      const matches = await code.search(input.query, { under: typeof input.path === "string" ? input.path : "" });
      if (matches.length === 0) return answered(call, `Nothing in the project contains "${input.query}".`);
      return answered(call, matches.map((match) => `${match.path}:${match.line}: ${match.text}`).join("\n"));
    }
    if (typeof input.path !== "string") return failed(call, "path is missing");
    const text = await code.read(input.path);
    if (text === null) return failed(call, `There is no file "${input.path}". Use a path list_files shows.`);
    site.saw(input.path, text);
    const lines = numbered(text, Number.isInteger(input.start) ? input.start : 1, Number.isInteger(input.end) ? input.end : Infinity);
    const more = lines.to < lines.of && !Number.isInteger(input.end) ? ` More follows: read again from line ${lines.to + 1}.` : "";
    return answered(call, `${input.path}, lines ${lines.from} to ${lines.to} of ${lines.of}.${more}\n${lines.body}`);
  }

  /** A report's lines, checked: short lines in words she may be given. */
  function reportFrom(input) {
    const report = {};
    for (const key of ["see", "changed", "added", "left", "notChecked"]) {
      const value = input[key] ?? [];
      if (!Array.isArray(value) || value.length > REPORT_LINES_MAX || !value.every((line) => typeof line === "string" && line.trim() !== "" && line.length <= REPORT_LINE_MAX)) {
        return { why: `${key} is a list of at most ${REPORT_LINES_MAX} short lines.` };
      }
      if (!value.every(speakable)) return { why: "Write it as the person would say it: no number of seven digits or more, no path or slash, and no model's or company's name." };
      report[key] = value.map((line) => line.trim());
    }
    if (input.reads !== undefined) {
      const rows = input.reads;
      const field = (value) => typeof value === "string" && value.trim() !== "" && value.length <= READ_MAX && speakable(value);
      if (!Array.isArray(rows) || rows.length > REPORT_LINES_MAX || !rows.every((row) => row !== null && typeof row === "object" && field(row.where) && field(row.before) && field(row.after))) {
        return { why: `reads is a list of at most ${REPORT_LINES_MAX} rows {where, before, after}: a few words each, ${READ_MAX} characters at most, as the person would say them (no number of seven digits or more, no path or slash, no model's or company's name).` };
      }
      if (rows.some((row) => row.before.trim() === row.after.trim())) return { why: "A row of reads has before and after the same: it changed nothing people read." };
      report.reads = rows.map((row) => ({ where: row.where.trim(), before: row.before.trim(), after: row.after.trim() }));
    }
    if (input.need !== undefined) {
      if (typeof input.need !== "string" || input.need.trim() === "" || input.need.length > REPORT_LINE_MAX || !speakable(input.need)) return { why: "need is one short line in the person's words." };
      report.need = input.need.trim();
    }
    return { report };
  }

  /**
   * Run a call this module owns, or answer `null` for one it does not.
   *
   * @param {{id: string, name: string, input: unknown}} call
   * @returns {Promise<object|null>}
   */
  async function run(call) {
    const input = isObject(call.input) ? call.input : {};
    if (call.name === LIST || call.name === SEARCH || call.name === READ) return read(call, input);
    if (WRITING.includes(call.name)) {
      if (dropped.has(call.id)) {
        turn?.landed(call.id);
        return failed(call, dropped.get(call.id));
      }
      const holding = holdOf() ?? (!place || !turn ? HELD.start : null) ?? leaveOf(call.name);
      let outcome;
      try {
        if (holding) outcome = { why: holding };
        else if (call.name === WRITE_FILE) outcome = await write(call, input);
        else if (call.name === EDIT_FILE) outcome = await edit(call, input);
        else if (call.name === MOVE_FILE) outcome = await move(call, input);
        else outcome = await remove(call, input);
      } catch (error) {
        // Only the disk's and git's own sentences reach the model: anything else may hold a path of this computer.
        outcome = { why: error instanceof DiskError || error instanceof GitError ? error.message : "The write failed on this computer. End your turn, and say what was not written." };
      }
      tails.delete(call.id);
      if (outcome.why) {
        turn?.landed(call.id);
        emit({ type: "file", op: "failed", call: call.id, why: outcome.why });
        return failed(call, outcome.why);
      }
      return answered(call, outcome.answer);
    }
    if (call.name === REPORT) {
      if (!place) return failed(call, "There is nothing built to report yet.");
      const checked = reportFrom(input);
      if (checked.why) return failed(call, checked.why);
      // A report in a turn that may write nothing (a question) is shown, and closes nothing (`change.js`).
      if (!held) turn?.reported(checked.report);
      emit({ type: "report", ...checked.report });
      return answered(call, "The report is on the board.");
    }
    // The plan and what was settled, on a started project, are the project's (`change.js`), not the call's. A turn
    // held as a question, after a decision, or once stopped or held, changes neither; under the card Build it the
    // plan is still the person's to reshape before the build.
    const planHeld = held === "start" ? null : holdOf();
    if (place && planHeld && (call.name === PLAN || call.name === SETTLE)) return failed(call, planHeld);
    if (place && call.name === PLAN) {
      const plan = replan(call.input, await place.bench.plan());
      if (!plan.ok) return failed(call, plan.why);
      await place.bench.replan(plan.plan, emit);
      if (Array.isArray(input.settled)) place.record?.take({ type: "settled", lines: plan.plan.settled }, persona).catch(() => {});
      return answered(call, `The plan is the project's map now, with ${plan.plan.things.length} things.`);
    }
    if (place && call.name === SETTLE) {
      const plan = await place.bench.plan();
      if (typeof input.what !== "string" || input.what.trim() === "" || input.what.length > 80 || !speakable(input.what)) return failed(call, "what is one short line, 80 characters at most, in the person's words.");
      if (plan.settled.length >= 8) return failed(call, "8 settled lines at most.");
      await place.bench.replan({ ...plan, settled: [...plan.settled, input.what.trim()] }, emit);
      place.record?.take({ type: "settled", lines: [input.what.trim()], seen: input.seen !== false }, persona).catch(() => {});
      return answered(call, `On the plan's card: ${input.what.trim()}.`);
    }
    return null;
  }

  return { watch, run, holdOf };
}
