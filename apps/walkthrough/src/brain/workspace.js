/**
 * The code being explained: the text files under one directory, read-only.
 *
 * In a git checkout the files are the ones git tracks or would track, so
 * whatever the project ignores stays out. Elsewhere the directory is walked,
 * past the usual build and dependency folders and the folders whose names
 * begin with a dot, but for the few that projects keep their own files in;
 * a checkout inside it is listed through git, as it would be opened by
 * itself. Either way, files that hold secrets, binaries and very large files
 * are never listed, and only a listed file can be read.
 *
 * A file of the project is a file inside the directory, reached through
 * folders alone. A link is none, and nothing behind a link is: what it
 * points at may stand outside the directory, or be a file the project keeps
 * out. Git may name a path that leads out, and a folder may become a link
 * after it was listed, so each path is looked at on the disk when it is
 * listed and again when it is read.
 *
 * The directory may be anyone's: an archive that was unpacked, with a
 * checkout made to order inside. Git is run on it with whatever its own
 * configuration would have git run turned off.
 */
import { execFile } from "node:child_process";
import { realpathSync } from "node:fs";
import { lstat, readFile, readdir, realpath } from "node:fs/promises";
import { devNull } from "node:os";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";

import { droppedPath } from "../dropped.js";

const run = promisify(execFile);

/** The largest file listed, in bytes, and the most files. */
export const FILE_MAX = 400_000;
export const FILES_MAX = 6_000;
/** The most paths looked at on the disk for one listing: past that many, the files are no longer counted. */
const LOOKED_MAX = FILES_MAX * 2;
/** How long a listing is trusted before the directory is read again. */
const LISTING_MS = 10_000;
/** The most matches one search returns: the scan stops there. */
export const SEARCH_MAX = 60;
/** The most characters of a line a match gives. */
const MATCH_MAX = 220;

/**
 * @typedef {object} Match a line a search found
 * @property {string} path
 * @property {number} line
 * @property {string} text the line, trimmed, and cut at `MATCH_MAX` characters
 * @property {true} [cut] the line was longer than `text`
 */

/** @returns {Match} the line cut at `MATCH_MAX` characters, never between the two halves of a surrogate pair */
export function matchOf(path, at, line) {
  const whole = line.trim();
  const text = whole.slice(0, MATCH_MAX).replace(/[\ud800-\udbff]$/, "");
  return text.length < whole.length ? { path, line: at + 1, text, cut: true } : { path, line: at + 1, text };
}

const SKIPPED_FOLDERS = new Set([
  ".git", "node_modules", "dist", "build", "out", "target", "vendor", ".venv", "venv", "__pycache__",
  ".next", ".cache", ".turbo", "coverage", ".idea", ".vscode", "artifacts",
]);
/**
 * The folders whose names begin with a dot that a walk goes into: the ones projects keep files of their own in,
 * by convention, as a source archive with no checkout around it has them. Any other is passed by: under a
 * dot, a folder holds what tools keep for themselves, a signed-in account's token among it.
 */
const DOTTED_OWN = new Set([".github", ".gitlab", ".circleci", ".devcontainer", ".husky", ".storybook"]);
/** The names of files that hold secrets, in any folder: each is a whole name, or a folder and a name. */
const SECRET_NAMES = [
  String.raw`\.env(\..*)?`,
  String.raw`\.envrc`,
  String.raw`.*\.(pem|key|p12|pfx|keystore|jks)`,
  String.raw`id_(rsa|dsa|ecdsa|ed25519).*`,
  String.raw`credentials(\..*)?`,
  String.raw`secrets?\.(json|ya?ml|toml)`,
  String.raw`\.(npmrc|netrc|pypirc|pgpass|htpasswd|dockercfg|git-credentials|vault-token)`,
  String.raw`\.docker/config\.json`,
  String.raw`kubeconfig`,
  String.raw`\.kube/config`,
  String.raw`.*\.tfstate(\..*)?`,
  String.raw`.*\.tfvars(\.json)?`,
  String.raw`\.\w+_history`,
];
const SECRET = new RegExp(`(^|/)(${SECRET_NAMES.join("|")})$`, "i");
const NOT_SECRET = /(^|\/)\.env\.(example|sample|template)$/i;
const NOT_TEXT = /\.(png|jpe?g|gif|webp|avif|ico|icns|bmp|tiff?|pdf|zip|gz|tgz|bz2|xz|7z|rar|jar|war|woff2?|ttf|otf|eot|mp[34]|m4[av]|mov|webm|wav|ogg|flac|wasm|bin|exe|dll|so|dylib|a|o|class|pyc|onnx|pt|safetensors|npy|npz|parquet|sqlite|db|lock|map)$|(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|uv\.lock|Cargo\.lock|poetry\.lock)$|\.min\.(js|css)$/i;

/** The lock files among `NOT_TEXT`'s names. */
const LOCK = /\.lock$|(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|uv\.lock|Cargo\.lock|poetry\.lock)$/i;

/** Whether a path may be listed at all. */
export function listable(path) {
  return unlistedWhy(path) === null;
}

/**
 * Why a path is never listed, by its name alone: it names a secret, it is a lock file, or it is not text.
 *
 * @param {string} path
 * @returns {"secret"|"lock"|"binary"|null} `null` for a name that may be listed
 */
export function unlistedWhy(path) {
  if (SECRET.test(path) && !NOT_SECRET.test(path)) return "secret";
  if (LOCK.test(path)) return "lock";
  return NOT_TEXT.test(path) ? "binary" : null;
}

/**
 * How git is run on a folder that may be anyone's. A checkout's own configuration can have git run a program
 * while it lists. One that watches the files, as git reads the index (`core.fsmonitor`), or git's own watcher,
 * which stays behind and writes in the checkout: both are turned off, with the cache that asks them. And, in a
 * checkout that says it lacks objects, whatever it names as the place to fetch them from or the way to get
 * there (a command as the remote, its own program for ssh, its own program to serve a remote on this disk):
 * git is told to fetch nothing it lacks, and every way to fetch is refused, for a git too old to be told: each
 * by its name, and all of them at once by a list of the ways allowed that names none (`GIT_ALLOW_PROTOCOL`),
 * which no configuration overrides and which covers a way this list does not know. Its hooks are looked for
 * where there are none. It takes no lock in the checkout, and asks nobody for a password.
 */
const WAYS_TO_FETCH = ["ext", "file", "ssh", "git", "http", "https", "ftp", "ftps"];
const GIT_OFF = ["core.fsmonitor=false", "core.untrackedCache=false", `core.hooksPath=${devNull}`, "protocol.allow=never", ...WAYS_TO_FETCH.map((way) => `protocol.${way}.allow=never`)].flatMap((setting) => ["-c", setting]);
const GIT_QUIET = Object.freeze({ GIT_OPTIONAL_LOCKS: "0", GIT_NO_LAZY_FETCH: "1", GIT_ALLOW_PROTOCOL: "", GIT_TERMINAL_PROMPT: "0" });
/** How long the reading git may take before it is stopped. */
const GIT_MS = 20_000;

/**
 * The environment the reading git is started with: made, never the server's, which holds its keys. The home folder
 * stays, since the listing honours the person's own ignore file; the ceiling, when one is set, keeps git from
 * reading a checkout above the folder as the folder's.
 */
function readingEnv() {
  const env = {};
  for (const name of ["PATH", "HOME", "LANG", "TMPDIR", "GIT_CEILING_DIRECTORIES"]) {
    if (process.env[name] !== undefined) env[name] = process.env[name];
  }
  return { ...env, ...GIT_QUIET };
}

/** The paths git tracks or would track under `root`, or `null` when `root` is not in a checkout. */
async function fromGit(root) {
  try {
    const { stdout } = await run("git", [...GIT_OFF, "-C", root, "ls-files", "--cached", "--others", "--exclude-standard", "-z"], {
      maxBuffer: 32_000_000,
      env: readingEnv(),
      timeout: GIT_MS,
    });
    return stdout.split("\0").filter(Boolean);
  } catch {
    return null;
  }
}

/** One line git gives about the checkout at `root`, read with the reading git; `null` when git fails. */
async function asked(root, args) {
  try {
    const { stdout } = await run("git", [...GIT_OFF, "-C", root, ...args], { env: readingEnv(), timeout: GIT_MS });
    return stdout.replace(/\r?\n$/, "");
  } catch {
    return null;
  }
}

/**
 * The address a checkout's remote names, as its configuration has it.
 *
 * @param {string} root a folder of the checkout
 * @param {"origin"|"upstream"} name
 * @returns {Promise<string|null>} `null` with no such remote, or no checkout
 */
export async function remoteOf(root, name) {
  if (name !== "origin" && name !== "upstream") return null;
  const url = await asked(root, ["config", "--get", `remote.${name}.url`]);
  return url ? url : null;
}

/**
 * The real path of the git folder a checkout and its linked worktrees share.
 *
 * @param {string} root a folder of the checkout
 * @returns {Promise<string|null>}
 */
export async function commonDir(root) {
  const dir = await asked(root, ["rev-parse", "--git-common-dir"]);
  if (!dir) return null;
  try {
    return await realpath(resolve(root, dir));
  } catch {
    return null;
  }
}

/**
 * Where a folder stands in its repository: `""` at its top, else the folder's path from the top with a slash at its
 * end (`"apps/tide/"`).
 *
 * @param {string} root
 * @returns {Promise<string|null>} `null` when git finds no repository there
 */
export function prefixOf(root) {
  return asked(root, ["rev-parse", "--show-prefix"]);
}

/**
 * Every file under `root`, past the folders nobody reads and the dotted ones that are not a project's own
 * (`DOTTED_OWN`). A folder inside it that is a checkout says for itself what is its own: it is listed through
 * git and never walked, and one git cannot list gives nothing.
 */
async function fromWalk(root) {
  const found = [];
  const pending = [""];
  while (pending.length > 0 && found.length < LOOKED_MAX) {
    const folder = pending.shift();
    let entries;
    try {
      entries = await readdir(join(root, folder), { withFileTypes: true });
    } catch {
      continue;
    }
    if (folder !== "" && entries.some((entry) => entry.name === ".git")) {
      for (const path of (await fromGit(join(root, folder))) ?? []) found.push(`${folder}/${path}`);
      continue;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const path = folder ? `${folder}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        const passed = SKIPPED_FOLDERS.has(entry.name) || (entry.name.startsWith(".") && !DOTTED_OWN.has(entry.name));
        if (!passed) pending.push(path);
      } else if (entry.isFile()) found.push(path);
    }
  }
  return found;
}

/**
 * A path's own entry on the disk when it is a file of the project at `root`: it stays inside the directory as
 * it is written, every folder on the way down to it is a folder and no link, and it is a file itself.
 *
 * @param {string} root
 * @param {string} path as git or a walk names it, from the directory's top
 * @param {Map<string, Promise<boolean>>} folders what was learnt of each folder on the way, for the paths that
 *   share it
 * @returns {Promise<import("node:fs").Stats|null>}
 */
async function ownFile(root, path, folders) {
  const parts = path.split("/");
  const leaves = (part) => part === "" || part === "." || part === ".." || (sep !== "/" && part.includes(sep));
  if (isAbsolute(path) || parts.some(leaves)) return null;
  let at = root;
  for (const part of parts.slice(0, -1)) {
    at = join(at, part);
    if (!folders.has(at)) folders.set(at, lstat(at).then((info) => info.isDirectory(), () => false));
    if (!(await folders.get(at))) return null;
  }
  try {
    const info = await lstat(join(at, parts[parts.length - 1]));
    return info.isFile() ? info : null;
  } catch {
    // Named by git and gone from the disk: not a file to read.
    return null;
  }
}

/** Whether `path` is its own real path: it is there, and no link is on the way to it. */
function isReal(path) {
  try {
    return realpathSync.native(path) === path;
  } catch {
    return false;
  }
}

/**
 * @typedef {{path: string, bytes: number}} Listed
 * @typedef {{path: string, line: number, text: string}} Match
 * @typedef {{more: number, atLeast: boolean}} Unlisted how many of the code's files a listing leaves out, past
 *   the most it lists: `more` of them were counted, and `atLeast` says the counting stopped there too
 * @typedef {object} Workspace
 * @property {string} name the directory's own name
 * @property {string} [root] the directory, as a whole path
 * @property {() => void} [again] read the directory again at the next ask, as when this server wrote in it
 * @property {() => Promise<Listed[]>} files every file, sorted by path: the first 6,000 where there are more
 * @property {() => Promise<Unlisted>} unlisted how many files `files` leaves out
 * @property {(path: string) => Promise<string|null>} read a listed file's text, or `null`
 * @property {(query: string, options?: {under?: string, max?: number}) => Promise<Match[]>} search
 *   lines containing `query`, whatever its case
 */

/**
 * @param {string} directory
 * @param {object} [options]
 * @param {string[]} [options.apart] folders that are not the code's, though they may be inside it: where the
 *   server keeps what it writes. Nothing in them is listed.
 * @returns {Workspace}
 */
export function openWorkspace(directory, { apart = [] } = {}) {
  const root = resolve(directory);
  /** @type {{at: number, files: Listed[], byPath: Map<string, Listed>, unlisted: Unlisted}|null} */
  let listing = null;
  /**
   * Whether the directory is named by its real path, as every project opened from the page is. Such a directory
   * stays its own real path: a link put in its place later, or on the way to it, leads somewhere else, and
   * nothing there is the code's. One named through a link by whoever started the server is read where the link
   * leads.
   */
  const direct = isReal(root);
  /** The folders set apart that are inside the code, as paths from its top, each ending in a slash. */
  const kept = apart
    .map((folder) => relative(root, resolve(folder)).split(sep).join("/"))
    .filter((path) => path !== "" && !path.startsWith(".."))
    .map((path) => `${path}/`);
  const ours = (path) => !kept.some((folder) => path.startsWith(folder));

  /** Whether the directory is still there, and still the one that was opened. */
  async function stands() {
    try {
      return (await realpath(root)) === root || !direct;
    } catch {
      return false;
    }
  }

  /**
   * One look at the disk, for one listing, one file read or one search: whether the directory still stands,
   * and what was learnt of each folder on the way to a file.
   */
  const look = () => ({ stands: stands(), folders: new Map() });
  /** What a directory that is gone, or is another by now, has of the code: nothing, the names it had among it. */
  const NOTHING = Object.freeze({ files: Object.freeze([]), byPath: new Map(), unlisted: Object.freeze({ more: 0, atLeast: false }) });

  async function list(seen = look()) {
    if (!(await seen.stands)) return NOTHING;
    if (listing && Date.now() - listing.at < LISTING_MS) return listing;
    const tracked = await fromGit(root);
    const named = tracked ?? (await fromWalk(root));
    const whole = named.filter((path) => listable(path) && ours(path));
    const paths = whole.slice(0, LOOKED_MAX);
    const files = [];
    await Promise.all(
      paths.map(async (path) => {
        const info = await ownFile(root, path, seen.folders);
        if (info && info.size <= FILE_MAX) files.push({ path, bytes: info.size });
      }),
    );
    files.sort((a, b) => a.path.localeCompare(b.path));
    const listed = files.slice(0, FILES_MAX);
    // Git names every path, and the ones past the most looked at are not counted; a walk stops at that many.
    const atLeast = whole.length > LOOKED_MAX || (tracked === null && named.length >= LOOKED_MAX);
    listing = { at: Date.now(), files: listed, byPath: new Map(), unlisted: { more: files.length - listed.length, atLeast } };
    for (const file of listing.files) listing.byPath.set(file.path, file);
    return listing;
  }

  /**
   * A listed file's text. `seen` is the look at the disk that a run of reads shares; without it the file is
   * looked at afresh.
   */
  async function read(path, seen = look()) {
    const { byPath } = await list(seen);
    // Only a listed path is read, which keeps ignored files and secrets out without a second check.
    if (typeof path !== "string" || !byPath.has(path)) return null;
    // What was a file of the project when it was listed may be a link by now, or stand behind one.
    if (!(await ownFile(root, path, seen.folders))) return null;
    try {
      const text = await readFile(join(root, path), "utf8");
      return text.includes("\u0000") ? null : text;
    } catch {
      return null;
    }
  }

  return {
    name: basename(root),
    root,
    /** Read the directory again at the next ask: something was just written in it. */
    again() {
      listing = null;
    },
    files: async () => (await list()).files,
    unlisted: async () => (await list()).unlisted,
    read: (path) => read(path),
    /** @returns {Promise<Match[]>} the first `max` matches, in the order the files are listed */
    async search(query, { under = "", max = SEARCH_MAX } = {}) {
      const needle = String(query).toLowerCase();
      if (needle.trim() === "") return [];
      const seen = look();
      const { files } = await list(seen);
      const matches = [];
      for (const file of files) {
        if (matches.length >= max) break;
        if (under && !file.path.startsWith(under)) continue;
        const text = await read(file.path, seen);
        if (!text || !text.toLowerCase().includes(needle)) continue;
        const lines = text.split("\n");
        for (let at = 0; at < lines.length && matches.length < max; at += 1) {
          if (lines[at].toLowerCase().includes(needle)) matches.push(matchOf(file.path, at, lines[at]));
        }
      }
      return matches;
    },
  };
}

/**
 * A thread's view of the code: the workspace, and the files the person
 * dropped on the page, which appear under `dropped/`.
 *
 * @param {Workspace} workspace
 */
export function createShelf(workspace) {
  /** @type {Map<string, string>} */
  const dropped = new Map();
  return {
    name: workspace.name,
    /** Keep a dropped file, and answer the path it is read by. */
    add(name, text) {
      const path = droppedPath(name);
      dropped.set(path, text);
      return path;
    },
    async files() {
      const own = [...dropped].map(([path, text]) => ({ path, bytes: text.length }));
      return [...own, ...(await workspace.files())];
    },
    read: async (path) => dropped.get(path) ?? (await workspace.read(path)),
    async search(query, options = {}) {
      const needle = String(query).toLowerCase();
      const matches = [];
      for (const [path, text] of dropped) {
        if (options.under && !path.startsWith(options.under)) continue;
        text.split("\n").forEach((line, at) => {
          if (needle.trim() !== "" && line.toLowerCase().includes(needle)) matches.push(matchOf(path, at, line));
        });
      }
      return [...matches, ...(await workspace.search(query, options))].slice(0, options.max ?? SEARCH_MAX);
    },
  };
}
