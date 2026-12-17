/**
 * The canvas's own tools: the four that belong to no one instrument. Written
 * for the task that calls them. The first sentence of each description is
 * all the persona is told while she talks, so it says what the tool does in
 * about 90 characters. What follows is read in a task alone, worded so that the
 * runtime does not copy it to her prompt (`src/tools/definitions.js`).
 *
 * No DOM, no network: the desk hands `handle` what it may touch.
 */

/** @typedef {import("../instruments/contract.js").InstrumentId} InstrumentId */
/** @typedef {import("../instruments/contract.js").Instrument} Instrument */
/** @typedef {import("../instruments/contract.js").FunctionTool} FunctionTool */
/** @typedef {import("../instruments/contract.js").ToolAnswer} ToolAnswer */
/** @typedef {import("../instruments/contract.js").Ref} Ref */

/**
 * What the desk gives a canvas tool to work with.
 * @typedef {object} Access
 * @property {readonly InstrumentId[]} ids the instruments on the canvas, in tab order
 * @property {Record<string, Instrument>} truth each instrument's truth model, by id
 * @property {() => InstrumentId} front the instrument in front
 * @property {() => InstrumentId | null} last the instrument the persona changed last, if she has changed one
 * @property {(task: string) => string[]} stop
 *   ends every task under way: what they had still to play is played out at once, and their calls are
 *   refused, those a hold kept waiting and those that come later. Answers one line for each change they
 *   had made.
 */

/**
 * How the desk is to play a canvas tool's answer.
 *   look     her cursor goes to the place and nothing changes
 *   show     as look, and the instrument comes to the front whatever the person had in front
 *   ring     as show, and the place is ringed for the person, with the note beside it
 *   restore  as look, and the instrument is then drawn as its truth now stands
 * @typedef {ToolAnswer & {instrument: InstrumentId, play?: "look" | "show" | "ring" | "restore", note?: string}} CanvasAnswer
 */

export const INSTRUMENTS = Object.freeze(["sheet", "slides", "board", "code"]);

const READ_ONLY = Object.freeze({ readOnlyHint: true });
/** A repeat changes nothing: it may run again. */
const UPSERT = Object.freeze({ readOnlyHint: false, idempotentHint: true, destructiveHint: false });
/** A repeat would do it twice: run once per request. */
const ONCE = Object.freeze({ readOnlyHint: false, idempotentHint: false, destructiveHint: false });

/** How long an outline may be at the foot of an answer, and a full read. */
const OUTLINE = 1200;
const PAGE = 6000;

const tool = (name, description, properties = {}, required = [], annotations) =>
  Object.freeze({
    type: "function",
    name,
    description,
    parameters: { type: "object", properties, required, additionalProperties: false },
    ...(annotations ? { annotations } : {}),
  });

/** @type {readonly FunctionTool[]} */
const definitions = Object.freeze([
  tool(
    "canvas_show",
    "Brings an instrument to the front, and a place on it into view. " +
      "For when the user asks to see an instrument, a slide, a file, the preview or a place on one, or to point at what you are talking about. " +
      "With target it scrolls to that place and rings it for the user. " +
      "It changes nothing. The result says what is in front and gives that instrument's outline.",
    {
      instrument: { type: "string", enum: INSTRUMENTS, description: "Which instrument to bring to the front." },
      target: {
        type: "string",
        description:
          "Optional. Where to go: a sheet range such as B2:D8 or C:C; a slide number such as 3; a board item, group or ink id; a file such as app.js or app.js:10-24; or preview for the code preview.",
      },
      note: { type: "string", description: "Optional, with target. Up to eight words shown beside the ring, such as: totals are here." },
    },
    ["instrument"],
    READ_ONLY,
  ),
  tool(
    "canvas_read",
    "Reads what is on one instrument: cells, slide text, board items or the lines of a file. " +
      "For when you need content that no note or earlier result gave you. " +
      "It answers with compact text. " +
      "outline is short (sizes, headers, titles, ids, file names); full gives the content itself, in pages. The result also says what the user has selected.",
    {
      instrument: { type: "string", enum: INSTRUMENTS, description: "Which instrument to read." },
      target: {
        type: "string",
        description:
          "Optional. What to read: a sheet range such as A1:F40 or Sheet2!A1:C10; slide numbers such as 2 or 2-5; a board group id, or ink for what is drawn there; a file such as app.js, app.js:1-120, or app.js:121 for the lines from 121 on. Left out, the whole instrument, cut to one page.",
      },
      detail: { type: "string", enum: ["outline", "full"], description: "outline (the default) or full." },
    },
    ["instrument"],
    READ_ONLY,
  ),
  tool(
    "canvas_undo",
    "Takes back the last request's changes on the canvas, or puts them back. " +
      "For when the user says undo, go back, put it back or that they liked it better before. " +
      "It takes back your own changes, one whole request at a time, and never touches the user's edits. " +
      "The result says what was undone and gives the instrument as it is now.",
    {
      instrument: { type: "string", enum: INSTRUMENTS, description: "Optional. Left out, the instrument you changed last." },
      steps: { type: "integer", minimum: 1, maximum: 10, description: "How many requests to take back; 1 if left out. For two steps send 2, not two calls." },
      redo: { type: "boolean", description: "True to put back what was last undone instead." },
    },
    [],
    ONCE,
  ),
  tool(
    "canvas_stop",
    "Ends all work on the canvas at once. " +
      "For when the user wants the work ended: stop, enough, scrap that. " +
      "A wait or a hold on is no reason for it: the app holds the work by itself then, and the work goes on later. " +
      "Make no other call with it or after it. The result says what was finished before the stop.",
    {},
    [],
    UPSERT,
  ),
]);

/** @returns {CanvasAnswer} */
const refuse = (instrument, output) => ({ output, isError: true, results: [], instrument });

const text = (value) => (typeof value === "string" ? value.trim() : "");

/** A beat that changes nothing: her cursor goes to the place. */
const look = (ref, kind, label) => ({ op: { op: "look" }, ref, kind, weight: 1, label });

/** An instrument's outline, as the foot of an answer. */
const outline = (model) => model.snapshot({ detail: "outline", max: OUTLINE }).trim();

/**
 * The instrument a call names, or why it names none.
 *
 * @param {Access} access
 * @param {unknown} value what the call gave as `instrument`
 * @returns {{id: InstrumentId} | {why: string}}
 */
function named(access, value) {
  const id = text(value).toLowerCase();
  if (id && access.ids.includes(/** @type {InstrumentId} */ (id)) && access.truth[id]) return { id: /** @type {InstrumentId} */ (id) };
  const list = access.ids.join(", ");
  return { why: id ? `No instrument called ${id}. The instruments are: ${list}.` : `Name the instrument: ${list}.` };
}

/** @returns {CanvasAnswer} */
function show(args, access) {
  const which = named(access, args.instrument);
  if ("why" in which) return refuse(access.front(), which.why);
  const target = text(args.target);
  const note = target ? text(args.note).split(/\s+/).filter(Boolean).slice(0, 8).join(" ") : "";
  const said = target ? `Showing ${which.id}, at ${target}.` : `Showing ${which.id}.`;
  return {
    output: [said, outline(access.truth[which.id])].filter(Boolean).join("\n"),
    isError: false,
    instrument: which.id,
    play: target ? "ring" : "show",
    note,
    results: [{ ok: true, said, warnings: [], changed: [], beats: [look(target, "aim", target ? `Showing ${target}` : `Showing the ${which.id}`)] }],
  };
}

/** @returns {CanvasAnswer} */
function read(args, access) {
  const which = named(access, args.instrument);
  if ("why" in which) return refuse(access.front(), which.why);
  const target = text(args.target);
  const full = text(args.detail).toLowerCase() === "full";
  const snapshot = access.truth[which.id]
    .snapshot({ detail: full ? "full" : "outline", ...(target ? { target } : {}), max: full ? PAGE : OUTLINE })
    .trim();
  const said = target ? `Read ${target} on the ${which.id}.` : `Read the ${which.id}.`;
  return {
    output: snapshot || `Nothing on the ${which.id} yet.`,
    isError: false,
    instrument: which.id,
    play: "look",
    results: [{ ok: true, said, warnings: [], changed: [], beats: [look(target, "scan", target ? `Reading ${target}` : `Reading the ${which.id}`)] }],
  };
}

/** @returns {CanvasAnswer} */
function undo(args, access) {
  let id = access.last();
  if (text(args.instrument)) {
    const which = named(access, args.instrument);
    if ("why" in which) return refuse(access.front(), which.why);
    id = which.id;
  }
  if (!id) return refuse(access.front(), "Nothing to undo: you have not changed the canvas yet.");
  const wanted = Number(args.steps);
  const steps = Number.isFinite(wanted) ? Math.min(10, Math.max(1, Math.round(wanted))) : 1;
  const model = access.truth[id];
  const result = args.redo === true ? model.redo(steps, { by: "persona" }) : model.undo(steps, { by: "persona" });
  if (!result.ok) return refuse(id, result.why || result.said || `Nothing to ${args.redo === true ? "put back" : "undo"} on the ${id}.`);
  const said = result.said || (args.redo === true ? `Put back ${steps} on the ${id}.` : `Undid ${steps} on the ${id}.`);
  const warned = result.warnings && result.warnings.length ? `Warnings: ${result.warnings.join(" ")}` : "";
  return {
    output: [said, warned, outline(model)].filter(Boolean).join("\n"),
    isError: false,
    instrument: id,
    play: "restore",
    steps: Number(result.steps) || 0,
    results: [
      {
        ok: true,
        said,
        warnings: result.warnings ?? [],
        changed: result.changed ?? [],
        beats: [look((result.changed ?? [])[0] ?? "", "remove", args.redo === true ? "Putting it back" : "Undoing")],
      },
    ],
  };
}

/** @returns {CanvasAnswer} */
function stop(access, task) {
  const done = access.stop(task);
  const few = done.slice(-6).join(" ");
  const finished = done.length
    ? `Finished before the stop: ${few.length > 600 ? `${few.slice(0, 600)}…` : few}`
    : "Nothing had been changed before the stop.";
  return {
    output: `Stopped. ${finished} Make no more calls; say in one sentence what is there.`,
    isError: false,
    instrument: access.front(),
    results: [],
  };
}

export const canvas = Object.freeze({
  definitions,
  /**
   * Runs one of the canvas's tools. Never throws: a bad call is answered with `isError`.
   *
   * @param {string} name
   * @param {Record<string, unknown>} args
   * @param {Access} access
   * @param {{batch: string}} how the task the call belongs to
   * @returns {CanvasAnswer}
   */
  handle(name, args, access, how) {
    try {
      if (name === "canvas_show") return show(args, access);
      if (name === "canvas_read") return read(args, access);
      if (name === "canvas_undo") return undo(args, access);
      if (name === "canvas_stop") return stop(access, how.batch);
      return refuse(access.front(), `No canvas tool called ${name}.`);
    } catch (error) {
      return refuse(access.front(), `${name} could not run: ${error instanceof Error ? error.message : String(error)}`);
    }
  },
});
