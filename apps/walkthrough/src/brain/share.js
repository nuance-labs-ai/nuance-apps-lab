/**
 * The board shown on a phone or a tablet.
 *
 * Nothing of this server listens on the network. When the person at this
 * computer asks for the board to be shown on a device in their hand, the
 * server opens a second listener, on the one private address of this
 * computer that the device can reach and on a port the system gives, for
 * that one sharing. It serves the device's page, the board's facts as the
 * page that shares it says them, and the code and the map of the project on
 * that board: nothing else of the server, and no other project. It is closed
 * when the sharing ends.
 *
 * A device is let in by a code: six digits, shown on the large screen, good
 * for one device, for five minutes and for five wrong tries. A device that
 * gives it is handed a token of its own, which it sends with everything it
 * asks from then on. The token is good from the address the device joined
 * from, until the device is removed or the sharing ends. The server keeps a
 * hash of it. Four devices are in at most: with four in, a code lets the
 * next one in only in the place of one that follows the board no more, the
 * one that has not for longest, which is put out.
 *
 * One sharing is on at a time: the one asked for last. A page that begins
 * one is handed a name for it that nobody else is told, and says it with
 * everything it asks about that sharing from then on; no other page of this
 * computer is told the code, the devices or what is on the board. A sharing
 * ends when the page that began it says so or goes away, when another is
 * begun, when the address it listens on is no longer this computer's, when
 * no device has been in touch for half an hour, when wrong codes were tried
 * twenty times, and with the server: a server that stops tells nobody.
 *
 * What stands on the shared board is kept in a ledger (`../share/ledger.js`)
 * for as long as the sharing lasts, in memory alone: a device that joins is
 * told all of it, and one that comes back is told what it lacks. Nothing of
 * the conversation is kept here.
 *
 * This module keeps the sharing and rules on who is let in. It reads no
 * request and writes no answer: a request is told to it as what it carries
 * (`local.js`), and `listen` is handed to it.
 */
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

import { createLedger } from "../share/ledger.js";
import { isLocal } from "./local.js";
import { LOOPBACK } from "./network.js";

/** How long a code is good for, and how many wrong tries it takes. */
const CODE_MS = 5 * 60_000;
const WRONG_MAX = 5;
/** How many wrong tries a sharing takes, over all its codes, before it ends. */
const WRONG_TOTAL = 20;
/** The most devices in at once, and the most feeds one of them holds open. */
const DEVICES_MAX = 4;
const FEEDS_MAX = 4;
/** How long the page that began a sharing may be out of touch before the sharing ends. */
const LEASH_MS = 10_000;
/** How long a sharing lasts with no device in touch. */
const IDLE_MS = 30 * 60_000;
/** How often a sharing is looked at: its address, its page, its code, its devices. */
const WATCH_MS = 5_000;

/** A device's token as it is written: 32 bytes, in the URL's base64. */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const CODE = /^\d{6}$/;

/** `SHARE` as it is written when it leaves the sharing on, and when it plainly turns it off. */
const ON_WORDS = new Set(["", "on", "true", "1"]);
const OFF_WORDS = new Set(["off", "false", "0", "no"]);

/**
 * Why a server started in this environment shows its board on no other device, in the words it says so with as
 * it starts; `null` for one that does. It does not when it is deployed (`NODE_ENV=production`), and when it is
 * told so: `SHARE` leaves the sharing on only left out, or written on, true or 1. `SHARE_HOST` names where a
 * sharing listens in place of the address a device can reach, and the loopback is the one address it may
 * name: any other closes the sharing, since whoever wrote one meant something this server does not do.
 *
 * @param {{SHARE?: string, SHARE_HOST?: string, NODE_ENV?: string}} [env]
 * @returns {string|null}
 */
export function sharingClosedBy({ SHARE, SHARE_HOST, NODE_ENV } = {}) {
  const word = (value) => String(value ?? "").trim().toLowerCase();
  if (word(NODE_ENV) === "production") return "NODE_ENV is production";
  if (!ON_WORDS.has(word(SHARE))) return OFF_WORDS.has(word(SHARE)) ? "SHARE is off" : `SHARE is "${String(SHARE).trim()}", which is read as off`;
  if (word(SHARE_HOST) !== "" && word(SHARE_HOST) !== LOOPBACK) return `SHARE_HOST is "${String(SHARE_HOST).trim()}", and ${LOOPBACK} is the one address it takes`;
  return null;
}

/** What a request is refused with, each a sentence a page shows as it is. */
export const REFUSALS = Object.freeze({
  closed: { status: 403, code: "closed", error: "Showing the board on a phone or a tablet is turned off on this server." },
  notHere: { status: 403, code: "closed", error: "The board can be shown on a phone or a tablet only from this computer, from the page this server serves." },
  tooOften: { status: 429, code: "too_often", error: "That was asked for too often. Try again in a moment." },
  noNetwork: { status: 503, code: "no_network", error: "This computer is not on a network a phone or a tablet can reach. Join a Wi-Fi network, then try again." },
  noListener: { status: 503, code: "no_listener", error: "This computer could not start listening for a phone or a tablet. Try again." },
  notBuilt: { status: 503, code: "not_built", error: "The page a phone or a tablet opens has not been built on this computer. Run npm run build here, then show the board again." },
  gone: { status: 410, code: "ended", error: "This board is no longer being shown on a phone or a tablet." },
  unread: { status: 400, code: "unread", error: "What was said of the board could not be read." },
  tooMuch: { status: 413, code: "too_much", error: "That is more than can be said of the board at once." },
  notIn: { status: 401, code: "not_in", error: "This phone or tablet has not been let in." },
  wrong: { status: 403, code: "wrong", error: "That is not the code on the other screen." },
  spent: { status: 410, code: "spent", error: "That code has been used or has run out. Ask for a new one on the other screen." },
  full: { status: 409, code: "full", error: "As many phones and tablets as can be let in are in already. Remove one on the other screen." },
  over: { status: 410, code: "ended", error: "The other screen has stopped showing its board. Ask for it there again." },
});

const sha256 = (text) => createHash("sha256").update(text).digest();

/** The origin of an address, or `null` for what is no address. */
function originOf(address) {
  try {
    return new URL(address).origin;
  } catch {
    return null;
  }
}

/**
 * What a device is called on the large screen: one of a few names, chosen here from what its browser says of
 * itself. Nothing the device wrote is shown.
 *
 * @param {unknown} agent its User-Agent
 * @param {{touch?: boolean}} [hints] what its page said of it
 */
export function nameOf(agent, { touch = false } = {}) {
  const said = typeof agent === "string" ? agent : "";
  if (/iPhone/.test(said)) return "iPhone";
  // An iPad's browser says it is a Mac, and its page says that it is touched.
  if (/iPad/.test(said) || (/Macintosh/.test(said) && touch)) return "iPad";
  if (/Android/.test(said)) return /Mobile/.test(said) ? "Android phone" : "Android tablet";
  if (/Macintosh|Mac OS X/.test(said)) return "Mac";
  if (/Windows/.test(said)) return "Windows computer";
  return "Another device";
}

/**
 * @typedef {import("./local.js").Carried & {token?: string}} Asked what a request to the sharing's listener
 *   carries: where it came from (`local.js`), and the token it sent, when it sent one that is written as one
 */

/**
 * @typedef {object} Device a device that was let in
 * @property {string} id
 * @property {string} name what the large screen calls it
 * @property {string} remote the address it joined from, and must ask from
 * @property {Buffer} proof the SHA-256 of its token
 * @property {number} since when it joined
 * @property {number} idle since when it has followed the board no more: when it joined, until it follows, and
 *   then when its last feed closed
 * @property {Set<(event: object|null) => void>} feeds its open feeds: each takes an event, or `null` to end
 */

/**
 * @typedef {object} Told a sharing as the page that began it is told of it
 * @property {string} share the sharing's name, which the page says with everything else it asks about it
 * @property {{id: string, name: string}} project the project on the shared board
 * @property {string} address where the device's page is, for a person to type: "192.168.1.38:51234"
 * @property {boolean} away whether a tunnel has this computer's way out, and may keep a device from reaching it
 * @property {string|null} link the address a camera is shown, with the code as its fragment; `null` with no code
 * @property {string|null} code the six digits that let one device in; `null` when none stands
 * @property {number|null} expires when the code runs out
 * @property {string[]} others this computer's other addresses a sharing could listen on
 * @property {boolean} reached whether anything has asked the sharing's listener yet, by the listener's own
 *   address: something on the network can reach this computer there
 * @property {{id: string, name: string, at: string, since: number, online: boolean}[]} devices who is in: what
 *   each is called, the address it joined from, when, and whether it follows the board now
 */

/**
 * Whether a request arrived at the sharing's listener by that listener's own address, passed on by no proxy.
 * A page whose name was pointed at this computer carries that name as its Host, and is told nothing here: not
 * even the device's page.
 *
 * @param {Asked} asked
 * @param {{host: string, port: number}|null} sharing
 * @returns {boolean}
 */
export function arrived({ host, port, passed = false }, sharing) {
  if (!sharing) return false;
  return port === sharing.port && host === sharing.host && !passed;
}

/**
 * Whether a request reached the sharing's listener as the device's own page sends one: at the listener's own
 * address (`arrived`), and from no other site's page. A page of another site says so in its Origin, in its
 * browser's word for where it stands, or in its Referer.
 *
 * @param {Asked} asked
 * @param {{host: string, port: number}|null} sharing
 * @param {object} [options]
 * @param {boolean} [options.signed] the request must say its origin, as one that lets a device in must
 * @returns {boolean}
 */
export function reached(asked, sharing, { signed = false } = {}) {
  if (!arrived(asked, sharing)) return false;
  const { origin, site, referer } = asked;
  const own = `http://${sharing.host}`;
  if (site !== undefined && site !== "same-origin") return false;
  if (origin !== undefined && origin !== own) return false;
  if (referer !== undefined && originOf(referer) !== own) return false;
  return origin !== undefined || !signed;
}

/**
 * The device a request is from: the one rule for what a device may have. The request reached the sharing's
 * listener as the device's own page sends one (`reached`), carries a token, the token is a device's, and the
 * request comes from the address that device joined from.
 *
 * @param {Asked} asked
 * @param {{host: string, port: number, devices: Map<string, Device>}|null} sharing
 * @param {object} [options]
 * @param {boolean} [options.signed] the request must say its origin, as one that sends something back must
 * @returns {Device|null}
 */
export function deviceOf(asked, sharing, { signed = false } = {}) {
  if (!reached(asked, sharing, { signed })) return null;
  if (typeof asked.token !== "string" || !TOKEN.test(asked.token)) return null;
  const proof = sha256(asked.token);
  for (const device of sharing.devices.values()) {
    if (timingSafeEqual(device.proof, proof)) return device.remote === asked.remote ? device : null;
  }
  return null;
}

/**
 * @typedef {{is: "page"} | {is: "device", device: Device} | {is: "other"}} Asker
 */

/**
 * What a request is, at whichever listener it arrived: this computer's own page (`local.js`, at the server's
 * own listener), a device let in (`deviceOf`, at the sharing's), or anyone else. Every route that has to do
 * with a sharing asks this, and nothing else, of who is asking.
 *
 * @param {Asked} asked
 * @param {{host: string, port: number, devices: Map<string, Device>}|null} sharing the sharing that is on
 * @param {object} [options]
 * @param {boolean} [options.signed] the request must say its origin, as one that changes or sends anything must
 * @returns {Asker}
 */
export function asker(asked, sharing, { signed = false } = {}) {
  const device = deviceOf(asked, sharing, { signed });
  if (device) return { is: "device", device };
  // The sharing's listener is no place for this computer's page: what arrives there is a device's or nobody's.
  if (asked.port !== sharing?.port && isLocal(asked, { signed })) return { is: "page" };
  return { is: "other" };
}

/**
 * @param {object} options
 * @param {(address: string) => Promise<{port: number, close: () => Promise<void>}|null>} options.listen opens
 *   the sharing's listener on an address of this computer, on a port the system gives; `null` when there is no
 *   page for it to serve a phone or a tablet, and nothing was opened
 * @param {() => Promise<import("./network.js").Reach>} options.reach how a device could reach this computer
 *   now: its addresses, the likeliest first, and whether a tunnel has its way out
 * @param {string|null} [options.closed] why this server shares nothing, or `null`
 * @param {() => number} [options.now]
 * @param {{error?: Function}} [options.log]
 */
export function createSharing({ listen, reach, closed = null, now = Date.now, log = console }) {
  /** The sharing that is on, or `null`. */
  let on = null;
  /** The last sharing asked for, begun or not: each asking waits for the one before it. */
  let asking = Promise.resolve();

  const digits = () => String(randomInt(0, 1_000_000)).padStart(6, "0");
  const fresh = () => ({ value: digits(), expires: now() + CODE_MS, wrong: 0, spent: false });

  /** A device as the large screen is told of it. */
  const shownDevice = (device) => ({ id: device.id, name: device.name, at: device.remote, since: device.since, online: device.feeds.size > 0 });

  /** @returns {Told|null} the sharing as the page that began it is told of it */
  function told() {
    if (!on) return null;
    const code = on.code.spent ? null : on.code;
    return {
      share: on.id,
      project: { id: on.project.id, name: on.project.name },
      address: on.host,
      away: on.away,
      link: code ? `http://${on.host}/#${code.value}` : null,
      code: code ? code.value : null,
      expires: code ? code.expires : null,
      others: on.others,
      reached: on.reached,
      devices: [...on.devices.values()].map(shownDevice),
    };
  }

  /**
   * Whether `share` is the name of the sharing that is on. The name is what keeps another page of this computer
   * out of a sharing, so it is compared as a device's token is: by its hash, in the same time whatever it is.
   */
  const named = (share) => on !== null && typeof share === "string" && timingSafeEqual(sha256(on.id), sha256(share));

  /**
   * Whether a device a request was found to be from is still in the sharing that is on. A request may wait
   * (for its body, for the project's files) between the two, and the device may be put out meanwhile, or the
   * sharing end and another begin.
   */
  const isIn = (device) => on?.devices.get(device.id) === device;

  /** Tell the page that began the sharing. */
  const tell = (event) => {
    for (const send of on?.pages ?? []) send(event);
  };

  /**
   * The code is good no more: it was used, it ran out, or it was tried wrongly too often. The page is told
   * which code that was: it may have asked for a newer one meanwhile.
   */
  function spend() {
    if (!on || on.code.spent) return;
    on.code.spent = true;
    tell({ type: "code", op: "spent", code: on.code.value });
  }

  /**
   * What a device's feed begins with, and is told again when the board begins again: what stands on the board,
   * and the facts the device lacks. A device is told the project's name: not its id, which is made from where
   * its folder is.
   */
  function hello(device, mark) {
    const standing = on.ledger.since(mark);
    return { type: "hello", ...standing.hello, device: { id: device.id, name: device.name }, project: { name: on.project.name }, facts: standing.facts };
  }

  async function close(why) {
    if (!on) return;
    const ending = on;
    on = null;
    clearInterval(ending.watch);
    for (const device of ending.devices.values()) for (const feed of device.feeds) feed({ type: "end", why });
    for (const device of ending.devices.values()) for (const feed of [...device.feeds]) feed(null);
    for (const send of ending.pages) send({ type: "end", why });
    for (const send of [...ending.pages]) send(null);
    try {
      await ending.listener.close();
    } catch (error) {
      log?.error?.(`the sharing's listener did not close: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** One look at the sharing: whether it still has its address, its page and a device in touch. */
  async function look() {
    const mine = on;
    if (!mine) return;
    if (now() >= mine.code.expires) spend();
    if (mine.pages.size === 0 && now() - mine.unwatched >= LEASH_MS) return close("left");
    const online = [...mine.devices.values()].some((device) => device.feeds.size > 0);
    if (!online && now() - mine.touched >= IDLE_MS) return close("idle");
    let found;
    try {
      ({ found } = await reach());
    } catch {
      return;
    }
    if (on === mine && !found.some((one) => one.address === mine.address)) await close("moved");
  }

  /** What a request is: this computer's own page, a device let in, or anyone else. A device that asks is in touch. */
  function who(asked, options) {
    const found = asker(asked, on, options);
    if (found.is === "device") on.touched = now();
    return found;
  }

  return {
    closed,
    /** The sharing that is on: its name, where it listens, its project and who is in; `null` with none. */
    get on() {
      return on ? { id: on.id, host: on.host, port: on.port, address: on.address, project: on.project, devices: on.devices } : null;
    },
    told,

    /**
     * Begin a sharing of one project's board, in the place of any that is on.
     *
     * @param {object} given
     * @param {import("./projects.js").Project} given.project the project on the board
     * @param {string} [given.address] the address to listen on, when the person chose one of the others
     * @returns {Promise<{ok: true, told: Told} | {ok: false, status: number, code: string, error: string}>}
     */
    open({ project, address }) {
      if (closed) return Promise.resolve({ ok: false, ...REFUSALS.closed });
      const begun = asking.then(async () => {
        // The sharing asked for last is the one: whoever followed the one before is told that it was taken.
        await close("taken");
        const { found, away } = await reach();
        const chosen = found.find((one) => one.address === address) ?? found[0];
        if (!chosen) return { ok: false, ...REFUSALS.noNetwork };
        let listener;
        try {
          listener = await listen(chosen.address);
        } catch (error) {
          log?.error?.(`the sharing could not listen on ${chosen.address}: ${error instanceof Error ? error.message : String(error)}`);
          return { ok: false, ...REFUSALS.noListener };
        }
        // A listener with no page to serve would answer a phone that it found nothing: the person is told here.
        if (listener === null) return { ok: false, ...REFUSALS.notBuilt };
        on = {
          id: randomBytes(16).toString("hex"),
          project,
          address: chosen.address,
          port: listener.port,
          host: `${chosen.address}:${listener.port}`,
          others: found.filter((one) => one.address !== chosen.address).map((one) => one.address),
          away,
          listener,
          code: fresh(),
          wrong: 0,
          devices: new Map(),
          /** What stands on the board, as the page that shares it said it. */
          ledger: createLedger({ epoch: now() }),
          /** The page that began it, as the ways to tell it: one for each stream it holds open. */
          pages: new Set(),
          unwatched: now(),
          touched: now(),
          /** Whether anything has asked the listener yet, by its own address. */
          reached: false,
          watch: null,
        };
        on.watch = setInterval(() => void look(), WATCH_MS);
        on.watch.unref?.();
        return { ok: true, told: told() };
      });
      asking = begun.then(() => {}, () => {});
      return begun;
    },

    /**
     * A new code, in place of the one that stands: for another device, or after one ran out.
     *
     * @returns {Told|null} `null` for a sharing that is not on
     */
    renew(share) {
      if (!named(share)) return null;
      on.code = fresh();
      return told();
    },

    /**
     * Throw the standing code away: the sheet that showed it was closed.
     *
     * @returns {Told|null} `null` for a sharing that is not on
     */
    withdraw(share) {
      if (!named(share)) return null;
      spend();
      return told();
    },

    /**
     * Put a device out: its token is good no more, and its feeds end. One that is not in is out already.
     *
     * @returns {Told|null} `null` for a sharing that is not on
     */
    remove(share, id) {
      if (!named(share)) return null;
      const device = on.devices.get(id);
      if (device) {
        on.devices.delete(id);
        for (const feed of device.feeds) feed({ type: "end", why: "removed" });
        for (const feed of [...device.feeds]) feed(null);
        tell({ type: "device", op: "removed", device: shownDevice(device) });
      }
      return told();
    },

    /** End the sharing the page names; `true` when it was on. */
    async end(share, why = "stopped") {
      if (!named(share)) return false;
      await close(why);
      return true;
    },

    /** One look at the sharing, as the timer takes one every five seconds: it ends a sharing whose time has come. */
    check: () => look(),

    /**
     * The page that began the sharing holds a stream open for as long as it shows the board: what happens is
     * told on it, and when the last one closes the sharing has ten seconds to hear from the page again.
     *
     * @param {string} share
     * @param {(event: object|null) => void} send takes an event, or `null` when the sharing has ended
     * @returns {(() => void)|null} what to call when the stream closes; `null` for a sharing that is not on
     */
    watch(share, send) {
      if (!named(share)) return null;
      const mine = on;
      mine.pages.add(send);
      // A stream that was dropped and is held again starts from the sharing as it stands.
      send({ type: "state", ...told() });
      return () => {
        mine.pages.delete(send);
        if (mine.pages.size === 0) mine.unwatched = now();
      };
    },

    /**
     * The page that began the sharing says facts of its board. The ledger keeps the ones that stand, and every
     * device with a feed open is told each fact. With `fresh` the board began again: the ledger lets go of what
     * it held first, and every device is told what stands now in place of what it holds.
     *
     * @param {string} share
     * @param {{fresh?: unknown, facts?: unknown}} said
     * @returns {{ok: true, epoch: number, seq: number, refused: number}
     *   | {ok: false, status: number, code: string, error: string}} `refused` counts the facts that were not
     *   taken: too large, or with no room left for them
     */
    publish(share, { fresh: again, facts } = {}) {
      if (!named(share)) return { ok: false, ...REFUSALS.gone };
      if (!Array.isArray(facts)) return { ok: false, ...REFUSALS.unread };
      if (again === true) on.ledger.reset();
      const { said, refused } = on.ledger.put(facts);
      for (const device of on.devices.values()) {
        for (const feed of device.feeds) {
          if (again === true) feed(hello(device, null));
          else if (said.length > 0) feed({ type: "facts", facts: said });
        }
      }
      return { ok: true, epoch: on.ledger.epoch, seq: on.ledger.seq, refused: refused.length };
    },

    // ───────────── the device's side ─────────────

    /**
     * Whether a request arrived at the sharing's listener by its own address: it may have the device's page.
     * The first that does is told to the page that began the sharing (`reached`): a phone on the network can
     * reach this computer, whatever it goes on to ask.
     */
    arrived(asked) {
      const here = arrived(asked, on);
      if (here && !on.reached) {
        on.reached = true;
        tell({ type: "reached" });
      }
      return here;
    },
    /** Whether a request reached the listener as the device's own page sends one. */
    reached: (asked, options) => reached(asked, on, options),
    asker: who,
    /** The device a request is from, or `null`. */
    deviceOf(asked, options) {
      const found = who(asked, options);
      return found.is === "device" ? found.device : null;
    },

    /**
     * Let a device in by the code on the large screen.
     *
     * @param {object} given
     * @param {unknown} given.code what the device gave
     * @param {Asked} given.asked what its request carries
     * @param {unknown} [given.agent] its User-Agent
     * @param {{touch?: boolean}} [given.hints]
     * @returns {{ok: true, token: string, device: {id: string, name: string}, project: {name: string}}
     *   | {ok: false, status: number, code: string, error: string, left?: number}}
     */
    join({ code, asked, agent, hints }) {
      if (!on || !reached(asked, on, { signed: true })) return { ok: false, ...REFUSALS.notIn };
      const standing = on.code;
      if (standing.spent || now() >= standing.expires) {
        spend();
        return { ok: false, ...REFUSALS.spent };
      }
      const given = typeof code === "string" ? code.replace(/[\s-]/g, "") : "";
      const right = CODE.test(given) && timingSafeEqual(sha256(given), sha256(standing.value));
      if (!right) {
        standing.wrong += 1;
        on.wrong += 1;
        const left = WRONG_MAX - standing.wrong;
        tell({ type: "code", op: "wrong", left });
        if (on.wrong >= WRONG_TOTAL) {
          // No code stands from this moment. The sharing itself ends a turn later, once this try has been
          // answered: ending it drops every connection of its listener, the one being answered among them.
          spend();
          const guessed = on;
          setImmediate(() => on === guessed && void close("guessed"));
          return { ok: false, ...REFUSALS.over };
        }
        if (left <= 0) {
          spend();
          return { ok: false, ...REFUSALS.spent };
        }
        return { ok: false, ...REFUSALS.wrong, left };
      }
      if (on.devices.size >= DEVICES_MAX) {
        // A device that follows the board no more (a tab that was closed, a phone put away) keeps no place
        // from one that has the code: the one that has not followed for longest gives its place up.
        const [gone] = [...on.devices.values()].filter((one) => one.feeds.size === 0).sort((a, b) => a.idle - b.idle);
        if (!gone) return { ok: false, ...REFUSALS.full };
        on.devices.delete(gone.id);
        tell({ type: "device", op: "removed", device: shownDevice(gone) });
      }
      // The code let one device in, and lets in no other.
      spend();
      const token = randomBytes(32).toString("base64url");
      /** @type {Device} */
      const device = { id: randomBytes(4).toString("hex"), name: nameOf(agent, hints), remote: asked.remote, proof: sha256(token), since: now(), idle: now(), feeds: new Set() };
      on.devices.set(device.id, device);
      on.touched = now();
      tell({ type: "device", op: "joined", device: shownDevice(device) });
      return { ok: true, token, device: { id: device.id, name: device.name }, project: { name: on.project.name } };
    },

    /**
     * A device follows the board: it is told what stands and sent the facts it lacks (`hello`), then each fact
     * as the page says it (`facts`), then why the feed ended (`end`).
     *
     * @param {Device} device
     * @param {import("../share/ledger.js").Mark|null} mark the last fact the device took, or `null` for one
     *   that holds nothing
     * @param {(event: object|null) => void} send takes an event, or `null` to end the stream. A device that is
     *   in no more is sent `null` at once, and nothing of the board
     * @returns {() => void} what to call when the stream closes
     */
    follow(device, mark, send) {
      // A device that was put out, or whose sharing ended, since it asked is told nothing of any board.
      if (!isIn(device)) {
        send(null);
        return () => {};
      }
      const mine = on;
      // A device holds a few feeds at most: past that, the oldest is let go.
      for (const oldest of [...device.feeds].slice(0, Math.max(0, device.feeds.size - FEEDS_MAX + 1))) {
        oldest({ type: "end", why: "another" });
        oldest(null);
        device.feeds.delete(oldest);
      }
      // What stands is read and the feed is added in one turn: no fact falls between the two.
      device.feeds.add(send);
      send(hello(device, mark));
      if (device.feeds.size === 1) tell({ type: "device", op: "online", device: shownDevice(device) });
      return () => {
        device.feeds.delete(send);
        mine.touched = now();
        if (device.feeds.size === 0) device.idle = now();
        if (on === mine && mine.devices.has(device.id) && device.feeds.size === 0) tell({ type: "device", op: "offline", device: shownDevice(device) });
      };
    },

    /**
     * A device points at something: the page that began the sharing is told, and nobody else. A pick that was
     * on its way when its device was put out, or when its sharing ended, is nobody's.
     *
     * @param {Device} device
     * @param {object|null} pick what it points at, or `null` for nothing
     * @returns {boolean} whether the page was told: `false` for a device that is in no more
     */
    pick(device, pick) {
      if (!isIn(device)) return false;
      tell({ type: "pick", device: device.id, pick });
      return true;
    },
  };
}
