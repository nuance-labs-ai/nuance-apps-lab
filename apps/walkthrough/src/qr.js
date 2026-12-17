/**
 * A QR code for a short address, as a square of dark and light modules.
 *
 * It writes one kind of code: the text's bytes (byte mode), in the smallest
 * of versions 1 to 6 that holds them, at error-correction level M, which
 * mends 15% of a code that is read badly. An address of this server on a
 * private network with a code after it is 30 to 40 characters, which is
 * version 3: 29 modules a side. Version 6 holds 106 bytes; a longer text is
 * refused.
 *
 * The square is plain numbers, and runs in Node as on the page: `pathOf`
 * writes it as one SVG path for the page to draw in its own ink.
 */

/** How each version is cut at level M: `blocks` blocks of `data` data codewords, each with `ec` correction codewords. */
const VERSIONS = [
  null,
  { blocks: 1, data: 16, ec: 10 },
  { blocks: 1, data: 28, ec: 16 },
  { blocks: 1, data: 44, ec: 26 },
  { blocks: 2, data: 32, ec: 18 },
  { blocks: 2, data: 43, ec: 24 },
  { blocks: 4, data: 27, ec: 16 },
];
/** The two bits that say level M in a code's format. */
const LEVEL_M = 0b00;
/** How many bits are left over after the last codeword, by version. */
const REMAINDER = [0, 0, 7, 7, 7, 7, 7];

/** The most bytes a code written here holds. */
export const BYTES_MAX = VERSIONS[6].blocks * VERSIONS[6].data - 2;

// ───────────── the field the correction is counted in: GF(256), x⁸ + x⁴ + x³ + x² + 1 ─────────────

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
for (let power = 0, value = 1; power < 255; power += 1) {
  EXP[power] = value;
  LOG[value] = power;
  value <<= 1;
  if (value & 0x100) value ^= 0x11d;
}
for (let power = 255; power < 512; power += 1) EXP[power] = EXP[power - 255];
const times = (a, b) => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);

/** The polynomial whose roots are the first `count` powers of 2, highest term first, without its leading 1. */
function generator(count) {
  let poly = [1];
  for (let root = 0; root < count; root += 1) {
    const next = new Array(poly.length + 1).fill(0);
    for (let at = 0; at < poly.length; at += 1) {
      next[at] ^= poly[at];
      next[at + 1] ^= times(poly[at], EXP[root]);
    }
    poly = next;
  }
  return poly.slice(1);
}

/** The correction codewords for one block of data: what is left when the data is divided by the generator. */
function correction(data, count) {
  const divisor = generator(count);
  const rest = new Array(count).fill(0);
  for (const byte of data) {
    const lead = byte ^ rest.shift();
    rest.push(0);
    for (let at = 0; at < count; at += 1) rest[at] ^= times(divisor[at], lead);
  }
  return rest;
}

// ───────────── the codewords ─────────────

/** The smallest version that holds `count` bytes, or 0 for more than any does. */
function versionFor(count) {
  for (let version = 1; version < VERSIONS.length; version += 1) {
    const { blocks, data } = VERSIONS[version];
    // Four bits say the mode and eight the count: two bytes, less a half that the terminator may go without.
    if (count + 2 <= blocks * data) return version;
  }
  return 0;
}

/** Every codeword of the code in the order it is laid down: the blocks' data taken in turn, then their correction. */
function codewords(bytes, version) {
  const { blocks, data, ec } = VERSIONS[version];
  const room = blocks * data;
  const bits = [];
  const write = (value, width) => {
    for (let at = width - 1; at >= 0; at -= 1) bits.push((value >> at) & 1);
  };
  write(0b0100, 4);
  write(bytes.length, 8);
  for (const byte of bytes) write(byte, 8);
  // The terminator, as much of it as there is room for, then up to a whole byte.
  write(0, Math.min(4, room * 8 - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);
  const whole = [];
  for (let at = 0; at < bits.length; at += 8) whole.push(bits.slice(at, at + 8).reduce((value, bit) => (value << 1) | bit, 0));
  for (let pad = 0; whole.length < room; pad += 1) whole.push(pad % 2 === 0 ? 0xec : 0x11);

  const cut = [];
  for (let block = 0; block < blocks; block += 1) {
    const own = whole.slice(block * data, (block + 1) * data);
    cut.push({ data: own, ec: correction(own, ec) });
  }
  const laid = [];
  for (let at = 0; at < data; at += 1) for (const block of cut) laid.push(block.data[at]);
  for (let at = 0; at < ec; at += 1) for (const block of cut) laid.push(block.ec[at]);
  return laid;
}

// ───────────── the square ─────────────

/**
 * The square with everything in it that is not data: the three finders with the light around them, the two
 * timing lines, the alignment mark, the dark module, and the room the format is written in. `kept` marks every
 * module that is taken, so that the data goes round them.
 */
function frame(version) {
  const size = 17 + 4 * version;
  const dark = Array.from({ length: size }, () => new Array(size).fill(false));
  const kept = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (row, column, on) => {
    if (row < 0 || column < 0 || row >= size || column >= size) return;
    dark[row][column] = on;
    kept[row][column] = true;
  };
  // A finder, with its light edge: rings at distance 0–1, 3 and (light) 2 and 4 from its middle.
  const finder = (row, column) => {
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const ring = Math.max(Math.abs(dx), Math.abs(dy));
        set(row + dy, column + dx, ring !== 2 && ring !== 4);
      }
    }
  };
  finder(3, 3);
  finder(3, size - 4);
  finder(size - 4, 3);
  for (let at = 8; at < size - 8; at += 1) {
    set(6, at, at % 2 === 0);
    set(at, 6, at % 2 === 0);
  }
  if (version >= 2) {
    const middle = size - 7;
    for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) set(middle + dy, middle + dx, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }
  // Where the format goes, kept light until it is written; and the one module that is always dark.
  for (let at = 0; at < 9; at += 1) {
    if (!kept[8][at]) set(8, at, false);
    if (!kept[at][8]) set(at, 8, false);
  }
  for (let at = 0; at < 8; at += 1) {
    set(8, size - 1 - at, false);
    set(size - 1 - at, 8, false);
  }
  set(size - 8, 8, true);
  return { size, dark, kept };
}

/** The eight masks: whether the module at a row and a column is turned over. */
const MASKS = [
  (row, column) => (row + column) % 2 === 0,
  (row) => row % 2 === 0,
  (row, column) => column % 3 === 0,
  (row, column) => (row + column) % 3 === 0,
  (row, column) => (Math.floor(row / 2) + Math.floor(column / 3)) % 2 === 0,
  (row, column) => ((row * column) % 2) + ((row * column) % 3) === 0,
  (row, column) => (((row * column) % 2) + ((row * column) % 3)) % 2 === 0,
  (row, column) => (((row + column) % 2) + ((row * column) % 3)) % 2 === 0,
];

/** The fifteen bits of a code's format: its level and its mask, with the ten bits that guard them. */
function formatBits(mask) {
  const said = (LEVEL_M << 3) | mask;
  let rest = said << 10;
  for (let at = 14; at >= 10; at -= 1) if ((rest >> at) & 1) rest ^= 0x537 << (at - 10);
  return ((said << 10) | rest) ^ 0x5412;
}

/** The square for one mask: the codewords laid down in the frame, masked, with the format written in. */
function drawn(version, laid, mask) {
  const { size, dark, kept } = frame(version);
  const bits = [];
  for (const byte of laid) for (let at = 7; at >= 0; at -= 1) bits.push((byte >> at) & 1);
  for (let at = 0; at < REMAINDER[version]; at += 1) bits.push(0);
  // Two columns at a time from the right edge, up and then down, past the upright timing line.
  let next = 0;
  let up = true;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right -= 1;
    for (let step = 0; step < size; step += 1) {
      const row = up ? size - 1 - step : step;
      for (const column of [right, right - 1]) {
        if (kept[row][column]) continue;
        dark[row][column] = (bits[next] === 1) !== MASKS[mask](row, column);
        next += 1;
      }
    }
    up = !up;
  }
  const format = formatBits(mask);
  const bit = (at) => ((format >> at) & 1) === 1;
  // One copy round the first finder, the other split between the other two.
  for (let at = 0; at <= 5; at += 1) dark[8][at] = bit(14 - at);
  dark[8][7] = bit(8);
  dark[8][8] = bit(7);
  dark[7][8] = bit(6);
  for (let at = 0; at <= 5; at += 1) dark[5 - at][8] = bit(5 - at);
  for (let at = 0; at <= 6; at += 1) dark[size - 1 - at][8] = bit(14 - at);
  for (let at = 0; at <= 7; at += 1) dark[8][size - 8 + at] = bit(7 - at);
  return dark;
}

/** How hard a square is to read, as the standard counts it: the mask with the least is the one written. */
function penalty(dark) {
  const size = dark.length;
  let points = 0;
  const lines = [];
  for (let at = 0; at < size; at += 1) {
    lines.push(dark[at]);
    lines.push(dark.map((row) => row[at]));
  }
  for (const line of lines) {
    // Five or more of one kind in a row; and a finder's 1:1:3:1:1 with four light beside it.
    for (let at = 0, run = 1; at < size; at += 1, run += 1) {
      if (at + 1 < size && line[at + 1] === line[at]) continue;
      if (run >= 5) points += run - 2;
      run = 0;
    }
    for (let at = 0; at + 11 <= size; at += 1) {
      const window = line.slice(at, at + 11).map((on) => (on ? "1" : "0")).join("");
      if (window === "10111010000" || window === "00001011101") points += 40;
    }
  }
  let darks = 0;
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < size; column += 1) {
      if (dark[row][column]) darks += 1;
      if (row + 1 < size && column + 1 < size) {
        const one = dark[row][column];
        if (dark[row][column + 1] === one && dark[row + 1][column] === one && dark[row + 1][column + 1] === one) points += 3;
      }
    }
  }
  return points + Math.floor(Math.abs((darks * 100) / (size * size) - 50) / 5) * 10;
}

/**
 * @typedef {object} Code
 * @property {number} version 1 to 6
 * @property {number} size the modules on a side: 17 + 4 × version
 * @property {number} mask which of the eight masks it is written with
 * @property {boolean[][]} modules the square, by row and column: `true` is dark
 */

/**
 * The QR code of a text.
 *
 * @param {string} text
 * @param {object} [options]
 * @param {number} [options.mask] write it with this mask, 0 to 7, whichever reads best: for a check against
 *   another encoder, which may choose another
 * @returns {Code|null} `null` for a text of more bytes than `BYTES_MAX`
 */
export function qrOf(text, { mask } = {}) {
  const bytes = [...new TextEncoder().encode(String(text))];
  const version = versionFor(bytes.length);
  if (version === 0) return null;
  const laid = codewords(bytes, version);
  let best = null;
  for (const one of mask === undefined ? MASKS.keys() : [mask]) {
    const modules = drawn(version, laid, one);
    const points = penalty(modules);
    if (best === null || points < best.points) best = { mask: one, modules, points };
  }
  return { version, size: 17 + 4 * version, mask: best.mask, modules: best.modules };
}

/** The light the standard asks for round a code, in modules. */
export const QUIET = 4;

/**
 * A code as one SVG path, a square for each run of dark modules, in a box of `size + 2 × quiet` units a side.
 *
 * @param {Code} code
 * @param {number} [quiet]
 * @returns {{d: string, box: number}} the path's data, and the side of the box it is drawn in
 */
export function pathOf(code, quiet = QUIET) {
  const parts = [];
  code.modules.forEach((row, at) => {
    for (let start = 0; start < row.length; start += 1) {
      if (!row[start]) continue;
      let end = start;
      while (end + 1 < row.length && row[end + 1]) end += 1;
      parts.push(`M${start + quiet} ${at + quiet}h${end - start + 1}v1h-${end - start + 1}z`);
      start = end;
    }
  });
  return { d: parts.join(""), box: code.size + 2 * quiet };
}
