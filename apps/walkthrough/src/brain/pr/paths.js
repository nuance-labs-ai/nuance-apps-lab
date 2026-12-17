/**
 * One world of paths. Every path the model, the page and the board handle is written from the project's folder, as
 * the checkout's own listing names them; the store's git speaks from the repository's top. The project's prefix is
 * its folder inside its repository (`""` at the top, else `"apps/tide/"`). A file of the repository outside that
 * folder is written from the folder upward, with leading `../`, which no path inside it can be. This module alone
 * turns one form into the other.
 */
import { posix, resolve } from "node:path";

/**
 * The top of the repository that holds a folder, given the folder's prefix; the folder itself with none.
 *
 * @param {string} path the folder's whole path
 * @param {string|null} prefix
 * @returns {string}
 */
export const topOf = (path, prefix) => (prefix ? resolve(path, ...prefix.split("/").filter(Boolean).map(() => "..")) : path);

/**
 * A path from the repository's top, in the project's form.
 *
 * @param {string} prefix
 * @param {string} repoPath
 * @returns {{path: string, outside: boolean}}
 */
export function fromRepo(prefix, repoPath) {
  if (repoPath.startsWith(prefix)) return { path: repoPath.slice(prefix.length), outside: false };
  return { path: posix.relative(prefix.slice(0, -1), repoPath), outside: true };
}

/**
 * A path in the project's form, from the repository's top; `null` for one that is not a path, would leave the
 * repository's top, or is not the one way that file is written.
 *
 * @param {string} prefix
 * @param {unknown} path
 * @returns {string|null}
 */
export function toRepo(prefix, path) {
  if (typeof path !== "string" || path === "" || path.startsWith("/") || path.includes("\0") || path.includes("\\")) return null;
  const parts = path.split("/");
  const climbs = parts.findIndex((part) => part !== "..");
  if (climbs === -1) return null;
  if (parts.slice(climbs).some((part) => part === "" || part === "." || part === "..")) return null;
  if (climbs > prefix.split("/").filter(Boolean).length) return null;
  const joined = posix.join(prefix, path);
  return fromRepo(prefix, joined).path === path ? joined : null;
}
