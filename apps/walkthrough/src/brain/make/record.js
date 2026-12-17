/**
 * A started project's record, kept in the server's data folder
 * (`records/<id>.json`), never in the project: what the steps do not hold.
 * The brief in the person's own words, each with the day it was said and the
 * words it replaced; the decisions answered, with who chose and the person's
 * own words for their choice; what she settled, and what overruled it;
 * what the person wants that cannot be built here. It is begun at the
 * go-ahead from what the call held, and written whenever one of its lines
 * changes. It is never rolled back: a going back takes the steps back, and
 * what the steps give (what was built, what waits for the person, where the
 * project stands, a cut waiting for an answer) is read from them, never
 * copied here.
 *
 * Its one owner is the project's place (`started.js`). The call's lines
 * reach it as facts (`take`) from the making thread's pending state and its
 * writing tools; a quote is checked against the call's talk there, before it
 * comes here, and is never checked again.
 */
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { keptWords } from "../../make/keeping.js";
import { NEXT_TIME, START_NOW } from "../../make/story.js";

/** The brief's kinds of which one line stands, a new one replacing it; the others gather. */
export const ONE_OF = Object.freeze(["what", "for", "limits", "next"]);
export const KINDS = Object.freeze([...ONE_OF, "later", "decided"]);
/** The most lines of a gathering kind, decisions and settled lines kept: the oldest go first. */
const GATHER_MAX = 8;
const DECISIONS_MAX = 24;
const SETTLED_MAX = 16;
/** The longest words a record keeps, by what they are, as the call's tools let them in (`pending.js`, `writing.js`). */
const QUOTE_MAX = 160;
const FIELD_MAX = 120;
const SETTLED_LINE_MAX = 80;
/**
 * The longest a call runs, with room: a step kept this long after a next line was said was made in a later call. A
 * call's runtime ends it at twenty minutes.
 */
const CALL_MS = 30 * 60_000;
/** The largest record file read: far past any a project keeps; a larger one is no record, and is moved aside. */
const FILE_MAX = 4 * 1024 * 1024;
/** How many needs of the steps the story says, the newest first. */
const WAITING_MAX = 3;
/** The kinds of step that wrote something of the project's. */
const BUILDS = new Set(["built", "change", "held", "cut"]);

/** Words as they are compared: small letters, no punctuation, one space between words. */
const plainOf = (text) =>
  String(text ?? "")
    .toLowerCase()
    .replace(/[‘’'`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const text = (value) => typeof value === "string" && value.trim() !== "";
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * @typedef {{kind: string, quote: string, said_at: number, quoted?: false, changed_from?: {quote: string, said_at: number}}} BriefLine
 *   `quoted: false`: a next line the server kept from the clock's decision, in the decision's words, not the person's
 * @typedef {{topic: string, options: string[], chosen: string, who: "you"|"sam", by?: string, how: "card"|"sentence", quote?: string, at: number, kept_at?: number}} Decided
 *   `by`: the persona who chose, when she chose
 * @typedef {{what: string, seen: boolean, by?: string, at: number|null, struck_at?: number, struck_by?: string}} Settled
 *   `by`: the persona of the call it was settled in; none for a line taken from a step
 * @typedef {{words: string, why: string, quoted: true, at: number}} Later
 * @typedef {{project: string, brief: BriefLine[], decisions: Decided[], settled: Settled[], later: Later[]}} Record
 *   `project`: the id of the project it is the record of
 *
 * @typedef {{type: "brief", kind: string, quote: string, strikes?: string, quoted?: false}
 *   | {type: "decision", decision: {topic: string, options: {name: string}[], chosen: number, who: "you"|"sam", quote?: string}, how?: "card"|"sentence", again?: boolean}
 *   | {type: "later", words: string, why: string}
 *   | {type: "settled", lines: string[], seen?: boolean}} Fact a line of the call the record keeps
 */

/** A record of the project `id` with nothing in it. */
const empty = (id) => ({ project: id, brief: [], decisions: [], settled: [], later: [] });

/** Words a record may hold: a string with something in it, `max` characters at most. */
const within = (value, max) => text(value) && value.length <= max;

/**
 * A record read from disk, with anything that is not as it is written here left out: lines of the wrong shape or
 * longer than the call's tools let in, and more lines than it keeps (the newest stand). Another project's record, or
 * one that says of no project, is none.
 *
 * @param {unknown} raw
 * @param {string} id the project it is read for
 * @returns {Record|null}
 */
function readBack(raw, id) {
  if (!isObject(raw) || raw.project !== id) return null;
  const list = (value, ok, max) => (Array.isArray(value) ? value.filter((one) => isObject(one) && ok(one)).slice(-max) : []);
  const optional = (value, max) => value === undefined || within(value, max);
  const brief = list(raw.brief, (one) => KINDS.includes(one.kind) && within(one.quote, QUOTE_MAX) && Number.isFinite(one.said_at) && (one.changed_from === undefined || (isObject(one.changed_from) && within(one.changed_from.quote, QUOTE_MAX))) && optional(one.strikes, SETTLED_LINE_MAX), Infinity);
  // One line of each kind that stands once (the newest), and the newest few of each kind that gathers.
  const kept = brief.filter((one, at) => (ONE_OF.includes(one.kind) ? !brief.slice(at + 1).some((later) => later.kind === one.kind) : brief.slice(at + 1).filter((later) => later.kind === one.kind).length < GATHER_MAX));
  return {
    project: id,
    brief: kept,
    decisions: list(raw.decisions, (one) => within(one.topic, FIELD_MAX) && within(one.chosen, FIELD_MAX) && (one.who === "you" || one.who === "sam") && Number.isFinite(one.at) && optional(one.quote, QUOTE_MAX) && optional(one.by, FIELD_MAX) && Array.isArray(one.options) && one.options.length <= 3 && one.options.every((name) => within(name, FIELD_MAX)), DECISIONS_MAX),
    settled: list(raw.settled, (one) => within(one.what, SETTLED_LINE_MAX) && optional(one.by, FIELD_MAX) && optional(one.struck_by, QUOTE_MAX), SETTLED_MAX),
    later: list(raw.later, (one) => within(one.words, QUOTE_MAX) && optional(one.why, FIELD_MAX), GATHER_MAX),
  };
}

/** Whether a decision is the clock's (Next time or Start now): its answer is a next line or a start, never a decision. */
export const isClock = (options) => options.length === 2 && options.every((option) => [NEXT_TIME, START_NOW].map(plainOf).includes(plainOf(option.name ?? option)));

/**
 * @param {object} options
 * @param {string} options.data the server's data folder
 * @param {string} options.id the project's id
 * @param {{last: () => Promise<import("./steps.js").Step|null>}} [options.steps] the project's steps: a record begun
 *   for a project that had none takes what its last step settled
 * @param {(record: Record) => void} [options.saved] told each time the record is on the disk
 * @param {() => number} [options.now]
 * @param {{error?: Function}} [options.log]
 */
export function createRecord({ data, id, steps = null, saved = () => {}, now = Date.now, log = console }) {
  const folder = join(data, "records");
  const file = join(folder, `${id}.json`);
  /** @type {Record|null|undefined} `undefined` until read, `null` for a project with no record */
  let record;
  /** A file was there that could not be read as this project's record: it is moved aside before one is written. */
  let unread = false;
  let loading = null;
  let saving = Promise.resolve();
  /** The facts are taken one at a time, in the order they came. */
  let taking = Promise.resolve();

  function load() {
    if (record !== undefined) return Promise.resolve(record);
    loading ??= stat(file)
      .then((info) => (info.isFile() && info.size <= FILE_MAX ? readFile(file, "utf8") : Promise.reject(new Error("not a record"))))
      .then(
        (body) => {
          try {
            record = readBack(JSON.parse(body), id);
          } catch {
            record = null;
          }
          unread = record === null;
          return record;
        },
        (error) => {
          record = null;
          // No file is no record; one that is there and cannot be read is kept aside, never written over.
          unread = error?.code !== "ENOENT";
          return record;
        },
      );
    return loading;
  }

  function save() {
    const body = `${JSON.stringify(record, null, 2)}\n`;
    const kept = structuredClone(record);
    saving = saving.then(async () => {
      try {
        await mkdir(folder, { recursive: true });
        // What could not be read is kept beside, never written over.
        if (unread && (await stat(file).catch(() => null))) await rename(file, `${file}.unread`);
        unread = false;
        const draft = `${file}.${process.pid}.draft`;
        await writeFile(draft, body);
        await rename(draft, file);
        saved(kept);
      } catch (error) {
        log?.error?.(`a project's record could not be kept on disk: ${error instanceof Error ? error.message : String(error)}`);
      }
    });
    return saving;
  }

  /** The record, begun now for a project that had none: with what its last step settled. */
  async function held() {
    const known = await load();
    if (known) return known;
    record = empty(id);
    const last = steps ? await steps.last().catch(() => null) : null;
    for (const what of last?.plan?.settled ?? []) if (text(what)) record.settled.push({ what, seen: true, at: null });
    return record;
  }

  /** One fact into the record, from a call with `persona`; whether it changed anything. */
  function apply(kept, fact, at, persona) {
    const by = text(persona) ? { by: persona.trim() } : {};
    if (fact.type === "brief") {
      if (!KINDS.includes(fact.kind) || !text(fact.quote)) return false;
      const quote = fact.quote.trim();
      const unquoted = { ...(fact.quoted === false ? { quoted: false } : {}), ...(fact.ended === true ? { ended: true } : {}) };
      if (ONE_OF.includes(fact.kind)) {
        const index = kept.brief.findIndex((line) => line.kind === fact.kind);
        const was = index === -1 ? null : kept.brief[index];
        if (was && plainOf(was.quote) === plainOf(quote) && (was.quoted !== false || fact.quoted === false)) return false;
        if (was) kept.brief.splice(index, 1);
        kept.brief.push({ kind: fact.kind, quote, said_at: at, ...unquoted, ...(was ? { changed_from: { quote: was.quote, said_at: was.said_at } } : {}) });
      } else {
        if (kept.brief.some((line) => line.kind === fact.kind && plainOf(line.quote) === plainOf(quote))) return false;
        kept.brief.push({ kind: fact.kind, quote, said_at: at });
        const of = kept.brief.filter((line) => line.kind === fact.kind);
        if (of.length > GATHER_MAX) kept.brief.splice(kept.brief.indexOf(of[0]), 1);
      }
      // A choice of the person's in a sentence overrules what she settled that it names.
      if (fact.kind === "decided" && text(fact.strikes)) {
        const struck = kept.settled.find((line) => !line.struck_at && plainOf(line.what) === plainOf(fact.strikes));
        if (struck) Object.assign(struck, { struck_at: at, struck_by: quote });
      }
      return true;
    }
    if (fact.type === "decision") {
      const { decision } = fact;
      if (!isObject(decision) || !text(decision.topic) || !Array.isArray(decision.options)) return false;
      // The clock's Next time keeps the wish as next at once, in the decision's words, whatever the model's turn
      // after it keeps (its own next line, in the person's words, replaces it).
      if (isClock(decision.options)) {
        const chosen = decision.options[decision.chosen - 1];
        return plainOf(chosen?.name ?? chosen) === plainOf(NEXT_TIME) && apply(kept, { type: "brief", kind: "next", quote: decision.topic, quoted: false }, at, persona);
      }
      const chosen = decision.options[decision.chosen - 1]?.name;
      if (!text(chosen)) return false;
      const one = {
        topic: decision.topic,
        options: decision.options.map((option) => option.name),
        chosen,
        who: decision.who === "sam" ? "sam" : "you",
        ...(decision.who === "sam" ? by : {}),
        how: fact.how === "sentence" ? "sentence" : "card",
        ...(decision.who !== "sam" && text(decision.quote) ? { quote: decision.quote.trim() } : {}),
        at,
      };
      // The last answer given again, to a decision the page had shown open again, replaces it.
      const last = kept.decisions[kept.decisions.length - 1];
      if (fact.again && last && plainOf(last.topic) === plainOf(one.topic)) kept.decisions.pop();
      kept.decisions.push(one);
      if (kept.decisions.length > DECISIONS_MAX) kept.decisions.shift();
      return true;
    }
    if (fact.type === "later") {
      if (!text(fact.words) || kept.later.some((line) => plainOf(line.words) === plainOf(fact.words))) return false;
      kept.later.push({ words: fact.words.trim(), why: text(fact.why) ? fact.why.trim() : "", quoted: true, at });
      if (kept.later.length > GATHER_MAX) kept.later.shift();
      return true;
    }
    if (fact.type === "settled") {
      // Settled lines only gather: a plan put again without one never takes it away unsaid.
      let added = false;
      for (const what of Array.isArray(fact.lines) ? fact.lines : []) {
        if (!text(what) || kept.settled.some((line) => !line.struck_at && plainOf(line.what) === plainOf(what))) continue;
        kept.settled.push({ what: what.trim(), seen: fact.seen !== false, ...by, at });
        added = true;
      }
      while (kept.settled.length > SETTLED_MAX) kept.settled.shift();
      return added;
    }
    return false;
  }

  return {
    /** @returns {Promise<Record|null>} the record with every line taken so far, or `null` for a project that has none */
    async read() {
      await taking;
      const known = await load();
      return known ? structuredClone(known) : null;
    },
    /**
     * Begin the record at the go-ahead, from what the call held before it (`pending.js` `state`).
     *
     * @param {{brief: {kind: string, quote: string}[], decisions: object[], settled: string[]}} state
     * @param {string} persona
     */
    async begin(state, persona) {
      await load();
      record = empty(id);
      const at = now();
      for (const line of state.brief ?? []) apply(record, { type: "brief", ...line }, at, persona);
      for (const decision of state.decisions ?? []) {
        apply(record, { type: "decision", decision, how: decision.how === "sentence" ? "sentence" : "card" }, at, persona);
        if (decision.notHere) apply(record, { type: "later", words: decision.notHere.word, why: decision.notHere.why }, at, persona);
      }
      apply(record, { type: "settled", lines: state.settled ?? [] }, at, persona);
      await save();
    },
    /**
     * Keep one line of the call: written at once when it changes anything.
     *
     * @param {Fact} fact
     * @param {string} [persona] the persona of the call it came from: who chose or settled the line
     * @returns {Promise<boolean>} whether the record changed
     */
    take(fact, persona) {
      const done = taking.then(async () => {
        const had = (await load()) !== null;
        const kept = await held();
        if (!apply(kept, fact, now(), persona)) {
          // A project with no record gets one only when a line of it changes.
          if (!had) record = null;
          return false;
        }
        await save();
        return true;
      });
      taking = done.catch(() => false);
      return done;
    },
    /**
     * "keep that": the newest line she chose when told to becomes the person's, quoted in the words it was said in
     * when they are one of the phrase's (`keptWords`); with other words, or none, it keeps no quote.
     *
     * @param {string} [said]
     * @returns {Promise<boolean>} whether one stood to keep
     */
    keep(said = "") {
      const done = taking.then(async () => {
        const kept = await load();
        const hers = kept ? [...kept.decisions].reverse().find((one) => one.who === "sam") : undefined;
        if (!hers) return false;
        const quote = keptWords(said);
        Object.assign(hers, { who: "you", kept_at: now(), ...(quote ? { quote } : {}) });
        delete hers.by;
        await save();
        return true;
      });
      taking = done.catch(() => false);
      return done;
    },
    /** Every write asked for so far, on the disk. */
    async settled() {
      await taking;
      await saving;
    },
  };
}

/**
 * The facts of a started project as they stand: its record joined with its steps.
 *
 * @param {{mark: {id: string, name: string}, record: ReturnType<typeof createRecord>, steps: {list: () => Promise<import("./steps.js").Step[]>}, bench?: {checked: boolean, plan: () => Promise<import("./plan.js").Plan>}}} place
 * @returns {Promise<import("../../make/story.js").Facts>}
 */
export async function factsFor(place) {
  const checked = place.bench?.checked ? await place.bench.plan() : null;
  return factsOf(await place.record.read(), await place.steps.list(), place.mark, checked);
}

/** A thing's name by its id, in the plan a step left. */
const namesOf = (step, ids) => ids.map((id) => step.plan?.things?.find((thing) => thing.id === id)?.name).filter(text);
/** The plan's things a step left in. */
const thingsIn = (step) => (step.plan?.things ?? []).filter((thing) => thing.state === "built" || thing.state === "missing").map((thing) => thing.name);

/**
 * Whether the made page, as it last checked the plan as it stands, drew what the person sees of it: `null` when it
 * has not checked it, or nothing the person sees is in.
 *
 * @param {import("./plan.js").Plan|null} plan
 * @returns {boolean|null}
 */
function shownOf(plan) {
  const seen = (plan?.things ?? []).filter((thing) => thing.area === "see" && (thing.state === "built" || thing.state === "missing"));
  return seen.length === 0 ? null : seen.some((thing) => thing.state === "built");
}

/**
 * The steps whose work the project has now, each step's as it was kept: a going back has the work of the step it
 * went to, and takes the rest out.
 *
 * @param {import("./steps.js").Step[]} steps the first first
 * @returns {import("./steps.js").Step[]} the last step's, the first first
 */
export function standingOf(steps) {
  const byN = new Map();
  let before = [];
  for (const step of steps) {
    const now = step.kind === "back" ? (step.back?.to ? (byN.get(step.back.to) ?? []) : []) : [...before, step];
    byN.set(step.n, now);
    before = now;
  }
  return before;
}

/**
 * What the board, her opening and the mirror are made of: the record joined with what the steps give. A project with
 * no record (started before there was one) has what its steps hold: what was built, what waits, and its plan's settled
 * and later lines, none in quotes.
 *
 * @param {Record|null} record
 * @param {import("./steps.js").Step[]} steps the first first
 * @param {{id: string, name: string}} project
 * @param {import("./plan.js").Plan|null} [checked] the project's plan as the made page last checked it, or `null` when
 *   it has not checked the plan as it stands
 * @returns {import("../../make/story.js").Facts}
 */
export function factsOf(record, steps, project, checked = null) {
  const last = steps[steps.length - 1] ?? null;
  const standing = standingOf(steps);
  const builds = standing.filter((step) => BUILDS.has(step.kind));
  // A first build says what it left in; a later change, only what it reached.
  const thingsOf = (step) => (builds[0] === step ? thingsIn(step) : namesOf(step, step.account?.reached ?? []));
  const brief = record?.brief ?? [];
  const standingLine = (kind) => {
    const line = brief.filter((one) => one.kind === kind).pop();
    return line ? { kind, quote: line.quote, at: line.said_at, ...(line.quoted === false ? { quoted: false } : {}), ...(line.ended === true ? { ended: true } : {}), ...(line.changed_from ? { was: { quote: line.changed_from.quote, at: line.changed_from.said_at } } : {}) } : null;
  };
  // A next line is acted on once a later call has changed the project: from then it is no longer offered as next.
  const wished = standingLine("next");
  const next = wished && !builds.some((step) => step.kind !== "built" && step.at > wished.at + CALL_MS) ? wished : null;
  const decided = [
    ...(record?.decisions ?? []).filter((one) => one.who === "you").map((one) => ({ topic: one.topic, chosen: one.chosen, ...(one.quote ? { quote: one.quote } : {}), at: one.kept_at ?? one.at, how: one.kept_at ? "keep" : one.how })),
    ...brief.filter((line) => line.kind === "decided").map((line) => ({ topic: null, chosen: line.quote, quote: line.quote, at: line.said_at, how: "sentence" })),
  ].sort((a, b) => a.at - b.at);
  const later = [];
  const seen = new Set(wished ? [plainOf(wished.quote)] : []);
  const add = (words, quoted, why = "") => {
    if (!text(words) || seen.has(plainOf(words))) return;
    seen.add(plainOf(words));
    later.push({ words: words.trim(), quoted, ...(why ? { why } : {}) });
  };
  for (const line of brief) if (line.kind === "later") add(line.quote, true);
  for (const line of record?.later ?? []) add(line.words, true, line.why);
  for (const words of last?.plan?.later ?? []) add(words, false);
  const cut = last?.kind === "cut" ? last : null;
  // A cut is of the first build while no step built or changed the project stands before it: a build cut, or held,
  // and cut again on carrying on, is still the build.
  const firstBuild = cut !== null && builds.every((step) => step === cut || step.kind === "cut" || step.kind === "held");
  return {
    project: { id: project.id, name: project.name, started: true },
    kept: record !== null,
    brief: ["what", "for", "limits"].map(standingLine).filter(Boolean),
    decided,
    chose: (record?.decisions ?? []).filter((one) => one.who === "sam").map((one) => ({ topic: one.topic, chosen: one.chosen, at: one.at, ...(text(one.by) ? { by: one.by } : {}) })),
    settled: record ? record.settled.filter((line) => !line.struck_at).map((line) => ({ what: line.what, at: line.at ?? null, ...(text(line.by) ? { by: line.by } : {}) })) : (last?.plan?.settled ?? []).filter(text).map((what) => ({ what, at: null })),
    built: builds.map((step) => ({ n: step.n, title: step.title, kind: step.kind, at: step.at, things: thingsOf(step) })),
    takenBack: steps.filter((step) => BUILDS.has(step.kind) && !standing.includes(step)).length,
    waiting: standing
      .filter((step) => text(step.report?.need))
      .slice(-WAITING_MAX)
      .reverse()
      .map((step) => ({ words: step.report.need.trim(), n: step.n, at: step.at })),
    later,
    next: next ? { words: next.quote, at: next.at, quoted: next.quoted !== false, ...(next.ended ? { ended: true } : {}) } : null,
    shown: shownOf(checked),
    cut: cut ? { n: cut.n, title: cut.title, first: firstBuild, in: firstBuild ? thingsIn(cut) : namesOf(cut, cut.account?.reached ?? []), notIn: firstBuild ? (cut.plan?.things ?? []).filter((thing) => thing.state === "planned").map((thing) => thing.name) : null } : null,
    at: last?.n ?? null,
  };
}
