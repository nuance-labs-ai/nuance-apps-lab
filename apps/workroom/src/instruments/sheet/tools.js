/**
 * The persona's tools on the sheet: their definitions, written for the task
 * that calls them, and what a call does to a model. The first sentence of each
 * description is all the persona is told while she talks, so it says what
 * the tool does in about 90 characters. What follows is read in a task alone,
 * worded so that the runtime does not copy it to her prompt (`src/tools/definitions.js`).
 * No DOM, no network.
 */

import { ADVERTISED, colIndex, colName, unknown } from "./formulas.js";
import { LIMITS, PALETTE, createSheet, display, readRef } from "./model.js";

/** @typedef {import("../contract.js").FunctionTool} FunctionTool */
/** @typedef {import("../contract.js").Instrument} Instrument */
/** @typedef {import("../contract.js").Op} Op */
/** @typedef {import("../contract.js").ToolAnswer} ToolAnswer */
/** @typedef {import("../contract.js").ToolSet} ToolSet */

/** A repeat changes nothing: it may run again. */
const UPSERT = Object.freeze({ readOnlyHint: false, idempotentHint: true, destructiveHint: false });
/** A repeat would do it twice: run once per request. */
const ONCE = Object.freeze({ readOnlyHint: false, idempotentHint: false, destructiveHint: false });

const ACTIONS = Object.freeze([
  "insert_rows", "delete_rows", "insert_columns", "delete_columns", "sort", "fill_down", "clear", "freeze", "add_sheet", "rename_sheet", "delete_sheet", "chart", "remove_chart",
]);

/** @returns {FunctionTool} */
const tool = (name, description, properties = {}, required = [], annotations) => ({
  type: "function",
  name,
  description,
  parameters: { type: "object", properties, required, additionalProperties: false },
  ...(annotations ? { annotations } : {}),
});

const sheet = { type: "string", description: "The sheet's name. Leave it out for the sheet in front." };

/** @type {readonly FunctionTool[]} */
const definitions = Object.freeze([
  tool(
    "sheet_write",
    "Writes values and formulas into the sheet: a block of cells, single cells, or both. " +
      "For when the user wants a table, numbers, a list or formulas put in or changed. " +
      "A step writes up to two hundred cells, and a larger table goes over several steps. " +
      "rows fills a block from start, left to right and top to bottom; set changes single cells. A value that starts with = is a formula; an empty value clears the cell. " +
      "The result gives the cells written, what each formula comes to, any formula errors, and the sheet as it is now.",
    {
      sheet,
      start: { type: "string", description: "With rows: the top-left cell of the block, such as A1." },
      rows: {
        type: "array",
        items: { type: "string" },
        description:
          "One string per row, top to bottom, with the row's cells parted by a bar. Two rows: Region | Q1 | Q2 and then North | 120 | =B2*1.1. Leave a cell empty between two bars to clear it. A row holds up to 26 cells, and the sheet 200 rows. Send up to two hundred cells in a step, such as fifty rows of four, and the rows after them in the next.",
      },
      set: {
        type: "array",
        items: { type: "string" },
        description: "Single cells, each as the cell, an equals sign, then the value: B7=140, A1=Region, D2==B2+C2 (a formula keeps its own equals sign). At most 60.",
      },
    },
    [],
    UPSERT,
  ),
  tool(
    "sheet_format",
    "Changes how cells look: bold, colours, alignment, number format and column width. " +
      "For when the user asks to make cells bold, coloured, wider, aligned, or shown as money, percent or whole numbers. " +
      "It works over a range, a whole column or a whole row, and never changes a value. Send only what changes. " +
      "The result says what changed, and what the cells showed already.",
    {
      sheet,
      range: { type: "string", description: "The cells: A1:D1, a whole column C:C, a whole row 1:1, or one cell." },
      bold: { type: "boolean" },
      italic: { type: "boolean" },
      fill: { type: "string", enum: PALETTE, description: "The cells' background; none takes it away." },
      color: { type: "string", enum: PALETTE, description: "The text colour; none for the default." },
      align: { type: "string", enum: ["left", "center", "right"] },
      number: { type: "string", enum: ["general", "integer", "decimal", "percent", "currency", "text"], description: "How numbers are shown." },
      decimals: { type: "integer", minimum: 0, maximum: 6, description: "With decimal, percent or currency: how many decimal places." },
      width: { type: "integer", minimum: 40, maximum: 480, description: "Column width in pixels, for the columns in range." },
    },
    ["range"],
    UPSERT,
  ),
  tool(
    "sheet_edit",
    "Changes the sheet's structure: rows, columns, sort, fill, clear, freeze, sheets, charts. " +
      "For when the user asks for rows or columns in or out, a sort, a fill down, a clear, a freeze, a sheet added, renamed or deleted, or a chart made or removed. " +
      "One action per call; several calls in one step run in order, and rows and columns below an insert or delete move, so write cells in a later call, never an earlier one.",
    {
      sheet,
      action: {
        type: "string",
        enum: ACTIONS,
        description: "What to do.",
      },
      at: {
        type: "string",
        description: "Where: a row number such as 5 (rows), a column letter such as C (columns), or a range such as A2:D20 (sort, fill_down, clear, chart). For freeze, the number of header rows.",
      },
      count: { type: "integer", minimum: 1, maximum: 100, description: "insert and delete: how many; 1 if left out." },
      by: { type: "string", description: "sort: the column letter to sort by." },
      descending: { type: "boolean", description: "sort: true for largest first." },
      name: { type: "string", description: "add_sheet and rename_sheet: the new name. chart: its title. remove_chart: the chart's id." },
      kind: { type: "string", enum: ["bar", "line", "pie"], description: "chart: what kind. The first column of the range is the labels." },
    },
    ["action"],
    ONCE,
  ),
]);

// ---- answers -------------------------------------------------------------------

/**
 * A refusal. Its first line is what the persona says if the task ends there, so it is 80 characters or
 * fewer: a longer one is parted at a sentence's end, and what follows goes on the next line.
 * @returns {ToolAnswer}
 */
function refusal(message) {
  const lines = String(message).split("\n");
  let first = lines[0];
  if (first.length > 80) {
    let cut = first.lastIndexOf(". ", 79);
    if (cut < 12) cut = first.lastIndexOf(": ", 79);
    if (cut >= 12) {
      lines.splice(1, 0, first.slice(cut + 2));
      first = first.slice(0, cut + 1);
    } else {
      const space = first.lastIndexOf(" ", 78);
      lines.splice(1, 0, first.slice(space + 1));
      first = `${first.slice(0, space)}…`;
    }
  }
  return { output: [first].concat(lines.slice(1)).join("\n"), isError: true, results: [] };
}

const given = (v) => v !== undefined && v !== null && v !== "";
const list = (names) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0]);

/** A boolean as a call may send it. */
const flag = (v) => (v === "true" ? true : v === "false" ? false : v);

let calls = 0;

/**
 * Runs a call's ops: on a copy first, so a call that cannot go through whole changes nothing, then on the
 * model. The answer's text is what was done, what to know, and the sheet as it now is.
 * @param {Instrument} model
 * @param {Op[]} ops
 * @param {{by: "persona", batch: string}} how
 * @param {boolean} [formulas] say in the answer that no formula came out as an error
 * @param {(() => string) | null} [also] one more sentence for the answer, asked for once the ops have run
 * @returns {ToolAnswer}
 */
function run(model, ops, how, formulas = false, also = null) {
  const trial = createSheet();
  trial.restore(model.serialize());
  for (const op of ops) {
    const tried = trial.apply(op);
    if (!tried.ok) return refusal(tried.why || tried.said);
  }
  const results = [];
  for (const op of ops) {
    const result = model.apply(op, how);
    if (!result.ok) return { ...refusal(result.why || result.said), results };
    results.push(result);
  }
  const warnings = [];
  for (const result of results) for (const warning of result.warnings) warnings.push(warning);
  const errors = warnings.filter((w) => w.indexOf("Formula errors:") === 0);
  const notes = warnings.filter((w) => w.indexOf("Formula errors:") !== 0);
  const parts = results.map((result) => result.said);
  const more = also ? also() : "";
  if (more) parts.push(more);
  if (errors.length) parts.push(errors.join(" "));
  else if (formulas) parts.push("Formula errors: none.");
  for (const note of notes) parts.push(note);
  return { output: `${parts.join(" ")}\n${model.snapshot({ detail: "outline" })}`, isError: false, results };
}

// ---- sheet_write ---------------------------------------------------------------

const formula = (value) => typeof value === "string" && value.length > 1 && value[0] === "=";

/** How many formulas an answer gives the value of. */
const TOLD = 6;

/** What a cell reads as in an answer: text in quotes on one line, a number as the sheet draws it. */
function reads(cell) {
  if (cell.kind === "empty") return "(empty)";
  if (cell.kind !== "text") return cell.text;
  const text = cell.text.replace(/\s+/g, " ").replace(/"/g, "'").trim();
  return `"${text.length > 40 ? `${text.slice(0, 39)}…` : text}"`;
}

/**
 * What the formulas a call wrote come to, as one sentence ("B15 = 162.5."), so that a total said aloud is the
 * sheet's and not a sum made elsewhere. Each value is given as its cell shows it. With more than a few, the
 * last ones are given, since a total stands at the end of its table. A formula that reads as an error is
 * left to the errors' line.
 * @param {Instrument} model the sheet, after the call
 * @param {string | null} sheet the sheet the call wrote on; the one in front when it named none
 * @param {Array<{c: number, r: number}>} places where the call wrote a formula, in the order written
 * @returns {string} empty when no formula written comes to a value
 */
function comes(model, sheet, places) {
  const state = model.state();
  const view = display(state, sheet === null ? state.front : sheet);
  const found = new Map();
  for (const place of places) {
    const cell = view.cell(place.c, place.r);
    if (!formula(cell.raw) || cell.kind === "error") continue;
    // A cell written twice in one call is told once.
    found.set(colName(place.c) + (place.r + 1), reads(cell));
  }
  const all = Array.from(found.keys());
  if (!all.length) return "";
  const said = all
    .slice(-TOLD)
    .map((key) => `${key} = ${found.get(key)}`)
    .join(", ");
  return all.length > TOLD ? `${said} (the last ${TOLD} of ${all.length} formulas).` : `${said}.`;
}

/** A row's cells: parted by a bar (a bar written `\|` is part of the text), or by tabs when it holds no bar. */
function splitRow(text) {
  const row = String(text === null || text === undefined ? "" : text);
  const out = [];
  let cell = "";
  let bars = 0;
  for (let i = 0; i < row.length; i += 1) {
    if (row[i] === "\\" && row[i + 1] === "|") {
      cell += "|";
      i += 1;
    } else if (row[i] === "|") {
      out.push(cell.trim());
      cell = "";
      bars += 1;
    } else cell += row[i];
  }
  out.push(cell.trim());
  if (!bars && row.indexOf("\t") >= 0) return row.split("\t").map((part) => part.trim());
  return out;
}

function sheetWrite(args, model, how) {
  const hasRows = Array.isArray(args.rows) && args.rows.length > 0;
  const hasSet = Array.isArray(args.set) && args.set.length > 0;
  if (!hasRows && !hasSet) return refusal("sheet_write needs rows with start, or set.\nrows: one string per row, cells parted by a bar. set: cells such as B7=140.");
  /** @type {Op[]} */
  const ops = [];
  const written = [];
  /** Where the call writes a formula, in the order written. */
  const places = [];
  /** The one sheet the call is for: the one it names, else the one its block's start names, else the one in front. */
  let named = given(args.sheet) ? String(args.sheet) : null;
  if (hasRows) {
    if (!given(args.start)) return refusal("rows needs start: the block's top-left cell, such as A1.");
    if (args.rows.length > LIMITS.rows) return refusal(`rows takes at most ${LIMITS.rows} rows of ${LIMITS.columns} cells.`);
    const rows = args.rows.map(splitRow);
    const tally = new Map();
    for (const row of rows) tally.set(row.length, (tally.get(row.length) || 0) + 1);
    let usual = rows[0].length;
    for (const [length, n] of tally) if (n > tally.get(usual)) usual = length;
    const odd = rows.findIndex((row) => row.length !== usual);
    if (odd >= 0) {
      const others = rows.length === 2 ? `row ${odd === 0 ? 2 : 1} has` : "the others have";
      return refusal(`Row ${odd + 1} has ${rows[odd].length} cells and ${others} ${usual}. Send every row with the same cells.`);
    }
    if (usual > LIMITS.columns) return refusal(`Each row has ${usual} cells. A row holds at most ${LIMITS.columns}.`);
    const start = readRef(String(args.start));
    if (named === null && start.kind === "cells" && start.sheet) named = start.sheet;
    rows.forEach((row, i) =>
      row.forEach((value, j) => {
        written.push(value);
        if (formula(value) && start.kind === "cells") places.push({ c: start.c1 + j, r: start.r1 + i });
      }),
    );
    ops.push({ op: "write", sheet: args.sheet, start: String(args.start), rows });
  }
  if (hasSet) {
    if (args.set.length > 60) return refusal("set takes at most 60 cells. Use rows for a block.");
    const cells = {};
    for (let i = 0; i < args.set.length; i += 1) {
      const item = String(args.set[i] === null || args.set[i] === undefined ? "" : args.set[i]);
      const eq = item.indexOf("=");
      const place = eq > 0 ? readRef(item.slice(0, eq)) : { problem: true };
      if (place.problem || place.kind !== "cells" || place.whole || place.c1 !== place.c2 || place.r1 !== place.r2) {
        if (eq > 0 && typeof place.problem === "string" && place.problem.indexOf("past the sheet") >= 0) return refusal(place.problem);
        return refusal(`set item ${i + 1} is not a cell, an equals sign, then a value, such as B7=140.`);
      }
      const value = item.slice(eq + 1).trim();
      cells[colName(place.c1) + (place.r1 + 1)] = value;
      written.push(value);
      if (formula(value)) places.push({ c: place.c1, r: place.r1 });
    }
    ops.push({ op: "set", sheet: named === null ? args.sheet : named, cells });
  }
  // A formula the sheet cannot work out is refused whole, so no broken cell is left for a watcher to see.
  const strangers = [];
  for (const value of written) {
    if (!formula(value)) continue;
    for (const name of unknown(value)) if (strangers.indexOf(name) < 0) strangers.push(name);
  }
  if (strangers.length) {
    const shown = strangers.slice(0, 4).map((name) => name.slice(0, 16));
    return refusal(`${list(shown)} ${shown.length === 1 ? "is not a formula" : "are not formulas"} here.\nUse: ${ADVERTISED.join(", ")}.`);
  }
  return run(model, ops, how, true, () => comes(model, named, places));
}

// ---- sheet_format --------------------------------------------------------------

function sheetFormat(args, model, how) {
  if (!given(args.range)) return refusal("sheet_format needs range: A1:D1, C:C, 1:1 or one cell.");
  /** @type {Op} */
  const op = { op: "format", sheet: args.sheet, range: String(args.range) };
  for (const field of ["bold", "italic"]) if (given(args[field])) op[field] = flag(args[field]);
  for (const field of ["fill", "color", "align", "number", "decimals", "width"]) if (given(args[field])) op[field] = args[field];
  return run(model, [op], how);
}

// ---- sheet_edit ----------------------------------------------------------------

/** Where rows go in or out: "5", 5, "5:6" (two rows) or a cell such as A5. */
function rowsAt(at, count) {
  const text = String(at).trim().replace(/\$/g, "");
  let m = /^(\d+)(?::(\d+))?$/.exec(text);
  if (m) return { at: Number(m[1]), count: given(count) ? count : m[2] ? Math.abs(Number(m[2]) - Number(m[1])) + 1 : 1 };
  m = /^[A-Za-z]{1,2}(\d+)$/.exec(text);
  return m ? { at: Number(m[1]), count: given(count) ? count : 1 } : null;
}

/** Where columns go in or out: "C", "C:D" (two columns) or a cell such as C1. */
function columnsAt(at, count) {
  const text = String(at).trim().replace(/\$/g, "");
  let m = /^([A-Za-z]{1,2})(?::([A-Za-z]{1,2}))?$/.exec(text);
  if (m) return { at: m[1].toUpperCase(), count: given(count) ? count : m[2] ? Math.abs(colIndex(m[2]) - colIndex(m[1])) + 1 : 1 };
  m = /^([A-Za-z]{1,2})\d+$/.exec(text);
  return m ? { at: m[1].toUpperCase(), count: given(count) ? count : 1 } : null;
}

function sheetEdit(args, model, how) {
  const action = given(args.action) ? String(args.action).toLowerCase() : "";
  if (ACTIONS.indexOf(action) < 0) return refusal(`sheet_edit needs action${action ? `, and has none named ${action.slice(0, 24)}` : ""}.\nOne of: ${ACTIONS.join(", ")}.`);
  const { at } = args;
  /** @type {Op} */
  let op;
  if (action === "insert_rows" || action === "delete_rows") {
    const where = given(at) ? rowsAt(at, args.count) : null;
    if (!where) return refusal(`${action} needs at: a row number, such as 5.`);
    op = { op: action, sheet: args.sheet, ...where };
  } else if (action === "insert_columns" || action === "delete_columns") {
    const where = given(at) ? columnsAt(at, args.count) : null;
    if (!where) return refusal(`${action} needs at: a column letter, such as C.`);
    op = { op: action, sheet: args.sheet, ...where };
  } else if (action === "sort") {
    if (!given(at) || !given(args.by)) return refusal("sort needs a range and the column to sort by.\nat: the rows to sort, such as A2:D20. by: a column letter, such as C.");
    op = { op: "sort", sheet: args.sheet, range: String(at), by: String(args.by), descending: flag(args.descending) === true };
  } else if (action === "fill_down" || action === "clear" || action === "chart") {
    if (!given(at)) return refusal(`${action} needs at: a range, such as A2:D20.`);
    op = { op: action, sheet: args.sheet, range: String(at) };
    if (action === "chart") {
      if (given(args.kind)) op.kind = args.kind;
      if (given(args.name)) op.title = String(args.name);
    }
  } else if (action === "freeze") {
    const rows = given(at) ? /^\s*(?:\d+\s*:\s*)?(\d+)\s*$/.exec(String(at)) : ["", "1"];
    if (!rows) return refusal("freeze needs at: the number of header rows, such as 1; 0 unfreezes.");
    op = { op: "freeze", sheet: args.sheet, rows: Number(rows[1]) };
  } else if (action === "add_sheet") {
    op = { op: "add_sheet", name: given(args.name) ? args.name : args.sheet };
  } else if (action === "rename_sheet") {
    if (!given(args.name)) return refusal("rename_sheet needs name: the sheet's new name.");
    op = { op: "rename_sheet", sheet: args.sheet, name: args.name };
  } else if (action === "delete_sheet") {
    op = { op: "delete_sheet", sheet: given(args.sheet) ? args.sheet : args.name };
  } else {
    op = { op: "remove_chart", sheet: args.sheet, id: given(args.name) ? args.name : at };
  }
  return run(model, [op], how, action === "fill_down");
}

const RUNNERS = { sheet_write: sheetWrite, sheet_format: sheetFormat, sheet_edit: sheetEdit };

/** @type {ToolSet["handle"]} */
function handle(name, args, model, how) {
  try {
    const runner = RUNNERS[name];
    if (!runner) return refusal(`The sheet has no tool named ${String(name).slice(0, 32)}.`);
    if (!args || typeof args !== "object" || Array.isArray(args)) {
      return refusal("The call's arguments did not arrive whole.\nSend the call again; if it was long, send fewer rows in each call.");
    }
    if (!model || model.id !== "sheet") return refusal("The sheet is not on the canvas.");
    return runner(args, model, { by: "persona", batch: how && how.batch ? String(how.batch) : `call-${(calls += 1)}` });
  } catch {
    return refusal("The sheet could not run that call.\nCheck its arguments against the tool's description and send it again.");
  }
}

/** @type {ToolSet} */
export const tools = Object.freeze({ definitions, handle });
