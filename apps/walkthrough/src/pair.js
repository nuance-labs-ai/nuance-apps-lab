/**
 * Pairing: the persona and the person share the board, and either drives
 * it. This module keeps what the persona has been told of where the person
 * went, and the offer of hers that is open.
 *
 * The persona is told where the person rests, quietly and seldom: what they
 * went to, and the altitude they chose to watch her walkthrough from. She is
 * told that they took the board only when they have it, that they handed it
 * back only when she was told they took it, and that they watch each stop
 * where it is shown again only when she was told they chose otherwise. While
 * she explains and they are on something else, the note for her next stop
 * starts with one sentence that has her say she sees that, once for each
 * time the board is taken. When nothing else is going on she is asked, once
 * for each thing, to offer to walk through what they are looking at. What
 * she offered stays open for a short while: the page shows it with a button,
 * and a bare yes to an offer she asked takes her up on it.
 *
 * Nothing here draws or reads the page. It is told what the guide is doing
 * (`guided`), where the place rests (`moved`), who speaks (`spoke`) and
 * whether a call is on (`setLive`), and keeps time by the clock it is given.
 * It tells the persona nothing until someone has spoken: before the first
 * word there is no conversation to tell her in.
 */
import { fileName, lower } from "./names.js";
import { saysYes } from "./phrases.js";

/** How long the place rests on a subject before the persona is told of it, and the least time between two such notes. */
const REST_MS = 2_000;
const NOTE_GAP_MS = 8_000;
/**
 * Before she offers by herself: how long the person has rested on the subject, how long nobody has spoken,
 * and the least time since her last offer.
 */
const OFFER_REST_MS = 4_000;
const QUIET_MS = 10_000;
const OFFER_GAP_MS = 45_000;
/**
 * An offer's time: how long it stays open after the reply that made it ends, how long it waits for that reply
 * to begin, and the longest that reply may run.
 */
const OPEN_MS = 20_000;
const UNSAID_MS = 15_000;
const SAYING_MS = 110_000;
/** How long after the person's turn ends a yes in it can still take up the offer that the turn closed. */
const ANSWER_MS = 6_000;
/** How long ago, at the most, the person's voice paused the walkthrough for what they then said to have been what paused it. */
const CUT_IN_MS = 10_000;

/** Where a stop is seen from, as a note says it. */
const SEEN = Object.freeze({ map: "on the map", flow: "in its flow", code: "in the code" });
const FROM = Object.freeze({ map: "the map", flow: "its flow", code: "the code" });
/** The guide's phases in which the persona is playing a walkthrough: each stop is then shown where the board's lens says. */
const PLAYING = ["lead-in", "asked", "telling", "reading"];
/** The note for a person who chose where to watch from and has given the view back. */
const VIEW_BACK = "The person is watching each stop where the board shows it again: its lines in the code, or its part on the map.";

/**
 * @typedef {import("./names.js").Named} Named
 * @typedef {import("./brain/ask.js").Showing} Showing
 * @typedef {Showing & {lens?: "person"}} Rest where the place rests, as the board says it for the persona
 *   (`rests` in `board.js`): what the board shows, as a request would carry it; on her own stop while the
 *   board follows her, `lens` says the person chose the altitude it is seen from
 * @typedef {{subject: Showing, asked: boolean, named: Named}} Offer an offer of the persona's to walk through
 *   something: what it is, as a request carries it and as the page names it, and whether she asked (a question
 *   put to the person) or said it in passing (a sentence before a stop)
 */

/**
 * Where the person is, as the persona is told it. `key` tells one subject from another; `thing` is what an
 * offer would be for, and is `null` for a subject she does not offer to walk through.
 *
 * @typedef {{key: string, kind: string, thing: string|null, what: string, where: string, named: Named|null}} Subject
 */

/** The board follows the walkthrough, at the altitude her stops choose: there is nothing to tell. */
const FOLLOWING = Object.freeze({ key: "following", kind: "following", thing: null, what: "", where: "", named: null });
/** The kinds of subject that are the persona's own walkthrough, or nothing: the person has gone nowhere else. */
const HERS = ["following", "watching", "nowhere"];
/** Nothing is in hand and the board shows nothing with a name: nothing to tell either. */
const NOWHERE = Object.freeze({ key: "nowhere", kind: "nowhere", thing: null, what: "", where: "", named: null });

/**
 * @param {object} options
 * @param {object} options.tell how the persona hears from the page
 * @param {(text: string) => void} options.tell.context quiet news for her: nothing she has to say
 * @param {(text: string, onRefused?: () => void) => void} options.tell.offer asks her for one reply, from
 *   `text`; `onRefused` is called if the session will not take it
 * @param {() => number} [options.now] the time, in milliseconds
 * @param {typeof globalThis.setTimeout} [options.setTimeout]
 * @param {typeof globalThis.clearTimeout} [options.clearTimeout]
 * @param {(showing: Showing|null) => Named|null} [options.named] what the board shows, as the page names it
 *   (`nameOf` in `names.js`, with the map in force and the walkthroughs on the board). Without it a part and a
 *   link are said by their kind
 * @param {() => boolean} [options.busy] whether a question is at work or waits: the board may then move by
 *   itself, the persona is not idle, and what the question was asked with is not then offered
 * @param {(offer: Offer|null) => void} [options.onOffer] an offer opened, or the one that was open closed
 * @returns {{guided: (state: {walk: object|null, at: number, phase: string, why: string|null}) => void,
 *   moved: (showing: Rest|null, taken: boolean) => void, spoke: (who: "person"|"persona", ended: boolean) => void,
 *   setLive: (live: boolean) => void, prefaceFor: (stop: number) => string, offered: () => Offer|null,
 *   accept: (text: string) => Offer|null, cutIn: () => boolean, close: () => void, clear: () => void}}
 *   `guided` takes the guide's state each time it changes; `moved` where the place rests now (what the board
 *   shows, as a request would carry it) and whether the person has the board; `spoke` that a turn began
 *   (`ended` false, which may be said with every word heard) or ended; `setLive` whether a call is on: one
 *   that starts has the persona told afresh where the person is, once its first word is heard, and one that
 *   ends leaves nothing told and no offer open. `prefaceFor` is the sentence that goes before the note for stop
 *   `stop` (from 1), ready for the note to follow, or `""`; a stop asked for again gets the same.
 *   `offered` is the offer that is open; `accept` is the offer that `text` takes her up on, which is then
 *   closed, or `null`: an offer she asked, open or closed a moment ago by the turn that said `text`, when
 *   `text` is a bare yes. `cutIn` is whether the walkthrough stands paused by the person's own voice no more
 *   than ten seconds ago, so that a command of theirs was what paused it. `close` closes the open offer;
 *   `clear` forgets everything, for a conversation that starts again
 */
export function createPair({
  tell,
  now = Date.now,
  setTimeout: setTimer = globalThis.setTimeout,
  clearTimeout: clearTimer = globalThis.clearTimeout,
  named = () => null,
  busy = () => false,
  onOffer = () => {},
}) {
  /** Whether a call may be on, and whether a word of it has been heard: she is told nothing before one has. */
  let live = true;
  let awake = false;
  /** What the guide last said it was doing, and when the person's voice last paused it. */
  let guide = { walk: null, at: 0, phase: "idle", why: null };
  let pausedAt = -Infinity;
  /** Where the place rests, as it was last told (`null` until it is), and since when it has rested on that subject. */
  let place = null;
  /** @type {Subject} */
  let subject = NOWHERE;
  let restSince = now();
  /** The subject the persona was last told of, and when. She starts out taking the board to follow her. */
  let told = FOLLOWING.key;
  let toldAt = -Infinity;
  /**
   * What she has been led to think of the person since the board last followed her at her own altitude: that
   * they have the board (`taken`), that they are looking at something else without it (`looking`), that they
   * watch her walkthrough from an altitude they chose (`watching`), or none of these.
   *
   * @type {"taken"|"looking"|"watching"|null}
   */
  let off = null;
  /** The sentence given before a stop since the board was last taken, with the stop it was given for. */
  let prefaced = null;
  /** Who is in the middle of a turn, and when anyone last began or ended one. */
  const speaking = { person: false, persona: false };
  let quietSince = now();
  /** The offer that is open, the one the person's turn has just closed, the things already offered, and when she last offered. */
  let offer = null;
  let spent = null;
  const offeredThings = new Set();
  let offeredAt = -Infinity;
  /** Whether a question was at work when this last looked. */
  let asking = false;
  const timers = { rest: null, idle: null, offer: null, spent: null };

  const stop = (name) => {
    clearTimer(timers[name]);
    timers[name] = null;
  };
  const after = (name, ms, fn) => {
    stop(name);
    timers[name] = setTimer(() => {
      timers[name] = null;
      fn();
    }, ms);
  };

  /** Whether the persona has a walkthrough in hand: one she is playing, or one that stands paused. */
  const holding = () => guide.walk !== null && guide.phase !== "idle";
  /** Whether she is playing it. */
  const playing = () => guide.walk !== null && PLAYING.includes(guide.phase);

  // ───────────── where the person is ─────────────

  /**
   * The subject the place rests on, to the persona. On her own walkthrough's stop the board follows her, or
   * the person watches it from an altitude of their own: one they chose while it follows, or where they
   * stand with the board. Anything else is where they went.
   *
   * @returns {Subject}
   */
  function read({ showing, taken }) {
    const known = showing ? named(showing) : null;
    switch (showing?.kind) {
      case "walk": {
        const hers = guide.walk !== null && showing.id === guide.walk.id;
        const altitude = SEEN[showing.altitude] ? showing.altitude : "code";
        if (hers && showing.stop === guide.at + 1) {
          if (!taken && showing.lens !== "person") return { ...FOLLOWING, where: FROM[altitude] };
          return { key: `watching:${altitude}:${taken ? "board" : "lens"}`, kind: "watching", thing: null, what: "", where: FROM[altitude], named: null };
        }
        if (hers) {
          const thing = `stop:${showing.id}:${showing.stop}`;
          const one = known?.kind === "stop" ? known : { kind: "stop", stop: showing.stop, label: "", title: "" };
          return { key: `${thing}:${altitude}`, kind: "stop", thing, what: `stop ${showing.stop} of the walkthrough`, where: SEEN[altitude], named: one };
        }
        // A walkthrough she is not on: whether its stop was pointed at is not hers to know.
        return holding() ? { key: `walk:${showing.id}`, kind: "elsewhere", thing: null, what: "another walkthrough", where: "", named: null } : NOWHERE;
      }
      case "part": {
        const part = known?.kind === "part" ? known : { kind: "part", name: "" };
        return { key: `part:${showing.id}`, kind: "part", thing: `part:${showing.id}`, what: part.name ? lower(part.name) : "a part", where: SEEN.map, named: part };
      }
      case "link": {
        const link = known?.kind === "link" ? known : { kind: "link", from: "", to: "" };
        const what = link.from && link.to ? `the link from ${lower(link.from)} to ${lower(link.to)}` : "a link";
        const thing = `link:${showing.from}>${showing.to}`;
        return { key: thing, kind: "link", thing, what, where: SEEN.map, named: link };
      }
      case "file": {
        // Lines picked in a file, and how far it is scrolled, are the same subject: the file.
        const thing = `file:${showing.path}`;
        return { key: thing, kind: "file", thing, what: `the file ${fileName(showing.path)}`, where: SEEN.code, named: { kind: "file", path: showing.path } };
      }
      case "change":
        // A file of an open pull request has no name here: its path is the author's text. Nothing is offered of it.
        return { key: "change", kind: "file", thing: null, what: "a file of the pull request", where: SEEN.code, named: null };
      case "map":
        return { key: "map", kind: "map", thing: null, what: "the whole map", where: "", named: null };
      default:
        return holding() ? { key: "elsewhere", kind: "elsewhere", thing: null, what: "another tab of the board", where: "", named: null } : NOWHERE;
    }
  }

  /**
   * The note for a subject the persona has not been told of, or `null` when there is nothing to say. That
   * the person took the board is said once, and only while they have it; that they handed it back, only when
   * she was told they took it; that they gave the view back, only when she was told they chose one.
   */
  function noteFor(next) {
    const has = Boolean(place?.taken) && holding();
    const took = has && off !== "taken";
    const back = !has && off === "taken" && holding();
    if (next.kind === "following") {
      if (back) return "The person handed the board back. The board follows you again.";
      if (off === "watching" && playing()) return VIEW_BACK;
      // They were looking at something else without the board, and are on her stop again.
      return off === "looking" && holding() ? `The person is watching the walkthrough from ${next.where}.` : null;
    }
    if (next.kind === "watching") {
      if (back) return `The person handed the board back, and is watching the walkthrough from ${next.where}.`;
      return `The person ${took ? "took the board and " : ""}is watching the walkthrough from ${next.where}.`;
    }
    return `The person ${took ? "took the board and " : ""}is looking at ${next.what}${next.where ? `, ${next.where}` : ""}.`;
  }

  /**
   * The persona now knows where the person is: by a note or by what she was given to say, or, with `said`
   * false, because there was nothing to say of it. Only what was said counts toward how seldom she is told.
   */
  function know(next, said = true) {
    told = next.key;
    if (said) toldAt = now();
    off = !holding() ? null : place?.taken ? "taken" : next.kind === "watching" ? "watching" : HERS.includes(next.kind) ? null : "looking";
  }

  /** The place has rested: the persona is told where, unless she knows, or was told something a moment ago. */
  function settle() {
    if (!awake || subject.kind === "nowhere" || subject.key === told) return;
    // A paused walkthrough's stop does not say whose the altitude is: what she was told of it stands until
    // she plays again, and the place then says which it is.
    if (subject.kind === "following" && off === "watching" && holding() && !playing()) return;
    // While a question is at work the board moves by itself, and what it shows is not where the person went.
    if (busy()) return after("rest", REST_MS, settle);
    const wait = toldAt + NOTE_GAP_MS - now();
    if (wait > 0) return after("rest", wait, settle);
    const note = noteFor(subject);
    know(subject, note !== null);
    if (note) tell.context(note);
  }

  /** Reads where the place rests again; a subject that is new starts its rest over. */
  function look() {
    const next = place ? read(place) : NOWHERE;
    const moved = next.key !== subject.key;
    subject = next;
    if (!moved) return;
    restSince = now();
    // The board follows her again: the next time it is taken, her next stop's note says so once more.
    if (next.kind === "following" || (next.kind === "watching" && !place.taken)) prefaced = null;
    if (offer && offer.thing !== next.thing) shut();
    if (awake) after("rest", REST_MS, settle);
  }

  // ───────────── her offer ─────────────

  const seen = (one) => ({ subject: one.subject, asked: one.asked, named: one.named });

  /** Closes the open offer. */
  function shut() {
    stop("offer");
    if (!offer) return;
    offer = null;
    onOffer(null);
  }

  /** Opens an offer for the subject the place rests on. It waits for the reply that makes it. */
  function open(asked) {
    offeredThings.add(subject.thing);
    offeredAt = now();
    offer = { subject: place.showing, asked, named: subject.named, thing: subject.thing, said: false, made: false };
    after("offer", UNSAID_MS, shut);
    onOffer(seen(offer));
  }

  /** Whether an offer may be made for where the person rests, as far as that subject goes. */
  const offerable = () => awake && offer === null && subject.thing !== null && !offeredThings.has(subject.thing);
  /** When the person has rested, nobody has spoken and her last offer is far enough behind. */
  const offerDue = () => Math.max(restSince + OFFER_REST_MS, quietSince + QUIET_MS, offeredAt + OFFER_GAP_MS);

  /** Asks the persona to offer, if she is idle and the person has rested long enough; if not yet, looks again when they have. */
  function propose() {
    if (!offerable()) return;
    // She offers by herself only when nothing else is going on. Whatever ends that looks here again.
    if (holding() || busy() || speaking.person || speaking.persona) return;
    if (offerDue() > now()) return consider();
    const { what, where } = subject;
    know(subject);
    open(true);
    tell.offer(`The person is looking at ${what} ${where}. In one short sentence, say you see where they are and offer to walk through it.`, shut);
  }

  /** Looks at whether an offer is due, now that something changed, and waits for the moment it would be. */
  function consider() {
    stop("idle");
    if (offerable()) after("idle", Math.max(0, offerDue() - now()), propose);
  }

  /**
   * Notices a question that has started since this last looked. One asked with a thing in front of the person
   * stands in for the offer: she is not to offer what they have just asked about.
   */
  function heed() {
    const working = busy();
    if (awake && working && !asking && subject.thing !== null) offeredThings.add(subject.thing);
    asking = working;
  }

  /** Stops telling and offering, and forgets what the persona was told: a call has ended, or another begins. */
  function sleep() {
    for (const name of Object.keys(timers)) stop(name);
    shut();
    spent = null;
    awake = false;
    speaking.person = false;
    speaking.persona = false;
    told = FOLLOWING.key;
    toldAt = -Infinity;
    off = null;
    prefaced = null;
  }

  /** The first word of a call was heard: where the person rests now is told once it has rested, from here. */
  function wake() {
    awake = true;
    restSince = now();
    after("rest", REST_MS, settle);
  }

  return {
    guided(state) {
      heed();
      const was = guide.phase;
      const stood = !playing();
      guide = { walk: state.walk ?? null, at: state.at ?? 0, phase: state.phase ?? "idle", why: state.why ?? null };
      if (guide.phase === "paused" && was !== "paused") pausedAt = now();
      look();
      // She plays again: what a pause left unsaid of where the person watches from is settled from here.
      if (awake && stood && playing() && subject.key !== told && timers.rest === null) after("rest", REST_MS, settle);
      consider();
    },
    moved(showing, taken) {
      heed();
      place = { showing: showing ?? null, taken: Boolean(taken) };
      look();
      consider();
    },
    spoke(who, ended) {
      if (live && !awake) wake();
      heed();
      speaking[who] = !ended;
      quietSince = now();
      if (offer && who === "persona" && !offer.made) {
        // The reply that makes the offer: once it has begun the offer waits for its end, and then a while longer.
        if (!ended) {
          offer.said = true;
          after("offer", SAYING_MS, shut);
        } else if (offer.said) {
          offer.made = true;
          after("offer", OPEN_MS, shut);
        }
      } else if (offer && who === "person" && ended && offer.said) {
        // The person's next turn is over, and the offer with it. A yes in that turn is judged a moment later.
        spent = offer;
        after("spent", ANSWER_MS, () => (spent = null));
        shut();
      }
      consider();
    },
    setLive(on) {
      live = Boolean(on);
      sleep();
    },
    prefaceFor(number) {
      if (!awake) return "";
      if (prefaced) return prefaced.stop === number ? prefaced.text : "";
      if (HERS.includes(subject.kind)) return "";
      const { what, where, thing } = subject;
      const offers = thing !== null && offer === null;
      const text =
        `The person is looking at ${what}${where ? ` ${where}` : ""} while you explain. ` +
        `Say in one short sentence that you see that and will carry on${offers ? ", and that they can ask you to walk through it instead" : ""}. Then: `;
      prefaced = { stop: number, text };
      know(subject);
      stop("rest");
      if (offers) open(false);
      return text;
    },
    offered: () => (offer ? seen(offer) : null),
    accept(text) {
      const taken = offer ?? spent;
      if (!taken || !taken.asked || !saysYes(text)) return null;
      stop("spent");
      spent = null;
      shut();
      return seen(taken);
    },
    cutIn: () => guide.phase === "paused" && guide.why === "cut-in" && now() - pausedAt <= CUT_IN_MS,
    close() {
      stop("spent");
      spent = null;
      shut();
    },
    clear() {
      sleep();
      guide = { walk: null, at: 0, phase: "idle", why: null };
      pausedAt = -Infinity;
      subject = place ? read(place) : NOWHERE;
      offeredThings.clear();
      offeredAt = -Infinity;
      asking = false;
    },
  };
}
