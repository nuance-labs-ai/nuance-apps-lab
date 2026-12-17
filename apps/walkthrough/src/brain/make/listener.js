/**
 * Where a made page is opened: a listener of its own for each started
 * project, on this computer alone (127.0.0.1), opened when this computer's
 * page asks (`POST /listener`), on a port kept in the project's mark so that
 * the page has the same origin, and the same memory in the browser, from one
 * call to the next.
 *
 * Any program on this computer can reach the port, so the files are served
 * under a path nobody can guess, chosen when the listener opens, and only to
 * a request that names the listener by its address, `127.0.0.1:<port>`.
 * Every answer there carries a `sandbox` policy that leaves the page no
 * origin at all, framed or in a tab of its own: no cookies, no storage, no
 * service worker, nothing it can share with another service of this
 * computer. No page is served at a host of its own under `localhost`: some
 * browsers let such a host set a cookie every `localhost` service then
 * receives, and a page with an origin can install a service worker that
 * answers for it from then on. A request for a service worker's script is
 * refused all the same. It answers `GET` and `HEAD` and nothing else, with the
 * project's listed files alone, by the reading rule (`../workspace.js`):
 * never a link, a key, a file git ignores or anything under a dotted
 * folder, and only while the folder is the one the mark names
 * (`marks.js`): one put in its place closes the listener. Every answer
 * carries a policy that lets the page load its own files and nothing else:
 * not the network, not this server, no form sent elsewhere, and no frame
 * but the board's. Each HTML page gets one script of the app's own
 * (`check.js`), which tells the board what drew.
 *
 * An earlier step is served beside the page, for Before, under
 * `.step/<n>/`: a dotted name, so that no file of the project can stand
 * there. It is read from the project's history (`git.js`), never from a
 * checkout and never written anywhere, for a step of the server's whose
 * commit is in the history, with the same rules, policy and script.
 *
 * Nothing in the project is run here: the browser that opens the page is the
 * only thing that runs it. A listener closes when the page lets go of it
 * (`close`), or when nobody has asked it anything and no tab follows the
 * project for a while; at most a few are open at once.
 */
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";

import { listable } from "../workspace.js";
import { checkScript } from "./check.js";
import { portFor } from "./start.js";

/** The address every listener of a made page is on. */
export const HOST = "127.0.0.1";
/** How long a listener nobody asks and no tab follows is kept. */
const IDLE_MS = 10 * 60_000;
/** The most listeners open at once: the one opened longest ago goes first. */
const OPEN_MAX = 4;
/** Where the check script is served: a dotted name, so no file of the project can stand there. */
const CHECK = ".walkthrough/check.js";
/** What a page with no origin of its own may still do: run its scripts and send its forms to itself. */
const OPAQUE = "sandbox allow-scripts allow-forms";
/** Where an earlier step is served: `.step/<n>/`, beside the page. */
export const STEP = ".step/";
const STEP_PATH = /^\.step\/([1-9][0-9]{0,5})\/(.+)$/;
/** The largest file served, as the reading rule reads one. */
const FILE_MAX = 400_000;
/** How many steps' lists of files the listener keeps read. */
const TREES_KEPT = 16;

/** What each kind of file is served as; anything else is plain text. */
const TYPES = Object.freeze({
  html: "text/html; charset=utf-8",
  htm: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  json: "application/json; charset=utf-8",
  svg: "image/svg+xml; charset=utf-8",
  csv: "text/csv; charset=utf-8",
  xml: "application/xml; charset=utf-8",
  webmanifest: "application/manifest+json; charset=utf-8",
});
const typeOf = (path) => TYPES[/\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase() ?? ""] ?? "text/plain; charset=utf-8";

/**
 * The policy every answer carries; on the address with no origin of the page's own (`opaque`), with the sandbox
 * that takes its origin away.
 *
 * @param {string[]} boards the origins that may frame the page: the server's own page
 * @param {{opaque?: boolean}} [how]
 */
export function policyFor(boards, { opaque = false } = {}) {
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "media-src 'self' data: blob:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    `frame-ancestors ${boards.join(" ")}`,
    ...(opaque ? [OPAQUE] : []),
  ].join("; ");
}

/** What may stand before a page's first tag, as a browser reads it: spaces, a comment, or a bogus comment (`<?…>`, `<!…>`). */
const BEFORE = /^(?:\s+|<!--(?:>|->|[\s\S]*?--!?>)|<\?[^>]*>|<!(?!doctype|--)[^>]*>)/i;

/**
 * An HTML page with the check script as the first thing a browser reads in it, before any script of its own: past
 * the spaces and comments before its first tag, and its doctype, so that the page keeps its mode. A browser puts
 * the script in the head it makes for it; the page's own `<html>` and `<head>` keep what they say. Nothing the page
 * writes later, a `<head>` in a comment among it, can move it.
 */
export function withCheck(html, src) {
  const tag = `<script src="${src}"></script>`;
  let at = html.startsWith("\uFEFF") ? 1 : 0;
  for (let before = BEFORE.exec(html.slice(at)); before; before = BEFORE.exec(html.slice(at))) at += before[0].length;
  const doctype = /^<!doctype[^>]*>/i.exec(html.slice(at));
  if (doctype) at += doctype[0].length;
  return html.slice(0, at) + tag + html.slice(at);
}

/**
 * @param {object} options
 * @param {() => number} options.serverPort the port of the server's own page, whose origins may frame and hear a
 *   made page
 * @param {ReturnType<import("./marks.js").createMarks>} options.marks where each project's port is kept
 * @param {() => Promise<number>} [options.port] a free port no other project's mark holds, for a page whose kept
 *   port another program took
 * @param {number} [options.idleMs]
 * @param {number} [options.openMax]
 * @param {() => number} [options.now]
 * @param {{error?: Function}} [options.log]
 */
export function createListeners({ serverPort, marks, port = () => portFor(marks), idleMs = IDLE_MS, openMax = OPEN_MAX, now = Date.now, log = console }) {
  /** @type {Map<string, {place: import("./site.js").Place, port: number, secret: string, server: import("node:http").Server, used: number, opened: number}>} */
  const open = new Map();
  const boards = () => [`http://localhost:${serverPort()}`, `http://${HOST}:${serverPort()}`];

  /** Answer one request of a made page's listener. */
  async function answer(entry, req, res) {
    // A page with no origin reads its own files as a stranger would: it is let read them, and nothing else is
    // told more than a stranger is (the path is the secret).
    const reach = { "access-control-allow-origin": "null" };
    const send = (status, body, headers = {}) => {
      res.writeHead(status, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "content-security-policy": policyFor(boards(), { opaque: true }), ...reach, ...headers });
      res.end(req.method === "HEAD" ? undefined : body);
    };
    entry.used = now();
    if (req.headers.host !== `${HOST}:${entry.port}`) return send(421, "This address is not this page's.");
    // A service worker would answer for the page from then on, under no policy of the listener's: none is served.
    if (req.headers["service-worker"] !== undefined) return send(404, "Not found.");
    if (req.method !== "GET" && req.method !== "HEAD") return send(405, "Only GET and HEAD.", { allow: "GET, HEAD" });
    const target = String(req.url ?? "");
    const prefix = `/${entry.secret}/`;
    if (!target.startsWith(prefix)) return send(404, "Not found.");
    let path;
    try {
      path = decodeURIComponent(target.slice(prefix.length).split("?")[0].split("#")[0]);
    } catch {
      return send(404, "Not found.");
    }
    if (path === "" || path.endsWith("/")) path += "index.html";
    if (path === CHECK) return send(200, checkScript(boards()), { "content-type": "text/javascript; charset=utf-8", ...reach });
    const stepped = STEP_PATH.exec(path);
    const own = stepped ? stepped[2] : path;
    if (own.split("/").some((part) => part === "" || part === "." || part === ".." || part.startsWith(".")) || own.includes("\\")) return send(404, "Not found.");
    // A folder put in the project's place is not served: the folder's numbers on each answer, its history too on a page.
    const html = typeOf(path).startsWith("text/html");
    if (!(await marks.verify(entry.place.mark, { history: html })).ok) {
      res.on("finish", () => void close(entry.place.mark.id));
      return send(410, "This page's project isn't the one started here any more.");
    }
    const text = stepped ? await fromStep(entry.place, Number(stepped[1]), own) : await live(entry.place, path);
    if (text === null) return send(404, "Not found.");
    const type = typeOf(path);
    const body = html ? withCheck(text, `${prefix}${CHECK}`) : text;
    const bytes = Buffer.from(body, "utf8");
    return send(200, bytes, { "content-type": type, "content-length": String(bytes.length), "referrer-policy": "no-referrer", ...reach });
  }

  /** A file of the project as it stands: one of its listed files, by the reading rule. */
  async function live(place, path) {
    const code = place.project?.code;
    const listed = code ? (await code.files()).some((file) => file.path === path) : false;
    return listed ? code.read(path) : null;
  }

  /** The files of the steps read lately, by project and commit: a commit's files never change. */
  const trees = new Map();

  /** The files of the step `commit` of `place`, read once while it is among the last few read. */
  function treeOf(place, commit) {
    const key = `${place.git.root}\0${commit}`;
    let tree = trees.get(key);
    if (!tree) {
      tree = place.git.tree(commit);
      tree.catch(() => trees.delete(key));
      if (trees.size >= TREES_KEPT) trees.delete(trees.keys().next().value);
    } else trees.delete(key);
    trees.set(key, tree);
    return tree;
  }

  /**
   * A file of step `n` as the history keeps it, or `null`: a step of the server's whose commit is in the history,
   * a plain file of it the reading rule lists, text with no NUL, 400,000 bytes at most.
   */
  async function fromStep(place, n, path) {
    if (!listable(path)) return null;
    const step = (await place.steps.list()).find((one) => one.n === n);
    if (!step || !(await place.git.log()).some((one) => one.commit === step.commit)) return null;
    const file = (await treeOf(place, step.commit)).find((one) => one.path === path);
    if (!file || file.size > FILE_MAX) return null;
    const bytes = await place.git.blob(file.blob);
    if (bytes.includes(0)) return null;
    return bytes.toString("utf8");
  }

  /** Listen at `port` on the loopback; 0 is a port the system gives. */
  function listenAt(entry, port) {
    return new Promise((resolve, reject) => {
      const server = createServer((req, res) => {
        answer(entry, req, res).catch((error) => {
          log?.error?.(`a made page's request failed: ${error instanceof Error ? error.message : String(error)}`);
          if (!res.headersSent) res.writeHead(500, { "cache-control": "no-store" });
          res.end();
        });
      });
      server.headersTimeout = 10_000;
      server.requestTimeout = 30_000;
      server.keepAliveTimeout = 5_000;
      server.maxConnections = 32;
      server.once("error", reject);
      // The address is written out where it binds, as every bind in this repository is: it is `HOST`.
      server.listen(port, "127.0.0.1", () => {
        server.off("error", reject);
        server.on("error", (error) => log?.error?.(`a made page's listener failed: ${error.message}`));
        resolve(server);
      });
    });
  }

  async function close(id) {
    const entry = open.get(id);
    if (!entry) return false;
    open.delete(id);
    await new Promise((done) => {
      entry.server.close(() => done());
      entry.server.closeAllConnections();
    });
    return true;
  }

  /** Close every listener nobody asked for a while, whose project no tab follows. */
  async function sweep() {
    for (const [id, entry] of [...open]) {
      if (now() - entry.used >= idleMs && !entry.place.bench.watched) await close(id);
    }
  }
  const watch = setInterval(() => void sweep(), 30_000);
  watch.unref?.();

  return {
    /**
     * The listener of a started project's made page, opened now or already open.
     *
     * @param {import("./site.js").Place} place
     * @returns {Promise<{origin: string, path: string, url: string, step: string}>} `url` on the loopback's number,
     *   where the page has no origin; `step` where an earlier step is served: append `<n>/`
     */
    async open(place) {
      const id = place.mark.id;
      let entry = open.get(id);
      if (!entry) {
        while (open.size >= openMax) {
          const oldest = [...open.entries()].sort((a, b) => a[1].opened - b[1].opened)[0];
          await close(oldest[0]);
        }
        entry = { place, port: 0, secret: randomBytes(24).toString("base64url"), server: null, used: now(), opened: now() };
        const kept = place.mark.port;
        try {
          entry.server = await listenAt(entry, kept);
        } catch (error) {
          // The kept port is another's now: this page listens on one no other project's mark holds, kept from now on.
          if (kept === 0 || error?.code !== "EADDRINUSE") throw error;
          entry.server = await listenAt(entry, await port());
        }
        entry.port = entry.server.address().port;
        if (entry.port !== kept) {
          await marks.port(id, entry.port);
          place.mark.port = entry.port;
        }
        open.set(id, entry);
      }
      entry.place = place;
      entry.used = now();
      const origin = `http://${HOST}:${entry.port}`;
      const path = `/${entry.secret}/`;
      return { origin, path, url: `${origin}${path}`, step: `${origin}${path}${STEP}` };
    },
    close,
    sweep,
    /** A tab let go of the project: a listener nobody follows closes once idle. */
    watched() {},
    /** Close every listener, as the server stops. */
    async closeAll() {
      clearInterval(watch);
      for (const id of [...open.keys()]) await close(id);
    },
    get size() {
      return open.size;
    },
  };
}
