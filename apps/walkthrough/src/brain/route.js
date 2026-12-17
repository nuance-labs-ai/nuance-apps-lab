/**
 * The routes that reach the brain, and the one that reaches the projects.
 *
 * `POST /think`: one request for the brain, answered as a stream of events.
 * The body is `{thread, source, lines, attachments, showing, effort}`
 * (`ask.js`). The answer is `text/event-stream`, one JSON object per `data:`
 * line: `start` first, the brain's own events (`turn.js`) as the work goes,
 * then `say` (the line for the persona) and `done`, or `error`. When the
 * page drops the connection, the turn is stopped. The thread says which
 * project the question is about.
 *
 * `GET /map`: a project's map as it stands, `{map, current, making}`:
 * the map (`map.js`), whether it was made from the code as it is now, and
 * whether one is being drawn, here or inside a question. `POST /map` has the
 * brain draw it, outside any call. Its body may hold `{redraw, effort}`, and
 * its answer is the same stream without `say`: `start`, the brain's events
 * (the map's own among them), then `done`, or `error`. The request says
 * which project's map it is for; one it may not have is answered 404.
 *
 * One map is drawn at a time in a project (`maps.js`), on these two routes
 * together. A drawing is under way from `POST /map` to the end of its
 * stream, and inside a question from the `map` event that opens it to the
 * one that says it is done or failed. While one is, `POST /map` answers 409,
 * and a question on a thread of that project whose page shows the map waits
 * for it before its turn starts: after `start` its stream says
 * `{type: "wait", for: "map"}`, and the turn's time is counted from the
 * drawing's end.
 *
 * `GET /projects`: which project the page is on and which it could go to,
 * `{open, current, recent, found}` (`projects.js`), with `missing` when the
 * address names one this request cannot have, and beside it `error`, the
 * sentence for why, when there is one to give. `POST /projects` opens the
 * folder at `{path}` and answers `{project}`; a folder that may not be
 * opened is answered 400 with `{error, code}`, the error a sentence the page
 * shows as it is, and a request that may open none 403.
 *
 * `/share` and the routes under it are the page's side of showing its board
 * on a phone or a tablet (`share.js`): they are this computer's own page's
 * alone. `GET /share` answers `{open}`: whether this page may show its
 * board. `POST /share {project, address}` begins a sharing, in place of any
 * that was on, and answers what the large screen shows: `{share, project,
 * address, away, link, code, expires, others, devices}`. `share` names the
 * sharing to the page that began it and to nobody else, and the page says
 * it in the header `X-Walkthrough-Share` on everything else it asks:
 * `POST /share/code` makes a new code and `DELETE /share/code` throws the
 * standing one away, `POST /share/remove {device}` puts a device out,
 * `DELETE /share` ends it, and `GET /share/events` is a stream the page
 * holds open for as long as it shares: `state` first, then `device`, `code`,
 * `pick` and `end` events. The sharing ends ten seconds after the page lets
 * go of it. `POST /share/feed {fresh, facts}` says facts of the board
 * (`../share/ledger.js`) and answers `{epoch, seq, refused}`.
 *
 * The device's side is a listener of its own (`createDeviceRoute`), which
 * serves nothing else: `GET /` the device's page and `GET /assets/…` the
 * built files that page is made of, and no other built file;
 * `POST /join {code, touch}` lets a device in and answers `{token, device,
 * project}`; then, with the token (`Authorization: Bearer …`), `GET /code`
 * and `GET /code?path=…` the shared project's files, `GET /map` its map,
 * `GET /feed?since=<epoch>:<seq>` the board's facts as a stream (`hello`
 * with what stands and the facts the device lacks, `facts` as the page says
 * them, a beat every five seconds, `end`), and `POST /pick {pick}` what the
 * person points at there.
 *
 * Whatever a request does, it ends alone: each listener's handler is
 * `guarded`.
 */
import { markOf } from "../share/ledger.js";
import { DEFAULT_EFFORT, EFFORTS, askFrom } from "./ask.js";
import { carriedBy } from "./local.js";
import { NO_PROJECT } from "./projects.js";
import { REFUSALS } from "./share.js";
import { theirsOf } from "./pr/brief.js";
import { ON_THE_BOARD, leadIn, spokenLine } from "./spoken.js";

/** What the persona says for a turn that has no line of its own. */
const LINES = Object.freeze({
  refused: "That's one I can't help with here. Is there another way I can come at it?",
  early: "Part of it is on the board, but I couldn't finish. Ask me to pick it up from there.",
  unfinished: "I couldn't finish that one. Could you ask me again, or about a smaller part?",
  empty: "I came back empty on that one. Could you ask it another way?",
  walk: "I've got it. Let me walk you through it.",
});

export function sendJson(res, status, body, headers = {}) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers });
  res.end(JSON.stringify(body));
}

/**
 * A listener's handler, kept from ending the server: whatever `handler` throws or rejects with ends that one
 * request, and no more. A request that was cut short before it was whole (its sender went, or took too long to
 * send it) has nobody left to answer, and is let go without a word. Anything else is this server's own fault:
 * it is said once in the log, and answered 500 where no answer has begun.
 *
 * @param {(req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => unknown} handler
 * @param {{error?: Function}} [log]
 * @returns {(req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => Promise<void>}
 */
export function guarded(handler, log = console) {
  return async function handleGuarded(req, res) {
    try {
      await handler(req, res);
    } catch (error) {
      const cut = req.destroyed === true && req.complete !== true;
      if (!cut) log?.error?.(`a request failed: ${error instanceof Error ? error.message : String(error)}`);
      if (cut || res.headersSent || res.destroyed) res.destroy();
      else sendJson(res, 500, { error: "this request could not be completed" });
    }
  };
}

/**
 * The request's JSON body, or `null` when it is too large or not an object. A request that is cut short before
 * its body is whole has no body: the read rejects, and the request ends there (`guarded`), with nothing done
 * for it.
 */
export async function readJson(req, max) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) return null;
    chunks.push(chunk);
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** One event as a stream carries it. */
const written = (event) => `data: ${JSON.stringify(event)}\n\n`;

/** How often a stream that says nothing else says that it is still there. */
const BEAT_MS = 15_000;
/**
 * And how often a device's feed does: whoever reads it knows a connection that died without a word by the
 * beats that stop coming, and a phone that holds an old stop for hers should know soon.
 */
const FEED_BEAT_MS = 5_000;

/**
 * Answer `res` as a stream of events, with a beat every `beatMs` while nothing else is said. The work behind
 * it is stopped (`signal`) when the page lets go of the connection, or when the time it was given (`within`)
 * has passed.
 */
export function openStream(res, beatMs = BEAT_MS) {
  res.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-store",
    "x-accel-buffering": "no",
  });
  const stopper = new AbortController();
  const beat = setInterval(() => !res.writableEnded && res.write(": still here\n\n"), beatMs);
  let late = false;
  let left = false;
  let deadline = null;
  res.on("close", () => {
    if (res.writableEnded) return;
    left = true;
    stopper.abort();
  });
  return {
    signal: stopper.signal,
    /** Whether the page let go of the connection before the answer ended: what was sent after never reached it. */
    get left() {
      return left;
    },
    /** Give the work `ms` from now. */
    within(ms) {
      clearTimeout(deadline);
      deadline = setTimeout(() => {
        late = true;
        stopper.abort();
      }, ms);
    },
    send(event) {
      if (!res.writableEnded) res.write(written(event));
    },
    /** The `error` event for work that threw: that it ran out of time, that it was stopped, or what went wrong. */
    failure(error, tooLong, log) {
      const known = error?.name === "ThinkError";
      if (late) return { type: "error", code: "deadline", message: tooLong };
      if (stopper.signal.aborted) return { type: "error", code: "stopped", message: "Stopped." };
      if (!known) log?.error?.(`a turn failed: ${error instanceof Error ? error.message : String(error)}`);
      return { type: "error", code: known ? error.code : "failed", message: known ? error.message : "Something went wrong while thinking." };
    },
    end() {
      clearInterval(beat);
      clearTimeout(deadline);
      res.end();
    },
  };
}

/**
 * @param {object} options
 * @param {ReturnType<import("./threads.js").createThreads>} options.threads each thread with its project's maps,
 *   when its page shows the map: its question waits for a drawing under way there, and a map its model draws is
 *   one. A thread whose page shows the code alone has no part in either
 * @param {{live: boolean, model: string, label: string, think: Function}} options.brain
 * @param {(req: import("node:http").IncomingMessage) => boolean} options.mayAsk whether the request's origin may use this server
 * @param {(req: import("node:http").IncomingMessage, thread: string) => {allowed: boolean, retryAfterSeconds: number}} options.take
 *   counts the request against its visitor's rate limit
 * @param {(req: import("node:http").IncomingMessage) => {code: string, error: string}|null} [options.mayMake] why the
 *   request may not run a turn of a making thread, which may write on this computer, or `null` when it may; without
 *   it, no making thread's turn is run
 * @param {number} [options.turnsMax] the most turns one thread may run
 * @param {number} [options.deadlineMs] how long one turn may take
 * @param {number} [options.maxBodyBytes]
 * @param {{error?: Function}} [options.log]
 */
export function createThinkRoute({ threads, brain, mayAsk, take, mayMake = () => ({ code: "closed", error: "This server makes nothing." }), turnsMax = 60, deadlineMs = 240_000, maxBodyBytes = 40_000_000, log = console }) {
  return async function handleThink(req, res) {
    if (req.method !== "POST") return sendJson(res, 405, { error: "use POST" });
    if (!mayAsk(req)) return sendJson(res, 403, { error: "this origin may not ask" });
    const body = await readJson(req, maxBodyBytes);
    if (!body) return sendJson(res, 400, { error: "the request could not be read" });
    const thread = threads.get(body.thread);
    if (!thread) return sendJson(res, 404, { error: "this conversation is over; start a new one" });
    // A making thread writes on this computer: its turns are this computer's own page's alone, refused before counted.
    const refused = thread.making ? mayMake(req) : null;
    if (refused) return sendJson(res, 403, { code: refused.code, error: refused.error });
    const taken = take(req, thread.id);
    if (!taken.allowed) {
      return sendJson(res, 429, { error: "too many requests; try again shortly" }, { "retry-after": String(taken.retryAfterSeconds) });
    }
    if (thread.busy) return sendJson(res, 409, { error: "a request is already running" });
    if (thread.turns >= turnsMax) return sendJson(res, 429, { error: "this conversation has used all its turns" });
    const checked = askFrom(body, thread.shows, { pulls: Boolean(thread.pulls) });
    if (!checked.ok) return sendJson(res, 400, { error: checked.why });
    const { ask } = checked;

    const stream = openStream(res);
    const threadMaps = thread.maps;
    /** What ends each drawing this question began, by the `map` call it is. */
    const drawings = new Map();
    let shown = 0;
    let walks = 0;
    const emit = (event) => {
      if (event.type === "map" && threadMaps) {
        // A map the model writes is the drawing under way from the event that opens it, unless another is.
        const drawing = event.op === "open" ? threadMaps.begin() : null;
        if (drawing) {
          drawing.own(event.call);
          drawings.set(event.call, drawing);
        }
        if (event.op === "done" || event.op === "failed") drawings.get(event.call)?.end();
      }
      if ((event.type === "board" || event.type === "map" || event.type === "sketch") && event.op === "done") shown += 1;
      if (event.type === "walk" && (event.op === "done" || event.op === "go")) walks += 1;
      stream.send(event);
    };

    thread.busy = true;
    let delivered = false;
    const began = Date.now();
    emit({ type: "start", model: brain.model, label: brain.label, live: brain.live, effort: ask.effort });
    try {
      // A turn that starts beside a drawing would be told of the map as it was, and might draw another.
      const making = threadMaps?.making(stream.signal) ?? null;
      if (making) {
        emit({ type: "wait", for: "map" });
        await making;
      }
      stream.within(deadlineMs);
      const turn = await brain.think({ thread, ask, emit, signal: stream.signal });
      thread.turns += 1;
      const open = thread.pulls?.open ?? null;
      const spoken = spokenLine(turn.words, { pulls: Boolean(thread.pulls), theirs: open ? theirsOf(open) : null });
      let line = spoken.line;
      if (turn.refusal !== undefined) line = LINES.refused;
      // A turn that ended early says it put something on the board only when it did.
      else if (turn.cause) line = shown > 0 || walks > 0 ? LINES.early : LINES.unfinished;
      else if (line === "") line = walks > 0 ? LINES.walk : shown > 0 ? ON_THE_BOARD : LINES.empty;
      // With a walkthrough to play, the line is its lead-in: the stops do the explaining.
      const led = walks > 0 && line === spoken.line ? leadIn(line) : { line, cut: false };
      emit({ type: "say", line: led.line, dropped: led.cut ? [...spoken.dropped, "more than a lead-in"] : spoken.dropped });
      emit({ type: "done", servedBy: turn.servedBy, stop: turn.stop, ms: Date.now() - began, usage: turn.usage });
      delivered = !stream.left;
    } catch (error) {
      emit(stream.failure(error, "That took too long, so it was stopped. Try a smaller ask.", log));
    } finally {
      // A map the turn left half written is no drawing any more.
      for (const drawing of drawings.values()) drawing.end();
      // A making thread counts the person's turns; one whose answer the page never had, it sends again.
      thread.making?.ended(delivered);
      thread.busy = false;
      stream.end();
    }
  };
}

/**
 * @param {object} options
 * @param {(req: import("node:http").IncomingMessage) => Promise<ReturnType<import("./maps.js").createMaps>|null>} options.mapsFor
 *   the maps of the project a request is for, or `null` when it names one it may not have
 * @param {{live: boolean, model: string, label: string, draw: Function}} options.brain `draw` is given the maps
 *   to draw for, and tells of each `map` call (`open`) before it runs it, as a turn does (`turn.js`)
 * @param {(req: import("node:http").IncomingMessage) => boolean} options.mayAsk whether the request's origin may use this server
 * @param {(req: import("node:http").IncomingMessage) => {allowed: boolean, retryAfterSeconds: number}} options.take
 *   counts a drawing against its visitor's rate limit
 * @param {number} [options.deadlineMs] how long one drawing may take
 * @param {{error?: Function}} [options.log]
 */
export function createMapRoute({ mapsFor, brain, mayAsk, take, deadlineMs = 300_000, log = console }) {
  return async function handleMap(req, res) {
    if (req.method !== "GET" && req.method !== "POST") return sendJson(res, 405, { error: "use GET or POST" });
    if (!mayAsk(req)) return sendJson(res, 403, { error: "this origin may not ask" });
    const maps = await mapsFor(req);
    if (!maps) return sendJson(res, 404, NO_PROJECT);
    if (req.method === "GET") {
      try {
        const { map, current } = await maps.standing();
        return sendJson(res, 200, { map, current, making: maps.making() !== null });
      } catch (error) {
        log?.error?.(`the map could not be read: ${error instanceof Error ? error.message : String(error)}`);
        return sendJson(res, 500, { error: "this request could not be completed" });
      }
    }
    const taken = take(req);
    if (!taken.allowed) {
      return sendJson(res, 429, { error: "too many requests; try again shortly" }, { "retry-after": String(taken.retryAfterSeconds) });
    }
    // This request is the drawing under way until its stream ends, unless one is already, here or in a question.
    const drawing = maps.begin();
    if (!drawing) return sendJson(res, 409, { error: "the map is already being drawn" });

    let stream = null;
    let drawn = 0;
    const emit = (event) => {
      // The `map` calls the brain tells of are this drawing's own: none of them waits for it.
      if (event.type === "map" && event.op === "open") drawing.own(event.call);
      if (event.type === "map" && event.op === "done") drawn += 1;
      stream.send(event);
    };
    try {
      const body = (await readJson(req, 2_048)) ?? {};
      const effort = EFFORTS.includes(body.effort) ? body.effort : DEFAULT_EFFORT;
      const standing = await maps.standing();
      stream = openStream(res);
      stream.within(deadlineMs);
      const began = Date.now();
      emit({ type: "start", model: brain.model, label: brain.label, live: brain.live, effort });
      // A map drawn from the code as it is now is the answer already, unless the page asks for another.
      if (standing.drawn && standing.current && body.redraw !== true) {
        emit({ type: "map", op: "done", call: "kept", map: standing.map, current: true });
        emit({ type: "done", servedBy: brain.model, stop: "end_turn", ms: Date.now() - began, usage: { input: 0, output: 0, cached: 0 } });
        return;
      }
      const turn = await brain.draw({ maps, emit, signal: stream.signal, effort });
      if (drawn > 0) emit({ type: "done", servedBy: turn.servedBy, stop: turn.stop, ms: Date.now() - began, usage: turn.usage });
      else emit({ type: "error", code: turn.refusal !== undefined ? "refused" : "empty", message: "No map was drawn. Try again." });
    } catch (error) {
      if (stream) emit(stream.failure(error, "Drawing the map took too long, so it was stopped.", log));
      else {
        log?.error?.(`the map could not be read: ${error instanceof Error ? error.message : String(error)}`);
        sendJson(res, 500, { error: "this request could not be completed" });
      }
    } finally {
      drawing.end();
      stream?.end();
    }
  };
}

/** What a request about the projects is told when its origin is one this server does not answer, in a sentence its page can show. */
const NOT_THIS_PAGE = "This server does not answer the page that asked.";
/** And what one that opens folders too often is told. */
const TOO_OFTEN = "That was a lot of folders at once. Try again in a moment.";

/**
 * @param {object} options
 * @param {ReturnType<import("./projects.js").createProjects>} options.projects
 * @param {(req: import("node:http").IncomingMessage) => boolean} options.mayAsk whether the request's origin may use this server
 * @param {(req: import("node:http").IncomingMessage) => {allowed: boolean, retryAfterSeconds: number}} options.take
 *   counts an opening against its visitor's rate limit
 * @param {(res: import("node:http").ServerResponse, body: object, carried: import("./local.js").Carried, take: () => {allowed: boolean, retryAfterSeconds: number}) => Promise<unknown>} [options.start]
 *   answers `POST /projects {start, thread}`, the person's go-ahead (`make/routes.js`); without it such a body
 *   opens nothing
 * @param {{error?: Function}} [options.log]
 */
export function createProjectsRoute({ projects, mayAsk, take, start, log = console }) {
  return async function handleProjects(req, res) {
    if (req.method !== "GET" && req.method !== "POST") return sendJson(res, 405, { error: "use GET or POST" });
    if (!mayAsk(req)) return sendJson(res, 403, { error: NOT_THIS_PAGE, code: "closed" });
    const carried = carriedBy(req);
    try {
      if (req.method === "GET") {
        const named = new URL(req.url ?? "/", "http://localhost").searchParams.get("project");
        return sendJson(res, 200, await projects.listing(named, carried));
      }
      const body = (await readJson(req, 8_192)) ?? {};
      // The person's go-ahead starts a project: who may, and how often, is the making routes' to say.
      if (start && Object.hasOwn(body, "start")) return await start(res, body, carried, () => take(req));
      // A request that may open nothing is refused before it is counted: only this computer's own page can use
      // up the openings this computer has.
      const closed = projects.closedTo(carried);
      if (closed) return sendJson(res, 403, { error: closed.error, code: closed.code });
      const taken = take(req);
      if (!taken.allowed) return sendJson(res, 429, { error: TOO_OFTEN, code: "too_often" }, { "retry-after": String(taken.retryAfterSeconds) });
      const opened = await projects.open(body.path, carried);
      if (opened.ok) return sendJson(res, 200, { project: opened.project });
      return sendJson(res, opened.code === "closed" ? 403 : 400, { error: opened.error, code: opened.code });
    } catch (error) {
      log?.error?.(`the projects could not be read: ${error instanceof Error ? error.message : String(error)}`);
      return sendJson(res, 500, { error: "this request could not be completed" });
    }
  };
}

/**
 * A request's path and what it asks with it, as its first line writes them. A target that is no path (a whole
 * address, or one that begins with two slashes, which a parser of addresses reads as a host) is `null`.
 */
function targetOf(req) {
  const asked = String(req.url ?? "");
  if (!asked.startsWith("/") || asked.startsWith("//")) return null;
  const cut = asked.indexOf("?");
  return { path: cut === -1 ? asked : asked.slice(0, cut), params: new URLSearchParams(cut === -1 ? "" : asked.slice(cut + 1)) };
}

/** The header a page names its sharing in, as Node gives it. */
const SHARE_NAME = "x-walkthrough-share";

/** Answer with one of the sharing's refusals: its status, its code and its sentence. */
const refuse = (res, { status, code, error, left }, headers) => sendJson(res, status, { error, code, ...(left === undefined ? {} : { left }) }, headers);

/**
 * Answer a request that was asked too often, with how long to wait. Its connection is not kept open for the
 * next request: a listener has few, and whoever asks too often is not left holding them.
 */
const tooOften = (res, taken) => refuse(res, REFUSALS.tooOften, { "retry-after": String(taken.retryAfterSeconds), connection: "close" });

/**
 * The page's side of showing the board on a phone or a tablet. Every route here is this computer's own page's
 * alone (`share.js`), and a request that changes anything must say its origin. Anyone else is told that it may
 * share nothing, and nothing more: not whether a sharing is on.
 *
 * @param {object} options
 * @param {ReturnType<import("./share.js").createSharing>} options.sharing
 * @param {ReturnType<import("./projects.js").createProjects>} options.projects
 * @param {(req: import("node:http").IncomingMessage) => boolean} options.mayAsk whether the request's origin may use this server
 * @param {(req: import("node:http").IncomingMessage) => {allowed: boolean, retryAfterSeconds: number}} options.take
 *   counts a sharing begun against its visitor's rate limit
 * @param {number} [options.maxFeedBytes] the most one request of facts may weigh: everything that may stand on
 *   a board (`../share/ledger.js`), and some to spare
 */
export function createShareRoute({ sharing, projects, mayAsk, take, maxFeedBytes = 32_000_000 }) {
  return async function handleShare(req, res) {
    const target = targetOf(req);
    if (!target) return sendJson(res, 404, { error: "not found" });
    const { path } = target;
    const reading = req.method === "GET";
    const carried = carriedBy(req);
    const mine = mayAsk(req) && sharing.asker(carried, { signed: !reading }).is === "page";

    // Whether this page may share, and nothing of a sharing that is on: that is its own page's to know.
    if (path === "/share" && reading) return sendJson(res, 200, { open: mine && !sharing.closed });
    if (sharing.closed) return refuse(res, REFUSALS.closed);
    if (!mine) return refuse(res, REFUSALS.notHere);

    if (path === "/share" && req.method === "POST") {
      const taken = take(req);
      if (!taken.allowed) return tooOften(res, taken);
      const body = (await readJson(req, 2_048)) ?? {};
      // The board that is shared is one project's, and only one this request may have.
      const project = await projects.named(body.project, carried);
      if (!project) return sendJson(res, 404, NO_PROJECT);
      const opened = await sharing.open({ project, address: typeof body.address === "string" ? body.address : undefined });
      return opened.ok ? sendJson(res, 200, opened.told) : refuse(res, opened);
    }

    // Everything else is about one sharing: the one the request names, as only the page that began it can.
    const share = req.headers[SHARE_NAME];
    /** Answer a request that changed the sharing with the sharing as it now stands, or that it is on no more. */
    const answer = (told) => (told ? sendJson(res, 200, told) : refuse(res, REFUSALS.gone));
    if (path === "/share" && req.method === "DELETE") {
      return (await sharing.end(share)) ? sendJson(res, 200, { ended: true }) : refuse(res, REFUSALS.gone);
    }
    if (path === "/share/events" && reading) {
      const stream = openStream(res);
      const unwatch = sharing.watch(share, (event) => (event === null ? stream.end() : stream.send(event)));
      if (!unwatch) {
        stream.send({ type: "end", why: "ended" });
        return stream.end();
      }
      res.on("close", () => {
        unwatch();
        stream.end();
      });
      return undefined;
    }
    if (path === "/share/code" && req.method === "DELETE") return answer(sharing.withdraw(share));
    if (!["/share/code", "/share/remove", "/share/feed"].includes(path)) return sendJson(res, 404, { error: "not found" });
    if (req.method !== "POST") return sendJson(res, 405, { error: "use POST" });
    if (path === "/share/code") return answer(sharing.renew(share));
    if (path === "/share/remove") {
      const body = (await readJson(req, 2_048)) ?? {};
      return answer(sharing.remove(share, body.device));
    }
    // A request that says how much it holds is refused before any of it is read.
    if (Number(req.headers["content-length"]) > maxFeedBytes) return refuse(res, REFUSALS.tooMuch);
    const body = await readJson(req, maxFeedBytes);
    const kept = body ? sharing.publish(share, body) : { ok: false, ...REFUSALS.unread };
    return kept.ok ? sendJson(res, 200, { epoch: kept.epoch, seq: kept.seq, refused: kept.refused }) : refuse(res, kept);
  };
}

/** What everything the device's listener sends is sent with: kept by no cache, named to no other site, and read by none. */
const DEVICE_HEADERS = Object.freeze({
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "cross-origin-resource-policy": "same-origin",
  "content-security-policy": "frame-ancestors 'none'",
  "x-frame-options": "DENY",
});

/** A built file of the device's page, by its name alone. */
const ASSET = /^\/assets\/[A-Za-z0-9][A-Za-z0-9._-]*$/;
/** The token a request sends, when it is written as one. */
const BEARER = /^Bearer ([A-Za-z0-9_-]{43})$/;
/** How much may wait unsent for one device before its feed is let go. */
const WAITING_MAX = 8_000_000;
/** How long a feed that was ended has to hand its last words to the device before its connection is dropped. */
const LINGER_MS = 2_000;

/**
 * A device's feed: a stream of events that is let go when the device does not take it, since what waits for
 * a device waits in this server's memory. A device that is let go asks again from its mark. A hello may be as
 * large as everything that stands on the board, so what waits of one is not held against the device; one is
 * not sent on top of more than may wait. A feed that is ended is the same: a device that takes nothing would
 * hold what was written to it, and its connection, for as long as it liked. So a feed that ends with more
 * than may wait is dropped there, and any other when its last word is not taken shortly after.
 *
 * @param {import("node:http").ServerResponse} res
 * @param {number} waitingMax
 * @param {number} lingerMs
 * @returns {{send: (event: object) => void, end: () => void}}
 */
function openFeed(res, waitingMax, lingerMs) {
  const stream = openStream(res, FEED_BEAT_MS);
  /** Every byte given to the connection so far, and how many there were when the last hello ended. */
  let given = 0;
  let greeted = 0;
  let ended = false;
  return {
    send(event) {
      if (res.writableEnded || res.destroyed) return;
      const waiting = res.writableLength;
      const greeting = event.type === "hello" ? 0 : Math.max(0, Math.min(waiting, greeted - (given - waiting)));
      if (waiting - greeting > waitingMax) return void res.destroy();
      const text = written(event);
      given += Buffer.byteLength(text);
      if (event.type === "hello") greeted = given;
      res.write(text);
    },
    end() {
      if (ended) return;
      ended = true;
      stream.end();
      if (res.destroyed || res.writableFinished) return;
      if (res.writableLength > waitingMax) return void res.destroy();
      const drop = setTimeout(() => res.destroy(), lingerMs);
      drop.unref?.();
      for (const over of ["finish", "close"]) res.once(over, () => clearTimeout(drop));
    },
  };
}

/**
 * A project started here stands on a phone as its plan's cards: its files, which hold the made page's own words,
 * are read on the computer alone.
 */
const ON_COMPUTER = Object.freeze({ code: "on_computer", error: "The code of a project started here opens on the computer." });
/** The map of a project started here names its files and folders: the phone's map is its plan, told as a fact. */
const MAP_ON_COMPUTER = Object.freeze({ code: "on_computer", error: "The map of a project started here opens on the computer." });

/** An id as this app writes one: of a part of the map, a walkthrough, a piece (`tools.js`, `map.js`). */
const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

/**
 * What a pick a device sends may be: one thing on the board, named by ids, a path and numbers alone. An id is
 * held to what the app's own ids are, so that no words and no markup can ride in a pick; whether it names
 * anything on the board is the page's to say.
 */
function pickFrom(pick) {
  if (pick === null) return { ok: true, pick: null };
  if (!pick || typeof pick !== "object" || Array.isArray(pick)) return { ok: false };
  const text = (value, max = 400) => typeof value === "string" && value.length > 0 && value.length <= max;
  const id = (value) => typeof value === "string" && ID.test(value);
  const line = (value) => Number.isInteger(value) && value >= 1 && value <= 1_000_000;
  if (pick.kind === "lines" && text(pick.path) && line(pick.start) && line(pick.end) && pick.end >= pick.start) return { ok: true, pick: { kind: "lines", path: pick.path, start: pick.start, end: pick.end } };
  if (pick.kind === "part" && id(pick.id)) return { ok: true, pick: { kind: "part", id: pick.id } };
  if (pick.kind === "link" && id(pick.from) && id(pick.to)) return { ok: true, pick: { kind: "link", from: pick.from, to: pick.to } };
  if (pick.kind === "stop" && id(pick.walk) && line(pick.stop)) return { ok: true, pick: { kind: "stop", walk: pick.walk, stop: pick.stop } };
  // A thing of a started project's plan, as its card on a phone names it.
  if (pick.kind === "thing" && id(pick.id)) return { ok: true, pick: { kind: "thing", id: pick.id } };
  return { ok: false };
}

/**
 * Everything the sharing's listener answers: the device's page to whoever reaches it by its own address, the
 * way in to whoever has the code, and the shared board's facts and its project's code and map to a device that
 * was let in (`share.js`). It starts no session, asks the model nothing, opens and lists no project, and has
 * no other route.
 *
 * @param {object} options
 * @param {ReturnType<import("./share.js").createSharing>} options.sharing
 * @param {(path: string) => {type: string, bytes: Uint8Array}|null} options.file the device's page for `/`, and
 *   for `/assets/<name>` a built file that page is made of (`built.js`), each held whole; `null` for any other.
 *   The route opens no file itself
 * @param {(res: import("node:http").ServerResponse, project: import("./projects.js").Project, path: string|null) => Promise<unknown>} options.code
 *   answers a project's files, or one file's text, as `GET /code` does
 * @param {(key: string) => {allowed: boolean, retryAfterSeconds: number}} options.takeJoin counts a try at the code
 * @param {(key: string) => {allowed: boolean, retryAfterSeconds: number}} options.takeAsk counts a request
 * @param {(key: string) => {allowed: boolean, retryAfterSeconds: number}} options.takePick counts a pick
 * @param {(key: string) => {allowed: boolean, retryAfterSeconds: number}} options.takeFeed counts a feed asked for
 * @param {number} [options.waitingMax] how much may wait unsent for one device before its feed is let go
 * @param {number} [options.lingerMs] how long a feed that was ended has to hand over its last words before its
 *   connection is dropped
 * @param {{error?: Function}} [options.log]
 */
export function createDeviceRoute({ sharing, file, code, takeJoin, takeAsk, takePick, takeFeed, waitingMax = WAITING_MAX, lingerMs = LINGER_MS, log = console }) {
  return async function handleDevice(req, res) {
    for (const [name, value] of Object.entries(DEVICE_HEADERS)) res.setHeader(name, value);
    const asked = { ...carriedBy(req), token: BEARER.exec(req.headers.authorization ?? "")?.[1] };
    // A request that came by another name than the listener's own address is told nothing, the page included.
    if (!sharing.arrived(asked)) return sendJson(res, 403, { error: "this address is not this page's", code: "misdirected" });
    const target = targetOf(req);
    if (!target) return sendJson(res, 404, { error: "not found" });
    const { path, params } = target;
    const taken = takeAsk(`from:${asked.remote}`);
    if (!taken.allowed) return tooOften(res, taken);

    if (path === "/" || ASSET.test(path)) {
      if (req.method !== "GET") return sendJson(res, 405, { error: "use GET" });
      const built = file(path);
      if (!built) return sendJson(res, 404, { error: "not found" });
      res.writeHead(200, { "content-type": built.type, "content-length": built.bytes.length });
      return res.end(built.bytes);
    }
    if (path === "/join") {
      if (req.method !== "POST") return sendJson(res, 405, { error: "use POST" });
      // A page of another site cannot try a code, or use up the tries a code has.
      if (!sharing.reached(asked, { signed: true })) return sendJson(res, 403, { error: "this page may not join", code: "misdirected" });
      const tried = takeJoin(`join:${asked.remote}`);
      if (!tried.allowed) return tooOften(res, tried);
      const body = (await readJson(req, 2_048)) ?? {};
      const joined = sharing.join({ code: body.code, asked, agent: req.headers["user-agent"], hints: { touch: body.touch === true } });
      if (!joined.ok) return refuse(res, joined);
      return sendJson(res, 200, { token: joined.token, device: joined.device, project: joined.project });
    }

    const device = sharing.deviceOf(asked);
    if (!device) return refuse(res, REFUSALS.notIn);
    const project = sharing.on.project;
    // A device has one project and names none: a request that names one, whichever, has none.
    if ((params.get("project") ?? "") !== "") return sendJson(res, 404, NO_PROJECT);

    if (path === "/code") {
      if (req.method !== "GET") return sendJson(res, 405, { error: "use GET" });
      if (project.started) return sendJson(res, 403, ON_COMPUTER);
      return code(res, project, params.get("path"));
    }
    if (path === "/map") {
      if (req.method !== "GET") return sendJson(res, 405, { error: "use GET" });
      if (project.started) return sendJson(res, 403, MAP_ON_COMPUTER);
      try {
        const { map, current } = await project.maps.standing();
        return sendJson(res, 200, { map, current, making: project.maps.making() !== null });
      } catch (error) {
        log?.error?.(`the map could not be read: ${error instanceof Error ? error.message : String(error)}`);
        return sendJson(res, 500, { error: "this request could not be completed" });
      }
    }
    if (path === "/feed") {
      if (req.method !== "GET") return sendJson(res, 405, { error: "use GET" });
      // A feed begins with what the device lacks, which may be everything that stands on the board, and that
      // waits in this server's memory until the device takes it: a device is given few of them at a time.
      const fed = takeFeed(`feed:${device.id}`);
      if (!fed.allowed) return tooOften(res, fed);
      const feed = openFeed(res, waitingMax, lingerMs);
      const unfollow = sharing.follow(device, markOf(params.get("since")), (event) => (event === null ? feed.end() : feed.send(event)));
      res.on("close", () => {
        unfollow();
        feed.end();
      });
      return undefined;
    }
    if (path === "/pick") {
      if (req.method !== "POST") return sendJson(res, 405, { error: "use POST" });
      // What a device sends back, its own page sent: it says its origin.
      if (!sharing.deviceOf(asked, { signed: true })) return sendJson(res, 403, { error: "this page may not point", code: "misdirected" });
      const pointed = takePick(`pick:${device.id}`);
      if (!pointed.allowed) return tooOften(res, pointed);
      const body = await readJson(req, 2_048);
      const read = body ? pickFrom(body.pick) : { ok: false };
      if (!read.ok) return sendJson(res, 400, { error: "the pick could not be read" });
      // On a project started here a phone presses a card or lets go, and points at nothing else.
      if (project.started && read.pick !== null && read.pick.kind !== "thing") return sendJson(res, 400, { error: "the pick could not be read" });
      // A card is a started project's alone: a board that explains has none. Whether the thing is in the plan is
      // the page's to say, as the plan is the page's.
      if (!project.started && read.pick?.kind === "thing") return sendJson(res, 400, { error: "the pick could not be read" });
      // A pick of lines names a file of the shared project, or it names nothing.
      if (read.pick?.kind === "lines" && !(await project.code.files()).some((listed) => listed.path === read.pick.path)) return sendJson(res, 404, { error: "there is no such file" });
      // The device may have been put out, or its sharing ended, while its pick was read: it then points at nothing.
      if (!sharing.pick(device, read.pick)) return refuse(res, REFUSALS.notIn);
      return sendJson(res, 200, { ok: true });
    }
    return sendJson(res, 404, { error: "not found" });
  };
}
