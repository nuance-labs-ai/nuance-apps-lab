/**
 * An area's parts folded into rows: which cell of a grid each part takes.
 *
 * An area too wide for its board stands in rows, and which part stands where
 * decides how its links read. Every order of the parts in the cells is a
 * candidate, and each is weighed by what its links would cost to follow: how
 * far each runs, how often it must bend, whether a part stands in its way,
 * and how many pairs of links would cross. A link to a part outside the area
 * counts too, by where that part stands, so a part that is linked upwards
 * comes to stand in the top row and one linked to the left in the first
 * column.
 *
 * A small grid has every order weighed. A larger one starts from a few
 * orders and swaps two cells for as long as a swap makes the whole cheaper,
 * and the cheapest end of those is kept; the first found wins a tie, so the
 * order the parts were given in decides whatever the links leave open.
 *
 * Nothing here knows about the page, and the same input gives the same output.
 */

/** What a link pays, in pixels of length: for each bend, for a part in its way, and for each link it crosses. */
const BEND = 60;
const BLOCKED = 150;
const CROSS = 220;
/** What a link out of the area pays for meeting its part on a side that does not face where it leads. */
const TURNED = 90;
/** The most cells whose every order is weighed. */
const EXACT = 6;

/**
 * @typedef {object} Fold what is folded
 * @property {number} count how many parts the area has; they are known here by their place, from 0
 * @property {number} rows
 * @property {number} cols
 * @property {{a: number, b: number}[]} lines the links inside the area, as pairs of parts; two links that join
 *   the same two parts are one line
 * @property {{a: number, x: number, y: number}[]} pulls the links that leave the area: the part, and where the
 *   other end stands, in cells from the first cell's middle (`x` in columns, `y` in rows; outside the grid)
 * @property {{x: number, y: number}} pitch from one cell's middle to the next, in pixels
 * @property {{width: number, height: number}} card a part's size, in pixels
 */

/** Whether the straight lines from `p` to `q` and from `r` to `s` cross at a point inside both. */
function crosses(px, py, qx, qy, rx, ry, sx, sy) {
  const d1 = (qx - px) * (ry - py) - (qy - py) * (rx - px);
  const d2 = (qx - px) * (sy - py) - (qy - py) * (sx - px);
  if (d1 * d2 >= 0) return false;
  const d3 = (sx - rx) * (py - ry) - (sy - ry) * (px - rx);
  const d4 = (sx - rx) * (qy - ry) - (sy - ry) * (qx - rx);
  return d3 * d4 < 0;
}

/**
 * What an order costs, for one fold: a function of `at` (each part's cell) and `held` (the part in each cell, or -1).
 *
 * @param {Fold} fold
 * @returns {(at: Int16Array, held: Int16Array) => number}
 */
function weigher({ rows, cols, lines, pulls, pitch, card }) {
  const [gapX, gapY] = [pitch.x - card.width, pitch.y - card.height];
  // Every line's two ends, as columns and rows: four numbers to a line, the links out of the area after the rest.
  const ends = new Float64Array(4 * (lines.length + pulls.length));
  pulls.forEach((pull, nth) => ends.set([pull.x, pull.y], 4 * (lines.length + nth) + 2));
  return (at, held) => {
    /** Whether a part stands in the cells strictly between two cells of one row or one column. */
    const between = (from, to, step) => {
      for (let cell = from + step; cell < to; cell += step) if (held[cell] >= 0) return true;
      return false;
    };
    let cost = 0;
    lines.forEach(({ a, b }, nth) => {
      const [lo, hi] = at[a] < at[b] ? [at[a], at[b]] : [at[b], at[a]];
      const [ra, ca, rb, cb] = [(lo / cols) | 0, lo % cols, (hi / cols) | 0, hi % cols];
      ends.set([ca, ra, cb, rb], 4 * nth);
      const [across, down] = [Math.abs(ca - cb), rb - ra];
      if (down === 0) cost += across * pitch.x - card.width + (between(lo, hi, 1) ? BLOCKED + 2 * BEND + gapY : 0);
      else if (across === 0) cost += down * pitch.y - card.height + (between(lo, hi, cols) ? BLOCKED + 2 * BEND + gapX : 0);
      // Two parts in neighbouring rows and columns are joined through the gap between the rows, with two bends.
      else cost += across * pitch.x - card.width + down * pitch.y - card.height + 2 * BEND + (across > 1 && down > 1 ? BEND : 0);
    });
    pulls.forEach(({ a, x, y }, nth) => {
      const cell = at[a];
      const [row, col] = [(cell / cols) | 0, cell % cols];
      ends.set([col, row], 4 * (lines.length + nth));
      if (y < -0.5 || y > rows - 0.5) {
        // The other end stands over the area, or under it: out by the top or the bottom, and across to it.
        const up = y < -0.5;
        const aside = Math.abs(x - col);
        cost += (up ? row + 1 : rows - row) * pitch.y + aside * pitch.x + (aside > 0.3 ? 2 * BEND : 0);
        const edge = up ? col : (rows - 1) * cols + col;
        if (cell !== edge && (held[edge] >= 0 || between(Math.min(cell, edge), Math.max(cell, edge), cols))) cost += BLOCKED + TURNED;
      } else {
        const left = x < 0;
        const aside = Math.abs(y - row);
        cost += (left ? col + 1 : cols - col) * pitch.x + aside * pitch.y + (aside > 0.3 ? 2 * BEND : 0);
        const edge = left ? row * cols : row * cols + cols - 1;
        if (cell !== edge && (held[edge] >= 0 || between(Math.min(cell, edge), Math.max(cell, edge), 1))) cost += BLOCKED + TURNED;
      }
    });
    // Crossings, as the straight lines between the middles would cross: by rows and columns, whatever the pitch.
    for (let i = 0; i < ends.length; i += 4) {
      for (let j = i + 4; j < ends.length; j += 4) {
        if (crosses(ends[i], ends[i + 1], ends[i + 2], ends[i + 3], ends[j], ends[j + 1], ends[j + 2], ends[j + 3])) cost += CROSS;
      }
    }
    return cost;
  };
}

/**
 * What an order of an area's parts costs: the lower, the easier its links are to follow.
 *
 * @param {Fold} fold
 * @param {number[]} cells by part: its cell, counted along the rows from 0
 * @returns {number}
 */
export function weighed(fold, cells) {
  const held = new Int16Array(fold.rows * fold.cols).fill(-1);
  cells.forEach((cell, part) => (held[cell] = part));
  return weigher(fold)(Int16Array.from(cells), held);
}

/** The orders a search starts from: the parts as given along the rows, down the columns, and each of those back to front. */
function seeds(count, rows, cols) {
  const cells = rows * cols;
  const along = Array.from({ length: cells }, (_, cell) => cell);
  const down = Array.from({ length: cells }, (_, nth) => (nth % rows) * cols + ((nth / rows) | 0));
  // Along the rows, each second row back to front: what follows the last part of a row stands under it.
  const snake = along.map((cell) => (((cell / cols) | 0) % 2 ? ((cell / cols) | 0) * cols + cols - 1 - (cell % cols) : cell));
  const orders = [along, snake, down, [...along].reverse(), [...down].reverse()];
  return orders.map((order) => Int16Array.from({ length: count }, (_, part) => order[part]));
}

/**
 * The cell each part of an area takes, in a grid of `rows` by `cols`.
 *
 * @param {Fold} fold
 * @returns {number[]} by part: its cell, counted along the rows from 0
 */
export function folded(fold) {
  const { count, rows, cols } = fold;
  const cells = rows * cols;
  if (count === 0) return [];
  if (cells < count) throw new Error(`fold: ${count} parts do not fit ${rows} rows of ${cols}`);
  const heldBy = (at) => {
    const held = new Int16Array(cells).fill(-1);
    at.forEach((cell, part) => (held[cell] = part));
    return held;
  };
  const cost = weigher(fold);
  let best = null;
  const keep = (at, cost) => {
    if (!best || cost < best.cost - 1e-9) best = { at: Int16Array.from(at), cost };
  };

  if (cells <= EXACT) {
    // Every order: each part in turn takes each cell that is still free.
    const at = new Int16Array(count);
    const held = new Int16Array(cells).fill(-1);
    const fill = (part) => {
      if (part === count) return void keep(at, cost(at, held));
      for (let cell = 0; cell < cells; cell++) {
        if (held[cell] >= 0) continue;
        [at[part], held[cell]] = [cell, part];
        fill(part + 1);
        held[cell] = -1;
      }
    };
    fill(0);
    return [...best.at];
  }

  for (const at of seeds(count, rows, cols)) {
    const held = heldBy(at);
    let least = cost(at, held);
    const swap = (p, q) => {
      const [a, b] = [held[p], held[q]];
      [held[p], held[q]] = [b, a];
      if (a >= 0) at[a] = q;
      if (b >= 0) at[b] = p;
    };
    for (let round = 0; round < 4 * cells; round++) {
      let better = null;
      for (let p = 0; p < cells; p++) {
        for (let q = p + 1; q < cells; q++) {
          if (held[p] < 0 && held[q] < 0) continue;
          swap(p, q);
          const now = cost(at, held);
          swap(p, q);
          if (now < (better ? better.cost : least) - 1e-9) better = { p, q, cost: now };
        }
      }
      if (!better) break;
      swap(better.p, better.q);
      least = better.cost;
    }
    keep(at, least);
  }
  return [...best.at];
}
