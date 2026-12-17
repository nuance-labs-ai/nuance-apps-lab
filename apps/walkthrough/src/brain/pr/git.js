/**
 * The server's own copies of the repositories whose pull requests are opened: one bare repository each, under
 * `PR_ROOT/store/<owner>/<name>.git`, that borrows the objects of the person's checkouts of that repository and
 * writes only into itself. Its one fetch brings a pull request's head and its base branch's tip, under
 * `refs/walkthrough/<n>/`, from an address and by a protocol it was made with, and from nowhere else. Its reads are
 * the change between two commits, a search, and the files and bytes of a commit.
 *
 * Git is run held (`../make/git.js`'s `HELD`, `gitEnv`), never by a shell, and before every command the store is made
 * certain to lie in `PR_ROOT/store`, and neither it nor `PR_ROOT` inside any project the server knows, nor inside
 * the repository around one: the person's checkout is never written. The token never passes through the server:
 * git asks the person's own gh for it, as its credential helper, with the person's real home for gh alone.
 *
 * This is the one module of pull requests that makes a `createGit`, and it hands one over only behind that guard.
 */
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { lstat, mkdir, rename, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";

import { inside, settled } from "../folder.js";
import { HELD, createGit, gitEnv } from "../make/git.js";
import { FILE_MAX } from "../workspace.js";
import { SHAPES, isRepo } from "./repo.js";
import { SAID } from "./words.js";

/** The store could not do what was asked: `code` is `store`, or `room` when the disk is full. */
export class StoreError extends Error {
  constructor(detail = "", code = "store") {
    super(SAID.store);
    this.name = "StoreError";
    this.code = code;
    this.detail = detail;
  }
}

/** How long a fetch may take, and any other command. */
const FETCH_MS = 300_000;
const READ_MS = 120_000;

const { number: NUMBER, sha: SHA } = SHAPES;

/** A file past the size a file is read at is counted as not text by the two passes, so that no patch carries it. */
const BIG = ["-c", `core.bigFileThreshold=${FILE_MAX}`];

/** A word as the shell git runs its helper with reads it whole: in single quotes, a quote in it closed and opened. */
const quoted = (word) => `'${String(word).replaceAll("'", "'\\''")}'`;

/** Whether `path` is `folder` or lies inside it. */
const within = (folder, path) => path === folder || inside(relative(folder, path));

/**
 * @typedef {object} Store one repository's copy
 * @property {string} path
 * @property {(borrow: string[]) => Promise<void>} prepare make it if it is not there, and borrow the objects of
 *   these git folders (the common folders of the checkouts of this repository, the opened one first)
 * @property {(number: number, baseOid: string) => Promise<void>} fetch the pull request's head and its base's tip
 * @property {(number: number, which: "head"|"base-tip") => Promise<string|null>} commit the commit a ref names
 * @property {(sha: string) => Promise<boolean>} has whether the store holds that commit, its own or borrowed
 * @property {(a: string, b: string) => Promise<string|null>} mergeBase
 * @property {(base: string, head: string) => Promise<string>} numstat `diff --numstat -z -M`, the whole repository
 * @property {(base: string, head: string) => Promise<string>} patch `diff -U0 -M`, the whole repository
 * @property {(commit: string, query: string, pathspec: string) => Promise<string>} grep `grep -z` at a commit;
 *   `pathspec` `""` for the whole commit
 * @property {() => {tree: Function, blob: Function}} reader the commit's files and bytes, each read behind the guard
 */

/**
 * @param {object} options
 * @param {string} options.root `PR_ROOT`'s real path
 * @param {{protocol: "https"|"file", base: string}} options.origin where the one fetch reads from: GitHub's address,
 *   or a test's folder; nothing a request carries sets it
 * @param {string} options.gh gh's whole path, for git's credential helper
 * @param {string} options.home the person's real home, for gh alone
 * @param {() => Promise<string[]>} options.known the folders no store may lie in: every known project, the top of
 *   its repository, and its common git folder
 * @param {{log?: Function}} [options.log]
 * @param {typeof execFile} [options.exec]
 */
export function createStore({ root, origin, gh, home, known, log = console, exec = execFile }) {
  const stores = join(root, "store");
  /** The folders no store may lie in, as `known` gave them at the last `begin`. */
  let held = null;

  /** Throw unless the store at `path` lies in `PR_ROOT/store`, and neither it nor `PR_ROOT` in a known folder. */
  async function guard(path) {
    held ??= await known();
    // Followed as far as the folders are there: the guard comes before anything is made.
    const real = await settled(path);
    const realRoot = await settled(root);
    const refused = !within(join(realRoot, "store"), real) || held.some((folder) => within(folder, real) || within(folder, realRoot));
    if (refused) {
      log?.log?.("pr git refused: the store would be inside a project");
      throw new StoreError("the store would be inside a project");
    }
  }

  /** Run one git command in `cwd`, held, after the guard; its output, or a `StoreError` unless its exit is `ok`. */
  async function git(store, args, { more = [], env = {}, timeout = READ_MS, ok = [0], cwd = store } = {}) {
    await guard(store);
    log?.log?.(`pr git: ${args[0]}`);
    return new Promise((resolve, reject) => {
      exec("git", [...HELD, ...more, "-C", cwd, ...args], { env: { ...gitEnv(cwd), ...env }, timeout, maxBuffer: 64_000_000, encoding: "utf8" }, (error, stdout) => {
        const code = error ? (typeof error.code === "number" ? error.code : -1) : 0;
        if (ok.includes(code)) resolve({ code, stdout: String(stdout ?? "") });
        else reject(new StoreError(`git ${args[0]} failed with ${error?.signal ?? code}`));
      });
    });
  }

  /** The prepare under way for each store, by its path. */
  const preparing = new Map();

  /** Make `PR_ROOT` and then each of `paths` if it is not there, one part at a time, each a folder and no link. */
  async function folder(...paths) {
    for (const at of [root, ...paths]) {
      const info = await lstat(at).catch(() => null);
      if (info === null) await mkdir(at).catch((error) => (error?.code === "EEXIST" ? null : Promise.reject(new StoreError(String(error)))));
      const made = await lstat(at);
      if (made.isSymbolicLink() || !made.isDirectory()) throw new StoreError(`${at} is not a folder of its own`);
    }
  }

  return {
    /**
     * Make `PR_ROOT` and gh's own empty folder in it, after the guard: neither is made inside or around a project.
     *
     * @returns {Promise<string>} gh's folder
     */
    async own() {
      await guard(stores);
      const path = join(root, "gh");
      await folder(path);
      return path;
    },
    /** Ask, once for this open, which folders no store may lie in. */
    async begin() {
      held = await known();
    },
    /**
     * The copy of one repository.
     *
     * @param {{owner: string, name: string}} repo
     * @returns {Store}
     */
    of(repo) {
      if (!isRepo(repo)) throw new StoreError("not a repository's name");
      const owner = join(stores, repo.owner);
      const path = join(owner, `${repo.name}.git`);
      const run = (args, options) => git(path, args, options);
      const commitOf = async (args) => {
        const { code, stdout } = await run(args, { ok: [0, 1] });
        const sha = stdout.trim();
        return code === 0 && SHA.test(sha) ? sha : null;
      };
      /** Make the store if it is not there, and write the folders it borrows. */
      async function prepared(borrow) {
        await guard(path);
        await folder(stores, owner);
        if (!(await lstat(join(path, "HEAD")).catch(() => null))) {
          await git(path, ["init", "--bare", "--quiet", "--template=", path], { cwd: owner });
          await run(["config", "gc.auto", "0"]);
        }
        await guard(path);
        for (const at of [path, join(path, "objects"), join(path, "objects/info")]) {
          const info = await lstat(at).catch(() => null);
          if (info === null && at.endsWith("info")) await mkdir(at);
          else if (!info || info.isSymbolicLink() || !info.isDirectory()) throw new StoreError(`${at} is not a folder of its own`);
        }
        // Git reads the file a line a folder: a path that holds a line end would name another folder.
        const kept = [...new Set(borrow)].filter((dir) => !/[\n\r]/.test(dir));
        if (kept.length < new Set(borrow).size) log?.log?.("pr git: a borrowed folder whose path holds a line end is left out");
        const lines = kept.map((dir) => `${join(dir, "objects")}\n`).join("");
        const file = join(path, "objects/info/alternates");
        // Each open writes a draft of its own: two at once never take each other's.
        const draft = `${file}.${process.pid}.${randomBytes(6).toString("hex")}.draft`;
        await writeFile(draft, lines, { flag: "w" });
        await rename(draft, file);
      }

      return {
        path,
        prepare(borrow) {
          // One repository's opens make and borrow one after another: two at once would race to make the same folders.
          const last = preparing.get(path) ?? Promise.resolve();
          const next = last.then(() => prepared(borrow), () => prepared(borrow));
          const settledNext = next.catch(() => {});
          preparing.set(path, settledNext);
          settledNext.then(() => preparing.get(path) === settledNext && preparing.delete(path));
          return next;
        },
        async fetch(number, baseOid) {
          if (!NUMBER.test(String(number)) || !SHA.test(baseOid)) throw new StoreError("not a pull request's number or a commit");
          const { protocol, base } = origin;
          const helper = `!HOME=${quoted(home)} ${quoted(gh)} auth git-credential`;
          const more = ["-c", `protocol.${protocol}.allow=always`, "-c", "credential.helper=", "-c", `credential.helper=${helper}`, "-c", "fetch.recurseSubmodules=false"];
          const refs = [`+refs/pull/${number}/head:refs/walkthrough/${number}/head`, `+${baseOid}:refs/walkthrough/${number}/base-tip`];
          await run(["fetch", "--no-tags", "--no-write-fetch-head", "--no-recurse-submodules", "--quiet", "--", `${base}${repo.owner}/${repo.name}.git`, ...refs], {
            more,
            env: { GIT_ALLOW_PROTOCOL: protocol },
            timeout: FETCH_MS,
          });
        },
        commit: (number, which) => commitOf(["rev-parse", "--verify", "--quiet", "--end-of-options", `refs/walkthrough/${number}/${which}^{commit}`]),
        has: async (sha) => SHA.test(sha) && (await commitOf(["rev-parse", "--verify", "--quiet", "--end-of-options", `${sha}^{commit}`])) === sha,
        mergeBase: (a, b) => commitOf(["merge-base", a, b]),
        numstat: async (base, head) => (await run(["diff", "--numstat", "-z", "-M", "--no-ext-diff", "--no-textconv", "--no-color", base, head], { more: BIG })).stdout,
        patch: async (base, head) => (await run(["diff", "-U0", "-M", "--no-ext-diff", "--no-textconv", "--no-color", base, head], { more: BIG })).stdout,
        async grep(commit, query, pathspec) {
          const args = ["grep", "-I", "-n", "-i", "-F", "-z", "--no-color", "-e", query, commit, "--", ...(pathspec ? [pathspec] : [])];
          return (await run(args, { more: ["--literal-pathspecs"], ok: [0, 1] })).stdout;
        },
        reader() {
          const reading = createGit(path, { exec });
          return {
            tree: async (commit) => (await guard(path), log?.log?.("pr git: ls-tree"), reading.tree(commit)),
            blob: async (blob) => (await guard(path), log?.log?.("pr git: cat-file"), reading.blob(blob)),
          };
        },
      };
    },
  };
}
