/**
 * Starting a project: its folder made in `MAKE_ROOT`, its history begun, and
 * its mark kept (`marks.js`). Who may ask, and when, is the route's
 * (`routes.js`); this is what is done, and every way it is refused, each in
 * a sentence the page shows as it is.
 *
 * The folder is made with no `recursive`, which checks and makes in one act:
 * it fails over a folder, a file or a link of that name, and over a name that
 * differs only by case on a disk that does not tell cases apart. Nothing is
 * ever merged into what stands. A folder made and then not begun (git
 * failed) stays: the app deletes no folder.
 */
import { mkdir, realpath, stat, statfs } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";

import { CLOSED } from "../../make/words.js";
import { idOf } from "../projects.js";
import { createGit, hasGit } from "./git.js";

/** A project's name: its folder's, as the page and the persona say it. Six digits at most, however split. */
export const NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;
const SEVEN_DIGITS = /(?:\d-*){7}/;
/** The room a start, or a change, needs on the disk. */
export const ROOM_MIN = 64 * 1024 * 1024;

/** Every refusal of a start: its code, its status and its sentence. */
export const STARTS = Object.freeze({
  closed: { status: 403, error: CLOSED.closed },
  bad_name: { status: 400, error: "A project's name is made of small letters, digits and dashes, 40 at most, like tide-times." },
  taken: { status: 409, error: (name, where) => `There is already something called ${name} in ${where}. Say another name.` },
  no_git: { status: 503, error: "Starting a project needs git on this computer. In Terminal, run xcode-select --install, then start this server again." },
  no_room: { status: 507, error: "There isn't room on this computer's disk to start a project. Make some room, then say build it again." },
  failed: { status: 500, error: "Couldn't start the project. Try again, or with another name." },
});

/** @returns {{ok: false, code: string, status: number, error: string}} */
const refused = (code, ...words) => {
  const { status, error } = STARTS[code];
  return { ok: false, code, status, error: typeof error === "function" ? error(...words) : error };
};

/** Whether a project's name may be a folder's here. */
export const nameOk = (name) => typeof name === "string" && NAME.test(name) && !SEVEN_DIGITS.test(name);

/** The free room on the disk that holds `path`, or as far up as it is there. */
export async function roomAt(path) {
  for (let at = path; ; at = join(at, "..")) {
    try {
      const fs = await statfs(at);
      return fs.bavail * fs.bsize;
    } catch {
      if (at === "/" || at === join(at, "..")) return 0;
    }
  }
}

/** A port of this computer's loopback that nothing listens on now, as the system gives one. */
export function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

/**
 * A free port of the loopback that no project's mark holds: two projects never share an origin, and with it their
 * pages' memory in the browser.
 *
 * @param {{list: () => Promise<{port: number}[]>}} marks
 * @param {() => Promise<number>} [free]
 * @returns {Promise<number>}
 */
export async function portFor(marks, free = freePort) {
  const held = new Set((await marks.list()).map((mark) => mark.port));
  for (let tries = 0; tries < 20; tries += 1) {
    const port = await free();
    if (!held.has(port)) return port;
  }
  throw new Error("no free port that no project holds");
}

/**
 * @param {object} options
 * @param {import("./root.js").Root} options.root where projects are made, or why none may be
 * @param {ReturnType<import("./marks.js").createMarks>} options.marks
 * @param {() => Promise<boolean>} [options.gitThere] whether this computer has git; asked until it says yes
 * @param {(path: string) => Promise<number>} [options.room] the free room on the disk under a path
 * @param {() => Promise<number>} [options.port] a port for the project's made page
 * @param {() => number} [options.now]
 * @param {{error?: Function}} [options.log]
 */
export function createStarter({ root, marks, gitThere = () => hasGit(), room = roomAt, port = () => portFor(marks), now = Date.now, log = console }) {
  let git = false;

  /**
   * Start the project `name`.
   *
   * @param {unknown} name
   * @returns {Promise<{ok: true, mark: import("./marks.js").Mark}|{ok: false, code: string, status: number, error: string}>}
   */
  async function start(name) {
    if (!root.ok) return refused("closed");
    if (!nameOk(name)) return refused("bad_name");
    git ||= await gitThere();
    if (!git) return refused("no_git");
    if ((await room(root.root)) < ROOM_MIN) return refused("no_room");
    await mkdir(root.root, { recursive: true });
    const path = join(root.root, name);
    try {
      await mkdir(path);
    } catch (error) {
      if (error?.code === "EEXIST") return refused("taken", name, root.shown);
      log?.error?.(`a project's folder could not be made: ${error instanceof Error ? error.message : String(error)}`);
      return error?.code === "ENOSPC" ? refused("no_room") : refused("failed");
    }
    try {
      // The folder is the one just made, at its real path: nothing stood in its way.
      const real = await realpath(path);
      if (real !== path) return refused("failed");
      const first = await createGit(real).begin();
      const info = await stat(real);
      const mark = { id: idOf(real), path: real, name, when: now(), dev: info.dev, ino: info.ino, root: first, port: await port() };
      await marks.add(mark);
      return { ok: true, mark };
    } catch (error) {
      log?.error?.(`a project could not be begun: ${error instanceof Error ? error.detail || error.message : String(error)}`);
      return refused("failed");
    }
  }

  return { start };
}
