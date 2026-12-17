/**
 * The few words that show a person what a mark of theirs was read as, made to fit their room.
 *
 * An instrument names a place by what kind of thing it is, whose it is and what it says. Where that is too
 * long for the room, it is the thing's own words that give way, and the rest of the phrase stays whole: the
 * kind, whose it is and the small words that say how it lies. Pure: no DOM, no state.
 */

/**
 * A thing's own words within a phrase: the part that gives way where the phrase is too long.
 * @typedef {{own: string, cut: (text: string, most: number) => string}} Own
 */

/**
 * A phrase in order: a string stays whole, and a thing's own words give way.
 * @typedef {Array<string | Own>} Phrase
 */

/** A text of at most `most` characters: its end gives way, and a mark says so. Never half of a character that takes two. */
function clip(text, most) {
  if (text.length <= most) return text;
  const kept = text.slice(0, Math.max(1, most - 1));
  const end = kept.charCodeAt(kept.length - 1);
  return `${(end >= 0xd800 && end <= 0xdbff ? kept.slice(0, -1) : kept).trimEnd()}…`;
}

/**
 * How `room` is shared out among texts of these lengths: a short one takes what it needs, and the long ones
 * share the rest.
 *
 * @param {number[]} lengths
 * @param {number} room
 * @returns {number[]} what each may take, in the order given
 */
export function shares(lengths, room) {
  const out = [];
  let left = room;
  lengths
    .map((length, i) => ({ length, i }))
    .sort((a, b) => a.length - b.length || a.i - b.i)
    .forEach((each, done) => {
      out[each.i] = Math.min(each.length, Math.floor(left / (lengths.length - done)));
      left -= out[each.i];
    });
  return out;
}

/**
 * A thing's own words, for a phrase that may have to be fitted.
 *
 * @param {string} text
 * @param {(text: string, most: number) => string} [cut] how they give way: at their end, where none is given
 * @returns {Own}
 */
export const own = (text, cut = clip) => ({ own: text, cut });

/**
 * A phrase fitted to `room` characters. Whole where it fits. Where it does not, the things' own words share
 * the room that the rest of the phrase leaves, each cut to its share. The rest is never cut: a phrase whose
 * rest leaves the things' words no room is its maker's to keep shorter.
 *
 * @param {Phrase} phrase
 * @param {number} room
 * @returns {string}
 */
export function fitted(phrase, room) {
  const whole = phrase.map((part) => (typeof part === "string" ? part : part.own)).join("");
  if (whole.length <= room) return whole;
  const owned = phrase.filter((part) => typeof part !== "string");
  const kept = whole.length - owned.reduce((sum, part) => sum + part.own.length, 0);
  const each = shares(owned.map((part) => part.own.length), Math.max(0, room - kept));
  return phrase.map((part) => (typeof part === "string" ? part : part.cut(part.own, each[owned.indexOf(part)]))).join("");
}
