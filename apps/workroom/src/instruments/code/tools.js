/**
 * The persona's tools on the code: their definitions, written for the worker
 * that calls them, and what a call does to a model. No DOM, no network.
 *
 * The first sentence of each description is all the persona is told the
 * worker can do, so it says what the tool does in about 90 characters. What
 * follows is the worker's alone, worded so that the runtime does not copy it
 * to her (`src/tools/definitions.js`).
 */

/** @typedef {import("../contract.js").Instrument} Instrument */
/** @typedef {import("../contract.js").FunctionTool} FunctionTool */
/** @typedef {import("../contract.js").ToolAnswer} ToolAnswer */
/** @typedef {import("../contract.js").OpResult} OpResult */

/**
 * What the preview reported for one run, as the view's `run()` answers it.
 * @typedef {object} Report
 * @property {boolean} loaded
 * @property {(string | {level: string, text: string})[]} console lines as "level: text", or already parted
 * @property {string} [error] the first error, with its file and line
 * @property {boolean} [behind] true when nothing was run: the project holds a change made away from the
 *   screen the preview is on, and only the person's own Run there runs it
 */

/** A repeat changes nothing: it may run again. */
const UPSERT = Object.freeze({ readOnlyHint: false, idempotentHint: true, destructiveHint: false });
const READ_ONLY = Object.freeze({ readOnlyHint: true });

const tool = (name, description, properties, required, annotations) =>
  Object.freeze({
    type: "function",
    name,
    description,
    parameters: { type: "object", properties, required, additionalProperties: false },
    annotations,
  });

/** @type {readonly FunctionTool[]} */
const definitions = Object.freeze([
  tool(
    "code_write",
    "Creates or replaces one whole file of the code project, or renames or deletes it. " +
      "For when the user wants something built or rewritten in code. A project of several files is one call per file, one file in a step. " +
      "The project is plain HTML, CSS and JavaScript with no packages and no network; index.html is what the preview shows. The preview reloads by itself.",
    {
      path: { type: "string", description: "The file, such as index.html, style.css or app.js. Letters, digits, dot, dash, underscore and one level of folder." },
      content: { type: "string", description: "The file's whole text: under 150 lines of at most 80 characters." },
      rename_to: { type: "string", description: "Instead of content: the file's new path." },
      remove: { type: "boolean", description: "Instead of content: true to delete the file." },
    },
    ["path"],
    UPSERT,
  ),
  tool(
    "code_patch",
    "Replaces an exact piece of text in one file of the code project. " +
      "For when a small fix or change is needed in a file that is already there. The rest of the file is left alone. " +
      "find must match the file's text exactly, line breaks and spaces included, and be long enough to be the only match unless all is true. A miss answers with the nearest lines, to try again from.",
    {
      path: { type: "string", description: "The file." },
      find: { type: "string", description: "The exact text to replace." },
      replace: { type: "string", description: "What to put in its place; empty deletes it." },
      all: { type: "boolean", description: "True to replace every match." },
    },
    ["path", "find", "replace"],
    UPSERT,
  ),
  tool(
    "code_run",
    "Reloads the code project's preview and reports whether it loaded and what it printed. " +
      "For the step after a change to the code is complete, not after each of its files, and for when the user asks whether it works. " +
      "The console's lines come back errors first. It takes about two seconds. Errors name the file and line.",
    {
      entry: { type: "string", description: "Optional. The page to load; index.html if left out." },
    },
    [],
    READ_ONLY,
  ),
]);

/** The longest first line of a refusal: it is what the persona says if the task then ends with no answer. */
const FIRST_LINE = 80;
/** The most of an outline that rides on an answer. */
const OUTLINE = 1200;

/** @returns {ToolAnswer} */
function refuse(message) {
  const lines = String(message).split("\n");
  if (lines[0].length > FIRST_LINE) lines[0] = `${lines[0].slice(0, FIRST_LINE - 1)}…`;
  return { output: lines.join("\n"), isError: true, results: [] };
}

const given = (value) => value !== undefined && value !== null;

const outlineOf = (model) => model.snapshot({ detail: "outline", max: OUTLINE });

/**
 * A change's answer: what was done, anything to watch for, then the project as it now is.
 *
 * @param {Instrument} model
 * @param {OpResult} result
 * @param {string} [more] a sentence after what was done
 * @returns {ToolAnswer}
 */
function changed(model, result, more = "") {
  if (!result.ok) return refuse(result.why ?? result.said);
  const head = more && result.beats.some((beat) => beat.kind === "reload") ? `${result.said} ${more}` : result.said;
  const notes = result.warnings.map((warning) => `Note: ${warning}`);
  return { output: [head, ...notes, outlineOf(model)].join("\n"), isError: false, results: result.beats.length ? [result] : [] };
}

function write(args, model, how) {
  const { path, content, rename_to: renameTo } = args;
  if (typeof path !== "string" || !path.trim()) return refuse("code_write needs path: the file, such as app.js.");
  const renames = typeof renameTo === "string" && renameTo.trim() !== "";
  const removes = args.remove === true;
  if (given(renameTo) && typeof renameTo !== "string") return refuse("rename_to is the file's new path, as text.");
  if (given(content) && typeof content !== "string") return refuse("content is the file's whole text, as one string.");
  const asked = [typeof content === "string", renames, removes].filter(Boolean).length;
  if (asked === 0) return refuse("code_write needs one of content, rename_to or remove.\nSend content with the file's whole text to write it.");
  if (asked > 1) return refuse("Send one of content, rename_to or remove, not several.\nTo rename and rewrite a file, make two calls.");
  if (removes) return changed(model, model.apply({ op: "remove", path }, how), "The preview is reloading.");
  if (renames) return changed(model, model.apply({ op: "rename", path, to: renameTo }, how), "The preview is reloading.");
  return changed(model, model.apply({ op: "write", path, content }, how), "The preview is reloading.");
}

function patch(args, model, how) {
  const { path, find, replace } = args;
  if (typeof path !== "string" || !path.trim()) return refuse("code_patch needs path: the file to change.");
  if (typeof find !== "string") return refuse("code_patch needs find: the exact text to replace.");
  if (typeof replace !== "string") return refuse("code_patch needs replace: the new text, or an empty text to delete.");
  return changed(model, model.apply({ op: "patch", path, find, replace, all: args.all === true }, how), "The preview is reloading.");
}

/**
 * The run's answer is what the preview reported, which only the page can know: it is handed in as
 * `how.report`. Without one the call is refused, never guessed.
 */
function run(args, model, how) {
  const entry = args.entry;
  if (given(entry) && typeof entry !== "string") return refuse("entry is the page to load, as text, such as index.html.");
  const report = how.report;
  // A report-free pass over the model's own checks, so a bad entry or an empty project is said first.
  const state = /** @type {{files: Record<string, string>, order: string[]}} */ (model.state());
  if (!state.order.length) return refuse("Nothing to run yet: the project has no files.\nWrite index.html first.");
  if (!report || typeof report !== "object" || !Array.isArray(report.console)) {
    const asked = typeof entry === "string" && entry.trim() ? entry.trim().replace(/^\.\//, "") : "";
    if (asked && !(asked in state.files)) return changed(model, model.apply({ op: "ran", entry: asked, loaded: false, console: [] }, how));
    return refuse("The preview could not be run: the page gave no report.\nSay that the preview is not open, and do not call code_run again in this task.");
  }
  const result = model.apply({ op: "ran", entry: typeof entry === "string" ? entry : undefined, loaded: report.loaded === true, console: report.console, error: report.error }, how);
  if (!result.ok) return refuse(result.why ?? result.said);
  const ran = /** @type {{run: {entry: string, loaded: boolean, console: {level: string, text: string}[], error?: string}}} */ (model.state()).run;
  // Errors first; within a level, in the order they were printed.
  const errors = ran.console.filter((line) => line.level === "error");
  const others = ran.console.filter((line) => line.level !== "error");
  const lines = [...errors, ...others].map((line) => `${line.level}: ${line.text}`);
  const count = `${ran.console.length} ${ran.console.length === 1 ? "line" : "lines"}`;
  const notes = result.warnings.map((warning) => `Note: ${warning}`);
  const results = result.beats.length ? [result] : [];
  const problem = ran.error ?? (errors[0] ? errors[0].text : ran.loaded ? "" : `${ran.entry} did not finish loading.`);
  if (problem) {
    const answer = refuse([problem, lines.length ? `Console, ${count}, errors first:` : "The console is empty.", ...lines, ...notes, outlineOf(model)].join("\n"));
    return { ...answer, results };
  }
  const head = lines.length ? `Loaded ${ran.entry}. Console, ${count}:` : `Loaded ${ran.entry}. The console is empty.`;
  return { output: [head, ...lines, ...notes, outlineOf(model)].join("\n"), isError: false, results };
}

/**
 * Runs one call on a model. Never throws: a bad call is answered with `isError`.
 *
 * `code_run` reports what the preview did, which is outside the model: its caller first asks the view
 * (`await view.run(args.entry)`) and passes what it answered as `how.report`.
 *
 * @param {string} name
 * @param {Record<string, unknown>} args
 * @param {Instrument} model
 * @param {{batch: string, report?: Report}} how
 * @returns {ToolAnswer}
 */
function handle(name, args, model, how) {
  try {
    if (!args || typeof args !== "object" || Array.isArray(args)) {
      return refuse(`The arguments of ${String(name).slice(0, 24)} did not arrive whole.\nIf a file's text was cut off, send it as two smaller files.`);
    }
    const by = { by: /** @type {const} */ ("persona"), batch: how && typeof how.batch === "string" ? how.batch : "", report: how ? how.report : undefined };
    if (name === "code_write") return write(args, model, by);
    if (name === "code_patch") return patch(args, model, by);
    if (name === "code_run") return run(args, model, by);
    return refuse(`${String(name).slice(0, 40)} is not a tool of the code.\nIts tools are code_write, code_patch and code_run.`);
  } catch {
    return refuse("That call could not be run.\nSend it again in a simpler form.");
  }
}

/**
 * What a run is answered while the preview is behind a change made on a device. Nothing was run and no run
 * is kept: the person's own press of Run is what runs such a change.
 */
const BEHIND =
  "Not run: the project holds a change made on a device.\n" +
  "The user runs it with the Run button at the big screen. Say so, and do not call code_run again until they have.";

/** What a run answers before the preview has run: the answer that goes back comes from `after`. */
const LOADING = Object.freeze({ output: "The preview is loading.", isError: false, results: [] });

/**
 * A run is answered in two passes, because its answer is what the preview does and the preview is the
 * view's. The first pass checks the call. The desk then waits for the call's beats to play and asks
 * `after`, which runs the preview and gives the answer that goes back to the worker.
 *
 * @type {import("../contract.js").ToolSet & {
 *   reported: readonly string[],
 *   waits: readonly string[],
 *   after: (name: string, args: Record<string, unknown>, view: {run: (entry?: string) => Promise<Report>}, model: Instrument) => Promise<ToolAnswer | null>,
 * }}
 * `reported` names the calls whose answer needs `how.report` from the view; `waits`, the calls the desk
 * holds an answer for until `after` has spoken.
 */
export const tools = Object.freeze({
  definitions,
  handle(name, args, model, how) {
    const answer = handle(name, args, model, how);
    const waiting = name === "code_run" && !(how && how.report) && answer.isError && answer.output.startsWith("The preview could not be run");
    return waiting ? LOADING : answer;
  },
  reported: Object.freeze(["code_run"]),
  waits: Object.freeze(["code_run"]),
  async after(name, args, view, model) {
    if (name !== "code_run") return null;
    const report = await view.run(typeof args.entry === "string" ? args.entry : undefined);
    if (report && report.behind === true) return refuse(BEHIND);
    return handle(name, args, model, { batch: "", report });
  },
});
