/**
 * How a mark of the vanishing pen is read: its strokes, in the surface's own
 * pixels, to the place it was drawn round, under, or from and to. The shape
 * of the mark says where to look; the instrument's view says what stands
 * there (`at` and `over`: `locate` turned round). Arithmetic only: no DOM.
 */

/** @typedef {import("../instruments/contract.js").Ref} Ref */
/** @typedef {{x: number, y: number}} Point */
/** @typedef {{x: number, y: number, w: number, h: number}} Box */

/**
 * What a mark is, by its strokes: a dot, a ring, a line under a thing, any other one line, or several strokes.
 * @typedef {"dot" | "ring" | "under" | "line" | "several"} Shape
 */

/**
 * What a mark is read against: an instrument's view, or the desk's own asking of the view in front. A view
 * that has neither answers for no place.
 * @typedef {object} Places
 * @property {(point: Point) => Ref | null} [at] the place under a point
 * @property {(box: Box) => Ref | null} [over] what a box holds, as one ref
 * @property {(ref: Ref) => Box | null} [locate] a place's own box, in the pixels the other two answer in
 * @property {(ref: Ref, also: Ref) => Ref | null} [between] the one place a flat line over two places lies under,
 *   where the two are the ends of one run (cells of one row); null for any other two
 */

/** The measures a mark is read by: pixels of the surface, or a share of the mark's own size. One object, to tune by hand. */
export const READ = Object.freeze({
  /** A mark smaller than this both ways is a dot. */
  small: 12,
  /** A stroke that ends within this share of its own length from where it began is a ring. */
  closes: 0.25,
  /** However short the stroke, an end this near its start closes it. */
  least: 16,
  /** A stroke no higher than this share of its width lies under a thing. */
  flat: 0.2,
  /** However narrow the stroke, one no higher than this is flat. */
  low: 10,
  /** How far above a flat stroke the thing it lies under is looked for. */
  lift: 6,
  /** A hand draws a ring wider than what it is drawn round: its box is drawn in by this much on every side before it is read. */
  inset: 12,
  /** Never by more than this share of the ring's shorter side: drawn in by a share of each side, anything wide or long loses its ends. */
  share: 0.15,
  /** A ring that stands further off a thing than this on a side says nothing, by that side, of how loose it is; and no ring is read as looser. */
  loose: 48,
  /** A side drawn in further is taken when it misses the ring's own looseness by less than this share of what it missed it by before. */
  nearer: 0.4,
  /** And when what the box then holds reaches along at least this share of it. */
  fills: 0.5,
  /** No side is drawn in further that is not this much nearer the thing than the ring is loose: less is a hand's unevenness, and nothing that thin is read. */
  thin: 8,
});

/** How far in from each end of a flat stroke the two things it may lie under are looked for. */
const ENDS = 4;

/**
 * A hand draws a line under a thing some way below it. Where nothing at all stands `READ.lift` above the line,
 * what the line lies under is looked for further up, a lift at a time, this many times in all.
 */
const REACH = 4;

/**
 * A ring as a hand draws one: begun at its upper left (`from`, in radians), taken once round and a little
 * past where it began (`turns`), and wider by then (`wider`, a share of its size), so that its end lies
 * beside its start and not on it. It begins as far inside the oval as it ends outside it, and however large
 * the ring it is never wider by more than `most` pixels: what a ring is read as goes by its box.
 */
const ROUND = Object.freeze({ from: -2.4, turns: 1.08, wider: 0.04, most: 6 });

/**
 * A mark's strokes as they can be read: each stroke's points that are places, and no stroke without one. A
 * list that holds no list is one stroke given bare.
 *
 * @param {unknown} given
 * @returns {Point[][]}
 */
function drawn(given) {
  const list = Array.isArray(given) ? given : [];
  const strokes = list.length && !list.some(Array.isArray) ? [list] : list;
  return strokes
    .map((stroke) => (Array.isArray(stroke) ? stroke.filter((point) => point && Number.isFinite(point.x) && Number.isFinite(point.y)) : []))
    .filter((stroke) => stroke.length > 0);
}

/** The box round some points, however many. @param {Point[]} points @returns {Box} */
function boxOf(points) {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const point of points) {
    left = Math.min(left, point.x);
    top = Math.min(top, point.y);
    right = Math.max(right, point.x);
    bottom = Math.max(bottom, point.y);
  }
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** @param {Box} box @returns {Point} */
const middleOf = (box) => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 });

/**
 * How far a ring's box stands off a thing's box on each side: less than nothing on a side the thing reaches
 * out of.
 *
 * @param {Box} ring
 * @param {Box} thing
 * @returns {{left: number, top: number, right: number, bottom: number}}
 */
const offOf = (ring, thing) => ({ left: thing.x - ring.x, top: thing.y - ring.y, right: ring.x + ring.w - thing.x - thing.w, bottom: ring.y + ring.h - thing.y - thing.h });

/** Whether a box is one: four numbers, and a size that is not less than nothing. @param {unknown} box @returns {box is Box} */
const isBox = (box) => Boolean(box) && [box.x, box.y, box.w, box.h].every(Number.isFinite) && box.w >= 0 && box.h >= 0;

/**
 * The one thing a loose ring is round, where that is less than all its box holds. A hand's ring stands about as
 * far off a thing above and below as at its ends: one that stands 25 pixels off a row at both ends and has the
 * rows above and below it just inside its upper and lower edge was drawn round the one row.
 *
 * So the box is tried drawn in further, above and below first and then at its ends: on both sides or on one, by
 * as much as the ring stands off the thing on a side of the other pair, and never past the thing's own middle.
 * What it then holds is taken instead when it is a part of the thing that reaches along the box (`READ.fills`),
 * and every side that moved now stands as far off the part as the ring is loose, to within `READ.nearer` of
 * what it missed that by before. Of several, the one that moved both sides, and then the nearest.
 *
 * A ring drawn tight has nothing to draw its box in by and is read as before, and so is a ring on a view that
 * cannot say where a place is. A ring looser at its ends than above and below is taken at its word: three rows
 * ringed twice as loose at the ends as above and below are read as the middle one.
 *
 * @param {Box} box the ring's own box
 * @param {number} by what a ring's box is drawn in by, at the least
 * @param {Ref} held what the box holds, drawn in by that
 * @param {{over: (box: Box) => Ref | null, locate: (ref: Ref) => Box | null}} places
 * @returns {Ref}
 */
function snug(box, by, held, places) {
  let ref = held;
  for (const upright of [true, false]) {
    const about = places.locate(ref);
    if (!about) break;
    const off = offOf(box, about);
    const [first, second, half] = upright ? ["top", "bottom", about.h / 2] : ["left", "right", about.w / 2];
    /** @type {{ref: Ref, moved: number, missed: number} | null} */
    let best = null;
    for (const loose of upright ? [off.left, off.right] : [off.top, off.bottom]) {
      // A side the ring is tight on, or so far off that it is round something else there, says nothing.
      if (!(loose > by && loose <= READ.loose)) continue;
      // A side is drawn in further only where the ring is nearer the thing than it is loose by more than a hand's
      // own unevenness, and nearer it than the first drawing-in: a side the ring clears by as much as that holds
      // what lies inside it, however its ends bulge (an oval that goes round a block is wider at its ends).
      const [may, mayToo] = [loose - off[first] > READ.thin && off[first] < by, loose - off[second] > READ.thin && off[second] < by];
      // Both sides, the first alone, the second alone.
      for (const [one, other] of [[true, true], [true, false], [false, true]]) {
        if ((one && !may) || (other && !mayToo)) continue;
        /** How far a side is drawn in: by the ring's looseness where it is drawn in further, short of the thing's middle. */
        const drawn = (own, further) => (further ? Math.max(by, Math.min(loose, own + half - 1)) : by);
        const [near, far] = [drawn(off[first], one), drawn(off[second], other)];
        const tried = upright ? { x: box.x + by, y: box.y + near, w: box.w - 2 * by, h: box.h - near - far } : { x: box.x + near, y: box.y + by, w: box.w - near - far, h: box.h - 2 * by };
        if (!(tried.w > 0 && tried.h > 0)) continue;
        const part = places.over(tried);
        if (!part || part === ref) continue;
        const its = places.locate(part);
        // A part of the thing: what lies beside it, or round it, is another thing.
        if (!its || its.x < about.x - 1 || its.y < about.y - 1 || its.x + its.w > about.x + about.w + 1 || its.y + its.h > about.y + about.h + 1) continue;
        // It reaches along the box that holds it. The place at a box's middle, which a view answers for a box that
        // holds nothing, does not: a row drawn in to nothing is not the cell at its middle.
        const [from, to] = upright ? [Math.max(its.x, tried.x), Math.min(its.x + its.w, tried.x + tried.w)] : [Math.max(its.y, tried.y), Math.min(its.y + its.h, tried.y + tried.h)];
        if (to - from < READ.fills * (upright ? tried.w : tried.h)) continue;
        const fit = offOf(box, its);
        const moved = [first, second].filter((side) => Math.abs(fit[side] - off[side]) > 0.5);
        if (!moved.length || !moved.every((side) => fit[side] <= READ.loose && Math.abs(fit[side] - loose) < READ.nearer * Math.abs(off[side] - loose))) continue;
        const missed = Math.max(...moved.map((side) => Math.abs(fit[side] - loose)));
        if (!best || moved.length > best.moved || (moved.length === best.moved && missed < best.missed)) best = { ref: part, moved: moved.length, missed };
      }
    }
    if (best) ref = best.ref;
  }
  return ref;
}

/** How long a stroke is, along its way. @param {Point[]} stroke */
const lengthOf = (stroke) => stroke.slice(1).reduce((sum, point, at) => sum + Math.hypot(point.x - stroke[at].x, point.y - stroke[at].y), 0);

/**
 * What a mark is, by its strokes alone. Several strokes are no shape of their own: a word, a cross, a tick
 * with a tail. One stroke is a dot when it is small, a ring when it comes back to where it began, a line
 * under a thing when it is flat, and otherwise a line from one place to another.
 *
 * @param {Point[][] | Point[]} strokes in the order they were drawn; one stroke may be given bare
 * @returns {Shape | null} null for a mark with no point
 */
export function shape(strokes) {
  const all = drawn(strokes);
  if (!all.length) return null;
  if (all.length > 1) return "several";
  const [stroke] = all;
  const box = boxOf(stroke);
  if (box.w < READ.small && box.h < READ.small) return "dot";
  const first = stroke[0];
  const last = stroke[stroke.length - 1];
  if (Math.hypot(last.x - first.x, last.y - first.y) <= Math.max(READ.least, READ.closes * lengthOf(stroke))) return "ring";
  return box.h <= Math.max(READ.low, READ.flat * box.w) ? "under" : "line";
}

/**
 * Reads a mark: the place it was made on, and a second place where it joins two.
 *
 * - A dot, or several strokes: what stands at their middle.
 * - A ring: what its box holds, the box first drawn in on every side by the lesser of `READ.inset` pixels and
 *   `READ.share` of its shorter side; where that holds nothing, what stands at its middle. Where the view can
 *   say where a place is (`locate`), a ring that stands well off what its box holds at its ends, and hardly
 *   off it above and below, is read as the part of it that it stands evenly off: a loose ring is as loose
 *   above and below as at its ends.
 * - A line under a thing: what stands `READ.lift` pixels above it, and where nothing at all stands there (over
 *   neither end nor the middle), what stands further up, within `REACH` lifts. Each end is asked where that
 *   end is, so a flat line drawn from one thing across to another, its ends at two heights, is the two: two
 *   different places over its two ends are both read, in the order it was drawn, unless the view takes the
 *   two as the ends of one run (a line under cells of one row is those cells: `between`). With a place over
 *   one end only, that place: the line began or ended beside it. Otherwise the place over its middle (above
 *   the line's upper edge), or over an end, or what the line itself lies on.
 * - Any other one stroke: the two places its ends lie on, in the order it was drawn, or the one, or what
 *   stands at its middle.
 *
 * @param {Point[][] | Point[]} strokes in the pixels `places` answers in, in the order they were drawn
 * @param {Places | null | undefined} places
 * @returns {{ref: Ref, also?: Ref} | null} null for a mark on no place
 */
export function readMark(strokes, places) {
  const all = drawn(strokes);
  const kind = shape(all);
  if (!kind) return null;
  /** What the view answers is a place only when it is a name. */
  const named = (ref) => (typeof ref === "string" && ref ? ref : null);
  const at = (point) => (typeof places?.at === "function" ? named(places.at(point)) : null);
  const over = (box) => (typeof places?.over === "function" ? named(places.over(box)) : null);
  const locate = (ref) => {
    const own = typeof places?.locate === "function" ? places.locate(ref) : null;
    return isBox(own) ? own : null;
  };
  const between = (ref, also) => (typeof places?.between === "function" ? named(places.between(ref, also)) : null);
  const one = (ref) => (ref ? { ref } : null);
  const two = (ref, also) => (ref && also && ref !== also ? { ref, also } : null);

  const box = boxOf(all.flat());
  const middle = middleOf(box);
  if (kind === "dot" || kind === "several") return one(at(middle));
  if (kind === "ring") {
    const by = Math.min(READ.inset, READ.share * Math.min(box.w, box.h));
    const held = over({ x: box.x + by, y: box.y + by, w: box.w - 2 * by, h: box.h - 2 * by });
    // A view that could not say what the box holds is not asked what a smaller one does.
    return one(held ? snug(box, by, held, { over, locate }) : at(middle));
  }
  const [stroke] = all;
  const first = stroke[0];
  const last = stroke[stroke.length - 1];
  if (kind === "under") {
    /** The line's upper edge near one of its ends: the height of that end, whatever tick the pen left there. */
    const edge = (near) => stroke.reduce((top, point) => (near(point) ? Math.min(top, point.y) : top), Infinity);
    const [onLeft, onRight] = [edge((point) => point.x <= box.x + 2 * ENDS), edge((point) => point.x >= box.x + box.w - 2 * ENDS)];
    // What stands over its two ends and over its middle, one lift above the line. Only where nothing at all
    // stands there are the three asked for further up, a lift at a time: where anything does, the line is read
    // at that height and no higher.
    let [from, to, above] = [null, null, null];
    for (let lifts = 1; lifts <= REACH && !(from || to || above); lifts += 1) {
      const up = lifts * READ.lift;
      const left = at({ x: box.x + ENDS, y: onLeft - up });
      const right = at({ x: box.x + box.w - ENDS, y: onRight - up });
      [from, to] = first.x <= last.x ? [left, right] : [right, left];
      above = at({ x: middle.x, y: box.y - up });
    }
    // Under a run of things the view names as one (cells of one row), the line is the run and not its two ends.
    const run = from && to && from !== to ? between(from, to) : null;
    if (run) return one(run);
    // A place over one end and none over the other: the line began or ended beside that place.
    if (Boolean(from) !== Boolean(to)) return one(from ?? to);
    return two(from, to) ?? one(above ?? from ?? to ?? at(middle));
  }
  const from = at(first);
  const to = at(last);
  return two(from, to) ?? one(from ?? to ?? at(middle));
}

/**
 * The points of a ring round a box, for a mark a script makes: an oval that passes `pad` pixels outside the
 * box at its four sides, drawn as a hand draws one, ending a little past its start. `shape()` reads it as a
 * ring, and `readMark()` of a place's own box, ringed so, reads that place.
 *
 * @param {Box} box
 * @param {number} [pad] how far outside the box the ring passes, at its sides
 * @param {number} [n] how many points: a ring round something large wants more than a small one
 * @returns {Point[]}
 */
export function ringRound(box, pad = 10, n = 28) {
  const count = Math.max(8, Math.round(Number(n)) || 0);
  const middle = middleOf(box);
  const across = box.w / 2 + pad;
  const down = box.h / 2 + pad;
  const wider = (radius) => Math.min(radius * ROUND.wider, ROUND.most);
  return Array.from({ length: count }, (_, at) => {
    const gone = at / (count - 1);
    const turn = ROUND.from + gone * ROUND.turns * 2 * Math.PI;
    const out = gone - 0.5;
    return { x: middle.x + (across + wider(across) * out) * Math.cos(turn), y: middle.y + (down + wider(down) * out) * Math.sin(turn) };
  });
}
