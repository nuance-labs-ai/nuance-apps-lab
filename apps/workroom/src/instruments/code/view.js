/**
 * The code instrument on the canvas: the project's files, an editor for the
 * file in front, and a preview that runs the project with a console under it.
 *
 * The editor is a plain text box laid over a coloured copy of its text. The
 * preview is a new sandboxed frame for every load (`bundle.js` says what runs
 * in it); what it prints comes back by message and is shown as text.
 */

import "./code.css";
import { bundle, consoleLine, createIntake } from "./bundle.js";
import { already, entryOf, lineCount, readPath, unwritten } from "./model.js";

/** @typedef {import("../contract.js").Instrument} Instrument */
/** @typedef {import("../contract.js").InstrumentView} InstrumentView */
/** @typedef {import("../contract.js").Hand} Hand */
/** @typedef {import("../contract.js").Beat} Beat */
/** @typedef {import("../contract.js").Ref} Ref */
/** @typedef {import("./tools.js").Report} Report */

const TIMES = Object.freeze({
  /** How long the person's typing rests before it is handed to the model as one edit. */
  commit: 350,
  /** How long the files rest before the preview reloads by itself. */
  reload: 700,
  /** After the frame loads, how long its console is listened to before a run is answered. */
  settle: 600,
  /** The longest a run waits for the frame to load. */
  limit: 2500,
  /** How long her light stays after she lets go. */
  linger: 1000,
  /** How long a note about a refused edit stays. */
  notice: 6000,
});

/** Console lines kept from one load. */
const KEPT = 40;

// --- Colouring: comments, strings, numbers and keywords, by the file's kind. It reads no grammar, so it is
// sometimes wrong in small ways and never changes what the text says. ---

const KEYWORDS =
  "async|await|break|case|catch|class|const|continue|default|delete|do|else|export|extends|false|finally|for|from|function|if|import|in|" +
  "instanceof|let|new|null|of|return|static|super|switch|this|throw|true|try|typeof|undefined|var|void|while|yield";
const NUMBER = "\\b(\\d[\\d_]*(?:\\.\\d+)?(?:[eE][+-]?\\d+)?[a-zA-Z%]*)\\b";
const QUOTED = `"(?:\\\\.|[^"\\\\\\n])*"|'(?:\\\\.|[^'\\\\\\n])*'`;
const KINDS = ["comment", "string", "number", "keyword"];
const FAMILIES = {
  script: new RegExp(`(\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/)|(${QUOTED}|\`(?:\\\\.|[^\`\\\\])*\`)|${NUMBER}|\\b(${KEYWORDS})\\b`, "g"),
  style: new RegExp(`(\\/\\*[\\s\\S]*?\\*\\/)|(${QUOTED})|${NUMBER}|([a-zA-Z-]+(?=\\s*:\\s)|@[a-z-]+)`, "g"),
  tags: new RegExp(`(<!--[\\s\\S]*?-->)|(${QUOTED})|${NUMBER}|(<\\/?[a-zA-Z][\\w-]*|\\/?>)`, "g"),
  data: new RegExp(`(\\/\\/[^\\n]*)|(${QUOTED})|${NUMBER}|\\b(true|false|null)\\b`, "g"),
};
const EMBEDDED = /(<script\b[^>]*>)([\s\S]*?)(<\/script\s*>)|(<style\b[^>]*>)([\s\S]*?)(<\/style\s*>)/gi;

function familyOf(path) {
  const extension = path.includes(".") ? path.split(".").pop().toLowerCase() : "";
  if (["js", "mjs", "cjs", "ts"].includes(extension)) return "script";
  if (extension === "css") return "style";
  if (["html", "htm", "svg", "xml"].includes(extension)) return "tags";
  if (extension === "json") return "data";
  return null;
}

/**
 * A file's text as lines of coloured runs.
 *
 * @param {string} text
 * @param {string} path the file's path, which says how to read it
 * @returns {[string, string][][]} for each line, its runs as `[kind, text]`; `kind` is `""` for plain text
 */
function coloured(text, path) {
  /** @type {[string, string][][]} */
  const lines = [[]];
  const put = (kind, chunk) => {
    chunk.split("\n").forEach((part, at) => {
      if (at > 0) lines.push([]);
      if (part !== "") lines[lines.length - 1].push([kind, part]);
    });
  };
  const paint = (chunk, family) => {
    let from = 0;
    for (const match of chunk.matchAll(FAMILIES[family])) {
      if (match.index > from) put("", chunk.slice(from, match.index));
      put(KINDS[match.slice(1).findIndex((group) => group !== undefined)] ?? "", match[0]);
      from = match.index + match[0].length;
    }
    if (from < chunk.length) put("", chunk.slice(from));
  };
  const family = familyOf(path);
  if (!family) {
    put("", text);
  } else if (family === "tags") {
    // A page's own script and style blocks are coloured as what they are.
    let from = 0;
    for (const match of text.matchAll(EMBEDDED)) {
      paint(text.slice(from, match.index), "tags");
      paint(match[1] ?? match[4], "tags");
      paint(match[2] ?? match[5] ?? "", match[1] ? "script" : "style");
      paint(match[3] ?? match[6], "tags");
      from = match.index + match[0].length;
    }
    paint(text.slice(from), "tags");
  } else {
    paint(text, family);
  }
  return lines;
}

// --- Small DOM helpers. ---

/**
 * @param {string} tag
 * @param {string} [className]
 * @param {Record<string, string>} [attributes]
 * @param {(Node | string)[]} [children]
 */
function make(tag, className = "", attributes = {}, children = []) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

const ICONS = {
  add: "M8 3v10M3 8h10",
  remove: "M4 4l8 8M12 4l-8 8",
  rename: "M3 13l.6-2.9 7-7 2.3 2.3-7 7L3 13zM9.4 4.3l2.3 2.3",
  chevron: "M4 6l4 4 4-4",
  run: "M5 3.5v9l7.5-4.5L5 3.5z",
};

/** A 16-pixel line drawing, in the colour of the text around it. */
function icon(name) {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "code-glyph");
  const path = document.createElementNS(NS, "path");
  path.setAttribute("d", ICONS[name]);
  svg.append(path);
  return svg;
}

/**
 * A place a ref names.
 *
 * @param {Ref} ref
 * @returns {{what: "preview" | "console"} | {what: "file", path: string} | {what: "lines", path: string, from: number, to: number}}
 */
function readRef(ref) {
  const text = String(ref ?? "").trim();
  if (text === "preview" || text === "console") return { what: text };
  const match = /^(.+?):(\d+)(?:-(\d+))?$/.exec(text);
  if (!match) return { what: "file", path: text };
  const from = Math.max(1, Number(match[2]));
  return { what: "lines", path: match[1], from, to: Math.max(from, Number(match[3] ?? match[2])) };
}

/**
 * @returns {InstrumentView & {run: (entry?: string) => Promise<Report>}}
 */
export function createView() {
  /** @type {HTMLElement | null} */
  let host = null;
  /** @type {Instrument | null} */
  let shown = null;
  /** @type {Hand | null} */
  let hand = null;
  let interactive = false;
  /**
   * Whether the person looks round the project for themselves (brings another file in front, scrolls, folds
   * the console), as on a copy of the canvas, whether or not they may edit it. Their view is then theirs:
   * her hand is lit where it is and does not scroll or unfold anything; whoever holds the view asks it to
   * `reveal` her place.
   */
  let looking = false;
  /** @type {(() => void)[]} */
  let cleanup = [];

  /** @type {Record<string, any>} the view's elements, by name */
  let ui = {};

  /**
   * What the person has typed that the model does not have yet, and what the file held when they began
   * (`base`). It is typing on top of that text: it lasts only while the file still holds it.
   * @type {{path: string, text: string, base: string} | null}
   */
  let draft = null;
  let commitTimer = 0;
  let committing = false;

  /** The editor as drawn: which file, and each line's signature, so only lines that changed are redrawn. */
  let drawnPath = null;
  /**
   * Where the caret and the scroll were in each file when it last left the front: it comes back as it was left.
   * @type {Map<string, {start: number, end: number, top: number, left: number}>}
   */
  const places = new Map();
  /** @type {string[]} */
  let drawnLines = [];
  /** @type {string[]} */
  let drawnText = [];
  let numbered = 0;
  let metrics = { line: 22, char: 8.4, top: 8, left: 4 };

  /** What the persona is touching. */
  /** @type {{path: string, from: number, to: number, kind: string} | null} */
  let lit = null;
  let litFile = "";
  let lingerTimer = 0;
  let sweepTimer = 0;

  /** The file list's passing states: adding a file, renaming one, asking before deleting one. */
  /** @type {{mode: "add", text?: string} | {mode: "rename" | "remove", path: string, text?: string} | null} */
  let asking = null;
  let noticeTimer = 0;
  /** True while the line in the file list is one that stays its whole time: news of typing that was let go. */
  let noticeStays = false;

  /** The frame now in the preview, what it has said, and the gate on what is read of it (`intake`). */
  /** @type {{frame: HTMLIFrameElement, entry: string, map: import("./bundle.js").Segment[], lines: {level: string, text: string}[], more: number, intake: ReturnType<typeof createIntake>, loaded: boolean, error: string, settled: boolean, finish: () => void, landed: () => void} | null} */
  let live = null;
  /** The document the preview was last loaded with: it is stale when the project now bundles to another. */
  let loadedHtml = null;
  /** The document the project came to at its last change: a change that leaves it the same has nothing to run. */
  let builtHtml = null;
  /**
   * True while the project holds a change made away from this screen that the preview has not run. Such a
   * change runs nothing here, and neither does any change after it, hers or a hand's: the preview runs the
   * project again when Run is pressed here.
   */
  let behind = false;
  /** True from a change made away from this screen until Run is next pressed here: until then nothing runs the project but that press. */
  let away = false;
  let reloadTimer = 0;
  /** What the drawer says of what the frame sent and was dropped: "" for nothing, else each bound that was passed, once. */
  let consoleOver = "";
  /** @type {{level: string, text: string}[]} */
  let consoleShown = [];
  let consoleFresh = 0;
  let consoleOpen = true;
  let seenRun = null;

  const state = () => /** @type {import("./model.js").CodeState} */ (shown.state());
  const still = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const frontText = () => {
    const now = state();
    if (!now.front) return "";
    return draft && draft.path === now.front ? draft.text : now.files[now.front];
  };

  // --- Building the view once. ---

  function build() {
    const root = make("div", "code-root", { "data-interactive": "false", "data-console": "open" });
    root.inert = true;
    const grid = make("div", "code-grid");

    const add = make("button", "code-icon", { type: "button", "aria-label": "Add a file", title: "Add a file" }, [icon("add")]);
    const list = make("ul", "code-list", { role: "list" });
    const notice = make("p", "code-notice", { role: "status" });
    notice.hidden = true;
    const files = make("section", "code-files", { "aria-label": "Files" }, [
      make("header", "code-head", {}, [make("span", "code-label", {}, ["Files"]), make("span", "code-gap"), add]),
      list,
      notice,
    ]);

    const title = make("span", "code-title");
    const meta = make("span", "code-meta");
    const gutter = make("div", "code-gutter", { "aria-hidden": "true" });
    const mark = make("div", "code-mark", { "aria-hidden": "true" });
    const light = make("div", "code-light", { "aria-hidden": "true" });
    const caret = make("div", "code-caret", { "aria-hidden": "true" });
    const ink = make("pre", "code-ink", { "aria-hidden": "true" });
    const input = /** @type {HTMLTextAreaElement} */ (
      make("textarea", "code-input", { spellcheck: "false", autocomplete: "off", autocapitalize: "off", autocorrect: "off", wrap: "off", "aria-label": "The file's text" })
    );
    input.readOnly = true;
    input.tabIndex = -1;
    const text = make("div", "code-text", {}, [light, ink, caret, input]);
    const gutterBox = make("div", "code-gutter-box", {}, [gutter, mark]);
    const sheet = make("div", "code-sheet", {}, [gutterBox, text]);
    const scroll = make("div", "code-scroll", {}, [sheet]);
    const empty = make("p", "code-empty");
    const editor = make("section", "code-edit", { "aria-label": "Editor", "data-empty": "true" }, [make("header", "code-head", {}, [title, meta]), scroll, empty]);

    const split = make("div", "code-split", { role: "separator", "aria-orientation": "vertical", "aria-label": "Editor and preview split" });

    const entry = make("span", "code-title");
    const status = make("span", "code-state", { "data-state": "none" }, [make("span", "code-dot"), make("span", "code-state-words")]);
    const runButton = make("button", "code-btn", { type: "button" }, [icon("run"), "Run"]);
    const frame = make("div", "code-frame", { "data-sweep": "false" });
    const behindLine = make("p", "code-behind", { role: "status" }, ["Changed on a device. Run to see it."]);
    behindLine.hidden = true;
    const blank = make("p", "code-blank");
    const consoleCount = make("span", "code-meta");
    const consoleHead = make("button", "code-console-head", { type: "button", "aria-expanded": "true" }, [
      make("span", "code-label", {}, ["Console"]),
      consoleCount,
      make("span", "code-gap"),
      icon("chevron"),
    ]);
    const consoleLines = make("ol", "code-console-lines", { "aria-label": "Console lines" });
    const consoleBox = make("div", "code-console", {}, [consoleHead, consoleLines]);
    const view = make("section", "code-view", { "aria-label": "Preview" }, [
      make("header", "code-head", {}, [make("span", "code-label", {}, ["Preview"]), entry, status, make("span", "code-gap"), runButton]),
      behindLine,
      frame,
      blank,
      consoleBox,
    ]);

    grid.append(files, editor, split, view);
    root.append(grid);
    ui = { root, grid, editor, add, list, notice, title, meta, gutter, mark, light, caret, ink, input, text, sheet, scroll, empty, split, entry, status, runButton, frame, behindLine, blank, consoleCount, consoleHead, consoleLines, consoleBox };
    return root;
  }

  function listen(target, type, fn, options) {
    target.addEventListener(type, fn, options);
    cleanup.push(() => target.removeEventListener(type, fn, options));
  }

  // --- Drawing. ---

  function measure() {
    const style = getComputedStyle(ui.ink);
    const probe = make("span", "", {}, ["0".repeat(200)]);
    ui.ink.append(probe);
    const char = probe.getBoundingClientRect().width > 0 ? probe.offsetWidth / 200 : metrics.char;
    probe.remove();
    metrics = {
      line: parseFloat(style.lineHeight) || metrics.line,
      char: char || metrics.char,
      top: parseFloat(style.paddingTop) || 0,
      left: parseFloat(style.paddingLeft) || 0,
    };
  }

  function drawFiles() {
    const now = state();
    const items = now.order.map((path) => {
      const item = make("li", "code-item", { "data-front": String(path === now.front), "data-lit": String(path === litFile), "data-path": path });
      if (asking && asking.mode === "rename" && asking.path === path) {
        item.append(nameField(path, (value) => edit({ op: "rename", path, to: value })));
        return item;
      }
      if (asking && asking.mode === "remove" && asking.path === path) {
        const yes = make("button", "code-btn code-btn-warn", { type: "button" }, ["Delete"]);
        const no = make("button", "code-btn", { type: "button" }, ["Keep"]);
        yes.addEventListener("click", () => edit({ op: "remove", path }));
        no.addEventListener("click", () => ask(null));
        item.append(make("span", "code-ask", {}, [`Delete ${path}?`]), yes, no);
        item.dataset.asking = "true";
        return item;
      }
      const file = make("button", "code-file", { type: "button" }, [make("span", "code-name", {}, [path]), make("span", "code-count", {}, [String(lineCount(now.files[path]))])]);
      if (path === now.front) file.setAttribute("aria-current", "true");
      file.disabled = !(interactive || looking);
      file.addEventListener("click", () => {
        if (path !== state().front) {
          commit();
          edit({ op: "show", path });
        }
      });
      item.append(file);
      if (interactive && path === now.front) {
        item.dataset.tools = "true";
        const rename = make("button", "code-icon", { type: "button", "aria-label": `Rename ${path}`, title: "Rename" }, [icon("rename")]);
        const remove = make("button", "code-icon", { type: "button", "aria-label": `Delete ${path}`, title: "Delete" }, [icon("remove")]);
        rename.addEventListener("click", () => ask({ mode: "rename", path }));
        remove.addEventListener("click", () => ask({ mode: "remove", path }));
        item.append(rename, remove);
      }
      return item;
    });
    if (asking && asking.mode === "add") {
      const item = make("li", "code-item");
      item.append(nameField("", add));
      items.push(item);
    }
    ui.list.replaceChildren(...items);
    ui.add.disabled = !interactive;
    const field = ui.list.querySelector(".code-field");
    if (field) field.focus();
  }

  /** A text field in the file list, for a new file's name or a file's new one. */
  function nameField(value, done) {
    const field = /** @type {HTMLInputElement} */ (make("input", "code-field", { type: "text", spellcheck: "false", autocomplete: "off", autocapitalize: "off", placeholder: "name.js", "aria-label": value ? `New name for ${value}` : "The new file's name" }));
    field.value = asking && typeof asking.text === "string" ? asking.text : value;
    field.addEventListener("input", () => {
      if (asking) asking.text = field.value;
    });
    let settled = false;
    const settle = (keep) => {
      if (settled) return;
      settled = true;
      const name = field.value.trim();
      if (keep && name && name !== value) done(name);
      else ask(null);
    };
    field.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Enter") settle(true);
      if (event.key === "Escape") settle(false);
    });
    field.addEventListener("blur", () => settle(true));
    return field;
  }

  function ask(next) {
    asking = interactive ? next : null;
    drawFiles();
  }

  /** A new, empty file by hand. A name the project already holds a file under is that file's: nothing is written over it. */
  function add(name) {
    const read = readPath(name);
    if ("path" in read && Object.hasOwn(state().files, read.path)) {
      ask(null);
      say(already(read.path));
      return;
    }
    edit({ op: "write", path: name, content: "" });
  }

  /**
   * A line in the file list about an edit, for a few seconds; no words takes the line down. A line that
   * `stays` is not taken down by the next edit that goes through: the person has not asked for it, and
   * may be typing on.
   */
  function say(words, stays = false) {
    if (!words && noticeStays) return;
    clearTimeout(noticeTimer);
    noticeStays = Boolean(words) && stays;
    ui.notice.textContent = words;
    ui.notice.hidden = !words;
    if (!words) return;
    noticeTimer = setTimeout(() => {
      noticeStays = false;
      say("");
    }, TIMES.notice);
  }

  /** A change by hand: the desk applies it to the model, and a refusal is said in the file list. */
  function edit(op) {
    // Bringing a file in front is looking; everything else is editing.
    if (!(interactive || (looking && op.op === "show")) || !hand) return null;
    asking = null;
    const result = hand(op);
    say(result.ok ? "" : (result.why ?? result.said).split("\n")[0]);
    if (!result.ok || !result.changed.length) drawFiles();
    return result;
  }

  function drawEditor() {
    const now = state();
    const path = now.front;
    ui.editor.dataset.empty = String(!path);
    if (!path) {
      ui.title.textContent = "No file";
      ui.meta.textContent = "";
      ui.empty.textContent = interactive ? "No files yet. Add one to start." : "No files yet.";
      drawnPath = null;
      drawnLines = [];
      drawnText = [];
      numbered = 0;
      ui.ink.replaceChildren();
      ui.gutter.textContent = "";
      if (ui.input.value !== "") ui.input.value = "";
      return;
    }
    const text = frontText();
    ui.title.textContent = path;
    const count = lineCount(text);
    ui.meta.textContent = `${count} ${count === 1 ? "line" : "lines"}`;

    const lines = coloured(text, path);
    const fresh = drawnPath !== path;
    if (fresh && drawnPath !== null && Object.hasOwn(now.files, drawnPath)) {
      places.set(drawnPath, { start: ui.input.selectionStart, end: ui.input.selectionEnd, top: ui.scroll.scrollTop, left: ui.scroll.scrollLeft });
    }
    const kept = fresh ? places.get(path) : undefined;
    if (fresh) ui.ink.replaceChildren();
    const rows = ui.ink.children;
    for (let at = 0; at < lines.length; at += 1) {
      const signature = JSON.stringify(lines[at]);
      if (!fresh && drawnLines[at] === signature && rows[at]) continue;
      const row = make("div", "code-row");
      for (const [kind, part] of lines[at]) row.append(kind ? make("span", `code-k-${kind}`, {}, [part]) : part);
      if (rows[at]) rows[at].replaceWith(row);
      else ui.ink.append(row);
      drawnLines[at] = signature;
    }
    while (rows.length > lines.length) rows[rows.length - 1].remove();
    drawnLines.length = lines.length;
    drawnText = text.split("\n");
    if (numbered !== lines.length) {
      ui.gutter.textContent = Array.from({ length: lines.length }, (_, at) => at + 1).join("\n");
      numbered = lines.length;
    }
    if (ui.input.value !== text) {
      const focused = document.activeElement === ui.input;
      const [start, end] = [ui.input.selectionStart, ui.input.selectionEnd];
      ui.input.value = text;
      if (focused && !fresh) ui.input.setSelectionRange(Math.min(start, text.length), Math.min(end, text.length));
      else if (fresh && kept) ui.input.setSelectionRange(Math.min(kept.start, text.length), Math.min(kept.end, text.length));
      else if (focused) ui.input.setSelectionRange(0, 0);
    }
    if (fresh) {
      ui.scroll.scrollTop = kept ? kept.top : 0;
      ui.scroll.scrollLeft = kept ? kept.left : 0;
    }
    drawnPath = path;
  }

  function drawLights() {
    const front = state().front;
    const on = Boolean(lit && lit.path === front && drawnPath === front);
    ui.light.dataset.on = String(on);
    ui.mark.dataset.on = String(on);
    ui.caret.dataset.on = "false";
    ui.caret.style.transition = "none";
    for (const item of ui.list.children) item.dataset.lit = String(item.dataset.path === litFile && litFile !== "");
    if (!on) return;
    const count = Math.max(1, drawnText.length);
    const from = Math.min(lit.from, count);
    const to = Math.min(Math.max(lit.to, from), count);
    const top = metrics.top + (from - 1) * metrics.line;
    const height = (to - from + 1) * metrics.line;
    ui.light.dataset.kind = lit.kind;
    ui.light.style.top = `${top}px`;
    ui.light.style.height = `${height}px`;
    ui.mark.style.top = `${top}px`;
    ui.mark.style.height = `${height}px`;
    if (lit.kind === "type") {
      ui.caret.dataset.on = "true";
      ui.caret.style.top = `${metrics.top + (to - 1) * metrics.line}px`;
      ui.caret.style.left = `${metrics.left + (drawnText[to - 1] ?? "").length * metrics.char}px`;
    }
  }

  function drawPreviewHead() {
    const now = state();
    const entry = entryOf(now);
    ui.entry.textContent = entry ?? "";
    ui.runButton.disabled = !interactive || !entry;
    let mode = "none";
    let words = "No page yet";
    if (live) {
      const errors = live.lines.filter((line) => line.level === "error").length;
      if (!live.settled && !live.loaded) [mode, words] = ["loading", "Loading"];
      else if (!live.loaded) [mode, words] = ["stuck", "Did not load"];
      else if (errors) [mode, words] = ["error", `${errors} ${errors === 1 ? "error" : "errors"}`];
      else [mode, words] = ["ok", "Loaded"];
    }
    if (behind) [mode, words] = ["behind", "Behind"];
    ui.status.dataset.state = mode;
    ui.status.lastElementChild.textContent = words;
    ui.behindLine.hidden = !behind;
    ui.blank.hidden = Boolean(entry);
    ui.frame.hidden = !entry;
    ui.blank.textContent = now.order.length ? "No page to show. The preview shows index.html." : "The preview shows index.html once it is written.";
  }

  function drawConsole() {
    const errors = consoleShown.filter((line) => line.level === "error").length;
    const count = consoleShown.length;
    ui.consoleCount.textContent = count ? `${count} ${count === 1 ? "line" : "lines"}${errors ? ` · ${errors} ${errors === 1 ? "error" : "errors"}` : ""}` : consoleOver ? "Nothing kept" : "Nothing printed";
    ui.consoleCount.dataset.level = errors ? "error" : "log";
    ui.root.dataset.console = consoleOpen ? "open" : "closed";
    ui.consoleHead.setAttribute("aria-expanded", String(consoleOpen));
    const items = consoleShown.map((line, at) =>
      make("li", "code-console-line", { "data-level": line.level, "data-fresh": String(at >= consoleFresh && consoleFresh >= 0) }, [
        make("span", "code-level", {}, [line.level]),
        make("span", "code-said", {}, [line.text]),
      ]),
    );
    if (consoleOver) items.push(make("li", "code-console-line code-console-over", {}, [make("span", "code-level"), make("span", "code-said", {}, [consoleOver])]));
    ui.consoleLines.replaceChildren(...items);
    ui.consoleLines.scrollTop = ui.consoleLines.scrollHeight;
  }

  function draw() {
    drawFiles();
    drawEditor();
    drawLights();
    drawPreviewHead();
    drawConsole();
  }

  // --- The preview. ---

  /** The report of a load as far as it has got. */
  const reportOf = (load) => ({
    loaded: load.loaded,
    console: load.lines.map((line) => `${line.level}: ${line.text}`),
    ...(load.error ? { error: load.error } : {}),
  });

  /**
   * Loads the project into a new frame and answers with what it reported, once it has loaded and settled.
   *
   * @param {string} [asked] the page to load; the project's own when left out
   * @returns {Promise<Report>}
   */
  function load(asked) {
    clearTimeout(reloadTimer);
    if (live) live.finish();
    const now = state();
    const entry = entryOf(now, asked);
    const built = entry ? bundle(now.files, entry) : null;
    loadedHtml = built ? built.html : "";
    behind = false;
    ui.frame.replaceChildren();
    consoleShown = [];
    consoleFresh = -1;
    consoleOver = "";
    if (!built || !built.html) {
      live = null;
      drawPreviewHead();
      drawConsole();
      return Promise.resolve({ loaded: false, console: [], error: "No page to show: the project has no index.html." });
    }
    const frame = /** @type {HTMLIFrameElement} */ (
      make("iframe", "", {
        // Forms may be pressed so that a page's own submit handler runs; the frame's policy (`form-action 'none'`
        // in bundle.js) still lets no form be sent anywhere.
        sandbox: "allow-scripts allow-forms",
        allow: "camera 'none'; microphone 'none'; display-capture 'none'; geolocation 'none'; autoplay 'none'",
        referrerpolicy: "no-referrer",
        title: `Preview of ${entry}`,
        tabindex: "-1",
      })
    );
    frame.inert = !(interactive || looking);
    frame.srcdoc = built.html;
    return new Promise((resolve) => {
      let settle = 0;
      const current = {
        frame,
        entry,
        map: built.map,
        lines: [],
        more: 0,
        intake: createIntake(),
        loaded: false,
        error: "",
        settled: false,
        finish: () => {
          if (current.settled) return;
          current.settled = true;
          clearTimeout(limit);
          clearTimeout(settle);
          if (!current.loaded && !current.error) current.error = `${entry} did not finish loading in ${TIMES.limit / 1000} seconds: a script may be stuck in a loop.`;
          resolve(reportOf(current));
          if (live === current) drawPreviewHead();
        },
        landed: () => {
          if (current.loaded) return;
          current.loaded = true;
          settle = setTimeout(current.finish, TIMES.settle);
          if (live === current) drawPreviewHead();
        },
      };
      const limit = setTimeout(current.finish, TIMES.limit);
      live = current;
      // The frame says for itself that its page has loaded, whatever the page has posted: the gate may drop the
      // page's own word of it unread.
      frame.addEventListener("load", current.landed);
      ui.frame.append(frame);
      drawPreviewHead();
      drawConsole();
    });
  }

  /** The drawer says that some of what the frame sent was dropped, and which bound it was over: each bound once for a load. */
  function over(words) {
    if (consoleOver.includes(words)) return;
    consoleOver = consoleOver ? `${consoleOver} ${words}` : words;
    consoleShown = live.lines;
    drawConsole();
  }

  /**
   * What the frame in the preview says: a console line, or that it has loaded. Anything else is not for us.
   * No more is read of it than the gate lets through, and no more lines are kept than the console holds.
   */
  function onMessage(event) {
    if (!live || event.source !== live.frame.contentWindow) return;
    if (!live.intake.admit()) return over("The page sent more than the console takes in a second: some of it was dropped.");
    const data = event.data;
    if (live.intake.heavy(data)) return over("The page sent more than the console takes at once: some of it was dropped.");
    if (data && typeof data === "object" && data.workroom === "loaded") {
      live.landed();
      return;
    }
    const line = consoleLine(data, live.map);
    if (!line) return;
    if (live.lines.length >= KEPT) {
      live.more += 1;
      over(`The console keeps ${KEPT} lines of a run: what was printed after them was dropped.`);
      return;
    }
    live.lines.push({ level: line.level, text: line.text });
    if (line.uncaught && !live.error) live.error = line.text;
    consoleShown = live.lines;
    drawConsole();
    drawPreviewHead();
  }

  /**
   * The document the project bundles to now; empty when it has no page to show.
   *
   * @param {string} [asked] the page to bundle from; the project's own when left out
   */
  function built(asked) {
    const now = state();
    const entry = entryOf(now, asked);
    return entry ? bundle(now.files, entry).html : "";
  }

  /** True when the project now bundles to a document the preview does not show. */
  const stale = () => built() !== loadedHtml;

  function sweep(ms) {
    clearTimeout(sweepTimer);
    ui.frame.dataset.sweep = "true";
    sweepTimer = setTimeout(() => (ui.frame.dataset.sweep = "false"), Math.max(400, ms));
  }

  // --- The person's hands. ---

  /**
   * Hands the typing so far to the model as one edit, which says what the file held when the typing began:
   * the model makes it only on that. Made, the typing is the file's. Refused because the file holds
   * something else by now, it is let go and the editor shows the file as it is. Refused for anything else
   * (the file would be too long), it stays in the editor to be put right.
   */
  function commit() {
    clearTimeout(commitTimer);
    if (!draft || !hand) return;
    const { path, text, base } = draft;
    const now = state();
    if (!(path in now.files) || now.files[path] === text) {
      draft = null;
      return;
    }
    committing = true;
    const result = hand({ op: "write", path, content: text, base });
    committing = false;
    const moved = state().files[path] !== base;
    if (result.ok || moved) draft = null;
    say(result.ok ? "" : (result.why ?? result.said).split("\n")[0], !result.ok && moved);
    if (!result.ok && moved) {
      drawEditor();
      drawLights();
    }
  }

  function onInput() {
    const now = state();
    const path = now.front;
    if (!interactive || !path) return;
    draft = { path, text: ui.input.value, base: draft && draft.path === path ? draft.base : now.files[path] };
    drawEditor();
    drawLights();
    clearTimeout(commitTimer);
    commitTimer = setTimeout(commit, TIMES.commit);
    follow();
  }

  /** Types text at the caret, the way the browser would, so its own undo keeps working. */
  function type(text) {
    if (document.execCommand && (text === "" ? document.execCommand("delete") : document.execCommand("insertText", false, text))) return;
    ui.input.setRangeText(text, ui.input.selectionStart, ui.input.selectionEnd, "end");
    onInput();
  }

  function onKey(event) {
    if (!interactive) return;
    const input = ui.input;
    if (event.key === "Tab" && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      if (!event.shiftKey) {
        type("  ");
        return;
      }
      // Shift and Tab take up to two spaces off the head of the caret's line.
      const head = input.value.lastIndexOf("\n", input.selectionStart - 1) + 1;
      const spaces = /^ {1,2}/.exec(input.value.slice(head, head + 2));
      if (!spaces) return;
      const [start, end] = [input.selectionStart, input.selectionEnd];
      input.setSelectionRange(head, head + spaces[0].length);
      type("");
      input.setSelectionRange(Math.max(head, start - spaces[0].length), Math.max(head, end - spaces[0].length));
      return;
    }
    if (event.key === "Enter" && !event.metaKey && !event.ctrlKey && !event.altKey && !event.isComposing) {
      // A new line starts where the line above it does.
      const head = input.value.lastIndexOf("\n", input.selectionStart - 1) + 1;
      const indent = /^[ \t]*/.exec(input.value.slice(head, input.selectionStart))[0];
      if (indent) {
        event.preventDefault();
        type(`\n${indent}`);
      }
      return;
    }
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      runByHand();
    }
    if ((event.key === "s" || event.key === "S") && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      commit();
    }
  }

  /** Keeps the caret in view while the person types: the text box never scrolls, its sheet does. */
  function follow() {
    const input = ui.input;
    const before = input.value.slice(0, input.selectionStart);
    const row = before.split("\n").length - 1;
    const column = before.length - (before.lastIndexOf("\n") + 1);
    const scroll = ui.scroll;
    const top = metrics.top + row * metrics.line;
    if (top < scroll.scrollTop) scroll.scrollTop = Math.max(0, top - metrics.line);
    else if (top + metrics.line * 2 > scroll.scrollTop + scroll.clientHeight) scroll.scrollTop = top + metrics.line * 2 - scroll.clientHeight;
    const gutter = ui.gutter.parentElement.offsetWidth;
    const left = metrics.left + column * metrics.char;
    const room = scroll.clientWidth - gutter;
    if (left < scroll.scrollLeft) scroll.scrollLeft = Math.max(0, left - metrics.char * 4);
    else if (left + metrics.char * 4 > scroll.scrollLeft + room) scroll.scrollLeft = left + metrics.char * 4 - room;
  }

  /** Tells the model which lines the person has selected, so the persona can be told. */
  function onSelect() {
    if (!interactive || !shown || document.activeElement !== ui.input) return;
    const path = state().front;
    const { selectionStart: start, selectionEnd: end, value } = ui.input;
    if (!path || start === end) {
      shown.select(null);
      return;
    }
    const from = value.slice(0, start).split("\n").length;
    const to = value.slice(0, value[end - 1] === "\n" ? end - 1 : end).split("\n").length;
    shown.select(to > from ? `${path}:${from}-${to}` : `${path}:${from}`);
  }

  /** The person's Run: the preview is loaded afresh and what it reported is given to the model as theirs. */
  async function runByHand() {
    if (!interactive) return;
    commit();
    sweep(TIMES.settle);
    away = false;
    const report = await load();
    if (!host || !interactive) return;
    edit({ op: "ran", loaded: report.loaded, console: report.console, error: report.error });
  }

  function dragSplit(event) {
    if (!(interactive || looking) || event.button !== 0) return;
    event.preventDefault();
    const split = ui.split;
    split.setPointerCapture(event.pointerId);
    const startX = event.clientX;
    const startWidth = ui.editor.offsetWidth;
    const room = startWidth + split.nextElementSibling.offsetWidth;
    const move = (moved) => setSplit((startWidth + moved.clientX - startX) / room);
    const done = () => {
      split.removeEventListener("pointermove", move);
      split.removeEventListener("pointerup", done);
      split.removeEventListener("pointercancel", done);
    };
    split.addEventListener("pointermove", move);
    split.addEventListener("pointerup", done);
    split.addEventListener("pointercancel", done);
  }

  /** The editor's share of the room it has with the preview, kept between a quarter and three quarters. */
  function setSplit(share) {
    const kept = Math.min(0.75, Math.max(0.25, share));
    ui.grid.style.setProperty("--code-a", `${Math.round(kept * 1000)}fr`);
    ui.grid.style.setProperty("--code-b", `${1000 - Math.round(kept * 1000)}fr`);
    ui.split.setAttribute("aria-valuenow", String(Math.round(kept * 100)));
  }

  // --- Following the model. ---

  /**
   * Where a caret in typed text stands in the text the typing began from: before what was typed, where it
   * is; after it, as far back as the typing made the text longer.
   */
  function untyped(offset, typed, base) {
    let head = 0;
    while (head < typed.length && head < base.length && typed[head] === base[head]) head += 1;
    return offset <= head ? offset : Math.max(head, offset - (typed.length - base.length));
  }

  /**
   * The file in the editor has left the project under whoever is at it. Under a new name (one path went as
   * one came, holding its text) their caret and scroll go with it to that name. Gone, the editor lets the
   * focus go, so that no key of theirs lands in the file that comes in front instead.
   *
   * @param {import("./model.js").CodeState} now
   * @param {string} held what the file held before it left
   */
  function leave(now, held) {
    const listed = [...ui.list.children].map((item) => item.dataset.path).filter(Boolean);
    const went = listed.filter((path) => !Object.hasOwn(now.files, path));
    const came = now.order.filter((path) => !listed.includes(path));
    if (went.length === 1 && came.length === 1 && now.files[came[0]] === held) {
      const at = (offset) => untyped(offset, ui.input.value, held);
      places.set(came[0], { start: at(ui.input.selectionStart), end: at(ui.input.selectionEnd), top: ui.scroll.scrollTop, left: ui.scroll.scrollLeft });
    } else if (document.activeElement === ui.input) {
      ui.input.blur();
    }
  }

  function onChange(event) {
    const now = state();
    if (draft && now.files[draft.path] === draft.text) draft = null;
    const held = draft && draft.path === drawnPath ? draft.base : drawnText.join("\n");
    // The file the person is typing in holds something else than when they began (she wrote it, another
    // hand did, it is gone): what they typed is not written over it. It is let go, and they are told.
    if (draft && !committing && !(Object.hasOwn(now.files, draft.path) && now.files[draft.path] === draft.base)) {
      clearTimeout(commitTimer);
      say(unwritten(draft.path, !Object.hasOwn(now.files, draft.path)), true);
      draft = null;
    }
    if (drawnPath !== null && !Object.hasOwn(now.files, drawnPath)) leave(now, held);
    for (const path of [...places.keys()]) if (!Object.hasOwn(now.files, path)) places.delete(path);
    if (asking && asking.mode !== "add" && !(asking.path in now.files)) asking = null;
    // A run's report landed: the drawer shows what it reported.
    if (now.run && !now.run.stale && now.run !== seenRun) consoleShown = now.run.console;
    seenRun = now.run;
    // What the preview does about the change: nothing, where the project still comes to the same document.
    const html = built();
    const moved = html !== builtHtml;
    builtHtml = html;
    if (event.aside) away = true;
    if (moved && away && html !== "") {
      // The project holds a change made away from this screen that nobody here has run: no change runs it,
      // hers and a hand's here included. The preview is behind, and says so, until Run is pressed here.
      clearTimeout(reloadTimer);
      behind = html !== loadedHtml;
    } else if (moved) {
      behind = false;
    }
    draw();
    if (moved && !behind) {
      clearTimeout(reloadTimer);
      // With no page left to show there is nothing to run: the frame is taken down at once.
      if (html === "") load();
      else reloadTimer = setTimeout(() => stale() && load(), TIMES.reload);
    }
  }

  // --- The contract. ---

  /** A node's box in the host's own pixels: offsets, never the projected rectangle, so it holds in 3D. */
  function boxOf(node) {
    let x = 0;
    let y = 0;
    for (let at = node; at && at !== ui.root; at = at.offsetParent) {
      x += at.offsetLeft;
      y += at.offsetTop;
      for (let up = at.parentElement; up && up !== at.offsetParent; up = up.parentElement) {
        x -= up.scrollLeft;
        y -= up.scrollTop;
      }
      if (at.offsetParent && at.offsetParent !== ui.root) {
        x -= at.offsetParent.scrollLeft;
        y -= at.offsetParent.scrollTop;
      }
    }
    if (ui.root.offsetParent === host) {
      x += ui.root.offsetLeft;
      y += ui.root.offsetTop;
    }
    return { x, y, w: node.offsetWidth, h: node.offsetHeight };
  }

  /** The box of some lines of the file in front: as wide as their text, and only the part that is in view. */
  function linesBox(from, to) {
    const count = Math.max(1, drawnText.length);
    const first = Math.min(from, count);
    const last = Math.min(Math.max(to, first), count);
    let longest = 2;
    for (let line = first; line <= last; line += 1) longest = Math.max(longest, (drawnText[line - 1] ?? "").length);
    const scroll = ui.scroll;
    const gutter = ui.gutter.parentElement.offsetWidth;
    const left = gutter + metrics.left - scroll.scrollLeft;
    const top = metrics.top + (first - 1) * metrics.line - scroll.scrollTop;
    const x0 = Math.max(gutter, left);
    const x1 = Math.min(scroll.clientWidth, left + longest * metrics.char);
    const y0 = Math.max(0, top);
    const y1 = Math.min(scroll.clientHeight, top + (last - first + 1) * metrics.line);
    if (x1 <= x0 || y1 <= y0) return null;
    const base = boxOf(scroll);
    return { x: base.x + x0, y: base.y + y0, w: x1 - x0, h: y1 - y0 };
  }

  const itemOf = (path) => [...ui.list.children].find((item) => item.dataset.path === path) ?? null;

  function mount(el, model, by) {
    host = el;
    shown = model;
    hand = by;
    el.append(build());
    measure();
    setSplit(0.54);
    cleanup.push(shown.on("change", onChange));
    listen(window, "message", onMessage);
    listen(ui.input, "input", onInput);
    listen(ui.input, "keydown", onKey);
    listen(ui.input, "blur", commit);
    listen(document, "selectionchange", onSelect);
    listen(ui.add, "click", () => ask({ mode: "add" }));
    listen(ui.runButton, "click", runByHand);
    listen(ui.consoleHead, "click", () => {
      consoleOpen = !consoleOpen;
      drawConsole();
    });
    listen(ui.split, "pointerdown", dragSplit);
    listen(ui.split, "keydown", (event) => {
      if (!interactive || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
      event.preventDefault();
      const room = ui.editor.offsetWidth + ui.split.nextElementSibling.offsetWidth;
      setSplit((ui.editor.offsetWidth + (event.key === "ArrowLeft" ? -24 : 24)) / room);
    });
    if (typeof ResizeObserver === "function") {
      const watcher = new ResizeObserver(() => {
        measure();
        drawLights();
      });
      watcher.observe(ui.root);
      cleanup.push(() => watcher.disconnect());
    }
    seenRun = state().run;
    if (seenRun && !seenRun.stale) consoleShown = seenRun.console;
    consoleFresh = -1;
    builtHtml = built();
    draw();
    load();
  }

  function unmount() {
    for (const timer of [commitTimer, lingerTimer, sweepTimer, noticeTimer, reloadTimer]) clearTimeout(timer);
    noticeStays = false;
    if (live) live.finish();
    live = null;
    for (const undo of cleanup) undo();
    cleanup = [];
    if (ui.root) ui.root.remove();
    ui = {};
    host = null;
    shown = null;
    hand = null;
    draft = null;
    lit = null;
    litFile = "";
    asking = null;
    drawnPath = null;
    numbered = 0;
    places.clear();
    loadedHtml = null;
    builtHtml = null;
    behind = false;
    consoleOver = "";
  }

  function locate(ref) {
    if (!host || !shown) return null;
    const place = readRef(ref);
    if (place.what === "preview") return boxOf(ui.frame.hidden ? ui.blank : ui.frame);
    if (place.what === "console") return boxOf(consoleOpen && consoleShown.length ? ui.consoleLines : ui.consoleHead);
    if (!(place.path in state().files)) return null;
    const item = itemOf(place.path);
    if (place.what === "lines" && place.path === drawnPath) return linesBox(place.from, place.to);
    return item ? boxOf(item) : null;
  }

  /** The line of the file in front that a height of the host's own pixels falls on, from 1: less than 1 above the first, and past the last below it. */
  function lineAt(y) {
    return Math.floor((y - boxOf(ui.scroll).y + ui.scroll.scrollTop - metrics.top) / metrics.line) + 1;
  }

  /**
   * The place under a point of the host's own pixels: a file in the list ("app.js"), a line of the file in
   * front ("app.js:12"), that file itself above its first line and below its last, the preview, the console.
   * Null on none: a head, the split, the list below its last file, an editor with no file.
   * @type {NonNullable<InstrumentView["at"]>}
   */
  function refAt(point) {
    if (!host || !shown) return null;
    const holds = (node) => {
      if (!node || node.hidden || !node.offsetWidth) return false;
      const box = boxOf(node);
      return point.x >= box.x && point.x < box.x + box.w && point.y >= box.y && point.y < box.y + box.h;
    };
    if (holds(ui.list)) {
      // Only inside the list's own box: a file the list has scrolled out of sight is under nothing.
      for (const item of ui.list.children) if (item.dataset.path && holds(item)) return item.dataset.path;
      return null;
    }
    if (holds(ui.frame) || holds(ui.blank)) return "preview";
    if (holds(ui.consoleBox)) return "console";
    if (drawnPath === null || !holds(ui.scroll)) return null;
    const line = lineAt(point.y);
    return line >= 1 && line <= Math.max(1, drawnText.length) ? `${drawnPath}:${line}` : drawnPath;
  }

  /**
   * What a box of the host's own pixels holds: the lines of the file in front whose middles lie in it and are
   * in view ("app.js:10-24"); with no line's middle in it, the place at its own middle. A line the editor has
   * scrolled out of sight is in no box, though the box reach over the editor's edge to where it would stand.
   * @type {NonNullable<InstrumentView["over"]>}
   */
  function refOver(box) {
    if (!host || !shown) return null;
    const middle = refAt({ x: box.x + box.w / 2, y: box.y + box.h / 2 });
    if (drawnPath === null || !middle || !middle.startsWith(`${drawnPath}:`)) return middle;
    // The box as far as the editor shows lines: between its upper edge and its lower one.
    const pane = boxOf(ui.scroll).y;
    const top = Math.max(box.y, pane);
    const bottom = Math.min(box.y + box.h, pane + ui.scroll.clientHeight);
    // A line is in the box when its middle is: the first whose middle is under the box's upper edge, the last whose middle is over its lower one.
    const first = lineAt(top + metrics.line / 2);
    const last = lineAt(bottom - metrics.line / 2);
    if (last < first) return middle;
    const count = Math.max(1, drawnText.length);
    const from = Math.min(count, Math.max(1, first));
    const to = Math.min(count, Math.max(from, last));
    return to > from ? `${drawnPath}:${from}-${to}` : `${drawnPath}:${from}`;
  }

  function reveal(ref) {
    if (!host || !shown) return;
    const place = readRef(ref);
    if (place.what === "console") {
      consoleOpen = true;
      drawConsole();
      return;
    }
    if (place.what === "preview") return;
    const item = itemOf(place.path);
    if (item) {
      const list = ui.list;
      if (item.offsetTop < list.scrollTop) list.scrollTop = item.offsetTop;
      else if (item.offsetTop + item.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = item.offsetTop + item.offsetHeight - list.clientHeight;
    }
    if (place.what !== "lines" || place.path !== drawnPath) return;
    const scroll = ui.scroll;
    const top = metrics.top + (place.from - 1) * metrics.line;
    const bottom = metrics.top + Math.min(place.to, drawnText.length) * metrics.line;
    const margin = metrics.line * 3;
    if (top - metrics.line < scroll.scrollTop) scroll.scrollTop = Math.max(0, top - margin);
    else if (bottom + metrics.line > scroll.scrollTop + scroll.clientHeight) scroll.scrollTop = Math.min(top - margin, bottom + margin - scroll.clientHeight);
    // Lines are shown from their first column: a long line's tail matters less than where it starts.
    scroll.scrollLeft = 0;
  }

  function setInteractive(on) {
    interactive = Boolean(on);
    if (!host) return;
    if (!interactive) {
      commit();
      // Typing that could not be handed over is not the file's: the editor shows the file as it is, and the
      // line that says why it was not taken stays.
      const refused = draft !== null;
      draft = null;
      asking = null;
      if (!refused) say("");
      if (ui.root.contains(document.activeElement)) /** @type {HTMLElement} */ (document.activeElement).blur();
    }
    ui.root.dataset.interactive = String(interactive);
    ui.root.dataset.looking = String(looking);
    // Where it may be neither edited nor looked round, the whole view is set aside: no focus, no presses, no keys.
    ui.root.inert = !(interactive || looking);
    ui.input.readOnly = !interactive;
    ui.input.tabIndex = interactive ? 0 : -1;
    ui.split.tabIndex = interactive || looking ? 0 : -1;
    ui.consoleHead.disabled = !(interactive || looking);
    if (live) live.frame.inert = !(interactive || looking);
    drawFiles();
    drawEditor();
    drawLights();
    drawPreviewHead();
  }

  function setLooking(on) {
    looking = Boolean(on);
    if (host) setInteractive(interactive);
  }

  function perform(beat, ms) {
    if (!host || !shown) return;
    clearTimeout(lingerTimer);
    for (const row of ui.ink.querySelectorAll('[data-fresh="true"]')) row.removeAttribute("data-fresh");
    if (!beat) {
      // She lets go: her light stays a moment, and the preview catches up with what she wrote.
      lingerTimer = setTimeout(() => {
        lit = null;
        litFile = "";
        drawLights();
        if (consoleFresh !== -1) {
          consoleFresh = -1;
          drawConsole();
        }
      }, TIMES.linger);
      ui.caret.dataset.on = "false";
      if (!behind && stale()) load();
      return;
    }
    const place = readRef(beat.ref);
    if (beat.kind === "reload") {
      // What she just wrote stays lit while the preview takes it in; her caret has left it.
      if (lit) lit = { ...lit, kind: lit.kind === "type" ? "held" : lit.kind };
      drawLights();
      sweep(ms);
      if (!behind && stale()) load();
      return;
    }
    if (place.what === "console" || place.what === "preview") {
      lit = null;
      litFile = "";
      drawLights();
      if (place.what === "console") {
        if (!looking) consoleOpen = true;
        consoleFresh = 0;
        drawConsole();
      } else {
        sweep(ms);
      }
      return;
    }
    litFile = place.path;
    lit = place.what === "lines" ? { path: place.path, from: place.from, to: place.to, kind: beat.kind === "aim" || beat.kind === "scan" ? "aim" : "type" } : null;
    if (!looking) reveal(beat.ref);
    drawLights();
    if (lit && lit.kind === "type" && lit.path === drawnPath && !still()) {
      const took = Math.round(Math.min(Math.max(ms, 60), 600));
      ui.root.style.setProperty("--code-ms", `${took}ms`);
      // Her caret runs along the line as it is uncovered.
      const end = ui.caret.style.left;
      ui.caret.style.transition = "none";
      ui.caret.style.left = `${metrics.left}px`;
      void ui.caret.offsetWidth;
      ui.caret.style.transition = `left ${took}ms linear`;
      ui.caret.style.left = end;
      for (let line = lit.from; line <= Math.min(lit.to, lit.from + 39); line += 1) {
        const row = ui.ink.children[line - 1];
        if (!row) continue;
        row.style.setProperty("--code-chars", String(Math.max(1, (drawnText[line - 1] ?? "").length)));
        row.dataset.fresh = "true";
      }
    }
  }

  return {
    mount,
    unmount,
    locate,
    at: refAt,
    over: refOver,
    reveal,
    setInteractive,
    setLooking,
    perform,

    /**
     * Loads the shown project into a new frame and answers with what it reported: whether it loaded, each
     * console line as "level: text", and the first error with its file and line. It answers 600 ms after
     * the frame loads, and after 2.5 seconds at most. While the preview is behind a change made away from
     * this screen, or the page asked for is not the document loaded and such a change has not been run here,
     * it runs nothing and answers `behind: true`. Never rejects.
     */
    run(entry) {
      if (!host || !shown) return Promise.resolve({ loaded: false, console: [], error: "The preview is not open." });
      const asked = typeof entry === "string" && entry.trim() ? entry.trim() : undefined;
      // What a device changed is run by a press of Run at this screen, and by nothing else: nothing is run,
      // and the answer says so. A page of the project the preview does not show is no way round that: until
      // Run is pressed here, a run loads only the document that is loaded already.
      if (behind || (away && built(asked) !== loadedHtml)) return Promise.resolve({ loaded: false, console: [], behind: true });
      sweep(TIMES.settle);
      return load(asked);
    },
  };
}
