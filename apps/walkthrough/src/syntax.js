/**
 * Just enough syntax colouring to make code readable on the board: comments,
 * strings, numbers and keywords, by the file's kind. It reads no grammar, so
 * it is sometimes wrong in small ways and never changes what the text says.
 */

const KEYWORDS =
  "abstract|and|as|assert|async|await|break|case|catch|chan|class|const|continue|def|default|defer|del|delete|do|elif|else|enum|except|export|" +
  "extends|false|False|final|finally|fn|for|from|func|function|global|go|if|impl|implements|import|in|instanceof|interface|is|lambda|let|loop|" +
  "match|mod|mut|new|nil|None|nonlocal|not|null|of|or|package|pass|private|protected|pub|public|raise|range|return|select|self|static|struct|" +
  "super|switch|this|throw|trait|true|True|try|type|typeof|undefined|use|var|void|where|while|with|yield";

const NUMBER = "\\b(\\d[\\d_]*(?:\\.\\d+)?(?:[eE][+-]?\\d+)?[a-zA-Z]*)\\b";
const WORD = `\\b(${KEYWORDS})\\b`;
const QUOTED = `"(?:\\\\.|[^"\\\\\\n])*"|'(?:\\\\.|[^'\\\\\\n])*'`;

/** Each family's pattern: a comment, a string, a number, a keyword, in that order of groups. */
const FAMILIES = {
  slashes: new RegExp(`(\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/)|(${QUOTED}|\`(?:\\\\.|[^\`\\\\])*\`)|${NUMBER}|${WORD}`, "g"),
  // A single quote in Rust is as often a lifetime as a character, so only double quotes make strings.
  rust: new RegExp(`(\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/)|("(?:\\\\.|[^"\\\\])*")|${NUMBER}|${WORD}`, "g"),
  hashes: new RegExp(`(#[^\\n]*)|("""[\\s\\S]*?"""|'''[\\s\\S]*?'''|${QUOTED})|${NUMBER}|${WORD}`, "g"),
  tags: new RegExp(`(<!--[\\s\\S]*?-->)|(${QUOTED})|${NUMBER}|(<\\/?[a-zA-Z][\\w-]*|\\/?>)`, "g"),
};

const BY_EXTENSION = {
  slashes: "js mjs cjs jsx ts tsx java c h cc cpp hpp cs go swift kt kts scala dart php css scss less json jsonc proto",
  rust: "rs",
  hashes: "py rb sh bash zsh yml yaml toml ini cfg conf r pl ex exs tf",
  tags: "html htm xml svg vue",
};

const FAMILY_OF = new Map(Object.entries(BY_EXTENSION).flatMap(([family, extensions]) => extensions.split(" ").map((extension) => [extension, family])));
const BY_NAME = { dockerfile: "hashes", makefile: "hashes" };

/** The family a file's text is coloured as, or `null` for plain text. */
export function familyOf(path) {
  const name = path.split("/").pop().toLowerCase();
  return BY_NAME[name] ?? FAMILY_OF.get(name.includes(".") ? name.split(".").pop() : "") ?? null;
}

const KINDS = ["comment", "string", "number", "keyword"];

/**
 * `text` as lines of coloured runs.
 *
 * @param {string} text a file's whole text
 * @param {string} path the file's path, which says how to read it
 * @returns {[string, string][][]} for each line, its runs as `[kind, text]`; `kind` is `""` for plain text
 */
export function coloured(text, path) {
  const lines = [[]];
  const put = (kind, chunk) => {
    chunk.split("\n").forEach((part, at) => {
      if (at > 0) lines.push([]);
      if (part !== "") lines[lines.length - 1].push([kind, part]);
    });
  };
  const family = familyOf(path);
  if (!family) {
    put("", text);
    return lines;
  }
  let from = 0;
  for (const match of text.matchAll(FAMILIES[family])) {
    if (match.index > from) put("", text.slice(from, match.index));
    put(KINDS[match.slice(1).findIndex((group) => group !== undefined)] ?? "", match[0]);
    from = match.index + match[0].length;
  }
  if (from < text.length) put("", text.slice(from));
  return lines;
}

/**
 * The start of one line, for a line too long to draw whole.
 *
 * @param {[string, string][]} runs a line's runs, as `coloured` gives them
 * @param {number} max how many characters to keep
 * @returns {{runs: [string, string][], more: number}} the runs up to `max` characters, and how many characters
 *   were left out; a pair of code units that make one character is never split
 */
export function clipped(runs, max) {
  const kept = [];
  let room = max;
  let more = 0;
  for (const [kind, part] of runs) {
    if (part.length <= room) {
      kept.push([kind, part]);
      room -= part.length;
      continue;
    }
    // The first half of a pair stays with its second half, on the side that is left out.
    const lead = room > 0 ? part.charCodeAt(room - 1) : 0;
    const cut = lead >= 0xd800 && lead <= 0xdbff ? room - 1 : room;
    if (cut > 0) kept.push([kind, part.slice(0, cut)]);
    more += part.length - cut;
    room = 0;
  }
  return { runs: kept, more };
}

/**
 * How far a line is indented, in columns: a tab counts as two, as the board draws it.
 *
 * @param {[string, string][]} runs a line's runs
 * @returns {number}
 */
export function indentOf(runs) {
  let columns = 0;
  for (const [, part] of runs) {
    for (const character of part) {
      if (character === " ") columns += 1;
      else if (character === "\t") columns += 2;
      else return columns;
    }
  }
  return columns;
}

/**
 * The deepest indent, in columns, that is set apart from its line. Set apart, an indent cannot wrap, and a
 * deeper one could be wider than a narrow board's row: 16 columns leave room after them on a board 320px wide.
 */
export const INDENT_MAX = 16;

/**
 * A line's runs with its indent set apart, as a run of kind `"indent"`. Drawn so that it cannot wrap, the indent
 * keeps a line that wraps from breaking between its indent and its first word, which would leave the line's
 * first row empty.
 *
 * @param {[string, string][]} runs a line's runs
 * @returns {[string, string][]} the same characters; the same runs for a line that starts with no space or tab,
 *   and for one indented past `INDENT_MAX`
 */
export function indented(runs) {
  if (runs.length === 0) return runs;
  const [[kind, part], ...rest] = runs;
  const indent = /^[ \t]+/.exec(part)?.[0] ?? "";
  if (indent === "" || indentOf(runs) > INDENT_MAX) return runs;
  return indent.length === part.length ? [["indent", indent], ...rest] : [["indent", indent], [kind, part.slice(indent.length)], ...rest];
}
