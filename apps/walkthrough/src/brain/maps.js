/**
 * The maps this server keeps: one for each version of the code a model drew
 * one for, in memory and, given a folder, on disk, so that a restart does
 * not have them drawn again.
 *
 * The map in force is the one drawn for the code as it is now; else the one
 * drawn last, for an earlier version, which says which; else the scan's
 * sketch, which is made when asked for and never kept.
 *
 * One map is drawn at a time. Whoever draws one begins it here, and until it
 * is ended it is the drawing under way: nobody else begins one, and whoever
 * comes with a map of their own meanwhile can wait for it.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { SCANNED, mapFrom, partOf, versionOf } from "./map.js";
import { reads, scan, sketch } from "./scan.js";

/** How many versions of the code keep their map. */
const KEPT = 8;

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/** A kept file's content as a map, or `null` when it is not one made from `version`. */
function mapIn(text, version) {
  try {
    const map = JSON.parse(text);
    const whole = isObject(map) && Array.isArray(map.parts) && Array.isArray(map.links) && isObject(map.made);
    return whole && map.made.version === version && typeof map.made.by === "string" ? map : null;
  } catch {
    return null;
  }
}

/** `promise`, unless `signal` stops the wait for it first: then a rejection. */
function unless(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(new Error("the wait was stopped"));
  return new Promise((resolve, reject) => {
    const stop = () => reject(new Error("the wait was stopped"));
    signal.addEventListener("abort", stop, { once: true });
    promise.then((value) => {
      signal.removeEventListener("abort", stop);
      resolve(value);
    });
  });
}

/**
 * @param {object} options
 * @param {import("./workspace.js").Workspace} options.workspace the code the maps are of
 * @param {string|null} [options.folder] where the maps are kept on disk, each project in a folder of its own;
 *   `null` keeps them in memory alone
 * @param {number} [options.most] how many versions keep their map; the one drawn longest ago goes first
 * @param {{error?: Function}} [options.log]
 */
export function createMaps({ workspace, folder = null, most = KEPT, log = console }) {
  /** The drawn maps by the version of the code each was made from, the one drawn last at the end. */
  const drawn = new Map();
  /** The scan of the code, and the sketch from it, for the version last asked about. */
  let scanned = null;
  /** The maps on disk, read once: a promise that they have been. */
  let loaded = null;
  /**
   * The drawing under way, or `null`: the `map` calls that are its own, the map taken since it began, and the
   * promise of that map, kept when it ends.
   */
  let under = null;

  // Two projects of one name keep their maps apart.
  const project = workspace.root ? `${workspace.name}-${createHash("sha256").update(workspace.root).digest("hex").slice(0, 10)}` : workspace.name;
  const home = folder === null ? null : join(folder, project.replace(/[^\w.-]+/g, "-"));
  const fileOf = (version) => join(home, `${version}.json`);

  async function load() {
    let names;
    try {
      names = (await readdir(home)).filter((name) => name.endsWith(".json"));
    } catch {
      return;
    }
    const found = [];
    for (const name of names) {
      try {
        const path = join(home, name);
        const map = mapIn(await readFile(path, "utf8"), name.slice(0, -".json".length));
        if (map) found.push({ map, at: (await stat(path)).mtimeMs });
      } catch {
        // A file that went away while it was being read was not a map to keep.
      }
    }
    for (const { map } of found.sort((a, b) => a.at - b.at)) drawn.set(map.made.version, map);
  }
  const ready = () => (home === null ? Promise.resolve() : (loaded ??= load()));

  /** Keep `map` as the one drawn last, on disk too, and let the oldest go past `most`. */
  async function keep(map) {
    const { version } = map.made;
    drawn.delete(version);
    drawn.set(version, map);
    const gone = [...drawn.keys()].slice(0, Math.max(0, drawn.size - most));
    for (const old of gone) drawn.delete(old);
    if (home === null) return;
    try {
      await mkdir(home, { recursive: true });
      // Written beside its place and moved in, so a reader never finds half a map.
      const draft = `${fileOf(version)}.${process.pid}.draft`;
      await writeFile(draft, JSON.stringify(map, null, 2));
      await rename(draft, fileOf(version));
      await Promise.all(gone.map((old) => rm(fileOf(old), { force: true })));
    } catch (error) {
      log?.error?.(`the map could not be kept on disk: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * Begin a drawing. Until it is ended it is the one under way, whoever asked for it, and no other begins.
   *
   * @returns {{own: (call: string) => void, end: () => void}|null} `null` while another drawing is under way.
   *   Else the drawing: `own` says that the `map` call with this id is part of it, so that the call's map is
   *   taken without waiting for it; `end` ends it, and may be called more than once
   */
  function begin() {
    if (under) return null;
    let finish;
    const mine = { calls: new Set(), map: null, ended: new Promise((resolve) => (finish = resolve)) };
    under = mine;
    return {
      own(call) {
        mine.calls.add(call);
      },
      end() {
        if (under !== mine) return;
        under = null;
        finish(mine.map);
      },
    };
  }

  /** The code's files as they are now, and the version they stand for. */
  async function now() {
    const files = await workspace.files();
    return { files, version: versionOf(files) };
  }

  /** The scan of the code as it is now, and the sketch made from it. */
  async function scannedNow() {
    const { version } = await now();
    if (scanned?.version !== version) {
      const found = await scan(workspace);
      // The scan lists the files itself: its map is stamped with the version of the files it read.
      const read = versionOf(found.files);
      scanned = { version: read, found, map: { ...sketch(workspace.name, found), made: { by: SCANNED, version: read } } };
    }
    return scanned;
  }

  return {
    /** The code these maps are of. */
    code: workspace,
    /** The version of the code as it is now. */
    version: async () => (await now()).version,
    /**
     * Which file of the code names which, as the code is now.
     *
     * @returns {Promise<import("./scan.js").Scan>}
     */
    scan: async () => (await scannedNow()).found,
    /**
     * The map in force.
     *
     * @returns {Promise<import("./map.js").Standing>}
     */
    async standing() {
      await ready();
      const { version } = await now();
      if (drawn.has(version)) return { map: drawn.get(version), current: true, drawn: true };
      const last = [...drawn.values()].pop();
      if (last) return { map: last, current: false, drawn: true };
      return { map: (await scannedNow()).map, current: true, drawn: false };
    },
    /**
     * Take a map a model drew: check it against the code as it is now, and
     * keep it as that version's.
     *
     * @param {unknown} input the `map` tool's input
     * @param {string} by the label of the model that drew it
     * @returns {Promise<{ok: true, map: import("./map.js").ProjectMap, loose: string[]} | {ok: false, why: string}>}
     *   `loose` is the files of code that the map puts in no part
     */
    async take(input, by) {
      await ready();
      const { files, version } = await now();
      const checked = await mapFrom(input, { files, read: workspace.read });
      if (!checked.ok) return checked;
      const map = { ...checked.map, made: { by, version } };
      await keep(map);
      // A map taken while a drawing is under way is what that drawing gives.
      if (under) under.map = map;
      const loose = files.map((file) => file.path).filter((path) => reads(path) && partOf(map, path) === null);
      return { ok: true, map, loose };
    },
    begin,
    /**
     * The drawing under way, whoever asked for it.
     *
     * @param {AbortSignal} [signal] stops the wait for it: the promise then rejects
     * @returns {Promise<import("./map.js").ProjectMap|null>|null} `null` when no map is being drawn; else a
     *   promise kept when the drawing ends, with the map it gave, or with `null` when it gave none
     */
    making(signal) {
      return under ? unless(under.ended, signal) : null;
    },
    /**
     * A `map` call's turn to have its map taken. It waits while a drawing that is not its own is under way,
     * and gives way to the map that one gives.
     *
     * @param {string} call the call's id
     * @param {AbortSignal} [signal] stops the wait: the promise then rejects
     * @returns {Promise<{won: import("./map.js").ProjectMap} | {end: () => void}>} the map another drawing gave
     *   while the call waited, which is the one kept; else the turn is the call's, until `end()`
     */
    async enter(call, signal) {
      for (;;) {
        // No drawing is under way: the call is one of its own, for as long as its map takes to check and keep.
        if (!under) return begin();
        // The drawing under way is the call's own, and whoever began it ends it.
        if (under.calls.has(call)) return { end() {} };
        const won = await unless(under.ended, signal);
        if (won) return { won };
      }
    },
  };
}
