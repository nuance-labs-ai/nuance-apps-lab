/**
 * Taking the words out of a report, on the server, before it reaches a log.
 *
 * **This is a second copy of a rule `packages/dev-panel` also holds**, and
 * deliberately so. The page redacts before it posts; this redacts after it
 * receives. The route accepts a POST from anything that can reach it, so it
 * does not take the page's word for it — the same reasoning that already gives
 * `debug.js` its own copy of the data-URL stripper rather than importing the
 * panel's. A package that must run with no install cannot depend on a browser
 * package to keep a promise about a log file.
 *
 * **What it keeps.** Replacing every string inside a tool's arguments and a
 * tool's result would hide an enum argument and a result the app itself
 * wrote, and "what did the tool return?" is the first question anybody has
 * of the log. So the rule is about where a string came from:
 *
 * - A **words key** is words whatever it looks like: `text`, `label`, `note`,
 *   `answer` and the rest of `WORDS`, with everything under it.
 * - Every other string is kept when it **reads like a code** — no spaces,
 *   short — which is an enum value, an id, a stage name, a refusal code or a
 *   tool name, none of which anybody said out loud.
 * - A string with whitespace in it, or a long one, is prose and goes.
 * - A **result the app produced** stays, because the app wrote it. An app that
 *   quotes the person back in a result passes `redactResults: true`.
 *
 * **What it cannot tell apart**, said plainly: a one-word free-text answer
 * looks exactly like an enum value, and is kept. An app with words in a field
 * `WORDS` does not name passes that name in `words`.
 */

/** What a redacted string reads as. One phrase, so a grep for it is exact. */
export const PRIVATE = "[private text]";

/** Keys whose value is words, whatever shape it arrives in, all the way down. */
const WORDS = new Set([
  "text",
  "transcript",
  "content",
  "delta",
  "label",
  "message",
  "utterance",
  "speech",
  "said",
  "says",
  "answer",
  "answers",
  "note",
  "notes",
  "comment",
  "entry",
  "body",
  "question",
  "prompt",
  "reply",
  "words",
]);

/**
 * Keys whose string value is structure rather than speech, even when it is
 * long or has a space in it. Outside a tool's arguments only: `arguments.name`
 * is not a tool name, it is whatever the person was talking about.
 */
const STRUCTURAL = new Set([
  "kind",
  "kindSeen",
  "type",
  "name",
  "callId",
  "call_id",
  "id",
  "requestId",
  "request_id",
  "category",
  "source",
  "role",
  "who",
  "state",
  "status",
  "slot",
  "panel",
]);

/** Keys holding what the app sent back, which the app wrote itself. */
const RESULT = new Set(["output", "results"]);

/** Keys holding what a tool was called with. */
const ARGUMENTS = new Set(["arguments", "args"]);

/** Longer than any code anybody writes, shorter than a sentence worth hiding. */
const CODE_MAX = 64;

/** No whitespace and nothing a sentence needs: an id, an enum, a stage, a code. */
const CODE = /^[\w.:@/+-]*$/;

/** Does this string read as a code rather than as something somebody said? */
export function readsAsCode(value) {
  return value.length <= CODE_MAX && CODE.test(value);
}

function walk(value, how) {
  if (typeof value === "string") {
    if (how.where === "result" && !how.redactResults) return value;
    return readsAsCode(value) ? value : PRIVATE;
  }
  if (value === null || typeof value !== "object") return value;

  if (how.seen.has(value)) return "[circular]";
  how.seen.add(value);

  if (Array.isArray(value)) return value.map((item) => walk(item, how));

  const out = {};
  for (const [key, held] of Object.entries(value)) {
    if (how.words.has(key)) {
      out[key] = everything(held, how.seen);
      continue;
    }

    if (how.where === "record" && STRUCTURAL.has(key) && (held === null || typeof held !== "object")) {
      out[key] = held;
      continue;
    }

    const where = ARGUMENTS.has(key)
      ? "arguments"
      : RESULT.has(key)
        ? "result"
        : how.where === "record"
          ? "record"
          : how.where;
    out[key] = walk(held, { ...how, where });
  }
  return out;
}

/** Everything under a words key, however deep: all of it is what somebody said. */
function everything(value, seen) {
  if (typeof value === "string") return PRIVATE;
  if (value === null || typeof value !== "object") return value;
  if (seen.has(value)) return "[circular]";
  seen.add(value);
  if (Array.isArray(value)) return value.map((item) => everything(item, seen));
  return Object.fromEntries(Object.entries(value).map(([key, held]) => [key, everything(held, seen)]));
}

/**
 * One reported entry with the words taken out of it.
 *
 * @param {unknown} entry
 * @param {object} [options]
 * @param {string[]} [options.words] more keys whose value is this app's own free text.
 * @param {boolean} [options.redactResults] treat what the app sent back as words too.
 * @returns {unknown} a copy; the original is not touched.
 */
export function redactEntry(entry, { words = [], redactResults = false } = {}) {
  if (entry === null || typeof entry !== "object") return entry;
  return walk(entry, {
    where: "record",
    words: words.length === 0 ? WORDS : new Set([...WORDS, ...words]),
    redactResults,
    seen: new WeakSet(),
  });
}
