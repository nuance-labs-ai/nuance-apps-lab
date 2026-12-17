/**
 * The rule for the paths the model may write in a started project, as the
 * path is written: its shape, its names, and what acts on a name before the
 * person chose to run anything. The disk's half of the rule (no link on the
 * way, nothing but a plain file in its place, nothing git ignores) is
 * `disk.js`'s and `git.js`'s.
 *
 * A path is from the project's top, parted by "/". Its names are plain
 * ASCII, so that two spellings of an accent, or two cases of a name, cannot
 * be two files to the rule and one to the disk; and they are compared in
 * small letters, so `.GIT` and `Claude.md` are what they are on this disk.
 * What the board could not list (a key, a binary, a lock file) is never
 * written. Nothing that begins with a dot is, but three plain files, since a
 * dotted folder or file is where editors, hosts, git and other assistants
 * keep what they act on. A file the Finder runs on a double press, and a file
 * that tells the next assistant opened there what to do, are refused by name.
 *
 * Every refusal is a sentence the model can act on.
 */
import { listable } from "../workspace.js";

/** The folder the page keeps attached files in (`../../dropped.js`): a path there is never the project's. */
const DROPPED = "dropped";
/** The longest path, and the most folders on the way to a file. */
export const PATH_MAX = 240;
export const FOLDERS_MAX = 12;

/** A name of a file or a folder: plain letters, digits and a few marks, beginning with none of `.`, `-` or a space. */
const NAME = /^[A-Za-z0-9_@+()[\]$][A-Za-z0-9 ._@+()[\]$-]*$/;
/** The dotted files that are written: they run nothing. */
const DOTTED_FILES = new Set([".gitignore", ".editorconfig", ".env.example"]);
/** Files that tell an assistant opened in the folder what to do, by the names the assistants read. */
const TOLD = new Set(["claude.md", "agents.md", "agent.md", "gemini.md", "mcp.json", "conventions.md", "warp.md", "copilot-instructions.md", "codex.md", "qwen.md", "crush.md", "opencode.md"]);
/**
 * Endings the Finder or another system acts on by a double press: a file that runs, opens what it names with no
 * leave, or installs; or a folder the Finder takes as one of those (an `.app`, a `.workflow`), so that it is
 * refused wherever it stands on the path.
 */
const ACTS = /\.(command|tool|app|workflow|scpt|scptd|applescript|prefpane|terminal|inetloc|webloc|fileloc|ftploc|afploc|mailloc|vncloc|atloc|newsloc|url|desktop|lnk|bat|cmd|ps1|exe|pkg|dmg|jar|jnlp|shortcut|mobileconfig)$/;
/** Files that run when the person installs, builds or starts the project: written, and marked. */
const RUNS = /(^|\/)(package\.json|makefile|dockerfile|setup\.py|pyproject\.toml|build\.gradle(\.kts)?|settings\.gradle(\.kts)?|gradlew)$|\.config\.(js|mjs|cjs|ts)$|\.sh$/;
const LOCK = /(\.lock|lock\.json|lock\.yaml)$/;
const PICTURE = /\.(png|jpe?g|gif|webp|avif|ico|icns|bmp|tiff?|woff2?|ttf|otf|eot|mp[34]|m4[av]|mov|webm|wav|ogg|flac|pdf)$/;

/**
 * @typedef {{ok: true, path: string, runs: boolean}|{ok: false, why: string}} Checked the path as it is written,
 *   and whether it runs when the project is installed, built or started; or why it is not written
 */

/**
 * Whether the model may write at `path`, as it is written.
 *
 * @param {unknown} path
 * @returns {Checked}
 */
export function pathRule(path) {
  if (typeof path !== "string" || path === "") return { ok: false, why: "path is missing: write it from the project's top, like src/chart.js." };
  const said = JSON.stringify(path.slice(0, 120));
  if (path.length > PATH_MAX) return { ok: false, why: `${said} is too long: a path here is ${PATH_MAX} characters at most.` };
  const parts = path.split("/");
  if (path.startsWith("/") || parts.some((part) => part === "" || part === "." || part === "..") || path.includes("\\")) {
    return { ok: false, why: `${said} is not a path inside the project: write it from the project's top, like src/chart.js, with no "..", "." or empty part.` };
  }
  if (parts.length - 1 > FOLDERS_MAX) return { ok: false, why: `${said} is too deep: ${FOLDERS_MAX} folders at most.` };
  const small = path.toLowerCase();
  const folders = parts.slice(0, -1);
  const name = parts[parts.length - 1];
  if (folders.some((part) => part.startsWith("."))) return { ok: false, why: `${said} is in a folder whose name begins with a dot. Nothing is written there.` };
  if (name.startsWith(".") && !DOTTED_FILES.has(name.toLowerCase())) {
    return { ok: false, why: `${said} is a file whose name begins with a dot. Of those, only .gitignore, .editorconfig and .env.example are written.` };
  }
  if (!parts.every((part) => NAME.test(part) || (part === name && DOTTED_FILES.has(part.toLowerCase())))) {
    return { ok: false, why: `${said} has a name of other letters than plain ones. Use small letters, digits, dashes, dots and underscores; a name begins with a letter or a digit.` };
  }
  if (small === DROPPED || small.startsWith(`${DROPPED}/`)) return { ok: false, why: `${said} is where the page keeps the files the person attached. Write it elsewhere.` };
  if (TOLD.has(name.toLowerCase())) return { ok: false, why: `${said} tells the next assistant opened here what to do. It is not written here.` };
  if (small.split("/").some((part) => ACTS.test(part))) return { ok: false, why: `${said} is a file the computer acts on by itself. It is not written here.` };
  if (!listable(path)) {
    if (LOCK.test(small)) return { ok: false, why: `${said} is a lock file, which an install writes. It is not written here.` };
    if (PICTURE.test(small)) return { ok: false, why: `${said} is not text the board can show. For a picture, write an .svg.` };
    if (/\.min\.(js|css)$|\.map$/.test(small)) return { ok: false, why: `${said} is a built file. Write the source it would be built from.` };
    if (/\.\w+$/.test(small) && !/\.(json|ya?ml|toml|key|pem|p12|pfx|keystore|jks|tfstate|tfvars)$/.test(small) && !/(^|\/)(credentials|kubeconfig)/.test(small)) {
      return { ok: false, why: `${said} is not text the board can show. Write it as text, in a file the board lists.` };
    }
    return { ok: false, why: `${said} is a name for keys or passwords. It is not written here.` };
  }
  return { ok: true, path, runs: RUNS.test(small) };
}
