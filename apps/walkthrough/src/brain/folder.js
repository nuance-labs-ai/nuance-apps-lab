/**
 * Whether a folder on this computer may be opened as a project.
 *
 * A project stands inside the home folder, or inside a folder named in
 * `PROJECT_ROOTS`. It is never one of those themselves, never a folder whose
 * name begins with a dot or one inside such a folder, never in the home
 * folder's Library, never a folder the server keeps for itself or one inside
 * it, and it holds at least one file the workspace lists (`workspace.js`).
 * Links are followed first and the rule is put to the folder's real path, so
 * no link leads out of those places, and the real path is what a project is
 * known by. A path that leads nowhere is followed as far as it is there: what
 * is said of it is said of the place it would be in.
 */
import { realpathSync } from "node:fs";
import { access, constants, realpath, stat } from "node:fs/promises";
import { basename, delimiter, dirname, isAbsolute, join, parse, relative, resolve, sep } from "node:path";

import { openWorkspace } from "./workspace.js";

/** The longest path read. */
const PATH_MAX = 4_096;

/**
 * @typedef {object} Places where a project may stand, each a real path
 * @property {string|null} home the home folder, or `null` where there is none to open folders in: it is not
 *   there, or it is the top of the disk
 * @property {string[]} roots the folders named in `PROJECT_ROOTS`
 */

/**
 * @typedef {"not_found"|"not_a_folder"|"not_allowed"|"no_code"} RefusalCode
 * @typedef {{ok: false, code: RefusalCode, error: string}} Refusal `error` is a sentence the page shows as it is
 */

/** `path` with a leading `~` taken as the home folder. */
function expanded(path, home) {
  if (home === null) return path;
  if (path === "~") return home;
  return path.startsWith("~/") || path.startsWith(`~${sep}`) ? join(home, path.slice(2)) : path;
}

/** Whether `below` is the way from a folder down to one inside it, as `relative` gives it. */
export const inside = (below) => below !== "" && below !== ".." && !below.startsWith(`..${sep}`) && !isAbsolute(below);

/**
 * A path with its links followed as far down as it is there: the real path of the deepest folder on it that
 * exists, and under that the rest as it is written.
 *
 * @param {string} path a whole path
 * @returns {Promise<string>}
 */
export async function settled(path) {
  const rest = [];
  for (let at = resolve(path); ; at = dirname(at)) {
    try {
      return join(await realpath(at), ...rest);
    } catch {
      if (dirname(at) === at) return resolve(path);
      rest.unshift(basename(at));
    }
  }
}

/**
 * Where a project may stand on this computer.
 *
 * @param {object} options
 * @param {string} options.home the home folder
 * @param {string} [options.roots] `PROJECT_ROOTS`: more folders, separated by the platform's path delimiter. One
 *   that is not a whole path to a folder that exists is left out, and so is the top of the disk
 * @param {{warn?: Function}} [options.log]
 * @returns {Places}
 */
export function placesFrom({ home, roots = "", log = console }) {
  /** A folder's real path, or `null` when it is no folder to stand in: it is not there, or it is the top of the disk. */
  const real = (folder) => {
    try {
      const path = realpathSync.native(folder);
      return parse(path).root === path ? null : path;
    } catch {
      return null;
    }
  };
  const homeReal = home ? real(resolve(home)) : null;
  const named = [];
  for (const root of String(roots ?? "").split(delimiter).map((one) => one.trim()).filter(Boolean)) {
    const whole = expanded(root, homeReal);
    const path = isAbsolute(whole) ? real(whole) : null;
    if (path === null) log?.warn?.(`PROJECT_ROOTS names "${root}", which is not a folder projects can be opened in. It is left out.`);
    else if (!named.includes(path)) named.push(path);
  }
  return { home: homeReal, roots: named };
}

/**
 * Whether a folder stands where a project may: inside the home folder or a folder named in `PROJECT_ROOTS` and
 * not one of those itself, with no part of the way down from there beginning with a dot, and, under the home
 * folder, not in Library.
 *
 * @param {string} real the folder's real path
 * @param {Places} places
 * @returns {{ok: true} | {ok: false, why: "outside"|"whole"|"dotted"|"library"}}
 */
export function placed(real, { home, roots }) {
  if (real === home || roots.includes(real)) return { ok: false, why: "whole" };
  /** Whether a path is the home folder's Library, or in it. */
  const inLibrary = (path) => home !== null && inside(relative(home, path)) && relative(home, path).split(sep)[0].toLowerCase() === "library";
  let why = "outside";
  for (const root of [home, ...roots]) {
    if (root === null) continue;
    const below = relative(root, real);
    if (!inside(below)) continue;
    if (below.split(sep).some((part) => part.startsWith("."))) why = "dotted";
    // Library is kept out from wherever the home folder is reached, unless the place named is itself in Library.
    else if (inLibrary(real) && !inLibrary(root)) why = "library";
    else return { ok: true };
  }
  return { ok: false, why };
}

/** Why a folder is not opened: the code the page is given, and the sentence it shows. */
const REFUSALS = Object.freeze({
  unsaid: ["not_found", "Write the folder's path, like ~/Documents/my-project."],
  partial: ["not_found", "Write the whole path, starting with ~ or /, like ~/Documents/my-project."],
  missing: ["not_found", "There is no folder at that path."],
  file: ["not_a_folder", "That is a file, not a folder. Write the folder it is in."],
  unread: ["not_allowed", "That folder cannot be read."],
  outside: ["not_allowed", "Only a folder inside your home folder can be opened."],
  whole: ["not_allowed", "That is too much to open at once. Choose a folder inside it."],
  dotted: ["not_allowed", "A folder whose name begins with a dot, or one inside such a folder, cannot be opened."],
  library: ["not_allowed", "A folder inside Library cannot be opened."],
  kept: ["not_allowed", "That folder is the one this server keeps its own files in, or is inside it. It cannot be opened."],
  bare: ["no_code", "There is no code to read in that folder. Files that git ignores are left out, and so are files that are not text."],
});
/** The sentence for a folder outside every place, on a server that names more places than the home folder. */
const OUTSIDE_NAMED = "Only a folder inside your home folder, or inside one named in PROJECT_ROOTS, can be opened.";

/** @returns {Refusal} */
function refused(why, places) {
  const [code, error] = REFUSALS[why];
  return { ok: false, code, error: why === "outside" && places?.roots.length > 0 ? OUTSIDE_NAMED : error };
}

/**
 * Whether the folder at `path` may be opened as a project.
 *
 * @param {unknown} path as the person wrote it: a whole path, or one from `~`
 * @param {Places} places
 * @param {object} [options]
 * @param {(folder: string) => import("./workspace.js").Workspace} [options.open] the workspace of a folder,
 *   given its real path
 * @param {string[]} [options.apart] folders the server keeps for itself, as whole paths: neither they nor
 *   anything inside them is a project
 * @param {string[]} [options.held] folders the server keeps for itself that no project may hold either: a folder
 *   around one of them is no project
 * @returns {Promise<{ok: true, path: string, workspace: import("./workspace.js").Workspace} | Refusal>} the
 *   folder's real path and the workspace that listed it; else why not
 */
export async function openable(path, places, { open = (folder) => openWorkspace(folder), apart = [], held = [] } = {}) {
  const written = typeof path === "string" ? path.trim() : "";
  if (written === "") return refused("unsaid");
  if (written.length > PATH_MAX || written.includes("\u0000")) return refused("missing");
  const whole = expanded(written, places.home);
  if (!isAbsolute(whole)) return refused("partial");
  let real;
  try {
    real = await realpath(whole);
  } catch (error) {
    // Only where a project may stand is a path said to lead nowhere, or to a folder that cannot be read: anywhere
    // else the answer is the place's own, whatever is there. The place is the one the path leads to, through
    // whatever link is on it: an answer that told of the path's end would tell what is there, outside.
    const place = placed(await settled(whole), places);
    if (!place.ok) return refused(place.why, places);
    return refused(error?.code === "EACCES" || error?.code === "EPERM" ? "unread" : "missing");
  }
  const place = placed(real, places);
  if (!place.ok) return refused(place.why, places);
  for (const folder of apart) {
    const kept = await settled(folder);
    if (real === kept || inside(relative(kept, real))) return refused("kept");
  }
  for (const folder of held) {
    if (inside(relative(real, await settled(folder)))) return refused("kept");
  }
  try {
    if (!(await stat(real)).isDirectory()) return refused("file");
    await access(real, constants.R_OK | constants.X_OK);
  } catch {
    return refused("unread");
  }
  const workspace = open(real);
  if ((await workspace.files()).length === 0) return refused("bare");
  return { ok: true, path: real, workspace };
}

/**
 * A folder's path for a person to read, with the home folder written `~`.
 *
 * @param {string} path the folder's real path
 * @param {Places} places
 * @returns {string}
 */
export function shown(path, { home }) {
  if (home === null) return path;
  if (path === home) return "~";
  const below = relative(home, path);
  return inside(below) ? `~/${below.split(sep).join("/")}` : path;
}
