/**
 * The gaps between a picture's rows, as tall as the lines in them need.
 *
 * A picture is routed with room to spare between its rows, where a verb can
 * stand beside a line. A pane too short for that picture takes the room
 * back. Wherever nothing stands across the whole picture (between two rows
 * of an area's parts, between two rows of seats) the gap closes towards
 * what its lines need: 14px from the row on either side and 8px from one
 * line to the next. Those 14px are the stretch a head needs; they clear the
 * badges a walkthrough stands on a part's corner; and they are what a line
 * of words takes on each side of the line it stands on. A gap with one line
 * closes to 28px and a gap with five to 60, and no gap ever grows.
 *
 * Only heights change, and only where nothing stands, so every route keeps
 * its shape: what crossed still crosses, what ran apart still runs apart,
 * and no line comes nearer a part than it was or than a head needs.
 *
 * Nothing here knows about the page, and the same input gives the same output.
 */

/** The room a level line keeps from the row over its gap and from the row under it. */
const KEEP = 14;
/** The room two level lines of one gap keep between them. */
const APART = 8;

/**
 * @typedef {{x: number, y: number}} Point
 * @typedef {import("./routes.js").Standing} Standing
 * @typedef {{points: Point[], runs: {p: Point, q: Point, last: boolean}[], sound: boolean, twin: number|null}} Route
 * @typedef {{from: number, size: number, least: number}} Piece a stretch of a gap down the picture, from one
 *   thing that keeps its place to the next: a row's edge or a level line; `least` is how short it may get
 */

/**
 * The stretches of a picture's height that may close: between the things that stand across it and the level
 * lines that run between them.
 *
 * @param {Standing} made
 * @param {Map<number, Route>} routes
 * @returns {Piece[]} from the top of the picture down
 */
function pieces(made, routes) {
  const parts = [...made.parts.values()];
  // What keeps its height: every part, and the head and the foot of every area, between its edge and its parts.
  const held = parts.map((part) => [part.y, part.y + part.height]);
  for (const area of made.areas) {
    const own = parts.filter((part) => part.zone === area.id);
    if (own.length === 0) continue;
    held.push([area.y, Math.min(...own.map((part) => part.y))], [Math.max(...own.map((part) => part.y + part.height)), area.y + area.height]);
  }
  held.sort((a, b) => a[0] - b[0]);
  const levels = new Set();
  for (const { points } of routes.values()) {
    for (let k = 1; k < points.length; k++) if (points[k].y === points[k - 1].y && points[k].x !== points[k - 1].x) levels.add(points[k].y);
  }
  const found = [];
  let reach = held.length > 0 ? held[0][1] : 0;
  for (const [from, to] of held) {
    if (from > reach) {
      const lines = [...levels].filter((y) => y > reach && y < from).sort((a, b) => a - b);
      const stops = [reach, ...lines, from];
      for (let k = 1; k < stops.length; k++) {
        const size = stops[k] - stops[k - 1];
        // A gap with no line in it keeps the room one line would have.
        const room = lines.length === 0 ? 2 * KEEP : k === 1 || k === stops.length - 1 ? KEEP : APART;
        found.push({ from: stops[k - 1], size, least: Math.min(size, room) });
      }
    }
    reach = Math.max(reach, to);
  }
  return found;
}

/**
 * A picture no taller than its room, as far as the lines between its rows allow: each gap closes by the same
 * share of what it has to spare.
 *
 * @param {Standing} made the parts and the areas in their places
 * @param {Map<number, Route>} routes every link's route across them
 * @param {number} room the tallest the picture should be
 * @returns {{made: Standing, routes: Map<number, Route>, least: number}} the picture and its routes, and how
 *   tall the picture is with every gap closed as far as it goes
 */
export function tightened(made, routes, room) {
  const all = pieces(made, routes);
  const spare = all.reduce((sum, piece) => sum + piece.size - piece.least, 0);
  const least = made.height - spare;
  const share = spare > 0 ? Math.min(1, Math.max(0, (made.height - room) / spare)) : 0;
  if (share === 0) return { made, routes, least };
  // Each piece gives up a whole number of pixels, and what the rounding leaves over goes to the next.
  let [owed, taken] = [0, 0];
  const cuts = all.map((piece) => {
    owed += share * (piece.size - piece.least);
    const cut = Math.round(owed) - taken;
    taken += cut;
    return { from: piece.from, to: piece.from + piece.size, cut };
  });
  const moved = (y) => {
    let up = 0;
    for (const one of cuts) {
      if (y >= one.to) up += one.cut;
      else if (y > one.from) up += Math.round(((y - one.from) / (one.to - one.from)) * one.cut);
    }
    return y - up;
  };
  const stood = (box) => ({ ...box, y: moved(box.y), height: moved(box.y + box.height) - moved(box.y) });
  const at = (point) => ({ x: point.x, y: moved(point.y) });
  return {
    made: {
      ...made,
      parts: new Map([...made.parts].map(([id, part]) => [id, stood(part)])),
      areas: made.areas.map((area) => ({ ...stood(area), name: { ...area.name, y: moved(area.y) + area.name.y - area.y } })),
      height: moved(made.height),
    },
    routes: new Map([...routes].map(([index, route]) => [index, { ...route, points: route.points.map(at), runs: route.runs.map((run) => ({ ...run, p: at(run.p), q: at(run.q) })) }])),
    least,
  };
}
