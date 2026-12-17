/**
 * The concept store's server: configuration, and the floor.
 *
 * Minting, the origin check and the rate limit live in `packages/token-server`.
 * This file reads each brand's store, keeps the floor they make together, and
 * writes Mira's two sets of instructions from it at each mint:
 *
 * - GET /catalog: the floor, `{name, pieces, missing}`; `missing` names the
 *   brands whose store could not be read, and `sample` marks the made-up one.
 * - POST /nuance-live-session {endUserId}: a Nuance Live session token.
 *
 * Nuance Live only: the floor is too large for a prompt, so she searches
 * it with a tool the page answers.
 */
import { realpathSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

import { NUANCE_LIVE_ROUTE, createNuanceLiveSessionRoute } from "@nuance-app-library/token-server";
import { createDebugRoute } from "@nuance-app-library/token-server/debug";
import { createStaticRoute } from "@nuance-app-library/token-server/static";

import { SAMPLE, buildStore, feedOf, piecesOf, storesFrom } from "./src/catalog.js";
import { PERSONA, toolInstructions, voicePrompt } from "./src/prompt.js";
import { SAMPLE_BRANDS } from "./src/sample.js";
import { TOOLS } from "./src/tools/definitions.js";

const PORT = Number(process.env.PORT ?? 8810);
// `||`, not `??`: an empty HOST means unset, never every interface.
const HOST = process.env.HOST || "127.0.0.1";

function json(res, status, body) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

/**
 * The floor this server has read, kept for `freshMs`: every brand's store is
 * asked at once, a brand that cannot be read is left off and named, and
 * requests that arrive while it is being read share the one read.
 *
 * @param {object} options
 * @param {Record<string, {name: string, lines: readonly string[]}> | "sample"} options.stores host to brand, or `sample`
 * @param {typeof globalThis.fetch} [options.fetch]
 * @param {number} [options.freshMs]
 * @param {number} [options.timeoutMs] for one brand's feed
 */
export function createFloors({ stores, fetch: fetchImpl = globalThis.fetch, freshMs = 60 * 60_000, timeoutMs = 20_000 }) {
  /** @type {{floor: object, at: number} | null} */
  let kept = null;
  /** @type {Promise<object> | null} */
  let reading = null;

  async function brand(host, named) {
    const { name } = named;
    const answer = await fetchImpl(feedOf(host), {
      headers: { accept: "application/json", "user-agent": "nuance-app-library-concept-store" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!answer.ok) throw new Error(`${name} answered ${answer.status}`);
    const found = (await answer.json())?.products;
    if (!Array.isArray(found)) throw new Error(`${name} did not answer with products`);
    return piecesOf(host, named, found);
  }

  async function readAll() {
    if (stores === SAMPLE) {
      return { ...buildStore(SAMPLE_BRANDS.map(([host, name, products]) => piecesOf(host, { name, lines: [] }, products))), missing: [], sample: true };
    }
    const names = Object.entries(stores);
    const read = await Promise.allSettled(names.map(([host, named]) => brand(host, named)));
    const missing = names.filter((_one, at) => read[at].status === "rejected" || read[at].value.length === 0).map(([, named]) => named.name);
    return { ...buildStore(read.map((one) => (one.status === "fulfilled" ? one.value : []))), missing };
  }

  return {
    /**
     * The floor, read if it is not fresh. When a read finds nothing at all
     * (every store down), the last floor is kept and served.
     */
    async read() {
      if (kept && Date.now() - kept.at < freshMs) return kept.floor;
      reading ??= readAll()
        .then((floor) => {
          if (floor.pieces.length || !kept) kept = { floor, at: Date.now() };
          return kept.floor;
        })
        .finally(() => {
          reading = null;
        });
      return reading;
    },
  };
}

/**
 * Every route, as one request handler. Options are for tests: a fake fetch
 * for the mint and the stores, a key, a host.
 */
export function createHandler({
  fetch: fetchImpl = globalThis.fetch,
  storeFetch = fetchImpl,
  apiKey,
  apiHost,
  profile,
  stores = storesFrom(process.env.CONCEPT_STORES),
  publicDir = fileURLToPath(new URL("public", import.meta.url)),
} = {}) {
  const floors = createFloors({ stores, fetch: storeFetch });

  /** The floor each mint is for, by its request: the mint route builds its prompts without waiting. */
  const floorOf = new WeakMap();

  /**
   * Nuance Live as Mira. Nothing of a request's body reaches a prompt: both
   * are written from this server's floor. One call at a time, so her picks
   * are on screen before a piece's page opens.
   */
  const nuanceLive = createNuanceLiveSessionRoute({
    tools: TOOLS,
    personality: (req) => ({ persona_id: PERSONA.id, system_prompt: voicePrompt(floorOf.get(req)) }),
    delegationInstructions: (req) => toolInstructions(floorOf.get(req)),
    parallelToolCalls: false,
    reasoningEffort: "low",
    // TRUST_PROXY=1 only behind a proxy that sets x-forwarded-for.
    trustProxy: process.env.TRUST_PROXY === "1",
    ...(profile === undefined ? {} : { profile }),
    fetch: fetchImpl,
    ...(apiKey === undefined ? {} : { apiKey: () => apiKey }),
    ...(apiHost === undefined ? {} : { apiHost }),
  });
  const debug = createDebugRoute({ name: "concept-store" });
  const serveStatic = createStaticRoute(publicDir);

  async function mint(req, res) {
    const floor = await floors.read();
    if (!floor.pieces.length) return json(res, 503, { error: "the store could not be stocked; try again shortly" });
    floorOf.set(req, floor);
    return nuanceLive(req, res);
  }

  async function catalog(req, res) {
    if (req.method !== "GET") return json(res, 405, { error: "use GET" });
    const floor = await floors.read();
    if (!floor.pieces.length) return json(res, 502, { error: "None of the brands' stores could be read." });
    return json(res, 200, floor);
  }

  /** Names only: anything that can reach the port can read it. */
  const health = (_req, res) =>
    json(res, 200, {
      ok: true,
      app: "concept-store",
      tools: TOOLS.map((one) => one.name),
      routes: { "nuance-live": { route: NUANCE_LIVE_ROUTE } },
      stores: stores === SAMPLE ? SAMPLE : Object.keys(stores),
      key: Boolean(apiKey ?? process.env.NUANCE_API_KEY),
    });

  const handle = async function handle(req, res) {
    const path = String(req.url ?? "").split("?")[0];
    if (path === NUANCE_LIVE_ROUTE) return mint(req, res);
    if (path === "/catalog") return catalog(req, res);
    if (path === "/debug") return debug(req, res);
    if (path === "/health") return health(req, res);
    if (req.method === "GET") return serveStatic(req, res);
    return json(res, 405, { error: "method not allowed" });
  };
  /** Stocks the floor ahead of the first visitor. */
  handle.warm = () => floors.read().catch(() => null);
  return handle;
}

/** Whether this file is the one Node was asked to run (symlinks resolved). */
function runDirectly() {
  try {
    return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

// Listens only when run (`npm start`), so the tests can import the routes.
if (runDirectly()) {
  const handle = createHandler();
  const server = createServer(handle);
  server.on("error", (error) => {
    console.error(`the server could not listen on ${HOST}:${PORT}: ${error.message}`);
    process.exit(1);
  });
  server.listen(PORT, HOST, () => {
    const { address, port } = server.address();
    console.log(`The concept store is on http://${address === "127.0.0.1" ? "localhost" : address}:${port}`);
    console.log(`she has ${TOOLS.length} tools: ${TOOLS.map((one) => one.name).join(", ")}`);
    if (!process.env.NUANCE_API_KEY) console.log("NUANCE_API_KEY is not set: the page will load, but no session can start.");
    void handle.warm().then((floor) => {
      if (floor) console.log(`the floor has ${floor.pieces.length} pieces${floor.missing.length ? `; could not read ${floor.missing.join(", ")}` : ""}`);
    });
  });
}
