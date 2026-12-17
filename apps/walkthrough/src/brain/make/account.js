/**
 * A change's own account, from what was written and what its card says:
 * which of the plan's things it reached, which of those nobody mentioned,
 * whether each line the model says people now read is really in what it
 * wrote, and how many changed lines no such line covers.
 *
 * - reached: the plan's things the change touched, as near as what was
 *   written shows it, and nothing it cannot show: in an HTML page, the
 *   innermost marked thing (`data-part`) around each line the change wrote
 *   or took out, in the page as the change left it (a line in no marked
 *   thing, like the page's head, reaches none); in any other file, the
 *   things the turn's writes of it named, else the one thing the file
 *   builds (`parts.js`), else none: a stylesheet, or a file that builds
 *   several things, names no thing by itself. A change that wrote
 *   stylesheets alone reaches the thing the person picked, when they picked
 *   one. A thing the turn dropped from the plan still counts.
 * - notSaid: of those, the ones said nowhere. A thing is said when it is
 *   the part the person picked on the made page, when the turn added it to
 *   the plan, when a found row of reads stands in it, or when it is named in
 *   the person's words in the turn or on the change's own card: a row's
 *   `where`, or the report's `changed` or `added` (never `left`, which says
 *   what was not changed, nor `see`, which says what the person looks at and
 *   names everything). A thing is named by a word that sets it apart: a
 *   counted word of its name or id (as the turn found them: a rename in the
 *   turn clears nothing) that no other thing of the plan and not the
 *   project's own name shares ("maths" names "Tide maths" in a tide
 *   project, "tide" does not); a thing all of whose counted words are shared
 *   is named only when all of them stand. A word counts when it has three
 *   letters or more and is not one of the small words that name no thing
 *   ("the", "this", "one", "your"…; on the card's lines "page" too); case
 *   aside, and a plural "s" on a word of five letters or more. A turn that
 *   was the page's go-ahead or carry-on asked for the plan: nothing is not
 *   said.
 * - reads: each `{where, before, after}` of the report (a found row with the
 *   `part` it stands in, as `reached` reads a line, or `null`), `ok` when it
 *   is found in a pair of one hunk (`reading.js`): a line it took out and the
 *   line it put in its place, or the hunk whole when it put in more lines or
 *   fewer than it took out; a hunk whole too large to read is read line by
 *   line. Read as whole words of the text people read (`readable.js`); a
 *   script's string that is not the page's workings is read as text whether
 *   or not it is ever shown, so `ok` says the words were changed in what was
 *   written, and cannot say that they show. A row the page puts together
 *   from words the change wrote apart is not found word for word. `where` is the model's word: `ok` does not vouch for it.
 *   A row not found is kept, not ok; one whose sides stand in a pair left
 *   unread (past a bound of `reading.js`, or past `CHANGE_MAX` for the whole
 *   change) is `unread`: not checked, not shown as not found.
 * - also: the changed lines no row covers, by the parts of their file. A
 *   hunk's changed lines are those it put in, or, when it put in none, those
 *   it took out; a line is covered only when its own pair (or its hunk
 *   whole) is covered: read with the rows, no word of it is left
 *   unaccounted. In a hunk read whole where a row was found, only the lines
 *   holding a word left unaccounted count. A pair not read is covered by no
 *   row.
 *
 * Bounded before the work is done: each file is read through once to know
 * where each of its hunks starts, a page's marked things once, each hunk's
 * lines once, and a pair's reading is reckoned before anything is built for
 * it (`reading.js`), a pair refused charged to the change's bound like one
 * read. Its steps are counted in `meter`, and stay under `stepsMost` of the
 * change's signs; past the bound, rows are "not checked", never found.
 *
 * Pure.
 */
import { partsOf } from "./parts.js";
import { kindOf, plain, split, statesAt, tokens, wordsIn } from "./readable.js";
import { CHANGE_MAX, WORK_MAX, readPair, worded } from "./reading.js";

export { plain };

/**
 * @typedef {{where: string, before: string, after: string}} Read a line the model says people read, changed
 * @typedef {{reached: string[], notSaid: string[], reads: (Read & {ok: boolean, unread?: true, part?: string|null})[], also: {part: string|null, parts: string[], lines: number}[]}} Account
 * @typedef {{words: string[], pick: string|null, whole: boolean}} Asked what the turn was asked: the person's
 *   words, the part they picked, and whether it was the page's go-ahead or carry-on (the whole plan)
 */

/** An account of nothing: a change that kept no files. */
export const EMPTY = Object.freeze({ reached: Object.freeze([]), notSaid: Object.freeze([]), reads: Object.freeze([]), also: Object.freeze([]) });

/** The most steps looking for a row's sides in the pairs left unread may take. */
const HOLDS_MAX = 500_000;

/**
 * The most steps an account of a change takes, by the signs of its files' texts and of its hunks' lines (see the
 * file's head): each sign is read a few times, and the reading of pairs stops at its bound.
 *
 * @param {number} signs
 */
export const stepsMost = (signs) => CHANGE_MAX + WORK_MAX + HOLDS_MAX + 6 * signs;

/** Small words that name no thing: a name's word among them never counts ("The page" is not named by every "the"). */
const EMPTY_WORDS = new Set(["the", "and", "for", "with", "this", "that", "these", "those", "from", "into", "onto", "its", "all", "any", "are", "was", "were", "has", "have", "our", "your", "you", "not", "but", "per", "via", "one"]);
/** On the card's own lines, "page" too: nearly every card says the page, and it names no one thing there. */
const CARD_WORDS = new Set([...EMPTY_WORDS, "page"]);

/**
 * The words of `text` a thing may be named by: three letters or more, not a small word, and a plural "s" aside on a
 * word of five letters or more ("tides" is "tide"; "this" and "news" stay as they are).
 */
const wordsOf = (text, small = EMPTY_WORDS) =>
  split(String(text))
    .filter((word) => [...word].length >= 3 && !small.has(word))
    .map((word) => ([...word].length > 4 && word.endsWith("s") ? word.slice(0, -1) : word))
    .filter((word) => !small.has(word));

/**
 * The words each thing is named by: a counted word of its name or id that no other thing and not the project's own
 * name shares sets it apart, and any one of those names it; a thing all of whose counted words are shared is named
 * only when all of them stand.
 *
 * @param {{id: string, name: string}[]} things
 * @param {string} project the project's own name
 * @returns {Map<string, {apart: string[], all: string[]}>}
 */
function namingOf(things, project) {
  const counted = new Map(things.map((thing) => [thing.id, [...new Set([...wordsOf(thing.name), ...wordsOf(thing.id)])]]));
  const own = new Set(wordsOf(project));
  const naming = new Map();
  for (const thing of things) {
    const all = counted.get(thing.id);
    const apart = all.filter((word) => !own.has(word) && !things.some((other) => other.id !== thing.id && counted.get(other.id).includes(word)));
    naming.set(thing.id, { apart, all });
  }
  return naming;
}

/** Whether `said` names a thing by its words (`namingOf`). */
function names({ apart, all }, said) {
  if (apart.length > 0) return apart.some((word) => said.has(word));
  return all.length > 0 && all.every((word) => said.has(word));
}

/**
 * The lines of the change's own card that may name a thing: the report's `changed` and `added`, never `left` (what was
 * not changed) nor `see` (what the person looks at, which names everything).
 */
const cardLines = (report) => ["changed", "added"].flatMap((key) => (Array.isArray(report?.[key]) ? report[key].filter((line) => typeof line === "string") : []));

/**
 * @param {object} change
 * @param {(import("./git.js").Changed)[]} change.files the change's files, each hunk with its lines (`git.diff`
 *   with `lines`)
 * @param {import("./parts.js").Parts} change.partsBefore
 * @param {import("./parts.js").Parts} change.partsAfter
 * @param {import("./plan.js").Plan} change.planBefore
 * @param {import("./plan.js").Plan} change.planAfter
 * @param {Asked|null} change.asked
 * @param {Read[]} [change.reads] the report's
 * @param {{see?: string[], changed?: string[], added?: string[]}|null} [change.report] the report as given: the card's
 *   lines that may name a thing
 * @param {Record<string, string|null>} [change.texts] the HTML pages and scripts as the change left them
 * @param {Record<string, string[]>} [change.named] the things the turn's writes of each file named
 * @param {import("./readable.js").Meter} [change.meter] counts the account's steps of work (see the file's head)
 * @param {string} [change.project] the project's own name: its words set no thing apart
 * @returns {Account}
 */
export function accountOf({ files, partsBefore, partsAfter, planBefore, planAfter, asked, reads = [], report = null, texts = {}, named = {}, meter = { steps: 0 }, project = "" }) {
  /** Each page's marked things, read once. */
  const marked = new Map();
  const spansOf = (path) => {
    if (!marked.has(path)) marked.set(path, typeof texts[path] === "string" ? innermost(texts[path], meter) : null);
    return marked.get(path);
  };
  // A thing as the turn found it: a rename or a drop in the turn clears nothing and hides no file.
  const things = [...planBefore.things, ...planAfter.things.filter((thing) => !planBefore.things.some((one) => one.id === thing.id))];
  const all = { things };
  const known = new Set(things.map((thing) => thing.id));
  const touched = new Set();
  const partsOfFile = new Map();
  for (const file of files) {
    const ids = new Set([...partsOf(partsAfter, file.path, all), ...partsOf(partsBefore, file.path, all), ...(file.from ? partsOf(partsBefore, file.from, all) : [])]);
    partsOfFile.set(file, things.filter((thing) => ids.has(thing.id)).map((thing) => thing.id));
    for (const id of reachedIn(file, [...ids], spansOf(file.path), named[file.path] ?? [])) if (known.has(id)) touched.add(id);
  }
  // A change that wrote stylesheets alone, with a thing picked: the picked thing is the part it reached.
  if (files.length > 0 && files.every((file) => /\.css$/i.test(file.path)) && asked?.pick && known.has(asked.pick)) touched.add(asked.pick);
  const reached = things.filter((thing) => touched.has(thing.id)).map((thing) => thing.id);

  const hunks = files.flatMap((file) => {
    const states = statesOf(file, texts[file.path], meter);
    return file.hunks.map((hunk) => {
      const from = states.get(placeOfHunk(hunk)) ?? null;
      return { file, start: hunk.start ?? 1, out: wordsIn(file.path, hunk.out ?? [], from, meter), in: wordsIn(file.path, hunk.in ?? [], from, meter) };
    });
  });
  const given = (Array.isArray(reads) ? reads : []).map((row) => ({ where: String(row?.where ?? ""), before: String(row?.before ?? ""), after: String(row?.after ?? "") }));
  const rows = given.map((row) => ({ before: tokens(row.before), after: tokens(row.after) }));
  /** Where each row was first found, in the hunks' order: its hunk, and the line of it the row stands in. */
  const found = new Map();
  /** Each hunk's changed lines no row covers, by their place among its changed lines. */
  const uncovered = hunks.map(() => new Set());
  /** The pairs left unread, past a bound. */
  const unread = [];
  let budget = CHANGE_MAX;
  for (const [at, hunk] of hunks.entries()) {
    const pairs = pairsOf(hunk);
    while (pairs.length > 0) {
      const pair = pairs.shift();
      const read = readPair(pair.out, pair.in, rows, { most: budget });
      // What a pair took is charged whether it was read or not: a pair refused still cost its words.
      budget -= read.work;
      meter.steps += read.work;
      if (read.least === null) {
        // A hunk read whole that is too large is read line by line; a line too large, or past the change's bound, is not read.
        if (pair.whole && hunk.out.length + hunk.in.length > 1) pairs.unshift(...linesOf(hunk));
        else {
          unread.push(pair);
          for (const line of pair.lines) uncovered[at].add(line);
        }
        continue;
      }
      for (const one of read.found) if (!found.has(one.row)) found.set(one.row, { at, line: pair.lineAt(placeOf(one, rows)) });
      if (read.covered) continue;
      if (read.found.length === 0) for (const line of pair.lines) uncovered[at].add(line);
      else for (const step of read.loose) uncovered[at].add(pair.lineOf(step));
    }
  }
  // Looking for a row's sides in the pairs left unread is bounded too: past it, a row not found may be there.
  let looking = HOLDS_MAX;
  const holds = (line, words) => {
    if (looking <= 0) return true;
    const cost = line.length * words.length;
    looking -= cost;
    meter.steps += cost;
    return words.length > 0 && line.some((_, at) => at + words.length <= line.length && words.every((word, index) => line[at + index] === word));
  };
  const checked = given.map((row, index) => {
    const where = found.get(index);
    if (!where) {
      // Not read: its sides stand in a pair left unread, so it may be there.
      const maybe = worded(rows[index].before) && worded(rows[index].after) && unread.some((pair) => holds(pair.out, rows[index].before) && holds(pair.in, rows[index].after));
      return { ...row, ok: false, ...(maybe ? { unread: true } : {}) };
    }
    // Where it was found, as the plan's thing around it: the board looks for its words there alone.
    const hunk = hunks[where.at];
    const line = Math.max(1, hunk.start) + where.line;
    return { ...row, ok: true, part: partAt(hunk.file, line, spansOf(hunk.file.path), named[hunk.file.path] ?? [], partsOfFile.get(hunk.file)) };
  });

  const groups = new Map();
  for (const [at, hunk] of hunks.entries()) {
    const left = uncovered[at].size;
    if (left === 0) continue;
    const parts = partsOfFile.get(hunk.file);
    const key = parts.join(" ");
    const group = groups.get(key) ?? { part: parts.length === 1 ? parts[0] : null, parts: [...parts], lines: 0 };
    group.lines += left;
    groups.set(key, group);
  }
  // Said: picked, added, found by a row, or named by the person's words or the card's own.
  const added = new Set(planAfter.things.filter((thing) => !planBefore.things.some((one) => one.id === thing.id)).map((thing) => thing.id));
  const said = new Set((asked?.words ?? []).flatMap((line) => wordsOf(line)));
  const told = new Set([...given.flatMap((row) => wordsOf(row.where)), ...cardLines(report).flatMap((line) => wordsOf(line, CARD_WORDS))]);
  const rowed = new Set(checked.filter((row) => row.ok && row.part).map((row) => row.part));
  const naming = namingOf(things, project);
  const notSaid = asked?.whole
    ? []
    : reached.filter((id) => {
        if (added.has(id) || id === asked?.pick || rowed.has(id)) return false;
        return !names(naming.get(id), said) && !names(naming.get(id), told);
      });
  return { reached, notSaid, reads: checked, also: [...groups.values()] };
}

/**
 * The things one file of a change reached, as near as what was written shows it (see `reached` above).
 *
 * @param {import("./git.js").Changed} file
 * @param {string[]} parts the things the file builds, before the change or after it
 * @param {((line: number) => string|null)|null} inner the innermost marked thing of each line of the page as the change
 *   left it (`innermost`), or `null` for a file that is no page or whose text is not known
 * @param {string[]} named the things the turn's writes of it named
 */
function reachedIn(file, parts, inner, named) {
  if (/\.html?$/i.test(file.path) && inner?.any) {
    const ids = new Set();
    for (const hunk of file.hunks ?? []) {
      const first = Math.max(1, hunk.start);
      const last = Math.min(first + Math.max(1, hunk.count) - 1, inner.lines);
      for (let line = first; line <= last; line += 1) {
        const id = inner(line);
        if (id) ids.add(id);
      }
    }
    return [...ids];
  }
  if (named.length > 0) return named;
  return parts.length === 1 && !/\.css$/i.test(file.path) ? parts : [];
}

/** The plan's thing a row of reads was found in: the marked thing around its line in a page, else as `reachedIn` says. */
function partAt(file, line, inner, named, parts) {
  if (/\.html?$/i.test(file.path) && inner?.any) {
    const id = inner(line);
    if (id) return id;
  }
  const ids = reachedIn({ ...file, hunks: [] }, parts, null, named);
  return ids.length === 1 ? ids[0] : null;
}

/**
 * The innermost marked thing of each line of a page (`markedSpans`), read once: the one that starts last and, of
 * those, ends first. A function of a line (from 1) that also says whether the page marks any thing and how many lines
 * it has.
 *
 * @param {string} text
 * @param {import("./readable.js").Meter} meter
 * @returns {((line: number) => string|null) & {any: boolean, lines: number}}
 */
function innermost(text, meter) {
  const spans = markedSpans(text, meter);
  let lines = 1;
  for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", at + 1)) lines += 1;
  const ids = new Array(lines + 1).fill(null);
  // Marked things nest, as their tags do: going down the lines, the one open last that has not ended is the innermost.
  const order = [...spans].sort((a, b) => a.from - b.from || b.to - a.to);
  const open = [];
  let next = 0;
  for (let line = 1; line <= lines; line += 1) {
    while (next < order.length && order[next].from === line) open.push(order[next++]);
    while (open.length > 0 && open[open.length - 1].to < line) open.pop();
    ids[line] = open.length > 0 ? open[open.length - 1].id : null;
  }
  meter.steps += lines + spans.length;
  return Object.assign((line) => ids[line] ?? null, { any: spans.length > 0, lines });
}

/** Elements that have no end tag. */
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
/** Elements whose text is not markup. */
const RAW = new Set(["script", "style", "textarea", "title"]);

/**
 * Each element of an HTML page marked as a thing of the plan (`data-part`), by the lines it spans, from its start tag
 * to its end tag (or the page's end, for one never closed). Read by tags alone: an end tag closes the nearest open
 * element of its name, and those opened inside it.
 *
 * @param {string} text
 * @param {import("./readable.js").Meter} [meter] counts each sign and each tag read
 * @returns {{id: string, from: number, to: number}[]}
 */
export function markedSpans(text, meter = { steps: 0 }) {
  const source = String(text);
  // Where each line starts, found once: a sign's line is found among them by halves.
  const starts = [0];
  for (let at = source.indexOf("\n"); at !== -1; at = source.indexOf("\n", at + 1)) starts.push(at + 1);
  const lineAt = (index) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (starts[middle] <= index) low = middle;
      else high = middle - 1;
    }
    return low + 1;
  };
  meter.steps += source.length;
  const spans = [];
  const open = [];
  /** How many elements of each name are open: an end tag of a name none is open of is passed over at once. */
  const opened = new Map();
  const tag = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  for (let match = tag.exec(source); match; match = tag.exec(source)) {
    meter.steps += 1;
    if (!match[2]) continue;
    const name = match[2].toLowerCase();
    if (match[1]) {
      if (!opened.get(name)) continue;
      let at = open.length - 1;
      while (open[at].name !== name) at -= 1;
      meter.steps += open.length - at;
      const to = lineAt(match.index);
      for (const one of open.splice(at)) {
        opened.set(one.name, opened.get(one.name) - 1);
        if (one.id) spans.push({ id: one.id, from: one.from, to });
      }
      continue;
    }
    const id = /\sdata-part\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(match[3]);
    const one = { name, id: id ? (id[1] ?? id[2] ?? id[3]) : null, from: lineAt(match.index) };
    if (VOID.has(name) || /\/\s*$/.test(match[3])) {
      if (one.id) spans.push({ id: one.id, from: one.from, to: lineAt(match.index + match[0].length) });
      continue;
    }
    open.push(one);
    opened.set(name, (opened.get(name) ?? 0) + 1);
    // A script's or a style's text is not markup: what stands in it is skipped to its end tag.
    if (RAW.has(name)) {
      const ending = new RegExp(`</${name}`, "gi");
      ending.lastIndex = tag.lastIndex;
      const end = ending.exec(source);
      tag.lastIndex = end ? end.index : source.length;
    }
  }
  const last = lineAt(source.length);
  for (const one of open) if (one.id) spans.push({ id: one.id, from: one.from, to: last });
  return spans;
}

/**
 * Where each hunk of a file is read from (`statesAt`), the file as the change left it read through once: a hunk inside a
 * template, a comment, a tag or a page's script or style is read on from there. None when the text is not known. A
 * hunk's lines taken out are read from the same place: a change elsewhere in the file may differ.
 */
function statesOf(file, text, meter) {
  if (kindOf(file.path) === "style" || typeof text !== "string") return new Map();
  return statesAt(file.path, text, (file.hunks ?? []).filter((hunk) => Number.isInteger(hunk.start)).map(placeOfHunk), meter);
}

/** How many of the file's lines stand before a hunk: a hunk that put nothing in stands after its line. */
const placeOfHunk = (hunk) => Math.max(0, hunk.count === 0 ? hunk.start : hunk.start - 1);

/** The place in the new words a found row stands at, in the reading that found it. */
function placeOf(one, rows) {
  let y = 0;
  for (const step of one.reading) {
    if ("row" in step && step.row === one.row) return y;
    if ("keep" in step || "add" in step) y += 1;
    else if ("row" in step) y += rows[step.row].after.length;
  }
  return y;
}

/**
 * @typedef {{out: string[], in: string[], whole: boolean, lines: number[], lineOf: (step: import("./reading.js").Loose) => number, lineAt: (y: number) => number}} Pair
 *   two runs of words read against each other, with the hunk's changed lines they span (by their place among them),
 *   the line an unaccounted step stands in, and the line a place in the new words stands in
 */

/**
 * A hunk's lines in pairs, as a person reads a change line by line, each the words of a line it took out and of the
 * one it put in its place; when it took out as many lines as it put in, else one pair of the hunk whole. A hunk's
 * changed lines are those it put in, or, when it put in none, those it took out.
 *
 * @returns {Pair[]}
 */
function pairsOf(hunk) {
  if (hunk.out.length === hunk.in.length) return hunk.out.map((out, index) => single(out, hunk.in[index], index));
  const newer = hunk.in.length > 0;
  const outLine = hunk.out.flatMap((words, index) => words.map(() => index));
  const inLine = hunk.in.flatMap((words, index) => words.map(() => index));
  const out = hunk.out.flat();
  const put = hunk.in.flat();
  const counted = (newer ? hunk.in : hunk.out).map((_, index) => index);
  const lineAt = (y) => (put.length > 0 ? inLine[Math.min(y, put.length - 1)] : 0);
  return [{ out, in: put, whole: true, lines: counted, lineAt, lineOf: (step) => (newer ? lineAt(step.y) : outLine[Math.min(step.x, out.length - 1)]) }];
}

/** One line against one other, `line` its place among the hunk's changed lines. */
const single = (out, put, line) => ({ out, in: put, whole: false, lines: [line], lineAt: () => line, lineOf: () => line });

/**
 * A hunk too large to read whole, read line by line: the shorter side's lines against the longer's in order, with the
 * longer's extra lines together at the one place where the lines paired share the most words, each extra line read
 * against nothing.
 *
 * @returns {Pair[]}
 */
function linesOf(hunk) {
  const newer = hunk.in.length > 0;
  const longer = hunk.in.length > hunk.out.length ? hunk.in : hunk.out;
  const shorter = longer === hunk.in ? hunk.out : hunk.in;
  const gap = longer.length - shorter.length;
  const shared = (a, b) => {
    const there = new Set(b);
    return a.filter((word) => there.has(word)).length;
  };
  // The extra lines stand before the shorter side's line `k`: score each k by the words the paired lines share.
  const ahead = [0];
  for (let i = 0; i < shorter.length; i += 1) ahead.push(ahead[i] + shared(shorter[i], longer[i]));
  const behind = new Array(shorter.length + 1).fill(0);
  for (let i = shorter.length - 1; i >= 0; i -= 1) behind[i] = behind[i + 1] + shared(shorter[i], longer[i + gap]);
  let best = shorter.length;
  for (let k = shorter.length; k >= 0; k -= 1) if (ahead[k] + behind[k] > ahead[best] + behind[best]) best = k;
  const pairs = [];
  // A changed line is a new line when the hunk put any in: an old line read against nothing counts at its neighbour.
  const near = (index) => Math.min(index, Math.max(0, (newer ? hunk.in : hunk.out).length - 1));
  for (let i = 0; i < longer.length; i += 1) {
    const s = i < best ? i : i >= best + gap ? i - gap : -1;
    const longIn = longer === hunk.in;
    const out = longIn ? (s === -1 ? [] : shorter[s]) : longer[i];
    const put = longIn ? longer[i] : s === -1 ? [] : shorter[s];
    const line = longIn || !newer ? i : near(s === -1 ? best : s);
    pairs.push(single(out, put, line));
  }
  return pairs;
}
