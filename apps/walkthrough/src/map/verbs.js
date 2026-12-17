/**
 * Where the map's verbs stand.
 *
 * A verb stands on its own link: over the line where the link runs straight
 * across, on an upright stretch of it, or over a level one, under it or on
 * it, on one line of words or two. A place is clear when its plate is
 * inside the picture, on no part, on no area's edge or name and on no other
 * link's line. A verb with a clear place that no other verb has taken shows
 * at rest.
 *
 * A verb that is brought forward (its part is pointed at, or its link is
 * picked or in play) is read with its own link, or it is not on the map. It
 * stands on a stretch that is its link's alone: over it, under it, hard
 * beside it, or with the line under its middle, on three lines of words at
 * most. No other link's line lies under its plate, but one that crosses the
 * verb's own line there, from one side of the plate to the other; so it
 * hides no other link's bend or head. It is on no part, on no part's
 * badges and on no area's name, and wholly inside an area or wholly outside
 * it. The verbs brought forward together are placed together, as many of
 * them as have such a place clear of the others; one with none is left out.
 *
 * On a line two links share, one each way, a verb's place says which way
 * along the stretch it stands on its own link leads, and its plate has room
 * for the arrow that says so.
 *
 * Nothing here knows about the page: a picture and a way to measure text go
 * in, and plain numbers come out.
 */
import { BADGE_RUN, meet } from "./routes.js";
import { FACE, broken } from "./text.js";

/** A plate's padding on each side, and the height of a line of its words. */
const PADDING = 4;
const LINE = 16;
/** How far a plate stands from the line it is over, under or beside. */
const OFF = 3;
/** The room two verbs keep between their plates. */
const APART = 4;
/** How far apart two places of one stretch are, at the least. */
const STEP = 12;
/** What makes a bound one that may not be taken itself. */
const NUDGE = 0.01;
/** The room a head keeps at the end of a stretch. */
const HEAD = 8;
/** The most lines a verb takes at rest, and brought forward. */
const LINES_CLEAR = 2;
const LINES_MOST = 3;
/** The most places kept for a verb brought forward. */
const PLACES_MOST = 40;
/** The room an arrow takes in a plate, beside the words: a glyph of the verb's 12px type, and the gap between the two. */
const ARROW = 16;
/**
 * What a place costs a verb brought forward, in lines of its words: for hiding its own line where it could
 * stand over it, for standing beside its link and not on it, and for each line that crosses its own under its
 * plate.
 */
const ONTO = 0.5;
const ASIDE = 1.5;
const CROSSED = 1;
/**
 * What a place costs among the verbs brought forward together, over its rank among its link's places: for
 * each verb at rest that gives way to it. And what leaving a verb out costs: more than any place.
 */
const GIVES = 30;
const OUT = 10000;
/** How many placings are tried to stand the verbs brought forward clear of one another. */
const TRIES = 8000;

/**
 * @typedef {{x: number, y: number}} Point
 * @typedef {{x: number, y: number, width: number, height: number}} Rect
 * @typedef {Point & {anchor: "on"|"above", ground: "area"|"board", max?: number, width: number, height: number,
 *   toward?: "left"|"right"|"up"|"down", badged?: true}} Spot a place for a verb: `x` is its middle; with
 *   `anchor: "on"` its plate is centred on `y`, and with `"above"` its foot stands on `y`. `ground` is what it
 *   stands on, `max` the widest its plate may run before its words take another line, and `width` and `height`
 *   the plate it takes. `toward` is set for a link that shares its line with the link that comes back: the way
 *   along the stretch the verb stands on that leads to its own head; the plate's width counts 16px for the
 *   arrow that says so, beside the words. `badged` marks a place at rest that lies where a walkthrough's
 *   badges stand on a part's corner
 * @typedef {{p: Point, q: Point, last: boolean}} Run a straight stretch of a link, from `p` to `q`; `last`
 *   says it is the one that reaches the part
 * @typedef {import("./routes.js").Standing} Standing
 */

/**
 * The box a verb's plate takes at a spot.
 *
 * @param {Spot} spot
 * @returns {Rect}
 */
export const plateOf = (spot) => ({ x: spot.x - spot.width / 2, y: spot.anchor === "above" ? spot.y - spot.height : spot.y - spot.height / 2, width: spot.width, height: spot.height });

/** Whether a straight stretch from `p` to `q` runs through a box, or within `by` of it. */
const through = (p, q, box, by = 0) => Math.min(p.x, q.x) < box.x + box.width + by && Math.max(p.x, q.x) > box.x - by && Math.min(p.y, q.y) < box.y + box.height + by && Math.max(p.y, q.y) > box.y - by;

/**
 * The plates a verb's words can take: on one line, and on each number of lines up to `most`, as narrow as
 * that many lines let them be, each with `beside` more for what stands beside the words.
 *
 * A plate is as wide as its words are in their heaviest weight, and is drawn that wide in either: in the
 * lighter one a single line of words stands about the plate's middle, and words on several lines may come
 * to fill fewer of them, about the plate's middle too. A plate whose words fill the same lines in both
 * weights is `steady`.
 *
 * @returns {{width: number, height: number, lines: number, max?: number, steady: boolean}[]} the fewest
 *   lines first
 */
function plates(label, measure, most, beside) {
  const words = Math.ceil(measure(label, FACE.verb));
  const found = [{ width: words + 2 * PADDING + beside, height: LINE + 2 * PADDING, lines: 1, steady: true }];
  const longest = Math.max(...label.split(" ").map((word) => Math.ceil(measure(word, FACE.verb))));
  for (let lines = 2; lines <= most && label.includes(" "); lines++) {
    let room = Math.max(longest, Math.ceil(words / lines));
    while (broken(label, room, measure, FACE.verb).lines > lines) room += 4;
    const taken = broken(label, room, measure, FACE.verb);
    // Two pixels to spare, so that the page breaks the words where this did.
    const width = Math.ceil(taken.width) + 2 * PADDING + 2 + beside;
    if (taken.lines < 2 || width >= found[found.length - 1].width) continue;
    const steady = broken(label, Math.ceil(taken.width) + 2, measure, FACE.said).lines === taken.lines;
    found.push({ width, height: taken.lines * LINE + 2 * PADDING, lines: taken.lines, max: width, steady });
  }
  return found;
}

/**
 * The middles from `first` to `last` that keep clear of every bar, as stretches of whole numbers. A bar is the
 * middles that may not be taken: every one between its two numbers, and neither of the two.
 *
 * @param {number} first
 * @param {number} last
 * @param {[number, number][]} bars
 * @returns {[number, number][]} each opening, from its first whole number to its last
 */
function openings(first, last, bars) {
  const found = [];
  let at = Math.ceil(first);
  for (const [lo, hi] of [...bars].sort((a, b) => a[0] - b[0])) {
    const end = Math.min(Math.floor(lo), Math.floor(last));
    if (end >= at) found.push([at, end]);
    at = Math.max(at, Math.ceil(hi));
  }
  if (Math.floor(last) >= at) found.push([at, Math.floor(last)]);
  return found;
}

/**
 * The places to try in some openings: in each the one nearest `middle`, its two ends, where two plates of
 * one stretch stand end to end, and halfway to an end that is far off. The nearest to the middle come first.
 *
 * @param {[number, number][]} open
 * @param {number} middle
 * @returns {number[]}
 */
function tries(open, middle) {
  const found = [];
  for (const [lo, hi] of open) {
    const near = Math.min(Math.max(middle, lo), hi);
    found.push(near);
    for (const end of [lo, hi]) {
      if (Math.abs(end - near) >= STEP) found.push(end);
      if (Math.abs(end - near) >= 4 * STEP) found.push(Math.round((end + near) / 2));
    }
  }
  return found.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle));
}

/**
 * The places a link's verb could stand, the best first, all of them on stretches that are the link's alone,
 * inside the picture, on no part and no area's name, and wholly inside an area or outside it. On a link that
 * runs straight across: over the line. Otherwise on an upright stretch of its own, the last one first, then
 * over a level one or under it, and then on it.
 *
 * `spots` are the places at rest: clear of every other link too, on two lines of words at most. `over` are
 * the places of a verb brought forward: those that are on no part's badges, and with them three lines of
 * words, and hard beside an upright stretch; where the verb's own line runs under the plate's middle, a line
 * that crosses it there may lie under the plate too, from one side of it to the other. The ones that hide the
 * least come first.
 *
 * @param {Standing} made the picture's parts and areas, with each area's `name` box
 * @param {Map<number, {points: Point[], runs: Run[], twin: number|null}>} routes
 * @param {number} index the link's place in `made.links`
 * @param {(text: string, font: string) => number} measure
 * @param {number|null} twin the place in `made.links` of the link that shares its line, if one does
 * @returns {{spots: Spot[], over: Spot[]}}
 */
export function placesFor(made, routes, index, measure, twin = null) {
  const { points, runs } = routes.get(index);
  const parts = [...made.parts.values()];
  // Where a walkthrough's badges stand: on a part's upper left corner, half outside the card.
  const badges = parts.map((part) => ({ x: part.x - BADGE_RUN.left, y: part.y - BADGE_RUN.over, width: BADGE_RUN.left + Math.min(BADGE_RUN.right, part.width), height: 2 * BADGE_RUN.over }));
  const sizes = plates(made.links[index].label, measure, LINES_MOST, twin === null ? 0 : ARROW);
  const ground = (x, y) => (made.areas.some((area) => x > area.x && x < area.x + area.width && y > area.y && y < area.y + area.height) ? "area" : "board");
  /** The way along a stretch that leads to the link's head: said only where the line is another link's too. */
  const toward = (run) => (twin === null ? {} : { toward: run.q.x > run.p.x ? "right" : run.q.x < run.p.x ? "left" : run.q.y > run.p.y ? "down" : "up" });
  const spot = (x, y, anchor, plate, run) => ({ x, y, anchor, ground: ground(x, anchor === "above" ? y - plate.height / 2 : y), ...(plate.max ? { max: plate.max } : {}), width: plate.width, height: plate.height, ...toward(run) });
  /** Whether a plate may stand somewhere at all: inside the picture, on no part and on no area's name. */
  const fits = (box) => box.x >= 0 && box.y >= 0 && box.x + box.width <= made.width && box.y + box.height <= made.height && !parts.some((part) => meet(box, part, 2)) && !made.areas.some((area) => meet(box, area.name, 4));
  const onEdge = (box) => made.areas.some((area) => meet(box, area, 2) && !(box.x > area.x + 2 && box.y > area.y + 2 && box.x + box.width < area.x + area.width - 2 && box.y + box.height < area.y + area.height - 2));
  // The other links' stretches, each with the room a head needs at an end: where the link reaches its part,
  // and where it leaves one too when its line is another link's back to front.
  const others = [];
  for (const [other, route] of routes) {
    if (other === index || other === twin) continue;
    for (let k = 1; k < route.points.length; k++) others.push({ p: route.points[k - 1], q: route.points[k], heads: [k === 1 && route.twin !== null ? HEAD : 0, k === route.points.length - 1 ? HEAD : 0] });
  }
  /**
   * What the other links do under a box. `level` says how the verb's own line runs under the plate's middle
   * (`null` where it does not): a line that crosses it there comes in at one side of the plate and leaves at
   * the other, with room for its head beyond.
   *
   * @returns {number} how many lines cross under the box, or -1 where a line lies under it that does not cross
   */
  const under = (box, level) => {
    let crossed = 0;
    for (const { p, q, heads } of others) {
      if (!through(p, q, box, 1)) continue;
      const upright = p.x === q.x;
      if (level === null || upright !== level) return -1;
      const [from, to] = upright ? [box.y, box.y + box.height] : [box.x, box.x + box.width];
      const [start, end] = upright ? [p.y, q.y] : [p.x, q.x];
      const [lo, hi, before, after] = start < end ? [start, end, heads[0], heads[1]] : [end, start, heads[1], heads[0]];
      if (lo > from - 1 - before || hi < to + 1 + after) return -1;
      crossed += 1;
    }
    return crossed;
  };
  /** A box's sides the way a plate slides and the other way: from where to where, twice. */
  const sides = (box, across) => (across ? [box.x, box.x + box.width, box.y, box.y + box.height] : [box.y, box.y + box.height, box.x, box.x + box.width]);
  /**
   * The middles at which a plate that slides along a stretch would lie on something it may not: a part, an
   * area's name, an area's edge, or another link's line that does not cross under it; and the middles at
   * which it would lie on a part's badges.
   *
   * @param {boolean} across whether the plate slides across the picture, or down it
   * @param {number} size how long the plate is that way
   * @param {[number, number]} room what it takes the other way, from where to where
   * @param {boolean|null} level how the link's own line runs under the plate's middle, where it does
   * @returns {{bars: [number, number][], badged: [number, number][]}}
   */
  const barred = (across, size, [from, to], level) => {
    const half = size / 2;
    const [bars, badged] = [[], []];
    const block = (box, by, list) => {
      const [a0, a1, b0, b1] = sides(box, across);
      if (from < b1 + by && b0 - by < to) list.push([a0 - by - half, a1 + by + half]);
    };
    for (const part of parts) block(part, 2, bars);
    for (const badge of badges) block(badge, 0, badged);
    for (const area of made.areas) {
      block(area.name, 4, bars);
      const [a0, a1, b0, b1] = sides(area, across);
      if (!(from < b1 + 2 && b0 - 2 < to)) continue;
      // Wholly inside the area the other way, a plate may not lie across either end of it; else nowhere along it.
      if (from > b0 + 2 && to < b1 - 2) bars.push([a0 - 2 - half, a0 + 2 + half + NUDGE], [a1 - 2 - half - NUDGE, a1 + 2 + half]);
      else bars.push([a0 - 2 - half, a1 + 2 + half]);
    }
    for (const { p, q, heads } of others) {
      const upright = p.x === q.x;
      const [a0, a1, b0, b1] = sides({ x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), width: Math.abs(q.x - p.x), height: Math.abs(q.y - p.y) }, across);
      if (!(from < b1 + 1 && b0 - 1 < to)) continue;
      if (level !== null && upright === level) {
        const [before, after] = (upright ? p.y < q.y : p.x < q.x) ? heads : [heads[1], heads[0]];
        if (b0 <= from - 1 - before && b1 >= to + 1 + after) continue;
      }
      bars.push([a0 - 1 - half, a1 + 1 + half]);
    }
    return { bars, badged };
  };
  const length = (run) => Math.abs(run.q.x - run.p.x) + Math.abs(run.q.y - run.p.y);
  const [first, end] = [points[0], points[points.length - 1]];
  const straight = points.length === 2 && first.y === end.y;
  // The later of two links that share a line stands under it where the earlier stands over it.
  const later = twin !== null && twin < index;

  const upright = runs.filter((run) => run.p.x === run.q.x).reverse();
  const flat = straight ? [{ p: first, q: end, last: true }] : runs.filter((run) => run.p.y === run.q.y).sort((p, q) => length(q) - length(p));
  /** The room a head keeps at each end of a stretch: where it reaches the part, and where it leaves one on a line with two heads. */
  const heads = (run) => [twin !== null && run.p.x === first.x && run.p.y === first.y ? HEAD : 0, run.last ? HEAD : 0];
  const [clear, fit] = [[], []];
  /**
   * Takes a place where a plate can stand: among the places at rest where nothing lies under it, and among the
   * places of a verb brought forward where what lies under it only crosses. `more` is what the place costs
   * over its lines of words, and `level` how the link's own line runs under its middle.
   */
  const weigh = (one, plate, more, level) => {
    const box = plateOf(one);
    if (!fits(box) || onEdge(box)) return;
    const crossed = under(box, level);
    if (crossed < 0) return;
    const badged = badges.some((badge) => meet(box, badge));
    if (more < ASIDE && crossed === 0 && plate.lines <= LINES_CLEAR) clear.push(badged ? { ...one, badged } : one);
    if (!badged) fit.push({ one, cost: plate.lines + more + crossed * CROSSED });
  };
  /**
   * Tries a plate along one stretch: everywhere it can stand, a few places.
   *
   * @param {Run} run
   * @param {{width: number, height: number, lines: number}} plate
   * @param {object} how
   * @param {[number, number]} how.room what the plate takes across the way it slides, from where to where
   * @param {[number, number]} how.keep the room it keeps from each end of the stretch
   * @param {(at: number) => Spot} how.place the spot with its middle at `at` along the stretch
   * @param {number} how.more what such a place costs over its lines of words
   * @param {boolean|null} [how.level] how the link's own line runs under the plate's middle, where it does
   */
  const slide = (run, plate, { room, keep, place, more, level = null }) => {
    const across = run.p.y === run.q.y;
    const size = across ? plate.width : plate.height;
    const [from, to] = across ? [run.p.x, run.q.x] : [run.p.y, run.q.y];
    const [lo, hi, before, after] = from < to ? [from, to, keep[0], keep[1]] : [to, from, keep[1], keep[0]];
    const [least, most] = [Math.max(lo + before, 0) + size / 2, Math.min(hi - after, across ? made.width : made.height) - size / 2];
    if (least > most) return;
    const middle = Math.round((lo + hi) / 2);
    const { bars, badged } = barred(across, size, room, level);
    // A place at rest may lie where the badges go, and one brought forward may not: both are looked for.
    const resting = more < ASIDE && plate.lines <= LINES_CLEAR ? tries(openings(least, most, bars), middle) : [];
    const forward = tries(openings(least, most, [...bars, ...badged]), middle);
    const all = [...new Set([...forward, ...resting])].sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle));
    for (const at of all) weigh(place(at), plate, more, level);
  };
  for (const plate of sizes) {
    const [wide, tall] = [plate.width, plate.height];
    const over = (run) => ({ room: [run.p.y - OFF - tall, run.p.y - OFF], keep: straight ? [0, 0] : [12, 12], place: (at) => spot(at, run.p.y - OFF, "above", plate, run), more: 0 });
    const below = (run) => ({ room: [run.p.y + OFF, run.p.y + OFF + tall], keep: straight ? [0, 0] : [12, 12], place: (at) => spot(at, run.p.y + OFF + tall / 2, "on", plate, run), more: 0 });
    // The earlier of two links that share a line stands over it first, and the later under it. Under a line a
    // plate stands by its middle: only one whose words fill the same lines in either weight.
    const [near, far] = later ? [below, over] : [over, below];
    const steady = (side) => side === over || plate.steady;
    if (straight && steady(near)) slide(flat[0], plate, near(flat[0]));
    // On an upright stretch the line runs under the plate's middle.
    for (const run of upright) slide(run, plate, { room: [run.p.x - wide / 2, run.p.x + wide / 2], keep: heads(run).map((head) => head + 3), place: (at) => spot(run.p.x, at, "on", plate, run), more: 0, level: false });
    if (!straight && steady(near)) for (const run of flat) slide(run, plate, near(run));
    if (steady(far)) for (const run of flat) slide(run, plate, far(run));
    // On a level stretch, the line under the plate's middle: the words stand between the two parts, where a
    // plate over the line or under it would reach further into what is around them.
    for (const run of flat) slide(run, plate, { room: [run.p.y - tall / 2, run.p.y + tall / 2], keep: heads(run).map((head) => Math.max(head, 3)), place: (at) => spot(at, run.p.y, "on", plate, run), more: ONTO, level: true });
    // Beside an upright stretch: the earlier of two links that share a line to its left first, the later to
    // its right. The plate stands hard by the line and never on it, whichever weight its words are drawn in.
    for (const run of upright) {
      for (const side of later ? [1, -1] : [-1, 1]) {
        const x = run.p.x + side * Math.ceil(OFF + wide / 2);
        slide(run, plate, { room: [x - wide / 2, x + wide / 2], keep: [2, 2], place: (at) => spot(x, at, "on", plate, run), more: ASIDE });
      }
    }
  }
  // The ones that hide the least first: a line that crosses under the plate counts as one more line of words.
  fit.sort((a, b) => a.cost - b.cost);
  return { spots: clear, over: fit.slice(0, PLACES_MOST).map((kept) => kept.one) };
}

/**
 * Gives each link its verb's place at rest: the first of its clear places that no other verb has taken. The
 * links with the fewest places choose first, so as many verbs show as the picture has room for.
 *
 * @param {{index: number, spots: Spot[], verb: Spot|null}[]} ways
 */
export function rested(ways) {
  const taken = [];
  for (const way of [...ways].sort((a, b) => a.spots.length - b.spots.length || a.index - b.index)) {
    const spot = way.spots.find((one) => !taken.some((box) => meet(plateOf(one), box, APART)));
    if (!spot) continue;
    way.verb = spot;
    taken.push(plateOf(spot));
  }
}

/**
 * A place for each of some links, no two plates on one another, at the least price found in `TRIES` tries.
 * A link is left out only where every one of its places lies on a place another link needs, and that costs
 * more than any place: as many links are placed as can be, and then each as cheaply as that allows. The link
 * with the fewest places left chooses next, and a place taken strikes the places it lies on from the others.
 *
 * @param {{spot: Spot, price: number}[][]} choices each link's places, the cheapest first
 * @returns {(Spot|null)[]} a place for each link, or `null` for a link that is left out
 */
function chosen(choices) {
  const boxes = choices.map((all) => all.map((one) => plateOf(one.spot)));
  // By link: -1 while it is undecided, -2 once it is left out, and otherwise which of its places it takes.
  const picked = choices.map(() => -1);
  let [best, least, left] = [picked.map(() => -2), choices.length * OUT + 1, TRIES];
  const place = (open, price) => {
    if (left-- <= 0) return;
    // The least the links still to place can cost, and the one of them with the fewest places left.
    let [bound, next] = [price, -1];
    for (let k = 0; k < open.length; k++) {
      if (picked[k] !== -1) continue;
      bound += open[k].length === 0 ? OUT : choices[k][open[k][0]].price;
      if (next === -1 || open[k].length < open[next].length) next = k;
    }
    if (bound >= least) return;
    if (next === -1) {
      [best, least] = [[...picked], price];
      return;
    }
    for (const value of open[next]) {
      const box = boxes[next][value];
      picked[next] = value;
      place(open.map((all, k) => (k === next || picked[k] !== -1 ? all : all.filter((other) => !meet(box, boxes[k][other], APART)))), price + choices[next][value].price);
      picked[next] = -1;
      if (left <= 0) return;
    }
    picked[next] = -2;
    place(open, price + OUT);
    picked[next] = -1;
  };
  place(choices.map((all) => all.map((one, value) => value)), 0);
  return best.map((value, k) => (value < 0 ? null : choices[k][value].spot));
}

/**
 * Which verbs show, and where each stands. The ones with a place at rest show there. A link that is asked
 * for (the link in play) shows where its words are clear of those, one of `longest` on its longest stretch
 * first; it is placed before the links that must show and keeps its place among them, so the verb of the
 * link in play does not move when a part is pointed at.
 *
 * A link that must show is one brought forward: the links of the part that is picked, under the pointer or
 * holds the keyboard's focus, the picked link, and the link in play. Its verb takes a place where it is read
 * with its own link (`placesFor`), the place it rests in first; a verb at rest in its way gives way to it. The
 * verbs that must show keep clear of one another and of the link in play's, so one with no such place left is
 * not in what comes back: the picture does not say it, and the card under the map does.
 *
 * @param {import("./areas.js").Picture} made a picture, as `areas` gives it
 * @param {object} [say]
 * @param {boolean} [say.rest] whether the verbs with a place at rest show
 * @param {number[]} [say.asked] the links asked for, the first to be placed first
 * @param {Set<number>} [say.longest] of those, the ones that try their longest stretch first
 * @param {number[]} [say.must] the links brought forward
 * @returns {Map<number, Spot>} by the link's place in the map's links
 */
export function verbsShown(made, { rest = true, asked = [], longest = new Set(), must = [] } = {}) {
  const shown = new Map();
  let taken = [];
  const take = (index, spot, firm) => {
    shown.set(index, spot);
    taken.push({ index, box: plateOf(spot), firm });
  };
  const hits = (spot, held) => meet(plateOf(spot), held.box, APART);
  const free = (spot) => !taken.some((held) => hits(spot, held));
  /** Whether a place lies on a verb that holds its place. */
  const kept = (spot) => taken.some((one) => one.firm && hits(spot, one));
  /** A verb takes a place for good: the verbs at rest that it lies on give way to it. */
  const stand = (index, spot) => {
    for (const one of taken) if (!one.firm && hits(spot, one)) shown.delete(one.index);
    taken = taken.filter((one) => one.firm || !hits(spot, one));
    take(index, spot, true);
  };
  const wayOf = (index) => made.links.find((one) => one.index === index);
  /** A link's places brought forward: where it rests first, then its clear places, then the rest of them. */
  const placesOf = (way, clear) => {
    const all = [...clear.filter((one) => !one.badged), ...way.over.filter((one) => !way.spots.includes(one))];
    return rest && way.verb && !way.verb.badged ? [way.verb, ...all.filter((one) => one !== way.verb)] : all;
  };
  if (rest) for (const way of made.links) if (way.verb && !must.includes(way.index)) take(way.index, way.verb, false);

  for (const index of asked) {
    const way = wayOf(index);
    if (!way || shown.has(index)) continue;
    const order = longest.has(index) ? [...way.spots].sort((p, q) => reachOf(way, q) - reachOf(way, p)) : way.spots;
    // One that rests stays where it rests. Brought forward as well, it keeps off the badges and takes, where
    // it has no clear place, the first of its others that no verb holds.
    const forward = must.includes(index);
    const clear = (forward ? placesOf(way, order).filter((one) => way.spots.includes(one)) : rest && way.verb ? [way.verb, ...order] : order).find(free);
    const spot = clear ?? (forward ? placesOf(way, order).find((one) => !kept(one)) : undefined);
    if (spot) stand(index, spot);
  }

  const firm = must.filter((index) => !shown.has(index)).map(wayOf).filter(Boolean);
  const priced = firm.map((way) =>
    placesOf(way, way.spots)
      .filter((one) => !kept(one))
      .map((spot, rank) => ({ spot, price: GIVES * taken.filter((one) => !one.firm && hits(spot, one)).length + rank }))
      .sort((a, b) => a.price - b.price),
  );
  chosen(priced).forEach((spot, nth) => spot && stand(firm[nth].index, spot));
  return shown;
}

/** How long the stretch a spot stands on is. */
function reachOf(way, spot) {
  const plate = plateOf(spot);
  const [x, y] = [plate.x + plate.width / 2, plate.y + plate.height / 2];
  let most = 0;
  for (let k = 0; k + 1 < way.points.length; k++) {
    const [p, q] = [way.points[k], way.points[k + 1]];
    const holds = p.x === q.x ? Math.abs(p.x - x) <= 1 && y >= Math.min(p.y, q.y) && y <= Math.max(p.y, q.y) : x >= Math.min(p.x, q.x) && x <= Math.max(p.x, q.x) && Math.abs(p.y - y) <= plate.height / 2 + OFF + 1;
    if (holds) most = Math.max(most, Math.abs(q.x - p.x) + Math.abs(q.y - p.y));
  }
  return most;
}
