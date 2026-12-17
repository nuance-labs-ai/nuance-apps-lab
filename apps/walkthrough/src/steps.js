/**
 * A question's work, in words. Everything the brain's events and the desk's
 * report about a question (`brain/route.js`, `brain/turn.js`, `brain/tools.js`,
 * `desk.js`) has its sentence here: what the model is doing, what it put on
 * the board, how the work ended, and why it did not finish. So has the
 * drawing of the project's map, whether a question asked for it or the page
 * did. The notebook's rows and the board's line about the model at work read
 * from this one place, so they say the same thing the same way.
 *
 * The words follow the page's rules: a step under way ends in "…", a
 * finished one is in the past tense, a failed one starts "Couldn't", every
 * problem ends with what to do, and no tool, code or model id is ever shown.
 */

/**
 * @typedef {"doing"|"done"|"failed"|"left"} StepState how a step stands: under way, finished, failed, or left
 *   unfinished when its question ended
 * @typedef {{before: string, code: string, after: string}} StepWords a step's sentence in three parts, to be
 *   read one after the other; `code` is the file name, path or search string in it (set in the code face), and is
 *   empty when the sentence has none
 */

import { count, fileName, lower, pickedLines } from "./names.js";

const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

const quoted = (text) => `“${text}”`;

/** A list as it is said: "a", "a and b", "a, b and c". */
const listed = (items) => (items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

// ───────────────────────────── steps ─────────────────────────────

/** The verb of each kind of look, in the four states. */
const VERBS = Object.freeze({
  read: { doing: "Reading", done: "Read", failed: "Couldn't read", left: "Was reading" },
  search: { doing: "Searching", done: "Searched", failed: "Couldn't search", left: "Was searching" },
  list: { doing: "Listing", done: "Listed", failed: "Couldn't list", left: "Was listing" },
});

/** What the model puts on the board besides a walkthrough, by its kind: the verb for making one, and its name. */
const KINDS = Object.freeze({
  svg: { doing: "Drawing", done: "Drew", noun: "a drawing" },
  html: { doing: "Building", done: "Built", noun: "a page" },
  markdown: { doing: "Writing", done: "Wrote", noun: "notes" },
  code: { doing: "Writing", done: "Wrote", noun: "code" },
});
/** The verb while the kind is not known yet. */
const MAKING = Object.freeze({ doing: "Making", done: "Made" });

/** A step under way trails off; any other state ends where its words end. */
const tail = (state) => (state === "doing" ? "…" : "");
const words = (before, code = "", after = "") => ({ before, code, after });

/** The lines of a file a read asked for, as they follow the file's name. */
function linesOf({ start, end }) {
  if (!start) return "";
  if (end === null || end === undefined) return ` from line ${start}`;
  return end === start ? `, line ${start}` : `, lines ${start}–${end}`;
}

/** A look at the code or the web. */
function look(event, state) {
  const { path, query, url, start, end } = event.detail ?? {};
  switch (event.name) {
    case "read_file": {
      const verb = VERBS.read[state];
      if (!path) return words(`${verb} a file${tail(state)}`);
      // A failed read names the file alone: which lines were asked for is beside the point.
      return words(`${verb} `, fileName(path), `${state === "failed" ? "" : linesOf({ start, end })}${tail(state)}`);
    }
    case "search_code": {
      const verb = VERBS.search[state];
      return query ? words(`${verb} the code for “`, query, `”${tail(state)}`) : words(`${verb} the code${tail(state)}`);
    }
    case "list_files": {
      const verb = VERBS.list[state];
      return path ? words(`${verb} the files in `, path, tail(state)) : words(`${verb} the files${tail(state)}`);
    }
    case "web_search":
      return words(`${VERBS.search[state]} the web${query ? ` for ${quoted(query)}` : ""}${tail(state)}`);
    case "web_fetch":
      return words(`${VERBS.read[state]} ${hostOf(url ?? "") || "a web page"}${tail(state)}`);
    case "brief":
      return words({ doing: "Keeping the brief…", done: "Kept a line of the brief", failed: "Couldn't keep a line of the brief", left: "Was keeping the brief" }[state]);
    case "decide":
      return words({ doing: "Putting a decision on the board…", done: "Put a decision on the board", failed: "Couldn't put the decision on the board", left: "Was putting a decision on the board" }[state]);
    case "plan":
      return words({ doing: "Planning it…", done: "Put the plan on the board", failed: "Couldn't put the plan on the board", left: "Was planning it" }[state]);
    case "settle":
      return words({ doing: "Settling a choice…", done: "Settled a choice", failed: "Couldn't settle the choice", left: "Was settling a choice" }[state]);
    case "open_pull_request": {
      const n = Number.isInteger(event.detail?.number) ? ` ${event.detail.number}` : "";
      return words({ doing: `Opening pull request${n}…`, done: `Opened pull request${n}`, failed: `Couldn't open pull request${n}`, left: `Was opening pull request${n}` }[state]);
    }
    case "read_change":
      return words({ doing: "Reading the change…", done: "Read the change", failed: "Couldn't read the change", left: "Was reading the change" }[state]);
    case "go_to_stop":
      return words({ doing: "Moving the walkthrough…", done: "Moved the walkthrough", failed: "Couldn't move the walkthrough", left: "Was moving the walkthrough" }[state]);
    default:
      return words({ doing: "Working…", done: "Finished a step", failed: "A step didn't work", left: "Left a step unfinished" }[state]);
  }
}

/** A walkthrough on its way. One that could not be used was dropped; one that was put up is said by `madeLine`. */
function walk(state) {
  if (state === "failed") return words("Dropped a walkthrough that couldn't be used.");
  return words(state === "left" ? "Was choosing the stops" : state === "done" ? "Chose the stops" : "Choosing the stops…");
}

/** Something else for the board on its way: its verb once its kind is known, its title once it has one. */
function piece(event, state) {
  const kind = KINDS[event.kind];
  if (state === "failed") return words(`Dropped ${kind?.noun ?? "something"} that couldn't be used.`);
  const verb = kind ?? MAKING;
  const what = event.title ? quoted(event.title) : "something for the board";
  if (state === "left") return words(`Was ${verb.doing.toLowerCase()} ${what}`);
  return words(state === "done" ? `${verb.done} ${what}` : `${verb.doing} ${what}…`);
}

/**
 * The project's map on its way: how many parts are named so far, once any are. One that could not be used was
 * dropped; one that was kept is said by `madeLine`.
 */
function map(event, state) {
  if (state === "failed") return words("Dropped a map that couldn't be used.");
  if (state === "left") return words("Was drawing the map");
  if (state === "done") return words("Drew the map");
  const named = event.parts?.length ?? 0;
  return words(`Drawing the map…${named > 0 ? ` ${count(named, "part")} so far` : ""}`);
}

/**
 * The sentence for a step, in the state it stands in.
 *
 * @param {object} event the event that started the step: a `tool` event (its `name` and `detail` say what is
 *   looked at), a `walk` or `board` event (a `board` event's `kind` and `title` say what is being made; the
 *   brain sends them in separate drafts, so the caller passes them together once it knows both), or a `map`
 *   event (its `parts` are the names written so far)
 * @param {StepState} [state]
 * @returns {StepWords|null} `null` for an event that is not a step
 */
export function stepWords(event, state = "doing") {
  if (event?.type === "tool") return look(event, state);
  if (event?.type === "walk") return walk(state);
  if (event?.type === "board") return piece(event, state);
  if (event?.type === "map") return map(event, state);
  return null;
}

/**
 * What the model is doing now, as one sentence, from one of the brain's events.
 *
 * It answers for an event that starts something: the request's own `start` ("… is on it…"; with no model
 * connected, that a demo answer is coming), a `tool` event whose `state` is `start`, a walkthrough being
 * opened, and something else for the board being opened or drafted. A draft of a walkthrough, and a draft that
 * carries neither a title nor a kind, says nothing new. A draft that names only the kind says "… is drawing
 * it…", since the title came in a draft before it. The map says it is being drawn as it is opened, and how
 * many parts it has so far with each draft; a question that waits for a drawing of the map says so (`wait`).
 *
 * @param {object} event one of the brain's events (`brain/route.js`, `brain/turn.js`)
 * @param {string} [name] who is doing it, as the request's `start` event labelled it: "Claude Fable 5.2 is
 *   reading desk.js…". Without a name the sentence stands alone, as a row of the notebook says it:
 *   "Reading desk.js…"
 * @returns {string|null} `null` when the event says nothing new about what the model is doing
 */
export function stepLine(event, name) {
  const led = (sentence) => (name ? `${name} is ${sentence[0].toLowerCase()}${sentence.slice(1)}` : sentence);
  if (event?.type === "start") return event.live === false ? "A demo answer is on its way…" : led("On it…");
  if (event?.type === "wait") return event.for === "map" ? led("Finishing the map first…") : null;
  let said = null;
  if (event?.type === "tool" && event.state === "start") said = look(event, "doing");
  else if (event?.type === "map" && (event.op === "open" || event.op === "draft")) said = map(event, "doing");
  else if (event?.type === "walk" && event.op === "open") said = walk("doing");
  else if (event?.type === "board" && event.op === "open") said = piece({}, "doing");
  else if (event?.type === "board" && event.op === "draft") {
    if (event.title) said = piece(event, "doing");
    else if (KINDS[event.kind]) said = words(`${KINDS[event.kind].doing} it…`);
  }
  return said ? led(`${said.before}${said.code}${said.after}`) : null;
}

/**
 * The same sentence with nothing in it of what the model works on: no file, no lines, no words looked for and
 * no address. It is what a screen that only follows the board is told of a look at the code or the web: that
 * the model reads, searches or lists, and not what. Any other step is said as `stepLine` says it.
 *
 * @param {object} event one of the brain's events
 * @param {string} [name] who is doing it
 * @returns {string|null} "Claude Fable 5.2 is reading a file…"; `null` where `stepLine` has none
 */
export const plainLine = (event, name) => stepLine(event?.type === "tool" ? { ...event, detail: {} } : event, name);

// ───────────────────────────── what was made ─────────────────────────────

const stops = (n) => count(n, "stop");

/**
 * What the model put on the board, or did to what is there, as the label of the row that leads to it.
 *
 * @param {object} event a `walk` event whose `op` is `done` or `go`, or a `board` or `map` event whose `op` is
 *   `done` (a map's `call` is `kept` when the one that stood was answered and nothing was drawn)
 * @returns {string|null} `null` for any other event
 */
export function madeLine(event) {
  if (event?.type === "walk" && event.op === "go") return `Moved the walkthrough to stop ${event.stop}`;
  if (event?.type === "map" && event.op === "done") {
    const size = `${count(event.map?.parts?.length ?? 0, "part")}, ${count(event.map?.links?.length ?? 0, "link")}`;
    return event.call === "kept" ? `The map is drawn already: ${size}` : `Drew the map: ${size}`;
  }
  if (event?.op !== "done" || (event.type !== "walk" && event.type !== "board")) return null;
  if (event.version > 1) return `Revised ${quoted(event.title)} (version ${event.version})`;
  if (event.type === "walk") return `Put up a walkthrough: ${quoted(event.title)}, ${stops(event.stops?.length ?? 0)}`;
  return `Put up ${KINDS[event.kind]?.noun ?? "something"}: ${quoted(event.title)}`;
}

/**
 * The same news as a sentence to be said once, to someone who cannot see the board change.
 *
 * @param {object} event a `walk`, `board` or `map` event whose `op` is `done`
 * @returns {string|null} `null` for any other event
 */
export function outcomeLine(event) {
  if (event?.op !== "done") return null;
  if (event.type === "map") return `The map is on the board: ${count(event.map?.parts?.length ?? 0, "part")}.`;
  if (event.type === "walk") return `A walkthrough is on the board: ${quoted(event.title)}, ${stops(event.stops?.length ?? 0)}.`;
  if (event.type === "board") return `On the board: ${quoted(event.title)}.`;
  return null;
}

/**
 * What of the board went with a question, as it follows "With": the thing the person pointed at, or where
 * they stood.
 *
 * @param {import("./names.js").Named} pick
 * @returns {string} "the desk, a part on the map", "the link from the desk to the server", "stop 4 of “What
 *   Cancel does”", "desk.js, the file you are on", "lines 175–189 of app.js"
 */
function carried(pick) {
  switch (pick.kind) {
    case "part":
      return pick.name ? `${lower(pick.name)}, a part on the map` : "a part on the map";
    case "link":
      return pick.from && pick.to ? `the link from ${lower(pick.from)} to ${lower(pick.to)}` : "a link on the map";
    case "stop":
      return `stop ${pick.stop} of ${pick.title ? quoted(pick.title) : "the walkthrough"}`;
    case "file":
      return `${fileName(pick.path)}, the file you are on`;
    default:
      return `${pickedLines(pick)} of ${fileName(pick.path)}`;
  }
}

/**
 * What went to the model with a question, beside the words.
 *
 * @param {{files?: string[], camera?: boolean, lines?: {path: string, start: number, end: number}|null,
 *   pick?: import("./names.js").Named|null}} [sent] the names of the attached files, whether a picture from the
 *   camera went, and what of the board went: `pick`, as the page names it, or the `lines` picked in a file
 *   from a caller that names nothing else
 * @returns {string|null} "With the desk, a part on the map, design-notes.md and a picture from your camera";
 *   `null` when nothing went
 */
export function withLine(sent) {
  const { files = [], camera = false, lines = null, pick = null } = sent ?? {};
  const parts = [];
  if (pick) parts.push(carried(pick));
  else if (lines?.path && lines.start) parts.push(carried({ kind: "lines", path: lines.path, start: lines.start, end: lines.end || lines.start }));
  parts.push(...files);
  if (camera) parts.push("a picture from your camera");
  return parts.length > 0 ? `With ${listed(parts)}` : null;
}

// ───────────────────────────── how it ended ─────────────────────────────

/**
 * Time spent, in whole seconds.
 *
 * @param {number} ms
 * @returns {string} "12 s", and from a minute up "1 min 15 s"
 */
export function timeSpent(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds} s`;
  const rest = seconds % 60;
  return `${Math.floor(seconds / 60)} min${rest ? ` ${rest} s` : ""}`;
}

/**
 * A model's name read from its id, so that no id is ever shown: "claude-opus-5-5" is "Claude Opus 5.5". A
 * name that is already a name is kept.
 *
 * @param {string|null|undefined} id
 * @returns {string} `""` when no name can be read from it
 */
export function modelLabel(id) {
  const text = String(id ?? "").trim();
  if (/^[A-Z][^\s-]*( [^\s-]+)+$/.test(text)) return text;
  const found = /^claude-([a-z]+)-(\d+)(?:-(\d+))?$/.exec(text.replace(/-\d{8}$/, ""));
  if (!found) return "";
  const [, family, major, minor] = found;
  return `Claude ${family[0].toUpperCase()}${family.slice(1)} ${major}${minor ? `.${minor}` : ""}`;
}

/**
 * How a turn that came back ended, by the reason the brain gave for stopping (`done.stop`). A turn the model
 * declined, or one cut short, is not a finished one.
 *
 * @param {string|null|undefined} stop
 * @returns {{state: "done"|"declined"|"early", word: string, line: string|null}} `line` is the sentence that
 *   says more, for a turn that did not finish
 */
export function ending(stop) {
  if (stop === "refusal") return { state: "declined", word: "Declined", line: "The model would not answer this one." };
  if (!stop || stop === "end_turn") return { state: "done", word: "Done", line: null };
  return { state: "early", word: "Stopped early", line: "It could not finish. Anything it made before that is on the board." };
}

/**
 * Why a question that was stopped was stopped.
 *
 * @param {object} known
 * @param {boolean} known.cancelled the person pressed the question's own Cancel
 * @param {string|null} [known.message] what the desk said as it stopped the question
 * @param {boolean|null} [known.live] whether a call is live now; `null` when that is not known
 * @returns {string}
 */
export function stoppedLine({ cancelled, message = null, live = null }) {
  if (cancelled) return "Cancelled";
  if (/call ended/i.test(message ?? "") || live === false) return "Stopped · the call ended";
  if (/withdrawn/i.test(message ?? "") || live === true) return "Stopped · no longer needed";
  return "Stopped";
}

/** Each reason a sentence was left out of what the persona was given to say, by the brain's code for it. */
const LEFT_OUT = Object.freeze({
  "names the model": "a sentence that names the model",
  "has a phone number": "a sentence with a phone number",
  "is not speech": "code, which is not speech",
  "too long": "the end, which was too long to say aloud",
  "more than a lead-in": "what came after the walkthrough's opening line",
});

/**
 * What was left out of the line the persona was given.
 *
 * @param {string[]} [reasons] the brain's codes (`brain/spoken.js`), each once
 * @returns {string|null} `null` when nothing was left out
 */
export function leftOut(reasons = []) {
  const parts = [...new Set(reasons.map((reason) => LEFT_OUT[reason] ?? "part of the answer"))];
  return parts.length > 0 ? `Left out: ${listed(parts)}.` : null;
}

const again = (line) => ({ line, again: true });
const dead = (line) => ({ line, again: false });

/**
 * Why a question did not finish, as the page says it, and whether asking again can help.
 *
 * @param {object} event the brain's `error` event (`code` is one of the brain's own), or the desk's `ended`
 *   event for a request that was refused or lost (`code` is `refused` or `lost`; `status` is the HTTP status
 *   when the desk passes one, and `message` is the server's own sentence, which is read but never shown).
 *   `files` is how many files went with the question, from a caller that knows: without it, whether too much
 *   was sent is read from the server's sentence
 * @param {string} [name] the model at work on the question
 * @returns {{line: string, again: boolean}}
 */
export function failure(event, name) {
  const { code, status, files } = event ?? {};
  const message = String(event?.message ?? "");
  switch (code) {
    case "cut_off":
      return dead("The answer was too long to finish. Ask about a smaller part.");
    case "too_many_steps":
    case "paused":
    case "as_text":
      return again(`${name || "The model"} couldn't finish this one. Ask again, or ask about a smaller part.`);
    case "key":
    case "model":
      return dead("The model couldn't be reached. Whoever runs this page needs to check its Anthropic key.");
    case "busy":
      return again("The model is busy right now. Ask again in a moment.");
    case "request":
      return dead("The model couldn't take that question as it was sent. Ask it another way.");
    case "network":
      return again("The model couldn't be reached. Ask again in a moment.");
    case "upstream":
      return again("The model had a problem. Ask again.");
    case "deadline":
      return dead("That took too long, so it was stopped. Ask about a smaller part.");
    case "lost":
      return again("The connection dropped before the answer came. Ask again.");
    case "refused": {
      if (status === 404 || /conversation is over/i.test(message)) return dead("This conversation can't be continued. End the call and start a new one.");
      // The server answers 429 both for too many questions in a minute and for a conversation that has had
      // all of its turns, and only its words tell the two apart.
      if (/used all its turns/i.test(message)) return dead("This conversation has reached its limit. Reload the page to start a new one.");
      if (status === 429 || /too many requests/i.test(message)) return again("Too many questions at once. Wait a moment, then ask again.");
      if (status === 409 || /already running/i.test(message)) return again("The last question was still finishing. Ask again.");
      // Removing an attachment helps only a question that had one.
      const tooMuch = files === undefined ? /could not be read|attachment/i.test(message) : files > 0 && status === 400;
      if (tooMuch) return again("That was too much to send at once. Remove an attachment, then ask again.");
      return again("That question didn't go through. Ask again.");
    }
    default:
      return again("Something went wrong while working on that. Ask again.");
  }
}
