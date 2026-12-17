/**
 * A walkthrough's chart and the map's picture drawn larger than they are
 * laid out, for a call, where the board is read from across a room: by how
 * much, and each laid out for it.
 *
 * `chart` lays the chart out as ever, for a board narrower than the pane it
 * is in, and the page draws it larger by one scale, so that it fills the
 * pane. The scale is the largest, counted in twentieths from 1 up to 1.75,
 * at which the chart is no wider than the pane, the pane holds four of its
 * steps at a time, and no step's name is cut that is whole at the chart's
 * own size. The chart keeps the form of the board it is on, a wide board's
 * or a narrow one's, whatever width it is laid out for; narrower lanes say
 * where a step is in fewer words, as they always do: a card's two rows for
 * one, the lines without the file's name.
 *
 * `areas` lays the map's picture out as ever, for a board smaller than the
 * pane both ways, and the page draws it larger by one scale. The scale is
 * the largest of the same twentieths at which the whole picture is in the
 * pane, with the margin the layout keeps at each side. The layout chooses
 * the cards, the rows and the gaps for the room it is given, as it always
 * does: a smaller board has smaller cards, drawn larger. A map with no such
 * room at its own size is drawn at that size, and scrolls where it did.
 *
 * Nothing here knows about the page: a pane's size and a way to measure
 * words go in, and a chart or a picture and a number come out. The same
 * input gives the same output.
 */
import { MARGIN, areas } from "./areas.js";
import { NARROW, chart, roomOf } from "./chart.js";

/** The most a chart or a picture is drawn at, as a multiple of the size it is laid out at. */
export const MOST = 1.75;
/** How many steps a pane is to hold at a time. */
export const STEPS = 4;
/** How many parts of 1 the scale is counted in, so a pane that changes by a pixel keeps the size of what it holds. */
const PARTS = 20;

/**
 * Whether what a board holds is drawn larger than it is laid out: in a call, on a board that is not narrow.
 *
 * @param {boolean} live whether a call is on
 * @param {number} width the board's width, as its pane has it
 * @returns {boolean}
 */
export const talks = (live, width) => Boolean(live) && width >= NARROW;

/**
 * How tall a chart's tallest run of steps is, each step with the thread that leads to it: from the foot of
 * the rank before the run, or the chart's top, to the foot of the run's last rank. A chart of no more ranks
 * than the run has is counted whole.
 *
 * @param {{cards: import("./chart.js").Card[], height: number}} made a chart, as `chart` gives it
 * @param {number} [count] how many steps the run has
 * @returns {number}
 */
export function runOf(made, count = STEPS) {
  const feet = [...new Set(made.cards.map((card) => card.y + card.height))].sort((a, b) => a - b);
  if (feet.length <= count) return made.height;
  let tallest = 0;
  for (let last = count - 1; last < feet.length; last += 1) tallest = Math.max(tallest, feet[last] - (last >= count ? feet[last - count] : 0));
  return tallest;
}

/** Whether a chart's names are as whole as the names of the one at rest: none is cut that is whole there. */
const named = (made, rest) => made.cards.every((card, at) => !card.cut || rest.cards[at].cut);

/**
 * Places a walkthrough's stops as a chart to be drawn larger, and says by how much.
 *
 * A scale is taken when the chart laid out for the width it then has, the pane's over the scale, fits that
 * width, a run of four steps drawn at the scale is no taller than the pane, and no name is cut that the
 * chart laid out for the pane's own width has whole. The largest that is taken is the scale; where none is,
 * the chart is the one laid out for the pane's own width, at 1.
 *
 * @param {object} given
 * @param {import("./flow.js").Stop[]} given.stops
 * @param {object|null} given.map the map in force, for the parts the stops are on
 * @param {{width: number, height: number}} given.pane the pane's width, as `chart` takes a board's, and the
 *   height the chart has in it
 * @param {(text: string, font: string) => number} given.measure the width of `text` set in `font`, one of
 *   `FACES`
 * @param {number} [given.most] the largest scale to take, where that is less than `MOST`: the scale a chart
 *   has, for a pane that is the same but for a scroll bar, so the chart does not go back and forth between
 *   two sizes
 * @returns {ReturnType<typeof chart> & {scale: number}} the chart, in the pixels it is laid out in, and how
 *   many times larger it is to be drawn: 1 to `MOST`
 */
export function scaled({ stops, map, pane, measure, most = MOST }) {
  // The same words are measured for every scale that is tried: each is measured once.
  const known = new Map();
  const wide = (text, font) => {
    const key = `${font}\n${text}`;
    if (!known.has(key)) known.set(key, measure(text, font));
    return known.get(key);
  };
  const rest = chart({ stops, map, width: pane.width, measure: wide });
  if (rest.cards.length === 0 || !Number.isFinite(pane.width) || !Number.isFinite(pane.height)) return { ...rest, scale: 1 };
  // The board's own form holds at every scale: a chart on a wide board is not a phone's for being laid out narrower.
  const narrow = pane.width < NARROW;
  for (let parts = Math.round(Math.min(MOST, most) * PARTS); parts > PARTS; parts -= 1) {
    const scale = parts / PARTS;
    const board = pane.width / scale;
    const made = chart({ stops, map, width: board, measure: wide, narrow });
    if (made.width <= roomOf(board, narrow) && runOf(made) * scale <= pane.height && named(made, rest)) return { ...made, scale };
  }
  return { ...rest, scale: 1 };
}

/** Whether a picture is whole in the board it was laid out for, with the margin the layout keeps at each side. */
const within = (made, board) => made.width <= Math.floor(board.width) - 2 * MARGIN && made.height <= Math.floor(board.height) - 2 * MARGIN;

/**
 * Places a map as a picture to be drawn larger, and says by how much.
 *
 * A scale is taken when the picture laid out for the board it then has, the pane's width and height over the
 * scale, is in that board whole, with the margin the layout keeps at each side, and in the form of a board
 * that is not a phone's. The largest that is taken is the scale; where none is, the picture is the one laid
 * out for the pane's own size, at 1. A picture with no such room at its own size is drawn at that size, and no
 * scale is tried for it: where it is taller than the pane it scrolls, as it does with no call.
 *
 * @param {object} given
 * @param {import("../brain/map.js").ProjectMap} given.map
 * @param {{width: number, height: number}} given.pane the pane's width and height, as `areas` takes a board's
 * @param {(text: string, font: string) => number} given.measure a text's width, as `areas` asks for it
 * @param {Set<number>|null} [given.only] as `areas` takes it
 * @param {number} [given.capsule] as `areas` takes it: how tall a thing is, at the size it is laid out
 * @returns {import("./areas.js").Picture & {scale: number}} the picture, in the pixels it is laid out in, and
 *   how many times larger it is to be drawn: 1 to `MOST`
 */
export function enlarged({ map, pane, measure, only = null, capsule = 32 }) {
  // The same words are measured for every scale that is tried: each is measured once.
  const known = new Map();
  const wide = (text, font) => {
    const key = `${font}\n${text}`;
    if (!known.has(key)) known.set(key, measure(text, font));
    return known.get(key);
  };
  const board = (scale) => ({ width: pane.width / scale, height: pane.height / scale });
  const laid = (scale) => areas({ map, ...board(scale), measure: wide, only, capsule });
  const rest = laid(1);
  if (rest.parts.size === 0 || rest.narrow || !within(rest, pane)) return { ...rest, scale: 1 };
  for (let parts = Math.round(MOST * PARTS); parts > PARTS; parts -= 1) {
    const scale = parts / PARTS;
    const made = laid(scale);
    // The picture keeps the form of the board it is on: one laid out as a phone's is no wide board's, drawn larger.
    if (!made.narrow && within(made, board(scale))) return { ...made, scale };
  }
  return { ...rest, scale: 1 };
}
