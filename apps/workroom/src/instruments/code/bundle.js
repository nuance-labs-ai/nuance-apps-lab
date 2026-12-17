/**
 * The code project as one document for the preview. Pure: text in, text out.
 *
 * The persona's worker writes this code and the person edits it, so it runs as
 * untrusted: in a sandboxed frame that may run scripts and press its own
 * forms, with no origin of its own, behind a policy that lets it load and
 * send nothing, with the browser's ways
 * round that policy locked before any of its scripts run. A small script tells
 * the page what the document printed and whether it loaded, by message:
 *
 *   {workroom: "console", level, text, line?, uncaught?}   `line` is a line of this document
 *   {workroom: "loaded"}
 *
 * What the document posts is untrusted too, and it may post as much and as fast as it likes: the page reads
 * no more of it than `TAKES` allows (`createIntake`).
 */

/** Inline script and style and data: images only. No network, no frames, no forms. */
export const POLICY = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "font-src data:",
  "media-src data: blob:",
  "connect-src 'none'",
  "frame-src 'none'",
  "child-src 'none'",
  "object-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join("; ");

/**
 * Runs before any of the project's scripts. A policy does not stop WebRTC in every browser, so its
 * constructors are locked away. A nested frame would get fresh ones, so the document can make none:
 * `createElement` refuses frame-like tags, any that markup inserts is removed as it arrives, and a script
 * may make no shadow root (which the watcher cannot see into) and parse no markup outside the document.
 */
const GUARDS = `<script>(() => {
for (const n of Object.getOwnPropertyNames(window)) if (/^(webkit)?RTC/.test(n)) Object.defineProperty(window, n, { value: undefined, writable: false, configurable: false });
for (const n of ["speechSynthesis", "SpeechSynthesisUtterance", "webkitSpeechRecognition", "SpeechRecognition"]) if (n in window) Object.defineProperty(window, n, { value: undefined, writable: false, configurable: false });
const framed = /^(iframe|frame|frameset|object|embed|portal|fencedframe)$/i;
for (const name of ["createElement", "createElementNS"]) {
  const make = Document.prototype[name];
  Object.defineProperty(Document.prototype, name, { configurable: false, writable: false, value: function (...a) {
    const tag = String(a[name === "createElement" ? 0 : 1] ?? "").split(":").pop();
    if (framed.test(tag)) throw new DOMException("no frames in the preview", "NotAllowedError");
    return make.apply(this, a);
  } });
}
const refuse = () => { throw new DOMException("not in the preview", "NotAllowedError"); };
for (const [proto, name] of [[Element.prototype, "attachShadow"], [Element.prototype, "setHTMLUnsafe"], [ShadowRoot.prototype, "setHTMLUnsafe"], [Document, "parseHTMLUnsafe"], [Document.prototype, "write"], [Document.prototype, "writeln"]]) {
  if (name in proto) Object.defineProperty(proto, name, { configurable: false, writable: false, value: refuse });
}
const remove = Element.prototype.remove;
const query = Element.prototype.querySelectorAll;
const localName = Object.getOwnPropertyDescriptor(Element.prototype, "localName").get;
const nodeType = Object.getOwnPropertyDescriptor(Node.prototype, "nodeType").get;
const test = RegExp.prototype.test;
const attribute = Element.prototype.getAttribute;
const hinted = /(^|\s)(prerender|prefetch|preconnect|dns-prefetch|preload|modulepreload|next)(\s|$)/i;
const hints = (node) => test.call(hinted, String(attribute.call(node, "rel") ?? ""));
const isElement = (node) => nodeType.call(node) === 1;
for (const [proto, name] of [[Element.prototype, "remove"], [Element.prototype, "querySelectorAll"], [Node.prototype, "removeChild"]]) {
  Object.defineProperty(proto, name, { configurable: false, writable: false, value: proto[name] });
}
Object.defineProperty(Element.prototype, "localName", { configurable: false, get: localName });
const Watcher = MutationObserver;
new Watcher((records) => { for (let i = 0; i < records.length; i++) { const added = records[i].addedNodes; for (let j = 0; j < added.length; j++) {
  const node = added[j];
  if (!isElement(node)) continue;
  if (test.call(framed, localName.call(node)) || (localName.call(node) === "link" && hints(node))) remove.call(node);
  const inner = query.call(node, "iframe,frame,frameset,object,embed,portal,fencedframe");
  for (let k = 0; k < inner.length; k++) remove.call(inner[k]);
  const links = query.call(node, "link");
  for (let k = 0; k < links.length; k++) if (hints(links[k])) remove.call(links[k]);
} } }).observe(document, { childList: true, subtree: true });
})();</script>`;

/**
 * The console bridge. It takes its tools before the project's scripts can replace them, so what reaches
 * the page is what the document really printed.
 */
const BRIDGE = `<script>(() => {
const send = parent.postMessage.bind(parent);
const json = JSON.stringify;
const post = (data) => { try { send(data, "*"); } catch (error) {} };
const show = (value) => {
  if (typeof value === "string") return value;
  if (value instanceof Error) return value.name + ": " + value.message;
  if (typeof value === "function") return "function " + (value.name || "");
  try { const text = json(value); return text === undefined ? String(value) : text; } catch (error) { return String(value); }
};
const line = (parts) => { let text = ""; for (let i = 0; i < parts.length; i++) text += (i ? " " : "") + show(parts[i]); return text.slice(0, 400); };
for (const level of ["log", "info", "warn", "error", "debug"]) {
  const real = console[level];
  console[level] = function () { post({ workroom: "console", level: level === "debug" ? "log" : level, text: line(arguments) }); return real.apply(console, arguments); };
}
addEventListener("error", (event) => {
  if (event.target && event.target !== window) {
    post({ workroom: "console", level: "error", text: "could not load " + String(event.target.getAttribute("src") || event.target.getAttribute("href") || event.target.localName).slice(0, 120) });
    return;
  }
  post({ workroom: "console", level: "error", uncaught: true, text: String(event.message).replace(/^Uncaught /, "").slice(0, 400), line: event.lineno });
}, true);
addEventListener("unhandledrejection", (event) => post({ workroom: "console", level: "error", uncaught: true, text: "a promise was rejected: " + show(event.reason).slice(0, 380) }));
addEventListener("securitypolicyviolation", (event) => post({ workroom: "console", level: "warn", text: "blocked: the preview has no network (" + String(event.violatedDirective) + " " + String(event.blockedURI).slice(0, 120) + ")" }));
addEventListener("load", () => post({ workroom: "loaded" }));
})();</script>`;

const HEAD = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY}"><meta name="referrer" content="no-referrer">${GUARDS}${BRIDGE}`;

/**
 * The link relations that make a browser reach an address before anything asks for it. A relation written
 * with a character reference (`&`) is taken for one of them: a browser reads it as the word it stands for.
 */
const HINTS = /(^|\s)(prerender|prefetch|preconnect|dns-prefetch|preload|modulepreload|next)(\s|$)|&/i;
/**
 * Comments, style blocks, script blocks and links of a page, each whole. A link's tag ends where a browser
 * ends it: a `>` inside a quoted value is part of the value.
 */
const PARTS = /<!--[\s\S]*?-->|<style\b[^>]*>[\s\S]*?<\/style\s*>|(<script\b[^>]*>)[\s\S]*?<\/script\s*>|<link\b(?:[^>=]|=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]*))*>/gi;

/** An attribute's value in a tag's text, or null. A name begins after a space, a quote or a slash, as a browser reads it. */
function attribute(tag, name) {
  const match = new RegExp(`(?:^|[\\s"'/])${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i").exec(tag);
  return match ? (match[1] ?? match[2] ?? match[3] ?? "") : null;
}

/** A link's target as a path of the project, or null when it points outside it. */
function projectPath(target) {
  const value = String(target).trim();
  if (!value || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(value)) return null;
  return value.replace(/[?#].*$/, "").replace(/^\.\//, "").replace(/^\//, "");
}

const newlines = (text) => {
  let count = 0;
  for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", at + 1)) count += 1;
  return count;
};

/**
 * @typedef {object} Segment a run of the document's lines that came from one file
 * @property {number} from its first line in the document, counting from 1
 * @property {number} count how many lines
 * @property {string} path the file
 * @property {number} line the file's line that `from` is
 * @property {number} [last] for a file put in whole: its last line, which the line that closes its block counts as
 *
 * @typedef {object} Bundle
 * @property {string} html the document, for the frame's `srcdoc`; empty when there is no page to show
 * @property {string | null} entry the page it shows
 * @property {Segment[]} map where each file's lines are in the document
 * @property {string[]} missing files the page links that the project does not have
 */

/**
 * One document from the project's files: the policy, the guards and the console bridge, then the entry
 * page with each stylesheet link and script source it names replaced by that file's text.
 *
 * @param {Record<string, string>} files each file's text, by path
 * @param {string} [entry] the page to show; index.html if left out
 * @returns {Bundle}
 */
export function bundle(files, entry = "index.html") {
  if (!files || typeof files[entry] !== "string") return { html: "", entry: null, map: [], missing: [] };
  /** @type {Segment[]} */
  const map = [];
  /** @type {string[]} */
  const missing = [];
  let html = "";
  let at = 1;
  const emit = (text, path, line) => {
    if (path && text !== "") map.push({ from: at, count: newlines(text) + 1, path, line });
    html += text;
    at += newlines(text);
  };
  // A file put in whole, on lines of its own between the tags that hold it. A script that ends too soon is
  // reported on the line of its closing tag, so that line is the file's too.
  const inline = (opening, text, path, close) => {
    emit(`${opening}\n`);
    const lines = newlines(text) + 1;
    map.push({ from: at, count: lines + 1, path, line: 1, last: Math.max(1, text.endsWith("\n") ? lines - 1 : lines) });
    html += `${text}\n${close}`;
    at += lines;
  };
  const absent = (path) => {
    if (!missing.includes(path)) missing.push(path);
    emit(`<script>console.warn(${JSON.stringify(`${path} is not in the project: it was left out`)})</script>`);
  };

  emit(HEAD);
  // The doctype is already written; the page's own would come too late to count.
  const page = files[entry].replace(/\r\n?/g, "\n").replace(/^(\s*)<!doctype[^>]*>/i, "$1");
  let from = 0;
  let line = 1;
  const upTo = (end) => {
    const text = page.slice(from, end);
    emit(text, entry, line);
    line += newlines(text);
    from = end;
  };
  for (const match of page.matchAll(PARTS)) {
    const whole = match[0];
    const open = match[1];
    const isLink = /^<link\b/i.test(whole);
    // A link that asks the browser to reach an address ahead of time is no part of a page that stays in its
    // frame: it is left out. (One a script adds later is taken off as it is added, which is not as sure.)
    if (isLink && HINTS.test(attribute(whole, "rel") ?? "")) {
      upTo(match.index);
      line += newlines(whole);
      from = match.index + whole.length;
      continue;
    }
    const target = open ? attribute(open, "src") : isLink && /stylesheet/i.test(attribute(whole, "rel") ?? "") ? attribute(whole, "href") : null;
    const path = target === null ? null : projectPath(target);
    if (path === null) continue;
    upTo(match.index);
    if (typeof files[path] !== "string") {
      absent(path);
    } else if (open) {
      const kind = attribute(open, "type");
      inline(kind ? `<script type="${kind.replace(/"/g, "")}">` : "<script>", files[path].replace(/\r\n?/g, "\n").replace(/<\/(script)/gi, "<\\/$1"), path, "</script>");
    } else {
      inline("<style>", files[path].replace(/\r\n?/g, "\n").replace(/<\/(style)/gi, "<\\/$1"), path, "</style>");
    }
    line += newlines(whole);
    from = match.index + whole.length;
  }
  upTo(page.length);
  return { html, entry, map, missing };
}

/**
 * The file and line a line of the document came from, or null for a line of the page's own furniture.
 *
 * @param {Segment[]} map
 * @param {number} line a line of the document, counting from 1
 * @returns {{path: string, line: number} | null}
 */
export function sourceOf(map, line) {
  if (!Number.isInteger(line) || line < 1) return null;
  // A line shared by the end of a whole file and the page's text after it is the file's.
  let found = null;
  for (const segment of map) {
    if (line < segment.from || line >= segment.from + segment.count) continue;
    if (segment.last) return { path: segment.path, line: Math.min(segment.last, segment.line + line - segment.from) };
    found = { path: segment.path, line: segment.line + line - segment.from };
  }
  return found;
}

/** What the page takes from the frame in the preview. */
export const TAKES = Object.freeze({
  /** Messages read in any one second. The rest of that second's are dropped unread. */
  rate: 1000,
  /** Characters in one message's text. The bridge cuts a line at 400: a longer one did not come from it. */
  text: 1000,
  /** Fields in one message. The bridge sends five at the most. */
  fields: 8,
});

/**
 * Whether a message is more than a console line can be: a text longer than a line, or anything that is not
 * a few plain fields of text, numbers and yes-or-no. Where the weight lies does not matter: in any field
 * of it, it is weight the page would have to read.
 */
function weighty(data) {
  if (typeof data === "string") return data.length > TAKES.text;
  if (!data || typeof data !== "object") return false;
  if (Object.getPrototypeOf(data) !== Object.prototype) return true;
  const fields = Object.values(data);
  if (fields.length > TAKES.fields) return true;
  return fields.some((field) => (typeof field === "string" ? field.length > TAKES.text : field !== null && typeof field === "object"));
}

/**
 * The gate on what the frame in the preview posts. A message is read only when `admit()` says so, so one
 * that is dropped costs the page nothing but the asking. A message too large to be a console line (`heavy`)
 * shuts the gate for the rest of its second: whatever sends such is not listened to at its own pace.
 *
 * @param {() => number} [now] the time, in milliseconds
 * @returns {{admit: () => boolean, heavy: (data: unknown) => boolean}}
 *   `admit`: whether the next message may be read; `heavy`: whether a message that was read is too large
 */
export function createIntake(now = () => performance.now()) {
  let since = -Infinity;
  let read = 0;
  return {
    admit() {
      const at = now();
      if (at - since >= 1000 || at < since) {
        since = at;
        read = 0;
      }
      if (read >= TAKES.rate) return false;
      read += 1;
      return true;
    },
    heavy(data) {
      if (!weighty(data)) return false;
      read = TAKES.rate;
      return true;
    },
  };
}

/**
 * A message from the preview as a console line, or null when it is not one. The text is data: it is cut,
 * never run, and an error's place is given as the file and line it came from.
 *
 * @param {unknown} data what the frame posted
 * @param {Segment[]} map
 * @returns {{level: "log" | "info" | "warn" | "error", text: string, uncaught: boolean} | null}
 */
export function consoleLine(data, map) {
  if (!data || typeof data !== "object" || data.workroom !== "console") return null;
  const level = ["log", "info", "warn", "error"].includes(data.level) ? data.level : "log";
  let text = String(data.text ?? "").replace(/\s+/g, " ").trim();
  const place = sourceOf(map, data.line);
  if (place) text = `${place.path} line ${place.line}: ${text}`;
  if (text.length > 300) text = `${text.slice(0, 299)}…`;
  return { level, text, uncaught: data.uncaught === true };
}
