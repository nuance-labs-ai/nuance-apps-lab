/**
 * Where a project looks to keep its settings, by the names of its files
 * alone: a hint for the model's first request, so it knows where to look
 * before it says what a setting decides. Nothing is read; the hint may be
 * wrong, and the instructions are what make the model look.
 *
 * The rule:
 *
 * - A candidate is a data file (json, jsonc, json5, yaml, yml, toml, ini,
 *   cfg, conf, properties, or an `.env.example`, `.env.sample` or
 *   `.env.template`) whose own name or a folder on its path holds a settings
 *   word (`WORDS`); or a document (md, mdx, rst, adoc, txt) whose own name
 *   holds a document's settings word (`DOCUMENT_WORDS`). A file kept as a
 *   copy to start from (one last `.example`, `.sample`, `.template` or
 *   `.dist` after its extension) counts as the file it copies. Words are
 *   whole: a name is split at every character that is not a letter (of any
 *   alphabet) or a digit, where a lower-case letter meets an upper-case one,
 *   and before the last capital of a run of capitals that a lower-case letter
 *   follows (`HTTPConfig` is `HTTP` and `Config`).
 * - A file by a well-known name of its own is a candidate wherever it lies
 *   (`KNOWN`): an application's, an app's settings, a compose file.
 * - Never a candidate: a tool's or a package's own file (`TOOL_FILES`),
 *   anything under a folder of tests, fixtures, translations, dependencies or
 *   a tool's own dotted folder (`PASSED_FOLDERS`), and anything the person
 *   dropped on the page (`dropped/`).
 * - Candidates are grouped by their folder: a folder with one is that file, a
 *   folder with more is `folder/ (N files, like <example>)`, the example being
 *   the first by name whose own name holds a settings word, or else the first
 *   by name; when that line is too long, `folder/ (N files)`.
 * - At most `LINES_MAX` lines. With more groups, the ones kept are those that
 *   hold a document, then those with the most candidates, ties by path; they
 *   are listed in path order, and a last line says how many more there are.
 *   A line longer than `LINE_MAX` is not listed, nor a path that holds a line
 *   break, a backtick, a control character or a format character (such as a
 *   direction override, a zero-width space or a byte-order mark).
 */

const DATA = /\.(json|jsonc|json5|ya?ml|toml|ini|cfg|conf|properties)$/i;
const ENV_EXAMPLE = /^\.env\.(example|sample|template)$/i;
const DOCUMENT = /\.(md|mdx|rst|adoc|txt)$/i;
/** The last extension of a copy to start from, which counts as the file it copies. */
const COPY = /\.(example|sample|template|dist)$/i;

/** The words that make a data file's name, or a folder on its path, look like settings. */
const WORDS = new Set([
  "config", "configs", "configuration", "conf", "settings", "defaults", "options", "optional", "flags", "flag", "features",
  "values", "profiles", "variants", "env", "envs", "environments", "deploy", "deployment", "deployments", "chart",
  "charts", "helm", "k8s", "kustomize", "overlays",
]);
/** The words that make a document's own name look like it says what is set where. */
const DOCUMENT_WORDS = new Set([
  "flags", "flag", "config", "configuration", "settings", "options", "deploy", "deployment", "environments", "rollout",
  "runbook",
]);
/** Files that hold settings by a well-known name of their own, wherever they lie. */
const KNOWN = /^(application(-[^/]+)?\.(ya?ml|properties)|appsettings(\.[^/]+)?\.json|docker-compose(\.[^/]+)?\.ya?ml|compose\.ya?ml)$/i;
/** A tool's or a package's own file: what it holds sets up the tool, not the project. */
const TOOL_FILES = /^(package\.json|tsconfig.*\.json|jsconfig\.json|\.eslintrc.*|\.prettierrc.*|\.babelrc.*|renovate\.json|cargo\.toml|pyproject\.toml|setup\.cfg|tox\.ini|pytest\.ini|mypy\.ini|\.editorconfig|\.pre-commit-config\.yaml|codecov\.yml|mkdocs\.yml|components\.json|turbo\.json|nx\.json|lerna\.json|vercel\.json|netlify\.toml|firebase\.json)$/i;
/** Folders whose files are never a project's settings, wherever they are on a path. */
const PASSED_FOLDERS = new Set([
  "test", "tests", "__tests__", "testdata", "fixtures", "fixture", "mocks", "__mocks__", "snapshots", "__snapshots__",
  "node_modules", "site-packages", "dist-packages", "locales", "i18n", "l10n", "translations", ".github", ".gitlab", ".circleci", ".devcontainer",
  ".husky", ".storybook", ".vscode",
]);
/** A path that cannot be shown on a line of its own as it is. */
const UNSAFE = /[\u0000-\u001f\u007f-\u009f`\u2028\u2029\p{Cf}]/u;

/** The most places listed, and the longest line. */
export const LINES_MAX = 12;
export const LINE_MAX = 200;

const HEAD = "Where this project looks to keep its settings, by file name (the code's own fallbacks are in the code):";

/**
 * A name's words, lower-cased: split at every character that is not a letter or a digit, at a lower-to-upper
 * change, and before the last capital of a run that a lower-case letter follows.
 */
function wordsOf(name) {
  return name
    .replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2")
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, "$1 $2")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((word) => word.toLowerCase());
}

const holds = (words, set) => words.some((word) => set.has(word));
/** A file's name without its last extension. */
const stem = (name) => name.replace(/\.[^.]*$/, "");

/** Whether a file's own name, without its folders, looks like it holds settings. */
function named(name) {
  if (ENV_EXAMPLE.test(name)) return true;
  const file = name.replace(COPY, "");
  if (KNOWN.test(file)) return true;
  if (DOCUMENT.test(file)) return holds(wordsOf(stem(file)), DOCUMENT_WORDS);
  return DATA.test(file) && holds(wordsOf(stem(file)), WORDS);
}

/** Whether one listed path looks like it holds settings. */
function candidate(path) {
  if (UNSAFE.test(path) || path.startsWith("dropped/")) return false;
  const parts = path.split("/");
  const name = parts.pop();
  const file = name.replace(COPY, "");
  if (parts.some((folder) => PASSED_FOLDERS.has(folder.toLowerCase())) || TOOL_FILES.test(file)) return false;
  if (named(name)) return true;
  return DATA.test(file) && parts.some((folder) => holds(wordsOf(folder), WORDS));
}

/** A group's line: the file, or the folder with its count and an example when the line has room for one. */
function lineOf(folder, names) {
  if (names.length === 1) return `- ${folder ? `${folder}/` : ""}${names[0]}`;
  const head = `- ${folder || "."}/ (${names.length} files`;
  const like = `${head}, like ${names.find(named) ?? names[0]})`;
  return like.length <= LINE_MAX ? like : `${head})`;
}

/**
 * Where the project looks to keep its settings, as lines for the model's first request; the empty string when
 * nothing looks like settings.
 *
 * @param {{path: string, bytes: number}[]} files the listed files
 * @returns {string}
 */
export function settingsHint(files) {
  /** @type {Map<string, string[]>} each folder's candidates, by name */
  const folders = new Map();
  for (const { path } of files) {
    if (typeof path !== "string" || !candidate(path)) continue;
    const at = path.lastIndexOf("/");
    const folder = at < 0 ? "" : path.slice(0, at);
    const names = folders.get(folder) ?? [];
    names.push(path.slice(at + 1));
    folders.set(folder, names);
  }
  const groups = [...folders]
    .map(([folder, names]) => {
      const sorted = [...names].sort();
      return { folder, line: lineOf(folder, sorted), count: sorted.length, documents: sorted.some((name) => DOCUMENT.test(name.replace(COPY, ""))) };
    })
    .filter((group) => group.line.length <= LINE_MAX);
  if (groups.length === 0) return "";
  const byPath = (a, b) => (a.folder < b.folder ? -1 : a.folder > b.folder ? 1 : 0);
  const kept = [...groups]
    .sort((a, b) => Number(b.documents) - Number(a.documents) || b.count - a.count || byPath(a, b))
    .slice(0, LINES_MAX)
    .sort(byPath);
  const more = groups.length - kept.length;
  const tail = more > 0 ? [`- and ${more} more ${more === 1 ? "place" : "places"}`] : [];
  return [HEAD, ...kept.map((group) => group.line), ...tail].join("\n");
}
