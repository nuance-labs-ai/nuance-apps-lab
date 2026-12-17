/**
 * The plan of a started project: the things the person will have, each in
 * one state, which is the project's map. It is never drawn again after a
 * build; its things change state as files that build them are written, as a
 * change keeps a step, and as the made page's check says what drew.
 *
 * - planned: on the plan, nothing of it written
 * - building: a file that builds it was written in the change that is open
 * - built: a step kept a file that builds it
 * - missing: built, and the made page's check found it not drawn ("didn't show")
 *
 * Pure: a plan in, a new plan out. Its owner is the project's changes
 * (`change.js`), which keeps it with each step (`steps.js`).
 */
import { FILE_NAME, speakable } from "../../make/words.js";

export const STATES = Object.freeze(["planned", "building", "built", "missing"]);
/** The most things a plan holds, later and settled lines it keeps, and the longest of each line. */
export const THINGS_MAX = 12;
const LINES_MAX = 8;
const FIELD_MAX = 120;
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

/**
 * @typedef {{id: string, name: string, says: string, area: "see"|"knows", state: "planned"|"building"|"built"|"missing"}} Thing
 * @typedef {{things: Thing[], later: string[], settled: string[], minutes: number}} Plan
 */

/** A plan with nothing on it: a project started before any plan stood. */
export const EMPTY = Object.freeze({ things: Object.freeze([]), later: Object.freeze([]), settled: Object.freeze([]), minutes: 0 });

const text = (value, max) => typeof value === "string" && value.trim() !== "" && value.length <= max;
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * The plan a call settled before the go-ahead (`pending.js`), as the started project's: every thing planned.
 *
 * @param {{things: {id: string, name: string, says: string, area: "see"|"knows"}[], later: string[], minutes: number}|null} plan
 * @param {string[]} settled
 * @returns {Plan}
 */
export function planOf(plan, settled = []) {
  if (!plan) return { ...EMPTY, settled: [...settled] };
  return { things: plan.things.map((thing) => ({ ...thing, state: "planned" })), later: [...plan.later], settled: [...settled], minutes: plan.minutes };
}

/**
 * A `plan` call on a started project, checked, as the project's new plan: things it keeps keep their state, new
 * ones are planned. Or why it is not one, in words the model can act on.
 *
 * @param {unknown} input
 * @param {Plan} current
 * @returns {{ok: true, plan: Plan}|{ok: false, why: string}}
 */
export function replan(input, current) {
  const no = (why) => ({ ok: false, why });
  if (!isObject(input) || !Array.isArray(input.things) || input.things.length === 0 || input.things.length > THINGS_MAX) return no(`things must be a list of 1 to ${THINGS_MAX} things the person will have`);
  const things = [];
  for (const [at, thing] of input.things.entries()) {
    if (!isObject(thing) || typeof thing.id !== "string" || !ID.test(thing.id)) return no(`thing ${at + 1}: id must be small letters, digits and dashes, the data-part it marks`);
    if (!text(thing.name, FIELD_MAX) || !text(thing.says, FIELD_MAX)) return no(`thing ${at + 1} needs a name and what it shows, in the person's words`);
    if (thing.area !== "see" && thing.area !== "knows") return no(`thing ${at + 1}: area must be see (what the person sees) or knows (what it knows)`);
    for (const words of [thing.name, thing.says]) {
      if (FILE_NAME.test(words)) return no(`A plan names things the person sees, never files or paths: “${words}”.`);
      if (!speakable(words)) return no("Write it as the person would say it: no number of seven digits or more, no path or slash, and no model's or company's name.");
    }
    const was = current.things.find((one) => one.id === thing.id);
    things.push({ id: thing.id, name: thing.name.trim(), says: thing.says.trim(), area: thing.area, state: was?.state ?? "planned" });
  }
  if (new Set(things.map((thing) => thing.id)).size !== things.length) return no("Each thing has an id of its own.");
  const lines = (value, kept) => {
    if (value === undefined) return [...kept];
    if (!Array.isArray(value) || value.length > LINES_MAX || !value.every((line) => text(line, FIELD_MAX) && speakable(line) && !FILE_NAME.test(line))) return null;
    return value.map((line) => line.trim());
  };
  const later = lines(input.later, current.later);
  const settled = lines(input.settled, current.settled);
  if (later === null || settled === null) return no(`later and settled are lists of at most ${LINES_MAX} short lines in the person's words, no files or paths`);
  const minutes = input.minutes === undefined ? current.minutes : input.minutes;
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 30) return no("minutes is how long building it would take, 1 to 30");
  return { ok: true, plan: { things, later, settled, minutes } };
}

/** `ids` that are not things of `plan`. */
export const unknownIn = (plan, ids) => ids.filter((id) => !plan.things.some((thing) => thing.id === id));

/** The plan with `ids` being built: a file that builds each was just written. */
export function building(plan, ids) {
  return { ...plan, things: plan.things.map((thing) => (ids.includes(thing.id) && thing.state !== "building" ? { ...thing, state: "building" } : thing)) };
}

/** The plan once a change kept its step: what was being built is built. */
export function kept(plan) {
  return { ...plan, things: plan.things.map((thing) => (thing.state === "building" ? { ...thing, state: "built" } : thing)) };
}

/**
 * The plan after the made page's check: a built thing it found drawn stays built, one it did not is missing, and a
 * missing one it found drawn is built again. Only a thing the page marks is judged: those the check names in `of`,
 * or, when it names none, the things the person sees (what it knows is drawn nowhere). Nothing being built moves;
 * nothing planned either, until the change that wrote has ended (`ended`): then a thing the person sees that is
 * still planned was left out, and is judged as a built one is.
 *
 * @param {Plan} plan
 * @param {string[]} drew the marked things that drew
 * @param {string[]|null} [of] every thing the page marks, drawn or not
 * @param {{ended?: boolean}} [after]
 * @returns {Plan}
 */
export function checked(plan, drew, of = null, { ended = false } = {}) {
  return {
    ...plan,
    things: plan.things.map((thing) => {
      const left = ended && thing.state === "planned" && thing.area === "see";
      if (thing.state !== "built" && thing.state !== "missing" && !left) return thing;
      if (!left && (of ? !of.includes(thing.id) : thing.area !== "see")) return thing;
      const state = drew.includes(thing.id) ? "built" : "missing";
      return state === thing.state ? thing : { ...thing, state };
    }),
  };
}

/** How many of the plan's things are in: built (or built and found missing) of all. */
export function count(plan) {
  return { in: plan.things.filter((thing) => thing.state === "built" || thing.state === "missing").length, of: plan.things.length };
}
