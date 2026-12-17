/**
 * The lab: where the attention model's thresholds and the stage's camera are
 * tuned by hand, against a live trace of what the model is deciding. Types only.
 */

/** @typedef {import("../attention/thresholds.js").Settings} Settings */
/** @typedef {import("../attention/director.js").Reading} Reading */
/** @typedef {import("../signals/signals.js").Signal} Signal */

/**
 * The model after one signal, for the chart.
 * @typedef {object} LabFrame
 * @property {number} t milliseconds since the call started
 * @property {Reading} reading
 * @property {{pull: number, glance: number, user: number, agent: number, depth: number, held: number}} meters
 * @property {Signal} signal the signal that led to it
 */

/**
 * A labeled timeline, as the lab lists it.
 * @typedef {object} TimelineEntry
 * @property {string} id
 * @property {string} set "common" or "adversarial"
 * @property {string} title
 * @property {string} why what it tests
 * @property {number} end its length in milliseconds
 */

/**
 * The stage's camera, as the custom properties `stage.css` reads from the room.
 * @typedef {Record<string, string>} Camera for example `{"--stage-lens": "100", "--stage-turn-canvas": "13"}`
 */

/**
 * @typedef {object} LabParts what `createLab` is given
 * @property {HTMLElement} root the lab's own element, empty
 * @property {HTMLElement} room the element that carries the camera's custom properties
 * @property {Settings} settings the thresholds now in force
 * @property {Camera} camera the camera values the person changed before, if any
 * @property {(settings: Settings) => void} onSettings a threshold was moved: the page puts it in force and keeps it
 * @property {(camera: Camera) => void} onCamera a camera value was moved: the lab has already written it on the room
 * @property {TimelineEntry[]} timelines
 * @property {(id: string, settings: Settings) => {ok: boolean, flips: number, maxFlips: number, missMs: number}} grade
 *   how a timeline fares under some settings
 * @property {(id: string) => void} onPlay play a timeline on the stage, in real time
 * @property {() => void} onStop stop the timeline that is playing
 */

/**
 * @typedef {object} Lab
 * @property {(frame: LabFrame) => void} frame the chart draws it
 * @property {() => void} clear a new call began: the chart starts over
 * @property {(open: boolean) => void} open show or hide the lab
 * @property {(settings: Settings) => void} thresholds the thresholds in force were changed elsewhere on the
 *   page: the lab shows them and grades the timelines under them; it does not report them back
 * @property {(id: string | null) => void} playing which timeline is playing on the stage, or none
 * @property {() => void} destroy
 */

export {};
