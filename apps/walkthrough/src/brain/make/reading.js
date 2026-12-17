/**
 * Reading a pair of lines with the rows the report says people read: the old
 * words against the new, in steps. A word that stands on both sides is kept;
 * a row is applied where its `before` stands in the old words and its
 * `after` in the new, taking both; any other old word is dropped, and any
 * other new word added, with nothing to account for it (an unaccounted word).
 * Only the least readings count: those with the fewest unaccounted words
 * and, among them, the most kept words (a row applied where kept words
 * would do, like two rows that undo each other over words that did not
 * change, keeps fewer and is in none).
 *
 * - A row is found when a least reading applies it with a kept word,
 *   another row or the pair's edge directly before it and directly after
 *   it: never beside an unaccounted word, since a row beside words it does
 *   not hold understates the change. It is found too when its `before` and
 *   its `after` are exactly the old and the new words of a run of a least
 *   reading's steps that holds no unaccounted word and a row at least, with
 *   a kept word, a row or the edge directly before the run and after it: so
 *   a true row and the true rows it is made of are all found, and a row
 *   that only strings kept words together is not (its sides are the same).
 * - A pair is covered when a least reading leaves no word unaccounted and a
 *   row is found in it: a pair whose words did not change (a tag, a sign,
 *   a name in code) is covered by no row, and no row is found in it.
 * - A row is no row when either side has fewer than two letters or digits,
 *   or when both sides are the same words: it is never applied.
 *
 * Read as a table over (place in the old words, place in the new): the least
 * cost from the start to each place and from each place to the end, each also
 * in the form whose last (or first) step is a kept word, a row or the edge. A
 * row standing from (i, i′) to (j, j′) is found when those two forms and the
 * least run between them of kept words and rows alone (the row itself among
 * them) add up to the pair's least.
 *
 * Bounded before anything is built: a pair whose table would pass
 * `CELLS_MAX` places, whose reading is reckoned to pass its bound of work
 * (`WORK_MAX`, or less when the caller has less left: twice its places for
 * each row and once more, and each row's words at each place), whose runs
 * would pass it as they are read, or read with more than `ROWS_MAX` rows, is
 * not read: its `least` is `null`, no row is found in it and it is not
 * covered, and its work is the look at its words. A report holds eight rows
 * at most; a pair is a line, or a hunk whose counts of lines differ.
 *
 * Pure.
 */

/** The most places (old words + 1 by new words + 1) a pair's table may hold. */
export const CELLS_MAX = 250_000;
/** The most steps of work (each place, each row that may stand at it, both ways, and each run) one pair's reading may take. */
export const WORK_MAX = 600_000;
/** The most work all of one change's pairs may take together: a few tenths of a second at most, on one thread. */
export const CHANGE_MAX = 1_500_000;
/** The most rows a pair is read with. */
export const ROWS_MAX = 16;

/**
 * @typedef {{before: string[], after: string[]}} Row a row of reads, in its words
 * @typedef {{keep: string}|{drop: string}|{add: string}|{row: number}} Step one step of a reading: `row` is the
 *   row's place in the rows given
 * @typedef {{x: number, y: number, add: boolean}} Loose an unaccounted step of a least reading: the places in the old
 *   and the new words it stands at, and whether it adds a new word (else it drops an old one)
 * @typedef {{least: number|null, covered: boolean, found: {row: number, reading: Step[]}[], loose: Loose[], work: number}} Read
 *   the fewest unaccounted words (`null` when not read), whether the pair is covered, each row found, by its place in
 *   the rows given, with a least reading that found it, the unaccounted steps of one least reading, and the work it took
 */

/** Whether a side says enough to be found: two letters or digits at least, each counted once however it is stored. */
export const worded = (words) => [...words.join("")].length >= 2;

const same = (a, b) => a.length === b.length && a.every((word, index) => word === b[index]);

/** Each place in `line` where `words` stand from it, marked in a list as long as the line and one more. */
function marks(line, words, ending) {
  const at = new Uint8Array(line.length + 1);
  for (let from = 0; from + words.length <= line.length; from += 1) {
    if (words.every((word, index) => line[from + index] === word)) at[ending ? from + words.length : from] = 1;
  }
  return at;
}

/** A pair not read. */
const UNREAD = Object.freeze({ least: null, covered: false, found: Object.freeze([]), loose: Object.freeze([]), work: 0 });
/** Thrown inside a reading that would pass its bound. */
const PAST = Symbol("past the bound");

/**
 * The pair read with `rows` (see the file's head).
 *
 * @param {string[]} out the words of what was taken out
 * @param {string[]} put the words of what was put in
 * @param {Row[]} rows
 * @param {{most?: number}} [bound] the most work this pair may take (`WORK_MAX` at most)
 * @returns {Read}
 */
export function readPair(out, put, rows, { most = WORK_MAX } = {}) {
  const n = out.length;
  const m = put.length;
  const w = m + 1;
  const limit = Math.min(most, WORK_MAX);
  // A pair not read cost the look at its words; what it would take is reckoned before anything is built for it.
  const refused = (work) => ({ ...UNREAD, work });
  if (rows.length > ROWS_MAX) return refused(n + m);
  const usable = rows.map((row, index) => ({ index, b: row.before.length, a: row.after.length, before: row.before, after: row.after })).filter((row) => worded(row.before) && worded(row.after) && !same(row.before, row.after));
  const cells = (n + 1) * w;
  const reckoned = cells * 2 * (1 + usable.length) + usable.reduce((sum, row) => sum + (n + 1) * row.b + (m + 1) * row.a, 0);
  if (cells > CELLS_MAX || reckoned > limit) return refused(n + m);
  const live = usable.map((row) => ({ ...row, startsOut: marks(out, row.before, false), startsPut: marks(put, row.after, false), endsOut: marks(out, row.before, true), endsPut: marks(put, row.after, true) }));
  // The rows whose before ends (or starts) at each old place: the only ones the table looks at there.
  const endAt = Array.from({ length: n + 1 }, (_, x) => live.filter((row) => row.endsOut[x]));
  const startAt = Array.from({ length: n + 1 }, (_, x) => live.filter((row) => row.startsOut[x]));
  const work = cells * 2 + w * endAt.reduce((sum, one, x) => sum + one.length + startAt[x].length, 0) + usable.reduce((sum, row) => sum + (n + 1) * row.b + (m + 1) * row.a, 0);

  // A cost is unaccounted words first, then kept words, the more the less: an unaccounted word weighs more than every
  // keep a reading can gain or lose by it, so of two readings the one with fewer unaccounted words always costs less.
  const LOOSE = 2 * (n + m + 1);
  const KEEP = -1;
  const FAR = Number.MAX_SAFE_INTEGER;
  // From the start: `ahead` the least to reach a place, `aheadClean` the least whose last step is kept, a row or the edge.
  const ahead = new Float64Array((n + 1) * w);
  const aheadClean = new Float64Array((n + 1) * w);
  for (let x = 0; x <= n; x += 1) {
    const ending = endAt[x];
    for (let y = 0; y <= m; y += 1) {
      const here = x * w + y;
      if (x === 0 && y === 0) continue;
      let clean = FAR;
      if (x > 0 && y > 0 && out[x - 1] === put[y - 1]) clean = ahead[here - w - 1] + KEEP;
      for (const row of ending) if (row.endsPut[y]) clean = Math.min(clean, ahead[(x - row.b) * w + (y - row.a)]);
      let least = clean;
      if (x > 0) least = Math.min(least, ahead[here - w] + LOOSE);
      if (y > 0) least = Math.min(least, ahead[here - 1] + LOOSE);
      aheadClean[here] = clean;
      ahead[here] = least;
    }
  }
  // To the end: `behind` the least from a place, `behindClean` the least whose first step is kept, a row or the edge.
  const behind = new Float64Array((n + 1) * w);
  const behindClean = new Float64Array((n + 1) * w);
  for (let x = n; x >= 0; x -= 1) {
    const starting = startAt[x];
    for (let y = m; y >= 0; y -= 1) {
      const here = x * w + y;
      if (x === n && y === m) continue;
      let clean = FAR;
      if (x < n && y < m && out[x] === put[y]) clean = behind[here + w + 1] + KEEP;
      for (const row of starting) if (row.startsPut[y]) clean = Math.min(clean, behind[(x + row.b) * w + (y + row.a)]);
      let least = clean;
      if (x < n) least = Math.min(least, behind[here + w] + LOOSE);
      if (y < m) least = Math.min(least, behind[here + 1] + LOOSE);
      behindClean[here] = clean;
      behind[here] = least;
    }
  }
  const total = ahead[n * w + m];

  /** A least reading from the start to (x, y), its last step clean. */
  const from = (x, y) => {
    const steps = [];
    let clean = true;
    while (x > 0 || y > 0) {
      const need = clean ? aheadClean[x * w + y] : ahead[x * w + y];
      const step = (() => {
        if (x > 0 && y > 0 && out[x - 1] === put[y - 1] && ahead[(x - 1) * w + y - 1] + KEEP === need) return [{ keep: out[x - 1] }, 1, 1];
        for (const row of endAt[x]) if (row.endsPut[y] && ahead[(x - row.b) * w + (y - row.a)] === need) return [{ row: row.index }, row.b, row.a];
        if (!clean && x > 0 && ahead[(x - 1) * w + y] + LOOSE === need) return [{ drop: out[x - 1] }, 1, 0];
        return [{ add: put[y - 1] }, 0, 1];
      })();
      steps.push(step[0]);
      x -= step[1];
      y -= step[2];
      clean = false;
    }
    return steps.reverse();
  };
  /** A least reading from (x, y) to the end, its first step clean when `clean`; each step with the places it stands at. */
  const to = (x, y, clean) => {
    const steps = [];
    while (x < n || y < m) {
      const need = clean ? behindClean[x * w + y] : behind[x * w + y];
      const step = (() => {
        if (x < n && y < m && out[x] === put[y] && behind[(x + 1) * w + y + 1] + KEEP === need) return [{ keep: out[x] }, 1, 1];
        for (const row of startAt[x]) if (row.startsPut[y] && behind[(x + row.b) * w + (y + row.a)] === need) return [{ row: row.index }, row.b, row.a];
        if (!clean && x < n && behind[(x + 1) * w + y] + LOOSE === need) return [{ drop: out[x] }, 1, 0];
        return [{ add: put[y] }, 0, 1];
      })();
      steps.push({ step: step[0], x, y });
      x += step[1];
      y += step[2];
      clean = false;
    }
    return steps;
  };

  /**
   * The least cost from (x, y) to (x + b, y + a) by kept words and rows alone: a run of a reading with no unaccounted
   * word, whose old and new words are a row's two sides. Its work is counted.
   */
  let more = 0;
  const run = (x0, y0, b, a) => {
    const wide = a + 1;
    more += (b + 1) * wide;
    if (work + more > limit) throw PAST;
    const best = new Float64Array((b + 1) * wide).fill(FAR);
    best[0] = 0;
    for (let i = 0; i <= b; i += 1) {
      const ending = endAt[x0 + i];
      more += wide * (1 + ending.length);
      for (let j = 0; j <= a; j += 1) {
        if (i === 0 && j === 0) continue;
        const x = x0 + i;
        const y = y0 + j;
        let least = FAR;
        if (i > 0 && j > 0 && out[x - 1] === put[y - 1] && best[(i - 1) * wide + j - 1] < FAR) least = best[(i - 1) * wide + j - 1] + KEEP;
        for (const row of ending) if (row.endsPut[y] && row.b <= i && row.a <= j && best[(i - row.b) * wide + (j - row.a)] < least) least = best[(i - row.b) * wide + (j - row.a)];
        best[i * wide + j] = least;
      }
    }
    return best[b * wide + a];
  };

  const found = [];
  try {
    for (const row of live) {
      let hit = null;
      // Each place a row may stand at is looked at: counted, and past the bound the pair is not read.
      more += 1;
      for (let x = 0; x <= n && !hit; x += 1) {
        if (!row.startsOut[x]) continue;
        for (let y = 0; y <= m; y += 1) {
          if (!row.startsPut[y]) continue;
          more += 1;
          const sides = aheadClean[x * w + y] + behindClean[(x + row.b) * w + (y + row.a)];
          if (sides >= FAR) continue;
          // Applied itself, or its sides are a run of a least reading that holds rows and kept words alone.
          if (sides === total || (sides + KEEP * Math.min(row.a, row.b) <= total && sides + run(x, y, row.b, row.a) === total)) {
            hit = [x, y];
            break;
          }
        }
      }
      if (hit) found.push({ row: row.index, reading: [...from(hit[0], hit[1]), { row: row.index }, ...to(hit[0] + row.b, hit[1] + row.a, true).map((one) => one.step)] });
    }
  } catch (error) {
    if (error === PAST) return refused(work + more);
    throw error;
  }
  found.sort((a, b) => a.row - b.row);
  const least = Math.max(0, Math.ceil(total / LOOSE));
  const loose = least === 0 ? [] : to(0, 0, false).filter((one) => "drop" in one.step || "add" in one.step).map((one) => ({ x: one.x, y: one.y, add: "add" in one.step }));
  return { least, covered: least === 0 && found.length > 0, found, loose, work: work + more };
}
