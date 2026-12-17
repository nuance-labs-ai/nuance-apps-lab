/**
 * Workroom's server: configuration only.
 *
 * Minting, the origin check and the rate limit live in `packages/token-server`.
 * This file names the persona, her prompt, her tool instructions and the
 * instruments' tools, serves the built page, and prints what the page reports
 * under DEBUG=1:
 *
 * - POST /nuance-live-session: a Nuance Live session token for a persona who
 *   calls the page's instrument tools (a `responses` delegation).
 * - POST /debug: what the page reports. Dropped unless DEBUG=1.
 * - GET /health: names, the step limit and when the process started.
 * - GET anything else: the built page, under `PAGE_POLICY`.
 */
import { realpathSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

import { NUANCE_LIVE_ROUTE, REASONING_EFFORTS, allowedOrigins, createNuanceLiveSessionRoute, ownOrigins } from "@nuance-app-library/token-server";
import { createDebugRoute } from "@nuance-app-library/token-server/debug";
import { createStaticRoute } from "@nuance-app-library/token-server/static";

import { createRemote } from "./remote.mjs";
import { BACKEND_INSTRUCTIONS, PERSONA_ID, VOICE_PROMPT } from "./src/prompt.js";

/** When this process started, in milliseconds: before it read the prompts, the tools or the token server. */
const STARTED = Math.floor(Date.now() - process.uptime() * 1000);

/** 8866 is this app's. */
const PORT = Number(process.env.PORT ?? 8866);
// `||`, not `??`: an empty HOST means unset, never every interface.
const HOST = process.env.HOST || "127.0.0.1";

/** Where `npm run dev` serves the page while it is edited (`vite.config.js`); its requests are sent on to this server. */
const DEV_PORT = 8867;

/** A session runs this many tools. The API drops the rest and says so only in the mint's warnings. */
export const MOST_TOOLS = 16;

/**
 * The policy the page is served under. The code instrument's preview runs
 * what the persona and the person wrote, in a frame made from text
 * that carries its own stricter policy; with `frame-src 'none'` that frame
 * cannot go on to load a page from anywhere, which would leave that policy
 * behind. No plugin loads, only this origin may frame the page, and no
 * `<base>` may point its links elsewhere. Scripts, styles and connections are
 * left open: the preview inherits this policy and needs its inline ones, and
 * the call's own hosts are the SDK's to name.
 */
export const PAGE_POLICY = "frame-src 'none'; object-src 'none'; frame-ancestors 'self'; base-uri 'self'";

/** The persona's own tools, whose names a tool of ours may not take. */
const TAKEN = new Set(["ask_user", "call_time", "do_expression", "do_gaze", "get_current_time", "stay_quiet", "switch_identity", "web_extractor", "web_search"]);

/**
 * The tools as minted, checked before anything listens: a tool the API would
 * drop is a control the persona never gets, with no word of it on
 * the page.
 *
 * @param {readonly object[]} tools each `{name, description, parameters}`, with or without `type: "function"`
 * @returns {object[]}
 */
export function mintedTools(tools) {
  if (!Array.isArray(tools)) throw new TypeError("workroom's tools are a list");
  const minted = tools.map((tool) => ({ type: "function", ...tool }));
  if (minted.length > MOST_TOOLS) throw new Error(`workroom lists ${minted.length} tools, and a session runs ${MOST_TOOLS}`);
  const names = minted.map((tool) => tool.name);
  for (const name of names) {
    if (typeof name !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(name)) throw new Error(`"${name}" is not a tool name the API takes`);
    if (TAKEN.has(name)) throw new Error(`"${name}" is one of the persona's own tools`);
  }
  if (new Set(names).size !== names.length) throw new Error("two tools share a name");
  for (const tool of minted) {
    if (tool.type !== "function") throw new Error(`"${tool.name}" is not a function tool`);
    if (typeof tool.description !== "string" || tool.description === "") throw new Error(`"${tool.name}" has no description`);
    if (tool.parameters !== undefined && tool.parameters?.type !== "object") throw new Error(`"${tool.name}" takes parameters that are not an object schema`);
  }
  return minted;
}

/**
 * How much thought goes into each step of a task. The work is writing tables,
 * decks and small programs, so `low`, the runtime's own default, unless
 * WORKROOM_EFFORT names another: a lower one answers sooner and guesses more.
 * A step's thinking is written inside the same limit as its calls
 * (`stepTokens`), so a higher one leaves less of a step for them.
 *
 * @param {NodeJS.ProcessEnv | Record<string, string | undefined>} [env]
 */
export function effort(env = process.env) {
  return REASONING_EFFORTS.includes(env.WORKROOM_EFFORT) ? env.WORKROOM_EFFORT : "low";
}

/** The most that may be written in one step of a task, the thinking included, where the environment names none. */
export const STEP_TOKENS = 4_000;
/** The least this app asks for: under it, a step sized as `BACKEND_INSTRUCTIONS` sizes one may not fit. */
export const STEP_TOKENS_LEAST = 3_500;
/** The most this app asks for: a step is written whole before its first call arrives, and a longer one is too long a wait. */
export const STEP_TOKENS_MOST = 5_000;

/**
 * The most that may be written in one step of a task (`max_output_tokens`). Left to
 * the runtime, a step is too short to write a file or a deck: it is cut off
 * in the middle of a call, that call is never made, and the task ends over
 * an untouched canvas. `BACKEND_INSTRUCTIONS` sizes a step (a file, six
 * slides or two hundred cells) to come to under half of `STEP_TOKENS`, which
 * leaves room for the thinking and for a step that runs long. The canvas stands
 * still while a step is written, so the limit is also the longest wait
 * before a step's first call. WORKROOM_STEP_TOKENS names another, a whole
 * number from `STEP_TOKENS_LEAST` to `STEP_TOKENS_MOST`.
 *
 * @param {NodeJS.ProcessEnv | Record<string, string | undefined>} [env]
 */
export function stepTokens(env = process.env) {
  const named = String(env.WORKROOM_STEP_TOKENS ?? "").trim();
  const asked = /^\d+$/.test(named) ? Number(named) : Number.NaN;
  return asked >= STEP_TOKENS_LEAST && asked <= STEP_TOKENS_MOST ? asked : STEP_TOKENS;
}

/**
 * What the server says of the step limit as it starts: the amount in force, and that an amount the
 * environment named was not taken.
 *
 * @param {NodeJS.ProcessEnv | Record<string, string | undefined>} [env]
 */
export function stepNote(env = process.env) {
  const named = String(env.WORKROOM_STEP_TOKENS ?? "").trim();
  const limit = stepTokens(env);
  const taken = /^\d+$/.test(named) && Number(named) === limit;
  const line = `A step of a task may write ${limit} tokens`;
  if (named === "") return `${line}.`;
  if (taken) return `${line} (WORKROOM_STEP_TOKENS).`;
  return `${line}: WORKROOM_STEP_TOKENS is not a whole number from ${STEP_TOKENS_LEAST} to ${STEP_TOKENS_MOST}, and was not taken.`;
}

function json(res, status, body) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

/**
 * Every route, as one request handler.
 *
 * @param {object} options
 * @param {readonly object[]} options.tools the instruments' tools (`src/tools/definitions.js`)
 * @param {typeof globalThis.fetch} [options.fetch] for tests: a stand-in for the API
 * @param {string} [options.apiKey] for tests
 * @param {string} [options.apiHost] for tests
 * @param {string} [options.reasoningEffort]
 * @param {number} [options.maxOutputTokens] the most that may be written in one step of a task
 * @param {string} [options.publicDir] the built page
 * @param {{info?: Function, warn?: Function, error?: Function}} [options.log]
 */
export function createHandler({
  tools: listed,
  fetch: fetchImpl = globalThis.fetch,
  apiKey,
  apiHost,
  reasoningEffort = effort(),
  maxOutputTokens = stepTokens(),
  publicDir = fileURLToPath(new URL("public", import.meta.url)),
  log = console,
} = {}) {
  const tools = mintedTools(listed);

  const liveSession = createNuanceLiveSessionRoute({
    tools,
    personality: { system_prompt: VOICE_PROMPT, persona_id: PERSONA_ID },
    delegationInstructions: BACKEND_INSTRUCTIONS,
    // Several calls a step: a task gets eight steps that may call, and a deck is a call a slide.
    parallelToolCalls: true,
    reasoningEffort,
    maxOutputTokens,
    // The page as it is served while it is edited asks from its own port.
    origins: () => new Set([...allowedOrigins(), ...ownOrigins(DEV_PORT)]),
    fetch: fetchImpl,
    log,
    ...(apiKey === undefined ? {} : { apiKey: () => apiKey }),
    ...(apiHost === undefined ? {} : { apiHost }),
  });
  const debug = createDebugRoute({ name: "workroom" });
  const serveStatic = createStaticRoute(publicDir);
  // The remote canvas: a copy of the canvas for a handheld device, on a listener of its own that the network
  // can reach. It is started when this machine's page asks for it, and not before.
  const remote = createRemote({ publicDir, pagePolicy: PAGE_POLICY, log });

  /**
   * No secret and no prompt: anything that can reach the port can read it. `stepTokens` is the limit this
   * handler mints with, and `started` dates what it mints from: the prompts and the tools are read once, as
   * the process starts.
   */
  const health = (_req, res) =>
    json(res, 200, {
      ok: true,
      app: "workroom",
      persona: PERSONA_ID,
      tools: tools.map((tool) => tool.name),
      key: Boolean(apiKey ?? process.env.NUANCE_API_KEY),
      stepTokens: maxOutputTokens,
      started: STARTED,
    });

  return async function handle(req, res) {
    const path = String(req.url ?? "").split("?")[0];
    if (path === NUANCE_LIVE_ROUTE) return liveSession(req, res);
    if (path === "/debug") return debug(req, res);
    if (path === "/health") return health(req, res);
    if (path.startsWith("/remote/")) return remote.handle(req, res);
    if (req.method === "GET" || req.method === "HEAD") {
      res.setHeader("content-security-policy", PAGE_POLICY);
      return serveStatic(req, res);
    }
    return json(res, 405, { error: "method not allowed" });
  };
}

/** Whether this file is the one Node was asked to run (symlinks resolved). */
function runDirectly() {
  try {
    return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

// Listens only when run, so the tests can import the routes and pass tools of their own.
if (runDirectly()) {
  const { TOOLS } = await import("./src/tools/definitions.js");
  const handle = createHandler({ tools: TOOLS });
  // A request that fails is answered as failed, and the server goes on for the next one.
  const server = createServer((req, res) => {
    handle(req, res).catch((error) => {
      console.error("a request failed:", error);
      if (!res.headersSent) json(res, 500, { error: "the server failed on that request" });
      else res.end();
    });
  });
  server.on("error", (error) => {
    console.error(`the server could not listen on ${HOST}:${PORT}: ${error.message}`);
    process.exit(1);
  });
  server.listen(PORT, HOST, () => {
    const { address, port } = server.address();
    console.log(`Workroom is on http://${address === "127.0.0.1" ? "localhost" : address}:${port}`);
    console.log(stepNote());
    if (!process.env.NUANCE_API_KEY) console.log("NUANCE_API_KEY is not set: the page will load, but no session can start.");
  });
}
