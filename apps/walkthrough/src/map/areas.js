/**
 * The map's picture: where every part stands, the box of every area, the
 * route of every link and the place of every verb.
 *
 * On a board 470px wide or more the areas stand in rows, each area's parts
 * in a grid that folds to the board's width (`seats.js`), and every link is
 * routed. A narrower board, a phone held upright, has cards that hold a name
 * alone, the areas one under another with the parts in no area in rows after
 * them, and only the links asked for. Either way the links are routed across
 * the whole picture (`routes.js`), and each verb is given the places where
 * its words are read with its own link (`verbs.js`).
 *
 * Nothing here knows about the page: a map, a size and a way to measure text
 * go in, plain numbers come out, and the same input gives the same output.
 */
import { tightened } from "./gaps.js";
import { layout } from "./layout.js";
import { routed } from "./routes.js";
import { seated } from "./seats.js";
import { FACE, TRACKING, bare, broken } from "./text.js";
import { placesFor, plateOf, rested, verbsShown } from "./verbs.js";

export { bare, plateOf, verbsShown };

/** The room kept clear between the board's edge and the map, on each side, where the map leaves it. */
export const MARGIN = 8;

/** Under this width a board is narrow, a phone held upright: its cards hold a name alone, and only the links asked for are drawn. */
export const NARROW = 470;
/** The widths of a narrow board's cards, widest first, and their height: with a name on one line, and on two. */
const SLIM = [96, 88, 80, 72, 64];
const SLIM_HEIGHT = 44;
const TWO_ROWS = 52;
/** The widest a part in no area, or a thing, is drawn on a narrow board; and a part of an area, where its name needs it. */
const LOOSE_MOST = 150;
/** The room a narrow card's padding and hairline take from its name. */
const SLIM_INSET = 18;
/** The gap between two rows on a narrow board. */
const SLIM_GAP = 20;
/** How many times a wide board's gaps are widened for links that found no room, before they run where they can. */
const LEVELS = 3;

/**
 * @typedef {import("../brain/map.js").ProjectMap} ProjectMap
 * @typedef {{x: number, y: number}} Point
 * @typedef {{x: number, y: number, width: number, height: number}} Rect
 * @typedef {Rect & {name: string, rows: 1|2}} Card a part's place: `name` is the name as its card writes it (on a
 *   narrow board without its article), and `rows` how many lines that name takes; a card with two is 52 tall or more
 * @typedef {import("./verbs.js").Spot} Spot
 * @typedef {object} Way a link as it is drawn
 * @property {number} index the link's place in the map's links
 * @property {Point[]} points right angles only, from the edge of the part it leaves to the edge of the part it reaches
 * @property {number|null} twin the place in the map's links of the link that joins the same two parts the other
 *   way, when this picture draws that one too: the two are one line, the later one's points the earlier one's
 *   back to front
 * @property {Spot|null} verb where its verb stands at rest, or `null` for a verb that waits
 * @property {Spot[]} spots every place its words would be clear of the parts, the areas and the other links,
 *   the best first
 * @property {Spot[]} over the places its words can take when the link is brought forward, the best first: on
 *   its own line, on no part, no part's badges and no area's name, inside an area or outside it, with no other
 *   link's line under them but one that crosses its own. A link with none is not said on the map
 * @typedef {object} Picture
 * @property {Map<string, Card>} parts
 * @property {(Rect & {id: string})[]} areas
 * @property {Way[]} links
 * @property {number} width
 * @property {number} height
 * @property {number} least how tall the picture is on a pane too short for it, with the gaps between its rows
 *   as tight as their lines allow: a pane with less room than this scrolls
 * @property {"note"|"name"} detail whether a card has room for a line under its name
 * @property {boolean} narrow whether the board is under 470px: the names are written without their articles,
 *   and only the links asked for are drawn
 */

// ───────────── where the parts and the areas stand ─────────────

/**
 * The areas a map is drawn with, by name, in the order of their first parts. A group is an area when it holds
 * two or more parts and not all of them are outside the code: a group of outside actors alone is not boxed.
 *
 * @param {ProjectMap} map
 * @returns {string[]}
 */
export function zonesOf(map) {
  const held = new Map();
  for (const part of map.parts) if (part.group) held.set(part.group, [...(held.get(part.group) ?? []), part]);
  return [...held].filter(([, parts]) => parts.length >= 2 && parts.some((part) => part.kind !== "outside")).map(([id]) => id);
}

/** Which area each part is drawn in; a part of a group that is not an area stands alone. */
function zoned(map) {
  const boxed = new Set(zonesOf(map));
  return (part) => (part.group && boxed.has(part.group) ? part.group : null);
}

/** Boxes in rows of as many as fit `room`, in the order given: the places of an area's parts when no layout of them fits. */
function wrapped(nodes, room, gap) {
  const placed = [];
  let [x, y, tall, width] = [0, 0, 0, 0];
  for (const node of nodes) {
    if (x > 0 && x + node.width > room) [x, y, tall] = [0, y + tall + gap, 0];
    placed.push({ id: node.id, x, y, width: node.width, height: node.height });
    [x, tall, width] = [x + node.width + gap, Math.max(tall, node.height), Math.max(width, x + node.width)];
  }
  return { nodes: placed, width, height: y + tall };
}

/**
 * One row to an area, and the parts in no area side by side where they fit, each row in the middle of `room`.
 * A part that would have a row to itself between two areas waits for the next row of parts, and leads it.
 *
 * @param {(Rect & {id: string, area: boolean})[]} seats in the order they are read
 * @param {number} room the width to stand in
 * @returns {number} the height of the rows
 */
function rowed(seats, room) {
  const rows = [];
  const seat = (one) => {
    const last = rows[rows.length - 1];
    if (last && !one.area && !last.area && last.width + 12 + one.width <= room - 24) {
      last.seats.push(one);
      last.width += 12 + one.width;
    } else rows.push({ seats: [one], width: one.width, area: one.area });
  };
  const waiting = [];
  seats.forEach((one, at) => {
    const between = !one.area && (at === 0 || seats[at - 1].area) && at + 1 < seats.length && seats[at + 1].area;
    if (between) return void waiting.push(one);
    if (!one.area) for (const held of waiting.splice(0)) seat(held);
    seat(one);
  });
  for (const held of waiting) seat(held);
  let y = 0;
  for (const row of rows) {
    let x = Math.max(0, Math.round((room - row.width) / 2));
    const tall = Math.max(...row.seats.map((one) => one.height));
    for (const one of row.seats) {
      [one.x, one.y] = [x, y + Math.floor((tall - one.height) / 2)];
      x += one.width + 12;
    }
    y += tall + SLIM_GAP;
  }
  return Math.max(0, y - SLIM_GAP);
}

/**
 * The parts and the areas in their places on a narrow board, for one width of card: the areas one under
 * another, their parts running to the right, and the parts in no area in rows after them.
 *
 * @param {ProjectMap} map
 * @param {(part: object) => string|null} zoneOf
 * @param {{width: number, height: number}} room
 * @param {(text: string, font: string) => number} measure
 * @param {number} capsule how tall a thing is
 * @param {{card: number, gutter: number, inside?: "right"|"down"|"wrap"}} form
 * @returns {import("./routes.js").Standing & {detail: "name", cut: number}} `cut` is how many names this width
 *   of card cuts that a wider one would hold
 */
function slimmed(map, zoneOf, room, measure, capsule, { card, gutter, inside = "right" }) {
  // An area's name has a row of its own, tall enough that the stops' badges on its first cards stand clear of it.
  const [pad, title] = [8, 28];
  const sized = (part) => {
    const name = bare(part.name);
    if (part.kind === "thing") return { name, rows: 1, width: Math.ceil(Math.min(LOOSE_MOST, measure(name, FACE.thing) + 26)), height: Math.min(capsule, SLIM_HEIGHT), cut: false };
    // A part in no area is as wide as its name needs: it has a row to itself or to share.
    const width = zoneOf(part) ? card : Math.ceil(Math.max(card, Math.min(LOOSE_MOST, measure(name, FACE.name) + SLIM_INSET)));
    // A name that does not fit one line takes a second, on a card tall enough for two.
    const rows = measure(name, FACE.name) > width - SLIM_INSET ? 2 : 1;
    return { name, rows, width, height: rows === 2 ? TWO_ROWS : SLIM_HEIGHT, cut: !held(name, width, measure) && held(name, LOOSE_MOST, measure) };
  };
  const known = new Map(map.parts.map((part) => [part.id, part]));
  const cards = new Map(map.parts.map((part) => [part.id, sized(part)]));
  const links = map.links.filter((link) => known.has(link.from) && known.has(link.to) && link.from !== link.to);

  const boxes = [...new Set(map.parts.map(zoneOf).filter(Boolean))].map((id) => {
    const parts = map.parts.filter((part) => zoneOf(part) === id);
    const nodes = parts.map((part) => ({ id: part.id, width: cards.get(part.id).width, height: cards.get(part.id).height }));
    const own = links.filter((link) => zoneOf(known.get(link.from)) === id && zoneOf(known.get(link.to)) === id);
    const within = inside === "wrap" ? wrapped(nodes, room.width - 2 * pad, 8) : layout({ nodes, links: own.map(({ from, to }) => ({ from, to })), direction: inside, gap: { rank: gutter, node: 8 } });
    const name = Math.min(Math.ceil(measure(id.toUpperCase(), FACE.label) + id.length * TRACKING), Math.max(0, room.width - 2 * pad));
    return { id, parts: within.nodes, name, width: Math.max(Math.ceil(within.width), name) + 2 * pad, height: Math.ceil(within.height) + 2 * pad + title };
  });

  // One level up: a seat for every area and for every part in none, in the order `layout` ranks them down the board.
  const loose = map.parts.filter((part) => !zoneOf(part));
  const seatOf = (id) => (zoneOf(known.get(id)) ? `area ${zoneOf(known.get(id))}` : `part ${id}`);
  const pairs = new Map();
  for (const link of links) {
    const [a, b] = [seatOf(link.from), seatOf(link.to)];
    if (a !== b && !pairs.has(`${a}\n${b}`) && !pairs.has(`${b}\n${a}`)) pairs.set(`${a}\n${b}`, { from: a, to: b });
  }
  const outer = layout({
    nodes: [...boxes.map((box) => ({ id: `area ${box.id}`, width: box.width, height: box.height })), ...loose.map((part) => ({ id: `part ${part.id}`, width: cards.get(part.id).width, height: cards.get(part.id).height }))],
    links: [...pairs.values()],
    direction: "down",
    gap: { rank: 88, node: 40 },
    bounds: room,
    floor: { rank: 64, node: 24 },
  });
  const seats = new Map(outer.nodes.map((node) => [node.id, { ...node, x: Math.round(node.x), y: Math.round(node.y), area: node.id.startsWith("area ") }]));
  const order = [...seats.values()].sort((p, q) => p.y - q.y || p.x - q.x);
  const height = rowed(order, room.width);
  const width = Math.max(room.width, ...order.map((one) => one.x + one.width));

  const parts = new Map();
  const place = (part, at) => parts.set(part.id, { x: at.x, y: at.y, width: at.width, height: at.height, name: cards.get(part.id).name, rows: cards.get(part.id).rows, kind: part.kind, zone: zoneOf(part) });
  const areas = boxes.map((box) => {
    const seat = seats.get(`area ${box.id}`);
    for (const node of box.parts) place(known.get(node.id), { x: seat.x + pad + Math.round(node.x), y: seat.y + pad + title + Math.round(node.y), width: node.width, height: node.height });
    // The name's line starts 4px down, so its letters stand 8px from the area's top, clear of the badges on its first cards.
    return { id: box.id, x: seat.x, y: seat.y, width: box.width, height: box.height, name: { x: seat.x + 12, y: seat.y + 4, width: box.name, height: 16 } };
  });
  for (const part of loose) place(part, seats.get(`part ${part.id}`));
  return { parts, areas, links, width, height, detail: "name", narrow: true, cut: [...cards.values()].filter((one) => one.cut).length };
}

/**
 * Whether a card of some width holds a name whole: on two lines at most, with no word wider than a line.
 *
 * @param {string} name
 * @param {number} width the card's
 * @param {(text: string, font: string) => number} measure
 * @returns {boolean}
 */
function held(name, width, measure) {
  const room = width - SLIM_INSET;
  return broken(name, room, measure, FACE.name).lines <= 2 && name.split(" ").every((word) => measure(word, FACE.name) <= room);
}

/**
 * A narrow board's picture before its links. The widest cards that fit with each area in one row and cut no
 * name two lines would hold; failing those the area folds: its parts run down, three across, and where that
 * cuts a name too they stand in rows of as many as fit, on cards as wide as the longest name needs.
 */
function slim(map, zoneOf, room, measure, capsule) {
  const whole = (form) => {
    const made = slimmed(map, zoneOf, room, measure, capsule, form);
    return made.width <= room.width && made.cut === 0 ? made : null;
  };
  for (const card of SLIM) {
    const made = whole({ card, gutter: 12 });
    if (made) return made;
  }
  const down = whole({ card: Math.max(48, Math.floor((room.width - 32) / 3)), gutter: 20, inside: "down" });
  if (down) return down;
  // The least width that holds every name a card can hold, and no wider than the room an area has inside it.
  const most = Math.max(SLIM[SLIM.length - 1], Math.min(LOOSE_MOST, room.width - 16));
  const names = map.parts.filter((part) => part.kind !== "thing" && zoneOf(part)).map((part) => bare(part.name)).filter((name) => held(name, LOOSE_MOST, measure));
  let card = SLIM[SLIM.length - 1];
  while (card < most && !names.every((name) => held(name, card, measure))) card += 4;
  return slimmed(map, zoneOf, room, measure, capsule, { card: Math.min(card, most), gutter: 20, inside: "wrap" });
}

// ───────────── the picture ─────────────

/**
 * The routes already found for a map's pictures, by where everything stood. A board that changes size without
 * moving a part asks for the same routes again, and finding them is most of a picture's work.
 */
const FOUND = new WeakMap();
const FOUND_MOST = 12;

function routesOf(map, made, wanted) {
  const box = (one) => `${one.x},${one.y},${one.width},${one.height}`;
  const key = [made.narrow, made.width, made.height, wanted.join(","), ...[...made.parts.values()].map(box), ...made.areas.map((area) => `${box(area)},${area.name.width}`)].join(" ");
  if (!FOUND.has(map)) FOUND.set(map, new Map());
  const kept = FOUND.get(map);
  if (!kept.has(key)) {
    if (kept.size >= FOUND_MOST) kept.delete(kept.keys().next().value);
    kept.set(key, routed(made, wanted));
  }
  return kept.get(key);
}

/**
 * Places the map in a board of a given size: the parts inside their areas, the areas in rows, every link
 * routed, and each verb's place.
 *
 * A board 470px wide or more takes the largest cards whose map suits its width, folds each area into as many
 * rows as that width asks for, and routes every link. A pane too short for that picture has the gaps between
 * its rows closed as far as it needs and their lines allow (`gaps.js`), and a map still taller than the pane
 * scrolls. A narrower board has cards that hold a name alone, with the parts in no area in rows after the
 * areas, and routes only the links in `only`. The parts' places never depend on which links those are.
 *
 * @param {object} board
 * @param {ProjectMap} board.map
 * @param {number} board.width the board's width; the picture keeps `MARGIN` from each side, and is never wider
 * @param {number} board.height the board's height: a picture taller than this scrolls
 * @param {(text: string, font: string) => number} board.measure a text's width; `font` is a weight and a size, as in `"500 13px"`
 * @param {Set<number>|null} [board.only] on a narrow board, the links to route, by their place in the map's links
 * @param {number} [board.capsule] how tall a thing is drawn: the page's small control (32 with a mouse, 44 by touch)
 * @returns {Picture}
 */
export function areas({ map, width, height, measure, only = null, capsule = 32 }) {
  const room = { width: Math.max(0, Math.floor(width) - 2 * MARGIN), height: Math.max(0, Math.floor(height) - 2 * MARGIN) };
  const zoneOf = zoned(map);
  let [made, wanted, routes, least] = [null, [], new Map(), 0];
  if (width >= NARROW) {
    // Where a link finds no way that keeps every rule, the gaps are widened and the picture is made again,
    // for as long as that leaves fewer such links.
    let fewest = Infinity;
    for (let level = 0; level < LEVELS && fewest > 0; level++) {
      const wider = seated({ map, zoneOf, room, measure, capsule, level });
      const all = wider.links.map((link, index) => index);
      const found = routesOf(map, wider, all);
      const unsound = [...found.values()].filter((route) => !route.sound).length;
      if (unsound >= fewest) break;
      [made, wanted, routes, fewest] = [wider, all, found, unsound];
    }
    ({ made, routes, least } = tightened(made, routes, room.height));
  } else {
    made = slim(map, zoneOf, room, measure, capsule);
    wanted = made.links.map((link, index) => index).filter((index) => only !== null && only.has(map.links.indexOf(made.links[index])));
    routes = routesOf(map, made, wanted);
    least = made.height;
  }

  const place = new Map(wanted.map((index) => [index, map.links.indexOf(made.links[index])]));
  const ways = wanted.map((index) => {
    const { twin } = routes.get(index);
    const { spots, over } = made.narrow ? { spots: [], over: [] } : placesFor(made, routes, index, measure, twin);
    return { index: place.get(index), points: routes.get(index).points.map((point) => ({ ...point })), twin: twin === null ? null : place.get(twin), verb: null, spots, over };
  });
  rested(ways);

  const parts = new Map([...made.parts].map(([id, { x, y, width: wide, height: tall, name, rows }]) => [id, { x, y, width: wide, height: tall, name, rows }]));
  return { parts, areas: made.areas.map(({ id, x, y, width: wide, height: tall }) => ({ id, x, y, width: wide, height: tall })), links: ways, width: made.width, height: made.height, least, detail: made.detail, narrow: made.narrow };
}
