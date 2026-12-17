/**
 * The project's map: the few parts that matter, and how they connect.
 *
 * A map belongs to the code, not to a conversation: it is drawn for one
 * version of the code and shown to everyone who opens the page. This module
 * is its contract: the shapes, the check a drawing passes before it is kept,
 * and what is read from a map (which part holds a file, the version of the
 * code it was made from, the map as text for the model). It keeps nothing,
 * and runs in the page as it does on the server.
 */
import { remedy, spokenLine } from "./spoken.js";

/**
 * What a part can be: code that does something, something the code passes
 * around or keeps, or an actor or a service outside the code.
 */
export const PART_KINDS = Object.freeze(["part", "thing", "outside"]);

/** Who made a map that no model drew: `made.by` of the scan's sketch. */
export const SCANNED = "a scan of the imports";

/** How many parts a map has, unless the project has fewer files than the fewest. */
export const PARTS_MIN = 4;
export const PARTS_MAX = 14;
export const LINKS_MAX = 40;

const NAME_MAX = 60;
const SUMMARY_MAX = 400;
const LABEL_MAX = 80;
const ROLE_MAX = 80;
const ID_MAX = 64;
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** The most files of one part the model is shown. */
const OUTLINED_FILES = 12;

/**
 * @typedef {{path: string, role: string}} PartFile a file, and its job in a few words
 *
 * @typedef {object} Part
 * @property {string} id kebab-case, unique in its map
 * @property {string} name as a person says it: "The desk"
 * @property {"part"|"thing"|"outside"} kind
 * @property {string} [group] the larger area it belongs to, in a few words: "The page", "The server". The parts
 *   of one group are drawn together; a part with none stands alone
 * @property {string} summary one or two plain sentences on what it is for
 * @property {PartFile[]} files the files that make it; empty for most things and for what is outside
 *
 * @typedef {object} Link
 * @property {string} from a part's id
 * @property {string} to another part's id
 * @property {string} label a verb phrase, read from the first part to the second: "hands the question to"
 * @property {{path: string, line: number}|null} at where in the code this happens, when one place shows it
 *
 * @typedef {{name: string, summary: string, parts: Part[], links: Link[]}} Drawing a map as it is drawn, before
 *   it is kept
 * @typedef {Drawing & {made: {by: string, version: string}}} ProjectMap `made.by` is the label of the model that
 *   drew it, or `SCANNED`; `made.version` is the version of the code it was made from
 * @typedef {{map: ProjectMap, current: boolean, drawn: boolean}} Standing the map in force: whether it was made
 *   from the code as it is now, and whether a model drew it (otherwise it is the scan's sketch)
 */

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const folderOf = (path) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
const no = (why) => ({ ok: false, why });

/** Words the persona may say: `text` without its markup or a sentence that may not be said, or why it has none. */
function said(text, max, what) {
  if (typeof text !== "string" || text.trim() === "") return { why: `${what} is missing` };
  if (text.length > max) return { why: `${what} is too long; keep it under ${max} characters` };
  const { line, dropped } = spokenLine(text);
  return line === "" ? { why: `${what} has nothing that can be said aloud: ${remedy(dropped)}` } : { line };
}

/**
 * A `map` call's input as a drawing that holds together, or why it does not,
 * in words the model can act on. Every file it names is one of `files`,
 * every link joins two of its parts, every place a link points at is a line
 * that file has, and every name, group, summary and label can be said aloud.
 *
 * @param {unknown} input
 * @param {object} code the code the map is of
 * @param {{path: string, bytes: number}[]} code.files
 * @param {(path: string) => Promise<string|null>} code.read a file's text
 * @returns {Promise<{ok: true, map: Drawing} | {ok: false, why: string}>}
 */
export async function mapFrom(input, { files, read }) {
  if (!isObject(input)) return no("the input is not an object");
  const name = said(input.name, NAME_MAX, "the project's name");
  if (name.why) return no(name.why);
  const summary = said(input.summary, SUMMARY_MAX, "the project's summary");
  if (summary.why) return no(summary.why);

  const listed = new Set(files.map((file) => file.path));
  const fewest = files.length < PARTS_MIN ? 1 : PARTS_MIN;
  if (!Array.isArray(input.parts)) return no("parts must be a list");
  const given = input.parts.length;
  if (given < fewest) return no(`a map has ${fewest} to ${PARTS_MAX} parts, and this one has ${given}; name the parts a person needs to follow the code`);
  if (given > PARTS_MAX) return no(`a map has ${fewest} to ${PARTS_MAX} parts, and this one has ${given}; merge the ones a person would not tell apart`);

  const parts = [];
  const ids = new Set();
  const names = new Set();
  /** Each group as the first part in it spells it, by its lowercase letters. */
  const groups = new Map();
  for (const [at, raw] of input.parts.entries()) {
    if (!isObject(raw)) return no(`part ${at + 1} is not an object`);
    const { id, kind } = raw;
    if (typeof id !== "string" || id.length > ID_MAX || !ID.test(id)) return no(`part ${at + 1}: id must be lowercase words joined by dashes, like "the-desk"`);
    if (ids.has(id)) return no(`two parts have the id "${id}"`);
    ids.add(id);
    const where = `part "${id}"`;
    const partName = said(raw.name, NAME_MAX, `${where}: its name`);
    if (partName.why) return no(partName.why);
    if (names.has(partName.line.toLowerCase())) return no(`two parts are named "${partName.line}"; a person has to tell them apart`);
    names.add(partName.line.toLowerCase());
    if (!PART_KINDS.includes(kind)) return no(`${where}: kind must be one of ${PART_KINDS.join(", ")}`);
    // A group is spelled one way, so that its parts are found together. A blank one is none.
    let group = {};
    if (raw.group !== undefined && raw.group !== null && typeof raw.group !== "string") return no(`${where}: its group must be a few words, like "The server"`);
    if (typeof raw.group === "string" && raw.group.trim() !== "") {
      const area = said(raw.group, NAME_MAX, `${where}: its group`);
      if (area.why) return no(area.why);
      const key = area.line.toLowerCase();
      if (!groups.has(key)) groups.set(key, area.line);
      group = { group: groups.get(key) };
    }
    const partSummary = said(raw.summary, SUMMARY_MAX, `${where}: its summary`);
    if (partSummary.why) return no(partSummary.why);
    if (raw.files !== undefined && !Array.isArray(raw.files)) return no(`${where}: files must be a list`);
    const held = new Map();
    for (const file of raw.files ?? []) {
      if (!isObject(file) || typeof file.path !== "string") return no(`${where}: a file has no path`);
      if (!listed.has(file.path)) return no(`${where}: there is no file "${file.path}"; use a path list_files shows`);
      if (typeof file.role !== "string" || file.role.trim() === "") return no(`${where}: the file "${file.path}" has no role; say its job in a few words`);
      if (!held.has(file.path)) held.set(file.path, file.role.replace(/\s+/g, " ").trim().slice(0, ROLE_MAX));
    }
    parts.push({ id, name: partName.line, kind, ...group, summary: partSummary.line, files: [...held].map(([path, role]) => ({ path, role })) });
  }

  if (!Array.isArray(input.links)) return no("links must be a list");
  if (input.links.length > LINKS_MAX) return no(`at most ${LINKS_MAX} links; keep the ones that say how the parts work together`);
  const links = [];
  /** Each pair of parts a link joins, with the number of that link. */
  const joined = new Map();
  /** How many lines each file a link points into has. */
  const lengths = new Map();
  for (const [at, raw] of input.links.entries()) {
    const where = `link ${at + 1}`;
    if (!isObject(raw)) return no(`${where} is not an object`);
    for (const end of [raw.from, raw.to]) {
      if (!ids.has(end)) return no(`${where}: there is no part "${end}"; the parts are ${[...ids].join(", ")}`);
    }
    if (raw.from === raw.to) return no(`${where} goes from "${raw.from}" to itself; a link joins two parts`);
    const pair = `${raw.from}\n${raw.to}`;
    if (joined.has(pair)) return no(`links ${joined.get(pair)} and ${at + 1} both go from "${raw.from}" to "${raw.to}"; make them one`);
    joined.set(pair, at + 1);
    const label = said(raw.label, LABEL_MAX, `${where}: its label`);
    if (label.why) return no(label.why);
    let place = null;
    if (raw.at !== undefined && raw.at !== null) {
      if (!isObject(raw.at) || typeof raw.at.path !== "string") return no(`${where}: at needs a path and a line`);
      const { path, line } = raw.at;
      if (!lengths.has(path)) {
        const text = listed.has(path) ? await read(path) : null;
        lengths.set(path, text === null ? null : text.split("\n").length);
      }
      const length = lengths.get(path);
      if (length === null) return no(`${where}: there is no file "${path}"; use a path list_files shows`);
      if (!Number.isInteger(line) || line < 1) return no(`${where}: at needs a line number, as read_file shows them`);
      if (line > length) return no(`${where}: "${path}" has ${length} lines, and the link points at line ${line}`);
      place = { path, line };
    }
    links.push({ from: raw.from, to: raw.to, label: label.line, at: place });
  }
  return { ok: true, map: { name: name.line, summary: summary.line, parts, links } };
}

/** What `partOf` reads from each map, made the first time it is asked of that map. */
const HOLDINGS = new WeakMap();

function holdingsOf(map) {
  if (HOLDINGS.has(map)) return HOLDINGS.get(map);
  /** The part that holds each listed file. */
  const owner = new Map();
  /** For each folder, the parts that are code with a file directly in it, and with a file anywhere under it. */
  const direct = new Map();
  const within = new Map();
  const note = (folders, folder, id) => folders.set(folder, (folders.get(folder) ?? new Set()).add(id));
  // Code first: a thing may name the file it is defined in, and that file belongs to the part it is code of.
  const code = map.parts.filter((part) => part.kind === "part");
  for (const part of [...code, ...map.parts.filter((one) => one.kind !== "part")]) {
    for (const { path } of part.files) {
      if (!owner.has(path)) owner.set(path, part.id);
      if (part.kind !== "part") continue;
      note(direct, folderOf(path), part.id);
      for (let folder = folderOf(path); folder !== ""; folder = folderOf(folder)) note(within, folder, part.id);
    }
  }
  const holdings = { owner, direct, within };
  HOLDINGS.set(map, holdings);
  return holdings;
}

/**
 * The part that holds a file. A file a part lists is that part's. A file no
 * part lists goes with its folder, when the files listed nearest to it (in
 * its folder, else in the nearest folder above that has any) are all one
 * part's; a file at the top of the code that no part lists is in none.
 *
 * @param {{parts: Part[]}|null} map
 * @param {string} path
 * @returns {string|null} the part's id
 */
export function partOf(map, path) {
  if (!map || typeof path !== "string") return null;
  const { owner, direct, within } = holdingsOf(map);
  if (owner.has(path)) return owner.get(path);
  for (let folder = folderOf(path); folder !== ""; folder = folderOf(folder)) {
    const near = direct.get(folder) ?? within.get(folder);
    if (near) return near.size === 1 ? [...near][0] : null;
  }
  return null;
}

/**
 * The version of the code a list of its files stands for: a short hash of
 * every path and size. It tells versions apart; it guards nothing.
 *
 * @param {{path: string, bytes: number}[]} files
 * @returns {string} sixteen hex digits
 */
export function versionOf(files) {
  const rows = files.map((file) => `${file.path}\u0000${file.bytes}`).sort();
  let low = 0xdeadbeef;
  let high = 0x41c6ce57;
  for (const row of rows) {
    for (let at = 0; at <= row.length; at += 1) {
      // A row ends on a code no path holds, so two lists never run together into the same text.
      const code = at < row.length ? row.charCodeAt(at) : 1;
      low = Math.imul(low ^ code, 2654435761);
      high = Math.imul(high ^ code, 1597334677);
    }
  }
  low = Math.imul(low ^ (low >>> 16), 2246822507) ^ Math.imul(high ^ (high >>> 13), 3266489909);
  high = Math.imul(high ^ (high >>> 16), 2246822507) ^ Math.imul(low ^ (low >>> 13), 3266489909);
  const hex = (word) => (word >>> 0).toString(16).padStart(8, "0");
  return hex(high) + hex(low);
}

/**
 * A map as text for the model: each part by its id, with the group it is in,
 * what it is for and its files, then the links.
 *
 * @param {Drawing} map
 * @returns {string}
 */
export function outline(map) {
  const parts = map.parts.map((part) => {
    const shown = part.files.slice(0, OUTLINED_FILES).map((file) => file.path);
    const more = part.files.length - shown.length;
    const files = shown.length > 0 ? ` Files: ${shown.join(", ")}${more > 0 ? ` and ${more} more` : ""}.` : "";
    const group = part.group ? `, in "${part.group}"` : "";
    return `- ${part.id}: "${part.name}" (${part.kind}${group}). ${part.summary}${files}`;
  });
  const links = map.links.map((link) => `- ${link.from} to ${link.to}: ${link.label}${link.at ? ` (${link.at.path}, line ${link.at.line})` : ""}`);
  return [`"${map.name}": ${map.summary}`, ...(parts.length > 0 ? ["Parts, by id:", ...parts] : []), ...(links.length > 0 ? ["Links:", ...links] : [])].join("\n");
}

/**
 * What the model is told of the map in force: that there is one and what it
 * holds, whether the code has changed since, or that nobody has drawn one
 * and what the scan sketched.
 *
 * @param {Standing} standing
 * @returns {string}
 */
export function briefing({ map, current, drawn }) {
  if (!drawn) {
    return (
      "Nobody has drawn the project's map yet. A scan of the imports sketched this one, by folder: " +
      `a place to start reading if you draw the map, not a map to explain from.\n${outline(map)}`
    );
  }
  const age = current
    ? "from the code as it is now"
    : "from an earlier version of the code, which has changed since: check it against what you read, and redraw it if it no longer fits";
  return `The project has a map, drawn ${age}.\n${outline(map)}`;
}
