/**
 * The assistant's token server: the phone asks it for one session token each
 * time Mira is called up, and it mints a Nuance Live session from what
 * `agent/` holds. The API key stays in this process; the phone never sees it
 * or writes her prompts.
 *
 * It listens on loopback, which the iOS Simulator shares. To reach it from an
 * iPhone, set HOST=0.0.0.0 together with ASSISTANT_APP_SECRET, which the app
 * then sends as `x-assistant-secret`; the server prints a connect link that
 * sets both in the app. Without a secret it refuses to listen beyond loopback.
 */
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { hostname } from "node:os";

import { createNuanceLiveSessionRoute } from "@nuance-app-library/token-server";

import { createApp, SESSION_ROUTE } from "./app.js";

const LOOPBACK = new Set(["127.0.0.1", "::1", "localhost"]);

/** The Mac's Bonjour name, which App Transport Security lets the app reach over plain HTTP. */
function bonjourName() {
  try {
    return execFileSync("scutil", ["--get", "LocalHostName"], { encoding: "utf8" }).trim();
  } catch {
    return hostname().replace(/\.local$/, "");
  }
}

const port = Number(process.env.PORT ?? 8842);
const host = process.env.HOST ?? "127.0.0.1";
const secret = process.env.ASSISTANT_APP_SECRET || undefined;

if (!LOOPBACK.has(host) && !secret) {
  console.error(`Refusing to listen on ${host} without ASSISTANT_APP_SECRET: anyone who reaches it could start sessions on your key.`);
  process.exit(1);
}

const app = createApp({ createRoute: createNuanceLiveSessionRoute, secret });
// How long each mint takes on this machine, to set against the phone's own "minted in".
const timed = (req, res) => {
  const asked = Date.now();
  res.on("finish", () => {
    if (req.url?.startsWith(SESSION_ROUTE)) console.log(`session minted in ${Date.now() - asked} ms (status ${res.statusCode})`);
  });
  return app(req, res);
};
createServer(timed).listen(port, host, () => {
  const key = process.env.NUANCE_API_KEY ? "set" : "MISSING";
  console.log(`Mira's token server is on http://${host}:${port}  (key ${key}${secret ? ", app secret on" : ""})`);
  if (!LOOPBACK.has(host)) {
    const local = `http://${bonjourName()}.local:${port}`;
    // The link carries the app secret: shown to a person at a terminal, never written into a service's log.
    if (!process.stdout.isTTY) {
      console.log(`Reachable as ${local}. Run it in a terminal to get the connect link.`);
      return;
    }
    const link = `ai.nuancelabs.assistant://connect?server=${encodeURIComponent(local)}&secret=${encodeURIComponent(secret)}`;
    console.log(`Open this on the iPhone (AirDrop it, or paste it into Safari) to point the app here:\n  ${link}`);
  }
});
