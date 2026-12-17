/**
 * The Map altitude: the project's parts in their areas, with the links
 * between them, and under it a card for what is pointed at.
 *
 * The map is a list of buttons laid out as a picture: every part is a button
 * in a list, and every link a button after the part it leaves, so a keyboard
 * and a screen reader reach all of it whether or not its words are drawn. The
 * lines are drawn behind, and say nothing by themselves. The same map can be
 * shown as a plain list (List), which stays until it is pressed again.
 *
 * A walkthrough laid on the place shows here as its trace: the stops of each
 * part as badges on its card, and the path along the map's own links. What
 * the person points at is teal, what the model marks is gold, and where the
 * person's own place stands wears the tint.
 *
 * Pointing brings a part's links forward: while a part is picked, is under
 * the pointer or holds the keyboard's focus, its links are drawn over the
 * others, heavier, each with its verb where the layout gives the verb a
 * place. Nothing else changes, and a link on the walkthrough's path keeps
 * its gold. A verb with no such place is not on the map; the link whose
 * button the keyboard is on is then said in full at the pane's foot.
 *
 * A pick never moves what was pressed. While something is picked the picture
 * keeps the layout and the room over it that it had, whatever the cards
 * under the pane do to the pane's height; the card under the map does not
 * grow over what the pointer still rests on; a link's words pressed where
 * they rest stay there until the pointer has left them; and the pane scrolls
 * only for what a shorter pane has put out of sight.
 *
 * While a call is on, on a board that is not narrow, the picture is drawn
 * larger than it is laid out, to be read from across a room: by one scale
 * for everything in it, as large as its pane has room for
 * (`../map/scale.js`). It is laid out for the board it then has, and drawn
 * from its top left corner into the room it takes in the pane, so a press,
 * the pointer and the keyboard's ring land on what is seen. Everything the
 * level counts in the pane's pixels (the room the picture takes and the
 * room over it, what a scroll brings into sight) is the picture's as drawn;
 * everything it places inside the picture is as the layout gave it.
 *
 * The person can draw the picture larger or smaller still, and move about
 * in it (`zoom.js`): their zoom is one more factor in that same scale, and
 * the layout is never made again for it. A picture drawn wider than its
 * pane scrolls sideways as well as down, and stays as it is laid out for as
 * long as it is not at the board's own size. Where the level stands apart
 * from the call (`apart`), a pane as narrow as a phone's draws the wide
 * board's picture, every link of it, for the person to move about in.
 *
 * A part the model is reading wears a ring around its card, whole while a
 * file of it is read and faint once the model has gone on. The level is
 * told how the reading stands, and scrolls nothing for it by itself: only
 * while it is told of a part to look for, and when it is asked to
 * (`seek`), does it bring that part into sight, with its ring.
 *
 * The level keeps nothing of the place's: the pick, the walkthrough and who
 * has the board come in with each view, and a press goes out as what was
 * pressed. Its own are how it is drawn (the picture or the list), where the
 * picture stands in its pane and how large, whether the picture is short of
 * room, which part holds the keyboard's one Tab stop, and what the pointer
 * and the keyboard are on.
 */
import { drawnBy } from "../pagescale.js";
import { SCANNED, partOf } from "../brain/map.js";
import { MARGIN, NARROW, areas, verbsShown, zonesOf } from "../map/areas.js";
import { enlarged, talks } from "../map/scale.js";
import { count, fileName, lower } from "../names.js";
import { PR } from "../pr/words.js";
import { calm, pace } from "../motion.js";
import { runAlong } from "./thread.js";
import { createZoom } from "./zoom.js";

/** @typedef {import("../brain/map.js").ProjectMap} ProjectMap */
/** @typedef {import("../brain/map.js").Part} Part */
/** @typedef {import("../brain/map.js").Link} Link */
/** @typedef {import("./place.js").View} View */
/** @typedef {import("../map.js").Standing} Standing */
/** @typedef {import("../map/areas.js").Way} Way */
/** @typedef {{x: number, y: number}} Point */
/** @typedef {"pick"|"point"} Pointing who brings a link forward: the person's pick, or the pointer or the keyboard */

/** How round a link's corners are, and how long its head is: at rest, and on the link in play. */
const CORNER = 6;
const HEAD = 7;
const HEAD_IN_PLAY = 9;
/** How much a mark of the walkthrough's path counts where a line has two: the link in play, a heard one, one to come. */
const WEIGHT = { current: 3, heard: 2, coming: 1 };
/** How far a stop's badge stands out of its card's top: a part that has one is in sight when its badge is. */
const BADGE = 11;
/** How many placings of the verbs are kept for one picture: the pointer comes back to the cards it has been on. */
const PLACINGS_MOST = 24;
/** How many pane heights a picture's own height is kept for, for one map at one width; and the picture a call draws larger. */
const TALLS_MOST = 32;
/** A map with this many files in none of its parts, and at least a third of the project's, shows the main parts only. */
const MAIN_PARTS_ONLY = 100;
/**
 * The board whose picture a level that stands apart draws in a pane narrower than `NARROW`: the narrowest
 * that has every link. And from how much of its own size on that picture is first shown whole.
 */
const APART_BOARD = 480;
const WHOLE_FROM = 0.92;

/** How much of its ring a part the model read earlier in the question keeps, beside the one it is reading. */
const READ_BEFORE = 0.3;
/** How far a ring stands out of its card on every side: a part that is looked for by its ring is in sight when its ring is. */
const RING = 4;

const SVG = "http://www.w3.org/2000/svg";
const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const button = (className, text, onClick) => {
  const node = make("button", className, text);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
};
const drawn = (tag, attributes = {}) => {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
};
/** Marks a line, a head or a verb with what it wears: its state on the walkthrough's path, or who points at its link. */
const wear = (node, { state = null, forward = null }) => {
  if (state) node.dataset.state = state;
  else delete node.dataset.state;
  if (forward) node.dataset.forward = forward;
  else delete node.dataset.forward;
  return node;
};

// ───────────── the map in words ─────────────

/**
 * How many parts a map has, and in how many areas: "14 parts in 2 areas", "9 parts, 1 area", "9 parts".
 *
 * @param {ProjectMap} map
 * @returns {string}
 */
export function partsLine(map) {
  const parts = count(map.parts.length, "part");
  const zones = zonesOf(map).length;
  return zones > 1 ? `${parts} in ${zones} areas` : zones === 1 ? `${parts}, 1 area` : parts;
}

/**
 * The line under a part's name on its card: how many files make it, or that it is outside the code. A thing
 * has none.
 *
 * @param {Part} part
 * @returns {string}
 */
export const noteOf = (part) => (part.kind === "outside" ? "Outside the code" : part.kind === "part" ? count(part.files.length, "file") : "");

/**
 * What a part is, in words: "Part · 4 files", "Thing · no file of its own", "Outside the code".
 *
 * @param {Part} part
 * @returns {string}
 */
export function kindOf(part) {
  if (part.kind === "outside") return "Outside the code";
  if (part.kind === "thing") return part.files.length > 0 ? `Thing · ${count(part.files.length, "file")}` : "Thing · no file of its own";
  return `Part · ${count(part.files.length, "file")}`;
}

const partIn = (map, id) => map.parts.find((part) => part.id === id) ?? null;
const linkIn = (map, pick) => map.links.findIndex((link) => link.from === pick.from && link.to === pick.to);

/**
 * A link as a sentence: "The desk sends the request to the server".
 *
 * @param {ProjectMap} map
 * @param {Link} link
 * @returns {string}
 */
export const sentenceOf = (map, link) => `${partIn(map, link.from)?.name ?? link.from} ${link.label} ${lower(partIn(map, link.to)?.name ?? link.to)}`;

/**
 * Where the code shows a link, as the list writes it: "think.js · line 57"; `""` where no one place does.
 *
 * @param {Link} link
 * @returns {string}
 */
export const placeOf = (link) => (link.at ? `${fileName(link.at.path)} · line ${link.at.line}` : "");

/**
 * A link's button, named in full: its sentence and its place in the code.
 *
 * @param {ProjectMap} map
 * @param {Link} link
 * @returns {string}
 */
export const linkName = (map, link) => `${sentenceOf(map, link)}${link.at ? `, at ${fileName(link.at.path)}, line ${link.at.line}` : ""}`;

/**
 * What the Code altitude says of a part that has no file to open, over the rows of its links: a thing the
 * code passes around, or an actor outside the code.
 *
 * @param {Part} part
 * @returns {string}
 */
export function noFileLine(part) {
  if (part.kind === "outside") return `${part.name} is outside the code, so there is no file to open. Its links lead to where the code meets it.`;
  return `${part.name} has no file of its own. Its links lead to where the code makes it and uses it.`;
}

/**
 * The part each stop of a walkthrough is in, on the map in force. A stop on lines is placed by its file, the
 * way the server places it; a stop on a part names its part. `null` for a stop the map has no part for.
 *
 * @param {ProjectMap|null} map
 * @param {{stops: {path?: string, part?: string|null}[]}|null} walk
 * @returns {(string|null)[]}
 */
export function stopParts(map, walk) {
  if (!map || !walk) return [];
  return walk.stops.map((stop) => {
    if (typeof stop.path === "string") return partOf(map, stop.path);
    return typeof stop.part === "string" && partIn(map, stop.part) ? stop.part : null;
  });
}

/** The part each stop of the view's walkthrough is on: as its trace has placed them, where it has one. */
const placesOf = (view) => (Array.isArray(view.trace?.places) ? view.trace.places : stopParts(view.map, view.walk));

/**
 * A part's button, named in full: what it is, the area it is in, and with a walkthrough which of its stops are
 * here: "The desk. Part, 3 files. In the browser. Stop 3, heard. The stop being explained is here."
 *
 * @param {Part} part
 * @param {{number: number, state: string}[]} [stops] the walkthrough's stops in this part, by number from 1
 * @returns {string}
 */
export function partName(part, stops = []) {
  const said = stops.map(({ number, state }) => (state === "current" ? "The stop being explained is here." : state === "heard" ? `Stop ${number}, heard.` : `Stop ${number}, to come.`));
  return [`${part.name}.`, `${kindOf(part).replace(" · ", ", ")}.`, ...(part.group ? [`${part.group}.`] : []), ...said].join(" ");
}

/**
 * The notice over the map, if it has one to give: no map drawn yet, an older map, or a drawing that failed.
 * A drawing under way has none: the board's edge says it, whoever is drawing.
 *
 * @param {object} state
 * @param {Standing} state.standing
 * @param {string} state.model the model the page names, or `""` while none is connected
 * @param {boolean} [state.kept] whether a press on its button is being kept until the question at work is done
 * @returns {{caution: boolean, text: string, button: {label: string, redraw: boolean, off: boolean}|null}|null}
 */
export function noticeOf({ standing, model, kept = false }) {
  const press = (label, redraw) => (kept ? { label: "Drawing after this question…", redraw, off: true } : { label, redraw, off: false });
  if (standing.failed === "busy") return { caution: true, text: "Couldn't draw the map just now. Try again in a minute.", button: press("Try again", standing.drawn) };
  if (standing.failed) return { caution: true, text: "Couldn't draw the map. Try again.", button: press("Try again", standing.drawn) };
  if (standing.making) return null;
  if (!standing.drawn) return model ? { caution: false, text: `There is no map of this project yet. ${model} draws one during your first call.`, button: press("Draw it now", false) } : null;
  if (!standing.current) return { caution: false, text: "The code has changed since this map was drawn.", button: model ? press("Draw it again", true) : null };
  return null;
}

/**
 * What the card under the map says: the project while nothing on the map is pointed at, then the part or the
 * link that is.
 *
 * @param {object} state
 * @param {View} state.view
 * @param {string} [state.model] the model the page names, or `""` while none is connected
 * @param {string[]} [state.files] the paths of the project's files, when the page has listed them
 * @returns {object|null} `about` says which of the three it is; `null` with no map
 */
export function aboutOf({ view, model = "", files = [] }) {
  const { map, pick, standing } = view;
  if (!map) return null;
  const zones = zonesOf(map);
  if (pick?.kind === "part" && partIn(map, pick.id)) {
    const part = partIn(map, pick.id);
    const way = (link, out) => ({ link, out, words: out ? `${link.label} ${lower(partIn(map, link.to)?.name ?? link.to)}` : `${partIn(map, link.from)?.name ?? link.from} ${link.label} it`, name: sentenceOf(map, link) });
    return {
      about: "part",
      name: part.name,
      line: `${kindOf(part)}${part.group && zones.includes(part.group) ? ` · ${part.group}` : ""}`,
      forget: "Forget this part",
      go: part.files.length > 0 ? "See its code ›" : null,
      words: part.summary,
      // The links that leave it, then the ones that reach it.
      ways: [...map.links.filter((link) => link.from === part.id).map((link) => way(link, true)), ...map.links.filter((link) => link.to === part.id).map((link) => way(link, false))],
    };
  }
  if (pick?.kind === "link" && linkIn(map, pick) >= 0) {
    const link = map.links[linkIn(map, pick)];
    return {
      about: "link",
      name: sentenceOf(map, link),
      line: "Link",
      forget: "Forget this link",
      go: link.at ? "See it in the code ›" : null,
      words: link.at ? `The code shows it at ${link.at.path}, line ${link.at.line}.` : "No one place in the code shows this link.",
      ends: [link.from, link.to].map((id) => partIn(map, id)).filter(Boolean),
    };
  }
  const sketch = map.made?.by === SCANNED;
  const none = files.filter((path) => partOf(map, path) === null).length;
  const main = !sketch && none >= MAIN_PARTS_ONLY && none * 3 >= files.length;
  return {
    about: "project",
    name: map.name,
    line: `${partsLine(map)}${files.length > 0 ? ` · ${count(files.length, "file")}` : ""} · ${sketch ? `from ${SCANNED}` : `drawn by ${map.made?.by ?? "a model"}`}`,
    words:
      sketch && !model && !standing.drawn
        ? "No model is connected, so this map is a scan of the imports: folders, and which uses which. Nobody has read the code."
        : main
          ? `This map shows the main parts. ${count(none, "file")} ${none === 1 ? "is" : "are"} in none of them; they are under All files, at the Code altitude.`
          : map.summary,
  };
}

/**
 * Where the subject is at the Map altitude, for the place's row: the part picked, else the part the pane
 * stands on (her stop's while the board follows, the one the person went into otherwise), else the project's
 * name with how many parts it has; and what to say of a stop that is on no part of this map.
 *
 * @param {View} view
 * @returns {{name: string, more: string}}
 */
export function whereOf(view) {
  const { map, pick, walk } = view;
  if (!map) return { name: "", more: "" };
  const named = (id) => partIn(map, id)?.name ?? null;
  const stops = placesOf(view);
  const stop = walk?.stops[view.at];
  const off = walk && stops[view.at] === null;
  const lost = !off ? "" : stops.every((part) => part === null) ? "None of this walkthrough's stops is on this map" : typeof stop?.path === "string" ? `Stop ${view.at + 1} is in ${fileName(stop.path)}, which is in no part of this map` : "";
  const standsOn = walk && !view.taken ? stops[view.at] : view.spot?.part;
  const part = (pick?.kind === "part" && named(pick.id)) || (standsOn && named(standsOn)) || null;
  return part ? { name: part, more: lost } : { name: map.name, more: lost || partsLine(map) };
}

/**
 * Which links are asked for by what the view holds and what the person is on: the ones on the walkthrough's
 * path, the ones of the part in play, of the picked part, of the part under the pointer and of the part that
 * holds the keyboard's focus, the picked link, and the link the keyboard or the pointer is on.
 *
 * @param {View} view
 * @param {{hovered?: string|null, keyed?: string|null, focused?: number|null, pointed?: number|null}} [on] the
 *   part under the pointer, the part that holds the keyboard's focus, the link whose button the keyboard is
 *   on, and the link whose words the pointer is on
 * @returns {{only: Set<number>, asked: number[], longest: Set<number>, rest: boolean, must: number[],
 *   forward: Map<number, Pointing>}} `only` is what a narrow board draws; `asked` the links in play, whose
 *   verbs show where they have a clear place, are placed first and keep that place whatever is pointed at;
 *   `longest` the same links, which try their longest stretch first; `rest` whether the verbs with a place of
 *   their own show too; `forward` the links brought forward, each by who points at it, the person's pick
 *   before the pointer and the keyboard; `must` the links whose verbs are to show wherever the layout has a
 *   place for them on their own line: those brought forward by a part or by the keyboard, the pick's first,
 *   and then the links in play
 */
export function linksAsked(view, { hovered = null, keyed = null, focused = null, pointed = null } = {}) {
  const { map, pick, trace } = view;
  const of = (id) => (map ? map.links.map((link, index) => (link.from === id || link.to === id ? index : -1)).filter((index) => index >= 0) : []);
  const path = trace ? [...trace.links.keys()] : [];
  const inPlay = trace ? [...trace.links].filter(([, mark]) => mark.state === "current").map(([index]) => index) : [];
  const here = trace ? [...trace.parts].filter(([, mark]) => mark.state === "current").flatMap(([id]) => of(id)) : [];
  const picked = !map || !pick ? [] : pick.kind === "part" ? of(pick.id) : pick.kind === "link" ? [linkIn(map, pick)].filter((index) => index >= 0) : [];
  const under = hovered ? of(hovered) : [];
  const held = keyed ? of(keyed) : [];
  const on = focused === null ? [] : [focused];
  const forward = new Map();
  for (const index of [...under, ...held, ...on, ...(pointed === null ? [] : [pointed])]) forward.set(index, "point");
  for (const index of picked) forward.set(index, "pick");
  return {
    only: new Set([...path, ...here, ...picked, ...on]),
    asked: [...new Set(inPlay)],
    longest: new Set(inPlay),
    // Under a walkthrough only its own words show at rest.
    rest: !view.walk,
    // The words the pointer is on are showing already: they are not asked for again, so they stay where they are.
    // The link in play is asked for too: it says its verb on its own line, crossing lines under its plate or not.
    must: [...new Set([...picked, ...under, ...held, ...on, ...inPlay])],
    forward,
  };
}

/**
 * The lines a picture's links are drawn as. A link is one line, with a head where it leads. Two links that
 * join the same two parts in opposite directions (each the other's `twin`) are one line with a head at each
 * end, along the earlier link's route, which the later one shares.
 *
 * @param {Way[]} ways the links a picture draws
 * @returns {{points: Point[], end: number, start: number|null}[]} each line's route, the link whose head
 *   stands at its last point and, for twins, the link whose head stands at its first; links by their place in
 *   the map's links
 */
export function linesOf(ways) {
  const drawn = new Map(ways.map((way) => [way.index, way]));
  const lines = [];
  for (const way of ways) {
    const twin = drawn.get(way.twin ?? -1) ?? null;
    // The later of two twins is drawn with the earlier.
    if (twin && twin.index < way.index) continue;
    lines.push({ points: way.points, end: way.index, start: twin ? twin.index : null });
  }
  return lines;
}

/**
 * How a line is marked. Either of its links marks it: the walkthrough's path first, the heaviest of its marks
 * where both links are on it, and else who points at one of them, the person's pick before the pointer and the
 * keyboard. Each head wears its own link's mark, and a link the path runs against has none.
 *
 * @param {{end: number, start: number|null}} line
 * @param {{links: Map<number, {state: "current"|"heard"|"coming", against: boolean}>}|null} trace
 * @param {Map<number, Pointing>} forward
 * @returns {{state: "current"|"heard"|"coming"|null, forward: Pointing|null, over: number,
 *   heads: {at: "end"|"start", state: string|null, forward: Pointing|null, size: number}[]}} `over` orders the
 *   lines: a higher one is drawn over a lower
 */
export function markOf(line, trace, forward) {
  const links = line.start === null ? [line.end] : [line.end, line.start];
  const marks = links.map((index) => trace?.links.get(index) ?? null);
  const state = marks.reduce((most, mark) => (mark && (!most || WEIGHT[mark.state] > WEIGHT[most]) ? mark.state : most), null);
  const pointing = links.map((index) => forward.get(index) ?? null);
  const by = state ? null : pointing.includes("pick") ? "pick" : pointing.includes("point") ? "point" : null;
  const heads = marks
    .map((mark, at) => ({ at: at === 0 ? "end" : "start", state: mark?.state ?? null, forward: mark ? null : pointing[at], size: mark?.state === "current" ? HEAD_IN_PLAY : HEAD }))
    .filter((head, at) => !marks[at]?.against);
  return { state, forward: by, over: state === "current" ? 4 : state ? 3 : by === "pick" ? 2 : by === "point" ? 1 : 0, heads };
}

/**
 * What a verb's words wear where they show: how they stand at their place, the ground under them, the plate
 * the layout gave them (its width and height, for whoever holds the drawing to it), the arrow that leads them
 * on a line two links share, and what their line wears: the path's gold, else the ink of who points at their
 * link.
 *
 * @param {import("../map/areas.js").Spot} spot the verb's place
 * @param {{state: "current"|"heard"|"coming"}|null} mark the link's mark on the walkthrough's path
 * @param {Pointing|null} forward who brings the link forward
 * @returns {{anchor: string, ground: string, plate: string, toward: string|null, state: string|null,
 *   forward: Pointing|null}} by the name each is written under; `null` for one that is not worn
 */
export const verbWear = (spot, mark, forward) => ({
  anchor: spot.anchor,
  ground: spot.ground,
  plate: `${spot.width} ${spot.height}`,
  toward: spot.toward ?? null,
  state: mark?.state ?? null,
  forward: mark ? null : forward,
});

/**
 * The room a picture keeps over and under it in its pane. One that is stood afresh stands in the middle of a
 * pane it fits and does not scroll, however little room is left over; a taller one scrolls down, with
 * `MARGIN` at each end. A picture that has not been laid out again keeps the room it had over it (`held`),
 * whatever the pane's height has come to: a card that grows under the pane takes room from the pane's foot,
 * and the map does not move under the pointer. Where the picture's foot is then past the pane's, it scrolls.
 *
 * A picture that is to have room over it (`over`) stands that far under the pane's top where the middle
 * would leave it less, as far as the pane has the room: what stands out over its first row is then whole.
 *
 * @param {number} tall the picture's height
 * @param {number} height the pane's height
 * @param {number|null} [held] the room the picture had over it, for one that has not been laid out again
 * @param {number} [over] the room a picture stood afresh is to have over it, where the pane has it
 * @returns {{top: number, bottom: number}}
 */
export function marginsOf(tall, height, held = null, over = 0) {
  if (held !== null) return { top: held, bottom: held + tall > height ? MARGIN : 0 };
  if (tall > height) return { top: MARGIN, bottom: MARGIN };
  return { top: Math.min(height - tall, Math.max(Math.floor((height - tall) / 2), over)), bottom: 0 };
}

/**
 * What of a marked part and the far ends of its links a pane can hold: the part, and with it as many of the
 * ends as fit the pane's height beside it, the nearest first. In a pane that scrolls sideways too (`width`),
 * an end counts only where the pane's height and its width both hold it.
 *
 * @param {{top: number, bottom: number, left?: number, right?: number}} first the marked part, in the scrolled
 *   content's own pixels
 * @param {{top: number, bottom: number, left?: number, right?: number}[]} ends the parts at the far ends of
 *   its links
 * @param {number} height the pane's height
 * @param {number} [width] the pane's width, where the content is wider than the pane
 * @returns {{top: number, bottom: number, left?: number, right?: number}} the span to bring into sight
 */
export function spanOf(first, ends, height, width = Infinity) {
  const sideways = Number.isFinite(width);
  const far = (end) => Math.max(first.top - end.top, end.bottom - first.bottom, 0) + (sideways ? Math.max(first.left - end.left, end.right - first.right, 0) : 0);
  let span = { top: first.top, bottom: first.bottom, ...(sideways ? { left: first.left, right: first.right } : {}) };
  for (const end of [...ends].sort((a, b) => far(a) - far(b))) {
    const wider = { top: Math.min(span.top, end.top), bottom: Math.max(span.bottom, end.bottom), ...(sideways ? { left: Math.min(span.left, end.left), right: Math.max(span.right, end.right) } : {}) };
    if (wider.bottom - wider.top <= height - 2 * MARGIN && (!sideways || wider.right - wider.left <= width - 2 * MARGIN)) span = wider;
  }
  return span;
}

/**
 * Where a pane is to be scrolled for a span of its content to be in sight: moved by the least that does it,
 * and not at all for a span that is whole in the pane. One that is brought in keeps `MARGIN` over and under
 * it; one taller than the pane is shown from its top.
 *
 * @param {{top: number, bottom: number}} span in the scrolled content's own pixels
 * @param {number} at how far the pane is scrolled
 * @param {number} height the pane's height
 * @returns {number} how far it is to be scrolled
 */
export function scrollFor(span, at, height) {
  if (span.top >= at && span.bottom <= at + height) return at;
  const [top, bottom] = [span.top - MARGIN, span.bottom + MARGIN];
  if (span.top < at || bottom - top > height) return Math.max(0, top);
  return bottom - height;
}

/**
 * The part an arrow key moves to: the nearest one that way, counting a step to the side as twice a step ahead.
 *
 * @param {Map<string, {x: number, y: number, width: number, height: number}>} cards
 * @param {string} from
 * @param {"ArrowLeft"|"ArrowRight"|"ArrowUp"|"ArrowDown"} key
 * @returns {string|null}
 */
export function nearest(cards, from, key) {
  const here = cards.get(from);
  if (!here) return null;
  const middle = (card) => [card.x + card.width / 2, card.y + card.height / 2];
  const [x, y] = middle(here);
  let best = null;
  for (const [id, card] of cards) {
    if (id === from) continue;
    const [dx, dy] = [middle(card)[0] - x, middle(card)[1] - y];
    const [ahead, aside] = key === "ArrowRight" ? [dx, dy] : key === "ArrowLeft" ? [-dx, dy] : key === "ArrowDown" ? [dy, dx] : [-dy, dx];
    if (ahead <= 0 || Math.abs(aside) > ahead * 2) continue;
    const far = ahead + 2 * Math.abs(aside);
    if (!best || far < best.far) best = { id, far };
  }
  return best ? best.id : null;
}

/**
 * The map as the List shows it: under each group the map names, its parts; then the parts in no group. The
 * groups come in the order the picture has them: the areas, then the rest.
 *
 * @param {ProjectMap} map
 * @returns {{group: string|null, parts: Part[]}[]}
 */
export function listOf(map) {
  // The areas first, as the picture has them, then the groups that are not drawn as one.
  const zones = zonesOf(map);
  const named = [...zones, ...new Set(map.parts.map((part) => part.group).filter((group) => group && !zones.includes(group)))];
  return [...named, null].map((group) => ({ group, parts: map.parts.filter((part) => (part.group ?? null) === group) })).filter((one) => one.parts.length > 0);
}

/**
 * The point half way along a route, in whole pixels.
 *
 * @param {Point[]} points
 * @returns {Point}
 */
export function halfWay(points) {
  const legs = points.slice(1).map((point, at) => Math.hypot(point.x - points[at].x, point.y - points[at].y));
  let left = legs.reduce((sum, leg) => sum + leg, 0) / 2;
  for (const [at, leg] of legs.entries()) {
    if (leg > 0 && left <= leg) return { x: Math.round(points[at].x + ((points[at + 1].x - points[at].x) * left) / leg), y: Math.round(points[at].y + ((points[at + 1].y - points[at].y) * left) / leg) };
    left -= leg;
  }
  return { x: Math.round(points[0].x), y: Math.round(points[0].y) };
}

/** One step of length 1 from `before` towards `end`. */
function stepTo(before, end) {
  const length = Math.hypot(end.x - before.x, end.y - before.y) || 1;
  return [(end.x - before.x) / length, (end.y - before.y) / length];
}

/** A head's outline: its point on `end`, `size` long and as wide, leading away from `before`. */
function tipAt(before, end, size) {
  const [ux, uy] = stepTo(before, end);
  return `M${end.x} ${end.y} L${end.x - ux * size - uy * size * 0.5} ${end.y - uy * size + ux * size * 0.5} L${end.x - ux * size + uy * size * 0.5} ${end.y - uy * size - ux * size * 0.5} Z`;
}

/** Where a line stops short of `end` under a head of `size`, so that the head's point stays sharp. */
function shortOf(before, end, size) {
  const [ux, uy] = stepTo(before, end);
  return { x: end.x - ux * (size - 1), y: end.y - uy * (size - 1) };
}

/**
 * The shapes a line is drawn with: its stroke, which stops short under each of its heads, and the heads'
 * outlines, each with what its own link wears.
 *
 * @param {{points: Point[]}} line
 * @param {ReturnType<typeof markOf>} mark
 * @returns {{d: string, heads: {d: string, state: string|null, forward: Pointing|null}[]}} path data for the
 *   stroke and for each head
 */
export function shapeOf({ points }, mark) {
  const last = points.length - 1;
  /** The stretch a head stands at the end of: the point before it, then its own. */
  const reach = (at) => (at === "end" ? [points[last - 1], points[last]] : [points[1], points[0]]);
  const route = [...points];
  for (const { at, size } of mark.heads) route[at === "end" ? last : 0] = shortOf(...reach(at), size);
  return { d: pathThrough(route), heads: mark.heads.map(({ at, size, state, forward }) => ({ d: tipAt(...reach(at), size), state, forward })) };
}

/** A path through `points` with its corners rounded. */
function pathThrough(points) {
  let d = `M${points[0].x} ${points[0].y}`;
  for (let at = 1; at < points.length; at++) {
    const { x, y } = points[at];
    const [before, next] = [points[at - 1], points[at + 1]];
    if (!next) {
      d += ` L${x} ${y}`;
      break;
    }
    const a = Math.min(CORNER, Math.hypot(x - before.x, y - before.y) / 2);
    const b = Math.min(CORNER, Math.hypot(next.x - x, next.y - y) / 2);
    d += ` L${x - Math.sign(x - before.x) * a} ${y - Math.sign(y - before.y) * a} Q${x} ${y} ${x + Math.sign(next.x - x) * b} ${y + Math.sign(next.y - y) * b}`;
  }
  return d;
}

/**
 * A route with no stretch run out and straight back: where it turns round on its own line, at a point where
 * two links were joined, the point is left out, so that what runs the route turns off where the two lines
 * part.
 *
 * @param {Point[]} points
 * @returns {Point[]}
 */
function direct(points) {
  const apart = (a, b) => a.x !== b.x || a.y !== b.y;
  // One link ends where the next begins: the point is in the route once.
  const way = points.filter((point, at) => at === 0 || apart(point, points[at - 1]));
  for (let at = 1; at < way.length - 1; ) {
    const [before, here, after] = [way[at - 1], way[at], way[at + 1]];
    const [ax, ay, bx, by] = [here.x - before.x, here.y - before.y, after.x - here.x, after.y - here.y];
    // Back along the line it came by: the two stretches lie on one line, and point opposite ways.
    if (ax * by === ay * bx && ax * bx + ay * by < 0) {
      way.splice(at, 1);
      // The stretch before may now end on the point after, or turn round on it in its turn.
      if (!apart(way[at - 1], way[at])) way.splice(at, 1);
      at = Math.max(1, at - 1);
    } else at += 1;
  }
  return way;
}

/**
 * The way from one part to another on a picture, as a walkthrough's move runs it: along the map's own links
 * that the trace has in play, from the edge of the part that is left to the edge of the part that is reached,
 * through a part between where the move runs two links. Two links that share a stretch into that part are
 * run to where they part, and not into the part's edge and back. Where the map joins the two by no such
 * links it is the straight line between their middles.
 *
 * @param {import("../map/areas.js").Picture} picture
 * @param {ProjectMap} map
 * @param {{links: Map<number, {state: string}>}|null} trace
 * @param {string} from a part's id
 * @param {string} to another part's id
 * @returns {Point[]} in the picture's own pixels; empty where the picture lacks either part
 */
export function wayBetween(picture, map, trace, from, to) {
  const middle = (id) => {
    const card = picture.parts.get(id);
    return card ? { x: card.x + card.width / 2, y: card.y + card.height / 2 } : null;
  };
  const left = new Set(trace ? [...trace.links].filter(([, mark]) => mark.state === "current").map(([index]) => index) : []);
  const points = [];
  let here = from;
  while (here !== to && left.size > 0) {
    const index = [...left].find((one) => map.links[one]?.from === here || map.links[one]?.to === here);
    const way = index === undefined ? null : picture.links.find((one) => one.index === index);
    if (!way) break;
    left.delete(index);
    const forward = map.links[index].from === here;
    points.push(...(forward ? way.points : [...way.points].reverse()));
    here = forward ? map.links[index].to : map.links[index].from;
  }
  if (here === to && points.length > 1) return direct(points);
  const [start, end] = [middle(from), middle(to)];
  return start && end ? [start, end] : [];
}

// ───────────── the level ─────────────

/**
 * What a pull request's card marks on the map: each part its change touches, with how many of the change's
 * files lie in it, and how many lie outside the project's folder, which have no place on the map. A change
 * grouped by top folder rings nothing.
 *
 * @param {{grouping: string, groups: {id: string, files: number, outside?: true}[], outside: number}|null} card
 * @returns {{parts: Map<string, number>, outside: number}|null} `null` while no pull request is open
 */
export function changeMarks(card) {
  if (!card) return null;
  const inside = card.grouping === "part" ? card.groups.filter((group) => group.outside !== true && group.id !== "" && group.files > 0) : [];
  return { parts: new Map(inside.map((group) => [group.id, group.files])), outside: card.outside };
}

/**
 * @param {object} options
 * @param {(text: string, font: string) => number} options.measure a text's width in a canvas font, as in
 *   `500 13px "Helvetica Neue", sans-serif`: the level adds the page's own family to the weight and size
 * @param {(pick: import("./place.js").Pick|null) => void} [options.onPick] the person pointed at a part or a
 *   link, or let what was pointed at go
 * @param {(target: import("./place.js").Target) => void} [options.onGo] the person went down into a part, or to
 *   the place in the code where a link is shown
 * @param {(on: boolean) => void} [options.onList] the person changed how the level is drawn: as a list, or not
 * @param {((redraw: boolean) => void)|null} [options.onDraw] the person asked for the map to be drawn, or drawn
 *   again; `null` where no drawing is asked for from this board: a notice then keeps its sentence, and has no
 *   button
 * @param {(short: boolean) => void} [options.onRoom] it changed whether the picture is taller than its pane
 *   would be with nothing under the pane folded. Whoever folds what stands there does so before this returns:
 *   the level reads how much taller the pane has become, and counts that out when it next asks the question
 * @param {() => string} [options.modelName] the model the page names, or `""` while none is connected
 * @param {() => string[]} [options.files] the paths of the project's files, once the page has listed them
 * @param {boolean} [options.apart] whether the level stands apart from the call, on a screen held in the hand:
 *   a pane narrower than `NARROW` then draws the picture of a board `APART_BOARD` wide, every link of it, for
 *   the person to move about in. Without it such a pane keeps the phone's own form
 * @returns {import("./place.js").Level & {card: HTMLElement, inPlay: () => HTMLElement|null}} the level, the
 *   card that stands under it, and the part or the cell of the stop in play, for the cue to what is out of sight
 */
export function createAtlas({ measure, onPick = () => {}, onGo = () => {}, onList = () => {}, onDraw = () => {}, onRoom = () => {}, modelName = () => "", files = () => [], apart = false }) {
  const node = make("div", "atlas");
  const notes = make("div", "atlas-notes banners");
  notes.setAttribute("role", "status");
  notes.hidden = true;
  const box = make("div", "atlas-box");
  box.tabIndex = -1;
  // The picture at the size it is laid out, and the room it takes in the pane at the size it is drawn.
  const sheet = make("div", "atlas-picture");
  const world = make("div", "atlas-world");
  world.append(sheet);
  box.append(world);
  const list = make("div", "atlas-list");
  list.tabIndex = -1;
  list.hidden = true;
  // The link the keyboard is on, in words, where the map has no place for its verb. Its button says the same
  // to whoever cannot see it.
  const said = make("p", "atlas-said");
  said.setAttribute("aria-hidden", "true");
  said.hidden = true;
  // The files of an open pull request that lie outside the project's folder: counted under the map.
  const beyond = make("p", "atlas-outside");
  beyond.hidden = true;
  node.append(notes, box, list, said, beyond);

  const card = make("div", "about");
  card.hidden = true;

  /** How the level is drawn: the picture, or the same map as a list. */
  let listed = false;
  const toList = button("btn text small", "List", () => {
    listed = !listed;
    // The pointer is on this button, and no longer on what it pressed on the picture.
    unfold();
    onList(listed);
    draw();
  });
  toList.setAttribute("aria-pressed", "false");

  /** @type {View|null} */
  let view = null;
  /**
   * The picture as it was last laid out, with how many times larger than that it is drawn (`scale`); the pane
   * it was laid out for, and whether for a call (`talk`); whether the draw under way laid it out again; and the
   * room it has over it in the pane.
   */
  let made = null;
  let laid = null;
  let fresh = false;
  let stood = null;
  /** The room over it that the picture was last stood with, for a stop's badge on its first row. */
  let roomOver = 0;
  /**
   * What the draw under way still owes the pane once the picture is stood: the way to put back at its middle
   * what stood there (`zoom.js`), for a picture laid out again at a zoom of the person's; and whether what is
   * marked is to be brought in, for a picture that is first shown.
   */
  let back = null;
  let arriving = false;
  /**
   * Whether the picture is taller than its pane would be with nothing under the pane folded, as the page was
   * last told; and how much taller a fold made the pane, by what stood under it (`folds`).
   */
  let short = false;
  const gains = new Map();
  /** How tall the picture is at its own size in a pane of each height it has been asked about, for the map and the width it is laid out for. */
  const talls = new Map();
  /** The picture a call draws larger, for each height of the pane it has been laid out for, for that map and that width. */
  const larger = new Map();
  /** Whether the page is being told of the picture's room: a draw it answers with waits for the one under way. */
  let settling = false;
  /**
   * What the pointer and the keyboard are on: the part under the pointer and the link whose words are, the
   * part that holds the keyboard's focus and the link whose button does; and the part that holds the one Tab stop.
   */
  let hovered = null;
  let pointed = null;
  let keyed = null;
  let focused = null;
  let tabbed = null;

  /**
   * The buttons of the map in force, by part and by link, in the picture and in the list; each part's run of
   * badges; and each link's words as they are drawn where a finger could not press them.
   */
  const parts = new Map();
  const runs = new Map();
  /**
   * Each part's ring, which shows while the model reads a file of the part; the parts it is reading, and
   * the one of them the level looks for when it is asked to; and the stop the dot last ran to.
   */
  const rings = new Map();
  let reads = { now: null, before: [], seek: null };
  /** Each part's mark of an open pull request's change, and what the change marks (`changeMarks`). */
  const changes = new Map();
  let change = null;
  let hopped = "";
  const verbs = new Map();
  const twins = new Map();
  const cells = new Map();
  const rows = new Map();
  /**
   * The picture's lines as they are drawn (each with its stroke, its heads and what it last wore), what each
   * verb last wore and where the verbs that show last stood, and the placings of the verbs found so far.
   */
  let strokes = [];
  const wornBy = new Map();
  let spots = new Map();
  const placings = new Map();
  /** Where the button of each link the picture draws waits while its words do not show: half way along its route. */
  let waits = new Map();
  /** The map the picture's buttons were made for, and the one the list's were. */
  let mapDrawn = null;
  let mapListed = null;
  /** What the size the picture was stepped to is said through, once the place has given the way. */
  let say = () => {};

  /**
   * The person's own zoom on the picture: how many times the size the board draws it at. The pan is the box's
   * own scroll. It is made before the box's own listeners, so the click that ends a drag is taken before the
   * one that lets a pick go.
   */
  const lens = createZoom({
    pane: box,
    sheet: () => (made ? sheet : null),
    own: () => (made ? { width: made.width * made.scale, height: made.height * made.scale } : null),
    room: () => ({ width: box.clientWidth - 2 * MARGIN, height: box.clientHeight - 2 * MARGIN }),
    scale: () => made?.scale ?? 1,
    draw(zoom) {
      size();
      stand(true);
      // Back at the board's own size, a layout that was kept while the picture was not is made for the pane as it is.
      if (zoom === 1) draw();
    },
    home: () => reveal(),
    what: "map",
    onSay: (text) => say(text),
  });
  /** How many times the size it is laid out at the picture is drawn: the talk scale and the person's zoom. */
  const drawnAt = () => made.scale * lens.zoom();

  const pickedPart = () => (view?.pick?.kind === "part" ? view.pick.id : null);
  const pickedLink = () => (view?.map && view.pick?.kind === "link" ? linkIn(view.map, view.pick) : -1);
  const inPlayPart = () => (view?.trace ? ([...view.trace.parts].find(([, mark]) => mark.state === "current")?.[0] ?? null) : null);
  /** The part the person's own place stands on, where the pane is drawn from it. */
  const standsOn = () => (view && (!view.walk || view.taken) ? (view.spot?.part ?? null) : null);
  /** The part that holds the Tab stop: the one the keyboard was last on, else what is marked, else the first. */
  const tabStop = () => {
    const known = (id) => (id && parts.has(id) ? id : null);
    return known(tabbed) ?? known(pickedPart()) ?? known(inPlayPart()) ?? known(standsOn()) ?? parts.keys().next().value ?? null;
  };

  /** The walkthrough's stops in one part, each by its number and how it stands, for the part's name. */
  const stopsIn = (id) => {
    const steps = view.trace?.steps;
    return placesOf(view)
      .map((part, at) => ({ part, number: at + 1, state: steps?.[at] ?? (at === view.at ? "current" : "coming") }))
      .filter((one) => one.part === id);
  };
  /** The badges of a part's stops: three at most. */
  const badges = (mark) =>
    (mark?.badges ?? []).slice(0, 3).map((badge) => {
      const one = make("span", "part-n", badge.text);
      one.dataset.state = badge.state;
      return one;
    });

  const pressPart = (id) => (pickedPart() === id ? onGo({ part: id }) : onPick({ kind: "part", id }));
  const pressLink = (index) => {
    const link = view.map.links[index];
    if (pickedLink() !== index) return onPick({ kind: "link", from: link.from, to: link.to });
    if (link.at) onGo({ link: { from: link.from, to: link.to } });
  };

  // ───────────── the picture's buttons ─────────────

  /** Makes the buttons of a map: every part, and after each the links that leave it. */
  function build(map) {
    parts.clear();
    runs.clear();
    rings.clear();
    changes.clear();
    verbs.clear();
    twins.clear();
    wornBy.clear();
    const items = make("ul", "atlas-parts");
    items.setAttribute("aria-label", `The map of ${map.name}: ${count(map.parts.length, "part")}`);
    // In the order of the areas, and then the parts in none.
    const zones = zonesOf(map);
    const order = [...zones.flatMap((zone) => map.parts.filter((part) => part.group === zone)), ...map.parts.filter((part) => !zones.includes(part.group))];
    for (const part of order) {
      const face = button("part", "", () => pressPart(part.id));
      face.dataset.kind = part.kind;
      face.dataset.part = part.id;
      face.dataset.ground = zones.includes(part.group) ? "area" : "board";
      const name = make("span", "part-name");
      face.append(name);
      if (noteOf(part)) face.append(make("span", "part-note", noteOf(part)));
      // The stops' badges stand on the card's corner, half outside it: beside the button, so the card holds its words alone.
      const stops = make("span", "part-ns");
      stops.setAttribute("aria-hidden", "true");
      stops.dataset.ground = face.dataset.ground;
      runs.set(part.id, stops);
      face.addEventListener("pointerenter", (event) => event.pointerType === "mouse" && hover(part.id));
      face.addEventListener("pointerleave", () => hover(null));
      face.addEventListener("focus", () => {
        tabbed = part.id;
        roving();
        // A press focuses a part too: only the keyboard's focus, the one that shows its ring, brings links forward.
        keyAt(face.matches(":focus-visible") ? part.id : null);
        // The part the keyboard came to is brought whole into the pane, with its badges: a browser leaves one
        // that the pane's edge cuts as it is.
        if (made && face.matches(":focus-visible")) lens.show(face, { keep: MARGIN + (stops.children.length ? BADGE * drawnAt() : 0) });
      });
      face.addEventListener("blur", () => keyAt(null));
      // The ring of a part the model is reading stands beside the card too, around it.
      const ring = make("span", "part-ring");
      ring.setAttribute("aria-hidden", "true");
      rings.set(part.id, ring);
      // The ring of a part an open pull request's change touches, with how many of its files lie there.
      const touched = make("span", "part-change");
      touched.dataset.part = part.id;
      changes.set(part.id, touched);
      const item = make("li");
      item.append(face, stops, ring, touched);
      map.links.forEach((link, index) => {
        if (link.from !== part.id || !partIn(map, link.to)) return;
        const verb = button("verb visually-hidden", link.label, () => pressLink(index));
        verb.setAttribute("aria-label", linkName(map, link));
        // A press focuses a link's button too: only the keyboard's focus, the one that shows its ring, asks for
        // the link's words, so they stay under the press that is on them.
        verb.addEventListener("focus", () => keyOn(verb.matches(":focus-visible") ? index : null));
        verb.addEventListener("blur", () => keyOn(null));
        // Words that wait are out of sight, and the pointer is never on them.
        verb.addEventListener("pointerenter", (event) => event.pointerType === "mouse" && !verb.classList.contains("visually-hidden") && point(index));
        verb.addEventListener("pointerleave", () => point(null));
        verbs.set(index, verb);
        item.append(verb);
        // The same words where a finger cannot press them: drawn, and nothing more.
        const said = make("span", "verb-words", link.label);
        said.hidden = true;
        twins.set(index, said);
      });
      parts.set(part.id, face);
      items.append(item);
    }
    return items;
  }

  /** One Tab stop: the part the keyboard is on, and after it the links that leave it. */
  function roving() {
    const at = tabStop();
    for (const [id, face] of parts) face.tabIndex = id === at ? 0 : -1;
    for (const [index, verb] of verbs) verb.tabIndex = view?.map?.links[index].from === at ? 0 : -1;
    for (const [id, cell] of cells) cell.tabIndex = id === at ? 0 : -1;
    for (const row of rows.values()) row.tabIndex = -1;
  }

  /** The pointer came over a part, or left it. A narrow board draws no link for the pointer. */
  function hover(id) {
    if (hovered === id) return;
    hovered = id;
    if (made && !made.narrow) drawLinks();
  }

  /** The pointer came over a link's words, or left them. */
  function point(index) {
    if (pointed === index) return;
    pointed = index;
    if (made && !made.narrow) drawLinks();
  }

  /** The keyboard's focus came to a part, or left it. A narrow board draws no link for it. */
  function keyAt(id) {
    if (keyed === id) return;
    keyed = id;
    if (made && !made.narrow) drawLinks();
  }

  /** The keyboard came to a link's button, or left it. */
  function keyOn(index) {
    if (focused === index) return;
    focused = index;
    // A narrow board draws a link only while it is asked for, and the keyboard asks for the one it is on.
    if (made?.narrow) draw();
    else if (made) drawLinks();
  }

  /** Whether the pointer still rests on the part or the link's words that it pressed to pick. */
  const rests = () => (pickedPart() !== null ? hovered === pickedPart() : pickedLink() >= 0 && pointed === pickedLink());
  /** The button of what is picked on the picture: the part's card, or the link's words. */
  const pressed = () => (pickedPart() !== null ? parts.get(pickedPart()) : verbs.get(pickedLink())) ?? null;

  /**
   * Lets the card under the map open in full, where it was kept to its first line.
   *
   * @returns {boolean} whether it was
   */
  function unfold() {
    if (card.dataset.held !== "true") return false;
    card.dataset.held = "false";
    fade();
    return true;
  }
  // The card stays as it is while the pointer goes down from what it pressed, towards the card's own buttons:
  // they would move from under it. It opens once the pointer is on the map again, beside or above what it
  // pressed; the pane is then shorter, and keeps what is picked in sight.
  box.addEventListener("pointermove", (event) => {
    if (card.dataset.held !== "true") return;
    const on = pressed();
    if (on && (on.contains(event.target) || event.clientY > on.getBoundingClientRect().bottom)) return;
    unfold();
  });
  // A key says the keyboard is in use, wherever the pointer was left: the card opens, and what is picked is
  // brought into sight under it.
  for (const within of [node, card]) within.addEventListener("keydown", () => unfold() && reveal());

  world.addEventListener("keydown", (event) => {
    const face = event.target.closest?.(".part");
    if (!face || !made) return;
    const id = face.dataset.part;
    // A part that a press focused holds the keyboard's focus from its first key on.
    if (face.matches(":focus-visible")) keyAt(id);
    const order = [...parts.keys()];
    const to = event.key.startsWith("Arrow") ? nearest(made.parts, id, event.key) : event.key === "Home" ? order[0] : event.key === "End" ? order[order.length - 1] : null;
    if (to) {
      event.preventDefault();
      parts.get(to).focus();
    } else if (event.key === " ") {
      // Space picks, or lets go; Enter goes down.
      event.preventDefault();
      onPick(pickedPart() === id ? null : { kind: "part", id });
    } else if (event.key === "Enter") {
      event.preventDefault();
      onGo({ part: id });
    }
  });
  // A press on the map's empty ground lets what is pointed at go.
  box.addEventListener("click", (event) => {
    if (event.target.closest("button")) return;
    if (pickedPart() !== null || pickedLink() >= 0) onPick(null);
  });

  // ───────────── the picture ─────────────

  let family = "";
  const wide = (text, font) => measure(text, `${font} ${family}`);

  /**
   * What a picture short of room folds under the pane, named with what its height turns on: the project's
   * card at the size of the page's controls, a walkthrough's stop in the guide's phase, with a call on or not,
   * as the stop in play's or as a stop the person picked; or `""` for nothing that folds (the card of a part
   * or a link that is picked).
   */
  const folds = (capsule) => (!card.hidden ? (card.dataset.about === "project" ? `project ${capsule}` : "") : view.walk ? `stop ${view.phase} ${view.live} ${view.pick?.kind === "stop"}` : "");

  /** Tells the page whether the picture is short of room, and reads how much taller the fold made the pane. */
  function tell(next, under) {
    const before = box.clientHeight;
    short = next;
    onRoom(short);
    if (short && under) gains.set(under, Math.max(0, box.clientHeight - before));
  }

  /**
   * Settles whether the picture is short of room: taller than its pane would be with nothing under the pane
   * folded. A fold makes the pane taller, so the question is asked of the pane less what the fold gave it,
   * and a fold cannot undo itself.
   *
   * @param {(height: number) => number} tallIn how tall the picture is in a pane of some height
   * @param {string} under what stands under the pane that a fold would fold (`folds`), or `""`
   * @returns {number} the pane's height once the page has been told
   */
  function settle(tallIn, under) {
    // What a fold gives is not yet known for what stands there now: the pane is asked with nothing folded.
    if (short && under && !gains.has(under)) tell(false, under);
    // Each turn tells the page the other of two things, and what it is told it keeps: the turns end.
    for (let turn = 0; turn < 3; turn++) {
      const room = box.clientHeight - (short && under ? gains.get(under) : 0);
      const next = tallIn(room) > room;
      if (next === short) break;
      tell(next, under);
    }
    return box.clientHeight;
  }

  /** How wide a board a pane's picture is laid out for: apart from the call, a pane as narrow as a phone's draws a wider board's picture, to move about in. */
  const boardOf = (width) => (apart && width < NARROW ? APART_BOARD : width);

  /** Whether a view has something picked on the map: a part, or a link the map has. */
  const picks = (one) => one.pick?.kind === "part" || (Boolean(one.map) && one.pick?.kind === "link" && linkIn(one.map, one.pick) >= 0);

  /**
   * Whether the picture in force is the one a view would be laid out as in the box as it is: the same map, at
   * the same width, with controls of the same size, for a call or for none.
   *
   * A picture that a call draws larger fills its pane, so a card that grows under a pick puts the picture's
   * foot out of sight, and where scroll bars take room one comes; one the person draws larger brings them
   * too. That changes the pane's width inside and nothing else: under a pick, and at a zoom, the pane is
   * the same one, and the picture stays as it is.
   *
   * @param {View} one
   * @param {number} capsule the height of a small control, in the page's own px
   * @returns {boolean}
   */
  function standsFor(one, capsule) {
    if (laid === null || one.map !== mapDrawn) return false;
    const width = box.clientWidth;
    const talk = talks(one.live, width);
    const asWide = (talk && picks(one) && laid.talk) || lens.zoom() !== 1 ? box.offsetWidth === laid.outer : width === laid.width;
    return asWide && capsule === laid.capsule && talk === laid.talk;
  }

  /**
   * Lays the picture out for the pane the level has, when the map or the pane changed, or a call started or
   * ended. While something is picked the picture keeps the height it was laid out for: a card that comes or
   * goes under the pane with a pick takes room from the pane's foot, and the map does not move under the
   * pointer. Only a narrow board's picture depends on which links are asked for.
   *
   * In a call, on a board that is not narrow, the picture is the one `enlarged` gives for the pane: laid out
   * for a smaller board, to be drawn larger. Whether it is short of room is asked of it at its own size, as
   * with no call: a card folds under the pane for a map that would scroll, never for a larger one.
   *
   * A picture the person has drawn larger or smaller keeps its layout until the pane itself changes: it is
   * not laid out again for a pane that only changed height, nor for a scroll bar that came with the zoom.
   * A new map, a call that starts or ends, and the picture of another board are drawn at the board's own size.
   *
   * A level that is drawn while another altitude is in front (it lies under that level, as the ground her
   * stop goes by) asks nothing of its room: what stands under the pane then is not the map's to fold. It
   * keeps the height it was laid out for, or with no picture yet takes the pane's as it is, and asks once it
   * is in front. A picture the person holds to (something picked on it, or a size of their own) is not laid
   * out for another pane there at all: it would keep that layout once in front, with its room never asked.
   * It stays as it is, says that it does not fit (`fits`), and is laid out when it is next in front.
   */
  function lay() {
    const { map } = view;
    const [width, pane] = [box.clientWidth, box.clientHeight];
    const talk = talks(view.live, width);
    const covered = view.altitude !== "map";
    const roomy = apart && width < NARROW;
    const board = boardOf(width);
    // What the pointer and the keyboard were on belonged to the map that was drawn.
    if (map !== mapDrawn) [hovered, pointed, keyed, focused] = [null, null, null, null];
    const { only } = linksAsked(view, { focused });
    const style = getComputedStyle(node);
    family = family || style.fontFamily;
    const capsule = parseFloat(style.getPropertyValue("--h-sm")) || 32;
    const links = [...only].sort((a, b) => a - b).join(",");
    const picked = pickedPart() !== null || pickedLink() >= 0;
    const zoomed = lens.zoom() !== 1;
    const same = standsFor(view, capsule);
    if (covered && !same && map === mapDrawn && laid !== null && (picked || zoomed)) {
      fresh = false;
      return;
    }
    const rerouted = same && made.narrow && links !== laid.links;
    // The picture in force is the one of its own size for the height it was laid out for, unless it is drawn larger.
    const pictures = new Map(same && !rerouted && made.scale === 1 ? [[laid.height, made]] : []);
    const pictured = (height) => {
      if (!pictures.has(height)) pictures.set(height, { ...areas({ map, width: board, height, measure: wide, only, capsule }), scale: 1 });
      return pictures.get(height);
    };
    // A picture's height does not turn on which links are asked for: it is kept for as long as the map and
    // the width are, so a walkthrough that moves from stop to stop is not laid out again to be asked about.
    // So is the picture a call draws larger, which is found by laying the map out for every scale down to its own.
    if (!same || talls.size >= TALLS_MOST || larger.size >= TALLS_MOST) [talls, larger].forEach((kept) => kept.clear());
    const tallIn = (height) => {
      if (!talls.has(height)) talls.set(height, pictured(height).height);
      return talls.get(height);
    };
    const grown = (height) => {
      if (!larger.has(height)) larger.set(height, enlarged({ map, pane: { width, height }, measure: wide, only, capsule }));
      return larger.get(height);
    };
    const under = folds(capsule);
    const held = same && (picked || zoomed || covered);
    const settled = same && pane === laid.pane && under === laid.under;
    settling = true;
    const height = held || settled ? laid.height : covered ? pane : settle(tallIn, under);
    settling = false;
    // The pane as it was last asked about stays the one a pick was made in: letting the pick go finds it again.
    if (!held && !covered) laid = { ...laid, pane: box.clientHeight, under };
    fresh = !same || height !== laid.height;
    if (!fresh && !rerouted) return;
    const rebuilt = map !== mapDrawn;
    const another = rebuilt || talk !== laid?.talk || roomy !== Boolean(laid?.roomy);
    if (another) lens.reset();
    // Laid out again at a zoom of the person's, the picture keeps at the pane's middle what stood there.
    back = made && lens.zoom() !== 1 ? lens.hold() : null;
    made = talk ? grown(height) : pictured(height);
    laid = { ...laid, width, outer: box.offsetWidth, height, capsule, links, talk, roomy };
    placings.clear();
    if (rebuilt) {
      const kept = document.activeElement?.dataset?.part;
      sheet.replaceChildren(make("div", "atlas-areas"), drawn("svg", { class: "atlas-links", "aria-hidden": "true" }), build(map), make("div", "atlas-words"));
      sheet.lastChild.setAttribute("aria-hidden", "true");
      sheet.lastChild.append(...twins.values());
      world.replaceChildren(sheet);
      mapDrawn = map;
      if (kept && parts.has(kept)) parts.get(kept).focus({ preventScroll: true });
    }
    size();
    // The zoom is kept inside the new picture's reach, and the draw under way draws it.
    settling = true;
    lens.refresh();
    // A picture wider than its pane is first shown whole where that draws it at nearly its own size, and else
    // at its own size: from its top, and then with what is marked brought in.
    if (another && roomy) {
      const { least } = lens.within();
      if (least >= WHOLE_FROM) lens.to(least, undefined, false);
      [box.scrollLeft, box.scrollTop] = [0, 0];
      arriving = true;
    }
    settling = false;
    node.dataset.detail = made.detail;
    node.dataset.narrow = String(made.narrow);

    const [zones, lines] = sheet.children;
    zones.replaceChildren(
      ...made.areas.map((area) => {
        const region = make("div", "area");
        Object.assign(region.style, { left: `${area.x}px`, top: `${area.y}px`, width: `${area.width}px`, height: `${area.height}px` });
        region.append(make("p", "label area-name", area.id));
        return region;
      }),
    );
    lines.setAttribute("width", made.width);
    lines.setAttribute("height", made.height);
    strokes = linesOf(made.links).map((line) => ({ line, path: drawn("path", { class: "link" }), tips: [], worn: "", over: 0 }));
    waits = new Map(made.links.map((way) => [way.index, halfWay(way.points)]));
    for (const [id, face] of parts) {
      const at = made.parts.get(id);
      Object.assign(face.style, { left: `${at.x}px`, top: `${at.y}px`, width: `${at.width}px`, height: `${at.height}px` });
      face.firstChild.textContent = at.name;
      face.dataset.rows = String(at.rows);
      Object.assign(runs.get(id).style, { left: `${at.x}px`, top: `${at.y}px` });
      Object.assign(rings.get(id).style, { left: `${at.x}px`, top: `${at.y}px`, width: `${at.width}px`, height: `${at.height}px` });
      Object.assign(changes.get(id).style, { left: `${at.x}px`, top: `${at.y}px`, width: `${at.width}px`, height: `${at.height}px` });
    }
    markChange();
  }

  /** The room the picture takes in the pane: its size as it is drawn, in whole pixels. */
  const taken = () => ({ width: Math.ceil(made.width * drawnAt()), height: Math.ceil(made.height * drawnAt()) });

  /**
   * Gives the picture its room in the pane and draws it at its size: in the middle of a pane that is wider,
   * and in one that is narrower with the layout's margin at each side, where the pane scrolls sideways
   * (`data-sideways`, on the box). Only a picture that is not at the board's own size is wider than its
   * pane, and the wider board's picture that a level apart draws in a narrow one. The picture keeps the size
   * it is laid out at, and is drawn larger from its top left corner.
   */
  function size() {
    const room = taken();
    const width = box.clientWidth;
    const wide = room.width > width - 2 * MARGIN && (lens.zoom() !== 1 || Boolean(laid.roomy));
    box.dataset.sideways = String(wide);
    world.style.width = `${room.width + (wide ? 2 * MARGIN : 0)}px`;
    world.style.height = `${room.height}px`;
    world.style.marginLeft = `${wide ? 0 : Math.max(0, Math.floor((width - room.width) / 2))}px`;
    world.dataset.scale = String(made.scale);
    world.dataset.zoom = String(lens.zoom());
    const by = drawnAt();
    Object.assign(sheet.style, { width: `${made.width}px`, height: `${made.height}px`, left: wide ? `${MARGIN}px` : "", transform: by === 1 ? "" : `scale(${by})` });
  }

  /**
   * The room a picture drawn larger is to have over it. It fills its pane to the layout's margin, and a stop's
   * badge stands further than that out of its card: where a walkthrough has a stop on a part of the picture's
   * first row, the picture keeps the badge's reach over it, as it is drawn, so the badge is whole.
   */
  function badgeRoom() {
    if (drawnAt() === 1 || !view.trace) return 0;
    const reaches = [...view.trace.parts].some(([id, mark]) => (mark.badges ?? []).length > 0 && made.parts.has(id) && made.parts.get(id).y < BADGE);
    return reaches ? Math.ceil(BADGE * drawnAt()) : 0;
  }

  /**
   * Stands the picture in the pane, as tall as it is drawn: afresh where it was laid out again, where the
   * room it is to have over it changed and where its size did (`afresh`), and else with the room it had over
   * it. What a control that floats over the pane's lower corner covers is no room to stand in, and a picture
   * that scrolls keeps as much more under it.
   */
  function stand(afresh = false) {
    const over = badgeRoom();
    const plate = lens.plate();
    const { top, bottom } = marginsOf(taken().height, box.clientHeight - plate, afresh || fresh || over !== roomOver ? null : stood, over);
    [stood, roomOver] = [top, over];
    world.style.marginTop = `${top}px`;
    world.style.marginBottom = `${bottom + (bottom > 0 ? plate : 0)}px`;
  }

  /** Draws what the view marks on the parts: the picked, the stop in play, where the person stands, the stops' badges. */
  function drawParts() {
    const { map, trace } = view;
    for (const [id, face] of parts) {
      const mark = trace?.parts.get(id) ?? null;
      face.setAttribute("aria-pressed", String(pickedPart() === id));
      if (mark) face.dataset.state = mark.state;
      else delete face.dataset.state;
      if (standsOn() === id) face.setAttribute("aria-current", "location");
      else face.removeAttribute("aria-current");
      face.setAttribute("aria-label", partName(partIn(map, id), stopsIn(id)));
      runs.get(id).replaceChildren(...badges(mark));
    }
  }

  /** The verbs that show for what is asked, and where: kept for the picture, so that a pointer back on a card it has been on finds them. */
  function placed({ rest, asked, longest, must }) {
    const key = JSON.stringify([rest, asked, [...longest], must]);
    if (!placings.has(key)) {
      if (placings.size >= PLACINGS_MOST) placings.clear();
      placings.set(key, verbsShown(made, { rest, asked, longest, must }));
    }
    return placings.get(key);
  }

  /**
   * Draws the links and the verbs that show: what the view marks, and what the pointer and the keyboard are
   * on. A line is drawn again only when what it wears changed, and so is a verb.
   */
  function drawLinks() {
    const { map, trace } = view;
    const [, lines] = sheet.children;
    const picked = pickedLink();
    const on = { hovered, keyed, focused, pointed };
    const asks = linksAsked(view, on);
    // A pick never moves what was pressed: words pressed where they rest stay there for as long as the pointer
    // is on them, asked for as with nothing picked, and take a picked link's place once the pointer has left.
    const resting = view.walk ? null : (made.links.find((way) => way.index === picked)?.verb ?? null);
    const kept = picked >= 0 && pointed === picked && resting !== null && spots.get(picked) === resting;
    const shown = made.narrow ? new Map() : placed(kept ? { ...asks, must: linksAsked({ ...view, pick: null }, on).must } : asks);
    spots = shown;
    // Words that no longer show have gone from under the pointer, whether or not it has moved since.
    if (pointed !== null && !shown.has(pointed)) pointed = null;
    const { forward } = linksAsked(view, { ...on, pointed });
    let changed = false;
    for (const stroke of strokes) {
      const mark = markOf(stroke.line, trace, forward);
      const worn = JSON.stringify(mark);
      if (worn === stroke.worn) continue;
      const shape = shapeOf(stroke.line, mark);
      wear(stroke.path, mark).setAttribute("d", shape.d);
      stroke.tips = shape.heads.map((head) => wear(drawn("path", { class: "tip", d: head.d }), head));
      [stroke.worn, stroke.over, changed] = [worn, mark.over, true];
    }
    // The path is drawn over what is pointed at, and that over the rest.
    if (changed) lines.replaceChildren(...[...strokes].sort((a, b) => a.over - b.over).flatMap((one) => [one.path, ...one.tips]));

    for (const [index, verb] of verbs) {
      // A verb shows where the layout gives it a place, and nowhere else. Words that wait have their button
      // on their link, out of sight: a browser that brings the keyboard's focus into the pane then leads to
      // the link, and not to the picture's corner.
      const spot = shown.get(index) ?? null;
      const wait = spot ? null : (waits.get(index) ?? null);
      const wears = spot ? verbWear(spot, trace?.links.get(index) ?? null, forward.get(index) ?? null) : { anchor: null, ground: null, plate: null, toward: null, state: null, forward: null };
      const worn = JSON.stringify([spot ? [spot.x, spot.y, spot.max ?? 0] : wait, wears, picked === index]);
      if (wornBy.get(index) === worn) continue;
      wornBy.set(index, worn);
      const said = twins.get(index);
      verb.setAttribute("aria-pressed", String(picked === index));
      verb.classList.toggle("visually-hidden", !spot);
      said.hidden = !spot;
      if (picked === index) said.dataset.picked = "true";
      else delete said.dataset.picked;
      for (const words of [verb, said]) {
        for (const [name, value] of Object.entries(wears)) {
          if (value) words.dataset[name] = value;
          else delete words.dataset[name];
        }
        // A plate is as wide as the layout made it, whatever weight its words are drawn in: the layout measured
        // them in their heaviest. Words on one line stand in its middle; the others break where the layout broke them.
        if (spot) Object.assign(words.style, { left: `${spot.x}px`, top: `${spot.y}px`, width: `${spot.width}px`, whiteSpace: spot.max ? "normal" : "nowrap" });
        else words.removeAttribute("style");
      }
      if (wait) Object.assign(verb.style, { left: `${wait.x}px`, top: `${wait.y}px` });
    }
    // The one button the keyboard is on has to be seen. Its line is brought forward; where the map has no
    // place for its words, the level says the link in full at the pane's foot, over the map and moving nothing.
    const unsaid = focused !== null && !shown.has(focused);
    said.hidden = !unsaid;
    if (unsaid && said.textContent !== sentenceOf(map, map.links[focused])) said.textContent = sentenceOf(map, map.links[focused]);
  }

  /** Draws what the view marks on the picture: the picked, the stop in play, the path, and the verbs that show. */
  function paint() {
    drawParts();
    drawLinks();
    roving();
    ringParts();
  }

  /** Rings the parts an open pull request's change touches, with their counts, and counts the files outside. */
  function markChange() {
    for (const [id, mark] of changes) {
      const files = change?.parts.get(id) ?? 0;
      mark.hidden = files === 0;
      mark.replaceChildren(...(files > 0 ? [make("span", "part-change-n", files.toLocaleString("en-US"))] : []));
      parts.get(id)?.setAttribute("data-changed", String(files > 0));
    }
    beyond.hidden = !(change?.outside > 0);
    beyond.textContent = change?.outside > 0 ? PR.outsideMap(change.outside) : "";
  }

  /**
   * Shows each part's ring as the model's reading stands: whole on the part it is reading, faint on the ones
   * it read before in this question, and none on the rest. A ring comes in the time of a step and steps back
   * more slowly, by opacity alone, so the newest is the brightest; where motion is not welcome it is on or off.
   */
  function ringParts() {
    for (const [id, one] of rings) {
      const to = reads.now === id ? 1 : reads.before.includes(id) ? READ_BEFORE : 0;
      if (one.dataset.shows === String(to)) continue;
      const from = one.dataset.shows === undefined ? 0 : parseFloat(getComputedStyle(one).opacity) || 0;
      one.dataset.shows = String(to);
      for (const run of one.getAnimations?.() ?? []) run.cancel();
      one.style.opacity = String(to);
      if (from !== to && !calm() && typeof one.animate === "function") one.animate([{ opacity: from }, { opacity: to }], pace(node, to === 1 ? "--dur-step" : "--dur-linger"));
    }
  }

  // ───────────── the list ─────────────

  /** Makes the list of a map: under each group's name a cell for each part, and under a part the links that leave it. */
  function buildList(map) {
    cells.clear();
    rows.clear();
    const column = make("div", "list-column");
    for (const { group, parts: members } of listOf(map)) {
      column.append(make("p", "label list-group", group ?? "In no area"));
      const held = make("ul", "group list-parts");
      for (const part of members) {
        const cell = button("cell list-part", "", () => pressPart(part.id));
        cell.dataset.part = part.id;
        const name = make("span", "list-name");
        const stops = make("span", "list-ns");
        stops.setAttribute("aria-hidden", "true");
        name.append(stops, part.name);
        cell.append(name, make("span", "list-about", part.summary), make("span", "list-kind", kindOf(part)));
        cell.addEventListener("focus", () => {
          tabbed = part.id;
          roving();
        });
        cells.set(part.id, cell);
        const item = make("li", "list-item");
        item.append(cell);
        const leaving = map.links.map((link, index) => ({ link, index })).filter(({ link }) => link.from === part.id && partIn(map, link.to));
        if (leaving.length > 0) {
          const under = make("ul", "list-links");
          under.setAttribute("aria-label", `The links that leave ${lower(part.name)}`);
          for (const { link, index } of leaving) {
            const row = button("row list-link", "", () => pressLink(index));
            const arrow = make("span", "link-way", "→");
            arrow.setAttribute("aria-hidden", "true");
            const said = make("span", "link-words", `${link.label} `);
            said.append(make("strong", "", lower(partIn(map, link.to).name)));
            row.append(arrow, said);
            if (link.at) row.append(make("span", "link-at mono", placeOf(link)));
            row.setAttribute("aria-label", linkName(map, link));
            rows.set(index, row);
            const line = make("li");
            line.append(row);
            under.append(line);
          }
          item.append(under);
        }
        held.append(item);
      }
      column.append(held);
    }
    return column;
  }

  function paintList() {
    const { map, trace } = view;
    for (const [id, cell] of cells) {
      const mark = trace?.parts.get(id) ?? null;
      cell.setAttribute("aria-pressed", String(pickedPart() === id));
      if (mark) cell.dataset.state = mark.state;
      else delete cell.dataset.state;
      cell.setAttribute("aria-label", partName(partIn(map, id), stopsIn(id)));
      cell.firstChild.firstChild.replaceChildren(...badges(mark));
    }
    for (const [index, row] of rows) {
      const mark = trace?.links.get(index) ?? null;
      row.setAttribute("aria-pressed", String(pickedLink() === index));
      if (mark) row.dataset.state = mark.state;
      else delete row.dataset.state;
    }
    roving();
  }

  // A list's keys: Up and Down move through its cells and rows in order, Space picks, Enter goes down.
  list.addEventListener("keydown", (event) => {
    const on = event.target.closest?.(".list-part, .list-link");
    if (!on) return;
    const all = [...list.querySelectorAll(".list-part, .list-link")];
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    const to = step ? all[all.indexOf(on) + step] : event.key === "Home" ? all[0] : event.key === "End" ? all[all.length - 1] : null;
    if (to) {
      event.preventDefault();
      to.focus();
      return;
    }
    if (event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    const id = on.dataset.part;
    const index = [...rows].find(([, row]) => row === on)?.[0];
    if (id !== undefined) return event.key === " " ? onPick(pickedPart() === id ? null : { kind: "part", id }) : onGo({ part: id });
    const link = view.map.links[index];
    if (event.key === " ") return onPick(pickedLink() === index ? null : { kind: "link", from: link.from, to: link.to });
    if (link.at) onGo({ link: { from: link.from, to: link.to } });
  });

  // ───────────── the notice and the card ─────────────

  function note() {
    // A press that waits for the question at work is the page's to keep: the standing says so (`pending`).
    const notice = view.map ? noticeOf({ standing: view.standing, model: modelName(), kept: Boolean(view.standing.pending) }) : null;
    notes.hidden = !notice;
    const said = notice ? `${notice.text}\n${notice.button?.label ?? ""}` : "";
    if (notes.dataset.said === said) return;
    notes.dataset.said = said;
    const held = notes.contains(document.activeElement);
    if (!notice) notes.replaceChildren();
    else {
      const banner = make("div", notice.caution ? "banner caution" : "banner");
      const mark = make("span", "banner-mark", notice.caution ? "✕" : "●");
      mark.setAttribute("aria-hidden", "true");
      banner.append(mark, make("p", "", notice.text));
      notes.replaceChildren(banner);
      if (notice.button && onDraw) {
        const press = button("btn text small", notice.button.label, () => onDraw(notice.button.redraw));
        press.disabled = notice.button.off;
        banner.append(press);
        if (held && !press.disabled) press.focus({ preventScroll: true });
      }
    }
    // The button that was pressed is gone, or off: the keyboard goes on to the map.
    if (held && !notes.contains(document.activeElement)) focusTarget().focus({ preventScroll: true });
  }

  /** The three shapes, named. */
  function key() {
    const shapes = make("ul", "key");
    shapes.setAttribute("aria-label", "What the shapes are");
    for (const [kind, word] of [["part", "Part"], ["thing", "Thing"], ["outside", "Outside the code"]]) {
      const item = make("li");
      const mark = make("span", "key-mark");
      mark.dataset.kind = kind;
      mark.setAttribute("aria-hidden", "true");
      item.append(mark, word);
      shapes.append(item);
    }
    return shapes;
  }

  function about() {
    const on = aboutOf({ view, model: modelName(), files: files() });
    // Under a walkthrough the stop's card stands here, and this one takes its place only while a part or a link is picked.
    card.hidden = !on || view.altitude !== "map" || (Boolean(view.walk) && on.about === "project");
    if (!on) return void card.replaceChildren();
    const said = JSON.stringify([on, view.live]);
    if (card.dataset.said === said) return;
    const held = card.contains(document.activeElement);
    card.dataset.said = said;
    card.dataset.about = on.about;
    const head = make("div", "about-head");
    const name = make("h3", "about-name", on.name);
    const line = make("span", "about-kind", on.line);
    const tools = make("div", "about-tools");
    head.append(name, line, tools);
    const band = make("div", "about-band");
    if (on.about === "project") {
      // On a narrow board the row above already names the project: the card keeps the count, who drew it and the key.
      band.append(key());
    } else {
      // The pill stands before the tools, so a narrow board can give it a line of its own.
      if (view.live) tools.before(make("span", "pill code-pick", "Goes with your next question"));
      const forget = button("btn text icon about-forget", "✕", () => onPick(null));
      forget.setAttribute("aria-label", on.forget);
      tools.append(forget);
      const { pick } = view;
      if (on.go) tools.append(button("btn text small about-go", on.go, () => onGo(pick.kind === "part" ? { part: pick.id } : { link: { from: pick.from, to: pick.to } })));
      const ways = make("ul", "about-links");
      if (on.about === "part") {
        ways.setAttribute("aria-label", `The links of ${lower(on.name)}`);
        for (const way of on.ways) {
          const press = button("way", "", () => onPick({ kind: "link", from: way.link.from, to: way.link.to }));
          const arrow = make("span", "way-mark", way.out ? "→" : "←");
          arrow.setAttribute("aria-hidden", "true");
          press.append(arrow, way.words);
          press.setAttribute("aria-label", way.name);
          const item = make("li");
          item.append(press);
          ways.append(item);
        }
      } else {
        ways.setAttribute("aria-label", "The two parts it joins");
        for (const end of on.ends) {
          const item = make("li");
          item.append(button("way", end.name, () => onPick({ kind: "part", id: end.id })));
          ways.append(item);
        }
      }
      band.append(ways);
    }
    card.replaceChildren(head, make("p", "about-words", on.words), band);
    band.firstChild.addEventListener("scroll", fade);
    // The card does not grow over what the pointer still rests on: where it would, it keeps to its first line
    // until the pointer has left what it pressed.
    card.dataset.held = "false";
    const under = on.about !== "project" && !card.hidden && rests() ? pressed() : null;
    if (under && under.getBoundingClientRect().bottom > box.getBoundingClientRect().bottom) card.dataset.held = "true";
    fade();
    // The button that was pressed may be gone: the keyboard goes on from the card's first, or from the map.
    if (held) (card.querySelector("button") ?? focusTarget()).focus({ preventScroll: true });
  }

  /** A part's links are one row that scrolls sideways: an end of it that hides some says so. */
  function fade() {
    const run = card.querySelector(".about-links");
    if (!run) return;
    // The two sizes are whole px of the page's own and the offset is not: under the page's scale the offset at
    // the far end is up to a px and a quarter short of their difference.
    const [before, after] = [run.scrollLeft > 1, run.scrollLeft + run.clientWidth < run.scrollWidth - 2];
    run.dataset.more = before && after ? "both" : before ? "before" : after ? "after" : "none";
  }

  // ───────────── drawing a view ─────────────

  function draw() {
    // The page answered what it was told of the picture's room by drawing again: the draw under way finishes.
    if (!view || settling) return;
    toList.setAttribute("aria-pressed", String(listed));
    node.dataset.list = String(listed);
    note();
    about();
    fade();
    box.hidden = listed;
    list.hidden = !listed;
    // The size is the picture's: a list has none to change, and neither has a map that is not there.
    lens.control.hidden = listed || !view.map;
    if (!view.map) {
      world.replaceChildren(make("p", "fine atlas-none", "Reading the map…"));
      // The last picture's size and place are not this sentence's.
      world.removeAttribute("style");
      delete world.dataset.scale;
      delete world.dataset.zoom;
      box.dataset.sideways = "false";
      sheet.replaceChildren();
      list.replaceChildren();
      [mapDrawn, mapListed, made, laid, stood, strokes, spots, waits, back] = [null, null, null, null, null, [], new Map(), new Map(), null];
      said.hidden = true;
      for (const kept of [parts, runs, verbs, twins, wornBy, placings, cells, rows]) kept.clear();
      lens.reset();
      lens.refresh();
      return;
    }
    if (listed) {
      if (mapListed !== view.map) {
        list.replaceChildren(buildList(view.map));
        mapListed = view.map;
      }
      return paintList();
    }
    // A level that is not on screen has no size to lay a picture out in: it is drawn when it has one.
    if (box.clientWidth === 0 || box.clientHeight === 0) return;
    lay();
    stand();
    back?.();
    back = null;
    if (arriving) reveal();
    arriving = false;
    paint();
  }

  /** How tall the pane on screen (the picture's, or the list's) was when it was last seen. */
  let tall = 0;
  const sized = new ResizeObserver(() => {
    const was = tall;
    tall = (listed ? list : box).clientHeight;
    // A level that has left the screen has no pointer resting on it: the card is whole when it comes back.
    if (tall === 0) unfold();
    draw();
    if (tall > 0 && tall < was) keep(was);
  });
  sized.observe(box);

  /**
   * Works the picture out for the pane as it now is, and keeps it, without drawing anything: the level is
   * not in front, and what the pane's height is with another altitude there is what it will most likely be
   * shown in next. What takes long to find is kept: how tall the picture is at its own size in that pane,
   * which is asked before it is laid out, and the picture a call draws larger (the map is laid out for
   * every scale down to its own). The one in force stays as it is drawn.
   */
  function fit() {
    if (listed || !made || !view?.map || view.map !== mapDrawn) return;
    const [width, height] = [box.clientWidth, box.clientHeight];
    if (width === 0 || height === 0 || !talks(view.live, width) || (talls.has(height) && larger.has(height))) return;
    if (talls.size >= TALLS_MOST || larger.size >= TALLS_MOST) return;
    const capsule = parseFloat(getComputedStyle(node).getPropertyValue("--h-sm")) || 32;
    if (!standsFor(view, capsule)) return;
    const { only } = linksAsked(view, { focused });
    if (!talls.has(height)) talls.set(height, areas({ map: view.map, width: boardOf(width), height, measure: wide, only, capsule }).height);
    if (!larger.has(height)) larger.set(height, enlarged({ map: view.map, pane: { width, height }, measure: wide, only, capsule }));
  }
  sized.observe(list);

  /** The part the level is to look for by itself, where the picture has it. */
  const lookedFor = () => (reads.seek && made?.parts.has(reads.seek) ? reads.seek : null);

  /**
   * The parts to bring into sight: the one the view marks, and the ones at the far ends of what leads from it.
   * While the board follows a walkthrough that is its stop, with both ends of the link in play: a pick that
   * outlived a hand-back is not where the person looks. Else it is what is picked, with every link of a
   * picked part; else the stop in play, or where the person stands.
   *
   * @returns {{first: string, ends: string[]}|null} by the parts' ids
   */
  function sought() {
    const { map } = view;
    const ends = (links) => links.flatMap((index) => [map.links[index].from, map.links[index].to]);
    const play = inPlayPart();
    if (play && view.walk && !view.taken) return { first: play, ends: ends(linksAsked(view).asked) };
    const first = pickedPart() ?? (pickedLink() >= 0 ? map.links[pickedLink()].from : null);
    if (first) return { first, ends: ends([...linksAsked(view).forward.keys()]) };
    const id = play ?? standsOn();
    return id ? { first: id, ends: [] } : null;
  }

  /**
   * Where what the view marks stands in the pane's scrolled content: the marked part, and the far ends that
   * go with it. Or where the parts that are named stand (`want`); one of them may be looked for by its ring
   * (`ringed`), which stands out of its card all round.
   */
  function marked(want = view?.map ? sought() : null, ringed = null) {
    if (!want) return null;
    if (listed) {
      const row = pickedLink() >= 0 ? rows.get(pickedLink()) : cells.get(want.first);
      if (!row) return null;
      // The rects are in the window's px, and the list scrolls in the page's own.
      const by = drawnBy(list);
      const [around, at] = [list.getBoundingClientRect(), row.getBoundingClientRect()];
      return { first: { top: (at.top - around.top) / by + list.scrollTop, bottom: (at.bottom - around.top) / by + list.scrollTop }, ends: [] };
    }
    // A part stands in the pane where it is drawn: as many times further down the picture, and along it, as
    // the picture is larger. A stop's badge stands out of its card's corner, over its top and past its side.
    const at = (id) => {
      const part = made?.parts.get(id);
      if (!part) return null;
      const by = drawnAt();
      const badge = runs.get(id)?.children.length ? BADGE * by : 0;
      const ring = id === ringed ? RING * by : 0;
      const top = (stood ?? 0) + part.y * by;
      const left = (parseFloat(world.style.marginLeft) || 0) + (parseFloat(sheet.style.left) || 0) + part.x * by;
      return { top: top - Math.max(badge, ring), bottom: top + part.height * by + ring, left: left - Math.max(badge, ring), right: left + part.width * by + ring };
    };
    const first = at(want.first);
    return first ? { first, ends: want.ends.map(at).filter(Boolean) } : null;
  }

  /**
   * Brings what the view marks into sight, with the far ends of what leads from it where the pane can hold
   * them: by the least scroll that does it, and by none when it is all in sight. The list scrolls down only,
   * and so does a picture at the board's own size; one that is drawn wider than its pane is brought in
   * sideways as well. What a control that floats over the pane's lower corner covers is not in sight.
   */
  function reveal() {
    bring(marked());
  }

  /** Brings a marked part into sight, with the far ends that go with it where the pane holds them (`marked`). */
  function bring(span) {
    if (!span) return;
    const scroller = listed ? list : box;
    const tall = scroller.clientHeight - (listed ? 0 : lens.plate());
    const sideways = !listed && box.dataset.sideways === "true";
    const whole = spanOf(span.first, span.ends, tall, sideways ? scroller.clientWidth : Infinity);
    const to = scrollFor(whole, scroller.scrollTop, tall);
    if (to !== scroller.scrollTop) scroller.scrollTop = to;
    if (!sideways) return;
    const along = scrollFor({ top: whole.left, bottom: whole.right }, scroller.scrollLeft, scroller.clientWidth);
    if (along !== scroller.scrollLeft) scroller.scrollLeft = along;
  }

  /**
   * The pane got shorter: what is picked stays in sight, and so does the stop in play while the board follows
   * it, where it was in sight in the pane as it was. A picture the person moves about in (one drawn wider
   * than its pane) is moved down by no more than shows what the shorter pane cut, and never across: the far
   * ends of its links stay where the person put them. Nothing moves under a pointer that still rests on what
   * it pressed.
   *
   * @param {number} was the pane's height before
   */
  function keep(was) {
    const followed = inPlayPart() !== null && !view.taken;
    if ((pickedPart() === null && pickedLink() < 0 && !followed) || rests()) return;
    const span = marked();
    if (!span) return;
    const scroller = listed ? list : box;
    const at = scroller.scrollTop;
    if (!(span.first.top >= at && span.first.bottom <= at + was && span.first.bottom > at + scroller.clientHeight)) return;
    if (!listed && box.dataset.sideways === "true") scroller.scrollTop = scrollFor(span.first, at, scroller.clientHeight - lens.plate());
    else reveal();
  }

  /**
   * Brings the part that is looked for into sight, whole with its ring, and with it the part the person
   * stands on where the pane holds both: by the least scroll that does it, and by none when it is in
   * sight. It does so only while the level is told of such a part (`reading`).
   */
  function seek() {
    // A level that is not on screen has no pane to bring anything into.
    const part = view?.map && (listed ? list : box).clientHeight > 0 ? lookedFor() : null;
    if (part) bring(marked({ first: part, ends: [standsOn()].filter(Boolean) }, part));
  }

  function focusTarget() {
    const id = pickedPart() ?? inPlayPart() ?? standsOn() ?? tabStop();
    return (listed ? cells : parts).get(id) ?? (listed ? list : box);
  }

  return {
    node,
    card,
    tools: [toList],
    zoom: lens,
    onSaid(tell) {
      say = tell;
    },
    show(next) {
      view = next;
      draw();
    },
    reveal,
    focusTarget,
    inPlay: () => (inPlayPart() ? ((listed ? cells : parts).get(inPlayPart()) ?? null) : null),
    /**
     * Where a part stands at this level, for a move that comes out of it or goes back into it: its card on
     * the picture, or its cell in the list.
     *
     * @param {{part: string|null}} subject
     * @returns {HTMLElement|null}
     */
    anchor: ({ part }) => (part && view?.map ? ((listed ? cells : parts).get(part) ?? null) : null),
    /**
     * Her stop has come to a part from another: a dot runs the map's own way there, setting off after `delay`
     * and taking `duration` (the time of a step, where none is given). It sets off from the part of the
     * stop she came from, once for a stop; or from the part that is named, whenever it is asked: the part a
     * file was in that the board has just left for her stop. Nothing runs for a stop the person has the
     * board at, on the list, or from a part the picture lacks.
     *
     * @param {{delay?: number, duration?: number, from?: string|null}} [timing] the times in milliseconds;
     *   `from` a part's id
     */
    hop({ delay = 0, duration = pace(node, "--dur-step").duration, from: left = null } = {}) {
      if (!view?.walk || !view.trace || view.taken || listed || !made) return;
      const key = `${view.walk.id} ${view.at}`;
      if (left === null && hopped === key) return;
      hopped = key;
      const to = view.trace.places[view.at];
      // The stop she came from: the one before, where that leads here, else the first that does.
      const leads = view.trace.moves.filter((move) => move.to === view.at + 1).map((move) => move.from - 1);
      const from = left ?? view.trace.places[leads.includes(view.at - 1) ? view.at - 1 : leads[0]] ?? null;
      if (!from || !to || from === to) return;
      const way = wayBetween(made, view.map, view.trace, from, to);
      if (way.length > 1) runAlong(sheet, way, { tone: "persona", duration, delay });
    },
    /**
     * The level is not in front, and the pane may have another size than its picture was laid out for: the
     * picture for the pane as it now is is worked out and kept, so that the level has nothing long to do
     * when it is next shown. Nothing is drawn.
     */
    fit,
    /**
     * Where the level's own scroll stands, as the way to put it back there: for whoever shows the map under
     * another level for a moment and brings a part into sight for that moment alone, so that the map is
     * found, the next time it is in front, where it was left.
     *
     * @returns {() => void}
     */
    standing() {
      const stood = [box, list].map((one) => [one, one.scrollTop, one.scrollLeft]);
      return () => {
        for (const [one, top, left] of stood) [one.scrollTop, one.scrollLeft] = [top, left];
      };
    },
    /**
     * Whether the level's picture is laid out for a view in the box it now has, so that showing it the view
     * lays nothing out: for whoever shows the map under another level for a moment, and cannot wait for a
     * layout. Not as a list, which has no picture, and not with no size.
     *
     * @param {View} next
     * @returns {boolean}
     */
    fits(next) {
      if (listed || !made || !next?.map || box.clientWidth === 0 || box.clientHeight === 0) return false;
      const capsule = parseFloat(getComputedStyle(node).getPropertyValue("--h-sm")) || 32;
      // Only a narrow board's picture turns on which links are asked for.
      const links = made.narrow ? [...linksAsked(next, { focused }).only].sort((a, b) => a - b).join(",") : laid.links;
      return standsFor(next, capsule) && links === laid.links;
    },
    /**
     * The parts the model is reading for the question at work: the one it is on, and the ones before it.
     * `seek` names the one of them that the level looks for by itself when it is asked to (`seek`): the part
     * read last, for a map that was brought to the front for its rings.
     *
     * @param {{now: string|null, before: string[], seek?: string|null}} state
     */
    reading({ now, before, seek = null }) {
      reads = { now, before, seek };
      ringParts();
    },
    /**
     * The pull request open on the board changed: the parts its change touches, and the files outside.
     *
     * @param {ReturnType<typeof changeMarks>} next
     */
    changed(next) {
      change = next;
      markChange();
    },
    /** Brings the part the level was told to look for into sight (`reading`); and nothing while it was told of none. */
    seek,
  };
}
