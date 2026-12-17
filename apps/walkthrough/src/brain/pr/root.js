/**
 * Whether this server reads pull requests, and where it keeps its copies of them: `PRS` and `PR_ROOT`, read once
 * as it starts, and the `gh` it reads GitHub through, found once along its `PATH`.
 *
 * Pull requests are read only with `PRS=on`, and never on a server whose projects are closed (`../projects.js`).
 * `PR_ROOT`, or `~/Walkthrough pull requests` when it is left out, stands where a project made here may
 * (`../make/root.js`): it is never the server's data or its code, nor `MAKE_ROOT`, nor inside or around any of
 * them, and never inside or around the repository that holds the server's own code, which may be a folder of it.
 * Nothing here makes the folder.
 */
import { accessSync, constants, realpathSync, statSync } from "node:fs";
import { delimiter, isAbsolute, join, relative } from "node:path";

import { inside, placed, settled, shown } from "../folder.js";
import { closedBy as projectsClosedBy } from "../projects.js";
import { prefixOf } from "../workspace.js";
import { topOf } from "./paths.js";

/** The folder's name in the home folder when `PR_ROOT` is left out. */
export const DEFAULT_NAME = "Walkthrough pull requests";

/**
 * Why this server reads no pull request, in the words it says so with as it starts; `null` for one that does.
 *
 * @param {{PRS?: string, PROJECTS?: string, NODE_ENV?: string}} [env]
 * @returns {string|null}
 */
export function closedBy(env = {}) {
  if (String(env.PRS ?? "").trim().toLowerCase() !== "on") return "PRS is not on";
  return projectsClosedBy(env);
}

/** Whether two real paths are one, or either holds the other. */
const meets = (a, b) => a === b || inside(relative(a, b)) || inside(relative(b, a));

/**
 * The top of the repository that holds `code`: `code` less the folders of its prefix; `code` itself where git finds
 * no repository.
 */
async function topOfCode(code) {
  return topOf(code, await prefixOf(code));
}

/**
 * @typedef {{ok: true, root: string, shown: string}|{ok: false, why: string}} Root where pull requests are kept, as a
 *   real path and as a person reads it; or why none can be, in the words the server says so with as it starts
 */

/**
 * @param {object} options
 * @param {string|undefined} options.env `PR_ROOT` as it was written
 * @param {import("../folder.js").Places} options.places where a project may stand
 * @param {string} options.data the server's data folder
 * @param {string} options.code the server's own project
 * @param {string|null} options.make `MAKE_ROOT`'s real path, when projects are made here
 * @returns {Promise<Root>}
 */
export async function rootFrom({ env, places, data, code, make }) {
  const written = String(env ?? "").trim();
  const said = written || `~/${DEFAULT_NAME}`;
  if (written === "" && places.home === null) return { ok: false, why: "PR_ROOT is not set, and this computer has no home folder to keep pull requests in" };
  const whole = written === "" ? join(places.home, DEFAULT_NAME) : written.startsWith("~/") && places.home ? join(places.home, written.slice(2)) : written;
  if (!isAbsolute(whole)) return { ok: false, why: `PR_ROOT is "${written}", which is not a whole path` };
  const real = await settled(whole);
  if (!placed(real, places).ok) return { ok: false, why: `PR_ROOT is "${said}", where no project may stand` };
  for (const kept of [data, code]) {
    if (meets(real, await settled(kept))) return { ok: false, why: `PR_ROOT is "${said}", which is the server's own data or code, or holds it` };
  }
  if (make && meets(real, await settled(make))) return { ok: false, why: `PR_ROOT is "${said}", which is MAKE_ROOT, or is inside it, or holds it` };
  const top = await topOfCode(await settled(code));
  if (meets(real, top)) return { ok: false, why: `PR_ROOT is "${said}", which is inside the repository of the server's own code, or holds it` };
  return { ok: true, root: real, shown: shown(real, places) };
}

/**
 * The first `gh` along `PATH` that is a file this process may run, by its real path.
 *
 * @param {string|undefined} path `PATH`
 * @returns {string|null}
 */
export function findGh(path) {
  for (const folder of String(path ?? "").split(delimiter)) {
    if (!isAbsolute(folder)) continue;
    const file = join(folder, "gh");
    try {
      const real = realpathSync.native(file);
      if (!statSync(real).isFile()) continue;
      accessSync(real, constants.X_OK);
      return real;
    } catch {
      // No gh here.
    }
  }
  return null;
}
