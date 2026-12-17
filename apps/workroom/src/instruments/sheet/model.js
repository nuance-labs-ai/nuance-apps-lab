/**
 * The sheet: a few named grids of cells, the looks laid over them, and charts.
 * State is plain JSON and a change makes a new object, so an undo step is the
 * state before it. No DOM.
 *
 * A cell holds what was typed: text, a number, or a formula (text that starts
 * with `=`). Values are worked out when read, never stored. A look is a rule
 * over a range, so a cell written into a blue column afterwards is blue.
 */

import { GRID, adjust, colIndex, colName, createValues, isError, moveSpan, numeric, order, plain, resheet, shift, unknown, ADVERTISED } from "./formulas.js";
import { fitted, own, shares } from "../few.js";

/** @typedef {import("../contract.js").Instrument} Instrument */
/** @typedef {import("../contract.js").Op} Op */
/** @typedef {import("../contract.js").OpResult} OpResult */
/** @typedef {import("../contract.js").Beat} Beat */
/** @typedef {import("../contract.js").Ref} Ref */

export const LIMITS = Object.freeze({
  columns: GRID.columns,
  rows: GRID.rows,
  sheets: 4,
  charts: 4,
  frozen: 10,
  looks: 120,
  text: 2000,
  steps: 50,
  /** The rows a sheet shows before anything is written far down it. */
  shown: 60,
  /** A change of more cells than this is performed a row at a time, and never in more beats than this. */
  beats: 40,
});

export const PALETTE = Object.freeze(["none", "gray", "red", "orange", "yellow", "green", "teal", "blue", "purple", "pink"]);
export const ALIGNS = Object.freeze(["left", "center", "right"]);
export const NUMBERS = Object.freeze(["general", "integer", "decimal", "percent", "currency", "text"]);
export const CHARTS = Object.freeze(["bar", "line", "pie"]);
const LOOK_FIELDS = Object.freeze(["bold", "italic", "fill", "color", "align", "number", "decimals"]);

/**
 * @typedef {object} Sheet
 * @property {string} name
 * @property {number} columns
 * @property {number} rows how many rows are shown; it grows as cells are written further down
 * @property {Record<string, string | number>} cells by address: "B2"
 * @property {Array<{range: string, bold?: boolean, italic?: boolean, fill?: string, color?: string, align?: string, number?: string, decimals?: number}>} looks
 * @property {Record<string, number>} widths by column letter, in pixels
 * @property {number} frozen header rows that stay in view
 * @property {Array<{id: string, kind: string, range: string, title: string}>} charts
 *
 * @typedef {{v: 1, front: string, sheets: Sheet[]}} State
 *
 * @typedef {{kind: "cells", sheet: string | null, c1: number, r1: number, c2: number, r2: number, whole: "cols" | "rows" | null}} Box
 */

// ---- places --------------------------------------------------------------------

/** @returns {string} "B2" for column 1, row 1 (both from 0) */
export const cellName = (c, r) => colName(c) + (r + 1);

const cellAt = (key) => {
  const m = /^([A-Z]{1,2})(\d{1,3})$/.exec(key);
  return m ? { c: colIndex(m[1]), r: Number(m[2]) - 1 } : null;
};

/**
 * Reads a place on the sheet.
 * @param {unknown} text "B2", "A1:D8", "C:C", "3:3", "Notes!A1", "chart:ch1"
 * @returns {Box | {kind: "chart", sheet: string | null, id: string} | {problem: string}}
 */
export function readRef(text) {
  const written = String(text === null || text === undefined ? "" : text).trim();
  let rest = written;
  let sheet = null;
  const bang = rest.lastIndexOf("!");
  if (bang >= 0) {
    sheet = rest.slice(0, bang).trim().replace(/^'(.*)'$/, "$1").replace(/''/g, "'");
    rest = rest.slice(bang + 1).trim();
  }
  const chart = /^chart:([A-Za-z0-9_-]+)$/i.exec(rest);
  if (chart) return { kind: "chart", sheet, id: chart[1].toLowerCase() };
  rest = rest.replace(/\$/g, "").replace(/\s+/g, "").toUpperCase();
  let box = null;
  let m;
  if ((m = /^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(rest))) {
    box = { c1: colIndex(m[1]), r1: Number(m[2]) - 1, c2: colIndex(m[3] || m[1]), r2: Number(m[4] || m[2]) - 1, whole: null };
  } else if ((m = /^([A-Z]+):([A-Z]+)$/.exec(rest))) {
    box = { c1: colIndex(m[1]), r1: 0, c2: colIndex(m[2]), r2: LIMITS.rows - 1, whole: "cols" };
  } else if ((m = /^(\d+):(\d+)$/.exec(rest))) {
    box = { c1: 0, r1: Number(m[1]) - 1, c2: LIMITS.columns - 1, r2: Number(m[2]) - 1, whole: "rows" };
  }
  const shown = clip(written, 24);
  if (!box || box.r1 < 0 || box.r2 < 0) return { problem: `${shown || "That"} is not a place on the sheet. Use A1, A1:D8, C:C or 3:3.` };
  if (Math.max(box.c1, box.c2) >= LIMITS.columns) return { problem: `${shown} is past the sheet's last column (${colName(LIMITS.columns - 1)}).` };
  if (Math.max(box.r1, box.r2) >= LIMITS.rows) return { problem: `${shown} is past the sheet's last row (${LIMITS.rows}).` };
  return {
    kind: "cells",
    sheet,
    c1: Math.min(box.c1, box.c2),
    r1: Math.min(box.r1, box.r2),
    c2: Math.max(box.c1, box.c2),
    r2: Math.max(box.r1, box.r2),
    whole: box.whole,
  };
}

/** @param {{c1: number, r1: number, c2: number, r2: number, whole?: "cols" | "rows" | null}} box @param {string | null} [sheet] */
export function spellRef(box, sheet = null) {
  let text;
  if (box.whole === "cols") text = `${colName(box.c1)}:${colName(box.c2)}`;
  else if (box.whole === "rows") text = `${box.r1 + 1}:${box.r2 + 1}`;
  else if (box.c1 === box.c2 && box.r1 === box.r2) text = cellName(box.c1, box.r1);
  else text = `${cellName(box.c1, box.r1)}:${cellName(box.c2, box.r2)}`;
  return sheet ? `${sheet}!${text}` : text;
}

/** A range as a person says it: "column C", "rows 2 to 4", "A1:D1". */
function sayRange(range) {
  const box = readRef(range);
  if (box.kind !== "cells" || !box.whole) return range;
  if (box.whole === "cols") return box.c1 === box.c2 ? `column ${colName(box.c1)}` : `columns ${colName(box.c1)} to ${colName(box.c2)}`;
  return box.r1 === box.r2 ? `row ${box.r1 + 1}` : `rows ${box.r1 + 1} to ${box.r2 + 1}`;
}

const clip = (text, max) => (text.length > max ? `${text.slice(0, Math.max(0, max - 1))}…` : text);
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const cells = (box) => (box.c2 - box.c1 + 1) * (box.r2 - box.r1 + 1);
const covers = (outer, inner) => outer.c1 <= inner.c1 && outer.c2 >= inner.c2 && outer.r1 <= inner.r1 && outer.r2 >= inner.r2;

// ---- state ---------------------------------------------------------------------

/** @returns {Sheet} */
const blank = (name) => ({ name, columns: LIMITS.columns, rows: LIMITS.shown, cells: {}, looks: [], widths: {}, frozen: 0, charts: [] });
/** @returns {State} */
const fresh = () => ({ v: 1, front: "Sheet1", sheets: [blank("Sheet1")] });

/** The box round a sheet's filled cells, or null for an empty sheet. */
export function usedBox(sheet) {
  let box = null;
  for (const key of Object.keys(sheet.cells)) {
    const at = cellAt(key);
    if (!at) continue;
    if (!box) box = { c1: at.c, r1: at.r, c2: at.c, r2: at.r };
    else {
      box.c1 = Math.min(box.c1, at.c);
      box.c2 = Math.max(box.c2, at.c);
      box.r1 = Math.min(box.r1, at.r);
      box.r2 = Math.max(box.r2, at.r);
    }
  }
  return box;
}

/** A sheet shows a screen of rows, and always some below its last filled one. */
function fit(sheet) {
  const used = usedBox(sheet);
  const rows = Math.min(LIMITS.rows, Math.max(LIMITS.shown, used ? used.r2 + 21 : 0));
  return rows === sheet.rows ? sheet : { ...sheet, rows };
}

const findSheet = (state, name) => {
  const wanted = String(name).trim().toLowerCase();
  for (let i = 0; i < state.sheets.length; i += 1) if (state.sheets[i].name.toLowerCase() === wanted) return i;
  return -1;
};

const withSheet = (state, index, sheet, front = true) => {
  const sheets = state.sheets.slice();
  sheets[index] = fit(sheet);
  return { ...state, sheets, front: front ? sheets[index].name : state.front };
};

/** What was typed, as what a cell holds: a number for text that reads as one, null for nothing. */
function coerce(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  const text = String(v).trim();
  if (text === "") return null;
  if (text[0] !== "=" && /^-?(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d+)?$/.test(text) && /\d/.test(text)) return Number(text.replace(/,/g, ""));
  return text.length > LIMITS.text ? text.slice(0, LIMITS.text) : text;
}

const isFormula = (raw) => typeof raw === "string" && raw.length > 1 && raw[0] === "=";

/** A valid sheet name, or a reason it is not one. */
function sheetName(name) {
  const text = String(name === null || name === undefined ? "" : name).trim().replace(/\s+/g, " ");
  if (!text) return { problem: "A sheet needs a name." };
  if (text.length > 24) return { problem: "A sheet's name is at most 24 characters." };
  if (/[!:'|[\]]/.test(text)) return { problem: "A sheet's name cannot hold ! : ' | [ or ]." };
  return { name: text };
}

// ---- results -------------------------------------------------------------------

/** @returns {{ok: false, why: string}} */
const refuse = (why) => ({ ok: false, why });
/** A change that went through: `state` is the same object when nothing is different. */
const done = (state, said, changed, beats, warnings = []) => ({ ok: true, state, said, changed, beats, warnings });
const same = (state, said) => done(state, said, [], []);
/** @returns {Beat} */
const beat = (op, ref, kind, weight, label) => ({ op, ref, kind, weight: Math.max(1, weight), label });

/** The sheet an op names (the one in front when it names none) or a refusal. */
function target(state, op) {
  const named = op.sheet === undefined || op.sheet === null || op.sheet === "" ? state.front : op.sheet;
  const index = findSheet(state, named);
  if (index < 0) return refuse(`No sheet named ${clip(String(named), 24)}. Sheets: ${state.sheets.map((s) => s.name).join(", ")}.`);
  return { ok: true, index, sheet: state.sheets[index] };
}

/** A range an op names, on the op's own sheet. */
function rangeOf(op, text, what) {
  if (text === undefined || text === null || text === "") return refuse(`${what} needs a range, such as A2:D20.`);
  const box = readRef(text);
  if (box.problem) return refuse(box.problem);
  if (box.kind !== "cells") return refuse(`${what} needs cells, such as A2:D20, not a chart.`);
  return { ok: true, box, op: box.sheet && !op.sheet ? { ...op, sheet: box.sheet } : op };
}

/** The formulas among `keys` that now read as errors, as one warning line. */
function formulaErrors(state, sheet, keys) {
  const values = createValues(state.sheets);
  const bad = [];
  const names = [];
  for (const key of keys) {
    const raw = sheet.cells[key];
    if (!isFormula(raw)) continue;
    const at = cellAt(key);
    const v = values.read(sheet.name, at.c, at.r);
    if (!isError(v)) continue;
    bad.push(`${key} ${v.error}`);
    for (const name of unknown(raw)) if (names.indexOf(name) < 0) names.push(name);
  }
  if (!bad.length) return [];
  const list = bad.length > 8 ? `${bad.slice(0, 8).join(", ")} and ${bad.length - 8} more` : bad.join(", ");
  const hint = names.length ? ` ${names.join(", ")} ${names.length === 1 ? "is" : "are"} not here; use ${ADVERTISED.join(", ")}.` : "";
  return [`Formula errors: ${list}.${hint}`];
}

// ---- writing cells -------------------------------------------------------------

/**
 * Lays values over a sheet's cells.
 * @param {Sheet} sheet
 * @param {Array<{c: number, r: number, value: string | number | null}>} items
 * @returns {{cells: Record<string, string | number>, touched: Array<{c: number, r: number, key: string, value: string | number | null}>}}
 *   the new cells, and the items that made a difference, in the order given
 */
function lay(sheet, items) {
  const next = { ...sheet.cells };
  const touched = [];
  for (const item of items) {
    const key = cellName(item.c, item.r);
    const before = next[key] === undefined ? null : next[key];
    if (before === item.value) continue;
    if (item.value === null) delete next[key];
    else next[key] = item.value;
    touched.push({ ...item, key });
  }
  return { cells: next, touched };
}

const boxOf = (touched) => {
  const box = { c1: touched[0].c, r1: touched[0].r, c2: touched[0].c, r2: touched[0].r };
  for (const t of touched) {
    box.c1 = Math.min(box.c1, t.c);
    box.c2 = Math.max(box.c2, t.c);
    box.r1 = Math.min(box.r1, t.r);
    box.r2 = Math.max(box.r2, t.r);
  }
  return box;
};

/** A block of rows as beats: a cell at a time while it is small, then a row at a time, then several rows. */
function blockBeats(name, c1, r1, rows, touched, byRow = touched.length > LIMITS.beats) {
  if (!byRow) {
    return touched.map((t) =>
      beat(
        { op: "write", sheet: name, start: t.key, rows: [[t.value]] },
        `${name}!${t.key}`,
        t.value === null ? "remove" : "type",
        1,
        `${t.value === null ? "Clearing" : "Typing"} ${t.key}`,
      ),
    );
  }
  const live = [];
  const seen = new Set(touched.map((t) => t.r));
  for (let i = 0; i < rows.length; i += 1) if (seen.has(r1 + i)) live.push(i);
  const per = Math.ceil(live.length / LIMITS.beats);
  const beats = [];
  for (let i = 0; i < live.length; i += per) {
    const first = live[i];
    const last = live[Math.min(live.length, i + per) - 1];
    const part = rows.slice(first, last + 1);
    const width = Math.max(...part.map((row) => row.length));
    const box = { c1, r1: r1 + first, c2: c1 + width - 1, r2: r1 + last };
    beats.push(
      beat(
        { op: "write", sheet: name, start: cellName(c1, r1 + first), rows: part },
        spellRef(box, name),
        "fill",
        width * part.length,
        first === last ? `Filling row ${r1 + first + 1}` : `Filling rows ${r1 + first + 1} to ${r1 + last + 1}`,
      ),
    );
  }
  return beats;
}

function write(state, op) {
  const start = readRef(op.start === undefined || op.start === null || op.start === "" ? "A1" : op.start);
  if (start.problem) return refuse(start.problem);
  if (start.kind !== "cells" || start.whole) return refuse("start is one cell, the block's top-left corner, such as A1.");
  const at = target(state, start.sheet && !op.sheet ? { ...op, sheet: start.sheet } : op);
  if (!at.ok) return at;
  if (!Array.isArray(op.rows) || !op.rows.length) return refuse("write needs rows: at least one row of cells.");
  const rows = op.rows.map((row) => (Array.isArray(row) ? row.map(coerce) : [coerce(row)]));
  const width = Math.max(...rows.map((row) => row.length));
  if (!width) return refuse("write needs rows: at least one row of cells.");
  const endCol = start.c1 + width - 1;
  const endRow = start.r1 + rows.length - 1;
  if (endCol >= LIMITS.columns) return refuse(`The block ends at column ${colName(endCol)}, past the sheet's last column (${colName(LIMITS.columns - 1)}).`);
  if (endRow >= LIMITS.rows) return refuse(`The block ends at row ${endRow + 1}, past the sheet's last row (${LIMITS.rows}).`);
  const items = [];
  rows.forEach((row, i) => row.forEach((value, j) => items.push({ c: start.c1 + j, r: start.r1 + i, value })));
  const box = { c1: start.c1, r1: start.r1, c2: endCol, r2: endRow };
  const ref = spellRef(box, at.sheet.name);
  const { cells: next, touched } = lay(at.sheet, items);
  if (!touched.length) return same(state, `Nothing changed: ${ref} already holds that.`);
  const after = withSheet(state, at.index, { ...at.sheet, cells: next });
  return done(
    after,
    `Wrote ${count(rows.length, "row")} by ${count(width, "column")} at ${ref}.`,
    [spellRef(boxOf(touched), at.sheet.name)],
    blockBeats(at.sheet.name, start.c1, start.r1, rows, touched),
    formulaErrors(after, after.sheets[at.index], touched.map((t) => t.key)),
  );
}

function set(state, op) {
  const at = target(state, op);
  if (!at.ok) return at;
  const given = op.cells && typeof op.cells === "object" && !Array.isArray(op.cells) ? Object.keys(op.cells) : [];
  if (!given.length) return refuse("set needs cells: an address and a value for each, such as B7 and 140.");
  if (given.length > LIMITS.rows) return refuse(`set takes at most ${LIMITS.rows} cells. Use write for a block.`);
  const items = [];
  for (const key of given) {
    const place = readRef(key);
    if (place.problem) return refuse(place.problem);
    if (place.kind !== "cells" || place.whole || place.c1 !== place.c2 || place.r1 !== place.r2) return refuse(`${clip(key, 24)} is not one cell. set takes single cells, such as B7.`);
    items.push({ c: place.c1, r: place.r1, value: coerce(op.cells[key]) });
  }
  const name = at.sheet.name;
  const { cells: next, touched } = lay(at.sheet, items);
  const keys = items.map((item) => cellName(item.c, item.r));
  const list = keys.length > 6 ? `${keys.slice(0, 6).join(", ")}…` : keys.join(", ");
  if (!touched.length) return same(state, `Nothing changed: ${list} already ${keys.length === 1 ? "holds" : "hold"} that.`);
  const after = withSheet(state, at.index, { ...at.sheet, cells: next });
  return done(
    after,
    `Set ${count(keys.length, "cell")} (${list}).`,
    touched.map((t) => `${name}!${t.key}`),
    touched.map((t) =>
      beat({ op: "set", sheet: name, cells: { [t.key]: t.value } }, `${name}!${t.key}`, t.value === null ? "remove" : "type", 1, `${t.value === null ? "Clearing" : "Typing"} ${t.key}`),
    ),
    formulaErrors(after, after.sheets[at.index], touched.map((t) => t.key)),
  );
}

function clear(state, op) {
  const range = rangeOf(op, op.range, "clear");
  if (!range.ok) return range;
  const at = target(state, range.op);
  if (!at.ok) return at;
  const { box } = range;
  const text = spellRef(box);
  const next = {};
  let gone = 0;
  for (const key of Object.keys(at.sheet.cells)) {
    const place = cellAt(key);
    if (place && place.c >= box.c1 && place.c <= box.c2 && place.r >= box.r1 && place.r <= box.r2) gone += 1;
    else next[key] = at.sheet.cells[key];
  }
  if (!gone) return same(state, `Nothing changed: ${text} is already empty.`);
  const ref = spellRef(box, at.sheet.name);
  return done(
    withSheet(state, at.index, { ...at.sheet, cells: next }),
    `Cleared ${text} (${count(gone, "cell")}). Its formats stay.`,
    [ref],
    [beat({ op: "clear", sheet: at.sheet.name, range: text }, ref, "remove", Math.min(gone, 12), `Clearing ${text}`)],
  );
}

function fillDown(state, op) {
  const range = rangeOf(op, op.range, "fill_down");
  if (!range.ok) return range;
  const at = target(state, range.op);
  if (!at.ok) return at;
  let { box } = range;
  if (box.whole === "cols") {
    const used = usedBox(at.sheet);
    box = { ...box, r1: Math.min(at.sheet.frozen, LIMITS.rows - 2), r2: used ? used.r2 : 0, whole: null };
  }
  if (box.whole === "rows" || box.r2 <= box.r1) return refuse("fill_down needs a range of two rows or more, such as D2:D20.");
  const top = [];
  for (let c = box.c1; c <= box.c2; c += 1) {
    const raw = at.sheet.cells[cellName(c, box.r1)];
    top.push(raw === undefined ? null : raw);
  }
  const topText = spellRef({ c1: box.c1, r1: box.r1, c2: box.c2, r2: box.r1 });
  if (top.every((v) => v === null)) return refuse(`Nothing in ${topText} to fill down. Write the top row first.`);
  const rows = [];
  const items = [];
  for (let r = box.r1 + 1; r <= box.r2; r += 1) {
    const row = top.map((raw) => (isFormula(raw) ? shift(raw, 0, r - box.r1) : raw));
    rows.push(row);
    row.forEach((value, j) => items.push({ c: box.c1 + j, r, value }));
  }
  const name = at.sheet.name;
  const text = spellRef(box);
  const { cells: next, touched } = lay(at.sheet, items);
  if (!touched.length) return same(state, `Nothing changed: ${text} is already filled down.`);
  const after = withSheet(state, at.index, { ...at.sheet, cells: next });
  return done(
    after,
    `Filled ${topText} down to row ${box.r2 + 1}.`,
    [spellRef(boxOf(touched), name)],
    // Rows land one at a time whatever the size: a fill is a run down the column.
    blockBeats(name, box.c1, box.r1 + 1, rows, touched, true),
    formulaErrors(after, after.sheets[at.index], touched.map((t) => t.key)),
  );
}

// ---- looks ---------------------------------------------------------------------

/** What one field of a look shows, as text: none for what a bare cell shows too (not bold, no fill). */
const shows = (value) => (value === undefined || value === false || value === "none" ? "" : String(value));

/**
 * The look each cell comes to under a sheet's formats: a later format wins, field by field. Only the cells
 * some format reaches are told, and with `within` only those inside that box.
 * @param {Sheet["looks"]} rules
 * @param {{c1: number, r1: number, c2: number, r2: number} | null} [within]
 * @returns {Map<string, Record<string, unknown>>} by address
 */
function lookAt(rules, within = null) {
  const found = new Map();
  for (const rule of rules) {
    const box = readRef(rule.range);
    if (box.kind !== "cells") continue;
    const c1 = within ? Math.max(box.c1, within.c1) : box.c1;
    const c2 = within ? Math.min(box.c2, within.c2) : box.c2;
    const r1 = within ? Math.max(box.r1, within.r1) : box.r1;
    const r2 = within ? Math.min(box.r2, within.r2) : box.r2;
    for (let r = r1; r <= r2; r += 1) {
      for (let c = c1; c <= c2; c += 1) {
        const key = cellName(c, r);
        let look = found.get(key);
        if (!look) {
          look = {};
          found.set(key, look);
        }
        for (const field of LOOK_FIELDS) if (rule[field] !== undefined) look[field] = rule[field];
      }
    }
  }
  return found;
}

/** A look's fields as a few words: "bold, fill blue". */
export function sayLook(look) {
  const parts = [];
  if (look.bold !== undefined) parts.push(look.bold ? "bold" : "not bold");
  if (look.italic !== undefined) parts.push(look.italic ? "italic" : "not italic");
  if (look.fill !== undefined) parts.push(look.fill === "none" ? "no fill" : `fill ${look.fill}`);
  if (look.color !== undefined) parts.push(look.color === "none" ? "default text colour" : `text ${look.color}`);
  if (look.align !== undefined) parts.push(`aligned ${look.align}`);
  if (look.number !== undefined) parts.push(look.decimals !== undefined ? `${look.number}, ${count(look.decimals, "decimal")}` : look.number);
  else if (look.decimals !== undefined) parts.push(count(look.decimals, "decimal"));
  return parts.join(", ");
}

function format(state, op) {
  const range = rangeOf(op, op.range, "format");
  if (!range.ok) return range;
  const at = target(state, range.op);
  if (!at.ok) return at;
  const { box } = range;
  const warnings = [];
  const look = {};
  for (const field of ["bold", "italic"]) {
    if (op[field] === undefined || op[field] === null) continue;
    if (typeof op[field] !== "boolean") return refuse(`${field} is true or false.`);
    look[field] = op[field];
  }
  const lists = { fill: PALETTE, color: PALETTE, align: ALIGNS, number: NUMBERS };
  for (const field of Object.keys(lists)) {
    if (op[field] === undefined || op[field] === null) continue;
    const value = String(op[field]).toLowerCase();
    if (lists[field].indexOf(value) < 0) return refuse(`${field} cannot be ${clip(value, 24)}.\nIt is one of: ${lists[field].join(", ")}.`);
    look[field] = value;
  }
  if (op.decimals !== undefined && op.decimals !== null) {
    const n = Math.round(Number(op.decimals));
    if (!Number.isFinite(n)) return refuse("decimals is a whole number from 0 to 6.");
    look.decimals = Math.min(6, Math.max(0, n));
    if (look.decimals !== n) warnings.push(`decimals was set to ${look.decimals}: it runs from 0 to 6.`);
  }
  let width = null;
  if (op.width !== undefined && op.width !== null) {
    const n = Math.round(Number(op.width));
    if (!Number.isFinite(n)) return refuse("width is a number of pixels from 40 to 480.");
    width = Math.min(480, Math.max(40, n));
    if (width !== n) warnings.push(`width was set to ${width}: it runs from 40 to 480.`);
  }
  const fields = Object.keys(look);
  if (!fields.length && width === null) return refuse("Nothing to format: send bold, italic, fill, color, align, number or width.");

  const text = spellRef(box);
  // A field every cell of the range shows already is no change, whatever formats gave the cells that look.
  const before = lookAt(at.sheet.looks, box);
  const fresh = {};
  const stale = {};
  for (const field of fields) {
    const wanted = shows(look[field]);
    let shown = true;
    for (let r = box.r1; r <= box.r2 && shown; r += 1) {
      for (let c = box.c1; c <= box.c2 && shown; c += 1) {
        const had = before.get(cellName(c, r));
        shown = shows(had ? had[field] : undefined) === wanted;
      }
    }
    (shown ? stale : fresh)[field] = look[field];
  }
  let wider = false;
  for (let c = box.c1; width !== null && c <= box.c2 && !wider; c += 1) wider = at.sheet.widths[colName(c)] !== width;
  const made = [sayLook(fresh), wider ? `width ${width}` : ""].filter(Boolean).join(", ");
  const kept = [sayLook(stale), width !== null && !wider ? `width ${width}` : ""].filter(Boolean).join(", ");
  if (!made) return same(state, `Nothing changed: ${text} already looks that way (${kept}).`);

  const restyled = Object.keys(fresh).length > 0;
  let looks = at.sheet.looks;
  if (restyled) {
    // A rule that the new one covers, field for field, can no longer show: it goes.
    looks = looks.filter((old) => {
      const oldBox = readRef(old.range);
      const shadowed = covers(box, oldBox) && Object.keys(old).every((key) => key === "range" || look[key] !== undefined);
      return !shadowed;
    });
    looks.push({ range: text, ...look });
    if (looks.length > LIMITS.looks) return refuse("The sheet has too many separate formats. Format whole columns or rows.");
  }
  let widths = at.sheet.widths;
  if (wider) {
    widths = { ...widths };
    for (let c = box.c1; c <= box.c2; c += 1) widths[colName(c)] = width;
  }
  const ref = spellRef(box, at.sheet.name);
  const played = { op: "format", sheet: at.sheet.name, range: text, ...look };
  if (width !== null) played.width = width;
  return done(
    withSheet(state, at.index, { ...at.sheet, looks, widths }),
    `Formatted ${text}: ${made}${kept ? `; already ${kept}` : ""}.${restyled ? " It holds for cells written there later too." : ""}`,
    [ref],
    [beat(played, ref, "style", Math.min(cells(box), 12), `Formatting ${text}`)],
    warnings,
  );
}

function freeze(state, op) {
  const at = target(state, op);
  if (!at.ok) return at;
  const n = Math.round(Number(op.rows === undefined || op.rows === null ? 1 : op.rows));
  if (!Number.isFinite(n) || n < 0 || n > LIMITS.frozen) return refuse(`freeze takes the number of header rows, from 0 to ${LIMITS.frozen}.`);
  const said = n === 0 ? "Unfroze the rows." : n === 1 ? "Froze the top row: it stays in view." : `Froze the top ${n} rows: they stay in view.`;
  if (n === at.sheet.frozen) return same(state, `Nothing changed: ${n === 0 ? "no rows are frozen" : `${count(n, "row")} already frozen`}.`);
  const ref = spellRef({ c1: 0, c2: LIMITS.columns - 1, r1: 0, r2: Math.max(0, Math.max(n, at.sheet.frozen) - 1), whole: "rows" }, at.sheet.name);
  return done(
    withSheet(state, at.index, { ...at.sheet, frozen: n }),
    said,
    [ref],
    [beat({ op: "freeze", sheet: at.sheet.name, rows: n }, ref, "style", 3, n ? "Freezing the header" : "Unfreezing the rows")],
  );
}

// ---- rows and columns in and out -----------------------------------------------

/** A range's text after rows or columns moved, or null when the range is gone. */
function moveRange(range, axis, at, n) {
  const box = readRef(range);
  if (box.kind !== "cells") return range;
  if ((axis === "row" && box.whole === "cols") || (axis === "col" && box.whole === "rows")) return range;
  const span = axis === "row" ? moveSpan(box.r1, box.r2, at, n) : moveSpan(box.c1, box.c2, at, n);
  const limit = axis === "row" ? LIMITS.rows : LIMITS.columns;
  if (!span || span[0] >= limit) return null;
  const last = Math.min(span[1], limit - 1);
  return spellRef(axis === "row" ? { ...box, r1: span[0], r2: last } : { ...box, c1: span[0], c2: last });
}

function restructure(state, op, axis, inserting) {
  const at = target(state, op);
  if (!at.ok) return at;
  const limit = axis === "row" ? LIMITS.rows : LIMITS.columns;
  const noun = axis === "row" ? "row" : "column";
  let index;
  if (axis === "row") index = Math.round(Number(op.at)) - 1;
  else index = typeof op.at === "string" && /^[A-Za-z]{1,2}$/.test(op.at.trim()) ? colIndex(op.at.trim()) : -1;
  if (!Number.isFinite(index) || index < 0 || index >= limit) {
    return refuse(axis === "row" ? `${op.op} needs at: a row number from 1 to ${LIMITS.rows}.` : `${op.op} needs at: a column letter from A to ${colName(LIMITS.columns - 1)}.`);
  }
  let n = Math.round(Number(op.count === undefined || op.count === null ? 1 : op.count));
  if (!Number.isFinite(n) || n < 1) return refuse("count is a whole number, 1 or more.");
  n = Math.min(n, inserting ? 100 : limit - index);
  const delta = inserting ? n : -n;
  const name = at.sheet.name;
  const label = (i) => (axis === "row" ? String(i + 1) : colName(i));

  const moved = {};
  for (const key of Object.keys(at.sheet.cells)) {
    const place = cellAt(key);
    const i = axis === "row" ? place.r : place.c;
    const span = moveSpan(i, i, index, delta);
    if (!span) continue;
    if (span[0] >= limit) return refuse(`No room: that would push filled cells past ${noun} ${label(limit - 1)}.`);
    moved[axis === "row" ? cellName(place.c, span[0]) : cellName(span[0], place.r)] = at.sheet.cells[key];
  }
  const edit = { sheet: name, axis, at: index, count: delta };
  const broken = [];
  const sheets = state.sheets.map((sheet, si) => {
    const source = si === at.index ? moved : sheet.cells;
    let next = source;
    for (const key of Object.keys(source)) {
      const raw = source[key];
      if (!isFormula(raw)) continue;
      const rewritten = adjust(raw, sheet.name, edit);
      if (rewritten === raw) continue;
      if (next === source) next = { ...source };
      next[key] = rewritten;
      if (rewritten.indexOf("#REF!") >= 0 && raw.indexOf("#REF!") < 0) broken.push(sheet.name === name ? key : `${sheet.name}!${key}`);
    }
    return next === sheet.cells ? sheet : { ...sheet, cells: next };
  });

  const looks = [];
  for (const look of at.sheet.looks) {
    const range = moveRange(look.range, axis, index, delta);
    if (range) looks.push(range === look.range ? look : { ...look, range });
  }
  const charts = [];
  const lost = [];
  for (const chart of at.sheet.charts) {
    const range = moveRange(chart.range, axis, index, delta);
    if (range) charts.push(range === chart.range ? chart : { ...chart, range });
    else lost.push(chart.id);
  }
  let { widths, frozen } = at.sheet;
  if (axis === "col") {
    widths = {};
    for (const key of Object.keys(at.sheet.widths)) {
      const span = moveSpan(colIndex(key), colIndex(key), index, delta);
      if (span && span[0] < limit) widths[colName(span[0])] = at.sheet.widths[key];
    }
  } else if (!inserting && index < frozen) {
    frozen = Math.max(0, frozen - Math.min(n, frozen - index));
  }

  const warnings = [];
  if (broken.length) warnings.push(`${count(broken.length, "formula")} now ${broken.length === 1 ? "reads" : "read"} #REF!: ${clip(broken.join(", "), 120)}.`);
  if (lost.length) warnings.push(`Removed with ${lost.length === 1 ? "its" : "their"} cells: chart ${lost.join(", ")}.`);
  const after = withSheet({ ...state, sheets }, at.index, { ...sheets[at.index], looks, charts, widths, frozen });
  const last = Math.min(limit - 1, index + n - 1);
  const span =
    axis === "row"
      ? { c1: 0, c2: LIMITS.columns - 1, r1: index, r2: last, whole: "rows" }
      : { r1: 0, r2: LIMITS.rows - 1, c1: index, c2: last, whole: "cols" };
  const ref = spellRef(span, name);
  const way = axis === "row" ? (inserting ? "down" : "up") : inserting ? "right" : "left";
  const from = inserting ? index : index + n;
  const rest = axis === "row" ? `rows ${label(from)} and below` : `columns ${label(from)} and right`;
  const tail = from >= limit ? "" : `; ${rest} moved ${way} by ${n}`;
  const played = { op: op.op, sheet: name, at: axis === "row" ? index + 1 : colName(index), count: n };
  return done(
    after,
    `${inserting ? "Inserted" : "Deleted"} ${count(n, noun)} at ${label(index)}${tail}.`,
    [ref],
    [beat(played, ref, inserting ? "place" : "remove", 4, `${inserting ? "Making room at" : "Taking out"} ${noun} ${label(index)}`)],
    warnings,
  );
}

// ---- sort ----------------------------------------------------------------------

function sort(state, op) {
  if (op.range === undefined || op.range === null || op.range === "" || op.by === undefined || op.by === null || op.by === "") {
    return refuse("sort needs a range and the column to sort by.");
  }
  const range = rangeOf(op, op.range, "sort");
  if (!range.ok) return range;
  const at = target(state, range.op);
  if (!at.ok) return at;
  let { box } = range;
  if (box.whole === "rows") return refuse("sort needs a range of rows and columns, such as A2:D20.");
  const by = typeof op.by === "string" && /^[A-Za-z]{1,2}$/.test(op.by.trim()) ? colIndex(op.by.trim()) : -1;
  if (by < box.c1 || by > box.c2) return refuse(`by is a column letter inside the range, from ${colName(box.c1)} to ${colName(box.c2)}.`);
  const name = at.sheet.name;
  const warnings = [];
  const used = usedBox(at.sheet);
  box = { ...box, whole: null, r2: Math.min(box.r2, used ? used.r2 : 0) };
  if (box.r1 < at.sheet.frozen) {
    box.r1 = at.sheet.frozen;
    warnings.push(`Left the ${count(at.sheet.frozen, "frozen row")} in place.`);
  }
  const text = spellRef(box);
  if (box.r2 <= box.r1) return same(state, `Nothing changed: ${spellRef(range.box)} holds fewer than two rows to sort.`);
  const values = createValues(state.sheets);
  const descending = op.descending === true;
  // Values first, then errors, then rows with nothing in the sorted column, then empty rows: whichever way it runs.
  const group = (row) => (!row.filled ? 3 : row.key === null || row.key === "" ? 2 : isError(row.key) ? 1 : 0);
  const rows = [];
  for (let r = box.r1; r <= box.r2; r += 1) {
    let filled = false;
    for (let c = box.c1; c <= box.c2 && !filled; c += 1) filled = at.sheet.cells[cellName(c, r)] !== undefined;
    rows.push({ r, key: values.read(name, by, r), filled });
  }
  const sorted = rows.slice().sort((a, b) => {
    const ga = group(a);
    const gb = group(b);
    if (ga !== gb) return ga - gb;
    const c = ga === 0 ? order(a.key, b.key) : 0;
    return (descending ? -c : c) || a.r - b.r;
  });
  if (sorted.every((row, i) => row.r === rows[i].r)) return same(state, `Nothing changed: ${text} is already in that order.`);
  const next = { ...at.sheet.cells };
  sorted.forEach((row, i) => {
    const to = box.r1 + i;
    for (let c = box.c1; c <= box.c2; c += 1) {
      const raw = at.sheet.cells[cellName(c, row.r)];
      if (raw === undefined) delete next[cellName(c, to)];
      else next[cellName(c, to)] = isFormula(raw) ? shift(raw, 0, to - row.r) : raw;
    }
  });
  const ref = spellRef(box, name);
  const played = { op: "sort", sheet: name, range: text, by: colName(by), descending };
  return done(
    withSheet(state, at.index, { ...at.sheet, cells: next }),
    `Sorted ${text} by column ${colName(by)}, ${descending ? "largest" : "smallest"} first.`,
    [ref],
    [beat(played, ref, "move", Math.min(rows.length, 12), `Sorting by column ${colName(by)}`)],
    warnings,
  );
}

// ---- sheets --------------------------------------------------------------------

function addSheet(state, op) {
  let name = op.name;
  if (name === undefined || name === null || String(name).trim() === "") {
    let n = state.sheets.length + 1;
    while (findSheet(state, `Sheet${n}`) >= 0) n += 1;
    name = `Sheet${n}`;
  }
  const checked = sheetName(name);
  if (checked.problem) return refuse(checked.problem);
  const ref = `${checked.name}!A1`;
  const played = { op: "add_sheet", name: checked.name };
  const existing = findSheet(state, checked.name);
  if (existing >= 0) {
    const sheet = state.sheets[existing];
    if (state.front === sheet.name) return same(state, `Nothing changed: ${sheet.name} is already there, and in front.`);
    const there = `${sheet.name}!A1`;
    return done({ ...state, front: sheet.name }, `${sheet.name} is already there; it is in front now.`, [there], [beat(played, there, "aim", 2, `Opening ${sheet.name}`)]);
  }
  if (state.sheets.length >= LIMITS.sheets) return refuse(`There is room for ${LIMITS.sheets} sheets. Delete or rename one: ${state.sheets.map((s) => s.name).join(", ")}.`);
  return done(
    { ...state, sheets: state.sheets.concat([blank(checked.name)]), front: checked.name },
    `Added the sheet ${checked.name}; it is in front.`,
    [ref],
    [beat(played, ref, "place", 3, `Adding ${checked.name}`)],
  );
}

function renameSheet(state, op) {
  const at = target(state, op);
  if (!at.ok) return at;
  const checked = sheetName(op.name);
  if (checked.problem) return refuse(op.name === undefined || op.name === null || op.name === "" ? "rename_sheet needs name: the sheet's new name." : checked.problem);
  const old = at.sheet.name;
  if (old === checked.name) return same(state, `Nothing changed: the sheet is already named ${old}.`);
  const clash = findSheet(state, checked.name);
  if (clash >= 0 && clash !== at.index) return refuse(`There is already a sheet named ${state.sheets[clash].name}.`);
  const sheets = state.sheets.map((sheet, si) => {
    let next = sheet.cells;
    for (const key of Object.keys(sheet.cells)) {
      const raw = sheet.cells[key];
      if (!isFormula(raw)) continue;
      const rewritten = resheet(raw, old, checked.name);
      if (rewritten === raw) continue;
      if (next === sheet.cells) next = { ...sheet.cells };
      next[key] = rewritten;
    }
    return si === at.index ? { ...sheet, name: checked.name, cells: next } : next === sheet.cells ? sheet : { ...sheet, cells: next };
  });
  const ref = `${checked.name}!A1`;
  return done(
    { ...state, sheets, front: state.front === old ? checked.name : state.front },
    `Renamed ${old} to ${checked.name}.`,
    [ref],
    [beat({ op: "rename_sheet", sheet: old, name: checked.name }, ref, "style", 2, `Renaming ${old}`)],
  );
}

function deleteSheet(state, op) {
  const at = target(state, op);
  if (!at.ok) return at;
  if (state.sheets.length === 1) return refuse(`${at.sheet.name} is the only sheet. Use clear to empty it.`);
  const gone = at.sheet.name;
  const broken = [];
  const sheets = [];
  state.sheets.forEach((sheet, si) => {
    if (si === at.index) return;
    let next = sheet.cells;
    for (const key of Object.keys(sheet.cells)) {
      const raw = sheet.cells[key];
      if (!isFormula(raw)) continue;
      const rewritten = resheet(raw, gone, null);
      if (rewritten === raw) continue;
      if (next === sheet.cells) next = { ...sheet.cells };
      next[key] = rewritten;
      broken.push(`${sheet.name}!${key}`);
    }
    sheets.push(next === sheet.cells ? sheet : { ...sheet, cells: next });
  });
  const front = state.front === gone ? sheets[Math.min(at.index, sheets.length - 1)].name : state.front;
  const ref = `${front}!A1`;
  return done(
    { ...state, sheets, front },
    `Deleted the sheet ${gone}. ${front} is in front.`,
    [ref],
    [beat({ op: "delete_sheet", sheet: gone }, ref, "remove", 3, `Deleting ${gone}`)],
    broken.length ? [`${count(broken.length, "formula")} now ${broken.length === 1 ? "reads" : "read"} #REF!: ${clip(broken.join(", "), 120)}.`] : [],
  );
}

function front(state, op) {
  const index = findSheet(state, op.sheet === undefined || op.sheet === null ? "" : op.sheet);
  if (index < 0) return refuse(`No sheet named ${clip(String(op.sheet), 24)}. Sheets: ${state.sheets.map((s) => s.name).join(", ")}.`);
  const name = state.sheets[index].name;
  if (state.front === name) return same(state, `${name} is in front.`);
  return done({ ...state, front: name }, `${name} is in front.`, [`${name}!A1`], [beat({ op: "front", sheet: name }, `${name}!A1`, "aim", 2, `Opening ${name}`)]);
}

// ---- charts --------------------------------------------------------------------

function chart(state, op) {
  const range = rangeOf(op, op.range, "chart");
  if (!range.ok) return range;
  const at = target(state, range.op);
  if (!at.ok) return at;
  let { box } = range;
  const used = usedBox(at.sheet);
  if (box.whole && used) {
    box = box.whole === "cols" ? { ...box, r1: used.r1, r2: used.r2, whole: null } : { ...box, c1: used.c1, c2: used.c2, whole: null };
  }
  if (box.whole || box.c2 === box.c1) return refuse("A chart needs two columns or more: labels first, then numbers.");
  const kind = op.kind === undefined || op.kind === null ? "bar" : String(op.kind).toLowerCase();
  if (CHARTS.indexOf(kind) < 0) return refuse(`kind cannot be ${clip(kind, 24)}.\nIt is one of: ${CHARTS.join(", ")}.`);
  const text = spellRef(box);
  const title = op.title === undefined || op.title === null ? null : clip(String(op.title).trim(), 80);
  const name = at.sheet.name;
  const wanted = typeof op.id === "string" ? op.id.toLowerCase() : null;
  const existing = at.sheet.charts.findIndex((c) => (wanted ? c.id === wanted : c.range === text));
  const article = kind === "bar" ? "a bar" : kind === "line" ? "a line" : "a pie";
  if (existing >= 0) {
    const old = at.sheet.charts[existing];
    const next = { ...old, kind, range: text, title: title === null ? old.title : title };
    if (JSON.stringify(next) === JSON.stringify(old)) return same(state, `Nothing changed: chart ${old.id} already shows ${text} as ${article} chart.`);
    const charts = at.sheet.charts.slice();
    charts[existing] = next;
    return done(
      withSheet(state, at.index, { ...at.sheet, charts }),
      `Changed chart ${old.id}: ${article} chart of ${text}${next.title ? `, "${next.title}"` : ""}.`,
      [`chart:${old.id}`],
      [beat({ op: "chart", sheet: name, range: text, kind, title: next.title, id: old.id }, `chart:${old.id}`, "draw", 6, `Redrawing chart ${old.id}`)],
    );
  }
  if (at.sheet.charts.length >= LIMITS.charts) return refuse(`A sheet holds ${LIMITS.charts} charts. Remove one first: ${at.sheet.charts.map((c) => c.id).join(", ")}.`);
  let id = wanted && /^[a-z0-9_-]{1,12}$/.test(wanted) ? wanted : null;
  for (let n = 1; !id; n += 1) if (!at.sheet.charts.some((c) => c.id === `ch${n}`)) id = `ch${n}`;
  const made = { id, kind, range: text, title: title || "" };
  return done(
    withSheet(state, at.index, { ...at.sheet, charts: at.sheet.charts.concat([made]) }),
    `Drew ${article} chart of ${text}${made.title ? `, "${made.title}"` : ""}. Its id is ${id}.`,
    [`chart:${id}`],
    [beat({ op: "chart", sheet: name, range: text, kind, title: made.title, id }, `chart:${id}`, "draw", 8, `Drawing ${article} chart`)],
  );
}

function removeChart(state, op) {
  const at = target(state, op);
  if (!at.ok) return at;
  const { charts } = at.sheet;
  if (!charts.length) return refuse(`No charts on ${at.sheet.name}.`);
  const wanted = op.id === undefined || op.id === null || op.id === "" ? (charts.length === 1 ? charts[0].id : "") : String(op.id).trim().toLowerCase().replace(/^chart:/, "");
  const index = charts.findIndex((c) => c.id === wanted || (c.title && c.title.toLowerCase() === wanted));
  if (index < 0) return refuse(`No chart ${clip(wanted, 24) || "named"}. Charts: ${charts.map((c) => c.id).join(", ")}.`);
  const gone = charts[index];
  return done(
    withSheet(state, at.index, { ...at.sheet, charts: charts.filter((c) => c !== gone) }),
    `Removed chart ${gone.id}${gone.title ? `, "${gone.title}"` : ""}.`,
    [`chart:${gone.id}`],
    [beat({ op: "remove_chart", sheet: at.sheet.name, id: gone.id }, `chart:${gone.id}`, "remove", 3, `Removing chart ${gone.id}`)],
  );
}

// ---- a whole state at once -----------------------------------------------------

/** A state read from outside, with whatever does not belong left out; null when it is not a sheet at all. */
function tidy(raw) {
  if (!raw || typeof raw !== "object" || raw.v !== 1 || !Array.isArray(raw.sheets) || !raw.sheets.length) return null;
  const sheets = [];
  for (const given of raw.sheets.slice(0, LIMITS.sheets)) {
    if (!given || typeof given !== "object") return null;
    const checked = sheetName(given.name);
    if (checked.problem || sheets.some((s) => s.name.toLowerCase() === checked.name.toLowerCase())) return null;
    const sheet = blank(checked.name);
    const source = given.cells && typeof given.cells === "object" ? given.cells : {};
    for (const key of Object.keys(source)) {
      const place = cellAt(key);
      const value = coerce(source[key]);
      if (place && place.c < LIMITS.columns && place.r < LIMITS.rows && value !== null) sheet.cells[key] = value;
    }
    for (const look of Array.isArray(given.looks) ? given.looks.slice(0, LIMITS.looks) : []) {
      const box = look && typeof look === "object" ? readRef(look.range) : { problem: true };
      if (box.kind !== "cells") continue;
      const kept = { range: spellRef(box) };
      if (typeof look.bold === "boolean") kept.bold = look.bold;
      if (typeof look.italic === "boolean") kept.italic = look.italic;
      if (PALETTE.indexOf(look.fill) >= 0) kept.fill = look.fill;
      if (PALETTE.indexOf(look.color) >= 0) kept.color = look.color;
      if (ALIGNS.indexOf(look.align) >= 0) kept.align = look.align;
      if (NUMBERS.indexOf(look.number) >= 0) kept.number = look.number;
      if (Number.isInteger(look.decimals) && look.decimals >= 0 && look.decimals <= 6) kept.decimals = look.decimals;
      if (Object.keys(kept).length > 1) sheet.looks.push(kept);
    }
    const widths = given.widths && typeof given.widths === "object" ? given.widths : {};
    for (const key of Object.keys(widths)) {
      const n = Math.round(Number(widths[key]));
      if (/^[A-Z]$/.test(key) && Number.isFinite(n)) sheet.widths[key] = Math.min(480, Math.max(40, n));
    }
    const frozen = Math.round(Number(given.frozen));
    sheet.frozen = Number.isFinite(frozen) ? Math.min(LIMITS.frozen, Math.max(0, frozen)) : 0;
    for (const item of Array.isArray(given.charts) ? given.charts.slice(0, LIMITS.charts) : []) {
      const box = item && typeof item === "object" ? readRef(item.range) : { problem: true };
      if (box.kind !== "cells" || typeof item.id !== "string" || !/^[a-z0-9_-]{1,12}$/.test(item.id)) continue;
      if (CHARTS.indexOf(item.kind) < 0 || sheet.charts.some((c) => c.id === item.id)) continue;
      sheet.charts.push({ id: item.id, kind: item.kind, range: spellRef(box), title: typeof item.title === "string" ? clip(item.title, 80) : "" });
    }
    sheets.push(fit(sheet));
  }
  const at = sheets.findIndex((s) => s.name.toLowerCase() === String(raw.front).toLowerCase());
  return { v: 1, front: sheets[Math.max(0, at)].name, sheets };
}

/** What differs between two states, as places. */
function difference(before, after) {
  const refs = [];
  for (const sheet of after.sheets) {
    const old = before.sheets.find((s) => s.name === sheet.name);
    if (!old) {
      refs.push(`${sheet.name}!A1`);
      continue;
    }
    const touched = [];
    const keys = new Set(Object.keys(old.cells).concat(Object.keys(sheet.cells)));
    for (const key of keys) {
      if (old.cells[key] === sheet.cells[key]) continue;
      const place = cellAt(key);
      touched.push({ c: place.c, r: place.r });
    }
    if (touched.length) refs.push(spellRef(boxOf(touched), sheet.name));
    for (const look of sheet.looks) if (!old.looks.some((o) => JSON.stringify(o) === JSON.stringify(look))) refs.push(`${sheet.name}!${look.range}`);
    for (const look of old.looks) if (!sheet.looks.some((o) => JSON.stringify(o) === JSON.stringify(look))) refs.push(`${sheet.name}!${look.range}`);
    const ids = new Set(old.charts.concat(sheet.charts).map((c) => c.id));
    for (const id of ids) {
      const a = old.charts.find((c) => c.id === id);
      const b = sheet.charts.find((c) => c.id === id);
      if (JSON.stringify(a) !== JSON.stringify(b)) refs.push(`chart:${id}`);
    }
    if (old.frozen !== sheet.frozen) refs.push(`${sheet.name}!1:${Math.max(1, old.frozen, sheet.frozen)}`);
  }
  const unique = refs.filter((ref, i) => refs.indexOf(ref) === i);
  return unique.length ? unique : [`${after.front}!A1`];
}

function reset(state, op) {
  const next = tidy(op.state);
  if (!next) return refuse("That is not a sheet's state.");
  if (JSON.stringify(next) === JSON.stringify(state)) return same(state, "Nothing changed: the sheet is already so.");
  const changed = difference(state, next);
  return done(next, "Put the sheet back as it was.", changed, [beat({ op: "reset", state: next }, changed[0], "move", 6, "Putting it back")]);
}

/** @type {Record<string, (state: State, op: Op) => ReturnType<typeof done> | ReturnType<typeof refuse>>} */
const CHANGES = {
  write,
  set,
  clear,
  fill_down: fillDown,
  format,
  freeze,
  sort,
  insert_rows: (state, op) => restructure(state, op, "row", true),
  delete_rows: (state, op) => restructure(state, op, "row", false),
  insert_columns: (state, op) => restructure(state, op, "col", true),
  delete_columns: (state, op) => restructure(state, op, "col", false),
  add_sheet: addSheet,
  rename_sheet: renameSheet,
  delete_sheet: deleteSheet,
  front,
  chart,
  remove_chart: removeChart,
  reset,
};
/** Changes of view, not of content: they make no undo step, so looking around never stands between the persona and her undo. */
const UNKEPT = Object.freeze(["front"]);

// ---- reading -------------------------------------------------------------------

function grouped(n, decimals) {
  const fixed = Math.abs(n).toFixed(decimals);
  const dot = fixed.indexOf(".");
  const whole = (dot < 0 ? fixed : fixed.slice(0, dot)).replace(/\B(?=(\d{3})+$)/g, ",");
  return (n < 0 && Number(fixed) !== 0 ? "-" : "") + whole + (dot < 0 ? "" : fixed.slice(dot));
}

/**
 * How a chart's axis writes its numbers: all of them in the unit of the largest, so that a scale never reads
 * "10k" above "5,000".
 * @param {number} most the largest size the axis reaches
 * @returns {(n: number) => string}
 */
export function axisNumber(most) {
  const [size, unit] = most >= 1e9 ? [1e9, "B"] : most >= 1e6 ? [1e6, "M"] : most >= 1e4 ? [1e3, "k"] : [1, ""];
  if (!unit) return (n) => sayNumber(Number(n.toFixed(2)));
  return (n) => (n === 0 ? "0" : `${String(Number((n / size).toFixed(2)))}${unit}`);
}

/**
 * A number as a cell shows it under a look: grouped, and as money, a percent or a whole number when the look
 * says so. `year` is true for a number that names a year and takes no grouping.
 * @param {number} n @param {{number?: string, decimals?: number}} [look] @param {boolean} [year]
 */
export function sayNumber(n, look = {}, year = false) {
  const kind = look.number || (look.decimals !== undefined ? "decimal" : "general");
  if (kind === "text") return plain(n);
  if (Math.abs(n) >= 1e15) return String(n);
  if (kind === "integer") return grouped(Math.round(n), 0);
  if (kind === "decimal") return grouped(n, look.decimals === undefined ? 2 : look.decimals);
  if (kind === "percent") return `${grouped(n * 100, look.decimals === undefined ? 0 : look.decimals)}%`;
  if (kind === "currency") {
    const body = grouped(Math.abs(n), look.decimals === undefined ? 2 : look.decimals);
    return `${n < 0 && /[1-9]/.test(body) ? "-" : ""}$${body}`;
  }
  if (year) return String(n);
  const text = String(Number(n.toFixed(6)));
  if (text.indexOf("e") >= 0) return text;
  const dot = text.indexOf(".");
  return grouped(n, dot < 0 ? 0 : text.length - dot - 1);
}

const isYear = (v) => typeof v === "number" && Number.isInteger(v) && v >= 1900 && v <= 2100;

/**
 * A sheet as it is read: each cell's value, its look and the text it shows.
 * @param {State} state
 * @param {string} [name] the sheet; the one in front when left out
 * @returns {{sheet: Sheet, value: (c: number, r: number) => import("./formulas.js").Value, look: (c: number, r: number) => object,
 *   cell: (c: number, r: number) => {raw: string | number | null, value: import("./formulas.js").Value, text: string, kind: "empty" | "number" | "text" | "truth" | "error", look: object}}}
 */
export function display(state, name) {
  const index = Math.max(0, findSheet(state, name === undefined ? state.front : name));
  const sheet = state.sheets[index];
  const values = createValues(state.sheets);
  const rules = sheet.looks.map((look) => ({ box: readRef(look.range), look }));
  const value = (c, r) => values.read(sheet.name, c, r);
  const look = (c, r) => {
    const out = {};
    for (const rule of rules) {
      const b = rule.box;
      if (c < b.c1 || c > b.c2 || r < b.r1 || r > b.r2) continue;
      for (const field of LOOK_FIELDS) if (rule.look[field] !== undefined) out[field] = rule.look[field];
    }
    return out;
  };
  // A header row or a label column whose numbers are all years (2023, 2024, 2025) shows them as years.
  const used = usedBox(sheet);
  const years = { rows: new Map(), cols: new Map() };
  const allYears = (map, i, read, length) => {
    if (!map.has(i)) {
      let any = false;
      let all = true;
      for (let j = 0; j < length && all; j += 1) {
        const v = read(j);
        if (typeof v !== "number") continue;
        any = true;
        all = isYear(v);
      }
      map.set(i, any && all);
    }
    return map.get(i);
  };
  const yearly = (c, r, v) =>
    isYear(v) &&
    used !== null &&
    ((c === used.c1 && allYears(years.cols, c, (j) => value(c, used.r1 + j), used.r2 - used.r1 + 1)) ||
      (r === used.r1 && allYears(years.rows, r, (j) => value(used.c1 + j, r), used.c2 - used.c1 + 1)));
  const cell = (c, r) => {
    const stored = sheet.cells[cellName(c, r)];
    const raw = stored === undefined ? null : stored;
    const v = value(c, r);
    const style = look(c, r);
    if (v === null || v === "") return { raw, value: v, text: "", kind: "empty", look: style };
    if (isError(v)) return { raw, value: v, text: v.error, kind: "error", look: style };
    if (typeof v === "boolean") return { raw, value: v, text: plain(v), kind: "truth", look: style };
    if (typeof v === "number") return { raw, value: v, text: sayNumber(v, style, yearly(c, r, v)), kind: "number", look: style };
    // Text that reads as a number (45%, $1,200) lines up with the numbers.
    return { raw, value: v, text: v, kind: style.number !== "text" && numeric(v) !== null ? "number" : "text", look: style };
  };
  return { sheet, value, look, cell };
}

/**
 * What a chart draws: the first column of its range is the labels; a first row of text names the series.
 * @returns {{labels: string[], series: Array<{name: string, values: Array<number | null>}>}}
 */
export function chartData(state, name, chart) {
  const view = display(state, name);
  const box = readRef(chart.range);
  if (box.kind !== "cells") return { labels: [], series: [] };
  const number = (c, r) => {
    const v = view.value(c, r);
    return typeof v === "number" ? v : typeof v === "string" ? numeric(v) : null;
  };
  let headed = false;
  for (let c = box.c1 + 1; c <= box.c2 && !headed; c += 1) {
    const v = view.value(c, box.r1);
    headed = typeof v === "string" && numeric(v) === null;
  }
  // A header of years is a header too: numbers over a column of labels.
  if (!headed && box.r2 > box.r1) {
    let years = true;
    for (let c = box.c1 + 1; c <= box.c2 && years; c += 1) years = isYear(view.value(c, box.r1));
    headed = years;
  }
  const first = headed ? box.r1 + 1 : box.r1;
  const labels = [];
  for (let r = first; r <= box.r2; r += 1) labels.push(view.cell(box.c1, r).text);
  const series = [];
  for (let c = box.c1 + 1; c <= box.c2; c += 1) {
    const values = [];
    for (let r = first; r <= box.r2; r += 1) values.push(number(c, r));
    series.push({ name: headed ? view.cell(c, box.r1).text : colName(c), values });
  }
  return { labels, series };
}

/** Formula cells as a few ranges: "D2:D4, B6:D6". */
function formulaRuns(sheet) {
  const marks = [];
  for (const key of Object.keys(sheet.cells)) if (isFormula(sheet.cells[key])) marks.push(cellAt(key));
  marks.sort((a, b) => a.c - b.c || a.r - b.r);
  const runs = [];
  for (const mark of marks) {
    const last = runs[runs.length - 1];
    if (last && last.c1 === mark.c && last.r2 === mark.r - 1) last.r2 = mark.r;
    else runs.push({ c1: mark.c, c2: mark.c, r1: mark.r, r2: mark.r });
  }
  // Columns of the same rows side by side are one block.
  const blocks = [];
  for (const run of runs) {
    const last = blocks[blocks.length - 1];
    if (last && last.c2 === run.c1 - 1 && last.r1 === run.r1 && last.r2 === run.r2) last.c2 = run.c1;
    else blocks.push(run);
  }
  return { count: marks.length, text: blocks.length > 4 ? `${blocks.slice(0, 4).map((b) => spellRef(b)).join(", ")}…` : blocks.map((b) => spellRef(b)).join(", ") };
}

const barred = (text) => clip(String(text).replace(/\s*\n\s*/g, " ").replace(/\|/g, "\\|"), 120);

/** How many blocks an outline names, and about how long the line that names them may be. */
const NAMED = 10;
const ROOM = 480;

/**
 * A sheet's blocks: filled cells that touch, side by side or corner to corner, each as the box round them. An
 * empty row or column between two sets them apart; two whose boxes overlap are one.
 * @param {Sheet} sheet
 * @returns {Array<{c1: number, r1: number, c2: number, r2: number, cells: number}>} by column, then by row
 */
function blocksOf(sheet) {
  const wide = LIMITS.columns;
  /** The filled cells not yet in a block, each as its row times the sheet's width plus its column. */
  const left = new Set();
  for (const key of Object.keys(sheet.cells)) {
    const at = cellAt(key);
    if (at && at.c < wide) left.add(at.r * wide + at.c);
  }
  const found = [];
  for (const first of Array.from(left)) {
    if (!left.delete(first)) continue;
    const column = first % wide;
    const row = (first - column) / wide;
    const box = { c1: column, r1: row, c2: column, r2: row, cells: 0 };
    const reach = [first];
    while (reach.length) {
      const id = reach.pop();
      const c = id % wide;
      const r = (id - c) / wide;
      box.cells += 1;
      box.c1 = Math.min(box.c1, c);
      box.c2 = Math.max(box.c2, c);
      box.r1 = Math.min(box.r1, r);
      box.r2 = Math.max(box.r2, r);
      for (let dr = -1; dr <= 1; dr += 1) {
        for (let dc = -1; dc <= 1; dc += 1) {
          if (c + dc < 0 || c + dc >= wide || r + dr < 0) continue;
          const next = (r + dr) * wide + c + dc;
          if (left.delete(next)) reach.push(next);
        }
      }
    }
    found.push(box);
  }
  for (let joined = true; joined; ) {
    joined = false;
    for (let i = 0; i < found.length; i += 1) {
      for (let j = found.length - 1; j > i; j -= 1) {
        const a = found[i];
        const b = found[j];
        if (a.c1 > b.c2 || b.c1 > a.c2 || a.r1 > b.r2 || b.r1 > a.r2) continue;
        found[i] = { c1: Math.min(a.c1, b.c1), r1: Math.min(a.r1, b.r1), c2: Math.max(a.c2, b.c2), r2: Math.max(a.r2, b.r2), cells: a.cells + b.cells };
        found.splice(j, 1);
        joined = true;
      }
    }
  }
  return found.sort((a, b) => a.c1 - b.c1 || a.r1 - b.r1);
}

/** A row of header cells as text of at most `room` characters: whole cells, then a mark that more follow. */
function headed(row, room) {
  const all = row.join(" | ");
  if (all.length <= room) return all;
  if (row.length === 1) return clip(all, room);
  let kept = 0;
  let size = 0;
  while (kept < row.length - 1 && size + row[kept].length + 4 <= room) {
    size += row[kept].length + 3;
    kept += 1;
  }
  return `${kept ? row.slice(0, kept).join(" | ") : clip(row[0], Math.max(1, room - 4))} | …`;
}

/**
 * A sheet's blocks as one line of an outline: each with its range and its first row, which heads it. With
 * more blocks than the line names, the largest are named, since those are the tables, and the rest counted.
 */
function blockLine(state, sheet) {
  const all = blocksOf(sheet);
  if (!all.length) return "";
  let named = all;
  if (all.length > NAMED) {
    const largest = all.map((box, i) => ({ box, i })).sort((a, b) => b.box.cells - a.box.cells || a.i - b.i).slice(0, NAMED);
    named = largest.sort((a, b) => a.i - b.i).map((each) => each.box);
  }
  const view = display(state, sheet.name);
  const rows = named.map((box) => {
    const row = [];
    for (let c = box.c1; c <= box.c2; c += 1) row.push(clip(barred(view.cell(c, box.r1).text), 32));
    while (row.length && row[row.length - 1] === "") row.pop();
    return row;
  });
  // A range and the marks round a block's headers take about 14 characters; the headers have the rest of the line.
  const room = shares(rows.map((row) => row.join(" | ").length), Math.max(0, ROOM - named.length * 14));
  const said = named.map((box, i) => (rows[i].length ? `${spellRef(box)} (${headed(rows[i], room[i])})` : spellRef(box)));
  const rest = all.length - named.length;
  return `blocks: ${said.join(", ")}${rest ? ` and ${rest} more` : ""}`;
}

function outline(state, sheet, selected) {
  const names = state.sheets.map((s) => s.name);
  const used = usedBox(sheet);
  const head = ["sheet"];
  head.push(names.length > 1 ? `${sheet.name} (${names.indexOf(sheet.name) + 1} of ${names.length}: ${names.join(", ")})` : sheet.name);
  head.push(used ? `used ${spellRef(used)}` : "empty");
  if (sheet.frozen) head.push(count(sheet.frozen, "frozen row"));
  if (selected) {
    const at = readRef(selected);
    const here = at.sheet && at.sheet.toLowerCase() === sheet.name.toLowerCase();
    head.push(`the user has ${here ? selected.slice(selected.lastIndexOf("!") + 1) : selected} selected`);
  }
  const lines = [head.join(" · ")];
  const blocks = blockLine(state, sheet);
  if (blocks) lines.push(blocks);
  const facts = [];
  const formulas = formulaRuns(sheet);
  if (formulas.count) facts.push(`${count(formulas.count, "formula")} (${formulas.text})`);
  for (const item of sheet.charts) facts.push(`chart ${item.id} (${item.kind}, ${item.range}${item.title ? `, "${clip(item.title, 40)}"` : ""})`);
  const looks = sheet.looks.slice(-6).map((look) => `${sayRange(look.range)}: ${sayLook(look)}`);
  if (sheet.looks.length > 6) looks.unshift(`${sheet.looks.length - 6} more formats`);
  if (facts.length || looks.length) lines.push(facts.concat(looks).join(" · "));
  return clip(lines.join("\n"), 1200);
}

function fullPage(state, sheet, wanted, max) {
  const used = usedBox(sheet);
  let box = wanted;
  if (!box) box = used;
  else if (box.whole === "cols") box = used ? { ...box, r1: used.r1, r2: used.r2, whole: null } : null;
  else if (box.whole === "rows") box = used ? { ...box, c1: used.c1, c2: used.c2, whole: null } : null;
  if (!box) return "Nothing on this sheet yet.";
  const view = display(state, sheet.name);
  const lines = [];
  for (let r = box.r1; r <= box.r2; r += 1) {
    const row = [];
    for (let c = box.c1; c <= box.c2; c += 1) {
      const cell = view.cell(c, r);
      if (cell.raw === null) row.push("");
      else if (isFormula(cell.raw)) row.push(`${barred(cell.raw)} => ${barred(plain(cell.value))}`);
      else row.push(barred(plain(cell.raw)));
    }
    while (row.length && row[row.length - 1] === "") row.pop();
    lines.push(`${r + 1}: ${row.join(" | ")}`.trimEnd());
  }
  const head = `full, ${spellRef(box)} (a formula reads as =formula => value):`;
  let size = head.length + 60;
  let shown = 0;
  while (shown < lines.length && (shown === 0 || size + lines[shown].length + 1 <= max)) {
    size += lines[shown].length + 1;
    shown += 1;
  }
  const pages = Math.ceil(lines.length / shown);
  const next = spellRef({ ...box, r1: box.r1 + shown });
  const foot = pages > 1 ? `page 1 of ${pages}: read ${next} for the next` : "page 1 of 1";
  return [head].concat(lines.slice(0, shown), [foot]).join("\n");
}

/**
 * A place in a worker's words: the cell, range or column as the tools take it.
 * @param {string} place a name from `placesOf`
 * @returns {string}
 */
function placeNamed(place) {
  const at = place.indexOf(":");
  const where = place.slice(at + 1);
  switch (place.slice(0, at)) {
    case "cell":
      return where;
    case "look":
      // Which setting of the cell's look it is, a worker can read off the sheet.
      return `the format of ${where.slice(0, where.lastIndexOf("."))}`;
    case "width":
      return `the width of column ${where}`;
    case "frozen":
      return `the frozen rows of ${where}`;
    case "chart":
      return `the chart of ${where}`;
    default:
      return place;
  }
}

/**
 * The sheet's places: each thing a person or a call sets, under a name of its own. A cell's content as typed;
 * each setting of a cell's look (bold, fill, number format and the rest) as the formats over it come to for that
 * cell, whatever rules gave it and in whatever order;
 * a column's width; a sheet's frozen rows; a chart, told by its range as a call tells it, since its id is a
 * count. Which sheet is in front says where someone is looking, and the rows a sheet shows follow from its
 * cells: neither is a place.
 * @param {State} state
 * @returns {Record<string, string | number>}
 */
function placesOf(state) {
  /** @type {Record<string, string | number>} */
  const found = {};
  for (const sheet of state.sheets) {
    const on = `${sheet.name}!`;
    found[`frozen:${sheet.name}`] = sheet.frozen;
    for (const key of Object.keys(sheet.cells)) found[`cell:${on}${key}`] = JSON.stringify(sheet.cells[key]);
    for (const key of Object.keys(sheet.widths)) found[`width:${on}${key}`] = sheet.widths[key];
    for (const [key, look] of lookAt(sheet.looks)) {
      // Each setting of a cell's look is a place of its own: bold and a fill do not meet. One that says only
      // what a bare cell shows (not bold, no fill) is none.
      for (const field of LOOK_FIELDS) if (shows(look[field]) !== "") found[`look:${on}${key}.${field}`] = look[field];
    }
    for (const range of new Set(sheet.charts.map((item) => item.range))) {
      const drawn = sheet.charts.filter((item) => item.range === range).map((item) => `${item.kind} ${JSON.stringify(item.title)}`);
      found[`chart:${on}${range}`] = drawn.sort().join(" + ");
    }
  }
  return found;
}

/** A state with its cells in reading order, so two equal sheets are the same text however they were made. */
function ordered(state) {
  const sheets = state.sheets.map((sheet) => {
    const cellsInOrder = {};
    const keys = Object.keys(sheet.cells).sort((a, b) => {
      const p = cellAt(a);
      const q = cellAt(b);
      return p.r - q.r || p.c - q.c;
    });
    for (const key of keys) cellsInOrder[key] = sheet.cells[key];
    const widths = {};
    for (const key of Object.keys(sheet.widths).sort()) widths[key] = sheet.widths[key];
    return { ...sheet, cells: cellsInOrder, widths };
  });
  return { ...state, sheets };
}

// ---- a place in words ------------------------------------------------------------

/**
 * How much of a place is told: the few words for the person, the line for the persona when no length is asked
 * for, a formula as it was typed, each of the texts that stand for a range or name a cell's row and column, and
 * the least of a chart's title that the few words name it by beside another place.
 */
const TOLD = Object.freeze({ short: 28, said: 160, typed: 40, end: 24, title: 8 });

/** A text on one line. */
const flat = (text) => String(text).replace(/\s+/g, " ").trim();

/**
 * One place of the sheet in words. Null for a ref that names nothing on the sheet now.
 * @param {State} state
 * @param {Ref} ref
 * @returns {{ref: Ref, said: string, short: string, name: import("../few.js").Phrase, title?: string, takes?: string, aloud?: string, cell?: {name: string, sheet: string, holds: string}} | null}
 *   `cell` is given for one cell, so that two of them can be told in one breath, and `title` for a chart that
 *   has one, so that two of those can. `aloud` is the place as it is said to the person, where the other
 *   words are not that: a chart's line holds its name, the few words for a block spell its range as the
 *   sheet's headers do, which nobody says, and a cell's formula is told as it was typed. `name` is the place
 *   by itself, for where two places share the few words and have no room for what each holds
 */
function placeTold(state, ref) {
  const at = readRef(ref);
  if (at.problem) return null;
  const index = findSheet(state, at.sheet === null ? state.front : at.sheet);
  if (index < 0) return null;
  const sheet = state.sheets[index];
  if (at.kind === "chart") {
    const chart = sheet.charts.find((item) => item.id === at.id);
    if (!chart) return null;
    const title = flat(chart.title);
    /** What the chart is, with its range in the words given. */
    const about = (range) => {
      const drawn = `a ${chart.kind} chart of ${range}`;
      // A chart of lines is told with its title first: the mask that every word to the persona passes is
      // strict about figures that follow the word "line", and a title may hold some.
      return !title ? drawn : chart.kind === "line" ? `titled ${title}, ${drawn}` : `${drawn} titled ${title}`;
    };
    // To the person a chart is told without its name, which only a tool says, and its range from its first
    // cell to its last, as a person says one: one cell, where the rest was deleted from under it, by itself.
    const box = readRef(chart.range);
    const one = box.c1 === box.c2 && box.r1 === box.r2;
    const spoken = box.kind === "cells" && !box.whole ? (one ? cellName(box.c1, box.r1) : `${cellName(box.c1, box.r1)} to ${cellName(box.c2, box.r2)}`) : sayRange(chart.range);
    // The few words show a chart by its title, where the colon stands for "titled", and one with no title by
    // its kind and its range as the sheet's own headers spell it.
    const name = title ? ["chart: ", own(title)] : ["a chart"];
    const short = title ? fitted(name, TOLD.short) : `the ${chart.kind} chart of ${box.kind === "cells" ? spellRef(box) : flat(chart.range)}`;
    // The chart's name is what `sheet_edit` takes to remove it; the ref is what shows and reads it.
    return { ref, said: `the chart ${chart.id} of ${sheet.name}, ${about(chart.range)}`, short, name, ...(title ? { title } : {}), takes: `chart ${chart.id}`, aloud: `the chart on ${sheet.name}, ${about(spoken)}` };
  }
  const view = display(state, sheet.name);
  const shown = (c, r) => flat(view.cell(c, r).text);
  /** A cell's text where it is words: what names a row at its left, or a column at its top. */
  const label = (c, r) => (view.cell(c, r).kind === "text" ? clip(shown(c, r), TOLD.end) : "");
  /** The filled cells of the sheet that lie in a box, in reading order. */
  const filled = (box) =>
    Object.keys(sheet.cells)
      .map(cellAt)
      .filter((cell) => cell && cell.c >= box.c1 && cell.c <= box.c2 && cell.r >= box.r1 && cell.r <= box.r2)
      .sort((a, b) => a.r - b.r || a.c - b.c);
  if (at.whole) {
    const cols = at.whole === "cols";
    const one = cols ? at.c1 === at.c2 : at.r1 === at.r2;
    const name = cols ? (one ? `column ${colName(at.c1)}` : `columns ${colName(at.c1)} to ${colName(at.c2)}`) : one ? `row ${at.r1 + 1}` : `rows ${at.r1 + 1} to ${at.r2 + 1}`;
    const head = one ? (cols ? label(at.c1, 0) : label(0, at.r1)) : "";
    const held = filled(at).length;
    return { ref, said: `${name} of ${sheet.name}${head ? `, headed ${head}` : ""}, ${held ? `${count(held, "cell")} filled` : "empty"}`, short: name, name: [name] };
  }
  if (at.c1 === at.c2 && at.r1 === at.r2) {
    const name = cellName(at.c1, at.r1);
    const cell = view.cell(at.c1, at.r1);
    const holds = shown(at.c1, at.r1);
    const about = [at.c1 > 0 ? label(0, at.r1) : "", at.r1 > 0 ? label(at.c1, 0) : ""].filter(Boolean).join(", ");
    const typed = isFormula(cell.raw) ? ` (typed ${clip(flat(cell.raw), TOLD.typed)})` : "";
    const said = `cell ${name} of ${sheet.name}${about ? ` (${about})` : ""}, ${holds ? `which holds ${holds}` : "which is empty"}`;
    return {
      ref,
      said: `${said}${typed}`,
      short: holds ? `${name}: ${holds}` : `${name}, empty`,
      name: [name],
      // A formula is told to the persona as it was typed, which her tools can act on: nobody says one so.
      ...(typed ? { aloud: `${said}, from a formula` } : {}),
      cell: { name, sheet: sheet.name, holds },
    };
  }
  const name = spellRef(at);
  const size = count(cells(at), "cell");
  const ends = filled(at).filter((cell) => shown(cell.c, cell.r) !== "");
  const from = ends.length ? clip(shown(ends[0].c, ends[0].r), TOLD.end) : "";
  const to = ends.length ? clip(shown(ends[ends.length - 1].c, ends[ends.length - 1].r), TOLD.end) : "";
  const holds = !ends.length ? "all empty" : ends.length === 1 ? `one filled: ${from}` : `from ${from} to ${to}`;
  const said = `cells ${cellName(at.c1, at.r1)} to ${cellName(at.c2, at.r2)} of ${sheet.name}, ${size}, ${holds}`;
  // The line for the persona says a block as a person does, so it is the block's words for the person too.
  return { ref, said, short: `${name}, ${size}`, name: [name], aloud: said };
}

/**
 * A place of the sheet in words, for a mark the person made on it: `Instrument.tell`.
 * @param {State} state
 * @param {Ref} ref
 * @param {{also?: Ref, max?: number}} how
 * @returns {{said: string, short: string, takes?: string, aloud?: string} | null}
 */
function tellOf(state, ref, how) {
  const max = Number.isFinite(how.max) && how.max > 0 ? Math.floor(how.max) : TOLD.said;
  const first = placeTold(state, ref);
  if (!first) return null;
  const second = how.also === undefined || how.also === null || how.also === ref ? null : placeTold(state, how.also);
  if (!second) return { said: clip(first.said, max), short: clip(first.short, TOLD.short), ...(first.takes ? { takes: first.takes } : {}), ...(first.aloud ? { aloud: clip(first.aloud, max) } : {}) };
  // Two places of one mark: a line drawn from one to the other, or under both.
  const a = first.cell;
  const b = second.cell;
  if (a && b && a.sheet === b.sheet) {
    const holds = !a.holds && !b.holds ? "both empty" : `which hold ${a.holds || "nothing"} and ${b.holds || "nothing"}`;
    return { said: clip(`cells ${a.name} and ${b.name} of ${a.sheet}, ${holds}`, max), short: clip(`${a.name} and ${b.name}`, TOLD.short) };
  }
  const takes = first.takes || second.takes ? { takes: `${first.takes ?? first.ref} and ${second.takes ?? second.ref}` } : {};
  // Where either has words of its own for the person, the two are said to the person together in those.
  const aloud = first.aloud || second.aloud ? { aloud: clip(`${first.aloud ?? first.said}; and ${second.aloud ?? second.said}`, max) } : {};
  // The few words tell the two as each is told alone. Where that is too long, each is told by its name and
  // the two share the room: but two that have no other words for the person are said to them in these few,
  // so those stay one text, cut as one.
  const both = `${first.short} and ${second.short}`;
  // A chart's title that the other place's name leaves too little room to be known by is left out: a chart.
  const beside = (place, other) => (place.title && TOLD.short - `chart:  and ${other.name.join("")}`.length < Math.min(place.title.length, TOLD.title) ? ["a chart"] : place.name);
  const names = first.title && second.title ? ["charts: ", own(first.title), " and ", own(second.title)] : [...beside(first, second), " and ", ...beside(second, first)];
  const short = both.length > TOLD.short && (first.aloud || second.aloud) ? fitted(names, TOLD.short) : clip(both, TOLD.short);
  return { said: clip(`${first.said}; and ${second.said}`, max), short, ...takes, ...aloud };
}

// ---- the instrument --------------------------------------------------------------

/** @returns {Instrument} */
export function createSheet() {
  /** @type {State} */
  let state = fresh();
  /** @type {Ref | null} */
  let selected = null;
  /** @type {Array<{by: "persona" | "user", batch: string, said: string, more: number, before: State, after: State}>} */
  let past = [];
  let future = [];
  /** Who took each undone step back. @type {WeakMap<object, "user" | "persona">} */
  const tookBack = new WeakMap();
  let serial = 0;
  const listeners = new Set();

  /** A listener that fails is no reason for a change to: its error is raised after the change is told. */
  const tell = (by, batch, changed) => {
    for (const fn of Array.from(listeners)) {
      try {
        fn({ by, batch, changed });
      } catch (error) {
        queueMicrotask(() => {
          throw error;
        });
      }
    }
  };
  /** @returns {OpResult} */
  const no = (why) => ({ ok: false, said: why.split("\n")[0], warnings: [], changed: [], beats: [], why });

  function select(ref) {
    if (ref === null || ref === undefined || ref === "") {
      selected = null;
      return null;
    }
    const at = readRef(ref);
    if (at.problem) return at.problem;
    if (at.kind === "chart") {
      selected = `chart:${at.id}`;
      return null;
    }
    const index = at.sheet === null ? findSheet(state, state.front) : findSheet(state, at.sheet);
    if (index < 0) return `No sheet named ${clip(String(at.sheet), 24)}.`;
    selected = spellRef(at, state.sheets[index].name);
    return null;
  }

  /** `after` with the sheet that was in front in `before` still in front, where it is still there. */
  const staying = (before, after) => (after.front !== before.front && after.sheets.some((sheet) => sheet.name === before.front) ? { ...after, front: before.front } : after);

  /** @type {Instrument["apply"]} */
  function apply(op, how = {}) {
    const by = how.by === "user" ? "user" : "persona";
    const batch = how.batch || `${by}-${(serial += 1)}`;
    if (!op || typeof op !== "object" || typeof op.op !== "string") return no("A change needs an op.");
    if (op.op === "select") {
      const problem = select(op.ref);
      if (problem) return no(problem);
      tell(by, batch, []);
      return { ok: true, said: selected ? `Selected ${selected}.` : "Nothing is selected.", warnings: [], changed: [], beats: [] };
    }
    const change = Object.hasOwn(CHANGES, op.op) ? CHANGES[op.op] : undefined;
    if (!change) return no(`The sheet has no change named ${clip(op.op, 24)}.`);
    let made;
    try {
      made = change(state, op);
    } catch {
      made = refuse("That change could not be made: its values are not what the sheet expects.");
    }
    if (!made.ok) return no(made.why);
    // A change made aside, by a hand that is not at this screen, leaves the sheet in front here as it is.
    if (how.aside && made.state !== state) made = { ...made, state: staying(state, made.state) };
    if (made.state !== state) {
      if (UNKEPT.indexOf(op.op) < 0) {
        const last = past[past.length - 1];
        if (last && last.batch === batch && last.by === by) {
          last.after = made.state;
          last.more += 1;
        } else {
          past.push({ by, batch, said: made.said, more: 0, before: state, after: made.state });
          if (past.length > LIMITS.steps) past.shift();
        }
        future = [];
      }
      state = made.state;
      tell(by, batch, made.changed);
    }
    return { ok: true, said: made.said, warnings: made.warnings, changed: made.changed, beats: made.beats };
  }

  const quote = (step) => `"${step.said.replace(/\.$/, "")}"${step.more ? ` and ${count(step.more, "more change")}` : ""}`;

  /** @type {Instrument["undo"]} */
  function undo(steps = 1, how = {}) {
    const by = how.by === "user" ? "user" : "persona";
    if (!past.length) return no("Nothing to undo on the sheet.");
    if (by === "persona" && past[past.length - 1].by === "user") return no("The user changed this by hand after you. Ask before undoing their edit.");
    const wanted = Math.max(1, Math.round(Number(steps)) || 1);
    const before = state;
    const undone = [];
    while (undone.length < wanted && past.length && (by === "user" || past[past.length - 1].by !== "user")) {
      const step = past.pop();
      future.push(step);
      tookBack.set(step, by);
      state = step.before;
      undone.push(step);
    }
    if (how.aside) state = staying(before, state);
    const warnings = [];
    if (undone.length < wanted) {
      warnings.push(past.length ? "Stopped at the user's own edit: ask before undoing it." : `Only ${count(undone.length, "request")} could be undone: that is the start.`);
    }
    const changed = difference(before, state);
    tell(by, how.batch || "undo", changed);
    return {
      ok: true,
      said: `Undid ${count(undone.length, "request")} on the sheet: ${undone.map(quote).join(", then ")}.`,
      steps: undone.length,
      requests: undone.map((step) => ({ by: step.by, batch: step.batch })),
      warnings,
      changed,
      beats: [beat({ op: "reset", state }, changed[0], "move", 6, "Undoing")],
    };
  }

  /** @type {Instrument["redo"]} */
  function redo(steps = 1, how = {}) {
    const by = how.by === "user" ? "user" : "persona";
    if (!future.length) return no("Nothing to put back on the sheet.");
    // What the person took back by hand is theirs to put back.
    const theirs = () => by === "persona" && tookBack.get(future[future.length - 1]) === "user";
    if (theirs()) return no("The user took that back by hand. Ask before putting it back.");
    const wanted = Math.max(1, Math.round(Number(steps)) || 1);
    const before = state;
    const redone = [];
    while (redone.length < wanted && future.length && !theirs()) {
      const step = future.pop();
      past.push(step);
      state = step.after;
      redone.push(step);
    }
    if (how.aside) state = staying(before, state);
    const changed = difference(before, state);
    tell(redone[0].by, "redo", changed);
    return {
      ok: true,
      said: `Put back ${count(redone.length, "request")} on the sheet: ${redone.map(quote).join(", then ")}.`,
      steps: redone.length,
      warnings: redone.length < wanted && future.length ? ["Stopped at what the user took back by hand: ask before putting it back."] : [],
      changed,
      beats: [beat({ op: "reset", state }, changed[0], "move", 6, "Putting it back")],
    };
  }

  /** @type {Instrument["snapshot"]} */
  function snapshot(how = {}) {
    const max = Math.max(1, Math.min(24000, Number.isFinite(how.max) ? how.max : 6000));
    let sheet = state.sheets[Math.max(0, findSheet(state, state.front))];
    let box = null;
    if (how.target !== undefined && how.target !== null && how.target !== "") {
      const at = readRef(how.target);
      if (at.problem) return clip(`${at.problem}\n${outline(state, sheet, selected)}`, max);
      if (at.sheet !== null) {
        const index = findSheet(state, at.sheet);
        if (index < 0) return clip(`No sheet named ${clip(at.sheet, 24)}. Sheets: ${state.sheets.map((s) => s.name).join(", ")}.`, max);
        sheet = state.sheets[index];
      }
      if (at.kind === "chart") {
        const item = sheet.charts.find((c) => c.id === at.id);
        const head = outline(state, sheet, selected);
        if (!item) return clip(`${head}\nNo chart ${at.id}${sheet.charts.length ? `. Charts: ${sheet.charts.map((c) => c.id).join(", ")}` : " on this sheet"}.`, max);
        const data = chartData(state, sheet.name, item);
        const rows = data.series.map((s) => `${barred(s.name)}: ${s.values.map((v) => (v === null ? "" : plain(v))).join(" | ")}`);
        const about = `chart ${item.id}, ${item.kind}, of ${item.range}${item.title ? `, "${item.title}"` : ""}`;
        return clip([head, "", about, `labels: ${data.labels.map(barred).join(" | ")}`].concat(rows).join("\n"), max);
      }
      box = at;
    }
    const head = outline(state, sheet, selected);
    if (how.detail !== "full") return clip(head, Math.min(max, 1200));
    return clip(`${head}\n\n${fullPage(state, sheet, box, max - head.length - 2)}`, max);
  }

  /** @type {Instrument["brief"]} */
  function brief(max = 300) {
    const sheet = state.sheets[Math.max(0, findSheet(state, state.front))];
    const used = usedBox(sheet);
    const parts = [];
    if (!used) parts.push(`The sheet ${sheet.name} is empty.`);
    else {
      const view = display(state, sheet.name);
      const headers = [];
      for (let c = used.c1; c <= used.c2 && headers.length < 8; c += 1) {
        const text = view.cell(c, used.r1).text;
        if (text) headers.push(clip(text, 24));
      }
      const formulas = formulaRuns(sheet).count;
      const extra = [formulas ? count(formulas, "formula") : "", sheet.charts.length ? count(sheet.charts.length, "chart") : ""].filter(Boolean).join(", ");
      parts.push(`The sheet ${sheet.name} holds ${spellRef(used)}${headers.length ? `, headed ${headers.join(", ")}` : ""}${extra ? `; ${extra}` : ""}.`);
    }
    if (state.sheets.length > 1) parts.push(`Sheets: ${state.sheets.map((s) => s.name).join(", ")}.`);
    if (selected) parts.push(`The user has ${selected} selected.`);
    return clip(parts.join(" "), Math.max(1, Number.isFinite(max) ? max : 300));
  }

  /** @type {Instrument["words"]} */
  function words() {
    const seen = new Set();
    const take = (text) => {
      for (const word of String(text).toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
        if (word.length > 1 && /\p{L}/u.test(word) && seen.size < 400) seen.add(word);
      }
    };
    for (const sheet of state.sheets) {
      take(sheet.name);
      for (const key of Object.keys(sheet.cells)) {
        const raw = sheet.cells[key];
        if (typeof raw === "string" && !isFormula(raw)) take(raw);
      }
      for (const item of sheet.charts) take(item.title);
    }
    return Array.from(seen);
  }

  /** @type {Instrument["restore"]} */
  function restore(text) {
    let raw;
    try {
      raw = JSON.parse(text);
    } catch {
      return no("That is not a saved sheet: it is not JSON.");
    }
    const next = tidy(raw);
    if (!next) return no("That is not a saved sheet: it has no sheets this version reads.");
    const changed = difference(state, next);
    state = next;
    past = [];
    future = [];
    // A selection on a sheet that is still there is still the person's place.
    const kept = selected && selected.indexOf("!") > 0 ? findSheet(next, selected.slice(0, selected.lastIndexOf("!"))) >= 0 : false;
    if (!kept) selected = null;
    tell("user", "restore", changed);
    return { ok: true, said: `Restored ${count(next.sheets.length, "sheet")}; ${next.front} is in front.`, warnings: [], changed, beats: [] };
  }

  return {
    id: "sheet",
    state: () => state,
    places: () => placesOf(state),
    named: placeNamed,
    apply,
    snapshot,
    brief,
    tell: (ref, how) => tellOf(state, ref, how ?? {}),
    words,
    selection: () => selected,
    select: (ref) => {
      if (!select(ref)) tell("user", "select", []);
    },
    undo,
    redo,
    serialize: () => JSON.stringify(ordered(state)),
    restore,
    on(type, fn) {
      if (type !== "change" || typeof fn !== "function") return () => {};
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}
