/**
 * Turns what a live call sends into the page's signals (`signals/signals.js`).
 *
 * `push` takes one event at a time: an event of the session's interface, as
 * it was sent (`session.started`, `session.output_transcript.delta`,
 * `response.event`, …), or the SDK's own `session-ended`, which is the only
 * word of an end when the room is stuck. It answers the signals that event
 * comes to, in order, each stamped with the page's own clock: milliseconds
 * since `session.started`.
 *
 * One signal comes of time alone: the end of a task whose last step had
 * nothing in it, once the task has begun no other for LAPSE_MS. `due` answers
 * those ends, and so does the next `push`, after its own signals.
 *
 * No DOM, no network, no SDK: a small state machine over plain objects.
 *
 * `work.step` is not made here. A step is a tool call that ran, and only the
 * desk knows that one did.
 */

/** @typedef {import("../signals/signals.js").Signal} Signal */

/**
 * A remark nobody answered is over once this long has passed with no new
 * word of it: the next words start a new one. Recognized fragments of one
 * remark come at most a few seconds apart, pauses included.
 */
export const REMARK_GAP_MS = 5_000;

/**
 * A task whose step ended with nothing in it (no call, no note, no words) is
 * given this long to begin another step before it is taken to be over. A
 * call the session kept to itself ends a step that way, and the task's next
 * step follows it.
 */
export const LAPSE_MS = 3_500;

const REASONS = ["completed", "interrupted", "revised"];

/** The text of a task's message item: its `output_text` parts, joined. */
function messageText(item) {
  if (typeof item?.content === "string") return item.content;
  if (!Array.isArray(item?.content)) return "";
  return item.content
    .map((part) => (part && typeof part.text === "string" ? part.text : ""))
    .join("")
    .trim();
}

/**
 * @param {object} [parts]
 * @param {() => number} [parts.now] the page's clock, in milliseconds
 * @returns {{
 *   push: (event: unknown) => Signal[],
 *   due: () => Signal[],
 *   dueIn: () => number | null,
 *   end: (id: string) => Signal[],
 *   time: () => number | null,
 *   tasks: () => string[],
 * }}
 *   `due` answers the end of each task whose wait for a further step has run
 *   out, and `dueIn` how long until the next one does, or null when no task
 *   waits. `end` is the page's own word that a task is over: the session
 *   will not go on with it, and has not said so. It answers the task's end,
 *   as failed. `time` is the time a signal made now would carry, or null
 *   outside a call. `tasks` are the tasks handed off and not yet ended.
 */
export function createNormalizer({ now = Date.now } = {}) {
  /** The page's time at `session.started`; null before it. */
  let origin = null;
  let ended = false;
  let last = 0;

  /** The person's remark under way: its words so far. */
  let heard = "";
  /** The next recognized words start a new remark. */
  let fresh = true;
  let heardAt = 0;

  /** She is in a reply: its first words have come and its audio has not ended. */
  let speaking = false;

  /**
   * The tasks under way, by id: the calls and the notes of the step under way, whether it has put anything
   * into words, and its text as it streams.
   * @type {Map<string, {calls: number, called: boolean, notes: number, words: boolean, texts: Map<string, string>}>}
   */
  const open = new Map();
  /** Tasks that ended: what still arrives for one is not a new task. */
  const closed = new Set();
  /**
   * Tasks whose last step ended with nothing in it, by id, and when it did. An answer that was never seen
   * ends that way, and so does a step whose only call the session kept to itself, after which the task
   * goes on. Each is under way until LAPSE_MS has passed with no further step of it.
   * @type {Map<string, number>}
   */
  const lapsing = new Map();
  /**
   * Tasks taken to be over on a step that ended with no call and no note in it. One is under way after all
   * when a later step of it begins.
   */
  const lapsed = new Set();

  function time() {
    if (origin === null || ended) return null;
    last = Math.max(last, Math.round(now() - origin));
    return last;
  }

  /** The task's record, opening it when its hand-off was never heard. */
  function task(id, t, out) {
    if (closed.has(id)) return null;
    let record = open.get(id);
    if (!record) {
      record = { calls: 0, called: false, notes: 0, words: false, texts: new Map() };
      open.set(id, record);
      out.push({ t, type: "work.start", id });
    }
    return record;
  }

  function endTask(id, ok, t, out) {
    if (!open.has(id)) return;
    open.delete(id);
    lapsing.delete(id);
    closed.add(id);
    out.push({ t, type: "work.end", id, ok });
  }

  /** Ends each task whose last step had nothing in it and that has begun no other for LAPSE_MS. */
  function lapse(t, out) {
    for (const [id, at] of lapsing) {
      if (t - at < LAPSE_MS) continue;
      endTask(id, true, t, out);
      lapsed.add(id);
    }
  }

  /** One event of the work on a task. */
  function work(id, inner, t, out) {
    const kind = typeof inner?.type === "string" ? inner.type : "";
    if (kind === "response.created") {
      // Another step: a task whose last one had nothing in it goes on, and one that lapsed is under way after all.
      lapsing.delete(id);
      if (lapsed.delete(id)) closed.delete(id);
    } else if (lapsing.has(id) && kind !== "response.failed") {
      // Short of a step or a failure, what arrives for a task that waits for its next step changes nothing.
      return;
    }
    const record = task(id, t, out);
    if (!record) return;
    switch (kind) {
      case "response.created":
        // A step began: what the last one made is behind it.
        record.calls = 0;
        record.notes = 0;
        record.words = false;
        record.texts.clear();
        break;
      case "response.output_text.delta":
        if (typeof inner.item_id === "string" && typeof inner.delta === "string") {
          record.texts.set(inner.item_id, (record.texts.get(inner.item_id) ?? "") + inner.delta);
          if (inner.delta.trim() !== "") record.words = true;
        }
        break;
      case "response.output_text.done":
        if (typeof inner.item_id === "string" && typeof inner.text === "string") {
          record.texts.set(inner.item_id, inner.text);
          if (inner.text.trim() !== "") record.words = true;
        }
        break;
      case "response.output_item.done": {
        const item = inner.item;
        if (item?.type === "function_call") {
          record.calls += 1;
          record.called = true;
        } else if (item?.type === "message") {
          const text = messageText(item) || String(record.texts.get(item.id) ?? "").trim();
          if (item.phase === "final_answer") {
            endTask(id, true, t, out);
          } else {
            if (item.phase === "commentary") record.notes += 1;
            if (text) {
              record.words = true;
              out.push({ t, type: "work.note", id, text });
            }
          }
        }
        break;
      }
      case "response.completed":
        // A step with a call in it waits for the call's result. One that ends on a note and no call made a
        // call the session kept to itself, and the task goes on. One that ends on other words is taken for
        // the task's last, until a later step says otherwise. One with nothing in it is either: a call
        // kept with no word beside it, or an answer never seen. The task has LAPSE_MS to begin another.
        // A call is kept only when it repeats one the task has made: a task that has made none had nothing
        // to do, and is over.
        if (record.calls > 0 || record.notes > 0) break;
        if (record.words || !record.called) {
          endTask(id, true, t, out);
          lapsed.add(id);
        } else {
          lapsing.set(id, t);
        }
        break;
      case "response.failed":
        endTask(id, false, t, out);
        break;
      default:
        break;
    }
  }

  /**
   * @param {unknown} event
   * @returns {Signal[]}
   */
  function push(event) {
    if (!event || typeof event !== "object") return [];
    const raw = /** @type {Record<string, any>} */ (event);
    const type = typeof raw.type === "string" ? raw.type : "";

    if (type === "session.started") {
      if (origin !== null) return [];
      origin = now();
      last = 0;
      return [{ t: 0, type: "call.start" }];
    }
    const t = time();
    if (t === null) return [];

    /** @type {Signal[]} */
    const out = [];
    switch (type) {
      case "session.input_transcript.delta": {
        const delta = typeof raw.delta === "string" ? raw.delta : "";
        if (delta === "") break;
        if (fresh || t - heardAt > REMARK_GAP_MS) heard = "";
        fresh = false;
        heardAt = t;
        heard += delta;
        out.push({ t, type: "user.words", text: heard.trim() });
        break;
      }
      case "session.input_transcript.done": {
        const settled = typeof raw.transcript === "string" ? raw.transcript.trim() : heard.trim();
        fresh = true;
        out.push({ t, type: "user.turn", text: settled });
        break;
      }
      case "session.output_transcript.delta": {
        const delta = typeof raw.delta === "string" ? raw.delta : "";
        if (delta === "") break;
        if (!speaking) {
          speaking = true;
          // Her reply opened: what the person said before it is a remark of its own.
          fresh = true;
          out.push({ t, type: "agent.voice.start" });
        }
        out.push({ t, type: "agent.words", text: delta });
        break;
      }
      case "session.output_audio.done": {
        // A reply whose words never arrived still spoke: its start is made here, so the two stay a pair.
        if (!speaking) out.push({ t, type: "agent.voice.start" });
        speaking = false;
        /** @type {Signal} */
        const end = { t, type: "agent.voice.end", reason: REASONS.includes(raw.reason) ? raw.reason : "completed" };
        if (typeof raw.delegation_id === "string" && raw.delegation_id !== "") end.work = raw.delegation_id;
        out.push(end);
        break;
      }
      case "session.delegation.created": {
        const id = raw.delegation?.id;
        if (typeof id === "string" && id !== "") task(id, t, out);
        break;
      }
      case "response.event":
        if (typeof raw.delegation_id === "string" && raw.delegation_id !== "") work(raw.delegation_id, raw.event, t, out);
        break;
      case "info":
        // A task the session withdrew.
        if (raw.code === "delegation_cancelled" && typeof raw.delegation_id === "string") endTask(raw.delegation_id, false, t, out);
        break;
      case "session.closed":
      case "session-ended":
        ended = true;
        out.push({ t, type: "call.end" });
        break;
      default:
        break;
    }
    // After the event's own signals, so a step that begins as its task's wait runs out is in time.
    if (!ended) lapse(t, out);
    return out;
  }

  /** @returns {Signal[]} */
  function due() {
    const t = time();
    if (t === null) return [];
    /** @type {Signal[]} */
    const out = [];
    lapse(t, out);
    return out;
  }

  function dueIn() {
    const t = time();
    if (t === null || lapsing.size === 0) return null;
    return Math.max(0, Math.min(...lapsing.values()) + LAPSE_MS - t);
  }

  /**
   * @param {string} id
   * @returns {Signal[]}
   */
  function end(id) {
    const t = time();
    if (t === null) return [];
    /** @type {Signal[]} */
    const out = [];
    endTask(id, false, t, out);
    return out;
  }

  return { push, due, dueIn, end, time, tasks: () => [...open.keys()] };
}
