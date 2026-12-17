/**
 * The page's own times and curves (src/styles/tokens.css) as numbers, for a script that moves something frame
 * by frame or hands the browser a time to move it in; whether motion is welcome at all; and what a script
 * that takes a running move over has to read: where an element is drawn now.
 */

/**
 * A time as a stylesheet writes it, "180ms" or ".18s", in milliseconds.
 *
 * @param {string} time
 * @returns {number}
 */
export const milliseconds = (time) => (parseFloat(time) || 0) * (time.trim().endsWith("ms") ? 1 : 1000);

/**
 * A curve as a stylesheet writes it, `cubic-bezier(x1, y1, x2, y2)`, as a function: the share of the way gone
 * at each share of the time, both from 0 to 1. Anything else is a plain ease out.
 *
 * @param {string} curve
 * @returns {(part: number) => number}
 */
export function curveOf(curve) {
  const [x1, y1, x2, y2] = (/cubic-bezier\(([^)]*)\)/.exec(curve)?.[1] ?? "").split(",").map((part) => Number(part.trim() || NaN));
  if (![x1, y1, x2, y2].every(Number.isFinite)) return (part) => 1 - (1 - part) ** 3;
  /** One coordinate of the curve at `t` along it, between its two handles. */
  const along = (a, b, t) => 3 * a * t * (1 - t) ** 2 + 3 * b * t ** 2 * (1 - t) + t ** 3;
  return (part) => {
    // The curve's time never turns back, so where along it a share of the time falls is found by halving.
    let [low, high] = [0, 1];
    for (let turn = 0; turn < 24; turn += 1) {
      const middle = (low + high) / 2;
      if (along(x1, x2, middle) < part) low = middle;
      else high = middle;
    }
    return along(y1, y2, (low + high) / 2);
  };
}

/**
 * Whether motion is not welcome: the one place the page asks. Where it is not, whatever would travel is cut
 * to where it was going, in the frame that asked.
 *
 * @returns {boolean}
 */
export const calm = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * How much of its ink a thing that comes in where it stands shows as it sets off: it is read while it comes,
 * and the place it comes into is never blank for a frame.
 */
export const DIM = 0.6;

/** The times read so far, by the node they were read under. */
const paces = new WeakMap();

/**
 * A time of the page's with the curve of a thing that travels (`--ease-travel`), as the browser's animations
 * take them.
 *
 * @param {Element} node where the tokens are read
 * @param {"--dur-travel"|"--dur-across"|"--dur-step"|"--dur-linger"|"--dur"} token
 * @returns {{duration: number, easing: string}}
 */
export function pace(node, token) {
  // The tokens are the page's, and do not change under a node: they are read once for each, so that a move
  // which has begun to write to the page does not have its styles worked out again to be told a time.
  if (!paces.has(node)) paces.set(node, new Map());
  const kept = paces.get(node);
  if (!kept.has(token)) {
    const tokens = getComputedStyle(node);
    const read = (name) => (typeof tokens.getPropertyValue === "function" ? tokens.getPropertyValue(name) : "");
    kept.set(token, { duration: milliseconds(read(token) || "") || milliseconds(read("--dur") || "") || 180, easing: read("--ease-travel").trim() || read("--ease").trim() || "ease-out" });
  }
  return { ...kept.get(token) };
}

/**
 * A computed transform as the numbers a move by a shift and a scale has: how many times its size the element
 * is drawn each way, and how far it is moved, in the page's own px. A transform in three dimensions is read
 * by the same four, so one a browser writes as `matrix3d(...)` is never taken for rest.
 *
 * @param {string|null|undefined} transform as `getComputedStyle` says it: `none`, `matrix(...)` or `matrix3d(...)`
 * @returns {{sx: number, sy: number, x: number, y: number}|null} `null` for no transform, or one that cannot be read
 */
export function matrixOf(transform) {
  if (!transform || transform === "none") return null;
  let read = null;
  if (typeof DOMMatrixReadOnly === "function") {
    try {
      const matrix = new DOMMatrixReadOnly(transform);
      read = { sx: matrix.a, sy: matrix.d, x: matrix.e, y: matrix.f };
    } catch {
      read = null;
    }
  }
  if (!read) {
    // Where the page has no matrix of its own to read one with: the six numbers of two dimensions, or the
    // four of them among the sixteen of three.
    const [, three, list] = /^matrix(3d)?\(([^)]+)\)$/.exec(transform.trim()) ?? [];
    const all = (list ?? "").split(",").map(Number);
    if (three ? all.length !== 16 : all.length !== 6) return null;
    read = three ? { sx: all[0], sy: all[5], x: all[12], y: all[13] } : { sx: all[0], sy: all[3], x: all[4], y: all[5] };
  }
  return Object.values(read).every(Number.isFinite) ? read : null;
}

/**
 * Puts animations made in this task at their start on the first frame drawn after it. A browser may start an
 * animation's clock as it is made, and what the page does in the same task (a file laid out, a map) can take
 * several frames: the first of the way, which says where a thing came from, would then never be seen. A move
 * that follows heavy work is late, and whole.
 *
 * @param {Animation[]} runs
 * @returns {Animation[]} the same animations
 */
export function fromFirstFrame(runs) {
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(() => {
      for (const run of runs) if (run.playState === "running") run.currentTime = 0;
    });
  }
  return runs;
}
