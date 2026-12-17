/**
 * The guide: plays a walkthrough one stop at a time, in step with the
 * persona's voice.
 *
 * For each stop the board lights the stop's lines, and the persona is asked
 * to explain them, from the words the model wrote for that stop. The guide
 * moves on when the persona has finished explaining, so what is lit is
 * always what is being said. When the person cuts in, it pauses where it is
 * and lets the conversation go on; it picks up again when asked.
 *
 * The session does not say which of the persona's replies answers which
 * note, so the guide reads the reply itself: a reply counts as the stop's
 * explanation when it is long enough to be one, or says enough of the
 * stop's own words.
 *
 * What it is doing (`phase`):
 * - `idle`: no walkthrough is playing
 * - `lead-in`: the persona is saying the line that comes before the stops
 * - `asked`: the persona has been asked to explain the stop, and has not started
 * - `telling`: the persona is speaking, after being asked
 * - `reading`: the persona is not saying this stop (the session would not take its words, or she stayed
 *   quiet after being asked twice), so it stays lit for the person to read, and then the next stop is lit
 * - `paused`: stopped at a stop, until someone asks to go on
 *
 * While it is paused it also says why (`why`), for whoever shows it: `pressed` (the person paused it on the
 * page), `cut-in` (they spoke over the stop, or took a turn of their own while it was being asked for),
 * `typed` (they typed a question), `long` (her reply ran too long to be one stop) or `ended` (no call is on).
 */

/** How long the guide waits for the persona to start, and how long one reply may run. */
const LEAD_IN_MS = 9_000;
const ANSWER_MS = 9_000;
const REPLY_MS = 90_000;
/** How many times the persona is asked for one stop before the board leaves it to be read. */
const ASKS = 2;
/** How long the persona's cut-off words may keep arriving after she is hushed. */
const HUSH_MS = 2_000;
/** How long a stop the persona could not be asked to explain stays lit, per character of its words. */
const READ_MS_PER_CHAR = 55;
/** A reply that says this share of the stop's own words is the stop's explanation. */
const SHARED_WORDS = 0.3;
/**
 * So is a long one that says some of them: at least this many words, at least this share of the stop's own
 * length, and this share of its words. A line that only fills the air ("Let me pull that up for you") is as
 * long as a short explanation, and says none of the stop.
 */
const EXPLANATION_WORDS = 12;
const EXPLANATION_LENGTH = 0.5;
const SOME_WORDS = 0.15;
/** Words from the person past this many are a turn of theirs, not a murmur of assent. */
const MURMUR_WORDS = 2;

const COMMON = new Set(
  ("about after also because been before being could does doing done each from goes have here into just like made make more most much " +
    "only other over same some such than that their them then there these they this those very what when where which while will with would your")
    .split(" "),
);

/** The words of `text` that carry its content, without their endings, so "listens" and "listening" are one word. */
function contentWords(text) {
  const words = text.toLowerCase().match(/[a-z]{4,}/g) ?? [];
  return new Set(words.filter((word) => !COMMON.has(word)).map((word) => word.replace(/(?:ing|ed|es|s)$/, "")));
}

/** The share of `say`'s content words that `reply` says too. */
export function shared(reply, say) {
  const wanted = contentWords(say);
  if (wanted.size === 0) return 1;
  const heard = contentWords(reply);
  let both = 0;
  for (const word of wanted) if (heard.has(word)) both += 1;
  return both / wanted.size;
}

/**
 * The share of `say`'s content words that `reply` says and `given` did not: what a reply adds to a line the
 * persona was handed to say. A reply that only repeats that line adds nothing, however many of the stop's
 * words the line itself happens to use.
 */
export function added(reply, given, say) {
  const known = contentWords(given);
  const wanted = [...contentWords(say)].filter((word) => !known.has(word));
  if (wanted.length === 0) return 0;
  const heard = contentWords(reply);
  return wanted.filter((word) => heard.has(word)).length / wanted.length;
}

/**
 * The note that asks the persona to explain stop `at` of `walk`. A stop that names no file is a part of the
 * project's map, and the note says the map is where it is lit; the last stop of a walk of a pull request's change
 * names no file and stands on the board.
 */
export function noteFor(walk, at) {
  const stop = walk.stops[at];
  const last = at === walk.stops.length - 1;
  const where = typeof stop.path === "string" || stop.kind === "close" ? "board" : "map";
  return (
    `Stop ${at + 1} of ${walk.stops.length} is lit on the ${where} now: "${stop.label}". ` +
    `Explain it to the person in your own words, and cover all of this: ${stop.say}` +
    (last ? " This is the last stop: after it, ask whether any part needs a closer look." : "")
  );
}

/** Whether what the person said is a plain request to carry on. */
export function asksToGoOn(text) {
  const words = text.toLowerCase().replace(/[^a-z' ]+/g, " ").replace(/\s+/g, " ").trim();
  if (words === "" || words.split(" ").length > 8) return false;
  const filler = "(?:ok|okay|yes|yeah|yep|yup|sure|alright|all right|right|great|cool|got it|i see|thanks|thank you|please|and|so|now|then|let's|lets)";
  const go = "(?:go on|go ahead|continue|carry on|keep going|next|next one|next stop|resume|move on|what's next|whats next|proceed|please do|go for it)";
  const tail = "(?:please|then|now|with it|with the walkthrough|from there)";
  return (
    new RegExp(`^(?:${filler} )*${go}(?: ${tail})*$`).test(words) ||
    /^(?:yes|yeah|yep|yup|sure|ok|okay|please)(?: (?:yes|yeah|please|sure))*$/.test(words)
  );
}

/**
 * @typedef {{id: string, title: string, stops: {path: string, start: number, end: number, label: string, say: string}[]}} Walk
 */

/**
 * @param {object} options
 * @param {object} options.tell how the persona hears from the guide
 * @param {(note: string, onRefused: () => void) => void} options.tell.stop asks the persona to explain a stop;
 *   `onRefused` is called if the session will not take the note
 * @param {() => void} options.tell.hush stops the persona's reply where it stands
 * @param {(note: string) => void} options.tell.context quiet news for the persona
 * @param {(walk: Walk, at: number) => void} options.show puts stop `at` in front of the person
 * @param {(state: {walk: Walk|null, at: number, phase: string, why: string|null}) => void} options.onChange
 *   `why` is why the guide is paused, and `null` while it is not
 * @param {typeof globalThis.setTimeout} [options.setTimeout]
 * @param {typeof globalThis.clearTimeout} [options.clearTimeout]
 */
export function createGuide({ tell, show, onChange, setTimeout: setTimer = globalThis.setTimeout, clearTimeout: clearTimer = globalThis.clearTimeout }) {
  /** @type {Walk|null} */
  let walk = null;
  let at = 0;
  let phase = "idle";
  /** Why the guide is paused; `null` while it is not. */
  let why = null;
  let timer = null;
  /** Whether a call is on: without one the guide only moves the board. */
  let live = true;
  /** The persona's reply as heard so far, and whether she is speaking. */
  let reply = "";
  let speaking = false;
  /** Until when the persona's words belong to a reply the guide cut off. */
  let hushedUntil = 0;
  /** How many words the person has said since the stop was asked for. */
  let cutIn = 0;
  /**
   * The lead-in: whether a reply that was already under way has yet to end, whether the lead-in itself has
   * started, and the line the persona was given to say before the stops.
   */
  let leadIn = { skip: false, heard: false, line: "" };
  /** Whether only the stop's own words, and not a reply's length, can show that the stop was explained. */
  let wordsOnly = false;
  /** How many times the persona has been asked, with a note, for the stop the guide is at. */
  let asks = 0;

  function set(next, because = null) {
    clearTimer(timer);
    timer = null;
    phase = next;
    why = next === "paused" ? because : null;
    onChange({ walk, at, phase, why });
  }
  const after = (ms, fn) => {
    clearTimer(timer);
    timer = setTimer(fn, ms);
  };

  function hush() {
    if (!speaking) return;
    hushedUntil = Date.now() + HUSH_MS;
    tell.hush();
  }

  function advance() {
    if (at + 1 < walk.stops.length) narrate(at + 1);
    else set("idle");
  }

  /** Stop where it is. `told` is what the persona is told about it, if anything; `because` is why, for the page. */
  function pause(told, because) {
    if (!walk || phase === "idle" || phase === "paused") return;
    set("paused", because);
    if (live && told) {
      tell.context(
        `The walkthrough is paused at stop ${at + 1} of ${walk.stops.length}. ${told} ` +
          "When the person wants to go on, hand that off, and the page continues from this stop.",
      );
    }
  }

  /** Leave the stop lit long enough to be read, then move on: the persona is not saying this one. */
  function read() {
    const here = { walk, at };
    set("reading");
    after(Math.max(4_000, walk.stops[at].say.length * READ_MS_PER_CHAR), () => walk === here.walk && at === here.at && phase === "reading" && advance());
  }

  /** Ask the persona, with a note, to explain the stop the guide is at. */
  function ask() {
    asks += 1;
    const here = { walk, at };
    tell.stop(noteFor(walk, at), () => {
      // The session will not take the note, so the persona will not be saying this stop.
      if (walk === here.walk && at === here.at && (phase === "asked" || phase === "telling")) read();
    });
  }

  /**
   * Wait for the persona to explain the stop. A persona that stays quiet is asked again; after that the stop
   * is left to be read and the walkthrough moves on, so one that lost its place never strands the person.
   */
  function wait() {
    set("asked");
    after(ANSWER_MS, () => {
      if (phase !== "asked") return;
      // Words from the person since the stop was asked for are a turn of theirs: the walkthrough waits for them.
      if (cutIn > MURMUR_WORDS) return pause("The person took a turn.", "cut-in");
      if (asks >= ASKS) return read();
      ask();
      wait();
    });
  }

  /** Start waiting for stop `at`'s explanation, from nothing heard. */
  function expect(byWords) {
    cutIn = 0;
    reply = "";
    wordsOnly = byWords;
    wait();
  }

  /** Light stop `to` and ask the persona to explain it. */
  function narrate(to) {
    at = to;
    asks = 0;
    show(walk, at);
    if (!live) return set("paused", "ended");
    expect(false);
    ask();
  }

  /** The persona's reply ended: was it the stop? */
  function replied(reason) {
    if (reason !== "completed") return pause("The person cut in.", "cut-in");
    const count = (text) => text.trim().split(/\s+/).filter(Boolean).length;
    const say = walk.stops[at].say;
    const overlap = shared(reply, say);
    const long = count(reply) >= Math.max(EXPLANATION_WORDS, count(say) * EXPLANATION_LENGTH) && overlap >= SOME_WORDS;
    // The stop before this one, explained late, is not this stop: the board waits for this one's own words.
    const earlier = at > 0 ? shared(reply, walk.stops[at - 1].say) : 0;
    const late = earlier >= SHARED_WORDS && earlier > overlap;
    // After the person took a turn, a long reply may be an answer to them, so only its words can say.
    const told = !late && (overlap >= SHARED_WORDS || (!wordsOnly && cutIn <= MURMUR_WORDS && long));
    if (told) advance();
    else wait();
  }

  return {
    /**
     * Play `given` from stop `from`, once the persona has said the line that
     * comes before it. `line` is that line, as she was given it.
     */
    begin(given, from = 0, line = "") {
      walk = given;
      at = Math.min(Math.max(from, 0), walk.stops.length - 1);
      asks = 0;
      show(walk, at);
      if (!live) return set("paused", "ended");
      // A reply already under way is not the lead-in: the lead-in is the next one to start.
      leadIn = { skip: speaking, heard: false, line };
      reply = "";
      set("lead-in");
      // If the lead-in never comes, the stops start anyway, once the persona is quiet.
      const start = () => {
        if (phase !== "lead-in") return;
        if (speaking) after(2_000, start);
        else narrate(at);
      };
      after(LEAD_IN_MS, start);
    },
    /** Take in one session event. */
    hear(event) {
      if (event.type === "session.output_transcript.delta") {
        speaking = true;
        if (Date.now() < hushedUntil) return;
        if (phase === "lead-in" && !leadIn.skip) {
          leadIn.heard = true;
          reply += String(event.delta ?? "");
        }
        if (phase === "asked") {
          reply = "";
          set("telling");
          after(REPLY_MS, () => phase === "telling" && pause("", "long"));
        }
        if (phase === "telling") reply += String(event.delta ?? "");
      } else if (event.type === "session.output_audio.done") {
        speaking = false;
        if (Date.now() < hushedUntil) {
          hushedUntil = 0;
          return;
        }
        if (phase === "lead-in") {
          if (leadIn.skip) leadIn.skip = false;
          // A lead-in that went on to explain the stop has explained it: the next stop is next. One that only
          // says the line she was given has not, though that line may name what the stop is about.
          else if (leadIn.heard) event.reason === "completed" && added(reply, leadIn.line, walk.stops[at].say) >= SHARED_WORDS ? advance() : narrate(at);
        } else if (phase === "telling") replied(event.reason);
      } else if (event.type === "session.input_transcript.delta") {
        if (phase === "asked" || phase === "telling") cutIn += String(event.delta ?? "").trim().split(/\s+/).filter(Boolean).length;
      }
    },
    /** The person picked stop `to` of `given`, which may be a walkthrough other than the one playing. */
    go(to, given = walk) {
      if (!given || to < 0 || to >= given.stops.length) return;
      hush();
      walk = given;
      narrate(to);
    },
    /** The person stopped it from the page; `told` is what the persona is told, and `because` is why, for the page. */
    pause(told = "The person paused it on the page.", because = "pressed") {
      hush();
      pause(told, because);
    },
    /**
     * The persona handed off in the middle of a walkthrough with nothing new
     * to ask: it wants the stop. Before the first stop has been asked for,
     * the page gives the stop's words as that hand-off's answer, and this
     * says so: the guide then waits for the explanation without asking for
     * it a second time. The lead-in may still come first, so only the stop's
     * own words count as the explanation.
     *
     * @returns {boolean} whether the stop's words are the answer to give
     */
    take() {
      if (phase !== "lead-in") return false;
      expect(true);
      return true;
    },
    /** Carry on from the stop the guide is at, after the persona's next reply. */
    resume() {
      if (walk) this.begin(walk, phase === "idle" ? 0 : at);
    },
    /** A call started or ended. */
    setLive(on) {
      live = on;
      speaking = false;
      hushedUntil = 0;
      if (!on && walk && phase !== "idle") set("paused", "ended");
    },
    /** Forget the walkthrough. */
    clear() {
      walk = null;
      at = 0;
      set("idle");
    },
    get walk() {
      return walk;
    },
    get at() {
      return at;
    },
    get phase() {
      return phase;
    },
    /** Whether a walkthrough is being played right now. */
    get playing() {
      return phase === "lead-in" || phase === "asked" || phase === "telling" || phase === "reading";
    },
    get paused() {
      return walk !== null && phase === "paused";
    },
  };
}
