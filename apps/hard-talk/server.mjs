/**
 * Rehearse's server: configuration only. It mints a Nuance Live session with
 * the two tools and a prompt built from the scenario and level the page
 * picked, at `/nuance-live-session`. The page sends two ids; both are looked up in the pack's own lists, and nothing
 * else the page sends reaches the prompt.
 */
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

import { PERSONA, pickRehearsal, systemPrompt, TOOLS } from "./src/tools/index.js";
import { NUANCE_LIVE_ROUTE, allowedOrigins, createNuanceLiveSessionRoute } from "@nuance-app-library/token-server";
import { createDebugRoute } from "@nuance-app-library/token-server/debug";
import { createStaticRoute } from "@nuance-app-library/token-server/static";

const PORT = Number(process.env.PORT ?? 8820);
const HOST = process.env.HOST || "127.0.0.1";
const ORIGINS = allowedOrigins();

/** The one session: the tools, the origins, and the prompt built per request. */
const session = {
  tools: [...TOOLS],
  origins: ORIGINS,
  // Hosted, a request with no Origin (or "null", from a sandboxed frame) is
  // refused too: only the named page may spend this key.
  requireOrigin: process.env.NODE_ENV === "production",
  personality: (req, body) => {
    const picked = pickRehearsal(body?.scenario, body?.level);
    if (!picked) throw new Error("unknown scenario or level");
    // Her face and voice are the persona's own; what she rehearses is the prompt's.
    return { persona_id: PERSONA.id, system_prompt: systemPrompt(picked) };
  },
};

const nuanceLive = createNuanceLiveSessionRoute(session);

const debug = createDebugRoute({ name: "hard-talk" });
const serveStatic = createStaticRoute(fileURLToPath(new URL("public", import.meta.url)));

function health(req, res) {
  res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(
    JSON.stringify({
      ok: true,
      tools: TOOLS.map((one) => one.name),
      routes: { "nuance-live": NUANCE_LIVE_ROUTE },
    }),
  );
}

const server = createServer(async (req, res) => {
  const route = String(req.url ?? "").split("?")[0];
  if (route === NUANCE_LIVE_ROUTE) return nuanceLive(req, res);
  if (route === "/debug") return debug(req, res);
  if (route === "/health") return health(req, res);
  if (req.method === "GET") return serveStatic(req, res);
  res.writeHead(405, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify({ error: "method not allowed" }));
});

server.on("error", (error) => {
  console.error(`the rehearsal server could not start: ${error?.message ?? error}`);
  process.exit(error?.code === "EADDRINUSE" ? 2 : 1);
});

server.listen(PORT, HOST, () => {
  const { port } = server.address();
  // Local origins for development only. A hosted build (NODE_ENV=production)
  // mints only for the origins NUANCE_ALLOWED_ORIGINS names.
  if (process.env.NODE_ENV !== "production") {
    ORIGINS.add(`http://localhost:${port}`);
    ORIGINS.add(`http://127.0.0.1:${port}`);
  }
  console.log(`Rehearse is on http://${HOST}:${port}`);
  if (!process.env.NUANCE_API_KEY) {
    console.log("NUANCE_API_KEY is not set: the page will load, but no session can start.");
  }
});
