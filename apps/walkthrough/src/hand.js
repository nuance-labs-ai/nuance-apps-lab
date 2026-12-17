/**
 * The board alone, on a phone or a tablet in the hand, while the call stays
 * on another screen. This page makes the board the call's page makes
 * (`board.js`, apart from the call) and tells it what that page says of its
 * own (`share/follow.js`, `share/facts.js`), so her stop is lit here as it
 * is there. The lens, the place, the tab in front and the scroll are this
 * page's own, and one press brings it back to her.
 *
 * It holds nothing of the call and cannot start one, opens no project and
 * asks the model nothing: none of the modules that do is part of this page.
 * One thing goes back: what the person points at here is their one pick on
 * every screen, and goes with the next question asked on the other one.
 *
 * On a project started here the Project tab is the project's own panel
 * (`hand/made.js`): its things as cards, its plan, its steps. During a build
 * or a change her line is the one line of that work, and the board's strip
 * for a question says nothing beside it.
 *
 * It is let in by the code on the other screen (`share/device.js`). A code
 * that came with the address is put in the field, and given when the person
 * presses Open the board: never by the page itself.
 *
 * A page opened over plain http is given no way to keep the screen awake:
 * the phone sleeps by its own timer, and this page comes back without a
 * word, saying that it lost the other screen only when it stays lost.
 */
import { createBoard } from "./board.js";
import { herLine } from "./hand/line.js";
import { createMade } from "./hand/made.js";
import { CHANGE } from "./make/words.js";
import { forgetName, nameOf, pickName } from "./names.js";
import { closedNotice, codeProblem } from "./sentences.js";
import { createDevice } from "./share/device.js";
import { createTeller } from "./share/facts.js";
import { createFollower } from "./share/follow.js";

const $ = (id) => document.getElementById(id);
/** Whether the address asks for the hook a script drives this page by. */
const dev = new URLSearchParams(location.search).has("dev");

/** What this page was told of the other screen's call: how it stands, who explains, and the model as that page names it. */
const there = { call: "idle", name: "", model: "" };
/**
 * How this page stands: `problem` is why the last code did not open the board, `heard` whether the board has
 * been told at all since this page was let in, `closed` why the board is shown here no more, and `lostAt`
 * when the other screen went out of reach, 0 while it is not.
 */
const here = { problem: "", heard: false, closed: "", lostAt: 0 };
/** A code that came with the address and waits for the way in to be shown; `null` with none. */
let scanned = null;
/** The timers that draw her line again as a loss grows long enough to say, and then to say what to check. */
let waits = [];

const device = createDevice({ onState: () => draw(), onScanned: (code) => offer(code) });
const follower = createFollower({
  fetch: device.fetch,
  onFacts(batch) {
    teller.take(batch);
    // A board that begins, or begins again, is the board of the project on the other screen: its files are
    // listed now, and not before this page is let in. The first time, the board's own listing has waited for
    // this.
    if (batch.fresh) {
      if (begun) void board.refresh();
      else admit();
      begun = true;
    }
    here.heard = true;
    draw();
  },
  onState(state) {
    for (const wait of waits) clearTimeout(wait);
    waits = [];
    if (state === "live") {
      // A phone that follows has no use for a code.
      scanned = null;
      here.problem = "";
      here.closed = "";
      here.lostAt = 0;
      here.heard = true;
    } else if (state === "lost") {
      here.lostAt = here.lostAt || Date.now();
      waits = [2_000, 20_000].map((ms) => setTimeout(draw, Math.max(0, here.lostAt + ms - Date.now()) + 20));
    }
    draw();
  },
  onEnd(why) {
    close(why);
    device.out(why);
  },
});

// ───────────────────────────── the code ─────────────────────────────

/** Settles once this page is told the board for the first time: nothing of the project is asked for before. */
let admit = () => {};
const admitted = new Promise((done) => {
  admit = done;
});
/** Whether this page has been told a board before: the board's own first listing of the files is then under way or done. */
let begun = false;

/** The project's code, read from the other screen's computer as this phone is let: the project on its board, and no other. */
const source = {
  async list() {
    await admitted;
    const response = await device.fetch("/code");
    // A project started here keeps its files on the computer: its own panel stands in the Project tab here.
    const refused = response.status === 403 ? await response.json().catch(() => null) : null;
    if (refused?.code === "on_computer") return { name: "", own: false, files: [], more: 0, atLeast: false };
    if (!response.ok) throw new Error("the code could not be listed");
    const listed = await response.json();
    return { name: listed.name, own: listed.own, files: listed.files, more: listed.more > 0 ? listed.more : 0, atLeast: listed.atLeast === true };
  },
  async read(path) {
    const response = await device.fetch(`/code?path=${encodeURIComponent(path)}`);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`${path} could not be read`);
    return (await response.json()).text;
  },
};

// ───────────────────────────── the board ─────────────────────────────

const board = createBoard({
  el: {
    board: $("board"), tabs: $("tabs"), surface: $("surface"), boardTools: $("board-tools"),
    versions: $("versions"), versionLabel: $("version-label"), older: $("older"), newer: $("newer"),
    mode: $("mode"), copy: $("copy"), save: $("save"), work: $("board-work"),
  },
  source,
  // No project is opened from here, nothing is asked of the model, and nobody is asked to explain.
  project: null,
  apart: true,
  personaName: () => there.name,
  modelName: () => there.model,
  onAsk: null,
  onAskLines: null,
  onDraw: null,
  // What the person points at here is theirs on the other screen too: it goes with the next question asked there.
  onPick(pick) {
    if (!teller.telling) void point(pick);
    draw();
  },
  onMoved: () => draw(),
  onNews: () => draw(),
});

/** A project started here as the other screen shows it (`make/phone.js`), or `null` on any other project. */
let made = null;
/** A press on a card on its way to the other screen: what this page shows as picked meanwhile; `undefined` for none. */
let pressed;
const panel = createMade({ onPick: (pick) => void pointThing(pick) });

const teller = createTeller(board, {
  onCall(call) {
    there.call = call.live ? "live" : call.joining ? "joining" : call.ended ? "ended" : "idle";
    there.name = call.persona;
    there.model = call.model;
  },
  onMade(given) {
    const was = made;
    made = given;
    // The Project tab is the started project's own panel while there is one, and the place's again after.
    if (Boolean(was) !== Boolean(made)) board.setCover(made ? panel : null);
  },
});

/** The thing picked as this page shows it: a press on its way, else what the other screen last said. */
const thingPicked = () => (pressed !== undefined ? pressed : teller.pick()?.kind === "thing" ? teller.pick() : null);

/**
 * A card pressed: the person's one pick on both screens, once the other screen takes it. Until it answers the card
 * shows as pressed; one it does not take goes back to what the other screen last said.
 */
async function pointThing(pick) {
  pressed = pick;
  draw();
  await device.pick(pick);
  pressed = undefined;
  draw();
}

/** Whether two picks are one. */
const same = (one, other) => JSON.stringify(one ?? null) === JSON.stringify(other ?? null);

/**
 * Say what the person points at to the other screen. A pick that was not taken there is not pointed at: what
 * this board shows as picked goes back to what the other screen last said.
 */
async function point(pick) {
  const took = await device.pick(pick);
  if (took || !same(board.place.state().pick, pick)) return;
  teller.take({ facts: [{ type: "pick", pick: teller.pick() }] });
  draw();
}

/**
 * The board is shown here no more: what was told of it is let go, and its place says why. A page that follows
 * again, by a new code or by a press, is told the board from nothing.
 */
function close(why) {
  here.closed = why;
  here.heard = false;
  here.lostAt = 0;
  there.call = "idle";
  teller.take({ fresh: true });
  follower.forget();
  draw();
}

// ───────────────────────────── drawing ─────────────────────────────

/** How the page stands, in one word: the way in, then the feed's. */
function standing() {
  if (device.state !== "in") return device.state === "out" ? "ended" : device.state;
  return follower.state || "connecting";
}

/** Write `text` into `node` only when it differs, so nothing that reads the page hears the same words again. */
const put = (node, text) => {
  if (node.textContent !== text) node.textContent = text;
};

/** Her line: its words, its tone, its one button or none, and the few words that stand for it on a phone on its side. */
function drawLine(how) {
  const playing = board.playing();
  const behind = how === "live" && playing && !playing.front ? { stop: playing.stop, stops: playing.stops, where: playing.walk.stops[playing.stop - 1].path ?? null } : null;
  const line = herLine({ link: how, heard: here.heard, lostFor: here.lostAt ? Date.now() - here.lostAt : 0, call: there.call, name: there.name, playing: behind, work: made?.line ?? null });
  put($("hand-line"), line.words);
  $("hand-head").dataset.tone = line.tone;
  const act = $("hand-act");
  act.hidden = line.act === null;
  act.dataset.act = line.act ?? "";
  put(act, line.act === "follow" ? "Follow" : line.act === "retry" ? "Try again" : "");
  put($("hand-chip"), line.chip);
  $("hand-dot").dataset.on = String(there.call === "live" && (how === "live" || how === "lost"));
}

/** What stands in the board's place while there is no board to show, with the way in where a code is what is needed. */
function drawAway(how) {
  const away = how !== "live" && !(how === "lost" && here.heard);
  $("hand-away").hidden = !away;
  // What it covers is neither pressed nor read while it does.
  for (const part of $("board").children) if (part !== $("hand-away")) part.inert = away;
  if (!away) return;
  // The way in stays where it is while a code is on its way: the field keeps the keyboard, and what was typed.
  const way = how === "code" || how === "joining" || how === "ended";
  const why = how === "ended" ? here.closed || device.why || "stopped" : "";
  // A tab that gave way to another keeps its place among the phones: it needs no code to follow again.
  const another = why === "another";
  const said = how === "ended" ? closedNotice(why) : how === "code" ? { title: "Open the board", words: "" } : { title: "Opening the board…", words: "" };
  put($("hand-away-title"), said.title);
  put($("hand-away-words"), said.words);
  $("hand-way").hidden = !way || another;
  $("hand-here").hidden = !another;
  if (way && !another && scanned !== null) {
    $("hand-code").value = scanned;
    scanned = null;
  }
  $("hand-open").setAttribute("aria-disabled", String(how === "joining"));
  put($("hand-problem"), here.problem);
  if (here.problem) $("hand-code").setAttribute("aria-invalid", "true");
  else $("hand-code").removeAttribute("aria-invalid");
}

/**
 * What is pointed at for the next question, under the board, where the box to type in stands on the other
 * screen: its name on a chip, the button that lets it go, and how to ask, since nothing is typed here. It
 * shows in a call, while something is pointed at and the other screen is in reach.
 */
function drawPick(how) {
  const thing = made ? thingPicked() : null;
  const pick = how === "live" && there.call === "live" ? (thing ?? board.place.state().pick) : null;
  const named = pick?.kind === "thing" ? { kind: "thing", name: pick.id === null ? CHANGE.spot : (made?.things.find((one) => one.id === pick.id)?.name ?? "") } : pick ? nameOf(pick, { map: teller.map(), walk: (id) => board.walk(id) }) : null;
  $("hand-pick").hidden = !named;
  if (!named) return;
  put($("hand-pick-name"), pickName(named));
  $("hand-pick-forget").setAttribute("aria-label", forgetName(named));
  put($("hand-pick-how"), `Ask ${there.name} out loud`);
}

function draw() {
  const how = standing();
  // A phone that is let in no more follows nothing: what it was told of the board is let go.
  if (device.state === "out" && !here.closed) {
    follower.stop();
    return close(device.why || "stopped");
  }
  document.body.dataset.hand = how;
  document.body.dataset.call = how === "live" || how === "lost" ? there.call : "idle";
  drawLine(how);
  drawAway(how);
  drawPick(how);
  drawMade();
}

/** The started project's panel, and the board's strip held back while the one line says the work. */
function drawMade() {
  panel.show(made, made ? thingPicked() : null);
  $("board").dataset.building = String(Boolean(made?.line));
  // The Project tab says the project's state word under its name: drawn again only when it changes.
  const note = made ? panel.note() : "";
  if (note !== noted) {
    noted = note;
    board.noted();
  }
}
let noted = "";

// ───────────────────────────── the way in ─────────────────────────────

/**
 * A code came with the address. It is shown in the field once the way in is, for the person to give with a
 * press: a phone that turns out to be in no more (its token is from a board shown earlier) finds it there.
 */
function offer(code) {
  if (standing() === "live") return;
  scanned = code;
  draw();
}

async function join(code) {
  here.problem = "";
  // Whether the board was closed here before this try: a code that then reaches nothing has another reason
  // than the network.
  const over = here.closed !== "";
  const joined = await device.join(code);
  // A phone that holds a token follows, whatever became of this code.
  if (device.state === "in") follower.start();
  // A code that opened the board has done its work, and one the other screen refused is good for nothing: the
  // field is emptied for the next. One that nobody judged (it was no six digits, or it reached nothing) stays,
  // to be set right or given again.
  const judged = joined.ok || (joined.code !== "unread" && joined.status !== 0);
  if (judged) $("hand-code").value = "";
  if (!joined.ok) here.problem = codeProblem(joined, { over });
  draw();
  // The way in is where it was: the keyboard is back in the field the next code is typed in.
  if (!joined.ok) $("hand-code").focus();
}

$("hand-way").addEventListener("submit", (event) => {
  event.preventDefault();
  // One code is on its way at a time.
  if (device.state === "joining") return;
  void join($("hand-code").value);
});
// What was said of the last code is not true of what is typed now.
$("hand-code").addEventListener("input", () => {
  if (!here.problem) return;
  here.problem = "";
  draw();
});
$("hand-here").addEventListener("click", () => follower.start());
$("hand-act").addEventListener("click", () => {
  if ($("hand-act").dataset.act === "retry") return follower.again();
  const playing = board.playing();
  if (!playing) return;
  // Follow shows her walkthrough, with the board following it; the button goes, and the keyboard with it.
  board.follow(playing.id);
  board.focus();
});
$("hand-pick-forget").addEventListener("click", () => (made && thingPicked() ? void pointThing(null) : board.place.pick(null)));

// Safari on a phone shows a control's :active look only when the page listens for touches.
document.addEventListener("touchstart", () => {}, { passive: true });

if (dev) window.handDev = { device, follower, board, teller, there, here, standing, panel, made: () => made };

draw();
if (device.state === "in") follower.start();
if (device.scanned) offer(device.scanned);
