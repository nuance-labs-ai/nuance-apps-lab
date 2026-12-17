/**
 * The persona's tools on the deck: their definitions, and what a call does to a deck. No DOM.
 *
 * The first sentence of each description is all the persona is told the worker can do, so it says what
 * the tool does in about 90 characters. What follows is the worker's alone, worded so that the runtime
 * does not copy it to her (`src/tools/definitions.js`).
 */
import { LAYOUTS, LIMITS, THEMES, slideText } from "./model.js";

/** @typedef {import("../contract.js").FunctionTool} FunctionTool */
/** @typedef {import("../contract.js").Instrument} Instrument */
/** @typedef {import("../contract.js").OpResult} OpResult */
/** @typedef {import("../contract.js").ToolAnswer} ToolAnswer */
/** @typedef {import("../contract.js").ToolSet} ToolSet */

/** A repeat changes nothing: it may run again. */
const UPSERT = Object.freeze({ readOnlyHint: false, idempotentHint: true, destructiveHint: false });
/** A repeat would do it twice: run once per request. */
const ONCE = Object.freeze({ readOnlyHint: false, idempotentHint: false, destructiveHint: false });

/** How long the outline at the foot of an answer may be. */
const OUTLINE = 1200;
/** How long a refusal's first line may be: it is what the persona says if the task ends with no answer. */
const FIRST_LINE = 80;

/**
 * @param {string} name
 * @param {string} description
 * @param {Record<string, object>} properties
 * @param {string[]} required
 * @param {object} annotations
 * @returns {FunctionTool}
 */
const tool = (name, description, properties, required, annotations) => ({
  type: "function",
  name,
  description,
  parameters: { type: "object", properties, required, additionalProperties: false },
  annotations,
});

/** @type {readonly FunctionTool[]} */
const definitions = Object.freeze([
  tool(
    "slides_write",
    "Sets one slide of the deck: its layout, title, bullets, picture placeholder and notes. " +
      "For when the user wants a slide made or changed. A whole deck is one call per slide, at most six in a step. " +
      "One call sets the whole slide: layout, title, subtitle, bullets, second column, picture placeholder and speaker notes. " +
      "slide is the slide's number; the number one past the last adds a slide. On a slide that exists, fields left out stay as they are, and an empty bullets list clears them. " +
      "The result gives the slide as it is now and the deck's outline.",
    {
      slide: { type: "integer", minimum: 1, maximum: 40, description: "The slide's number, from 1." },
      layout: {
        type: "string",
        enum: ["title", "bullets", "two_columns", "section", "quote", "big_number", "picture", "blank"],
        description:
          "title: a title slide. bullets: a title and bullets. two_columns: bullets and right side by side. section: a divider. quote: title is the quote, subtitle who said it. big_number: title is the number, subtitle what it means. picture: a title and a picture.",
      },
      title: { type: "string" },
      subtitle: { type: "string" },
      bullets: { type: "array", items: { type: "string" }, description: "Up to five short lines." },
      right: { type: "array", items: { type: "string" }, description: "two_columns: the right column's lines." },
      image: { type: "string", description: "A picture placeholder: a few words on what the picture should show. Empty takes it away." },
      notes: { type: "string", description: "Speaker notes, not shown on the slide: a few sentences. The deck keeps 1,000 characters." },
      insert: { type: "boolean", description: "True to put a new slide in at this number and move the rest down, instead of changing the slide that is there." },
    },
    ["slide"],
    UPSERT,
  ),
  tool(
    "slides_edit",
    "Moves, deletes or duplicates a slide, or sets the deck's theme. " +
      "For when the user asks to reorder, remove or copy slides, or to change how the whole deck looks. " +
      "It changes the deck as a whole, not what is on a slide. " +
      "One action per call. The result gives the deck's outline with the new slide numbers.",
    {
      action: { type: "string", enum: ["move", "delete", "duplicate", "theme"], description: "What to do." },
      slide: { type: "integer", minimum: 1, maximum: 40, description: "move, delete and duplicate: the slide's number." },
      to: { type: "integer", minimum: 1, maximum: 40, description: "move: the number it should have afterwards." },
      theme: { type: "string", enum: ["paper", "ink", "warm", "bold"], description: "theme: paper is light and plain, ink is dark, warm is cream and serif, bold is large type on colour." },
    },
    ["action"],
    ONCE,
  ),
]);

/** @type {ToolSet} */
export const tools = Object.freeze({
  definitions,

  handle(name, args, model, how) {
    try {
      const read = readArgs(name, args);
      if (typeof read === "string") return refuse(read);
      const batch = how && typeof how.batch === "string" ? how.batch : "";
      if (name === "slides_write") return write(read, model, batch);
      return edit(read, model, batch);
    } catch (error) {
      return refuse(`slides could not make that change. Read the deck and try again.\n${error instanceof Error ? error.message : String(error)}`);
    }
  },
});

/**
 * @param {Record<string, unknown>} args
 * @param {Instrument} model
 * @param {string} batch
 * @returns {ToolAnswer}
 */
function write(args, model, batch) {
  const n = number(args.slide);
  if (n === null) return refuse(`slide is the slide's number, a whole number from 1 to ${LIMITS.slides}.`);
  for (const name of ["title", "subtitle", "image", "notes"]) {
    if (args[name] !== undefined && typeof args[name] !== "string") return refuse(`${name} is text, in quotes.`);
  }
  /** @type {Record<string, unknown>} */
  const lists = {};
  for (const name of ["bullets", "right"]) {
    if (args[name] === undefined) continue;
    const lines = typeof args[name] === "string" ? /** @type {string} */ (args[name]).split(/\n+/) : args[name];
    if (!Array.isArray(lines) || lines.some((line) => typeof line !== "string")) {
      return refuse(`${name} is a list of short lines of text.\nFor example: ["Faster onboarding", "Fewer tickets"]`);
    }
    lists[name] = lines;
  }
  if (args.layout !== undefined && !LAYOUTS.includes(/** @type {string} */ (args.layout))) {
    return refuse(`No layout ${shown(args.layout)}. Use one of:\n${LAYOUTS.join(", ")}.`);
  }
  const insert = flag(args.insert);
  if (insert === null) return refuse("insert is true or false.");

  const result = model.apply({ op: "set_slide", ...args, ...lists, slide: n, insert }, { by: "persona", batch });
  if (!result.ok) return refuse(result.why ?? result.said);
  const deck = /** @type {import("./model.js").Deck} */ (model.state());
  const lines = [result.said, ...result.warnings.map((warning) => `Note: ${warning}`)];
  if (deck.slides[n - 1]) lines.push(`Now, ${slideText(deck.slides[n - 1], n)}`);
  return went(lines, model, result);
}

/**
 * @param {Record<string, unknown>} args
 * @param {Instrument} model
 * @param {string} batch
 * @returns {ToolAnswer}
 */
function edit(args, model, batch) {
  const action = args.action;
  /** @type {import("../contract.js").Op} */
  let op;
  if (action === "theme") {
    if (typeof args.theme !== "string" || !THEMES.includes(args.theme)) return refuse(`theme needs theme, one of: ${THEMES.join(", ")}.`);
    op = { op: "set_theme", theme: args.theme };
  } else if (action === "move" || action === "delete" || action === "duplicate") {
    const n = number(args.slide);
    if (n === null) return refuse(`${action} needs slide, the slide's number.`);
    if (action === "move") {
      const to = number(args.to);
      if (to === null) return refuse("move needs to, the number the slide should have afterwards.");
      op = { op: "move_slide", slide: n, to };
    } else {
      op = { op: action === "delete" ? "delete_slide" : "duplicate_slide", slide: n };
    }
  } else {
    return refuse(`action is one of: move, delete, duplicate, theme.`);
  }
  const result = model.apply(op, { by: "persona", batch });
  if (!result.ok) return refuse(result.why ?? result.said);
  return went([result.said, ...result.warnings.map((warning) => `Note: ${warning}`)], model, result);
}

/**
 * The answer to a call that went through: what happened, then the deck's outline, so no read is needed after it.
 *
 * @param {string[]} lines
 * @param {Instrument} model
 * @param {OpResult} result
 * @returns {ToolAnswer}
 */
function went(lines, model, result) {
  const deck = /** @type {import("./model.js").Deck} */ (model.state());
  const hint = deck.slides.length ? "" : "\nslides_write with slide 1 adds the first slide.";
  return {
    output: `${lines.join("\n")}\n\n${model.snapshot({ detail: "outline", max: OUTLINE })}${hint}`,
    isError: false,
    results: result.beats.length ? [result] : [],
  };
}

/**
 * @param {string} message its first line is cut to what the persona may be left to say
 * @returns {ToolAnswer}
 */
function refuse(message) {
  const [first, ...rest] = message.split("\n");
  const line = first.length <= FIRST_LINE ? first : `${first.slice(0, FIRST_LINE - 1).trimEnd()}…`;
  return { output: [line, ...rest].join("\n"), isError: true, results: [] };
}

/**
 * A call's arguments as an object that holds only the tool's own fields, or what is wrong with them.
 *
 * @param {string} name
 * @param {unknown} args
 * @returns {Record<string, unknown> | string}
 */
function readArgs(name, args) {
  const definition = definitions.find((one) => one.name === name);
  if (!definition) return `slides has no tool ${shown(name)}. Its tools: slides_write, slides_edit.`;
  let value = args;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      value = null;
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return `${name}'s arguments did not arrive whole. Send the call again, shorter.`;
  }
  const known = Object.keys(/** @type {{properties: object}} */ (definition.parameters).properties);
  /** @type {Record<string, unknown>} */
  const kept = {};
  for (const [key, given] of Object.entries(value)) {
    if (given === null || given === undefined) continue;
    if (!known.includes(key)) return `${name} has no ${shown(key)}. Its fields:\n${known.join(", ")}.`;
    kept[key] = given;
  }
  return kept;
}

/** @param {unknown} value @returns {number | null} a whole number, also when it came as text */
function number(value) {
  const n = typeof value === "string" && /^\s*\d{1,4}\s*$/.test(value) ? Number(value) : value;
  return typeof n === "number" && Number.isInteger(n) ? n : null;
}

/** @param {unknown} value @returns {boolean | null} null when it is neither true nor false */
function flag(value) {
  if (value === undefined || value === false || value === "false") return false;
  if (value === true || value === "true") return true;
  return null;
}

/** @param {unknown} value a value quoted back in a refusal, kept short */
function shown(value) {
  const text = typeof value === "string" ? value : JSON.stringify(value) ?? String(value);
  return `"${text.length > 24 ? `${text.slice(0, 23)}…` : text}"`;
}
