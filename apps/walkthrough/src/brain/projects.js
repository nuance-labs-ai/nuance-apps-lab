/**
 * The projects this server explains, kept apart: its own, which it was
 * started on, and the folders on this computer that were opened from the
 * page. Each has its own code (`workspace.js`) and its own kept maps
 * (`maps.js`), and is named by an id made from where it is. No project is in
 * force here: whoever asks says which one, and is given that one or none.
 *
 * Who may have which. The server's own project is anyone's who can reach
 * the server. Every other project, the list of them and the opening of one
 * are this computer's alone (`local.js`), and nobody's on a server started
 * with them closed (`closedBy`): one told so, or one that is deployed.
 *
 * What may be opened is a folder the rule in `folder.js` lets in, and a
 * page that names a project in its address has opened it again. What was
 * opened is kept in the server's data folder (`projects.json`: each one's
 * id, path, name and when it was last opened), the 24 opened last, so that
 * a restart knows them. One whose folder is gone is dropped when the list is
 * read. The data folder itself is never a project, nor is a folder inside
 * it: what it holds says where every opened folder is.
 *
 * A page of this computer is told the project it is on, the ones opened
 * before, and the git checkouts that stand beside any of those: folders
 * directly inside the folders that hold them, found by their names alone,
 * with no link followed.
 *
 * Where a folder is stays on this server. A page of this computer is told
 * it for a person to read; the model and the persona are told a project's
 * name and the paths inside it, as they are of the server's own.
 */
import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { lstat, mkdir, readFile, readdir, realpath, rename, stat, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join } from "node:path";

import { openable, placed, shown } from "./folder.js";
import { isLocal } from "./local.js";
import { createMaps } from "./maps.js";
import { MIRROR } from "./make/mirror.js";
import { openWorkspace } from "./workspace.js";

/** How many opened projects are kept, how many of them a page is told of, and how many more it is offered. */
const KEPT = 24;
const RECENT = 8;
const FOUND = 30;
/** The most folders beside a project that are looked at for a checkout. */
const BESIDE_MAX = 2_000;

const ID = /^[0-9a-f]{12}$/;

/** A project's id: the start of the SHA-256 of its folder's real path. */
export const idOf = (path) => createHash("sha256").update(path).digest("hex").slice(0, 12);

/** What a request for a project it may not have is answered with, as a 404. */
export const NO_PROJECT = Object.freeze({ error: "there is no such project here", code: "no_project" });

/** Why a request may open no project at all. */
const TURNED_OFF = Object.freeze({ ok: false, code: "closed", error: "Opening projects is turned off on this server." });
const NOT_HERE = Object.freeze({ ok: false, code: "closed", error: "A project can be opened only on this computer, from the page this server serves." });

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/** `PROJECTS` as it is written when it leaves the projects open, and when it plainly closes them. */
const OPEN_WORDS = new Set(["", "on", "true", "1"]);
const OFF_WORDS = new Set(["off", "false", "0", "no"]);

/**
 * Why a server started in this environment opens no project but its own, in the words it says so with as it
 * starts; `null` for one that opens them. It is closed when it is deployed (`NODE_ENV=production`): what stands
 * in front of a deployed server often runs beside it, and then every request reaches it from its own computer.
 * And it is closed when it is told so: `PROJECTS` opens the projects only left out, or written on, true or 1.
 * Any other word closes them, since whoever wrote one meant to.
 *
 * @param {{PROJECTS?: string, NODE_ENV?: string}} [env]
 * @returns {string|null} "PROJECTS is off", for one
 */
export function closedBy({ PROJECTS, NODE_ENV } = {}) {
  const word = (value) => String(value ?? "").trim().toLowerCase();
  if (word(NODE_ENV) === "production") return "NODE_ENV is production";
  if (OPEN_WORDS.has(word(PROJECTS))) return null;
  return OFF_WORDS.has(word(PROJECTS)) ? "PROJECTS is off" : `PROJECTS is "${String(PROJECTS).trim()}", which is read as off`;
}

/** Projects by name, and two of one name by where they are. */
const byName = (a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }) || a.where.localeCompare(b.where, "en");

/**
 * @typedef {object} Project one project, as the server holds it
 * @property {string} id
 * @property {string} name its folder's name, as the page and the persona say it
 * @property {string} path its folder's real path
 * @property {import("./workspace.js").Workspace} code
 * @property {ReturnType<typeof createMaps>} maps
 * @property {boolean} [started] this server started it (`make/marks.js`): its folder is the one it made, with the
 *   history it began. Any other project is only ever read
 */

/**
 * @typedef {{id: string, name: string, where: string, started?: true}} Listed a project as a page is told of it.
 *   `id` is what the page's address names it by. `where` is its folder for a person to read, with the home folder
 *   written `~`, and empty in an answer to a request that is not this computer's. `started` for one this server
 *   started
 */

/**
 * @typedef {object} Listing what a page is told of the projects
 * @property {boolean} open whether this request may open projects
 * @property {Listed} current the project the request named, when it may have it; else the server's own
 * @property {Listed[]} recent the projects opened before, the last opened first, without `current`
 * @property {Listed[]} found other git checkouts that stand beside those, by name
 * @property {true} [missing] the request named a project it cannot have, and `current` is the server's own
 * @property {string} [error] beside `missing`, why: the sentence a request to open that project's folder would
 *   be answered with, when the folder is there and may not be opened, or when this request may open none. A
 *   project no folder here has comes with no sentence
 */

/**
 * @param {object} options
 * @param {string} options.root the folder of the server's own project
 * @param {string} options.data where the server keeps what it writes: the projects opened, and each one's maps
 * @param {import("./folder.js").Places} options.places where a project may stand
 * @param {boolean} [options.closed] the server explains its own project and no other, to anyone
 * @param {{find: (id: string) => Promise<{id: string, name: string, path: string}|null>}|null} [options.started] the
 *   projects this server started (`make/started.js`): `find` gives the one with an id while its mark holds. Such a
 *   project opens though it holds no file yet
 * @param {string[]} [options.held] more folders the server keeps for itself (where it keeps pull requests): no
 *   project is one of them, inside one, or around one
 * @param {() => number} [options.now]
 * @param {{error?: Function}} [options.log]
 */
export function createProjects({ root, data, places, closed = false, started = null, held = [], now = Date.now, log = console }) {
  const file = join(data, "projects.json");
  /** A folder's code and the maps kept of it, as one project; one this server started says so. */
  const projectOf = (id, name, path, code, made = false) =>
    Object.freeze({ id, name, path, code, maps: createMaps({ workspace: code, folder: join(data, "maps"), log }), ...(made ? { started: true } : {}) });
  /** A folder's code. What the server keeps is no part of it, though it may be inside. */
  const codeOf = (path) => openWorkspace(path, { apart: [data] });
  /** A project started here: its mirror is the server's too, never its code, whatever the project's .gitignore says. */
  const madeCodeOf = (path) => openWorkspace(path, { apart: [data, join(path, dirname(MIRROR))] });

  const ownCode = codeOf(root);
  let ownPath = ownCode.root;
  try {
    ownPath = realpathSync.native(ownCode.root);
  } catch {
    // A folder that is not there has no other path than the one given.
  }
  /** @type {Project} */
  const own = projectOf(idOf(ownPath), ownCode.name, ownPath, ownCode);

  /** What was opened, by id: `{id, path, name, when}`. */
  const kept = new Map();
  /** @type {Map<string, Project>} The opened projects in use: one object for each, for as long as it is kept. */
  const live = new Map();
  /** The list on disk, read once: a promise that it has been. */
  let loaded = null;
  /** The last write of the list: each waits for the one before it. */
  let saving = Promise.resolve();

  async function load() {
    let list;
    try {
      list = JSON.parse(await readFile(file, "utf8"))?.projects;
    } catch {
      return;
    }
    if (!Array.isArray(list)) return;
    const whole = list.filter((entry) => isObject(entry) && typeof entry.path === "string" && isAbsolute(entry.path) && entry.id === idOf(entry.path) && Number.isFinite(entry.when));
    for (const { id, path, when } of whole.sort((a, b) => b.when - a.when).slice(0, KEPT)) kept.set(id, { id, path, name: basename(path), when });
  }
  const ready = () => (loaded ??= load());

  /** Write the list as it stands now, after whatever was being written. */
  function save() {
    const text = `${JSON.stringify({ projects: [...kept.values()].sort((a, b) => b.when - a.when) }, null, 2)}\n`;
    saving = saving.then(async () => {
      try {
        await mkdir(data, { recursive: true });
        // Written beside its place and moved in, so a reader never finds half a list.
        const draft = `${file}.${process.pid}.draft`;
        await writeFile(draft, text);
        await rename(draft, file);
      } catch (error) {
        log?.error?.(`the projects opened could not be kept on disk: ${error instanceof Error ? error.message : String(error)}`);
      }
    });
    return saving;
  }

  function forget(id) {
    kept.delete(id);
    live.delete(id);
  }

  /** A time later than every opening kept, so that what is opened now is the one opened last. */
  const later = () => Math.max(now(), ...[...kept.values()].map((entry) => entry.when + 1));

  /**
   * Whether a kept folder is still there as itself, a folder at its own real path: `there`, `gone`, or `unread`
   * when the disk would not say.
   */
  async function stands(entry) {
    try {
      return (await realpath(entry.path)) === entry.path && (await stat(entry.path)).isDirectory() ? "there" : "gone";
    } catch (error) {
      return error?.code === "ENOENT" || error?.code === "ENOTDIR" ? "gone" : "unread";
    }
  }

  /**
   * The kept projects this server may read, the last opened first. One whose folder is gone is dropped. One
   * that stands where no project may any more, or that the disk would not say of, is kept and left out. The
   * server's own is its own wherever it stands.
   */
  async function standing() {
    await ready();
    const entries = [...kept.values()].filter((entry) => entry.id === own.id || placed(entry.path, places).ok).sort((a, b) => b.when - a.when);
    const state = await Promise.all(entries.map((entry) => (entry.id === own.id ? "there" : stands(entry))));
    const gone = entries.filter((entry, at) => state[at] === "gone");
    for (const entry of gone) forget(entry.id);
    if (gone.length > 0) await save();
    return entries.filter((entry, at) => state[at] === "there");
  }

  /** @returns {Project} the project of a kept entry: the same one each time, while it is started here or not */
  function projectFor(entry, code, made = false) {
    if (entry.id === own.id) return own;
    const known = live.get(entry.id);
    if (!known || known.path !== entry.path || Boolean(known.started) !== made) live.set(entry.id, projectOf(entry.id, entry.name, entry.path, code ?? (made ? madeCodeOf : codeOf)(entry.path), made));
    return live.get(entry.id);
  }

  /** The project this server started with this id, while its mark holds; `null` for any other id. */
  async function startedOf(id) {
    const mark = started && ID.test(id) ? await started.find(id) : null;
    return mark ? projectFor(mark, undefined, true) : null;
  }

  /** Keep a folder as the one opened last, and let the one opened longest ago go past `KEPT`. */
  async function remember({ id, path, name }) {
    // An id is the start of a hash: should two folders ever share one, it is the folder opened last that has it.
    const known = kept.get(id);
    if (known && known.path !== path) forget(id);
    const entry = kept.get(id) ?? { id, path, name, when: 0 };
    entry.when = later();
    kept.set(id, entry);
    for (const old of [...kept.values()].sort((a, b) => b.when - a.when).slice(KEPT)) forget(old.id);
    await save();
    return entry;
  }

  /**
   * Open the folder at `path`, whoever asks: check it, and keep it as the one opened last.
   *
   * @returns {Promise<{ok: true, project: Project} | import("./folder.js").Refusal>}
   */
  async function admit(path) {
    await ready();
    // A project in use is checked through its own code, so that it stays one object.
    const inUse = (folder) => [own, live.get(idOf(folder))].find((project) => project?.path === folder);
    const checked = await openable(path, places, { open: (folder) => inUse(folder)?.code ?? codeOf(folder), apart: [data, ...held], held });
    if (!checked.ok) return checked;
    const entry = await remember({ id: idOf(checked.path), path: checked.path, name: basename(checked.path) });
    return { ok: true, project: projectFor(entry, checked.workspace) };
  }

  /** A page names `project` in its address, which is to have opened it: it is the one opened last from then on. */
  async function visit(project) {
    await ready();
    const newest = Math.max(0, ...[...kept.values()].map((entry) => entry.when));
    if (kept.get(project.id)?.when !== newest) await remember(project);
  }

  /**
   * The git checkouts that stand beside the server's own project and the opened ones, where a project may
   * stand. Only names are read, and no link is followed.
   *
   * @param {{path: string}[]} entries the opened projects
   * @returns {Promise<string[]>} each one's path
   */
  async function beside(entries) {
    const parents = new Set([own.path, ...entries.map((entry) => entry.path)].map((path) => dirname(path)));
    const found = new Set();
    for (const parent of parents) {
      let names;
      try {
        names = (await readdir(parent, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
      } catch {
        continue;
      }
      const folders = names.sort().slice(0, BESIDE_MAX).map((name) => join(parent, name)).filter((folder) => placed(folder, places).ok);
      await Promise.all(
        folders.map(async (folder) => {
          try {
            await lstat(join(folder, ".git"));
            found.add(folder);
          } catch {
            // No checkout.
          }
        }),
      );
    }
    return [...found];
  }

  /**
   * The project with this id, for a request of this computer's; or why the folder that has the id is not opened.
   *
   * @returns {Promise<{ok: true, project: Project} | import("./folder.js").Refusal | null>} `null` for an id
   *   that no folder here has
   */
  async function find(id) {
    if (id === own.id) return { ok: true, project: own };
    if (!ID.test(id)) return null;
    const made = await startedOf(id);
    if (made) return { ok: true, project: made };
    const entries = await standing();
    const entry = entries.find((one) => one.id === id);
    if (entry) return { ok: true, project: projectFor(entry) };
    // A folder that was opened and is there, where no project may stand any more or where it cannot be read; or
    // a checkout the page was offered and nobody has opened. Naming either is opening it.
    const folder = kept.get(id)?.path ?? (await beside(entries)).find((path) => idOf(path) === id);
    if (!folder) return null;
    const opened = await admit(folder);
    if (!opened.ok) return opened;
    return opened.project.id === id ? opened : null;
  }

  /** @returns {Listed} a project, or a folder that could be one, as a page of this computer is told of it */
  const listed = ({ id, path, started: made }) => ({ id, name: id === own.id ? own.name : basename(path), where: shown(path, places), ...(made ? { started: true } : {}) });

  /**
   * Why a request may open no project at all, whatever folder it names.
   *
   * @param {import("./local.js").Carried} carried
   * @returns {{ok: false, code: "closed", error: string}|null} `null` for a request that may open one
   */
  function closedTo(carried) {
    if (closed) return TURNED_OFF;
    // Opening changes what the server keeps, so the request must say its origin, and it must be this server's.
    return isLocal(carried, { signed: true }) ? null : NOT_HERE;
  }

  return {
    /** The server's own project: the one a request that names none is for. */
    own,
    /**
     * The project a request names, for whoever sent it.
     *
     * @param {unknown} id the project the request names, if it names one
     * @param {import("./local.js").Carried} carried
     * @returns {Promise<Project|null>} the server's own for a request that names none; `null` for one this
     *   server does not have, or that this request may not have
     */
    async named(id, carried) {
      if (id === undefined || id === null || id === "") return own;
      if (typeof id !== "string") return null;
      if (id === own.id) return own;
      if (closed || !isLocal(carried)) return null;
      try {
        const found = await find(id);
        return found?.ok ? found.project : null;
      } catch (error) {
        // A project the disk would not give is none for this request: every route that asks answers that, and goes on.
        log?.error?.(`a project could not be read: ${error instanceof Error ? error.message : String(error)}`);
        return null;
      }
    },
    /**
     * What a page is told of the projects: the one it is on, and the ones it could go to.
     *
     * @param {unknown} id the project the page's address names, if it names one
     * @param {import("./local.js").Carried} carried
     * @returns {Promise<Listing>}
     */
    async listing(id, carried) {
      const asked = typeof id === "string" && id !== "" ? id : null;
      if (closed || !isLocal(carried)) {
        // Whether a folder has the id is not this request's to learn: it is told why it may open none.
        const missing = asked !== null && asked !== own.id;
        const why = missing ? { missing: true, error: (closed ? TURNED_OFF : NOT_HERE).error } : {};
        return { open: false, current: { id: own.id, name: own.name, where: "" }, recent: [], found: [], ...why };
      }
      const looked = asked === null ? { ok: true, project: own } : await find(asked);
      const here = looked?.ok ? looked.project : null;
      const current = here ?? own;
      // A request that names none is no visit: a page on another project asks so to learn which the server's own is.
      if (here !== null && here !== own) await visit(here);
      const entries = await standing();
      const recent = await Promise.all(
        entries
          .filter((entry) => entry.id !== current.id)
          .slice(0, RECENT)
          .map(async (entry) => ((await startedOf(entry.id)) ? { ...entry, started: true } : entry)),
      );
      const told = new Set([current.id, ...recent.map((entry) => entry.id)]);
      const found = (await beside(entries))
        .map((path) => listed({ id: idOf(path), path }))
        .filter((project) => !told.has(project.id))
        .sort(byName)
        .slice(0, FOUND);
      const why = here === null ? { missing: true, ...(looked ? { error: looked.error } : {}) } : {};
      return { open: true, current: listed(current), recent: recent.map(listed), found, ...why };
    },
    closedTo,
    /**
     * The real paths of every project this server knows: its own, and each one opened and kept.
     *
     * @returns {Promise<string[]>}
     */
    async known() {
      await ready();
      return [...new Set([own.path, ...[...kept.values()].map((entry) => entry.path)])];
    },
    /**
     * Keep a project this server has just started as the one opened last: the page's list holds it from then on.
     *
     * @param {Project} project
     */
    async opened(project) {
      await ready();
      await remember(project);
    },
    /**
     * Open the folder at `path` as a project, for a request that may.
     *
     * @param {unknown} path as the person wrote it
     * @param {import("./local.js").Carried} carried
     * @returns {Promise<{ok: true, project: Listed} | {ok: false, code: string, error: string}>} `error` is a
     *   sentence the page shows as it is
     */
    async open(path, carried) {
      const refusal = closedTo(carried);
      if (refusal) return refusal;
      const opened = await admit(path);
      return opened.ok ? { ok: true, project: listed(opened.project) } : opened;
    },
  };
}
