/**
 * The big screen's half of the remote canvas: it opens a room on the app's own server and keeps the copy of
 * the canvas there as the canvas is drawn here. No DOM.
 *
 * What is sent: each instrument as it is drawn (the text its own `restore` reads), only when it is other
 * than the room has; which instrument is in front; whether the work runs or is held; what the canvas bar
 * says; where her hand is; each place she rings for the person; and whether devices may change the canvas.
 * No post is heavier than the room takes: a canvas that is goes an instrument to a post, and an instrument
 * too large by itself is not sent.
 *
 * What comes back: how many devices are watching and, where they may change the canvas, their changes. Each
 * is given to the page to make as a change by the person's hand, and answered: which of a device's changes
 * have been dealt with, and those that were refused, with why.
 *
 * One page keeps a room. A page whose room another page of this machine has opened since stops, and says so.
 */

import { handMay } from "./hands.js";

/** @typedef {import("../desk/contract.js").Desk} Desk */

/** The headers the room's routes ask of this page. */
export const HOST_HEADER = "x-workroom-remote";
export const KEY_HEADER = "x-workroom-host";
/** How long changes are gathered before they are posted, in ms: a line being typed is sent a few words at a time. */
export const EVERY = 120;
/**
 * How often a post is made that may say nothing new, in ms: the room knows by it that its host is still
 * here, and its answer says how many devices are watching, which nothing else tells this page.
 */
export const STILL = 3_000;
/** How often the page's own state is read for a change, and how long before a failed post is tried again, in ms. */
export const WATCH = 400;
export const AGAIN = 1500;
/** The most one post may weigh, in bytes as it is sent: under the most the room takes, with room to spare. */
export const BUDGET = 3_500_000;
/** How long a place she shows stays ringed, in ms: a showing older than this is no longer worth sending. */
export const RING = 6_000;

/**
 * @typedef {object} RemoteHost
 * @property {() => Promise<{url: string}>} open opens the room (or takes it over again) and begins to post.
 *   Rejects with the room's own words when it cannot be opened. One opening at a time: asked for again
 *   meanwhile, it gives the one on its way.
 * @property {() => Promise<void>} close closes the room: every device watching is told. An opening on its way
 *   is waited for, and the room it opens is closed.
 * @property {() => boolean} isOpen
 * @property {() => string | null} url the address a device opens to watch
 * @property {() => number} viewers
 * @property {(on: boolean) => void} setEdit whether devices may change the canvas: said to the room, and their
 *   changes are heard only while it is so
 * @property {() => boolean} edits
 * @property {() => string[]} heavy the instruments too large to share as they are drawn now, in tab order
 * @property {(type: "viewers", fn: (count: number) => void) => () => void} on the number of devices watching changed
 * @property {(type: "moved", fn: (url: string) => void) => () => void} on the room had to be opened again and has
 *   a new address: devices that were watching must open it
 * @property {(type: "lost", fn: (why: string) => void) => () => void} on the room could not be reached; posting goes on trying
 * @property {(type: "found", fn: () => void) => () => void} on a post went through after one that did not
 * @property {(type: "taken", fn: () => void) => () => void} on another page of this machine opened the room and
 *   keeps it: this page has stopped, as if closed, and shares again only when it is opened again
 * @property {(type: "heavy", fn: (ids: string[]) => void) => () => void} on which instruments are too large to
 *   share changed: devices see each of them as it last was
 */

/**
 * @typedef {object} Part one post on its way, and what it carries
 * @property {string} body
 * @property {Record<string, string>} telling the page's own state it says, each as text
 * @property {object | null} showing the place she shows that goes with it
 * @property {Record<string, number>} acks
 * @property {object[]} refused
 * @property {Record<string, string>} texts the instruments it carries
 * @property {string[]} owed those of them sent to put a device right
 */

/**
 * @param {object} parts
 * @param {Pick<Desk, "on" | "front" | "drawn">} parts.desk
 * @param {readonly string[]} parts.ids the instruments, in tab order
 * @param {() => {work: string, says: string, calling: boolean}} parts.page the page's own state: the work, the canvas bar's line, whether a call is up
 * @param {(instrument: string, op: {op: string}, fits: (drawn: string) => boolean) => {ok: boolean, why?: string, said?: string}} [parts.hand]
 *   makes a device's change on the canvas as a change by the person's hand. `fits` says whether the
 *   instrument, drawn as the change leaves it, can still be shared: a change it says no to is to be taken
 *   back at once and refused. Left out, devices cannot change the canvas.
 * @param {(kind: "key" | "pointer") => void} [parts.work] a hand is at work on a device, before it has changed
 *   anything: keys pressed there, or a press held
 * @param {typeof fetch} [parts.fetch]
 * @param {{set: (fn: () => void, ms: number) => unknown, clear: (id: unknown) => void}} [parts.timers]
 * @param {() => number} [parts.now] the time, in ms: the places she shows are numbered from it, so that a
 *   number is not given twice by a page that was loaded again
 * @returns {RemoteHost}
 */
export function createRemoteHost({
  desk,
  ids,
  page,
  hand = null,
  work = null,
  fetch = (...args) => globalThis.fetch(...args),
  timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (id) => clearTimeout(id) },
  now: clock = () => Date.now(),
}) {
  /** The room's host key while it is open. */
  let key = null;
  let url = null;
  let viewers = 0;
  /**
   * Counts the rooms this page has given up, closed or taken by another page: an answer that comes back
   * after its room was given up says nothing of the room kept now.
   */
  let gone = 0;
  /** The opening on its way. @type {Promise<{url: string}> | null} */
  let opening = null;
  /** True while a closing waits for an opening on its way: the room it opens is not asked for the devices' changes. */
  let leaving = false;
  /** The instruments drawn anew since they were last posted. */
  const dirty = new Set();
  /** What the room was last told of everything but the instruments, each as text. */
  let told = {};
  /** Each instrument as the room last took it: one drawn the same again is not sent again. */
  let posted = {};
  /** The instruments a device is owed as they stand, changed or not: its change to one was refused, and it has drawn it. */
  const owed = new Set();
  /** The instruments too large to share, each with the text that was: it is tried again only when drawn otherwise. */
  const heavy = new Map();
  let heavySaid = "";
  /** The most a post may weigh while this room is kept: the budget, or less where the room has refused a lighter post as too large. */
  let most = BUDGET;
  /** Where her hand is, as the desk last said: kept whether or not a room is open, so that a room opened later is told at once. */
  let touch = null;
  /**
   * A place she rang for the person that has not been posted yet, and when she rang it. It is numbered so
   * that the same place shown twice is two showings, from the clock so that no page loaded later gives the
   * number again. It is said once: whoever opens the canvas later is not shown it.
   */
  let shown = null;
  let shownAt = 0;
  let showings = 0;
  /** Whether devices may change the canvas, as the page last said. */
  let edit = false;
  /** The newest change of each device that has been dealt with, and those refused, not yet posted. */
  let acks = {};
  let refused = [];
  /** Counts the rounds of hearing: a round that is not the newest stops. */
  let hearing = 0;
  /** The waits of rounds that could not reach the room, each with the way to end it early. */
  const waits = new Set();
  let posting = false;
  let timer = null;
  let still = null;
  let watch = null;
  /** @type {Array<() => void>} */
  let heard = [];
  const listeners = { viewers: new Set(), moved: new Set(), lost: new Set(), found: new Set(), taken: new Set(), heavy: new Set() };
  /** True from a post that failed until one goes through. */
  let failing = false;
  /** Whoever listens may fail: the room is kept all the same. */
  const emit = (type, value) => {
    for (const listener of [...listeners[type]]) {
      try {
        listener(value);
      } catch (error) {
        console.error(`[remote] a listener of "${type}" failed`, error);
      }
    }
  };

  const headers = () => ({ "content-type": "application/json", [HOST_HEADER]: "host", ...(key ? { [KEY_HEADER]: key } : {}) });
  const state = () => ({ front: desk.front(), ...page(), touch, edit: edit && Boolean(hand) });
  /** Whether the page's own state is other than the room was told. One that cannot be read counts: the post that reads it says so. */
  function changed() {
    try {
      return Object.entries(state()).some(([name, value]) => told[name] !== JSON.stringify(value));
    } catch {
      return true;
    }
  }

  const encoder = new TextEncoder();
  /** What a post's text weighs on its way, in bytes. */
  const weight = (text) => encoder.encode(text).length;
  /** Whether a post may be sent. A text weighs three bytes a unit at most: one within the most by that count is not weighed. */
  const fits = (text) => text.length * 3 <= most || (text.length <= most && weight(text) <= most);
  /** The post that carries one instrument and nothing else. */
  const alone = (id, text) => JSON.stringify({ instruments: { [id]: text } });

  /** Says which instruments are too large to share, when that is other than was last said. */
  function weighed() {
    const list = ids.filter((id) => heavy.has(id));
    if (list.join() === heavySaid) return;
    heavySaid = list.join();
    emit("heavy", list);
  }

  function schedule(ms = EVERY) {
    if (!key || timer !== null) return;
    timer = timers.set(() => flush(), ms);
  }

  function count(next) {
    if (!Number.isFinite(next) || next === viewers) return;
    viewers = next;
    emit("viewers", viewers);
  }

  async function ask() {
    const res = await fetch("/remote/open", { method: "POST", headers: { "content-type": "application/json", [HOST_HEADER]: "host" }, body: "{}" });
    const answer = await res.json().catch(() => ({}));
    if (!res.ok || typeof answer.url !== "string" || typeof answer.hostKey !== "string") throw new Error(answer.error || "The remote canvas could not be opened.");
    key = answer.hostKey;
    const moved = url !== null && url !== answer.url;
    url = answer.url;
    // A room just opened has nothing: everything is sent.
    told = {};
    posted = {};
    owed.clear();
    for (const id of ids) dirty.add(id);
    count(Number(answer.viewers));
    if (moved) emit("moved", url);
  }

  /** One opening at a time: whoever asks for another meanwhile is given the one on its way. */
  const once = (how) => (opening ??= how().finally(() => (opening = null)));

  /**
   * What there is to say, as the posts it goes in: one, unless that would weigh more than a post may. Then
   * each instrument goes in a post of its own and what is not an instrument last; one too large by itself
   * is left out, and remembered as it is. Nothing is taken off the lists until all of it has been read.
   * @param {boolean} beat whether a post is made with nothing to say
   * @returns {Part[]}
   */
  function gather(beat) {
    const post = {};
    const telling = {};
    for (const [name, value] of Object.entries(state())) {
      const text = JSON.stringify(value);
      if (told[name] === text) continue;
      post[name] = value;
      telling[name] = text;
    }
    /** @type {Record<string, string>} */
    const texts = {};
    const even = [];
    for (const id of dirty) {
      const text = desk.drawn(id);
      if (text === null || text === heavy.get(id)) continue;
      if (text === posted[id]) even.push(id);
      if (text !== posted[id] || owed.has(id)) texts[id] = text;
    }
    if (shown && clock() - shownAt > RING) shown = null;
    if (shown) post.shown = shown;
    if (Object.keys(acks).length) post.acks = acks;
    if (refused.length) post.refused = refused;
    const none = { telling: {}, showing: null, acks: {}, refused: [], texts: {}, owed: [] };
    const rest = { ...none, telling, showing: shown, acks, refused };

    const carried = Object.keys(texts);
    const whole = JSON.stringify(carried.length ? { ...post, instruments: texts } : post);
    /** @type {Part[]} */
    let parts = [];
    const large = new Map();
    if (!carried.length || fits(whole)) parts = [{ ...rest, body: whole, texts }];
    else {
      for (const id of carried) {
        const body = alone(id, texts[id]);
        if (fits(body)) parts.push({ ...none, body, texts: { [id]: texts[id] } });
        else large.set(id, texts[id]);
      }
      // What is not an instrument goes last: an answer to a device's change reaches the device after the
      // instrument as that change left it, so that the device never draws the instrument as it was before.
      if (Object.keys(post).length) parts.push({ ...rest, body: JSON.stringify(post) });
    }
    if (!parts.length || (parts.length === 1 && parts[0].body === "{}")) parts = beat ? [{ ...none, body: "{}" }] : [];

    for (const part of parts) part.owed = Object.keys(part.texts).filter((id) => owed.has(id));
    for (const id of dirty) owed.delete(id);
    dirty.clear();
    acks = {};
    refused = [];
    // An instrument the room has as it is drawn is too large no longer.
    for (const id of even) heavy.delete(id);
    for (const [id, text] of large) heavy.set(id, text);
    weighed();
    return parts;
  }

  /** A post did not arrive: what it carried goes back on the lists, its answers behind any made since. */
  function giveBack(part) {
    for (const id of Object.keys(part.texts)) dirty.add(id);
    for (const id of part.owed) owed.add(id);
    acks = { ...part.acks, ...acks };
    refused = [...part.refused, ...refused];
  }

  /**
   * Posts what has changed. One post at a time: what changes during it goes with the next. With nothing
   * changed nothing is posted, unless the post is the one that says the host is still here.
   */
  async function flush(beat = false) {
    timer = null;
    if (!key || posting || opening) return;
    posting = true;
    const mine = gone;
    /** @type {Part[]} */
    let parts = [];
    let at = 0;
    let again = 0;
    try {
      parts = gather(beat);
      if (!parts.length) return;
      for (; at < parts.length; at += 1) {
        const part = parts[at];
        // The key the post goes under: an answer about it says nothing of a key the page was given since.
        const under = key;
        const res = await fetch("/remote/state", { method: "POST", headers: headers(), body: part.body });
        if (mine !== gone) return;
        if (res.status === 409) {
          // Another page of this machine has opened the room since this one did.
          if (key === under && !opening) return giveWay();
          break;
        }
        if (res.status === 403) {
          // The room is gone (the server was started again, or the room was closed or left alone too long):
          // it is opened anew and sent whole. Whoever its answers were for is no longer watching it.
          part.acks = {};
          part.refused = [];
          if (key === under) {
            const asked = !opening;
            await once(async () => {
              await ask();
              return { url };
            });
            if (mine !== gone) return;
            if (asked) hear();
          }
          break;
        }
        if (res.status === 413 && Object.keys(part.texts).length) {
          // Heavier than the room takes after all: nothing as heavy is sent again.
          most = Math.min(most, weight(part.body) - 1);
          break;
        }
        if (!res.ok) throw new Error(`the room answered ${res.status}`);
        const answer = await res.json().catch(() => ({}));
        if (mine !== gone) return;
        if (shown === part.showing) shown = null;
        // A room opened again while the post was on its way is sent everything whatever this one carried.
        if (key !== under) continue;
        told = { ...told, ...part.telling };
        for (const [id, text] of Object.entries(part.texts)) {
          posted[id] = text;
          heavy.delete(id);
        }
        weighed();
        count(Number(answer.viewers));
      }
      if (failing) {
        failing = false;
        emit("found", undefined);
      }
    } catch (error) {
      if (mine !== gone) return;
      again = AGAIN;
      failing = true;
      emit("lost", error instanceof Error ? error.message : String(error));
    } finally {
      // A room given up meanwhile has no post on its way and nothing to send.
      if (mine === gone) {
        for (const part of parts.slice(at)) giveBack(part);
        posting = false;
        if (key && !again && (refused.length || Object.keys(acks).length)) answer();
        else if (key && (again || dirty.size || shown || refused.length || Object.keys(acks).length || changed())) schedule(again || EVERY);
      }
    }
  }

  /**
   * What devices wait on is posted at once and on no timer: a page that is not in front runs its timers
   * late, and a device gives a change up when it has not been answered for a few seconds.
   */
  function answer() {
    if (timer !== null) timers.clear(timer);
    timer = null;
    Promise.resolve().then(() => flush());
  }

  /** A wait before the room is asked again. Giving the room up ends it at once. */
  function pause(ms) {
    return new Promise((resolve) => {
      const wait = { id: null, end: () => resolve(undefined) };
      wait.id = timers.set(() => {
        waits.delete(wait);
        resolve(undefined);
      }, ms);
      waits.add(wait);
    });
  }

  /** Answers changes the room handed over that are not going to be made: each to its device, as not made. */
  function unmade(hands) {
    let answers = false;
    for (const each of hands) {
      if (!each || typeof each.viewer !== "string" || !Number.isFinite(each.seq) || !ids.includes(each.instrument)) continue;
      acks[each.viewer] = Math.max(acks[each.viewer] ?? 0, each.seq);
      refused.push({ viewer: each.viewer, seq: each.seq, why: "Changes from devices were turned off as it arrived." });
      owed.add(each.instrument);
      dirty.add(each.instrument);
      answers = true;
    }
    if (answers) answer();
  }

  /**
   * Hears the devices' changes for as long as they may make them: asks the room, which holds the request open
   * until one is posted, makes each on the canvas in the order they came, and asks again.
   */
  async function hear() {
    const round = (hearing += 1);
    while (key && edit && hand && !leaving && round === hearing) {
      const under = key;
      const kept = gone;
      let hands = null;
      try {
        const res = await fetch("/remote/hands", { method: "POST", headers: headers(), body: "{}" });
        if (res.status === 409) {
          // Another page of this machine has opened the room since this one did.
          if (round === hearing && key === under && !opening) giveWay();
          return;
        }
        // A room that no longer knows this page is opened again by the post that finds it out.
        if (res.status === 403) return;
        if (res.ok) hands = (await res.json().catch(() => ({}))).hands;
      } catch {
        hands = null;
      }
      if (round !== hearing || !key || !edit) {
        // The asking this answers is over (the changes were turned off meanwhile, and perhaps on again), but
        // the room has let go of what it handed: each change is answered as not made, for nobody else will
        // say what became of it. A room given up is left alone: what it handed is the next page's to answer.
        if (key && gone === kept && Array.isArray(hands)) unmade(hands);
        return;
      }
      if (!Array.isArray(hands)) {
        await pause(AGAIN);
        continue;
      }
      let answers = false;
      for (const each of hands) {
        if (!each || typeof each.viewer !== "string") continue;
        // A hand at work that has changed nothing yet: there is nothing to make and nothing to answer.
        if (typeof each.work === "string") {
          if (work && (each.work === "key" || each.work === "pointer")) {
            try {
              work(each.work);
            } catch (error) {
              console.error("[remote] a hand at work on a device could not be told", error);
            }
          }
          continue;
        }
        if (!Number.isFinite(each.seq) || !ids.includes(each.instrument)) continue;
        answers = true;
        let made = { ok: false, why: "That change is not one a device can make." };
        // A change that waited too long in the room for this page is not made: its device has given it up.
        if (each.late) made = { ok: false, why: "It reached the big screen too late, and was not made." };
        // An instrument too large to share is not kept in step on any device: it is changed at the big screen.
        else if (heavy.has(each.instrument)) made = { ok: false, why: "It is too large to share with devices: change it at the big screen." };
        else if (handMay(each.instrument, each.op)) {
          // A change that would leave its instrument too large to share is taken back as it is made, and
          // refused: left standing, no device could be shown it, the one that made it among them.
          let over = false;
          const fitting = (drawn) => !(over = !fits(alone(each.instrument, drawn)));
          try {
            made = hand(each.instrument, each.op, fitting);
          } catch (error) {
            made = { ok: false, why: "That change could not be made." };
          }
          if (over && made && !made.ok) made = { ok: false, why: `It would make the ${each.instrument} too large to share with devices.` };
        }
        acks[each.viewer] = Math.max(acks[each.viewer] ?? 0, each.seq);
        // A change that was not made is said so, and the instrument is sent as it stands though the room has
        // it so already: the device has drawn its change and must be put right.
        if (!made || !made.ok) {
          refused.push({ viewer: each.viewer, seq: each.seq, why: String((made && (made.why || made.said)) || "That change could not be made.").split("\n")[0] });
          owed.add(each.instrument);
        }
        dirty.add(each.instrument);
      }
      if (answers) answer();
    }
  }

  // Her hand is followed from the start and for as long as the page lives: a room opened while it rests at a
  // place is told the place in its first post, not at her next beat.
  desk.on("activity", (activity) => {
    if (activity.by !== "persona") return;
    if (activity.phase === "end") touch = null;
    else if (activity.ref) touch = { instrument: activity.instrument, ref: activity.ref, kind: activity.kind ?? "aim", label: activity.label ?? "", ms: activity.ms };
    schedule();
  });

  function listen() {
    heard = [
      desk.on("drawn", ({ instrument }) => {
        dirty.add(instrument);
        schedule();
      }),
      desk.on("front", () => schedule()),
      desk.on("shown", ({ instrument, ref, note }) => {
        shownAt = clock();
        shown = { instrument, ref, note, n: (showings = Math.max(showings + 1, shownAt)) };
        schedule();
      }),
    ];
    const look = () => {
      watch = timers.set(look, WATCH);
      if (changed()) schedule();
    };
    watch = timers.set(look, WATCH);
    const beat = () => {
      still = timers.set(beat, STILL);
      // With nothing new the post is empty, and says only that the host is here.
      if (timer === null && !posting) flush(true);
    };
    still = timers.set(beat, STILL);
  }

  function deafen() {
    for (const stop of heard) stop();
    heard = [];
    for (const id of [timer, still, watch]) if (id !== null) timers.clear(id);
    timer = null;
    still = null;
    watch = null;
    for (const wait of waits) {
      timers.clear(wait.id);
      wait.end();
    }
    waits.clear();
  }

  /**
   * The room is given up: the desk is listened to no longer but for where her hand is, no timer is left,
   * nothing of the room is kept, and whatever is still on its way back from it is not waited for.
   */
  function leave() {
    gone += 1;
    hearing += 1;
    deafen();
    key = null;
    url = null;
    posting = false;
    failing = false;
    dirty.clear();
    owed.clear();
    told = {};
    posted = {};
    shown = null;
    acks = {};
    refused = [];
    most = BUDGET;
    heavy.clear();
    weighed();
    count(0);
  }

  /**
   * Another page of this machine keeps the room now: this one stops, and says so. The room is not closed, for
   * it is the other page's; and it is not taken back, or the two pages would send the devices their two
   * canvases in turn for as long as both were open.
   */
  function giveWay() {
    leave();
    emit("taken", undefined);
  }

  return {
    open: () =>
      once(async () => {
        try {
          await ask();
        } catch (error) {
          // A room kept through an opening that failed goes on being posted to.
          schedule();
          throw error;
        }
        if (!heard.length) listen();
        schedule(0);
        hear();
        return { url };
      }),

    async close() {
      if (opening) {
        leaving = true;
        await opening.catch(() => {});
        leaving = false;
      }
      if (key === null) return;
      const closing = headers();
      leave();
      try {
        await fetch("/remote/close", { method: "POST", headers: closing, body: "{}" });
      } catch {
        // The room closes itself when it has heard nothing for a while.
      }
    },

    isOpen: () => key !== null,

    setEdit(on) {
      if (edit === Boolean(on)) return;
      edit = Boolean(on);
      if (!edit) hearing += 1;
      schedule(0);
      if (edit) hear();
    },
    edits: () => edit && Boolean(hand),
    url: () => url,
    viewers: () => viewers,
    heavy: () => ids.filter((id) => heavy.has(id)),

    on(type, listener) {
      const set = listeners[type];
      if (!set) return () => {};
      set.add(listener);
      return () => set.delete(listener);
    },
  };
}
