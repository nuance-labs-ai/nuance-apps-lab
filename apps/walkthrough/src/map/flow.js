/**
 * A walkthrough as graphs: the same stops seen from higher up.
 *
 * In the code a walkthrough is a list of stops told one after another. One
 * altitude up it is a flowchart: each stop a step, joined to the stops it
 * comes after, with a decision wherever the way parts on a condition. From
 * the map it is a path across the project's parts: the parts its stops
 * visit, in the order they are told.
 *
 * A stop says what it comes after with `after`, a short list of
 * `{ stop, when }`: the number, from 1, of an earlier stop, and if the way
 * there is a condition, that condition in a few words. A stop with no
 * `after` comes after the one before it.
 *
 * Both graphs are made for whatever list of stops is given. The server has
 * checked a walkthrough before the page sees one, but a list that would not
 * pass (a number that points forwards, a stop that is missing) still gives
 * a graph: what cannot be read is left out, and a stop left with nothing to
 * come after comes after the one before it.
 *
 * Which stop leads to which, and which stops are decisions, is read by the
 * brain's own `flowOf`, the one the server answers the model with, so the
 * flowchart a person sees is the flow the model was told it drew.
 *
 * A stop has a place on the map in force: a stop in a file is in the part
 * that holds its file, found as the server finds it, and a stop on the map is
 * on the part it names. A map drawn after the walkthrough was made may hold
 * the file in another part, or lack the part, so the place is read again from
 * each map and never kept.
 *
 * Laid on that map, a walkthrough is a trace: the parts its stops are on,
 * the links its moves run along, and how far it has been heard.
 *
 * Nothing here knows about the page or draws anything: `layout` gives these
 * graphs their places.
 */
import { flowOf as movesOf } from "../brain/flow.js";
import { partOf as holderOf } from "../brain/map.js";

/**
 * @typedef {{stop: number, when?: string}} After what a stop comes after: the number, from 1, of an earlier
 *   stop, and the condition, if the way from there is one
 * @typedef {{path?: string, start?: number, end?: number, part?: string, label: string, say: string, after?: After[]}} Stop
 *   a stop in a file (`path`, `start`, `end`, and `part` when a map holds the file) or on the map (`part` alone)
 * @typedef {{stop: number, kind: "step"|"decision"}} Step a stop as a step of the flowchart, by its number
 * @typedef {{from: number, to: number, when: string|null}} Way a link of the flowchart, between two stops'
 *   numbers, with the condition it is taken on, if any
 * @typedef {{part: string, stops: number[]}} Hop a part the walkthrough visits, and the numbers of the stops it makes there
 * @typedef {{from: string, to: string, known: boolean}} Leg the way from one hop to the next, between two
 *   parts' ids; `known` says the map links those two parts, in either direction
 * @typedef {"coming"|"current"|"heard"} State how far a walkthrough has got with something: still to come, in
 *   play, or heard
 * @typedef {{text: string, state: State}} Badge one mark on a part for the stops made there: a tick for the
 *   ones heard, the number of the one in play, or the numbers of the ones to come
 * @typedef {{parts: {id: string, files: {path: string}[], kind?: string}[], links: {index: number, from: string, to: string, label: string}[]}} Held
 *   a map as this module reads it: the parts that have an id with the files that name a path, and the links
 *   that join two ids, each with its place in the map's own list
 */

/** The list as a list: anything else holds no stops. */
const listed = (stops) => (Array.isArray(stops) ? stops : []);

/**
 * What the `after` of the stop numbered `number` names that can lead to it: an earlier stop, each once, with
 * its condition if that is words. Empty for a stop that names none it can come after.
 *
 * @returns {After[]}
 */
function leads(stop, number) {
  const named = [];
  for (const one of listed(stop?.after)) {
    if (!Number.isInteger(one?.stop) || one.stop < 1 || one.stop >= number || named.some((other) => other.stop === one.stop)) continue;
    const when = typeof one.when === "string" ? one.when.trim() : "";
    named.push(when ? { stop: one.stop, when } : { stop: one.stop });
  }
  return named;
}

/**
 * A walkthrough as a flowchart: a step for every stop, in order, and a link from each stop to every stop
 * that comes after it. A stop is a decision when two or more later stops come after it on a condition.
 *
 * @param {Stop[]} stops
 * @returns {{steps: Step[], links: Way[]}} the links in the order of the stops they lead to
 */
export function flowOf(stops) {
  const { moves, decisions } = movesOf(listed(stops).map((stop, i) => ({ after: leads(stop, i + 1) })));
  return { steps: listed(stops).map((_, i) => ({ stop: i + 1, kind: decisions.includes(i + 1) ? "decision" : "step" })), links: moves };
}

/**
 * A map as this module reads it. Anything that is not a map holds no parts and no links.
 *
 * @returns {Held}
 */
function heldOf(map) {
  return {
    parts: listed(map?.parts)
      .filter((part) => typeof part?.id === "string")
      .map((part) => ({ id: part.id, kind: part.kind, files: listed(part.files).filter((file) => typeof file?.path === "string") })),
    links: listed(map?.links).flatMap((link, index) =>
      typeof link?.from === "string" && typeof link?.to === "string" ? [{ index, from: link.from, to: link.to, label: typeof link.label === "string" ? link.label : "" }] : [],
    ),
  };
}

/**
 * The id of the part a stop is on. A stop in a file is in the part that holds the file, found the way the
 * server finds it (the brain's `partOf`): the part the server named on the stop is of the map that stood when
 * the walkthrough was made, and is not read. A stop on the map is on the part it names. `null` when the map
 * has neither.
 */
function partOf(stop, held) {
  if (typeof stop?.path === "string") return holderOf(held, stop.path);
  return typeof stop?.part === "string" && held.parts.some((part) => part.id === stop.part) ? stop.part : null;
}

/**
 * The part each stop is on, on a map.
 *
 * @param {Stop[]} stops
 * @param {object|null} map the map in force
 * @returns {(string|null)[]} a part's id for each stop, in order; `null` for a stop on no part of this map
 */
export function placesOf(stops, map) {
  const held = heldOf(map);
  return listed(stops).map((stop) => partOf(stop, held));
}

/**
 * A walkthrough as a path across the map: the parts its stops visit, in the order the stops are told. Stops
 * that follow one another in one part are one hop, and each hop is joined to the next. A stop in a file is in
 * the part that holds the file, which is the part that lists it or, for a file no part lists, the one part
 * whose files are nearest it; a stop on the map is on the part it names. A stop on no part of the map is left
 * out of the path and listed in `left`; with no map, every stop is.
 *
 * @param {Stop[]} stops
 * @param {{parts: {id: string, kind?: string, files?: {path: string}[]}[], links?: {from: string, to: string}[]}|null} map
 * @returns {{hops: Hop[], links: Leg[], left: number[]}} `links[i]` joins `hops[i]` to `hops[i + 1]`
 */
export function pathOf(stops, map) {
  const held = heldOf(map);
  const joined = new Set(held.links.flatMap((link) => [`${link.from}\n${link.to}`, `${link.to}\n${link.from}`]));
  const hops = [];
  const left = [];
  listed(stops).forEach((stop, i) => {
    const part = partOf(stop, held);
    const last = hops[hops.length - 1];
    if (part === null) left.push(i + 1);
    else if (last && last.part === part) last.stops.push(i + 1);
    else hops.push({ part, stops: [i + 1] });
  });
  const links = hops.slice(1).map((hop, i) => ({ from: hops[i].part, to: hop.part, known: joined.has(`${hops[i].part}\n${hop.part}`) }));
  return { hops, links, left };
}

/**
 * The file each stop is in, as a row shows it: the file's name, or its whole path where two of the
 * walkthrough's files share a name. A stop on a file of a pull request outside the project's folder names
 * it whole, from the repository's top (`shown`).
 *
 * @param {Stop[]} stops
 * @returns {string[]} one label for each stop, in order; empty for a stop on the map, which is in no file
 */
export function fileLabels(stops) {
  const nameOf = (path) => path.split("/").pop();
  const paths = new Set(listed(stops).flatMap((stop) => (typeof stop?.path === "string" ? [stop.path] : [])));
  const shared = (name) => [...paths].filter((path) => nameOf(path) === name).length > 1;
  return listed(stops).map((stop) => (typeof stop?.path !== "string" ? "" : typeof stop.shown === "string" ? stop.shown : shared(nameOf(stop.path)) ? stop.path : nameOf(stop.path)));
}

/** The moves of a walkthrough that lead to each stop, by the stop's number. */
function leadsTo(moves) {
  const into = new Map();
  for (const move of moves) into.set(move.to, [...(into.get(move.to) ?? []), move]);
  return into;
}

/**
 * Where a walkthrough enters a part: a stop that none of the stops leading to it is in the same part as, the
 * first stop among them. Only the part is said of such a stop. The map's link between the two parts says how
 * the parts are joined, which need not be what this step does, so its verb is not the step's to wear.
 *
 * @param {Stop[]} stops
 * @param {object|null} map the map in force
 * @returns {boolean[]} one for each stop, in order; a stop on no part of the map enters none
 */
export function entersOf(stops, map) {
  const held = heldOf(map);
  const places = listed(stops).map((stop) => partOf(stop, held));
  const into = leadsTo(flowOf(stops).links);
  return places.map((part, i) => part !== null && !(into.get(i + 1) ?? []).some((move) => places[move.from - 1] === part));
}

/**
 * The links of the map a move from one part to another runs along: one link, or two through a part between.
 * A way that follows its links' direction is taken before any that runs against one, however short. Two ways
 * through different parts between cannot be told apart, so then there is no chain: the move draws nothing
 * rather than a way the walkthrough may not mean. Of the links that join the same two parts, the first in
 * the map is taken.
 *
 * @param {string} from a part's id
 * @param {string} to another part's id
 * @param {Held["links"]} links
 * @returns {{index: number, against: boolean}[]} each link by its place in the map's list, and whether the
 *   move runs against it
 */
function chainOf(from, to, links) {
  if (from === to) return [];
  const way = (strict) => {
    const straight = links.find((link) => link.from === from && link.to === to) ?? (strict ? undefined : links.find((link) => link.from === to && link.to === from));
    if (straight) return [{ index: straight.index, against: straight.from !== from }];
    /** The first chain through each part between, by that part. */
    const through = new Map();
    for (const first of links) {
      const between = first.from === from ? first.to : !strict && first.to === from ? first.from : null;
      if (between === null || between === from || between === to || through.has(between)) continue;
      const second = links.find((link) => link !== first && ((link.from === between && link.to === to) || (!strict && link.to === between && link.from === to)));
      if (second) through.set(between, [{ index: first.index, against: first.from !== from }, { index: second.index, against: second.to !== to }]);
    }
    return through.size === 1 ? [...through.values()][0] : null;
  };
  return way(true) ?? way(false) ?? [];
}

/** Which of two states says more of a link that two moves run along. */
const WEIGHT = { coming: 0, heard: 1, current: 2 };

/**
 * A walkthrough laid on the map in force, at one moment: what each part, link, step and move wears.
 *
 * A stop is in play (`current`) while the walkthrough is at it, in every phase; `heard` once the guide has
 * moved on from it while it was explained or read; and `coming` otherwise, so a stop passed with Next is not
 * marked heard. A move wears the state of the stop it leads to. On the map a move between two parts runs along
 * the map's own links (`chainOf`) and marks each with its state; a link two moves run along wears the one
 * that says more. A stop on no part is left out, and the moves either side of it are joined as one.
 *
 * @param {Stop[]} stops
 * @param {object|null} map the map in force
 * @param {number} at the stop the walkthrough is at, from 0; a number that is no stop's, as -1, puts none in play
 * @param {Set<number>} heard the stops heard, each from 0
 * @returns {{parts: Map<string, {state: State, badges: Badge[]}>, links: Map<number, {state: State, against: boolean}>,
 *   steps: State[], moves: (Way & {state: State})[], off: number[], places: (string|null)[]}}
 *   `parts` holds every part a stop is on, by its id: `current` where the stop in play is, `heard` once all
 *   its stops are, with at most three badges (a tick, the number in play, the ones to come: "5", "5, 6",
 *   "2 +2"). `links` holds every link of the map the path runs along, by its place in the map's list, and
 *   whether the path runs against it. `steps` is each stop's state, in order. `moves` are `flowOf`'s links, in
 *   their order, each with its state; their stops count from 1. `off` lists, from 1, the stops on no part of
 *   this map. `places` is the id of the part each stop is on, or `null`
 */
export function traceOf(stops, map, at, heard) {
  const held = heldOf(map);
  const places = listed(stops).map((stop) => partOf(stop, held));
  const been = heard instanceof Set ? heard : new Set();
  const steps = places.map((_, i) => (i === at ? "current" : been.has(i) ? "heard" : "coming"));
  const moves = flowOf(stops).links.map((move) => ({ ...move, state: steps[move.to - 1] }));

  const parts = new Map();
  for (const id of new Set(places.filter((part) => part !== null))) {
    const mine = places.flatMap((part, i) => (part === id ? [i] : []));
    const coming = mine.filter((i) => steps[i] === "coming").map((i) => i + 1);
    const badges = [];
    if (mine.some((i) => steps[i] === "heard")) badges.push({ text: "✓", state: "heard" });
    if (mine.includes(at)) badges.push({ text: String(at + 1), state: "current" });
    // The stops to come, by their numbers: one, two, or the first and how many more. Never a range, which
    // would read as every stop between.
    if (coming.length > 0) badges.push({ text: coming.length > 2 ? `${coming[0]} +${coming.length - 1}` : coming.join(", "), state: "coming" });
    parts.set(id, { state: mine.includes(at) ? "current" : coming.length === 0 ? "heard" : "coming", badges });
  }

  // The stops on the map that lead to a stop, looking past the ones on no part.
  const into = leadsTo(moves);
  const origins = (number, seen = new Set()) =>
    (into.get(number) ?? []).flatMap(({ from }) => {
      if (seen.has(from)) return [];
      seen.add(from);
      return places[from - 1] === null ? origins(from, seen) : [from];
    });
  const links = new Map();
  places.forEach((part, i) => {
    if (part === null) return;
    for (const from of origins(i + 1)) {
      for (const { index, against } of chainOf(places[from - 1], part, held.links)) {
        const worn = links.get(index);
        if (!worn || WEIGHT[steps[i]] > WEIGHT[worn.state]) links.set(index, { state: steps[i], against });
        // Two moves that say as much: the link keeps its head if either runs with it.
        else if (steps[i] === worn.state) worn.against = worn.against && against;
      }
    }
  });

  return { parts, links, steps, moves, off: places.flatMap((part, i) => (part === null ? [i + 1] : [])), places };
}
