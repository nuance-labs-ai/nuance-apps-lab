/**
 * How the making view moves between its positions (`view.js`), on the
 * board's own thread (`../board/thread.js`). The Page is the top of a started
 * project and the Map one step down from it: the Page is a sheet over the
 * Map, and closes into the card of one of its parts there, or opens out of
 * that card, with one frame in the ink of whose part it is. Between any other
 * two positions, and where no part is in play, the one goes before the other
 * comes; where motion is not welcome, every move is a cut.
 *
 * A move reads where its part stands in the position it leaves before
 * anything is drawn (`leave`), and where it stands in the one it comes to
 * once that has drawn (`arrive`). Where a part stands on the made page is
 * only what the board already holds: the pick's mark, the boxes the page
 * last reported, or else the whole frame, which also lands where a part is
 * too near its card's size to close into it. The made page is never asked
 * anything for a move, and never loaded again by one.
 */
import { SHEET, createThread } from "../board/thread.js";
import { drawnBy } from "../pagescale.js";

/** The positions as a stack, the ground first: the Map under the Flow under the Code, and the Page over all. */
export const ORDER = Object.freeze(["map", "flow", "code", "page"]);

/** @typedef {import("../board/thread.js").Box} Box */
/** @typedef {{part: string, tone: import("../board/thread.js").Tone}} Subject the part a move is about, and the ink of what travels with it */
/**
 * @typedef {object} Seen what the Page shows that a move may be about
 * @property {string|null} pick the part the person picked on the made page; `null` for none, or a spot of no part
 * @property {{id: string, area: string, state?: string}[]} things the plan's things, or none when the Page shows no made
 *   page (a sketch, nothing, a page that didn't open)
 * @property {string[]|null} drew the parts the made page's check said drew; `null` before it has said
 * @property {Map<string, Box>} held the last box the made page reported for each part, in the frame's own px
 * @property {{x: number, y: number}|null} middle the middle of what the frame shows, in its own px
 */

/**
 * Which part a move between the Page and the Map is about, and in whose ink: the person's pick in teal; else, closing,
 * the part whose box holds the middle of what the frame shows (the smallest, where several do), and opening, the part
 * the Page last closed into; else the first thing of the plan the page drew; all of these in the page's neutral ink.
 * `null` for any other move, and where nothing is drawn: those are the fade.
 *
 * @param {{from: string, to: string, last?: string|null} & Seen} given `last` is the part the Page last closed into
 * @returns {Subject|null}
 */
export function subjectOf({ from, to, pick = null, things = [], drew = null, held = new Map(), middle = null, last = null }) {
  if (!((from === "page" && to === "map") || (from === "map" && to === "page"))) return null;
  const seen = things.filter((thing) => thing.area === "see");
  const drawn = seen.filter((thing) => (drew ? drew.includes(thing.id) : thing.state === "built")).map((thing) => thing.id);
  if (drawn.length === 0) return null;
  if (pick && seen.some((thing) => thing.id === pick)) return { part: pick, tone: "person" };
  if (to === "map" && middle) {
    const holds = drawn
      .map((id) => [id, held.get(id)])
      .filter(([, box]) => box && middle.x >= box.x && middle.x <= box.x + box.width && middle.y >= box.y && middle.y <= box.y + box.height)
      .sort(([, a], [, b]) => a.width * a.height - b.width * b.height);
    if (holds.length > 0) return { part: holds[0][0], tone: "page" };
  }
  if (to === "page" && last && drawn.includes(last)) return { part: last, tone: "page" };
  return { part: drawn[0], tone: "page" };
}

/** The air kept between a card brought into sight and the Map's edge: room for the ring a pick draws around it. */
const AIR = 12;

/**
 * Scrolls `scroller` by the least that brings `node` whole into its sight with air around it, top first where it is taller.
 *
 * @param {HTMLElement} scroller
 * @param {Element} node
 */
function reveal(scroller, node) {
  const by = drawnBy(scroller) || 1;
  const [outer, inner] = [scroller.getBoundingClientRect(), node.getBoundingClientRect()];
  const top = (inner.top - outer.top) / by;
  const bottom = (inner.bottom - outer.top) / by;
  const room = scroller.clientHeight;
  const dy = top < AIR ? top - AIR : bottom > room - AIR ? Math.min(top - AIR, bottom - room + AIR) : 0;
  if (dy !== 0) scroller.scrollTop += dy;
}

/**
 * The moves of the making view's pane.
 *
 * @param {object} options
 * @param {HTMLElement} options.pane the pane the positions lie in, one over another: it clips them
 * @param {Record<string, HTMLElement>} options.views each position's own element in the pane, by its name
 * @param {(part: string) => Element|null} options.card the part's card on the Map
 * @param {(part: string) => ({node: Element}|{box: Box}|null)} options.spot where the board holds the part to stand
 *   on the made page: a mark of its own over the frame, or a box the page reported, in the frame's own px
 * @param {() => Element|null} options.frame the made page's frame
 * @returns {{leave: (from: string, to: string, seen: Seen) => Reading, arrive: (reading: Reading) => void,
 *   busy: () => boolean, settle: () => void}} `leave` reads the position that is left, before anything is drawn;
 *   `arrive` shows the position the reading goes to, once it has drawn, and moves the pane there; `busy` says whether
 *   anything moves, and `settle` ends every move where it was going
 */
export function createTravel({ pane, views, card, spot, frame }) {
  const thread = createThread({ pane, wrappers: views, order: ORDER });
  /** The part the Page last closed into: what it opens out of, with no pick. */
  let last = null;

  /**
   * Where a part stands on the made page, in the pane, as the Page rests: what the board holds of it (`held`, or none),
   * and the whole frame.
   */
  function landing(part) {
    const whole = thread.measure("page", frame());
    const at = spot(part);
    const node = at && "node" in at ? at.node : null;
    const marked = node ? thread.measure("page", node) : null;
    if (marked) return { held: marked, whole };
    if (!whole || !at || !("box" in at) || !at.box) return { held: null, whole };
    const [left, top] = [Math.max(whole.x, whole.x + at.box.x), Math.max(whole.y, whole.y + at.box.y)];
    const [right, bottom] = [Math.min(whole.x + whole.width, whole.x + at.box.x + at.box.width), Math.min(whole.y + whole.height, whole.y + at.box.y + at.box.height)];
    return { held: right > left && bottom > top ? { x: left, y: top, width: right - left, height: bottom - top } : null, whole };
  }

  /**
   * What of the Page lands on the card `block`: the part where the board holds it, when the sheet drawn to fit it there is
   * no more than half its size; else the whole frame (a part nearly the card's size would leave the Page as large as a
   * second page over the Map, not closed into the card). The part's ink is the frame's either way.
   */
  function onto(at, block) {
    const { held, whole } = at;
    return held && block && Math.min(block.width / held.width, block.height / held.height) <= SHEET.most ? held : whole;
  }

  /** @typedef {{from: string, to: string, subject: Subject|null, leaving: Box|{held: Box|null, whole: Box|null}|null}} Reading */
  return {
    leave(from, to, seen) {
      const subject = subjectOf({ from, to, ...seen, last });
      if (subject && to === "map") last = subject.part;
      const leaving = !subject ? null : from === "page" ? landing(subject.part) : thread.measure("map", card(subject.part));
      return { from, to, subject, leaving };
    },
    arrive({ from, to, subject, leaving }) {
      views[to].hidden = false;
      let arrived = null;
      if (subject && to === "map") {
        const node = card(subject.part);
        if (node) reveal(views.map, node);
        arrived = node ? thread.measure("map", node) : null;
      } else if (subject) arrived = landing(subject.part);
      // The card is the block in the Map, the ground, whichever way the Page goes; the landing is on the Page.
      const [block, at] = to === "page" ? [leaving, arrived] : [arrived, leaving];
      const sheeted = Boolean(subject) && Boolean(at) && thread.move({ from, to, block, landing: onto(at, block), tone: subject.tone });
      if (!sheeted && !thread.fade({ from, to, under: true })) thread.cut([to]);
    },
    busy: () => thread.busy(),
    settle: () => thread.settle(),
  };
}
