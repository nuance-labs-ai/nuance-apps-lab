/**
 * One request from the page, checked and turned into the model's user turn.
 *
 * The page sends the part of the conversation the model has not read yet,
 * what the person attached, and what the board is showing. Everything here
 * came from a browser, so it is checked before any of it is used.
 */
import { briefing } from "./map.js";
import { numbered } from "./tools.js";

/** How much effort a turn may ask for. */
export const EFFORTS = Object.freeze(["low", "medium", "high"]);
export const DEFAULT_EFFORT = "medium";

/**
 * From how high the person is looking at a walkthrough: across the project's parts, as a chart of its stops,
 * or at the lines of one stop.
 */
export const ALTITUDES = Object.freeze(["map", "flow", "code"]);

/** The page's own requests on a making thread: its go-ahead, and its carry-on from a hold. */
export const GOES = Object.freeze(["build", "carry"]);
/** The leaves a making turn may be given: `small`, a change that starts on the persona's say-back. */
export const LEAVES = Object.freeze(["small"]);
/** The most seconds a call may say it has left: a day. */
export const LEFT_MAX = 86_400;
/** The longest label and text of a pick on the made page. */
export const PICK_MAX = 80;

const LINES_MAX = 200;
const LINE_MAX = 6_000;
const ATTACHMENTS_MAX = 6;
/** Base64 characters: about 6 MB of image, 20 MB of PDF. */
const IMAGE_MAX = 8_000_000;
const PDF_MAX = 27_000_000;
const TEXT_MAX = 300_000;
const IMAGE_TYPES = Object.freeze(["image/jpeg", "image/png", "image/gif", "image/webp"]);
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** A file name as a short label: no markup, no line breaks. */
const label = (name) => String(name ?? "file").replace(/[<>"\n\r]/g, " ").trim().slice(0, 120) || "file";

/**
 * @typedef {{who: "person"|"persona", text: string, typed: boolean, choice?: true}} Line `choice`: the spoken words
 *   the page acted on for a choice, sent beside its typed "I choose n: …"
 * @typedef {{kind: "image", name: string, mediaType: string, data: string}
 *   | {kind: "pdf", name: string, data: string}
 *   | {kind: "text", name: string, text: string}} Attachment
 * @typedef {{kind: "file", path: string, start: number|null, end: number|null}
 *   | {kind: "walk", id: string, stop: number, altitude?: "map"|"flow"|"code"}
 *   | {kind: "piece", id: string}
 *   | {kind: "map"}
 *   | {kind: "part", id: string}
 *   | {kind: "link", from: string, to: string}
 *   | {kind: "change", row: number, at: "before"|"now", start?: number, end?: number, number?: number, head?: string}
 *   | {kind: "newer"|"other", number: number}} Showing what the board has in
 *   front of the person: a file and
 *   the lines picked in it, a stop of a walkthrough, a piece, or the project's map, one part of it, or the link
 *   from one part to another. A part and a link are named by the ids the map gives its parts. A stop of a
 *   walkthrough comes with the altitude the person sees it from, when the page says; with none, it is the code. A
 *   file of a pull request's change shown at a side is named by its row of the index, never by its path, which is
 *   the author's text, and carries the pull request and head the board has open; `newer` stands for such a row when
 *   that head is not the one the thread has pinned, and `other` for one of another pull request than the thread's
 * @typedef {{kind: "page", part: string|null, label: string, text: string}} Pick what the person pointed at on the made
 *   page, as its script said it: the marked thing's id, its label and its text. The made page's own words: data
 * @typedef {{source: "handoff"|"typed", lines: Line[], attachments: Attachment[], showing: Showing|null, effort: string, hold?: true, card?: true, go?: "build"|"carry", leave?: "small", pick?: Pick, left?: number}} Ask
 *   `hold`: a making thread's question about how something works, in whose turn nothing may be written. `card`: a
 *   making thread's question sent while the page draws the card Build it. `go`: the page's own request on a making
 *   thread, its go-ahead or its carry-on, which a line the person typed never is. `leave`: a making thread's change
 *   that starts on the persona's say-back, held to the `small` leave (`make/writing.js`). `pick`: the thing the
 *   person picked on the made page. `left`: the seconds a making call has left, by the page's clock
 */

/** The made page's words as one short line: no markup, no control character, spaces folded, cut. */
const pageWords = (value) =>
  typeof value === "string"
    ? value
        // Wide and styled letters and digits as their plain ones; control and format characters (zero-width, bidi) out.
        .normalize("NFKC")
        .replace(/\p{Cf}/gu, "")
        .replace(/[\p{Cc}<>"]/gu, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, PICK_MAX)
    : null;

/** What the page says the person picked on the made page, or `null` for anything else. */
function pickFrom(raw) {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw) || raw.kind !== "page") return null;
  const part = raw.part === null || raw.part === undefined ? null : typeof raw.part === "string" && /^[a-z0-9][a-z0-9-]{0,39}$/.test(raw.part) ? raw.part : undefined;
  const label = pageWords(raw.label ?? "");
  const text = pageWords(raw.text ?? "");
  if (part === undefined || label === null || text === null) return null;
  return { kind: "page", part, label, text };
}

function attachmentFrom(raw) {
  if (raw === null || typeof raw !== "object") return null;
  const name = label(raw.name);
  if (raw.kind === "image") {
    if (!IMAGE_TYPES.includes(raw.mediaType)) return null;
    if (typeof raw.data !== "string" || raw.data.length > IMAGE_MAX || !BASE64.test(raw.data)) return null;
    return { kind: "image", name, mediaType: raw.mediaType, data: raw.data };
  }
  if (raw.kind === "pdf") {
    if (typeof raw.data !== "string" || raw.data.length > PDF_MAX || !BASE64.test(raw.data)) return null;
    return { kind: "pdf", name, data: raw.data };
  }
  if (raw.kind === "text") {
    if (typeof raw.text !== "string" || raw.text.length > TEXT_MAX) return null;
    return { kind: "text", name, text: raw.text };
  }
  return null;
}

/**
 * What the page says the board is showing, or `null` for anything else. A page that shows the code alone is
 * never on the map, and sees a stop from no altitude but the code's. Only a thread of pull requests is shown a
 * file of the change.
 */
function showingFrom(raw, shows, pulls) {
  if (raw === null || typeof raw !== "object") return null;
  const line = (value) => (Number.isInteger(value) && value > 0 ? value : null);
  if (raw.kind === "change") {
    if (!pulls || !line(raw.row) || (raw.at !== "before" && raw.at !== "now")) return null;
    const start = line(raw.start);
    const end = line(raw.end);
    const pinned = line(raw.number) && typeof raw.head === "string" && /^[0-9a-f]{40}$/.test(raw.head) ? { number: raw.number, head: raw.head } : {};
    return { kind: "change", row: raw.row, at: raw.at, ...(start && end && end >= start ? { start, end } : {}), ...pinned };
  }
  // On a pull request a path that climbs out of the project's folder is the author's, and never stands in a turn.
  if (raw.kind === "file" && typeof raw.path === "string" && raw.path.length <= 400 && !(pulls && raw.path.startsWith("../"))) {
    const start = line(raw.start);
    const end = line(raw.end);
    return { kind: "file", path: label(raw.path), start: start && end && end >= start ? start : null, end: start && end && end >= start ? end : null };
  }
  if (raw.kind === "walk" && typeof raw.id === "string" && ID.test(raw.id) && line(raw.stop)) {
    return { kind: "walk", id: raw.id, stop: raw.stop, ...(shows.map && ALTITUDES.includes(raw.altitude) ? { altitude: raw.altitude } : {}) };
  }
  if (raw.kind === "piece" && typeof raw.id === "string" && ID.test(raw.id)) return { kind: "piece", id: raw.id };
  if (!shows.map) return null;
  if (raw.kind === "map") return { kind: "map" };
  if (raw.kind === "part" && typeof raw.id === "string" && ID.test(raw.id)) return { kind: "part", id: raw.id };
  if (raw.kind === "link" && [raw.from, raw.to].every((id) => typeof id === "string" && ID.test(id)) && raw.from !== raw.to) {
    return { kind: "link", from: raw.from, to: raw.to };
  }
  return null;
}

/**
 * The page's request as an `Ask`, or why it is not one.
 *
 * @param {unknown} body the request's JSON
 * @param {import("./threads.js").Shows} [shows] what the page that sent it can show, for a request on a thread:
 *   what the page cannot show, the board is not showing
 * @param {{pulls?: boolean}} [thread] `pulls`: the thread is one of pull requests, whose board may show a file of the
 *   change
 * @returns {{ok: true, ask: Ask} | {ok: false, why: string}}
 */
export function askFrom(body, shows = { map: true }, { pulls = false } = {}) {
  if (body === null || typeof body !== "object" || Array.isArray(body)) return { ok: false, why: "the request is not an object" };
  const source = body.source === "typed" ? "typed" : "handoff";
  if (!Array.isArray(body.lines) || body.lines.length > LINES_MAX) return { ok: false, why: "lines must be a list" };
  const lines = [];
  for (const raw of body.lines) {
    if (raw === null || typeof raw !== "object" || typeof raw.text !== "string") return { ok: false, why: "a line has no text" };
    const text = raw.text.replace(/\s+/g, " ").trim().slice(0, LINE_MAX);
    if (text === "") continue;
    const who = raw.who === "persona" ? "persona" : "person";
    // A spoken line the page marks as the words it acted on for a choice: the person's own for the card.
    lines.push({ who, text, typed: raw.typed === true, ...(who === "person" && raw.typed !== true && raw.choice === true ? { choice: true } : {}) });
  }
  const given = Array.isArray(body.attachments) ? body.attachments : [];
  if (given.length > ATTACHMENTS_MAX) return { ok: false, why: `at most ${ATTACHMENTS_MAX} attachments` };
  const attachments = [];
  for (const raw of given) {
    const attachment = attachmentFrom(raw);
    if (!attachment) return { ok: false, why: "an attachment is of a kind or size the page cannot send" };
    attachments.push(attachment);
  }
  if (lines.length === 0 && attachments.length === 0) return { ok: false, why: "there is nothing to answer" };
  const effort = EFFORTS.includes(body.effort) ? body.effort : DEFAULT_EFFORT;
  // A making thread's page marks a question about how something works (nothing may be written in its turn), a question
  // sent under the card Build it, and its own go-ahead and carry-on.
  const pick = pickFrom(body.pick);
  const marks = {
    ...(body.hold === true ? { hold: true } : {}),
    ...(body.card === true ? { card: true } : {}),
    ...(GOES.includes(body.go) ? { go: body.go } : {}),
    ...(LEAVES.includes(body.leave) ? { leave: body.leave } : {}),
    ...(pick ? { pick } : {}),
    // The seconds the call has left, as the page's clock says; absent when it does not know.
    ...(Number.isInteger(body.left) && body.left >= 0 && body.left <= LEFT_MAX ? { left: body.left } : {}),
  };
  return { ok: true, ask: { source, lines, attachments, showing: showingFrom(body.showing, shows, pulls), effort, ...marks } };
}

/** How a stop of a walkthrough looks from each altitude, and the kind of answer that fits there. */
const SEEN_FROM = Object.freeze({
  map: "from the map altitude: the person sees the walkthrough as a path across the project's parts, with this stop's part lit. Answer at that altitude, in parts",
  flow: "at the flow altitude: the person sees the walkthrough as a chart of its stops and what leads to each, with this stop lit. Answer at that altitude, in steps and branches",
  code: "at the code altitude: the person sees this stop's lines lit in its file. Answer at that altitude, in lines",
});

function showingLine(showing) {
  if (showing.kind === "file") {
    const lines = showing.start ? `, and the person has lines ${showing.start} to ${showing.end} selected` : "";
    return `The board is showing the file "${showing.path}"${lines}.`;
  }
  if (showing.kind === "walk") {
    const stop = `The board is showing stop ${showing.stop} of the walkthrough with id "${showing.id}"`;
    return showing.altitude ? `${stop}, ${SEEN_FROM[showing.altitude]}.` : `${stop}.`;
  }
  if (showing.kind === "newer") return `The board has pull request ${showing.number} open at a newer commit; open it again to read it.`;
  if (showing.kind === "other") return `The board has pull request ${showing.number} open; open it to read it.`;
  if (showing.kind === "change") {
    const lines = showing.start ? `, and the person has lines ${showing.start} to ${showing.end} selected` : "";
    return `The board is showing row ${showing.row} of the pull request's change at ${showing.at === "before" ? "Before" : "Now"}${lines}.`;
  }
  if (showing.kind === "map") return "The board is showing the project's map, and the person is looking at the whole of it.";
  if (showing.kind === "part") return `The board is showing the project's map, and the person has the part with id "${showing.id}" open.`;
  if (showing.kind === "link") {
    return `The board is showing the project's map, and the person has picked the link from the part with id "${showing.from}" to the part with id "${showing.to}".`;
  }
  return `The board is showing the piece with id "${showing.id}".`;
}

/**
 * The model's user turn for `ask`: the attachments, then the conversation
 * since its last turn and what the page is showing.
 *
 * @param {Ask} ask
 * @param {string} name the persona's name
 * @param {object} [extra]
 * @param {string} [extra.overview] what the code is, for a thread's first turn
 * @param {import("./map.js").Standing|null} [extra.standing] the project's map as it stands, when the model is
 *   to be told of it: in a thread's first turn (its parts, or that nobody has drawn it), and in a later turn
 *   when a map has been drawn since
 * @param {Map<Attachment, string>} [extra.paths] where each dropped text file can be read from
 * @param {{start: number|null}|null} [extra.pulls] for a thread of pull requests' first turn: that they can be opened
 *   here, and the one open on the board as its call started. In the server's words alone
 * @returns {object[]} content blocks
 */
export function userTurn(ask, name, { overview = "", standing = null, paths = new Map(), pulls = null } = {}) {
  const blocks = [];
  const attached = [];
  for (const attachment of ask.attachments) {
    if (attachment.kind === "image") {
      blocks.push({ type: "image", source: { type: "base64", media_type: attachment.mediaType, data: attachment.data } });
      attached.push(attachment.name);
    } else if (attachment.kind === "pdf") {
      blocks.push({ type: "document", title: attachment.name, source: { type: "base64", media_type: "application/pdf", data: attachment.data } });
      attached.push(attachment.name);
    } else {
      // A dropped file is code like the rest: numbered, and readable again by its path.
      const path = paths.get(attachment) ?? attachment.name;
      blocks.push({ type: "text", text: `<file path="${path}">\n${numbered(attachment.text, 1, Infinity, Infinity).body}\n</file>` });
      attached.push(path);
    }
  }
  const spoken = ask.lines.map((line) => {
    const who = line.who === "persona" ? name : line.typed ? "Person (typed)" : "Person";
    return `${who}: ${line.text}`;
  });
  const parts = [];
  if (overview) parts.push(overview);
  if (standing) parts.push(briefing(standing));
  if (pulls) parts.push(["Pull requests can be opened here.", ...(pulls.start ? [`Pull request ${pulls.start} is open on the board. Open it to read it.`] : [])].join("\n"));
  if (spoken.length > 0) parts.push(`<conversation>\n${spoken.join("\n")}\n</conversation>`);
  if (attached.length > 0) parts.push(`The person attached: ${attached.join(", ")}.`);
  if (ask.showing) parts.push(showingLine(ask.showing));
  parts.push(ask.source === "typed" ? "The person sent this from the page just now." : `${name} handed this to you just now.`);
  blocks.push({ type: "text", text: parts.join("\n\n") });
  return blocks;
}
