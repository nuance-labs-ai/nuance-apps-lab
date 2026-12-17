/**
 * The persona's tools on the board: their definitions, written for the
 * task that calls them, and what a call does to a model. No DOM.
 *
 * The first sentence of each description is all the persona is told while
 * she talks, so it says what the tool does in about 90 characters. What
 * follows is read in a task alone, worded so that the runtime does not copy it
 * to her prompt (`src/tools/definitions.js`).
 */

import { PLACES, LAYOUTS } from "./layout.js";
import { GROUP_KINDS, KINDS, NAMED, PALETTE } from "./model.js";

/** @typedef {import("../contract.js").FunctionTool} FunctionTool */
/** @typedef {import("../contract.js").Instrument} Instrument */
/** @typedef {import("../contract.js").Op} Op */
/** @typedef {import("../contract.js").OpResult} OpResult */
/** @typedef {import("../contract.js").ToolAnswer} ToolAnswer */
/** @typedef {import("../contract.js").ToolSet} ToolSet */

/** A repeat changes nothing: it may run again. */
const UPSERT = Object.freeze({ readOnlyHint: false, idempotentHint: true, destructiveHint: false });
/** A repeat would do it twice: run once per request. */
const ONCE = Object.freeze({ readOnlyHint: false, idempotentHint: false, destructiveHint: false });

/** The longest a refusal's first line may be: it is what the persona says if the task ends there. */
const FIRST_LINE = 80;
/** What `board_put` draws in ink, by the kind a call names: neither is a kind of item. */
const INKED = Object.freeze(["ring", "word"]);
/** The fields of `board_put` that ink has no use for: it is drawn where its thing is, in her own colour. */
const NOT_INKS = Object.freeze(["x", "y", "w", "h", "color", "from"]);
/** The longest outline a write's answer ends with, and the longest listing of one group. */
const OUTLINE = 1200;
const LISTING = 4000;

/** @returns {FunctionTool} */
const tool = (name, description, properties, required, annotations) =>
  Object.freeze({
    type: "function",
    name,
    description,
    parameters: { type: "object", properties, required, additionalProperties: false },
    annotations,
  });

const definitions = Object.freeze([
  tool(
    "board_arrange",
    "Puts a group of items on the board, laid out as a grid, columns or a flow with arrows. " +
      "For when the user wants ideas, steps, groups or a diagram on the board. " +
      "One call places the whole group and lays it out: a grid, row, column, headed columns, cluster, or a flow joined by arrows. " +
      "Each item gets the id group-1, group-2 and so on, in order. The same group again replaces that group. The result lists every id with its text and place.",
    {
      group: { type: "string", description: "A short id of yours for this group, such as ideas or flow1." },
      layout: {
        type: "string",
        enum: LAYOUTS,
        description: "columns: items written as Heading: text are stacked under their heading. flow: items in order, each joined to the next by an arrow.",
      },
      kind: {
        type: "string",
        enum: GROUP_KINDS,
        description: "What each item is; sticky if left out. image is a picture placeholder whose text says what it should show.",
      },
      items: { type: "array", items: { type: "string" }, description: "The items' text, in order. Up to 40, each a few words." },
      title: { type: "string", description: "Optional. A heading above the group." },
      color: { type: "string", enum: PALETTE, description: "Optional. One colour for the whole group." },
      at: {
        type: "string",
        enum: PLACES,
        description: "Where on the board; free (the default) takes the nearest empty space.",
      },
    },
    ["group", "layout", "items"],
    UPSERT,
  ),
  tool(
    "board_put",
    "Adds or changes one board item, an arrow, or a ring or word in ink. " +
      "For when one thing is added, reworded, resized or joined to another, needs an exact place, or is to be ringed or labelled. " +
      "An item is a sticky note, card, text, shape, frame or picture placeholder, and is known by its id. " +
      "With an id that exists, only the fields you send change. The board is 1600 wide and 1000 tall, x and y from its top-left corner. " +
      "A ring (kind ring) is drawn in ink round the item or the line of ink named in to, and goes where that goes. " +
      "A word (kind word) is written in ink beside the line of ink named in to. " +
      "Ink is drawn in your own colour and has no place or size to send.",
    {
      id: { type: "string", description: "The item's id: one from a result, or a new short id of yours. For a ring or word, a new id of its own." },
      kind: { type: "string", enum: Object.freeze([...KINDS, ...INKED]), description: "What it is. Needed for a new item. ring and word are drawn in ink." },
      text: { type: "string", description: "Its words; for an arrow, a label; for an image, what the picture should show; for a word in ink, the word." },
      x: { type: "number", description: "Its left edge, 0 to 1600." },
      y: { type: "number", description: "Its top edge, 0 to 1000." },
      w: { type: "number", description: "Its width." },
      h: { type: "number", description: "Its height." },
      color: { type: "string", enum: PALETTE },
      from: { type: "string", description: "arrow: the id it starts at." },
      to: { type: "string", description: "arrow: the id it points to. ring: the item or ink it goes round. word: the ink it stands beside." },
    },
    ["id"],
    UPSERT,
  ),
  tool(
    "board_change",
    "Recolours, moves or removes several board items, or rubs out ink. " +
      "For when the user asks to move, recolour, tidy or delete things already on the board, or to rub out or clear what is drawn. " +
      "Items are named by item id or group id; all stands for every item on the board. Arrows joined to a removed item go with it. " +
      "Ink is named by its id, or ink for every line of it, and can only be removed; all leaves ink alone.",
    {
      ids: { type: "array", items: { type: "string" }, description: "Item ids, group ids, ink ids, all, or ink." },
      color: { type: "string", enum: PALETTE },
      dx: { type: "number", description: "Move right by this much (left if negative)." },
      dy: { type: "number", description: "Move down by this much (up if negative)." },
      front: { type: "boolean", description: "True to bring them in front of the rest." },
      remove: { type: "boolean", description: "True to take them off the board." },
    },
    ["ids"],
    ONCE,
  ),
]);

/** What each tool's fields are, for reading a call's arguments whatever shape the worker gave them. */
const FIELDS = Object.freeze({
  board_arrange: { group: "string", layout: "string", kind: "string", items: "strings", title: "string", color: "string", at: "string" },
  board_put: { id: "string", kind: "string", text: "string", x: "number", y: "number", w: "number", h: "number", color: "string", from: "string", to: "string" },
  board_change: { ids: "strings", color: "string", dx: "number", dy: "number", front: "boolean", remove: "boolean" },
});
const NEEDED = Object.freeze({ board_arrange: ["group", "layout", "items"], board_put: ["id"], board_change: ["ids"] });
const OPS = Object.freeze({ board_arrange: "arrange", board_put: "put", board_change: "change" });

/**
 * A refusal: its first line is short enough to be said aloud, and the rest follows on later lines.
 *
 * @returns {ToolAnswer}
 */
function refuse(why) {
  const [first, ...rest] = String(why).split("\n");
  if (first.length <= FIRST_LINE) return { output: [first, ...rest].join("\n"), isError: true, results: [] };
  const cut = first.lastIndexOf(" ", FIRST_LINE - 1);
  const at = cut > 20 ? cut : FIRST_LINE - 1;
  return { output: [`${first.slice(0, at)}…`, `…${first.slice(at).trimStart()}`, ...rest].join("\n"), isError: true, results: [] };
}

/**
 * One argument as the type its field has, or a reason it cannot be.
 *
 * @returns {{value: unknown} | {why: string}}
 */
function read(field, type, given) {
  if (type === "string") {
    if (typeof given === "string") return { value: given };
    if (typeof given === "number" && Number.isFinite(given)) return { value: String(given) };
    return { why: `${field} must be text, in quotes.` };
  }
  if (type === "number") {
    const n = typeof given === "string" && given.trim() ? Number(given) : given;
    if (typeof n === "number" && Number.isFinite(n)) return { value: n };
    return { why: `${field} must be a number, such as 120.` };
  }
  if (type === "boolean") {
    if (typeof given === "boolean") return { value: given };
    if (given === "true" || given === "false") return { value: given === "true" };
    return { why: `${field} must be true or false.` };
  }
  const list = typeof given === "string" ? [given] : given;
  if (Array.isArray(list) && list.every((entry) => typeof entry === "string" || (typeof entry === "number" && Number.isFinite(entry)))) {
    return { value: list.map(String) };
  }
  return { why: `${field} must be a list of text, each in quotes.` };
}

/**
 * What a call made: its changes in the order they were made, what the answer's first line says of them, and
 * what else the worker is told. Or why nothing was made.
 *
 * @typedef {{results: OpResult[], said: string, notes: string[]}} Done
 * @typedef {Done | {why: string}} Made
 * @typedef {{by: "persona", batch?: string}} Maker who makes a call's changes, and the undo step they are one of
 */

/** One change as what a call made, or why it was not made. @param {OpResult} result @returns {Made} */
const whole = (result) => (result.ok ? { results: [result], said: result.said, notes: [...result.warnings] } : { why: result.why ?? result.said });

/** An id as a refusal quotes it: short enough that its first line stays short. */
const short = (id) => (id.length > 24 ? `${id.slice(0, 23)}…` : id);

/**
 * `board_put` with a kind that is drawn in ink: a ring round the thing named in `to`, or a word beside the
 * line of ink named there. With no `to` the ink is about the thing whose id the call gave: a ring sent under
 * the id of its item rings that item, and the model gives the ring a name of its own. Ink has no place, size
 * or colour to set: such fields are left out, and said to be.
 *
 * @param {Record<string, unknown>} op the call's fields @param {Instrument} model @param {Maker} by
 * @returns {Made}
 */
function draw(op, model, by) {
  const about = op.to ?? op.id;
  const made = whole(model.apply(op.kind === "ring" ? { op: "ink", id: op.id, round: about } : { op: "ink", id: op.id, text: op.text, beside: about }, by));
  if ("why" in made) return made;
  const idle = NOT_INKS.filter((field) => op[field] !== undefined);
  if (idle.length) made.notes.push(`Ink has no place, size or colour to set: left out ${idle.join(", ")}.`);
  if (op.kind === "ring" && op.text !== undefined) made.notes.push("A ring has no words: left out text.");
  return made;
}

/**
 * `board_change`: the ids that are ink's, and the word `ink` for every thing in ink, are rubbed out; the
 * rest is the change of items it was. Both are made under the call's one batch, the items' first: ink that
 * went with an item it ringed is gone by then, and is not asked for twice. Ink can only be rubbed out, and
 * `all` leaves it alone. A call that is refused leaves nothing made.
 *
 * @param {Record<string, unknown>} op the call's fields @param {Instrument} model @param {Maker} by
 * @returns {Made}
 */
function change(op, model, by) {
  const asked = /** @type {string[]} */ (op.ids).map((id) => id.trim()).filter(Boolean);
  const board = /** @type {any} */ (model.state());
  const drawn = (id) => (board.ink ?? []).some((entry) => entry.id === id);
  // A name of the model's own form for ink that names nothing on the board is ink that is gone, not an item.
  const gone = (id) => NAMED.test(id) && !drawn(id) && !Object.hasOwn(board.items, id) && !Object.hasOwn(board.groups, id);
  const every = asked.includes("ink");
  const inky = asked.filter((id) => id === "ink" || drawn(id) || gone(id));
  const rest = asked.filter((id) => !inky.includes(id));
  if (!inky.length) return left(whole(model.apply(/** @type {Op} */ (op), by)), op, model);
  if (op.remove !== true) return { why: `Ink can only be rubbed out: send remove for ${short(inky[0])}.` };
  const rub = (ids) => whole(model.apply({ op: "ink", ids, remove: true }, by));
  // Ink that is named and not there is the one thing a rubbing-out is refused for: it is asked before anything is made.
  if (!every && inky.some(gone) && board.ink) return rub(inky);
  const items = rest.length ? whole(model.apply({ ...op, op: "change", ids: rest }, by)) : null;
  if (items && "why" in items) return items;
  const still = /** @type {any} */ (model.state()).ink ?? [];
  const ids = every ? ["all"] : inky.filter((id) => still.some((entry) => entry.id === id));
  // Ink that went with its item is said in the items' own line. With no ink on the board at all, the model says so.
  const ink = ids.length ? rub(ids) : items ? null : rub(inky);
  if (ink && "why" in ink) return ink;
  const parts = /** @type {Done[]} */ ([items, ink].filter(Boolean));
  const notes = parts.flatMap((part) => part.notes);
  if (items && !every && inky.some(gone)) notes.push(`Not on the board: ${inky.filter(gone).map(short).join(", ")}.`);
  return left({ results: parts.flatMap((part) => part.results), said: parts.map((part) => part.said).join(" "), notes }, op, model);
}

/**
 * After `all` is removed the ink is still there: the answer's first line says how much.
 *
 * @param {Made} made @param {Record<string, unknown>} op the call's fields @param {Instrument} model
 * @returns {Made}
 */
function left(made, op, model) {
  if ("why" in made || op.remove !== true || !(/** @type {string[]} */ (op.ids)).some((id) => id.trim() === "all")) return made;
  const ink = /** @type {any} */ (model.state()).ink ?? [];
  return ink.length ? { ...made, said: `${made.said} Ink is left: ${ink.length} ${ink.length === 1 ? "thing" : "things"}.` } : made;
}

/**
 * Runs one of the board's tools on a model.
 *
 * @param {string} name
 * @param {Record<string, unknown>} args
 * @param {Instrument} model
 * @param {{batch: string}} how
 * @returns {ToolAnswer}
 */
function handle(name, args, model, how) {
  try {
    const fields = FIELDS[name];
    if (!fields) return refuse(`The board has no tool called ${String(name).slice(0, 40)}.\nIts tools: ${Object.keys(FIELDS).join(", ")}.`);
    if (!args || typeof args !== "object" || Array.isArray(args)) {
      return refuse("The call's arguments were cut off or were not JSON.\nSend the call again, with shorter text if it was long.");
    }
    /** @type {Record<string, unknown>} */
    const op = { op: OPS[name] };
    const extra = [];
    for (const [field, given] of Object.entries(args)) {
      if (!fields[field]) {
        extra.push(field);
        continue;
      }
      if (given === null || given === undefined) continue;
      const got = read(field, fields[field], given);
      if ("why" in got) return refuse(got.why);
      op[field] = got.value;
    }
    for (const field of NEEDED[name]) {
      if (op[field] === undefined) return refuse(`${name} needs ${field}.`);
    }

    /** @type {Maker} */
    const by = { by: "persona", batch: how && how.batch };
    const made = name === "board_change" ? change(op, model, by) : INKED.includes(String(op.kind)) ? draw(op, model, by) : whole(model.apply(/** @type {Op} */ (op), by));
    if ("why" in made) return refuse(made.why);
    const notes = [...made.notes];
    if (extra.length) notes.push(`Left out, not fields of ${name}: ${extra.slice(0, 6).join(", ")}.`);
    // An arrangement's answer lists the whole group, every id with its text and place; the others end with the board's outline.
    const tail =
      name === "board_arrange"
        ? model.snapshot({ detail: "outline", target: `group:${String(op.group).trim()}`, max: LISTING })
        : model.snapshot({ detail: "outline", max: OUTLINE });
    return { output: [made.said, ...notes, tail].join("\n"), isError: false, results: made.results };
  } catch (error) {
    return refuse(`The board could not run ${String(name).slice(0, 40)}.\n${error instanceof Error ? error.message : String(error)}`);
  }
}

/** @type {ToolSet} */
export const tools = Object.freeze({ definitions, handle });
