/**
 * What a hand on a device may do to the canvas, by instrument.
 *
 * `LOOKS` is where the person is looking: the sheet, the slide or the file in front, and what the preview
 * on the device reported. Those stay on the device. `HANDS` is the changes an instrument's view makes when a
 * person works on it by hand, each with the fields a view gives it; taking back and putting back belong to
 * every instrument. The big screen makes nothing else that a device asks for: the rest of an instrument's
 * vocabulary, and the other fields of these changes, are her tools', not a hand's. `HERE` is what a hand
 * makes at the big screen and nowhere else.
 */

/** @type {Readonly<Record<string, readonly string[]>>} */
export const LOOKS = Object.freeze({ sheet: ["front"], slides: ["show"], board: [], code: ["show", "ran"] });

/**
 * Each change a hand makes, with the fields it may carry beside its name.
 * @type {Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>}
 */
export const HANDS = Object.freeze({
  sheet: { set: ["sheet", "cells"], write: ["sheet", "start", "rows"], clear: ["sheet", "range"], format: ["sheet", "range", "bold", "number"] },
  // A hand rewords, moves or deletes the slide it names by its id (`meant`): it adds none.
  slides: { set_slide: ["slide", "meant", "title", "subtitle", "image", "notes", "bullets", "right"], move_slide: ["slide", "meant", "to"], delete_slide: ["slide", "meant"] },
  // A hand makes a note, words it, puts it somewhere and takes it away.
  board: { put: ["id", "kind", "text", "x", "y", "front"], change: ["ids", "remove"] },
  code: { write: ["path", "content", "base"], rename: ["path", "to"], remove: ["path"] },
});

/**
 * Changes a view makes by hand that no device may send: they are made at the big screen only. The board's
 * ink is drawn, rubbed out and cleared there.
 * @type {Readonly<Record<string, readonly string[]>>}
 */
export const HERE = Object.freeze({ sheet: [], slides: [], board: ["ink"], code: [] });

const EITHER = ["undo", "redo"];

/** What a field of a change by hand must be, where the name alone does not say it. */
const MUST = {
  slides: (name, op) => typeof op.meant === "string" && op.meant !== "",
  board: (name, op) => (name === "put" ? op.kind === undefined || op.kind === "sticky" : op.remove === true),
};

/**
 * Whether a change is one a hand on a device may make on an instrument: one of the changes a view makes by
 * hand, carrying no field a view does not give it.
 * @param {string} instrument @param {unknown} op the change
 */
export function handMay(instrument, op) {
  if (!op || typeof op !== "object" || Array.isArray(op) || !Object.hasOwn(HANDS, instrument)) return false;
  const { op: name, ...fields } = /** @type {Record<string, unknown>} */ (op);
  if (typeof name !== "string") return false;
  // Taken back and put back one step at a time, as a hand does.
  if (EITHER.includes(name)) return Object.keys(fields).length === 0;
  if (!Object.hasOwn(HANDS[instrument], name)) return false;
  const may = HANDS[instrument][name];
  if (!Object.keys(fields).every((field) => may.includes(field))) return false;
  return !Object.hasOwn(MUST, instrument) || MUST[instrument](name, fields);
}

/**
 * Whether a change says only where the person is looking, and stays where it was made.
 * @param {string} instrument @param {unknown} name the change's `op`
 */
export const isLook = (instrument, name) => typeof name === "string" && Object.hasOwn(LOOKS, instrument) && LOOKS[instrument].includes(name);
