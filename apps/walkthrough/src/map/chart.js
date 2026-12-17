/**
 * A walkthrough's stops as a chart, placed: a card for every stop, running
 * down the board in the order control reaches them; a thread for every move
 * from one stop to another; the condition each way is taken on, in words;
 * and, over the first stop in each part the walkthrough enters, that part's
 * name.
 *
 * The cards stand in ranks, one under another, placed by `layout`. Where the
 * code decides, the ways stand side by side in lanes of one width. A thread
 * has right angles only and runs in the discs' column of the cards it joins:
 * straight down where the two are in line, and otherwise along a bar, under
 * the card it leaves where the way parts there and over the card it reaches
 * where ways meet. A way that passes over a rank never runs behind a card:
 * it takes the lane `layout` keeps for it beside the cards it passes.
 *
 * Words are never cut. A condition is given the lines its words need, and
 * the cards under it stand lower by that much; a file's lines that do not
 * fit are left out whole.
 *
 * Nothing here knows about the page: a width and a way to measure words go
 * in, and places come out as plain numbers. The same input gives the same
 * output.
 */
import { lineRange } from "../code.js";
import { PR } from "../pr/words.js";
import { entersOf, fileLabels, flowOf, placesOf } from "./flow.js";
import { layout } from "./layout.js";

/**
 * The faces the chart's words are set in, as it names them to `measure`: a CSS font whose family is the
 * generic one of the face, `sans-serif` for the page's own and `monospace` for the code's.
 */
export const FACES = Object.freeze({ name: "500 13px sans-serif", words: "400 12px sans-serif", code: "400 12px monospace" });

/** Under this width a board is narrow: a chart keeps less margin on it, and its cards have two rows. */
export const NARROW = 600;

/**
 * How wide a chart may be on a board before it is wider than the board: the board less its margins, 64px, or
 * 32px on a narrow one.
 *
 * @param {number} width the board's width
 * @param {boolean} [narrow] whether the board is a narrow one, where its width does not say
 * @returns {number}
 */
export const roomOf = (width, narrow = width < NARROW) => width - (narrow ? 32 : 64);

/** The widest and the narrowest a lane may be. Under the narrowest, the chart is wider than the board. */
const LANE_MAX = 440;
const LANE_MIN = 150;
/** The room a way that passes a rank is counted to take beside the cards there. */
const PASS = 24;
/** A card's height with its words on one row, and on two. */
const CARD = { 1: 44, 2: 56 };
/** How far in from a card's left edge its disc's column is: where a thread meets the card. */
const COLUMN = 21;
/** How far to the right of a thread the words beside it start, and how far short of the card's right edge they end. */
const BESIDE = 14;
const INSET = 9;
/** What a card holds beside its name and where it is, on one row and on two: its edges, its padding, its disc and the gaps. */
const ONE_ROW = 72;
const TWO_ROWS = 58;
/** How far a bar stands under the card a way leaves, and over the card it reaches with its words. */
const BAR = 10;
/** How far apart two drops into one card stand along its head. */
const DROP = 16;
/** A line of words over a card, the room over each condition, and how far into that room its words start. */
const LINE = 16;
const OVER = 6;
const LEAD = 4;
/** The row over a card for the part it enters, and how far over the card its words start. */
const ENTER = 22;
const ENTER_UP = 20;
/** How wide a condition is out past its lane, how far from the lane it starts, and how far under the bar. */
const OUT = 130;
const OUT_GAP = 10;
const OUT_DOWN = 8;
/** How much of a column is kept back when lines are counted, so a line is never counted shorter than it is drawn. */
const SLACK = 4;
/** The room kept after each of two conditions that share a line. */
const SHARE = 16;
/** What a caps label adds to each of its letters (`--tracking-caps` on 12px). */
const TRACKING = 0.72;

/**
 * @typedef {{x: number, y: number}} Point
 * @typedef {{stop: number, x: number, y: number, width: number, height: number, rows: 1|2, where: string, cut: boolean}} Card
 *   a stop's card, by the stop's number from 1: its top left corner and size, whether its name stands over
 *   where it is (`rows` 2) or beside it, where it is in words ("desk.js · lines 200–212", "desk.js", "On
 *   the map", "On an earlier map"), and whether its name is longer than the two lines the card has for it
 * @typedef {{from: number, to: number, points: Point[]}} Thread a move from one stop to another, by their
 *   numbers: from the foot of the card it leaves to the head of the card it reaches, right angles only
 * @typedef {{from: number, to: number, text: string, x: number, y: number, width: number, lines: number,
 *   side: "drop"|"lane"|"out", align: "start"|"end"}} When the condition of a move, in a box `width` wide
 *   and `lines` lines of 16px tall: beside the move's drop into the card it reaches (`drop`), beside the lane
 *   it takes past a rank, over the cards there (`lane`), or out past that lane (`out`). `align` says which
 *   end of the box its words keep to
 * @typedef {{stop: number, x: number, y: number, width: number, lines: number, part: string}} Enter
 *   the words over the first stop in a part: the part's name, in a box `width` wide and `lines` lines tall
 */

/** How many lines of a column `text` takes, broken at its spaces; a word wider than the column is broken too. */
function linesOf(text, column, wide) {
  let lines = 1;
  let filled = 0;
  const space = wide(" ");
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const width = wide(word);
    if (filled > 0 && filled + space + width <= column) {
      filled += space + width;
      continue;
    }
    if (filled > 0) lines += 1;
    // A word too long for a line runs on to the next ones.
    lines += Math.max(0, Math.ceil(width / column) - 1);
    filled = width > column ? width % column || column : width;
  }
  return lines;
}

/** A thread's points with no stretch of no length and no point in the middle of a straight run. */
function tidy(points) {
  const out = [];
  for (const point of points) {
    const last = out[out.length - 1];
    if (last && last.x === point.x && last.y === point.y) continue;
    const before = out[out.length - 2];
    if (before && ((before.x === last.x && last.x === point.x) || (before.y === last.y && last.y === point.y))) out.pop();
    out.push(point);
  }
  return out;
}

/** Where a route of the layout stands across the chart at the height `y`. */
function crossing(points, y) {
  for (let i = 1; i < points.length; i += 1) {
    const [p, q] = [points[i - 1], points[i]];
    if (p.y !== q.y && y >= Math.min(p.y, q.y) && y <= Math.max(p.y, q.y)) return Math.round(p.x + ((q.x - p.x) * (y - p.y)) / (q.y - p.y));
  }
  return Math.round(points[points.length - 1].x);
}

/**
 * What of a walkthrough's chart depends on no size: its moves, the rank each stop stands in, and what the
 * map says of each stop.
 *
 * @param {import("./flow.js").Stop[]} list
 * @param {object|null} map the map in force
 */
function read(list, map) {
  const { links: moves } = flowOf(list);
  const ids = list.map((_, i) => String(i + 1));
  const arcs = moves.map((move) => ({ from: String(move.from), to: String(move.to) }));
  /** The stops placed by `layout`, each `size` wide and as tall as `heights` says, running down. */
  const placed = (size, heights, gap) => layout({ nodes: ids.map((id, i) => ({ id, width: size, height: heights[i] })), links: arcs, direction: "down", gap });
  // Which rank a stop stands in depends on what leads to it alone, so any size finds it.
  const rank = placed(LANE_MIN, list.map(() => CARD[1]), { rank: 20, node: 16 }).nodes.map((node) => node.rank);
  const ranks = Math.max(...rank) + 1;
  const places = placesOf(list, map);
  const parts = new Map((Array.isArray(map?.parts) ? map.parts : []).filter((part) => typeof part?.id === "string").map((part) => [part.id, part]));
  return {
    moves,
    placed,
    rank,
    ranks,
    /** The stops of rank `r`, each by its place in the list. */
    inRank: (r) => rank.flatMap((one, i) => (one === r ? [i] : [])),
    /** Whether a move passes over a rank on its way. */
    passes: (move) => rank[move.to - 1] - rank[move.from - 1] > 1,
    /** How many ways pass rank `r` on their way to a later one. */
    passing: (r) => moves.filter((move) => rank[move.from - 1] < r && rank[move.to - 1] > r).length,
    into: (number) => moves.filter((move) => move.to === number),
    outOf: (number) => moves.filter((move) => move.from === number),
    files: fileLabels(list),
    /** Whether a stop on the map names a part the map in force lacks. */
    lacking: (i) => parts.size > 0 && places[i] === null,
    /** The name of the part each stop enters, or `null` for a stop that enters none. */
    entering: entersOf(list, map).map((enters, i) => (enters && parts.get(places[i])?.name ? String(parts.get(places[i]).name) : null)),
  };
}

/**
 * The whole chart, for lanes of one width.
 *
 * @param {import("./flow.js").Stop[]} list
 * @param {ReturnType<typeof read>} plan
 * @param {object} size
 * @param {number} size.lane how wide a lane is
 * @param {number} size.between the gap between two lanes
 * @param {number} size.room how wide the whole may be before it is wider than the board
 * @param {boolean} size.narrow whether the board is under 600px
 * @param {(text: string, font: string) => number} wide a text's width in whole pixels
 */
function drawn(list, plan, { lane, between, room, narrow }, wide) {
  const { moves, rank, ranks, inRank, passes, into, outOf } = plan;

  // ───────────── the words on each card ─────────────

  /**
   * Where a stop is, the fullest way of saying it first: the file's name gives way before the word for its
   * lines does, so a line's number is never said bare, and the name alone is said where even those do not fit.
   */
  const said = list.map((stop, i) => {
    // The last stop of a walk of a pull request's change is on no map: it says how much was not walked.
    if (stop?.kind === "close") return [{ text: stop.notWalked ? PR.notWalked(stop.notWalked.left) : "", font: FACES.words }];
    if (typeof stop?.path !== "string") return [{ text: plan.lacking(i) ? "On an earlier map" : "On the map", font: FACES.words }];
    const numbered = Number.isInteger(stop.start) && Number.isInteger(stop.end);
    const file = plan.files[i];
    const forms = numbered ? [`${file} · ${lineRange(stop.start, stop.end)}`, lineRange(stop.start, stop.end), file] : [file];
    return forms.map((text) => ({ text, font: FACES.code }));
  });
  // A chart's cards are of one height: one row where every card's name and the whole of where it is fit side by side.
  const rows = !narrow && list.every((stop, i) => wide(String(stop?.label ?? ""), FACES.name) + wide(said[i][0].text, said[i][0].font) + ONE_ROW <= lane) ? 1 : 2;
  const where = said.map((forms) => (rows === 1 ? forms[0] : (forms.find((form) => wide(form.text, form.font) + TWO_ROWS <= lane) ?? forms[forms.length - 1])).text);
  // A name on two rows has two lines: one that needs more ends in an ellipsis.
  const cut = list.map((stop) => rows === 2 && linesOf(String(stop?.label ?? ""), lane - TWO_ROWS, (word) => wide(word, FACES.name)) > 2);
  const tall = CARD[rows];

  // ───────────── the words over each card ─────────────

  /** The conditions that stand beside their own drops into each card: those of the ways from the rank before. */
  const drops = list.map((_, i) => into(i + 1).filter((move) => move.when !== null && !passes(move)));
  /** How wide the words over a card may be: from beside its last drop to just short of its right edge. */
  const column = (i) => lane - COLUMN - BESIDE - INSET - DROP * Math.max(0, drops[i].length - 1);
  const linesIn = (text, across) => linesOf(text, Math.max(LINE, across - SLACK), (word) => wide(word, FACES.words));
  const caps = (text) => wide(text.toUpperCase(), FACES.words) + Math.ceil(text.length * TRACKING);
  /** The part each stop enters, with the lines its name takes: a name too long for one line has a second. */
  const entering = plan.entering.map((name, i) => (name === null ? null : { name, lines: caps(name) <= column(i) ? 1 : 2 }));
  const blockOf = (lines) => OVER + LINE * lines;
  const own = drops.map((mine, i) => mine.map((move) => ({ move, lines: linesIn(move.when, column(i)) })));
  /** The conditions written over each card for ways that pass its rank, beside their lanes. */
  const passed = list.map(() => []);
  const enterOf = (i) => (entering[i] ? ENTER + LINE * (entering[i].lines - 1) : 0);
  const overCard = (i) => enterOf(i) + own[i].reduce((sum, one) => sum + blockOf(one.lines), 0) + passed[i].reduce((sum, one) => sum + (one.shared ? 0 : blockOf(one.lines)), 0);

  // A gap that holds a fork's bar and a meeting's bar keeps the two apart.
  const forks = (r) => inRank(r).some((i) => outOf(i + 1).length > 1);
  const meets = (r) => inRank(r).some((i) => into(i + 1).length > 1);
  const gap = { rank: Array.from({ length: ranks - 1 }, (_, r) => forks(r) && meets(r + 1)).some(Boolean) ? 32 : 20, node: between };

  /** Every card placed, for the words now over each, and where each passing way stands in the ranks it passes. */
  function seated() {
    // Every card of a rank stands as far under the rank's top as the one with the most words over it.
    const over = Array.from({ length: ranks }, (_, r) => Math.max(...inRank(r).map(overCard)));
    const made = plan.placed(lane, list.map((_, i) => tall + over[rank[i]]), gap);
    const cards = made.nodes.map((node, i) => {
      const [x, top] = [Math.round(node.x), Math.round(node.y)];
      return { x, top, y: top + over[rank[i]], bottom: top + over[rank[i]] + tall, thread: x + COLUMN };
    });
    const top = (r) => cards[inRank(r)[0]].top;
    const bottom = (r) => cards[inRank(r)[0]].bottom;
    const lanes = moves.map((move, k) => {
      if (!passes(move)) return [];
      return Array.from({ length: rank[move.to - 1] - rank[move.from - 1] - 1 }, (_, n) => {
        const r = rank[move.from - 1] + 1 + n;
        return crossing(made.links[k].points, (top(r) + bottom(r)) / 2);
      });
    });
    /** The lanes that pass rank `r`, but for the way `but`. */
    const lanesIn = (r, but = -1) => moves.flatMap((move, k) => (k !== but && passes(move) && rank[move.from - 1] < r && rank[move.to - 1] > r ? [lanes[k][r - rank[move.from - 1] - 1]] : []));
    return { cards, lanes, lanesIn, top, bottom };
  }

  // ───────────── a condition beside a lane: out past it, or over the cards ─────────────

  const first = seated();
  let [left, right] = [Math.min(...first.cards.map((card) => card.x), ...first.lanes.flat()), Math.max(...first.cards.map((card) => card.x + lane), ...first.lanes.flat())];
  /** The ways whose conditions stand out past their lanes, each with the side its lane is on. */
  const outs = new Map();
  moves.forEach((move, k) => {
    if (!passes(move) || move.when === null) return;
    const r = rank[move.from - 1] + 1;
    const x = first.lanes[k][0];
    // Out past its lane, where nothing of the ranks around stands beyond it and the board has the room.
    const around = [r - 1, r, r + 1].filter((one) => one < ranks).flatMap((one) => inRank(one).map((i) => first.cards[i]));
    const others = first.lanesIn(r, k);
    const reach = OUT_GAP + OUT;
    if (around.every((card) => card.x + lane <= x) && others.every((other) => other < x) && Math.max(right, x + reach) - left <= room) {
      right = Math.max(right, x + reach);
      return void outs.set(k, "end");
    }
    if (around.every((card) => card.x >= x) && others.every((other) => other > x) && right - Math.min(left, x - reach) <= room) {
      left = Math.min(left, x - reach);
      return void outs.set(k, "start");
    }
    // Over the card nearest the lane on its leading side, its words ending at the lane; with no card there,
    // over the first one after it, beside that card's own thread.
    const row = inRank(r).map((i) => ({ i, card: first.cards[i] })).sort((a, b) => a.card.x - b.card.x);
    const before = row.filter(({ card }) => card.x + lane <= x).pop();
    const writer = (before ?? row[0]).i;
    const lines = linesIn(move.when, column(writer));
    // A card's own condition and a passing way's stand on one line where both fit there, each by its own drop.
    const shared =
      Boolean(before) && passed[writer].length === 0 && own[writer].length === 1 && own[writer][0].lines === 1 && lines === 1 && wide(own[writer][0].move.when, FACES.words) + wide(move.when, FACES.words) + 2 * SHARE <= column(writer);
    passed[writer].push({ k, lines, shared, align: before ? "end" : "start" });
  });

  // ───────────── the threads ─────────────

  const { cards, lanes, lanesIn, top, bottom } = passed.some((some) => some.length > 0) ? seated() : first;
  /** Where each move meets the head of the card it reaches: two ways that each have a condition stand apart. */
  const head = moves.map((move) => {
    const mine = [...drops[move.to - 1]].sort((a, b) => cards[a.from - 1].thread - cards[b.from - 1].thread || a.from - b.from);
    return cards[move.to - 1].thread + DROP * Math.max(0, mine.indexOf(move));
  });
  const threads = moves.map((move, k) => {
    const [a, b] = [cards[move.from - 1], cards[move.to - 1]];
    const points = [{ x: a.thread, y: a.bottom }];
    if (passes(move)) {
      // Round the cards it passes: out along the bar under the card it leaves, down its lane, in along the bar
      // over the card it reaches.
      let x = lanes[k][0];
      points.push({ x: a.thread, y: a.bottom + BAR }, { x, y: a.bottom + BAR });
      lanes[k].slice(1).forEach((next, n) => {
        if (next === x) return;
        const r = rank[move.from - 1] + 1 + n;
        const y = Math.round((bottom(r) + top(r + 1)) / 2);
        points.push({ x, y }, { x: next, y });
        x = next;
      });
      points.push({ x, y: b.top - BAR }, { x: head[k], y: b.top - BAR });
    } else if (a.thread !== head[k]) {
      // Where the way parts, the ways share one bar under the card they leave; where they meet, one over the
      // card they reach.
      const bar = outOf(move.from).length > 1 ? a.bottom + BAR : b.top - BAR;
      points.push({ x: a.thread, y: bar }, { x: head[k], y: bar });
    }
    points.push({ x: head[k], y: b.y });
    return { from: move.from, to: move.to, points: tidy(points) };
  });

  // ───────────── the words, placed ─────────────

  const whens = [];
  const enters = [];
  list.forEach((_, i) => {
    const card = cards[i];
    // Every word over a card starts beside its last drop, so no drop runs through one.
    const x = card.thread + BESIDE + DROP * Math.max(0, drops[i].length - 1);
    const entered = entering[i];
    if (entered) enters.push({ stop: i + 1, x, y: card.y - ENTER_UP - LINE * (entered.lines - 1), width: column(i), lines: entered.lines, part: entered.name });
    // From the top down: the passing ways' conditions, the card's own, and just over the card the part it enters.
    let y = card.y - overCard(i);
    // A card's own condition that shares its line with a passing way's keeps the room its words take, and
    // the passing way's has the rest of the line.
    const sharing = passed[i].some((one) => one.shared) ? wide(own[i][0].move.when, FACES.words) + SHARE : 0;
    for (const one of passed[i]) {
      const move = moves[one.k];
      // Its words end short of the nearest lane after the card, so no lane runs through them.
      const end = Math.min(...lanesIn(rank[i]).filter((other) => other >= card.x + lane), lanes[one.k][0]) - OUT_GAP;
      // The shared line is the card's own condition's: the last before the part's name.
      const line = one.shared ? card.y - enterOf(i) - blockOf(1) : y;
      const from = one.shared ? x + sharing : x;
      whens.push({ from: move.from, to: move.to, text: move.when, x: from, y: line + LEAD, width: one.align === "end" ? end - from : column(i), lines: one.lines, side: "lane", align: one.align });
      if (!one.shared) y += blockOf(one.lines);
    }
    for (const one of own[i]) {
      whens.push({ from: one.move.from, to: one.move.to, text: one.move.when, x, y: y + LEAD, width: sharing || column(i), lines: one.lines, side: "drop", align: "start" });
      y += blockOf(one.lines);
    }
  });
  for (const [k, side] of outs) {
    const move = moves[k];
    const x = lanes[k][0];
    // Its words keep to the lane: they start at it on its far side, and end at it on its near one.
    whens.push({
      from: move.from,
      to: move.to,
      text: move.when,
      x: side === "end" ? x + OUT_GAP : x - OUT_GAP - OUT,
      y: cards[move.from - 1].bottom + BAR + OUT_DOWN,
      width: OUT,
      lines: linesIn(move.when, OUT),
      side: "out",
      align: side === "end" ? "start" : "end",
    });
  }
  whens.sort((a, b) => a.to - b.to || a.from - b.from);

  // ───────────── the whole, from 0, 0 ─────────────

  const xs = [...cards.flatMap((card) => [card.x, card.x + lane]), ...threads.flatMap((thread) => thread.points.map((point) => point.x)), ...whens.flatMap((when) => [when.x, when.x + when.width])];
  const ys = [...cards.map((card) => card.bottom), ...whens.map((when) => when.y + LINE * when.lines)];
  const [dx, dy] = [-Math.min(...xs), -Math.min(...cards.map((card) => card.top))];
  const moved = (box) => ({ ...box, x: box.x + dx, y: box.y + dy });
  return {
    cards: cards.map((card, i) => ({ stop: i + 1, x: card.x + dx, y: card.y + dy, width: lane, height: tall, rows, where: where[i], cut: cut[i] })),
    threads: threads.map((thread) => ({ ...thread, points: thread.points.map(moved) })),
    whens: whens.map(moved),
    enters: enters.map(moved),
    width: Math.max(...xs) + dx,
    height: Math.max(...ys) + dy,
  };
}

/**
 * Places a walkthrough's stops as a chart.
 *
 * A lane is the board less its margins (64px; 32px under 600px) and less 24px for each way that passes the
 * widest rank, shared by the cards that stand side by side there: 440px at most and 150px at least. Where
 * lanes of 150px do not fit the board, the chart is wider than it.
 *
 * @param {object} given
 * @param {import("./flow.js").Stop[]} given.stops
 * @param {object|null} given.map the map in force, for the parts the stops are on
 * @param {number} given.width the board's width
 * @param {(text: string, font: string) => number} given.measure the width of `text` set in `font`, one of `FACES`
 * @param {boolean} [given.narrow] whether the board is a narrow one, where its width does not say: a chart
 *   that is to be drawn larger is laid out for less than its board's width, in the board's own form
 * @returns {{cards: Card[], threads: Thread[], whens: When[], enters: Enter[], width: number, height: number}}
 *   `cards` are in the stops' order and `threads` in the order of `flowOf`'s links, which is the order of a
 *   trace's moves. Everything lies inside `width` by `height`, from 0, 0
 */
export function chart({ stops, map, width, measure, narrow: form }) {
  const list = Array.isArray(stops) ? stops : [];
  if (list.length === 0) return { cards: [], threads: [], whens: [], enters: [], width: 0, height: 0 };
  // A width or a measure that is no number is none: the chart is then as narrow as its lanes may be.
  const wide = (text, font) => {
    const across = Math.ceil(measure(text, font));
    return Number.isFinite(across) ? across : 0;
  };
  const board = Number.isFinite(width) ? width : 0;
  const narrow = typeof form === "boolean" ? form : board < NARROW;
  const room = roomOf(board, narrow);
  const plan = read(list, map);
  const between = plan.moves.some(plan.passes) ? 24 : narrow ? 12 : 32;
  const beside = Array.from({ length: plan.ranks }, (_, r) => plan.inRank(r).length);
  const fits = Math.min(...beside.map((cards, r) => Math.floor((room - PASS * plan.passing(r) - (cards - 1) * between) / cards)));
  let lane = Math.max(LANE_MIN, Math.min(LANE_MAX, fits));
  let made = drawn(list, plan, { lane, between, room, narrow }, wide);
  // Ranks that stand out of line with one another make the whole wider than its widest rank: the lanes are
  // then narrowed by what the whole is over, down to the narrowest they may be.
  for (let again = 0; again < 4 && made.width > room && lane > LANE_MIN; again += 1) {
    lane = Math.max(LANE_MIN, lane - Math.ceil((made.width - room) / Math.max(...beside)));
    made = drawn(list, plan, { lane, between, room, narrow }, wide);
  }
  return made;
}
