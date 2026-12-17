/**
 * The parts' names over the made page: while Point is on, the press Names
 * draws the plan's name of each thing people see over its place on the made
 * page, in neutral ink, from the boxes the page's helper reports when asked
 * (`boxes`). The board draws them in a layer of its own over the frame; the
 * made page is asked where things stand and nothing else, and its own words
 * for a part are never shown as its name. The names take no press.
 */
import { LABELS } from "./words.js";

/** A plate's height, the room kept inside its part's corner, and the narrowest seen part a plate is drawn on, in px. */
export const PLATE_PX = 22;
const INSET = 4;
const NARROWEST = 28;
/** A part shorter than this is about one line of words tall: its words run across its top, where a plate inside would lie. */
const LINE_PX = 2 * PLATE_PX + 2 * INSET;
/**
 * How much of a part must be in the frame's sight, each way, for it to be named: a sliver the frame's edge cuts points at
 * nothing seen. A thinner part wholly in sight is named all the same.
 */
const SEEN_PX = 16;
/** About how wide a name's plate is drawn, at most: its letters at the plate's size and its padding, in px. */
const LETTER_PX = 7;
const PADDING_PX = 16;
/** The most things asked about at once, as the page's answer holds at most. */
const ASKED_MAX = 16;

/** @typedef {{x: number, y: number, width: number, height: number}} Box */
/**
 * @typedef {{id: string, name: string, x: number, y: number, width: number, align: "end", box: Box}} Plate `x` to
 *   `x + width` is the band the plate may take; it stands at its right end
 */

/**
 * Where each part's name stands over the frame: inside the part's seen box, in its top-right corner, a little in (a part
 * about one line tall, on its top edge, over the foot of what is above it), so that the part's words, and the last
 * words of the part over it, stay in sight; never past the frame's edge. No plate is wider than its part or than the frame leaves it (the stylesheet cuts a longer name with "…").
 * The larger parts are placed first; a plate that would cross one placed before it goes under it, inside its own part,
 * or is not drawn where its part has no room.
 *
 * @param {{id: string, name: string, box: Box}[]} parts each part's box, in the frame's own px
 * @param {{width: number, height: number}} size what the frame shows
 * @returns {Plate[]} in the order given; `box` is the part's seen box
 */
export function platesOf(parts, size) {
  const seen = parts
    .map((part, at) => {
      const [left, top] = [Math.max(0, part.box.x), Math.max(0, part.box.y)];
      const [right, bottom] = [Math.min(size.width, part.box.x + part.box.width), Math.min(size.height, part.box.y + part.box.height)];
      return { ...part, at, whole: bottom - top >= part.box.height, box: { x: left, y: top, width: right - left, height: bottom - top } };
    })
    .filter(({ box, whole }) => box.width >= NARROWEST && box.height > 0 && (whole || box.height >= Math.min(SEEN_PX, size.height)));
  const placed = [];
  for (const part of [...seen].sort((a, b) => b.box.width * b.box.height - a.box.width * a.box.height || a.at - b.at)) {
    const drawn = part.name.length * LETTER_PX + PADDING_PX;
    const [x, width] = [part.box.x + INSET, part.box.width - 2 * INSET];
    const band = { x: x + width - Math.min(width, drawn), width: Math.min(width, drawn) };
    // A part about one line tall has its plate standing on its top edge, so that it covers none of the part's words; where
    // the frame has no room over it, inside its corner, or on its middle line if it is too short for that. Either way
    // inside the frame.
    const roomy = part.box.height >= PLATE_PX + 2 * INSET;
    const over = part.box.y - PLATE_PX;
    const inside = roomy ? part.box.y + INSET : part.box.y + (part.box.height - PLATE_PX) / 2;
    const fit = part.box.height < LINE_PX && over >= 0 ? over : inside;
    let y = Math.max(0, Math.min(size.height - PLATE_PX, fit));
    const first = y;
    for (let crossed = crossing(placed, band, y); crossed; crossed = crossing(placed, band, y)) y = crossed.y + PLATE_PX + 2;
    // Moved under another, it stays in its own part: a plate past its part's foot would name another place.
    if (y > first && y + PLATE_PX > part.box.y + part.box.height) continue;
    placed.push({ id: part.id, name: part.name, x, y, width, align: "end", box: part.box, at: part.at, band });
  }
  return placed.sort((a, b) => a.at - b.at).map(({ at, band, ...plate }) => plate);
}

/** The plate placed before that a plate drawn across `band`, at `y`, would cross. */
function crossing(placed, band, y) {
  return placed.find((one) => y < one.y + PLATE_PX && one.y < y + PLATE_PX && band.x < one.band.x + one.band.width && one.band.x < band.x + band.width) ?? null;
}

const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/**
 * The press Names and the layer of names it draws.
 *
 * @param {object} options
 * @param {(type: "boxes", what: {parts: string[], words: string[]}) => Promise<object|null>} options.ask ask the made
 *   page where things stand (`made.ask`)
 * @param {(parts: Record<string, Box[]>) => void} options.hold keep what an answer says of where parts stand
 * @param {() => {width: number, height: number}} options.size what the frame shows, in its own px
 * @param {() => boolean} [options.room] whether the board is large enough for the press to be drawn (the stylesheet
 *   hides it on a phone's board, narrow or short)
 * @returns {{press: HTMLButtonElement, layer: HTMLElement, show: (given: {offered: boolean, away?: boolean, things: {id: string, name: string, area: string}[], key: string}) => void,
 *   moved: () => void, fit: () => void, on: () => boolean}} `show` is given, at each draw, whether Names is offered (Point
 *   shown and on), whether the board is off the Page (`away`), the plan's things, and what the page shown is; `moved`
 *   says the page moved under the names; `fit` says the board changed size, and shows again what was last given
 */
export function createNames({ ask, hold, size, room = () => true }) {
  const press = make("button", "btn quiet small make-names-press", LABELS.press);
  press.type = "button";
  press.hidden = true;
  press.setAttribute("aria-pressed", "false");
  const layer = make("div", "make-names");
  layer.setAttribute("aria-hidden", "true");
  /** Whether the names are drawn, what they were last drawn for, and the last ask, which alone is drawn. */
  let on = false;
  let things = [];
  let key = "";
  let asked = 0;
  /** What `show` was last given, for `fit`. */
  let last = { offered: false, things: [], key: "" };

  /**
   * Ask the page where the things people see stand, and name them there. The names drawn stand until the answer puts
   * the new ones in their place, so that a page that moves keeps its names; `clear` takes them off at once (another page).
   */
  async function draw(clear = false) {
    const mine = (asked += 1);
    const seen = things.filter((thing) => thing.area !== "knows").slice(0, ASKED_MAX);
    if (clear || !on || seen.length === 0) layer.replaceChildren();
    if (!on || seen.length === 0) return;
    const answer = await ask("boxes", { parts: seen.map((thing) => thing.id), words: [] });
    if (answer?.type === "boxes") hold(answer.parts);
    if (mine !== asked || !on) return;
    if (answer?.type !== "boxes") return void layer.replaceChildren();
    const parts = seen.flatMap((thing) => (answer.parts[thing.id]?.[0] ? [{ id: thing.id, name: thing.name, box: answer.parts[thing.id][0] }] : []));
    layer.replaceChildren(
      ...platesOf(parts, size()).map((plate) => {
        const place = make("div", "make-name");
        place.dataset.part = plate.id;
        Object.assign(place.style, { left: `${plate.box.x}px`, top: `${plate.box.y}px`, width: `${plate.box.width}px`, height: `${plate.box.height}px` });
        const name = make("span", "make-name-plate", plate.name);
        const end = plate.box.x + plate.box.width - (plate.x + plate.width);
        Object.assign(name.style, { right: `${end}px`, top: `${plate.y - plate.box.y}px`, maxWidth: `${plate.width}px` });
        place.append(name);
        return place;
      }),
    );
  }

  /** Names on or off; off clears the layer and drops what an ask brings. */
  function turn(now) {
    on = now;
    press.setAttribute("aria-pressed", String(on));
    if (on) void draw(true);
    else {
      asked += 1;
      layer.replaceChildren();
    }
  }
  press.addEventListener("click", () => turn(!on));

  return {
    press,
    layer,
    show(given) {
      last = given;
      const offered = given.offered && room();
      // Off the Page the press would show nothing: it is not offered there, and what it is set to is kept.
      press.hidden = !offered || given.away === true;
      things = offered ? given.things : [];
      if (!offered) {
        if (on) turn(false);
        key = "";
        return;
      }
      const now = JSON.stringify([given.key, things.map((thing) => [thing.id, thing.name, thing.area])]);
      if (now === key) return;
      key = now;
      if (on) void draw(true);
    },
    moved() {
      if (on) void draw();
    },
    fit() {
      this.show(last);
    },
    on: () => on,
  };
}
