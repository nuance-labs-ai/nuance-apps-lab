/**
 * The arithmetic of the board's camera. No DOM.
 *
 * A camera takes board units to the panel's pixels: `px = offset + unit * scale`. The view frames the whole
 * board by itself; these are the moves a person makes on top of that, each answering a new camera.
 */

/** @typedef {{scale: number, x: number, y: number}} Camera */
/** @typedef {{x: number, y: number, w: number, h: number}} Box a box of the board, in board units */
/** @typedef {{w: number, h: number}} Panel the panel the board is drawn in, in pixels */

/** How far out and in a person may zoom: pixels to a board unit. */
export const ZOOM = Object.freeze({ least: 0.2, most: 4 });
/** The scales the zoom buttons and keys step through. */
export const STEPS = Object.freeze([0.2, 0.25, 0.33, 0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 3, 4]);
/** How much of the board stays in the panel however far it is moved, in pixels. */
export const KEPT = 96;
/** The room left round a place the camera is brought to, in pixels. */
export const ROOM = 32;
/** A step of the ladder nearer than this to the scale it is taken from shows nothing: the next one is taken. */
export const NEAR = 1.03;
/**
 * How the board's type keeps to the zoom. Type is sized for a scale, and none of it is smaller on screen than
 * the smallest type at that scale. It is sized again when the board is seen smaller than that scale, or
 * larger by more than `band` (a third of a doubling, about a step of the ladder); it is then sized for a
 * scale `under` the one it is seen at (a sixth of a doubling). So a zoom that wavers about one scale sizes
 * the type once, and a steady zoom sizes it every sixth of a doubling.
 */
export const TYPE = Object.freeze({ band: 2 ** (1 / 3), under: 2 ** (1 / 6) });

const clamp = (n, low, high) => Math.min(high, Math.max(low, n));

/**
 * The camera zoomed by `factor` about a point of the panel: what lies under that point stays under it.
 * @param {Camera} camera @param {{x: number, y: number}} point in the panel's pixels @param {number} factor
 * @param {{least: number, most: number}} [limits]
 * @returns {Camera}
 */
export function zoomAbout(camera, point, factor, limits = ZOOM) {
  const scale = clamp(camera.scale * factor, limits.least, limits.most);
  const k = scale / camera.scale;
  return { scale, x: point.x - (point.x - camera.x) * k, y: point.y - (point.y - camera.y) * k };
}

/**
 * The camera moved by a distance in pixels.
 * @param {Camera} camera @param {number} dx @param {number} dy @returns {Camera}
 */
export const panBy = (camera, dx, dy) => ({ scale: camera.scale, x: camera.x + dx, y: camera.y + dy });

/**
 * The camera held so that some of the board stays in the panel: it cannot be moved out of sight.
 * @param {Camera} camera @param {Box} board the board's whole extent @param {Panel} panel @param {number} [kept]
 * @param {{least: number, most: number}} [limits] how far out and in it may be: in a small panel the framing
 *   itself may be further out than a person may zoom
 * @returns {Camera}
 */
export function within(camera, board, panel, kept = KEPT, limits = ZOOM) {
  const scale = clamp(camera.scale, limits.least, limits.most);
  const w = board.w * scale;
  const h = board.h * scale;
  const keepX = Math.min(kept, w, panel.w);
  const keepY = Math.min(kept, h, panel.h);
  const left = clamp(camera.x + board.x * scale, keepX - w, panel.w - keepX);
  const top = clamp(camera.y + board.y * scale, keepY - h, panel.h - keepY);
  return { scale, x: left - board.x * scale, y: top - board.y * scale };
}

/**
 * A box of the board in the panel's pixels.
 * @param {Camera} camera @param {Box} box @returns {Box}
 */
export const toPanel = (camera, box) => ({ x: camera.x + box.x * camera.scale, y: camera.y + box.y * camera.scale, w: box.w * camera.scale, h: box.h * camera.scale });

/**
 * Whether any of a box of the board is in the panel.
 * @param {Camera} camera @param {Box} box @param {Panel} panel @returns {boolean}
 */
export function inView(camera, box, panel) {
  const at = toPanel(camera, box);
  return at.x + at.w > 0 && at.y + at.h > 0 && at.x < panel.w && at.y < panel.h;
}

/**
 * The least move that brings a box of the board wholly into the panel with room round it, zooming out only
 * when the box is too large for the panel at the camera's scale. Where something else stands in the panel's
 * lower right corner (`taken`, its width and height with the gap round it), a box that would come to lie
 * under it is brought into the room above it.
 * @param {Camera} camera @param {Box} box @param {Panel} panel @param {number} [room]
 * @param {{w: number, h: number} | null} [taken]
 * @returns {Camera}
 */
export function toInclude(camera, box, panel, room = ROOM, taken = null) {
  const next = include(camera, box, panel, room);
  if (!taken) return next;
  const at = toPanel(next, box);
  const under = at.x + at.w > panel.w - taken.w && at.y + at.h > panel.h - taken.h;
  return under ? include(camera, box, { w: panel.w, h: Math.max(1, panel.h - taken.h) }, room) : next;
}

function include(camera, box, panel, room) {
  const margin = Math.min(room, panel.w / 4, panel.h / 4);
  const wide = Math.max(1, panel.w - margin * 2);
  const tall = Math.max(1, panel.h - margin * 2);
  const fits = Math.min(wide / Math.max(1, box.w), tall / Math.max(1, box.h));
  // Zoomed out about the panel's middle, so that what the person was looking at stays near where it was.
  const next = fits < camera.scale ? zoomAbout(camera, { x: panel.w / 2, y: panel.h / 2 }, fits / camera.scale, { least: 0, most: Infinity }) : camera;
  const at = toPanel(next, box);
  const dx = at.x < margin ? margin - at.x : at.x + at.w > panel.w - margin ? panel.w - margin - (at.x + at.w) : 0;
  const dy = at.y < margin ? margin - at.y : at.y + at.h > panel.h - margin ? panel.h - margin - (at.y + at.h) : 0;
  return panBy(next, dx, dy);
}

/**
 * The next scale of the zoom buttons' ladder above (`direction` 1) or below (-1) a scale. A step so near the
 * scale that taking it would show nothing is passed over.
 * @param {number} scale @param {1 | -1} direction @returns {number}
 */
export function stepZoom(scale, direction) {
  if (direction > 0) return STEPS.find((step) => step >= scale * NEAR) ?? ZOOM.most;
  return [...STEPS].reverse().find((step) => step <= scale / NEAR) ?? ZOOM.least;
}

/**
 * The camera part of the way from one to another: `k` 0 is the first, 1 the second. A point of the board goes
 * from where the first draws it to where the second does in a straight line, at an even pace in `k`.
 * @param {Camera} from @param {Camera} to @param {number} k @returns {Camera}
 */
export const between = (from, to, k) => ({ scale: from.scale + (to.scale - from.scale) * k, x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k });

/**
 * The scale the board's type is sized for (`TYPE`), given the scale it was sized for and the scale the board
 * is now seen at.
 * @param {number} typed the scale type is sized for now
 * @param {number} seen the scale the board is seen at, never less than the framing's
 * @param {number} framed the scale at which the whole board is framed: type is never sized for less
 * @returns {number} `typed` itself for as long as it serves
 */
export function typedFor(typed, seen, framed) {
  // A breath of slack, so that a scale that came through arithmetic unchanged is not taken for a smaller one.
  if (typed <= seen * (1 + 1e-9) && seen <= typed * TYPE.band) return typed;
  return Math.max(framed, seen / TYPE.under);
}
