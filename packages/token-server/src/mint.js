/**
 * Minting a session token: one POST, and the rules around it.
 *
 * A session token is what a browser holds instead of your API key. Your
 * server mints one with the key, the page spends it to start a single
 * conversation, and the settings that conversation runs with — the
 * personality and the tools — are fixed here, at minting time, where the
 * browser cannot reach them.
 *
 * This is reference code. Read it, copy it, change it. It is not a published
 * package and it has no dependencies beyond Node.
 */

/** Where the API lives. Production unless `NUANCE_API_HOST` says otherwise. */
export const PRODUCTION = "https://api.nuancelabs.ai";

/**
 * Which host to mint on: `NUANCE_API_HOST` from the environment, else
 * production.
 *
 * A key is only good at the deployment that issued it (a key from one sent to
 * another answers `401 Not authenticated`), so the host and the key move
 * together: set `NUANCE_API_HOST` wherever the key is set.
 */
export function apiHostDefault(env = process.env) {
  return (env.NUANCE_API_HOST ?? PRODUCTION).replace(/\/+$/, "");
}

/**
 * The API's rule for a profile name: lower case, digits and `_ . : -`, up to
 * 128 characters.
 */
export const PROFILE_NAME = /^[a-z0-9][a-z0-9_.:-]{0,127}$/;

/**
 * Which profile to mint with when the app has not said: `NUANCE_PROFILE` from
 * the environment, else none.
 *
 * **Saying nothing sends no profile**, which returns `null` here and
 * everywhere else in this file: the session runs on whatever the deployment
 * picks, which is the right thing for a key that was not given a profile by
 * name. A deployment that was given one names it in `NUANCE_PROFILE`, as
 * given: a profile pins a configuration by name, and the name is the
 * deployment's to hand out, not this file's to list.
 *
 * **`NUANCE_PROFILE=none` also means send no profile**, kept so a deployment
 * that pins one in its environment can be told, in that same environment, to
 * stop (the API refuses a session that pins a quarantined profile, and an
 * unpinned session starts). `none` is a spelling no profile uses, so nothing
 * that names a real profile changes meaning.
 *
 * @param {NodeJS.ProcessEnv|Record<string, string|undefined>} [env]
 * @returns {string|null} a profile name, or `null` for "send none"
 */
export function profileDefault(env = process.env) {
  if (env.NUANCE_PROFILE === "none") return null;
  return env.NUANCE_PROFILE ?? null;
}

/**
 * **Read this before you believe a profile took effect.**
 *
 * The profile rides in `session_overrides`, and the API keeps a caller's
 * overrides only for keys it allows to pin one. For any other key they are
 * dropped — not refused, dropped, with nothing said back — and the session
 * runs on the deployment's own profile, or on an experiment's arm.
 *
 * So this option, on every mint that sends one, is honoured for some keys and
 * quietly ignored for others, and nothing in the mint's answer tells you
 * which happened. What does tell you: `POST /conversation` echoes the
 * overrides it kept, so a session created with a profile that survived comes
 * back with `session_overrides.profile` set, and one whose profile was
 * dropped comes back with `{}`.
 *
 * This is not a thing this package can fix. Tools are a top-level field of
 * the request precisely so they survive for every caller; the profile is an
 * override and does not.
 */

/**
 * The API's rule for `end_user_id`: letters, digits and `_ . : -`, up to 128
 * characters. It is your own opaque id for a person — a hash of your user id,
 * a random id in their browser — and never an email address or a real name.
 * The server hashes it with your organization id, but it should not be
 * personal data in the first place.
 */
export const END_USER_ID = /^[A-Za-z0-9_.:-]{1,128}$/;

/**
 * Is this a personality the API would accept?
 *
 * Deliberately shallow: an object, not an array, not null, and the two fields
 * the API reads (`system_prompt` and `persona_id`) are strings when they are
 * there at all. A `face_id` is refused by `mintSessionToken`, for every path
 * that mints, so it is not checked here. It exists because
 * `personality` may be built per request by a function, and a function
 * can return anything — including a Promise, which is an object with neither
 * field and is rejected here rather than being posted as one.
 *
 * A plain `personality` option is NOT put through this. It is written by
 * whoever runs the server and is taken as given.
 *
 * @param {unknown} value
 */
export function isPersonality(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  // A PLAIN object, not merely an object. A Promise has neither field, so a
  // looser check would pass it — and an `async` personality function would
  // then mint `personality: {}`, which is what a Promise serialises to,
  // silently dropping the whole prompt. The signature is synchronous; this is
  // what says so at runtime. It also rules out Maps, Dates and class
  // instances, none of which survive JSON in the shape they look like.
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return false;
  const { system_prompt: prompt, persona_id: persona } = /** @type {Record<string, unknown>} */ (value);
  if (prompt !== undefined && typeof prompt !== "string") return false;
  if (persona !== undefined && typeof persona !== "string") return false;
  return true;
}

/** Thrown when the API refuses to mint. Carries a status, never a key. */
/**
 * What the mints have done, for a `/health` route to show.
 *
 * **Every refusal is counted.** A 429 that is neither logged nor counted
 * leaves one symptom, an app that will not start, and no way to tell why. A
 * failure that leaves no trace costs more than the failure.
 *
 * Statuses only. Never a body — it is written for the key's owner, not for a
 * browser — and never anything derived from the key.
 */
const mintCounts = { asked: 0, ok: 0, failed: 0, byStatus: Object.create(null) };

/** A copy of the mint counters, for a health route. */
export function mintStats() {
  return { ...mintCounts, byStatus: { ...mintCounts.byStatus } };
}

/** Forget them, for a test that wants to count from zero. */
export function resetMintStats() {
  mintCounts.asked = 0;
  mintCounts.ok = 0;
  mintCounts.failed = 0;
  mintCounts.byStatus = Object.create(null);
}

/** The most of the API's own words one log line will carry. */
const MOST_DETAIL_CHARS = 300;

/**
 * What the API said when it refused, in one line, for the server log only.
 *
 * **A bare "HTTP 400" is not enough to act on.** The status alone cannot say
 * whether the personality tripped a screen, a model instance stopped, or the
 * request was malformed, and the only way to learn more would be to mint
 * again — and repeated mints can put a personality under review. The
 * refusal's own words settle that in one read, so for a refusal that is about
 * the REQUEST they are logged.
 *
 * Still never for 401 and 403: those are about the key, and their bodies are
 * written for the key's owner. And never anything that could carry the key:
 * the text is cut short and the key, should the API echo it, is blanked.
 */
async function upstreamDetail(response, apiKey) {
  if (response.status === 401 || response.status === 403) return "";
  let text = "";
  try {
    if (typeof response.text === "function") {
      text = String(await response.text());
    } else if (typeof response.json === "function") {
      text = JSON.stringify(await response.json());
    }
  } catch {
    return "";
  }
  let said = text;
  try {
    const parsed = JSON.parse(text);
    const field = parsed?.detail ?? parsed?.message ?? parsed?.error;
    if (field !== undefined) said = typeof field === "string" ? field : JSON.stringify(field);
  } catch {
    // Not JSON: the text itself is the detail.
  }
  said = said.replace(/\s+/g, " ").trim();
  if (apiKey) said = said.split(apiKey).join("[key]");
  return said.length > MOST_DETAIL_CHARS ? `${said.slice(0, MOST_DETAIL_CHARS)}…` : said;
}

/** One mint ended: record it, and say so if it went wrong. */
function recordMint(status, log, detail = "") {
  if (status === null) {
    mintCounts.ok += 1;
    return;
  }
  mintCounts.failed += 1;
  const key = String(status);
  mintCounts.byStatus[key] = (mintCounts.byStatus[key] ?? 0) + 1;
  // The status, and the API's own words when the refusal is about the request
  // (see `upstreamDetail`): never the key, nothing from the request.
  log?.error?.(detail ? `mint failed: HTTP ${status} — the API said: ${detail}` : `mint failed: HTTP ${status}`);
}

export class MintError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "MintError";
    this.status = status;
  }
}

/**
 * Mint one session token.
 *
 * @param {object} options
 * @param {string} options.apiKey your `nk_…` key. Read it from the
 *   environment; never from a request, a config file in the repo, or
 *   anything a browser can influence.
 * @param {string} [options.apiHost] defaults to `apiHostDefault()`:
 *   `NUANCE_API_HOST` from the environment, else production.
 * @param {object} [options.personality] `{system_prompt, persona_id}`. There
 *   is no greeting field: an opening line belongs in the system prompt. A
 *   personality that names `face_id` is refused (503) before any request: the
 *   API does not accept it, and `persona_id` takes the same ids.
 * @param {object[]} [options.tools] the tools this session declares. **Your
 *   server chooses these.** They are fixed in the token, so a page cannot add
 *   to them, swap them, or point them somewhere else.
 *
 *   They are sent at the TOP LEVEL of the request, beside `personality`, and
 *   never inside `session_overrides`. See the note above the body below.
 * @param {string|null} [options.profile] which runtime profile the session runs
 *   on, by name, if the deployment gave you one. Defaults to `profileDefault()`:
 *   `NUANCE_PROFILE` from the environment, else `null`.
 *
 *   **`null` sends no profile**, leaving the session on whatever the deployment
 *   picks. That is the default when nothing names one; `NUANCE_PROFILE=none`
 *   asks for it explicitly, without touching any app's code.
 *
 *   A mint whose personality names a `persona_id` sends no profile either way:
 *   a persona runs on its own.
 * @param {string} [options.endUserId] who the conversation is for. Leave it
 *   out and repeated policy violations by one person pause new conversations
 *   for your whole account rather than for them; the API returns a warning
 *   saying so.
 * @param {Record<string, unknown>} [options.sessionOverrides] anything else
 *   the session should override. A `tools` key here is dropped: tools are
 *   not an override. A `profile` key here is dropped too: it comes only
 *   from `profile` above, so each has exactly one place it comes from.
 * @param {string} [options.interface] which public interface this conversation
 *   runs on, instead of the runtime's own `nuance.v1`. The Nuance Live interface is the one
 *   we use; `nuance-live.js` builds the whole mint for it. Left out, the
 *   session is the ordinary one and nothing here changes.
 *
 *   **A named interface changes what reaches the session.** A dispatch naming
 *   one has the persona and the client tools composed for it and **nothing
 *   else**: the greeting, turn-taking, vision, emotion, scene, memory, limits
 *   and timezone do not arrive. Choose it deliberately.
 * @param {object} [options.interfaceSetup] the interface's own settings, for
 *   what the app server does not compose. **`delegation` is the only key it
 *   takes**, and it passes that through unread — so the shape inside is the
 *   interface's published API, not this server's. Needs `interface` beside it;
 *   without one the API refuses the mint.
 * @param {typeof globalThis.fetch} [options.fetch] injectable, for tests.
 * @param {{info?: Function, warn?: Function, error?: Function}} [options.log]
 *   where the line naming the host and profile goes. Never the key, never the
 *   token, never the personality.
 * @returns {Promise<{token: string, expires_at: string, warnings: string[]}>}
 */
export async function mintSessionToken({
  apiKey,
  apiHost = apiHostDefault(),
  personality,
  tools,
  profile = profileDefault(),
  endUserId,
  sessionOverrides = {},
  // `interface` is a reserved word inside a module, so it is renamed coming in
  // and written back under its own name in the body below.
  interface: interfaceName,
  interfaceSetup,
  fetch: fetchImpl = globalThis.fetch,
  log = console,
}) {
  if (typeof apiKey !== "string" || apiKey.length === 0) {
    // 503, not 500: the service is not configured yet, and that is the
    // operator's problem to fix, not the caller's.
    throw new MintError(503, "no API key is configured");
  }
  if (endUserId !== undefined && !END_USER_ID.test(endUserId)) {
    throw new MintError(400, "end user id is not in the form the API accepts");
  }

  // `null` is "send no profile", and is the only value here that is not a
  // name. Anything else still has to be one the API would take.
  if (profile !== null && (typeof profile !== "string" || !PROFILE_NAME.test(profile))) {
    // 503 for the same reason as a missing key: a profile this server chose
    // badly is the operator's to fix, and no caller can do anything about it.
    throw new MintError(503, "this server's runtime profile is not a name the API accepts");
  }

  // **Tools are not an override, and a `tools` key here is dropped.**
  //
  // The API takes tools at the top level of the request, beside the
  // personality, and the runtime does not read `session_overrides.tools`.
  // A key left there is just another override, and a caller's overrides may
  // be dropped by the API — so a session minted that way would come up with
  // no tools at all and say nothing about it. That is the failure this drop
  // exists to make impossible to write by accident.
  //
  // **A `profile` key here is dropped too:** the `profile` option is its one
  // source. Kept, it would go out beside a persona, which a conversation
  // refuses, or with `profile: null`, which promises no profile at all.
  const { tools: _notAnOverride, profile: _fromItsOption, ...rest } = sessionOverrides;

  // **No `face_id`.** The API refuses `personality.face_id` (400
  // `face_id_removed`) and takes the same ids as `persona_id`.
  // A personality that still names one is this server's to fix, like a bad
  // profile, so it is refused here, before any request, on every path that
  // mints. One left `undefined` is not sent, so it is not refused.
  if (personality?.face_id !== undefined) {
    throw new MintError(503, "this server's personality names face_id, which the API no longer accepts; send the same id as persona_id");
  }

  // **A persona brings its own profile.** A personality that names a
  // `persona_id` runs on the profile the app server registers for that
  // persona, and a conversation that also asks for a different one is refused
  // ("personality.persona_id takes no profile override"). So with a persona,
  // no profile is sent.
  //
  // A `profile` of `null` is the other way there is no profile key: the
  // operator asked for none, so none is sent and the deployment chooses.
  const persona = typeof personality?.persona_id === "string" ? personality.persona_id : undefined;
  const pinned = persona === undefined && profile !== null;
  const overrides = pinned ? { ...rest, profile } : rest;

  /** @type {Record<string, unknown>} */
  const body = { session_overrides: overrides };
  if (personality !== undefined) body.personality = personality;
  if (tools !== undefined) body.tools = tools;
  if (endUserId !== undefined) body.end_user_id = endUserId;

  // **The interface, and its own settings beside it.**
  //
  // `interface_setup` without an `interface` is refused by the API
  // (`_setup_needs_an_interface`), and a refusal costs a round trip to learn
  // something this side already knows. So the setup goes only where there is
  // an interface to attach it to, and a setup sent without one is dropped
  // here rather than sent and bounced.
  if (typeof interfaceName === "string" && interfaceName !== "") {
    body.interface = interfaceName;
    if (interfaceSetup !== undefined) body.interface_setup = interfaceSetup;
  }

  // One line per mint, naming where it went and what it asked to run on.
  // Nothing here is a secret: the host is a public name and the profile is a
  // runtime's, not a person's. The key, the token and the personality are not
  // logged, here or anywhere else in this file.
  mintCounts.asked += 1;
  const runsOn =
    persona !== undefined
      ? `persona ${persona} and its own profile`
      : pinned
        ? `runtime profile ${profile}`
        : "no profile override, so the runtime's own";
  log?.info?.(
    `minting a session token on ${apiHost}, ${runsOn}` +
      // Which interface is worth a word: it is the difference between an
      // ordinary session and one where most of the spec never arrives, and
      // reading it back from a log is how that gets noticed.
      (body.interface === undefined ? "" : `, interface ${body.interface}`),
  );

  let response;
  try {
    response = await fetchImpl(`${apiHost}/session-tokens`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
    });
  } catch (cause) {
    // Never put `cause` in the message: a fetch failure can quote the request,
    // and the request carries the key in a header.
    recordMint("unreachable", log);
    throw new MintError(502, "could not reach the API");
  }

  if (!response.ok) {
    // The upstream status is safe to record, and so are the API's own words
    // about a refused REQUEST — in the server log only (`upstreamDetail`).
    // Nothing of the body reaches the page: quoting it there is how internal
    // detail ends up in someone's devtools.
    //
    // 401 and 403 mean *our* key was refused, which is a misconfiguration on
    // this server — a key sent to a deployment other than the one that issued
    // it answers exactly that — so it is reported as 503, the same as having
    // no key at all. The page
    // cannot fix either, and both mean "come back later".
    recordMint(response.status, log, await upstreamDetail(response, apiKey));
    const refusedKey = response.status === 401 || response.status === 403;
    throw new MintError(
      refusedKey ? 503 : 502,
      refusedKey
        ? "this server's API key was refused by the API"
        : `the API refused to mint a token (${response.status})`,
    );
  }

  recordMint(null, log);
  const minted = await response.json();
  /*
   * **What the API answered, by name, and its timing fields by value.** Only
   * three fields are kept below, so anything else — a session's own length,
   * say — would be dropped unseen and could not be read from any log. Names
   * only, plus values of fields that are about time; never the token.
   */
  const fields = Object.keys(minted ?? {}).sort();
  const timing = fields
    .filter((name) => name !== "token" && /expire|second|ttl|limit|duration|deadline/iu.test(name))
    .filter((name) => typeof minted[name] === "number" || typeof minted[name] === "string")
    .map((name) => `${name}=${String(minted[name]).slice(0, 40)}`);
  log?.info?.(`mint response fields: ${fields.join(", ") || "none"}${timing.length ? `; ${timing.join(", ")}` : ""}`);
  return {
    token: minted.token,
    expires_at: minted.expires_at,
    warnings: minted.warnings ?? [],
  };
}
