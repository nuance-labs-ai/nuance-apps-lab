/**
 * Which of the plan's things each file of a started project builds: the
 * things every write of it named (`things`), carried with a move, gone with
 * the file. It is what the `small` leave asks of a file (`writing.js`) and
 * what a change's account reaches (`account.js`). Its owner is the
 * project's bench (`change.js`), which keeps it with each step.
 *
 * Pure: a map in, a new map out.
 */

/** @typedef {Record<string, string[]>} Parts the things each file builds, by its path */

/** No file builds anything yet: a project begun, or one kept before files had parts. */
export const NONE = Object.freeze({});

/**
 * The parts of a project's files as a step left them, or none.
 *
 * @param {unknown} kept
 * @returns {Parts}
 */
export function partsFrom(kept) {
  if (kept === null || typeof kept !== "object" || Array.isArray(kept)) return {};
  const parts = {};
  for (const [path, ids] of Object.entries(kept)) {
    if (Array.isArray(ids) && ids.every((id) => typeof id === "string")) parts[path] = [...ids];
  }
  return parts;
}

/**
 * The parts once a file was written (and builds `things` besides what it built), moved (`from`), or taken away.
 *
 * @param {Parts} parts
 * @param {import("./steps.js").Touched} file
 * @param {string[]} [things]
 * @returns {Parts}
 */
export function afterWrite(parts, file, things = []) {
  const next = { ...parts };
  if (file.kind === "gone") {
    delete next[file.path];
    return next;
  }
  const had = file.kind === "moved" ? (next[file.from] ?? []) : (next[file.path] ?? []);
  if (file.kind === "moved") delete next[file.from];
  const ids = [...new Set([...had, ...things])];
  if (ids.length > 0) next[file.path] = ids;
  else delete next[file.path];
  return next;
}

/**
 * The things of the plan the file at `path` builds.
 *
 * @param {Parts} parts
 * @param {string} path
 * @param {import("./plan.js").Plan} plan
 * @returns {string[]}
 */
export function partsOf(parts, path, plan) {
  const ids = parts[path] ?? [];
  return plan.things.filter((thing) => ids.includes(thing.id)).map((thing) => thing.id);
}
