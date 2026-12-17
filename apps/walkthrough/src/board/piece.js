/**
 * What the model puts on the board beside walkthroughs: a drawing, a page,
 * notes or code, and each of them while it is still being made. (A
 * walkthrough that is being made is shown by the place, as a finished one
 * is.) This module
 * keeps them, draws each in a panel of its own for the board's surface, and
 * runs the tools on the board's bottom edge (the versions, the source, Copy
 * and Download) for the one that is in front.
 *
 * A page or a drawing runs in a sandboxed frame (`../frame.js`); notes are
 * set as prose; code, and the source of anything, is shown as numbered lines.
 * What is still being made is added to as it comes, so the person's place in
 * it holds.
 *
 * A drawing stands in a pane of its own, which the person can draw larger and
 * move about in (`zoom.js`). Its frame is laid out at the pane's size at
 * every zoom, so its document never changes, and is drawn larger from
 * outside; it takes no pointer, and is told of a press. A page is left as it
 * is.
 *
 * A frame cannot open a web address, and says when a link in it was pressed.
 * Its word alone opens nothing: whatever the model wrote can say it. The
 * page opens the address at once only for a press it saw itself, the one it
 * passed to a drawing's frame a moment before. Any other link stands on a
 * line of its own over the tools, which names where it leads, and the press
 * on that line's button opens it.
 */
import { copyText } from "../clipboard.js";
import { documentFor, fileNameFor } from "../frame.js";
import { markdown } from "../markdown.js";
import { drawnBy } from "../pagescale.js";
import { INDENT_MAX, coloured, indented } from "../syntax.js";
import { createZoom } from "./zoom.js";

/**
 * @typedef {{id: string, title: string, kind: string, language: string, versions: string[], at: number, source: boolean}} Piece
 *   something finished: `at` is the version on screen, `source` whether its source shows in its place
 * @typedef {{call: string, id: string, title: string, kind: string, language: string, content: string}} Draft
 *   something on its way: one of the four kinds, once it is known, with the `content` written so far
 */

/** What each kind is called, where one word says it. */
const KINDS = { svg: "Drawing", html: "Page", markdown: "Notes", code: "Code" };
/** What the model is doing while it makes each kind. */
const MAKING = { svg: "Drawing", html: "Building", markdown: "Writing", code: "Writing" };
/** The kinds that are shown in a frame, and whose draft is their code, not yet what they will look like. */
const FRAMED = ["svg", "html"];
/** How close to its end a draft's scroll has to be for it to follow what is added, in pixels. */
const FOLLOW_PX = 80;
/** How long Copy says that it copied, and how long the line beside the tools says that it could not. */
const SAID_MS = 1_500;
/** Under this width a board has no room for a drawing's size among its tools: the control floats over the drawing's corner. */
const NARROW = 600;
/**
 * A pane this narrow or narrower first shows a drawing at its own size, a unit of it to a px, so that its
 * words can be read: where that is larger than it stands, by this much or more; from its own top left corner,
 * with this much of the sheet around it.
 */
const OWN_SIZE = { under: 480, from: 1.05, around: 8 };
/** How long after a press was passed to a drawing's frame a link the frame says was pressed is that press's own. */
const PRESS_MS = 1_000;

/**
 * Where a link leads, for the line that offers it: the site, as its address names it.
 *
 * @param {unknown} href what a frame said was pressed
 * @returns {{href: string, site: string}|null} `null` for what is no web address
 */
export function linkOf(href) {
  if (typeof href !== "string" || !/^https?:\/\//i.test(href)) return null;
  try {
    const { host } = new URL(href);
    return host ? { href, site: host } : null;
  } catch {
    return null;
  }
}

const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/**
 * What the tab of a finished piece says.
 *
 * @param {Piece} piece
 * @returns {{title: string, note: string}}
 */
export const pieceTab = (piece) => ({ title: piece.title, note: KINDS[piece.kind] ?? "" });

/**
 * What the tab of something still being made says.
 *
 * @param {Draft} draft
 * @returns {{title: string, note: string}}
 */
export function draftTab(draft) {
  return { title: draft.title || KINDS[draft.kind] || "For the board", note: draft.kind === "svg" ? "Being drawn…" : "Being written…" };
}

/**
 * The sentence over something still being made.
 *
 * @param {Draft} draft
 * @returns {string}
 */
export function draftLine(draft) {
  return `${MAKING[draft.kind] ?? "Making"} ${draft.title ? `“${draft.title}”` : "something for the board"}…`;
}

/** What the row over a piece's code, or over its source, calls it. */
function sourceName(piece) {
  if (piece.kind !== "code") return "Source";
  const language = piece.language.trim();
  return language ? language[0].toUpperCase() + language.slice(1) : "Code";
}

/**
 * Text as numbered lines that can be added to. A line too long for its panel wraps, and hangs under its own
 * start; its indent is set apart (`indented` in `../syntax.js`), so its first row is never left empty.
 *
 * @param {string} [name] a file name that says how to colour the text, for text that is whole; without one
 *   the text is plain and may come in parts
 * @returns {{node: HTMLElement, add: (text: string) => void}} `add` continues the last line with `text` and
 *   starts a line at each line break in it
 */
function numbered(name) {
  const node = make("pre", "listing");
  const code = make("code");
  node.append(code);
  /**
   * The last line of text that comes in parts: its row, the element that sets its indent apart, and the two
   * text nodes, the indent's and the one after it, that what comes next is added to.
   */
  let last = null;

  function line() {
    const row = make("span", "src-ln");
    const number = make("span", "src-no", String(code.childElementCount + 1));
    number.setAttribute("aria-hidden", "true");
    const text = make("span", "src-tx");
    row.append(number, text);
    code.append(row);
    return text;
  }
  /**
   * Say how far a line is indented, in columns (a tab is two), so that its wrapped part hangs under its own
   * start.
   *
   * @returns {number} the columns
   */
  function hang(text, of) {
    const lead = /^[ \t]*/.exec(of)[0];
    const columns = lead.length + (lead.split("\t").length - 1);
    text.parentElement.style.setProperty("--indent", String(columns));
    return columns;
  }

  return {
    node,
    add(text) {
      if (name) {
        for (const runs of coloured(text, name)) {
          const into = line();
          hang(into, runs.map(([, part]) => part).join(""));
          for (const [kind, part] of indented(runs)) into.append(kind ? make("span", kind, part) : part);
          // An empty line keeps its height, and its place in what is copied.
          if (runs.length === 0) into.append(make("br"));
        }
        return;
      }
      for (const [at, part] of text.split("\n").entries()) {
        if (at > 0 || !last) {
          last = { row: line(), apart: make("span"), indent: document.createTextNode(""), text: document.createTextNode("") };
          last.apart.append(last.indent);
          last.row.append(last.apart, last.text);
        }
        // The spaces and tabs a line starts with are its indent for as long as nothing else has come.
        const more = last.text.data === "" ? /^[ \t]*/.exec(part)[0] : "";
        last.indent.appendData(more);
        last.text.appendData(part.slice(more.length));
        last.apart.className = hang(last.row, last.indent.data) <= INDENT_MAX ? "indent" : "";
      }
    },
  };
}

/** Notes as prose. `markdown` escapes its input and writes only its own tags. */
function prose(content) {
  const article = make("article", "prose");
  article.innerHTML = markdown(content);
  // A link in notes opens a new tab, and says so.
  for (const link of article.querySelectorAll('a[target="_blank"]')) link.append(make("span", "visually-hidden", " (opens in a new tab)"));
  return article;
}

/**
 * Finished notes: a code sample is coloured where its fence names a language, and whatever in the notes scrolls
 * sideways is a place the keyboard can reach and scroll.
 */
function finishedProse(content) {
  const article = prose(content);
  for (const sample of article.querySelectorAll("pre[data-language]")) {
    const code = sample.firstElementChild;
    const runs = coloured(code.textContent, fileNameFor({ id: "sample", kind: "code", language: sample.dataset.language }));
    code.replaceChildren(...runs.flatMap((line, at) => [...(at > 0 ? ["\n"] : []), ...line.map(([kind, part]) => (kind ? make("span", kind, part) : part))]));
  }
  const scrollers = [...article.querySelectorAll("pre, .table")];
  new ResizeObserver(() => {
    for (const scroller of scrollers) {
      if (scroller.scrollWidth > scroller.clientWidth) {
        scroller.tabIndex = 0;
        scroller.setAttribute("role", "region");
        scroller.setAttribute("aria-label", scroller.matches("pre") ? "Code sample" : "Table");
      } else {
        for (const name of ["tabindex", "role", "aria-label"]) scroller.removeAttribute(name);
      }
    }
  }).observe(article);
  return article;
}

/**
 * @param {object} options
 * @param {object} options.el the tools on the board's bottom edge
 * @param {HTMLElement} options.el.tools the bar that holds them, shown while a piece is in front
 * @param {HTMLElement} options.el.versions the stepper, shown when the piece has more than one version
 * @param {HTMLElement} options.el.versionLabel
 * @param {HTMLButtonElement} options.el.older
 * @param {HTMLButtonElement} options.el.newer
 * @param {HTMLButtonElement} options.el.mode shows the piece's source in its place
 * @param {HTMLButtonElement} options.el.copy
 * @param {HTMLButtonElement} options.el.save
 * @param {Window} options.page where a piece's frame posts what happened inside it
 * @param {(text: string) => void} options.say tells assistive technology what a press did
 * @param {() => void} options.onFileOver a file is being dragged over a piece's frame, where the page cannot
 *   hear it
 * @param {() => void} options.onFileMissed a file was let go inside a piece's frame, and was not taken
 * @returns {{open: (call: string) => void, draft: (event: object) => boolean,
 *   drop: (call: string) => void, put: (event: object) => Piece, panel: (key: string) => HTMLElement|null,
 *   tab: (key: string) => {title: string, note: string}|null, front: (key: string|null) => void,
 *   has: (id: string) => boolean, titles: () => string[], clear: () => void}}
 *   `open` starts a draft under the id of the call that makes it; `draft` takes one of the brain's `draft`
 *   events (a name, a kind, the next part of the content) and answers whether what the draft's tab says
 *   changed; `drop` ends a draft, finished or not; `put` takes a
 *   finished piece, new or the next version of one the board has; `panel` is the element of the piece or the
 *   draft under a tab's key (`piece:<id>`, `draft:<call>`), for the board's surface; `tab` is what that tab
 *   says; `front` says which tab is in front (`null` for none of these), so its tools show; `has` is whether
 *   there is a piece of that id; `titles` are the finished pieces' titles, oldest first; `clear` forgets all
 */
export function createPieces({ el, page, say, onFileOver, onFileMissed }) {
  /** @type {Map<string, Piece & {panel: HTMLElement}>} */
  const pieces = new Map();
  /** @type {Map<string, Draft & {panel: HTMLElement, write: () => void, frame: number, following: boolean}>} */
  const drafts = new Map();
  /** The piece in front, whose tools show; `null` when something else is. */
  let shown = null;

  const pieceOf = (key) => (key?.startsWith("piece:") ? pieces.get(key.slice(6)) : undefined);
  const draftOf = (key) => (key?.startsWith("draft:") ? drafts.get(key.slice(6)) : undefined);

  // ───────────── a finished piece ─────────────

  /** Draw `piece` in its panel, at the version it is on, as itself or as its source. */
  function render(piece) {
    const content = piece.versions[piece.at];
    const panel = piece.panel;
    for (const name of ["tabindex", "role", "aria-label"]) panel.removeAttribute(name);
    if (!piece.source && FRAMED.includes(piece.kind)) {
      const frame = make("iframe", "piece");
      frame.setAttribute("sandbox", "allow-scripts");
      frame.setAttribute("referrerpolicy", "no-referrer");
      frame.title = piece.title;
      // What it holds, for the stylesheet: a drawing has a sheet of its own (`../frame.js`), a page does not.
      frame.dataset.kind = piece.kind;
      frame.srcdoc = documentFor(piece.kind, content);
      panel.dataset.view = "frame";
      if (piece.kind !== "svg") return void panel.replaceChildren(frame);
      // A drawing stands in a pane of its own, which the person can draw larger and move about in.
      piece.pane ??= framed(piece);
      piece.pane.hold(frame);
      panel.replaceChildren(piece.pane.node);
      piece.pane.back();
      return;
    }
    // Text scrolls in its panel, so the panel is a place the keyboard can reach and scroll.
    panel.tabIndex = 0;
    panel.setAttribute("role", "group");
    if (!piece.source && piece.kind === "markdown") {
      panel.dataset.view = "prose";
      panel.setAttribute("aria-label", piece.title);
      panel.replaceChildren(finishedProse(content));
    } else {
      const text = numbered(fileNameFor(piece));
      text.add(content);
      panel.dataset.view = "source";
      panel.setAttribute("aria-label", piece.kind === "code" ? piece.title : `Source of ${piece.title}`);
      panel.replaceChildren(make("p", "panel-head", sourceName(piece)), text.node);
    }
    panel.scrollTop = 0;
  }

  // ───────────── a drawing in its pane ─────────────

  /**
   * The pane a drawing's frame stands in, with the drawing's own zoom. The frame is laid out at the pane's
   * size whatever the zoom and drawn larger by a transform (piece.css reads `--zoom`), so its document is the
   * same at every zoom. It takes no pointer: a press, a drag and a pinch are the pane's, and a press that was
   * no drag is told to the frame's document, which presses what is there.
   *
   * The zoom is the version's: another version is shown at the board's own size, and the same one comes back
   * from its source as the person left it.
   */
  function framed(piece) {
    const node = make("div", "piece-pane");
    node.tabIndex = 0;
    node.setAttribute("role", "group");
    const world = make("div", "piece-world");
    node.append(world);
    let frame = null;
    /**
     * The version the pane holds; whether that version has been given the size it first shows at, and the
     * zoom at which a unit of it is a px; and where the pane was scrolled when it last had a size.
     */
    let version = -1;
    let begun = false;
    let ownSize = 0;
    let scroll = [0, 0];
    /** The frame a press was last passed to, and when: a link that frame then says was pressed is a press the page saw. */
    let passed = { frame: null, at: -Infinity };
    node.addEventListener(
      "scroll",
      () => {
        if (node.clientWidth > 0) scroll = [node.scrollLeft, node.scrollTop];
      },
      { passive: true },
    );
    const zoom = createZoom({
      pane: node,
      sheet: () => frame,
      own: () => (frame && node.clientWidth > 0 ? { width: node.clientWidth, height: node.clientHeight } : null),
      room: () => ({ width: node.clientWidth, height: node.clientHeight }),
      draw: (to) => world.style.setProperty("--zoom", String(to)),
      what: "drawing",
      ground: () => true,
      // On a narrow board a double press goes in to the drawing's own size, where its words can be read.
      double: () => (node.clientWidth <= OWN_SIZE.under && ownSize >= OWN_SIZE.from ? ownSize : 2),
      // The frame is the diagram: a press on it is told to its document as parts of the frame's own size.
      onTap(at) {
        if (!frame?.contentWindow) return;
        passed = { frame, at: performance.now() };
        frame.contentWindow.postMessage({ walkthrough: "press", x: at.x, y: at.y }, "*");
      },
      onSay: say,
    });
    // The control stands where the board's width puts it, as the board changes width.
    if (typeof ResizeObserver === "function") new ResizeObserver(() => piece === shown && stand()).observe(node);
    return {
      node,
      zoom,
      frame: () => frame,
      /**
       * Whether the page passed a press to the frame that stands here a moment ago. It answers once for each
       * press: one press opens one link.
       */
      pressed() {
        const fresh = passed.frame === frame && performance.now() - passed.at < PRESS_MS;
        passed = { frame: null, at: -Infinity };
        return fresh;
      },
      /** Takes the frame of the version that is to show. */
      hold(next) {
        frame = next;
        if (version !== piece.at) {
          [version, begun, ownSize, scroll] = [piece.at, false, 0, [0, 0]];
          zoom.reset();
          world.style.setProperty("--zoom", "1");
        }
        node.setAttribute("aria-label", piece.title);
        world.replaceChildren(frame);
      },
      /** The pane is in its panel again: it stands where the person left it. */
      back() {
        [node.scrollLeft, node.scrollTop] = scroll;
        zoom.refresh();
      },
      /**
       * The drawing said how large it is and how large it stands: a narrow pane first shows it at its own
       * size, from the drawing's own top left corner.
       */
      sized({ own, drawn, left, top }) {
        const [wide, tall] = [node.clientWidth, node.clientHeight];
        if (begun || !(own > 0) || !(drawn > 0) || !(wide > 0)) return;
        begun = true;
        ownSize = own / drawn;
        if (wide > OWN_SIZE.under || ownSize < OWN_SIZE.from) return;
        zoom.to(ownSize, undefined, false);
        // The frame fills the pane at the board's own size, so its parts are the pane's, drawn larger.
        const at = (part, room) => Math.max(0, (Number.isFinite(part) ? part : 0) * room * zoom.zoom() - OWN_SIZE.around);
        [node.scrollLeft, node.scrollTop] = [at(left, wide), at(top, tall)];
      },
    };
  }

  // ───────────── the tools ─────────────

  const title = make("h3", "tools-title");
  const problem = make("p", "tools-problem");
  // The three that act on what is showing stay together when the bar wraps.
  const group = make("span", "tools-group");
  el.mode.before(group);
  group.append(el.mode, el.copy, el.save);
  el.tools.prepend(title);
  group.before(problem);
  el.mode.textContent = "Source";

  // A link pressed in the page or the drawing in front, on a line of its own over the tools: the site it leads
  // to, whole, and the one button that opens it.
  const linkSite = make("bdi", "tools-link-site");
  const linkOpen = make("button", "btn text tools-link-open", "Open");
  linkOpen.type = "button";
  const link = make("p", "tools-link");
  link.append(make("span", "tools-link-words", "Link to"), linkSite, linkOpen);
  link.hidden = true;
  title.before(link);
  /** The link that is offered: its address, and the piece and the version it was pressed in. `null` with none. */
  let offered = null;

  /** Take the offered link away. */
  function withdraw() {
    offered = null;
    link.hidden = true;
  }

  /**
   * Offer a link the frame in front says was pressed: the line names its site, and its button opens it. A
   * link pressed after another takes its place.
   *
   * @param {{href: string, site: string}} to
   */
  function offer(to) {
    const news = offered?.href !== to.href;
    const first = offered === null;
    offered = { href: to.href, piece: shown, at: shown.at };
    if (!news) return;
    linkSite.textContent = to.site;
    link.title = to.href;
    linkOpen.setAttribute("aria-label", `Open ${to.href} in a new tab`);
    link.hidden = false;
    // The line is said once as it comes: a page that asks again and again is not read out again and again.
    if (first) say(`A link here leads to ${to.site}. Open, among the tools under it, opens it in a new tab.`);
  }
  linkOpen.addEventListener("click", () => {
    if (!offered) return;
    const { href, piece } = offered;
    withdraw();
    // The button goes with its line: the keyboard goes back to what the link was pressed in.
    piece.panel.querySelector("iframe")?.focus({ preventScroll: true });
    page.open(href, "_blank", "noopener");
  });

  let saying = 0;
  /** What Copy reads, by what it copies. */
  const copyLabel = (piece) => (piece.kind === "code" ? "Copy code" : "Copy source");

  function tools() {
    clearTimeout(saying);
    el.tools.hidden = !shown;
    // A link is offered for what it was pressed in: it goes with that piece, that version and that view of it.
    if (offered && (offered.piece !== shown || offered.at !== shown.at || shown.source)) withdraw();
    // With no piece in front the tools hold no drawing's size either.
    if (!shown) return void stand();
    const last = shown.versions.length - 1;
    title.textContent = shown.title;
    el.versions.hidden = last < 1;
    el.versionLabel.textContent = `Version ${shown.at + 1} of ${last + 1}`;
    // At an end an arrow stays where it is and stays focusable: it says it cannot be pressed, and ignores the press.
    el.older.setAttribute("aria-disabled", String(shown.at === 0));
    el.newer.setAttribute("aria-disabled", String(shown.at === last));
    el.mode.hidden = shown.kind === "code";
    el.mode.setAttribute("aria-pressed", String(shown.source));
    el.copy.textContent = copyLabel(shown);
    el.copy.style.minWidth = "";
    el.save.title = fileNameFor(shown);
    problem.textContent = "";
    stand();
  }

  /**
   * Stands the size control of the drawing in front: before the three tools on a board with the room, and
   * over the drawing's lower left corner, as a plate, on a narrow one. A drawing that is not in front, or
   * shows its source, has none among the tools.
   */
  function stand() {
    // A piece that was a drawing and is now a page keeps the pane it had: only a drawing in front has a size.
    const zoom = shown && shown.kind === "svg" && !shown.source ? (shown.pane?.zoom ?? null) : null;
    // No other control stays among the tools: not a drawing's that is behind, nor one's the board let go of.
    for (const other of el.tools.querySelectorAll(".zoom")) if (other !== zoom?.control) other.remove();
    if (!zoom) return;
    const narrow = shown.panel.clientWidth > 0 && shown.panel.clientWidth < NARROW;
    if (narrow && zoom.control.parentElement !== shown.panel) shown.panel.append(zoom.control);
    if (!narrow && zoom.control.parentElement !== el.tools) group.before(zoom.control);
    zoom.float(narrow);
  }

  function step(by) {
    if (!shown) return;
    const to = Math.min(Math.max(shown.at + by, 0), shown.versions.length - 1);
    if (to === shown.at) return;
    shown.at = to;
    render(shown);
    tools();
    say(`Version ${to + 1} of ${shown.versions.length}.`);
  }
  el.older.addEventListener("click", () => step(-1));
  el.newer.addEventListener("click", () => step(1));
  el.mode.addEventListener("click", () => {
    if (!shown) return;
    shown.source = !shown.source;
    render(shown);
    tools();
  });
  el.copy.addEventListener("click", async () => {
    const piece = shown;
    if (!piece) return;
    const copied = await copyText(piece.versions[piece.at], el.tools);
    if (piece !== shown) return;
    tools();
    if (copied) {
      // The button keeps the width of its own label while it says the shorter word: the width it is laid out
      // at, to the fraction of a px, which a rect has as drawn and an offset size only in whole px.
      el.copy.style.minWidth = `${el.copy.getBoundingClientRect().width / drawnBy(el.copy)}px`;
      el.copy.textContent = "Copied";
    } else problem.textContent = "Couldn't copy.";
    say(copied ? "Copied." : "Couldn't copy.");
    saying = setTimeout(tools, SAID_MS);
  });
  el.save.addEventListener("click", () => {
    if (!shown) return;
    const link = make("a");
    link.href = URL.createObjectURL(new Blob([shown.versions[shown.at]], { type: "text/plain" }));
    link.download = fileNameFor(shown);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1_000);
  });

  // ───────────── what a frame tells the page ─────────────

  // A piece's frame can neither open a tab nor hand a file over, so it says what happened in it and the page
  // acts (`../frame.js` writes the frame's side). Only the frame in front is heard, and nothing it sends is
  // trusted: an address has to be a web address, a link is opened at once only for a press the page saw and
  // is offered on the board's own line otherwise, and no file ever comes out of a piece. A drawing's size is
  // heard for whichever drawing's frame says it: one made while its tab is behind has a size only later.
  page.addEventListener("message", (event) => {
    const told = event.data;
    if (!told || typeof told !== "object") return;
    if (told.walkthrough === "size") {
      for (const piece of pieces.values()) if (piece.pane?.frame()?.contentWindow === event.source) piece.pane.sized(told);
      return;
    }
    const frame = shown?.panel.querySelector("iframe");
    if (!frame || event.source !== frame.contentWindow) return;
    const drawing = shown.kind === "svg" ? shown.pane : null;
    if (told.walkthrough === "link") {
      const to = linkOf(told.href);
      if (!to) return;
      if (drawing?.pressed()) page.open(to.href, "_blank", "noopener");
      else offer(to);
    } else if (told.walkthrough === "zoom" && drawing) {
      // The keyboard is inside the drawing's frame, where the pane's own keys are not heard.
      if (told.way === 0) drawing.zoom.fit();
      else if (told.way === 1 || told.way === -1) drawing.zoom.step(told.way);
    } else if (told.walkthrough === "drag") onFileOver();
    else if (told.walkthrough === "drop") onFileMissed();
  });

  // ───────────── something still being made ─────────────

  /**
   * Lay a draft's panel out for what the draft is, as far as that is known, and set how it is written into: a
   * row that says what is being made, over the part that grows.
   */
  function build(draft) {
    const head = make("p", "panel-head draft-line");
    const dot = make("span", "dot on");
    dot.setAttribute("aria-hidden", "true");
    const line = make("span");
    head.append(dot, line);
    const says = () => (line.textContent = draftLine(draft));

    draft.panel.className = "panel draft";
    if (draft.kind === "markdown") {
      const holder = make("div");
      draft.panel.replaceChildren(head, holder);
      draft.write = () => {
        says();
        holder.replaceChildren(prose(draft.content));
      };
      return;
    }
    const text = numbered();
    let written = 0;
    draft.write = () => {
      says();
      text.add(draft.content.slice(written));
      written = draft.content.length;
    };
    if (!FRAMED.includes(draft.kind)) return void draft.panel.replaceChildren(head, text.node);
    // A drawing or a page has no look until it is whole: its code is shown, as a card on the board's own ground.
    const card = make("div", "draft-card card");
    card.append(text.node);
    draft.panel.replaceChildren(head, make("p", "draft-hint fine", "This is its code as it is written. The picture appears when it is finished."), card);
  }

  /** Put a draft's view at the end of what is written, when it has been following it. */
  function follow(draft) {
    if (draft.following) draft.panel.scrollTop = draft.panel.scrollHeight;
  }

  /** Write what has come since the last frame. */
  function paint(draft) {
    draft.frame = 0;
    draft.write();
    follow(draft);
  }

  function drop(call) {
    const draft = drafts.get(call);
    if (!draft) return;
    cancelAnimationFrame(draft.frame);
    draft.panel.remove();
    drafts.delete(call);
  }

  return {
    open(call) {
      const draft = { call, id: "", title: "", kind: "", language: "", content: "", panel: make("div"), write: () => {}, frame: 0, following: true };
      draft.panel.hidden = true;
      // The view follows what is written until the person scrolls away from its end, and again once they are back.
      draft.panel.addEventListener(
        "scroll",
        ({ target }) => {
          if (target !== draft.panel) return;
          draft.following = target.scrollHeight - target.scrollTop - target.clientHeight < FOLLOW_PX;
        },
        { capture: true, passive: true },
      );
      drafts.set(call, draft);
      build(draft);
      draft.write();
    },
    draft(event) {
      const draft = drafts.get(event.call);
      if (!draft) return false;
      const said = draftTab(draft);
      const kind = draft.kind;
      for (const key of ["id", "title", "kind", "language"]) {
        if (typeof event[key] === "string") draft[key] = event[key];
      }
      if (typeof event.append === "string") draft.content += event.append;
      // What it is decides how it is shown, so a kind that comes late lays the panel out again.
      if (draft.kind !== kind) build(draft);
      if (!draft.frame) draft.frame = requestAnimationFrame(() => paint(draft));
      const says = draftTab(draft);
      return says.title !== said.title || says.note !== said.note;
    },
    drop,
    put(event) {
      const piece = pieces.get(event.id) ?? { id: event.id, versions: [], at: 0, source: false, panel: make("div", "panel") };
      if (!pieces.has(piece.id)) piece.panel.hidden = true;
      Object.assign(piece, { title: event.title, kind: event.kind, language: event.language ?? "" });
      piece.versions.push(event.content);
      piece.at = piece.versions.length - 1;
      pieces.set(piece.id, piece);
      render(piece);
      if (piece === shown) tools();
      return piece;
    },
    panel: (key) => (pieceOf(key) ?? draftOf(key))?.panel ?? null,
    tab(key) {
      const piece = pieceOf(key);
      if (piece) return pieceTab(piece);
      const draft = draftOf(key);
      return draft ? draftTab(draft) : null;
    },
    front(key) {
      shown = pieceOf(key) ?? null;
      tools();
      const front = draftOf(key);
      if (!front) return;
      front.write();
      follow(front);
    },
    has: (id) => pieces.has(id),
    titles: () => [...pieces.values()].map((piece) => piece.title),
    clear() {
      for (const call of [...drafts.keys()]) drop(call);
      for (const piece of pieces.values()) piece.panel.remove();
      pieces.clear();
      shown = null;
      tools();
    },
  };
}
