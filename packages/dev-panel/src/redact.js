/**
 * Taking the words out of a debug record, and leaving everything else behind.
 *
 * **Why an app would want this.** Some apps carry text nobody else should
 * read. A person practising a skill between therapy sessions says things to
 * the agent that must not land in a developer panel on a shared screen, in a
 * server log, or in a screenshot attached to a pull request — and the point of
 * the panel and the log is that they show everything.
 *
 * So this replaces the *words* and keeps the *record*: what was called, by
 * which name, with which id, which option was picked, what the app answered,
 * how long each step took. A run can still be read. What a person said cannot.
 *
 * It is **off by default**, because most apps have nothing to hide and a panel
 * full of `[private text]` is a worse panel.
 *
 * **The rule is about where a string came from, not where it sits.** Taking
 * every string under a tool's `arguments` or a result's `output` would hide
 * an enum argument and a result the app itself wrote, and "what did the tool
 * return?" is the first question a debug record has to answer.
 *
 * - A **words key** is words whatever it looks like: `text`, `label`, `note`,
 *   `answer` and the rest of `WORDS`. These are the places a person's speech
 *   and the agent's own prose actually live.
 * - Everything else that is a string is kept when it **reads like a code** —
 *   no spaces, short — because that is an enum value, an id, a stage name, a
 *   refusal code or a tool name, none of which anybody ever said out loud.
 * - A string with whitespace in it, or a long one, is prose and goes.
 * - A **result the app produced** stays, because the app wrote it and not the
 *   person. An app that echoes the person's own words back in a result passes
 *   `redactResults: true`, and its results are redacted too.
 *
 * **The one thing this cannot tell apart**, and it should be said plainly: a
 * one-word free-text answer looks exactly like an enum value. `{feeling:
 * "hopeless"}` is kept by the rule above. An app whose arguments can hold a
 * person's words in a field not named in `WORDS` names those fields itself,
 * with the `words` option.
 */

/** What a redacted string reads as. One phrase, so a grep for it is exact. */
export const PRIVATE = "[private text]";

/**
 * Keys whose value is words, whatever shape it arrives in.
 *
 * These are where speech is: what was said, what she drafted, what she called
 * a call, what somebody typed into a free-text field. A key here is redacted
 * with everything under it, so `{note: {said: "…"}}` goes whole.
 */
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
 * long or has a space in it.
 *
 * These are what a run is counted and sorted by, and none of them is written
 * by a person. They hold **outside** a tool's arguments only: `arguments.name`
 * is not a tool name, it is whatever the person was talking about, and there
 * the code rule decides like it does for everything else.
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

/**
 * Does this string read as a code rather than as something somebody said?
 *
 * An empty string has no words in it, so it is kept as it is — `""` tells a
 * reader the field was there and empty, which `[private text]` does not.
 */
export function readsAsCode(value) {
  return value.length <= CODE_MAX && CODE.test(value);
}

/**
 * @param {unknown} value
 * @param {object} how
 * @param {"record"|"arguments"|"result"} how.where which part of a record this is
 * @param {Set<string>} how.words the words keys, the app's own included
 * @param {boolean} how.redactResults whether a result is words too
 * @param {WeakSet} how.seen cycles: a runtime event is not promised to be a tree
 */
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
    // A words key is words all the way down, and it is checked first: a field
    // called `note` inside a result is still what somebody wrote.
    if (how.words.has(key)) {
      out[key] = everything(held, how.seen);
      continue;
    }

    // A structural key keeps its value only outside the arguments, and only
    // when that value is a scalar. An object parked under a structural name is
    // still an object that has to be walked.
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
 * One recorded entry with the words taken out of it.
 *
 * Numbers, booleans, timings, ids, tool names, event kinds, enum arguments and
 * the results the app produced all survive. Prose does not — including the
 * agent's own `label` for a call, which is free text she wrote and can repeat
 * what she was just told.
 *
 * @param {unknown} entry
 * @param {object} [options]
 * @param {string[]} [options.words] more keys whose value is this app's own
 *   free text, for a field a one-word answer could hide in.
 * @param {boolean} [options.redactResults] treat what the app sent back as
 *   words as well, for an app that quotes the person in a result.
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
