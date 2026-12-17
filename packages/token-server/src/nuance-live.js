/**
 * The `nuance-live` mint: a Nuance session that speaks the Nuance Live wire.
 *
 * **What this is.** `nuance-live` is the same conversation the Nuance backend
 * already runs — the same rooms, the same queue, the same face — with
 * the Nuance Live interface on it. The events then travel as Nuance Live's
 * own, on a LiveKit data topic, which is why the browser half of this reuses
 * the library's Nuance Live session wholesale. Only the pipe and the mint differ.
 *
 * A page gets at it with `?backend=nuance-live`. This file is the server half.
 *
 * ## Why the delegation is `responses` and not `client`
 *
 * This is the one decision in the file, and it is not the obvious one.
 *
 * A Nuance Live session can hand work off two ways, and the caller picks which at
 * mint time. **Only one of them can call a tool by name.**
 *
 * - `{"type": "client"}` — she makes a tool request to the page, and the page answers in
 *   prose with `session.thinking.append`. The tool request event
 *   (`session.delegation.created`) carries an id, a target and a time offset,
 *   and **no tool name and no arguments**. On such a session `response.create` and
 *   `response.item.create` are both refused outright with
 *   `delegation_type_mismatch` — so there is no way to ask her for a turn and
 *   no way to send typed text. Worst of all it comes up **with no tools**:
 *   the API composes ours into `session.client.tools`, and the interface
 *   reads that key and ignores it (`client` configures WebRTC frontends),
 *   taking its tool list from `delegation.responses.tools` alone.
 * - `{"type": "responses", "responses": {model, tools}}` — the one below. The
 *   tools listed here become the session's client tools, her calls arrive with
 *   a name and JSON arguments, and the answer goes back as
 *   `response.item.create` + `response.create`. That is the protocol
 *   the library's Nuance Live client already speaks, which is the whole reason this backend
 *   costs a file and not a package.
 *
 * The runtime needs nothing special for this: the API declares
 * `interface_setup.delegation` as a free-form object and passes it through
 * **unread**, onto the dispatch as the session's `setup`.
 *
 * ## What this cannot do yet
 *
 * **Tools are fixed when the session starts.** A `session.update` naming
 * `delegation.responses.tools` is refused with `immutable_field_update` —
 * "can only be set at session startup on this runtime". So per-stage tools
 * are not available here: an app offers its whole list for the whole
 * session.
 *
 * **So are the tool instructions**: the API screens them at mint, as it
 * does a developer prompt, and a mid-call update
 * may only send them as minted. What one call's tools need to know goes in
 * here, through a `delegationInstructions` function; what changes during the
 * call goes to her as `session.thinking.append` notes, which every later
 * delegation reads from her conversation.
 */
import { MintError, apiHostDefault, mintSessionToken, profileDefault } from "./mint.js";
import { createRateLimit, visitorKey } from "./limit.js";
import { allowedOrigins, originAllowed, originsForRequest } from "./origins.js";

/**
 * The interface a Nuance Live session runs on, by the id the API takes. This
 * is the one place the id is written; it is sent as `interface` on the mint
 * and nowhere else.
 */
export const NUANCE_LIVE_INTERFACE = "nuance_live";

/** The least the API takes as the most a backend step may write (`max_output_tokens`). */
export const MIN_OUTPUT_TOKENS = 16;

/** Whether `value` is a step limit the mint can carry: a whole number from the least the API takes. */
const sendable = (value) => Number.isSafeInteger(value) && value >= MIN_OUTPUT_TOKENS;

/** Where a page asks for one of these sessions. */
export const SESSION_ROUTE = "/nuance-live-session";

/**
 * The model named on the delegation, from the environment: `NUANCE_LIVE_MODEL`
 * when it is set, else nothing, and the field is left out. The API then mints
 * the session with its own default, which is what every app here wants.
 *
 * @param {NodeJS.ProcessEnv|Record<string, string|undefined>} [env]
 * @returns {string|undefined}
 */
export function modelDefault(env = process.env) {
  const named = String(env.NUANCE_LIVE_MODEL ?? "").trim();
  return named === "" ? undefined : named;
}

/**
 * The `interface_setup` a nuance-live session is minted with.
 *
 * Exported on its own because it is the part worth reading in a test and the
 * part that will change when the runtime grows mid-session tools.
 *
 * @param {object} [options]
 * @param {object[]} [options.tools] the app's tools, in Nuance Live's own tool
 *   shape — `{type: "function", name, description, parameters}`. **These are
 *   the session's only tools.** An empty or missing list is a session that can
 *   call nothing, which is a legitimate thing to want and a miserable thing to
 *   get by accident, so it is left exactly as given rather than guessed at.
 * @param {string} [options.model] the model named on the delegation; left out,
 *   the API's own default.
 * @param {"auto"|"none"|"required"} [options.toolChoice] fixed for the
 *   session: this runtime refuses to change it later.
 * @param {boolean} [options.parallelToolCalls] whether she may call two at
 *   once. **Off by default**, because an app whose tools change its world one
 *   step at a time is easier to reason about when the steps arrive in order.
 * @param {string} [options.instructions] the tool instructions: what she is told about
 *   using your tools, as distinct from the persona's prompt.
 * @param {"none"|"minimal"|"low"|"medium"|"high"} [options.reasoningEffort]
 *   how much thought goes into each tool request. Left out, the runtime uses
 *   `low`, which asks before acting on a detail nobody gave; `none` and
 *   `minimal` answer sooner and guess more. Anything else is left out rather
 *   than sent to be refused.
 * @param {number} [options.maxOutputTokens] the most the backend may write in
 *   one step, its thinking included (`max_output_tokens`). **A step that
 *   runs over is cut off and makes none of its calls**: the task then ends
 *   with whatever words came before them, or with none. Left out, the runtime's own limit holds, which fits
 *   a step of a few small calls and not one that writes a file or a deck. A
 *   longer step is also a longer wait before its first call arrives. A whole
 *   number from `MIN_OUTPUT_TOKENS` up is sent, and the API says what it
 *   makes of one too large; anything else is left out rather than sent to
 *   be refused.
 */
export function liveDelegation({
  tools,
  model = modelDefault(),
  toolChoice,
  parallelToolCalls = false,
  instructions,
  reasoningEffort,
  maxOutputTokens,
} = {}) {
  /** @type {Record<string, unknown>} */
  const responses = { parallel_tool_calls: parallelToolCalls };
  if (model !== undefined) responses.model = model;
  /*
   * **A tool is sent in the interface's own shape, whatever shape the app
   * wrote it in.** The SDK's tool shape has no `type`; Nuance Live's is
   * `{type: "function", name, description, parameters}`, and the API refuses
   * a delegation whose tool lacks it (422, `responses.tools[0].type: missing
   * required parameter`). A tool that already says its type is sent as it
   * is.
   */
  if (Array.isArray(tools)) {
    responses.tools = tools.map((tool) => (tool && typeof tool === "object" && !tool.type ? { type: "function", ...tool } : tool));
  }
  if (typeof toolChoice === "string" && toolChoice !== "") responses.tool_choice = toolChoice;
  if (typeof instructions === "string" && instructions.trim() !== "") {
    responses.instructions = instructions;
  }
  if (REASONING_EFFORTS.includes(reasoningEffort)) responses.reasoning = { effort: reasoningEffort };
  if (sendable(maxOutputTokens)) responses.max_output_tokens = maxOutputTokens;
  return { delegation: { type: "responses", responses } };
}

/**
 * The tools as the app server's own record takes them. Its tool model is
 * `{type, name, description, parameters}` and refuses any other key (422,
 * `extra_forbidden`), while a delegation's tool may also carry MCP's
 * `annotations`, whose `readOnlyHint` and `idempotentHint` the runtime reads.
 * So the record's copy goes without them, and the delegation's keeps them.
 *
 * @param {object[]|undefined} tools
 * @returns {object[]|undefined}
 */
function recorded(tools) {
  if (!Array.isArray(tools)) return tools;
  return tools.map((tool) => {
    if (!tool || typeof tool !== "object" || !("annotations" in tool)) return tool;
    const { annotations: _forTheDelegation, ...plain } = tool;
    return plain;
  });
}

/** The reasoning efforts, as Nuance Live names them. */
export const REASONING_EFFORTS = Object.freeze(["none", "minimal", "low", "medium", "high"]);

/**
 * Read a small JSON body. Never throws.
 *
 * The same four kilobytes and the same forgiveness as the Nuance route: a body
 * that is missing, oversized or malformed is an empty object, because the only
 * field read out of it is a short id — unless the app raised `maxBodyBytes`
 * for a `delegationInstructions` function that reads more.
 */
async function readJson(req, max = 4096) {
  let size = 0;
  /** @type {Buffer[]} */
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) return {};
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

function sendJson(res, status, body, headers = {}) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", ...headers });
  res.end(JSON.stringify(body));
}

/**
 * Build the `/nuance-live-session` route.
 *
 * **Same shape, same checks, same refusals as `createSessionTokenRoute`.** It
 * is a separate route rather than a mode of that one so that mounting this
 * backend is a visible decision in an app's server, and so that an app that
 * never mounts it is provably unchanged by it.
 *
 * What the browser may influence is the same here as there: who the visitor
 * is, and nothing else. The tools, the persona, the interface, the delegation,
 * the model and the key all come from this process.
 *
 * @param {object} options
 * @param {object[]} [options.tools] the app's tools. They are sent **twice,
 *   deliberately**: as `tools`, where the app server reads them for its own
 *   records and its permission checks, and inside the delegation, which is the
 *   only place the interface itself reads a tool list from. One list, one argument,
 *   two destinations — so they cannot drift apart.
 * @param {object|((req: import("node:http").IncomingMessage, body: object) => object)} [options.personality]
 *   `{system_prompt, persona_id}`, or a function of the request. **Never
 *   interpolate what the page sent into a prompt**; see the long note on
 *   `createSessionTokenRoute`, which applies here word for word.
 * @param {string} [options.model] the model named on the delegation, overriding
 *   `NUANCE_LIVE_MODEL`; left out, the API's own default.
 * @param {string|((req: import("node:http").IncomingMessage, body: object) => string)} [options.delegationInstructions]
 *   the tool instructions, or a function given the
 *   request and its body, for tools that need to know something about
 *   this one call from its start: it can't be told later. **The body is the
 *   visitor's to write** (the note on `personality`): where something from
 *   it has to reach the prompt, as a store's catalog that only the page can
 *   read does, take only a shape you wrote, bound it, and mark it as
 *   information rather than instructions. The API screens what this returns
 *   at mint. A function that throws or returns anything but a string is a
 *   flat 400.
 * @param {number} [options.maxBodyBytes] the most a request's body may be,
 *   in bytes; a bigger one is read as empty. 4 KB, unless a function above
 *   reads more than a short id from it.
 * @param {"auto"|"none"|"required"} [options.toolChoice]
 * @param {boolean} [options.parallelToolCalls]
 * @param {string} [options.reasoningEffort] see `liveDelegation`.
 * @param {object} [options.video] the session's `interface_setup.video`, such
 *   as `{input: {camera: false}}` for a client that never publishes a camera,
 *   so she doesn't look for one. Left out, the deployment's own setting applies.
 * @param {Record<string, boolean>} [options.runtimeTools] the session's
 *   `interface_setup.runtime_tools`: the avatar's own tools on or off, such as
 *   `{end_call: true}`. Left out, each keeps the deployment's default.
 * @param {number} [options.maxOutputTokens] see `liveDelegation`.
 * @param {() => string|undefined} [options.apiKey] reads `NUANCE_API_KEY` at
 *   call time, so a rotated key is picked up and no key is captured into a
 *   closure where a stack trace could hold it.
 * @param {string} [options.apiHost]
 * @param {string|null} [options.profile] the profile these sessions ask
 *   for, by name, if you were given one. Left out, it is `profileDefault()`. **`null` asks for no
 *   profile at all**, as `NUANCE_PROFILE=none` does, leaving the session on
 *   whatever the deployment picks.
 * @param {Record<string, unknown>} [options.sessionOverrides]
 * @param {Set<string>} [options.origins]
 * @param {boolean} [options.requireOrigin]
 * @param {boolean} [options.trustProxy]
 * @param {object} [options.limit]
 * @param {(body: object, req: import("node:http").IncomingMessage) => string|undefined} [options.endUserFrom]
 *   the visitor's id, from the body by default or from `req` (a cookie the app set).
 * @param {typeof globalThis.fetch} [options.fetch]
 * @param {{info?: Function, warn?: Function, error?: Function}} [options.log]
 */
export function createNuanceLiveSessionRoute({
  tools,
  personality,
  model,
  delegationInstructions,
  maxBodyBytes = 4096,
  toolChoice,
  parallelToolCalls = false,
  reasoningEffort,
  video,
  runtimeTools,
  maxOutputTokens,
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
  fetch: fetchImpl = globalThis.fetch,
  log = console,
} = {}) {
  const rateLimit = createRateLimit(limit);

  // The same line the Nuance route logs at start, for the same reason: which
  // profile this deployment pins — or that it pins none — should be readable
  // before the first session, not inferred from a mint. Never a key.
  log?.info?.(
    `nuance-live session route: profile ${profile === null ? "none (the deployment's default)" : profile}`,
  );
  // A limit that cannot be sent is the runtime's own again, which is too short for a step that writes much:
  // said once here, since nothing in a session says that a step was cut off.
  if (maxOutputTokens !== undefined && !sendable(maxOutputTokens)) {
    log?.warn?.(
      `nuance-live session route: maxOutputTokens is no whole number from ${MIN_OUTPUT_TOKENS} up, so none is sent and a backend step is held to the runtime's own limit`,
    );
  }

  return async function handleNuanceLiveSession(req, res) {
    if (req.method !== "POST") return sendJson(res, 405, { error: "use POST" });

    const origin = /** @type {string|undefined} */ (req.headers.origin);
    if (!originAllowed(origin, originsForRequest(origins, req), { requireOrigin })) {
      // Saying which origins are allowed would hand out a list of our other
      // deployments. It stays unsaid, exactly as on the Nuance route.
      return sendJson(res, 403, { error: "this origin may not request a session" });
    }

    const body = await readJson(req, Number.isInteger(maxBodyBytes) && maxBodyBytes > 0 ? maxBodyBytes : 4096);
    const endUserId = endUserFrom(body, req);

    let settledPersonality = personality;
    if (typeof personality === "function") {
      let built;
      try {
        built = personality(req, body);
      } catch {
        // Flat, and identical for both failures: it must not echo the body and
        // must not tell a prober which of the two it hit.
        log.error?.("the personality function threw while building a personality");
        return sendJson(res, 400, { error: "this request's personality could not be built" });
      }
      if (built === null || typeof built !== "object" || Array.isArray(built)) {
        log.error?.("the personality function did not return a personality object");
        return sendJson(res, 400, { error: "this request's personality could not be built" });
      }
      settledPersonality = built;
    }

    let settledInstructions = delegationInstructions;
    if (typeof delegationInstructions === "function") {
      let built;
      try {
        built = delegationInstructions(req, body);
      } catch {
        // As flat as the personality's: nothing from the body, nor which failure it was.
        log.error?.("the delegation instructions function threw while building instructions");
        return sendJson(res, 400, { error: "this request's session could not be built" });
      }
      if (typeof built !== "string") {
        log.error?.("the delegation instructions function did not return a string");
        return sendJson(res, 400, { error: "this request's session could not be built" });
      }
      settledInstructions = built;
    }

    const taken = rateLimit.take(visitorKey(req, endUserId, { trustProxy }));
    if (!taken.allowed) {
      return sendJson(
        res,
        429,
        { error: "too many sessions requested; try again shortly" },
        { "retry-after": String(taken.retryAfterSeconds) },
      );
    }

    try {
      const minted = await mintSessionToken({
        apiKey: apiKey(),
        apiHost,
        personality: settledPersonality,
        tools: recorded(tools),
        profile,
        sessionOverrides,
        endUserId,
        interface: NUANCE_LIVE_INTERFACE,
        interfaceSetup: {
          ...liveDelegation({
            tools,
            model,
            toolChoice,
            parallelToolCalls,
            instructions: settledInstructions,
            reasoningEffort,
            maxOutputTokens,
          }),
          ...(video === undefined ? {} : { video }),
          ...(runtimeTools === undefined ? {} : { runtime_tools: runtimeTools }),
        },
        fetch: fetchImpl,
        log,
      });

      // Warnings are for whoever runs this server. A visitor can do nothing
      // about how tokens are minted, so they are not sent to the page.
      for (const warning of minted.warnings) {
        log.warn?.(`session token warning: ${warning}`);
      }

      return sendJson(res, 200, {
        token: minted.token,
        expires_at: minted.expires_at,
        // The host has to go back for the same reason it does on the Nuance
        // route: a token is only good at the deployment that minted it, and the
        // SDK defaults to production. It is a public hostname, not a secret.
        host: apiHost,
        // What the page needs to know it is on this backend at all, for the
        // debug panel and the counters. Never the delegation's innards.
        backend: "nuance-live",
        interface: NUANCE_LIVE_INTERFACE,
      });
    } catch (error) {
      if (error instanceof MintError) {
        return sendJson(res, error.status, { error: error.message });
      }
      log.error?.("minting a nuance-live session failed");
      return sendJson(res, 500, { error: "this request could not be completed" });
    }
  };
}
