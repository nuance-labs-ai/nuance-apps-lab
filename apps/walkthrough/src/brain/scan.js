/**
 * The scan: which file of the code names which, read from each file's text
 * with plain patterns, and a first sketch of the project's map made from
 * that alone.
 *
 * Nothing is parsed. An import inside a comment counts and one put together
 * at run time is missed, so what the scan finds is evidence: where the model
 * starts reading when it draws the map, and the map itself while no model
 * has drawn one.
 */
import { LINKS_MAX, PARTS_MAX, PARTS_MIN } from "./map.js";
import { spokenLine } from "./spoken.js";

/**
 * The most files a sketch lists in all, and the fewest each part may list whatever that leaves it. Short of
 * the limit every file is listed, so every file is in a part.
 */
const FILES_ALL = 2_000;
const FILES_EACH = 24;
/** A folder is taken apart into its own folders when it holds this many files and this share of them all. */
const SPLIT_FILES = 8;
const SPLIT_SHARE = 0.25;
/** The most files at the top of the project that are parts by themselves. */
const ALONE_MAX = 6;
/** Files read at once. */
const READS = 16;

/**
 * @typedef {{path: string, bytes: number}} Listed
 * @typedef {{from: string, to: string, line: number}} Import one file naming another, at a line of the first
 * @typedef {{files: Listed[], imports: Import[]}} Scan the files as they were read, and every import among them
 * @typedef {{name: string, line: number}} Named what a line of a file names, as it is written there; a
 *   language may add what else it needs to find the file meant
 * @typedef {{paths: Set<string>, byBase: Map<string, string[]>, byFolder: Map<string, string[]>,
 *   packages: Map<string, {folder: string, entries: string[], subpaths: Record<string, string>}>,
 *   modules: {name: string, folder: string}[], crates: Map<string, string>}} Index the files by what
 *   an import can name them by
 */

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const folderOf = (path) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
const baseOf = (path) => path.slice(path.lastIndexOf("/") + 1);
const under = (folder, rest) => [folder, rest].filter(Boolean).join("/");
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** `relative` followed from `folder`, as a path from the top of the code; `null` when it leads out of it. */
function followed(folder, relative) {
  const steps = folder === "" ? [] : folder.split("/");
  for (const step of relative.split("/")) {
    if (step === "" || step === ".") continue;
    if (step !== "..") steps.push(step);
    else if (steps.length === 0) return null;
    else steps.pop();
  }
  return steps.join("/");
}

/** Each match of `pattern` in `text`, with the line its last character is on. */
function* matches(text, pattern) {
  let line = 1;
  let counted = 0;
  for (const match of text.matchAll(pattern)) {
    const last = match.index + match[0].length - 1;
    for (; counted < last; counted += 1) if (text.charCodeAt(counted) === 10) line += 1;
    yield { match, line };
  }
}

/** Each line of `text` that `pattern` matches, with its number. */
function* lines(text, pattern) {
  const all = text.split("\n");
  for (let at = 0; at < all.length; at += 1) {
    const match = pattern.exec(all[at]);
    if (match) yield { match, line: at + 1 };
  }
}

/** The first of `candidates` that is a file. */
const fileAmong = (candidates, index) => candidates.find((path) => index.paths.has(path)) ?? null;

/** The files whose path ends with `tail`, a whole path or the end of one after a folder. */
function ending(tail, index) {
  return (index.byBase.get(baseOf(tail)) ?? []).filter((path) => path === tail || path.endsWith(`/${tail}`));
}

// ───────────────────────────── JavaScript and TypeScript, pages and stylesheets ─────────────────────────────

const SCRIPT_ENDINGS = [".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx", ".mts", ".cts", ".d.ts", ".vue", ".svelte", ".json"];
const SCRIPT_FROM = /^[ \t]*(?:import|export)\b[^'"`;]{0,600}?\bfrom[ \t]*(['"])([^'"\n]+)\1/gm;
const SCRIPT_BARE = /^[ \t]*import[ \t]*(['"])([^'"\n]+)\1/gm;
const SCRIPT_CALL = /\b(?:require|import)[ \t]*\([ \t]*(['"])([^'"\n]+)\1[ \t]*\)/g;

function scriptNames(text) {
  const named = [];
  for (const pattern of [SCRIPT_FROM, SCRIPT_BARE, SCRIPT_CALL]) {
    for (const { match, line } of matches(text, pattern)) named.push({ name: match[2], line });
  }
  return named;
}

/** The file a script means by `base`: itself, the same with an ending, the source it was compiled from, or a folder's index. */
function scriptFile(base, index) {
  if (index.paths.has(base)) return base;
  const compiled = base.replace(/\.[mc]?js$/, "");
  for (const stem of compiled === base ? [base] : [base, compiled]) {
    const hit = fileAmong(SCRIPT_ENDINGS.map((end) => stem + end), index);
    if (hit) return hit;
  }
  return fileAmong(SCRIPT_ENDINGS.map((end) => `${base}/index${end}`), index);
}

/** A file of one of the code's own packages, named the way another package imports it. */
function packaged(name, index) {
  const steps = name.split("/");
  const own = name.startsWith("@") ? steps.slice(0, 2).join("/") : steps[0];
  const pack = index.packages.get(own);
  if (!pack) return null;
  const rest = name.slice(own.length + 1);
  const wanted = rest === "" ? pack.entries : [pack.subpaths[`./${rest}`], rest].filter(Boolean);
  for (const one of wanted) {
    const base = followed(pack.folder, one);
    const hit = base === null ? null : scriptFile(base, index);
    if (hit) return hit;
  }
  return null;
}

function scriptTargets({ name }, from, index) {
  let base = null;
  if (name.startsWith(".")) base = followed(folderOf(from), name);
  else if (name.startsWith("/")) base = followed("", name);
  // The usual alias for a project's own source.
  else if (name.startsWith("@/") || name.startsWith("~/")) base = `src/${name.slice(2)}`;
  else return [packaged(name, index)].filter(Boolean);
  const hit = base === null ? null : scriptFile(base, index);
  return hit ? [hit] : [];
}

/** A package's name and the files another package reaches it by. */
function notePackage(text, folder, index) {
  let manifest;
  try {
    manifest = JSON.parse(text);
  } catch {
    return;
  }
  if (!isObject(manifest) || typeof manifest.name !== "string") return;
  const exported = isObject(manifest.exports) ? manifest.exports : {};
  const whole = typeof manifest.exports === "string" ? manifest.exports : (exported["."] ?? exported);
  const chosen = typeof whole === "string" ? [whole] : isObject(whole) ? [whole.import, whole.default, whole.require] : [];
  const subpaths = {};
  for (const [key, value] of Object.entries(exported)) {
    const file = isObject(value) ? (value.import ?? value.default) : value;
    if (key.startsWith("./") && typeof file === "string") subpaths[key] = file;
  }
  const entries = [...chosen, manifest.module, manifest.main, "index", "src/index"].filter((one) => typeof one === "string");
  index.packages.set(manifest.name, { folder, entries, subpaths });
}

const PAGE_LINK = /\b(?:src|href)[ \t]*=[ \t]*(['"])([^'"\n]+)\1/gi;
const ELSEWHERE = /^(?:[a-z][a-z0-9+.-]*:|\/\/|#|\{)/i;

function pageNames(text) {
  const named = [];
  for (const { match, line } of matches(text, PAGE_LINK)) {
    const name = match[2].split(/[?#]/)[0];
    if (name !== "" && !ELSEWHERE.test(match[2])) named.push({ name, line });
  }
  return named;
}

function pageTargets({ name }, from, index) {
  const base = followed(name.startsWith("/") ? "" : folderOf(from), name);
  const hit = base === null ? null : scriptFile(base, index);
  return hit ? [hit] : [];
}

const SHEET_IMPORT = /@import[ \t]+(?:url\([ \t]*)?(['"]?)([^'")\n;]+)\1/g;
const SHEET_ENDINGS = ["", ".css", ".scss", ".sass", ".less"];

function sheetNames(text) {
  return [...matches(text, SHEET_IMPORT)].filter(({ match }) => !ELSEWHERE.test(match[2])).map(({ match, line }) => ({ name: match[2].trim(), line }));
}

function sheetTargets({ name }, from, index) {
  const base = followed(folderOf(from), name);
  if (base === null) return [];
  // A partial is written without the underscore its file's name starts with.
  const partial = under(folderOf(base), `_${baseOf(base)}`);
  const hit = fileAmong([base, partial].flatMap((stem) => SHEET_ENDINGS.map((end) => stem + end)), index);
  return hit ? [hit] : [];
}

// ───────────────────────────── Python ─────────────────────────────

const PYTHON_FROM = /^[ \t]*from[ \t]+(\.*)([\w.]*)[ \t]+import[ \t]+([^#]+)/;
const PYTHON_IMPORT = /^[ \t]*import[ \t]+([^#]+)/;

function pythonNames(text) {
  const named = [];
  text.split("\n").forEach((row, at) => {
    const from = PYTHON_FROM.exec(row);
    if (from) {
      const names = from[3].replace(/[()\\]/g, " ").split(",").map((one) => one.trim().split(/\s+/)[0]).filter((one) => /^\w+$/.test(one));
      named.push({ name: from[2], line: at + 1, dots: from[1].length, names });
      return;
    }
    for (const one of PYTHON_IMPORT.exec(row)?.[1].split(",") ?? []) {
      const name = one.trim().split(/\s+/)[0];
      if (/^[\w.]+$/.test(name)) named.push({ name, line: at + 1, dots: 0, names: [] });
    }
  });
  return named;
}

function pythonTargets({ name, dots, names }, from, index) {
  const steps = name.split(".").filter(Boolean);
  const bases = [];
  if (dots > 0) {
    let base = folderOf(from);
    for (let up = 1; up < dots; up += 1) {
      if (base === "") return [];
      base = folderOf(base);
    }
    bases.push(base);
  } else {
    // A module is named from wherever the program is started: any folder above the file, or a source folder.
    for (let base = folderOf(from); ; base = folderOf(base)) {
      bases.push(base);
      if (base === "") break;
    }
    bases.push("src", "lib");
  }
  const moduleAt = (stem) => (stem === "" ? null : fileAmong([`${stem}.py`, `${stem}/__init__.py`, `${stem}.pyi`], index));
  for (const base of bases) {
    const stem = under(base, steps.join("/"));
    // `from package import module` names a file inside the package; `from module import name` names the module.
    const inside = names.map((one) => moduleAt(under(stem, one))).filter(Boolean);
    if (inside.length > 0) return inside;
    for (let keep = steps.length; keep > 0; keep -= 1) {
      const hit = moduleAt(under(base, steps.slice(0, keep).join("/")));
      if (hit) return [hit];
    }
    if (steps.length === 0 && moduleAt(base)) return [moduleAt(base)];
  }
  return [];
}

// ───────────────────────────── Go ─────────────────────────────

const GO_ONE = /^\s*import\s+(?:[\w.]+\s+)?"([^"]+)"/;
const GO_IN_BLOCK = /^\s*(?:[\w.]+\s+)?"([^"]+)"/;

function goNames(text) {
  const named = [];
  let block = false;
  text.split("\n").forEach((row, at) => {
    if (!block) {
      if (/^\s*import\s*\(\s*$/.test(row)) block = true;
      else if (GO_ONE.test(row)) named.push({ name: GO_ONE.exec(row)[1], line: at + 1 });
    } else if (/^\s*\)/.test(row)) block = false;
    else if (GO_IN_BLOCK.test(row)) named.push({ name: GO_IN_BLOCK.exec(row)[1], line: at + 1 });
  });
  return named;
}

/** A Go import names a folder: the first of its files that is not a test stands for it. */
function goTargets({ name }, from, index) {
  const module = index.modules
    .filter((one) => name === one.name || name.startsWith(`${one.name}/`))
    .sort((a, b) => b.name.length - a.name.length)[0];
  if (!module) return [];
  const folder = under(module.folder, name.slice(module.name.length + 1));
  const file = (index.byFolder.get(folder) ?? []).find((path) => path.endsWith(".go") && !path.endsWith("_test.go"));
  return file ? [file] : [];
}

function noteGoModule(text, folder, index) {
  const name = /^\s*module\s+(\S+)/m.exec(text)?.[1];
  if (name) index.modules.push({ name, folder });
}

// ───────────────────────────── Rust ─────────────────────────────

const RUST_MOD = /^[ \t]*(?:pub(?:\([^)]*\))?[ \t]+)?mod[ \t]+(\w+)[ \t]*;/;
const RUST_USE = /^[ \t]*(?:pub(?:\([^)]*\))?[ \t]+)?use[ \t]+((?:\w+::)*\w*)/;

function rustNames(text) {
  const named = [];
  text.split("\n").forEach((row, at) => {
    const mod = RUST_MOD.exec(row);
    if (mod) named.push({ name: mod[1], line: at + 1, mod: true });
    const use = RUST_USE.exec(row)?.[1].replace(/:+$/, "");
    if (use) named.push({ name: use, line: at + 1, mod: false });
  });
  return named;
}

/** The source folder of the crate `from` is in: beside the nearest manifest above it, or the nearest `src`. */
function crateSource(from, index) {
  for (let folder = folderOf(from); ; folder = folderOf(folder)) {
    if (index.paths.has(under(folder, "Cargo.toml"))) return under(folder, "src");
    if (folder === "") break;
  }
  const steps = from.split("/");
  const at = steps.lastIndexOf("src");
  return at === -1 ? "" : steps.slice(0, at + 1).join("/");
}

function rustTargets({ name, mod }, from, index) {
  const stem = baseOf(from).replace(/\.rs$/, "");
  /** Where the modules this file declares live. */
  const own = ["mod", "lib", "main"].includes(stem) ? folderOf(from) : under(folderOf(from), stem);
  const moduleAt = (path) => fileAmong([`${path}.rs`, `${path}/mod.rs`], index);
  if (mod) return [moduleAt(under(own, name))].filter(Boolean);
  const steps = name.split("::").filter(Boolean);
  const head = steps.shift();
  let base;
  if (head === "crate") base = crateSource(from, index);
  else if (head === "self") base = own;
  else if (head === "super") {
    base = folderOf(own);
    while (steps[0] === "super") {
      steps.shift();
      base = folderOf(base);
    }
  } else if (index.crates.has(head)) base = under(index.crates.get(head), "src");
  else return [];
  // The path names a module, or something inside one: the longest part of it that is a file.
  for (let keep = steps.length; keep > 0; keep -= 1) {
    const hit = moduleAt(under(base, steps.slice(0, keep).join("/")));
    if (hit) return [hit];
  }
  return [fileAmong([`${base}.rs`, `${base}/mod.rs`, `${base}/lib.rs`, `${base}/main.rs`], index)].filter(Boolean);
}

function noteCrate(text, folder, index) {
  const name = /^\s*name\s*=\s*"([^"]+)"/m.exec(text)?.[1];
  if (name) index.crates.set(name.replace(/-/g, "_"), folder);
}

// ───────────────────────────── Ruby, Java and Kotlin, Swift, C and C++ ─────────────────────────────

const RUBY_REQUIRE = /^[ \t]*(require_relative|require|load)[ \t]*\(?[ \t]*(['"])([^'"\n]+)\2/;

function rubyNames(text) {
  return [...lines(text, RUBY_REQUIRE)].map(({ match, line }) => ({ name: match[3], line, relative: match[1] === "require_relative" }));
}

function rubyTargets({ name, relative }, from, index) {
  const file = name.endsWith(".rb") ? name : `${name}.rb`;
  if (relative) {
    const base = followed(folderOf(from), file);
    return base !== null && index.paths.has(base) ? [base] : [];
  }
  const hit = fileAmong([`lib/${file}`, file, `app/${file}`], index);
  if (hit) return [hit];
  const found = ending(file, index);
  return found.length === 1 ? found : [];
}

const JVM_IMPORT = /^[ \t]*import[ \t]+(?:static[ \t]+)?([\w.]+)/;

function jvmNames(text) {
  return [...lines(text, JVM_IMPORT)].map(({ match, line }) => ({ name: match[1].replace(/\.$/, ""), line, all: match[1].endsWith(".") }));
}

function jvmTargets({ name, all }, from, index) {
  const steps = name.split(".");
  if (!all) {
    // A class, or a member of one: the longest part of the name that is a file.
    for (let keep = steps.length; keep > 0 && keep > steps.length - 3; keep -= 1) {
      const stem = steps.slice(0, keep).join("/");
      const hit = [...ending(`${stem}.java`, index), ...ending(`${stem}.kt`, index)][0];
      if (hit) return [hit];
    }
    return [];
  }
  // Everything in a package: the first file of its folder stands for it.
  const tail = steps.join("/");
  for (const [folder, files] of index.byFolder) {
    if (folder !== tail && !folder.endsWith(`/${tail}`)) continue;
    const file = files.find((path) => /\.(java|kts?)$/.test(path));
    if (file) return [file];
  }
  return [];
}

const SWIFT_IMPORT = /^[ \t]*(?:@\w+[ \t]+)*import[ \t]+(?:(?:struct|class|enum|protocol|func|var|let|typealias)[ \t]+)?(\w+)/;

function swiftNames(text) {
  return [...lines(text, SWIFT_IMPORT)].map(({ match, line }) => ({ name: match[1], line }));
}

/** A Swift import names a module, which is a folder of that name: its first file stands for it. */
function swiftTargets({ name }, from, index) {
  const folders = [...index.byFolder.keys()].filter((folder) => baseOf(folder) === name).sort(byText);
  const folder = folders.find((one) => one.includes("Sources/")) ?? folders[0];
  if (folder === undefined || from.startsWith(`${folder}/`)) return [];
  const file = [...index.paths].filter((path) => path.startsWith(`${folder}/`) && path.endsWith(".swift")).sort(byText)[0];
  return file ? [file] : [];
}

const C_INCLUDE = /^[ \t]*#[ \t]*(?:include|import)[ \t]*(["<])([^">\n]+)[">]/;

function cNames(text) {
  return [...lines(text, C_INCLUDE)].map(({ match, line }) => ({ name: match[2], line, local: match[1] === '"' }));
}

function cTargets({ name, local }, from, index) {
  const beside = local ? followed(folderOf(from), name) : null;
  const hit = fileAmong([beside, `include/${name}`, `src/${name}`, name].filter((one) => one !== null), index);
  if (hit) return [hit];
  const found = ending(name, index);
  return found.length === 1 ? found : [];
}

// ───────────────────────────── the scan ─────────────────────────────

/** Each kind of file the scan reads: which paths, what a file's text names, and the files a name means. */
const LANGUAGES = [
  { reads: /\.(?:[mc]?jsx?|[mc]?tsx?|vue|svelte)$/i, names: scriptNames, targets: scriptTargets },
  { reads: /\.html?$/i, names: pageNames, targets: pageTargets },
  { reads: /\.(?:css|scss|sass|less)$/i, names: sheetNames, targets: sheetTargets },
  { reads: /\.pyi?$/i, names: pythonNames, targets: pythonTargets },
  { reads: /\.go$/i, names: goNames, targets: goTargets },
  { reads: /\.rs$/i, names: rustNames, targets: rustTargets },
  { reads: /(?:\.rb|\.rake|(?:^|\/)Rakefile)$/, names: rubyNames, targets: rubyTargets },
  { reads: /\.(?:java|kts?)$/i, names: jvmNames, targets: jvmTargets },
  { reads: /\.swift$/i, names: swiftNames, targets: swiftTargets },
  { reads: /\.(?:c|h|cc|cpp|cxx|hpp|hh|hxx|mm?|ino)$/i, names: cNames, targets: cTargets },
];

/** The files that say what other files may call a part of the code by. */
const MANIFESTS = { "package.json": notePackage, "go.mod": noteGoModule, "Cargo.toml": noteCrate };

const languageOf = (path) => LANGUAGES.find((language) => language.reads.test(path)) ?? null;

/** Whether `path` is a kind of file the scan reads imports from: code, as far as the scan knows. */
export const reads = (path) => languageOf(path) !== null;

/** @returns {Index} */
function indexOf(files) {
  const paths = new Set(files.map((file) => file.path));
  const byBase = new Map();
  const byFolder = new Map();
  for (const path of [...paths].sort(byText)) {
    for (const [group, key] of [[byBase, baseOf(path)], [byFolder, folderOf(path)]]) {
      if (!group.has(key)) group.set(key, []);
      group.get(key).push(path);
    }
  }
  return { paths, byBase, byFolder, packages: new Map(), modules: [], crates: new Map() };
}

/**
 * Read every file of the code once, and find which names which.
 *
 * @param {{files: () => Promise<Listed[]>, read: (path: string) => Promise<string|null>}} code
 * @returns {Promise<Scan>}
 */
export async function scan(code) {
  const files = await code.files();
  const index = indexOf(files);
  /** What each file names, before the names are followed to files: a name may mean a package read later. */
  const named = [];
  const waiting = files.map((file) => file.path);
  await Promise.all(
    Array.from({ length: READS }, async () => {
      for (let path = waiting.pop(); path !== undefined; path = waiting.pop()) {
        const language = languageOf(path);
        const note = MANIFESTS[baseOf(path)];
        if (!language && !note) continue;
        const text = await code.read(path);
        if (text === null) continue;
        note?.(text, folderOf(path), index);
        for (const one of language?.names(text) ?? []) named.push({ from: path, language, one });
      }
    }),
  );
  named.sort((a, b) => byText(a.from, b.from) || a.one.line - b.one.line);
  const imports = [];
  const seen = new Set();
  for (const { from, language, one } of named) {
    for (const to of language.targets(one, from, index)) {
      if (to === from || seen.has(`${from}\n${to}`)) continue;
      seen.add(`${from}\n${to}`);
      imports.push({ from, to, line: one.line });
    }
  }
  return { files, imports };
}

/**
 * The imports as lines for the model to read: each file with the files it
 * names and the line that names each.
 *
 * @param {Scan} scanned
 * @param {number} [most] the most imports listed; past that, only how many there are
 * @returns {string}
 */
export function importLines({ imports }, most = 400) {
  if (imports.length === 0) return "The scan found no imports between the files.";
  if (imports.length > most) return `The scan found ${imports.length} imports between the files, too many to list.`;
  const byFile = new Map();
  for (const { from, to, line } of imports) byFile.set(from, [...(byFile.get(from) ?? []), `${to} (line ${line})`]);
  const rows = [...byFile].map(([from, named]) => `${from} names ${named.join(", ")}`);
  return `The imports the scan found, file by file:\n${rows.join("\n")}`;
}

// ───────────────────────────── the sketch ─────────────────────────────

/** A file's or a folder's name as words: "tokenServer" and "token-server" are both "token server". */
const wordsOf = (name) =>
  name
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, "$1 $2")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .toLowerCase();

const stemOf = (path) => baseOf(path).replace(/(?!^)\.[^.]+$/, "");
const count = (n, noun) => `${n} ${noun}${n === 1 ? "" : "s"}`;

/** `text` as it may be said aloud, or `otherwise` when nothing of it may. */
const sayable = (text, otherwise) => spokenLine(text).line || otherwise;

/**
 * Files that will be one part of a sketch. `at` is the folder or the file.
 * `folder` is everything under a folder; `own` is the files directly in a
 * folder whose folders are groups of their own; `others` is those files
 * together with the folder's smaller folders (at the top of the code, with
 * its smaller groups); `file` is one file; `loose` is the files at the top
 * that take no part in the imports.
 *
 * @typedef {{at: string, kind: "folder"|"own"|"others"|"file"|"loose", files: string[]}} Group
 */

const bySize = (a, b) => b.files.length - a.files.length || byText(a.at, b.at);

/** A folder's own folders, each with everything under it, and the files directly in it. */
function inside(group) {
  const folders = new Map();
  const own = [];
  const prefix = group.at === "" ? "" : `${group.at}/`;
  for (const path of group.files) {
    const rest = path.slice(prefix.length);
    const cut = rest.indexOf("/");
    if (cut === -1) own.push(path);
    else folders.set(prefix + rest.slice(0, cut), [...(folders.get(prefix + rest.slice(0, cut)) ?? []), path]);
  }
  return { folders: [...folders].map(([at, files]) => ({ at, kind: "folder", files })), own };
}

/**
 * The groups a folder comes apart into, `room` of them at most: its folders
 * and its own files, or its largest folders and the rest of it together.
 * `null` when it has no folders, or there is no room to name two of them.
 *
 * @returns {Group[]|null}
 */
function apart(group, room) {
  const { folders, own } = inside(group);
  if (folders.length === 0) return null;
  if (folders.length + Math.min(own.length, 1) <= room) return [...folders, ...(own.length > 0 ? [{ at: group.at, kind: "own", files: own }] : [])];
  if (room < 3) return null;
  const named = new Set([...folders].sort(bySize).slice(0, room - 1));
  const others = [...folders.filter((folder) => !named.has(folder)).flatMap((folder) => folder.files), ...own].sort(byText);
  return [...folders.filter((folder) => named.has(folder)), { at: group.at, kind: "others", files: others }];
}

/**
 * The groups a sketch's parts are made from: the folders at the top of the
 * code, taken apart where one holds too much of it, and the files that stand
 * alone.
 *
 * @param {string[]} paths every file, sorted
 * @param {(path: string) => number} weight how many imports a file takes part in
 * @param {(path: string) => number} used how many files bring a file in
 * @returns {Group[]}
 */
function groupsOf(paths, weight, used) {
  const top = inside({ at: "", files: paths });
  // A file at the top is a part by itself when it takes part in the imports; the others are the project's own papers.
  const alone = top.own.filter((path) => weight(path) > 0).sort((a, b) => weight(b) - weight(a) || byText(a, b)).slice(0, ALONE_MAX);
  const papers = top.own.filter((path) => !alone.includes(path));
  let groups = [
    ...top.folders,
    ...alone.sort(byText).map((path) => ({ at: path, kind: "file", files: [path] })),
    ...(papers.length > 0 ? [{ at: "", kind: "loose", files: papers }] : []),
  ];
  const swap = (group, pieces) => groups.flatMap((one) => (one === group ? pieces : [one]));
  const roomFor = () => PARTS_MAX - (groups.length - 1);

  // A folder that holds much of the code says little as one part: its own folders say more.
  for (let turns = 0; turns < 64; turns += 1) {
    const large = groups
      .filter((group) => group.kind === "folder" && group.files.length >= SPLIT_FILES && group.files.length > paths.length * SPLIT_SHARE)
      .sort(bySize)
      .map((group) => ({ group, pieces: apart(group, roomFor()) }))
      .find(({ pieces }) => pieces !== null);
    if (!large) break;
    groups = swap(large.group, large.pieces);
  }
  // Too few parts to be a map: a group of two files or more comes apart, into its folders or else into its
  // files. It is the one the code brings in most, which is where a map has the most to show (the code, before
  // the tests of it or the papers beside it), and the largest when the scan found no such difference.
  const usedIn = (group) => group.files.reduce((sum, path) => sum + used(path), 0);
  while (groups.length < Math.min(PARTS_MIN, paths.length)) {
    const group = groups.filter((one) => one.files.length > 1).sort((a, b) => usedIn(b) - usedIn(a) || bySize(a, b))[0];
    const pieces = group.kind === "folder" ? apart(group, roomFor()) : null;
    if (pieces) groups = swap(group, pieces);
    else {
      const files = [...group.files].sort((a, b) => weight(b) - weight(a) || byText(a, b));
      const single = files.length <= roomFor() ? files : files.slice(0, roomFor() - 1);
      const kept = files.slice(single.length).sort(byText);
      groups = swap(group, [
        ...single.sort(byText).map((path) => ({ at: path, kind: "file", files: [path] })),
        ...(kept.length > 0 ? [{ at: group.kind === "loose" ? "" : group.at, kind: group.kind === "loose" ? "loose" : "others", files: kept }] : []),
      ]);
    }
  }
  // Too many: the smallest go together.
  if (groups.length > PARTS_MAX) {
    const kept = new Set([...groups].sort(bySize).slice(0, PARTS_MAX - 1));
    const others = groups.filter((group) => !kept.has(group)).flatMap((group) => group.files).sort(byText);
    groups = [...groups.filter((group) => kept.has(group)), { at: "", kind: "others", files: others }];
  }
  return groups;
}

/** A group's id, name and summary, made from its path, with the folder it is in for telling two of one name apart. */
function describe(group) {
  const files = count(group.files.length, "file");
  const parent = wordsOf(baseOf(folderOf(group.at)));
  if (group.kind === "loose") {
    return { id: "top-level", name: "The project's own files", parent, summary: `The ${files} at the top of the project that no other file brings in.` };
  }
  if (group.kind === "file") {
    const words = wordsOf(stemOf(group.at)) || "unnamed";
    const where = parent ? `in the ${parent} folder` : "on its own at the top of the project";
    return { id: stemOf(group.at), name: `The ${words} file`, parent, summary: `The ${words} file, ${where}.` };
  }
  const words = wordsOf(baseOf(group.at));
  if (group.kind === "others") {
    if (words === "") return { id: "the-rest", name: "Everything else", parent, summary: `The ${files} of the smaller folders, kept together so the map stays readable.` };
    const summary = `The ${files} of the ${words} folder that are in none of its larger folders, kept together so the map stays readable.`;
    return { id: `${group.at}-others`, name: `The rest of the ${words} folder`, parent, summary };
  }
  // A folder's own files are a part beside its folders, and are drawn in the area that bears the folder's
  // name: "itself" tells the part from the area, and from the whole folder.
  if (group.kind === "own") {
    const summary = `The ${files} directly in the ${words} folder. Its folders are parts of their own.`;
    return { id: group.at, name: `The ${words || "unnamed"} folder itself`, parent, summary };
  }
  const summary = `The ${words || "unnamed"} folder${parent ? `, inside ${parent}` : ""}, with ${files}.`;
  return { id: group.at, name: `The ${words || "unnamed"} folder`, parent, summary };
}

/**
 * The files of a group that its part lists, `room` at most: the ones the most
 * imports touch, after one from each folder directly in the group's, so that
 * a file left out is still found by the folder it is in (`partOf`).
 */
function listedOf(group, weight, room) {
  const heaviest = [...group.files].sort((a, b) => weight(b) - weight(a) || byText(a, b));
  if (heaviest.length <= room) return heaviest;
  const prefix = group.at === "" ? "" : `${group.at}/`;
  const first = new Map();
  for (const path of heaviest) {
    const folder = path.slice(prefix.length).split("/")[0];
    if (!first.has(folder)) first.set(folder, path);
  }
  const listed = new Set([...first.values()].slice(0, room));
  for (const path of heaviest) {
    if (listed.size >= room) break;
    listed.add(path);
  }
  return heaviest.filter((path) => listed.has(path));
}

/**
 * The folder at the top of the code that a group came from: none for a file at the top, and for what was
 * gathered from all over.
 */
function topOf(group) {
  const cut = group.at.indexOf("/");
  if (cut !== -1) return group.at.slice(0, cut);
  return group.kind === "file" || group.kind === "loose" ? "" : group.at;
}

/**
 * The larger area each group's part is drawn in: the folder at the top of the code it came from, where that
 * gathers two parts or more and not every part there is. A part alone in its folder has none.
 *
 * @param {Group[]} groups
 * @returns {string[]} for each group, the area's name, or `""`
 */
function areasOf(groups) {
  const tops = groups.map(topOf);
  const held = new Map();
  for (const top of tops) held.set(top, (held.get(top) ?? 0) + 1);
  return tops.map((top) => {
    const words = wordsOf(top);
    if (words === "" || held.get(top) < 2 || held.get(top) === groups.length) return "";
    return sayable(`The ${words} folder`, "");
  });
}

/** `text` as a part's id: lowercase letters and digits, joined by dashes. */
const idFrom = (text) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/, "");

/**
 * A first map of the code from the scan alone: a part for each folder that
 * holds enough of it and each file that stands alone, named from its path
 * and grouped by the folder at the top of the code it came from, and a link
 * wherever a file of one part names a file of another, at the line of the
 * first such import. It says what is where, not what it is for.
 *
 * @param {string} name the project's name
 * @param {Scan} scanned
 * @returns {import("./map.js").Drawing}
 */
export function sketch(name, { files, imports }) {
  const title = sayable(wordsOf(name).replace(/^\p{L}/u, (first) => first.toUpperCase()), "This project");
  if (files.length === 0) return { name: title, summary: "There are no files to map.", parts: [], links: [] };

  const tally = new Map(files.map((file) => [file.path, { uses: 0, usedBy: 0 }]));
  for (const { from, to } of imports) {
    tally.get(from).uses += 1;
    tally.get(to).usedBy += 1;
  }
  const weight = (path) => tally.get(path).uses + tally.get(path).usedBy;
  const role = (path) => {
    const { uses, usedBy } = tally.get(path);
    const said = [usedBy > 0 ? `used by ${count(usedBy, "file")}` : "", uses > 0 ? `uses ${usedBy > 0 ? uses : count(uses, "file")}` : ""].filter(Boolean);
    return said.length > 0 ? said.join(", ") : "no imports found";
  };

  const groups = groupsOf(files.map((file) => file.path).sort(byText), weight, (path) => tally.get(path).usedBy);
  const room = Math.max(FILES_EACH, Math.floor(FILES_ALL / groups.length));
  const described = groups.map(describe);
  const areas = areasOf(groups);
  const named = new Map();
  for (const { name: one } of described) named.set(one, (named.get(one) ?? 0) + 1);
  const ids = new Set();
  /** The part each file is in. */
  const owner = new Map();
  const parts = groups.map((group, at) => {
    const { id: from, name: plain, parent, summary } = described[at];
    let id = idFrom(from) || "part";
    for (let n = 2; ids.has(id); n += 1) id = `${idFrom(from) || "part"}-${n}`;
    ids.add(id);
    for (const path of group.files) owner.set(path, id);
    // Two parts of one name are told apart by the folder each is in.
    const told = named.get(plain) > 1 ? `${plain} ${parent ? `in ${parent}` : `number ${at + 1}`}` : plain;
    return {
      id,
      name: sayable(told, `Part ${at + 1}`),
      kind: "part",
      ...(areas[at] ? { group: areas[at] } : {}),
      summary: sayable(summary, `A group of ${count(group.files.length, "file")}.`),
      files: listedOf(group, weight, room).map((path) => ({ path, role: role(path) })),
    };
  });

  /** The imports that cross from one part to another, by the two parts. */
  const crossings = new Map();
  for (const { from, to, line } of imports) {
    if (owner.get(from) === owner.get(to)) continue;
    const key = `${owner.get(from)}\n${owner.get(to)}`;
    if (!crossings.has(key)) crossings.set(key, { from: owner.get(from), to: owner.get(to), places: 0, at: { path: from, line } });
    crossings.get(key).places += 1;
  }
  const links = [...crossings.values()]
    .sort((a, b) => b.places - a.places || byText(a.from, b.from) || byText(a.to, b.to))
    .slice(0, LINKS_MAX)
    .map(({ from, to, places, at }) => ({ from, to, label: places === 1 ? "uses" : `uses, in ${places} places`, at }));

  const summary =
    `A first sketch from a scan of the imports: ${count(parts.length, "part")} by folder, and which of them use which. ` +
    "Nobody has said yet what each one is for.";
  return { name: title, summary, parts, links };
}
