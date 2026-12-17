/**
 * A place for the page to post what it is seeing, so a developer can read it.
 *
 * **Not part of the token story**, and off unless you switch it on. It exists
 * because the interesting failures are in the browser and nobody is watching
 * the browser: a session where the agent loses track of what she asked for,
 * or plays with no sound, leaves no trace on the server at all.
 *
 * It is a developer tool, which is why it is off by default:
 *
 * - **It writes whatever the page sends to your log.** That is the point, and
 *   it is also why a public deployment should leave it off: a visitor's words
 *   and a tool's arguments end up in your log file.
 * - **Anyone who can reach it can write to your log.** The size cap and the
 *   origin check on the route in front of it are what keep that boring.
 *
 * Switch it on with `DEBUG=1` and watch stdout.
 *
 * **If the app carries private words, switch `redactText` on as well.** The
 * log then records that a `start_skill` call happened, under which id, and how
 * long it took, with every string in it written as `[private text]`.
 */
import { redactEntry } from "./redact.js";

/** The most this will read from one report. Enough for a tool call's arguments. */
const MAX_BODY = 64 * 1024;

/** Never let a token or a key reach a log, however it got into the page. */
const CREDENTIAL = /\b(st|nk)_[A-Za-z0-9_-]{6,}/g;

/**
 * Never let a picture reach a log either.
 *
 * The runtime sends a user's transcript fragment carrying a `data:image/jpeg`
 * frame from their camera. The page strips them, but this route accepts a
 * POST from anything that can reach it, so it does not take the page's word
 * for it. The size is kept: "a 42KB frame arrived" is what a debug log is
 * for.
 */
const DATA_URL = /data:([a-z]+)\/([a-z0-9.+-]+)?(;[a-z0-9-]+=[^;,]*)*(;base64)?,[^\s"']*/gi;

function describeDataUrl(url) {
  const [, type = "data", subtype = ""] = /data:([a-z]+)\/([a-z0-9.+-]+)?/i.exec(url) ?? [];
  const comma = url.indexOf(",");
  const body = comma === -1 ? "" : url.slice(comma + 1);
  const bytes = /;base64/i.test(url) ? Math.floor((body.length * 3) / 4) : body.length;
  return `[${subtype ? `${type} ${subtype}` : type} ${Math.max(1, Math.round(bytes / 1024))}KB]`;
}

function redact(value) {
  return String(value)
    .replace(CREDENTIAL, (match) => `${match.slice(0, 3)}…`)
    .replace(DATA_URL, (match) => describeDataUrl(match));
}

async function readBody(req) {
  return await new Promise((resolve) => {
    let text = "";
    let stopped = false;
    req.on("data", (chunk) => {
      if (stopped) return;
      text += chunk;
      if (text.length > MAX_BODY) {
        stopped = true;
        text = text.slice(0, MAX_BODY);
      }
    });
    req.on("end", () => resolve(text));
    req.on("error", () => resolve(""));
  });
}

/**
 * A `POST /debug` handler.
 *
 * @param {object} [options]
 * @param {boolean} [options.enabled] defaults to `DEBUG=1` in the environment.
 * @param {{log: Function}} [options.log] where reports go; defaults to the console.
 * @param {string} [options.name] a prefix, so two apps are told apart.
 * @param {boolean} [options.redactText] **for an app whose words are
 *   private.** Off by default. On, every string in a report that could be
 *   something somebody said is written to the log as `[private text]`, while
 *   the kind, the tool name, the ids, the numbers, the timings, the enum
 *   arguments and what the app answered with stay, so a run can still be read.
 *   The page should redact before it posts too, and this does not depend on it
 *   having done so: the route accepts a POST from anything that can reach it.
 * @param {string[]} [options.redactWords] argument fields of this app's own
 *   that hold a person's words. See `redact.js`.
 * @param {boolean} [options.redactResults] take the words out of what the app
 *   sent back as well, for an app that quotes the person in a result.
 */
export function createDebugRoute({
  enabled = process.env.DEBUG === "1",
  log = console,
  name = "app",
  redactText = false,
  redactWords = [],
  redactResults = false,
} = {}) {
  return async function debugRoute(req, res) {
    // 204 whether or not it is on, so a page need not care and a probe learns
    // nothing about whether a server is running with debugging enabled.
    const done = () => {
      res.writeHead(204);
      res.end();
    };

    if (req.method !== "POST") {
      res.writeHead(405, { allow: "POST" });
      res.end();
      return;
    }
    if (!enabled) return done();

    const body = await readBody(req);
    if (!body) return done();

    let report;
    try {
      report = JSON.parse(body);
    } catch {
      log.log?.(`[${name}] debug: unreadable report`);
      return done();
    }

    for (const entry of Array.isArray(report) ? report : [report]) {
      const at = typeof entry?.at === "number" ? `${(entry.at / 1000).toFixed(1)}s` : "—";
      const kind = String(entry?.kind ?? "event");
      const rest = { ...entry };
      delete rest.at;
      delete rest.kind;
      // The words go first, then the credentials and the pictures. Order
      // matters only in that redacting the words leaves less for the other two
      // to find; both still run, because `redactText` is off for most apps.
      const said = redactText
        ? redactEntry(rest, { words: redactWords, redactResults })
        : rest;
      log.log?.(`[${name}] ${at} ${kind} ${redact(JSON.stringify(said))}`);
    }
    return done();
  };
}
