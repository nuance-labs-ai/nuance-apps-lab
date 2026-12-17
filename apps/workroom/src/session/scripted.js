/**
 * Scripted sessions: calls with nobody on the other end.
 *
 * A demo is a small program that says who speaks when and what the worker
 * does; a timeline is a list of signals with their times. Either is played
 * in real time through the same bus and the same desk as a live call, so the
 * stage, the attention model and the instruments behave as they would in
 * one. This is how the page is shown, tried and tuned without a key or a
 * microphone.
 *
 * In a scripted call the person can still type. What they type is treated as
 * said aloud, and a stand-in answers it the way the persona would answer a
 * remark of that kind, so "wait", "make it blue" and "okay, go on" can be
 * tried against a task that is running. One voice speaks at a time: a typed
 * remark cuts off the persona, as a spoken one would, and the demo's own
 * person, who gives way to the one at the keyboard. While work is held on
 * what was typed, the demo waits: it is the person's to let go.
 *
 * The person can also mark a place with the vanishing pen. What the page
 * read of the mark is shown where their words are, the stand-in says what it
 * is when nobody is speaking and nothing of hers is in hand, and for twenty
 * seconds it is what "this" means in what they type. It says the place in
 * the instrument's words for a person, where the reading carries them: by
 * no id, and never as the tools spell it.
 *
 * A demo's own person can mark a place too, draw a line on the board, and
 * bring an instrument in front. The page's pen and the desk are asked for
 * each; where there is none to ask, the script plays on without it.
 */
import { readRemark, readReply } from "../attention/lexicon.js";
import { MARK_MS } from "../prompt.js";
import { WITH_MS, createHeard } from "./heard.js";

/** @typedef {import("./contract.js").Reading} Reading */
/** @typedef {import("./contract.js").Session} Session */
/** @typedef {import("./contract.js").SessionParts} SessionParts */
/** @typedef {import("../signals/signals.js").Signal} Signal */

/** How fast people and the persona speak, in words a second. */
const USER_PACE = 3;
const AGENT_PACE = 2.9;
/** The microphone gate opens this long after a sound starts and closes this long after it stops. */
const GATE_OPEN_MS = 150;
const GATE_HANG_MS = 500;
/** Recognized words run this far behind the voice. */
const WORDS_LAG_MS = 450;
/** The stand-in starts its answer this long after a typed remark ends. */
const ANSWER_MS = 600;
/** The stand-in starts to say what a mark is this long after the page read it. */
const MARK_ANSWER_MS = 500;
/** How often a demo that waits for the person to let the work go looks again. */
const GATE_MS = 100;
/** What the stand-in says when stopped work has sat in silence: a question the attention model reads as an offer to go on. */
const OFFER = "Want me to pick it back up?";

/**
 * A sentence about a marked place, ended: with a full stop, unless the place's own words end it. A note that
 * asks ("Ready to ship?"), a title that is a sentence, words that were cut ("…") and a line of code (";")
 * bring their own end, and a full stop after it is said by nobody.
 *
 * @param {string} words
 */
const ended = (words) => (/[.?!…;]$/.test(words) ? words : `${words}.`);

/** How many demo calls this page has played. Each call's number goes before the names of its tasks. */
let played = 0;

/**
 * @typedef {object} Clock
 * @property {() => number} now milliseconds, from any fixed start
 * @property {(ms: number) => Promise<void>} wait
 */

/** @type {Clock} */
const REAL = {
  now: () => performance.now(),
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

class Ended extends Error {}

/** Lets the end of the call pass, which is how a script is stopped; anything else thrown is logged. */
const quiet = (error) => {
  if (!(error instanceof Ended)) console.error(error);
};

const split = (text) => String(text).split(/\s+/).filter(Boolean);

/**
 * What a script is given to play a call with. One voice speaks at a time: a line waits for the one before it.
 *
 * @typedef {object} Play
 * @property {(text: string) => Promise<void>} user the person says this; resolves when they stop
 * @property {(text: string, how?: {work?: string}) => Promise<void>} agent
 *   the persona says this; resolves when she stops, or is cut off by what the person types. `work` is the
 *   script's name of the task whose answer the line is.
 * @property {(ms: number) => Promise<void>} wait
 * @property {(ms: number) => Promise<void>} noise a sound that opens the microphone gate and brings no words
 * @property {(id: string, run: (work: Work) => Promise<void>) => Promise<void>} task
 *   the persona hands a task off; resolves when it has ended. Do not await it to let the call go on beside the work.
 *   `id` is the script's own name for the task. On the bus and at the desk the call's number goes before it,
 *   so the same demo played again names new tasks.
 * @property {(where?: "canvas" | "persona" | "chrome", kind?: "pointer" | "key") => Promise<void>} hands
 *   the demo's person touches the page; waits while the work is held on what was typed
 * @property {(ref: string) => Promise<import("./contract.js").Reading | null>} mark
 *   the demo's person rings a place of the instrument in front with the vanishing pen. The page draws the ink
 *   and reads it; the reading is shown where the page shows what it heard. It puts no hands on the bus. The
 *   stand-in says nothing of it: the script answers. For twenty seconds it is what "this" means in what the
 *   person types, as a mark of their own is. Resolves with the reading, or null where there is no pen or the
 *   place is not on screen.
 * @property {(op: import("../instruments/contract.js").Op) => Promise<void>} draw
 *   the demo's person draws on the board with its own pen: seen being drawn where the page can, and made as
 *   a change by hand
 * @property {(id: import("../instruments/contract.js").InstrumentId) => Promise<void>} front
 *   the demo's person brings an instrument in front by its tab: a look, which holds nothing
 *
 * @typedef {object} Work
 * @property {(name: string, args: Record<string, unknown>) => Promise<string>} call runs a tool on the desk; waits while the work is held
 * @property {(text: string) => void} note
 * @property {(ms: number) => Promise<void>} think the worker's time between steps
 *
 * @typedef {object} Demo
 * @property {string} id
 * @property {string} title
 * @property {string} about one line on what it shows
 * @property {boolean} [paced] its calls are answered as their changes are drawn, as a live call's are: a step's
 *   calls are made together (await them together), and the stage turns for work that lasts
 * @property {(play: Play) => Promise<void>} run
 */

/** How the stand-in answers a typed remark, by what the remark is. A null says nothing. */
const ANSWERS = Object.freeze({
  approve: null,
  none: null,
  steer: "Sure, on it.",
  muse: null,
  ask: "It reads best that way next to the rest.",
  chat: "Ha. Tell me more, what happened then?",
  side: "Of course. What is it?",
  resume: "Picking it back up.",
  bid: "Of course. I'll stop here. What's on your mind?",
  stop: "Okay, stopping. What's up?",
  "stop?": "Okay, stopping. What's up?",
});

/**
 * What both kinds of scripted call share: the clock, the signals, her captions and the person's words.
 *
 * @param {SessionParts} parts
 * @param {Clock} clock
 */
function createCall(parts, clock) {
  const { bus, show } = parts;
  /** @type {import("./contract.js").CallState} */
  let state = "idle";
  let startedAt = 0;
  let live = false;
  let calls = 0;
  /** Ends the line she is saying, where she is in it. Null while she is not speaking. @type {(() => void) | null} */
  let cutLine = null;
  /** Ends what the demo's person is saying, or the sound they are making, where it is. Null otherwise. @type {(() => void) | null} */
  let hushRemark = null;
  /** The microphone gate is open on the person's words, and when it last closed on them. */
  let voiced = false;
  let voicedAt = -Infinity;
  /** The row that shows what the page heard, and the one thing that writes it: the person's words, and what a mark of theirs was read as. */
  const row = createHeard({ show, now: () => clock.now(), front: () => parts.desk?.front?.() });

  const t = () => Math.max(0, Math.round(clock.now() - startedAt));
  const emit = (signal) => {
    if (live) bus.emit({ t: t(), ...signal });
  };
  const wait = async (ms) => {
    if (!live) throw new Ended();
    await clock.wait(ms);
    if (!live) throw new Ended();
  };
  const set = (next, more = {}) => {
    state = next;
    show({ state, ...more });
  };

  return {
    t,
    emit,
    wait,
    set,
    /** The person's remark as far as it has been heard, into the row that shows it. */
    hear: row.words,
    state: () => state,
    live: () => live,
    nextCall: () => `c${(calls += 1)}`,
    /** @param {boolean} [paced] the call's work is answered as it is drawn */
    begin(paced = false) {
      startedAt = clock.now();
      live = true;
      bus.emit({ t: 0, type: "call.start", ...(paced ? { paced: true } : {}) });
    },
    finish() {
      if (live) bus.emit({ t: t(), type: "call.end" });
      live = false;
    },
    /**
     * The person speaks: the gate opens, words are recognized a little behind the voice, the gate closes.
     *
     * @param {string} text
     * @param {{yields?: boolean}} [how] `yields`: the remark is the demo's, and stops where it is when hushed
     * @returns {Promise<boolean>} whether any of it was heard: a remark hushed before its first word was not said
     */
    async user(text, { yields = false } = {}) {
      if (!live) throw new Ended();
      // A remark begins: what the row is made from is theirs from its first word.
      row.begin();
      const words = split(text);
      const ms = Math.max(400, Math.round((words.length / USER_PACE) * 1000));
      const from = clock.now();
      let hushed = false;
      const hush = new Promise((resolve) => {
        if (!yields) return;
        hushRemark = () => {
          hushed = true;
          resolve();
        };
      });
      /** A wait that being hushed ends early. */
      const pause = (wanted) => Promise.race([wait(wanted), hush]);
      let heard = "";
      try {
        await pause(GATE_OPEN_MS);
        // Not a sound yet: nothing was heard.
        if (hushed) return false;
        emit({ type: "user.voice.start" });
        voiced = true;
        for (let said = 1; said <= words.length && !hushed; said += 1) {
          const due = from + WORDS_LAG_MS + (said / USER_PACE) * 1000;
          await pause(Math.max(0, due - clock.now()));
          if (hushed) break;
          heard = words.slice(0, said).join(" ");
          emit({ type: "user.words", text: heard });
          row.words(heard);
        }
        if (!hushed) await pause(Math.max(0, from + ms + GATE_HANG_MS - clock.now()));
        emit({ type: "user.voice.end" });
        voiced = false;
        voicedAt = clock.now();
        // Cut short: what was heard is the remark, and it settles at once. A sound that brought no word said nothing.
        if (hushed) {
          if (heard) emit({ type: "user.turn", text: heard });
          return heard !== "";
        }
      } finally {
        if (yields) hushRemark = null;
      }
      await wait(350);
      emit({ type: "user.turn", text });
      return true;
    },
    /**
     * A sound at the microphone that brings no words: the gate opens for it and shuts. The demo's own stops
     * where it is when hushed.
     */
    async sound(ms) {
      if (!live) throw new Ended();
      const hush = new Promise((resolve) => {
        hushRemark = resolve;
      });
      emit({ type: "user.voice.start" });
      try {
        await Promise.race([wait(ms), hush]);
      } finally {
        hushRemark = null;
      }
      emit({ type: "user.voice.end" });
    },
    /** The demo's person gives way to the one at the keyboard. Does nothing while they are silent. */
    hush() {
      if (hushRemark) hushRemark();
    },
    /**
     * The page read a mark of the person's. What it was read as goes in the row that shows what the page
     * heard: after their words, when they are speaking or have just been, and by itself otherwise. It stays
     * there beside what they say next, until she next speaks, or until they begin a remark with the mark over
     * twenty seconds old.
     *
     * @param {string} short what the mark was read as, in a few words
     * @param {{stays?: boolean, on?: string | null, ref?: string | null, also?: string | null}} [how] `stays`: false
     *   for a mark on no place, which is shown by itself and no longer; `on`: the instrument the mark was made
     *   on, or null for her own panel; `ref` and `also`: the place and its second place as the reading names
     *   them, by which the row knows a place from another that is read as the same few words
     */
    read(short, { stays = true, on = null, ref = null, also = null } = {}) {
      if (!live) return;
      row.mark(short, { spoken: voiced || clock.now() - voicedAt <= WITH_MS, stays, on, ref, also });
    },
    /**
     * The persona speaks: her words arrive as she says them, until the line is said or she is cut off.
     *
     * @param {string} text
     * @param {{work?: string}} [how] `work`: the task whose answer the line is
     * @returns {Promise<string>} her words, as far as she got
     */
    async agent(text, { work } = {}) {
      if (!live) throw new Ended();
      // A mark the person made before this has had its answer.
      row.answered();
      let cut = false;
      const cutOff = new Promise((resolve) => {
        cutLine = () => {
          cut = true;
          resolve();
        };
      });
      /** A wait that being cut off ends early. */
      const pause = (ms) => Promise.race([wait(ms), cutOff]);
      emit({ type: "agent.voice.start" });
      show({ caption: "", speaking: true });
      let caption = "";
      try {
        for (const word of split(text)) {
          await pause(1000 / AGENT_PACE);
          if (cut) break;
          caption = caption ? `${caption} ${word}` : word;
          emit({ type: "agent.words", text: word });
          show({ caption });
        }
        if (!cut) await pause(250);
        const end = { type: "agent.voice.end", reason: cut ? "interrupted" : "completed" };
        emit(work ? { ...end, work } : end);
      } finally {
        cutLine = null;
        show({ speaking: false });
      }
      return caption;
    },
    /** The person's voice cuts her off where she is. Does nothing while she is not speaking. */
    cut() {
      if (cutLine) cutLine();
    },
  };
}

/**
 * Whose turn it is to speak: one voice at a time. A turn waits for the one speaking to end. What the person
 * types is spoken before the demo's own lines that are waiting.
 *
 * `take` settles with what `speak` answers.
 */
function createFloor() {
  /** Turns waiting to speak, in the order they will. @type {{typed: boolean, begin: () => void}[]} */
  const waiting = [];
  let taken = false;

  function next() {
    if (taken || !waiting.length) return;
    taken = true;
    waiting.shift().begin();
  }

  return {
    /**
     * @param {() => Promise<unknown>} speak says the turn; called when the floor is free, at once when it is now
     * @param {boolean} [typed] the person typed it
     * @returns {Promise<unknown>} settles as `speak` does, when the turn is over
     */
    take(speak, typed = false) {
      return new Promise((resolve, reject) => {
        const over = (settle) => (value) => {
          taken = false;
          next();
          settle(value);
        };
        const turn = { typed, begin: () => speak().then(over(resolve), over(reject)) };
        // Typed turns keep their own order, ahead of the demo's.
        const behind = typed ? waiting.findIndex((each) => !each.typed) : -1;
        if (behind < 0) waiting.push(turn);
        else waiting.splice(behind, 0, turn);
        next();
      });
    },
    /** True while something the person typed waits to be spoken. */
    typed: () => waiting.some((turn) => turn.typed),
    /** True while nobody is speaking and nobody waits to. */
    free: () => !taken && !waiting.length,
  };
}

/**
 * A call played from a demo.
 *
 * @param {SessionParts & {demo: Demo, clock?: Clock}} parts
 * @returns {Session}
 */
export function createScriptedSession(parts) {
  const { desk, demo, clock = REAL } = parts;
  const call = createCall(parts, clock);
  const floor = createFloor();
  /** This call's number among the page's demo calls. */
  let number = 0;
  /** Her last line, as far as she got with it, while nothing has been said since. */
  let last = "";
  /** She has offered, in the hold that stands, to pick the work back up. */
  let offered = false;
  /**
   * The last remark spoken was one the person typed, and not one that sends her on with the work: a hold that
   * follows it is theirs. A line of the demo's own, hers or its person's, ends that: a hold that comes while
   * the script speaks is the script's.
   */
  let typedLast = false;
  /** A hold stands, whoever the work is held by. */
  let stands = false;
  /** The work is held on what the person typed: the demo waits for them to let it go. */
  let waits = false;
  /** How many of the demo's tasks are under way. */
  let working = 0;
  /**
   * The newest mark that named a place, the person's or the demo's own person's: what the page read, when,
   * the instrument it was made on (none for a mark on her panel), and whether the stand-in has spoken of it
   * or has the floor to. For twenty seconds it is what "this", "that" and "it" mean in what the person types.
   * @type {{reading: Reading, at: number, front: string | null, told: boolean} | null}
   */
  let marked = null;

  /** A task as this call names it: the script's own name is the same in every call the demo is played in. */
  const named = (id) => `${number}:${id}`;

  /** Something of hers is in hand: a task of the demo is under way and the work is not held. A hold is not her working. */
  const busy = () => working > 0 && !stands;

  /**
   * What the stand-in says a marked place is: in the instrument's own words for a person where it has some
   * (`Reading.aloud`: no id of the instrument's, what is hers "my" and what is theirs "your"), and otherwise
   * in the line the instrument tells the place by, which can then be said as it is. The stand-in words no
   * place itself.
   *
   * @param {Reading} reading
   */
  const thatIs = (reading) => (reading.on === "persona" ? "That's me." : ended(`That's ${reading.aloud || reading.said}`));

  /**
   * The mark that "this", "that" or "it" means in a remark, as it is typed: the person's newest, while it is
   * under twenty seconds old and the instrument it was made on is still in front. Null when the words name
   * no such thing, or there is no such mark.
   *
   * @param {string} text
   */
  const meant = (text) => {
    if (marked === null || clock.now() - marked.at > MARK_MS || !/\b(this|that|it)\b/i.test(text)) return null;
    return marked.front === null || (desk.front?.() ?? marked.front) === marked.front ? marked : null;
  };

  /**
   * How the stand-in answers a request that means a marked place: with the place it is for, in the instrument's
   * words for a person where it has some and otherwise in the few words the page shows. While her work is under
   * way she answers in a breath, as the persona is told to answer steering ("with a word or two"): the
   * attention model takes a reply that short for her getting on with the work (`ackMaxMs`), and the words for a
   * person run to a sentence. The few words do not, and are said then as ever.
   *
   * @param {Reading} reading
   */
  const onIt = (reading) => (reading.aloud && busy() ? ANSWERS.steer : ended(`Sure, on it: ${reading.aloud || reading.short}`));

  /**
   * How the stand-in answers a typed remark that means a marked place: a question, with what the place is; a
   * request, with the place it is for (`onIt`). The word lists read a request they cannot place ("ring this")
   * as talk about something else, so that is answered as a request too. Null for a remark of any other kind.
   *
   * @param {import("../attention/lexicon.js").RemarkKind} kind
   * @param {Reading} reading
   */
  const pointed = (kind, reading) => (kind === "ask" ? thatIs(reading) : kind === "steer" || kind === "chat" ? onIt(reading) : null);

  /**
   * Her offer, in its turn. From its first sound it is her last line whole, however far she gets with it: a
   * yes typed over it answers it.
   */
  const offer = () =>
    floor.take(async () => {
      last = OFFER;
      await call.agent(OFFER);
    });

  /** Resolves once the demo may go on: at once, unless the work is held on what the person typed. */
  const gate = async () => {
    while (waits) await call.wait(GATE_MS);
  };

  /**
   * A turn of the demo's own, in its place: it waits while the person holds the work, and gives the floor back
   * unsaid when they took the work while it stood in line, or hushed it before a word of it was heard. A turn
   * given back is taken again, behind what the person typed.
   *
   * @param {() => Promise<unknown>} speak says the turn; answers false when nothing of it was said
   */
  const scripted = async (speak) => {
    for (;;) {
      await gate();
      const said = await floor.take(async () => {
        if (waits) return false;
        const before = last;
        last = "";
        if ((await speak()) !== false) return true;
        // Nothing was said: her last line stands.
        last = before;
        return false;
      });
      if (said) return;
    }
  };

  /** @type {import("./scripted.js").Play} */
  const play = {
    user: (text) =>
      scripted(() => {
        typedLast = false;
        return call.user(text, { yields: true });
      }),
    agent: (text, { work } = {}) =>
      scripted(async () => {
        typedLast = false;
        last = await call.agent(text, work ? { work: named(work) } : {});
      }),
    wait: (ms) => call.wait(ms),
    noise: (ms) => scripted(() => call.sound(ms)),
    async task(id, run) {
      await gate();
      const task = named(id);
      call.emit({ type: "work.start", id: task });
      let ok = true;
      /** @type {import("./scripted.js").Work} */
      const work = {
        async call(name, args) {
          if (!call.live()) throw new Ended();
          const answer = await desk.call({ id: call.nextCall(), task, name, arguments: args, ...(demo.paced ? { paced: true } : {}) });
          if (!call.live()) throw new Ended();
          // A call the person's own hand got in the way of is no failure of the work.
          if (answer.isError && !answer.byHand) ok = false;
          return answer.output;
        },
        note: (text) => call.emit({ type: "work.note", id: task, text }),
        think: (ms) => call.wait(ms),
      };
      working += 1;
      try {
        await run(work);
      } catch (error) {
        if (error instanceof Ended) return;
        ok = false;
        console.error(error);
      } finally {
        working -= 1;
      }
      desk.finish(task);
      call.emit({ type: "work.end", id: task, ok });
    },
    async hands(where = "canvas", kind = "pointer") {
      await gate();
      call.emit({ type: "hands", where, kind });
    },
    // The three that follow ask a page for what only a page has. On a desk with no canvas, or a call made with
    // no pen, there is nothing to ask: the ring is not drawn and nothing was read, the line is not seen being
    // drawn, no instrument comes in front, and the script plays on.
    async mark(ref) {
      await gate();
      const reading = (await parts.pen?.mark?.(ref)) ?? null;
      if (!reading) return null;
      // What was read is shown, and the stand-in says nothing of it: the script that asked is the one that
      // answers. One on no place is shown by itself, and is not beside what the demo's person says next.
      const placed = reading.on !== "nothing" && Boolean(reading.said);
      const on = reading.on === "canvas" ? (reading.instrument ?? desk.front?.() ?? null) : null;
      call.read(placed ? reading.short : "nothing", { stays: placed, on, ref: reading.ref, also: reading.also });
      // For twenty seconds it is what "this" means in what the person types, as the row shows it beside their
      // words. It is not a mark of theirs: the same place marked by them is said as any place is.
      if (placed) marked = { reading, at: clock.now(), front: on, told: false };
      return reading;
    },
    async draw(op) {
      await gate();
      if (desk.sketch) await desk.sketch("board", op);
      else desk.hand?.("board", op);
    },
    async front(id) {
      await gate();
      // The instrument that is in front already has no tab for them to press.
      if (desk.front?.() === id) return;
      desk.show?.(id);
      // Their press on the instrument's tab: a look at it, and no hand on the work.
      call.emit({ type: "hands", where: "chrome", kind: "pointer" });
    },
  };

  return {
    kind: "scripted",
    async start() {
      if (call.state() === "connecting" || call.state() === "live") return;
      call.set("connecting");
      await clock.wait(400);
      // Cancelled while it was starting.
      if (call.state() !== "connecting") return;
      played += 1;
      number = played;
      call.begin(demo.paced === true);
      call.set("live", { status: "" });
      // When the demo is over the call stays up, so the person can go on typing until they end it.
      demo.run(play).catch(quiet);
    },
    async end() {
      if (call.state() === "connecting") return call.set("idle");
      if (call.state() !== "live") return;
      call.finish();
      call.set("ended");
    },
    say(text) {
      if (!call.live()) return;
      // Her voice gives way to the person's, and so does the demo's own person.
      call.cut();
      call.hush();
      // What "this" means is settled as the words are typed, not when their turn to be spoken comes.
      const about = meant(text);
      floor
        .take(async () => {
          const before = last;
          last = "";
          const { kind } = readRemark(text);
          // Only a stop or a call for her makes a hold that follows the person's to let go: after anything
          // else they typed, a hold is the demo's own.
          typedLast = ["stop", "stop?", "bid"].includes(kind);
          // A stop or a bid typed into a hold that stands is no change the session is told of: the hold is the
          // person's from here.
          if (stands && ["stop", "stop?", "bid"].includes(kind)) waits = true;
          await call.user(text);
          // A question or a request about a place they marked is answered with the place.
          const place = about ? pointed(kind, about.reading) : null;
          // A yes to her asking whether to go on is a go-ahead.
          const answer = place ?? (kind === "approve" && readReply(before).offers ? ANSWERS.resume : ANSWERS[kind]);
          // When the person has typed more, that is what she answers.
          if (!answer || floor.typed()) return;
          await call.wait(ANSWER_MS);
          if (floor.typed()) return;
          if (place) about.told = true;
          last = await call.agent(answer);
        }, true)
        .catch(quiet);
    },
    hold(held, _why, kind) {
      stands = held;
      // The work goes on: the next hold may be offered an end of its own.
      if (!held) offered = false;
      // Hands on the canvas are not words: that hold lets go by itself.
      waits = held && (waits || (typedLast && kind !== "hands"));
    },
    nudge() {
      // The offer is for a silence: it is not made over a voice, or ahead of one that is waiting.
      if (!call.live() || offered || !floor.free()) return;
      offered = true;
      offer().catch(quiet);
    },
    mark(reading, { settled = true } = {}) {
      // A mark is acted on once: when no stroke has followed it.
      if (!call.live() || !settled) return;
      // One on no place is shown, and no more: it is not what "this" means.
      if (reading.on === "nothing" || !reading.said) {
        call.read("nothing", { stays: false });
        return;
      }
      const again =
        marked !== null &&
        marked.told &&
        clock.now() - marked.at <= MARK_MS &&
        marked.reading.ref === reading.ref &&
        marked.reading.also === reading.also &&
        marked.reading.said === reading.said;
      // The same place again: its twenty seconds start over, and she does not say it twice. It is from here what
      // was read of it now: its words for the person say more than the line it is known by (what a ring goes
      // round, by what that thing says), and that may have changed since it was first marked.
      if (again) Object.assign(marked, { reading, at: clock.now() });
      else marked = { reading, at: clock.now(), front: reading.on === "canvas" ? (reading.instrument ?? desk.front?.() ?? null) : null, told: false };
      call.read(reading.short, { on: marked.front, ref: reading.ref, also: reading.also });
      // She finishes her work first, and the stand-in cuts nobody off: it speaks only into a silence.
      if (again || busy() || !floor.free()) return;
      const mine = marked;
      mine.told = true;
      floor
        .take(async () => {
          await call.wait(MARK_ANSWER_MS);
          // A newer mark, words the person typed, or work handed off since: this one is not said by itself.
          if (marked !== mine || floor.typed() || busy()) {
            mine.told = false;
            return;
          }
          last = await call.agent(thatIs(reading));
        })
        .catch(quiet);
    },
    state: () => call.state(),
  };
}

/**
 * A call played from a timeline: its signals, at their times.
 *
 * @param {SessionParts & {signals: Signal[], end: number, clock?: Clock}} parts
 * @returns {Session}
 */
export function createTimelineSession(parts) {
  const { signals, end, show, clock = REAL } = parts;
  const call = createCall(parts, clock);

  async function run() {
    let caption = "";
    for (const signal of signals) {
      if (signal.type === "call.start") continue;
      await call.wait(Math.max(0, signal.t - call.t()));
      const { t: _at, ...rest } = signal;
      if (signal.type === "call.end") break;
      call.emit(rest);
      if (signal.type === "user.words" || signal.type === "user.turn") call.hear(signal.text);
      if (signal.type === "agent.voice.start") {
        caption = "";
        show({ caption, speaking: true });
      }
      if (signal.type === "agent.words") {
        caption = caption ? `${caption} ${signal.text}` : signal.text;
        show({ caption });
      }
      if (signal.type === "agent.voice.end") show({ speaking: false });
    }
    await call.wait(Math.max(0, end - call.t()));
    call.finish();
    call.set("ended", { status: "The timeline is over." });
  }

  return {
    kind: "scripted",
    async start() {
      if (call.state() === "connecting" || call.state() === "live") return;
      // The call is paced when the timeline's own start says so, as the model reads it when the timeline is graded.
      call.begin(signals.some((signal) => signal.type === "call.start" && signal.paced === true));
      call.set("live", { status: "" });
      run().catch(quiet);
    },
    async end() {
      if (call.state() !== "live") return;
      call.finish();
      call.set("ended");
    },
    say(text) {
      if (!call.live()) return;
      // Nobody answers in a timeline: the words are heard, so what the model makes of them can be seen.
      call.emit({ type: "user.words", text });
      call.hear(text);
      call.emit({ type: "user.turn", text });
    },
    hold() {},
    state: () => call.state(),
  };
}
