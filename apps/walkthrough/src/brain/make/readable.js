/**
 * The text people read in a file's lines, by the kind of file, for reading a
 * change against the rows its report says people read:
 *
 * - a page (HTML, and any file that is neither a script nor a stylesheet):
 *   the text outside its tags, entities read; never what stands inside a
 *   tag (its attributes, on its line or the lines it spans), a comment, or a
 *   `<style>` body. A `<script>` body is read as a script is;
 * - a script: the text of its strings and of its templates outside `${…}`,
 *   each read as a page's text is (a tag in a string is markup). Never its
 *   code (names, numbers, signs, comments), and never a string that is the
 *   page's workings: one given to a call that finds, makes or listens to
 *   elements or names a class or an attribute (`querySelector`, `classList`,
 *   `createElement`, `addEventListener`, `setAttribute`'s name…), a module's
 *   path, a style's value, a class, id, element or event name set on an
 *   element, a string compared (beside `===`, `!==`, `==` or `!=`) or a case
 *   label, a key looked up (`.get`, `.has`, `.set`'s first, `.delete`,
 *   `.includes`, `.indexOf`, `.startsWith`, `.endsWith`), a console's words,
 *   a value set on `dataset` or through `setAttribute` on a data-, class, id,
 *   type, name, role, href, src or for attribute, an object's key, or a
 *   string with no space and no capital letter that joins its letters with a
 *   dash or an underscore or starts with `.` or `#` ("high-water", ".tide").
 *   Every other string is read as text, whether or not the page ever shows
 *   it: a row found in one says the words were changed in what was written,
 *   and cannot say that they show;
 * - a stylesheet: the strings of its `content:` declarations alone.
 *
 * A file's lines are read in order, each from where the one before left off
 * (a template, a comment or a tag that spans lines is read whole); a run of
 * lines is read from where the file's lines before it leave off, when those
 * are given, and else as standing at a file's start. A regular expression in
 * a script is read as code, and a quote in one may open a string to the
 * line's end.
 *
 * Pure.
 */

/** The named entities read as their signs; any other name is a break between words, never a word. */
const ENTITIES = Object.freeze({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", mdash: "—", ndash: "–", hellip: "…", copy: "©", deg: "°", times: "×" });

/** Entities read as their signs: the named ones above, and every numeric one that names a sign. */
const decoded = (text) =>
  String(text).replace(/&(#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{0,31});/g, (_, name) => {
    if (name[0] !== "#") return Object.hasOwn(ENTITIES, name) ? ENTITIES[name] : " ";
    const code = /^#[xX]/.test(name) ? Number.parseInt(name.slice(2), 16) : Number.parseInt(name.slice(1), 10);
    return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : " ";
  });

/** Text as people read it on a page: no tags, entities read, spaces folded, small letters. */
export function plain(text) {
  return decoded(String(text).replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * Text in its words, as composed signs (NFC): letters with their marks, and digits; every other sign a break between
 * words. A vowel sign or an accent is part of its word, however it is stored.
 */
export const split = (text) => text.normalize("NFC").toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);

/** Text as people read it, in its words (see `split`). */
export const tokens = (text) => split(plain(text));

/** The kind of a file by its name: `script`, `style` or `page`. */
export function kindOf(path) {
  if (/\.(m?js|cjs|jsx|ts|tsx|json)$/i.test(String(path))) return "script";
  if (/\.css$/i.test(String(path))) return "style";
  return "page";
}

/**
 * @typedef {{steps: number}} Meter a count of the steps of work done: one for each sign read
 * @typedef {object} State where a reader stands between two lines: what is open, as `save` gave it
 * @typedef {{line: (text: string, words?: boolean) => string[], save: () => State, load: (state: State) => void}} Reader
 *   one file's lines read in order: each line's words people read (none asked for when `words` is false), and where it
 *   stands, to read on from there later
 */

/**
 * The words people read in each of `lines`, a run of one file's lines.
 *
 * @param {string} path the file's path, for its kind
 * @param {string[]} lines
 * @param {State|null} [from] where the file's lines before them leave off (`statesAt`): the lines are read on from there;
 *   `null` reads them as standing at a file's start
 * @param {Meter} [meter]
 * @returns {string[][]} each line's words
 */
export function wordsIn(path, lines, from = null, meter = { steps: 0 }) {
  const reader = readerOf(path, meter);
  if (from) reader.load(from);
  return lines.map((line) => reader.line(line));
}

/**
 * Where a reader of the file `text` stands before each line asked for, read through once: `places` are counts of the
 * file's lines before the line (0 is the file's start).
 *
 * @param {string} path
 * @param {string} text
 * @param {number[]} places
 * @param {Meter} [meter]
 * @returns {Map<number, State>}
 */
export function statesAt(path, text, places, meter = { steps: 0 }) {
  const wanted = [...new Set(places)].filter((place) => Number.isInteger(place) && place >= 0).sort((a, b) => a - b);
  const states = new Map();
  if (wanted.length === 0) return states;
  const reader = readerOf(path, meter);
  const last = wanted[wanted.length - 1];
  let place = 0;
  let next = 0;
  for (let start = 0; place <= last; place += 1) {
    while (wanted[next] === place) states.set(wanted[next++], reader.save());
    if (start > text.length) break;
    const end = text.indexOf("\n", start);
    reader.line(text.slice(start, end === -1 ? text.length : end), false);
    start = end === -1 ? text.length + 1 : end + 1;
  }
  // A place past the file's end reads on from where its last line leaves off.
  const end = reader.save();
  for (const one of wanted) if (!states.has(one)) states.set(one, end);
  return states;
}

/**
 * A reader of one file's lines, in order, by the file's kind.
 *
 * @param {string} path
 * @param {Meter} [meter] counts each sign read
 * @returns {Reader}
 */
export function readerOf(path, meter = { steps: 0 }) {
  const kind = kindOf(path);
  const reader = kind === "style" ? { line: (text, words = true) => (words ? styleText(text).flatMap(tokens) : []), save: () => ({}), load() {} } : kind === "script" ? scriptReader(/\.json$/i.test(String(path))) : pageReader();
  return {
    line(text, words = true) {
      meter.steps += String(text).length + 1;
      return reader.line(String(text), words);
    },
    save: reader.save,
    load: reader.load,
  };
}

/** The strings of a stylesheet line's `content:` declarations. */
function styleText(line) {
  const texts = [];
  const bare = String(line).replace(/\/\*[\s\S]*?\*\//g, " ");
  for (const declared of bare.matchAll(/(?:^|[;{\s])content\s*:\s*([^;}]*)/gi)) {
    for (const string of declared[1].matchAll(/"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'/g)) texts.push(unescaped(string[1] ?? string[2]));
  }
  return texts;
}

/** Elements whose body is never text people read. */
const QUIET = new Set(["style"]);

/**
 * A page's lines read in order: what is open (a tag, its quote, a comment, a style's body or a script's) is carried
 * from line to line. Each line gives the words of its text outside tags, a tag a break between them, and a script
 * body's words.
 *
 * @returns {Reader}
 */
function pageReader() {
  /** @type {"text"|"tag"|"comment"|"quiet"|"script"} */
  let mode = "text";
  let quote = null;
  /** The tag being read: its name, whether it ends an element, and the last sign of it that is no space. */
  let tag = null;
  let script = null;
  return {
    save: () => ({ mode, quote, tag: tag && { ...tag }, script: script && script.save() }),
    load(state) {
      ({ mode, quote } = state);
      tag = state.tag && { ...state.tag };
      script = null;
      if (state.script) {
        script = scriptReader(false);
        script.load(state.script);
      }
    },
    line(line, words) {
      const texts = [];
      let text = "";
      const cut = () => {
        if (words && text.trim()) texts.push(...split(decoded(text)));
        text = "";
      };
      let at = 0;
      while (at < line.length) {
        if (mode === "comment") {
          const end = line.indexOf("-->", at);
          if (end === -1) break;
          mode = "text";
          at = end + 3;
          continue;
        }
        if (mode === "quiet" || mode === "script") {
          const end = line.slice(at).search(mode === "quiet" ? /<\/style/i : /<\/script/i);
          const stop = end === -1 ? line.length : at + end;
          if (mode === "script") texts.push(...script.line(line.slice(at, stop), words));
          if (end === -1) break;
          tag = { name: mode === "quiet" ? "style" : "script", closing: true, last: "" };
          mode = "tag";
          at = stop + 2;
          continue;
        }
        if (mode === "tag") {
          const sign = line[at];
          if (quote) {
            if (sign === quote) quote = null;
          } else if ((sign === '"' || sign === "'") && tag.last === "=") quote = sign;
          else if (sign === ">") {
            mode = !tag.closing && tag.name === "script" ? "script" : !tag.closing && QUIET.has(tag.name) ? "quiet" : "text";
            if (mode === "script") script = scriptReader(false);
            tag = null;
            at += 1;
            continue;
          }
          if (!/\s/.test(sign)) tag.last = sign;
          at += 1;
          continue;
        }
        const sign = line[at];
        if (sign === "<" && line.startsWith("<!--", at)) {
          cut();
          mode = "comment";
          at += 4;
          continue;
        }
        const opened = sign === "<" ? /^<(\/?)([a-zA-Z][\w-]*)|^<[!?]/.exec(line.slice(at, at + 64)) : null;
        if (opened) {
          cut();
          mode = "tag";
          tag = { name: (opened[2] ?? "").toLowerCase(), closing: opened[1] === "/", last: "" };
          at += opened[0].length;
          continue;
        }
        text += sign;
        at += 1;
      }
      cut();
      return texts;
    },
  };
}

/** A string's text with its escapes read: a line break or a tab as a space. */
const unescaped = (text) => text.replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|.)/g, (_, sign) => (sign[0] === "u" && sign.length > 1 ? safeChar(sign) : /[ntr]/.test(sign) ? " " : sign));
const safeChar = (sign) => {
  const code = Number.parseInt(sign.replace(/[u{}]/g, ""), 16);
  return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
};

/**
 * Code just before a string that makes it the page's workings, not text people read: a name given to a call that
 * finds, makes or listens to elements; a class; a module's path; a style's value; a name set on an element; a string
 * compared (`===`, `!==`, `==`, `!=`) or a case label; a key looked up (`.get`, `.has`, `.set`'s first, `.delete`,
 * `.includes`, `.indexOf`, `.startsWith`, `.endsWith`); a console's words; a value set on `dataset`, or through
 * `setAttribute` on a data-, class, id, type, name, role, href, src or for attribute. In the code, a string stands as
 * its letters, digits and dashes between quotes.
 */
const WORKINGS = [
  /(?:querySelector(?:All)?|getElementById|getElementsByClassName|getElementsByTagName|getElementsByName|closest|matches|createElement(?:NS)?|addEventListener|removeEventListener|dispatchEvent|getAttribute|hasAttribute|removeAttribute|toggleAttribute|setAttribute|getPropertyValue|setProperty|removeProperty|require|import|fetch|Event|CustomEvent)\s*\(\s*$/,
  /classList\s*\.\s*\w+\s*\(\s*(?:"[\w-]*"\s*,\s*)*$/,
  /\b(?:from|import)\s*$/,
  /\.\s*(?:className|id|type|name|key|code|href|src|rel|lang|dir|htmlFor|tagName|nodeName|cssText|style\s*\.\s*\w+)\s*(?:={1,3}|!==?)\s*$/,
  /\bstyle\s*\.\s*\w+\s*$/,
  /[=!]==?\s*$/,
  /\bcase\s*$/,
  /\.\s*(?:get|has|set|delete|includes|indexOf|startsWith|endsWith)\s*\(\s*$/,
  /\bconsole\s*\.\s*\w+\s*\([^()]*$/,
  /\bdataset\s*(?:\[\s*|(?:\.\s*\w+|\[\s*"[\w-]*"\s*\])\s*=(?!=)[^;\n]*)$/,
  /setAttribute\s*\(\s*"(?:data-[\w-]*|class|id|type|name|role|href|src|for)"\s*,\s*$/i,
];
/** Code just after a string that makes it the page's workings: compared (`'high' === kind`). */
const COMPARED = /^\s*[=!]==?/;
/** Code before a string, and after it, that make it an object's key (`{ 'high': 1 }`). */
const KEYED = /(?:^|[{,])\s*$/;
const KEY = /^\s*:/;
/** How much code before a string the rules are tried on: a call's name and the start of its arguments. */
const TAIL = 160;
/** A string's own look that names workings: no space, no capital, letters joined by a dash or underscore, or a `.`/`#` first. */
const NAMELIKE = /^(?:[.#][a-z_][\w-]*|[a-z0-9]+(?:[-_][a-z0-9]+)+)$/;

/** A string's text as a page's: a tag cut off by the string's start or end is markup too (`'">High'`, `'<li class="'`). */
const loose = (text) => text.replace(/^[^<>]*["'=][^<>]*>/, " ").replace(/<[a-zA-Z/!][^>]*$/, " ");

/**
 * A script's lines read in order (see the file's head): what is open (a template, a `${…}` in one, a comment) is carried
 * from line to line. A `${…}` inside a template's tag is an attribute's value, and its strings are not read.
 *
 * @param {boolean} json whether the file is JSON: a string followed by a colon is a key
 * @returns {Reader}
 */
function scriptReader(json) {
  // What is open: code (with the depth of its braces, for a `${…}`, and whether its strings are read) or a template.
  let stack = [{ kind: "code", depth: 0, quiet: false }];
  let comment = false;
  // The code read last, its strings as their letters between quotes: its tail is what the rules are tried on.
  let code = "";
  const workings = () => WORKINGS.some((rule) => rule.test(code));
  return {
    save: () => ({ stack: stack.map((frame) => ({ ...frame })), comment, code }),
    load(state) {
      stack = state.stack.map((frame) => ({ ...frame }));
      ({ comment, code } = state);
    },
    line(line, words) {
      const texts = [];
      const flush = (template) => {
        if (words && template.read && template.piece.trim()) texts.push(...tokens(loose(template.piece)));
        template.piece = "";
      };
      for (let at = 0; at < line.length; at += 1) {
        const sign = line[at];
        const top = stack[stack.length - 1];
        if (comment) {
          if (sign === "*" && line[at + 1] === "/") {
            comment = false;
            at += 1;
          }
          continue;
        }
        if (top.kind === "template") {
          if (sign === "\\") {
            top.piece += unescaped(line.slice(at, at + 2));
            at += 1;
          } else if (sign === "`") {
            flush(top);
            stack.pop();
            code = `${code}""`.slice(-TAIL);
          } else if (sign === "$" && line[at + 1] === "{") {
            const inTag = top.piece.lastIndexOf("<") > top.piece.lastIndexOf(">");
            if (inTag) top.piece += " ";
            else flush(top);
            stack.push({ kind: "code", depth: 0, quiet: inTag || !top.read });
            at += 1;
          } else top.piece += sign;
          continue;
        }
        if (sign === "/" && line[at + 1] === "/") break;
        if (sign === "/" && line[at + 1] === "*") {
          comment = true;
          at += 1;
          continue;
        }
        if (sign === "{") top.depth += 1;
        if (sign === "}") {
          if (top.depth === 0 && stack.length > 1) {
            stack.pop();
            continue;
          }
          top.depth = Math.max(0, top.depth - 1);
        }
        const quiet = stack.some((frame) => frame.quiet);
        if (sign === "`") {
          stack.push({ kind: "template", read: !quiet && !workings(), piece: "" });
          continue;
        }
        if (sign === "'" || sign === '"') {
          let end = at + 1;
          while (end < line.length && line[end] !== sign) end += line[end] === "\\" ? 2 : 1;
          const text = unescaped(line.slice(at + 1, end));
          const next = line.slice(end + 1, end + 1 + TAIL);
          const key = KEY.test(next) && (json || KEYED.test(code));
          if (words && !quiet && !key && !NAMELIKE.test(text.trim()) && !COMPARED.test(next) && !workings()) texts.push(...tokens(loose(text)));
          code = `${code}"${text.replace(/[^\w-]/g, "").slice(0, 32)}"`.slice(-TAIL);
          at = end;
          continue;
        }
        code += sign;
        if (code.length > 2 * TAIL) code = code.slice(-TAIL);
      }
      code = `${code}\n`.slice(-TAIL);
      // A template's text that goes on to the next line: this line's part is one text of this line.
      const top = stack[stack.length - 1];
      if (top.kind === "template") flush(top);
      return texts;
    },
  };
}
