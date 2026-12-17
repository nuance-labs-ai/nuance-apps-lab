/**
 * A browser's picture of the page, read as pixels, for the pen's looks at it (pen-shots.mjs). No library: a
 * picture a browser takes is a PNG of eight bits a channel, not interlaced, and that much is read here.
 */
import { inflateSync } from "node:zlib";

/**
 * @typedef {object} Picture
 * @property {number} wide
 * @property {number} tall
 * @property {number} channels 3, or 4 with how solid each pixel is
 * @property {Buffer} data the pixels, row by row from the top
 */

/**
 * @param {Buffer} png
 * @returns {Picture}
 */
export function read(png) {
  let wide = 0;
  let tall = 0;
  let channels = 0;
  const packed = [];
  // Eight bytes say it is a PNG. Then parts: a length, a name, a body, a check.
  for (let at = 8; at < png.length; ) {
    const size = png.readUInt32BE(at);
    const name = png.toString("latin1", at + 4, at + 8);
    const body = png.subarray(at + 8, at + 8 + size);
    if (name === "IHDR") {
      wide = body.readUInt32BE(0);
      tall = body.readUInt32BE(4);
      channels = body[9] === 6 ? 4 : body[9] === 2 ? 3 : 0;
      if (body[8] !== 8 || !channels || body[12] !== 0) throw new Error(`a picture of a kind this does not read: ${body[8]} bits, colour type ${body[9]}, interlace ${body[12]}`);
    } else if (name === "IDAT") packed.push(body);
    at += 12 + size;
  }
  const lines = inflateSync(Buffer.concat(packed));
  const row = wide * channels;
  const data = Buffer.alloc(row * tall);
  // Each row is written as its difference from what stands left of, above, or left of and above each byte.
  for (let y = 0; y < tall; y += 1) {
    const how = lines[y * (row + 1)];
    const from = y * (row + 1) + 1;
    const to = y * row;
    for (let x = 0; x < row; x += 1) {
      const left = x >= channels ? data[to + x - channels] : 0;
      const up = y > 0 ? data[to + x - row] : 0;
      const corner = x >= channels && y > 0 ? data[to + x - row - channels] : 0;
      let guess = 0;
      if (how === 1) guess = left;
      else if (how === 2) guess = up;
      else if (how === 3) guess = (left + up) >> 1;
      else if (how === 4) {
        const flat = left + up - corner;
        const [byLeft, byUp, byCorner] = [Math.abs(flat - left), Math.abs(flat - up), Math.abs(flat - corner)];
        guess = byLeft <= byUp && byLeft <= byCorner ? left : byUp <= byCorner ? up : corner;
      }
      data[to + x] = (lines[from + x] + guess) & 255;
    }
  }
  return { wide, tall, channels, data };
}

/**
 * The colour at a place of a picture, as red, green and blue.
 *
 * @param {Picture} picture
 * @param {number} x
 * @param {number} y
 * @returns {[number, number, number]}
 */
export function at(picture, x, y) {
  const column = Math.min(picture.wide - 1, Math.max(0, Math.round(x)));
  const line = Math.min(picture.tall - 1, Math.max(0, Math.round(y)));
  const i = (line * picture.wide + column) * picture.channels;
  return [picture.data[i], picture.data[i + 1], picture.data[i + 2]];
}

/** How far two colours are apart: the most any of red, green and blue differs. */
export const far = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));

/**
 * How many pixels of two pictures of one size differ by more than `by` in a channel, inside a box of them
 * (the whole picture when none is given), and where the first of them is.
 *
 * @param {Picture} a
 * @param {Picture} b
 * @param {{left?: number, top?: number, right?: number, bottom?: number}} [box]
 * @param {number} [by]
 * @returns {{count: number, first: [number, number] | null}}
 */
export function apart(a, b, box = {}, by = 0) {
  if (a.wide !== b.wide || a.tall !== b.tall) throw new Error(`two pictures of different sizes: ${a.wide} by ${a.tall}, and ${b.wide} by ${b.tall}`);
  const { left = 0, top = 0, right = a.wide, bottom = a.tall } = box;
  let count = 0;
  let first = null;
  for (let y = Math.max(0, Math.round(top)); y < Math.min(a.tall, Math.round(bottom)); y += 1) {
    for (let x = Math.max(0, Math.round(left)); x < Math.min(a.wide, Math.round(right)); x += 1) {
      if (far(at(a, x, y), at(b, x, y)) <= by) continue;
      count += 1;
      first ??= [x, y];
    }
  }
  return { count, first };
}
