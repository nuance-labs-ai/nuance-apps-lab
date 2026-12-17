/**
 * The board's ink, as arithmetic: a line drawn by hand, a ring round a thing,
 * a word beside a line. Pure: it asks nothing of the screen or the clock.
 *
 * Ink is kept beside the board's items, oldest first (`state.ink`). A line
 * keeps its own points. A ring and a word keep no place: where they are drawn
 * is reckoned here from what they are about, each time it is asked, so they
 * follow that thing as an arrow follows its two items. The model, the view
 * and the tests share this one reading.
 *
 * Every distance is in board units. The board is 1600 wide and 1000 tall,
 * x and y from its top-left corner.
 */

import { SIZE, TITLE, bounds, regionOf } from "./layout.js";

/** @typedef {import("./layout.js").Box} Box */
/** @typedef {{x: number, y: number}} Point */

/**
 * @typedef {object} Ink one thing drawn in ink
 * @property {string} id a line by hand: `ink-<n>`, the model's. A ring or a word: its caller's id where that
 *   is free, else `ring-<n>` or `word-<n>`, the model's
 * @property {"user" | "persona"} by who drew it: from how the change was made, never from the op
 * @property {string} [points] a line: "x,y x,y …", whole board units, 1 to 120 points
 * @property {"none" | "red" | "green" | "yellow"} [color] a line's ink; hers has none (her colour is the view's to give)
 * @property {string} [round] a ring: the id of the item or the line of ink it goes round
 * @property {string} [text] a word, at most 40 characters
 * @property {string} [beside] a word: the id of the line of ink it stands beside
 * @property {number} [upto] 0 or more and under 1: how much of it is drawn, on a model that is being played; left out when it is whole
 */

/**
 * The board's state, or as much of one as these readings ask.
 * @typedef {{items: Record<string, any>, order: string[], groups: Record<string, any>, ink?: Ink[]}} Board
 */

/** The person's inks: none is the page's own ink. */
export const INKS = Object.freeze(["none", "red", "green", "yellow"]);

/**
 * The ink's measures. `most`: the things in ink a board holds. `points`: the points a line keeps. `within`:
 * how near the stretch between its kept neighbours a point of a stroke lies when it is left out. `word`: the
 * characters of a word. `grow`: how far a ring stands off what it rings, and a word off its line. `reach`:
 * how near a thing a line's end lies when the line runs from it. `share`: the ink's part of a snapshot, at
 * the most.
 */
export const INK = Object.freeze({ most: 200, points: 120, within: 1.5, word: 40, grow: 14, reach: 36, share: 0.25 });

/** The letters a word in ink is set in: each `w` wide on a row `h` tall, drawn at type `size`, standing `foot` down the row. */
export const LETTER = Object.freeze({ w: 12, h: 28, size: 22, foot: 21 });

/**
 * How a ring is drawn: `points` along a little more than one turn (`turns`), begun at the upper left
 * (`from`, an angle), swaying in and out by `sway` of its size, and by half of that at another pace, and
 * ending `drift` further out than it began, so that its end lies over its start as a hand's does. It is an
 * oval squared a little (`square`: 2 is a plain oval, which would cut well into the corners of a note it
 * stands this near), and no ruled box.
 */
const RING = Object.freeze({ points: 25, from: -2.5, turns: 1.07, sway: 0.03, drift: 0.05, square: 3 });

/**
 * How a line of the person's is read. `ring`: the shortest line that can ring a thing, and `back`, the share
 * of its own length its two ends may lie apart. `long` and `low`: a line under a thing is at least so long,
 * and no taller than its length over `low`. `under`: how far over a thing's lower edge and how far under it
 * such a line's top may lie; `heading` is the same for a group's heading, which has the group's own items
 * close under it.
 */
const READ = Object.freeze({ ring: 120, back: 0.25, long: 40, low: 3, under: [8, 40], heading: [16, 2] });

/**
 * How a line through its points is drawn. Where it turns by more than `corner` degrees at a point, the point
 * is a corner and stays one; at a gentler turn the line bends through the point. A bend reaches along a
 * stretch by a third of the stretch and by no more than `reach`, so that a long straight stretch is straight
 * but for its ends. Where a bent stretch is measured it is taken as `pieces` straight pieces.
 */
const BEND = Object.freeze({ corner: 60, reach: 6, pieces: 12 });

const POINTS = /^\d{1,4},\d{1,4}(?: \d{1,4},\d{1,4})*$/;

const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
const tenth = (n) => Math.round(n * 10) / 10;
const lineOf = (state, id) => (state.ink ?? []).find((entry) => entry.id === id && entry.points !== undefined) ?? null;
const spanOf = (points) => bounds(points.map((point) => ({ x: point.x, y: point.y, w: 0, h: 0 })));
const lengthOf = (points) => points.slice(1).reduce((sum, point, at) => sum + Math.hypot(point.x - points[at].x, point.y - points[at].y), 0);
const middleOf = (box) => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 });
const holds = (box, point, by = 0) => point.x >= box.x - by && point.x <= box.x + box.w + by && point.y >= box.y - by && point.y <= box.y + box.h + by;

/**
 * Ids as a short list: runs of numbered ids are given as "ideas-1 to ideas-8".
 *
 * @param {string[]} ids
 * @param {number} [most] the most ids and runs listed; the rest are counted
 * @returns {string}
 */
export function listIds(ids, most = 10) {
  /** @type {Map<string, number[]>} */
  const stems = new Map();
  for (const id of ids) {
    const numbered = /^(.*?)(\d+)$/.exec(id);
    const stem = numbered ? numbered[1] : `${id}\n`;
    if (!stems.has(stem)) stems.set(stem, []);
    if (numbered) stems.get(stem).push(Number(numbered[2]));
  }
  /** @type {string[]} */
  const out = [];
  for (const [stem, numbers] of stems) {
    if (!numbers.length) {
      out.push(stem.slice(0, -1));
      continue;
    }
    numbers.sort((a, b) => a - b);
    for (let from = 0; from < numbers.length; ) {
      let to = from;
      while (to + 1 < numbers.length && numbers[to + 1] === numbers[to] + 1) to += 1;
      out.push(to > from ? `${stem}${numbers[from]} to ${stem}${numbers[to]}` : `${stem}${numbers[from]}`);
      from = to + 1;
    }
  }
  return out.length > most ? `${out.slice(0, most).join(", ")} and ${out.length - most} more` : out.join(", ");
}

// ---- a line's points ------------------------------------------------------------

/**
 * A line's points from its text, "x,y x,y …": whole numbers, kept on the board.
 *
 * @param {unknown} text
 * @returns {Point[]} none for text that is not points
 */
export function parse(text) {
  if (typeof text !== "string" || !POINTS.test(text)) return [];
  return text.split(" ").map((pair) => {
    const [x, y] = pair.split(",").map(Number);
    return { x: clamp(x, 0, SIZE.w), y: clamp(y, 0, SIZE.h) };
  });
}

/**
 * Points as a line's text: each a whole number, kept on the board.
 *
 * @param {Point[]} points
 * @returns {string}
 */
export function spell(points) {
  return points
    .filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y))
    .map((point) => `${clamp(Math.round(point.x), 0, SIZE.w)},${clamp(Math.round(point.y), 0, SIZE.h)}`)
    .join(" ");
}

/** How far a point lies from the stretch between two others. */
function apart(point, from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const long = dx * dx + dy * dy;
  const along = long ? clamp(((point.x - from.x) * dx + (point.y - from.y) * dy) / long, 0, 1) : 0;
  return Math.hypot(point.x - from.x - along * dx, point.y - from.y - along * dy);
}

/**
 * A stroke thinned, its two ends kept: by distance first (a point nearer than `within` board units to the
 * stretch between its two kept neighbours is left out), then by count, to at most `most`: of the points
 * kept, those that stood furthest off their stretch stay. A straight stroke is its two ends; a press that
 * went nowhere is one point.
 *
 * @param {Point[]} points
 * @param {{most?: number, within?: number}} [how]
 * @returns {Point[]}
 */
export function thin(points, { most = INK.points, within = INK.within } = {}) {
  if (points.length < 2) return [...points];
  const last = points.length - 1;
  /** How far off its stretch each kept point stood as it was kept; the two ends are kept whatever. @type {Map<number, number>} */
  const kept = new Map([[0, Infinity], [last, Infinity]]);
  /** The stretches still to be read, each between two kept points. @type {Array<[number, number]>} */
  const stretches = [[0, last]];
  while (stretches.length) {
    const [from, to] = stretches.pop();
    let furthest = -1;
    let off = 0;
    for (let at = from + 1; at < to; at += 1) {
      const distance = apart(points[at], points[from], points[to]);
      if (distance > off) {
        off = distance;
        furthest = at;
      }
    }
    if (furthest < 0 || off < within) continue;
    kept.set(furthest, off);
    stretches.push([from, furthest], [furthest, to]);
  }
  const room = Math.max(2, Math.floor(most));
  const chosen = [...kept.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, room).map(([at]) => at).sort((a, b) => a - b);
  const thinned = chosen.map((at) => points[at]);
  const [first, second] = thinned;
  if (thinned.length === 2 && Math.round(first.x) === Math.round(second.x) && Math.round(first.y) === Math.round(second.y)) return [first];
  return thinned;
}

/**
 * A line through points as a hand's line is drawn: one curve a stretch, from the point before to `to`, bent
 * by two handles (`a` and `b`, a cubic curve's own). It passes through every point. A thinned stroke keeps
 * the points where the hand's line turned: drawn straight from one to the next it would be a line of many
 * corners where the hand made a curve. A point where the line turns sharply is left a corner, and a stretch
 * with nothing to bend it has its handles on itself (`straight`).
 *
 * @param {Point[]} points
 * @returns {Array<{a: Point, b: Point, to: Point, straight: boolean}>} one fewer than the points
 */
export function curve(points) {
  const unit = (from, to) => {
    const long = Math.hypot(to.x - from.x, to.y - from.y);
    return long ? { x: (to.x - from.x) / long, y: (to.y - from.y) / long } : null;
  };
  const sharp = Math.cos((BEND.corner * Math.PI) / 180);
  /** The way the line runs through each point, where it bends there; null at a corner, at an end, and where it stands still. */
  const through = points.map((point, at) => {
    const before = at > 0 ? unit(points[at - 1], point) : null;
    const after = at + 1 < points.length ? unit(point, points[at + 1]) : null;
    if (!before || !after || before.x * after.x + before.y * after.y < sharp) return null;
    return unit({ x: 0, y: 0 }, { x: before.x + after.x, y: before.y + after.y });
  });
  return points.slice(1).map((to, at) => {
    const from = points[at];
    const along = unit(from, to);
    const reach = Math.min(Math.hypot(to.x - from.x, to.y - from.y) / 3, BEND.reach);
    const out = through[at] ?? along;
    const into = through[at + 1] ?? along;
    if (!along) return { a: { ...from }, b: { ...to }, to: { ...to }, straight: true };
    return {
      a: { x: from.x + out.x * reach, y: from.y + out.y * reach },
      b: { x: to.x - into.x * reach, y: to.y - into.y * reach },
      to: { ...to },
      straight: !through[at] && !through[at + 1],
    };
  });
}

// ---- where a thing in ink is drawn ------------------------------------------------

/** The box of what a ring goes round: an item that is no arrow, or a line of ink. Null when it is not there. */
function ringedBox(state, id) {
  const item = Object.hasOwn(state.items, id) ? state.items[id] : null;
  if (item) return item.kind === "arrow" ? null : { x: item.x, y: item.y, w: item.w, h: item.h };
  const line = lineOf(state, id);
  return line ? spanOf(parse(line.points)) : null;
}

/** A number from an id: the same wherever it is reckoned, so a ring is the same shape on every model. */
function seedOf(id) {
  let seed = 0;
  for (const letter of String(id)) seed = (seed * 31 + letter.codePointAt(0)) % 9973;
  // Two ids that differ in their last letter alone are far apart.
  return ((seed * 7919) % 9973) / 9973;
}

/** A ring round a box, as a hand draws one: clear of the box's sides by `INK.grow`, uneven, its end over its start. */
function ringRound(box, id) {
  const middle = middleOf(box);
  const wide = box.w / 2 + INK.grow;
  const tall = box.h / 2 + INK.grow;
  const sway = seedOf(id) * 2 * Math.PI;
  const squared = (n) => Math.sign(n) * Math.abs(n) ** (2 / RING.square);
  return Array.from({ length: RING.points }, (_, n) => {
    const share = n / (RING.points - 1);
    const turn = RING.from + share * RING.turns * 2 * Math.PI;
    const far = 1 + RING.sway * (Math.sin(3 * turn + sway) + 0.5 * Math.sin(5 * turn + 2 * sway)) + RING.drift * share;
    return { x: tenth(middle.x + wide * far * squared(Math.cos(turn))), y: tenth(middle.y + tall * far * squared(Math.sin(turn))) };
  });
}

/** Each line's points as they were last read from its text, and the box they lie in: a board's lines are read many times between two changes of them. */
/** @type {WeakMap<object, {text: string, points: readonly Point[], span: Box | null}>} */
const parsed = new WeakMap();

/** A line as it was read from its text, once for as long as the text stands: its own points, which are not to be changed, and their box. */
function lineRead(entry) {
  const known = parsed.get(entry);
  if (known && known.text === entry.points) return known;
  const points = Object.freeze(parse(entry.points));
  const read = { text: entry.points, points, span: points.length ? spanOf(points) : null };
  parsed.set(entry, read);
  return read;
}

/**
 * Where a thing in ink is drawn, as points along it: a line's own; a ring's round what it rings, uneven as a
 * hand's; a word's along the foot of its letters, from its first to its last.
 *
 * @param {Board} state
 * @param {Ink} entry
 * @returns {Point[] | null} null when what it is about is gone
 */
export function path(state, entry) {
  if (entry.points !== undefined) {
    const { points } = lineRead(entry);
    return points.length ? points : null;
  }
  if (entry.round !== undefined) {
    const about = ringedBox(state, entry.round);
    return about ? ringRound(about, entry.id) : null;
  }
  const letters = box(state, entry);
  if (!letters) return null;
  const foot = letters.y + LETTER.foot;
  return [{ x: letters.x, y: foot }, { x: letters.x + letters.w, y: foot }];
}

/**
 * A thing in ink's box on the board. A word's is where its letters stand: `INK.grow` to the right of its
 * line, level with whichever of the line's ends lies further right, or to the left of the line and level
 * with its other end where that would leave the board.
 *
 * @param {Board} state
 * @param {Ink} entry
 * @returns {Box | null} null when what it is about is gone
 */
export function box(state, entry) {
  if (entry.points === undefined && entry.round === undefined) {
    const line = lineOf(state, entry.beside);
    const points = line ? parse(line.points) : [];
    if (!points.length) return null;
    const span = spanOf(points);
    const [first, last] = [points[0], points[points.length - 1]];
    const [left, right] = first.x > last.x ? [last, first] : [first, last];
    const w = Math.max(1, String(entry.text ?? "").length) * LETTER.w;
    const fits = span.x + span.w + INK.grow + w <= SIZE.w;
    const x = fits ? span.x + span.w + INK.grow : span.x - INK.grow - w;
    const level = fits ? right.y : left.y;
    return { x: clamp(x, 0, SIZE.w - w), y: clamp(level - LETTER.h / 2, 0, SIZE.h - LETTER.h), w, h: LETTER.h };
  }
  const points = path(state, entry);
  return points ? spanOf(points) : null;
}

/**
 * A run of points as the line through them is drawn (`curve`): each bent stretch as `BEND.pieces` straight
 * pieces along its curve, a straight stretch as itself.
 */
function drawn(points) {
  const run = [points[0]];
  curve(points).forEach((part, at) => {
    const from = points[at];
    if (part.straight) {
      run.push(part.to);
      return;
    }
    for (let n = 1; n <= BEND.pieces; n += 1) {
      const t = n / BEND.pieces;
      const u = 1 - t;
      run.push({
        x: u * u * u * from.x + 3 * u * u * t * part.a.x + 3 * u * t * t * part.b.x + t * t * t * part.to.x,
        y: u * u * u * from.y + 3 * u * u * t * part.a.y + 3 * u * t * t * part.b.y + t * t * t * part.to.y,
      });
    }
  });
  return run;
}

/**
 * The point a share of the way along the line through a run of points, as that line is drawn, by length: its
 * first at none of the way, its last at all of it.
 */
function along(points, share) {
  if (share <= 0) return { ...points[0] };
  if (share >= 1) return { ...points[points.length - 1] };
  const run = drawn(points);
  let left = lengthOf(run) * share;
  for (let at = 1; at < run.length; at += 1) {
    const from = run[at - 1];
    const to = run[at];
    const step = Math.hypot(to.x - from.x, to.y - from.y);
    if (step > 0 && left <= step) return { x: from.x + ((to.x - from.x) * left) / step, y: from.y + ((to.y - from.y) * left) / step };
    left -= step;
  }
  return { ...points[points.length - 1] };
}

/**
 * Where a thing in ink's drawn end is, with `share` of it drawn: 0 is where it begins, 1 where it ends. A
 * line and a ring are measured along the line as it is drawn through their points (`curve`), so that the end
 * is where a share of the drawn line's own length ends.
 *
 * @param {Board} state
 * @param {Ink} entry
 * @param {number} share
 * @returns {Point | null} null when what it is about is gone
 */
export function end(state, entry, share) {
  const points = path(state, entry);
  if (!points) return null;
  return along(points, Number.isFinite(share) ? clamp(share, 0, 1) : 1);
}

/** Whether a thing in ink lies within `reach` board units of a point: of a line's or a ring's own path, of the box a word's letters stand in. */
function near(state, entry, point, reach) {
  if (entry.points === undefined && entry.round === undefined) {
    const letters = box(state, entry);
    return Boolean(letters) && holds(letters, point, reach);
  }
  // A line whose box the point is not within reach of has no part within reach of it.
  if (entry.points !== undefined && !(lineRead(entry).span && holds(lineRead(entry).span, point, reach))) return false;
  const points = path(state, entry);
  // A line of one point is a dot: `apart` reads it as a stretch of no length.
  return Boolean(points) && points.some((to, n) => apart(point, points[Math.max(0, n - 1)], to) <= reach);
}

/**
 * The front-most thing in ink within `reach` board units of a point: of a line's or a ring's own path, of
 * the box a word's letters stand in.
 *
 * @param {Board} state
 * @param {Point} point
 * @param {number} [reach]
 * @returns {Ink | null}
 */
export function inkAt(state, point, reach = 0) {
  const ink = state.ink ?? [];
  for (let at = ink.length - 1; at >= 0; at -= 1) if (near(state, ink[at], point, reach)) return ink[at];
  return null;
}

/** How far a thing in ink lies from a point: from a line's or a ring's own path, from the box a word's letters stand in. */
function gap(state, entry, point) {
  if (entry.points === undefined && entry.round === undefined) {
    const letters = box(state, entry);
    if (!letters) return Infinity;
    return Math.hypot(Math.max(letters.x - point.x, 0, point.x - letters.x - letters.w), Math.max(letters.y - point.y, 0, point.y - letters.y - letters.h));
  }
  const points = path(state, entry);
  return points ? Math.min(...points.map((to, n) => apart(point, points[Math.max(0, n - 1)], to))) : Infinity;
}

/**
 * The thing in ink nearest a point, within `reach` board units of it; of two as near, the one in front. What
 * a point marks: a point on a line is the line, though a ring that goes round the line passes within reach.
 *
 * @param {Board} state
 * @param {Point} point
 * @param {number} [reach]
 * @returns {Ink | null}
 */
export function inkNear(state, point, reach = 0) {
  const ink = state.ink ?? [];
  let nearest = null;
  let least = Infinity;
  for (let at = ink.length - 1; at >= 0; at -= 1) {
    if (!near(state, ink[at], point, reach)) continue;
    const far = gap(state, ink[at], point);
    if (far < least) [nearest, least] = [ink[at], far];
  }
  return nearest;
}

/**
 * Every thing in ink within `reach` board units of a point, the front-most first: what an eraser that
 * passes there rubs out.
 *
 * @param {Board} state
 * @param {Point} point
 * @param {number} [reach]
 * @returns {Ink[]}
 */
export function inksAt(state, point, reach = 0) {
  return (state.ink ?? []).filter((entry) => near(state, entry, point, reach)).reverse();
}

// ---- what a line does, and ink in words ------------------------------------------

/**
 * How many times a line, its two ends joined, goes round a point: none for a point the line does not go
 * round. A ring drawn twice round a thing goes round it twice, and a line drawn there and back along itself
 * goes round nothing.
 */
function turns(loop, point) {
  let count = 0;
  for (let at = 0; at < loop.length; at += 1) {
    const from = loop[at];
    const to = loop[(at + 1) % loop.length];
    const side = (to.x - from.x) * (point.y - from.y) - (point.x - from.x) * (to.y - from.y);
    if (from.y <= point.y) {
      if (to.y > point.y && side > 0) count += 1;
    } else if (to.y <= point.y && side < 0) count -= 1;
  }
  return count;
}

/**
 * Whether a line goes round a box: round its middle, and round at least three of the four places half way
 * from the middle to its corners. The line's own way is asked, not the box it lies in: a slanted ring round
 * two things does not go round a third that stands in the corner of its box, nor does a line struck through
 * a thing and back. A ring drawn close round several things may cut the outer corner of one at its edge: it
 * goes round that one still.
 */
function goesRound(loop, box) {
  const middle = middleOf(box);
  if (turns(loop, middle) === 0) return false;
  const [dx, dy] = [box.w / 4, box.h / 4];
  const quarters = [{ x: middle.x - dx, y: middle.y - dy }, { x: middle.x + dx, y: middle.y - dy }, { x: middle.x + dx, y: middle.y + dy }, { x: middle.x - dx, y: middle.y + dy }];
  return quarters.filter((point) => turns(loop, point) !== 0).length >= 3;
}

/** Everything a line can be about: each item that is no arrow, and each group's heading, in the band kept clear for it. */
function things(state) {
  /** @type {Array<{ref: string, box: Box, frame: boolean, heading: boolean}>} */
  const found = [];
  for (const id of state.order) {
    const item = state.items[id];
    if (item.kind === "arrow") continue;
    found.push({ ref: id, box: { x: item.x, y: item.y, w: item.w, h: item.h }, frame: item.kind === "frame", heading: false });
  }
  for (const [id, entry] of Object.entries(state.groups)) {
    if (!entry.title) continue;
    const members = state.order.map((member) => state.items[member]).filter((item) => item.group === id && item.kind !== "arrow");
    const group = entry.box ?? bounds(members);
    if (group) found.push({ ref: `group:${id}`, box: { x: group.x, y: group.y - TITLE, w: group.w, h: TITLE }, frame: false, heading: true });
  }
  return found;
}

/**
 * What a line of the person's does, read from where it lies now. In this order: a line that comes back to
 * its start is a ring round the items it goes round (a frame only when the whole of it lies in the line's
 * box, and then what lies in the frame goes without saying); a long low line just under things' lower edges,
 * along more than half of itself, lies under them; a line whose two ends lie in or near two different things
 * runs from one to the other; any other is at its region. A ring of ink is a ring round its thing.
 *
 * @param {Board} state
 * @param {Ink} entry
 * @returns {{what: "ring" | "under" | "from" | "at", refs: string[], region?: string}}
 *   `refs` are item ids, and `group:<id>` for a group's heading
 */
export function does(state, entry) {
  return read(state, entry, things(state));
}

/**
 * What a thing in ink does, among the things a line can be about: `does`, for whoever reads many lines of one board.
 *
 * @returns {{what: "ring" | "under" | "from" | "at", refs: string[], region?: string}}
 */
function read(state, entry, all) {
  if (entry.round !== undefined) return { what: "ring", refs: [entry.round] };
  const points = entry.points !== undefined ? parse(entry.points) : [];
  const span = points.length ? spanOf(points) : box(state, entry);
  if (!points.length) return { what: "at", refs: [], region: span ? regionOf(span) : "center" };
  const long = lengthOf(points);
  const first = points[0];
  const last = points[points.length - 1];
  const gap = Math.hypot(last.x - first.x, last.y - first.y);

  if (long > READ.ring && (gap <= INK.reach || gap < long * READ.back)) {
    const within = (thing) => thing.box.x >= span.x && thing.box.y >= span.y && thing.box.x + thing.box.w <= span.x + span.w && thing.box.y + thing.box.h <= span.y + span.h;
    const frames = all.filter((thing) => thing.frame && within(thing));
    const ringed = all.filter((thing) => !thing.heading && !thing.frame && goesRound(points, thing.box) && !frames.some((frame) => holds(frame.box, middleOf(thing.box))));
    if (frames.length + ringed.length) return { what: "ring", refs: [...frames, ...ringed].map((thing) => thing.ref) };
  }

  // A line under a thing is looked for before a line from one thing to another: a line drawn along a
  // heading has both its ends within reach of the notes below it.
  if (span.w > READ.long && span.h < span.w / READ.low) {
    /** How much of the line runs along under a thing. */
    const run = (thing) => Math.min(span.x + span.w, thing.box.x + thing.box.w) - Math.max(span.x, thing.box.x);
    const over = all.filter((thing) => {
      const foot = thing.box.y + thing.box.h;
      const [up, down] = thing.heading ? READ.heading : READ.under;
      if (span.y < foot - up || span.y > foot + down) return false;
      // It lies under a thing when it runs along more than half of the thing, or the thing over more than half of it.
      return run(thing) > thing.box.w / 2 || run(thing) > span.w / 2;
    });
    if (over.reduce((sum, thing) => sum + run(thing), 0) > span.w / 2) return { what: "under", refs: over.map((thing) => thing.ref) };
  }

  // Each end in or near a thing: the nearest there, the smallest of two as near, and a frame last, since
  // things lie in it.
  const away = (thing, point) => Math.hypot(Math.max(thing.box.x - point.x, 0, point.x - thing.box.x - thing.box.w), Math.max(thing.box.y - point.y, 0, point.y - thing.box.y - thing.box.h));
  const near = (point) =>
    all
      .filter((thing) => !thing.heading && holds(thing.box, point, INK.reach))
      .sort((a, b) => Number(a.frame) - Number(b.frame) || away(a, point) - away(b, point) || a.box.w * a.box.h - b.box.w * b.box.h)[0];
  const from = near(first);
  const to = near(last);
  if (from && to && from !== to) return { what: "from", refs: [from.ref, to.ref] };
  return { what: "at", refs: [], region: regionOf(span) };
}

/** Things a line is about, as a short list: items by their ids, a group's heading as that. */
function named(refs) {
  const items = refs.filter((ref) => !ref.startsWith("group:"));
  const headings = refs.filter((ref) => ref.startsWith("group:")).map((ref) => `the heading of ${ref.slice(6)}`);
  return [...headings, ...(items.length ? [listIds(items)] : [])].join(", ");
}

/** What a thing in ink does, in a few words, from what it was read to do: never its points. */
function doing(entry, reading) {
  if (entry.round !== undefined) return `a ring round ${entry.round}`;
  if (entry.points === undefined) return `"${entry.text}" beside ${entry.beside}`;
  if (reading.what === "ring") return `a ring round ${named(reading.refs)}`;
  if (reading.what === "under") return `under ${named(reading.refs)}`;
  if (reading.what === "from") return `from ${reading.refs[0]} to ${reading.refs[1]}`;
  return `at ${reading.region}`;
}

/**
 * How a thing in ink lies to what it is about, for telling the persona of a mark that was made on it: in
 * words, each thing by its id.
 *
 * @param {Board} state
 * @param {Ink} entry
 * @returns {string} "under steps-1 to steps-3", "round steps-2", "from a to b", "at the top left"
 */
export function about(state, entry) {
  if (entry.round !== undefined) return `round ${entry.round}`;
  if (entry.points === undefined) return `beside ${entry.beside}`;
  const reading = does(state, entry);
  if (reading.what === "at") return `at the ${String(reading.region).replace(/_/g, " ")}`;
  if (reading.what === "from") return `from ${reading.refs[0]} to ${reading.refs[1]}`;
  return `${reading.what === "ring" ? "round" : reading.what} ${named(reading.refs)}`;
}

/** A thing in ink in one line of words: its id, whose it is and what it does. */
const worded = (entry, reading) => `${entry.id} ink, ${entry.by === "user" ? "the user's" : "yours"}: ${doing(entry, reading)}`;

/**
 * A thing in ink in one line of words, for the outline: its id, whose it is and what it does.
 *
 * @param {Board} state
 * @param {Ink} entry
 * @returns {string} "ink-1 ink, the user's: under steps-1 to steps-3"
 */
export function told(state, entry) {
  return worded(entry, does(state, entry));
}

/**
 * How much ink there is, by whose it is.
 *
 * @param {Board} state
 * @returns {string} "1 the user's, 2 yours"; empty with no ink
 */
export function tally(state) {
  const ink = state.ink ?? [];
  const theirs = ink.filter((entry) => entry.by === "user").length;
  const hers = ink.length - theirs;
  return [theirs ? `${theirs} the user's` : "", hers ? `${hers} yours` : ""].filter(Boolean).join(", ");
}

/**
 * The person's lines that ring, underline and join nothing, told together: how many, where the most lie, and
 * their ids, each run of them as a span. Never the first to the last where a line between them is told by
 * itself: an id named here is one of these lines.
 */
function scattered(lines, readings) {
  /** @type {Map<string, number>} */
  const regions = new Map();
  for (const entry of lines) regions.set(readings.get(entry).region, (regions.get(readings.get(entry).region) ?? 0) + 1);
  const fullest = [...regions.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([region]) => region).join(" and ");
  const ids = listIds(lines.map((entry) => entry.id), 6);
  const count = `${lines.length} ${lines.length === 1 ? "line" : "lines"}`;
  return `ink, the user's: ${count}${regions.size > 2 ? " over the board, most" : ""} at ${fullest} (${ids})`;
}

/**
 * The ink's part of a snapshot, within `room` characters. A count line, always. Then a line for each thing
 * in ink that does something (a line of the person's that rings, lies under or joins; every ring and word),
 * newest first, while the room lasts; one line for all of the person's lines that do none of these; and,
 * where some had no room, a line that says how many. With `every`, each thing in ink has a line of its own.
 *
 * @param {Board} state
 * @param {number} room
 * @param {{every?: boolean}} [how]
 * @returns {string} empty with no ink
 */
export function inkPart(state, room, { every = false } = {}) {
  const ink = state.ink ?? [];
  if (!ink.length) return "";
  const lines = [`ink: ${tally(state)}`];
  // Each thing is read once, against one list of what a line can be about.
  const all = things(state);
  const readings = new Map(ink.map((entry) => [entry, read(state, entry, all)]));
  const idle = every ? [] : ink.filter((entry) => entry.by === "user" && entry.points !== undefined && readings.get(entry).what === "at");
  const each = ink.filter((entry) => !idle.includes(entry)).reverse().map((entry) => worded(entry, readings.get(entry)));
  const rest = idle.length ? scattered(idle, readings) : "";
  // A read of the ink alone lists each thing a line: at an outline's size some two dozen of them, at a full
  // read's over a hundred. So the line that sends her there says which read.
  const more = (count) => (every ? `… ${count} more in ink not shown.` : `… ${count} more in ink: canvas_read with target ink and detail full lists them.`);
  /** What a line takes of the room: itself and the break before it. */
  const size = (line) => (line ? line.length + 1 : 0);
  let left = room - lines[0].length;
  let shown = each.reduce((sum, line) => sum + size(line), 0) + size(rest) <= left ? each.length : 0;
  // Where not all of it fits, a line is told only while the line for the rest, and the one that counts what
  // is left out, still fit after it.
  for (; shown < each.length; shown += 1) {
    const after = each.length - shown - 1;
    if (size(each[shown]) + size(rest) + (after ? size(more(after)) : 0) > left) break;
    left -= size(each[shown]);
  }
  lines.push(...each.slice(0, shown));
  left = room - lines.join("\n").length;
  let untold = each.length - shown;
  if (rest && size(rest) + (untold ? size(more(untold)) : 0) <= left) {
    lines.push(rest);
    left -= size(rest);
  } else untold += idle.length;
  if (untold && size(more(untold)) <= left) lines.push(more(untold));
  return lines.join("\n");
}
