/**
 * The board: what the person looks at while the persona talks.
 *
 * Its first tab is the project: the place (`board/place.js`) with nothing
 * laid on it, seen from the Map (`board/atlas.js`), the Flow
 * (`board/flow.js`) or the Code (`board/home.js`). Each walkthrough the model
 * made is a tab that shows the same place with that walkthrough laid on it,
 * and so is each walkthrough while it is being made; under the pane stand
 * the stop's card and the foot (`board/walk.js`). Each drawing, page, notes
 * or code the model made is a tab with a sheet of its own, and so is each of
 * them while it is being made (`board/piece.js`). The board's top edge says
 * what the model is doing and holds the board's notices (`board/edge.js`).
 * Where the server lets a project be opened, the project's name in the
 * place's row leads to the sheet that opens one (`board/opener.js`), which
 * lies over the board while no call is on.
 *
 * This module keeps which tab is in front, lays that tab on the place or
 * hands the surface to its sheet, and passes the presses of one part on to
 * another. The board changes tab by itself only for what the person asked
 * for or what is finished: what is still being made gets a tab, and waits
 * there. One move more is the page's own, and it is taken back if nothing
 * comes of it: while a question waits for its answer and nobody has the
 * board, the map comes to the front at the first file the model reads, so
 * that the ring on that file's part is seen (`board/wait.js`). Whether
 * somebody has the board is known by where it stands, and by a hand on the
 * place that moves nothing it keeps (`board/gestures.js`).
 *
 * The same board stands apart from the call on a phone or a tablet
 * (`apart`), told what the call's page tells its own (`share/facts.js`). It
 * holds nothing of the call there: it follows the persona or the person
 * looks around, and its lens, its place, the tab in front and its scroll
 * are its own.
 */
import { partOf } from "./brain/map.js";
import { changeMarks, createAtlas } from "./board/atlas.js";
import { createEdge } from "./board/edge.js";
import { createFlow } from "./board/flow.js";
import { watchGestures } from "./board/gestures.js";
import { QUESTIONS, createHome } from "./board/home.js";
import { createOpener } from "./board/opener.js";
import { createPieces } from "./board/piece.js";
import { createPlace } from "./board/place.js";
import { createTabs } from "./board/tabs.js";
import { createWait } from "./board/wait.js";
import { createFoot } from "./board/walk.js";

/** @typedef {import("./guide.js").Walk} Walk */
/** @typedef {import("./board/place.js").Pick} Pick */

const PROJECT = "project";
/** The guide's phases in which it is playing a walkthrough, and moves from stop to stop by itself. */
const PLAYING = ["lead-in", "asked", "telling", "reading"];
const DROPPED = "That one did not get finished. The notebook says why.";
/** The same on a board apart from the call, where the notebook is not. */
const DROPPED_APART = "That one did not get finished. The notebook on the other screen says why.";

const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * What the board's status line says, once, as the page brings the map to the front for a question's wait.
 *
 * @param {string} model the model as the page names it; empty while it names none
 * @returns {string}
 */
export const waitLine = (model) => (model ? `The board is on the map while ${model} reads.` : "The board is on the map while your question is read.");
/** What it says, once, as the board goes back to where the page took it from: nothing came of the wait for the board. */
export const BACK_LINE = "The board is back where it was.";

/**
 * What a walkthrough's tab says under its title: how many stops it has, or where the guide is in it.
 *
 * @param {Walk} walk
 * @param {{walk: Walk|null, at: number, phase: string}} guide what the guide is doing
 * @returns {string}
 */
export function walkNote(walk, guide) {
  const stops = walk.stops.length;
  if (guide.walk !== walk || guide.phase === "idle") return `${stops} ${stops === 1 ? "stop" : "stops"}`;
  if (guide.phase === "paused") return `Paused at stop ${guide.at + 1}`;
  return `Stop ${guide.at + 1} of ${stops}`;
}

/**
 * What the tab of a walkthrough that is still being made says.
 *
 * @param {{title: string}} draft
 * @returns {{title: string, note: string}}
 */
export const makingTab = (draft) => ({ title: draft.title || "Walkthrough", note: "Choosing the stops…" });

/**
 * Where the place rests, as the persona is to be told of it: where the person is, unless she is playing the
 * walkthrough in front and the board follows her. Then it rests on her stop, whatever the person still has
 * pointed at for their next question: a pick outlives a hand-back, and is not where they are looking. Of a
 * board that follows her there is one thing to tell: that the person chose the altitude her stops are seen
 * from.
 *
 * @param {object} given
 * @param {{id: string, stop: number, front: boolean}|null} given.playing the walkthrough the guide is
 *   playing, the stop it is at (from 1) and whether its tab is in front; `null` while it plays none
 * @param {boolean} given.taken whether the person has the board
 * @param {import("./board/place.js").Altitude} given.altitude the altitude the place is at
 * @param {"persona"|"person"} [given.lens] whose the altitude is on the tab in front
 * @param {import("./brain/ask.js").Showing|null} given.showing where the person is, as a request would carry it
 * @returns {import("./pair.js").Rest|null}
 */
export function restsOn({ playing, taken, altitude, lens = "persona", showing }) {
  const following = playing !== null && playing.front && !taken;
  if (!following) return showing;
  const stop = { kind: "walk", id: playing.id, stop: playing.stop, altitude };
  return lens === "person" ? { ...stop, lens } : stop;
}

/**
 * The walkthrough the persona has in hand while another tab is in front: the one she is playing, or that stands
 * paused, behind what the person is looking at. A request to be shown where she is means that one, as the
 * notice's Follow does.
 *
 * @param {object} given
 * @param {{walk: Walk|null, phase: string}} given.guide what the guide is doing
 * @param {Walk|null} given.front the walkthrough whose tab is in front; `null` for any other tab
 * @param {(id: string) => Walk|undefined} given.held the walkthroughs the board holds, by id
 * @returns {Walk|null} `null` when she has none in hand, or the one she has is in front
 */
export function behindOf({ guide, front, held }) {
  const { walk } = guide;
  if (!walk || guide.phase === "idle" || held(walk.id) !== walk) return null;
  return front === walk ? null : walk;
}

/**
 * Whether a pick names something a board holds: a part or a link of the map in force, a stop of a walkthrough
 * on the board, or lines of a file that is listed. A pick that was made on another screen names what it
 * points at by ids, a path and numbers, and is held to this before it is pointed at on this one.
 *
 * @param {unknown} pick
 * @param {object} held what the board holds
 * @param {{parts?: {id: string}[], links?: {from: string, to: string}[]}|null} held.map the map in force
 * @param {(id: string) => Walk|null|undefined} held.walk a walkthrough on the board, by its id
 * @param {string[]} held.paths the paths of the files that are listed
 * @returns {boolean}
 */
export function holdsPick(pick, { map, walk, paths }) {
  const whole = (value) => Number.isInteger(value) && value >= 1;
  switch (pick?.kind) {
    case "part":
      return Boolean(map?.parts?.some((part) => part.id === pick.id));
    case "link":
      return Boolean(map?.links?.some((link) => link.from === pick.from && link.to === pick.to));
    case "stop":
      return typeof pick.walk === "string" && whole(pick.stop) && pick.stop <= (walk(pick.walk)?.stops.length ?? 0);
    case "lines":
      return whole(pick.start) && whole(pick.end) && pick.end >= pick.start && paths.includes(pick.path);
    default:
      return false;
  }
}

/**
 * A way to measure words as the page sets them, for the layouts that place the map and a walkthrough's chart.
 * `font` is a weight and a size as a stylesheet writes them ("500 13px"), with or without a generic family:
 * `sans-serif`, or none, is the page's own face, and `monospace` the code's.
 *
 * @returns {(text: string, font: string) => number} the width of `text`, in pixels
 */
function createMeasure() {
  const context = document.createElement("canvas").getContext("2d");
  const tokens = getComputedStyle(document.documentElement);
  const faces = { "sans-serif": tokens.getPropertyValue("--font-ui").trim() || "sans-serif", monospace: tokens.getPropertyValue("--font-mono").trim() || "monospace" };
  return (text, font) => {
    const [, size, family] = /^(.*?\d+px)\s*(.*)$/.exec(font) ?? [null, font, ""];
    context.font = `${size} ${faces[family || "sans-serif"] ?? family}`;
    return context.measureText(text).width;
  };
}

/**
 * @param {object} options
 * @param {Record<string, HTMLElement>} options.el the board's elements: board, tabs, surface, boardTools,
 *   versions, versionLabel, older, newer, mode, copy, save, and work, the strip on its top edge (found inside
 *   the board when it is not given)
 * @param {object} options.source the code
 * @param {() => Promise<{name: string, own?: boolean, files: {path: string, bytes: number}[], more?: number, atLeast?: boolean}>} options.source.list
 * @param {(path: string) => Promise<string|null>} options.source.read
 * @param {() => string} options.personaName
 * @param {() => string} [options.modelName] the model's name as the page shows it; empty when it names none
 * @param {() => number} [options.waiting] how many questions wait their turn behind the one at work, as the
 *   page's desk counts them
 * @param {() => number} [options.now] the time, in milliseconds, for the wait's own clock (`board/wait.js`)
 * @param {typeof globalThis.setTimeout} [options.setTimeout]
 * @param {typeof globalThis.clearTimeout} [options.clearTimeout]
 * @param {Pick<ReturnType<typeof import("./project.js").createProject>, "open"|"addressOf"|"go">} [options.project]
 *   how a folder is opened, and where a project's page is (`project.js`); without it the board opens none
 * @param {((text: string) => unknown)|null} options.onAsk the person picked a question to ask; answers `true`
 *   when it was taken. `null` where nothing is asked from this board: the questions are things to say aloud
 * @param {(walk: Walk, at: number) => void} [options.onStop] the person asked for a stop to be explained, or
 *   with no call to be shown; `at` counts from 0
 * @param {(what: "play"|"pause"|"next"|"back", walk: Walk) => void} [options.onTransport] the person pressed a
 *   control of the walkthrough on screen
 * @param {(pick: Pick|null) => void} [options.onPick] what the person pointed at for their next question
 *   changed
 * @param {(() => void)|null} [options.onAskLines] the person wants to ask about the picked lines
 * @param {() => void} [options.onShown] the board brought something to the front that the person asked for,
 *   or that is finished: it is worth looking at now
 * @param {() => void} [options.onNews] something on the board changed that the person did not ask for and
 *   that is not finished: a tab was added for what is being made, or one was taken away
 * @param {() => void} [options.onMoved] what the board shows, who has it, or which tab is in front changed
 * @param {((redraw: boolean) => void)|null} [options.onDraw] the person asked for the map to be drawn, or
 *   drawn again; `null` where no drawing is asked for from this board
 * @param {() => void} [options.onFileOver] a file is being dragged over a drawing or a page, where the page
 *   cannot hear the drag
 * @param {() => void} [options.onFileMissed] a file was let go inside a drawing or a page, and was not taken
 * @param {Window} [options.page] where a drawing's or a page's frame posts what happened inside it
 * @param {boolean} [options.apart] the board stands apart from the call, on a phone or a tablet: nothing on it
 *   moves the walkthrough or asks for a stop to be explained (`onStop` and `onTransport` are never called), a
 *   picked stop is shown here, its lines say who it follows, and a stop in a file the person attached says
 *   that the file is on the other screen. It is handed on to the levels and the foot
 * @param {import("./board/opener.js").Fresh|null} [options.fresh] the sheet's row that leads to the page for
 *   something new; `null` for none
 * @param {{node: HTMLElement, note: () => string}|null} [options.cover] the Project tab's own panel in place of
 *   the place, on the page for something new (`make/view.js`), and what that tab says under its name. The
 *   place is made as on any page and never shown there. `null` on every other page
 * @param {import("./board/opener.js").Pulls|null} [options.pulls] how the sheet opens a pull request of the
 *   project on the board; `null` where it opens none
 * @param {HTMLElement|null} [options.card] the pull request's card (`pr/card.js`), stood over the pane
 * @param {{file: (path: string) => Promise<object|null>, read: (side: string, path: string, head?: string|null) => Promise<string|null>}|null}
 *   [options.change] how the Code altitude reads the open pull request's change: a file's hunks, and a side whole
 *   at the card's pinned head or at `head`, a walk's
 */
export function createBoard({
  el,
  source,
  personaName,
  modelName = () => "",
  waiting = () => 0,
  now = Date.now,
  setTimeout: setTimer = globalThis.setTimeout,
  clearTimeout: clearTimer = globalThis.clearTimeout,
  project = null,
  onAsk,
  onStop = () => {},
  onTransport = () => {},
  onPick = () => {},
  onAskLines = null,
  onShown = () => {},
  onNews = () => {},
  onMoved = () => {},
  onDraw = () => {},
  onFileOver = () => {},
  onFileMissed = () => {},
  page = window,
  apart = false,
  cover = null,
  fresh = null,
  pulls = null,
  card = null,
  change = null,
}) {
  /** @type {Map<string, Walk>} */
  const walks = new Map();
  /** The walkthroughs that are being made, by the call that makes each: the title and the stops' names so far. */
  const making = new Map();
  /** The tabs after the project's, by key (`walk:<id>`, `piece:<id>`, `draft:<call>`), in the order they came. */
  const order = [];
  /** Where the person was when each draft opened, by the draft's key: the tab and the altitude its failure sends them back to. */
  const cameFrom = new Map();
  /** The tab in front: `project` or one of `order`. */
  let active = PROJECT;
  /** What the guide last said it was doing. */
  let guide = { walk: null, at: 0, phase: "idle", why: null };
  /** Whether a question is at work, as far as the board's top edge has been told, and whether a map is being drawn. */
  let atWork = false;
  let busy = { question: false, drawing: false };
  /** Whether the notice of a question that failed stands: it says why a draft went, so the draft's own is not needed. */
  let failed = false;
  /** Whether a call is on, and whether the page is at rest: no call is on, and none is on its way. */
  let live = false;
  let resting = true;
  /** Whether a map has been put in force yet, the one in force, and how it stands. */
  let mapped = false;
  let charted = null;
  let standing = { drawn: false, current: true, making: false };
  /**
   * The parts whose files the model has read for the question at work, or for a drawing of the map, in the
   * order it came to them; the one that wears the whole ring, a file of which it is reading now, or `null`
   * while its step reads none; and which of the two it last read for.
   */
  let read = [];
  let whole = null;
  let reader = "drawing";
  /** Whether the map is drawn as a list, where no part wears a ring. */
  let listed = false;
  /**
   * Whether the map's picture is taller than its pane would be with nothing folded under it, as the atlas last
   * said, and the place's node to say it on once the place is made: the atlas is made first.
   */
  let short = false;
  let placed = null;

  const walkOf = (key) => (key.startsWith("walk:") ? walks.get(key.slice(5)) : undefined);
  const makingOf = (key) => (key.startsWith("draft:") ? making.get(key.slice(6)) : undefined);

  // ───────────── the wait ─────────────

  /** How many of the page's own doings are under way: where one leaves the board is nobody's press. */
  let acting = 0;
  /** How many of the wait's own moves are under way: the page is told of no move meanwhile (`tellPage`). */
  let leading = 0;
  /** Where the board stood when it was last looked at, while it is watched (`here`). */
  let stood = "";

  /** Whether the keyboard is typing in the place: in the box that finds a file. */
  const typing = () => place.node.contains(document.activeElement) && document.activeElement.matches("input");
  /** Whether the persona has a walkthrough of the board's in hand: one she is playing, or one that stands paused. */
  const inHand = () => guide.walk !== null && guide.phase !== "idle" && walks.get(guide.walk.id) === guide.walk;
  /** Whether a move of the place that the page passes on is the person's own: it is, unless the page says whose it is. */
  const theirs = (by = "person") => by === "person";
  /** Whether an element is on the page and drawn. */
  const drawn = (node) => node.isConnected !== false && node.getClientRects().length > 0;

  /**
   * Where the board stands, as one line: the tab in front, and of the place the altitude, who has the board,
   * what is pointed at and the person's own place on that tab.
   */
  function here() {
    const { altitude, taken, lens, pick, spot } = place.state();
    return JSON.stringify([active, altitude, taken, lens, pick, spot]);
  }

  /**
   * Tells the map how the model's reading stands: the part it is on, the parts before it, and the part the
   * map is to look for when it is asked to, which is the one read last while the page has the map up for
   * the wait, and none at any other time.
   */
  function rings() {
    atlas.reading({ now: whole, before: read.filter((part) => part !== whole), seek: wait.left === null ? null : (read[read.length - 1] ?? null) });
  }

  /**
   * The board is somebody's from here: the person's, the persona's walkthrough's, or what landed on it. A map
   * the page had up for the wait is let go where it stands: what was said of it is taken back, the map
   * looks for no part any more, and what the page scrolled of it for the rings is theirs with the rest. Where something lands (`lands`), the map's scroll is the caller's to give back once what landed
   * has come forward (`landed`).
   *
   * @param {boolean} [lands]
   * @returns {boolean} whether the page held the board
   */
  function letGo(lands = false) {
    if (!wait.moved()) return false;
    edge.unsay(waitLine(modelName()));
    rings();
    if (!lands) place.unseek(true);
    return true;
  }

  /**
   * Something has landed where the page had the map up (`held`), and come forward: what the page scrolled
   * of the map for the rings is given back, unless the Map is what is in front still.
   */
  function landed(held) {
    if (held) place.unseek(laidOf(active) !== null && place.state().altitude === "map");
  }

  /**
   * The person's hand is on the board, whether or not it changes where the board stands: a press, a wheel, a
   * finger or a key inside the place (`board/gestures.js`), a press on a tab, a move they asked for by
   * name. A board the page held at the map is theirs where it stands, and answers for itself again.
   */
  function owned() {
    if (letGo()) onMoved();
  }

  /**
   * Looks at where the board stands, while a question is at work and for as long as the page has the map up.
   * A change the page did not make itself is somebody's: the person's press, or the persona's stop.
   */
  function look() {
    if (!wait.on && wait.left === null) return;
    const now = here();
    if (now === stood) return;
    stood = now;
    if (acting === 0) letGo();
  }

  /**
   * Runs one of the page's own doings: something it is told of the call, the model's work or the guide, or
   * a move it makes by itself. Where that leaves the board is nobody's press. What somebody did before it,
   * and the board has not looked at yet, is still theirs.
   */
  function byPage(act) {
    look();
    acting += 1;
    try {
      return act();
    } finally {
      look();
      acting -= 1;
    }
  }

  /**
   * The tab in front and the altitude the place is at, as a board that is told of this one is to have them.
   * While the page has the map up for a wait that is where this board would stand without that move: where
   * the page took it from, or the draft that has opened since and would have had the front there.
   */
  function fronted() {
    if (!wait.left) return { tab: active, altitude: place.state().altitude };
    return wait.left.draft ?? { tab: wait.left.key, altitude: wait.left.altitude };
  }

  /**
   * Tells the page that what the board shows, who has it or which tab is in front changed. The wait's own
   * two moves tell it nothing: what the board answers for is the same before, through and after them, and
   * a move the page is told of is taken for somebody's.
   */
  function tellPage() {
    if (leading === 0) onMoved();
  }

  /**
   * One move of the wait's own, made of several of the place's. The keyboard is left on something that is
   * drawn: a button that went with the tab it stood under hands the focus to the tab in front.
   *
   * @returns {{from: Element, to: Element}|null} what the move did with the keyboard's focus: what held it
   *   and what holds it now; `null` where it stayed
   */
  function lead(act) {
    const held = document.activeElement;
    leading += 1;
    try {
      byPage(() => place.once(act));
    } finally {
      leading -= 1;
    }
    if (held && held !== document.body && document.activeElement === held && !drawn(held)) refocus();
    return held && held !== document.body && document.activeElement !== held ? { from: held, to: document.activeElement } : null;
  }

  /**
   * The person changed how the pane is drawn without going anywhere: the map as a list, the files in the
   * code's place. That is their move, whether or not there is a board to take with it.
   */
  function touched() {
    const held = letGo();
    const took = place.touch();
    // A board the page held at the map is theirs where it stands, and answers for itself again.
    if (held) onMoved();
    return took;
  }

  /**
   * Takes the board back to where the page took it from, in one move of the page's own: the tab and the
   * altitude it left, the Map's own scroll as it stood before the page scrolled it for the rings, and the
   * keyboard's focus, where it still is where the page's move to the map left it. The focus goes back to
   * what held it, if that is drawn again; else it stays on the surface where it rested there, and goes to
   * the tab in front where it rested on the tab that was.
   *
   * @param {object} from where the page took the board from (`stands`)
   * @returns {boolean} whether there was somewhere to go back to: a tab that went meanwhile is not gone back to
   */
  function restore({ key, altitude, keys }) {
    if (key !== PROJECT && !order.includes(key)) return false;
    const held = document.activeElement;
    if (laidOf(key)) {
      lead(() => {
        show(key, true);
        place.turn(altitude, "page");
      });
      place.unseek();
    } else {
      // A sheet covers the place. The place is put back as it was while it is still drawn, so that each
      // level's scroll is its own again, and the sheet comes forward in the same frame.
      lead(() => place.turn(altitude, "page"));
      place.unseek();
      lead(() => show(key, true));
    }
    if (keys === null || held !== keys.to) return true;
    if (drawn(keys.from)) keys.from.focus({ preventScroll: true });
    else if (keys.to !== el.surface) refocus();
    return true;
  }

  /**
   * The wait for the answer to the question at work (`board/wait.js`): at the first ring of the question the
   * Project tab comes to the front at the Map, in one move of the page's own, and the board goes back in one
   * move if nothing came of the wait.
   */
  const wait = createWait({
    // Nobody has the board: no walkthrough is in hand, and the keyboard is not typing in the place. A board
    // apart from the call never moves for what the model reads, a map drawn as a list shows no ring, and
    // neither does a place that stands under the Project tab's own panel.
    free: () => !apart && !listed && !cover && !inHand() && !typing(),
    stands() {
      const { altitude } = place.state();
      if (active === PROJECT && altitude === "map") return null;
      // A draft in front was put there by the page, which nobody chose: the place to go back to is the one
      // that draft came from, and the draft is what would have had the front there.
      const came = cameFrom.get(active) ?? null;
      const { key, altitude: at } = came ?? { key: active, altitude };
      // The tab and the altitude it leaves, what the board says of itself there, the draft that would have
      // had the front there, with the altitude it is seen from; and what the move to the map does with the
      // keyboard's focus, which is not known yet.
      return { key, altitude: at, showing: board.showing(), rests: board.rests(), taken: board.taken(), draft: came && { tab: active, altitude }, keys: null };
    },
    show() {
      // The part being read is what the map looks for from here on: once it has come to the front and the
      // pane is at rest, and at each read.
      rings();
      const held = document.activeElement;
      const keys = lead(() => {
        show(PROJECT, true);
        place.turn("map", "page");
      });
      if (keys === null) {
        // The keyboard that is on the altitude control goes with the altitude: to the segment that is checked now.
        if (place.keyed() && place.focus() !== held) wait.left.keys = { from: held, to: document.activeElement };
      } else if (place.keyed()) {
        // The level that left handed the keyboard to the altitude control, where the key that was scrolling
        // a file would turn the board. Nobody asked for this move: the keyboard rests on the surface, which
        // no key drives, until the board is back.
        el.surface.focus({ preventScroll: true });
        wait.left.keys = { from: keys.from, to: el.surface };
      } else wait.left.keys = keys;
      place.seek();
      edge.say(waitLine(modelName()));
    },
    back(from) {
      if (!restore(from)) return false;
      edge.say(BACK_LINE);
      return true;
    },
    onStay() {
      // A board with nowhere to go back to stands at the map, and answers for itself again.
      edge.unsay(waitLine(modelName()));
      place.unseek(true);
      onMoved();
    },
    now,
    setTimeout: setTimer,
    clearTimeout: clearTimer,
  });

  // ───────────── the parts ─────────────

  const edge = createEdge({ strip: el.work ?? el.board.querySelector(".board-work"), before: el.surface });
  const tabs = createTabs({
    strip: el.tabs,
    panel: el.surface.id,
    onPick(key) {
      // The person has moved on from what a draft left on the board's edge.
      edge.notice("draft", null);
      goTo(key);
    },
  });

  /**
   * A press that asks her to carry on (Resume, Explain from here, Show this stop, Start over): the guide moves
   * first, and the board is then handed back, so the pane goes to the stop the guide is now at, whether or
   * not anything plays after the press. `afresh` is for a press that takes the walkthrough up from a stop of
   * the person's asking: that stop is shown at the altitude that suits it, whatever altitude they had chosen.
   */
  function carryOn(move, afresh = false) {
    place.pressed(() => {
      move();
      place.handBack(afresh);
    });
  }

  /** A press on one of the foot's buttons. Previous, Next and Pause move the guide and hand nothing back. */
  function transport(what) {
    const walk = walkOf(active);
    if (!walk || apart) return;
    if (what === "over") {
      // From the top, with nothing heard yet: the first stop is asked for at once, with no lead-in to wait for.
      carryOn(() => {
        place.forget(walk);
        onStop(walk, 0);
      });
    } else if (what === "play") {
      // Resume carries on what was paused. On a walkthrough the guide is not on, the button is Explain from here.
      const resumes = guide.walk === walk && guide.phase === "paused";
      carryOn(() => onTransport(what, walk), !resumes);
    } else place.pressed(() => onTransport(what, walk));
  }

  /**
   * The place says on itself whether the map is short of room (`data-short`): the cards under the pane fold
   * for it at the Map, each by its own sheet.
   */
  function fold() {
    if (placed) placed.dataset.short = String(short);
  }

  const measure = createMeasure();
  const atlas = createAtlas({
    measure,
    onPick: (pick) => place.pick(pick),
    onGo: (target) => place.go(target),
    // The map as a list is a change of what the pane shows: while the persona drives, it takes the board.
    onList(on) {
      listed = on;
      touched();
    },
    onDraw: onDraw && ((redraw) => onDraw(redraw)),
    onRoom(next) {
      short = next;
      fold();
    },
    modelName,
    files: () => home.paths(),
    apart,
  });
  const flow = createFlow({
    measure,
    questions: QUESTIONS,
    personaName,
    onPick: (pick) => place.pick(pick),
    onGo: (target) => place.go(target),
    onAsk,
    onOpen: (id) => walks.has(id) && show(`walk:${id}`),
    onKeep: () => {},
  });
  const home = createHome({
    source,
    onAsk,
    onGo: (target) => place.go(target),
    onClose: () => place.close(),
    onPick: (lines) => place.pick(lines && { kind: "lines", ...lines }),
    onAskLines,
    onFiles: () => touched(),
    onDraw: onDraw && ((redraw) => onDraw(redraw)),
    apart,
    // The part's card at the head of its files is the block the file came out of: a press on it is the
    // person going back up to the map, into that part.
    onUp: () => place.turn("map", "person"),
    pulls: change,
  });
  const foot = createFoot({
    apart,
    personaName,
    onTransport: transport,
    onLost: refocus,
    onStop(at) {
      const walk = walkOf(active);
      if (!walk) return;
      // Apart from the call nobody is asked to explain: the stop's lines are shown here, and the pick stays.
      if (apart) return void place.go({ stop: at + 1 });
      // Explain from here, or with no call Show this stop: the pick is let go, the guide goes to the stop that
      // was pointed at, and the board follows it there.
      carryOn(() => {
        place.pick(null, "page");
        onStop(walk, at);
      }, true);
    },
    onTake: () => place.take(),
    onHandBack: () => place.handBack(),
    onForget: () => place.pick(null),
  });
  // The sheet that opens a project lies over the board, and is reached from the project's name in the row.
  const opener = project ? createOpener({ host: el.board, open: project.open, addressOf: project.addressOf, go: project.go, page, fresh, pulls }) : null;
  const place = createPlace({
    levels: { map: atlas, flow, code: home },
    card: atlas.card,
    foot,
    apart,
    personaName,
    modelName,
    project: () => home.project(),
    // A project is opened at rest: a call's persona was told this project's name, and its thread reads this code.
    // So the name is a button at rest alone, and a press on it opens the sheet at rest alone, whatever made it.
    opens: () => resting && Boolean(opener?.ready()),
    onOpen(control) {
      if (resting) opener?.show(control);
    },
    onShowing() {
      look();
      drawTabs();
      tellPage();
    },
    onPick(pick) {
      look();
      onPick(pick);
    },
    onDriver() {
      look();
      tellPage();
    },
    onSay: (text) => edge.say(text),
  });
  const pieces = createPieces({
    el: {
      tools: el.boardTools,
      versions: el.versions,
      versionLabel: el.versionLabel,
      older: el.older,
      newer: el.newer,
      mode: el.mode,
      copy: el.copy,
      save: el.save,
    },
    page,
    say: edge.say,
    onFileOver,
    onFileMissed,
  });

  // The surface is the one panel of the tabs. It can be given the focus, for when what held it is gone.
  // A pull request's card stands over the pane, under the board's top edge.
  if (card) el.board.insertBefore(card, el.surface);
  el.surface.setAttribute("role", "tabpanel");
  el.surface.tabIndex = -1;
  placed = place.node;
  fold();
  watchGestures(place.node, owned);
  // The place stays first in the surface: what looks for a line of code finds the place's own first.
  el.surface.replaceChildren(cover?.node ?? place.node);

  // ───────────── the tabs and the surface ─────────────

  /** What the tab under `key` lays on the place, or `null` for a tab that has a sheet of its own. */
  function laidOf(key) {
    if (key === PROJECT) return { kind: "project" };
    const walk = walkOf(key);
    if (walk) return { kind: "walk", walk };
    const draft = makingOf(key);
    return draft ? { kind: "draft", call: key.slice(6), draft } : null;
  }

  /** The panel of the tab under `key`: the place for the project, a walkthrough and one being made. */
  const panelOf = (key) => (key === PROJECT && cover ? cover.node : laidOf(key) ? place.node : pieces.panel(key));

  function drawTabs() {
    const after = order.flatMap((key) => {
      const walk = walkOf(key);
      const draft = makingOf(key);
      const says = walk ? { title: walk.title, note: walkNote(walk, guide) } : draft ? makingTab(draft) : pieces.tab(key);
      return says ? [{ key, ...says }] : [];
    });
    // The project's tab says the altitude the place is at.
    tabs.draw([{ key: PROJECT, title: "Project", note: cover ? cover.note() : capital(place.state().altitude) }, ...after], active);
    el.board.dataset.tabs = String(after.length + 1);
    el.surface.setAttribute("aria-labelledby", tabs.idOf(active));
  }

  /** Where each panel was scrolled to when it last left the front: its scrolled elements and their offsets. */
  const places = new WeakMap();
  // A scroll says which element moved, whatever view it belongs to, so the board need not know the views' insides.
  el.surface.addEventListener(
    "scroll",
    ({ target }) => {
      const panel = panelOf(active);
      if (!panel?.contains(target)) return;
      if (!places.has(panel)) places.set(panel, new Map());
      places.get(panel).set(target, null);
    },
    { capture: true, passive: true },
  );
  function leave(panel) {
    for (const scrolled of places.get(panel)?.keys() ?? []) places.get(panel).set(scrolled, [scrolled.scrollTop, scrolled.scrollLeft]);
  }
  function comeBack(panel) {
    for (const [scrolled, at] of places.get(panel) ?? []) {
      if (!at || !scrolled.isConnected) continue;
      [scrolled.scrollTop, scrolled.scrollLeft] = at;
    }
  }

  /** Give the keyboard's focus to the tab in front, or to the surface where the tabs are not drawn. */
  function refocus() {
    if (!tabs.focus(active)) el.surface.focus({ preventScroll: true });
  }

  /**
   * Bring the tab under `key` to the front. `quiet` is for what the person did not ask for and is not finished:
   * the tab changes, and the board does not ask to be looked at.
   */
  function show(key, quiet = false) {
    const leaving = panelOf(active);
    const coming = panelOf(key);
    if (!coming) return;
    const focused = document.activeElement;
    if (leaving && leaving !== coming) leave(leaving);
    active = key;
    if (coming.parentElement !== el.surface) el.surface.append(coming);
    for (const panel of el.surface.children) panel.hidden = panel !== coming;
    // A sheet is where the person left it; the place draws the tab's own view, as that tab was left.
    if (leaving !== coming) comeBack(coming);
    const laid = laidOf(key);
    if (laid) place.lay(laid);
    pieces.front(key);
    drawTabs();
    // What held the focus is no longer drawn: the focus goes to the tab of what is.
    if (focused && focused !== document.body && focused.getClientRects().length === 0) refocus();
    look();
    if (!quiet) onShown();
    tellPage();
  }

  /**
   * The person goes to the tab under `key`: by a press on it, or by asking for what it holds. That is
   * theirs, the tab in front among them. Where the page has the map up and they leave it for another tab,
   * that tab is seen from the altitude the board would stand at had the page not moved (the one the page
   * took it from, or the chart of the answer's draft, where that would have had the front): the Map was
   * the page's choice, and the map itself is found as they last left it.
   */
  function goTo(key) {
    const from = key !== PROJECT && wait.left ? fronted() : null;
    // The page is told where the board comes to stand, and nothing of the map that was let go on the way.
    const held = letGo(from !== null);
    if (!from) return void show(key);
    if (laidOf(key)) {
      place.once(() => {
        show(key);
        place.turn(from.altitude, "page");
      });
    } else {
      // A sheet covers the place: the place is put back while it is still drawn, so each level's scroll is its own.
      place.turn(from.altitude, "page");
      show(key);
    }
    landed(held);
  }

  /** Put a tab's key in the place of a draft's, or take the draft's away when the board has that tab already. */
  function settle(draft, key) {
    const at = order.indexOf(draft);
    cameFrom.delete(draft);
    if (order.includes(key)) {
      if (at !== -1) order.splice(at, 1);
      return;
    }
    if (at === -1) order.push(key);
    else order[at] = key;
    tabs.rename(draft, key);
  }

  /** Whether the keyboard's focus is on a draft's tab or inside its panel: it has to go somewhere when the draft does. */
  const holdsFocus = (draft) => tabs.holdsFocus(draft) || (active === draft && Boolean(panelOf(draft)?.contains(document.activeElement)));

  /**
   * A draft will not be finished: its tab goes, the person is back where they were, and the board says so,
   * unless they stopped it themselves (`asked`) and know.
   */
  function dropDraft(call, asked = false) {
    const key = `draft:${call}`;
    if (!order.includes(key)) return;
    const held = holdsFocus(key);
    const back = cameFrom.get(key);
    const front = active === key;
    order.splice(order.indexOf(key), 1);
    cameFrom.delete(key);
    // A draft that waited behind the map, and would have had the front, would have given it back.
    const waited = wait.left?.draft?.tab === key;
    if (waited) wait.left.draft = null;
    const wasWalk = making.delete(call);
    if (!wasWalk) pieces.drop(call);
    if (front) {
      place.once(() => {
        show(back && (back.key === PROJECT || order.includes(back.key)) ? back.key : PROJECT, true);
        // A walkthrough's draft took the place to the chart: the place goes back to the altitude it was at,
        // unless the tab it goes back to is a walkthrough she is playing with the altitude hers: that one came
        // forward at the altitude her stop is shown at now.
        const { driver, lens } = place.state();
        if (wasWalk && back && !(driver === "persona" && lens === "persona")) place.turn(back.altitude, "page");
      });
    } else drawTabs();
    if (held) refocus();
    if (!failed && !asked) edge.notice("draft", apart ? DROPPED_APART : DROPPED);
    if (waited) onMoved();
    onNews();
  }

  /** The model has done with what it read for: no part wears a ring. */
  function unring() {
    read = [];
    whole = null;
    rings();
  }

  /** The board's own sign that the model is at work: on a question, or on the map. */
  function mark() {
    const working = busy.question || busy.drawing;
    el.board.dataset.busy = String(working);
    el.surface.setAttribute("aria-busy", String(working));
  }

  // The place starts with the project laid on it, and is the surface's one panel so far.
  pieces.front(PROJECT);
  drawTabs();
  void home.refresh().then(() => place.redraw());

  const board = {
    /**
     * Take one `board` or `walk` event from the brain. A `failed` event may also come from the page, for what a
     * question was still making when it ended without an answer; `cancelled` on it says the person cancelled
     * that question.
     */
    handle(event) {
      const isWalk = event.type === "walk";
      const draft = `draft:${event.call}`;
      if (event.op === "open") {
        if (isWalk) making.set(event.call, { title: "", labels: [] });
        else pieces.open(event.call);
        order.push(draft);
        const { spot } = place.state();
        // Where the person was is where the board would stand without a move of the page's own: the map it
        // has up for the wait is not where they were.
        const from = fronted();
        cameFrom.set(draft, { key: from.tab, altitude: from.altitude });
        // A new try: what the last one left on the board's edge is no longer news.
        edge.notice("draft", null);
        // It takes the front only where nothing is being read: from the welcome, and not while the person is
        // typing there, in the box that finds a file; and from the Project tab's Flow page. Where the page
        // has the map up for the wait it opens behind the map, and is in front only for a board that is told
        // of this one: that board is told where this one would stand without the page's move.
        const welcome = from.altitude === "code" && spot.file === null && spot.part === null && !typing();
        const fronts = from.tab === PROJECT && (welcome || from.altitude === "flow");
        if (fronts && !wait.left) {
          place.once(() => {
            show(draft, true);
            // A walkthrough that is being made is seen from the Flow: its stops' names, as they are settled.
            if (isWalk) place.turn("flow", "page");
          });
        } else {
          drawTabs();
          if (fronts) {
            wait.left.draft = { tab: draft, altitude: isWalk ? "flow" : from.altitude };
            onMoved();
          }
        }
        return onNews();
      }
      if (event.op === "draft") {
        if (!isWalk) {
          if (pieces.draft(event)) drawTabs();
          return;
        }
        const held = making.get(event.call);
        if (!held) return;
        const next = { title: typeof event.title === "string" ? event.title : held.title, labels: Array.isArray(event.labels) ? event.labels : held.labels };
        making.set(event.call, next);
        if (active === draft) place.lay(laidOf(draft));
        if (next.title !== held.title) drawTabs();
        return;
      }
      if (event.op === "failed") return dropDraft(event.call, event.cancelled === true);
      if (event.op === "go") {
        if (!walks.has(event.id)) return;
        // Something came of the wait: the board is the walkthrough's from here.
        const held = letGo(true);
        // An answer that moves a walkthrough hands the board back to it, at the altitude that suits the stop.
        place.once(() => {
          show(`walk:${event.id}`);
          place.handBack(true);
        });
        landed(held);
        return;
      }
      if (event.op !== "done") return;
      const key = isWalk ? `walk:${event.id}` : `piece:${event.id}`;
      const held = holdsFocus(draft);
      if (isWalk) {
        walks.set(event.id, { id: event.id, title: event.title, stops: event.stops });
        making.delete(event.call);
        place.setWalks([...walks.values()]);
      } else pieces.put(event);
      // The draft's tab becomes the finished thing's, and a piece's draft panel goes.
      settle(draft, key);
      if (!isWalk) pieces.drop(event.call);
      // Something came of the wait: the board is what landed from here.
      const from = wait.left;
      const lent = letGo(true);
      // A sheet lands over what the person had in front, and leaves it as they had it: where the page has the
      // map up, the board is first put back where it was taken from, with nothing of that seen, and the sheet
      // comes forward in the same frame. A walkthrough comes forward from the map, which is its ground.
      if (from && !isWalk) restore(from);
      // The tab that comes forward and the altitude it is seen from are one move of the pane: the level that
      // was on screen gives way as it stood, and is not drawn for the walkthrough it is left for.
      place.once(() => {
        show(key);
        if (isWalk) {
          // A finished walkthrough comes to the front with the board following it. In a call the persona is
          // about to lead in to it, so it is seen from the Flow at once.
          place.handBack();
          if (live) place.turn("flow", "page");
        }
      });
      landed(lent);
      if (held) refocus();
      const stops = isWalk ? event.stops.length : 0;
      edge.say(isWalk ? `A walkthrough is on the board: “${event.title}”, ${stops} ${stops === 1 ? "stop" : "stops"}.` : `On the board: “${event.title}”.`);
    },
    /**
     * The guide is at stop `at` of `walk`. The walkthrough comes to the front when this starts it or the person
     * asked for it; when the guide moves on by itself the tab only says so, and the person stays where they are.
     * So do they when the page itself picks the walkthrough back up (`quiet`), after a spoken command paused it:
     * nobody asked to be shown it. The place draws the stop when it is told what the guide is doing, which follows.
     */
    showStop(walk, at, quiet = false) {
      walk.at = at;
      // A walkthrough the board no longer holds, or holds a newer making of, has no tab to show.
      if (walks.get(walk.id) !== walk) return;
      const key = `walk:${walk.id}`;
      const own = guide.walk === walk && PLAYING.includes(guide.phase);
      if (active !== key) {
        if (!own && !quiet) show(key);
        return;
      }
      // Its tab is in front already, but the board itself may be out of sight: a walkthrough that starts, or that
      // the person moved, is worth looking at now.
      if (!own) onShown();
    },
    /** The guide changed what it is doing. */
    setGuide(next) {
      guide = next;
      place.guided(next);
      drawTabs();
    },
    /**
     * Bring a walkthrough or a piece to the front, by its id. `kind` says which, for an id both have; without
     * it a piece comes first.
     *
     * @param {string} id
     * @param {"walk"|"piece"} [kind]
     */
    open(id, kind) {
      if (kind !== "walk" && pieces.has(id)) goTo(`piece:${id}`);
      else if (kind !== "piece" && walks.has(id)) goTo(`walk:${id}`);
      else owned();
    },
    /** Bring a walkthrough to the front and hand the board back to it: the pane goes to its stop. */
    follow(id) {
      if (!walks.has(id)) return;
      owned();
      place.once(() => {
        show(`walk:${id}`);
        place.handBack();
      });
    },
    /**
     * Read the files again: the person attached one. With the project's code in front, a file that is new is
     * opened, unless something is picked: a pick stays with what it was made on. Whether it may is settled as
     * the file is attached and checked again once the list is read. The project's code is in front too where
     * the page took the board from it to the map for the wait: the file is the person's own, and opening it
     * takes the board from the map, which is found as they last left it.
     */
    async refresh() {
      const free = () => {
        const { tab, altitude } = fronted();
        return tab === PROJECT && altitude === "code" && !place.state().pick;
      };
      const may = free();
      const attached = await home.refresh();
      place.redraw();
      if (!(attached && may && free())) return;
      const held = letGo(true);
      place.go({ file: attached });
      landed(held);
    },
    walk: (id) => walks.get(id) ?? null,
    /**
     * The tab in front and the altitude the place is at: where a board that begins to be told of this one
     * opens, while the persona has no walkthrough in hand. While the page has the map up for a wait it is
     * where this board would stand without that move, which is told to no other board: where the page took
     * the board from, or the draft that has opened since and would have had the front there, at its chart.
     *
     * @returns {{tab: string, altitude: import("./board/place.js").Altitude}}
     */
    front: fronted,
    /**
     * Bring the tab another board has in front to the front here, at its altitude: nobody's press. A tab this
     * board does not hold is left where it is.
     *
     * @param {{tab: string, altitude: import("./board/place.js").Altitude}} front
     */
    bring({ tab, altitude }) {
      place.once(() => {
        if (tab === PROJECT || order.includes(tab)) show(tab, true);
        if (laidOf(active)) place.turn(altitude, "page");
      });
    },
    /**
     * How far a walkthrough has been played: the stop it was last shown at, the stops heard, and whether it
     * was played out.
     *
     * @param {string} id
     * @returns {{at: number, heard: number[], ended: boolean}|null} `null` for one the board does not hold
     */
    progress(id) {
      const walk = walks.get(id);
      return walk ? { at: walk.at ?? 0, ...place.progress(walk) } : null;
    },
    /**
     * Take how far a walkthrough has been played as the board that plays it says.
     *
     * @param {string} id
     * @param {{at: number, heard: number[], ended: boolean}} said
     */
    recall(id, { at, heard, ended }) {
      const walk = walks.get(id);
      if (!walk) return;
      walk.at = at;
      place.recall(walk, { heard, ended });
      drawTabs();
    },
    /**
     * Whether a pick names something this board holds (`holdsPick`).
     *
     * @param {unknown} pick
     * @returns {boolean}
     */
    holds: (pick) => holdsPick(pick, { map: charted, walk: (id) => walks.get(id), paths: home.paths() }),
    /**
     * The walkthrough the guide is playing, as the board was last told: the stop it is at, how many it has, and
     * whether its tab is the one in front. `null` while the guide plays none that the board holds.
     *
     * @returns {{id: string, stop: number, stops: number, front: boolean, walk: Walk}|null} `stop` counts from 1
     */
    playing() {
      const { walk } = guide;
      if (!walk || !PLAYING.includes(guide.phase) || walks.get(walk.id) !== walk) return null;
      return { id: walk.id, stop: guide.at + 1, stops: walk.stops.length, front: active === `walk:${walk.id}`, walk };
    },
    /**
     * What is in front of the person, for a question to carry. While the page has the map up for a wait, that
     * is what stood in front of them where the page took the board from: the page went to the map, and they
     * did not.
     *
     * @returns {import("./brain/ask.js").Showing|null}
     */
    showing() {
      // What the person pointed at goes with their question from any tab: a pick outlives a change of tab.
      // A stop that is pointed at is seen from the altitude the board would stand at without the page's
      // move, and not from the map.
      if (place.state().pick) {
        const picked = place.showing();
        return wait.left && picked?.kind === "walk" ? { ...picked, altitude: fronted().altitude } : picked;
      }
      if (wait.left) return wait.left.showing;
      if (active.startsWith("piece:")) return { kind: "piece", id: active.slice(6) };
      return laidOf(active) ? place.showing() : null;
    },
    /**
     * Whether the person has the board, as the persona is to be told: on the walkthrough's own tab once they
     * took it, and on any other tab while her walkthrough plays behind it. While the page has the map up for a
     * wait, as it was where the page took the board from.
     */
    taken() {
      if (wait.left) return wait.left.taken;
      const { walk } = guide;
      const hers = walk && PLAYING.includes(guide.phase) && walks.get(walk.id) === walk ? `walk:${walk.id}` : null;
      return laidOf(active) ? place.state().taken || (hers !== null && active !== hers) : hers !== null;
    },
    /**
     * Where the place rests, as the persona is to be told of it (`restsOn`). What the person pointed at is
     * where they are only while it is in front of them: a sheet in front, or an altitude that does not draw
     * it, is where they are now. While the page has the map up for a wait, the person rests where the page
     * took the board from: the persona is told nothing of the page's own move.
     *
     * @returns {import("./pair.js").Rest|null}
     */
    rests() {
      if (wait.left) return wait.left.rests;
      const { altitude, lens } = place.state();
      const showing = active.startsWith("piece:") ? { kind: "piece", id: active.slice(6) } : laidOf(active) ? place.rests() : null;
      return restsOn({ playing: this.playing(), taken: this.taken(), altitude, lens, showing });
    },
    /** The place's own moves and where it stands, for the phrases the page answers and for whoever stages it. */
    place: {
      turn(to, by) {
        let turned = false;
        const turn = () =>
          place.once(() => {
            // The place is what turns: a sheet in front gives way to the project.
            if (!laidOf(active)) show(PROJECT);
            turned = place.turn(to, by);
          });
        // What the person asks for by name is theirs, where the board is there already too.
        if (theirs(by)) {
          owned();
          turn();
        } else byPage(turn);
        return turned;
      },
      go(target, by) {
        if (theirs(by)) owned();
        return place.go(target, by);
      },
      // A pick the page takes for a question or gives back, or one made on a phone, is no press on this board.
      pick(next, by) {
        if (!theirs(by)) return byPage(() => place.pick(next, by));
        owned();
        return place.pick(next, by);
      },
      take() {
        owned();
        return place.take();
      },
      handBack() {
        owned();
        return place.handBack();
      },
      state: () => place.state(),
    },
    /**
     * The stop of the walkthrough whose tab is in front, from 1: there is something to drive. 0 while the tab
     * in front is no walkthrough's.
     */
    walking() {
      const walk = walkOf(active);
      return walk ? (guide.walk === walk ? guide.at : (walk.at ?? 0)) + 1 : 0;
    },
    /** The stop of the walkthrough whose tab is in front, `null` while the tab in front is no walkthrough's. */
    stopInFront() {
      const walk = walkOf(active);
      return walk ? (walk.stops[guide.walk === walk ? guide.at : (walk.at ?? 0)] ?? null) : null;
    },
    /**
     * The walkthrough the persona has in hand, playing or paused, while another tab is in front (`behindOf`).
     *
     * @returns {Walk|null}
     */
    behind: () => behindOf({ guide, front: walkOf(active) ?? null, held: (id) => walks.get(id) }),
    /**
     * The map in force changed. The board opens on the map once a model has drawn one; a map that lands later
     * moves nothing, and the Map segment wears a mark until the map is looked at.
     *
     * @param {import("./brain/map.js").ProjectMap|null} map
     * @param {import("./board/place.js").Standing} how
     * @param {"loaded"|"drawn"|"redrawn"|"standing"} [why] what changed: a map was read, a drawing landed, or
     *   only how the map stands
     */
    setMap(map, how, why = "loaded") {
      const first = !mapped;
      mapped = true;
      charted = map;
      standing = how;
      place.setMap(map, how);
      const { altitude, spot, pick } = place.state();
      const untouched = active === PROJECT && order.length === 0 && altitude === "code" && spot.file === null && pick === null;
      if (first && how.drawn && untouched) place.turn("map", "page");
      else if (why === "drawn" || why === "redrawn") place.news();
    },
    /** Bring the project's tab to the front at the Map: a map drawn inside a question comes forward as a finished piece does. */
    showMap() {
      // A map that landed, or that the person asked to see, is not the wait's to take back.
      letGo();
      place.once(() => {
        show(PROJECT);
        place.turn("map", "page");
      });
    },
    /** The titles of what the model put up, oldest first. */
    titles: () => [...[...walks.values()].map((walk) => walk.title), ...pieces.titles()],
    /** Whether a question is at work or waiting, for the board's own sign of it. */
    busy(working) {
      busy = { ...busy, question: working };
      mark();
      edge.busy(working);
      place.setAsking(working);
    },
    /**
     * What the model is doing, said on the board's top edge: `null` when it is doing nothing, or the sentence
     * for it (`line`), the name the sentence starts with (`who`, optional) and what the strip's Cancel button
     * does (`onCancel`, optional). A question is at work from its first sentence until `null`: the wait for
     * its answer (`board/wait.js`) runs between the two, and its rings go with it. A map the page has up for
     * the wait stays up at `null` while another question waits its turn (`waiting`), and for that one; with
     * none it goes back, at once or when it has been up for its least time. It goes back as it stood: the
     * strip's going changes the pane's height, and the map hears of that only once it is out of sight.
     *
     * @param {import("./board/edge.js").Work|null} state
     */
    work(state) {
      const held = edge.holdsFocus();
      const [began, ended] = [Boolean(state) && !atWork, !state && atWork];
      // A new question: what a draft of the last one left on the board's edge is no longer news.
      if (began) edge.notice("draft", null);
      atWork = Boolean(state);
      const tell = () => {
        edge.work(state);
        // The button that was pressed goes with the strip.
        if (held && !state?.onCancel) refocus();
        if (began) {
          wait.begin();
          stood = here();
        } else if (!state) {
          // A question that ended with no word of its reading, as when its call ended, lets its rings go here.
          if (ended && reader === "question") unring();
          wait.end(waiting() > 0);
        }
      };
      // The strip loses its button or goes, which makes the pane taller, and the board may go back from the
      // map in the same task: the map keeps the box it had while it is still seen.
      if (!state && wait.left !== null) place.steady(tell);
      else tell();
    },
    /**
     * A drawing of the map that the page asked for, said on a line of its own under the question's strip, with
     * its own Cancel; `null` when none is under way.
     *
     * @param {import("./board/edge.js").Work|null} state
     */
    drawing(state) {
      const held = edge.holdsFocus();
      busy = { ...busy, drawing: Boolean(state) };
      mark();
      edge.drawing(state);
      if (held && !edge.holdsFocus()) refocus();
    },
    /**
     * A notice on the board's top edge about the board's own subject: `model` when no model is connected,
     * `question` for a question that failed, `project` when the project the address named is not shown. `text`
     * is its sentence, or `null` to take the notice away.
     *
     * @param {string} key
     * @param {string|null} text
     * @param {"info"|"caution"} [kind]
     */
    notice(key, text, kind) {
      if (key === "question") {
        failed = Boolean(text);
        if (failed) edge.notice("draft", null);
      }
      edge.notice(key, text, kind);
    },
    /**
     * The model's step reads a file, or with `null` it has done with what it read for. The part the file is
     * in wears the whole ring on the map, and the parts read before it keep a faint one: the wait is seen as
     * a way across the map. A step of a question that reads a file in no part, or no file at all (`""`: a
     * search, an answer being written), leaves no part being read: the whole ring steps back to a faint one.
     * The first ring of the question at work brings the map to the front where nobody has the board
     * (`board/wait.js`), and while the page has it up each part the model comes to is brought into sight. A
     * drawing of the map that the page asked for lights its rings as it did: a file in no part lights none
     * and changes none, and nothing moves for it.
     *
     * @param {string|null} path the file the step reads; `""` for a step of a question that reads none
     * @param {"question"|"drawing"} [by] what the model reads for: the question at work, or a drawing of the
     *   map that the page asked for
     */
    reading(path, by = "drawing") {
      if (path === null) return unring();
      const part = partOf(charted, path);
      if (part === null) {
        if (by !== "question" || whole === null) return;
        whole = null;
        return rings();
      }
      read = [...read.filter((one) => one !== part), part];
      whole = part;
      reader = by;
      rings();
      if (by !== "question") return;
      const held = wait.left !== null;
      byPage(() => wait.ring());
      // The move that brings the map up asks for the first ring's part itself.
      if (held) place.seek();
    },
    /**
     * Whether the board's pane is moving, or is owed a move (the way back from the map, which waits for the
     * map to have been up long enough), and the way to end every move at once, an owed one made first: for a
     * script that needs the page at rest. The Project tab's own panel (`cover`) moves too, and is counted here.
     */
    motion: {
      busy: () => place.motion.busy() || wait.owes || Boolean(cover?.busy?.()),
      settle() {
        wait.settle();
        place.motion.settle();
        cover?.settle?.();
      },
    },
    /** A sentence for the board's status line: said once to assistive technology. */
    say: (text) => edge.say(text),
    /**
     * Whether a call is on, or on its way: a live one is when a question on the board can be asked, and when a
     * pick goes with the next one; either is when no other project is opened.
     */
    setLive(on, joining = false) {
      // The place draws itself again when a call comes on or goes: a call on its way changes only the row.
      const drawn = live !== on;
      live = on;
      resting = !on && !joining;
      if (!resting) opener?.close();
      home.setLive(on, joining);
      place.setLive(on);
      if (!drawn) place.redraw();
    },
    /**
     * What the server says of its projects, or `null` while it has not said: whether one may be opened from
     * this page, and which there are.
     *
     * @param {import("./project.js").Listing|null} said
     */
    setProjects(said) {
      opener?.set(said);
      place.redraw();
    },
    /** The persona who is named, or the model, changed: the place writes its names again. */
    named: () => place.redraw(),
    /** What the Project tab says under its name changed, on a page whose tab has a panel of its own (`cover`). */
    noted: drawTabs,
    /**
     * Give the Project tab a panel of its own from now on, as `cover` does from the start: for a page that learns
     * its project is one this server started once the server has said.
     *
     * @param {{node: HTMLElement, note: () => string}|null} panel `null` gives the tab back to the place
     */
    setCover(panel) {
      cover = panel;
      if (active === PROJECT) el.surface.replaceChildren(cover?.node ?? place.node);
      drawTabs();
    },
    /** Whether the sheet that opens a project may be opened now: at rest, where the server lets one be opened. */
    opensSheet: () => resting && Boolean(opener?.ready()),
    /**
     * Open the sheet that opens a project, for a press on `control` that is not the place's own: the name in
     * the row of a tab with a panel of its own (`cover`). At rest alone, as the place's name opens it.
     *
     * @param {HTMLElement} control
     */
    openSheet(control) {
      if (resting) opener?.show(control);
    },
    /**
     * The pull request open on the board changed: the map rings the parts its change touches, and the Code
     * altitude lists its changed files.
     *
     * @param {object|null} card its card, `null` while none is open
     * @param {object[]} [rows] the rows of its index read so far
     */
    changed(card, rows = []) {
      atlas.changed(changeMarks(card));
      home.setChange(card ? { card, rows } : null);
    },
    /** Give the keyboard's focus to the tab in front: where a link that skips to the board lands. */
    focus: refocus,
    clear() {
      walks.clear();
      making.clear();
      pieces.clear();
      order.length = 0;
      cameFrom.clear();
      guide = { walk: null, at: 0, phase: "idle", why: null };
      failed = false;
      // What the model read was read for a question of the conversation that is gone, and so was the map the
      // page may have brought up for it: there is nowhere to take the board back to.
      unring();
      letGo();
      edge.notice("draft", null);
      edge.notice("question", null);
      // The board is as it opens: no file, and the map where a model has drawn one. It is one move of the
      // pane from what was on screen: nothing of the Project tab's own is put there on the way.
      place.once(() => {
        place.guided(guide);
        place.setWalks([]);
        place.pick(null, "page");
        show(PROJECT, true);
        place.close();
        place.turn(standing.drawn ? "map" : "code", "page");
      });
    },
  };
  // What the page tells its board of the model's work, the guide, the map and the call is the page's own
  // doing: where it leaves the board is no press of anybody's (`byPage`). What the page passes on of the
  // person's own asking (`open`, `follow`, `refresh`, the place's moves) is theirs, and is not among these.
  for (const telling of ["handle", "showStop", "setGuide", "bring", "recall", "setMap", "busy", "setLive", "setProjects", "named", "clear"]) {
    const tell = board[telling];
    board[telling] = (...given) => byPage(() => tell(...given));
  }
  return board;
}
