/**
 * One commit of a pull request, read as a workspace (`../workspace.js`'s): the project's folder at that commit, and
 * the files of the change that lie outside it, each by its path in the project's form (`paths.js`). Everything is
 * read from the store, through the git it hands over behind its guard; nothing is written out, and nothing is read
 * from the disk, so a file of the same name in the checkout is never what is read.
 */
import { FILES_MAX, FILE_MAX, SEARCH_MAX, listable, matchOf } from "../workspace.js";
import { fromRepo, toRepo } from "./paths.js";

/**
 * @typedef {import("../workspace.js").Workspace & {outside: () => Promise<{path: string, bytes: number, shown: string}[]>}} At
 *   a commit as a workspace, with the change's files outside the project's folder that are files of the commit
 */

/**
 * @param {object} options
 * @param {{tree: (commit: string) => Promise<{path: string, blob: string, size: number}[]>, blob: (blob: string) => Promise<Buffer>}} options.git
 *   the store's reader (`git.js`)
 * @param {(commit: string, query: string, pathspec: string) => Promise<string>} options.grep the store's search
 * @param {string} options.commit
 * @param {{files: {path: string, from?: string, outside?: true}[]}} options.change the change of the pin this commit
 *   is a side of
 * @param {string} options.prefix the project's folder in its repository, as that pin read it
 * @param {string} options.name the project's name
 * @returns {At}
 */
export function workspaceAt({ git, grep, commit, change, prefix, name }) {
  /** The commit's files by their path from the repository's top: read once. */
  let tree = null;
  const treeOf = () =>
    (tree ??= git.tree(commit).then((entries) => new Map(entries.map((entry) => [entry.path, entry])))).catch((error) => {
      tree = null;
      throw error;
    });
  /** What a commit's file is listed as, when it may be listed: its path in the project's form and its size. */
  const listed = (path, entry) => (entry && listable(entry.path) && entry.size <= FILE_MAX ? { path, bytes: entry.size } : null);

  let lists = null;
  async function list() {
    if (lists) return lists;
    const entries = await treeOf();
    // A moved file's Before path inside the folder is the change's too: at Before it is where the file is.
    const changed = new Set(change.files.flatMap((row) => [row.outside ? null : row.path, row.from && !row.from.startsWith("../") ? row.from : null]).filter((path) => path !== null));
    const inside = [];
    for (const [repoPath, entry] of entries) {
      if (!repoPath.startsWith(prefix)) continue;
      const file = listed(repoPath.slice(prefix.length), entry);
      if (file) inside.push(file);
    }
    // The change's own files come first to the cut, then the rest by path; the listing is by path.
    inside.sort((a, b) => Number(changed.has(b.path)) - Number(changed.has(a.path)) || a.path.localeCompare(b.path));
    const files = inside.slice(0, FILES_MAX).sort((a, b) => a.path.localeCompare(b.path));
    const climbing = [];
    for (const row of change.files) {
      for (const path of [row.outside ? row.path : null, row.from?.startsWith("../") ? row.from : null]) {
        if (path === null || climbing.some((file) => file.path === path)) continue;
        const repoPath = toRepo(prefix, path);
        const file = repoPath && listed(path, entries.get(repoPath));
        if (file) climbing.push({ ...file, shown: repoPath });
      }
    }
    lists = { files, more: inside.length - files.length, byPath: new Map([...files, ...climbing].map((file) => [file.path, file])), outside: climbing };
    return lists;
  }

  async function read(path) {
    if (typeof path !== "string") return null;
    const repoPath = toRepo(prefix, path);
    if (repoPath === null || !(await list()).byPath.has(path)) return null;
    const entry = (await treeOf()).get(repoPath);
    const text = (await git.blob(entry.blob)).toString("utf8");
    return text.includes("\u0000") ? null : text;
  }

  return {
    name,
    files: async () => (await list()).files,
    unlisted: async () => ({ more: (await list()).more, atLeast: false }),
    outside: async () => (await list()).outside,
    read,
    /** Lines holding `query`, whatever its case, in the project's folder alone; `under` names a folder or a file of it whole. */
    async search(query, { under = "", max = SEARCH_MAX } = {}) {
      const needle = String(query);
      if (needle.trim() === "") return [];
      const folder = String(under).replace(/\/+$/, "");
      if (folder.startsWith("..")) return [];
      const pathspec = folder === "" ? prefix.replace(/\/$/, "") : toRepo(prefix, folder);
      if (pathspec === null) return [];
      const { byPath } = await list();
      const matches = [];
      for (const record of (await grep(commit, needle, pathspec)).split("\n")) {
        if (matches.length >= max) break;
        const [named, line, text] = record.split("\0");
        if (text === undefined) continue;
        const { path, outside } = fromRepo(prefix, named.slice(commit.length + 1));
        if (outside || !byPath.has(path)) continue;
        matches.push(matchOf(path, Number(line) - 1, text));
      }
      return matches;
    },
  };
}
