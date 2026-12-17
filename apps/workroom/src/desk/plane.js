/**
 * A flat thing as it is seen through a camera, fixed by where its four
 * corners are drawn. A flat thing seen so keeps straight lines straight, so
 * four places fix every other: each place of it has one point of the window
 * and each point of the window one place, by a closed form and its inverse.
 * Nothing of the camera's own numbers is asked, so it holds in any pose of
 * the stage and on every frame of a turn. Arithmetic only: no DOM.
 */

/** @typedef {import("./contract.js").Plane} Plane */
/** @typedef {{x: number, y: number}} Point */

/** Three corners nearer to one line than this, as the area they span in square pixels, span no surface. */
const SPAN = 1e-9;

/** Which way the way from `a` through `b` to `c` turns, as twice the area the three span: nothing for three in a line. */
const turn = (a, b, c) => (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);

/**
 * @param {readonly Point[]} corners the points of the window at which the surface's corners are drawn: upper
 *   left, upper right, lower right, lower left
 * @param {{w: number, h: number}} size the surface's own size, in its layout pixels
 * @returns {Plane | null} null when the four points do not span a surface (three of them in a line, a corner
 *   folded over the others) or the size is nothing
 */
export function plane(corners, size) {
  const w = Number(size?.w);
  const h = Number(size?.h);
  if (!(w > 0 && h > 0) || !Number.isFinite(w) || !Number.isFinite(h)) return null;
  if (!Array.isArray(corners) || corners.length !== 4) return null;
  if (!corners.every((corner) => corner && Number.isFinite(corner.x) && Number.isFinite(corner.y))) return null;
  const [p0, p1, p2, p3] = corners;
  // Seen through a camera, the four corners go round one way. Three in a line, or a corner on the wrong side
  // of the others, is no surface a camera shows.
  const turns = [turn(p0, p1, p2), turn(p1, p2, p3), turn(p2, p3, p0), turn(p3, p0, p1)];
  if (turns.some((each) => Math.abs(each) <= SPAN) || !(turns.every((each) => each > 0) || turns.every((each) => each < 0))) return null;

  // The surface as a square of one by one, to the window:
  //   x = (a·u + b·v + c) / (g·u + k·v + 1),   y = (d·u + e·v + f) / (g·u + k·v + 1).
  const dx1 = p1.x - p2.x;
  const dx2 = p3.x - p2.x;
  const dy1 = p1.y - p2.y;
  const dy2 = p3.y - p2.y;
  const sx = p0.x - p1.x + p2.x - p3.x;
  const sy = p0.y - p1.y + p2.y - p3.y;
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / det;
  const k = (dx1 * sy - sx * dy1) / det;
  const a = p1.x - p0.x + g * p1.x;
  const b = p3.x - p0.x + k * p3.x;
  const c = p0.x;
  const d = p1.y - p0.y + g * p1.y;
  const e = p3.y - p0.y + k * p3.y;
  const f = p0.y;

  return {
    w,
    h,
    seen(place) {
      const u = place.x / w;
      const v = place.y / h;
      const q = g * u + k * v + 1;
      return { x: (a * u + b * v + c) / q, y: (d * u + e * v + f) / q };
    },
    // The same nine numbers turned round.
    at(point) {
      const q = (d * k - e * g) * point.x + (b * g - a * k) * point.y + (a * e - b * d);
      return {
        x: (w * ((e - f * k) * point.x + (c * k - b) * point.y + (b * f - c * e))) / q,
        y: (h * ((f * g - d) * point.x + (a - c * g) * point.y + (c * d - a * f))) / q,
      };
    },
  };
}
