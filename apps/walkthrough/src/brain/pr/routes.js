/**
 * The routes of pull requests, for this computer's own page alone: whether a project's pull requests can be
 * opened (`GET /prs/ready`), opening one (`POST /prs/open`), one opened since the server started (`GET /pr`), its
 * change (`GET /pr/change`), and its code at Before or Now (`GET /code` with `pr`, handed here by the server). Only
 * the `POST` fetches; no `GET` ever does. Nothing a request carries sets where the store fetches from.
 */
import { NO_PROJECT } from "../projects.js";
import { carriedBy, isLocal } from "../local.js";
import { readJson, sendJson } from "../route.js";
import { SHAPES } from "./repo.js";
import { SAID } from "./words.js";

/** Every refusal of these routes. */
const OFF = Object.freeze({ code: "off", error: SAID.off });
const NOT_READ = Object.freeze({ ready: false, code: "off", why: SAID.off });
const NOT_HERE = Object.freeze({ code: "not_here", error: SAID.notHere });
const BAD_NUMBER = Object.freeze({ code: "number", error: SAID.number });
const TOO_OFTEN = Object.freeze({ code: "too_often", error: SAID.tooOften });
const NOT_OPEN = Object.freeze({ code: "not_open", error: SAID.notOpen });
const NO_FILE = Object.freeze({ error: "there is no such file" });
const SIDE = Object.freeze({ code: "side", error: SAID.side });
const HEAD = Object.freeze({ code: "head", error: SAID.head });
const STORE = Object.freeze({ code: "store", error: SAID.store });

/** A pull request's number as a request writes it, or `null`. */
const numberOf = (value) => (typeof value === "number" || typeof value === "string") && SHAPES.number.test(String(value)) ? Number(value) : null;

/**
 * @param {object} options
 * @param {Awaited<ReturnType<import("./pulls.js").createPulls>>} options.pulls
 * @param {{named: (id: unknown, carried: object) => Promise<object|null>}} options.projects
 * @param {(req: import("node:http").IncomingMessage) => boolean} options.mayAsk
 * @param {(req: import("node:http").IncomingMessage) => {allowed: boolean, retryAfterSeconds?: number}} options.take
 *   one of the openings this visitor may make
 * @param {{error?: Function}} [options.log]
 */
export function createPrRoutes({ pulls, projects, mayAsk, take, log = console }) {
  /** Whether a request is this computer's page's, signed with its origin for one that fetches. */
  const ours = (req, signed) => mayAsk(req) && isLocal(carriedBy(req), { signed });

  async function handle(req, res) {
    const url = new URL(req.url ?? "/", "http://localhost");
    const path = url.pathname;
    const post = path === "/prs/open";
    if (req.method !== (post ? "POST" : "GET")) return sendJson(res, 405, { code: "method", error: post ? "use POST" : "use GET" });
    // Every page asks whether pull requests are read here, so "off" is an answer to that question, not a missing route.
    if (pulls.closed !== null) return path === "/prs/ready" ? sendJson(res, 200, NOT_READ) : sendJson(res, 404, OFF);
    if (!ours(req, post)) return sendJson(res, 403, NOT_HERE);
    const body = post ? ((await readJson(req, 2_048)) ?? {}) : null;
    const project = await projects.named(post ? body.project : url.searchParams.get("project"), carriedBy(req));
    if (!project) return sendJson(res, 404, NO_PROJECT);
    if (path === "/prs/ready") {
      const ready = await pulls.ready(project);
      return sendJson(res, 200, ready.ok ? { ready: true, upstream: ready.upstream } : { ready: false, code: ready.code, why: ready.why });
    }
    const number = numberOf(post ? body.number : url.searchParams.get("pr"));
    if (number === null) return sendJson(res, 400, BAD_NUMBER);
    if (post || path === "/pr") {
      const ready = await pulls.ready(project);
      if (!ready.ok) return sendJson(res, 409, { code: ready.code, error: ready.why });
    }
    if (post) {
      const taken = take(req);
      if (!taken.allowed) return sendJson(res, 429, TOO_OFTEN, { "retry-after": String(taken.retryAfterSeconds ?? 60) });
      const opened = await pulls.open(project, number);
      if (!opened.ok) return sendJson(res, opened.status, { code: opened.code, error: opened.why });
      return sendJson(res, 200, { number, card: opened.opened.card });
    }
    const one = pulls.opened(project, number);
    if (path === "/pr") {
      if (!one) return sendJson(res, 200, { open: false, number });
      return sendJson(res, 200, { open: true, number, card: one.card, moved: await pulls.moved(project, number) });
    }
    if (!one) return sendJson(res, 404, NOT_OPEN);
    const file = url.searchParams.get("path");
    if (file !== null) {
      const hunks = pulls.file(one, file);
      return hunks ? sendJson(res, 200, hunks) : sendJson(res, 404, NO_FILE);
    }
    const page = Number(url.searchParams.get("page") ?? 1);
    return sendJson(res, 200, pulls.page(one, Number.isInteger(page) ? page : 1));
  }

  return {
    /** `/prs/ready`, `/prs/open`, `/pr` and `/pr/change`. */
    async handle(req, res) {
      try {
        return await handle(req, res);
      } catch (error) {
        log?.error?.(`a pull request's route failed: ${error instanceof Error ? error.message : String(error)}`);
        return sendJson(res, 500, { error: "this request could not be completed" });
      }
    },
    /**
     * `GET /code` with `pr`: the project's folder at Before or Now of a pin, and the change's files outside it.
     * The server has made its own checks first (the method, the origin, the project).
     *
     * @param {import("node:http").IncomingMessage} req
     * @param {import("node:http").ServerResponse} res
     * @param {{id: string, name: string}} project
     * @param {URLSearchParams} params
     */
    async code(req, res, project, params) {
      if (!isLocal(carriedBy(req))) return sendJson(res, 403, NOT_HERE);
      const number = numberOf(params.get("pr"));
      if (number === null) return sendJson(res, 400, BAD_NUMBER);
      const side = params.get("at");
      if (side !== "before" && side !== "now") return sendJson(res, 400, SIDE);
      const one = pulls.opened(project, number);
      if (!one) return sendJson(res, 404, NOT_OPEN);
      const head = params.get("head") ?? one.pin.head;
      const at = one.pins.has(head) ? pulls.at(one, side, head) : null;
      if (!at) return sendJson(res, 400, HEAD);
      const path = params.get("path");
      try {
        if (path === null) return sendJson(res, 200, { name: project.name, pr: number, at: side, head, files: await at.files(), outside: await at.outside() });
        const text = await at.read(path);
        return text === null ? sendJson(res, 404, NO_FILE) : sendJson(res, 200, { path, text });
      } catch (error) {
        log?.error?.(`pr ${number}: its code could not be read: ${error instanceof Error ? error.message : String(error)}`);
        return sendJson(res, 502, STORE);
      }
    },
  };
}
