/**
 * The page: starts and ends the call, and connects its parts. The call
 * (`call.js`) carries the persona; the stage (`stage.js`) is her column, and
 * the composer (`composer.js`) holds what the person types and attaches; the
 * transcript (`transcript.js`) keeps what was said, and the captions
 * (`captions.js`) show the newest of it; the desk (`desk.js`) turns each
 * hand-off into a question for the brain; the board shows the project, from
 * its map down to its code, and what comes back; the guide (`guide.js`) plays
 * a walkthrough in step with the persona's voice; the map's store (`map.js`)
 * keeps the page's copy of the project's map; pairing (`pair.js`) tells the
 * persona where the person went on the board, and keeps what she offered;
 * the notebook writes all of it down. All of it is about one project, the
 * one the page's address names (`project.js`). The board can be shown on a
 * phone or a tablet as well: what the page tells its board it says as facts
 * (`share/facts.js`), which are sent on while the board is shown
 * (`share/publish.js`, `share/showing.js`); the button and the sheet that
 * begin and end that are the board's (`board/hands.js`). At `/?new` the page is the
 * page for something new: the making side (`make/page.js`) has the Project
 * tab, and the call is one of making (`project: "pending"`).
 */
import { createAvatarMedia } from "@nuance-app-library/avatar-media";

import { createBoard } from "./board.js";
import { PAGE_MARK } from "./brain/local.js";
import { createHands, kindOf } from "./board/hands.js";
import { SHOWS, createCall, mint } from "./call.js";
import { createCaptions } from "./captions.js";
import { createComposer } from "./composer.js";
import { TOLD, createDesk } from "./desk.js";
import { covering, framed, framedAnswer, framedCall, quieted, silent } from "./make/frame.js";
import { droppedPath } from "./dropped.js";
import { asksToGoOn, createGuide } from "./guide.js";
import { asksFor, createLate } from "./late.js";
import { isNew } from "./make/address.js";
import { notebookOf } from "./make/build.js";
import { createNext, keep, take } from "./make/next.js";
import { createHeld } from "./make/held.js";
import { createOwed } from "./make/owed.js";
import { createMaker } from "./make/page.js";
import { boundOf, leftOf } from "./make/keeping.js";
import { createQuiet, fence, phoneOf, pickOf } from "./make/phone.js";
import { storyOf } from "./make/story.js";
import { createWanted } from "./make/wanted.js";
import { BUILD, NEXT, RECORD, WORDS as MAKE_WORDS, tellable } from "./make/words.js";
import { createMapStore } from "./map.js";
import { nameOf } from "./names.js";
import { createNotebook } from "./notebook.js";
import { createPair } from "./pair.js";
import { createPledge } from "./pledge.js";
import { lineFor, phraseOf, saysYes } from "./phrases.js";
import { createCard } from "./pr/card.js";
import { createOpened } from "./pr/opened.js";
import { createPulls } from "./pr/pulls.js";
import { pullRest, pullShowing, textsOf } from "./pr/stops.js";
import { DEV as PR_DEV, PR as PR_WORDS } from "./pr/words.js";
import { createProject, routeFor } from "./project.js";
import { connectProblem, ending, goneNotice, mediaProblem, mintProblem, offerNotice, offerQuestion, questionProblem, showingOver, shownNotice, waiting, walkNotice } from "./sentences.js";
import { facts, shared } from "./share/facts.js";
import { createPublisher } from "./share/publish.js";
import { createShowing } from "./share/showing.js";
import { createStage } from "./stage.js";
import { modelLabel, outcomeLine, plainLine, stepLine } from "./steps.js";
import { think } from "./think.js";
import { createTranscript } from "./transcript.js";

const $ = (id) => document.getElementById(id);
/** The persona's picture and voice: the call's media play in them, and the stage frames the picture. */
const video = $("video");
const audio = $("audio");

/**
 * What the page is in the middle of. `starting` is a start the person asked for that has no call yet; `call`
 * and `desk` live for one call, and so do `held`, a making call's run of covered hand-offs, and `owed`, its line owed and the news behind it; `thread` is the brain's memory across calls; `rest` is the state the page
 * goes back to when no call is on: `ended` once a call has been live here; `brain` is which model the server
 * has, once it has said.
 */
const now = { starting: null, call: null, desk: null, held: null, owed: null, pledge: null, late: null, thread: null, name: "Mira", stopMedia: () => {}, endsAt: 0, rest: "idle", brain: null, capSeconds: 0, cap: 0, capTimer: null };

/** With ?dev in the address, the page says what it does in the console, for scripts/play.mjs and for whoever is looking. */
const dev = new URLSearchParams(location.search).has("dev");
const log = (...parts) => dev && console.log("[walkthrough]", ...parts);

const callState = () => document.body.dataset.call;
/** The persona the page's sentences name: the one of the call that is on, else the one who is picked. */
const named = () => (now.call || now.starting ? now.name : stage.picked().name);
/** The model that does the thinking, as the page names it now; `""` while it names none. */
const modelName = () => (now.brain?.live ? now.brain.label : "");

// ───────────────────────────── the project ─────────────────────────────

/**
 * The project this page is for, as its address names it; with none named it is the server's own. What is
 * asked of the server for the project's code and map is asked through it, and so is a call.
 */
const project = createProject({ onChange: onProjects });

/** The making side for this page: its view is the Project tab, its state what stands there. */
const makeMaker = () =>
  createMaker({
    personaName: () => named(),
    // Every line the page gives her for words it took itself is framed: said as it stands, nothing added.
    call: () => framedCall(now.call),
    desk: () => now.desk,
    thread: () => now.thread,
    walking: () => Boolean(guide.playing || guide.paused),
    onCancel: () => work.task !== null && cancel(work.task),
    onChange(state) {
      board.noted();
      keptNext();
      // The view says on its own edge that a sketch is being made: the board's own strip stands aside meanwhile.
      $("board").dataset.sketching = String(Boolean(state.sketching || state.missed));
      sayMade();
    },
    onBuild: built,
    onProject(started) {
      // From the go-ahead on the page is the started project's: its address, the next call's thread, her line.
      project.adopt(started);
      stage.relabel(startedLines(started.name));
      // From the go-ahead on there is a project to show on a phone: its things, as cards.
      void showing.offered().then((open) => hands.offer(open));
    },
    opens: () => board.opensSheet(),
    onOpen: (control) => board.openSheet(control),
    // What was picked on the made page goes with the next thing said or typed: the typed box asks about it, by the
    // board's own name for it, with a chip that lets it go.
    onPick(pick) {
      composer.pick?.(pick && { kind: "thing", name: pick.name, clear: pick.clear });
      // The pick on the made page is the one pick on every screen: a phone's card lights with it, and lets go.
      if (maker) publisher.say(facts.pick(pickOf(maker.pending.state.pick)));
    },
  });

/** When the call that is on, or the last one, went live: a next line the call's end kept is that call's. */
let liveSince = null;

/**
 * A change the call's end cut off before anything of it was kept: its wish, which the server kept as next, is said
 * under her picture once the call is over.
 */
function keptNext() {
  const next = maker?.kept.facts?.next;
  const shown = Boolean(next?.ended) && callState() === "ended" && liveSince !== null && next.at >= liveSince && tellable(next.words);
  stage.status(shown ? RECORD.endedBefore(named(), next.words) : "", "notice", "kept-next");
}

/** What a phone was last told of the started project: told again only when it changes. */
let toldMade = "";
/** Tell a phone the started project as the board shows it now (`make/phone.js`): its things, their states, the work. */
function sayMade() {
  if (!maker) return;
  // The story so far crosses as the computer's Flow draws it, from the record the page last read.
  const record = maker.kept.facts;
  const made = phoneOf({ build: maker.build.state, who: named(), sent: maker.sent, story: record ? storyOf(record, { now: Date.now() }) : null });
  const key = JSON.stringify(made);
  if (key === toldMade) return;
  toldMade = key;
  publisher.say(facts.made(made));
}

/**
 * The making side, on the page for something new (`/?new`), and on a project this server started once the server
 * has said so: it acts on its own phrases before a hand-off. `null` on every other page.
 */
let maker = isNew(location.search) ? makeMaker() : null;

/** This tab's session storage, where words for the page for something new wait across its load; `null` where there is none. */
function tabStore() {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * On the page for something new, the person's words carried from the call that asked for it, taken once as the page
 * loads: the brief's first line, her opening and the call's first question. None on any other page.
 */
const wanted = createWanted(isNew(location.search) ? take(tabStore()) : "");

/** The words under her picture on a page where she builds. */
const MAKING_LINES = Object.freeze({ promise: MAKE_WORDS.promise, sentence: () => "", role: MAKE_WORDS.role, picker: MAKE_WORDS.picker });
/** The same on a project started here: what to change in it. */
const startedLines = (name) => Object.freeze({ ...MAKING_LINES, promise: (who) => MAKE_WORDS.promiseChange(who, name) });

/**
 * The build changed: the notebook keeps its block, and a build the call cut off is said under her picture once the
 * call has ended.
 *
 * @param {import("./make/build.js").State} state
 */
function built(state) {
  notebook.building?.(state.project ? notebookOf(state).map((line) => (line.how === "wrote" ? BUILD.wrote(line.thing) : line.how === "writing" ? BUILD.writingNow(line.thing) : BUILD.heldBefore(line.thing))) : [], state.project ? BUILD.notebook(state.project.name) : "");
  stage.status(state.phase === "cut" && callState() !== "live" ? RECORD.cutUnder(named()) : "", "notice", "cut");
  // While a build is at work its own edge says so, with Wait and Stop: the board's strip for the question stands aside.
  $("board").dataset.building = String(["starting", "building", "held"].includes(state.phase));
  sayMade();
}

/**
 * The server said which projects there are: the board is told, for the way to another, and says so once
 * when the project the address named is not shown; the browser's tab names the project the page is on.
 *
 * @param {import("./project.js").Listing} said
 */
function onProjects(said) {
  log(`projects ${said.open ? "open" : "closed"}: ${said.current.name}${said.missing ? ", in place of one that is gone" : ""}`);
  board.setProjects(said);
  // A project this server started is made here: its Project tab is the making view, from its Page down.
  if (!maker && !said.missing && said.current.started && project.id === said.current.id) {
    maker = makeMaker();
    // A map of its files read before the server said so goes from every phone.
    fenced.close();
    if (dev) window.walkthroughDev.make = maker;
    stage.relabel(startedLines(said.current.name));
    // A phone shows a project made here as its things' cards, its plan and its steps.
    void showing.offered().then((open) => hands.offer(open));
    board.setCover(maker.view);
    $("board").dataset.make = "true";
    maker.draw();
    void maker.load();
    void maker.open(said.current);
  } else if (!maker && !said.missing && project.id !== null) void readOnly();
  // The name in the making view's row opens the sheet once the server has said a project may be opened.
  maker?.draw();
  if (said.missing) board.notice?.("project", goneNotice(said.current.name, said.error), "caution");
  title();
}

/** The server's word on whether it makes things (`GET /make`), asked once by a page that explains; `null` if it cannot say. */
let makesAsked = null;
function makes() {
  makesAsked =
    makesAsked ??
    fetch("/make", { headers: { [PAGE_MARK.name]: PAGE_MARK.value } })
      .then((response) => response.json())
      .catch(() => null);
  return makesAsked;
}

/** A project only opened here says so, on a server that makes things: she changes only what she started. */
async function readOnly() {
  // A server that cannot say makes nothing: there is nothing to tell.
  const answer = await makes();
  if (answer?.open === true) board.notice?.("read-only", BUILD.readOnly(named()), "info");
}

// ───────────────────────────── the code ─────────────────────────────

/** Files the person dropped, by the path the model reads them by. */
const dropped = new Map();

/**
 * The project's code. `fetch` is the project's own (`project.fetch`), which names the project in the address
 * of each request: the routes here are the server's, with nothing added by hand.
 *
 * @param {typeof globalThis.fetch} fetch
 */
function codeThrough(fetch) {
  return {
    async list() {
      const response = await fetch("/code");
      if (!response.ok) throw new Error("the code could not be listed");
      const listed = await response.json();
      const own = [...dropped].map(([path, text]) => ({ path, bytes: text.length }));
      // A project of more files than the server lists says how many it leaves out.
      return { name: listed.name, own: listed.own, files: [...own, ...listed.files], more: listed.more > 0 ? listed.more : 0, atLeast: listed.atLeast === true };
    },
    /**
     * A file's text as it is on disk now: the server reads it afresh on every call, and so does the page.
     * `null` says the file is gone; a file that could not be fetched is a rejection, so the two are told apart.
     * A project the server no longer has is no news about the file: that, too, is a file that was not fetched.
     */
    async read(path) {
      if (dropped.has(path)) return dropped.get(path);
      const response = await fetch(`/code?path=${encodeURIComponent(path)}`);
      if (response.status === 404 && (await response.json().catch(() => null))?.code !== "no_project") return null;
      if (!response.ok) throw new Error(`${path} could not be read`);
      return (await response.json()).text;
    },
  };
}
const source = codeThrough(project.fetch);
/** On the page for something new there is no project yet: the board lists no files, and reads none. */
const NOTHING = Object.freeze({ list: async () => ({ name: MAKE_WORDS.tab, files: [] }), read: async () => null });

/**
 * A walkthrough keeps the text of each file it names, read when it arrives: its lit lines are then the lines the
 * model read, for as long as it is on the board, whatever becomes of the file.
 *
 * @param {import("./guide.js").Walk} walk
 */
async function keepTexts(walk) {
  // A stop on a part of the map names no file; a stop on a side of a pull request reads that side at the walk's head.
  walk.texts = await textsOf(walk, { checkout: (path) => source.read(path), side: (side, path, head) => opened.read(side, path, head) });
  // A board on a phone lights the lines the model read too, in the project's own files: a file the person
  // attached stays here (`facts.texts`). A walkthrough made again while its files were read has texts of its
  // own on the way.
  if (board.walk(walk.id) === walk) publisher.say(facts.texts(walk));
}

// ───────────────────────────── a pull request ─────────────────────────────

/**
 * The pull request the page has open changed: its card says so, over the board.
 *
 * @param {import("./pr/card.js").Shown} shown
 */
function onPull(shown) {
  prCard.draw(shown);
  const card = opened.card();
  board.changed(card);
  // A phone is told only that one is open: nothing of it crosses to it.
  board.pulled(Boolean(card), PR_WORDS.phone);
  // The changed files come in once the index is read, for the card that is still on the board.
  if (card) void opened.rows().then((rows) => opened.card() === card && board.changed(card, rows));
}

// ───────────────────────────── the map ─────────────────────────────

/** The map in force and how it stands, as the store last said. */
const charted = { map: null, standing: { drawn: false, current: true, making: false } };
/**
 * A drawing of the map that the page asked for: the run under way, with who draws it and how many parts are
 * named so far; and a press that waits for the questions to be done (`wanted`).
 */
const mapping = { run: null, by: "", parts: 0, wanted: null };

/** Whether the map is being drawn outside a question: by this page's own asking, or by another page's. */
const mapBusy = () => mapping.run !== null || Boolean(charted.standing.elsewhere);

/** Where the names of what the board shows are kept: the map in force, and the walkthroughs on the board. */
const known = () => ({ map: charted.map, walk: (id) => board.walk(id) });

/**
 * A stop on a part keeps the part's name beside it (`partName`), for wherever the stop is written without
 * the map: the name the map in force gives the part as the walkthrough arrives. A map that lacks the part is
 * asked for again first.
 *
 * @param {import("./guide.js").Walk} walk
 */
async function nameParts(walk) {
  const onParts = walk.stops.filter((stop) => typeof stop.path !== "string");
  const named = (id) => charted.map?.parts.find((part) => part.id === id)?.name;
  const write = () => {
    for (const stop of onParts) stop.partName = named(stop.part) ?? stop.partName ?? "";
  };
  write();
  if (onParts.every((stop) => named(stop.part) !== undefined)) return;
  await maps.load();
  write();
  board.named();
}

/**
 * Give the board the map in force and how it stands. `pending` is the page's own to add: a press for a
 * drawing is being kept until the questions are done.
 */
function chart(why) {
  board.setMap(charted.map, { ...charted.standing, pending: mapping.wanted !== null }, why);
  if (mapping.run !== null) return;
  // A drawing that another page asked for has no line of this page's own, and no button: the edge says that
  // one is under way, and the dot beside her picture is on, as for any work of the model's.
  board.drawing(charted.standing.elsewhere ? { line: "The map is being drawn…" } : null);
  stage.busy(Boolean(now.desk?.busy) || mapBusy());
}

/** The store's map changed, or how it stands: it was read from the server, a drawing landed, or one began or ended. */
function onMap(map, standing, why = "loaded") {
  charted.map = map;
  charted.standing = standing;
  // A drawing the server would not take sends no event: the standing says that nothing is being made here.
  if (mapping.run && (!standing.making || standing.elsewhere)) drawn();
  chart(why);
  // A map that a drawing put on the board is said once.
  if ((why === "drawn" || why === "redrawn") && map) board.say(outcomeLine({ type: "map", op: "done", map }));
}

/** The drawing the page asked for is over: its line goes, and the dot beside her picture with it. */
function drawn() {
  mapping.run = null;
  board.drawing(null);
  stage.busy(Boolean(now.desk?.busy) || mapBusy());
}

/**
 * Say on the board's edge that the page's own drawing is under way: who draws, and how many parts are named
 * so far, with the button that cancels it. The dot beside her picture is on while it runs: it is the model
 * working.
 *
 * @param {object|null} event the `map` event that says how far the drawing has come, when there is one
 */
function sayDrawing(event) {
  const far = mapping.parts > 0 ? ` ${mapping.parts} ${mapping.parts === 1 ? "part" : "parts"} so far` : "";
  const line = (event ? stepLine(event, mapping.by) : null) ?? `${mapping.by} is drawing the map…${far}`;
  board.drawing({ line, who: mapping.by, onCancel: () => mapping.run?.cancel() });
  stage.busy(true);
}

/** One event of a drawing the page asked for: its line on the board's edge, its block in the notebook, and its end. */
function onDrawing(event) {
  log(`map ${[event.type, event.op, event.code].filter(Boolean).join(" ")}`);
  notebook.drawing?.(event);
  // What the model reads for the map is lit on the map that stands, as what it reads for a question is.
  if (event.type === "tool" && event.state === "start" && typeof event.detail?.path === "string") board.reading?.(event.detail.path);
  if (event.type === "done" || event.type === "error") {
    board.reading?.(null);
    drawn();
    return chart();
  }
  // The line says the drawing and how far it has come; what the model reads on the way is the notebook's to say.
  if (event.type === "start") {
    mapping.by = event.live ? event.label : DEMO;
    sayDrawing(null);
  } else if (event.type === "map") {
    // The map is on the board, and the board has said so: the line goes now, so that it is not said after that.
    if (event.op === "done") return drawn();
    if (event.op === "draft" && Array.isArray(event.parts)) mapping.parts = event.parts.length;
    sayDrawing(event);
  }
}

/** Ask the server to draw the map, or with `redraw` to draw it again. */
function startDrawing(redraw) {
  mapping.wanted = null;
  mapping.by = modelName() || DEMO;
  mapping.parts = 0;
  mapping.run = maps.draw({ redraw });
  chart();
  sayDrawing(null);
}

/**
 * The person asked for the map to be drawn. While a question is at work or waiting the press is kept until the
 * questions are done: one drawing runs at a time, and a question's turn comes first. The board is told that
 * the press waits (`pending`), and the button that was pressed says so.
 *
 * @param {boolean} redraw
 */
function drawMap(redraw) {
  if (mapping.run) return;
  if (!now.desk?.busy) return void startDrawing(redraw);
  mapping.wanted = { redraw };
  chart();
}

/**
 * The questions are done. A press that waited for them is answered; and in a live call, with a model
 * connected, a project that has no drawn map yet gets one.
 */
function mapDue() {
  // A project started here has its plan for a map: its files are not drawn.
  if (maker || mapping.run || now.desk?.busy) return;
  if (mapping.wanted) return startDrawing(mapping.wanted.redraw);
  const { map, standing } = charted;
  // Only a call that has a desk has had a question end in it: a call that was staged asks for nothing.
  if (now.desk && callState() === "live" && modelName() !== "" && map && !standing.drawn && !standing.making) startDrawing(false);
}

// The map is the project's: the store asks for it through the project, as the code is asked for.
const maps = createMapStore({ fetch: project.fetch, onChange: onMap, onDrawing });

// ───────────────────────────── the board on a phone ─────────────────────────────

/**
 * What stands on the board, kept as facts from the moment the page loads, and sent on while the board is shown
 * on a phone or a tablet. It is made before the board: it has to hear every fact to know what stands.
 */
const publisher = createPublisher({ fetch: (route, init) => showing.fetch(route, init) });
/** What the board says, as a phone is told it: on a project started here, nothing of its map of files. */
const fenced = fence(publisher.say, () => maker !== null);

/** The showing of this page's board on a phone or a tablet: begun by a press in the sheet, and by nothing else. */
const showing = createShowing({
  body: project.body,
  onBegin() {
    log("the board is shown on a phone");
    // Where a phone that is let in opens: what this board has in front now.
    publisher.say(facts.front(board.front()));
    publisher.start();
  },
  onChange: (told) => hands.set(told),
  onDevice(op, device) {
    log(`a phone ${op}: ${device.name}`);
    if (op !== "joined") return;
    hands.joined(device);
    board.say(shownNotice(kindOf(device.name)));
  },
  onWrong: (left) => hands.wrong(left),
  onHearing: (hears) => hands.hearing(hears),
  onPick: (device, pick) => void pointed(pick),
  onEnd(why) {
    log(`the board is shown no more: ${why}`);
    publisher.stop();
    hands.over(why);
    // An end nobody here asked for is said once, where the board says its own news; the sheet keeps it to read.
    const said = showingOver(why);
    if (said) board.say(said);
  },
});

/** How many picks the page has seen, its own and a phone's: a phone's pick that is still being checked when another comes is dropped. */
let picks = 0;

/** Whether a file has the lines a pick names. */
async function within({ path, end }) {
  try {
    const text = await source.read(path);
    return typeof text === "string" && end <= text.split("\n").length;
  } catch {
    return false;
  }
}

/** Her one quiet line of a phone: a card picked there, told once a burst of picks has settled. */
const quiet = createQuiet({ live: () => (callState() === "live" ? now.call : null), tell: (line) => now.call?.tell.context(line) });

/**
 * What was pointed at on a phone, or let go there, is the person's pick here too: it takes no board, and goes
 * with their next question. A phone names what it points at by ids, a path and numbers, and may name what a
 * map drawn again or a board cleared since no longer has: the pick is held to what this page holds (a part or
 * a link of the map in force, a stop of a walkthrough on the board, lines that a listed file has) before it
 * reaches the board. One that is not is dropped, and the phones are told the pick as it stands.
 *
 * @param {import("./board/place.js").Pick|null} pick
 */
async function pointed(pick) {
  const mine = (picks += 1);
  // On a project started here the pick is the made page's, held by the making side: a card's thing, or none.
  if (maker?.build.state.project) {
    const taken = maker.point(pick);
    if (!taken.ok) return void publisher.say(facts.pickAgain(pickOf(maker.pending.state.pick)));
    // She is told, and says nothing for it: her say-back names it before anything starts.
    quiet.picked(taken.thing ?? null);
    return;
  }
  const held = pick === null || (board.holds(pick) && (pick.kind !== "lines" || (await within(pick))));
  if (mine !== picks) return;
  if (held) board.place.pick(pick, "hand");
  else publisher.say(facts.pickAgain(board.place.state().pick));
}

// ───────────────────────────── the parts ─────────────────────────────

const transcript = createTranscript();

/**
 * Whether the page itself is picking the walkthrough back up, after a spoken command that paused it: the
 * person asked for something else, so the walkthrough's tab is not brought to the front for it.
 */
let pickingUp = false;

const guide = createGuide({
  tell: {
    // The note for a stop begins with what the persona is to say of where the person went, when there is something to say.
    stop: (note, onRefused) => now.call?.tell.stop(`${pair.prefaceFor(guide.at + 1)}${note}`, onRefused),
    hush: () => now.call?.tell.hush(),
    context: (text) => now.call?.tell.context(text),
  },
  show: (walk, at) => board.showStop(walk, at, pickingUp),
  onChange: guided,
});
guide.setLive(false);

/** The stop of a pull request's walk the dev log last named. */
let loggedStop = "";

/** The guide changed what it is doing: the board draws it, and her column says where it is if the board cannot. */
function guided(state) {
  log(`guide ${state.phase}${state.walk ? ` at stop ${state.at + 1} of ${state.walk.stops.length}` : ""}`);
  // The dev log says which side of a pull request each stop lights, and its last stop, once a stop.
  const stop = state.walk?.stops[state.at];
  const named = stop && (stop.side || stop.kind === "close") ? `${state.walk.id}:${state.at}` : "";
  if (named && named !== loggedStop) log(PR_DEV.stop(state.at + 1, stop.kind === "close" ? "close" : stop.side));
  loggedStop = named;
  const was = board.playing?.();
  board.setGuide(state);
  pair.guided(state);
  const is = board.playing?.();
  // A stop the guide moved to by itself is new on the board.
  if (was && is && was.id === is.id && was.stop !== is.stop) news("board");
  // Who has the board, as the persona is to be told, changes with what she is doing: her walkthrough may now
  // play behind the tab the person is on, or have stopped playing there.
  moved();
}

/**
 * The pull requests of the page's project, as the server's routes give them: every request names the project the
 * page's requests name, with the page's mark.
 */
const pulls = createPulls({ route: (route) => routeFor(route, project.id), project: () => project.id });
let readyAsk = null;
let pullsReady = false;
/**
 * Whether the server reads pull requests for this project, asked as the page loads; the sheet draws the same answer.
 * A server not reached is asked again when the sheet opens or a call starts; one that answered, off included, is not.
 * `pullsReady` is that answer's word that they can be opened here, which a call's desk reads at each note.
 */
function readyNow() {
  if (maker) return Promise.resolve(null);
  readyAsk ??= pulls.asked().then((answer) => {
    if (!answer.reached) readyAsk = null;
    pullsReady = answer.ready?.ready === true;
    return answer.ready;
  });
  return readyAsk;
}
void readyNow();
/** The pull request the page has open, and its card over the board's pane. */
const prCard = createCard({ onOpen: (number) => void opened.open(number) });
const opened = createOpened({ pulls, project, onChange: onPull, log });

// What the page tells its board is said as facts too, for a board on a phone to be told the same.
const board = shared(createBoard({
  el: {
    board: $("board"), tabs: $("tabs"), surface: $("surface"), boardTools: $("board-tools"),
    versions: $("versions"), versionLabel: $("version-label"), older: $("older"), newer: $("newer"),
    mode: $("mode"), copy: $("copy"), save: $("save"), work: $("board-work"),
  },
  source: maker ? NOTHING : source,
  project,
  card: prCard.node,
  change: { file: (path) => opened.file(path), read: (side, path, head) => opened.read(side, path, head) },
  // The sheet's field opens a pull request of the project on the board: the page then goes to its address.
  pulls: maker
    ? null
    : {
        ready: () => readyNow(),
        open: (number) => pulls.open(number),
        opened: (number) => project.goPr(number),
      },
  personaName: () => now.name,
  modelName,
  // A map the board has up for a question's wait stays up for the question that waits its turn behind it.
  waiting: () => now.desk?.waiting ?? 0,
  onAsk(text) {
    const taken = ask(text, true);
    // Before a call the board's questions are examples: a press on one leads to the button that starts it.
    if (!taken) $("start").focus();
    return taken;
  },
  // What the person pointed at goes with their next question: the composer says so by the typed box, which
  // is where asking about it leads, by the name the page has for it. It is their one pick on every screen
  // that shows the board, whichever of them it was made on.
  onPick(pick) {
    composer.pick?.(pick && { ...nameOf(pick, known()), clear: () => board.place.pick(null) });
    picks += 1;
    publisher.say(facts.pick(pick));
  },
  onAskLines: () => $("words").focus(),
  onStop: (walk, at) => guide.go(at, walk),
  onTransport(what, walk) {
    if (what === "pause") return guide.pause();
    const at = guide.walk === walk ? guide.at : (walk.at ?? 0);
    const to = what === "next" ? at + 1 : what === "back" ? at - 1 : at;
    guide.go(Math.min(Math.max(to, 0), walk.stops.length - 1), walk);
  },
  onShown: () => showPane("board"),
  onMoved: moved,
  onDraw: maker ? null : (redraw) => (maker ? undefined : drawMap(redraw)),
  cover: maker?.view ?? null,
  fresh: { address: () => project.newAddress(), words: () => ({ name: MAKE_WORDS.fresh, note: MAKE_WORDS.freshNote(stage.picked().name) }), here: maker !== null },
  // What is being made gets a tab and waits there: the board does not take the screen for it, and says so on
  // the way back to it.
  onNews() {
    news("board");
    sayStop();
  },
  // A file over a drawing or a page is out of the window's hearing: the board passes on what it is told.
  onFileOver: () => composer.dragging?.(),
  onFileMissed: () => composer.problem?.("The file was not taken. Drop it again."),
}), fenced.say, { persona: () => now.name, model: modelName });

/**
 * The way to the board on a phone: the button, which stands in the page's bar or in the board's head, and its
 * sheet over the board. It is drawn once the server has said that this page may show its board.
 */
const hands = createHands({
  host: $("board"),
  head: document.querySelector(".board-head"),
  bar: document.querySelector(".bar"),
  personaName: () => named(),
  onShow: (how) => showing.begin(how),
  onAnother: () => showing.renew(),
  onWithdraw: () => showing.withdraw(),
  onRemove: (device) => showing.remove(device),
  onStop: () => showing.stop(),
});

const notebook = createNotebook({
  root: $("notebook"),
  empty: $("notebook-empty"),
  personaName: () => now.name,
  pickedName: () => stage.picked().name,
  modelName,
  onStop: cancel,
  onOpen: (id, kind) => board.open(id, kind),
  onAsk: (text) => void ask(text, true),
  onMap: () => board.showMap(),
});

/**
 * What the board shows, who has it, or which tab is in front changed: the persona's side is told where the
 * place rests, and her column says where she is when the board does not.
 */
function moved() {
  // A file of the open pull request reaches her with no name: its path is the author's text.
  pair.moved(pullRest(board.rests(), { open: opened.card() !== null, rows: opened.rowsNow() }), board.taken());
  sayStop();
  // Where a phone that is let in opens, while she has no walkthrough in hand.
  publisher.say(facts.front(board.front()));
}

/** Whether the board or the notebook holds something of an earlier call, for a new call to pick up or to clear. */
const kept = () => board.titles().length > 0 || transcript.all().length > 0;

const composer = createComposer({
  el: {
    say: $("say"), words: $("words"), send: $("send"), attach: $("attach"), files: $("files"),
    tray: $("tray"), problem: $("tray-problem"), self: $("self"), selfNote: $("self-note"),
    depth: $("depth"), effort: $("effort"), drop: $("drop"),
  },
  page: window,
  personaName: () => stage.picked().name,
  modelName,
  onAsk: ask,
  onAdded(attachments) {
    for (const attachment of attachments) {
      if (attachment.kind === "text") dropped.set(droppedPath(attachment.name), attachment.text);
    }
    void board.refresh();
    now.call?.tell.dropped(attachments.map((attachment) => attachment.name));
  },
  // The sheet a file is dropped on lies over the board, so the board comes to the front for it.
  onDragIn: () => showPane("board"),
});

const stage = createStage({
  el: {
    frame: $("frame"), video, still: $("still"), introLine: $("intro-line"), sentence: $("intro-sentence"), status: $("status"),
    notices: $("notices"), caption: $("caption"), past: $("caption-past"), heard: $("heard-words"),
    picker: document.querySelector(".faces"), pickerBox: $("picker"), pickerLabel: $("picker-label"),
    start: $("start"), end: $("end"), note: $("start-note"), clock: $("clock"),
    brain: $("brain"), brainRole: $("brain-role"), brainName: $("brain-name"), brainWork: $("brain-work"),
    mic: $("mic"), camera: $("camera"),
  },
  personaName: () => now.name,
  kept,
  camera: composer.camera,
  microphone() {
    // The call's own handle on the person throws while the call is not connected.
    try {
      return now.call?.conversation.user ?? null;
    } catch {
      return null;
    }
  },
  endsAt: () => (now.call ? now.endsAt : 0),
  onStart: start,
  onEnd: hangUp,
  onPick: renamed,
  ...(maker ? { lines: MAKING_LINES } : {}),
});

const media = createAvatarMedia({
  getAvatar: () => now.call?.conversation.avatar,
  video,
  audio,
  // A call that has waited its whole time in the queue is told as a wait: nothing of hers was due yet.
  onMissing: (missing) =>
    stage.status(callState() === "live" ? mediaProblem(missing, now.name) : `${now.name} still isn't here. Cancel, then try again.`, "failed", "media"),
});

const captions = createCaptions({ onChange: stage.caption });

const pair = createPair({
  // Under the making view's cover she is told nothing of the place beneath it, and offered no walkthrough of it.
  tell: {
    context: (text) => (maker ? undefined : now.call?.tell.context(text)),
    offer: (text, onRefused) => (maker ? undefined : now.call?.tell.offer(text, onRefused)),
  },
  named: (showing) => nameOf(showing, known()),
  busy: () => Boolean(now.desk?.busy),
  // What she offers can be pressed: while an offer is open it stands under her picture, with the button that takes it.
  onOffer(offer) {
    if (!offer) return stage.status("", "notice", "offer");
    stage.status(offerNotice({ name: now.name, subject: offer.named }), "notice", "offer", {
      label: "Walk me through it",
      // The press asks for what she offered, as the welcome's questions ask themselves.
      onPress() {
        pair.close();
        ask(offerQuestion(offer.named), true, { showing: offer.subject });
      },
    });
  },
});

/** What stands under her picture for something new, as last drawn: drawn again only when it changes. */
let nextShown = "";
/**
 * Something new asked for in a call that explains (`make/next.js`): the page keeps the words, gives her its lines,
 * and on "start it now" or the press ends the call and loads the page for something new with them. On a page that
 * makes (`maker`) the words are the model's, and this is not asked.
 */
const next = createNext({
  // Her lines for something new are the page's, framed as the making side's are.
  tell: () => framedCall(now.call)?.tell ?? null,
  spend: (words) => transcript.aside(words),
  notice(shown) {
    const key = shown ? JSON.stringify(shown) : "";
    if (key === nextShown) return;
    // The press's words change as the call ends: the notice is drawn afresh for them.
    stage.status("", "notice", "next");
    nextShown = key;
    if (shown) stage.status(NEXT.notice(shown.words), "notice", "next", { label: shown.live ? NEXT.press : NEXT.pressAfter, under: true, onPress: () => next.press() });
  },
  leave(words) {
    // The words cross the load in this tab alone, never in the address; a call that is on ends first.
    keep(tabStore(), words);
    void hangUp();
    location.assign(project.newAddress());
  },
});

/** Whether the question being sent now was asked by a press (a suggested question, Ask again), not typed. */
let pressed = false;

transcript.onChange((line) => {
  // A question asked by a press is the person's own words to the notebook, with nothing typed.
  notebook.line(pressed && line.typed ? { ...line, typed: false } : line);
  captions.line(line);
});

/** The words of the call, as the session's events carry them: the transcript writes them down, and the captions show the newest. */
function heard(event) {
  transcript.hear(event);
  captions.hear(event);
}

// ───────────────────────────── the model ─────────────────────────────

/** Who is at work when no model is connected, as the page names it. */
const DEMO = "The demo";

/**
 * Which model does the thinking, as the server said. The line beside her picture says it, and the board says
 * what follows from there being none.
 */
function showBrain(brain) {
  if (!brain.live && now.brain?.live !== false) console.info("[walkthrough] No model is connected. Whoever runs the page needs to add an Anthropic key.");
  now.brain = brain;
  stage.showBrain(brain);
  stage.status("", "caution", "model");
  renamed();
}

/**
 * The persona who is picked, or the model the page names, changed: the parts that write either name write it
 * again, and with no model connected the board says what the answers are, for as long as that is so.
 */
function renamed() {
  composer.named();
  notebook.named?.();
  board.named();
  const none = now.brain !== null && !now.brain.live;
  // On the page for something new the Page itself says why nothing can be made with no model.
  board.notice?.("model", none && !maker ? `No model is connected to this page, so ${named()} plays a fixed demo: nothing is read or explained.` : null, "caution");
}

/**
 * The question the model is working on: who is answering it, as the page names them; the sentence for its
 * newest step, and the same with nothing of what the step works on (`plain`), which is what a phone that
 * shows the board is told; what the board was last given to say, which is that sentence unless a question
 * that waits behind it has just been asked; and how many files went with it.
 */
const work = { task: null, by: "", line: "", plain: "", said: "", files: 0 };
/** The questions that put something on the board, until each ends. */
const shown = new Set();
/** Whether an answer reached the board while the browser's tab was out of sight. */
let unseen = false;
/** The questions the person cancelled, by id, until each ends: the notebook says who stopped a question. */
const cancelled = new Set();

/** The person cancelled question `id`, from its block in the notebook or from the board's top edge. */
function cancel(id) {
  // A question that carries the build is stopped as Stop on the build's edge stops it.
  if (maker?.stops(id)) return;
  cancelled.add(id);
  now.desk?.stop(id);
}

/** The walkthrough each question made or moved, to be played once the persona has the question's answer. */
const toPlay = new Map();
/** What each question is still making for the board, by the question's id: the call that makes it, and whether it is a walkthrough. */
const making = new Map();
/** What the person had pointed at when the newest question read the board: it goes with that question. */
let sent = null;
/** The pick the question at work took with it: it comes back if the question ends without an answer. */
let carried = null;

/** Says on the board what the model is doing for the question at work, and why one got no answer. */
function sayWork(task, event, failure) {
  // A sentence goes to the board with the name it starts with and the Cancel of the question it is about, and
  // never twice in a row: the board reads each one out.
  const say = (line, id, plain = line) => {
    if (line === work.said) return;
    work.said = line;
    board.work?.({ line, plain, who: work.by, onCancel: () => cancel(id), waiting: id !== work.task });
  };
  // A step that leaves the sentence for the question at work as it was is not news: what was said since,
  // to a question that waits, stays up.
  const working = (line, plain = line) => {
    if (line === work.line) return;
    work.line = line;
    work.plain = plain;
    say(line, work.task, plain);
  };
  /** The sentence before the first step is known. */
  const onIt = (live) => (live ? `${work.by} is on it…` : "A demo answer is on its way…");
  if (event.type === "queued") {
    // A new question: what was said about the last one, and about how this call began, is over.
    board.notice?.("question", null);
    stage.status("", "notice", "thread");
    if (work.task !== null) say("Your question is next.", task.id);
  } else if (event.type === "started") {
    work.task = task.id;
    work.by = modelName() || DEMO;
    work.line = "";
    work.plain = "";
    work.said = "";
    work.files = event.attached?.files.length ?? 0;
    working(onIt(modelName() !== ""));
  } else if (event.type === "ended") {
    if (work.task === task.id) {
      work.task = null;
      board.work?.(null);
    } else if (work.task !== null) say(work.line, work.task, work.plain);
    if (failure) {
      board.notice?.("question", failure, "caution");
      // The notebook holds the same sentence with the way to ask again.
      news("notebook");
    }
  } else if (work.task === task.id) {
    if (event.type === "start") {
      // The server says who answers.
      work.by = event.live ? event.label : DEMO;
      working(stepLine(event, work.by) ?? onIt(event.live));
    } else if (event.type === "fallback") {
      // A model that declines hands the question to another, which the page names by its name, never by its id.
      work.by = modelLabel(event.to) || "Another Claude model";
    } else {
      const line = stepLine(event, work.by);
      // What the model reads and looks for is this screen's to say: a phone is told the step without it.
      if (line) working(line, plainLine(event, work.by) ?? line);
    }
  }
}

/**
 * The file a step of a question's reads, for the rings on the map: its path as a step begins that reads one,
 * and `""` as one begins that reads none (a search, an answer or a map that is being written).
 *
 * @param {object} event one event of the model's work on a question
 * @returns {string|undefined} `undefined` for an event that begins no step
 */
function fileRead(event) {
  if (event.type === "tool" && event.state === "start") return typeof event.detail?.path === "string" ? event.detail.path : "";
  return ["walk", "board", "map"].includes(event.type) && event.op === "open" ? "" : undefined;
}

/** A question changed: the notebook writes it down, the board draws what it made and says what the model is doing. */
function onTask(task, event) {
  if (!["thinking", "sources"].includes(event.type) && event.op !== "draft") {
    log(`task ${task.id} ${[event.type, event.op, event.state, event.name, event.code, event.line].filter(Boolean).join(" ")}`);
  }
  const mine = work.task === task.id;
  const failure =
    event.type === "ended" && !event.ok
      ? questionProblem({ code: event.code, status: event.status ?? 0, message: event.message, files: mine ? work.files : 0 }, (mine && work.by) || DEMO)
      : null;
  // Beside the desk's own account of an ending, the notebook is given the page's: its sentence for a question
  // that failed, and whether the person cancelled the question here.
  const byPerson = event.type === "ended" && cancelled.delete(task.id);
  // A question the build held or stopped is the build's to name.
  const as = (event.type === "ended" || event.type === "done") && maker ? maker.endedAs(task) : null;
  notebook.task(task, event.type === "ended" ? { ...event, ...(failure ? { line: failure } : {}), cancelled: byPerson, as } : as ? { ...event, as } : event);
  // A question that takes the persona up on what she offered carries the offer's subject in place of what the
  // board shows. When that is the very thing the person had pointed at, it went with the question as well.
  if (event.type === "started" && !sent && task.about && JSON.stringify(task.about) === JSON.stringify(board.showing())) sent = board.place.state().pick;
  if (event.type === "started" && sent) {
    // What the person pointed at goes with one question, as attached files do: the board lets it go, and it
    // comes back if the question ends without an answer.
    carried = { task: task.id, pick: sent };
    sent = null;
    board.place.pick(null, "page");
  }
  // Her partner's opening of a pull request, from its start to its card.
  opened.take(event);
  // The store reads a question's stream for the map's making inside it, and for how the question ended. A map
  // that lands there comes forward as a finished piece does.
  maps.take(event);
  // A question the page stopped, or whose answer broke off, ends with no word from its stream: the desk's own
  // account of the end tells the store that the question at work is drawing nothing any more.
  if (event.type === "ended" && !event.ok && mine) maps.take({ type: "error", code: event.code });
  if (event.type === "map" && event.op === "done") {
    shown.add(task.id);
    board.showMap();
  }
  // On the page for something new what the model puts up is the making view's: its sketch is no piece's tab.
  const madeHere = maker !== null && maker.take(event, task);
  if (!madeHere && (event.type === "board" || event.type === "walk")) {
    board.handle(event);
    const calls = making.get(task.id) ?? new Map();
    if (event.op === "open") calls.set(event.call, event.type);
    else if (event.op === "done" || event.op === "failed") calls.delete(event.call);
    making.set(task.id, calls);
    if (event.op === "done" || event.op === "go") shown.add(task.id);
    if (event.type === "walk" && event.op === "done") {
      toPlay.set(task.id, { walk: board.walk(event.id), from: 0 });
      void keepTexts(board.walk(event.id));
      void nameParts(board.walk(event.id));
    }
    if (event.type === "walk" && event.op === "go" && board.walk(event.id)) toPlay.set(task.id, { walk: board.walk(event.id), from: event.stop - 1 });
  }
  // The line the persona is given to say before the stops: the guide tells it from the first stop's explanation.
  if (event.type === "say" && toPlay.has(task.id)) toPlay.get(task.id).line = event.line;
  if (event.type === "ended") {
    const play = toPlay.get(task.id);
    toPlay.delete(task.id);
    if (!event.ok) maker?.dropped(byPerson);
    maker?.ended(task, event);
    wanted.ended(task, event.ok);
    if (event.ok && play) guide.begin(play.walk, play.from, play.line ?? "");
    // What a question was still making when it ended without an answer will never be finished: the board drops it.
    for (const [call, type] of making.get(task.id) ?? []) if (!event.ok) board.handle({ type, op: "failed", call, cancelled: byPerson });
    making.delete(task.id);
    if (carried?.task === task.id) {
      if (!event.ok) board.place.pick(carried.pick, "page");
      carried = null;
    }
    // The desk still counts this question while it reports its end: the map's turn is looked at once it has gone.
    setTimeout(mapDue, 0);
    if (shown.delete(task.id) && event.ok && document.hidden) {
      unseen = true;
      title();
    }
  }
  // What the model reads is lit on the map as it reads it, and let go when the question ends. The board is
  // told that the read is a question's: for one it may bring the map to the front while the wait lasts. A
  // step that reads no file (a search, an answer that is being written) is told as that: no part is then
  // being read, and the parts read so far keep their faint ring.
  const reads = fileRead(event);
  if (reads !== undefined) board.reading?.(reads, "question");
  else if (event.type === "ended" && mine) board.reading?.(null);
  sayWork(task, event, failure);
  // The desk still counts a question while it reports its end. A question that ends while it waits leaves
  // the one at work where it was.
  const working = Boolean(now.desk?.busy) && !(event.type === "ended" && work.task === null);
  // The dot beside her picture is on while the model works, on a question or on the map.
  stage.busy(working || mapBusy());
  board.busy(working);
}

/**
 * Do what a phrase asks of the board (`phrases.js`): go to an altitude, hand the board back, or take it.
 *
 * @param {import("./phrases.js").Phrase} phrase
 * @returns {string} the line the persona is given for it
 */
function act(phrase) {
  // On the page for something new the altitudes are the making view's positions.
  if (maker && phrase.do === "altitude") return maker.turn(phrase.to);
  let turned = false;
  if (phrase.do === "altitude") {
    // The altitude is the person's lens: the board goes on following her, seen from where the phrase put it.
    turned = board.place.turn(phrase.to, "person");
  } else if (phrase.do === "handBack") {
    // From another tab, the walkthrough she has in hand is the one meant: it comes to the front, as Follow brings it.
    const hers = board.behind();
    if (hers) board.follow(hers.id);
    else board.place.handBack();
  } else board.place.take();
  // What the person says of the board they say of every board they have: the one on a phone does the same.
  publisher.say(facts.move(phrase));
  const stop = board.walking();
  // A walkthrough she has in hand behind another tab is one to drive too: there the person has the board already.
  return lineFor(phrase, { altitude: board.place.state().altitude, moved: turned, walking: stop > 0 || board.behind() !== null, stop });
}

/**
 * A hand-off the page answers without the model. A request to move the
 * board ("show me the map", "you drive") is the page's to do, and the persona
 * is given the line for it. While a walkthrough plays, a hand-off with no new
 * words, or with "go on", is the persona asking for the stop it is on: it
 * gets that stop's words, once. While one is paused, "go on" needs no
 * thinking: the page picks it back up. A bare yes to an offer the persona
 * asked is none of these: it is a question about what she offered, and goes
 * to the model with that as what the board shows.
 *
 * @returns {boolean|{showing: object|null}} `true` when the page answered; what the question is about, for
 *   one that takes the persona up on what she offered
 */
function own(said, delegation) {
  const last = said.at(-1) ?? "";
  // On the page for something new its own phrases come first: a number, a card, "you decide", "build it".
  if (maker?.own(said, delegation)) return true;
  // In a call that explains, something new asked for, and "start it now" while the offer stands, are the page's.
  if (!maker && next.own(said, delegation)) return true;
  const phrase = phraseOf(last);
  if (phrase) {
    // A spoken phrase is a command, not a turn: a walkthrough that speaking it paused carries on by itself.
    const cut = pair.cutIn();
    // On a making call the line is the page's for words it took itself: framed, as every such line is.
    now.call.tell.result([delegation], maker ? framed(act(phrase)) : act(phrase));
    if (cut) {
      // The board stays where the command put it: a walkthrough behind another tab carries on there.
      pickingUp = true;
      try {
        guide.resume();
      } finally {
        pickingUp = false;
      }
    }
    return true;
  }
  const offer = pair.accept(last);
  if (offer) return { showing: offer.subject };
  if (!guide.walk) return false;
  if (guide.playing && (said.length === 0 || asksToGoOn(last))) {
    // Before the first stop has been asked for, its words are the answer; after, the persona already has them.
    now.call.tell.result([delegation], guide.take() ? guide.walk.stops[guide.at].say : TOLD.covered);
    // "Go on" asks her to carry on, so the board follows her again. A bare yes is an acknowledgement: the
    // board stays where the person put it.
    if (said.length > 0 && !saysYes(last)) board.follow(guide.walk.id);
    return true;
  }
  if (guide.paused && asksToGoOn(last)) {
    now.call.tell.result([delegation], "Picking the walkthrough back up.");
    board.follow(guide.walk.id);
    guide.resume();
    return true;
  }
  return false;
}

/** A call's teller for its desk: a line told long after its hand-off is asked for as a reply too (`late.js`). */
const lately = (tell) =>
  now.late.teller(
    tell,
    (line) => asksFor({ making: maker !== null, pulls: pullsReady, line }),
    (ms) => log(`the answer came ${Math.round(ms / 100) / 10} s after its hand-off: her reply asked for`),
  );

/**
 * The desk of one call: each hand-off and each question from the page becomes a request for the brain, with
 * what the person attached and what the board shows, and the persona hears through `tell` what came of it.
 *
 * @param {ReturnType<typeof createCall>["tell"]} tell how the call's persona hears from the page
 */
function openDesk(tell) {
  // A call's progress notes are told on no making call, nor on a call whose project can open pull requests (a note she
  // says nothing on makes her late). Whether the call makes is decided as its desk is opened; the server's answer on
  // pull requests is read at each note, and asked again now if it was not had.
  const making = maker !== null;
  void readyNow();
  return createDesk({
    transcript,
    // A making call's every question carries the seconds the call has left, while the page's clock knows them.
    run: ({ body, signal, onEvent }) => think({ body: { ...body, thread: now.thread, ...leftNow() }, signal, onEvent }),
    // On a making call a hand-off the page covers, or one adopted into a request already answered, is answered with the
    // desk's covered sentence, unframed. On a quiet call no progress note is told.
    tell: quieted(
      { ...tell, result: (delegations, text) => (maker ? covering(tell, silent).result(delegations, text) : tell.result(delegations, text)) },
      () => making || pullsReady,
      (delegation, text) => log(`progress not told: ${delegation} | ${text}`),
    ),
    attach: async () => ({ files: composer.tray.take(), camera: await composer.camera.frame() }),
    restore: (files) => composer.tray.restore(files),
    effort: composer.effort,
    // What the board shows is read once, as a question starts: what the person pointed at goes with it, and
    // is theirs again if the question fails.
    showing() {
      sent = board.place.state().pick;
      // A file of a pull request goes by its row of the change: its path is the author's text.
      const card = opened.card();
      return pullShowing(board.showing(), { stop: board.stopInFront(), rows: opened.rowsNow(), pr: card ? { number: card.number, head: card.pin.head } : null });
    },
    // A walkthrough's own stop goes with every question asked on its tab, and is not worth saying: a stop the
    // person pointed at is.
    named: (showing) => (showing?.kind === "walk" && board.place.state().pick?.kind !== "stop" ? null : nameOf(showing, known())),
    card: () => maker?.card ?? false,
    own,
    // On a made project a wish is a change on her say-back, held to the small leave, with the pick if one stands.
    marks: (task, lines) => (maker ? maker.marks(task, lines) : null),
    // The person's words carried from another call go first with the call's first question, as theirs.
    carry: (task) => wanted.carry(task),
    // Her last line for a question that built something waits for the made page to say it opened.
    answer: (task, line, ok) => (maker ? framedAnswer(maker.answer(task, line, ok), line) : line),
    onChange: onTask,
  });
}

/**
 * A call's watch on what the persona says she will do. When she says she is looking and hands nothing off,
 * the desk asks for her, so the person is not left waiting on an answer nobody is working on. While a
 * walkthrough plays or stands paused she is led by its notes, and what she says then pledges nothing.
 */
function openPledge() {
  return createPledge({
    making: maker !== null,
    onBroken() {
      if (guide.playing || guide.paused) return;
      const task = now.desk?.promised();
      if (task) log(`asked for her: she said she was looking and handed nothing off (${task.id})`);
    },
  });
}

// ───────────────────────────── the call ─────────────────────────────

/**
 * The browser's tab says how the call stands, and marks an answer that came while the tab was out of sight. On
 * a page whose address names a project it names that project too, once the server has: two tabs on two
 * projects are told apart.
 */
function title() {
  const state = callState();
  const head = unseen ? "● New on the board · " : state === "joining" ? `Calling ${now.name} · ` : state === "live" ? `${now.name} · ` : "";
  const named = project.id === null ? "" : (project.said()?.current.name ?? "");
  document.title = `${head}${named ? `${named} · ` : ""}Walkthrough`;
  // The page for something new is named for what it is: no project is made yet.
  if (maker && isNew(location.search)) document.title = `${head}${MAKE_WORDS.tab} · Walkthrough`;
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden || !unseen) return;
  unseen = false;
  title();
});

/** Where the page's first link leads, past everything else: to what the person does next in each state of the call. */
const SKIP = {
  idle: { to: "#start", label: "Skip to Start" },
  joining: { to: "#end", label: "Skip to Cancel" },
  live: { to: "#words", label: "Skip to your question" },
  ended: { to: "#start", label: "Skip to Talk again" },
};

/** The call's state, for the stylesheet (`body[data-call]`) and for each part that changes with it. */
function setCall(state) {
  log(`call ${state}`);
  if (state === "joining") liveSince = null;
  if (state === "live") liveSince ??= Date.now();
  document.body.dataset.call = state;
  stage.setCall(state);
  for (const part of [composer, board, notebook, pair, hands]) part.setLive?.(state === "live", state === "joining");
  maker?.setCall(state);
  next.setLive(state === "live");
  // What a build left is said under her picture once the call is over.
  if (maker) built(maker.build.state);
  keptNext();
  // A call is about the project the page shows: what was said of the one it could not show is over.
  if (state === "joining") board.notice?.("project", null);
  $("skip").href = SKIP[state].to;
  $("skip").textContent = SKIP[state].label;
  title();
}

/** A stable id for this browser, so a policy pause reaches one visitor and not all of them. */
function visitor() {
  try {
    const kept = localStorage.getItem("walkthrough-visitor");
    if (kept) return kept;
    const made = `v-${crypto.randomUUID()}`;
    localStorage.setItem("walkthrough-visitor", made);
    return made;
  } catch {
    return `v-${crypto.randomUUID()}`;
  }
}

/** The seconds a making call has left, as a question carries them (`left`); nothing while the clock does not know. */
function leftNow() {
  const left = maker && now.call ? leftOf(now.endsAt, Date.now()) : null;
  return left === null ? {} : { left };
}

/**
 * A making call the server shortens (`call_seconds`) ends at the earlier of that and the runtime's own end, and the
 * page ends it itself then, with the words the runtime's own end has.
 */
function capCall() {
  if (!now.capSeconds) return;
  now.cap = Date.now() + now.capSeconds * 1000;
  now.endsAt = boundOf(now.endsAt, now.cap);
  clearTimeout(now.capTimer);
  now.capTimer = setTimeout(() => {
    const call = now.call;
    if (!call || callState() !== "live") return;
    ended(ending({ reason: "time-limit" }, now.name));
    void call.conversation.disconnect().catch(() => {});
  }, now.capSeconds * 1000);
}

// The making side hears the call's clock twice a second: two minutes, one minute, and the day's closing line.
setInterval(() => {
  if (maker && now.call && callState() === "live") maker.tick(leftOf(now.endsAt, Date.now()));
}, 500);

/** The notices the page raises about a call that is on, by key. Each is cleared by its own event, and all of them with the call. */
const CALL_NOTICES = ["network", "mic", "media"];

/**
 * The call as every answer reaches it, from `call`, with its own teller. On a making call news with no hand-off waits
 * behind the page's line until she has said it (`make/owed.js`), and a run of covered hand-offs is answered once
 * (`make/held.js`) over that; a call that explains keeps its own teller. The call before's line owed is closed first.
 *
 * @template {{tell: object}} T
 * @param {T} call
 * @returns {T}
 */
function answering(call) {
  now.owed?.close();
  now.owed = maker ? createOwed(call.tell, { log }) : null;
  if (now.owed) call = { ...call, tell: now.owed.tell };
  now.held = maker ? createHeld(call.tell) : null;
  return now.held ? { ...call, tell: now.held.tell } : call;
}

/** The call that was on is over: its desk, its media, its clock and what the page was saying about it go with it. */
function over() {
  now.desk.close();
  now.pledge?.close();
  now.stopMedia();
  now.call = null;
  now.desk = null;
  now.owed?.close();
  now.owed = null;
  now.held = null;
  now.late = null;
  now.pledge = null;
  now.endsAt = 0;
  clearTimeout(now.capTimer);
  now.cap = 0;
  guide.setLive(false);
  toPlay.clear();
  work.task = null;
  work.said = "";
  board.busy(false);
  board.work?.(null);
  captions.clear();
  stage.reset();
  // Ending the call does not stop a drawing of the map: the map belongs to the code.
  stage.busy(mapBusy());
  sent = null;
  for (const key of CALL_NOTICES) stage.status("", "caution", key);
}

/** No call is on, and none is starting: the page rests as it did before Start was pressed. */
function rest() {
  now.starting = null;
  setCall(now.rest);
}

/**
 * A call that was live ended.
 *
 * @param {import("./sentences.js").Ending} end
 */
function ended(end) {
  if (!now.call) return;
  over();
  setCall("ended");
  stage.status(end.text);
  stage.status("", "notice", "thread");
  stage.hold(end.final ? Infinity : 0);
}

/**
 * A start did not lead to a call. The page goes back to how it rested, says why, and offers another try.
 *
 * @param {import("./sentences.js").Problem} problem
 */
function failed(problem) {
  if (now.call) over();
  rest();
  stage.status(problem.text, "failed");
  stage.hold(problem.retryAt);
}

function onChange(event) {
  switch (event.type) {
    case "avatar-preparing":
    case "avatar-connected":
    case "queue-changed":
      if (callState() === "joining") stage.status(waiting(event, now.name));
      break;
    case "avatar-ready":
      void audio.play().catch(() => {});
      break;
    case "avatar-presented":
      now.rest = "ended";
      setCall("live");
      // A call that waited long enough to be told so is here after all.
      stage.status("", "failed", "media");
      guide.setLive(true);
      capCall();
      // On a project started here her opening is the server's, made from its record: said as it stands.
      now.call.open(maker ? maker.opening(board.titles()) : board.titles());
      break;
    case "speaking-changed":
      if (event.participant === "avatar") stage.speaking(event.isSpeaking);
      break;
    case "time-remaining":
      now.endsAt = boundOf(Date.now() + event.secondsRemaining * 1000, now.cap);
      break;
    case "microphone-changed":
      stage.micChanged();
      break;
    case "mic-silent-changed":
      stage.status(event.silent ? `${now.name} can't hear you: your microphone is on, but no sound is coming from it. Check it, or type instead.` : "", "caution", "mic");
      break;
    case "network-changed":
      // Weak and lost share one notice; a connection that is good again takes it away.
      if (event.quality === "lost") stage.status(`The connection dropped. If ${now.name} isn't back in a few seconds, end the call and start again.`, "failed", "network");
      else stage.status(event.quality === "poor" ? `Your connection is weak, so ${now.name} may cut out.` : "", "caution", "network");
      break;
    case "state-changed":
      // The call can drop with no word of an ending, as when the browser starts to leave the page and the
      // person stays: a live call that is disconnected, or has failed, is over.
      if ((event.state === "disconnected" || event.state === "failed") && callState() === "live") ended(ending({ reason: "ended" }, now.name));
      break;
    case "session-ended":
      // A call that ends before it was live never started: that is a start that failed, not an ending.
      if (callState() === "live") {
        // What the session says of its own end is for whoever runs the page, except where the page shows it.
        if (event.message) console.info("[walkthrough] the call ended:", event.reason, event.endReason ?? "", event.message);
        ended(ending(event, now.name));
      } else {
        console.warn("[walkthrough] the call could not start:", event.reason, event.message ?? "", event.error ?? "");
        failed(connectProblem({ error: event.error, refused: event.reason === "refused" }, now.name));
      }
      break;
    default:
      break;
  }
}

function onLive(event) {
  if (dev) {
    if (event.type === "session.output_audio.done") log(`persona said (${event.reason}): ${captions.hers}`);
    else if (event.type === "session.input_transcript.done") log(`person said: ${event.transcript}`);
    else if (event.type === "session.delegation.created") log(`hand-off ${event.delegation?.id} to ${event.delegation?.target}`);
    else if (event.type === "error") log(`refused ${event.error?.code}: ${event.error?.message}`);
    else if (event.type === "info") log(`info ${event.code}: ${event.message}`);
    else if (event.type === "session.closed") log(`closed ${event.reason}`);
  }
  heard(event);
  guide.hear(event);
  // On the page for something new what the person said is acted on as soon as it is settled, before any hand-off;
  // her reply's end, finished or cut short, opens the moments when a bare yes is the go-ahead.
  maker?.hear(event, captions.hers);
  // In a call that explains, "make something new" is the page's as soon as it is settled, and so is "start it now".
  if (!maker && event.type === "session.input_transcript.done") next.said(event.transcript);
  else if (!maker && event.type === "session.output_audio.done") next.spoke(captions.hers);
  // Who is in the middle of a turn, for what the persona is told and when she may offer.
  if (event.type === "session.output_transcript.delta") pair.spoke("persona", false);
  else if (event.type === "session.output_audio.done") pair.spoke("persona", true);
  else if (event.type === "session.input_transcript.delta") pair.spoke("person", false);
  else if (event.type === "session.input_transcript.done") pair.spoke("person", true);
  // What she pledges: a hand-off since the person spoke keeps it, and a reply said to its end may make one.
  if (event.type === "session.input_transcript.delta") now.pledge?.spoke();
  else if (event.type === "session.delegation.created") now.pledge?.handedOff();
  else if (event.type === "session.output_audio.done") now.pledge?.said(captions.hers, event.reason === "completed");
  // On a making call the person's words end a run of covered hand-offs, and each hand-off is known by when it came.
  now.held?.hear(event, now.desk);
  // On a making call her reply's end may be the page's line said, which lets the news behind it go.
  now.owed?.hear(event, captions.hers);
  if (event.type === "session.delegation.created") now.late?.handed(event.delegation?.id);
  if (event.type === "session.delegation.created" && event.delegation?.target === "client") void now.desk?.handOff(event.delegation.id);
  else if (event.type === "info" && event.code === "delegation_cancelled" && event.delegation_id) now.desk?.withdrawn(event.delegation_id);
  else if (event.type === "error") console.warn("[walkthrough] the session refused something:", event.error?.code, event.error?.message);
}

async function start() {
  if (now.call || now.starting) return;
  // A page for something new that the server will not start a call for says so, and asks nothing.
  const refused = maker?.refusal();
  if (refused) return stage.status(refused, "failed");
  // The clock belongs to one call: the next starts with none until its session says how long it has.
  now.endsAt = 0;
  // Cancel marks the start it stops, so a start that is waiting on the server opens no call when it hears back.
  const starting = { cancelled: false };
  now.starting = starting;
  const picked = stage.picked();
  // What the page promised of this call: the same persona picks up what the board and the notebook hold.
  const pickingUp = now.thread !== null && picked.name === now.name && kept();
  now.name = picked.name;
  setCall("joining");
  stage.status("Getting ready. If your browser asks, allow the microphone.");
  let answer = 0;
  let minted;
  // On the page for something new, before anything is started, the person's words carried from another call go with
  // the mint: her opening quotes them.
  const body = project.body({ endUserId: visitor(), persona: picked.id, thread: now.thread, shows: SHOWS });
  const pendingBody = body.project === "pending" && wanted.words ? { ...body, wanted: wanted.words } : body;
  try {
    // The session is for the page's project: its thread reads that project's code, and the persona is told its name.
    // On the page for something new the body names the project that is not made yet (`project.js`).
    minted = await mint(pendingBody, async (...request) => {
      const response = await fetch(...request);
      answer = response.status;
      return response;
    });
  } catch (error) {
    if (starting.cancelled) return;
    console.warn("[walkthrough] the server did not start a call:", error);
    return failed(mintProblem(answer));
  }
  if (starting.cancelled) return;
  // A new thread means the model remembers nothing, so the page keeps nothing either.
  if (minted.brain.thread !== now.thread) {
    transcript.clear();
    notebook.clear();
    guide.clear();
    board.clear();
    pair.clear();
    maker?.setCall("joining", true);
    // A new thread has heard nothing: the words carried from another call go with its first question again.
    if (body.project === "pending") wanted.again();
    if (pickingUp) stage.status("This is a fresh start: the earlier conversation couldn't be picked up, so the board and notebook were cleared.", "notice", "thread");
  }
  now.thread = minted.brain.thread;
  now.name = minted.persona.name;
  // A server that shortens a making call says by how much: the page ends it then (`capCall`).
  now.capSeconds = Number.isInteger(minted.call_seconds) && minted.call_seconds > 0 ? minted.call_seconds : 0;
  showBrain(minted.brain);
  stage.showPersona(now.name);
  title();

  const call = createCall({ minted });
  if (dev) {
    // Everything the page tells the persona, as it is told.
    for (const [name, fn] of Object.entries(call.tell)) {
      call.tell[name] = (...args) => {
        log(`tell ${name}: ${args.filter((arg) => typeof arg !== "function").map((arg) => (Array.isArray(arg) ? arg.join("+") || "none" : String(arg))).join(" | ")}`);
        return fn(...args);
      };
    }
  }
  call.tell = answering(call).tell;
  now.call = call;
  now.starting = null;
  // A call counts its questions from one again.
  cancelled.clear();
  now.late = createLate();
  now.desk = openDesk(lately(call.tell));
  now.pledge = openPledge();
  media.reset();
  now.stopMedia = media.listenTo(call.conversation);
  // A call that is over can still send events: only the call that is on is heard.
  call.conversation.onInterfaceEvent((event) => now.call === call && onLive(event));
  call.conversation.onChange((event) => now.call === call && onChange(event));
  try {
    await call.conversation.connect();
  } catch (error) {
    // A start that was cancelled, or that the session itself reported as refused, has been dealt with.
    if (now.call !== call) return;
    console.warn("[walkthrough] the call could not start:", error);
    failed(connectProblem({ error }, now.name));
  }
}

/** The person pressed End, or Cancel while the call was joining. */
async function hangUp() {
  const call = now.call;
  if (!call) {
    // The call is still being asked for: its start stops where it is.
    if (now.starting) {
      now.starting.cancelled = true;
      rest();
    }
    return;
  }
  if (callState() === "live") ended(ending({ reason: "hung-up" }, now.name));
  else {
    // A start that was cancelled is not a call that ended: the page goes back to how it rested, and says nothing.
    over();
    rest();
  }
  await call.conversation.disconnect().catch(() => {});
}

/**
 * Send `text` as a question from the page. `byPress` says it was asked by pressing something that holds the
 * words (a suggested question, Ask again, what the persona offered) and not typed: the notebook writes it down
 * as said. `about` is what the question is about in place of what the board shows, for one that takes the
 * persona up on an offer.
 */
function ask(text, byPress = false, about = undefined) {
  const words = text.trim();
  if (words === "" || !now.desk) return false;
  now.held?.heard();
  // On the page for something new a typed phrase of its own is acted on as a spoken one is.
  const made = byPress ? null : maker?.typed(words);
  if (made) {
    transcript.type(words);
    // A phrase of the build has its line once the server has answered: the maker gives it.
    if (typeof made === "string") now.call.tell.result([], framed(made));
    return true;
  }
  // Typed in a call that explains, something new and "start it now" are the page's as spoken ones are.
  const nextLine = byPress || maker ? null : next.typed(words);
  if (nextLine) {
    transcript.type(words);
    // The page answered them: no request to the model carries them.
    transcript.aside(words);
    now.call.tell.result([], framed(nextLine));
    return true;
  }
  // A typed request to move the board takes the path a spoken one does: the page does it, and the persona is
  // given the line for it.
  const phrase = byPress ? null : phraseOf(words);
  if (phrase) {
    transcript.type(words);
    const line = act(phrase);
    // Nobody waits on a typed phrase. While she is explaining a stop the line is quiet news, so that she says
    // nothing over the stop; otherwise it is hers to say.
    if (guide.playing) now.call.tell.context(line);
    else now.call.tell.result([], maker ? framed(line) : line);
    return true;
  }
  // A typed yes to an offer the persona asked is a question about what she offered, never "go on".
  const offer = byPress ? null : pair.accept(words);
  if (offer) about = { showing: offer.subject };
  // A typed "go on" needs no thinking, as a spoken one does not: a paused walkthrough is picked back up, and one
  // that is playing carries on. Either way the board follows her again, but for a bare yes while she plays.
  else if (guide.walk && asksToGoOn(words)) {
    if (guide.paused) {
      transcript.type(words);
      now.call.tell.result([], "Picking the walkthrough back up.");
      board.follow(guide.walk.id);
      guide.resume();
      return true;
    }
    if (guide.playing) {
      if (!saysYes(words)) board.follow(guide.walk.id);
      return true;
    }
  }
  // A typed question is a turn of the person's: a walkthrough in progress waits for it.
  if (guide.playing) guide.pause("The person typed a question.", "typed");
  pressed = byPress;
  try {
    now.desk.typed(words, about);
  } finally {
    pressed = false;
  }
  return true;
}

// ───────────────────────────── the page ─────────────────────────────

window.addEventListener("pagehide", () => void now.call?.conversation.disconnect().catch(() => {}));

// Leaving ends the call, and the board and the notebook go with the page, so the browser asks first. The call
// does not survive the question (it hangs up as the browser starts to leave), but what was made does.
window.addEventListener("beforeunload", (event) => {
  if (!now.call && !now.starting) return;
  event.preventDefault();
  event.returnValue = "";
});

/**
 * Brings `view`, the `board` or the `notebook`, to the front where a screen shows one pane at a time
 * (`body[data-view]`, for the stylesheet). The notebook is a step forward in the browser's history, so Back
 * returns to the board and does not leave the page; `stepped` says the browser itself made the step. When
 * the pane that goes out of sight held the keyboard's focus, the focus goes to the button that leads back to
 * it. On a wide screen both panes show and the focus stays put.
 */
function showPane(view, stepped = false) {
  const focused = document.activeElement;
  const was = document.body.dataset.view;
  document.body.dataset.view = view;
  // What was new in this pane is in sight now.
  document.querySelector(`[data-show="${view}"] .pane-news`).hidden = true;
  if (!stepped && view !== was) {
    if (view === "notebook") history.pushState({ view }, "");
    else if (history.state?.view === "notebook") history.back();
  }
  sayStop();
  if (!focused || focused === document.body) return;
  const gone = focused.getClientRects().length === 0 || getComputedStyle(focused).visibility === "hidden";
  if (gone) document.querySelector(`[data-show="${view === "board" ? "notebook" : "board"}"]`).focus();
}
window.addEventListener("popstate", (event) => showPane(event.state?.view === "notebook" ? "notebook" : "board", true));

/**
 * Something is new in `view`, the `board` or the `notebook`, that the person did not ask for. Where one pane
 * shows at a time and `view` is the other one, the button that leads to it wears a mark until it is shown.
 */
function news(view) {
  const way = document.querySelector(`[data-show="${view}"]`);
  // Where both panes show, the buttons are not drawn, and there is nothing to mark.
  if (document.body.dataset.view !== view && way.getClientRects().length > 0) way.querySelector(".pane-news").hidden = false;
}

/**
 * Says under her which stop a walkthrough is at while it plays out of the person's sight (behind another tab,
 * or behind the notebook where one pane shows at a time), with the way to it. The board does not take the
 * screen when the guide moves on by itself.
 */
function sayStop() {
  const playing = board.playing?.();
  const seen = playing?.front && getComputedStyle($("board")).visibility !== "hidden";
  if (!playing || seen) return stage.status("", "notice", "walk");
  // Where her stop is: the file its lines are in, or none for a stop on a part of the map.
  const { path = null } = playing.walk.stops[playing.stop - 1];
  stage.status(walkNotice({ name: now.name, stop: playing.stop, stops: playing.stops, where: path }), "notice", "walk", {
    // Follow shows her walkthrough and hands the board back to it.
    label: "Follow",
    onPress() {
      board.follow(playing.id);
      board.focus?.();
    },
  });
}
// A reload keeps the history's step and starts with the board: the step is the board's from here.
if (history.state?.view === "notebook") history.replaceState(null, "");

// On a one-column screen the board and the notebook take turns: each has a button that brings the other up.
for (const button of document.querySelectorAll("[data-show]")) {
  button.addEventListener("click", () => showPane(button.dataset.show));
}

// A link that skips ahead puts the keyboard where it leads. The board says which of its parts takes the focus;
// otherwise it is what the link says to focus, or, when that cannot take it (a board with one tab shows no
// tab), the part the link's address names.
for (const link of document.querySelectorAll("a.skip")) {
  link.addEventListener("click", (event) => {
    event.preventDefault();
    const ways = [() => link.hash === "#board" && board.focus?.(), () => document.querySelector(link.dataset.focus ?? link.hash)?.focus(), () => document.querySelector(link.hash)?.focus()];
    for (const way of ways) if (document.activeElement === link) way();
  });
}

// Safari on a phone shows a control's :active look only when the page listens for touches.
document.addEventListener("touchstart", () => {}, { passive: true });

// Which brain this server has, before any call: the page names no model until the server has said which.
fetch("/health")
  .then((response) => (response.ok ? response.json() : Promise.reject(new Error(`the check answered ${response.status}`))))
  .then(
    (health) => showBrain(health.brain),
    () => stage.status("Couldn't check which model is thinking. Reload the page.", "caution", "model"),
  );

// Which projects this server has, and whether another may be opened from this page: until it says so the page
// offers none. A page whose address names a project has asked already, before anything of that project's.
void project.load();

// Whether this page may show its board on a phone: the server lets this computer's own page, and no other.
// On the page for something new it is offered from the go-ahead on, once there is a project to show (`onProject`).
if (!maker) void showing.offered().then((open) => hands.offer(open));

// Whether something new may be started from a call here: only on a server that makes things is anything kept.
if (!maker) void makes().then((answer) => next.gate(answer?.open === true));

// The project's map, before any call: the one a model drew, or the sketch a scan gives. It is only read here; a
// drawing is asked for when a question has ended in a live call, or when the person presses for one.
// The page for something new has no project, and no map, until something is made.
if (maker) {
  $("board").dataset.make = "true";
  // The person's words carried from another call stand as the brief's first line.
  if (wanted.words) maker.pending.want(wanted.words);
  maker.draw();
  void maker.load();
} else {
  void maps.load().catch(() => {});
  // An address that names a pull request: the server says whether it has it open. It fetches nothing.
  void opened.load();
}

// With ?dev, the page's parts can also be driven from the console (scripts/shots.mjs draws every state this
// way). Words given to its transcript, and what its board is told the guide is doing, take the page's own
// paths, so they reach the captions and her column as a call's do.
if (dev) {
  window.walkthroughDev = {
    board: { ...board, setGuide: guided },
    guide,
    mint,
    think,
    onTask,
    transcript: { ...transcript, hear: heard },
    notebook,
    tray: composer.tray,
    setCall,
    status: stage.status,
    showBrain,
    // The map and the place are staged through these two.
    map: {
      /**
       * Puts a map in force, as if the server had answered with it.
       *
       * @param {import("./brain/map.js").ProjectMap} map
       * @param {import("./board/place.js").Standing} standing
       */
      set: (map, standing) => maps.set(map, standing),
      /** @param {object} event one event of a drawing the page asked for, as the server streams them */
      drawing: (event) => maps.drawing(event),
    },
    // The place's own moves (`turn`, `go`, `pick`, `take`, `handBack`) and where it stands (`state`).
    place: board.place,
    // Whether the board's pane is moving (`busy`), and the way to end every move at once (`settle`): a script
    // waits for the board, and not for a time.
    motion: board.motion,
    // The button and the sheet that show the board on a phone, for a scene to put in a state of its own.
    hands,
    // The making side, on the page for something new: what the person said (`said`), what the model put up
    // (through `onTask`, as a call's events come), and its state and view, for a scene to stage.
    make: maker,
    // Something new asked for in a call that explains: the offer, for a scene to stage.
    next,
    /**
     * Stages a call with no session, for a script that drives a hand-off or a question from the page. `staged`
     * stands in for the call: its `tell` is what the persona would hear, and its `conversation` is given the
     * page's own listener for the session's events. The desk it gets sends each question to the server as a
     * call's does.
     *
     * @param {{tell: object, conversation: {onInterfaceEvent: (listener: (event: object) => void) => void}}} staged
     */
    call(staged) {
      const call = answering(staged);
      now.call = call;
      now.late = createLate();
      now.desk = openDesk(lately(call.tell));
      now.pledge = openPledge();
      staged.conversation.onInterfaceEvent((event) => now.call === call && onLive(event));
    },
    /** The brain's thread the staged call's questions go to, as a minted session names it. */
    thread(id) {
      now.thread = id;
    },
    /** The person ends the staged call, as End does: what was at work is let go of. */
    end: hangUp,
  };
}

setCall("idle");
// The page's own script has run: index.html stops waiting to say that it did not arrive.
window.dispatchEvent(new Event("walkthrough-ready"));
