/**
 * One started project's bench: the one making turn at work on it, the
 * change that turn writes, and how the change ends; the project's plan as it
 * stands; and the tabs that follow the project.
 *
 * One making turn works on a project at a time, from its start to its end,
 * whatever thread it is of: a second waits, and its stream says so. A change
 * is all that turn writes. It begins at the turn's first write: edits found
 * in the folder that nobody made here become a step of their own first, and
 * the step the change begins from is its base. It ends where the turn ends,
 * however it ends:
 *
 * - written: the turn ended of itself; what it wrote is one step, titled
 *   from the person's words
 * - held: the person said wait; the file being written was finished and the
 *   turn ended there; what is written is a step, "Held"
 * - cut: the turn was let go of (the call ended, the page went), ran out of
 *   time or failed; what finished is a step, "Cut off"
 * - stopped: the person said stop; every file the turn touched is put back as
 *   the base had it, and no step is left. A file the person changed by hand
 *   after the turn wrote it is theirs: it is left as they left it, and kept
 *   as a step "Your own edits"
 * - declined: the model's safeguards declined the turn, which leaves nothing
 *   in the model's history; its files are put back too, and no step is left
 *
 * A turn that writes nothing begins no change and keeps no step, but one: on a
 * project whose last step is held, a turn that may write and ends of itself
 * closes the build, as a step "built" with no files, the plan as it stands
 * and the model's report if it gave one (a held build whose every thing was
 * in already: nothing more is coming, whether or not the model said so).
 *
 * A note in the data folder says a change is open, with every path the
 * turn is about to touch and every draft being written, before each is.
 * A change whose end could not be kept (a full disk, a failed commit) leaves
 * its note with the step it would have been; a server that dies in one leaves
 * it as it stood. The note is taken up before the next change begins, or as
 * the server starts again: its drafts swept, and its paths, those alone, kept
 * as the step it names or as "Cut off". Each step keeps the plan as it left
 * it (`steps.js`), and which of its things each file builds (`parts.js`); a
 * step that wrote keeps its account (`account.js`).
 *
 * A going back (`back.js`) holds the bench as a turn does: it is a new step
 * whose files, plan and parts are those of the step gone back to, made only
 * while no turn is at work, after the person's own edits are kept. One its
 * server could not finish is kept as that step before the next turn begins.
 * The bench is held from the moment it is given, before anything is awaited.
 */
import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { listable } from "../workspace.js";
import { EMPTY as NO_ACCOUNT, accountOf } from "./account.js";
import { titleOf, wayBack } from "./back.js";
import { kindOf } from "./readable.js";
import { GitError } from "./git.js";
import { afterWrite, partsFrom } from "./parts.js";
import { pathRule } from "./paths.js";
import { building, checked, kept, planOf } from "./plan.js";
import { SERVER_CUT } from "../../make/words.js";
import { finishes } from "./title.js";

/** How a change ended. */
export const ENDS = Object.freeze(["written", "held", "cut", "stopped", "declined"]);

/**
 * What a change touched, with one more file of it: each path as it stands now, with what the base had there. A
 * file made in the change stays new however often it is written or moved; one made and taken away again is
 * nothing; one moved is moved from where the base had it.
 *
 * @param {Map<string, import("./steps.js").Touched>} files by the path each stands at now
 * @param {import("./steps.js").Touched} file
 */
export function touch(files, file) {
  const was = files.get(file.from ?? file.path);
  if (file.kind === "moved") {
    files.delete(file.from);
    if (was?.kind === "new") files.set(file.path, { path: file.path, kind: "new" });
    else files.set(file.path, { path: file.path, kind: "moved", from: was?.kind === "moved" ? was.from : file.from });
    return;
  }
  if (file.kind === "gone") {
    files.delete(file.path);
    if (was?.kind === "new") return;
    if (was?.kind === "moved") files.set(was.from, { path: was.from, kind: "gone" });
    else files.set(file.path, { path: file.path, kind: "gone" });
    return;
  }
  // Written: new where the base had nothing, changed where it had the file.
  if (was?.kind === "new" || was?.kind === "moved") return;
  files.set(file.path, { path: file.path, kind: was?.kind === "gone" ? "changed" : file.kind });
}

/** The paths a change's files name, where they stand now and where the base had them. */
const pathsOf = (files) => [...files.values()].flatMap((file) => (file.from ? [file.from, file.path] : [file.path]));

/** The hash a file's bytes are known by, as `site.js` knows a text. */
const hashOf = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** How much of a file's start is looked at for a NUL: a file that has one is no text. */
const HEAD_BYTES = 8_000;

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/** A turn's hold on the bench from the moment it is given the bench until the turn stands: nothing else comes in. */
const claim = () => ({ thread: null, stopping: false, holding: false, ended: null });

/** What a going back that keeps the person's own edits first says it did with them, after what it took or brought back. */
const OVER_EDITS = Object.freeze({ undo: ", and your own edits", bring: ", in place of your own edits" });

/** A step's files as git read them back, without their lines. */
const touchedOf = (changed) => changed.map(({ path, kind, from }) => (from ? { path, kind, from } : { path, kind }));

/**
 * @typedef {object} Turn the making turn at work on the project
 * @property {string} thread
 * @property {boolean} stopping the person said stop
 * @property {boolean} holding the person said wait
 * @property {(event: object) => void} emit what the turn's own stream is told
 * @property {() => Promise<void>} begin the turn is about to write: the change begins, once
 * @property {(call: string) => void} arriving a write's input began to arrive
 * @property {(call: string) => void} landed a write's input arrived whole, or was dropped
 * @property {(paths: string[]) => Promise<void>} touching the change is about to touch `paths`: its note names them
 * @property {{open: (path: string) => Promise<void>, close: (path: string) => Promise<void>}} draft a draft is about
 *   to be written at `path`, or is gone (renamed into place or taken away): its note names it while it stands
 * @property {() => void} writing a write is being run
 * @property {(file: import("./steps.js").Touched, things: string[], text: string|null) => void} wrote a write is on
 *   the disk, and `text` is what now stands at its path (`null` for a file taken away)
 * @property {() => void} written the write that was being run is over, on the disk or not
 * @property {(report: object) => void} reported
 * @property {number} files how many files the change has touched
 * @property {(path: string) => boolean} touches whether the change has touched `path`
 * @property {() => void} abort ends the turn now
 * @property {() => void} holdNow ends the turn now if a hold was asked and no write is at work or arriving
 * @property {(how: {how: "written"|"held"|"cut"|"stopped"|"declined", title: string, why?: string, asked?: import("./account.js").Asked}) => Promise<object|null>} end
 *   `asked`: what the turn was asked, for the change's account
 */

/**
 * @param {object} options
 * @param {{id: string, name: string, path: string}} options.project
 * @param {string} options.data the server's data folder
 * @param {ReturnType<import("./git.js").createGit>} options.git
 * @param {ReturnType<import("./disk.js").createDisk>} options.disk
 * @param {ReturnType<import("./steps.js").createSteps>} options.steps
 * @param {() => number} [options.now]
 * @param {{error?: Function}} [options.log]
 */
export function createBench({ project, data, git, disk, steps, now = Date.now, log = console }) {
  const noteFile = join(data, "changes", `${project.id}.json`);
  /** @type {import("./plan.js").Plan|null} */
  let plan = null;
  /** Which of the plan's things each file builds, as the project stands (`parts.js`). */
  let parts = {};
  /** How many times the project has gone back while the server runs: what a thread read before is stale. */
  let era = 0;
  /** Whether the made page's check judged the plan since it last changed. */
  let checkedPlan = false;
  /** @type {Turn|null} */
  let turn = null;
  /** Turns waiting for the bench, in the order they came. */
  const waiting = [];
  /** The tabs that follow the project. */
  const watchers = new Set();

  /** Tell every tab that follows the project. */
  function tell(event) {
    for (const watcher of watchers) {
      try {
        watcher(event);
      } catch {
        // A tab that went away is dropped by its own stream.
      }
    }
  }

  async function ready() {
    if (plan === null) {
      const last = await steps.last();
      plan = last?.plan ?? planOf(null);
      parts = partsFrom(last?.parts);
    }
    return plan;
  }

  /** The plan from now on, told to the turn at work and to every tab. */
  function setPlan(next, emit) {
    plan = next;
    checkedPlan = false;
    const event = { type: "plan", ...structuredClone(plan) };
    emit?.(event);
    tell(event);
  }

  async function writeNote(note) {
    await mkdir(join(data, "changes"), { recursive: true });
    const draft = `${noteFile}.${process.pid}.draft`;
    await writeFile(draft, `${JSON.stringify(note)}\n`);
    await rename(draft, noteFile);
  }
  const dropNote = () => rm(noteFile, { force: true });

  /**
   * The note of a change left open, kept as a step: its drafts swept, and the paths it names, those alone, as the
   * step it says it would have been, or "Cut off" when the server died in it. Nothing when no note stands.
   *
   * @param {{title: string, kind: string, why: string}} [nameless] the step a note that names none is kept as
   * @returns {Promise<object|null>} the step kept, if any
   */
  async function takeUp(nameless = { title: `Cut off: ${SERVER_CUT.stopped}`, kind: "cut", why: "server" }) {
    let note;
    try {
      note = JSON.parse(await readFile(noteFile, "utf8"));
    } catch {
      return null;
    }
    await ready();
    await disk.sweep(Array.isArray(note?.drafts) ? note.drafts : []);
    const named = typeof note?.title === "string" && typeof note?.kind === "string";
    // A going back's note names the step it goes to: its files are that step's, and so are its plan and parts.
    const going = named && note.kind === "back" && isRecord(note.back) && isRecord(note.plan) ? note : null;
    if (going) {
      plan = structuredClone(going.plan);
      parts = partsFrom(going.parts);
      era += 1;
    }
    const step = named ? { title: note.title, kind: note.kind, ...(typeof note.why === "string" ? { why: note.why } : {}), ...(going ? { back: going.back } : {}) } : nameless;
    // A note from before notes named their paths: what differs, as the person's own edits are judged.
    const paths = Array.isArray(note?.files) ? note.files.filter((path) => typeof path === "string") : await ownEdits(await git.status());
    let kept = null;
    try {
      // The server died between the step's commit and its record: that commit is the step, kept once.
      kept = named && typeof note.base === "string" ? await committed(note.base, step) : null;
      if (!kept && paths.length > 0) kept = await keep(paths, step);
    } finally {
      await dropNote();
    }
    return kept;
  }

  /**
   * The step a note names, when git holds it already: the last commit is the note's title, made on the note's base,
   * and no step records it.
   *
   * @returns {Promise<object|null>}
   */
  async function committed(base, step) {
    const [head, parent] = await git.log();
    if (!head || parent?.commit !== base || head.title !== step.title.slice(0, 200)) return null;
    if ((await steps.list()).some((one) => one.commit === head.commit)) return null;
    return steps.add({ commit: head.commit, files: touchedOf(await git.diff(base, head.commit, { names: true })), plan: structuredClone(plan), parts: { ...parts }, at: now(), ...step });
  }

  /**
   * Keep `paths` as one step, and give it the files git holds for it.
   *
   * @returns {Promise<object|null>} the step, or `null` when nothing differed
   */
  async function keep(paths, step) {
    const before = await git.head();
    const commit = await git.commit(paths, step.title);
    if (!commit) return null;
    return steps.add({ commit, files: touchedOf(await git.diff(before, commit, { names: true })), plan: structuredClone(plan), parts: { ...parts }, at: now(), ...step });
  }

  /**
   * Of `paths` the person changed, those a step of theirs keeps: a file taken away, or a text file the model could
   * have written there, by the path rule; never what the Finder or an editor leaves (a dotted name or folder, a
   * binary), a key or a lock file, nor a file nobody may read.
   */
  async function ownEdits(paths) {
    const kept = [];
    for (const path of paths) {
      if (!listable(path) || !pathRule(path).ok) continue;
      const at = join(disk.root, path);
      const info = await lstat(at).catch(() => null);
      if (!info) {
        kept.push(path);
        continue;
      }
      if (!info.isFile()) continue;
      const head = await readFile(at).then((bytes) => bytes.subarray(0, HEAD_BYTES), () => null);
      if (head !== null && !head.includes(0)) kept.push(path);
    }
    return kept;
  }

  /** What stands at `path` in the folder: `null` for nothing, the hash of a plain file's bytes, or `other`. */
  async function found(path) {
    const at = join(disk.root, path);
    const info = await lstat(at).catch(() => null);
    if (!info) return null;
    if (!info.isFile()) return "other";
    return hashOf(await readFile(at).catch(() => Buffer.from("unreadable")));
  }

  /** The kind of a step the change keeps: the first that builds anything is `built`, any later one a `change`. */
  async function keptKind(how) {
    if (how === "held") return "held";
    if (how === "cut") return "cut";
    return (await steps.list()).some((step) => step.kind === "built" || step.kind === "change" || step.kind === "held" || step.kind === "cut") ? "change" : "built";
  }

  /**
   * The account of a change kept as `commit` (`account.js`): from its own hunks, the parts and the plan before it and
   * after it, and what its turn was asked. A history that cannot be read gives an account of nothing.
   *
   * @returns {Promise<import("./account.js").Account>}
   */
  async function accountFor(change, commit, asked) {
    try {
      const files = await git.diff(change.base, commit, { lines: true });
      const reads = Array.isArray(change.report?.reads) ? change.report.reads : [];
      // An HTML page's changed lines are read against its marked things, and a script's from where its lines before
      // them leave off, in the file as the change left it.
      const texts = {};
      for (const file of files) if ((/\.html?$/i.test(file.path) || kindOf(file.path) === "script") && file.kind !== "gone") texts[file.path] = await readFile(join(disk.root, file.path), "utf8").catch(() => null);
      return accountOf({ files, partsBefore: change.partsBefore, partsAfter: parts, planBefore: change.before, planAfter: plan, asked, reads, report: change.report ?? null, texts, named: Object.fromEntries(change.named), project: project.name });
    } catch (error) {
      log?.error?.(`a change's account could not be read: ${error instanceof Error ? error.detail || error.message : String(error)}`);
      return NO_ACCOUNT;
    }
  }

  /**
   * Go back as the person asked (`back.js`): a new step whose files, plan and parts are those of the step gone back
   * to. It holds the bench as a turn does, so nothing is at work meanwhile: a turn that comes waits, and another
   * going back is refused. The person's own edits in the folder are kept first, as a step "Your own edits"; an undo
   * or a bring then takes them out of the folder with the rest, and its title says so. A file of theirs no step can
   * keep (not text, a link) is never put back over: the going back is refused (`unkept`). A going back to a step whose
   * files and plan the project has already is refused (`at_step`). A note names the step whole, its paths, plan, parts
   * and record, before a file is touched, so that a server that fails or dies in it keeps it as this step.
   *
   * @param {"undo"|"bring"|number} asked
   * @returns {Promise<{ok: true, back: object}|{ok: false, code: string, error?: string}>}
   */
  async function back(asked) {
    if (turn !== null || waiting.length > 0) return { ok: false, code: "busy" };
    turn = { going: true, ended: "back" };
    try {
      await ready();
      const sure = await git.certain();
      if (!sure.ok) return { ok: false, code: "history", error: sure.said };
      await takeUp({ title: `Cut off: ${SERVER_CUT.unkept}`, kind: "cut", why: "error" });
      const all = await steps.list();
      const logged = await git.log();
      const found = wayBack(asked, all, logged);
      if (!found.ok) return found;
      const { way } = found;
      const target = all.find((step) => step.commit === way.commit) ?? null;
      const differ = await git.status();
      const edits = await ownEdits(differ);
      // A file the person saved that no step can keep (not text, a link) would be put back over, and lost for good.
      const unkept = differ.filter((path) => !edits.includes(path));
      if (unkept.length > 0) {
        const touched = new Set(pathsOf(new Map((await git.diff(await git.head(), way.commit, { names: true })).map((file) => [file.path, file]))));
        if (unkept.some((path) => touched.has(path))) return { ok: false, code: "unkept" };
      }
      const theirs = edits.length > 0 ? await keep(edits, { title: "Your own edits", kind: "edits" }) : null;
      const from = theirs?.n ?? all.find((step) => step.commit === logged[0]?.commit)?.n ?? null;
      const base = await git.head();
      const changed = await git.diff(base, way.commit, { names: true });
      const nextPlan = target ? structuredClone(target.plan ?? planOf(null)) : structuredClone(plan);
      const nextParts = target ? partsFrom(target.parts) : { ...parts };
      // Nothing would differ, files or plan: the project is at that step already, whatever its number.
      if (changed.length === 0 && JSON.stringify(nextPlan) === JSON.stringify(plan)) return { ok: false, code: "at_step" };
      const paths = [...new Set(pathsOf(new Map(changed.map((file) => [file.path, file]))))];
      // An undo or a bring over the person's own edits takes them out of the folder too, and its title says so.
      const what = theirs && OVER_EDITS[way.how] ? `${way.what}${OVER_EDITS[way.how]}` : way.what;
      const title = titleOf(way.how, what);
      // What the step stands for, seen through goings back: a going back to "Started" is a project as started.
      const toKind = target ? (target.kind === "back" ? (target.back?.toKind ?? null) : target.kind) : null;
      const record = { how: way.how, to: way.to, from, what, toKind };
      const n = ((await steps.last())?.n ?? 0) + 1;
      // The note names the step whole before a file is touched: a server that dies in it keeps it as this step.
      await writeNote({ base, n, thread: null, at: now(), files: paths, drafts: [], title, kind: "back", plan: nextPlan, parts: nextParts, back: record });
      // A path the step has is put back by git; one it has not is taken away, and the step records it gone.
      const absent = new Set(changed.flatMap((file) => (file.kind === "gone" ? [file.path] : file.kind === "moved" ? [file.from] : [])));
      for (const path of absent) await disk.remove(path).catch(() => {});
      const present = paths.filter((path) => !absent.has(path));
      if (present.length > 0) await git.restore(way.commit, present);
      const commit = (await git.commit(paths, title)) ?? (await git.mark(title));
      plan = nextPlan;
      parts = nextParts;
      const step = await steps.add({ commit, title, kind: "back", files: touchedOf(changed), plan: structuredClone(plan), parts: { ...parts }, at: now(), back: record });
      await dropNote();
      era += 1;
      const told = { n: step.n, to: way.to, from, how: way.how, title, files: step.files, ...(theirs ? { kept: theirs.files.map((file) => file.path) } : {}) };
      tell({ type: "change", op: "back", ...told });
      setPlan(plan);
      return { ok: true, back: told };
    } catch (error) {
      // The note stays: what was put back is kept as this step before the next turn, or as the server starts.
      log?.error?.(`a going back failed: ${error instanceof Error ? error.detail || error.message : String(error)}`);
      return { ok: false, code: "failed" };
    } finally {
      release();
    }
  }

  /** The bench given to the turn that waited longest, held for it at once; or to nobody. */
  function release() {
    const next = waiting.shift();
    turn = next ? claim() : null;
    next?.resolve(turn);
  }

  /**
   * The bench for one making turn, once no other turn holds it. A turn that has to wait says so on its stream,
   * once; one whose stream is let go of while it waits gives up its place.
   *
   * @param {object} given
   * @param {string} given.thread
   * @param {(event: object) => void} given.emit
   * @param {() => void} given.abort ends the turn now
   * @param {AbortSignal} [given.signal]
   * @returns {Promise<Turn>}
   */
  async function enter({ thread, emit, abort, signal }) {
    // The bench is held from here, before anything is awaited: nothing else comes in while the turn gets ready.
    let held;
    if (turn !== null || waiting.length > 0) {
      emit({ type: "wait", for: "change" });
      tell({ type: "wait", for: "change" });
      held = await new Promise((resolve, reject) => {
        const place = { resolve };
        waiting.push(place);
        signal?.addEventListener(
          "abort",
          () => {
            const at = waiting.indexOf(place);
            if (at !== -1) waiting.splice(at, 1);
            reject(signal.reason ?? new Error("stopped"));
          },
          { once: true },
        );
      });
    } else {
      held = turn = claim();
    }
    try {
      await ready();
      await leftBack();
    } catch (error) {
      release();
      throw error;
    }
    /**
     * The open change: its step's number, the commit it began from, the files it touched, the hash of what it left at
     * each path it wrote (`null` where it took a file away), the plan as it found it, and the model's report.
     *
     * `noted` and `drafts` are what its note names: every path it is about to touch, and the drafts being written;
     * `ending` the step it would be, once its end is under way.
     *
     * @type {{n: number, base: string, files: Map<string, import("./steps.js").Touched>, wrote: Map<string, string|null>, noted: Set<string>, drafts: Set<string>, ending: {title: string, kind: string, why?: string}|null, before: import("./plan.js").Plan, report: object|null}|null}
     */
    let change = null;
    let beginning = null;
    /** The model's report in this turn, whether or not it wrote. */
    let report = null;
    /** Whether nothing holds this turn's writes (`turn.js`): only such a turn closes a held build. */
    let free = false;
    let inFlight = 0;
    const arriving = new Set();
    /** The open change's note as it stands now: written whole, one after another. */
    let noting = Promise.resolve();
    function note() {
      const { base, n, noted, drafts, ending } = change;
      const text = { base, n, thread, at: now(), files: [...noted], drafts: [...drafts], ...(ending ?? {}) };
      noting = noting.catch(() => {}).then(() => writeNote(text));
      return noting;
    }
    /** Ends the turn once the write at work, or the one arriving, is on the disk: what a hold asks. */
    const holdNow = () => {
      if (current.holding && inFlight === 0 && arriving.size === 0) abort();
    };

    async function begin() {
      if (change) return;
      beginning ??= (async () => {
        const sure = await git.certain();
        if (!sure.ok) throw new GitError(sure.said);
        // A change before this one whose end could not be kept is kept first, as the step it was.
        await takeUp({ title: `Cut off: ${SERVER_CUT.unkept}`, kind: "cut", why: "error" });
        // What the person changed in the folder since the last step is a step of its own, before anything is written.
        const edits = await ownEdits(await git.status());
        if (edits.length > 0) await keep(edits, { title: "Your own edits", kind: "edits" });
        const base = await git.head();
        const n = ((await steps.last())?.n ?? 0) + 1;
        change = { n, base, files: new Map(), wrote: new Map(), named: new Map(), noted: new Set(), drafts: new Set(), ending: null, before: structuredClone(plan), partsBefore: { ...parts }, report: null };
        await note();
        const event = { type: "change", op: "begin", n };
        emit(event);
        tell(event);
      })();
      try {
        await beginning;
      } finally {
        if (!change) beginning = null;
      }
    }

    /**
     * Put every file the change touched back as the base had it, and the plan with them; but a file the person changed
     * since the turn last wrote it is theirs, left as they left it and kept as a step "Your own edits".
     *
     * @returns {Promise<string[]>} the paths left as the person left them
     */
    async function takeBack() {
      const paths = [...new Set(pathsOf(change.files))];
      const theirs = [];
      for (const path of paths) {
        if (change.wrote.has(path) && (await found(path)) !== change.wrote.get(path)) theirs.push(path);
      }
      setPlan(change.before, emit);
      parts = change.partsBefore;
      const keeping = await ownEdits(theirs);
      if (keeping.length > 0) await keep(keeping, { title: "Your own edits", kind: "edits" });
      const ours = paths.filter((path) => !theirs.includes(path));
      const absent = ours.length > 0 ? await git.restore(change.base, ours) : [];
      for (const path of absent) {
        await disk.remove(path).catch(() => {});
      }
      return theirs;
    }

    /**
     * A held build closed by a turn that might have written and wrote nothing: kept as built, an empty step titled as
     * the hold was, with the plan as it stands and the turn's report if it gave one. Told as a change that begins and
     * ends written. Nothing is kept for a project not held, one with a thing of its plan still to write, or one whose
     * history is not certain. A thing still to write is one planned now that the last build, change or cut-off step
     * did not leave planned (with no such step, any thing planned): one an earlier build never wrote does not hold a
     * later change for ever, and the close marks it nothing.
     *
     * A step a call cut off is settled the same way by a turn asked to finish it in the page's own words (`finishes`)
     * that wrote nothing: an empty step titled as the cut step was without its "Cut off: ", a change (a first build's,
     * once nothing of its plan is still to write), so the cut no longer waits for an answer.
     *
     * @param {string[]} words the person's lines of the turn
     * @returns {Promise<object|null>} the change's end, as told
     */
    async function close(words) {
      const last = await steps.last();
      const cut = last?.kind === "cut";
      if (last?.kind !== "held" && !(cut && finishes(words, last.title))) return null;
      const made = (await steps.list()).some((step) => step.kind === "built" || step.kind === "change");
      const done = (await steps.list()).filter((step) => ["built", "change", "cut"].includes(step.kind)).at(-1);
      const left = new Set((done?.plan?.things ?? []).filter((thing) => thing.state === "planned").map((thing) => thing.id));
      if (cut ? !made && plan.things.some((thing) => thing.state === "planned") : plan.things.some((thing) => thing.state === "planned" && !left.has(thing.id))) return null;
      try {
        if (!(await git.certain()).ok) return null;
        const title = String(last.title).replace(/^(?:Held|Cut off): /, "");
        const kind = made ? "change" : "built";
        const commit = await git.mark(title);
        const begun = { type: "change", op: "begin", n: last.n + 1 };
        emit(begun);
        tell(begun);
        const step = await steps.add({ commit, title, kind, files: [], plan: structuredClone(plan), parts: { ...parts }, at: now(), report });
        const event = { type: "change", op: "end", n: step.n, step: step.n, title, kind: "written", files: [], read: [] };
        emit(event);
        tell(event);
        return event;
      } catch (error) {
        log?.error?.(`a held build could not be closed: ${error instanceof Error ? error.detail || error.message : String(error)}`);
        return null;
      }
    }

    /**
     * The wish of the step a call cut off that a turn asked to finish in the page's own words (`finishes`): the cut
     * step's title without its "Cut off: ", when that step is the project's newest but for the person's own edits;
     * else `null`.
     *
     * @param {string[]} words the person's lines of the turn
     * @returns {Promise<string|null>}
     */
    async function cutFinished(words) {
      const newest = (await steps.list()).filter((one) => one.kind !== "edits" && one.kind !== "outside").at(-1);
      return newest?.kind === "cut" && finishes(words, newest.title) ? String(newest.title).replace(/^Cut off: /, "") : null;
    }

    /** @type {Turn} */
    const current = {
      thread,
      stopping: false,
      holding: false,
      ended: null,
      emit,
      begin,
      arriving(call) {
        arriving.add(call);
      },
      async touching(paths) {
        for (const path of paths) change.noted.add(path);
        await note();
      },
      draft: {
        async open(path) {
          change.drafts.add(path);
          await note();
        },
        async close(path) {
          change.drafts.delete(path);
          await note();
        },
      },
      landed(call) {
        arriving.delete(call);
        holdNow();
      },
      writing() {
        inFlight += 1;
      },
      wrote(file, things, text) {
        touch(change.files, file);
        parts = afterWrite(parts, file, things);
        // The things this turn's writes of a file named: what the change says it changed there.
        if (things.length > 0) change.named.set(file.path, [...new Set([...(change.named.get(file.path) ?? []), ...things])]);
        if (file.from) change.wrote.set(file.from, null);
        change.wrote.set(file.path, text === null ? null : hashOf(Buffer.from(text, "utf8")));
        if (things.length > 0) setPlan(building(plan, things), emit);
      },
      written() {
        inFlight -= 1;
        holdNow();
      },
      reported(given) {
        report = given;
        if (change) change.report = given;
      },
      /** Nothing holds this turn's writes. */
      unheld() {
        free = true;
      },
      /** How many files the change has touched. */
      get files() {
        return change ? change.files.size : 0;
      },
      /** Whether the change has touched `path` already. */
      touches(path) {
        return change !== null && change.files.has(path);
      },
      async end({ how, title, why, asked = null }) {
        // From here the turn's outcome is decided: a stop or a hold asked now is answered with it (`cancel`).
        current.ended = how;
        try {
          if (!change) return how === "written" && free ? await close(asked?.words ?? [title]) : null;
          const files = [...change.files.values()];
          if (how === "stopped" || how === "declined") {
            const kept = await takeBack();
            const event = { type: "change", op: "end", n: change.n, step: null, title, kind: how, files, ...(kept.length > 0 ? { kept } : {}), read: [] };
            emit(event);
            tell(event);
            return event;
          }
          const kind = await keptKind(how);
          // A turn asked to finish a change a call cut off is that change: it keeps the cut step's wish as its title.
          const own = (await cutFinished(asked?.words ?? [])) ?? title;
          const named = how === "held" ? `Held: ${own}` : how === "cut" ? `Cut off: ${own}` : own;
          // The step it is, in its note first: a commit that fails leaves it to be kept as that step later.
          change.ending = { title: named, kind, ...(how === "cut" ? { why: why ?? "ended" } : {}) };
          await note().catch(() => {});
          const commit = await git.commit(pathsOf(change.files), named);
          let step = null;
          let account = NO_ACCOUNT;
          if (commit) {
            setPlan(kept(plan), emit);
            account = await accountFor(change, commit, asked);
            step = await steps.add({ commit, title: named, kind, files, plan: structuredClone(plan), parts: { ...parts }, at: now(), ...(how === "cut" ? { why: why ?? "ended" } : {}), ...(change.report ? { report: change.report } : {}), account });
          }
          const event = { type: "change", op: "end", n: change.n, step: step?.n ?? null, title: named, kind: how, files, ...(how === "cut" ? { cut: why ?? "ended" } : {}), read: [], ...structuredClone(account) };
          emit(event);
          tell(event);
          return event;
        } catch (error) {
          // The note stays: the server keeps what is there as a step when it starts again.
          log?.error?.(`a change could not be ended: ${error instanceof Error ? error.detail || error.message : String(error)}`);
          const event = { type: "change", op: "end", n: change?.n ?? null, step: null, title, kind: how, files: [], failed: "Couldn't keep this change as a step. Its files are kept as they are, and kept as a step before the next change.", read: [] };
          emit(event);
          tell(event);
          change = null;
          return event;
        } finally {
          if (change) await noting.catch(() => {}).then(dropNote).catch(() => {});
          release();
        }
      },
    };
    current.abort = abort;
    current.holdNow = holdNow;
    turn = current;
    // A stop or a wait asked while the turn got ready is the turn's.
    current.stopping = held.stopping;
    current.holding = held.holding;
    if (current.stopping) abort();
    else holdNow();
    return current;
  }

  /**
   * A going back a failed or dead server left in its note, kept as its step before a turn is given the bench, so the
   * turn finds the project where the going back put it: its plan, and the card Build it for one gone back to its
   * start. Kept only on a history that is as the server left it; a change's own note waits for its next change.
   */
  async function leftBack() {
    const note = await readFile(noteFile, "utf8").then(JSON.parse, () => null);
    if (note?.kind !== "back" || !(await git.certain()).ok) return;
    try {
      await takeUp();
    } catch (error) {
      log?.error?.(`a going back left open could not be kept: ${error instanceof Error ? error.detail || error.message : String(error)}`);
    }
  }

  return {
    project,
    /** @returns {Promise<import("./plan.js").Plan>} */
    plan: ready,
    /** Whether the plan as it stands was checked by the made page since it last changed (`drew`). */
    get checked() {
      return checkedPlan;
    },
    /** The last step the server kept. */
    lastStep: () => steps.last(),
    /** Which of the plan's things each file builds, as the project stands. @returns {Promise<import("./parts.js").Parts>} */
    async parts() {
      await ready();
      return { ...parts };
    },
    back,
    /** How many times the project went back while the server runs. */
    get era() {
      return era;
    },
    steps,
    git,
    /** The project's plan from now on, as a `plan` call on the started project puts it. */
    async replan(next, emit) {
      await ready();
      setPlan(next, emit);
    },
    /** The made page's check said which marked things drew, of those it found marked. */
    async drew(ids, of = null) {
      await ready();
      // Once a change that wrote has ended, a thing still planned is one the change left out.
      const last = turn === null ? await steps.last() : null;
      setPlan(checked(plan, ids, of, { ended: ["built", "change"].includes(last?.kind) }));
      checkedPlan = true;
      return plan;
    },
    enter,
    /** Whether a turn is at work on the project. */
    get busy() {
      return turn !== null;
    },
    /** How the turn at work ends, once that is decided: `written`, `held`, `cut`, `stopped` or `declined`; else `null`. */
    get ending() {
      return turn?.ended ?? null;
    },
    /**
     * Stop the turn at work and take its change back (`takeBack`), or hold it after the file being written. A turn
     * whose end is already under way is not stopped or held again: its outcome is decided (`ending`).
     *
     * @param {{takeBack: boolean}} how
     * @returns {"stopping"|"holding"|"ending"|null} `null` when no turn is at work
     */
    cancel({ takeBack }) {
      if (!turn) return null;
      // A going back is not a turn: nothing of it is stopped or held.
      if (turn.ended) return "ending";
      if (takeBack) {
        turn.stopping = true;
        turn.abort?.();
        return "stopping";
      }
      turn.holding = true;
      turn.holdNow?.();
      return "holding";
    },
    /**
     * Follow the project: `watcher` is told each change's begin and end, each file written, the plan, a wait.
     *
     * @returns {() => void} lets go
     */
    watch(watcher) {
      watchers.add(watcher);
      return () => watchers.delete(watcher);
    },
    tell,
    get watched() {
      return watchers.size > 0;
    },
    /**
     * As the server starts: the change a server that died left open, its drafts swept and the paths its note names
     * kept as a step "Cut off" (or, for a change whose end could not be kept, as the step it would have been).
     *
     * @returns {Promise<object|null>} the step kept, if any
     */
    recover: () => takeUp(),
  };
}
