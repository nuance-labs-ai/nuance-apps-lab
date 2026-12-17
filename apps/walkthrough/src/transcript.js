/**
 * The conversation as lines, and which of them the brain has read.
 *
 * The session sends the person's words and the persona's as they are said.
 * This keeps them as lines in order, takes in what the person types, and
 * tracks each line through a request: fresh (the brain has not read it),
 * held (a request under way carries it), sent (a finished request carried
 * it). A request that fails lets its lines go, so the next one carries them.
 * Words of the person's still being heard after a fresh line of theirs that
 * is whole are the start of what they say next, and a request leaves them.
 */

/**
 * @typedef {object} Line
 * @property {number} id
 * @property {"person"|"persona"} who
 * @property {string} text
 * @property {boolean} typed the person typed it
 * @property {boolean} open more of it may still come
 * @property {boolean} sent a finished request carried it
 * @property {boolean} [aside] the page answered it itself: no request carries it
 * @property {string|null} heldBy the request carrying it now
 * @property {string|null} settledBy the event that settled its words
 * @property {number|null} continues the line this one goes on from: the persona's same reply, cut in two where
 *   a request read it
 */

/**
 * A settled turn's words as the transcript keeps them. The hearing may put a stop or a comma before the first word
 * of a turn that follows another: it is not the person's. Whoever acts on a turn as it is settled reads it so, or
 * the words acted on and the words a hand-off carries would differ.
 *
 * @param {unknown} transcript
 * @returns {string}
 */
export function settledWords(transcript) {
  const heard = String(transcript ?? "").trim();
  return heard.replace(/^[\s.,;:!?…]+/u, "") || heard;
}

export function createTranscript() {
  /** @type {Line[]} */
  const lines = [];
  const listeners = new Set();
  let next = 1;
  /** The line of the persona's that `seal` closed while she was still saying it, as the id her reply began with. */
  let cut = null;

  const changed = (line) => {
    for (const fn of [...listeners]) fn(line);
  };
  const last = () => lines[lines.length - 1];

  function add(who, text, typed = false) {
    const open = last();
    if (open?.open) open.open = false;
    // What the persona says after a request read her line is still the same reply. A turn of the person's ends it.
    const continues = who === "persona" ? cut : null;
    if (who !== "persona") cut = null;
    /** @type {Line} */
    const line = { id: next++, who, text, typed, open: !typed, sent: false, heldBy: null, settledBy: null, continues };
    lines.push(line);
    changed(line);
    return line;
  }

  /** Whether nothing has read `line` yet, so its words may still change. */
  const loose = (line) => !line.sent && !line.aside && line.heldBy === null;
  /** Whether `line` is the person's with its words whole: typed, or settled by the session. */
  const whole = (line) => line.who === "person" && (line.typed || line.settledBy !== null);
  /** The lines no request has carried yet, with words in them. */
  const fresh = () => lines.filter((line) => loose(line) && line.text.trim() !== "");

  /**
   * The fresh lines there are to read now: all of them, but for words of the person's heard after the last
   * fresh line of theirs that is whole. Those are the start of what the person says next, and the turn they
   * settle into is read whole. With no whole line among the fresh ones, words being heard are read as they stand.
   */
  function due() {
    const unread = fresh();
    const end = unread.map(whole).lastIndexOf(true);
    return end === -1 ? unread : unread.filter((line, at) => at <= end || line.who !== "person");
  }

  function said(who, delta) {
    if (delta === "") return;
    const open = last();
    // Words that follow a line a request has read are a line of their own, or no request would ever read them.
    if (open && open.open && open.who === who && !open.typed && loose(open)) {
      open.text += delta;
      changed(open);
    } else add(who, delta);
  }

  /** The person's turn as the persona's reply read it: it replaces the words heard live. */
  function settle(event) {
    const words = settledWords(event.transcript);
    if (words === "") return;
    const spoken = lines.filter((line) => line.who === "person" && !line.typed);
    const by = event.event_id ?? "settled";
    const earlier = event.replaces_event_id ? spoken.find((one) => one.settledBy === event.replaces_event_id) : undefined;
    const line = earlier ?? [...spoken].reverse().find((one) => one.settledBy === null);
    if (!line) {
      add("person", words).settledBy = by;
      return;
    }
    line.settledBy = by;
    line.open = false;
    // A line a request already carries keeps the words that request read.
    if (!loose(line)) return;
    line.text = words;
    changed(line);
    if (!earlier) return;
    // The turn went on after it was first settled: what was heard since is in these words now.
    for (const later of lines.slice(lines.indexOf(line) + 1)) {
      if (later.who !== "person" || later.typed || later.settledBy !== null || !loose(later)) continue;
      later.text = "";
      later.open = false;
      changed(later);
    }
  }

  return {
    /** Take in one session event; events that carry no words are ignored. */
    hear(event) {
      if (event?.type === "session.input_transcript.delta") said("person", String(event.delta ?? ""));
      else if (event?.type === "session.output_transcript.delta") said("persona", String(event.delta ?? ""));
      else if (event?.type === "session.input_transcript.done") settle(event);
      else if (event?.type === "session.output_audio.done") {
        cut = null;
        const open = last();
        if (open?.open && open.who === "persona") {
          open.open = false;
          changed(open);
        }
      }
    },
    /** What the person typed on the page. */
    type(text) {
      return add("person", text.trim(), true);
    },
    /**
     * Close the line being heard, so what is said next is a line of its own.
     * Answers the id of the newest line, or 0 when there is none.
     */
    seal() {
      const open = last();
      if (open?.open) {
        open.open = false;
        if (open.who === "persona") cut = open.continues ?? open.id;
      }
      return open?.id ?? 0;
    },
    fresh,
    due,
    /**
     * The page answered the person's `words` itself: their fresh lines with these words are set aside, and no request
     * carries them. They stay in the conversation as said.
     *
     * @param {string} words
     */
    aside(words) {
      const said = settledWords(words);
      for (const line of lines) if (line.who === "person" && loose(line) && settledWords(line.text) === said) line.aside = true;
    },
    /** Give the lines there are to read to request `task`. */
    hold(task) {
      const held = due();
      for (const line of held) line.heldBy = task;
      return held;
    },
    /** Request `task` ended: its lines are sent, or fresh again. */
    release(task, sent) {
      for (const line of lines) {
        if (line.heldBy !== task) continue;
        line.heldBy = null;
        line.sent = sent;
      }
    },
    all: () => lines,
    /** Forget everything: the brain's thread started over. */
    clear() {
      lines.length = 0;
      cut = null;
    },
    /** Called with each line that is added or changes. */
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
