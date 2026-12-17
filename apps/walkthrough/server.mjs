/**
 * Walkthrough's server.
 *
 * `POST /session` mints a Nuance Live session for the persona and opens the
 * brain's thread for it; a page that can show the project's map says so
 * there (`shows: {map: true}`), and its thread's model is given the map to
 * work with. `POST /think` runs one request through the brain and streams
 * its work back (`src/brain/route.js`). `GET /code` gives the page the files
 * being explained. `GET /map` gives it the project's map, and `POST /map`
 * has the brain draw it; one map is drawn at a time, whether the page asks
 * for it there or a question's model draws it. `/share` and the routes under
 * it are how a page of this computer shows its board on a phone or a tablet
 * (`src/brain/share.js`). The rest serves the built page.
 *
 * The server listens on this computer alone. While a page shows its board
 * on a phone or a tablet, a second listener stands on this computer's
 * address on the network, for that one sharing, and answers only what such
 * a device needs: its page, the way in, and to a device let in the board's
 * facts and the code and the map of the one project on that board.
 *
 * A request ends alone, at either listener: one that is cut short, or whose
 * handler fails, takes nothing else with it (`guarded`).
 *
 * The server explains its own project (`CODE_ROOT`, or this app's source),
 * and the folders on this computer that a page of this computer opens with
 * `POST /projects` (`src/brain/projects.js`). No project is in force: a
 * session, the code and the map each say which one they are for (`project`),
 * and one that says none is for the server's own.
 *
 * The code being explained is only ever read. What this server keeps (the
 * maps drawn of it, the projects opened, and the marks and steps of the
 * projects it started) goes under `data/`, beside this file, or in the
 * folder `DATA_ROOT` names.
 *
 * A project the person starts by their go-ahead in a call on the page for
 * something new is made in `MAKE_ROOT` (`~/Walkthrough`), and is the one
 * kind of project the model writes in: `POST /projects {start}`, the routes
 * under `/changes` and `/listener` (`src/brain/make/routes.js`). Its made
 * page is opened on a third listener of its own, on this computer alone.
 *
 * Both keys stay here: `NUANCE_API_KEY` mints, and the Anthropic SDK reads
 * `ANTHROPIC_API_KEY`. Without the second, the brain is a stand-in that says
 * so, and the page labels it.
 *
 * The session is minted with the token server's `mintSessionToken` rather
 * than its Nuance Live route: that route builds a `responses` delegation,
 * and here the persona hands its requests to the page itself (`client`).
 */
import { createServer } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  MintError,
  NUANCE_LIVE_INTERFACE,
  allowedOrigins,
  apiHostDefault,
  createRateLimit,
  mintSessionToken,
  originAllowed,
  originsForRequest,
  visitorKey,
} from "@nuance-app-library/token-server";
import { createDebugRoute } from "@nuance-app-library/token-server/debug";
import { createStaticRoute } from "@nuance-app-library/token-server/static";

import { createFable, hasCredentials } from "./src/brain/fable.js";
import { placesFrom } from "./src/brain/folder.js";
import { builtPage } from "./src/brain/built.js";
import { carriedBy, isLocal } from "./src/brain/local.js";
import { LOOPBACK, alone, reach } from "./src/brain/network.js";
import { NO_PROJECT, closedBy, createProjects } from "./src/brain/projects.js";
import { createDeviceRoute, createMapRoute, createProjectsRoute, createShareRoute, createThinkRoute, guarded } from "./src/brain/route.js";
import { callSecondsFrom } from "./src/brain/make/clock.js";
import { createGate, makeClosedBy } from "./src/brain/make/gate.js";
import { createListeners } from "./src/brain/make/listener.js";
import { createMarks } from "./src/brain/make/marks.js";
import { makeRootFrom } from "./src/brain/make/root.js";
import { factsFor } from "./src/brain/make/record.js";
import { createMakeRoutes } from "./src/brain/make/routes.js";
import { createStarter } from "./src/brain/make/start.js";
import { createStarted } from "./src/brain/make/started.js";
import { createGh } from "./src/brain/pr/gh.js";
import { createPulls, threadPulls } from "./src/brain/pr/pulls.js";
import { closedBy as prsClosedBy, findGh, rootFrom as prRootFrom } from "./src/brain/pr/root.js";
import { createPrRoutes } from "./src/brain/pr/routes.js";
import { createSharing, sharingClosedBy } from "./src/brain/share.js";
import { createStandIn } from "./src/brain/standin.js";
import { createThreads, showsFrom } from "./src/brain/threads.js";
import { builderPrompt, openingFor, welcomeBack } from "./src/make/prompt.js";
import { openingOf } from "./src/make/story.js";
import { openingNote, personaFor, voicePrompt } from "./src/prompt.js";

/** What a request to make on a project this server did not start is told. */
const NOT_STARTED = Object.freeze({ code: "not_started", error: "Only a project started here can be changed here." });

/** 8834 is this app's. */
const PORT = Number(process.env.PORT ?? 8834);
// `||`, not `??`: an empty HOST means unset, never every interface.
const HOST = process.env.HOST || "127.0.0.1";

/** What the session runs with, beside the persona's prompt. */
const SETUP = Object.freeze({
  // The persona hands each request to the page, which answers it with the brain.
  delegation: { type: "client" },
  // The persona may hang up after its goodbye.
  runtime_tools: { end_call: true },
  // A camera the person turns on is for the brain to look through, never the persona.
  video: { input: { camera: false } },
});

/** How long a making call may last at most, when `CALL_SECONDS` says (`make/clock.js`); `null`: as long as the runtime gives. */
const CALL_SECONDS = callSecondsFrom(process.env.CALL_SECONDS);

/**
 * Where this server keeps what it writes: `DATA_ROOT`, or `data/` inside this app's own source. It is no part of
 * the code the server explains.
 */
const DATA = process.env.DATA_ROOT || fileURLToPath(new URL("data", import.meta.url));

/**
 * Why this server explains its own project and no other, as it says so when it starts: `PROJECTS` says off, or
 * the server is deployed (`NODE_ENV=production`). `null` for a server that opens other projects.
 */
const CLOSED_BY = closedBy(process.env);

/**
 * The projects this server explains. Its own is `CODE_ROOT`, or this app's own source. The others are folders of
 * this computer, opened from the page: inside the home folder or a folder named in `PROJECT_ROOTS`, and none at
 * all on a server that is closed.
 */
const PLACES = placesFrom({ home: homedir(), roots: process.env.PROJECT_ROOTS });
const CODE = process.env.CODE_ROOT || fileURLToPath(new URL(".", import.meta.url));
/** Where projects are made (`MAKE_ROOT`, or `~/Walkthrough`), or why none may be made there. Nothing is made yet. */
const MAKE_ROOT = await makeRootFrom({ env: process.env.MAKE_ROOT, places: PLACES, data: DATA, code: CODE });
/**
 * Why this server reads no pull request (`PRS` not on, or the projects closed), as it says so when it starts; `null`
 * for one that does. And where it keeps its copies of them (`PR_ROOT`), or why it can keep none there.
 */
const PRS_CLOSED_BY = prsClosedBy(process.env);
const PR_ROOT = PRS_CLOSED_BY === null ? await prRootFrom({ env: process.env.PR_ROOT, places: PLACES, data: DATA, code: CODE, make: MAKE_ROOT.ok ? MAKE_ROOT.root : null }) : null;
/** The projects this server started: their marks in `DATA_ROOT/started.json`, and what it holds of each as it runs. */
const marks = createMarks({ data: DATA });
const started = createStarted({ marks, data: DATA });
const projects = createProjects({
  root: CODE,
  data: DATA,
  places: PLACES,
  closed: CLOSED_BY !== null,
  started,
  // Where pull requests are kept is no project, nor inside one, nor around one.
  held: PR_ROOT?.ok ? [PR_ROOT.root] : [],
});
/** gh, found once along this server's PATH, by its whole path. */
const GH_PATH = PRS_CLOSED_BY === null && PR_ROOT.ok ? findGh(process.env.PATH) : null;
/**
 * The pull requests this server opens: read through the person's own gh, kept in the store under `PR_ROOT`, fetched
 * from GitHub alone.
 */
const pulls = await createPulls({
  closed: PRS_CLOSED_BY,
  root: PR_ROOT,
  gh: GH_PATH ? createGh({ path: GH_PATH, home: homedir(), cwd: join(PR_ROOT.root, "gh") }) : null,
  origin: { protocol: "https", base: "https://github.com/" },
  home: homedir(),
  projects,
});
/** The code a request that names no project is for. */
const workspace = projects.own.code;

const brain = hasCredentials()
  ? createFable({
      model: process.env.BRAIN_MODEL || undefined,
      speed: process.env.BRAIN_SPEED || undefined,
      fallbacks: process.env.BRAIN_FALLBACKS !== "off",
      maxTokens: Number(process.env.BRAIN_MAX_TOKENS) || undefined,
      pulls,
    })
  : createStandIn();

const threads = createThreads({ workspace, maps: projects.own.maps });
/** Why this server starts nothing new, as it says so when it starts; `null` for one that does. */
const MAKE_CLOSED_BY = makeClosedBy(process.env) ?? (MAKE_ROOT.ok ? null : MAKE_ROOT.why);
/** Who may start a call on the page for something new (`GET /make`, and `POST /session` for `project: "pending"`). */
const making = createGate({ closed: MAKE_CLOSED_BY, live: () => brain.live });
const sessions = createRateLimit({ perWindow: 6, windowMs: 60_000 });
const asks = createRateLimit({ perWindow: 40, windowMs: 60_000 });
const openings = createRateLimit({ perWindow: 20, windowMs: 60_000 });
/**
 * Sharings begun by one visitor; and at a sharing's listener, tries at its code and everything asked, each
 * from one address, and the picks one device sends and the feeds it asks for.
 */
const sharings = createRateLimit({ perWindow: 12, windowMs: 60_000 });
const joins = createRateLimit({ perWindow: 10, windowMs: 60_000 });
const deviceAsks = createRateLimit({ perWindow: 600, windowMs: 60_000 });
const picks = createRateLimit({ perWindow: 60, windowMs: 60_000 });
const feeds = createRateLimit({ perWindow: 12, windowMs: 60_000 });
/**
 * The origin of this server's own page on the IPv6 loopback, which the shared list of local origins leaves out:
 * a server started with `HOST=::1` serves its page there. As with the list's own, a deployment has none.
 */
const loopback6 = (req) => (process.env.NODE_ENV === "production" ? [] : [`http://[::1]:${req.socket.localPort}`]);
/** A request that only reads: what a page with no origin of its own may still send. */
const reads = (req) => req.method === "GET" || req.method === "HEAD";
/**
 * Whether the request's origin may use this server. A page with no origin of its own (one opened from a file, a
 * frame another site has sandboxed) writes `Origin: null`: it may read what anyone may, and start, ask or change
 * nothing. A request with no Origin at all is no page's, and is answered as before.
 */
const mayAsk = (req) =>
  (req.headers.origin !== "null" || reads(req)) && originAllowed(req.headers.origin, new Set([...originsForRequest(() => allowedOrigins(), req), ...loopback6(req)]));

/** The project a request names in its address, for whoever sent it: `null` for one it may not have. */
const named = (req) => projects.named(new URL(req.url ?? "/", "http://localhost").searchParams.get("project"), carriedBy(req));

// A thread and the page's own drawing share their project's maps: one map is drawn at a time in a project, whether
// a question's model draws it or the page asks.
const think = createThinkRoute({
  threads,
  brain,
  mayAsk,
  take: (req, thread) => asks.take(visitorKey(req, thread)),
  // A making thread's turn may write on this computer: it is asked as a start is (`make/gate.js`).
  mayMake: (req) => making.refusal(carriedBy(req), { signed: true }),
});
// Drawing the map is a turn of the model like any other, so it counts against the same limit.
const map = createMapRoute({ mapsFor: async (req) => (await named(req))?.maps ?? null, brain, mayAsk, take: (req) => asks.take(visitorKey(req)) });
/** The listeners a started project's made page is opened on, on this computer alone; none on a server that makes nothing. */
const listeners = MAKE_CLOSED_BY === null ? createListeners({ serverPort: () => server.address().port, marks }) : null;
/** Starting a project at the person's go-ahead, its changes and steps, and its made page's listener. */
const makes = createMakeRoutes({
  listeners,
  gate: making,
  starter: createStarter({ root: MAKE_ROOT, marks }),
  started,
  projects,
  threads,
  mayAsk,
  shown: MAKE_ROOT.ok ? MAKE_ROOT.shown : "",
});
const opening = createProjectsRoute({ projects, mayAsk, take: (req) => openings.take(visitorKey(req)), start: makes.start });
/** Opening a pull request, and reading one opened: this computer's page's alone. */
const prRoutes = createPrRoutes({ pulls, projects, mayAsk, take: (req) => openings.take(visitorKey(req)) });
const debug = createDebugRoute({ name: "walkthrough" });
/** Where the build writes the pages. */
const PUBLIC = fileURLToPath(new URL("public", import.meta.url));
const serveStatic = createStaticRoute(PUBLIC);
/**
 * What the built page is sent with: it is drawn in no other site's frame. A page there could be led to a
 * project's address, and would ask for that project, with nobody looking at it. And no frame in it loads
 * anything but this server's and a made page's listener (on the loopback's number): a piece or a sketch is written into its frame (`srcdoc`), which no policy of the frame's own can
 * stop from leading the frame away, by a refresh or a script; the page's `frame-src` does, but to a made page.
 */
const UNFRAMED = Object.freeze({ "content-security-policy": "frame-ancestors 'self'; frame-src 'self' http://127.0.0.1:*", "x-frame-options": "SAMEORIGIN" });

function json(res, status, body, headers = {}) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers });
  res.end(JSON.stringify(body));
}

/**
 * A small JSON body, or `{}` for one that is missing, oversized or malformed. A request that is cut short
 * before its body is whole has none: the read rejects, and the request ends there (`guarded`).
 */
async function readSmall(req, max = 2_048) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) return {};
    chunks.push(chunk);
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Mint a session and open its thread. The page says who is asking, which
 * face it picked, the project it is on, the thread it had and what it can
 * show; the prompt, the delegation and the keys are this server's.
 */
async function session(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "use POST" });
  if (!mayAsk(req)) return json(res, 403, { error: "this origin may not start a session" });
  const body = await readSmall(req);
  // A call on the page for something new, or one that makes on a project this server started, is this
  // computer's own page's alone, on a server that makes things: it is refused before anything is counted or minted.
  const pending = body.project === "pending";
  const building = !pending && body.shows !== null && typeof body.shows === "object" && body.shows.make === true;
  const refused = pending || building ? making.refusal(carriedBy(req), { signed: true }) : null;
  if (refused) return json(res, 403, refused);
  // The thread reads its project's code for as long as it lasts, so a session for a project the request may not
  // have is never minted.
  const project = pending ? null : await projects.named(body.project, carriedBy(req));
  if (!pending && !project) return json(res, 404, NO_PROJECT);
  const mark = building && project.started ? await started.find(project.id) : null;
  if (building && !mark) return json(res, 409, NOT_STARTED);
  const endUserId = typeof body.endUserId === "string" ? body.endUserId : undefined;
  const taken = sessions.take(visitorKey(req, endUserId));
  if (!taken.allowed) {
    return json(res, 429, { error: "too many sessions requested; try again shortly" }, { "retry-after": String(taken.retryAfterSeconds) });
  }
  const persona = personaFor(body.persona);
  const place = building ? started.placeOf(mark, project) : null;
  // Her opening on a started project is made from its record and steps, as the call is minted.
  const welcome = place ? welcomeBack(persona.name, openingOf(await factsFor(place))) : null;
  // A thread of this computer's page on a project whose pull requests can be opened here is one of them, and so is her call.
  const pulled =
    pending || building ? null : threadPulls({ ready: await pulls.ready(project), local: isLocal(carriedBy(req), { signed: true }), pr: body.pr, opened: (n) => pulls.opened(project, n) !== null });
  try {
    const minted = await mintSessionToken({
      apiKey: process.env.NUANCE_API_KEY,
      personality: { system_prompt: pending || building ? builderPrompt(persona.name, { made: building }) : voicePrompt(persona.name, { pulls: pulled !== null }), persona_id: persona.id },
      endUserId,
      interface: NUANCE_LIVE_INTERFACE,
      interfaceSetup: SETUP,
    });
    for (const warning of minted.warnings) console.warn(`session token warning: ${warning}`);
    // A page that calls again with the same persona, on the same project and showing what it showed, keeps its
    // thread, so the model remembers the board.
    const thread = pending
      ? threads.make({ thread: body.thread, persona })
      : building
        ? threads.build({ thread: body.thread, persona, place })
        : threads.resume({
            thread: body.thread,
            persona,
            shows: showsFrom(body.shows),
            project,
            pulls: pulled,
          });
    return json(res, 200, {
      token: minted.token,
      expires_at: minted.expires_at,
      // A token is only good at the deployment that minted it, and the SDK defaults to production.
      host: apiHostDefault(),
      persona,
      opening: openingFor({ pending, building, name: persona.name, wanted: body.wanted, welcome }) ?? openingNote(persona.name, project.name),
      ...((pending || building) && CALL_SECONDS !== null ? { call_seconds: CALL_SECONDS } : {}),
      brain: { thread: thread.id, model: brain.model, label: brain.label, live: brain.live, shows: thread.shows, ...(pending || building ? { making: true } : {}) },
    });
  } catch (error) {
    if (error instanceof MintError) return json(res, error.status, { error: error.message });
    console.error("minting a session failed");
    return json(res, 500, { error: "this request could not be completed" });
  }
}

/** Names only: anything that can reach the port can read it. */
function health(req, res) {
  return json(res, 200, {
    ok: true,
    app: "walkthrough",
    brain: { model: brain.model, label: brain.label, live: brain.live },
    code: workspace.name,
    key: Boolean(process.env.NUANCE_API_KEY),
    threads: threads.size,
  });
}

/**
 * The code, for the page's own view of it: `GET /code` lists the files, and
 * `GET /code?path=…` is one file's text, of the project the request names
 * (`project=…`). The model reads the same files through its tools. A project
 * of more files than are listed says how many are left out (`more`), and
 * whether the counting stopped there too (`atLeast`).
 */
async function code(req, res) {
  if (req.method !== "GET") return json(res, 405, { error: "use GET" });
  if (!mayAsk(req)) return json(res, 403, { error: "this origin may not read the code" });
  const project = await named(req);
  if (!project) return json(res, 404, NO_PROJECT);
  const params = new URL(req.url ?? "/", "http://localhost").searchParams;
  // A pull request's code at Before or Now, while pull requests are read here; else the checkout, as ever.
  if (params.has("pr") && pulls.closed === null) return prRoutes.code(req, res, project, params);
  return answerCode(res, project, params.get("path"));
}

/** A project's files, or with `path` one file's text: what `GET /code` answers, to whoever may have the project. */
async function answerCode(res, project, path) {
  if (path === null) {
    const files = await project.code.files();
    const { more, atLeast } = await project.code.unlisted();
    // `own` says that the code is this app's own source.
    return json(res, 200, { name: project.name, own: project === projects.own && !process.env.CODE_ROOT, files, ...(more > 0 ? { more, ...(atLeast ? { atLeast } : {}) } : {}) });
  }
  const text = await project.code.read(path);
  if (text === null) return json(res, 404, { error: "there is no such file" });
  return json(res, 200, { path, text });
}

/**
 * Why this server shows its board on no phone or tablet, as it says so when it starts: `SHARE` says off, or the
 * server is deployed. `null` for one that does.
 */
const SHARE_CLOSED_BY = sharingClosedBy(process.env);
/** Whether a sharing is only tried on this computer: it then listens on the loopback, and nothing on the network. */
const SHARE_ALONE = SHARE_CLOSED_BY === null && String(process.env.SHARE_HOST ?? "").trim() === LOOPBACK;

/**
 * How long a connection of a sharing's listener may take nothing of what is written to it before it is dropped.
 * A connection is looked at when that long has passed since anything was written to it, and once more after as
 * long again when part of the last write had been taken: the drop comes between once and twice this.
 */
const UNTAKEN_MS = 45_000;

/**
 * The port the last sharing listened on, by the address it listened on. The next sharing on that address asks
 * for the same port, so that a phone's page left open from the one before finds the board at the address it
 * has.
 */
const lastPorts = new Map();

/**
 * The listener a sharing is served on: one address of this computer, and nothing on it but the device's
 * route, with the handheld's page as it is built when the sharing begins. Its port is one the system gives,
 * and from then on the port the last sharing on that address had, for as long as nothing else has taken it.
 * It takes few connections, and waits long for none. Where that page has not been built there is nothing to
 * serve, and no listener is opened.
 *
 * @param {string} address
 * @returns {Promise<{port: number, close: () => Promise<void>}|null>} `null` with no built page to serve
 */
async function listenOn(address) {
  const hand = await builtPage(PUBLIC, "hand.html");
  /** The sharing's listener answers this, and nothing else. */
  const device = createDeviceRoute({
    sharing,
    file: (path) => hand.get(path) ?? null,
    code: answerCode,
    takeJoin: (key) => joins.take(key),
    takeAsk: (key) => deviceAsks.take(key),
    takePick: (key) => picks.take(key),
    takeFeed: (key) => feeds.take(key),
  });
  if (!hand.has("/")) return null;
  /** One try at listening on a port of the address: 0 is a port the system gives. */
  const listenAt = (port) =>
    new Promise((done, fail) => {
      // A connection that sends no request is looked for every two seconds, not every thirty.
      const listener = createServer({ connectionsCheckingInterval: 2_000 }, guarded(device));
      listener.maxConnections = 64;
      listener.headersTimeout = 10_000;
      listener.requestTimeout = 30_000;
      listener.keepAliveTimeout = 5_000;
      // What is written to a connection is kept in memory until its device takes it. A feed that is read is
      // written to every five seconds, so only a connection whose device takes nothing is ever dropped for it.
      listener.setTimeout(UNTAKEN_MS);
      listener.once("error", fail);
      listener.listen(port, address, () => {
        listener.off("error", fail);
        listener.on("error", (error) => console.error(`the sharing's listener failed: ${error.message}`));
        const close = () =>
          new Promise((closed) => {
            listener.close(() => closed());
            // A feed is a connection that stays open: every one is dropped, so that nothing is left listening.
            listener.closeAllConnections();
          });
        lastPorts.set(address, listener.address().port);
        done({ port: listener.address().port, close });
      });
    });
  const kept = lastPorts.get(address) ?? 0;
  try {
    return await listenAt(kept);
  } catch (error) {
    // The port the last sharing had is another's by now: this one listens where the system puts it.
    if (kept === 0) throw error;
    return listenAt(0);
  }
}

const sharing = createSharing({ listen: listenOn, reach: SHARE_ALONE ? alone : () => reach(), closed: SHARE_CLOSED_BY });
const share = createShareRoute({ sharing, projects, mayAsk, take: (req) => sharings.take(visitorKey(req)) });

/** What the server's own listener answers: its routes, and to a GET of anything else the built page. */
async function answer(req, res) {
  const path = String(req.url ?? "").split("?")[0];
  if (path === "/session") return session(req, res);
  if (path === "/think") return think(req, res);
  if (path === "/code") return code(req, res);
  if (path === "/map") return map(req, res);
  if (path === "/projects") return opening(req, res);
  if (path === "/prs/ready" || path === "/prs/open" || path === "/pr" || path === "/pr/change") return prRoutes.handle(req, res);
  if (path === "/make") return making.handle(req, res, carriedBy(req));
  if (path === "/changes" || path === "/changes/events" || path === "/listener" || path === "/record") return makes.handle(req, res, carriedBy(req));
  if (path === "/share") return share(req, res);
  if (path.startsWith("/share/")) return share(req, res);
  if (path === "/debug") return debug(req, res);
  if (path === "/health") return health(req, res);
  if (req.method === "GET") {
    for (const [name, value] of Object.entries(UNFRAMED)) res.setHeader(name, value);
    return serveStatic(req, res);
  }
  return json(res, 405, { error: "method not allowed" });
}

// A change a server that died left open is kept as a step "Cut off", before anything else is asked.
if (MAKE_CLOSED_BY === null) await started.recover().catch((error) => console.error(`changes left open could not be kept: ${error.message}`));

const server = createServer(guarded(answer));

server.on("error", (error) => {
  console.error(`the server could not listen on ${HOST}:${PORT}: ${error.message}`);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  const { address, family, port } = server.address();
  // An IPv6 address stands in brackets in an address a browser takes.
  console.log(`Walkthrough is on http://${address === "127.0.0.1" ? "localhost" : family === "IPv6" ? `[${address}]` : address}:${port}`);
  console.log(`The code it explains is "${workspace.name}".`);
  if (CLOSED_BY === null) console.log("A page on this computer can open other folders of it as projects. PROJECTS=off closes that.");
  else console.log(`${CLOSED_BY}: the page opens no other project.`);
  if (MAKE_CLOSED_BY !== null) console.log(`${MAKE_CLOSED_BY}: the page for something new starts nothing.`);
  else if (!brain.live) console.log("With no model connected, the page for something new starts nothing.");
  if (MAKE_CLOSED_BY === null) console.log(`A project started here is made in ${MAKE_ROOT.shown}, and its page is opened on this computer alone.`);
  if (CALL_SECONDS !== null) console.log(`CALL_SECONDS is ${CALL_SECONDS}: the page ends a making call after ${CALL_SECONDS} seconds at most.`);
  if (SHARE_CLOSED_BY !== null) console.log(`${SHARE_CLOSED_BY}: the board is shown on no phone or tablet.`);
  else if (SHARE_ALONE) console.log(`SHARE_HOST is ${LOOPBACK}: a page on this computer can show its board to a browser on this computer, and to nothing on your network.`);
  else console.log("A page on this computer can show its board on a phone or a tablet on your network. SHARE=off closes that.");
  if (pulls.line) console.log(pulls.line);
  console.log(brain.live ? `The brain is ${brain.label} (${brain.model})${brain.speed === "fast" ? ", in fast mode" : ""}.` : "ANTHROPIC_API_KEY is not set: the brain is a stand-in that says so.");
  if (!process.env.NUANCE_API_KEY) console.log("NUANCE_API_KEY is not set: the page will load, but no session can start.");
});

export { server };
