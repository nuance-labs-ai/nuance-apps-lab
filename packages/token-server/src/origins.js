/**
 * Who may ask this server for a token.
 *
 * The risk is not someone stealing the token — it is someone else's web page
 * calling your `/session-token` route from their visitors' browsers and
 * spending your quota and your money under your key. That request always
 * carries an `Origin` header, because browsers attach one to every POST. So
 * an allow-list of origins is the cheap defence, and it is the one real
 * defence you get for free.
 */

/** Vite's dev server, which serves the page while you edit it. */
const VITE_PORT = 5173;

/**
 * The block of ports the apps in this repository run their own servers on.
 *
 * A range rather than a list of the ports in use today, so that a new app on
 * the next port is not refused a token on its own page — "this origin may
 * not start a session" — and does not have to pass `origins` itself.
 *
 * The range is deliberately small and local: it is localhost only, and it is
 * dropped entirely when `NODE_ENV=production`. Widening it costs nothing a
 * developer's own machine does not already have.
 */
const APP_PORTS = { from: 8787, to: 8829 };

/** Where a dev server usually sits. Both spellings of local. */
export const LOCALHOST = Object.freeze(
  ["localhost", "127.0.0.1"].flatMap((host) => [
    `http://${host}:${VITE_PORT}`,
    ...Array.from(
      { length: APP_PORTS.to - APP_PORTS.from + 1 },
      (unused, step) => `http://${host}:${APP_PORTS.from + step}`,
    ),
  ]),
);

/**
 * The origins allowed, from the environment.
 *
 * `NUANCE_ALLOWED_ORIGINS` is a comma-separated list, for example
 * `https://survey.example.com,https://www.example.com`. Localhost is added
 * unless `NODE_ENV=production`, so a developer does not have to set anything
 * and a deployment does not accidentally trust a laptop.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {Set<string>}
 */
export function allowedOrigins(env = process.env) {
  const configured = (env.NUANCE_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter((origin) => origin.length > 0);
  const dev = env.NODE_ENV === "production" ? [] : LOCALHOST;
  return new Set([...configured, ...dev]);
}

/**
 * The origins of the server a request actually arrived on.
 *
 * **Why this exists: a server told `PORT=0` is refused by itself.** The OS
 * hands it an ephemeral port, which is nowhere near 8787–8829, so the page
 * this very server just served is told "this origin may not request a token"
 * by the route beside it. A browser driver starts servers this way, and
 * without this each app's `server.mjs` would have to add its own address to
 * the allow-list after `listen`.
 *
 * The port a request came in on is on the socket, so the route can work it out
 * per request and no app has to do anything at all.
 *
 * **Localhost only, and dev only.** Both spellings of local, and nothing when
 * `NODE_ENV=production` — the same rule the rest of the dev list follows, so
 * a deployment does not start trusting its own port.
 *
 * @param {number|undefined} port `req.socket.localPort`
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string[]}
 */
export function ownOrigins(port, env = process.env) {
  if (!Number.isInteger(port) || port <= 0) return [];
  if (env.NODE_ENV === "production") return [];
  return ["localhost", "127.0.0.1"].map((host) => `http://${host}:${port}`);
}

/**
 * The origins allowed for one request.
 *
 * **Worked out per request rather than once when the route was built.** A
 * route built before `NUANCE_ALLOWED_ORIGINS` is set — or before the server
 * knows its own port — would otherwise snapshot an answer that can never
 * change, and answer 403 for the life of the process.
 *
 * `origins` may be a `Set`, which is used as given, or a function returning
 * one, which is called for each request.
 *
 * @param {Set<string>|(() => Set<string>)} origins
 * @param {{socket?: {localPort?: number}}} [req]
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {Set<string>}
 */
export function originsForRequest(origins, req, env = process.env) {
  const base = typeof origins === "function" ? origins() : origins;
  const own = ownOrigins(req?.socket?.localPort, env);
  return own.length === 0 ? base : new Set([...base, ...own]);
}

/**
 * May this request ask for a token?
 *
 * A request with **no** `Origin` is allowed. That is deliberate and worth
 * understanding before you change it: a browser on someone else's page always
 * sends one, so a missing `Origin` means the caller is not a web page —
 * `curl`, a test, a server-side script. Those cannot be tricked into spending
 * your quota on a stranger's behalf, which is the thing being prevented. If
 * your route should be reachable only by your own page, set
 * `requireOrigin: true` and it will refuse anything without one.
 *
 * @param {string|undefined} origin the request's `Origin` header
 * @param {Set<string>} allowed
 * @param {{requireOrigin?: boolean}} [options]
 */
export function originAllowed(origin, allowed, { requireOrigin = false } = {}) {
  if (origin === undefined || origin === "" || origin === "null") {
    return !requireOrigin;
  }
  return allowed.has(origin.replace(/\/+$/, ""));
}
