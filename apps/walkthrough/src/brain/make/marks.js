/**
 * The marks: which folders this server started, kept in its data folder
 * (`started.json`), never in a project.
 *
 * A mark is `{id, path, name, when, dev, ino, root, port}`: the project's id
 * (`../projects.js`, from its real path), the folder's real path and name,
 * when it was started, the two numbers the disk knows the folder by, the
 * first step of its history, and the port its made page is opened on. A
 * folder is started here only while they agree: one moved or copied is
 * another folder, one swapped in under the same name has another number of
 * its own, and one whose history was replaced has another first step. Such
 * a folder is a project like any other, opened to be read. Of the two
 * numbers only the folder's own (`ino`) is the disk's to keep: the system
 * numbers a volume anew when it starts (`dev`), so a folder at its place,
 * with its own number and its history's first step, is the one started
 * here, and its mark takes the volume's number of the day.
 *
 * Nothing the model reads or writes can make a mark: the file is in the data
 * folder, which is in no project, and no tool starts anything.
 */
import { lstat, mkdir, readFile, realpath, rename, stat, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";

import { createGit } from "./git.js";

const ID = /^[0-9a-f]{12}$/;
const COMMIT = /^[0-9a-f]{40}$/;

/**
 * @typedef {{id: string, path: string, name: string, when: number, dev: number, ino: number, root: string, port: number}} Mark
 */

const isMark = (entry) =>
  entry !== null &&
  typeof entry === "object" &&
  typeof entry.id === "string" &&
  ID.test(entry.id) &&
  typeof entry.path === "string" &&
  isAbsolute(entry.path) &&
  typeof entry.name === "string" &&
  Number.isFinite(entry.when) &&
  Number.isFinite(entry.dev) &&
  Number.isFinite(entry.ino) &&
  typeof entry.root === "string" &&
  COMMIT.test(entry.root) &&
  Number.isInteger(entry.port) &&
  entry.port >= 0 &&
  entry.port < 65_536;

/**
 * @param {object} options
 * @param {string} options.data the server's data folder
 * @param {{error?: Function}} [options.log]
 */
export function createMarks({ data, log = console }) {
  const file = join(data, "started.json");
  /** @type {Map<string, Mark>} */
  const marks = new Map();
  let loaded = null;
  let saving = Promise.resolve();

  async function load() {
    let list;
    try {
      list = JSON.parse(await readFile(file, "utf8"))?.marks;
    } catch {
      return;
    }
    if (!Array.isArray(list)) return;
    for (const entry of list.filter(isMark)) marks.set(entry.id, { ...entry });
  }
  const ready = () => (loaded ??= load());

  /** Write the marks as they stand, after whatever was being written; a reader never finds half the file. */
  function save() {
    const text = `${JSON.stringify({ marks: [...marks.values()].sort((a, b) => a.when - b.when) }, null, 2)}\n`;
    saving = saving.then(async () => {
      try {
        await mkdir(data, { recursive: true });
        const draft = `${file}.${process.pid}.draft`;
        await writeFile(draft, text);
        await rename(draft, file);
      } catch (error) {
        log?.error?.(`the started projects could not be kept on disk: ${error instanceof Error ? error.message : String(error)}`);
      }
    });
    return saving;
  }

  return {
    /** @returns {Promise<Mark[]>} */
    async list() {
      await ready();
      return [...marks.values()].map((mark) => ({ ...mark }));
    },
    /** @returns {Promise<Mark|null>} */
    async get(id) {
      await ready();
      const mark = typeof id === "string" ? marks.get(id) : undefined;
      return mark ? { ...mark } : null;
    },
    /** Keep a mark, in place of any of the same id. @param {Mark} mark */
    async add(mark) {
      await ready();
      if (!isMark(mark)) throw new Error("a mark is not whole");
      marks.set(mark.id, { ...mark });
      await save();
    },
    /** The port a project's made page is opened on, kept from now on. */
    async port(id, port) {
      await ready();
      const mark = marks.get(id);
      if (!mark || mark.port === port) return;
      mark.port = port;
      await save();
    },
    /**
     * Whether the folder of `mark` is still the one this server started: there at its real path, by its own number,
     * with a history of its own whose first step is the mark's. A volume the system has numbered anew since the mark
     * was kept is looked at by its history whatever `how` says, and the mark then takes the volume's number as it is
     * now (in `mark` and on disk), so that what is asked before each write agrees with it.
     *
     * @param {Mark} mark
     * @param {{history?: boolean}} [how] `history: false` looks at the folder alone, not at its history: for what is
     *   asked often, where running git each time would cost too much
     * @returns {Promise<{ok: true}|{ok: false, why: string}>}
     */
    async verify(mark, { history = true } = {}) {
      try {
        if ((await realpath(mark.path)) !== mark.path) return { ok: false, why: "moved" };
        const info = await stat(mark.path);
        if (!info.isDirectory() || info.ino !== mark.ino) return { ok: false, why: "another folder" };
        const renumbered = info.dev !== mark.dev;
        if (!history && !renumbered) return { ok: true };
        const dotGit = await lstat(join(mark.path, ".git"));
        if (!dotGit.isDirectory()) return { ok: false, why: "no history" };
        const git = createGit(mark.path);
        if (!(await git.own()).ok) return { ok: false, why: "another history" };
        if ((await git.rootOf()) !== mark.root) return { ok: false, why: "another history" };
        if (renumbered) {
          mark.dev = info.dev;
          await ready();
          const kept = marks.get(mark.id);
          if (kept && kept.path === mark.path && kept.ino === mark.ino && kept.root === mark.root) {
            kept.dev = info.dev;
            await save();
          }
        }
        return { ok: true };
      } catch {
        return { ok: false, why: "gone" };
      }
    },
  };
}
