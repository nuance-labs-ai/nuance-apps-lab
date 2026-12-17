/**
 * The lab's knobs: the thresholds in their groups, the camera's properties,
 * and how a knob's value is written for a person. Nothing here touches the page.
 */
import { THRESHOLDS } from "../attention/thresholds.js";

/** @typedef {import("../attention/thresholds.js").Threshold} Threshold */
/** @typedef {import("../attention/thresholds.js").Settings} Settings */
/** @typedef {import("./contract.js").Camera} Camera */

/**
 * @typedef {"ms" | "share" | "count" | "pull" | "deg" | "percent" | "plain"} Unit
 * - ms: written as seconds from 1000 up
 * - share: a fraction, written as a percentage
 * - percent: already a percentage
 */

/**
 * Anything the lab draws a slider for: a threshold, or one of the camera's properties.
 * @typedef {object} Knob
 * @property {string} name
 * @property {string} label
 * @property {Unit} unit
 * @property {number} value the default
 * @property {number} min
 * @property {number} max
 * @property {number} step
 * @property {string} effect what raising it does
 */

/** The thresholds' groups, in the order the lab lists them, each under a plain heading. */
export const GROUPS = Object.freeze([
  Object.freeze({ id: "turning", title: "Turning to the work and back" }),
  Object.freeze({ id: "talk", title: "Talk while she works" }),
  Object.freeze({ id: "stops", title: "Stops" }),
  Object.freeze({ id: "hands", title: "Your hands on the canvas" }),
  Object.freeze({ id: "resuming", title: "Going back to the work" }),
  Object.freeze({ id: "glance", title: "The glance" }),
]);

/**
 * The thresholds by group, in the groups' order and each group in the list's order. A group the lab has no
 * heading for comes last, under its own name.
 *
 * @param {readonly Threshold[]} [thresholds]
 * @returns {{id: string, title: string, knobs: Threshold[]}[]}
 */
export function grouped(thresholds = THRESHOLDS) {
  const groups = GROUPS.map((group) => ({ id: group.id, title: group.title, knobs: /** @type {Threshold[]} */ ([]) }));
  for (const threshold of thresholds) {
    let group = groups.find((each) => each.id === threshold.group);
    if (!group) {
      const name = String(threshold.group);
      group = { id: name, title: name.charAt(0).toUpperCase() + name.slice(1), knobs: [] };
      groups.push(group);
    }
    group.knobs.push(threshold);
  }
  return groups.filter((group) => group.knobs.length > 0);
}

/**
 * How many decimal places a step needs: 0.05 needs two, 0.5 one, 50 none.
 *
 * @param {number} step
 * @returns {number}
 */
export function places(step) {
  if (!Number.isFinite(step) || step <= 0) return 0;
  for (let n = 0; n < 4; n += 1) {
    const scaled = step * 10 ** n;
    if (Math.abs(scaled - Math.round(scaled)) < 1e-6) return n;
  }
  return 4;
}

/**
 * A knob's value as a figure and its unit, apart, so a column of them lines up. The figure keeps as many
 * decimal places as the knob's step, so it does not change width as the slider moves.
 *
 * @param {number} value
 * @param {Unit} unit
 * @param {number} [step]
 * @returns {{figure: string, unit: string}}
 */
export function written(value, unit, step = 1) {
  if (unit === "ms") {
    if (Math.abs(value) >= 1000) return { figure: (value / 1000).toFixed(Math.min(2, places(step / 1000))), unit: "s" };
    return { figure: String(Math.round(value)), unit: "ms" };
  }
  if (unit === "share") return { figure: String(Math.round(value * 100)), unit: "%" };
  if (unit === "percent") return { figure: value.toFixed(places(step)), unit: "%" };
  if (unit === "pull") return { figure: value.toFixed(2), unit: "" };
  if (unit === "deg") return { figure: value.toFixed(places(step)), unit: "°" };
  if (unit === "count") return { figure: String(Math.round(value)), unit: "" };
  return { figure: value.toFixed(places(step)), unit: "" };
}

/**
 * The same, in one piece: "450 ms", "1.25 s", "45%", "13°".
 *
 * @param {number} value
 * @param {Unit} unit
 * @param {number} [step]
 * @returns {string}
 */
export function said(value, unit, step = 1) {
  const { figure, unit: mark } = written(value, unit, step);
  if (!mark) return figure;
  return mark === "%" || mark === "°" ? `${figure}${mark}` : `${figure} ${mark}`;
}

/**
 * A value put on the knob's own steps and inside its range, with no stray binary digits.
 *
 * @param {number} value
 * @param {Knob | Threshold} knob
 * @returns {number}
 */
export function snapped(value, knob) {
  const given = Number.isFinite(value) ? value : knob.value;
  const stepped = knob.min + Math.round((given - knob.min) / knob.step) * knob.step;
  return Number(Math.min(knob.max, Math.max(knob.min, stepped)).toFixed(places(knob.step)));
}

/**
 * Whether a value is the knob's default, to within less than a step.
 *
 * @param {number} value
 * @param {Knob | Threshold} knob
 * @returns {boolean}
 */
export function atDefault(value, knob) {
  return Math.abs(value - knob.value) < knob.step / 2;
}

/**
 * The names of the thresholds that differ from their defaults.
 *
 * @param {Settings} settings
 * @param {readonly Threshold[]} [thresholds]
 * @returns {string[]}
 */
export function changed(settings, thresholds = THRESHOLDS) {
  return thresholds.filter((threshold) => !atDefault(settings[threshold.name] ?? threshold.value, threshold)).map((threshold) => threshold.name);
}

/**
 * The camera's properties, as `stage.css` reads them from the room. The lab takes each default from the room's
 * computed style; the values here stand in only where that gives none.
 *
 * @type {readonly Knob[]}
 */
export const CAMERA = Object.freeze([
  { name: "--stage-lens", label: "Lens", unit: "plain", value: 100, min: 40, max: 240, step: 5,
    effect: "The camera stands further back: the panels taper less and their edges look less steep. Lower is a wider lens." },
  { name: "--stage-eye-x", label: "Eye, across the room", unit: "percent", value: 50, min: 20, max: 80, step: 1,
    effect: "The camera looks further to the right, so the fold leans toward the canvas." },
  { name: "--stage-eye-y", label: "Eye, down the room", unit: "percent", value: 41, min: 20, max: 70, step: 1,
    effect: "The camera looks lower: the panels sink toward the floor as they go back, and less floor shows under them." },
  { name: "--stage-recede", label: "How far back the seam goes", unit: "plain", value: 21, min: 0, max: 45, step: 0.5,
    effect: "Both panels stand further away at full depth, and look smaller." },
  { name: "--stage-shift", label: "Slide sideways in depth", unit: "plain", value: -1.3, min: -8, max: 8, step: 0.1,
    effect: "The pair sits further right at full depth. Below zero it slides left." },
  { name: "--stage-turn-persona", label: "Her panel's turn", unit: "deg", value: 32, min: 0, max: 60, step: 1,
    effect: "Her panel turns further toward the canvas, and her picture narrows." },
  { name: "--stage-turn-canvas", label: "The canvas's turn", unit: "deg", value: 13, min: 0, max: 30, step: 0.5,
    effect: "The canvas turns further toward her: its far edge shrinks, and small text there gets harder to read." },
  { name: "--stage-glance-share", label: "How much of her turn a glance gives back", unit: "share", value: 0.62, min: 0, max: 1, step: 0.01,
    effect: "At a full glance she faces you more squarely." },
].map((knob) => Object.freeze(knob)));

/**
 * A camera value as the stylesheet wants it written: "50%" for the eye, a bare number for the rest.
 *
 * @param {Knob} knob
 * @param {number} value
 * @returns {string}
 */
export function cssValue(knob, value) {
  const figure = String(snapped(value, knob));
  return knob.unit === "percent" ? `${figure}%` : figure;
}

/**
 * The number in a camera value read from a stylesheet or kept from before, or `null` when it holds none.
 *
 * @param {unknown} text
 * @returns {number | null}
 */
export function cssNumber(text) {
  const value = Number.parseFloat(String(text ?? "").trim());
  return Number.isFinite(value) ? value : null;
}

/**
 * The camera values that differ from the defaults, as the record the page keeps.
 *
 * @param {Record<string, number>} values by property name
 * @param {readonly Knob[]} [knobs] with the defaults in force
 * @returns {Camera}
 */
export function cameraFrom(values, knobs = CAMERA) {
  /** @type {Camera} */
  const camera = {};
  for (const knob of knobs) {
    const value = values[knob.name];
    if (typeof value === "number" && !atDefault(value, knob)) camera[knob.name] = cssValue(knob, value);
  }
  return camera;
}

/**
 * How many timelines pass, of how many.
 *
 * @param {{ok: boolean}[]} grades
 * @returns {{pass: number, total: number}}
 */
export function tally(grades) {
  return { pass: grades.filter((grade) => grade.ok).length, total: grades.length };
}

/**
 * A timeline's grade in words: its flips against the most allowed, and how long it spent in the wrong pose
 * when it missed.
 *
 * @param {{ok: boolean, flips: number, maxFlips: number, missMs: number}} grade
 * @returns {{flips: string, miss: string}} `miss` is empty when no time was spent in the wrong pose
 */
export function verdict(grade) {
  const flips = `${grade.flips} ${grade.flips === 1 ? "flip" : "flips"}, ${grade.maxFlips} allowed`;
  const length = grade.missMs >= 1000 ? `${(grade.missMs / 1000).toFixed(1)} s` : `${Math.round(grade.missMs)} ms`;
  const miss = grade.missMs > 0 ? `${length} in the wrong pose` : "";
  return { flips, miss };
}

/**
 * The timelines by set, in the order the sets first appear.
 *
 * @template {{set: string}} T
 * @param {T[]} timelines
 * @returns {{set: string, title: string, entries: T[]}[]}
 */
export function bySet(timelines) {
  /** @type {{set: string, title: string, entries: T[]}[]} */
  const sets = [];
  for (const entry of timelines) {
    const name = String(entry.set || "other");
    let group = sets.find((each) => each.set === name);
    if (!group) {
      group = { set: name, title: name.charAt(0).toUpperCase() + name.slice(1), entries: [] };
      sets.push(group);
    }
    group.entries.push(entry);
  }
  return sets;
}

/** What each kind of remark is called in the lab. */
export const REMARKS = Object.freeze({
  none: "No words",
  approve: "Approval",
  steer: "Steering",
  muse: "Thinking aloud",
  ask: "Question",
  chat: "Talk",
  resume: "Go on",
  side: "Aside",
  bid: "Bid",
  stop: "Stop",
  "stop?": "Stop?",
});

/**
 * The end of a remark, when the whole of it is too long to show: the newest words are the ones being read.
 *
 * @param {string} text
 * @param {number} [most] characters
 * @returns {string}
 */
export function tail(text, most = 96) {
  const clean = String(text ?? "").trim();
  if (clean.length <= most) return clean;
  const cut = clean.slice(clean.length - most);
  const space = cut.indexOf(" ");
  return `…${space >= 0 && space < 24 ? cut.slice(space + 1) : cut}`;
}
