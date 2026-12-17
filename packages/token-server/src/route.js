/**
 * The `/session-token` route: a plain Node handler your app can mount.
 *
 * What a browser is allowed to influence is the whole question here, and the
 * answer is: almost nothing. It may say who the visitor is, and that is all.
 * The tools, the personality and the key come from this server.
 */
import { createRateLimit, visitorKey } from "./limit.js";
import {
  END_USER_ID,
  MintError,
  apiHostDefault,
  isPersonality,
  mintSessionToken,
  profileDefault,
} from "./mint.js";
import { allowedOrigins, originAllowed, originsForRequest } from "./origins.js";

/** How much of a request body to read before giving up. */
const MAX_BODY = 4096;

function sendJson(res, status, body, headers = {}) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    ...headers,
  });
  res.end(text);
}

/**
 * Read a small JSON body. Never throws: a body that is missing, too big or
 * not JSON is treated as an empty object, because nothing important comes
 * from it anyway.
 */
async function readJson(req) {
  let size = 0;
  /** @type {Buffer[]} */
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    // Stop reading rather than buffer whatever is sent. The only field this
    // route wants is a short id.
    if (size > MAX_BODY) return {};
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Build the route.
 *
 * @param {object} options
 * @param {object[]} options.tools the tools this app's sessions declare.
 *   **Fixed here.** Whatever the browser sends about tools is ignored; see
 *   `endUserFrom` for the one thing it may influence.
 * @param {object|((req: import("node:http").IncomingMessage, body: object) => object)} [options.personality]
 *   `{system_prompt, persona_id}` — or a function given the request and its
 *   parsed body, returning one. The function is for a prompt that depends on
 *   the visitor: their progress in a game, which lesson they are on.
 *
 *   **Never interpolate what the page sent into the prompt.** The body is
 *   attacker-controlled, and a prompt is instructions. Validate a small typed
 *   object — numbers checked against a range, words looked up in your own
 *   list — and write the sentence yourself from the values that survive:
 *
 *   ```js
 *   personality: (req, body) => {
 *     const guesses = Math.min(8, Math.max(0, Math.trunc(Number(body?.progress?.guesses) || 0)));
 *     return { system_prompt: `${BASE}\n\nThey have had ${guesses} guesses.` };
 *   }
 *   ```
 *
 *   A plain object is taken as given. A
 *   function's return value is checked with `isPersonality`; if it throws or
 *   returns something else the route answers a flat 400 that says nothing
 *   about the body.
 * @param {() => string|undefined} [options.apiKey] reads the key. The default
 *   reads `NUANCE_API_KEY` from the environment at call time, so a key
 *   rotated under a running process is picked up, and so the key is never
 *   captured into a closure at import time where a stack trace might hold it.
 * @param {string} [options.apiHost]
 * @param {string|null} [options.profile] the profile this app's
 *   sessions ask for, by name, if the deployment gave you one. Left out, it is
 *   `profileDefault()`: `NUANCE_PROFILE` from the environment, else none.
 *   **`null` asks for no profile at all**, as `NUANCE_PROFILE=none` does, and
 *   the session then runs on whatever the deployment picks. Read the note
 *   beside `profileDefault` before you count on a profile you did send: the
 *   app server keeps a caller's overrides only for keys it allows to pin one, and drops them
 *   for anyone else without saying so.
 * @param {Set<string>} [options.origins] who may ask; defaults to the
 *   environment plus localhost off production.
 * @param {boolean} [options.requireOrigin] refuse requests with no `Origin`.
 * @param {boolean} [options.trustProxy] believe `x-forwarded-for`. Only
 *   behind a proxy you control.
 * @param {object} [options.limit] `{perWindow, windowMs}` for the rate limit.
 * @param {(req: import("node:http").IncomingMessage, body: object) => object|Promise<object>} [options.alongside]
 *   extra fields to send back beside the token, in the same response.
 *
 *   **This is how a page gets a world session id**, and why it is one response
 *   rather than two: one token, one session, no window in which a page holds
 *   one and not the other. An app running its world on its own server writes
 *   `alongside: async () => ({session: (await host.open()).sessionId})`.
 *
 *   It runs after the origin check and the rate limit and **cannot touch the
 *   token**: whatever it returns is merged under the token's own fields, so a
 *   function returning `{token: "..."}` changes nothing.
 *
 *   If it throws or does not return an object, the request is refused with a
 *   flat 400 — the same shape `personality` uses, and for the same reason: the
 *   message must not echo the body and must not tell a prober what it hit.
 * @param {(body: object, req: import("node:http").IncomingMessage) => string|undefined} [options.endUserFrom]
 *   pull the visitor's id out of the request. The default reads `endUserId`
 *   from the body. An app that knows the person itself (a sign-in, a cookie
 *   it set) reads it from `req` instead and ignores the body. Either way it is
 *   checked against the API's pattern before it is used or counted against.
 * @param {typeof globalThis.fetch} [options.fetch] injectable, for tests.
 * @param {{info?: Function, warn?: Function, error?: Function}} [options.log]
 */
export function createSessionTokenRoute({
  tools,
  personality,
  // Anything else the session is created with. Chosen here, on the server, for
  // the same reason the tools and the personality are: whatever the page sends
  // is ignored.
  sessionOverrides = {},
  apiKey = () => process.env.NUANCE_API_KEY,
  apiHost = apiHostDefault(),
  profile = profileDefault(),
  /*
   * **A function, so it is worked out per request.** Built once, it would
   * snapshot an answer before `NUANCE_ALLOWED_ORIGINS` is necessarily set and
   * before the server knows its own port, and then answer 403 for the life of
   * the process. A `Set` is also accepted and used as given.
   */
  origins = () => allowedOrigins(),
  requireOrigin = false,
  trustProxy = false,
  limit = {},
  endUserFrom = (body) => (typeof body.endUserId === "string" ? body.endUserId : undefined),
  alongside,
  fetch: fetchImpl = globalThis.fetch,
  log = console,
} = {}) {
  const rateLimit = createRateLimit(limit);

  // **One line at start, naming the profile these sessions will ask for.**
  // Which profile a deployment is pinning is otherwise only visible one mint
  // at a time, and "none" above all is a choice worth seeing in the log before
  // the first session rather than inferred from its absence. A profile name is
  // a runtime's, not a person's; the key and the token are never logged.
  log?.info?.(
    `session token route: runtime profile ${profile === null ? "none (runtime default)" : profile}`,
  );

  /**
   * @param {import("node:http").IncomingMessage} req
   * @param {import("node:http").ServerResponse} res
   */
  return async function handleSessionToken(req, res) {
    if (req.method !== "POST") {
      return sendJson(res, 405, { error: "use POST" });
    }

    const origin = /** @type {string|undefined} */ (req.headers.origin);
    if (!originAllowed(origin, originsForRequest(origins, req), { requireOrigin })) {
      // Say nothing about which origins are allowed: that is a list of your
      // other deployments, and there is no reason to hand it out.
      return sendJson(res, 403, { error: "this origin may not request a token" });
    }

    const body = await readJson(req);

    // Whatever the page sent about tools, personality or the host is not read.
    // There is no allow-list to get wrong because nothing is taken.
    const endUserId = endUserFrom(body, req);
    if (endUserId !== undefined && !END_USER_ID.test(endUserId)) {
      return sendJson(res, 400, { error: "end user id is not in an acceptable form" });
    }

    // A personality that depends on the request is built here, after the
    // origin check and before anything is spent. A plain object goes through
    // untouched, which is what keeps every existing caller working.
    let settledPersonality = personality;
    if (typeof personality === "function") {
      let built;
      try {
        built = personality(req, body);
      } catch (error) {
        // The message is flat and the same for both failures on purpose: it
        // must not echo the body, and it must not tell a prober which of the
        // two it hit. What went wrong is for the operator's log.
        log.error?.("the personality function threw while building a personality");
        return sendJson(res, 400, { error: "this request's personality could not be built" });
      }
      if (!isPersonality(built)) {
        log.error?.("the personality function did not return a personality object");
        return sendJson(res, 400, { error: "this request's personality could not be built" });
      }
      settledPersonality = built;
    }

    const taken = rateLimit.take(visitorKey(req, endUserId, { trustProxy }));
    if (!taken.allowed) {
      return sendJson(
        res,
        429,
        { error: "too many tokens requested; try again shortly" },
        { "retry-after": String(taken.retryAfterSeconds) },
      );
    }

    try {
      const minted = await mintSessionToken({
        apiKey: apiKey(),
        apiHost,
        personality: settledPersonality,
        tools,
        profile,
        sessionOverrides,
        endUserId,
        fetch: fetchImpl,
        log,
      });

      // Warnings are for whoever runs this server, not for the page: they say
      // what to change about how tokens are minted, which a visitor cannot do.
      for (const warning of minted.warnings) {
        log.warn?.(`session token warning: ${warning}`);
      }

      // Anything the app wants to send in the same response — a world session
      // id, above all. Built after the mint succeeded, so a page is never
      // handed a session for a token it did not get.
      let extra = {};
      if (typeof alongside === "function") {
        try {
          const built = await alongside(req, body);
          if (built === null || typeof built !== "object" || Array.isArray(built)) {
            log.error?.("the alongside function did not return an object");
            return sendJson(res, 400, { error: "this request could not be completed" });
          }
          extra = built;
        } catch (error) {
          // Flat and identical for both failures, as `personality` is: it must
          // not echo the body and must not tell a prober which one it hit.
          log.error?.("the alongside function threw while building its fields");
          return sendJson(res, 400, { error: "this request could not be completed" });
        }
      }

      // The token, its expiry, and the host it is good for. Not the warnings,
      // and not an echo of what the page sent.
      //
      // The host has to go back. A session token is minted by one deployment
      // and is refused by any other, but the SDK defaults to production — so a
      // page holding a token from another deployment and saying nothing is told
      // "Not authenticated". The server already knows which host it minted
      // against, so it is the one thing that can say. It is not a secret: it is
      // a public API hostname, and the page is about to connect to it anyway.
      return sendJson(res, 200, {
        // **Spread first, so the token's own fields win.** Whatever the app
        // adds sits beside the token and can never replace it.
        ...extra,
        token: minted.token,
        expires_at: minted.expires_at,
        host: apiHost,
      });
    } catch (error) {
      if (error instanceof MintError) {
        // MintError messages are written to be safe to show: a status, never
        // an upstream body and never anything derived from the key.
        log.error?.(`could not mint a session token: ${error.message}`);
        return sendJson(res, error.status, { error: error.message });
      }
      // Anything else is a bug in this server. Log that it happened, but send
      // the page a flat message: an unexpected stack can quote a request.
      log.error?.("unexpected failure while minting a session token");
      return sendJson(res, 500, { error: "could not mint a session token" });
    }
  };
}
