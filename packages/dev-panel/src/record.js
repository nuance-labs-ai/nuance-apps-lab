/**
 * What the runtime sent, kept in order and in shape. No DOM, so it can be
 * tested without a browser — the panel is only a view over this.
 *
 * **What the SDK gives a client.** There is no
 * `conversation.on("agent.text", …)`: the published SDK has `onChange` for
 * lifecycle, `onEvent` for everything, and `onDataEvent` for the runtime's data
 * events. `onToolCall` is sugar over `onEvent` filtering `tool-call` and handing
 * you `event.call`, which is where the tool's **label** lives. So this listens
 * to `onEvent` alone and sorts the stream out itself.
 *
 * Results are the exception: the app sends them, so nothing emits them as an
 * event. `mountDevPanel` wraps `sendToolResult` to see them.
 */
import { stripMedia } from "./media.js";
import { redactEntry } from "./redact.js";

// A relative path, not the package name, on purpose: a bare specifier needs
// node_modules to resolve, and this module is meant to load with no install
// at all. The two packages always ship together.
import { createTranscript } from "../../live-transcript/src/index.js";

/** How many raw events to keep. Enough for a burst, bounded for a long session. */
const KEEP_RAW = 500;

/**
 * A tool tag in a draft, so the moment she decided on a panel can be timed.
 *
 * Only useful if `*.delta` events reach the client, which on a platform key
 * they do not: every event is then a transcript fragment. The timing simply
 * starts a step later when they are absent, which is why every step is
 * optional.
 */
const TOOL_TAG = /<\s*tool\s*:\s*([a-zA-Z0-9_-]+)/g;

/**
 * @param {object} [options]
 * @param {number} [options.keepRaw]
 * @param {() => number} [options.now] milliseconds, for tests.
 * @param {boolean} [options.redactText] for an app whose words are private:
 *   every string that could be speech leaves as `[private text]`, while enum
 *   arguments, ids, codes and what the app answered with stay readable. See
 *   `redact.js`. Off by default.
 * @param {string[]} [options.redactWords] argument fields of this app's own
 *   that hold a person's words, for the one-word answer the rule in
 *   `redact.js` cannot tell from an enum value.
 * @param {boolean} [options.redactResults] take the words out of what the app
 *   sent back as well, for an app that quotes the person in a result.
 */
export function createRecorder({
  keepRaw = KEEP_RAW,
  now = () => Date.now(),
  redactText = false,
  redactWords = [],
  redactResults = false,
} = {}) {
  const started = now();
  const at = () => (now() - started) / 1000;

  /** @type {Map<string, object>} every tool call, by callId, in arrival order. */
  const calls = new Map();

  /**
   * Results whose call row has not been created yet, by call id.
   *
   * Never unbounded: a result for a call that never arrives at all would
   * otherwise sit here for the life of the session.
   */
  const waiting = new Map();
  /** @type {object[]} the raw event stream. */
  const raw = [];
  /** @type {Map<string, {at: number, text: string, kind: string}>} drafts by request. */
  const drafts = new Map();
  /**
   * The transcript, from the shared module rather than a second copy, so the
   * panel and the page always split her speech into lines by the same rule.
   */
  const transcript = createTranscript({ keep: keepRaw });

  const counts = { calls: 0, answered: 0, events: 0, drafts: 0 };

  /** When each tool was first named in a draft. */
  const tagSeen = new Map();

  /**
   * When each transcript line first appeared, in seconds from the start of
   * recording.
   *
   * The transcript module keeps a timestamp of its own and strips it from
   * `lines()` on the way out, so a row arrives here with no time at all. Its
   * clock is seconds since the epoch, too, while this panel counts from the
   * start of the session — so reading its timestamp would print a wrong number
   * rather than none. The time a line was heard is this recorder's to keep.
   */
  const lineAt = new Map();

  /** Calls waiting for her to speak again, so the last gap can be closed. */
  let awaitingWords = [];

  /**
   * One event from `conversation.onEvent`.
   *
   * @returns {object|null} what it was recorded as, for a caller that wants to
   *   mirror it somewhere.
   */
  function event(incoming) {
    if (!incoming || typeof incoming !== "object") return null;
    const stamp = at();
    counts.events += 1;

    if (incoming.type === "tool-call") {
      const call = incoming.call ?? {};
      const id = String(call.callId ?? `?${counts.calls}`);
      counts.calls += 1;
      const row = {
        at: stamp,
        callId: id,
        name: call.name ?? "?",
        /**
         * When each step happened, in seconds from the start of recording.
         * A step that never happens stays null rather than being guessed.
         */
        timing: {
          // She wrote the tag, if we can see her drafts at all.
          tagSeen: tagSeen.get(call.name) ?? null,
          // The call reached the app.
          called: stamp,
          // The panel went up: the app's first partial result says so.
          drawn: null,
          // The person's answer went back.
          answered: null,
          // She said something next.
          spoke: null,
        },
        // The label is the agent's own words for what she asked for. It is in
        // every call.
        label: call.label ?? "",
        arguments: stripMedia(call.arguments ?? {}),
        results: [],
        open: true,
      };
      calls.set(id, row);
      // A result that arrived before this row did. `onToolCall` is sugar over
      // `onEvent`, so an app that answers inside its tool-call handler answers
      // before this subscriber has even been reached. Its result is held in
      // `waiting` and attached here, so an answered call is not left open.
      for (const early of waiting.get(id) ?? []) attach(row, early);
      waiting.delete(id);
      return { kind: "tool.call", ...row };
    }

    if (incoming.type === "data-event") {
      const data = incoming.event ?? {};
      const payload = data.payload && typeof data.payload === "object" ? data.payload : data;
      const row = {
        at: stamp,
        category: data.category ?? null,
        source: data.source ?? null,
        kind: data.kind ?? null,
        requestId: data.request_id ?? data.requestId ?? null,
        // Stripped here, which is the one place that covers both readers of
        // this row: the Runtime tab draws it, and an app mirroring the recorder
        // posts it to the server. `payload` above stays whole for the logic
        // below, which only ever reads text.
        payload: stripMedia(payload),
      };
      raw.push(row);
      while (raw.length > keepRaw) raw.shift();

      transcript.ingest(data);
      // Whatever that event did to the transcript, anything new is new now.
      for (const line of transcript.lines()) {
        if (!lineAt.has(line.id)) lineAt.set(line.id, stamp);
      }

      // Her next words after a result close the last gap: how long the person
      // waited between answering a panel and hearing anything back.
      if (
        data.kind === "transcript.fragment" &&
        payload.role === "assistant" &&
        awaitingWords.length > 0
      ) {
        for (const call of awaitingWords) call.timing.spoke = stamp;
        awaitingWords = [];
      }

      // Her draft, as she writes it. Joined per request so each one can be read
      // whole, tags and all — which is the point of looking at all.
      if (typeof data.kind === "string" && data.kind.endsWith(".delta")) {
        const key = String(row.requestId ?? "no-request");
        const piece =
          typeof payload.text === "string"
            ? payload.text
            : typeof payload.delta === "string"
              ? payload.delta
              : "";
        const held = drafts.get(key);
        if (held) held.text += piece;
        else {
          drafts.set(key, { at: stamp, kind: data.kind, text: piece });
          counts.drafts += 1;
        }
        // The first time a tool is named in a draft is the earliest moment we
        // could know she wanted that panel.
        for (const [, name] of piece.matchAll(TOOL_TAG)) {
          if (!tagSeen.has(name)) tagSeen.set(name, stamp);
        }
      }
      return { kind: "data-event", ...row };
    }

    // Everything else is lifecycle: keep it in the raw stream so the order is
    // honest, but it has no payload worth joining.
    const row = { at: stamp, category: "sdk", source: "sdk", kind: incoming.type, payload: incoming };
    raw.push(row);
    while (raw.length > keepRaw) raw.shift();
    return { kind: incoming.type, at: stamp };
  }

  /**
   * Put a result on its call, and keep the bookkeeping straight.
   *
   * Separate from `result` because a result can arrive before its call row
   * exists, and then has to be attached later without being counted twice.
   */
  function attach(call, row) {
    call.results.push(row);
    // The app's first result is partial and means "the panel is on screen".
    if (!row.final && call.timing.drawn === null) call.timing.drawn = row.at;
    if (row.final && call.open) {
      call.open = false;
      call.timing.answered = row.at;
      awaitingWords.push(call);
      counts.answered += 1;
    }
  }

  /** A result the app sent back. */
  function result(callId, output, options = {}) {
    const stamp = at();
    const id = String(callId);
    const row = {
      at: stamp,
      output: stripMedia(output),
      final: options.final !== false,
      isError: Boolean(options.isError),
    };

    const call = calls.get(id);
    if (call) {
      attach(call, row);
    } else {
      // **Held, not dropped.** The row will almost always turn up a moment
      // later: the app answered inside `onToolCall`, which runs before this
      // recorder's own subscriber. Dropping it is how a call that was answered
      // stays "open" for the rest of the session.
      const held = waiting.get(id) ?? [];
      held.push(row);
      waiting.set(id, held);
      while (waiting.size > keepRaw) waiting.delete(waiting.keys().next().value);
    }

    return { kind: "tool.result", callId: id, ...row, timing: call?.timing ?? null };
  }

  /** The gaps between steps, in milliseconds. Null where a step never happened. */
  function gaps(timing) {
    const ms = (from, to) =>
      timing[from] === null || timing[to] === null ? null : Math.round((timing[to] - timing[from]) * 1000);
    return {
      tagToCall: ms("tagSeen", "called"),
      callToDrawn: ms("called", "drawn"),
      drawnToAnswered: ms("drawn", "answered"),
      answeredToSpoke: ms("answered", "spoke"),
    };
  }

  const api = {
    event,
    result,
    counts: () => ({ ...counts, open: [...calls.values()].filter((c) => c.open).length }),
    calls: () => [...calls.values()].map((call) => ({ ...call, gaps: gaps(call.timing) })),
    raw: () => [...raw],
    drafts: () => [...drafts.entries()].map(([requestId, d]) => ({ requestId, ...d })),
    lines: () =>
      transcript.lines().map((line) => ({
        ...line,
        who: line.who.toUpperCase(),
        at: lineAt.get(line.id) ?? null,
      })),
    /** Every distinct `kind` seen, for the Runtime tab's filter. */
    kinds: () => [...new Set(raw.map((row) => row.kind).filter(Boolean))].sort(),
  };

  if (!redactText) return api;

  /**
   * The words come out on the way past this line, not on the way in.
   *
   * Going in would be simpler and it would be wrong twice over: the draft
   * scanner reads her text to find the moment she first named a tool, which is
   * where `tag→call` comes from, and the transcript joins fragments into lines
   * by reading them. Redact first and both of those stop working, so the very
   * timings this option promises to keep would be the ones it destroyed.
   *
   * Every way out is wrapped — the six readers the panel draws from and the
   * two return values an app mirrors to its server — so there is no reader
   * left that could hand a caller the words.
   */
  const how = { words: redactWords, redactResults };
  const take = (entry) => redactEntry(entry, how);

  return {
    ...api,
    event: (incoming) => take(api.event(incoming)),
    result: (callId, output, options) => take(api.result(callId, output, options)),
    calls: () => api.calls().map(take),
    raw: () => api.raw().map(take),
    drafts: () => api.drafts().map(take),
    lines: () => api.lines().map(take),
  };
}
