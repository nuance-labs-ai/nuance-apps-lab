/**
 * The words on the map as the layout sees them: the faces they are measured
 * in, a name without its article, and a line of words broken to fit a width.
 *
 * Nothing here knows about the page: a way to measure text goes in.
 */

/**
 * The faces text is measured in, as `measure` is asked: a weight and a size. A verb is measured in the heaviest
 * weight it is drawn in, the one a picked link's verb and the link in play's wear, so its plate holds its words
 * in any of them; `said` is the lighter weight it wears otherwise, in which a line of its words is shorter.
 */
export const FACE = { name: "500 13px", thing: "400 13px", label: "400 12px", verb: "500 12px", said: "400 12px" };
/** What the tracking of an area's name adds to each of its letters (0.06em of 12px). */
export const TRACKING = 0.72;

const ARTICLE = /^(The|A|An) (.)/;

/**
 * A part's name without its article, as a narrow card writes it: "Desk", "Persona's session".
 *
 * @param {string} name
 * @returns {string}
 */
export const bare = (name) => name.replace(ARTICLE, (whole, article, first) => first.toUpperCase());

/**
 * A text broken at its spaces into lines no wider than `room`, as a page breaks it: each line takes the words
 * that fit, and a word wider than the room has a line to itself.
 *
 * @param {string} text
 * @param {number} room the widest a line may be
 * @param {(text: string, font: string) => number} measure
 * @param {string} font
 * @returns {{lines: number, width: number}} how many lines, and how wide the widest is
 */
export function broken(text, room, measure, font) {
  let [lines, run, width] = [1, "", 0];
  for (const word of text.split(" ")) {
    const next = run ? `${run} ${word}` : word;
    if (run && measure(next, font) > room) {
      width = Math.max(width, measure(run, font));
      [lines, run] = [lines + 1, word];
    } else run = next;
  }
  return { lines, width: Math.max(width, measure(run, font)) };
}
