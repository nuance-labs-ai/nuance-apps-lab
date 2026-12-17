/**
 * The notebook: the call written down. Each line of the conversation sits
 * behind its speaker's tag, and is written once it is finished (the caption
 * under the persona carries it until then). Each question's work is a block
 * of its own: who did the thinking, how it stands, what is under way with
 * the button that cancels it, what was put on the board, and what the person
 * should know about how it went. The model's reasoning, its steps and its
 * sources are behind the block's head. A drawing of the project's map that
 * the page asked for, with no question behind it, is a block of its own,
 * headed "The map".
 *
 * The notebook is a record to read, not a region that speaks: each line is
 * said once, whole, through a hidden log beside it.
 */
import { ending, failure, leftOut, madeLine, modelLabel, stepWords, stoppedLine, timeSpent, withLine } from "./steps.js";

const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
/** A typographic mark: seen, and not read out. */
const sign = (className, text) => {
  const node = make("span", className, text);
  node.setAttribute("aria-hidden", "true");
  return node;
};

const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

const EFFORT = { low: "Quick", medium: "Balanced", high: "Deep" };
/** A question the build held or stopped, in the words the board says it with. */
const BUILT_AS = Object.freeze({ held: "Held", stopped: "Stopped, and taken back" });

/** A step's mark, and its state in words for whoever cannot see the mark. */
const STEP = Object.freeze({
  // The dot of a step under way is drawn by the stylesheet, so it is one dot in every typeface.
  doing: { mark: "", said: "Working: " },
  done: { mark: "✓", said: "Done: " },
  failed: { mark: "✕", said: "Failed: " },
  left: { mark: "–", said: "Not finished: " },
  // A draft the model dropped says so in its own sentence.
  dropped: { mark: "–", said: "" },
});

/** How long a line that is still open may go without a new word before it is written down as it stands. */
const QUIET_MS = 4_000;
/** How close to its end the notebook must be for what is written next to keep it there, in pixels. */
const NEAR_END = 24;
/** The lines kept in the hidden log. */
const SAID_MAX = 20;
/** The most sources one block lists, and the most it takes from one search. */
const SOURCES_MAX = 12;
const SOURCES_EACH = 6;

/**
 * @param {object} options
 * @param {HTMLElement} options.root where entries go: the notebook's scroller
 * @param {HTMLElement} options.empty what the notebook says before anything is written in it
 * @param {() => string} options.personaName the persona of the call that is on, or of the last one
 * @param {() => string} [options.pickedName] the persona the person has picked, for the sentence the empty
 *   notebook shows; without it the sentence names nobody
 * @param {() => string} [options.modelName] the model that does the thinking, as the page names it now, or `""`
 *   when none is connected: it heads a question from the moment it is asked. Without it, a question is headed
 *   once its request has started and said who answers
 * @param {(task: string) => void} options.onStop the person cancelled a request
 * @param {(id: string, kind: "walk"|"piece") => void} options.onOpen the person asked to see a walkthrough, or
 *   something else the model put on the board
 * @param {(text: string) => void} [options.onAsk] the person asked for a question that did not finish to be
 *   asked again, in these words; without it no block offers to
 * @param {() => void} [options.onMap] the person asked to see the project's map; without it the line that says
 *   a map was drawn leads nowhere, and is words alone
 * @returns {{line: (line: import("./transcript.js").Line) => void, task: (task: {id: string}, event: object) => void,
 *   drawing: (event: object) => void, setLive: (live: boolean) => void, named: () => void, clear: () => void}}
 *   `line` takes a line of the conversation, new or changed; `task` takes each thing that happens to a request
 *   (the desk's own changes and every event the brain sends; a `started` event may say what went with the
 *   question in `attached`, as `withLine` in `steps.js` takes it; an `ended` event of a request that failed
 *   may carry the page's own sentence for why in `line`, and one of a request the person cancelled elsewhere
 *   on the page says so in `cancelled`); `drawing` takes each event of a drawing of the map that the page
 *   asked for, as the server streams them (`start`, the model's steps, the map's own events, then `done` or
 *   `error`, whose code is `stopped` for one that was cancelled); `setLive` says whether a call is live;
 *   `named` says the picked persona changed; `clear` empties the notebook
 */
export function createNotebook({ root, empty, personaName, pickedName, modelName, onStop, onOpen, onAsk, onMap }) {
  /** Each line's entry, by the line's id. */
  const lines = new Map();
  /** Each question's block, by its request's id. */
  const blocks = new Map();
  /** Whether what is written next keeps the notebook at its end: true until the person scrolls away from it. */
  let following = true;
  /** The line still being said. It is written down when it is finished. */
  let held = null;
  let quiet = 0;
  /** Whether a call is live, once the page has said; `null` until then. */
  let live = null;
  /** The name on the last request that started, for the head of one that waits when the page gives no name. */
  let known = "";
  /** The block whose request is at work. */
  let atWork = null;
  /** The block of the map's drawing that the page asked for, while that drawing is under way. */
  let mapping = null;
  /** How many blocks were made, for ids no two of them share. */
  let made = 0;
  /** The block of a build at work on the project, while one stands. */
  let build = null;

  // The record is read, not announced, and a keyboard can scroll it.
  root.setAttribute("aria-live", "off");
  root.tabIndex = 0;

  // ───────────── the foot: what is new below, and the question at work ─────────────

  const fresh = make("button", "btn text small notebook-new");
  fresh.type = "button";
  fresh.append(sign("", "↓"), " New below");
  fresh.hidden = true;

  const working = make("div", "notebook-atwork");
  const workingName = make("strong", "atwork-name");
  const workingStop = make("button", "btn quiet small", "Cancel");
  workingStop.type = "button";
  workingStop.setAttribute("aria-label", "Cancel the question at work");
  working.append(sign("dot on", ""), workingName, make("span", "atwork-state", "Working"), workingStop);
  working.hidden = true;

  const foot = make("div", "notebook-foot");
  foot.append(fresh, working);
  root.append(foot);

  /**
   * Each line of the conversation, said once and whole to assistive technology. It stands beside the notebook
   * and keeps speaking while the notebook's pane is out of sight (its stylesheet sees to that).
   */
  const said = make("div", "visually-hidden notebook-said");
  said.setAttribute("role", "log");
  root.after(said);

  // ───────────── keeping the newest entry in view ─────────────

  const atEnd = () => root.scrollHeight - root.scrollTop - root.clientHeight < NEAR_END;
  const pin = () => {
    root.scrollTop = root.scrollHeight;
  };
  const below = (node) => node.getBoundingClientRect().bottom > root.getBoundingClientRect().bottom;

  /**
   * Change what is written. An end that was in view stays in view; a person who scrolled up to read is left
   * where they are, and told when `node` grew or appeared below what they see.
   */
  function write(node, change) {
    const before = root.scrollHeight;
    change();
    if (following) pin();
    else if (root.scrollHeight > before && below(node)) fresh.hidden = false;
  }

  /** The pane's size when the notebook last looked at it: a scroll that comes with another size is the page's, not the person's. */
  let size = { width: root.clientWidth, height: root.clientHeight };
  /**
   * Where a person who scrolled up is reading: the entry at the pane's top edge, how far down it the edge is,
   * and how tall the entry then was. In a pane of another width the entry is another height, and the edge
   * goes as far down it in proportion, so the line that was being read is the one at the edge.
   */
  let reading = null;
  const entryAtTop = () => {
    for (const node of root.children) {
      if (node.hidden || node === foot || node.offsetHeight === 0) continue;
      if (node.offsetTop + node.offsetHeight > root.scrollTop) return { node, into: root.scrollTop - node.offsetTop, tall: node.offsetHeight };
    }
    return null;
  };
  /** How far the pane is scrolled when it stands where `place` says. An edge in the room over an entry keeps that room. */
  const offsetOf = ({ node, into, tall }) => node.offsetTop + (into > 0 ? (into / tall) * node.offsetHeight : into);
  /** How far down the pane is, and how far down it can go. */
  const standing = () => ({ top: root.scrollTop, most: root.scrollHeight - root.clientHeight });
  /** Where the pane stood when the notebook last looked. */
  let stood = standing();
  /**
   * The page gave the pane another size (the pane came up, a keyboard opened, the window turned): an end that
   * was in view stays in view, and a place that was being read stays at the pane's top edge.
   */
  function resized() {
    size = { width: root.clientWidth, height: root.clientHeight };
    if (size.height === 0) return;
    if (following) pin();
    else if (reading?.node.isConnected) root.scrollTop = offsetOf(reading);
    stood = standing();
  }
  /**
   * Whether the scroll just heard is no move of the reader's. One that leaves the pane within a px of where
   * the notebook last looked is the notebook's own write, heard back. And a pane that comes to hold more of
   * the notebook, or a row that goes from its foot, can leave the place a reader was at past the furthest the
   * pane goes: the browser moves the pane to its end. They have not gone to the end, and their place is
   * theirs when the pane is small again.
   */
  function unmoved() {
    const now = standing();
    if (Math.abs(now.top - stood.top) < 1) return true;
    const cut = !following && Math.abs(now.top - now.most) < 1.5 && stood.top > now.most + 0.5;
    stood = now;
    return cut;
  }

  root.addEventListener(
    "scroll",
    () => {
      // A pane that is not drawn has no end to be near.
      if (root.clientHeight === 0) return;
      // A browser may drop a scroller's place when the boxes around it are made again, as they are when the
      // window turns and the page takes another arrangement, and says so with a scroll before the pane's new
      // size is observed. That scroll is not the person's: the place is put back.
      if (root.clientWidth !== size.width || root.clientHeight !== size.height) return resized();
      root.dataset.above = String(root.scrollTop > 0);
      if (unmoved()) return;
      following = atEnd();
      reading = following ? null : entryAtTop();
      if (following) fresh.hidden = true;
    },
    { passive: true },
  );
  new ResizeObserver(resized).observe(root);
  // A block that is opened or closed moves the end without a scroll: where the person is decides again.
  root.addEventListener(
    "toggle",
    () => {
      if (root.clientHeight === 0) return;
      following = atEnd();
      reading = following ? null : entryAtTop();
    },
    true,
  );

  fresh.addEventListener("click", () => {
    following = true;
    fresh.hidden = true;
    pin();
    // The button is gone from under the focus: the notebook itself takes it.
    root.focus({ preventScroll: true });
  });

  /** Offers the control of the question at work at the notebook's foot while the block's own is out of view. */
  const inView = new IntersectionObserver(
    ([seen]) => {
      const hide = seen.isIntersecting || !atWork;
      if (hide === working.hidden) return;
      const focused = document.activeElement === workingStop;
      write(foot, () => (working.hidden = hide));
      if (hide && focused) atWork?.cancel.focus({ preventScroll: true });
    },
    { root, threshold: 0.5 },
  );

  // ───────────── the conversation ─────────────

  /**
   * The sentence the empty notebook shows, with the name of the persona who is picked. It is written when the
   * page says something about the call or the pick, not before: until then the page's own words stand.
   */
  function invite() {
    const name = pickedName?.();
    if (name) empty.textContent = `The call is written down here as it happens: what you ask, what ${name} says, and what gets read to answer you.`;
  }

  /**
   * One tag for each run of lines by one speaker: a line that follows a line of the same speaker shares its
   * cell. The empty notebook's sentence gives way to the first entry that shows.
   */
  function group() {
    let before = null;
    let any = false;
    for (const node of root.children) {
      if (node.hidden || node === foot || node === empty) continue;
      any = true;
      if (!node.classList.contains("line")) {
        before = null;
        continue;
      }
      const speaker = `${node.dataset.who}${node.dataset.typed ? " typed" : ""}`;
      if (speaker === before) node.dataset.run = "more";
      else delete node.dataset.run;
      before = speaker;
    }
    empty.hidden = any;
  }

  function lineEntry(line) {
    const node = make("div", "line");
    node.dataset.who = line.who;
    const who = make("p", "line-who");
    const tag = make("span", `tag ${line.who === "persona" ? "persona" : "user"}`);
    who.append(tag);
    if (line.typed) {
      node.dataset.typed = "true";
      who.append(" ", make("span", "line-how", "typed"));
    }
    const text = make("p", "line-text");
    node.append(who, text);
    node.hidden = true;
    return { node, tag, text, line, written: false, more: new Map() };
  }

  /** An entry's words: its line's, and those of the lines that go on from it, which are the same reply. */
  const wordsOf = (entry) => [entry.line.text, ...[...entry.more.values()].map((line) => line.text)].join("").trim();

  /** An entry's words and speaker as they stand. One that is not written down yet, or has no words, does not show. */
  function draw(entry) {
    const words = wordsOf(entry);
    entry.tag.textContent = entry.line.who === "persona" ? personaName() : "You";
    entry.text.textContent = words;
    const hidden = !entry.written || words === "";
    if (entry.node.hidden === hidden) return;
    entry.node.hidden = hidden;
    group();
  }

  /** Write an entry down, and say it once to assistive technology. */
  function record(entry) {
    entry.written = true;
    write(entry.node, () => draw(entry));
    say(entry, wordsOf(entry));
  }

  /** Say words of an entry once to assistive technology. */
  function say(entry, words) {
    if (words === "") return;
    said.append(make("p", "", `${entry.tag.textContent}: ${words}`));
    while (said.childElementCount > SAID_MAX) said.firstElementChild.remove();
  }

  /** The line that was held back is finished: it is written down. */
  function release() {
    clearTimeout(quiet);
    if (!held) return;
    const entry = held;
    held = null;
    record(entry);
  }

  // ───────────── a question's work ─────────────

  /** A range of lines is one thing, and is not broken at its dash when a sentence folds. */
  const whole = (text) => text.replace(/(\d)–(\d)/g, "$1\u2060–\u2060$2");

  /** A sentence of a step as nodes: its file name, path or search string in the code face. */
  function phrase(words) {
    if (!words) return [];
    return words.code ? [whole(words.before), make("span", "mono", words.code), whole(words.after)] : [whole(words.before)];
  }

  /**
   * How a block stands, at the right of its head: a mark, a word, and the tone both wear. The mark of a block at
   * work is the page's dot, and that of a stopped one a square; both are drawn, the rest are typographic.
   */
  function status(block, state, mark, word, tone) {
    block.state = state;
    block.node.dataset.state = state;
    block.status.dataset.tone = tone;
    const drawn = { "●": "dot on", "■": "work-square" }[mark];
    block.status.replaceChildren(drawn ? sign(drawn, "") : sign("", mark), word);
  }

  /** A block's name: the model that does its thinking. A block headed by what is made keeps its heading. */
  function name(block, label) {
    if (block.headed) return;
    block.who.textContent = label;
    if (atWork === block) workingName.textContent = label;
  }

  function blockFor(task) {
    let block = blocks.get(task.id);
    if (block) return block;
    // Something newer than the line that was held back: it is finished.
    release();
    made += 1;

    const node = make("article", "work");
    const fold = make("details", "work-fold");
    const head = make("summary", "work-head");
    // The head's row is laid out on the heading inside the summary, not on the summary itself.
    const row = make("h3", "work-row");
    // With no model connected the page answers with a demo, and the block says so from the start.
    const who = make("span", "work-who", modelName ? modelName() || "Demo answer" : known);
    who.id = `work-${made}`;
    node.setAttribute("aria-labelledby", who.id);
    const state = make("span", "work-status");
    // The depth the question was asked at, which a narrow notebook leaves out, and the time it has taken.
    const time = make("span", "work-time count");
    const effort = make("span", "work-effort");
    const clock = make("span", "work-clock");
    time.append(effort, clock);
    time.hidden = true;
    row.append(sign("work-chevron", "›"), who, state, time);
    head.append(row);

    const more = make("div", "work-more");
    const thoughtLabel = make("p", "label", "Reasoning, in short");
    thoughtLabel.hidden = true;
    const thought = make("p", "thought");
    thought.hidden = true;
    const steps = make("ul", "steps");
    const told = make("p", "said");
    told.hidden = true;
    const depth = make("p", "label");
    depth.hidden = true;
    more.append(thoughtLabel, thought, steps, told, depth);
    fold.append(head, more);

    // What stays in view while the block is folded.
    const view = make("div", "work-view");
    const carried = make("p", "work-with");
    carried.hidden = true;
    const now = make("div", "work-now");
    const doing = make("p", "work-doing");
    const cancel = make("button", "btn quiet small", "Cancel");
    cancel.type = "button";
    now.append(sign("step-mark", STEP.doing.mark), doing, cancel);
    const results = make("ul", "work-made");
    const cautions = make("div", "work-cautions");
    const reason = make("p", "work-reason");
    reason.hidden = true;
    view.append(carried, now, results, cautions, reason);
    node.append(fold, view);
    // What went with the question is the first row under the head, whether the block is open or folded.
    fold.addEventListener("toggle", () => (fold.open ? more : view).prepend(carried));

    block = {
      task: task.id, node, head, who, status: state, time, effort, clock, thoughtLabel, thought, steps, told, depth, view, carried, now, doing,
      cancel, results, cautions, reason, again: null,
      /** Each step's row, by the id of the call that started it. */
      rows: new Map(),
      /** Each caution line, by what it is about. */
      notes: new Map(),
      state: "queued", began: 0, timer: 0, model: "", sources: 0,
      /** Whether it waits behind another question, and whether its request has said who answers (its clock shows from then). */
      waits: false, answering: false,
      /** Whether its head says what is made and not who makes it, and what its turn waits for before it starts. */
      headed: false, holds: "",
      /** The row of the web search that finished last: its sources go under it. */
      searched: null,
      cancelled: false, renamed: false, reasoned: false, mayAsk: false,
    };
    cancel.addEventListener("click", () => stop(block));
    blocks.set(task.id, block);
    write(node, () => {
      root.insertBefore(node, foot);
      group();
    });
    return block;
  }

  /** The person cancelled a block's request. The block remembers, so it can say who stopped it. */
  function stop(block) {
    block.cancelled = true;
    onStop(block.task);
  }
  workingStop.addEventListener("click", () => atWork && stop(atWork));

  /** A step's row in a block's list, made once by its key and changed after. */
  function step(block, key, state, event) {
    let row = block.rows.get(key);
    if (!row) {
      const item = make("li", "step");
      const text = make("span", "step-text");
      const stated = make("span", "visually-hidden");
      const mark = sign("step-mark", "");
      item.append(mark, stated, text);
      row = { item, mark, stated, text, state, event: {}, sources: null };
      block.rows.set(key, row);
      block.steps.append(item);
    }
    // A row keeps what started it: the events that follow carry less.
    if (event) row.event = { ...row.event, ...event };
    row.state = state;
    row.item.dataset.state = state;
    row.mark.textContent = STEP[state].mark;
    row.stated.textContent = STEP[state].said;
    row.text.replaceChildren(...phrase(stepWords(row.event, state === "dropped" ? "failed" : state)));
    return row;
  }

  /** What a block that is not over shows under its head: why it waits, or the newest step under way. */
  function showDoing(block) {
    const newest = block.waits ? null : [...block.rows.values()].reverse().find((row) => row.state === "doing");
    block.now.dataset.shows = block.waits ? "wait" : newest ? "step" : "thinking";
    if (block.waits) block.doing.textContent = "Starts when the one before it is done.";
    else if (newest) block.doing.replaceChildren(...phrase(stepWords(newest.event, "doing")));
    // A question that came while the map was being drawn starts once the drawing is done.
    else block.doing.textContent = block.holds === "map" ? "Finishing the map first…" : "Thinking…";
  }

  /** A row that leads to what the model made. A map with no way to it is said in words alone. */
  function result(block, event, kind) {
    const item = make("li");
    const leads = kind !== "map" || Boolean(onMap);
    const open = make(leads ? "button" : "p", leads ? "row work-result" : "work-result work-result-plain");
    open.append(make("span", "work-result-what", madeLine(event)));
    if (leads) {
      open.type = "button";
      open.append(sign("work-go", "›"));
      open.addEventListener("click", () => (kind === "map" ? onMap() : onOpen(event.id, kind)));
    }
    item.append(open);
    block.results.append(item);
  }

  /** A line that stays in view on a folded block: something the person should know about how the work went. */
  function caution(block, key, text) {
    let line = block.notes.get(key);
    if (!line) {
      line = make("p", "work-caution");
      line.append(sign("step-mark", "▲"), make("span", "", ""));
      block.notes.set(key, line);
      block.cautions.append(line);
    }
    line.lastChild.textContent = text;
  }

  /**
   * Why the question did not finish: one reason a block. The first one given stands, unless the page then
   * gives its own (`fromPage`), which is the one the rest of the page shows.
   */
  function explain(block, { line, again }, fromPage = false) {
    if (block.reasoned && !fromPage) return;
    block.reasoned = true;
    block.mayAsk = again;
    block.reason.replaceChildren(sign("step-mark", STEP.failed.mark), make("span", "", line));
    block.reason.hidden = false;
  }

  /** Another model answered: the block says which in its head, and that it did in a line that stays in view. */
  function answeredBy(block, id) {
    if (block.renamed) return;
    block.renamed = true;
    const first = block.who.textContent || "The model";
    const label = modelLabel(id);
    name(block, label || "Another Claude model");
    caution(block, "model", `${first} declined this one, so ${label || "another Claude model"} answered instead.`);
  }

  /** The list of web sources under the search that found them. */
  function sourcesOf(block) {
    const row = block.searched ?? { item: block.steps.appendChild(make("li", "step")), sources: null };
    if (!row.sources) {
      const found = make("div", "sources");
      row.sources = make("ul", "sources-list");
      found.append(make("p", "label", "From the web"), row.sources);
      row.item.append(found);
      block.searched = row;
    }
    return row.sources;
  }

  /** The only "Ask again" is on the newest block that did not finish, and goes when a later question is asked. */
  function withdraw() {
    let focused = false;
    for (const other of blocks.values()) {
      if (!other.again) continue;
      focused ||= document.activeElement === other.again;
      other.again.remove();
      other.again = null;
    }
    return focused;
  }

  /**
   * A block's work is over, however it ended: nothing in it is under way any more, and its control goes. A
   * focus that was on the control goes to "Ask again" when the block offers it, and to the block's head if not.
   */
  function finish(block, offer) {
    clearInterval(block.timer);
    block.time.removeAttribute("aria-hidden");
    // A step still under way never reported back, so it is left, not ticked.
    for (const [key, row] of block.rows) {
      if (row.state === "doing") step(block, key, "left");
    }
    const focused = document.activeElement === block.cancel || (atWork === block && document.activeElement === workingStop);
    block.now.hidden = true;
    if (atWork === block) {
      atWork = null;
      inView.disconnect();
      working.hidden = true;
    }
    if (offer && onAsk) {
      withdraw();
      block.again = make("button", "btn quiet small work-again", "Ask again");
      block.again.type = "button";
      block.again.disabled = live === false;
      block.again.addEventListener("click", () => onAsk("Try that again."));
      block.view.append(block.again);
    }
    if (focused) (block.again && !block.again.disabled ? block.again : block.head).focus({ preventScroll: true });
  }

  /** The time a block's question has taken; its clock shows once the request has said who answers. */
  function clocked(block, ms) {
    block.time.hidden = ms === null;
    if (ms !== null) block.clock.textContent = timeSpent(ms);
  }
  const tick = (block) => block.answering && clocked(block, Date.now() - block.began);

  /** One thing that happened to a block's request. */
  function take(block, event) {
    switch (event.type) {
      case "queued": {
        // With nothing ahead of it a question starts at once, and never reads as waiting.
        block.waits = [...blocks.values()].some((other) => other !== block && (other.state === "queued" || other.state === "running"));
        if (block.waits) status(block, "queued", "○", "Waiting its turn", "plain");
        else status(block, "queued", "●", "Starting…", "tint");
        block.cancel.setAttribute("aria-label", block.waits ? "Cancel the waiting question" : "Cancel the question at work");
        showDoing(block);
        break;
      }
      case "started": {
        status(block, "running", "●", "Starting…", "tint");
        block.waits = false;
        block.began = Date.now();
        block.cancel.setAttribute("aria-label", "Cancel the question at work");
        // The clock ticks once a second, and is not read out while it does.
        block.time.setAttribute("aria-hidden", "true");
        block.timer = setInterval(() => tick(block), 1_000);
        const carried = withLine(event.attached);
        if (carried) {
          block.carried.textContent = carried;
          block.carried.hidden = false;
        }
        atWork = block;
        workingName.textContent = block.who.textContent;
        inView.disconnect();
        inView.observe(block.cancel);
        showDoing(block);
        break;
      }
      case "wait":
        // The turn has not begun: it waits for a drawing of the map.
        block.holds = event.for ?? "";
        showDoing(block);
        break;
      case "start":
        block.model = event.model ?? "";
        known = event.live === false ? "Demo answer" : event.label;
        name(block, known);
        // A demo answer is the same at any depth, so it names none.
        if (event.live !== false && EFFORT[event.effort]) {
          block.effort.textContent = `${EFFORT[event.effort]} · `;
          block.depth.textContent = `Depth: ${EFFORT[event.effort]}`;
          block.depth.hidden = false;
        }
        status(block, "running", "●", "Working", "tint");
        block.answering = true;
        tick(block);
        break;
      case "thinking":
        // The turn is under way: what it waited for is over.
        if (block.holds) {
          block.holds = "";
          showDoing(block);
        }
        // Each part of the summary starts a paragraph. Its label shows once there are words under it.
        if (event.start && block.thought.textContent !== "") block.thought.textContent += "\n\n";
        if (!event.text) break;
        block.thought.textContent += event.text;
        block.thoughtLabel.hidden = false;
        block.thought.hidden = false;
        break;
      case "note":
        block.steps.append(make("li", "step step-note", event.text));
        break;
      case "tool":
        block.holds = "";
        if (event.state === "start") step(block, event.id, "doing", event);
        else if (block.rows.has(event.id)) {
          const row = step(block, event.id, event.state === "done" ? "done" : "failed");
          if (event.name === "web_search" && event.state === "done") block.searched = row;
        }
        showDoing(block);
        break;
      case "walk":
      case "board":
      case "map": {
        const kind = event.type === "board" ? "piece" : event.type;
        block.holds = "";
        if (event.op === "open") step(block, event.call, "doing", { type: event.type });
        else if (event.op === "draft") {
          // A draft's title and kind come one at a time; the row keeps both. A map's draft says which parts are
          // named so far.
          const told = {};
          for (const key of ["title", "kind"]) if (typeof event[key] === "string") told[key] = event[key];
          if (Array.isArray(event.parts)) told.parts = event.parts;
          if (block.rows.has(event.call)) step(block, event.call, "doing", told);
        } else if (event.op === "failed") {
          // Why it was dropped is written for the model, so it goes to the console and not on the page.
          console.warn("[walkthrough] the model's draft was dropped:", event.why);
          if (block.rows.has(event.call)) step(block, event.call, "dropped");
        } else if (event.op === "done" || event.op === "go") {
          block.rows.get(event.call)?.item.remove();
          block.rows.delete(event.call);
          result(block, event, kind);
        }
        showDoing(block);
        break;
      }
      case "sources":
        for (const item of (event.items ?? []).slice(0, SOURCES_EACH)) {
          if (!/^https?:\/\//i.test(item.url) || block.sources >= SOURCES_MAX) continue;
          block.sources += 1;
          const link = make("a", "sources-link");
          link.href = item.url;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.append(
            make("span", "sources-title", item.title),
            sign("sources-out", "↗"),
            make("span", "visually-hidden", " (opens in a new tab) "),
            make("span", "sources-host", hostOf(item.url)),
          );
          const entry = make("li");
          entry.append(link);
          sourcesOf(block).append(entry);
        }
        break;
      case "fallback":
        answeredBy(block, event.to);
        break;
      case "say": {
        block.told.textContent = `For ${personaName()} to say: “${event.line}”`;
        block.told.hidden = false;
        const left = leftOut(event.dropped);
        if (left) caution(block, "left", left);
        break;
      }
      case "done": {
        const end = ending(event.stop);
        clocked(block, event.ms ?? Date.now() - block.began);
        // A question the build held or stopped is said in the build's own words, as the board says it.
        if (event.as) status(block, "stopped", "■", BUILT_AS[event.as], "plain");
        else if (end.state === "done") status(block, "done", "✓", end.word, "done");
        else {
          status(block, end.state, "▲", end.word, "caution");
          caution(block, "end", end.line);
        }
        // A longer id of the model that started is the same model.
        if (event.servedBy && block.model && !String(event.servedBy).startsWith(block.model)) answeredBy(block, event.servedBy);
        finish(block, false);
        break;
      }
      case "error":
        // The server's own sentence is for whoever runs the page.
        if (event.code !== "stopped") {
          console.warn("[walkthrough] a question did not finish:", event.code, event.message);
          explain(block, failure(event, block.who.textContent));
        }
        break;
      case "ended":
        if (event.ok) {
          // A request that ended well said so in its `done`.
          if (block.state === "queued" || block.state === "running") {
            status(block, "done", "✓", "Done", "done");
            finish(block, false);
          }
        } else if (event.code === "stopped") {
          status(block, "stopped", "■", event.as ? BUILT_AS[event.as] : stoppedLine({ cancelled: block.cancelled || event.cancelled === true, message: event.message, live }), "plain");
          clocked(block, null);
          finish(block, false);
        } else {
          if (!block.reasoned) console.warn("[walkthrough] a question did not finish:", event.code, event.message);
          // The page may say why in a sentence of its own (`line`): it knows how the server answered. Asking
          // again is offered when that sentence says to.
          if (event.line) explain(block, { line: event.line, again: /\bask again\b/i.test(event.line) }, true);
          else explain(block, failure(event, block.who.textContent));
          status(block, "failed", "✕", "Didn't finish", "caution");
          clocked(block, null);
          finish(block, block.mayAsk);
        }
        break;
      default:
        break;
    }
  }

  // ───────────── a drawing of the map with no question behind it ─────────────

  /** The block of a drawing the page asked for: headed by what is made, with no button of its own. */
  function mapBlock() {
    const block = blockFor({ id: `map-${made + 1}` });
    block.headed = true;
    block.who.textContent = "The map";
    block.cancel.hidden = true;
    block.began = Date.now();
    block.answering = true;
    block.time.setAttribute("aria-hidden", "true");
    block.timer = setInterval(() => tick(block), 1_000);
    status(block, "running", "●", "Working", "tint");
    step(block, "map", "doing", { type: "map" });
    showDoing(block);
    return block;
  }

  /** One event of the drawing a map's block is about. */
  function drawn(block, event) {
    if (event.type === "start") block.model = event.model ?? "";
    else if (event.type === "map") {
      // The block's one row for the map is its own, whichever call of the model is writing it.
      if (event.op === "done") {
        block.rows.get("map")?.item.remove();
        block.rows.delete("map");
        result(block, event, "map");
      } else if (event.op === "draft" && Array.isArray(event.parts)) step(block, "map", "doing", { parts: event.parts });
      else if (event.op === "open") step(block, "map", "doing", { parts: [] });
      else if (event.op === "failed") {
        // A map the server would not keep: the model draws it again, and the try that was dropped is a row.
        console.warn("[walkthrough] the model's map was dropped:", event.why);
        step(block, `dropped-${block.rows.size}`, "dropped", { type: "map" });
      }
      showDoing(block);
    } else if (event.type === "done") {
      clocked(block, event.ms ?? Date.now() - block.began);
      status(block, "done", "✓", "Done", "done");
      finish(block, false);
      mapping = null;
    } else if (event.type === "error") {
      clocked(block, null);
      if (event.code === "stopped") status(block, "stopped", "■", "Cancelled", "plain");
      else {
        // The server's own sentence is for whoever runs the page.
        console.warn("[walkthrough] the map was not drawn:", event.code, event.message);
        explain(block, { line: "Couldn't draw the map.", again: false });
        status(block, "failed", "✕", "Didn't finish", "caution");
      }
      finish(block, false);
      mapping = null;
    } else if (["thinking", "note", "tool", "sources"].includes(event.type)) take(block, event);
  }

  return {
    line(line) {
      // The rest of a reply that a request cut in two belongs in the cell the reply began in, above whatever
      // was written down since.
      const began = line.continues ? lines.get(line.continues) : null;
      if (began) {
        const known = began.more.has(line.id);
        began.more.set(line.id, line);
        write(began.node, () => draw(began));
        // Its words are said once they are whole, as a line of its own would be.
        if (began.written && !line.open && (!known || !began.told?.has(line.id))) {
          (began.told ??= new Set()).add(line.id);
          say(began, line.text.trim());
        }
        return;
      }
      let entry = lines.get(line.id);
      if (!entry) {
        // Something newer is being said: the line that was held back is finished.
        release();
        entry = lineEntry(line);
        lines.set(line.id, entry);
        root.insertBefore(entry.node, foot);
        // A line still being said waits; one that is whole, as a typed one is, is written at once.
        if (line.open) held = entry;
        else return record(entry);
      }
      entry.line = line;
      if (entry !== held) return write(entry.node, () => draw(entry));
      if (!line.open) return release();
      // More of it came: nothing is written yet, and the wait for its end starts over.
      clearTimeout(quiet);
      quiet = setTimeout(release, QUIET_MS);
    },
    task(task, event) {
      // The transcript closes a line without saying so when a request takes it.
      if (held && !held.line.open) release();
      let focused = false;
      if (event.type === "queued") {
        // A question is being asked: an earlier one can no longer be asked again in its place. Its block is a
        // new one, though a new call counts its requests from one again.
        focused = withdraw();
        blocks.delete(task.id);
      } else if (!blocks.has(task.id)) {
        // News of a request the notebook never saw asked, or has cleared away, has no block to go in.
        return;
      }
      // What is being written for the board grows many times a second, and only its title and its kind are
      // news here. A map's draft comes once for each part it names, and each is news.
      if (event.op === "draft" && event.type !== "map" && typeof event.title !== "string" && typeof event.kind !== "string") return;
      const block = blockFor(task);
      write(block.node, () => take(block, event));
      // "Ask again" went from under the focus: the head of the question it asked takes it.
      if (focused) block.head.focus({ preventScroll: true });
    },
    drawing(event) {
      if (held && !held.line.open) release();
      // News of a drawing the notebook never saw begin has no block to go in.
      if (!mapping && (event.type === "done" || event.type === "error")) return;
      mapping ??= mapBlock();
      const block = mapping;
      write(block.node, () => drawn(block, event));
    },
    setLive(value) {
      live = value;
      invite();
      // When the call ends nothing newer comes, so a line still held back is written as it stands.
      if (!live) release();
      for (const block of blocks.values()) {
        if (block.again) block.again.disabled = !live;
      }
    },
    named: invite,
    /**
     * The block of a build: its title ("Building tide-times") and a line for each thing written and the one being
     * written, the last of them in bold while it is. Empty lines and title take it away.
     *
     * @param {string[]} items
     * @param {string} title
     */
    building(items, title) {
      if (items.length === 0 || !title) {
        build?.remove();
        build = null;
        return;
      }
      if (!build) {
        build = make("section", "notebook-build");
        build.append(make("p", "notebook-build-title"), make("ul", "notebook-build-lines"));
        root.insertBefore(build, foot);
      }
      write(build, () => {
        build.firstChild.textContent = title;
        build.lastChild.replaceChildren(...items.map((item) => make("li", item.endsWith("…") ? "is-now" : "", item)));
      });
    },
    clear() {
      clearTimeout(quiet);
      for (const block of blocks.values()) clearInterval(block.timer);
      inView.disconnect();
      lines.clear();
      blocks.clear();
      held = null;
      atWork = null;
      mapping = null;
      known = "";
      for (const child of [...root.children]) {
        if (child !== empty && child !== foot) child.remove();
      }
      said.replaceChildren();
      fresh.hidden = true;
      working.hidden = true;
      following = true;
      root.dataset.above = "false";
      empty.hidden = false;
    },
  };
}
