/**
 * Which GitHub repository a project's pull requests are of: the one its checkout's `upstream` remote names, or else
 * its `origin`, and only an address of github.com names one. A project that is a folder inside its repository reads
 * that repository's remotes.
 */
import { remoteOf } from "../workspace.js";
import { SAID } from "./words.js";

/** @typedef {{owner: string, name: string}} Repo */

/** What an owner, a repository's name, a pull request's number and a commit are, each whole. */
export const SHAPES = Object.freeze({
  owner: /^[A-Za-z0-9-]{1,39}$/,
  name: /^[A-Za-z0-9_.-]{1,100}$/,
  number: /^[1-9][0-9]{0,6}$/,
  sha: /^[0-9a-f]{40}$/,
});

/** Whether a repository's owner and name are what they say: never a path. */
export const isRepo = (repo) => SHAPES.owner.test(String(repo?.owner)) && SHAPES.name.test(String(repo?.name)) && repo.name !== "." && repo.name !== "..";

const OWNER = `(${SHAPES.owner.source.slice(1, -1)})`;
const NAME = `(${SHAPES.name.source.slice(1, -2)}}?)`;
/** The three ways an address names a repository of github.com: https (with any user or token), scp-like, and ssh. */
const FORMS = [
  new RegExp(`^https://(?:[^@/\\s]+@)?github\\.com/${OWNER}/${NAME}(?:\\.git)?/?$`, "i"),
  new RegExp(`^git@github\\.com:${OWNER}/${NAME}(?:\\.git)?$`, "i"),
  new RegExp(`^ssh://git@github\\.com(?::22)?/${OWNER}/${NAME}(?:\\.git)?$`, "i"),
];

/**
 * The repository an address names, or `null` for one that is not github.com's.
 *
 * @param {unknown} url
 * @returns {Repo|null}
 */
export function repoFrom(url) {
  if (typeof url !== "string") return null;
  for (const form of FORMS) {
    const found = form.exec(url.trim());
    if (!found) continue;
    const [, owner, name] = found;
    if (name === "." || name === "..") return null;
    return { owner, name };
  }
  return null;
}

/**
 * @param {{path: string}} project
 * @returns {Promise<{ok: true, repo: Repo, upstream: boolean}|{ok: false, code: "not_github", why: string}>}
 */
export async function repoOf(project) {
  for (const remote of ["upstream", "origin"]) {
    const repo = repoFrom(await remoteOf(project.path, remote));
    if (repo) return { ok: true, repo, upstream: remote === "upstream" };
  }
  return { ok: false, code: "not_github", why: SAID.notGitHub };
}
