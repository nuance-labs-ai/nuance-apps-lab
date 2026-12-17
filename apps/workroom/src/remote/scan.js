/**
 * A code to scan for a short text, such as an address on a local network: the two-dimensional matrix code of
 * ISO/IEC 18004, which a phone's camera reads. No DOM.
 *
 * Bytes, error correction M (a code read off a screen across a room loses little), versions 1 to 6: up to 106
 * bytes. The code is a square of modules, dark or light; `scanCode` answers them, and `scanPath` an SVG path
 * of the dark ones.
 */

/** For each version at level M: the data codewords of each block, and the error-correction codewords each block is given. */
const VERSIONS = [
  null,
  { blocks: [16], ec: 10 },
  { blocks: [28], ec: 16 },
  { blocks: [44], ec: 26 },
  { blocks: [32, 32], ec: 18 },
  { blocks: [43, 43], ec: 24 },
  { blocks: [27, 27, 27, 27], ec: 16 },
];
/** The most bytes a code of these versions holds. */
export const MOST = 106;
/** The light margin a reader needs round a code, in modules. */
export const QUIET = 4;

// The field the error correction is worked in: 2^8 with the polynomial x^8 + x^4 + x^3 + x^2 + 1.
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i += 1) {
  EXP[i] = x;
  LOG[x] = i;
  x <<= 1;
  if (x & 0x100) x ^= 0x11d;
}
for (let i = 255; i < 512; i += 1) EXP[i] = EXP[i - 255];
const times = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

/** The error-correction codewords of one block: the remainder of its data over the generator of that degree. */
function correction(data, degree) {
  // The generator: (x - 1)(x - a)(x - a^2)... as its coefficients below the leading one.
  const generator = new Uint8Array(degree);
  generator[degree - 1] = 1;
  for (let i = 0, root = 1; i < degree; i += 1) {
    for (let j = 0; j < degree; j += 1) {
      generator[j] = times(generator[j], root);
      if (j + 1 < degree) generator[j] ^= generator[j + 1];
    }
    root = times(root, 2);
  }
  const rest = new Uint8Array(degree);
  for (const byte of data) {
    const factor = byte ^ rest[0];
    rest.copyWithin(0, 1);
    rest[degree - 1] = 0;
    for (let j = 0; j < degree; j += 1) rest[j] ^= times(generator[j], factor);
  }
  return rest;
}

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** The fifteen bits that say the level (M) and the mask, with their own error correction. */
function formatBits(mask) {
  const data = mask; // level M is written as 00
  let rest = data;
  for (let i = 0; i < 10; i += 1) rest = (rest << 1) ^ ((rest >>> 9) * 0x537);
  return ((data << 10) | rest) ^ 0x5412;
}

/** How hard a finished code is to read, by the standard's four counts: the mask with the least is used. */
function penalty(rows) {
  const size = rows.length;
  let total = 0;
  const line = (at) => {
    let run = 1;
    for (let i = 1; i <= size; i += 1) {
      if (i < size && at(i) === at(i - 1)) run += 1;
      else {
        if (run >= 5) total += 3 + (run - 5);
        run = 1;
      }
    }
    // A finder's own 1:1:3:1:1 with four light modules beside it reads as one where none is.
    for (let i = 0; i + 10 < size; i += 1) {
      const bits = [];
      for (let j = 0; j < 11; j += 1) bits.push(at(i + j) ? 1 : 0);
      const text = bits.join("");
      if (text === "10111010000" || text === "00001011101") total += 40;
    }
  };
  for (let y = 0; y < size; y += 1) line((x) => rows[y][x]);
  for (let x = 0; x < size; x += 1) line((y) => rows[y][x]);
  let dark = 0;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (rows[y][x]) dark += 1;
      if (x + 1 < size && y + 1 < size && rows[y][x] === rows[y][x + 1] && rows[y][x] === rows[y + 1][x] && rows[y][x] === rows[y + 1][x + 1]) total += 3;
    }
  }
  total += Math.floor(Math.abs((dark * 100) / (size * size) - 50) / 5) * 10;
  return total;
}

/**
 * The code for a text.
 * @param {string} text
 * @returns {{size: number, version: number, mask: number, rows: boolean[][]}} `rows[y][x]` is true for a dark module
 */
export function scanCode(text) {
  const bytes = new TextEncoder().encode(String(text));
  if (bytes.length > MOST) throw new RangeError(`a code of these sizes holds ${MOST} bytes, and this text is ${bytes.length}`);
  const version = VERSIONS.findIndex((each) => each && bytes.length <= each.blocks.reduce((sum, n) => sum + n, 0) - 2);
  const { blocks, ec } = VERSIONS[version];
  const room = blocks.reduce((sum, n) => sum + n, 0);

  // The data: the mode (bytes), how many, the bytes, an end, and padding to the room there is.
  const bits = [];
  const push = (value, length) => {
    for (let i = length - 1; i >= 0; i -= 1) bits.push((value >>> i) & 1);
  };
  push(0b0100, 4);
  push(bytes.length, 8);
  for (const byte of bytes) push(byte, 8);
  push(0, Math.min(4, room * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  for (let pad = 0xec; bits.length < room * 8; pad ^= 0xec ^ 0x11) push(pad, 8);
  const data = new Uint8Array(room);
  for (let i = 0; i < bits.length; i += 1) data[i >>> 3] |= bits[i] << (7 - (i & 7));

  // Its blocks, each with its error correction, dealt out a codeword at a time.
  const parts = [];
  for (let i = 0, from = 0; i < blocks.length; from += blocks[i], i += 1) {
    const block = data.subarray(from, from + blocks[i]);
    parts.push({ block, rest: correction(block, ec) });
  }
  const stream = [];
  for (let i = 0; i < Math.max(...blocks); i += 1) for (const part of parts) if (i < part.block.length) stream.push(part.block[i]);
  for (let i = 0; i < ec; i += 1) for (const part of parts) stream.push(part.rest[i]);

  // The square: what every code of this size has, then the data, then the mask and what says which.
  const size = 17 + version * 4;
  const rows = Array.from({ length: size }, () => new Array(size).fill(false));
  const fixed = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (x, y, dark) => {
    rows[y][x] = dark;
    fixed[y][x] = true;
  };
  const finder = (cx, cy) => {
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const far = Math.max(Math.abs(dx), Math.abs(dy));
        set(x, y, far !== 2 && far !== 4);
      }
    }
  };
  for (let i = 0; i < size; i += 1) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  finder(3, 3);
  finder(size - 4, 3);
  finder(3, size - 4);
  if (version >= 2) {
    const at = size - 7;
    for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) set(at + dx, at + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }
  const format = (mask) => {
    const say = formatBits(mask);
    const bit = (i) => ((say >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i += 1) set(8, i, bit(i));
    set(8, 7, bit(6));
    set(8, 8, bit(7));
    set(7, 8, bit(8));
    for (let i = 9; i < 15; i += 1) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i += 1) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i += 1) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  format(0);

  // The data goes up and down the square in columns two modules wide, from the right, round what is fixed.
  let next = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step += 1) {
      for (let j = 0; j < 2; j += 1) {
        const x = right - j;
        const up = ((right + 1) & 2) === 0;
        const y = up ? size - 1 - step : step;
        if (fixed[y][x]) continue;
        rows[y][x] = next < stream.length * 8 ? ((stream[next >>> 3] >>> (7 - (next & 7))) & 1) === 1 : false;
        next += 1;
      }
    }
  }

  const masked = (mask) => {
    for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) if (!fixed[y][x] && MASKS[mask](x, y)) rows[y][x] = !rows[y][x];
  };
  let best = 0;
  let least = Infinity;
  for (let mask = 0; mask < 8; mask += 1) {
    masked(mask);
    format(mask);
    const score = penalty(rows);
    if (score < least) {
      least = score;
      best = mask;
    }
    masked(mask); // taken off again: a mask laid twice is no mask
  }
  masked(best);
  format(best);
  return { size, version, mask: best, rows };
}

/**
 * The dark modules of a text's code as one SVG path, in a square `side` units wide with the light margin a
 * reader needs.
 * @param {string} text
 * @returns {{side: number, d: string}}
 */
export function scanPath(text) {
  const { size, rows } = scanCode(text);
  const parts = [];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!rows[y][x]) continue;
      // One stroke for each run of dark modules in a row.
      let run = 1;
      while (x + run < size && rows[y][x + run]) run += 1;
      parts.push(`M${x + QUIET} ${y + QUIET}h${run}v1h-${run}z`);
      x += run - 1;
    }
  }
  return { side: size + QUIET * 2, d: parts.join("") };
}
