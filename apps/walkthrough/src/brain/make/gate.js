/**
 * Who may start a call on the page for something new, and the route that
 * tells the page so (`GET /make`).
 *
 * Such a call is this computer's alone, as opening a folder is
 * (`../local.js`): at the person's go-ahead it makes a folder on this
 * computer and writes in it. It is nobody's on a server
 * that is closed: one told `MAKE=off`, one whose projects are closed
 * (`PROJECTS` off, or deployed), and one with no model connected, where
 * nothing could be sketched or built.
 */
import { CLOSED } from "../../make/words.js";
import { isLocal } from "../local.js";
import { closedBy } from "../projects.js";

/** `MAKE` as it is written when it leaves making open: left out, on, true or 1. Any other word closes it. */
const OPEN_WORDS = new Set(["", "on", "true", "1"]);

/**
 * Why a server started in this environment starts nothing new, in the words it says so with as it starts;
 * `null` for one that does.
 *
 * @param {{MAKE?: string, PROJECTS?: string, NODE_ENV?: string}} [env]
 * @returns {string|null}
 */
export function makeClosedBy(env = {}) {
  const projects = closedBy(env);
  if (projects) return projects;
  const word = String(env.MAKE ?? "").trim().toLowerCase();
  return OPEN_WORDS.has(word) ? null : `MAKE is "${String(env.MAKE).trim()}", which is read as off`;
}

/**
 * @typedef {{code: "closed"|"not_here"|"no_model", error: string}} Refusal why a request may start nothing new,
 *   with the sentence the page shows as it is
 */

/**
 * @param {object} options
 * @param {string|null} options.closed why the server starts nothing new (`makeClosedBy`), or `null`
 * @param {() => boolean} options.live whether a model is connected
 * @returns {{refusal: (carried: import("../local.js").Carried, how?: {signed?: boolean}) => Refusal|null,
 *   handle: (req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse, carried: import("../local.js").Carried) => void}}
 *   `refusal` is why this request may start nothing new, `null` for one that may: a request that starts a call
 *   must say its origin (`signed`). `handle` answers `GET /make` with `{open}`, or `{open: false, code, error}`
 */
export function createGate({ closed, live }) {
  function refusal(carried, { signed = false } = {}) {
    if (closed !== null) return { code: "closed", error: CLOSED.closed };
    if (!isLocal(carried, { signed })) return { code: "not_here", error: CLOSED.not_here };
    if (!live()) return { code: "no_model", error: CLOSED.no_model };
    return null;
  }
  return {
    refusal,
    handle(req, res, carried) {
      const send = (status, body) => {
        res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
        res.end(JSON.stringify(body));
      };
      if (req.method !== "GET") return send(405, { error: "use GET" });
      const why = refusal(carried);
      return send(200, why ? { open: false, ...why } : { open: true });
    },
  };
}
