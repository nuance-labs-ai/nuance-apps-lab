/**
 * The board's arranging: a list of items in, boxes out, with no two boxes
 * overlapping and none on top of what the board already holds. Pure: it asks
 * nothing of the screen or the clock.
 *
 * Every distance is in board units. The board is 1600 wide and 1000 tall,
 * x and y from its top-left corner.
 */

/** @typedef {{x: number, y: number, w: number, h: number}} Box */
/** @typedef {{w: number, h: number}} Size */

export const SIZE = Object.freeze({ w: 1600, h: 1000 });

/** The clear band kept between a group and the board's edge. */
export const MARGIN = 40;
/** The height kept clear above a group for its heading. */
export const TITLE = 44;
/** The clear band kept between two groups. */
export const APART = 32;

export const LAYOUTS = Object.freeze(["grid", "row", "column", "columns", "cluster", "flow"]);
export const REGIONS = Object.freeze(["center", "top", "bottom", "left", "right", "top_left", "top_right", "bottom_left", "bottom_right"]);
export const PLACES = Object.freeze([...REGIONS, "free"]);

/** The gap between neighbours inside a group, and the wider one a flow keeps for its arrows. */
const GAP = 24;
const FLOW_GAP = 64;
/** A heading over a column of the `columns` layout. */
const HEAD = 36;
/** The smallest a crowded group is drawn, as a share of its natural size. */
const SMALLEST = 0.5;
/** How far apart the places tried for a group are. */
const STEP = 20;

/** Where each region holds a group: 0 at the near edge, 0.5 in the middle, 1 at the far edge. */
const HOLD = Object.freeze({
  center: [0.5, 0.5],
  top: [0.5, 0],
  bottom: [0.5, 1],
  left: [0, 0.5],
  right: [1, 0.5],
  top_left: [0, 0],
  top_right: [1, 0],
  bottom_left: [0, 1],
  bottom_right: [1, 1],
});

const clamp = (n, low, high) => Math.min(high, Math.max(low, n));

/**
 * The size an item of a kind is given for text of a length, so its words fit.
 *
 * @param {string} kind
 * @param {number} length the longest text's characters
 * @returns {Size}
 */
export function footprint(kind, length = 0) {
  switch (kind) {
    case "card":
      return { w: 220, h: length <= 36 ? 72 : length <= 80 ? 100 : 132 };
    case "text": {
      const wide = clamp(Math.ceil(length * 9.5) + 12, 80, 360);
      const rows = Math.max(1, Math.ceil((length * 9.5) / 348));
      return { w: wide, h: rows * 24 + 12 };
    }
    case "rect":
      return length <= 36 ? { w: 180, h: 80 } : length <= 80 ? { w: 220, h: 100 } : { w: 260, h: 124 };
    case "ellipse":
      return length <= 30 ? { w: 190, h: 96 } : { w: 240, h: 120 };
    case "diamond":
      return length <= 24 ? { w: 200, h: 120 } : { w: 260, h: 156 };
    case "image":
      return { w: 220, h: 160 };
    case "frame":
      return { w: 480, h: 320 };
    default:
      return length <= 40 ? { w: 160, h: 120 } : length <= 100 ? { w: 200, h: 150 } : { w: 240, h: 180 };
  }
}

/**
 * @param {Box} a
 * @param {Box} b
 * @param {number} [gap] how far apart the two must stay
 */
export function overlaps(a, b, gap = 0) {
  return a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
}

/**
 * The smallest box that holds every box given, or null for none.
 *
 * @param {Iterable<Box>} boxes
 * @returns {Box | null}
 */
export function bounds(boxes) {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const box of boxes) {
    left = Math.min(left, box.x);
    top = Math.min(top, box.y);
    right = Math.max(right, box.x + box.w);
    bottom = Math.max(bottom, box.y + box.h);
  }
  return left === Infinity ? null : { x: left, y: top, w: right - left, h: bottom - top };
}

/**
 * A named region's part of the board: one cell of a three by three grid.
 *
 * @param {string} name one of PLACES; `free` is the whole board
 * @param {Size} [size]
 * @returns {Box | null}
 */
export function region(name, size = SIZE) {
  if (name === "free") return { x: 0, y: 0, w: size.w, h: size.h };
  const hold = HOLD[name];
  if (!hold) return null;
  const w = size.w / 3;
  const h = size.h / 3;
  return { x: Math.round(hold[0] * 2 * w), y: Math.round(hold[1] * 2 * h), w: Math.round(w), h: Math.round(h) };
}

/**
 * The region a box mostly lies in.
 *
 * @param {Box} box
 * @param {Size} [size]
 * @returns {string}
 */
export function regionOf(box, size = SIZE) {
  const column = clamp(Math.floor(((box.x + box.w / 2) / size.w) * 3), 0, 2);
  const row = clamp(Math.floor(((box.y + box.h / 2) / size.h) * 3), 0, 2);
  const across = ["left", "", "right"][column];
  const down = ["top", "", "bottom"][row];
  if (!across && !down) return "center";
  return down && across ? `${down}_${across}` : down || across;
}

/**
 * Where a box of a size goes: as near its region's hold as it can be without
 * touching what is taken. `free` reads the board like a page, from the top
 * left.
 *
 * @param {Size} block
 * @param {Box[]} taken
 * @param {{at?: string, size?: Size, head?: number}} [how] `head` is the clear height kept above the block
 * @returns {{x: number, y: number, clear: boolean}} `clear` is false when no empty place was left: the place given
 *   is then the one that lies over the least of what is taken
 */
export function spot(block, taken, how = {}) {
  const size = how.size ?? SIZE;
  const head = how.head ?? 0;
  const at = how.at && HOLD[how.at] ? how.at : "free";
  const left = MARGIN;
  const top = MARGIN + head;
  const right = Math.max(left, size.w - MARGIN - block.w);
  const bottom = Math.max(top, size.h - MARGIN - block.h);
  const hold = HOLD[at] ?? [0, 0];
  const wantX = Math.round(left + (right - left) * hold[0]);
  const wantY = Math.round(top + (bottom - top) * hold[1]);
  const cost = at === "free" ? (x, y) => (x - left) * 0.5 + (y - top) : (x, y) => Math.hypot(x - wantX, y - wantY);
  const clearAt = (x, y) => {
    const box = { x, y: y - head, w: block.w, h: block.h + head };
    return !taken.some((other) => overlaps(box, other, APART));
  };

  if (clearAt(wantX, wantY)) return { x: wantX, y: wantY, clear: true };
  // How much of what is taken a block at a place would cover: what a crowded board asks to be kept small.
  const covered = (x, y) => {
    let area = 0;
    for (const other of taken) {
      const wide = Math.min(x + block.w, other.x + other.w) - Math.max(x, other.x);
      const tall = Math.min(y + block.h, other.y + other.h) - Math.max(y - head, other.y);
      if (wide > 0 && tall > 0) area += wide * tall;
    }
    return area;
  };
  let best = null;
  let least = Infinity;
  let fallback = { x: wantX, y: wantY };
  let leastCovered = covered(wantX, wantY);
  // The hold itself is tried along with the lattice, so a block that fits only exactly there is found.
  const columns = new Set([wantX, right]);
  const rows = new Set([wantY, bottom]);
  for (let x = left; x <= right; x += STEP) columns.add(x);
  for (let y = top; y <= bottom; y += STEP) rows.add(y);
  for (const y of rows) {
    for (const x of columns) {
      const price = cost(x, y);
      if (clearAt(x, y)) {
        if (price < least) {
          least = price;
          best = { x, y };
        }
      } else if (!best) {
        const area = covered(x, y);
        if (area < leastCovered) {
          leastCovered = area;
          fallback = { x, y };
        }
      }
    }
  }
  return best ? { ...best, clear: true } : { ...fallback, clear: false };
}

/** The text after a heading, and the heading: "Now: ship it" is ["Now", "ship it"]. */
function headed(text) {
  const colon = text.indexOf(":");
  if (colon < 1 || colon > 40) return null;
  const rest = text.slice(colon + 1).trim();
  const head = text.slice(0, colon).trim();
  return head && rest ? { head, rest } : null;
}

/**
 * How many cells across make a grid of `count` nearest the board's own shape, with the fewest empty cells.
 */
function across(count, cell, gap, most) {
  const ideal = Math.sqrt((count * 1.6 * (cell.h + gap)) / (cell.w + gap));
  let best = 1;
  let least = Infinity;
  for (let columns = Math.max(1, Math.floor(ideal) - 1); columns <= Math.min(count, Math.ceil(ideal) + 1); columns += 1) {
    if (columns > most && columns > 1) continue;
    const rows = Math.ceil(count / columns);
    const shape = (columns * (cell.w + gap)) / (rows * (cell.h + gap));
    const price = (columns * rows - count) * 0.6 + Math.abs(Math.log(shape / 1.6));
    if (price < least) {
      least = price;
      best = columns;
    }
  }
  return best;
}

/**
 * The group's boxes from its own top-left corner, at a share `k` of natural size.
 *
 * @returns {{boxes: Box[], heads: Array<Box & {text: string}>, texts: string[], arrows: number[][], sequence: Array<["head" | "item", number]>, w: number, h: number}}
 */
function shape(layout, kind, items, room, k) {
  const longest = items.reduce((most, text) => Math.max(most, text.length), 0);
  const natural = footprint(kind, longest);
  const cell = { w: Math.round(natural.w * k), h: Math.round(natural.h * k) };
  const gap = Math.round(GAP * k);
  const fits = (pitch, span) => Math.max(1, Math.floor((span + pitch.gap) / (pitch.size + pitch.gap)));
  /** @type {Box[]} */
  const boxes = [];
  /** @type {Array<Box & {text: string}>} */
  const heads = [];
  /** @type {number[][]} */
  const arrows = [];
  /** @type {Array<["head" | "item", number]>} */
  let sequence = items.map((_, index) => ["item", index]);
  let texts = items;
  const seat = (column, row, stepX = cell.w + gap, stepY = cell.h + gap) => ({ x: column * stepX, y: row * stepY, w: cell.w, h: cell.h });

  if (layout === "row" || layout === "grid") {
    const most = fits({ size: cell.w, gap }, room.w);
    const columns = layout === "row" ? Math.min(items.length, most) : across(items.length, cell, gap, most);
    items.forEach((_, index) => boxes.push(seat(index % columns, Math.floor(index / columns))));
  } else if (layout === "column") {
    const rows = Math.min(items.length, fits({ size: cell.h, gap }, room.h));
    items.forEach((_, index) => boxes.push(seat(Math.floor(index / rows), index % rows)));
  } else if (layout === "flow") {
    const wide = Math.round(FLOW_GAP * k);
    const columns = Math.min(items.length, fits({ size: cell.w, gap: wide }, room.w));
    items.forEach((_, index) => {
      const row = Math.floor(index / columns);
      const step = index % columns;
      // Each row runs the other way, so the arrow from a row's last box to the next row's first drops straight down.
      const column = row % 2 ? columns - 1 - step : step;
      boxes.push(seat(column, row, cell.w + wide, cell.h + wide));
      if (index) arrows.push([index - 1, index]);
    });
  } else if (layout === "columns") {
    /** @type {Map<string, number[]>} */
    const under = new Map();
    let last = "";
    texts = items.map((text, index) => {
      const parts = headed(text);
      const head = parts ? parts.head : last;
      last = head;
      if (!under.has(head)) under.set(head, []);
      under.get(head).push(index);
      return parts ? parts.rest : text;
    });
    const rest = texts.reduce((most, text) => Math.max(most, text.length), 0);
    const size = footprint(kind, rest);
    cell.w = Math.round(size.w * k);
    cell.h = Math.round(size.h * k);
    const head = Math.round(HEAD * k);
    const lane = Math.round(gap * 1.5);
    sequence = [];
    const tall = fits({ size: cell.h, gap: Math.round(gap * 0.66) }, room.h - head - Math.round(gap / 2));
    let x = 0;
    [...under.entries()].forEach(([text, members], column) => {
      // A heading with more under it than the board is tall gets its items in lanes side by side.
      const lanes = Math.ceil(members.length / tall);
      const rows = Math.ceil(members.length / lanes);
      heads.push({ x, y: 0, w: lanes * cell.w + (lanes - 1) * gap, h: head, text });
      sequence.push(["head", column]);
      members.forEach((index, order) => {
        boxes[index] = {
          x: x + Math.floor(order / rows) * (cell.w + gap),
          y: head + Math.round(gap / 2) + (order % rows) * (cell.h + Math.round(gap * 0.66)),
          w: cell.w,
          h: cell.h,
        };
        sequence.push(["item", index]);
      });
      x += lanes * (cell.w + gap) - gap + lane;
    });
  } else {
    // A cluster: short rows stacked like bricks, the middle ones longest, each item nudged a little off its
    // place so the group reads as gathered by hand.
    const rows = Math.max(1, Math.round(Math.sqrt(items.length / 1.6)));
    const lengths = Array.from({ length: rows }, () => Math.floor(items.length / rows));
    for (let extra = items.length % rows, turn = 0; extra > 0; extra -= 1, turn += 1) {
      const middle = Math.floor((rows - 1) / 2);
      const row = middle + (turn % 2 ? Math.ceil(turn / 2) : -Math.ceil(turn / 2));
      lengths[clamp(row, 0, rows - 1)] += 1;
    }
    const longestRow = Math.max(...lengths);
    const even = lengths.every((length) => length === longestRow);
    let index = 0;
    lengths.forEach((length, row) => {
      const inset = ((longestRow - length) * (cell.w + gap)) / 2 + (even && rows > 1 && row % 2 ? (cell.w + gap) / 4 : 0);
      for (let column = 0; column < length; column += 1, index += 1) {
        const nudgeX = (((index * 37) % 7) - 3) * 2 * k;
        const nudgeY = (((index * 53) % 5) - 2) * 2 * k;
        boxes.push({ x: Math.round(inset + column * (cell.w + gap) + nudgeX + 6), y: Math.round(row * (cell.h + gap) + nudgeY + 4), w: cell.w, h: cell.h });
      }
    });
  }

  const whole = bounds([...boxes, ...heads]) ?? { x: 0, y: 0, w: 0, h: 0 };
  for (const box of [...boxes, ...heads]) {
    box.x -= whole.x;
    box.y -= whole.y;
  }
  return { boxes, heads, texts, arrows, sequence, w: whole.w, h: whole.h };
}

/**
 * @typedef {object} Arrangement
 * @property {true} ok
 * @property {Array<Box & {text: string}>} boxes one per item, in the items' order
 * @property {Array<Box & {text: string}>} heads the headings of a `columns` layout, left to right
 * @property {number[][]} arrows pairs of item indexes, from and to
 * @property {Array<["head" | "item", number]>} sequence the order the pieces are put down in
 * @property {Box} box the whole group
 * @property {string} at the region it landed in
 * @property {boolean} clear false when the board had no empty place for it and it overlaps something
 * @property {number} scale 1, or less when the group was made smaller to fit
 */

/**
 * Lays a group out and finds it a place.
 *
 * @param {object} ask
 * @param {string} ask.layout one of LAYOUTS
 * @param {string} [ask.kind] what each item is; `sticky` when left out
 * @param {string[]} ask.items the items' text, in order
 * @param {string} [ask.title] a heading above the group; room is kept for it
 * @param {string} [ask.at] one of PLACES; `free` when left out
 * @param {Box[]} [ask.taken] what the board already holds
 * @param {Size} [ask.size]
 * @returns {Arrangement | {ok: false, why: string}}
 */
export function arrange(ask) {
  const size = ask.size ?? SIZE;
  const kind = ask.kind ?? "sticky";
  const taken = ask.taken ?? [];
  const at = ask.at && PLACES.includes(ask.at) ? ask.at : "free";
  const items = ask.items;
  if (!LAYOUTS.includes(ask.layout)) return { ok: false, why: `"${String(ask.layout).slice(0, 24)}" is not a layout the board has.\nUse one of: ${LAYOUTS.join(", ")}.` };
  if (!items.length) return { ok: false, why: "items is empty: send the items' text." };
  if (ask.layout === "columns" && !headed(items[0])) return { ok: false, why: "columns needs items written as Heading: text." };

  const head = ask.title ? TITLE : 0;
  const room = { w: size.w - MARGIN * 2, h: size.h - MARGIN * 2 - head };
  let k = 1;
  let made = shape(ask.layout, kind, items, room, k);
  let place = { x: MARGIN, y: MARGIN + head, clear: false };
  for (let tries = 0; ; tries += 1) {
    // A group larger than the board is made as small as it takes to fit, whatever that is.
    for (let fit = 0; fit < 4; fit += 1) {
      const over = Math.max(made.w / room.w, made.h / room.h);
      if (over <= 1) break;
      k = (k / over) * 0.97;
      made = shape(ask.layout, kind, items, room, k);
    }
    place = spot(made, taken, { at, size, head });
    if (place.clear || k <= SMALLEST || tries >= 5) break;
    // A group with no empty place left is tried smaller, down to half size.
    k = Math.max(SMALLEST, k * 0.8);
    made = shape(ask.layout, kind, items, room, k);
  }

  const move = (box) => ({ ...box, x: box.x + place.x, y: box.y + place.y });
  const box = { x: place.x, y: place.y, w: made.w, h: made.h };
  return {
    ok: true,
    boxes: made.boxes.map((item, index) => ({ ...move(item), text: made.texts[index] })),
    heads: made.heads.map(move),
    arrows: made.arrows,
    sequence: made.sequence,
    box,
    at: at === "free" ? regionOf(box, size) : at,
    clear: place.clear,
    scale: k,
  };
}

/** Where a line from a shape's middle toward a point leaves the shape. */
function edge(box, kind, towardX, towardY, clear) {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const dx = towardX - cx;
  const dy = towardY - cy;
  const far = Math.hypot(dx, dy);
  if (!far) return { x: cx, y: cy, reach: 0 };
  const halfW = box.w / 2;
  const halfH = box.h / 2;
  let reach;
  if (kind === "ellipse") reach = 1 / Math.hypot(dx / halfW, dy / halfH);
  else if (kind === "diamond") reach = 1 / (Math.abs(dx) / halfW + Math.abs(dy) / halfH);
  else reach = Math.min(dx ? halfW / Math.abs(dx) : Infinity, dy ? halfH / Math.abs(dy) : Infinity);
  const out = reach + clear / far;
  return { x: cx + dx * out, y: cy + dy * out, reach: out };
}

/**
 * An arrow's line between two items: from the first one's edge to the second
 * one's, a little clear of both. Null when the two are on top of each other.
 *
 * @param {Box & {kind?: string}} from
 * @param {Box & {kind?: string}} to
 * @param {number} [clear] the gap left between an end and the item it touches
 * @returns {{x1: number, y1: number, x2: number, y2: number} | null}
 */
export function ends(from, to, clear = 6) {
  const start = edge(from, from.kind, to.x + to.w / 2, to.y + to.h / 2, clear);
  const end = edge(to, to.kind, from.x + from.w / 2, from.y + from.h / 2, clear);
  if (!start.reach || !end.reach || start.reach + end.reach >= 1) return null;
  return { x1: start.x, y1: start.y, x2: end.x, y2: end.y };
}

/**
 * Text broken into lines no wider than a width.
 *
 * @param {string} text
 * @param {number} width
 * @param {(text: string) => number} measure a string's width, in the units of `width`
 * @param {number} [most] the most lines kept; the last kept line ends in an ellipsis when text is left over
 * @returns {{lines: string[], cut: boolean}}
 */
export function lines(text, width, measure, most = Infinity) {
  /** @type {string[]} */
  const out = [];
  for (const paragraph of String(text).split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const joined = line ? `${line} ${word}` : word;
      if (measure(joined) <= width) {
        line = joined;
        continue;
      }
      if (line) out.push(line);
      line = word;
      // A word wider than the line is broken where it must be.
      while (measure(line) > width && line.length > 1) {
        let keep = line.length - 1;
        while (keep > 1 && measure(line.slice(0, keep)) > width) keep -= 1;
        out.push(line.slice(0, keep));
        line = line.slice(keep);
      }
    }
    if (line || !paragraph.trim()) out.push(line);
  }
  while (out.length > 1 && !out[out.length - 1]) out.pop();
  if (out.length <= most) return { lines: out, cut: false };
  const kept = out.slice(0, Math.max(1, most));
  let last = kept[kept.length - 1];
  while (last.length > 1 && measure(`${last}…`) > width) last = last.slice(0, -1);
  kept[kept.length - 1] = `${last.trimEnd()}…`;
  return { lines: kept, cut: true };
}
