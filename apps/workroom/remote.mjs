/**
 * The remote canvas's relay: a copy of the canvas for a handheld device on the same network.
 *
 * The page on the big screen (the host) opens a room here and posts what is drawn on the canvas as it
 * changes. Those routes are this app's own server's, which answers this machine only, and only a page that
 * was loaded from this machine under its own name. Opening a room starts a second listener, on the one
 * address the room's own address names, that the network can reach. That one serves the viewing page and the
 * files it needs and, under the room's key, a stream of the canvas. It has no route that mints a session.
 *
 * A room is read-only unless its host says otherwise. Where the host lets devices change the canvas, a
 * viewer may post a change under the room's key: the relay checks its shape and size and hands it to the
 * host's page, which makes it on the canvas as a change by the person's hand, or refuses it. Nothing a
 * viewer posts is made here, kept here, or sent to another viewer.
 *
 * Two keys: the view key is in the address a viewer opens (it is what the big screen shows as a code to
 * scan); the host key is given to the page that opened the room and goes with each of its requests. The host
 * key tells one page of this machine from another; it does not keep another program on this machine out.
 */

import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { join } from "node:path";

import { createStaticRoute } from "@nuance-app-library/token-server/static";

/** 8868 is the remote canvas's: beside the app's 8866 and the dev page's 8867. */
export const REMOTE_PORT = 8868;
/** How many devices may watch one canvas. */
export const MOST_VIEWERS = 8;
/**
 * The most one post of the canvas may weigh, in bytes. The host's page keeps its posts under this with room
 * to spare (`BUDGET` in src/remote/host.js): a heavier canvas goes an instrument to a post, and an
 * instrument too heavy by itself is left as devices last saw it.
 */
export const MOST_BYTES = 4_000_000;
/**
 * The most that may wait to be read by one viewer, in bytes: more than a whole canvas of four instruments
 * at the size of a post each. A viewer further behind is let go; its page asks again and is sent the canvas whole.
 */
export const MOST_BEHIND = 6 * MOST_BYTES;
/**
 * A room nobody posts to is told to its viewers as away after this long, and closed after the longer time,
 * in ms. A page in a tab that is not in front may post only once a minute: that is not away.
 */
export const AWAY_MS = 75_000;
export const IDLE_MS = 15 * 60_000;
/**
 * How often each stream is sent a beat, in ms: it keeps the stream open, and a device that hears none for a
 * few of them knows that the big screen can no longer be reached though nothing has said so.
 */
export const BEAT_MS = 5_000;
/**
 * The most one change from a viewer may weigh, in bytes (a whole file of the code project fits); how many
 * changes of one viewer may wait for the host, and how much they may weigh together. One viewer's changes
 * take no room from another's.
 */
export const MOST_HAND_BYTES = 400_000;
export const MOST_HANDS = 25;
export const MOST_HANDS_BYTES = 3 * MOST_HAND_BYTES;
/** How deep a change's parts may nest: every change a view makes is shallower. */
export const MOST_DEPTH = 8;
/** How long the host's request for viewers' changes is held open when there are none, in ms. */
export const HANDS_WAIT_MS = 25_000;
/**
 * How long a change waits for the host, in ms: one that has waited longer is not handed over, for the device
 * that made it has given it up by then. And how long after the host last asked for changes it still counts
 * as listening: a change posted to a host that is not listening is refused at once.
 */
export const KEEP_MS = 4_000;
export const HEARD_MS = 5_000;
/**
 * How many posts of a change the room reads at one time: two for each place a viewer may have. One that
 * comes while so many are still arriving is refused unread. And how long a change may take to arrive whole,
 * in ms: longer than a device waits for the room to take its change, so that one that is only slow gives up
 * by itself first.
 */
export const MOST_ARRIVING = 2 * MOST_VIEWERS;
export const ARRIVE_MS = 10_000;
/** The header a page must send to open a room: a page of another site cannot send one without asking first, and is not answered. */
export const HOST_HEADER = "x-workroom-remote";
export const KEY_HEADER = "x-workroom-host";

const INSTRUMENTS = new Set(["sheet", "slides", "board", "code"]);
const WORK = new Set(["idle", "running", "held"]);
/** The names this machine answers to by itself, with or without a port. */
const OWN_NAME = /^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/i;
/** What someone who opens an address that shows no canvas is told. */
const GONE = `<!doctype html>
<html lang="en">
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="color-scheme" content="light dark" />
<title>Workroom</title>
<body style="font: 17px/1.5 system-ui, sans-serif; margin: 2rem">
<p>This canvas is not shared at this address any more.</p>
<p>Scan the code on the big screen again.</p>
</body>
</html>
`;

const key = () => randomBytes(18).toString("base64url");
const same = (a, b) => {
  const one = Buffer.from(String(a));
  const two = Buffer.from(String(b));
  return one.length === two.length && timingSafeEqual(one, two);
};
const loopback = (address) => address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1";
/**
 * Whether a request was made to this machine under its own name and, where it says which page made it, by a
 * page loaded from this machine. A page of another site whose name has been pointed at this machine fails
 * both: its requests name that site.
 */
const ours = (req) => {
  if (!OWN_NAME.test(String(req.headers.host ?? ""))) return false;
  const origin = req.headers.origin;
  return origin === undefined || OWN_NAME.test(String(origin).replace(/^https?:\/\//i, ""));
};

/** Answers with JSON. The text is made before anything is written, so that one that cannot be made is a failure, not half an answer. */
function json(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(text);
}

/**
 * This machine's addresses on the networks it is on, the likeliest first: wireless and wired before tunnels
 * and bridges. Addresses a machine gives itself when no network answered are left out.
 * @param {ReturnType<typeof networkInterfaces>} [interfaces]
 * @returns {string[]}
 */
export function lanAddresses(interfaces = networkInterfaces()) {
  const rank = (name) => (/^(en|eth|wl)/.test(name) ? 0 : /^(bridge|utun|awdl|llw|docker|veth|vmnet|tun|tap)/.test(name) ? 2 : 1);
  const found = [];
  for (const [name, list] of Object.entries(interfaces)) {
    for (const each of list ?? []) {
      if (each.family !== "IPv4" || each.internal || each.address.startsWith("169.254.")) continue;
      found.push({ name, address: each.address });
    }
  }
  return found.sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name)).map((each) => each.address);
}

/**
 * The built files the viewing page needs: those `remote.html` names, and those they name in turn. The rest
 * of the build (the room's own page among it) is not the network's to ask for.
 * @param {string} publicDir
 * @returns {Set<string>} names in the build's `assets` folder
 */
export function pageFiles(publicDir) {
  const dir = join(publicDir, "assets");
  const found = new Set();
  let names = [];
  try {
    names = readdirSync(dir);
  } catch {
    return found;
  }
  const follow = (text) => {
    for (const name of names) {
      if (found.has(name) || !text.includes(name)) continue;
      found.add(name);
      if (/\.(js|css)$/.test(name)) follow(readFileSync(join(dir, name), "utf8"));
    }
  };
  try {
    follow(readFileSync(join(publicDir, "remote.html"), "utf8"));
  } catch {
    // No viewing page has been built: nothing is served.
  }
  return found;
}

/**
 * What a host's post may carry, and nothing else of it: the instruments as drawn, which is in front, the
 * state of the work, the line the canvas bar says, where her hand is, and a place she rings for the person.
 * @param {unknown} raw
 * @returns {object | null} null for a post that is not one
 */
export function readPost(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const text = (value, most) => (typeof value === "string" && value.length <= most ? value : undefined);
  const post = {};
  if (INSTRUMENTS.has(raw.front)) post.front = raw.front;
  if (WORK.has(raw.work)) post.work = raw.work;
  if (text(raw.says, 300) !== undefined) post.says = raw.says;
  if (typeof raw.calling === "boolean") post.calling = raw.calling;
  if (typeof raw.edit === "boolean") post.edit = raw.edit;
  // Which of each viewer's changes the host has dealt with, and those it refused, with why.
  if (raw.acks && typeof raw.acks === "object" && !Array.isArray(raw.acks)) {
    const acks = {};
    for (const [viewer, seq] of Object.entries(raw.acks).slice(0, MOST_VIEWERS * 4)) if (/^[A-Za-z0-9_-]{6,32}$/.test(viewer) && Number.isFinite(seq)) acks[viewer] = seq;
    if (Object.keys(acks).length) post.acks = acks;
  }
  if (Array.isArray(raw.refused)) {
    const refused = raw.refused.slice(0, MOST_VIEWERS * MOST_HANDS).filter((each) => each && typeof each === "object" && typeof each.viewer === "string" && Number.isFinite(each.seq)).map((each) => ({ viewer: each.viewer.slice(0, 32), seq: each.seq, why: typeof each.why === "string" ? each.why.slice(0, 300) : "" }));
    if (refused.length) post.refused = refused;
  }
  if (raw.touch === null) post.touch = null;
  else if (raw.touch && typeof raw.touch === "object" && INSTRUMENTS.has(raw.touch.instrument) && text(raw.touch.ref, 300) !== undefined) {
    post.touch = {
      instrument: raw.touch.instrument,
      ref: raw.touch.ref,
      kind: text(raw.touch.kind, 20) ?? "aim",
      label: text(raw.touch.label, 300) ?? "",
      ms: Number.isFinite(raw.touch.ms) ? Math.max(0, Math.min(60_000, raw.touch.ms)) : 0,
    };
  }
  if (raw.shown === null) post.shown = null;
  else if (raw.shown && typeof raw.shown === "object" && INSTRUMENTS.has(raw.shown.instrument) && text(raw.shown.ref, 300) !== undefined && Number.isFinite(raw.shown.n)) {
    post.shown = { instrument: raw.shown.instrument, ref: raw.shown.ref, note: text(raw.shown.note, 300) ?? "", n: raw.shown.n };
  }
  if (raw.instruments && typeof raw.instruments === "object" && !Array.isArray(raw.instruments)) {
    const drawn = {};
    for (const id of INSTRUMENTS) if (typeof raw.instruments[id] === "string") drawn[id] = raw.instruments[id];
    if (Object.keys(drawn).length) post.instruments = drawn;
  }
  return post;
}

/**
 * Whether a value nests no deeper than `most`. It is gone through level by level, with no call inside a
 * call, so that no depth of nesting can exhaust it.
 * @param {unknown} value @param {number} most
 */
function shallow(value, most) {
  let level = [value];
  for (let depth = 0; level.length; depth += 1) {
    if (depth > most) return false;
    const next = [];
    for (const each of level) {
      if (!each || typeof each !== "object") continue;
      for (const inner of Array.isArray(each) ? each : Object.values(each)) if (inner && typeof inner === "object") next.push(inner);
    }
    level = next;
  }
  return true;
}

/**
 * A change a viewer posts: which of its changes this is, the instrument, and the change itself, as the
 * instrument's own model takes one. The host's page decides whether it is a change a hand may make, and the
 * model checks it; here only its shape is, and that it nests no deeper than any change does.
 * @param {unknown} raw
 * @returns {{seq: number, instrument: string, op: {op: string}} | null}
 */
export function readHand(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const { seq, instrument, op } = /** @type {Record<string, unknown>} */ (raw);
  if (!Number.isSafeInteger(seq) || /** @type {number} */ (seq) < 1 || !INSTRUMENTS.has(/** @type {string} */ (instrument))) return null;
  if (!op || typeof op !== "object" || Array.isArray(op) || typeof (/** @type {{op?: unknown}} */ (op).op) !== "string" || /** @type {{op: string}} */ (op).op.length > 40) return null;
  if (!shallow(op, MOST_DEPTH)) return null;
  return { seq: /** @type {number} */ (seq), instrument: /** @type {string} */ (instrument), op: /** @type {{op: string}} */ (op) };
}

/** The ways a hand is at work on a device before any change is made: keys, or a press. */
const WORK_KINDS = new Set(["key", "pointer"]);

/**
 * Reads a request's body as JSON, up to a size. Answers `{value, size}` or `{status, error}`. A body that is
 * too large is read to its end and dropped, so that the answer reaches whoever sent it; one many times too
 * large is cut off. With `within`, a body that has not arrived whole after so many ms is given up (408) and
 * what had come of it is let go.
 */
function body(req, most, within = 0) {
  return new Promise((resolve) => {
    let parts = [];
    let size = 0;
    let done = false;
    const end = (answer) => {
      if (done) return;
      done = true;
      clearTimeout(late);
      parts = [];
      resolve(answer);
    };
    const late = within > 0 ? setTimeout(() => end({ status: 408, error: "it took too long to arrive" }), within) : undefined;
    req.on("data", (part) => {
      if (done) return;
      size += part.length;
      if (size <= most) return void parts.push(part);
      parts = [];
      if (size > most * 8) {
        end({ status: 413, error: "too large" });
        req.destroy();
      }
    });
    req.on("end", () => {
      if (size > most) return end({ status: 413, error: "too large" });
      try {
        end({ value: JSON.parse(Buffer.concat(parts).toString("utf8") || "{}"), size });
      } catch {
        end({ status: 400, error: "not JSON" });
      }
    });
    req.on("error", () => end({ status: 400, error: "the request broke off" }));
  });
}

/**
 * @param {object} [options]
 * @param {string} options.publicDir the built page's folder: the viewing page is `remote.html` in it
 * @param {number} [options.port] where the network's listener listens; 0 lets the system choose
 * @param {() => string[]} [options.addresses] this machine's addresses on its networks
 * @param {string} [options.pagePolicy] the Content-Security-Policy the viewing page is served with
 * @param {number} [options.handsWaitMs] how long the host's request for viewers' changes is held open with none to give
 * @param {number} [options.mostBehind] the most that may wait to be read by one viewer, in bytes
 * @param {number} [options.arriveMs] how long a viewer's change may take to arrive whole
 * @param {{now: () => number}} [options.clock]
 * @param {Pick<Console, "log" | "warn" | "error">} [options.log]
 */
export function createRemote({ publicDir, port = Number(process.env.WORKROOM_REMOTE_PORT ?? REMOTE_PORT), addresses = lanAddresses, pagePolicy, handsWaitMs = HANDS_WAIT_MS, mostBehind = MOST_BEHIND, arriveMs = ARRIVE_MS, clock = { now: () => Date.now() }, log = console } = {}) {
  const page = createStaticRoute(publicDir);
  const assets = createStaticRoute(join(publicDir, "assets"));
  /** The built files the network may ask for, read as the listener starts. */
  let files = new Set();
  /**
   * The room, while one is open. `viewers` is each viewer's stream with the name it was given; `hands` is
   * what viewers posted that the host has not taken yet (each with whose it is, when it came and what it
   * weighs); `handed` is each change the host's page was given and has not answered yet (whose, which, and
   * the instrument: not the change itself); `seqs` the newest change taken from each viewer; `waiting` the
   * host's request for changes, and `heard` when the host last asked.
   * @type {{view: string, host: string, state: {edit?: boolean, instruments: Record<string, string>}, viewers: Map<import("node:http").ServerResponse, string>, posted: number, away: boolean, hands: Array<{viewer: string, at: number, size: number, [key: string]: unknown}>, handed: Array<{viewer: string, seq: number, instrument: string}>, seqs: Map<string, number>, waiting: null | (() => void), heard: number} | null}
   */
  let room = null;
  /** How many posts of a viewer's change are being read now. */
  let arriving = 0;
  /** @type {import("node:http").Server | null} */
  let listener = null;
  /** The address and port the listener is on. @type {{host: string, port: number} | null} */
  let bound = null;
  /** @type {Promise<{port: number} | {error: string}> | null} */
  let starting = null;
  /** @type {ReturnType<typeof setInterval> | null} */
  let beat = null;

  const address = () => (bound && room ? `http://${bound.host}:${bound.port}/r/${room.view}` : null);
  const frame = (event, data) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  /** Writes to one viewer, or lets it go when too much already waits for it to read. */
  function pass(viewer, text) {
    if (viewer.writableLength > mostBehind) {
      room?.viewers.delete(viewer);
      viewer.destroy();
      return;
    }
    viewer.write(text);
  }
  const tell = (event, data) => {
    if (!room) return;
    const text = frame(event, data);
    for (const viewer of [...room.viewers.keys()]) pass(viewer, text);
  };
  /**
   * Passes a host's post on. What it answers to viewers' changes goes to the viewer each answer names and to
   * no other: no viewer learns another's name, or what became of another's changes.
   */
  function share(post) {
    const { acks, refused, ...rest } = post;
    if (!acks && !refused) return tell("canvas", post);
    const all = Object.keys(rest).length ? frame("canvas", rest) : null;
    for (const [viewer, name] of [...room.viewers]) {
      const mine = { ...rest };
      if (acks && Object.hasOwn(acks, name)) mine.acks = { [name]: acks[name] };
      const theirs = (refused ?? []).filter((each) => each.viewer === name);
      if (theirs.length) mine.refused = theirs;
      if (mine.acks || mine.refused) pass(viewer, frame("canvas", mine));
      else if (all) pass(viewer, all);
    }
  }

  /** Takes the listener off the network. The streams it carried end with it. */
  function unlisten() {
    if (room) for (const viewer of [...room.viewers.keys()]) viewer.end();
    if (listener) {
      listener.close();
      listener.closeAllConnections?.();
    }
    listener = null;
    bound = null;
  }

  function close() {
    if (beat) clearInterval(beat);
    beat = null;
    if (room) {
      tell("closed", {});
      room.waiting?.();
    }
    unlisten();
    room = null;
  }

  /** Each beat keeps the streams open, says when the host has gone quiet, and closes a room left alone. */
  function onBeat() {
    if (!room) return;
    const quiet = clock.now() - room.posted;
    if (quiet > IDLE_MS) return close();
    const away = quiet > AWAY_MS;
    if (away !== room.away) {
      room.away = away;
      tell("away", { away });
    }
    const text = frame("beat", {});
    for (const viewer of [...room.viewers.keys()]) pass(viewer, text);
  }

  // --- What the network may ask for -----------------------------------------------------------------------

  /**
   * A viewer's change, where the room's host lets viewers make them: handed to the host's page, and to
   * nobody else. Only a viewer that is watching, under its own name, is heard.
   */
  async function hand(req, res) {
    if (!room.state.edit) return json(res, 403, { error: "This canvas is shared to be read, not changed." });
    if (!String(req.headers["content-type"] ?? "").startsWith("application/json")) return json(res, 415, { error: "a change is posted as JSON" });
    // Only so many are read at one time, and each is given only so long to arrive: whoever sends half a
    // change and no more holds no more of this machine than that, and not for long. A post that is refused
    // unread, or given up half way, has its socket closed with the answer.
    if (arriving >= MOST_ARRIVING) {
      res.setHeader("connection", "close");
      return json(res, 429, { error: "too many changes are arriving at once" });
    }
    arriving += 1;
    const read = await body(req, MOST_HAND_BYTES, arriveMs).finally(() => (arriving -= 1));
    if ("error" in read) {
      if (read.status === 408) res.setHeader("connection", "close");
      return json(res, read.status, { error: read.error });
    }
    if (!room) return json(res, 404, { error: "not found" });
    const viewer = typeof read.value?.viewer === "string" ? read.value.viewer : "";
    if (![...room.viewers.values()].includes(viewer)) return json(res, 400, { error: "not a change from a device that is watching" });
    if (!room.state.edit) return json(res, 403, { error: "This canvas is shared to be read, not changed." });
    // A host that has stopped asking will not make the change: the device is told now, not when it has waited.
    if (!room.waiting && clock.now() - room.heard > HEARD_MS) return json(res, 503, { error: "the big screen is not answering" });
    const mine = room.hands.filter((each) => each.viewer === viewer);

    // A hand at work before it has changed anything: said to the host so that the work on the canvas gives
    // way to it as to a hand at the big screen. One waits for the host at a time.
    if (read.value && typeof read.value === "object" && "work" in read.value) {
      if (!WORK_KINDS.has(read.value.work)) return json(res, 400, { error: "not a change from a device that is watching" });
      if (!mine.some((each) => "work" in each)) {
        room.hands.push({ viewer, work: read.value.work, at: clock.now(), size: 0 });
        room.waiting?.();
      }
      return json(res, 202, {});
    }

    const change = readHand(read.value);
    // A device's changes are numbered upwards: one numbered at or under the last taken is not its next change.
    if (!change || change.seq <= (room.seqs.get(viewer) ?? 0)) return json(res, 400, { error: "not a change from a device that is watching" });
    const weight = mine.reduce((sum, each) => sum + each.size, 0);
    // So many of a device's changes may be unanswered and no more: those that wait for the host, and those
    // the host was handed and has not answered. Each is remembered until it is answered.
    const unanswered = mine.filter((each) => !("work" in each)).length + room.handed.filter((each) => each.viewer === viewer).length;
    if (unanswered >= MOST_HANDS || weight + read.size > MOST_HANDS_BYTES) return json(res, 429, { error: "the big screen has not caught up" });
    room.seqs.set(viewer, change.seq);
    room.hands.push({ viewer, ...change, at: clock.now(), size: read.size });
    room.waiting?.();
    return json(res, 202, { taken: change.seq });
  }

  async function serve(req, res) {
    const path = String(req.url ?? "").split("?")[0];
    const asked = /^\/r\/([A-Za-z0-9_-]{8,64})(\/events|\/hand|\/)?$/.exec(path);
    const here = Boolean(asked && room && same(asked[1], room.view));
    if (req.method === "POST" && here && asked[2] === "/hand") return hand(req, res);
    if (req.method !== "GET" && req.method !== "HEAD") return json(res, 405, { error: "method not allowed" });
    if (path.startsWith("/assets/")) {
      const name = path.slice("/assets/".length);
      if (!files.has(name)) return json(res, 404, { error: "not found" });
      req.url = `/${name}`;
      return assets(req, res);
    }
    if (!asked || asked[2] === "/hand") return json(res, 404, { error: "not found" });
    const stream = asked[2] === "/events";
    if (!here) {
      if (stream) return json(res, 404, { error: "not found" });
      // An address that shows no canvas (an old one, a mistyped one) is answered in words a person can read.
      res.writeHead(404, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer", ...(pagePolicy ? { "content-security-policy": pagePolicy } : {}) });
      return res.end(req.method === "HEAD" ? undefined : GONE);
    }
    if (!stream) {
      // The key is in the address: it is not sent on to anything the page asks for, and the page is not kept.
      res.setHeader("referrer-policy", "no-referrer");
      res.setHeader("cache-control", "no-store");
      if (pagePolicy) res.setHeader("content-security-policy", pagePolicy);
      req.url = "/remote.html";
      return page(req, res);
    }
    const full = room.viewers.size >= MOST_VIEWERS;
    // A device asks this way whether there is a place for it, without taking one.
    if (req.method === "HEAD") {
      res.writeHead(full ? 503 : 200, { "cache-control": "no-store" });
      return res.end();
    }
    if (full) return json(res, 503, { error: "too many devices are watching this canvas" });
    res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", connection: "keep-alive", "x-accel-buffering": "no" });
    res.write("retry: 2000\n\n");
    // Each stream is given a name: a change the viewer posts says whose it is, and the host answers it by that name.
    const name = key().slice(0, 12);
    res.write(frame("canvas", { ...room.state, whole: true, you: name }));
    if (room.away) res.write(frame("away", { away: true }));
    const mine = room;
    mine.viewers.set(res, name);
    req.on("close", () => {
      mine.viewers.delete(res);
      mine.seqs.delete(name);
      // What a stream that has ended still had waiting is not handed over: its device has drawn the canvas
      // again, and a viewer that leaves does not leave its allowance behind for the next one to add to.
      mine.hands = mine.hands.filter((each) => each.viewer !== name);
      mine.handed = mine.handed.filter((each) => each.viewer !== name);
    });
  }

  /**
   * Starts the network's listener on one of this machine's addresses, or moves it there when the machine's
   * address has changed. Answers the port, or the reason it could not listen.
   * @param {string} host
   */
  function listen(host) {
    if (listener && bound?.host === host) return Promise.resolve({ port: bound.port });
    if (starting) return starting;
    unlisten();
    files = pageFiles(publicDir);
    starting = new Promise((resolve) => {
      const made = createServer((req, res) => {
        serve(req, res).catch((error) => {
          log.error("[remote] a request failed", error);
          if (!res.headersSent) json(res, 500, { error: "the remote canvas failed" });
          else res.end();
        });
      });
      made.on("error", (error) => resolve({ error: error.code === "EADDRINUSE" ? `port ${port} is taken` : error.message }));
      made.listen(port, host, () => {
        listener = made;
        bound = { host, port: /** @type {import("node:net").AddressInfo} */ (made.address()).port };
        if (!beat) {
          beat = setInterval(onBeat, BEAT_MS);
          beat.unref?.();
        }
        resolve({ port: bound.port });
      });
    }).finally(() => {
      starting = null;
    });
    return starting;
  }

  // --- What this machine's own page may ask for ---------------------------------------------------------------

  /**
   * The host's routes, under `/remote/`. Only a page loaded from this machine under its own name is
   * answered, and only one that sends the header a page of another site could not.
   * @param {import("node:http").IncomingMessage} req @param {import("node:http").ServerResponse} res
   */
  async function handle(req, res) {
    try {
      await answer(req, res);
    } catch (error) {
      // Whatever goes wrong in one request, the app's server goes on.
      log.error("[remote] a request failed", error);
      if (!res.headersSent) json(res, 500, { error: "the remote canvas failed" });
      else res.end();
    }
  }

  async function answer(req, res) {
    const path = String(req.url ?? "").split("?")[0];
    if (!loopback(req.socket.remoteAddress) || !ours(req)) return json(res, 403, { error: "the remote canvas is opened from this machine only" });
    // Whether a canvas is shared and how many watch it. Where it is shared is told only to the page that shares it.
    if (path === "/remote/status" && req.method === "GET") return json(res, 200, { open: Boolean(room), viewers: room ? room.viewers.size : 0 });
    if (req.method !== "POST") return json(res, 405, { error: "method not allowed" });
    if (req.headers[HOST_HEADER] !== "host") return json(res, 403, { error: "not the workroom's own page" });

    if (path === "/remote/open") {
      const [host] = addresses();
      if (!host) {
        close();
        return json(res, 503, { error: "This machine is on no network a handheld device could reach it on." });
      }
      const heard = await listen(host);
      if ("error" in heard) return json(res, 503, { error: `The remote canvas could not be opened: ${heard.error}.` });
      // A page that opens the room again (a reload) is its host from then on; the viewers' address stands.
      if (!room) room = { view: key(), host: key(), state: { instruments: {} }, viewers: new Map(), posted: clock.now(), away: false, hands: [], handed: [], seqs: new Map(), waiting: null, heard: clock.now() };
      else {
        room.host = key();
        // The page that had the room is its host no more: its request for changes is let go. What it was
        // handed and had not answered, and what waited for it, is not the new page's to make (its canvas may
        // be another). Each change is kept as one that came too late, without what it was, the oldest
        // first, so that the new page tells its device it was not made.
        room.waiting?.();
        room.hands = [...room.handed, ...room.hands.filter((each) => "seq" in each)].map(({ viewer, seq, instrument }) => ({ viewer, seq, instrument, at: -Infinity, size: 0 }));
        room.handed = [];
      }
      room.posted = clock.now();
      room.heard = clock.now();
      return json(res, 200, { url: address(), hostKey: room.host, viewers: room.viewers.size });
    }

    // A page with no room to speak to opens one. A page whose room another page of this machine has since
    // opened is told so, and is to leave it alone.
    const given = String(req.headers[KEY_HEADER] ?? "");
    if (!room || !given) return json(res, 403, { error: room ? "this page is not the room's host" : "no room is open" });
    if (!same(given, room.host)) return json(res, 409, { error: "taken" });

    if (path === "/remote/state") {
      const read = await body(req, MOST_BYTES);
      if ("error" in read) return json(res, read.status, { error: read.error });
      const post = readPost(read.value);
      if (!post) return json(res, 400, { error: "not a canvas" });
      if (!room) return json(res, 403, { error: "no room is open" });
      if (!same(given, room.host)) return json(res, 409, { error: "taken" });
      room.posted = clock.now();
      if (room.away) {
        room.away = false;
        tell("away", { away: false });
      }
      if (Object.keys(post).length) {
        // A place she shows and the host's answers to viewers' changes are for whoever is watching now: one
        // who comes later is not sent them.
        const { shown: _shown, acks: _acks, refused: _refused, ...kept } = post;
        room.state = { ...room.state, ...kept, instruments: { ...room.state.instruments, ...post.instruments } };
        // A room that is read-only again keeps no change that was on its way.
        if (post.edit === false) {
          room.hands = [];
          room.handed = [];
        }
        // An answer ends a change: what the host says it has dealt with, or refuses, is remembered no longer.
        const { acks, refused = [] } = post;
        if (acks || refused.length) {
          room.handed = room.handed.filter((each) => !(acks && Object.hasOwn(acks, each.viewer) && each.seq <= acks[each.viewer]) && !refused.some((one) => one.viewer === each.viewer && one.seq === each.seq));
        }
        share(post);
      }
      return json(res, 200, { viewers: room.viewers.size });
    }

    if (path === "/remote/hands") {
      // The viewers' changes, as they come. With none, the request is held open for a while, so that the host
      // hears of one the moment it is posted; a second request lets the first go.
      const held = room;
      held.waiting?.();
      held.heard = clock.now();
      if (!held.hands.length) {
        await new Promise((resolve) => {
          // Let go by a change that comes, by the time running out, by a later request, or by this one breaking off.
          const done = () => {
            clearTimeout(timer);
            if (held.waiting === done) held.waiting = null;
            resolve(undefined);
          };
          const timer = setTimeout(done, handsWaitMs);
          held.waiting = done;
          req.on("close", done);
        });
      }
      if (room !== held) return json(res, 403, { error: "no room is open" });
      if (!same(given, held.host)) return json(res, 409, { error: "taken" });
      // A request that broke off cannot be answered: what waits is kept for the page's next one.
      if (res.destroyed) return;
      held.heard = clock.now();
      // What has waited too long is not made: the device that made it has given it up and drawn the canvas
      // again. The host is told which change it was, so that it can say so to that device; a hand at work
      // that waited too long is nobody's news.
      const hands = [];
      for (const { at, size: _size, ...each } of held.hands.splice(0)) {
        if (clock.now() - at <= KEEP_MS) hands.push(each);
        else if ("seq" in each) hands.push({ viewer: each.viewer, seq: each.seq, instrument: each.instrument, late: true });
      }
      // Each change handed over is remembered until the host answers it: a page that goes away with a
      // change unanswered leaves it to be told to the page that opens the room next.
      for (const each of hands) if ("seq" in each) held.handed.push({ viewer: each.viewer, seq: each.seq, instrument: each.instrument });
      return json(res, 200, { hands });
    }

    if (path === "/remote/close") {
      close();
      return json(res, 200, { open: false });
    }
    return json(res, 404, { error: "not found" });
  }

  return {
    handle,
    close,
    /** Whether a room is open, and where the network reaches it. */
    status: () => ({ open: Boolean(room), port: bound ? bound.port : 0, viewers: room ? room.viewers.size : 0, url: address() }),
    /** What each beat does, for whoever keeps the time themselves. */
    beat: onBeat,
  };
}
