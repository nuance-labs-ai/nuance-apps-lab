/**
 * Where the parts and the areas stand on a board 470px wide or more.
 *
 * An area, and a part in no area, is a seat. A seat stands in a row after
 * the rows of the seats that link to it, as `layout` ranks them, and the
 * seats of a row stand side by side, in more rows than one where the board
 * is too narrow for them.
 *
 * Inside an area the parts stand in a grid. It has as few rows as the width
 * lets it, and one more wherever a long row would tangle its links, so an
 * area too wide for its board folds into more rows and the map grows taller.
 * The order of the parts in the grid is chosen for short links that cross
 * little (`fold.js`), knowing where the seats around the area stand.
 *
 * The board's width alone chooses the size of the cards: the largest that
 * keep each rank of seats in one row and whose map is no taller than a
 * board of that width usually is. So a wider board never has smaller cards:
 * an area folds into more rows before its cards shrink. The pane's height
 * only tightens the gaps between the rows of seats, so a map keeps its
 * shape while the pane under it changes height.
 *
 * Nothing here knows about the page, and the same input gives the same output.
 */
import { folded, weighed } from "./fold.js";
import { layout } from "./layout.js";
import { FACE, TRACKING } from "./text.js";

/** The sizes a board tries, largest first: a card, and the least gutter between two columns of an area. */
const FORMS = [
  { card: { width: 168, height: 56 }, gutter: 120, detail: "note" },
  { card: { width: 168, height: 56 }, gutter: 88, detail: "note" },
  { card: { width: 148, height: 52 }, gutter: 88, detail: "note" },
  { card: { width: 148, height: 52 }, gutter: 56, detail: "note" },
  { card: { width: 124, height: 44 }, gutter: 40, detail: "name" },
];
/** The least height of a card whose name takes two lines. */
const TWO_ROWS = 52;
/** How tall a map may be for its width before smaller cards are tried: about the shape of a board at rest. */
const SHAPE = 0.585;
/** The room between an area's edge and its parts, and the row its name has over them. */
const PAD = 12;
const TITLE = 20;
/** The widest a gutter between two columns grows where the board has room to spare. */
const GUTTER_MOST = 120;
/** The gap between two rows of an area. */
const CHANNEL = 56;
/** The room between two seats of one row. */
const SEAT_GAP = 40;
/** The gap between two rows of seats: what it starts at, and what it may tighten to, to fit the height. */
const ROW_GAP = 88;
const ROW_FLOOR = 56;
/** The room a row keeps at each side where a link has to pass it. */
const SIDE = 28;
/** The room kept at each side of a picture narrower than its board, for the links that run past its rows. */
const LANES = 44;
/** How much every gap grows for each `level`: the room for two more links side by side. */
const MORE = 16;
/** What one more row of an area's grid has to save, by the fold's measure of its links, to be worth its height. */
const ROW_WORTH = 1200;
/** The sizes the shapes of a grid are weighed at, whatever the board: a middling card, gutter and gap between rows. */
const WEIGHED_AT = { pitch: { x: 236, y: 108 }, card: { width: 148, height: 52 } };

/**
 * @typedef {import("../brain/map.js").ProjectMap} ProjectMap
 * @typedef {{from: string, to: string}} Link
 * @typedef {{x: number, y: number, width: number, height: number}} Rect
 * @typedef {{card: {width: number, height: number}, gutter: number, detail: "note"|"name"}} Form
 * @typedef {object} Seat an area, or a part in none
 * @property {string} key
 * @property {string|null} zone the area's name, or `null` for a part in none
 * @property {object[]} parts the area's parts, or the one part
 * @property {number} rank the row `layout` gives it, from 0
 * @property {number} order its place among the seats of that rank
 * @typedef {object} Entry a seat in its row, for one size of card
 * @property {Seat} seat
 * @property {number} width
 * @property {number} height
 * @property {number} cols the columns of an area's grid (`0` for a part)
 * @property {number} rows the rows of that grid
 * @property {number} gutter the gap between two columns
 * @property {number} [name] how wide an area's name is
 * @property {number} x
 * @property {number} y
 * @property {number} [row] which row of seats it stands in
 * @property {number[]} [tall] how tall each row of an area's grid is
 * @typedef {object} Gaps the room kept between things, at one level of widening
 * @property {number} channel between two rows of an area
 * @property {number} title the row an area's name has
 * @property {number} foot more room under an area's last row
 * @property {number} floor the least gap between two rows of seats
 * @property {number} side the room a passed row keeps at each side
 * @property {number} edge the room over the first row of seats and under the last
 * @typedef {object} Plan the rows of seats for one size of card
 * @property {Form} form
 * @property {Map<string, {width: number, height: number, rows: 1|2}>} cards each part's card, by its id
 * @property {Entry[][]} rows
 * @property {number} wraps how many ranks of seats took more rows than one
 * @property {number} height how tall the rows come to at the least gaps
 * @property {number[]} limits the widest each row may be
 * @typedef {object} Ground what a standing is made from
 * @property {ProjectMap} map
 * @property {Link[]} links the links between two parts the map has
 * @property {Seat[]} seats
 * @property {Map<string, Seat>} seatOf each part's seat, by the part's id
 * @property {{width: number, height: number}} room
 * @property {(text: string, font: string) => number} measure
 * @property {number} capsule how tall a thing is
 * @property {Gaps} gaps
 */

/** A part's card for one size: how big it is, and how many lines its name takes. */
function carded(part, form, measure, capsule) {
  if (part.kind === "thing") return { width: Math.ceil(Math.min(form.card.width, measure(part.name, FACE.thing) + 26)), height: Math.min(capsule, form.card.height), rows: 1 };
  const rows = measure(part.name, FACE.name) > form.card.width - (form.detail === "name" ? 18 : 26) ? 2 : 1;
  return { width: form.card.width, height: rows === 2 ? Math.max(form.card.height, TWO_ROWS) : form.card.height, rows };
}

/** The middle of a list of numbers: halfway between the two in the middle of an even count. */
function median(numbers) {
  const sorted = [...numbers].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
}

/** How wide a row of seats is, with the room between them. */
const spanOf = (row) => row.reduce((sum, entry) => sum + entry.width, 0) + SEAT_GAP * (row.length - 1);

/** The ids of the parts a part is linked to, either way. */
const linkedTo = (links, id) => links.flatMap((link) => (link.from === id ? [link.to] : link.to === id ? [link.from] : []));

/**
 * The seats of a map, each with the row `layout` ranks it in.
 *
 * @param {ProjectMap} map
 * @param {(part: object) => string|null} zoneOf
 * @param {Link[]} links the links between two parts the map has
 * @returns {{seats: Seat[], seatOf: Map<string, Seat>}} the seats, and each part's seat by the part's id
 */
function seatsOf(map, zoneOf, links) {
  const zones = [...new Set(map.parts.map(zoneOf).filter(Boolean))];
  const seats = [
    ...zones.map((zone) => ({ key: `area ${zone}`, zone, parts: map.parts.filter((part) => zoneOf(part) === zone) })),
    ...map.parts.filter((part) => !zoneOf(part)).map((part) => ({ key: `part ${part.id}`, zone: null, parts: [part] })),
  ];
  const seatOf = new Map(seats.flatMap((seat) => seat.parts.map((part) => [part.id, seat])));
  const pairs = new Map();
  for (const link of links) {
    const [a, b] = [seatOf.get(link.from).key, seatOf.get(link.to).key];
    if (a !== b && !pairs.has(`${a}\n${b}`) && !pairs.has(`${b}\n${a}`)) pairs.set(`${a}\n${b}`, { from: a, to: b });
  }
  const ranked = layout({ nodes: seats.map((seat) => ({ id: seat.key, width: 100, height: 40 })), links: [...pairs.values()], direction: "down", gap: { rank: 40, node: 40 } });
  ranked.nodes.forEach((node, at) => Object.assign(seats[at], { rank: node.rank, order: node.order }));
  return { seats, seatOf };
}

/**
 * What the links inside each area cost to follow in a grid of some rows, by the fold's measure: kept by map,
 * since a board that changes size asks again.
 */
const TANGLES = new WeakMap();

/**
 * How tangled an area's own links are when its parts stand in `rows` rows.
 *
 * @param {ProjectMap} map
 * @param {Seat} seat an area
 * @param {Link[]} links
 * @param {number} rows
 * @returns {number} what the best order of its parts in that grid costs
 */
function tangle(map, seat, links, rows) {
  if (!TANGLES.has(map)) TANGLES.set(map, new Map());
  const kept = TANGLES.get(map);
  const key = `${seat.key} ${rows}`;
  if (!kept.has(key)) {
    const ids = seat.parts.map((part) => part.id);
    const pairs = new Map();
    for (const link of links) {
      const [a, b] = [ids.indexOf(link.from), ids.indexOf(link.to)];
      if (a >= 0 && b >= 0) pairs.set([Math.min(a, b), Math.max(a, b)].join(" "), { a, b });
    }
    const grid = { count: ids.length, rows, cols: Math.ceil(ids.length / rows), lines: [...pairs.values()], pulls: [], ...WEIGHED_AT };
    kept.set(key, weighed(grid, folded(grid)));
  }
  return kept.get(key);
}

/**
 * The rows of seats for one size of card. The seats of a rank share a row; where they are too wide for it
 * together, the area with the most columns folds into one column fewer, for as long as one can, and failing
 * that the rank takes more rows than one.
 *
 * @param {Seat[]} seats
 * @param {(seat: Seat, most: number) => Entry} sized a seat's entry, an area's as wide as `most` lets its grid be
 * @param {(entry: Entry) => Entry} narrowed an area's entry with one column fewer
 * @param {number} limit the widest a row may be
 * @returns {{rows: Entry[][], wraps: number}} the rows, and how many ranks took more than one
 */
function rowed(seats, sized, narrowed, limit) {
  const ranks = [];
  for (const seat of [...seats].sort((a, b) => a.rank - b.rank || a.order - b.order)) (ranks[seat.rank] ??= []).push(sized(seat, limit));
  let wraps = 0;
  const rows = ranks.filter(Boolean).flatMap((rank) => {
    while (spanOf(rank) > limit) {
      const widest = rank.reduce((most, entry) => (entry.cols > 1 && (!most || entry.cols > most.cols) ? entry : most), null);
      if (!widest) break;
      rank[rank.indexOf(widest)] = narrowed(widest);
    }
    const taken = [[]];
    for (const entry of rank) {
      const last = taken[taken.length - 1];
      if (last.length > 0 && spanOf([...last, entry]) > limit) taken.push([entry]);
      else last.push(entry);
    }
    if (taken.length > 1) wraps += 1;
    return taken;
  });
  return { rows, wraps };
}

/**
 * The rows of seats for one size of card, and how tall they come to at the least gaps.
 *
 * @param {Ground} ground
 * @param {Form} form
 * @returns {Plan}
 */
function planned({ map, links, seats, seatOf, room, measure, capsule, gaps }, form) {
  const cards = new Map(map.parts.map((part) => [part.id, carded(part, form, measure, capsule)]));
  /** An area's entry with a grid of `cols` columns. */
  const gridded = (seat, cols) => {
    const rows = Math.ceil(seat.parts.length / cols);
    const name = Math.min(Math.ceil(measure(seat.zone.toUpperCase(), FACE.label) + seat.zone.length * TRACKING), Math.max(0, room.width - 2 * PAD));
    const tall = Math.max(...seat.parts.map((part) => cards.get(part.id).height));
    return { seat, cols, rows, gutter: form.gutter, name, width: Math.max(cols * form.card.width + (cols - 1) * form.gutter, name) + 2 * PAD, height: gaps.title + 2 * PAD + gaps.foot + rows * tall + (rows - 1) * gaps.channel, x: 0, y: 0 };
  };
  // As few rows as the width lets it have, one more wherever that untangles its links enough to be worth the
  // height, and no more columns than those rows need.
  const sized = (seat, most) => {
    if (!seat.zone) return { seat, width: cards.get(seat.parts[0].id).width, height: cards.get(seat.parts[0].id).height, cols: 0, rows: 0, gutter: 0, x: 0, y: 0 };
    const count = seat.parts.length;
    const fit = Math.max(1, Math.floor((most - 2 * PAD + form.gutter) / (form.card.width + form.gutter)));
    let rows = Math.ceil(count / Math.min(count, fit));
    while (rows < count && tangle(map, seat, links, rows) - tangle(map, seat, links, rows + 1) > ROW_WORTH) rows += 1;
    return gridded(seat, Math.ceil(count / rows));
  };
  const { rows, wraps } = rowed(seats, sized, (entry) => gridded(entry.seat, entry.cols - 1), room.width);
  // A link between two rows that are not neighbours passes the rows between. A row of one seat has no gap
  // for it to pass through: that seat keeps room at its sides.
  const rowOf = (seat) => rows.findIndex((row) => row.some((entry) => entry.seat === seat));
  const spans = links.map((link) => [rowOf(seatOf.get(link.from)), rowOf(seatOf.get(link.to))].sort((a, b) => a - b));
  const limits = rows.map((row, at) => (row.length === 1 && spans.some(([first, last]) => first < at && at < last) ? room.width - 2 * gaps.side : room.width));
  rows.forEach((row, at) => {
    if (limits[at] < room.width && row[0].width > limits[at]) row[0] = sized(row[0].seat, limits[at]);
  });
  const height = rows.reduce((sum, row) => sum + Math.max(...row.map((entry) => entry.height)), 0) + (rows.length - 1) * gaps.floor;
  return { form, cards, rows, wraps, height, limits };
}

/**
 * The plan a board's width suits: the largest cards whose map keeps each rank of seats in one row and is no
 * taller than its width suits; failing those, the smallest. A wider board gives every size more columns and
 * a taller map to be, so the size it takes is never a smaller one.
 *
 * @param {Ground} ground
 * @returns {Plan}
 */
function suited(ground) {
  const suits = (plan) => plan.wraps === 0 && plan.height <= SHAPE * ground.room.width;
  return FORMS.slice(0, -1).map((form) => planned(ground, form)).find(suits) ?? planned(ground, FORMS[FORMS.length - 1]);
}

/** Stands a plan's seats across the board: the room a row has to spare widens its areas' gutters, and the row stands in the middle. */
function across(plan, room) {
  plan.rows.forEach((row, at) => {
    const gutters = row.reduce((sum, entry) => sum + Math.max(0, entry.cols - 1), 0);
    const more = gutters > 0 ? Math.max(0, Math.min(GUTTER_MOST - plan.form.gutter, Math.floor((plan.limits[at] - spanOf(row)) / gutters))) : 0;
    for (const entry of row) {
      if (entry.cols < 2) continue;
      entry.gutter += more;
      entry.width += more * (entry.cols - 1);
    }
    let x = Math.round((room.width - spanOf(row)) / 2);
    for (const entry of row) {
      [entry.x, entry.row] = [x, at];
      x += entry.width + SEAT_GAP;
    }
  });
}

/**
 * The cell each part of each area takes in its grid, by where the parts it is linked to stand. The areas are
 * folded twice over, so each knows where the others' parts came to stand.
 *
 * @param {Plan} plan with its seats standing across the board
 * @param {Ground} ground
 * @param {typeof folded} fold
 * @returns {Map<string, number>} by a part's id, its cell in its area's grid
 */
function celled(plan, { links, seatOf, gaps }, fold) {
  const { card } = plan.form;
  const entryOf = new Map(plan.rows.flat().map((entry) => [entry.seat, entry]));
  const cells = new Map();
  /** A part's middle across the board, as far as it is known. */
  const middle = (id) => {
    const entry = entryOf.get(seatOf.get(id));
    if (!entry.seat.zone || !cells.has(id)) return entry.x + entry.width / 2;
    return entry.x + PAD + (cells.get(id) % entry.cols) * (card.width + entry.gutter) + card.width / 2;
  };
  for (let pass = 0; pass < 2; pass++) {
    for (const entry of entryOf.values()) {
      if (!entry.seat.zone) continue;
      const ids = entry.seat.parts.map((part) => part.id);
      const pitch = { x: card.width + entry.gutter, y: card.height + gaps.channel };
      const [lines, pulls, seen] = [[], [], new Set()];
      for (const link of links) {
        const [a, b] = [ids.indexOf(link.from), ids.indexOf(link.to)];
        if (a < 0 && b < 0) continue;
        // Two links that join the same two parts are one line to stand by.
        const pair = [link.from, link.to].sort().join("\n");
        if (seen.has(pair)) continue;
        seen.add(pair);
        if (a >= 0 && b >= 0) {
          lines.push({ a, b });
          continue;
        }
        // The other end stands outside the area: over it, under it, or beside it in its own row of seats.
        const outside = a >= 0 ? link.to : link.from;
        const other = entryOf.get(seatOf.get(outside));
        const x = (middle(outside) - (entry.x + PAD + card.width / 2)) / pitch.x;
        const y = other.row < entry.row ? other.row - entry.row : other.row > entry.row ? entry.rows - 1 + other.row - entry.row : (entry.rows - 1) / 2;
        pulls.push({ a: Math.max(a, b), x: other.row === entry.row ? (other.x < entry.x ? Math.min(x, -1) : Math.max(x, entry.cols)) : x, y });
      }
      fold({ count: ids.length, rows: entry.rows, cols: entry.cols, lines, pulls, pitch, card }).forEach((cell, at) => cells.set(ids[at], cell));
    }
  }
  return cells;
}

/**
 * Stands a plan's seats down the board and gives every part its place: each row of an area as tall as its
 * tallest card, each row of seats as tall as its tallest seat, and the gaps between the rows of seats as
 * wide as the height leaves them, between the least and the most.
 *
 * @param {Plan} plan with its seats standing across the board
 * @param {Map<string, number>} cells
 * @param {Ground} ground
 * @returns {{places: Map<string, Rect>, height: number}} each part's place by its id, and how tall the whole is
 */
function stood(plan, cells, { links, seatOf, room, gaps }) {
  const { form, cards, rows } = plan;
  const entries = rows.flat();
  const rowIn = (id) => entries.find((entry) => entry.seat === seatOf.get(id)).row;
  for (const entry of entries) {
    if (!entry.seat.zone) continue;
    entry.tall = Array.from({ length: entry.rows }, (_, row) => Math.max(0, ...entry.seat.parts.filter((part) => Math.floor(cells.get(part.id) / entry.cols) === row).map((part) => cards.get(part.id).height)));
    entry.height = gaps.title + 2 * PAD + gaps.foot + entry.tall.reduce((sum, one) => sum + one, 0) + (entry.rows - 1) * gaps.channel;
  }
  const bands = rows.map((row) => Math.max(...row.map((entry) => entry.height)));
  const spare = room.height - 2 * gaps.edge - bands.reduce((sum, band) => sum + band, 0);
  const gap = rows.length > 1 ? Math.max(gaps.floor, Math.min(ROW_GAP, Math.floor(spare / (rows.length - 1)))) : 0;
  const places = new Map();
  let y = gaps.edge;
  rows.forEach((row, at) => {
    for (const entry of row.filter((one) => one.seat.zone)) {
      entry.y = y + Math.floor((bands[at] - entry.height) / 2);
      let top = entry.y + gaps.title + PAD;
      entry.tall.forEach((tall, line) => {
        for (const part of entry.seat.parts) {
          const cell = cells.get(part.id);
          if (Math.floor(cell / entry.cols) !== line) continue;
          const card = cards.get(part.id);
          const left = entry.x + PAD + (cell % entry.cols) * (form.card.width + entry.gutter);
          places.set(part.id, { x: left + Math.floor((form.card.width - card.width) / 2), y: top + Math.floor((tall - card.height) / 2), width: card.width, height: card.height });
        }
        top += tall + gaps.channel;
      });
    }
    // A part beside an area stands level with the parts it is linked to there, where it is linked to any.
    for (const entry of row.filter((one) => !one.seat.zone)) {
      const beside = linkedTo(links, entry.seat.parts[0].id).filter((id) => places.has(id) && rowIn(id) === at);
      const wish = beside.length > 0 ? median(beside.map((id) => places.get(id).y + places.get(id).height / 2)) - entry.height / 2 : y + (bands[at] - entry.height) / 2;
      entry.y = Math.round(Math.max(y, Math.min(y + bands[at] - entry.height, wish)));
    }
    y += bands[at] + gap;
  });
  for (const row of rows) {
    if (row.every((entry) => !entry.seat.zone)) alone(row, links, places, room);
    for (const entry of row) if (!entry.seat.zone) places.set(entry.seat.parts[0].id, { x: entry.x, y: entry.y, width: entry.width, height: entry.height });
  }
  return { places, height: y - gap + gaps.edge };
}

/** Moves the parts of a row with no area in it: each as near as the row lets it to the middle of what it is linked to. */
function alone(row, links, places, room) {
  const wish = (entry) => {
    const ends = linkedTo(links, entry.seat.parts[0].id).filter((other) => places.has(other));
    return ends.length > 0 ? median(ends.map((other) => places.get(other).x + places.get(other).width / 2)) - entry.width / 2 : entry.x;
  };
  const wished = row.map((entry) => ({ entry, x: wish(entry) })).sort((a, b) => a.x - b.x);
  let least = 0;
  for (const one of wished) {
    one.x = Math.max(least, Math.round(one.x));
    least = one.x + one.entry.width + SEAT_GAP;
  }
  let most = room.width;
  for (const one of [...wished].reverse()) {
    one.x = Math.min(one.x, most - one.entry.width);
    most = one.x - SEAT_GAP;
  }
  for (const { entry, x } of wished) entry.x = x;
}

/**
 * The parts and the areas in their places.
 *
 * @param {object} board
 * @param {ProjectMap} board.map
 * @param {(part: object) => string|null} board.zoneOf which area a part is drawn in
 * @param {{width: number, height: number}} board.room the room to stand in
 * @param {(text: string, font: string) => number} board.measure
 * @param {number} board.capsule how tall a thing is
 * @param {number} [board.level] how many times over the gaps are widened, for links that found no room
 * @param {typeof folded} [board.fold] what chooses the order of an area's parts in its grid
 * @returns {{parts: Map<string, Rect & {name: string, rows: 1|2, kind: string, zone: string|null}>, areas: (Rect & {id: string, name: Rect})[], links: Link[], width: number, height: number, detail: "note"|"name", narrow: false}}
 */
export function seated({ map, zoneOf, room, measure, capsule, level = 0, fold = folded }) {
  const known = new Map(map.parts.map((part) => [part.id, part]));
  const links = map.links.filter((link) => known.has(link.from) && known.has(link.to) && link.from !== link.to);
  if (map.parts.length === 0) return { parts: new Map(), areas: [], links, width: 0, height: 0, detail: FORMS[0].detail, narrow: false };
  const more = level * MORE;
  const gaps = { channel: CHANNEL + more, title: TITLE + more, foot: more, floor: ROW_FLOOR + more, side: SIDE + more, edge: more };
  const ground = { map, links, ...seatsOf(map, zoneOf, links), room, measure, capsule, gaps };
  const plan = suited(ground);
  across(plan, room);
  const { places, height } = stood(plan, celled(plan, ground, fold), ground);

  // Where the board is wider than the picture, the picture keeps room at its sides and no more: a link that has
  // to pass a row then has somewhere to run that is no area's.
  const zones = plan.rows.flat().filter((entry) => entry.seat.zone);
  const boxes = [...places.values(), ...zones];
  const [first, last] = [Math.min(...boxes.map((box) => box.x)), Math.max(...boxes.map((box) => box.x + box.width))];
  const lanes = Math.min(LANES, first, room.width - last);
  const shift = first - lanes;
  const parts = new Map(map.parts.map((part) => [part.id, { ...places.get(part.id), x: places.get(part.id).x - shift, name: part.name, rows: plan.cards.get(part.id).rows, kind: part.kind, zone: zoneOf(part) }]));
  // The name's line starts 4px down, so its letters stand 8px from the area's top, clear of the badges on its first cards.
  const areas = ground.seats.filter((seat) => seat.zone).map((seat) => {
    const entry = zones.find((one) => one.seat === seat);
    return { id: seat.zone, x: entry.x - shift, y: entry.y, width: entry.width, height: entry.height, name: { x: entry.x - shift + 12, y: entry.y + 4, width: entry.name, height: 16 } };
  });
  return { parts, areas, links, width: last - first + 2 * lanes, height, detail: plan.form.detail, narrow: false };
}
