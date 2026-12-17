/**
 * The assistant's request handler. The token server's route is passed in, so
 * the server imports it by package name and the tests by path, without an install.
 *
 *   POST /nuance-live-session  {endUserId, timezone} -> {token, host, interface}
 *   GET  /health               -> {ok, key}  for the app's Settings check
 */
import { timingSafeEqual } from "node:crypto";

import { PERSONA, PERSONA_ID, RUNTIME_TOOLS, TOOLS, VIDEO, backendFor } from "./agent/agent.js";

export const SESSION_ROUTE = "/nuance-live-session";
export const SECRET_HEADER = "x-assistant-secret";

/** Everything a session is minted with, as `createNuanceLiveSessionRoute` options. */
export const SESSION = Object.freeze({
  tools: TOOLS,
  personality: { system_prompt: PERSONA, persona_id: PERSONA_ID },
  // The phone's local time goes in with every session, for "tomorrow at nine".
  delegationInstructions: (_req, body) => backendFor(body),
  // One question at a time: a step's calls arrive in the order the person sees them.
  parallelToolCalls: false,
  reasoningEffort: "low",
  video: VIDEO,
  runtimeTools: RUNTIME_TOOLS,
});

/** True when `given` is the configured secret, compared in constant time. */
export function secretMatches(given, secret) {
  if (typeof given !== "string") return false;
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * @param {object} options
 * @param {Function} options.createRoute the token server's `createNuanceLiveSessionRoute`
 * @param {object} [options.route] extra route options, such as a stand-in `fetch` in tests
 * @param {string} [options.secret] when set, every request must carry it as `x-assistant-secret`
 * @param {() => boolean} [options.keySet] whether the server holds an API key
 */
export function createApp({ createRoute, route = {}, secret, keySet = () => Boolean(process.env.NUANCE_API_KEY) }) {
  const mint = createRoute({ ...SESSION, ...route });

  const json = (res, status, body) => {
    res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
    res.end(JSON.stringify(body));
  };

  return function handle(req, res) {
    const path = new URL(req.url ?? "/", "http://local").pathname;
    if (secret && !secretMatches(req.headers[SECRET_HEADER], secret)) return json(res, 401, { error: "unknown app" });
    if (path === "/health" && req.method === "GET") return json(res, 200, { ok: true, key: keySet() });
    if (path === SESSION_ROUTE) return mint(req, res);
    return json(res, 404, { error: "not found" });
  };
}
