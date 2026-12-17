/**
 * Writing in one project's folder, on the disk: a file made or replaced
 * whole, moved, or taken away, inside the folder by its real path and never
 * through a link.
 *
 * A file is never written in place. Its text goes to a draft beside it,
 * opened so that it can only be a new file and so that no link on the way is
 * followed (`O_CREAT | O_EXCL | O_NOFOLLOW`, and on a Mac `O_NOFOLLOW_ANY`,
 * which refuses a link anywhere on the path), and the draft is renamed into
 * place: a reader finds the old file or the new one, whole. A rename takes a
 * link's place and leaves what it led to alone, and so does it a hard link's,
 * but neither is written over here: what stands at the path is nothing or a
 * plain file with one name. Every folder on the way is a folder and no link,
 * made one at a time, and is looked at again once the file is in place.
 *
 * This module knows the folder and nothing else: not git, not the model, not
 * the path rule's names (`paths.js`), which come first.
 */
import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, readFile, realpath, rename, rmdir, stat, unlink } from "node:fs/promises";
import { join, relative } from "node:path";

/**
 * macOS's flag that refuses a link anywhere on the path, as Node passes it on; the system refuses it beside
 * `O_NOFOLLOW`, which it holds. Other systems have none, and `O_NOFOLLOW` guards the last name alone.
 */
export const NOFOLLOW_ANY = process.platform === "darwin" ? 0x20000000 : 0;
/** How a draft is opened: a new file, never one that stands, never through a link. */
export const DRAFT_FLAGS = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (NOFOLLOW_ANY || constants.O_NOFOLLOW);
/** Every file written runs on no double press. */
export const MODE = 0o644;
/** A draft's name: its file's, behind a dot, with a mark of its own. No path the model writes can be one. */
const DRAFT = /^\..+\.wt-draft-[A-Za-z0-9_-]{12}$/;

/** Something on the disk that is not as a write needs it, said so the model can act on it. */
export class DiskError extends Error {
  constructor(message) {
    super(message);
    this.name = "DiskError";
  }
}

/**
 * @param {string} root the project's folder, by its real path
 * @param {{dev?: number, ino?: number}} [folder] the two numbers the disk knows the started project's folder by: a
 *   folder put in its place has others, and nothing is written there
 */
export function createDisk(root, { dev, ino } = {}) {
  /** The project's folder is still itself: not gone, not a link put in its place, not another folder of its name. */
  async function stands() {
    let real;
    try {
      real = await realpath(root);
    } catch {
      throw new DiskError("The project's folder is not there any more. Nothing is written.");
    }
    if (real !== root) throw new DiskError("The project's folder is not where it was. Nothing is written.");
    if (dev === undefined) return;
    const info = await stat(root).catch(() => null);
    if (!info || info.dev !== dev || info.ino !== ino) throw new DiskError("This project's folder isn't the one started here any more. Nothing is written.");
  }

  /** The folders on the way to `path`, each a folder and no link; made, one at a time, where `make` says. */
  async function folders(path, { make }) {
    const parts = path.split("/").slice(0, -1);
    let at = root;
    for (const part of parts) {
      at = join(at, part);
      let info = await lstat(at).catch(() => null);
      if (!info && make) {
        await mkdir(at).catch((error) => {
          if (error?.code !== "EEXIST") throw new DiskError(error?.code === "ENOSPC" ? "There isn't room on this computer's disk." : `"${path}" could not be written: its folder could not be made.`);
        });
        info = await lstat(at).catch(() => null);
      }
      if (!info) return null;
      if (info.isSymbolicLink()) throw new DiskError(`"${path}" has a link on its way. Nothing is written through a link.`);
      if (!info.isDirectory()) throw new DiskError(`"${path}" has a file where a folder would be.`);
    }
    return at;
  }

  /** What stands at `path`: nothing (`null`), or a plain file with one name; anything else is refused. */
  async function standing(path) {
    const info = await lstat(join(root, path)).catch(() => null);
    if (!info) return null;
    if (info.isSymbolicLink()) throw new DiskError(`"${path}" is a link. Nothing is written through a link.`);
    if (info.isDirectory()) throw new DiskError(`"${path}" is a folder.`);
    if (!info.isFile()) throw new DiskError(`"${path}" is not a plain file.`);
    if (info.nlink > 1) throw new DiskError(`"${path}" has a second name on this disk. It is not written over.`);
    return info;
  }

  /** The folder of `path` is where it was, and what stands there is the file just put. */
  async function lookAgain(path, folder) {
    if ((await realpath(folder).catch(() => null)) !== folder) throw new DiskError(`"${path}" moved on the disk while it was written.`);
    const info = await lstat(join(root, path)).catch(() => null);
    if (!info?.isFile() || info.nlink > 1) throw new DiskError(`"${path}" changed on the disk while it was written.`);
  }

  /** Folders that `path` left empty, from the deepest up, the project's top aside. */
  async function prune(path) {
    const parts = path.split("/").slice(0, -1);
    for (let at = parts.length; at > 0; at -= 1) {
      try {
        await rmdir(join(root, ...parts.slice(0, at)));
      } catch {
        return;
      }
    }
  }

  /** A write's own work: its draft made, filled and renamed into place; a draft that is not renamed is taken away. */
  async function put(path, text, draft, folder, there) {
    let handle;
    try {
      handle = await open(draft, DRAFT_FLAGS, MODE);
    } catch (error) {
      throw new DiskError(error?.code === "ENOSPC" ? "There isn't room on this computer's disk." : `"${path}" could not be written.`);
    }
    try {
      await handle.writeFile(text, "utf8");
      await handle.chmod(MODE);
      await handle.sync();
    } catch (error) {
      await handle.close().catch(() => {});
      await unlink(draft).catch(() => {});
      throw new DiskError(error?.code === "ENOSPC" ? "There isn't room on this computer's disk." : `"${path}" could not be written.`);
    }
    await handle.close();
    // What stood at the path when the draft was begun may have become something else: looked at once more.
    try {
      await standing(path);
      await rename(draft, join(root, path));
    } catch (error) {
      await unlink(draft).catch(() => {});
      throw error instanceof DiskError ? error : new DiskError(`"${path}" could not be written.`);
    }
    await lookAgain(path, folder);
    return { kind: there ? "changed" : "new" };
  }

  return {
    root,
    /**
     * The text of a plain file of the project, or `null` when none stands there or it is not text.
     *
     * @param {string} path
     * @returns {Promise<string|null>}
     */
    async read(path) {
      try {
        await stands();
        if (!(await folders(path, { make: false }))) return null;
        if (!(await standing(path))) return null;
        const text = await readFile(join(root, path), "utf8");
        return text.includes("\u0000") ? null : text;
      } catch {
        return null;
      }
    },
    /**
     * Put `text` at `path`, whole: a new file, or the whole of one that stands.
     *
     * @param {string} path a path the rule let through
     * @param {string} text
     * @param {{open?: (draft: string) => Promise<void>, close?: (draft: string) => Promise<void>}} [drafts] told the
     *   draft's path, from the project's top, before it is made and once it is gone, so that a write cut off in the
     *   middle leaves no draft nobody knows of
     * @returns {Promise<{kind: "new"|"changed"}>}
     */
    async write(path, text, drafts = {}) {
      await stands();
      const folder = await folders(path, { make: true });
      const there = await standing(path);
      const name = path.split("/").pop();
      const draft = join(folder, `.${name}.wt-draft-${randomBytes(9).toString("base64url")}`);
      const named = relative(root, draft);
      await drafts.open?.(named);
      try {
        return await put(path, text, draft, folder, there);
      } finally {
        await drafts.close?.(named);
      }
    },
    /**
     * Move one plain file to where nothing stands.
     *
     * @param {string} from
     * @param {string} to
     */
    async move(from, to) {
      await stands();
      if (!(await folders(from, { make: false })) || !(await standing(from))) throw new DiskError(`There is no file ${from}.`);
      const folder = await folders(to, { make: true });
      if (await lstat(join(root, to)).catch(() => null)) throw new DiskError(`Something stands at ${to} already.`);
      await rename(join(root, from), join(root, to)).catch(() => {
        throw new DiskError(`${from} could not be moved: the disk refused it.`);
      });
      await lookAgain(to, folder);
      await prune(from);
    },
    /**
     * Take one plain file away, and the folders it leaves empty.
     *
     * @param {string} path
     */
    async remove(path) {
      await stands();
      if (!(await folders(path, { make: false })) || !(await standing(path))) throw new DiskError(`There is no file ${path}.`);
      await unlink(join(root, path)).catch(() => {
        throw new DiskError(`${path} could not be deleted: the disk refused it.`);
      });
      await prune(path);
    },
    /** Take away a folder `path` would leave empty: what a file taken back left behind. */
    prune,
    /**
     * Drafts a write left behind when the server died in it: the ones named, from the project's top, and no other
     * file, however it is named; never through a link.
     *
     * @param {unknown[]} named the drafts the change's note names
     * @returns {Promise<number>} how many
     */
    async sweep(named) {
      let swept = 0;
      for (const path of named) {
        if (typeof path !== "string" || path.startsWith("/") || path.split("/").some((part) => part === "" || part === "." || part === "..")) continue;
        if (!DRAFT.test(path.split("/").pop())) continue;
        try {
          if (!(await folders(path, { make: false }))) continue;
          const info = await lstat(join(root, path)).catch(() => null);
          if (!info?.isFile()) continue;
          await unlink(join(root, path));
          swept += 1;
        } catch {
          // A draft behind a link, or one already gone, is left alone.
        }
      }
      return swept;
    },
  };
}
