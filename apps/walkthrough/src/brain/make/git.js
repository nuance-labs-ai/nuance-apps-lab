/**
 * The history of one started project: git inside its own folder, run held.
 *
 * Git is run with an environment made here and handed nothing of the
 * server's: no home folder's settings, no system's, none of `GIT_DIR` and
 * its kind; never by a shell; with `--` before every path. What the
 * project's own `.git/config` could name to run (a hook, a watcher, a
 * signing program, a filter, a program for diffs) is turned off by name,
 * and a configuration that names a filter, a program for diffs or merges,
 * or another file to include, is refused outright, since a filter cannot be
 * turned off before its name is known. Git never looks above the project's
 * folder (`GIT_CEILING_DIRECTORIES`), and before any command that writes it
 * is made certain that the history it would write is the project's own:
 * `.git` a folder of the project, the top of the checkout the folder itself,
 * on `main`, with nothing half done; and, for a started project, the folder
 * the disk knows by the mark's two numbers, whose history begins with the
 * mark's first step (`marks.js`), so that a folder put in its place is never
 * written.
 *
 * One module, so that a log of the app's own could take git's place: begin,
 * certain, commit, restore, log, diff, status.
 */
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { lstat, readFile, stat } from "node:fs/promises";
import { devNull } from "node:os";
import { dirname, join } from "node:path";

import { MIRROR_FOLDER } from "./mirror.js";

/** Who writes every step. */
const AUTHOR = Object.freeze({ name: "Walkthrough", email: "walkthrough@localhost" });
/** The title of a project's first step. */
export const FIRST_TITLE = "Started with Walkthrough";
/** The branch every step is on. */
const BRANCH = "main";

/** What the project's own configuration could name to run, turned off for every command. */
export const HELD = [
  `core.hooksPath=${devNull}`,
  "core.fsmonitor=false",
  "core.untrackedCache=false",
  "commit.gpgSign=false",
  "tag.gpgSign=false",
  "gpg.program=false",
  "protocol.allow=never",
  `core.attributesFile=${devNull}`,
  `core.excludesFile=${devNull}`,
  "core.autocrlf=false",
  "core.symlinks=false",
  "core.quotePath=false",
  "advice.detachedHead=false",
  `user.name=${AUTHOR.name}`,
  `user.email=${AUTHOR.email}`,
].flatMap((setting) => ["-c", setting]);
/**
 * Keys of a project's own configuration, in any file git reads there, that would have git run a program, read
 * another file, or read a configuration of the worktree's beside the project's: refused.
 */
const NAMES_A_PROGRAM = String.raw`^(filter|diff|merge)\.|^include|^extensions\.worktreeconfig$`;
/** A line of `.git/info/attributes` that names a filter, or a program for diffs or merges. */
const ATTRIBUTE_PROGRAM = /(^|\s)(filter|diff|merge)=/m;
/** What stands in `.git` while git is half way through something, or another git holds it. */
const HALF_DONE = ["MERGE_HEAD", "REBASE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply", "index.lock", "HEAD.lock"];

/** What a refusal says when the folder is not the started project any more. */
export const NOT_STARTED_HERE = "This project's folder isn't the one started here any more. Nothing is written.";

/** What each command that may fail was asked to do, as a refusal says it. */
const ASKED = Object.freeze({
  add: "keep the files",
  commit: "keep the step",
  "check-ignore": "look at that name",
  restore: "put the files back",
  rm: "take the files back",
  status: "see what changed",
  diff: "read what changed",
  "cat-file": "read the step",
  "rev-parse": "read the history",
  "rev-list": "read the history",
  init: "begin the history",
});

/**
 * Git did not do what was asked, or the history is not the project's own. Its message is a sentence the model or
 * the page can be given; what git said, which may hold the folder's whole path, is its `detail`, for the log alone.
 */
export class GitError extends Error {
  constructor(message, detail = "") {
    super(message);
    this.name = "GitError";
    this.detail = detail;
  }
}

/**
 * The environment git is run with in `root`: made, not handed down.
 *
 * @param {string} root
 * @returns {Record<string, string>}
 */
export function gitEnv(root) {
  return {
    PATH: process.env.PATH ?? "/usr/bin:/bin",
    // A path is a name, never a pattern: `[id].js` is that file and not `i.js` or `d.js`.
    GIT_LITERAL_PATHSPECS: "1",
    HOME: devNull,
    GIT_CONFIG_GLOBAL: devNull,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CEILING_DIRECTORIES: dirname(root),
    GIT_TERMINAL_PROMPT: "0",
    GIT_ALLOW_PROTOCOL: "",
    GIT_EDITOR: "true",
    GIT_PAGER: "cat",
    GIT_OPTIONAL_LOCKS: "0",
    GIT_NO_LAZY_FETCH: "1",
    GIT_ATTR_NOSYSTEM: "1",
    LC_ALL: "C",
  };
}

/** Whether `path`, from the project's top, is in the mirror's folder. */
const mirrored = (path) => path === MIRROR_FOLDER || path.startsWith(`${MIRROR_FOLDER}/`);

/**
 * Run one git command in `root`, held; its output, or a `GitError`. `literal: false` is for the one command that
 * takes paths and refuses the literal pathspecs (`check-ignore`, which reads its paths as names anyway).
 */
function runner(root, exec) {
  return (args, { ok = [0], literal = true } = {}) =>
    new Promise((resolve, reject) => {
      const env = gitEnv(root);
      if (!literal) delete env.GIT_LITERAL_PATHSPECS;
      exec("git", [...HELD, "-C", root, ...args], { env, maxBuffer: 64_000_000, encoding: "utf8" }, (error, stdout, stderr) => {
        const code = error ? (typeof error.code === "number" ? error.code : -1) : 0;
        if (ok.includes(code)) resolve({ code, stdout: String(stdout ?? "") });
        else reject(new GitError(`Git couldn't ${ASKED[args[0]] ?? "do that"} in the project's history.`, `git ${args[0]} failed: ${String(stderr ?? "").trim().slice(0, 300) || error?.message}`));
      });
    });
}

/**
 * Whether this computer has git, asked without running it on a Mac: there a missing git is a stub that puts up the
 * system's dialog to install it.
 *
 * @param {{platform?: string, exec?: typeof execFile}} [options]
 * @returns {Promise<boolean>}
 */
export function hasGit({ platform = process.platform, exec = execFile } = {}) {
  const [file, args] = platform === "darwin" ? ["xcode-select", ["-p"]] : ["git", ["--version"]];
  return new Promise((resolve) => exec(file, args, { env: { PATH: process.env.PATH ?? "/usr/bin:/bin" } }, (error) => resolve(!error)));
}

/** A hunk's head in a diff of no context. */
const HUNK_HEAD = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm;
const hunkOf = (match) => ({ start: Number(match[3]), count: match[4] === undefined ? 1 : Number(match[4]), was: match[2] === undefined ? 1 : Number(match[2]) });

/** The hunks of one file's diff of no context, each with the lines it took out and put in. */
function hunksWithLines(text) {
  const hunks = [];
  let hunk = null;
  for (const line of text.split("\n")) {
    HUNK_HEAD.lastIndex = 0;
    const head = HUNK_HEAD.exec(line);
    if (head) {
      hunk = { ...hunkOf(head), out: [], in: [] };
      hunks.push(hunk);
    } else if (hunk && line.startsWith("-")) hunk.out.push(line.slice(1));
    else if (hunk && line.startsWith("+")) hunk.in.push(line.slice(1));
  }
  return hunks;
}

/**
 * @typedef {{path: string, kind: "new"|"changed"|"moved"|"gone", from?: string,
 *   hunks: {start: number, count: number, was: number, out?: string[], in?: string[]}[]}} Changed one file of a step: its hunks
 *   are where its lines changed in the step (`start`, `count`) and how many lines were there before (`was`)
 * @typedef {{commit: string, title: string, at: number}} Logged one step as git keeps it
 */

/**
 * @param {string} root the project's folder, by its real path
 * @param {{exec?: typeof execFile, mark?: {dev: number, ino: number, root: string}}} [options] `mark`: the started
 *   project's folder by its two numbers and its first step, which every command that writes asks for again
 */
export function createGit(root, { exec = execFile, mark = null } = {}) {
  const git = runner(root, exec);

  /**
   * Whether the history git reads in the folder is the project's own: `.git` a folder (no link, no file) in the
   * project, and the checkout's top the project itself.
   *
   * @returns {Promise<{ok: true}|{ok: false, why: string}>}
   */
  async function own() {
    const no = (why) => ({ ok: false, why });
    const dotGit = await lstat(join(root, ".git")).catch(() => null);
    if (!dotGit || dotGit.isSymbolicLink() || !dotGit.isDirectory()) return no("the project's history is gone, or is not a folder of its own");
    let top;
    let dir;
    try {
      top = (await git(["rev-parse", "--show-toplevel"])).stdout.trim();
      dir = (await git(["rev-parse", "--absolute-git-dir"])).stdout.trim();
    } catch {
      return no("git does not read the project's history");
    }
    if (top !== root || dir !== join(root, ".git")) return no("git would write another history than the project's");
    return { ok: true };
  }

  /** The first step's commit: the one with no parent that HEAD comes from. */
  async function rootOf() {
    const roots = (await git(["rev-list", "--max-parents=0", "HEAD"], { ok: [0, 128] })).stdout.trim().split("\n").filter(Boolean);
    return roots.length === 1 ? roots[0] : null;
  }

  /** Whether the folder is still the started project the mark names: the same two numbers, the same first step. */
  async function marked() {
    if (!mark) return true;
    const info = await stat(root).catch(() => null);
    if (!info || info.dev !== mark.dev || info.ino !== mark.ino) return false;
    return (await rootOf()) === mark.root;
  }

  /**
   * Whether the history git would write is the project's own (`own`), of the started project's folder (`mark`),
   * on `main`, with nothing half done and no program named to run: what every command that writes asks first.
   * `said` is the refusal as a sentence the model or the page can be given.
   *
   * @returns {Promise<{ok: true}|{ok: false, why: string, said: string}>}
   */
  async function certain() {
    const no = (why, said = `The project's history is not as this server left it: ${why}.`) => ({ ok: false, why, said });
    const mine = await own();
    if (!mine.ok) return no(mine.why);
    if (!(await marked())) return no("its folder is not the one started here", NOT_STARTED_HERE);
    for (const name of HALF_DONE) {
      if (await lstat(join(root, ".git", name)).catch(() => null)) return no("git is half way through something in the project's history");
    }
    const branch = await git(["symbolic-ref", "-q", "HEAD"], { ok: [0, 1] });
    if (branch.stdout.trim() !== `refs/heads/${BRANCH}`) return no("the project's history is not on its own branch");
    // Every file git reads its configuration from here: the person's and the system's are cut off (`gitEnv`).
    const named = await git(["config", "--get-regexp", NAMES_A_PROGRAM], { ok: [0, 1] });
    if (named.code === 0) return no("the project's history names a program git would run");
    const attributes = await readFile(join(root, ".git", "info", "attributes"), "utf8").catch(() => "");
    if (ATTRIBUTE_PROGRAM.test(attributes)) return no("the project's history names a program git would run");
    return { ok: true };
  }

  /** Throw unless `certain`. */
  async function assure() {
    const sure = await certain();
    if (!sure.ok) throw new GitError(sure.said);
  }

  /** The commit HEAD is at. */
  const head = async () => (await git(["rev-parse", "--verify", "HEAD"])).stdout.trim();

  /** Whether `path` stands in the step `commit`. */
  async function has(commit, path) {
    return (await git(["cat-file", "-e", `${commit}:${path}`], { ok: [0, 1, 128] })).code === 0;
  }

  /** Every path that stands in the step `commit`, read with one command whatever their number. */
  async function pathsIn(commit) {
    const { stdout } = await git(["ls-tree", "-r", "-z", "--name-only", "--full-tree", commit]);
    return new Set(stdout.split("\0").filter(Boolean));
  }

  return {
    root,
    own,
    certain,
    head,
    has,
    /**
     * Begin the history of a folder just made: its own repository, on `main`, and the first, empty step.
     *
     * @returns {Promise<string>} the first step's commit, which is the project's for good
     */
    async begin() {
      if (await lstat(join(root, ".git")).catch(() => null)) throw new GitError("The folder has a history already.");
      await git(["init", "--quiet", "--template=", "-b", BRANCH]);
      await assure();
      // A word of its own in the first step, so that no history begun again in the folder has the same first step.
      await git(["commit", "--quiet", "--no-verify", "--allow-empty", "-m", FIRST_TITLE, "-m", `Walkthrough-Start: ${randomBytes(12).toString("hex")}`]);
      return head();
    },
    rootOf,
    /**
     * Paths in the folder that differ from the last step: edits nobody made through this server.
     *
     * @returns {Promise<string[]>}
     */
    async status() {
      const { stdout } = await git(["status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames"]);
      return stdout.split("\0").filter(Boolean).map((entry) => entry.slice(3)).filter((path) => !mirrored(path));
    },
    /**
     * Whether git ignores `path`: such a file would be in no step and on no board.
     *
     * @param {string} path
     */
    async ignored(path) {
      return (await git(["check-ignore", "-q", "--", path], { ok: [0, 1], literal: false })).code === 0;
    },
    /**
     * One step: the paths given (each one written, moved, taken away), or every path that differs, as one commit.
     *
     * @param {string[]|null} paths `null` for every path that differs
     * @param {string} title
     * @returns {Promise<string|null>} the commit, or `null` when nothing differed
     */
    async commit(paths, title) {
      await assure();
      if (paths === null) await git(["add", "--all"]);
      else {
        const base = paths.length > 0 ? await pathsIn(await head()) : new Set();
        const kept = [];
        for (const path of new Set(paths)) {
          if ((await lstat(join(root, path)).catch(() => null)) || base.has(path)) kept.push(path);
        }
        if (kept.length === 0) return null;
        await git(["add", "--all", "--", ...kept]);
      }
      // The mirror's folder is in no step, even where the project's own .gitignore un-ignores it.
      await git(["rm", "-r", "--cached", "--quiet", "--ignore-unmatch", "--", MIRROR_FOLDER]);
      const staged = await git(["diff", "--cached", "--quiet", "--no-ext-diff"], { ok: [0, 1] });
      if (staged.code === 0) return null;
      await git(["commit", "--quiet", "--no-verify", "-m", title.slice(0, 200)]);
      return head();
    },
    /**
     * A step with no files, as the first is: nothing staged goes in it.
     *
     * @param {string} title
     * @returns {Promise<string>} the step's commit
     */
    async mark(title) {
      await assure();
      await git(["commit", "--quiet", "--no-verify", "--allow-empty", "--only", "-m", title.slice(0, 200)]);
      return head();
    },
    /**
     * Put `paths` back as they stand in the step `commit`, in the folder and the index. A path that is not in that
     * step is left to the caller, who takes it away.
     *
     * @param {string} commit
     * @param {string[]} paths
     * @returns {Promise<string[]>} the paths that were not in that step
     */
    async restore(commit, paths) {
      await assure();
      const absent = [];
      const present = [];
      const there = paths.length > 0 ? await pathsIn(commit) : new Set();
      for (const path of new Set(paths)) (there.has(path) ? present : absent).push(path);
      if (present.length > 0) await git(["restore", `--source=${commit}`, "--staged", "--worktree", "--", ...present]);
      if (absent.length > 0) await git(["rm", "--cached", "--quiet", "--ignore-unmatch", "--", ...absent]);
      return absent;
    },
    /**
     * The steps from the first to HEAD, the last first.
     *
     * @returns {Promise<Logged[]>}
     */
    async log() {
      const { stdout } = await git(["log", "--first-parent", "-z", "--format=%H%x1f%ct%x1f%s"], { ok: [0, 128] });
      return stdout
        .split("\0")
        .filter(Boolean)
        .map((entry) => {
          const [commit, at, title] = entry.split("\x1f");
          return { commit, title, at: Number(at) * 1000 };
        });
    },
    /**
     * The files of the step `commit`, as git keeps them: plain files alone (no link, no other history), each
     * with the name of its bytes and their size.
     *
     * @param {string} commit
     * @returns {Promise<{path: string, blob: string, size: number}[]>}
     */
    async tree(commit) {
      const { stdout } = await git(["ls-tree", "-r", "-z", "--long", "--full-tree", commit]);
      const files = [];
      for (const entry of stdout.split("\0").filter(Boolean)) {
        const tab = entry.indexOf("\t");
        const [mode, type, blob, size] = entry.slice(0, tab).split(/\s+/);
        if (type !== "blob" || (mode !== "100644" && mode !== "100755")) continue;
        files.push({ path: entry.slice(tab + 1), blob, size: Number(size) });
      }
      return files;
    },
    /**
     * The bytes git keeps under `blob` (a name `tree` gave), read from the history and written nowhere.
     *
     * @param {string} blob
     * @returns {Promise<Buffer>}
     */
    blob(blob) {
      if (!/^[0-9a-f]{40,64}$/.test(blob)) return Promise.reject(new GitError("Git couldn't read the step in the project's history."));
      return new Promise((resolve, reject) => {
        exec("git", [...HELD, "-C", root, "cat-file", "blob", blob], { env: gitEnv(root), maxBuffer: 64_000_000, encoding: "buffer" }, (error, stdout) => {
          if (error) reject(new GitError("Git couldn't read the step in the project's history.", String(error.message)));
          else resolve(stdout);
        });
      });
    },
    /**
     * What changed from one step to another, file by file, with the lines; with `lines`, each hunk with the lines
     * it took out (`out`) and put in (`in`); with `names`, which files and how alone, read with one command.
     *
     * @param {string} from
     * @param {string} to
     * @param {{lines?: boolean, names?: boolean}} [how]
     * @returns {Promise<Changed[]>}
     */
    async diff(from, to, { lines: withLines = false, names = false } = {}) {
      const flags = ["--no-ext-diff", "--no-textconv", "--no-color"];
      const { stdout } = await git(["diff", ...flags, "--name-status", "-z", "-M", from, to]);
      const fields = stdout.split("\0").filter((field) => field !== "");
      const files = [];
      for (let at = 0; at < fields.length; ) {
        const status = fields[at];
        if (status.startsWith("R")) {
          files.push({ path: fields[at + 2], kind: "moved", from: fields[at + 1] });
          at += 3;
        } else {
          files.push({ path: fields[at + 1], kind: status === "A" ? "new" : status === "D" ? "gone" : "changed" });
          at += 2;
        }
      }
      if (names) return files.map((file) => ({ ...file, hunks: [] }));
      for (const file of files) {
        const paths = file.from ? [file.from, file.path] : [file.path];
        const lines = (await git(["diff", ...flags, "-U0", "-M", from, to, "--", ...paths])).stdout;
        file.hunks = withLines ? hunksWithLines(lines) : [...lines.matchAll(HUNK_HEAD)].map(hunkOf);
      }
      return files;
    },
  };
}
