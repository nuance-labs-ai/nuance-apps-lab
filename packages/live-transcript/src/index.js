/**
 * Her words, when the session is sending them.
 *
 * With `live_transcript: true` in the session's overrides, the runtime
 * publishes the committed transcript as data events, which the SDK hands to
 * `conversation.onDataEvent(handler)`. Each one looks like:
 *
 * ```json
 * {"kind": "transcript.fragment", "category": "transcript", "id": "…",
 *  "role": "assistant", "text": "You step into the clearing.", "part": 0,
 *  "timestamp_s": 12.4, "suppressed": "", "has_image": false}
 * ```
 *
 * **Two things to know before you build on this.**
 *
 * `live_transcript` is a developer switch, not a product feature: the app
 * server only forwards it when the key's user is internal. An outside
 * developer can set it and will receive nothing, so anything you show from it
 * has to degrade into something sensible rather than look broken.
 *
 * And a fragment is a *part* of a message, keyed by `id`. Parts of the same id
 * belong to one line and arrive in order; a new id is a new line. Treating each
 * fragment as its own line gives you her speech chopped into pieces.
 */

import { withoutNotes } from "./notes.js";

/**
 * The note handling, exported from the package's entry, so an app that wants
 * to strip a runtime note from a line it collected itself does not have to
 * reach into `src/notes.js`.
 */
export { KNOWN_NOTES, isOnlyNote, withoutNotes } from "./notes.js";

/**
 * A space, when two of her utterances have run together.
 *
 * **Fragments carry their own spacing**, so joining them as sent is right
 * almost always: "Y", "ou", "'re" must not become "Y ou 're". The exception
 * is where two utterances end up on one line — she finishes a sentence, the
 * runtime starts another within the gap, and the join reads
 * "Tap a number on the scale.Wise mind is under mindfulness."
 *
 * The test for that is narrow on purpose: the line so far ends in sentence
 * punctuation, and the new piece begins a new sentence — a capital, or an
 * opening quote. Nothing else gets a space, because everything else is the
 * middle of something.
 *
 * **A digit is deliberately not a sentence start.** "3." followed by "5" is
 * 3.5, and a space there would invent a number that was never said. That is
 * the whole reason this is a capital-letter test and not a word test.
 *
 * @param {string} sofar
 * @param {string} piece
 */
function joiner(sofar, piece) {
  if (sofar === "" || piece === "") return "";
  // Either side already has the space.
  if (/\s$/.test(sofar) || /^\s/.test(piece)) return "";
  // A sentence ended, and a new one begins.
  return /[.!?\u2026][)"\u2019\u201d]?$/.test(sofar) && /^[A-Z\u2018\u201c("']/.test(piece)
    ? " "
    : "";
}

/** Roles the runtime sends, and who they are on screen. */
// System notes are the runtime talking to her, not the conversation.
const SPEAKERS = { assistant: "Mira", user: "You" };

/**
 * The kinds this understands.
 *
 * `transcript.fragment` is what a session sends: with `live_transcript` on,
 * the runtime switches to a connection that forwards only committed
 * transcript events. The turn-shaped kinds below are handled because they are
 * the right shape to handle — if the runtime sends them, a turn arrives as
 * one line instead of being inferred from pauses.
 */
const AGENT_DELTA = "agent.text";
const AGENT_STARTED = "agent.turn.started";
const AGENT_ENDED = "agent.turn.ended";
const USER_PARTIAL = "user.transcript";
const USER_ENDED = "user.turn.ended";

/**
 * Collects fragments into lines.
 *
 * @param {object} [options]
 * @param {number} [options.keep] how many finished lines to remember.
 */
export function createTranscript({ keep = 50, gapSeconds = 2.5, now = () => Date.now() / 1000 } = {}) {
  /** @type {{id: string, role: string, who: string, text: string}[]} */
  const lines = [];
  let current = null;

  /** A copy without the bookkeeping timestamp. */
  const strip = ({ at: _at, ...line }) => line;

  /**
   * Take one data event.
   *
   * @returns {{line: object, started: boolean}|null} the line it belongs to and
   *   whether it is a new one, or null if the event is not transcript text.
   */
  function ingest(envelope) {
    if (!envelope || typeof envelope !== "object") return null;

    const turn = turnShaped(envelope);
    if (turn) return turn;

    if (envelope.kind !== "transcript.fragment") return null;

    // The fragment arrives inside an event envelope — `{type, version,
    // category, source, kind, session_id, request_id, timestamp_s, severity,
    // payload}` — with the words in `payload`. Reading `role` and `text` off
    // the envelope finds nothing and silently drops every line.
    //
    // A bare fragment is still accepted, so this works either way.
    const event =
      envelope.payload && typeof envelope.payload === "object" ? envelope.payload : envelope;

    const who = SPEAKERS[event.role];
    if (!who) return null;

    // Runtime annotations ride in the text: camera frame captions,
    // "(User quiet for N seconds)", "(User Connected)", and the standing
    // camera-off instruction to the agent. They are not speech, and with
    // voice only that last one arrives GLUED TO THE FRONT of a real line —
    // so the note comes off and the words after it are kept. See notes.js.
    //
    // U+FFFD goes too. The replacement character is what a decoder leaves
    // where it could not make sense of the bytes, so it is never something
    // anyone said — it arrives mid-word in her lines and renders as a black
    // diamond on screen. Dropped here, in the one place incoming text is
    // normalised, so both a new line and an appended fragment are covered
    // and a fragment that was nothing else falls out as empty below.
    const text = withoutNotes(
      (typeof event.text === "string" ? event.text : "")
        .replace(/\s*\(camera, [\d:]+\)/g, "")
        .replace(/^\s*\(User quiet for [\d.]+ seconds?\)\s*$/, "")
        .replace(/\uFFFD/g, ""),
    );
    /*
     * The runtime took something out of her speech here.
     *
     * `suppressed` carries what was removed — an emotion tag like
     * `[emotion: joy]`, or a tool tag like `<record_open_answer:q2>` — on an
     * otherwise empty fragment. **It is always the start of a new utterance**:
     * she stops, something is stripped, and what follows is a fresh sentence.
     *
     * Dropping it as "no text" loses that boundary, and the next fragment is
     * glued onto the previous line: "what most shaped that answer?G", where
     * the `G` is the first letter of the next utterance.
     *
     * A speaker change or a long enough gap starts a new line anyway, so the
     * boundary matters when she speaks twice in a row.
     */
    if (typeof event.suppressed === "string" && event.suppressed !== "") {
      current = null;
      return null;
    }
    // Fragments are pieces of words, spaces included: keep a bare " ".
    if (text === "") return null;
    // A camera frame's caption ("(camera, 08:08)") is not speech.
    if (event.has_image || /^\s*\(camera, [\d:]+\)\s*$/.test(text)) return null;
    // A re-hearing replaces fragments it supersedes: drop their text.
    if (Array.isArray(event.replaces) && event.replaces.length) {
      for (const line of lines) {
        if (!line.parts) continue;
        const kept = line.parts.filter((p) => !event.replaces.includes(p.id));
        if (kept.length !== line.parts.length) {
          line.parts = kept;
          line.text = kept.map((p) => p.text).join("").replace(/\s+/g, " ").trimStart();
        }
      }
    }

    const id = String(event.id ?? "");
    // The stream's own clock when it has one, otherwise ours. Without a
    // fallback, a stream that sends no timestamp can never show a gap, and two
    // turns from the same speaker minutes apart would run together into one line.
    const stamped = Number(envelope.timestamp_s ?? event.timestamp_s ?? NaN);
    const at = Number.isFinite(stamped) ? stamped : now();

    /*
     * When does a new line start?
     *
     * Not "when the id changes". Her speech arrives a word at a time, and each
     * word is its own message with its own id — so keying on the id puts every
     * word on its own row: "MIRA Pick / MIRA your / MIRA class". The caption,
     * which shows her latest line, would show one word.
     *
     * What actually marks a line is the speaker changing, or a gap in the
     * stream. Words of one sentence arrive together; the next turn comes after
     * a pause. An id that genuinely repeats still groups, so a runtime that
     * sends whole messages works too.
     */
    const sameId = id !== "" && current?.id === id;
    const sameSpeaker = current?.role === event.role;
    const soonEnough = !Number.isFinite(current?.at) || at - current.at <= gapSeconds;

    /*
     * **A line never changes speaker, whatever the id says.**
     *
     * A repeated id does not continue the open line across a change of role.
     * Otherwise a fragment of hers carrying the open user line's id would be
     * appended to it, and the row would keep `role: "user"` while its text
     * grew with her words: the most serious thing a transcript can get wrong.
     *
     * Grouping by id alone is defensible as a grouping rule and dangerous as an
     * answer to "whose words are these". Everything downstream asks the second
     * question: an app that saves that row as the person's entry, or checks an
     * answer against what the person said, would be reading her words as theirs.
     *
     * For the same speaker, a repeated id groups, and so does a small enough
     * gap.
     */
    const started = !current || !sameSpeaker || (!sameId && !soonEnough);

    if (started) {
      current = { id, role: event.role, who, text: text.trimStart(), at, parts: [{ id, text }] };
      lines.push(current);
      while (lines.length > keep) lines.shift();
    } else {
      current.at = Number.isFinite(at) ? at : current.at;
      // Parts of one message, in order. A space keeps words apart without
      // inventing punctuation the runtime did not send.
      // Fragments carry their own spacing ("Y", "ou", "'re", " "): join
      // them as sent. Inserting a space would split words into letters.
      (current.parts ??= []).push({ id, text });
      current.text = `${current.text}${joiner(current.text, text)}${text}`.replace(/\s+/g, " ");
    }

    return { line: current, started };
  }

  /**
   * The turn-shaped kinds, where the runtime says where a turn begins and ends
   * rather than leaving it to be guessed.
   *
   * Deltas are concatenated exactly as they arrive — they carry their own
   * spacing, so inserting a space between them doubles it and trimming one
   * welds words together. That is the opposite of `transcript.fragment`, which
   * sends bare words and needs a space.
   */
  function turnShaped(envelope) {
    const kind = envelope.kind;
    const payload =
      envelope.payload && typeof envelope.payload === "object" ? envelope.payload : envelope;
    const stamped = Number(envelope.timestamp_s ?? payload.timestamp_s ?? NaN);
    const at = Number.isFinite(stamped) ? stamped : now();

    if (kind === AGENT_STARTED) {
      current = { id: String(payload.id ?? `agent-${at}`), role: "assistant", who: SPEAKERS.assistant, text: "", at, ended: null };
      lines.push(current);
      while (lines.length > keep) lines.shift();
      return { line: strip(current), started: true };
    }

    if (kind === AGENT_DELTA) {
      const piece = typeof payload.text === "string" ? payload.text : (payload.delta ?? "");
      if (!piece) return null;
      if (!current || current.role !== "assistant") {
        current = { id: String(payload.id ?? `agent-${at}`), role: "assistant", who: SPEAKERS.assistant, text: "", at, ended: null };
        lines.push(current);
        while (lines.length > keep) lines.shift();
        current.text = piece;
        return { line: strip(current), started: true };
      }
      // No separator: the deltas carry their own.
      current.text += piece;
      current.at = at;
      return { line: strip(current), started: false };
    }

    if (kind === AGENT_ENDED) {
      if (!current || current.role !== "assistant") return null;
      // What she actually said wins over what she drafted.
      if (typeof payload.spoken === "string" && payload.spoken.trim()) current.text = payload.spoken;
      current.ended = payload.reason ?? "completed";
      const line = strip(current);
      current = null;
      return { line, started: false };
    }

    if (kind === USER_PARTIAL || kind === USER_ENDED) {
      const said = typeof payload.text === "string" ? payload.text : "";
      if (!said.trim() && kind === USER_PARTIAL) return null;
      if (!current || current.role !== "user") {
        current = { id: String(payload.id ?? `user-${at}`), role: "user", who: SPEAKERS.user, text: said, at, ended: null };
        lines.push(current);
        while (lines.length > keep) lines.shift();
        const started = { line: strip(current), started: true };
        if (kind === USER_ENDED) { current.ended = "completed"; current = null; }
        return started;
      }
      // A partial is the whole turn so far, not an addition to it.
      current.text = said;
      current.at = at;
      const line = strip(current);
      if (kind === USER_ENDED) { current.ended = "completed"; current = null; }
      return { line, started: false };
    }

    return null;
  }

  return {
    ingest,
    /** Every line so far, oldest first. */
    lines: () => lines.map(({ at: _at, parts: _p, ...line }) => line),
    /** The line being spoken now, or null. */
    current: () => (current ? (({ at: _at, ...line }) => line)(current) : null),
    /** Her most recent line, which is what a caption strip shows. */
    latestFrom: (role = "assistant") => {
      for (let i = lines.length - 1; i >= 0; i -= 1) {
        if (lines[i].role === role) {
          const { at: _at, ...line } = lines[i];
          return line;
        }
      }
      return null;
    },
    clear() {
      lines.length = 0;
      current = null;
    },
  };
}
