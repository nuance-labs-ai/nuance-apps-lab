/**
 * Where projects are made: `MAKE_ROOT`, or `~/Walkthrough` when it is left
 * out. Nothing here makes the folder: it is made when the first project is
 * started (`start.js`).
 *
 * The folder stands where a project may be opened (`../folder.js`): inside
 * the home folder or a folder named in `PROJECT_ROOTS`, never one of those
 * itself, with no part beginning with a dot and not in Library. It is never
 * the server's data folder or its own project, nor inside either, nor holds
 * either: what the server keeps, and the code it explains, are no project
 * made here. The rule is put to its real path, as far as the path is there.
 */
import { isAbsolute, join, relative } from "node:path";

import { inside, placed, settled, shown } from "../folder.js";

/** The folder's name in the home folder when `MAKE_ROOT` is left out. */
export const DEFAULT_NAME = "Walkthrough";

/**
 * @typedef {{ok: true, root: string, shown: string}|{ok: false, why: string}} Root where projects are made, as a
 *   real path and as a person reads it (`~/Walkthrough`); or why making is closed, in the words the server says
 *   so with as it starts
 */

/**
 * @param {object} options
 * @param {string|undefined} options.env `MAKE_ROOT` as it was written
 * @param {import("../folder.js").Places} options.places where a project may stand
 * @param {string} options.data the server's data folder
 * @param {string} options.code the server's own project
 * @returns {Promise<Root>}
 */
export async function makeRootFrom({ env, places, data, code }) {
  const written = String(env ?? "").trim();
  if (written === "" && places.home === null) return { ok: false, why: "MAKE_ROOT is not set, and this computer has no home folder to make projects in" };
  const whole = written === "" ? join(places.home, DEFAULT_NAME) : written.startsWith("~/") && places.home ? join(places.home, written.slice(2)) : written;
  if (!isAbsolute(whole)) return { ok: false, why: `MAKE_ROOT is "${written}", which is not a whole path` };
  const real = await settled(whole);
  const place = placed(real, places);
  if (!place.ok) return { ok: false, why: `MAKE_ROOT is "${written || "~/" + DEFAULT_NAME}", where no project may stand` };
  for (const kept of [data, code]) {
    const other = await settled(kept);
    if (real === other || inside(relative(other, real)) || inside(relative(real, other))) {
      return { ok: false, why: `MAKE_ROOT is "${written || "~/" + DEFAULT_NAME}", which is the server's own data or code, or holds it` };
    }
  }
  return { ok: true, root: real, shown: shown(real, places) };
}
