/**
 * The place's bearings: where the board stands, with nothing drawn.
 *
 * Three things are kept apart, each with one writer. The walkthrough's stop
 * is the guide's: this module is told it and never moves it. The person's
 * place on each tab (the part they went into, the file and lines they are
 * on) is written by the person's own presses. The pick is the one thing the
 * person pointed at for their next question.
 *
 * On a walkthrough's tab the pane is drawn from the walkthrough's stop while
 * the board follows it, and from the person's place once they have the
 * board. Going somewhere (a part, a link, a file, another stop) takes the
 * board; a hand-back returns it.
 *
 * The altitude is the lens the place is seen through, and it is kept apart
 * from who has the board. While the persona plays a walkthrough and the
 * board follows, each stop takes the pane to the altitude that suits it:
 * that is her view. Once the person chooses another altitude there, the
 * lens is theirs: the board goes on following her stops, shown from the
 * altitude they chose. Choosing the altitude her stop would be shown at
 * gives the view back to her; so does the walkthrough's end, starting it
 * over, and taking it up from a stop they asked for. A change of altitude
 * never takes the board, and going somewhere never changes the lens: a
 * board that is handed back is seen through it again.
 *
 * Every rule here runs without a page, so each can be held by a test:
 * `place.js` draws what this module says.
 */
import { partOf } from "../brain/map.js";
import { lineRange } from "../code.js";
import { traceOf } from "../map/flow.js";
import { count, fileCount, fileName, lower } from "../names.js";
import { whereOf as onTheMap } from "./atlas.js";

/** @typedef {import("../guide.js").Walk} Walk */
/** @typedef {import("../brain/ask.js").Showing} Showing */
/** @typedef {import("./place.js").Altitude} Altitude */
/** @typedef {import("./place.js").Pick} Pick */
/** @typedef {import("./place.js").Spot} Spot */
/** @typedef {import("./place.js").Laid} Laid */
/** @typedef {import("./place.js").Target} Target */
/** @typedef {import("./place.js").View} View */

/** The altitudes, highest first. */
export const ALTITUDES = Object.freeze(["map", "flow", "code"]);
/** The guide's phases in which it is playing a walkthrough, and moves from stop to stop by itself. */
const PLAYING = ["lead-in", "asked", "telling", "reading"];
/** Nowhere: the place of a person who has gone into nothing. */
const NOWHERE = Object.freeze({ part: null, file: null, lines: null });

const isLines = (stop) => typeof stop?.path === "string";
const partNamed = (map, id) => (id && map?.parts.find((part) => part.id === id)) || null;
const linkOf = (map, { from, to }) => map?.links.find((link) => link.from === from && link.to === to) ?? null;
const firstFile = (map, id) => partNamed(map, id)?.files[0]?.path ?? null;
const samePick = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** Whether two tabs lay the same thing on the place: the project, one walkthrough, or one draft. */
const sameTab = (a, b) => Boolean(a) && a.kind === b.kind && (a.kind !== "walk" || a.walk === b.walk) && (a.kind !== "draft" || a.call === b.call);

/**
 * Whether what is picked is drawn in the pane at an altitude: a part or a link on the map, a stop on the chart
 * of its own walkthrough, lines in their file. A pick outlives a change of altitude and of tab, so it may be
 * pointed at from somewhere the person no longer is.
 *
 * @param {Pick} pick
 * @param {Altitude} altitude
 * @param {{walk?: Walk|null, file?: string|null}} [shown] the walkthrough laid on, and the file the Code shows
 * @returns {boolean}
 */
export function inPane(pick, altitude, { walk = null, file = null } = {}) {
  if (pick.kind === "part" || pick.kind === "link") return altitude === "map";
  if (pick.kind === "stop") return altitude === "flow" && walk !== null && pick.walk === walk.id;
  return altitude === "code" && pick.path === file;
}

/**
 * The part a stop is in, on the map in force. A stop on lines is placed by its file, the way the server
 * places one; the part it was stamped with names a part of whichever map stood when the walkthrough was made,
 * and is not read. A stop on a part names its part, and is in none when the map lacks it.
 *
 * @param {object|null|undefined} stop
 * @param {import("../brain/map.js").ProjectMap|null} map
 * @returns {string|null} the part's id
 */
export function partAt(stop, map) {
  if (!stop || !map) return null;
  if (isLines(stop)) return partOf(map, stop.path);
  return partNamed(map, stop.part) ? stop.part : null;
}

/**
 * The altitude that suits a stop, which is where the persona drives and where a hand-back goes while the
 * altitude is hers to choose: the map for a stop on a part (the flow, for a part the map in force lacks), the
 * code for a stop on lines, and the flow while she leads in to a walkthrough's first stop with nothing heard
 * yet and when the walkthrough has ended.
 *
 * @param {{walk: Walk, at: number, phase: string}} stop the walkthrough, its stop from 0, and the guide's
 *   phase for it (`apart` when the guide is not on it)
 * @param {import("../brain/map.js").ProjectMap|null} map
 * @param {Set<number>} [heard] the stops the guide moved on from
 * @returns {Altitude}
 */
export function suits({ walk, at, phase }, map, heard = new Set()) {
  if (phase === "idle") return "flow";
  if (phase === "lead-in" && at === 0 && heard.size === 0) return "flow";
  const stop = walk.stops[at];
  if (isLines(stop)) return "code";
  return partAt(stop, map) ? "map" : "flow";
}

/**
 * The lines of the file on screen that stand for the pick: the picked lines themselves, a picked stop's
 * lines, or the line a picked link is shown at.
 */
function markOf(pick, file, map, walks) {
  if (!pick || !file) return null;
  if (pick.kind === "lines") return pick.path === file ? { start: pick.start, end: pick.end, note: "" } : null;
  if (pick.kind === "stop") {
    const stop = walks.find((walk) => walk.id === pick.walk)?.stops[pick.stop - 1];
    return isLines(stop) && stop.path === file ? { start: stop.start, end: stop.end, note: `Stop ${pick.stop} picked` } : null;
  }
  if (pick.kind === "link") {
    const at = linkOf(map, pick)?.at;
    return at && at.path === file ? { start: at.line, end: at.line, note: "Link picked" } : null;
  }
  return null;
}

/**
 * What the Code altitude shows for a view: the file, the part whose files stand first in the list, the lines
 * to light, the lines to bring into sight, and the lines that wear the pick's mark. While the board follows a
 * walkthrough that is the stop's file with its lines lit, or for a stop on a part, the part's first file with
 * nothing lit. Otherwise it is the person's own file, with gold only where the stop in play's lines are in it.
 *
 * @param {Pick<View, "map"|"walk"|"walks"|"at"|"taken"|"spot"|"pick">} view
 * @returns {{file: string|null, part: string|null, lit: {start: number, end: number}|null,
 *   see: {start: number, end: number}|null, marked: {start: number, end: number, note: string}|null}}
 */
export function codeOf({ map, walk, walks = [], at, taken, spot, pick }) {
  const stop = walk ? walk.stops[at] : null;
  const following = Boolean(walk) && !taken;
  const part = following ? partAt(stop, map) : (spot.part ?? (spot.file ? partOf(map, spot.file) : null));
  const file = following ? (isLines(stop) ? stop.path : firstFile(map, part)) : spot.file;
  const lit = isLines(stop) && stop.path === file ? { start: stop.start, end: stop.end } : null;
  return { file, part, lit, see: following ? null : spot.lines, marked: markOf(pick, file, map, walk && !walks.includes(walk) ? [...walks, walk] : walks) };
}

/**
 * What is in front of the person, for a question to carry: what is picked, else what the tab in front shows
 * from the altitude the place is at.
 *
 * @param {object} given
 * @param {Altitude} given.altitude
 * @param {Laid} given.tab
 * @param {number} given.at the walkthrough's stop, from 0
 * @param {boolean} given.taken whether the person has the board on this tab
 * @param {Spot} given.spot the person's place on this tab
 * @param {Pick|null} given.pick
 * @param {import("../brain/map.js").ProjectMap|null} given.map
 * @param {string|null} [given.onScreen] the file whose lines are on screen at the Code altitude, when the
 *   caller knows: a file that is on its way, did not load or is gone is not showing
 * @returns {Showing|null}
 */
export function showingOf({ altitude, tab, at, taken, spot, pick, map, onScreen }) {
  if (pick?.kind === "lines") return { kind: "file", path: pick.path, start: pick.start, end: pick.end, ...(pick.at ? { at: pick.at } : {}) };
  if (pick?.kind === "link") return { kind: "link", from: pick.from, to: pick.to };
  if (pick?.kind === "part") return { kind: "part", id: pick.id };
  if (pick?.kind === "stop") return { kind: "walk", id: pick.walk, stop: pick.stop, altitude };
  const file = spot.file !== null && (onScreen === undefined || onScreen === spot.file) ? spot.file : null;
  if (tab.kind === "walk") {
    const stop = tab.walk.stops[at];
    if (taken && altitude === "code" && file && file !== stop.path) return { kind: "file", path: file };
    if (taken && altitude === "map" && spot.part && spot.part !== partAt(stop, map)) return { kind: "part", id: spot.part };
    return { kind: "walk", id: tab.walk.id, stop: at + 1, altitude };
  }
  if (tab.kind !== "project") return null;
  if (altitude === "code") return file ? { kind: "file", path: file } : null;
  if (altitude === "map") return spot.part ? { kind: "part", id: spot.part } : map ? { kind: "map" } : null;
  return null;
}

/**
 * A picked part, link or stop as the status line names it: "The desk", "The link from the desk to the
 * server", "Stop 4". Lines are not named here: the code says them where they are picked.
 *
 * @returns {string} empty for a part or a link the map does not have
 */
function called(pick, map) {
  if (pick?.kind === "part") return partNamed(map, pick.id)?.name ?? "";
  if (pick?.kind === "stop") return `Stop ${pick.stop}`;
  if (pick?.kind !== "link") return "";
  const [from, to] = [partNamed(map, pick.from), partNamed(map, pick.to)];
  return from && to ? `The link from ${lower(from.name)} to ${lower(to.name)}` : "";
}

/**
 * Where the subject is at the view's altitude, in words for the place's row: its name, and what more there
 * is to say of it.
 *
 * @param {View} view
 * @param {{name: string, files: number, more?: number, atLeast?: boolean}} project the code's own name, how
 *   many of its files are listed, and how many it has past those
 * @returns {{name: string, more: string, code: boolean, moreCode: boolean, title: string, project: boolean, head: string}}
 *   `code` and `moreCode` say the words are a file's name or its lines, set in the code face; `title` is the
 *   whole path of a file the name cuts short; `project` says the name is the project's own, and no part's,
 *   file's or stop's; `head` is the project's own name, whatever the name is of: empty while the project has
 *   none to show
 */
export function whereOf(view, project) {
  const { altitude, map, walk, draft, walks, at, code } = view;
  const title = map?.name || project.name;
  const plain = { code: false, moreCode: false, title: "", project: false, head: title };
  if (altitude === "flow") {
    if (walk) return { ...plain, name: `Stop ${at + 1} of ${walk.stops.length}`, more: walk.stops[at].label };
    if (draft) return { ...plain, name: "Choosing the stops…", more: draft.title };
    return { ...plain, name: title, more: walks.length === 0 ? "no walkthrough yet" : count(walks.length, "walkthrough"), project: true };
  }
  if (altitude === "code") {
    const part = partNamed(map, code.part);
    if (code.file) {
      const lines = code.lit ?? code.marked;
      const more = lines ? `· ${lineRange(lines.start, lines.end)}` : part ? `in ${lower(part.name)}` : "";
      // A stop on a file outside the project's folder is named by its path from the repository's top, whole.
      const stop = walk?.stops[at];
      const shown = stop?.shown && stop.path === code.file ? stop.shown : null;
      return { ...plain, name: shown ?? fileName(code.file), more, code: true, moreCode: Boolean(lines), title: shown ?? code.file };
    }
    if (part) return { ...plain, name: part.name, more: "no file of its own" };
    return { ...plain, name: title, more: fileCount(project), project: true };
  }
  // The Map's words are the atlas's own to say. With no map there is only the project to name; with one, the
  // name is the project's wherever it is the map's own and no part's.
  const { name, more } = onTheMap(view);
  const own = !map || (name === map.name && !map.parts.some((part) => part.name === name));
  return { ...plain, name: name || title, more, project: own };
}

/**
 * @typedef {object} Change what a move did, for whoever draws the place
 * @property {{from: Altitude, to: Altitude}|null} turned the altitude changed
 * @property {"person"|"persona"|"page"|null} by whose move it was
 * @property {boolean} reveal whether what is in play or picked is to be brought into sight
 * @property {string} arrived the altitude the place arrived at, as the status line says it ("Map.", "Code:
 *   desk.js, in the desk."), when it turned. It is said for the person's own move; of a move that is not
 *   theirs it is said only when the keyboard had to be moved for it
 * @property {string[]} said sentences for the board's status line, each to be said once
 */

/**
 * @param {object} [options]
 * @param {() => string} [options.personaName] the persona's name, for the sentences that say who has the board
 * @param {() => number|undefined} [options.top] how far the code on screen is scrolled, asked as the person's
 *   place is about to leave the screen, so that it comes back as it was left
 * @param {(change: Change) => void} [options.onChange] the place moved, or what it shows changed
 * @param {boolean} [options.apart] the place is on a board apart from the call (a phone's or a tablet's): it
 *   follows the persona or the person looks around, and nothing is taken from her, so its sentences say that
 */
export function createBearings({ personaName = () => "", top = () => undefined, onChange = () => {}, apart = false } = {}) {
  /** @type {Altitude} */
  let altitude = "code";
  /** @type {Pick|null} */
  let pick = null;
  let map = null;
  let standing = { drawn: false, current: true, making: false };
  /** What the guide last said it was doing. */
  let guide = { walk: null, at: 0, phase: "idle", why: null };
  let live = false;
  /** @type {Walk[]} */
  let walks = [];
  /** @type {Laid} */
  let tab = { kind: "project" };
  /** The tab the pick was made on, and the pick a question took with the tab it was made on, to give it back there. */
  let home = null;
  let lent = null;
  /**
   * Whether the pick was made from afar: on a phone or a tablet that shows this board, and not on this page. It
   * is the person's all the same and goes with their next question, and it is not where they are on this screen.
   */
  let afar = false;
  /** The Project tab's view: the person's place there, and how far its code was scrolled when it left the screen. */
  const project = { taken: false, spot: NOWHERE, top: undefined, lens: null, ended: false };
  /**
   * Each walkthrough's view: whether the person has the board on its tab, their place there and its scroll;
   * the altitude they chose to watch it from (`lens`), or `null` while the altitude is the persona's; and
   * whether the guide has played it out and not been on it since (`ended`).
   */
  const views = new WeakMap();
  /** The stops the guide moved on from while they were explained or read, for each walkthrough. */
  const heard = new WeakMap();
  /** Whether the guide is being moved by a press on the page, and not by the persona having said a stop. */
  let pressing = false;

  const heardOf = (walk) => {
    if (!heard.has(walk)) heard.set(walk, new Set());
    return heard.get(walk);
  };
  const viewOf = (walk) => {
    if (!views.has(walk)) views.set(walk, { taken: false, spot: NOWHERE, top: undefined, lens: null, ended: false });
    return views.get(walk);
  };

  /** The walkthrough laid on the place, with its stop and what the guide is doing with it. */
  function laid() {
    const walk = tab.kind === "walk" ? tab.walk : null;
    const mine = walk !== null && guide.walk === walk;
    const at = walk ? (mine ? guide.at : Math.min(Math.max(walk.at ?? 0, 0), walk.stops.length - 1)) : 0;
    const phase = mine ? guide.phase : "apart";
    return {
      walk,
      at,
      phase,
      why: mine ? guide.why : null,
      playing: mine && PLAYING.includes(guide.phase),
      record: walk ? viewOf(walk) : project,
      // Her view of the stop the tab shows: the altitude the persona would show it at.
      hers: walk ? suits({ walk, at, phase }, map, heardOf(walk)) : null,
    };
  }

  /** A spot whose part the map in force still has: a part that went with an older map is no place to stand. */
  const held = (spot) => (spot.part && !partNamed(map, spot.part) ? { ...spot, part: null } : spot);

  /** The code's scroll is kept for the tab whose own place is on screen, as that place is about to leave it. */
  function keep() {
    const { walk, record } = laid();
    if (altitude === "code" && (!walk || record.taken)) record.top = top();
  }

  /** The sentence for who has the board, said once as the person takes it. */
  function taking() {
    const { walk, at, playing, record } = laid();
    const stop = walk.stops[at];
    record.taken = true;
    // Their place starts as the stop they took the board at: its file and lines, or its part's first file.
    record.spot = isLines(stop) ? { part: null, file: stop.path, lines: { start: stop.start, end: stop.end } } : { part: null, file: firstFile(map, partAt(stop, map)), lines: null };
    record.top = undefined;
    if (!playing) return `You're looking around. The walkthrough is at stop ${at + 1}.`;
    return `${apart ? "You're looking around" : "You have the board"}. ${personaName()} is still explaining stop ${at + 1}.`;
  }

  /** What the status line says of the altitude the place has arrived at. */
  function arrived() {
    if (altitude !== "code") return altitude === "map" ? "Map." : "Flow.";
    const { file, part } = codeOf(view());
    const within = partNamed(map, part);
    return file ? `Code: ${fileName(file)}${within ? `, in ${lower(within.name)}` : ""}.` : "Code.";
  }

  /** The person's place a pick leads down into, or `null` for a pick that leads nowhere in the code. */
  function into(target) {
    const { walk } = laid();
    if (target.kind === "part") return partNamed(map, target.id) ? { part: target.id, file: firstFile(map, target.id), lines: null } : null;
    if (target.kind === "link") {
      const at = linkOf(map, target)?.at;
      return at ? { part: partOf(map, at.path), file: at.path, lines: { start: at.line, end: at.line } } : null;
    }
    if (target.kind === "stop") {
      const stop = walk && walk.id === target.walk ? walk.stops[target.stop - 1] : null;
      if (!stop) return null;
      if (isLines(stop)) return { part: partOf(map, stop.path), file: stop.path, lines: { start: stop.start, end: stop.end } };
      const part = partAt(stop, map);
      return part ? { part, file: firstFile(map, part), lines: null } : null;
    }
    return null;
  }

  /**
   * Put the person's place at `spot` and the pane on the code. On a walkthrough's tab that takes the board:
   * the pane is drawn from their place from here on.
   */
  function settle(spot, by) {
    const { walk, record } = laid();
    const said = [];
    keep();
    if (walk && !record.taken) said.push(taking());
    // A file shown again without lines to go to stays where it was scrolled to.
    record.top = spot.file === record.spot.file && !spot.lines ? record.top : undefined;
    record.spot = spot;
    const from = altitude;
    altitude = "code";
    emit({ turned: from === "code" ? null : { from, to: "code" }, by, reveal: true, said });
    return true;
  }

  /** @returns {View} */
  function view() {
    const { walk, at, phase, why, playing, record, hers } = laid();
    const following = Boolean(walk) && !record.taken;
    const spot = following ? NOWHERE : held(record.spot);
    const seen = { map, walk, walks, at, taken: record.taken, spot, pick };
    return {
      altitude,
      map,
      standing,
      walk,
      draft: tab.kind === "draft" ? tab.draft : null,
      walks,
      at,
      phase,
      taken: record.taken,
      driver: playing ? (record.taken ? "person" : "persona") : null,
      lens: walk && record.lens === null ? "persona" : "person",
      // The way back to her view is there to mark only while she plays, the board follows her, and the person
      // watches from another altitude than the one her stop would be shown at.
      hers: playing && following && record.lens !== null && hers !== altitude ? hers : null,
      spot,
      pick,
      afar: afar && pick !== null,
      // With no map the trace still holds each stop's and each move's state: its parts and links are empty.
      // A walkthrough that has ended has no stop in play: the ones heard are ticked, its last among them.
      trace: walk ? traceOf(walk.stops, map, record.ended ? -1 : at, heardOf(walk)) : null,
      live,
      why,
      // A walkthrough the guide is not on can say that she is playing another.
      elsewhere: Boolean(walk) && guide.walk !== null && guide.walk !== walk && PLAYING.includes(guide.phase),
      guide,
      heard: walk ? heardOf(walk) : new Set(),
      code: { ...codeOf(seen), top: following ? undefined : record.top },
    };
  }

  function emit({ turned = null, by = null, reveal = false, said = [] } = {}) {
    onChange({ turned, by, reveal, arrived: turned ? arrived() : "", said });
  }

  const bearings = {
    /**
     * Lay a tab on the place: nothing, a walkthrough, or one that is being made. The pick is the place's and
     * stays, and so does the altitude, which is the person's wherever it is not the persona's: a tab is seen
     * from where the control was last put, and a lens the person chose on a walkthrough is there too from
     * then on. The tab's own view comes back as it was left; a walkthrough she is playing, with the board
     * following and the altitude hers, comes back at the altitude her stop is shown at, whatever another tab
     * did with the control.
     *
     * @param {Laid} next
     */
    lay(next) {
      keep();
      tab = next;
      const { walk, playing, record, hers } = laid();
      const from = altitude;
      if (walk && record.lens !== null) record.lens = altitude;
      else if (walk && !record.taken && playing) altitude = hers;
      emit({ turned: from === altitude ? null : { from, to: altitude }, by: "page", reveal: Boolean(walk) && !record.taken });
    },
    /**
     * The guide changed what it is doing. A stop it moved on from while it was explained or read is heard; a
     * stop it lights while it plays the walkthrough laid on, with the board following, takes the pane to the
     * altitude that suits it, unless the person has chosen the altitude: the stop is then shown from theirs.
     * A walkthrough that ends has no stop in play, and the altitude is the persona's to choose again the next
     * time it is played.
     *
     * @param {{walk: Walk|null, at: number, phase: string, why: string|null, heard?: number[]}} next `heard`,
     *   where it is given, is the stops of `walk` that are heard, as the board that plays it worked them out:
     *   a place that is told works none out, since it may not have seen every state the guide went through
     */
    guided(next) {
      const was = guide;
      guide = next;
      // One the persona explained in the line that leads in is heard too: the guide then goes straight on, to
      // the next stop or, from the last one, to the end.
      const left = was.walk !== null && (next.walk !== was.walk || next.at !== was.at || next.phase === "idle");
      const ledIn = was.phase === "lead-in" && !pressing && next.walk === was.walk && (next.at === was.at + 1 || next.phase === "idle");
      if (next.walk && Array.isArray(next.heard)) heard.set(next.walk, new Set(next.heard));
      else if (left && (was.phase === "telling" || was.phase === "reading" || ledIn)) heardOf(was.walk).add(was.at);
      /** Whether the person had chosen the altitude of the walkthrough the guide is on, before this change. */
      const chose = next.walk !== null && viewOf(next.walk).lens !== null;
      if (next.walk) {
        const its = viewOf(next.walk);
        its.ended = next.phase === "idle";
        if (its.ended) its.lens = null;
      }

      const { walk, record } = laid();
      if (!walk || walk !== next.walk || record.taken) return emit();
      const moved = was.walk !== next.walk || was.at !== next.at;
      const ended = next.phase === "idle" && was.walk === next.walk && was.phase !== "idle";
      // She drives while she plays, and takes the pane to the chart as she ends. The altitude the person chose
      // stays theirs through both. With nothing playing the pane shows the stop from the altitude it is at.
      const to = !chose && (PLAYING.includes(next.phase) || ended) ? suits(next, map, heardOf(walk)) : altitude;
      const from = altitude;
      altitude = to;
      emit({ turned: from === to ? null : { from, to }, by: "persona", reveal: moved || from !== to });
    },
    /**
     * Change the altitude. `up` and `down` go one altitude, to the nearest that has something of this subject.
     * The altitude is the person's lens: their change of it never takes the board. On a walkthrough's tab an
     * altitude other than the one its stop would be shown at makes the lens theirs, so the persona's stops
     * are shown from it and no longer move it; the altitude her stop would be shown at gives the lens back to
     * her, and each stop takes the pane to its own altitude again. Going down to the code goes into what is
     * picked while that is in the pane at the altitude being left: a part's first file, a stop's lines, the
     * place in the code where a link is shown. That is going somewhere: it takes the board and chooses no
     * lens. A pick that is not in the pane is left where it is, and the code shows the tab's own view; so is
     * any pick when the code is asked for by name while it is marked as her view, which gives the view back.
     *
     * @param {Altitude|"up"|"down"} to
     * @param {"person"|"persona"|"page"} [by] the persona's move is made only while the board follows her on
     *   a walkthrough's tab and the altitude is hers; the page's own is nobody's press, takes no board and
     *   chooses no altitude
     * @returns {boolean} whether the pane moved
     */
    turn(to, by = "person") {
      const { walk, at, playing, record, hers } = laid();
      // A walkthrough, or one being made, has a chart between the map and the code.
      const charted = Boolean(walk) || tab.kind === "draft";
      const pointed = pick !== null && inPane(pick, altitude, { walk });
      const above = altitude === "code" && charted ? "flow" : "map";
      const below = altitude === "map" && charted && !pointed ? "flow" : "code";
      const target = to === "up" ? above : to === "down" ? below : to;
      if (!ALTITUDES.includes(target)) return false;
      if (by === "persona" && (!walk || record.taken || record.lens !== null)) return false;
      // Her view, asked for by name while it is marked as the way back to her, is given back whatever is picked.
      const back = to === target && playing && !record.taken && record.lens !== null && target === hers;
      // Going down goes into what is picked and in the pane, unless that is the stop the tab already shows.
      const down = by === "person" && target === "code" && altitude !== "code" && pointed && !back;
      const shown = pick?.kind === "stop" && walk && pick.walk === walk.id && pick.stop - 1 === at && !record.taken;
      const spot = down && !shown ? into(pick) : null;
      // The person has chosen the altitude this walkthrough is seen from: theirs, unless it is her view. An
      // altitude asked for by name is chosen even where the pane is at it already; a step up or down that has
      // nowhere to go chooses nothing, and neither does going into a pick.
      const chosen = by === "person" && Boolean(walk) && spot === null && (target !== altitude || to === target);
      // The page's own move chooses nothing: a lens that is the person's already goes where the pane goes.
      const lens = chosen ? (target === hers ? null : target) : by === "page" && walk && record.lens !== null ? target : record.lens;
      const changed = (lens === null) !== (record.lens === null);
      record.lens = lens;
      if (target === altitude) {
        if (changed) emit();
        return false;
      }
      keep();
      // Only going somewhere that is not the stop takes the board.
      const said = spot && walk && !record.taken ? [taking()] : [];
      if (spot) {
        record.spot = spot;
        record.top = undefined;
      }
      const from = altitude;
      altitude = target;
      emit({ turned: { from, to: target }, by, reveal: true, said });
      return true;
    },
    /**
     * Go down to the code at `target`: into a part, to the place where a link is shown, to a stop's lines, or
     * to a file. It is the person's move, and on a walkthrough's tab it takes the board, unless it goes to
     * the stop the tab shows: that is the same stop seen from the code, a choice of altitude and no more.
     *
     * @param {Target} target
     * @param {"person"|"persona"} [by] the persona goes nowhere this way: her stops arrive through `guided`
     * @returns {boolean} whether there was somewhere to go
     */
    go(target, by = "person") {
      if (by !== "person" || !target) return false;
      const { walk, at, record, hers } = laid();
      if ("file" in target) return settle({ part: partOf(map, target.file), file: target.file, lines: target.lines ?? null }, by);
      if ("stop" in target) {
        if (!walk) return false;
        // The stop the tab shows: the pane goes down to it and the board still follows. The code is the
        // person's lens from here, unless the code is where the stop is shown: then it is her view.
        if (target.stop - 1 === at && !record.taken) {
          record.lens = hers === "code" ? null : "code";
          const from = altitude;
          altitude = "code";
          emit({ turned: from === "code" ? null : { from, to: "code" }, by, reveal: true });
          return true;
        }
      }
      const spot = into("part" in target ? { kind: "part", id: target.part } : "link" in target ? { kind: "link", ...target.link } : { kind: "stop", walk: walk.id, stop: target.stop });
      return spot ? settle(spot, by) : false;
    },
    /**
     * Point at `next`, or let the pick go with `null`. A pick never moves the pane. While the persona drives,
     * the person's pick takes the board, unless it is the stop in play: the board is on that stop already.
     *
     * A pick made from afar (`hand`: on a phone or a tablet that shows this board) is the person's too, and goes
     * with their next question. It takes no board here and belongs to no tab of this screen, so it is never
     * where the person is on it, and nothing is said of it.
     *
     * @param {Pick|null} next
     * @param {"person"|"page"|"hand"} [by] the page's own change (a question took the pick, or gave it back) is
     *   nobody's press
     */
    pick(next, by = "person") {
      if (samePick(pick, next)) return;
      if (by === "hand") {
        afar = next !== null;
        home = null;
        lent = null;
        pick = next;
        return emit();
      }
      // A pick belongs to the tab it was made on. One a question took comes back to the tab it was taken from,
      // and one that was made from afar comes back as that.
      if (by === "person") {
        home = next ? tab : null;
        afar = false;
      } else if (next === null) lent = { pick, home, afar };
      else {
        const back = samePick(lent?.pick, next);
        home = back ? lent.home : tab;
        afar = back && lent.afar;
        lent = null;
      }
      pick = next;
      const { walk, at, playing, record } = laid();
      const said = [];
      const inPlay = pick?.kind === "stop" && walk !== null && pick.walk === walk.id && pick.stop - 1 === at;
      if (pick && by === "person" && walk && !record.taken && playing && !inPlay) said.push(taking());
      const what = by === "person" ? called(pick, map) : "";
      if (what) said.unshift(`${what} is picked.${live ? " It goes with your next question." : ""}`);
      emit({ said });
    },
    /** The person takes the board on the walkthrough's tab: the pane is drawn from their place from here on. */
    take() {
      const { walk, record } = laid();
      if (!walk || record.taken) return false;
      emit({ said: [taking()] });
      return true;
    },
    /**
     * The person changed how the pane is drawn without going anywhere (the map as a list, the files in the
     * code's place). While the persona drives that takes the board, like any press that changes the pane.
     */
    touch() {
      const { playing } = laid();
      return playing ? bearings.take() : false;
    },
    /** The person closed the file that was open on the Project tab: their place there is nowhere again. */
    close() {
      const { walk, record } = laid();
      if (walk || record.spot.file === null) return false;
      record.spot = NOWHERE;
      record.top = undefined;
      emit();
      return true;
    },
    /**
     * The board follows the walkthrough again: the pane goes to its stop, seen through the lens. That is the
     * altitude the person chose to watch from, wherever going somewhere left the pane; with the altitude the
     * persona's, it is the one her stop is shown at.
     *
     * @param {boolean} [afresh] the walkthrough is taken up from a stop that was asked for (Explain from here,
     *   an answer that moves it): the altitude is the persona's to choose again, as when it was first played
     * @returns {boolean} whether a walkthrough is laid on to follow
     */
    handBack(afresh = false) {
      const { walk, at, playing, record, hers } = laid();
      if (!walk) return false;
      const was = record.taken;
      record.taken = false;
      if (afresh) record.lens = null;
      const from = altitude;
      altitude = record.lens ?? hers;
      const again = apart ? `Following ${personaName()} again.` : `${personaName()} has the board again.`;
      const said = was ? [playing ? again : `Back at stop ${at + 1}.`] : [];
      emit({ turned: from === altitude ? null : { from, to: altitude }, by: "persona", reveal: true, said });
      return true;
    },
    /**
     * The map in force changed. A picked part or link the new map lacks is let go.
     *
     * @param {import("../brain/map.js").ProjectMap|null} next
     * @param {import("./place.js").Standing} how
     */
    setMap(next, how) {
      map = next;
      standing = how;
      if ((pick?.kind === "part" && !partNamed(map, pick.id)) || (pick?.kind === "link" && !linkOf(map, pick))) pick = null;
      emit();
    },
    /** None of `walk`'s stops is heard: it starts over, and the altitude it is seen from is the persona's to choose again. */
    forget(walk) {
      heard.delete(walk);
      const its = viewOf(walk);
      its.lens = null;
      its.ended = false;
      emit();
    },
    /**
     * How far `walk` has been played: the stops heard, and whether the guide played it out and has not been on
     * it since. It is what a board that is told of this one needs of a walkthrough beside its stop.
     *
     * @param {Walk} walk
     * @returns {{heard: number[], ended: boolean}}
     */
    progress(walk) {
      return { heard: [...heardOf(walk)].sort((a, b) => a - b), ended: viewOf(walk).ended };
    },
    /**
     * Take how far `walk` has been played as the board that plays it says, in place of what this one worked out.
     *
     * @param {Walk} walk
     * @param {{heard: number[], ended: boolean}} said
     */
    recall(walk, said) {
      heard.set(walk, new Set(said.heard));
      viewOf(walk).ended = said.ended === true;
      emit();
    },
    /** Run `act`, a press on the page that moves the guide: a stop it leaves this way was not led in to. */
    pressed(act) {
      pressing = true;
      try {
        return act();
      } finally {
        pressing = false;
      }
    },
    /**
     * Escape was pressed outside a field. It lets a pick go first, wherever the keyboard is; with nothing
     * picked and the keyboard inside the place, it goes up one altitude. One press never does both.
     *
     * @param {boolean} inside whether the keyboard's focus is inside the place
     * @returns {boolean} whether the press did anything
     */
    escape(inside) {
      if (pick) {
        bearings.pick(null);
        return true;
      }
      return inside ? bearings.turn("up", "person") : false;
    },
    /** Whether a call is on. */
    setLive(on) {
      if (live === on) return;
      live = on;
      emit();
    },
    /** Every walkthrough on the board, oldest first. */
    setWalks(list) {
      walks = list;
      // A picked stop whose walkthrough has left the board points at nothing.
      if (pick?.kind === "stop" && !walks.some((walk) => walk.id === pick.walk)) pick = null;
      emit();
    },
    /**
     * What is in front of the person, for a question to carry.
     *
     * @param {string|null} [onScreen] the file whose lines are on screen at the Code altitude, when known
     * @returns {Showing|null}
     */
    showing(onScreen) {
      const { at, record } = laid();
      const seen = view();
      // While the board follows, the file on screen is the stop's, and the question is about the stop.
      return showingOf({ altitude, tab, at, taken: record.taken, spot: seen.spot, pick, map, onScreen });
    },
    /**
     * Where the person is, for the persona to be told: what is picked while it is in the pane of the tab it
     * was picked on, else what the tab in front shows from the altitude the place is at. A thing pointed at
     * earlier, from an altitude the pane has left or on another tab, is still picked and is not where they are.
     *
     * @param {string|null} [onScreen] the file whose lines are on screen at the Code altitude, when known
     * @returns {Showing|null}
     */
    rests(onScreen) {
      const { walk, at, record } = laid();
      const seen = view();
      const here = pick !== null && sameTab(home, tab) && inPane(pick, altitude, { walk, file: seen.code.file });
      return showingOf({ altitude, tab, at, taken: record.taken, spot: seen.spot, pick: here ? pick : null, map, onScreen });
    },
    /**
     * Where the place stands now.
     *
     * @returns {{altitude: Altitude, tab: Laid, taken: boolean, driver: "persona"|"person"|null,
     *   lens: "persona"|"person", pick: Pick|null, spot: Spot}}
     */
    state() {
      const { altitude: now, taken, driver, lens, spot } = view();
      return { altitude: now, tab, taken, driver, lens, pick, spot };
    },
    view,
  };
  return bearings;
}
