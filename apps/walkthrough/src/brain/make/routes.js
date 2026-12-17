/**
 * The routes of making, as this computer's own page asks them:
 *
 * - `POST /projects {start, thread}`: the person's go-ahead. The project is
 *   started (`start.js`), kept as the one opened last (the page's list of
 *   projects holds it), the call's thread bound to it and its hold lifted,
 *   and the call's plan kept as the project's with its first step. Answers
 *   `{project: {id, name, where, started: true}}`, or `{code, error}`.
 * - `GET /changes?project=`: the steps, where the project stands, the change
 *   at work and the plan; with `&n=`, one step's files and lines.
 * - `POST /changes {project, cancel: true, takeBack}`: stop (`takeBack`) or
 *   hold the turn at work. `POST /changes {project, drew, of}`: what the made
 *   page's check said drew, of the places it found marked.
 * - `POST /changes {project, back}`: undo (`"undo"`), bring it back
 *   (`"bring"`) or go back to a step (its number), as a new step
 *   (`back.js`), while nothing is at work on the project.
 * - `GET /changes/events?project=`: a stream every tab on the project holds:
 *   `state`, then the project's changes, files, plan and waits.
 * - `POST /listener {project}`, `DELETE /listener?project=`: the made page's
 *   listener (`listener.js`).
 * - `GET /record?project=`: the project's record joined with what its steps
 *   give (`record.js` `factsOf`), for the board. `POST /record {project,
 *   keep: true, said?}`: "keep that", the newest line she chose made the person's, quoted in `said` when those are
 *   words of the phrase.
 *
 * Every one is this computer's own page's alone (`../local.js`), and one
 * that starts, stops or opens anything must say its origin. None is anyone's
 * on a server whose making is closed.
 */
import { REFUSED, isWay } from "./back.js";
import { FIRST_TITLE } from "./git.js";
import { planOf } from "./plan.js";
import { factsFor } from "./record.js";
import { STARTS } from "./start.js";
import { openStream, readJson, sendJson } from "../route.js";

/** What a request about a project that is not one this server started is told. */
const NOT_STARTED = Object.freeze({ code: "no_project", error: "There is no such project here." });
const NO_THREAD = Object.freeze({ code: "no_thread", error: "This call is over. Start a new one." });
const BOUND = Object.freeze({ code: "started", error: "This call has started its project already." });
const IDLE = Object.freeze({ code: "idle", error: "Nothing is being built or changed now." });
const NO_STEP = Object.freeze({ code: "no_step", error: "There is no such step." });
const NOTHING_KEPT = Object.freeze({ code: "nothing", error: "Nothing chosen for you stands to keep." });
const UNREAD = Object.freeze({ code: "unread", error: "The request could not be read." });
const TOO_OFTEN = "That was a lot of projects at once. Try again in a moment.";
const ID = /^[0-9a-f]{12}$/;

/**
 * @param {object} options
 * @param {ReturnType<import("./gate.js").createGate>} options.gate who may make anything here
 * @param {ReturnType<import("./start.js").createStarter>} options.starter
 * @param {ReturnType<import("./started.js").createStarted>} options.started
 * @param {ReturnType<import("../projects.js").createProjects>} options.projects
 * @param {ReturnType<import("../threads.js").createThreads>} options.threads
 * @param {(req: import("node:http").IncomingMessage) => boolean} options.mayAsk
 * @param {ReturnType<import("./listener.js").createListeners>|null} [options.listeners]
 * @param {string} [options.shown] where projects are made, as a person reads it: `~/Walkthrough`
 * @param {() => number} [options.now]
 * @param {{error?: Function}} [options.log]
 */
export function createMakeRoutes({ gate, starter, started, projects, threads, mayAsk, listeners = null, shown = "", now = Date.now, log = console }) {
  /** Why this request may do nothing of making, or `null`. */
  const refusal = (carried, signed) => {
    const why = gate.refusal(carried, { signed });
    // A server with no model keeps its projects: they are still read and opened, and stopped, while one is away.
    return why && why.code !== "no_model" ? why : null;
  };

  /** The place of a started project a request names, for this computer's page; or `null`. */
  async function placeNamed(id, carried) {
    if (typeof id !== "string" || !ID.test(id)) return null;
    const mark = await started.find(id);
    if (!mark) return null;
    const project = await projects.named(id, carried);
    if (!project?.started) return null;
    return started.placeOf(mark, project);
  }

  /**
   * `POST /projects {start, thread}`.
   *
   * @param {import("node:http").ServerResponse} res
   * @param {{start?: unknown, thread?: unknown}} body
   * @param {import("../local.js").Carried} carried
   * @param {() => {allowed: boolean, retryAfterSeconds: number}} take counts it against the openings' limit
   */
  async function start(res, body, carried, take) {
    const why = gate.refusal(carried, { signed: true });
    if (why) return sendJson(res, 403, { code: why.code, error: why.error });
    const taken = take();
    if (!taken.allowed) return sendJson(res, 429, { code: "too_often", error: TOO_OFTEN }, { "retry-after": String(taken.retryAfterSeconds) });
    const thread = threads.get(body.thread);
    if (!thread?.making || !thread.site) return sendJson(res, 404, NO_THREAD);
    // Claimed before anything is awaited: a second go-ahead for the call, sent beside this one, starts nothing.
    if (!thread.site.claim()) return sendJson(res, 409, BOUND);
    try {
      const begun = await starter.start(body.start);
      if (!begun.ok) return sendJson(res, begun.status, { code: begun.code, error: begun.error });
      const { mark } = begun;
      started.know(mark);
      const project = await projects.named(mark.id, carried);
      if (!project?.started) return sendJson(res, STARTS.failed.status, { code: "failed", error: STARTS.failed.error });
      // The project the call made is the one opened last, so the page's list of projects holds it.
      await projects.opened(project);
      const place = started.placeOf(mark, project);
      // The plan the call settled is the project's from its first step: the map, every thing planned.
      const { plan, settled } = thread.making.state;
      // The record begins with what the call held: the brief, the decisions and who chose, what she settled.
      await place.record.begin(thread.making.state, thread.persona.name);
      await place.steps.add({ commit: mark.root, title: FIRST_TITLE, kind: "started", files: [], plan: planOf(plan, settled), at: now() });
      thread.site.bind(place);
      return sendJson(res, 200, { project: { id: mark.id, name: mark.name, where: shown ? `${shown}/${mark.name}` : mark.name, started: true } });
    } finally {
      if (!thread.site.place) thread.site.release();
    }
  }

  /** `GET /changes?project=`: the steps, the last first, where the project stands, the change at work, the plan. */
  async function standing(place) {
    const { git, steps, bench } = place;
    const joined = await steps.joined(await git.log());
    const head = joined[0];
    const shown = (step) => ({
      n: step.n,
      commit: step.commit,
      title: step.title,
      kind: step.kind,
      files: step.files,
      at: step.at,
      ...(step.why ? { why: step.why } : {}),
      ...(step.report ? { report: step.report } : {}),
      ...(step.back ? { back: { how: step.back.how, to: step.back.to, from: step.back.from } } : {}),
      ...(step.account ? { account: step.account } : {}),
    });
    return {
      project: { id: place.mark.id, name: place.mark.name, started: true },
      at: head && head.kind !== "outside" ? head.n : null,
      steps: joined.map((step) => (step.kind === "outside" ? step : shown(step))),
      busy: bench.busy,
      plan: await bench.plan(),
      // What a press may ask now: undo of anything but the start or a commit made outside; bring after a going back.
      ways: {
        undo: !bench.busy && head !== undefined && head.kind !== "outside" && head.kind !== "started",
        bring: !bench.busy && head?.kind === "back" && head.back !== undefined && head.back.how !== "bring",
      },
    };
  }

  /** `GET /changes?project=&n=`: one step's files, and where each changed. */
  async function stepOf(place, n) {
    const all = await place.steps.list();
    const step = all.find((one) => one.n === n);
    if (!step) return null;
    const logged = await place.git.log();
    const at = logged.findIndex((one) => one.commit === step.commit);
    const before = at === -1 ? null : logged[at + 1]?.commit;
    const files = before ? await place.git.diff(before, step.commit) : [];
    return { step: { n: step.n, commit: step.commit, title: step.title, kind: step.kind, at: step.at, plan: step.plan }, files };
  }

  async function changes(req, res, carried, params) {
    const reading = req.method === "GET";
    if (!reading && req.method !== "POST") return sendJson(res, 405, { error: "use GET or POST" });
    const why = refusal(carried, !reading);
    if (why) return sendJson(res, 403, { code: why.code, error: why.error });
    const body = reading ? null : ((await readJson(req, 8_192)) ?? {});
    const place = await placeNamed(reading ? params.get("project") : body.project, carried);
    if (!place) return sendJson(res, 404, NOT_STARTED);
    if (reading) {
      if (params.has("n")) {
        const one = await stepOf(place, Number(params.get("n")));
        return one ? sendJson(res, 200, one) : sendJson(res, 404, NO_STEP);
      }
      return sendJson(res, 200, await standing(place));
    }
    if (body.cancel === true) {
      const done = place.bench.cancel({ takeBack: body.takeBack === true });
      // A turn whose end is under way says how it ends: a hold or a stop asked now changes nothing.
      if (done === "ending") return sendJson(res, 200, { ending: place.bench.ending ?? "written" });
      return done ? sendJson(res, 200, { [done]: true }) : sendJson(res, 409, IDLE);
    }
    if (body.back !== undefined) {
      if (!isWay(body.back)) return sendJson(res, 400, { code: "unread", error: "The request could not be read." });
      const gone = await place.bench.back(body.back);
      if (!gone.ok) {
        if (gone.code === "history") return sendJson(res, 409, { code: "history", error: gone.error });
        const refused = REFUSED[gone.code] ?? REFUSED.failed;
        return sendJson(res, refused.status, { code: gone.code in REFUSED ? gone.code : "failed", error: refused.error });
      }
      // The files changed under every reader of the project: its listing is read again.
      place.project?.code?.again?.();
      const { at, plan } = await standing(place);
      return sendJson(res, 200, { back: gone.back, at, plan });
    }
    const ids = (value) => Array.isArray(value) && value.length <= 64 && value.every((id) => typeof id === "string" && id.length <= 40);
    if (ids(body.drew) && (body.of === undefined || ids(body.of))) {
      return sendJson(res, 200, { plan: await place.bench.drew(body.drew, body.of ?? null) });
    }
    return sendJson(res, 400, { code: "unread", error: "The request could not be read." });
  }

  /** `GET /changes/events?project=`: what happens to the project, for as long as the tab holds the stream. */
  /** `GET /record?project=`, and `POST /record {project, keep: true}`: the record, joined with what the steps give. */
  async function record(req, res, carried, params) {
    const reading = req.method === "GET";
    if (!reading && req.method !== "POST") return sendJson(res, 405, { error: "use GET or POST" });
    const why = refusal(carried, !reading);
    if (why) return sendJson(res, 403, { code: why.code, error: why.error });
    const body = reading ? null : ((await readJson(req, 2_048)) ?? {});
    const place = await placeNamed(reading ? params.get("project") : body.project, carried);
    if (!place) return sendJson(res, 404, NOT_STARTED);
    if (!reading) {
      if (body.keep !== true) return sendJson(res, 400, UNREAD);
      if (!(await place.record.keep(typeof body.said === "string" ? body.said : ""))) return sendJson(res, 409, NOTHING_KEPT);
    }
    return sendJson(res, 200, await factsFor(place));
  }

  async function events(req, res, carried, params) {
    if (req.method !== "GET") return sendJson(res, 405, { error: "use GET" });
    const why = refusal(carried, false);
    if (why) return sendJson(res, 403, { code: why.code, error: why.error });
    const place = await placeNamed(params.get("project"), carried);
    if (!place) return sendJson(res, 404, NOT_STARTED);
    const stream = openStream(res);
    const { at, busy, plan } = await standing(place);
    stream.send({ type: "state", at, busy, plan });
    const unwatch = place.bench.watch((event) => stream.send(event));
    res.on("close", () => {
      unwatch();
      stream.end();
      listeners?.watched(place.mark.id);
    });
    return undefined;
  }

  async function listener(req, res, carried, params) {
    if (req.method !== "POST" && req.method !== "DELETE") return sendJson(res, 405, { error: "use POST or DELETE" });
    const why = refusal(carried, true);
    if (why) return sendJson(res, 403, { code: why.code, error: why.error });
    if (!listeners) return sendJson(res, 403, { code: "closed", error: STARTS.closed.error });
    const body = req.method === "POST" ? ((await readJson(req, 2_048)) ?? {}) : {};
    const place = await placeNamed(req.method === "POST" ? body.project : params.get("project"), carried);
    if (!place) return sendJson(res, 404, NOT_STARTED);
    if (req.method === "DELETE") return sendJson(res, 200, { closed: await listeners.close(place.mark.id) });
    try {
      return sendJson(res, 200, await listeners.open(place));
    } catch (error) {
      log?.error?.(`a made page's listener could not be opened: ${error instanceof Error ? error.message : String(error)}`);
      return sendJson(res, 503, { code: "no_listener", error: "Couldn't open the page here. Try again in a moment." });
    }
  }

  return {
    start,
    /**
     * Answer a request of making, or `false` for a path that is none of them.
     *
     * @param {import("node:http").IncomingMessage} req
     * @param {import("node:http").ServerResponse} res
     * @param {import("../local.js").Carried} carried
     * @returns {Promise<unknown>|false}
     */
    handle(req, res, carried) {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (!mayAsk(req)) return url.pathname === "/changes" || url.pathname === "/changes/events" || url.pathname === "/listener" || url.pathname === "/record" ? sendJson(res, 403, { code: "not_here", error: "This server does not answer the page that asked." }) : false;
      if (url.pathname === "/changes") return changes(req, res, carried, url.searchParams);
      if (url.pathname === "/changes/events") return events(req, res, carried, url.searchParams);
      if (url.pathname === "/listener") return listener(req, res, carried, url.searchParams);
      if (url.pathname === "/record") return record(req, res, carried, url.searchParams);
      return false;
    },
  };
}
