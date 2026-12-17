/**
 * The board's model: sticky notes, cards, text, shapes, frames, picture
 * placeholders and the arrows that join them, on a board 1600 wide and 1000
 * tall. No DOM.
 *
 * The state:
 *
 *   { v: 1, size: {w, h},
 *     items:  { "ideas-1": {kind, x, y, w, h, text, color, group?, strong?},
 *               "flow1-a1": {kind: "arrow", from, to, text, color, group?} },
 *     order:  [ids, back to front],
 *     groups: { ideas: {title, layout, at, box?} },
 *     ink?:   [{id, by, color, points} | {id, by, round} | {id, by, text, beside}],
 *     inks?:  {ink: 3, ring: 1} }
 *
 * An arrow has no place of its own: it joins two items and follows them. A
 * group's `box` is where it was laid out; it is kept only while the group
 * stays as arranged, so the view can frame a group before its items land.
 *
 * Ink is kept beside the items, oldest first, and is there only while there is
 * any: a line the person drew by hand, a ring round an item or a line, a word
 * beside a line (`ink.js` has the type, and where each is drawn). A ring and a
 * word keep no place: they follow what they are about, and go when it goes.
 * `inks` is the highest number each kind of name of the model's own
 * (`ink-<n>`, `ring-<n>`, `word-<n>`) has had on this board. It is never taken
 * back, so that no such name is given twice: a call written for a line that
 * is gone does not land on the line drawn after it. The three are counted
 * apart, so that what one hand draws never changes the name the other's is
 * given: a ring of hers has the same name on this board with the person's
 * lines and without them.
 *
 * The ops `apply` takes:
 *
 *   {op: "arrange", group, layout, items, kind?, title?, color?, at?}   a whole group, laid out
 *   {op: "put", id, kind?, text?, x?, y?, w?, h?, color?, from?, to?, front?}   one item, added or changed
 *   {op: "change", ids, color?, dx?, dy?, front?, remove?}              several items together
 *   {op: "group", group, title?, layout?, at?, box?}                    a group's own heading and place
 *   {op: "ink", points, color?, id?}                                    a line of ink, by the person's hand
 *   {op: "ink", id, round}                                              a ring in ink round an item or a line
 *   {op: "ink", id, text, beside}                                       a word in ink beside a line
 *   {op: "ink", ids, remove: true}                                      ink rubbed out; `all` is every thing in ink
 *   {op: "reset", state}                                                the whole board, as undo plays it
 *
 * `put`, `change`, `group`, `ink` and `reset` are also what beats carry. `front` on a `put` brings an item
 * that is there in front of the rest as it is put: what a hand does when it drops an item where it wants it.
 * A ring and a word are drawn along their length, beat by beat: a beat's `ink` op says how much of the thing
 * is drawn (`upto`, 0 or more and under 1), and the last has none. Only a beat carries `upto`.
 */

import { INK, INKS, about, box as inkBox, does, inkPart, listIds, parse, spell, tally, thin, told } from "./ink.js";
import { PLACES, LAYOUTS, SIZE, TITLE, arrange, bounds, footprint, region, regionOf, spot } from "./layout.js";
import { fitted, own } from "../few.js";

/** @typedef {import("../contract.js").Instrument} Instrument */
/** @typedef {import("../contract.js").Op} Op */
/** @typedef {import("../contract.js").OpResult} OpResult */
/** @typedef {import("../contract.js").Beat} Beat */
/** @typedef {import("../contract.js").Ref} Ref */
/** @typedef {import("../contract.js").Actor} Actor */
/** @typedef {import("./ink.js").Ink} Ink */

export const PALETTE = Object.freeze(["none", "gray", "red", "orange", "yellow", "green", "teal", "blue", "purple", "pink"]);
export const KINDS = Object.freeze(["sticky", "card", "text", "rect", "ellipse", "diamond", "frame", "image", "arrow"]);
/** What a group can be made of: everything but a frame and an arrow. */
export const GROUP_KINDS = Object.freeze(["sticky", "card", "text", "rect", "ellipse", "diamond", "image"]);
export const LIMITS = Object.freeze({ items: 200, text: 280, group: 40, title: 80, steps: 50 });

const ITEM_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/;
const GROUP_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,23}$/;
const SMALLEST = Object.freeze({ w: 40, h: 24 });
const PLACE_KEYS = Object.freeze(["x", "y", "w", "h"]);
const NAMES = Object.freeze({
  sticky: ["sticky note", "sticky notes"],
  card: ["card", "cards"],
  text: ["text", "texts"],
  rect: ["rectangle", "rectangles"],
  ellipse: ["ellipse", "ellipses"],
  diamond: ["diamond", "diamonds"],
  frame: ["frame", "frames"],
  image: ["picture placeholder", "picture placeholders"],
  arrow: ["arrow", "arrows"],
});

/** What an item is called when a mark the person made on it is told: its kind's own word. */
const CALLED = Object.freeze({ sticky: "note", card: "card", text: "text", rect: "shape", ellipse: "shape", diamond: "shape", frame: "frame", image: "picture", arrow: "arrow" });
/**
 * The longest a marked place's words may be, the longest the few words that show the person what was read, and
 * how much of a thing's own words is said to the person: of the thing marked (`own`: what is said in about five
 * seconds, enough to know the thing by), and of a thing that another place goes round, lies under or joins.
 */
const TOLD = Object.freeze({ said: 160, short: 28, says: 40, own: 80 });

const EMPTY = "Nothing on the board yet.";
/** What a person is told of an item that left the board while they were wording it. */
export const GONE = "That note was deleted.";
/** What a person is told of a change by hand to items none of which is on the board any more. */
const LEFT = "That is no longer on the board.";

// ---- small helpers ------------------------------------------------------------

const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const clip = (text, most) => (text.length > most ? `${text.slice(0, Math.max(1, most - 1)).trimEnd()}…` : text);
const oneLine = (text) => String(text).replace(/\s*\n\s*/g, " / ").trim();
const count = (n, kind) => `${n} ${NAMES[kind][n === 1 ? 0 : 1]}`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** An id as a message quotes it: short enough that a refusal's first line stays short. */
const short = (id) => clip(String(id), 24);

function freeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const inner of Object.values(value)) freeze(inner);
  }
  return value;
}

/** @returns {OpResult} */
function refusal(first, more = "") {
  return { ok: false, said: first, warnings: [], changed: [], beats: [], why: more ? `${first}\n${more}` : first };
}

function blank() {
  return freeze({ v: 1, size: { ...SIZE }, items: {}, order: [], groups: {} });
}

const isArrow = (item) => item.kind === "arrow";

/** A word in ink as it is kept: on one line, with one space between its words. */
const worded = (text) => (typeof text === "string" ? text.replace(/\s+/g, " ").trim() : "");
/** The names the model gives ink, each kind numbered apart: a line by hand is `ink-<n>`, a ring or a word whose own id is taken `ring-<n>` or `word-<n>`. */
const NUMBERED = Object.freeze(["ink", "ring", "word"]);
/** A name of the model's own form: its number is counted, so that no such name is given twice on one board. */
export const NAMED = /^(ink|ring|word)-(\d{1,9})$/;
/** How much of a thing in ink is drawn, where it is not whole: 0 or more and under 1. */
const isPart = (upto) => typeof upto === "number" && upto >= 0 && upto < 1;

function membersOf(state, group) {
  return state.order.filter((id) => itemOf(state, id).group === group);
}

/** Where a group is: where it was laid out, or else around its items. */
function boxOf(state, group) {
  const entry = groupOf(state, group);
  if (entry && entry.box) return entry.box;
  return bounds(membersOf(state, group).map((id) => itemOf(state, id)).filter((item) => !isArrow(item)));
}

function whatIsThere(state) {
  const ink = state.ink ?? [];
  if (!state.order.length && !ink.length) return "The board is empty.";
  const groups = Object.keys(state.groups);
  const parts = [];
  if (groups.length) parts.push(`Groups: ${groups.join(", ")}.`);
  parts.push(state.order.length ? `Items: ${listIds(state.order)}.` : "No items.");
  if (ink.length) parts.push(`Ink: ${listIds(ink.map((entry) => entry.id))}.`);
  return parts.join(" ");
}

// ---- the changes themselves ---------------------------------------------------
// Each takes a state and a checked op and answers a new state. None checks anything: `plan` has.

function withoutBox(groups, group) {
  if (!Object.hasOwn(groups, group) || !groups[group].box) return groups;
  const { box: _box, ...rest } = groups[group];
  return { ...groups, [group]: rest };
}

function pruned(state, keep) {
  const live = new Set(Object.values(state.items).map((item) => item.group));
  const groups = Object.fromEntries(Object.entries(state.groups).filter(([id]) => id === keep || live.has(id)));
  return Object.keys(groups).length === Object.keys(state.groups).length ? state : { ...state, groups };
}

/**
 * The item, or the group, the board holds under an id: undefined for an id the board does not hold itself,
 * such as a name every object has.
 */
const itemOf = (state, id) => (Object.hasOwn(state.items, id) ? state.items[id] : undefined);
const groupOf = (state, id) => (Object.hasOwn(state.groups, id) ? state.groups[id] : undefined);
/** The thing in ink the board holds under an id, a line of ink among them, or null. */
const inkOf = (state, id) => (state.ink ?? []).find((entry) => entry.id === id) ?? null;
const lineOf = (state, id) => (state.ink ?? []).find((entry) => entry.id === id && entry.points !== undefined) ?? null;

/**
 * One thing in ink with its keys in one order: a line by its points, a ring round a thing, a word beside a
 * line. Only a ring and a word are ever part drawn.
 *
 * @returns {Ink}
 */
function inkEntry(given) {
  if (given.points !== undefined) return { id: given.id, by: given.by, color: given.color ?? "none", points: given.points };
  const entry = given.round !== undefined ? { id: given.id, by: given.by, round: given.round } : { id: given.id, by: given.by, text: given.text, beside: given.beside };
  if (isPart(given.upto)) entry.upto = given.upto;
  return entry;
}

/** The highest number a kind of name has had, by a board's counts: none where it has given none. */
const givenOf = (inks, kind) => (inks && inks[kind]) || 0;

/**
 * The counts of the names given, with one more name counted: each kind in one order, and there only once it
 * has a number.
 *
 * @param {Record<string, number> | undefined} inks @param {string} [name] an id that may be of the model's form
 * @returns {Record<string, number>}
 */
function tallied(inks, name) {
  const numbered = name === undefined ? null : NAMED.exec(name);
  /** @type {Record<string, number>} */
  const counts = {};
  for (const kind of NUMBERED) {
    const n = Math.max(givenOf(inks, kind), numbered && numbered[1] === kind ? Number(numbered[2]) : 0);
    if (n) counts[kind] = n;
  }
  return counts;
}

/** The state with a list of ink and the counts of its names: each key is there only while it has something to say. */
function withInk(state, ink, inks = state.inks) {
  const { ink: _ink, inks: _inks, ...rest } = state;
  return { ...rest, ...(ink.length ? { ink } : {}), ...(inks && Object.keys(inks).length ? { inks } : {}) };
}

/** Ink whose thing is gone goes with it, as an arrow goes with its ends: a ring with what it rings, a word with its line. */
function swept(state) {
  if (!state.ink) return state;
  const kept = state.ink.filter((entry) => {
    if (entry.points !== undefined) return true;
    if (entry.round === undefined) return Boolean(lineOf(state, entry.beside));
    const item = itemOf(state, entry.round);
    return item ? !isArrow(item) : Boolean(lineOf(state, entry.round));
  });
  return kept.length === state.ink.length ? state : withInk(state, kept);
}

/** A name the model gives a thing in ink: the first number after every one it has given to its kind that nothing holds. */
function inkName(state, word) {
  let n = givenOf(state.inks, word) + 1;
  while (itemOf(state, `${word}-${n}`) || groupOf(state, `${word}-${n}`) || inkOf(state, `${word}-${n}`)) n += 1;
  return `${word}-${n}`;
}

function put(state, op) {
  const had = itemOf(state, op.id);
  const { op: _op, id, ...fields } = op;
  const item = { ...(had ?? {}), ...fields };
  let groups = state.groups;
  // A member moved out of its arrangement by itself: the group's box no longer says where the group is.
  if (had && had.group && !has(op, "group") && PLACE_KEYS.some((key) => has(op, key))) groups = withoutBox(groups, had.group);
  if (item.group && !Object.hasOwn(groups, item.group)) groups = { ...groups, [item.group]: { title: "", layout: "", at: "" } };
  const next = { ...state, items: { ...state.items, [id]: item }, order: had ? state.order : [...state.order, id], groups };
  return had && had.group !== item.group ? pruned(next, item.group) : next;
}

function change(state, op) {
  const ids = op.ids.filter((id) => itemOf(state, id));
  const chosen = new Set(ids);
  let { items, order, groups } = state;
  const touched = new Set(ids.map((id) => items[id].group).filter(Boolean));

  if (op.remove) {
    for (const id of state.order) {
      const item = items[id];
      if (isArrow(item) && (chosen.has(item.from) || chosen.has(item.to))) chosen.add(id);
    }
    for (const id of chosen) if (items[id].group) touched.add(items[id].group);
    items = Object.fromEntries(Object.entries(items).filter(([id]) => !chosen.has(id)));
    order = order.filter((id) => !chosen.has(id));
    for (const group of touched) groups = withoutBox(groups, group);
    return pruned({ ...state, items, order, groups });
  }

  if (has(op, "color")) {
    items = { ...items };
    for (const id of ids) items[id] = { ...items[id], color: op.color };
  }
  if (op.dx || op.dy) {
    items = { ...items };
    for (const id of ids) if (!isArrow(items[id])) items[id] = { ...items[id], x: items[id].x + (op.dx || 0), y: items[id].y + (op.dy || 0) };
    for (const group of touched) {
      const box = Object.hasOwn(groups, group) && groups[group].box;
      if (!box) continue;
      const whole = membersOf(state, group).every((id) => chosen.has(id) || isArrow(itemOf(state, id)));
      groups = whole ? { ...groups, [group]: { ...groups[group], box: { ...box, x: box.x + (op.dx || 0), y: box.y + (op.dy || 0) } } } : withoutBox(groups, group);
    }
  }
  if (op.front) order = [...order.filter((id) => !chosen.has(id)), ...order.filter((id) => chosen.has(id))];
  return { ...state, items, order, groups };
}

function group(state, op) {
  const { op: _op, group: id, ...fields } = op;
  const entry = { title: "", layout: "", at: "", ...(groupOf(state, id) ?? {}), ...fields };
  if (!entry.box) delete entry.box;
  return { ...state, groups: { ...state.groups, [id]: entry } };
}

function inked(state, op) {
  const had = state.ink ?? [];
  if (op.remove === true) return withInk(state, had.filter((entry) => !op.ids.includes(entry.id)));
  const entry = inkEntry(op);
  const ink = had.some((other) => other.id === op.id) ? had.map((other) => (other.id === op.id ? entry : other)) : [...had, entry];
  // A name of the model's form is counted as it is made, whoever chose it: the next such name is a later one.
  return withInk(state, ink, tallied(state.inks, op.id));
}

/**
 * The state after one checked change: what a beat's op makes of a state. A change that is planned and has
 * no case here is thrown out, never answered with no state at all.
 *
 * @param {object} state @param {Op} op a beat's op: `plan` has checked it
 * @returns {object}
 */
export function reduce(state, op) {
  if (op.op === "put") return swept(put(state, op));
  if (op.op === "change") return swept(change(state, op));
  if (op.op === "group") return group(state, op);
  if (op.op === "ink") return swept(inked(state, op));
  if (op.op === "reset") return op.state;
  throw new Error(`The board cannot make a "${op.op}" change.`);
}

// ---- checking a saved or handed-over state --------------------------------------

/** @returns {{ok: true, state: object} | {ok: false, why: string}} */
function checked(raw) {
  if (!raw || typeof raw !== "object" || raw.v !== 1 || !raw.items || typeof raw.items !== "object") {
    return { ok: false, why: "That is not a saved board." };
  }
  /** @type {Record<string, object>} */
  const items = {};
  for (const [id, given] of Object.entries(raw.items)) {
    if (Object.keys(items).length >= LIMITS.items) break;
    if (!ITEM_ID.test(id) || id === "all" || id === "ink" || !given || typeof given !== "object" || !KINDS.includes(given.kind)) continue;
    const text = typeof given.text === "string" ? given.text.slice(0, LIMITS.text) : "";
    const color = PALETTE.includes(given.color) ? given.color : "none";
    const extra = typeof given.group === "string" && GROUP_ID.test(given.group) ? { group: given.group } : {};
    if (given.kind === "arrow") {
      if (typeof given.from !== "string" || typeof given.to !== "string") continue;
      items[id] = { kind: "arrow", from: given.from, to: given.to, text, color, ...extra };
      continue;
    }
    if (![given.x, given.y, given.w, given.h].every(Number.isFinite)) continue;
    const w = clamp(Math.round(given.w), SMALLEST.w, SIZE.w);
    const h = clamp(Math.round(given.h), SMALLEST.h, SIZE.h);
    items[id] = {
      kind: given.kind,
      x: clamp(Math.round(given.x), 0, SIZE.w - w),
      y: clamp(Math.round(given.y), 0, SIZE.h - h),
      w,
      h,
      text,
      color,
      ...extra,
      ...(given.strong === true ? { strong: true } : {}),
    };
  }
  for (const [id, item] of Object.entries(items)) {
    if (!isArrow(item)) continue;
    const from = items[item.from];
    const to = items[item.to];
    if (!from || !to || isArrow(from) || isArrow(to) || item.from === item.to) delete items[id];
  }
  const seen = new Set();
  const order = (Array.isArray(raw.order) ? raw.order : []).filter((id) => typeof id === "string" && has(items, id) && !seen.has(id) && seen.add(id));
  for (const id of Object.keys(items)) if (!seen.has(id)) order.push(id);
  /** @type {Record<string, object>} */
  const groups = {};
  const live = new Set(Object.values(items).map((item) => item.group).filter(Boolean));
  const given = raw.groups && typeof raw.groups === "object" ? Object.keys(raw.groups).filter((id) => live.has(id)) : [];
  for (const id of new Set([...given, ...live])) {
    const given = raw.groups && typeof raw.groups === "object" && raw.groups[id] && typeof raw.groups[id] === "object" ? raw.groups[id] : {};
    const sound = given.box && [given.box.x, given.box.y, given.box.w, given.box.h].every(Number.isFinite);
    const box = sound ? { x: given.box.x, y: given.box.y, w: given.box.w, h: given.box.h } : null;
    groups[id] = {
      title: typeof given.title === "string" ? given.title.slice(0, LIMITS.title) : "",
      layout: LAYOUTS.includes(given.layout) ? given.layout : "",
      at: PLACES.includes(given.at) ? given.at : "",
      ...(box ? { box } : {}),
    };
  }
  /** @type {Ink[]} */
  const ink = [];
  for (const given of Array.isArray(raw.ink) ? raw.ink : []) {
    if (ink.length >= INK.most) break;
    if (!given || typeof given !== "object" || typeof given.id !== "string" || !ITEM_ID.test(given.id) || given.id === "all" || given.id === "ink") continue;
    if (has(items, given.id) || has(groups, given.id) || ink.some((other) => other.id === given.id)) continue;
    if (given.by !== "user" && given.by !== "persona") continue;
    const forms = [given.points !== undefined, given.round !== undefined, given.text !== undefined || given.beside !== undefined];
    if (forms.filter(Boolean).length !== 1) continue;
    const line = (id) => ink.some((other) => other.id === id && other.points !== undefined);
    const upto = isPart(given.upto) ? { upto: given.upto } : {};
    if (forms[0]) {
      const points = parse(given.points);
      if (!points.length || points.length > INK.points) continue;
      ink.push(inkEntry({ id: given.id, by: given.by, color: INKS.includes(given.color) ? given.color : "none", points: spell(points) }));
    } else if (forms[1]) {
      if (typeof given.round !== "string" || !((has(items, given.round) && !isArrow(items[given.round])) || line(given.round))) continue;
      ink.push(inkEntry({ id: given.id, by: given.by, round: given.round, ...upto }));
    } else {
      const text = worded(given.text).slice(0, INK.word).trim();
      if (!text || typeof given.beside !== "string" || !line(given.beside)) continue;
      ink.push(inkEntry({ id: given.id, by: given.by, text, beside: given.beside, ...upto }));
    }
  }
  /** @type {Record<string, number>} */
  let inks = {};
  for (const kind of NUMBERED) {
    const n = raw.inks && typeof raw.inks === "object" ? raw.inks[kind] : undefined;
    if (Number.isInteger(n) && n > 0 && n < 1e9) inks[kind] = n;
  }
  for (const entry of ink) inks = tallied(inks, entry.id);
  return { ok: true, state: withInk({ v: 1, size: { ...SIZE }, items, order, groups }, ink, tallied(inks)) };
}

/** The state with its keys in one order, so two boards that hold the same thing serialize to the same text. */
function canonical(state) {
  const items = {};
  for (const id of state.order) {
    const item = itemOf(state, id);
    items[id] = isArrow(item)
      ? { kind: item.kind, from: item.from, to: item.to, text: item.text, color: item.color }
      : { kind: item.kind, x: item.x, y: item.y, w: item.w, h: item.h, text: item.text, color: item.color };
    if (item.group) items[id].group = item.group;
    if (item.strong) items[id].strong = true;
  }
  const groups = {};
  for (const id of Object.keys(state.groups).sort()) {
    const entry = groupOf(state, id);
    groups[id] = { title: entry.title, layout: entry.layout, at: entry.at };
    if (entry.box) groups[id].box = { x: entry.box.x, y: entry.box.y, w: entry.box.w, h: entry.box.h };
  }
  return withInk({ v: 1, size: { w: state.size.w, h: state.size.h }, items, order: [...state.order], groups }, (state.ink ?? []).map(inkEntry), tallied(state.inks));
}

// ---- planning a change: check it, clamp it, and write it as beats ---------------

/** @returns {Beat} */
function beat(op, ref, kind, weight, label) {
  return { op, ref, kind, weight: Math.max(1, Math.round(weight * 10) / 10), label };
}

function sameItem(a, b) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) if (a[key] !== b[key]) return false;
  return true;
}

/** What differs between two states: the items, then the things in ink, each by its id. */
function differing(before, after) {
  const inkText = (state, id) => JSON.stringify(inkOf(state, id));
  return [
    ...[...new Set([...before.order, ...after.order])].filter((id) => !itemOf(before, id) || !itemOf(after, id) || !sameItem(itemOf(before, id), itemOf(after, id))),
    ...[...new Set([...(before.ink ?? []), ...(after.ink ?? [])].map((entry) => entry.id))].filter((id) => inkText(before, id) !== inkText(after, id)),
  ];
}

/** Where a change that redraws the whole board is shown: at the first changed item still there, or the first ink that changed. */
function placeOf(changed, before, after) {
  return changed.find((id) => itemOf(after, id)) ?? changed.find((id) => inkOf(after, id) || inkOf(before, id)) ?? "region:center";
}

/** A name given is never given again: a state gone back to, or put back, keeps the higher of the two's counts of each kind. */
function counted(was, now) {
  if (NUMBERED.every((kind) => givenOf(was.inks, kind) <= givenOf(now.inks, kind))) return now;
  /** @type {Record<string, number>} */
  const inks = {};
  for (const kind of NUMBERED) {
    const n = Math.max(givenOf(was.inks, kind), givenOf(now.inks, kind));
    if (n) inks[kind] = n;
  }
  return freeze(withInk(now, now.ink ?? [], inks));
}

function sameBox(a, b) {
  return Boolean(a) === Boolean(b) && (!a || (a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h));
}

function number(value) {
  return typeof value === "number" && Number.isFinite(value) ? Math.round(value) : null;
}

/** What the board already holds, as boxes a new thing must stay clear of. */
function takenBy(state, except) {
  /** @type {import("./layout.js").Box[]} */
  const taken = [];
  for (const id of state.order) {
    const item = itemOf(state, id);
    if (isArrow(item) || item.kind === "frame" || (except && item.group === except) || id === except) continue;
    taken.push({ x: item.x, y: item.y, w: item.w, h: item.h });
  }
  for (const [id, entry] of Object.entries(state.groups)) {
    if (id === except || !entry.title) continue;
    const box = boxOf(state, id);
    if (box) taken.push({ x: box.x, y: box.y - TITLE, w: box.w, h: TITLE });
  }
  return taken;
}

/**
 * @param {object} state @param {Op} op
 * @param {{by?: Actor, aside?: boolean}} [how] who makes the change: a hand is answered in a person's words,
 *   and a hand that is not at this screen (`aside`) says what an item is only as it adds one
 */
function planPut(state, op, how = {}) {
  const warnings = [];
  const id = typeof op.id === "string" ? op.id.trim() : "";
  if (!ITEM_ID.test(id)) return refusal("An id is 1 to 40 letters, digits, dashes or underscores.");
  if (id === "all") return refusal('"all" stands for every item: pick another id.');
  if (id === "ink") return refusal('"ink" stands for everything drawn in ink: pick another id.');
  if (groupOf(state, id)) return refusal(`${short(id)} is a group's id. Pick another id for the item.`);
  if (inkOf(state, id)) return refusal(`${short(id)} is ink: rub it out with ids and remove.`);
  const had = itemOf(state, id);
  // A hand changes an item it found on the board, and gives no kind: one that is not there was taken away meanwhile.
  if (!had && op.kind === undefined) return how.by === "user" ? refusal(GONE) : refusal(`No item ${short(id)}: send kind to add one.`, whatIsThere(state));
  if (had && op.kind !== undefined && how.aside === true) return refusal("That is already on the board. What it is cannot be changed by hand.");
  const kind = op.kind ?? had.kind;
  if (!KINDS.includes(kind)) return refusal(`"${short(kind)}" is not a kind the board has.`, `Use one of: ${KINDS.join(", ")}.`);
  if (had && isArrow(had) !== (kind === "arrow")) return refusal(`${short(id)} cannot change between an arrow and a shape. Use a new id.`);
  if (!had && state.order.length >= LIMITS.items) return refusal(`The board holds at most ${LIMITS.items} items. Remove some first.`);
  if (op.color !== undefined && !PALETTE.includes(op.color)) return refusal(`"${short(op.color)}" is not a colour the board has.`, `Use one of: ${PALETTE.join(", ")}.`);
  if (op.text !== undefined && typeof op.text !== "string") return refusal("text must be words, in quotes.");
  for (const key of PLACE_KEYS) {
    if (op[key] !== undefined && number(op[key]) === null) return refusal(`${key} must be a number.`);
  }

  let text = op.text ?? (had ? had.text : "");
  if (text.length > LIMITS.text) {
    text = text.slice(0, LIMITS.text);
    warnings.push(`The text was cut to ${LIMITS.text} characters.`);
  }
  const color = op.color ?? (had ? had.color : kind === "sticky" ? "yellow" : "none");
  /** @type {Record<string, unknown>} */
  let item;

  if (kind === "arrow") {
    const from = op.from ?? (had && had.from);
    const to = op.to ?? (had && had.to);
    if (typeof from !== "string" || typeof to !== "string") return refusal("An arrow needs from and to: the ids of the two items it joins.");
    for (const end of [from, to]) {
      if (!itemOf(state, end)) return refusal(`No item ${short(end)} to join.`, whatIsThere(state));
      if (isArrow(itemOf(state, end))) return refusal(`${short(end)} is an arrow: an arrow joins two items, not arrows.`);
    }
    if (from === to) return refusal("An arrow joins two different items: from and to are the same.");
    if (PLACE_KEYS.some((key) => op[key] !== undefined)) warnings.push("An arrow has no place of its own: x, y, w and h were left out.");
    item = { kind, from, to, text, color };
  } else {
    if (op.from !== undefined || op.to !== undefined) warnings.push("from and to are for arrows: they were left out.");
    const natural = had ? { w: had.w, h: had.h } : footprint(kind, text.length);
    const w = clamp(number(op.w) ?? natural.w, SMALLEST.w, SIZE.w);
    const h = clamp(number(op.h) ?? natural.h, SMALLEST.h, SIZE.h);
    let x = number(op.x) ?? (had ? had.x : null);
    let y = number(op.y) ?? (had ? had.y : null);
    if (x === null || y === null) {
      const free = spot({ w, h }, kind === "frame" ? [] : takenBy(state, id));
      x = x ?? free.x;
      y = y ?? free.y;
    }
    const inX = clamp(x, 0, SIZE.w - w);
    const inY = clamp(y, 0, SIZE.h - h);
    if (inX !== x || inY !== y || (number(op.w) ?? w) !== w || (number(op.h) ?? h) !== h) {
      warnings.push(`It was kept on the board: ${id} is at (${inX},${inY}), ${w} by ${h}.`);
    }
    item = { kind, x: inX, y: inY, w, h, text, color };
  }
  if (has(op, "group") && typeof op.group === "string" && GROUP_ID.test(op.group)) item.group = op.group;
  else if (had && had.group) item.group = had.group;
  if (op.strong === true || (op.strong === undefined && had && had.strong)) item.strong = true;

  // An item that is there may come in front of the rest as it is put. A new one is in front as it lands.
  const forward = op.front === true && had && state.order[state.order.length - 1] !== id ? [beat({ op: "change", ids: [id], front: true }, id, "move", 1, `Bringing ${id} forward`)] : [];
  if (had && sameItem(had, item)) {
    if (forward.length) return { ok: true, said: `Brought ${id} to the front.`, warnings, changed: [id], beats: forward };
    return { ok: true, said: `${id} is already like that.`, warnings, changed: [], beats: [] };
  }
  /** @type {Op} */
  const small = { op: "put", id };
  /** @type {string[]} */
  const differs = [];
  for (const [key, value] of Object.entries(item)) {
    if (had && had[key] === value) continue;
    small[key] = value;
    differs.push(key);
  }
  // An arrangement's own puts say which group they belong to, so the group keeps its box as they land.
  if (has(op, "group") && item.group) small.group = item.group;

  let step = "move";
  let said;
  let label;
  if (!had && kind === "arrow") {
    step = "draw";
    said = `Added arrow ${id} from ${item.from} to ${item.to}.`;
    label = `Joining ${item.from} to ${item.to}`;
  } else if (!had) {
    step = "place";
    said = `Added ${NAMES[kind][0]} ${id} at (${item.x},${item.y}).`;
    label = `Placing ${id}`;
  } else {
    const words = [];
    if (differs.includes("text")) words.push("its words");
    if (differs.includes("color")) words.push(`its colour (${item.color})`);
    if (differs.includes("kind")) words.push(`what it is (${kind})`);
    if (differs.includes("x") || differs.includes("y")) words.push(`its place (${item.x},${item.y})`);
    if (differs.includes("w") || differs.includes("h")) words.push(`its size (${item.w} by ${item.h})`);
    if (differs.includes("from") || differs.includes("to")) words.push(`its ends (${item.from} to ${item.to})`);
    if (!words.length) words.push("its group");
    const only = differs.filter((key) => key !== "group" && key !== "strong");
    if (only.length === 1 && only[0] === "text") step = "type";
    else if (only.length === 1 && only[0] === "color") step = "style";
    else if (isArrow(item)) step = "draw";
    // An item that also comes in front is said to: whoever is told of the change knows where it stands now.
    said = `Changed ${id}: ${words.join(", ")}.${forward.length ? ` Brought ${id} to the front.` : ""}`;
    label = step === "type" ? `Rewording ${id}` : step === "style" ? `Recolouring ${id}` : step === "draw" ? `Joining ${item.from} to ${item.to}` : `Moving ${id}`;
  }
  const weight = step === "type" || step === "place" ? 1 + text.length / 40 : 1;
  return { ok: true, said, warnings, changed: [id], beats: [beat(small, id, step, weight, label), ...forward] };
}

function planArrange(state, op) {
  const warnings = [];
  const id = typeof op.group === "string" ? op.group.trim() : "";
  if (!GROUP_ID.test(id)) return refusal("A group id is 1 to 24 letters, digits, dashes or underscores.");
  if (id === "all") return refusal('"all" stands for every item: pick another id.');
  if (id === "ink") return refusal('"ink" stands for everything drawn in ink: pick another id.');
  if (itemOf(state, id)) return refusal(`${short(id)} is an item's id. Pick another id for the group.`);
  if (inkOf(state, id)) return refusal(`${short(id)} is ink's id. Pick another id for the group.`);
  if (!LAYOUTS.includes(op.layout)) return refusal(`"${short(op.layout)}" is not a layout the board has.`, `Use one of: ${LAYOUTS.join(", ")}.`);
  const kind = op.kind ?? "sticky";
  if (!GROUP_KINDS.includes(kind)) return refusal(`"${short(kind)}" is not a kind a group can be made of.`, `Use one of: ${GROUP_KINDS.join(", ")}.`);
  if (op.color !== undefined && !PALETTE.includes(op.color)) return refusal(`"${short(op.color)}" is not a colour the board has.`, `Use one of: ${PALETTE.join(", ")}.`);
  if (op.at !== undefined && !PLACES.includes(op.at)) return refusal(`"${short(op.at)}" is not a place on the board.`, `Use one of: ${PLACES.join(", ")}.`);
  if (op.title !== undefined && typeof op.title !== "string") return refusal("title must be words, in quotes.");
  if (!Array.isArray(op.items) || op.items.some((text) => typeof text !== "string")) return refusal("items must be a list of the items' text.");
  let texts = op.items.map((text) => text.trim()).filter(Boolean);
  if (!texts.length) return refusal("items is empty: send the items' text.");
  if (texts.length > LIMITS.group) return refusal(`A group holds at most ${LIMITS.group} items: this one has ${texts.length}.`);
  if (texts.length < op.items.length) warnings.push(`${plural(op.items.length - texts.length, "empty item")} left out.`);
  if (texts.some((text) => text.length > LIMITS.text)) {
    texts = texts.map((text) => text.slice(0, LIMITS.text));
    warnings.push(`Text was cut to ${LIMITS.text} characters an item.`);
  }
  const title = (op.title ?? "").trim().slice(0, LIMITS.title);
  const at = op.at ?? "free";

  const made = arrange({ layout: op.layout, kind, items: texts, title, at, taken: takenBy(state, id) });
  if (!made.ok) return refusal(...made.why.split("\n"));
  const old = membersOf(state, id);
  const size = state.order.length - old.length + made.boxes.length + made.heads.length + made.arrows.length;
  if (size > LIMITS.items) return refusal(`The board holds at most ${LIMITS.items} items. Remove some first.`);
  if (made.scale < 1) warnings.push("The group was made smaller to fit the board.");
  if (!made.clear) warnings.push("The board had no empty place for it: it lies over other items.");

  const color = op.color ?? (kind === "sticky" ? "yellow" : "none");
  const itemId = (index) => `${id}-${index + 1}`;
  const headId = (index) => `${id}-h${index + 1}`;
  /** @type {Array<{id: string, item: object, kind: Beat["kind"], label: string}>} */
  const pieces = [];
  made.sequence.forEach(([what, index], step) => {
    if (what === "head") {
      const head = made.heads[index];
      const text = head.text.slice(0, LIMITS.text);
      pieces.push({
        id: headId(index),
        item: { kind: "text", x: head.x, y: head.y, w: head.w, h: head.h, text, color: "none", group: id, strong: true },
        kind: "place",
        label: `Heading ${text.slice(0, 24)}`,
      });
      return;
    }
    const box = made.boxes[index];
    pieces.push({
      id: itemId(index),
      item: { kind, x: box.x, y: box.y, w: box.w, h: box.h, text: box.text, color, group: id },
      kind: "place",
      label: `Placing ${itemId(index)}`,
    });
    // A flow's arrow is drawn as soon as the box it points to is down.
    const joins = made.arrows.findIndex(([, to]) => to === index);
    if (joins >= 0 && made.sequence.slice(0, step).some(([, earlier]) => earlier === made.arrows[joins][0])) {
      const [from, to] = made.arrows[joins];
      pieces.push({
        id: `${id}-a${joins + 1}`,
        item: { kind: "arrow", from: itemId(from), to: itemId(to), text: "", color: "none", group: id },
        kind: "draw",
        label: `Joining ${itemId(from)} to ${itemId(to)}`,
      });
    }
  });

  // The group names its own items: a name ink holds is no item's.
  const inky = pieces.find((piece) => inkOf(state, piece.id));
  if (inky) return refusal(`${short(inky.id)} is ink's id. Pick another id for the group.`);

  /** @type {Beat[]} */
  const beats = [];
  const changed = [];
  const entry = groupOf(state, id);
  if (!entry || entry.layout !== op.layout || entry.at !== made.at || !sameBox(entry.box, made.box)) {
    // The aim is at the group itself: once this beat is applied the group has a box, before any item is in it.
    beats.push(beat({ op: "group", group: id, layout: op.layout, at: made.at, box: made.box }, `group:${id}`, "aim", 1, `Going to ${made.at.replace("_", " ")}`));
  }
  const kept = new Set(pieces.map((piece) => piece.id));
  // What the group no longer holds goes, and so does anything under one of its ids that cannot become the piece.
  const misfit = pieces.filter((piece) => itemOf(state, piece.id) && isArrow(itemOf(state, piece.id)) !== isArrow(piece.item)).map((piece) => piece.id);
  const stale = state.order.filter((member) => (itemOf(state, member).group === id && !kept.has(member)) || misfit.includes(member));
  if (stale.length) {
    beats.push(beat({ op: "change", ids: stale, remove: true }, stale[0], "remove", 1, `Clearing ${stale.length} from ${id}`));
    changed.push(...stale);
  }
  for (const piece of pieces) {
    const had = misfit.includes(piece.id) ? null : itemOf(state, piece.id);
    if (had && sameItem(had, piece.item)) continue;
    beats.push(beat({ op: "put", id: piece.id, ...piece.item }, piece.id, piece.kind, piece.kind === "draw" ? 0.6 : 1, piece.label));
    changed.push(piece.id);
  }
  if (title !== (entry ? entry.title : "")) {
    beats.push(beat({ op: "group", group: id, title }, `group:${id}`, "type", 1 + title.length / 8, title ? `Heading ${id}` : `Clearing ${id}'s heading`));
  }

  const span = `${itemId(0)}${made.boxes.length > 1 ? ` to ${itemId(made.boxes.length - 1)}` : ""}`;
  const extras = [
    made.heads.length ? `under ${plural(made.heads.length, "heading")} (${headId(0)}${made.heads.length > 1 ? ` to ${headId(made.heads.length - 1)}` : ""})` : "",
    made.arrows.length ? `joined by ${plural(made.arrows.length, "arrow")} (${id}-a1${made.arrows.length > 1 ? ` to ${id}-a${made.arrows.length}` : ""})` : "",
  ].filter(Boolean);
  const shape = `${count(made.boxes.length, kind)} as a ${op.layout === "columns" ? "set of columns" : op.layout} at ${made.at}`;
  if (!beats.length) {
    return { ok: true, said: `${id} is already on the board like that: ${shape}, ${span}.`, warnings, changed: [], beats: [] };
  }
  const said = `${old.length ? `Replaced ${id} with` : "Placed"} ${shape}${extras.length ? `, ${extras.join(", ")}` : ""}: ${span}.`;
  return { ok: true, said, warnings, changed: [...changed, `group:${id}`], beats };
}

function planChange(state, op, how = {}) {
  const warnings = [];
  const asked = Array.isArray(op.ids) ? op.ids.filter((id) => typeof id === "string").map((id) => id.trim()).filter(Boolean) : [];
  if (!asked.length) return refusal("ids is empty: send item ids, group ids, or all.");
  if (op.color !== undefined && !PALETTE.includes(op.color)) return refusal(`"${short(op.color)}" is not a colour the board has.`, `Use one of: ${PALETTE.join(", ")}.`);
  for (const key of ["dx", "dy"]) {
    if (op[key] !== undefined && number(op[key]) === null) return refusal(`${key} must be a number.`);
  }

  // Ink is no item: it is neither recoloured nor moved, and it is rubbed out by a change of its own.
  if (asked.includes("ink")) return refusal("Ink is no item: rub it out with ids and remove.");
  const inky = asked.find((raw) => inkOf(state, raw));
  if (inky) return refusal(`${short(inky)} is ink: rub it out with ids and remove.`);

  const chosen = new Set();
  const missed = [];
  /** @type {Set<string>} */
  const named = new Set();
  let everything = false;
  for (const raw of asked) {
    const name = raw.startsWith("group:") ? raw.slice(6) : raw;
    if (raw === "all") {
      everything = true;
      for (const id of state.order) chosen.add(id);
    } else if (!raw.startsWith("group:") && itemOf(state, name)) {
      chosen.add(name);
    } else if (groupOf(state, name)) {
      named.add(name);
      for (const id of membersOf(state, name)) chosen.add(id);
    } else {
      missed.push(raw);
    }
  }
  // A hand names what it sees: where none of that is there any more, it is told so in a person's words.
  if (!chosen.size && how.by === "user" && !everything) return refusal(LEFT);
  if (!chosen.size) return refusal(clip(`Nothing matched: ${missed.concat(everything ? ["all"] : []).join(", ")}.`, 80), whatIsThere(state));
  if (missed.length) warnings.push(`Not on the board: ${missed.map(short).join(", ")}.`);
  const ids = state.order.filter((id) => chosen.has(id));
  const group = !everything && named.size === 1 && ids.every((id) => itemOf(state, id).group === [...named][0]) ? [...named][0] : null;
  const ref = group ? `group:${group}` : ids[0];
  const many = plural(ids.length, "item");
  const whom = everything ? `${many}, the whole board` : group ? `${many} in ${group}` : ids.length === 1 ? ids[0] : many;

  if (op.remove === true) {
    const arrows = state.order.filter((id) => !chosen.has(id) && isArrow(itemOf(state, id)) && (chosen.has(itemOf(state, id).from) || chosen.has(itemOf(state, id).to)));
    // A ring in ink goes with the item it rings, as an arrow goes with its ends.
    const rings = (state.ink ?? []).filter((entry) => entry.round !== undefined && chosen.has(entry.round)).map((entry) => entry.id);
    if (op.color !== undefined || op.dx || op.dy || op.front) warnings.push("They were removed: the other changes were left out.");
    const it = ids.length === 1 ? "it" : "them";
    const said = `Removed ${whom}${arrows.length ? `, and ${plural(arrows.length, "arrow")} joined to ${it}` : ""}${rings.length ? `, and ${plural(rings.length, "ring")} in ink round ${it}` : ""}.`;
    return {
      ok: true,
      said,
      warnings,
      changed: [...ids, ...arrows, ...(group ? [`group:${group}`] : []), ...rings],
      beats: [beat({ op: "change", ids, remove: true }, ref, "remove", 1, `Removing ${whom}`)],
    };
  }

  /** @type {Beat[]} */
  const beats = [];
  const parts = [];
  if (op.color !== undefined && ids.some((id) => itemOf(state, id).color !== op.color)) {
    beats.push(beat({ op: "change", ids, color: op.color }, ref, "style", 1, `Colouring ${whom} ${op.color}`));
    parts.push(`Recoloured ${whom}: ${op.color}.`);
  }
  const movers = ids.filter((id) => !isArrow(itemOf(state, id)));
  let dx = number(op.dx) ?? 0;
  let dy = number(op.dy) ?? 0;
  if ((dx || dy) && movers.length) {
    const box = bounds(movers.map((id) => itemOf(state, id)));
    const inX = clamp(dx, -box.x, SIZE.w - box.x - box.w);
    const inY = clamp(dy, -box.y, SIZE.h - box.y - box.h);
    if (inX !== dx || inY !== dy) warnings.push(`They were kept on the board: moved by (${inX},${inY}), not (${dx},${dy}).`);
    dx = inX;
    dy = inY;
    if (dx || dy) {
      beats.push(beat({ op: "change", ids: movers, dx, dy }, ref, "move", 1, `Moving ${whom}`));
      parts.push(`Moved ${whom} by (${dx},${dy}).`);
    }
  }
  if (op.front === true) {
    const tail = state.order.slice(-ids.length);
    if (!ids.every((id, index) => tail[index] === id)) {
      beats.push(beat({ op: "change", ids, front: true }, ref, "move", 1, `Bringing ${whom} forward`));
      parts.push(`Brought ${whom} to the front.`);
    }
  }
  if (op.color === undefined && !has(op, "dx") && !has(op, "dy") && op.front !== true) {
    return refusal("Say what to change: color, dx and dy, front or remove.");
  }
  if (!beats.length) return { ok: true, said: `${whom[0].toUpperCase()}${whom.slice(1)}: already like that.`, warnings, changed: [], beats: [] };
  return { ok: true, said: parts.join(" "), warnings, changed: [...ids, ...(group ? [`group:${group}`] : [])], beats };
}

function planGroup(state, op) {
  const id = typeof op.group === "string" ? op.group : "";
  if (!GROUP_ID.test(id)) return refusal("A group id is 1 to 24 letters, digits, dashes or underscores.");
  /** @type {Op} */
  const small = { op: "group", group: id };
  if (typeof op.title === "string") small.title = op.title.trim().slice(0, LIMITS.title);
  if (LAYOUTS.includes(op.layout)) small.layout = op.layout;
  if (PLACES.includes(op.at)) small.at = op.at;
  // A group's box lies on the board, whatever numbers a change gives: no larger than the board, and wholly on it.
  if (op.box && [op.box.x, op.box.y, op.box.w, op.box.h].every(Number.isFinite)) {
    const w = clamp(op.box.w, 0, SIZE.w);
    const h = clamp(op.box.h, 0, SIZE.h);
    small.box = { x: clamp(op.box.x, 0, SIZE.w - w), y: clamp(op.box.y, 0, SIZE.h - h), w, h };
  } else if (op.box === null) small.box = null;
  if (Object.keys(small).length === 2) return refusal("Say what to set on the group: title, layout, at or box.");
  const titled = has(small, "title") && Object.keys(small).length === 3;
  return {
    ok: true,
    said: titled ? `Headed ${id}: "${small.title}".` : `Set ${id}'s place.`,
    warnings: [],
    changed: [`group:${id}`],
    beats: [
      titled
        ? beat(small, `group:${id}`, "type", 1 + small.title.length / 8, `Heading ${id}`)
        : beat(small, `group:${id}`, "aim", 1, `Going to ${String(small.at ?? "the group").replace("_", " ")}`),
    ],
  };
}

function planReset(state, op) {
  const made = checked(op.state);
  if (!made.ok) return refusal(made.why);
  const next = made.state;
  const changed = differing(state, next);
  return {
    ok: true,
    said: `Put the board back: ${plural(next.order.length, "item")}.`,
    warnings: [],
    changed,
    beats: [beat({ op: "reset", state: next }, placeOf(changed, state, next), "move", 1, "Putting the board back")],
  };
}

/**
 * Plans ink: a line by its points, a ring round a thing, a word beside a line, or a rubbing-out. Who draws
 * is read from how the change is made and written into each beat's op, where `reduce` finds it: a `by` that
 * arrives in an op is not read.
 *
 * A ring and a word are drawn along their length, so each is an `aim` beat (the thing is there, with
 * nothing of it drawn) and then `trace` beats, each with that much more drawn. A beat's op is planned
 * afresh by whichever model plays it, so an op with `upto` is taken as one such part by itself: it makes the
 * thing with that much drawn, or sets how much of it is drawn, and answers the one beat. An op with no
 * `upto` is the whole: it makes whole a thing of its id that is part drawn, and otherwise answers every beat.
 *
 * @param {object} state @param {Op} op
 * @param {{by?: Actor}} [how]
 * @returns {OpResult}
 */
function planInk(state, op, how = {}) {
  const had = state.ink ?? [];
  const by = how.by === "user" ? "user" : "persona";
  /** Asked for what is so already: answered in plain words, with nothing to play. */
  const so = (said) => ({ ok: true, said, warnings: [], changed: [], beats: [] });
  const full = () => refusal(`The board holds at most ${INK.most} things in ink. Rub some out first.`);
  const free = (id) => ITEM_ID.test(id) && id !== "all" && id !== "ink" && !itemOf(state, id) && !groupOf(state, id) && !inkOf(state, id);
  const taken = (id) => refusal(`${short(id)} is on the board already: give the ink an id of its own.`);

  if (op.remove === true) {
    const asked = Array.isArray(op.ids) ? op.ids.filter((id) => typeof id === "string").map((id) => id.trim()).filter(Boolean) : [];
    if (!asked.length) return refusal("Say which ink to rub out: its ids, or all for every thing in ink.");
    if (!had.length) return so("Nothing is drawn on the board.");
    const named = asked.includes("all") ? had.map((entry) => entry.id) : asked;
    const missing = named.find((id) => !inkOf(state, id));
    if (missing !== undefined) return refusal(`No ink ${short(missing)} on the board.`, `Ink: ${listIds(had.map((entry) => entry.id))}.`);
    // What is about a line that goes, goes with it in the same step.
    const left = new Set((swept(withInk(state, had.filter((entry) => !named.includes(entry.id)))).ink ?? []).map((entry) => entry.id));
    const ids = had.map((entry) => entry.id).filter((id) => !left.has(id));
    const said = left.size ? `Rubbed out ${listIds(ids)}.` : `Rubbed out all the ink: ${plural(ids.length, "thing")}.`;
    return { ok: true, said, warnings: [], changed: ids, beats: [beat({ op: "ink", ids, remove: true }, ids[0], "remove", 1, "Rubbing out ink")] };
  }

  if (op.points !== undefined) {
    if (by !== "user") return refusal("A line by its points is the user's own: ring a thing or word a line instead.");
    const warnings = [];
    let points = parse(typeof op.points === "string" ? op.points.trim() : op.points);
    if (!points.length) return refusal("A line of ink needs points.");
    if (op.color !== undefined && !INKS.includes(op.color)) return refusal(`"${short(op.color)}" is not an ink the board has.`, `Use one of: ${INKS.join(", ")}.`);
    if (points.length > INK.points) {
      points = thin(points);
      warnings.push(`The line was thinned to ${plural(points.length, "point")}.`);
    }
    if (had.length >= INK.most) return full();
    // The model numbers a line. A beat's line has its number already, and is made under it.
    const id = typeof op.id === "string" ? op.id : inkName(state, "ink");
    if (!free(id)) return taken(id);
    return { ok: true, said: `Drew ${id}.`, warnings, changed: [id], beats: [beat({ op: "ink", id, by, points: spell(points), color: op.color ?? "none" }, id, "draw", 1, "Drawing a line")] };
  }

  const ring = typeof op.round === "string";
  if (!ring && typeof op.beside !== "string") return refusal("Ink is a line by its points, a ring round a thing, or a word beside a line.");
  const about = String(ring ? op.round : op.beside).trim();
  const text = ring ? "" : worded(op.text);
  if (ring) {
    const item = itemOf(state, about);
    if (item ? isArrow(item) : inkOf(state, about) && !lineOf(state, about)) return refusal(`${short(about)} cannot be ringed: ring an item or a line of ink.`);
    if (!item && !lineOf(state, about)) return refusal(`No item or ink ${short(about)} on the board to ring.`, whatIsThere(state));
  } else {
    if (!lineOf(state, about)) return refusal(`A word goes beside a line of ink, and ${short(about)} is not one.`);
    if (!text) return refusal("A word in ink needs text.");
    if (text.length > INK.word) return refusal(`A word in ink is at most ${INK.word} characters.`);
  }

  const part = isPart(op.upto);
  /** The same thing: by the same maker, round the same thing, or the same word beside the same line. */
  const same = (entry) => entry.by === by && (ring ? entry.round === about : entry.beside === about && entry.text === text);
  let id = typeof op.id === "string" ? op.id : "";
  let there = inkOf(state, id);
  let named = false;
  // An id that something else holds, the thing the ink is about among them, is no refusal: the model names
  // the ink. A part's id is settled: it is never changed.
  if (there ? !same(there) : !free(id)) {
    if (part) return taken(id);
    id = inkName(state, ring ? "ring" : "word");
    there = null;
    named = true;
  }
  const entry = ring ? { id, by, round: about } : { id, by, text, beside: about };
  const going = `Going to ${short(about)}`;
  const label = ring ? `Drawing a ring round ${short(about)}` : `Writing ${clip(text, 24)}`;
  const already = ring ? `${short(about)} has your ring round it already: nothing drawn.` : `${short(about)} has "${clip(text, 12)}" beside it already: nothing drawn.`;
  const one = (step) => ({ ok: true, said: `Drew ${id}.`, warnings: [], changed: [id], beats: [step] });
  const traced = (upto) => beat({ op: "ink", ...entry, ...(upto === undefined ? {} : { upto }) }, id, "trace", 1, label);
  const aimed = () => beat({ op: "ink", ...entry, upto: 0 }, id, "aim", 3, going);

  if (there) {
    // Whole already, or drawn exactly so far: nothing to play.
    if (there.upto === undefined || (part && there.upto === op.upto)) return so(already);
    return one(traced(part ? op.upto : undefined));
  }
  if (!part && had.some((other) => other.upto === undefined && same(other))) return so(already);
  if (had.length >= INK.most) return full();
  if (part) return one(op.upto === 0 ? aimed() : traced(op.upto));
  // A ring is drawn in twelve parts, a word in one a letter, no fewer than three and no more than twelve.
  const parts = ring ? 12 : clamp(text.length, 3, 12);
  const beats = [aimed()];
  for (let n = 1; n < parts; n += 1) beats.push(traced(n / parts));
  beats.push(traced());
  const what = ring ? `Drew a ring round ${short(about)}` : `Wrote "${clip(text, 20)}" beside ${short(about)}`;
  return { ok: true, said: named ? `${what}: it is ${id}.` : `${what}.`, warnings: [], changed: [id], beats };
}

function plan(state, op, how) {
  if (!op || typeof op !== "object") return refusal("A change is an object with an op.");
  if (op.op === "put") return planPut(state, op, how);
  if (op.op === "arrange") return planArrange(state, op);
  if (op.op === "change") return planChange(state, op, how);
  if (op.op === "group") return planGroup(state, op);
  if (op.op === "reset") return planReset(state, op);
  if (op.op === "ink") return planInk(state, op, how);
  return refusal(`The board has no "${short(op.op)}" change.`, "It takes: arrange, put, change, ink.");
}

// ---- the board as text ---------------------------------------------------------

function itemLine(state, id, cut, joins) {
  const item = itemOf(state, id);
  const color = item.color && item.color !== "none" ? ` ${item.color}` : "";
  if (isArrow(item)) return `${id} arrow${color}: ${item.from} -> ${item.to}${item.text ? ` "${clip(oneLine(item.text), cut)}"` : ""}`;
  const to = joins && joins.get(id) ? ` -> ${joins.get(id).join(", ")}` : "";
  return `${id} ${item.kind}${color} (${item.x},${item.y} ${item.w}x${item.h}): ${clip(oneLine(item.text), cut)}${to}`;
}

function headLine(state, selection) {
  const groups = Object.entries(state.groups).map(([id, entry]) => {
    /** @type {Map<string, number>} */
    const kinds = new Map();
    for (const member of membersOf(state, id)) {
      const item = itemOf(state, member);
      const name = item.strong ? "heading" : item.kind;
      kinds.set(name, (kinds.get(name) ?? 0) + 1);
    }
    const made = [...kinds.entries()].map(([kind, n]) => `${n} ${kind}${kind === "arrow" || kind === "heading" ? (n === 1 ? "" : "s") : ""}`).join(" + ");
    return `${id}${entry.title ? ` "${clip(entry.title, 24)}"` : ""} (${made}${entry.at ? `, ${entry.at}` : ""})`;
  });
  const loose = state.order.filter((id) => !itemOf(state, id).group);
  const parts = [`board · ${plural(state.order.length, "item")}`];
  if (groups.length) parts.push(`groups: ${groups.join(", ")}`);
  if (loose.length) parts.push(`loose: ${listIds(loose, 8)}`);
  if (selection) parts.push(`the user has ${selection} selected`);
  return parts.join(" · ");
}

/** The ids a ref names, back to front, or null when it names nothing on the board. */
function resolve(state, ref) {
  if (ref === "all") return state.order;
  if (ref.startsWith("region:")) {
    const box = region(ref.slice(7));
    if (!box) return null;
    return state.order.filter((id) => {
      const item = itemOf(state, id);
      return !isArrow(item) && regionOf(item) === ref.slice(7);
    });
  }
  const name = ref.startsWith("group:") ? ref.slice(6) : ref;
  if (!ref.startsWith("group:") && itemOf(state, name)) return [name];
  if (groupOf(state, name)) return membersOf(state, name);
  return null;
}

/** A region of the board in words: "top left", "center". */
const partOf = (region) => String(region).replace(/_/g, " ");

/** A region of the board as it is said of a thing that lies there: "at the top left", "at the center". */
const where = (region) => `at the ${partOf(region)}`;

/** A thing by its kind alone: "a note", "an arrow". */
const byKind = (kind) => `${/^[aeiou]/.test(kind) ? "an" : "a"} ${kind}`;

/** What a line of ink is called where it is the thing another place is about: a ring, where it rings something. */
const drawnAs = (state, line) => (line.points !== undefined && does(state, line).what === "ring" ? "ring" : "line");

/**
 * An item as it is said to the person: by its kind's own word and what it says, and never by its id. One with
 * no words is told by its kind and where it is, an arrow by the two things it joins.
 *
 * @param {object} state @param {string} id
 * @param {number} most how much of its words is said
 * @returns {string} "the shape that says Trim travel", "the empty note at the top left"
 */
function itemAloud(state, id, most) {
  const item = itemOf(state, id);
  const text = clip(oneLine(item.text), most);
  if (isArrow(item)) {
    const joins = `from ${thingAloud(state, item.from)} to ${thingAloud(state, item.to)}`;
    return text ? `the arrow that says ${text}, ${joins}` : `the arrow ${joins}`;
  }
  if (!text) return `the empty ${CALLED[item.kind]} ${where(regionOf(item))}`;
  return item.kind === "image" ? `the picture that is to show ${text}` : `the ${CALLED[item.kind]} that says ${text}`;
}

/**
 * What a place on the board goes round, lies under, joins or stands beside, as it is said to the person: an
 * item by its kind and its words, a group's heading by what it says, a line of ink by whose it is and where it
 * lies, since a line has no words: as a ring, where it rings something.
 *
 * @param {object} state
 * @param {string} ref an item's id, a line of ink's, or `group:<id>` for a group's heading
 * @returns {string}
 */
function thingAloud(state, ref) {
  if (ref.startsWith("group:")) return `the heading ${clip(oneLine(groupOf(state, ref.slice(6))?.title ?? ""), TOLD.says)}`.trimEnd();
  if (itemOf(state, ref)) return itemAloud(state, ref, TOLD.says);
  const line = inkOf(state, ref);
  const span = line ? inkBox(state, line) : null;
  if (!line || !span) return "something that is gone";
  // A line that comes back round a thing is a ring, here as where it is the place marked.
  return `${line.by === "user" ? "your" : "my"} ${drawnAs(state, line)} ${where(regionOf(span))}`;
}

/** How many items, by their kind's own word where they are of one kind: "3 shapes", and "3 items" of several kinds. */
function howMany(items) {
  const kinds = new Set(items.map((item) => CALLED[item.kind]));
  return plural(items.length, kinds.size === 1 ? [...kinds][0] : "item");
}

/**
 * Items that arrows join one to the next, every one of them, from the one no arrow among them comes to: a
 * flow, or a stretch of one. Null where they are no such run.
 *
 * @param {object} state @param {string[]} ids items that are no arrows
 * @returns {string[] | null}
 */
function alongArrows(state, ids) {
  const among = new Set(ids);
  /** @type {Map<string, string>} */
  const next = new Map();
  const reached = new Set();
  for (const id of state.order) {
    const arrow = itemOf(state, id);
    if (!isArrow(arrow) || !among.has(arrow.from) || !among.has(arrow.to)) continue;
    // A fork or a join is no run from a first item to a last.
    if (next.has(arrow.from) || reached.has(arrow.to)) return null;
    next.set(arrow.from, arrow.to);
    reached.add(arrow.to);
  }
  if (ids.length < 2 || next.size !== ids.length - 1) return null;
  const run = [];
  for (let at = ids.find((id) => !reached.has(id)); at !== undefined && run.length < ids.length; at = next.get(at)) run.push(at);
  return new Set(run).size === ids.length ? run : null;
}

/**
 * Items in the order a person takes them in, for saying the first and the last of them. A flow goes by its
 * arrows, however its rows turn. Any others go as they lie on the board: in rows from the top, each from its
 * left, or, where they are all of one group that was laid out downwards, in columns from the left, each from
 * its top. An item is in a row with the item that begins it when its top lies above that one's middle. The
 * board's own order is back to front, and a hand that drags an item brings it in front: the first and the
 * last are not said by that.
 *
 * @param {object} state @param {string[]} ids items that are no arrows
 * @returns {string[]}
 */
function asRead(state, ids) {
  const joined = alongArrows(state, ids);
  if (joined) return joined;
  const at = (id) => itemOf(state, id);
  const groups = new Set(ids.map((id) => at(id).group));
  const down = groups.size === 1 && ["column", "columns"].includes(groupOf(state, [...groups][0])?.layout);
  // Rows are told apart by where an item's top is and how tall it is, columns by its left and how wide.
  const [across, along, size] = down ? ["x", "y", "w"] : ["y", "x", "h"];
  /** @type {string[][]} */
  const runs = [];
  for (const id of [...ids].sort((a, b) => at(a)[across] - at(b)[across] || at(a)[along] - at(b)[along])) {
    const run = runs[runs.length - 1];
    if (run && at(id)[across] < at(run[0])[across] + at(run[0])[size] / 2) run.push(id);
    else runs.push([id]);
  }
  return runs.flatMap((run) => run.sort((a, b) => at(a)[along] - at(b)[along]));
}

/**
 * Several things as they are said to the person: one, two, or more. More are counted and told by what the
 * first and the last say, where they are items that say something, and otherwise by the first and how many more.
 * Items are said in the order a person takes them in (`asRead`); with a heading among them, in the order they
 * were read.
 */
function thingsAloud(state, refs) {
  const things = refs.every((ref) => itemOf(state, ref)) ? asRead(state, refs) : refs;
  if (things.length <= 2) return things.map((ref) => thingAloud(state, ref)).join(" and ") || "nothing";
  const items = things.map((ref) => itemOf(state, ref));
  const [first, last] = [items[0], items[items.length - 1]].map((item) => (item ? clip(oneLine(item.text), TOLD.says) : ""));
  if (items.every(Boolean) && first && last) return `${howMany(items)}, from ${first} to ${last}`;
  return `${thingAloud(state, things[0])} and ${things.length - 1} more`;
}

/**
 * A thing in ink as it is said to the person: ink of hers is "my" ink and ink of theirs "your" ink, and what
 * it goes round, lies under, joins or stands beside is told by what that thing is, never by its id.
 *
 * @param {object} state @param {Ink} entry
 * @returns {string} "my ring round the shape that says Send the agenda", "your line at the top left"
 */
function inkAloud(state, entry) {
  const whose = entry.by === "user" ? "your" : "my";
  if (entry.round !== undefined) return `${whose} ring round ${thingAloud(state, entry.round)}`;
  if (entry.points === undefined) return `${whose} word that says ${entry.text}, beside ${thingAloud(state, entry.beside)}`;
  const reading = does(state, entry);
  if (reading.what === "ring") return `${whose} ring round ${thingsAloud(state, reading.refs)}`;
  if (reading.what === "under") return `${whose} line under ${thingsAloud(state, reading.refs)}`;
  if (reading.what === "from") return `${whose} line from ${thingAloud(state, reading.refs[0])} to ${thingAloud(state, reading.refs[1])}`;
  return `${whose} line ${where(reading.region)}`;
}

/**
 * A group as it is said to the person: by its heading, and with none by what its items say, or where it lies.
 * Its items are counted by their kind's own word where they are of one kind.
 *
 * @param {object} state @param {string} id
 * @returns {string} "the group headed Ideas, 2 notes", "the group of 3 shapes, from Book the venue to Trim travel"
 */
function groupAloud(state, id) {
  // Its items as a person takes them in, so that the first and the last told are the first and the last they see.
  const members = asRead(state, membersOf(state, id).filter((member) => !isArrow(itemOf(state, member)))).map((member) => itemOf(state, member));
  const held = howMany(members);
  const title = oneLine(groupOf(state, id).title ?? "");
  if (title) return `the group headed ${title}, ${held}`;
  const say = members.map((item) => clip(oneLine(item.text), TOLD.says)).filter(Boolean);
  if (say.length > 1) return `the group of ${held}, from ${say[0]} to ${say[say.length - 1]}`;
  if (say.length === 1) return `the group of ${held}, ${members.length === 1 ? "which" : "one of which"} says ${say[0]}`;
  const span = groupOf(state, id).box ?? bounds(members);
  return span ? `the group of ${held} ${where(regionOf(span))}` : `the group of ${held}`;
}

/**
 * What a place goes round, lies under, joins or stands beside, within the few words for the person: a thing
 * by its own words alone, which give way where the room is short, one with no words by its kind, and a line
 * of ink by whose it is. The few words are the page's, so what is the persona's is "her".
 *
 * @param {object} state
 * @param {string} ref an item's id, a line of ink's, or `group:<id>` for a group's heading
 * @returns {string | import("../few.js").Own}
 */
function thingFew(state, ref) {
  if (ref.startsWith("group:")) {
    const title = oneLine(groupOf(state, ref.slice(6))?.title ?? "");
    return title ? own(title) : "a heading";
  }
  const item = itemOf(state, ref);
  if (item) return oneLine(item.text) ? own(oneLine(item.text)) : byKind(CALLED[item.kind]);
  const line = inkOf(state, ref);
  return line ? `${line.by === "user" ? "your" : "her"} ${drawnAs(state, line)}` : "something gone";
}

/**
 * The things a line of ink rings, lies under or joins, within the few words: one by itself (`thingFew`), and
 * several counted by their kind's own word, since the room has none for what each says.
 *
 * @param {object} state @param {string[]} refs
 * @returns {string | import("../few.js").Own} "3 shapes", and "3 things" with a heading among them
 */
function thingsFew(state, refs) {
  if (refs.length === 1) return thingFew(state, refs[0]);
  const items = refs.map((ref) => itemOf(state, ref));
  return items.every(Boolean) ? howMany(items) : plural(refs.length, "thing");
}

/**
 * An arrow within the few words: by what it says, and one that says nothing by the two things it joins, or by
 * how many where neither says anything.
 *
 * @param {object} state @param {object} arrow
 * @returns {import("../few.js").Phrase} "arrow: then", "arrow: Book th… to Send the…", "arrow between 2 notes"
 */
function arrowFew(state, arrow) {
  const text = oneLine(arrow.text);
  if (text) return ["arrow: ", own(text)];
  const ends = [arrow.from, arrow.to].map((id) => itemOf(state, id));
  if (ends.every((end) => end && !oneLine(end.text))) return [`arrow between ${howMany(ends)}`];
  return ["arrow: ", thingFew(state, arrow.from), " to ", thingFew(state, arrow.to)];
}

/**
 * A thing in ink within the few words: whose it is, what it is, and what it goes round, lies under or joins,
 * or where it lies. A line by hand that joins two things has room only for how many they are.
 *
 * @param {object} state @param {Ink} entry
 * @returns {import("../few.js").Phrase} "her ring round Send the age…", "your line under 3 shapes", "your line at the top right"
 */
function inkFew(state, entry) {
  const whose = entry.by === "user" ? "your" : "her";
  if (entry.round !== undefined) return [`${whose} ring round `, thingFew(state, entry.round)];
  if (entry.points === undefined) return [`${whose} word: `, own(entry.text)];
  const reading = does(state, entry);
  if (reading.what === "ring") return [`${whose} ring round `, thingsFew(state, reading.refs)];
  if (reading.what === "under") return [`${whose} line under `, thingsFew(state, reading.refs)];
  if (reading.what === "from") return [`${whose} line between `, thingsFew(state, reading.refs)];
  // Where it lies is said as it is said aloud. One part of the board has a name a character too long for a
  // line of the person's: there it follows a comma, as where an empty thing lies does.
  const lies = `${whose} line ${where(reading.region)}`;
  return [lies.length <= TOLD.short ? lies : `${whose} line, ${partOf(reading.region)}`];
}

/**
 * One place of the board in words, for a mark the person made on it: an item by what it is and what it says,
 * a group by its heading and how many items it holds, a thing in ink by whose it is and what it is about. The
 * words for the persona (`said`) name each thing by its id, and ink of hers is "your" ink there; they never
 * say "line" before a figure, which the mask reads as a number to call. `aloud` is the place as she says it
 * to the person, and `short` as the page shows it to them: no id in either, what a place is about told by
 * that thing's own words, hers "my" aloud and "her" on the page.
 *
 * @param {object} state @param {Ref} ref
 * @returns {{said: string, short: import("../few.js").Phrase, name: import("../few.js").Phrase, aloud: string} | null}
 *   null for a ref that names nothing on the board now; `short` is the few words before they are fitted, and
 *   `name` the place by itself, for where two places share them: a thing by its own words alone or by its
 *   kind, an arrow as that, since what one says labels a joint, and ink by whose it is
 */
function placeTold(state, ref) {
  const name = ref.startsWith("group:") ? ref.slice(6) : ref;
  const item = ref.startsWith("group:") ? undefined : itemOf(state, name);
  if (item) {
    const text = oneLine(item.text);
    const aloud = itemAloud(state, name, TOLD.own);
    if (isArrow(item)) return { said: `the arrow ${name} on the board, from ${item.from} to ${item.to}${text ? `, which says ${text}` : ""}`, short: arrowFew(state, item), name: [byKind(CALLED.arrow)], aloud };
    const holds = item.kind === "image" ? `which is to show ${text}` : `which says ${text}`;
    // The colon stands for "that says"; a thing that says nothing is told by its kind and where it lies.
    const short = text ? [`${CALLED[item.kind]}: `, own(text)] : [`empty ${CALLED[item.kind]}, ${partOf(regionOf(item))}`];
    return { said: `the ${CALLED[item.kind]} ${name} on the board, ${text ? holds : "which is empty"}`, short, name: [thingFew(state, name)], aloud };
  }
  const entry = ref.startsWith("group:") ? null : inkOf(state, name);
  if (entry) {
    const [whose, their] = entry.by === "user" ? ["the user's own", "your"] : ["your", "her"];
    const aloud = inkAloud(state, entry);
    const short = inkFew(state, entry);
    if (entry.round !== undefined) return { said: `${whose} ring ${name} on the board, round ${entry.round}`, short, name: [`${their} ring`], aloud };
    if (entry.points === undefined) return { said: `${whose} word ${name} on the board, ${entry.text}, beside ${entry.beside}`, short, name: [`${their} word`], aloud };
    return { said: `${whose} ink ${name} on the board, drawn ${about(state, entry)}`, short, name: [`${their} ${drawnAs(state, entry)}`], aloud };
  }
  const group = groupOf(state, name);
  if (!group) return null;
  const members = membersOf(state, name).map((id) => itemOf(state, id)).filter((member) => !isArrow(member));
  const title = oneLine(group.title ?? "");
  // The colon stands for "headed"; a group with no heading is told by how many it holds, of what kind.
  const short = title ? ["group: ", own(title)] : [`group of ${howMany(members)}`];
  return { said: `the group ${name} on the board, ${group.title ? `"${oneLine(group.title)}", ` : ""}${plural(members.length, "item")}`, short, name: [title ? own(title) : "a group"], aloud: groupAloud(state, name) };
}

/** The items in reading order: each group's together, then the loose ones. */
function listed(state) {
  const groups = Object.keys(state.groups);
  return [...groups.flatMap((id) => membersOf(state, id)), ...state.order.filter((id) => !itemOf(state, id).group || !groupOf(state, itemOf(state, id).group))];
}

// ---- the model -------------------------------------------------------------------

/**
 * A fresh, empty board.
 *
 * @returns {Instrument}
 */
export function createBoard() {
  let state = blank();
  /** @type {string | null} */
  let selected = null;
  /** Earlier states, oldest first, each with who changed it and what was said. */
  /** @type {Array<{state: object, by: Actor, batch: string, said: string, more: number}>} */
  let past = [];
  /** @type {Array<{state: object, by: Actor, batch: string, said: string, more: number}>} */
  let future = [];
  let made = 0;
  /** @type {Set<(event: {by: Actor, batch: string, changed: Ref[]}) => void>} */
  const listeners = new Set();

  const tell = (by, batch, changed) => {
    if (selected && !resolve(state, selected)) selected = null;
    for (const listener of [...listeners]) listener({ by, batch, changed });
  };

  /**
   * The items as text, within `max` characters: the head line, then a line an item. An outline gives up
   * words, then items, and says how to read the rest.
   *
   * @param {{detail?: "outline" | "full", target?: Ref}} how
   * @param {number} max
   * @returns {string}
   */
  function outline(how, max) {
    if (!state.order.length && !state.ink) return EMPTY;
    const full = how.detail === "full";
    const head = clip(headLine(state, selected), Math.max(80, Math.floor(max / 2)));
    let ids = listed(state);
    if (how.target) {
      const named = resolve(state, how.target);
      if (!named) return clip(`${head}\nNo item or group ${short(how.target)} on the board.`, max);
      if (!named.length) return clip(`${head}\nNothing in ${short(how.target)}.`, max);
      ids = named;
    }
    // An outline folds a group's own plain arrows into the line of the item they leave.
    /** @type {Map<string, string[]>} */
    const joins = new Map();
    if (!full) {
      const folded = new Set();
      for (const id of ids) {
        const item = itemOf(state, id);
        if (!isArrow(item) || item.text || !item.group || itemOf(state, item.from).group !== item.group || !ids.includes(item.from)) continue;
        joins.set(item.from, [...(joins.get(item.from) ?? []), item.to]);
        folded.add(id);
      }
      ids = ids.filter((id) => !folded.has(id));
    }
    const lead = full ? `${head}\nfull:` : head;
    // A board with ink and no item has no line of items to give.
    if (!ids.length) return clip(lead, max);
    let lines = [];
    for (const cut of full ? [LIMITS.text] : [60, 28, 14]) {
      lines = ids.map((id) => itemLine(state, id, cut, joins));
      const text = `${lead}\n${lines.join("\n")}`;
      if (text.length <= max) return text;
    }
    const groups = Object.keys(state.groups);
    const tail = (left) => `… ${plural(left, "more item")} not shown${groups.length ? `: read one group at a time (${clip(groups.join(", "), 120)})` : ""}.`;
    let text = lead;
    let shown = 0;
    for (const line of lines) {
      if (text.length + line.length + 1 + tail(lines.length - shown).length + 1 > max) break;
      text += `\n${line}`;
      shown += 1;
    }
    return clip(`${text}\n${tail(lines.length - shown)}`, max);
  }

  /** @type {Instrument} */
  const board = {
    id: "board",

    state: () => state,

    /**
     * The board's places: each thing a person or a call sets, under a name of its own. Each field of each
     * item (its words, its colour, where it is, how large) and of each group, and each thing in ink whole:
     * whose it is and what it is, in one plain value. Which item lies in front of which is not a place: an
     * item added or lifted goes to the front, whoever touched the others. Nor is how much of a thing in ink
     * is drawn.
     *
     * @returns {Record<string, string | number | boolean>}
     */
    places() {
      /** @type {Record<string, string | number | boolean>} */
      const found = {};
      for (const id of state.order) {
        for (const [field, value] of Object.entries(itemOf(state, id))) found[`item:${id}.${field}`] = value;
      }
      for (const [id, entry] of Object.entries(state.groups)) {
        for (const [field, value] of Object.entries(entry)) found[`group:${id}.${field}`] = field === "box" ? [value.x, value.y, value.w, value.h].join(" ") : value;
      }
      for (const entry of state.ink ?? []) {
        found[`ink:${entry.id}`] =
          entry.points !== undefined ? `${entry.by} ${entry.color} ${entry.points}` : entry.round !== undefined ? `${entry.by} round ${entry.round}` : `${entry.by} beside ${entry.beside} ${entry.text}`;
      }
      return found;
    },

    /**
     * A place in a worker's words: the item, group or ink by its id, as the tools take it.
     * @param {string} place a name from `places`
     * @returns {string}
     */
    named(place) {
      if (place.startsWith("ink:")) return `the ink ${place.slice(4)}`;
      const group = place.startsWith("group:");
      const rest = place.slice(group ? 6 : 5);
      const dot = rest.lastIndexOf(".");
      const id = dot < 0 ? rest : rest.slice(0, dot);
      const field = dot < 0 ? "" : rest.slice(dot + 1);
      if (group) return `the group ${id}`;
      if (["x", "y", "w", "h"].includes(field)) return `where ${id} is, or its size`;
      return field ? `${id}'s ${field}` : id;
    },

    apply(op, how = {}) {
      let result;
      try {
        result = plan(state, op, how);
        if (!result.ok || !result.beats.length) return result;
        let next = state;
        for (const step of result.beats) next = reduce(next, step.op);
        const by = how.by ?? "persona";
        const batch = how.batch ?? `#${(made += 1)}`;
        const newest = past[past.length - 1];
        if (newest && newest.batch === batch && newest.by === by) newest.more += 1;
        else past = [...past, { state, by, batch, said: result.said, more: 0 }].slice(-LIMITS.steps);
        future = [];
        state = freeze(next);
        tell(by, batch, result.changed);
        return result;
      } catch (error) {
        return refusal("The board could not make that change.", error instanceof Error ? error.message : String(error));
      }
    },

    snapshot(how = {}) {
      const max = how.max ?? 6000;
      if (!state.ink) return outline(how, max);
      const head = clip(headLine(state, selected), Math.max(80, Math.floor(max / 2)));
      // Ink is read by name: all of it, each thing a line, or one thing.
      if (how.target === "ink") return clip(`${head}\n${inkPart(state, max - head.length - 1, { every: true })}`, max);
      const one = how.target ? inkOf(state, how.target) : null;
      if (one) return clip(`${head}\n${told(state, one)}`, max);
      if (how.target) return outline(how, max);
      // The items are fitted first, in the room the ink's count leaves them: no item's line is given up for a
      // line of ink. The rest of the ink's part has what room is then left, and its share at the most.
      const items = outline(how, max - `ink: ${tally(state)}`.length - 1);
      return `${items}\n${inkPart(state, Math.min(Math.floor(max * INK.share), max - items.length - 1))}`;
    },

    brief(max = 300) {
      const ink = state.ink ? ` Ink: ${tally(state)}.` : "";
      if (!state.order.length) return ink ? clip(`Board: no items.${ink}`, max) : "Board: empty.";
      const groups = Object.entries(state.groups).map(([id, entry]) => `${id}${entry.title ? ` "${clip(entry.title, 20)}"` : ""} (${membersOf(state, id).length})`);
      const loose = state.order.filter((id) => !itemOf(state, id).group).length;
      const parts = [`Board: ${plural(state.order.length, "item")}.`];
      if (groups.length) parts.push(`Groups: ${groups.join(", ")}${loose ? `; ${loose} loose` : ""}.`);
      let text = parts.join(" ");
      const item = selected ? itemOf(state, selected) : null;
      const pick = selected ? ` The user has ${selected} selected${item && item.text ? ` ("${clip(oneLine(item.text), 40)}")` : ""}.` : "";
      if (pick || ink) text = clip(text, Math.max(40, max - pick.length - ink.length)) + pick + ink;
      return clip(text, max);
    },

    /**
     * A place in words, for a mark the person made on it with the vanishing pen. The board's tools take an
     * item, a group and a thing in ink by the ref itself, so there are no fields to name. Two places of one
     * mark (a line drawn from one thing to another) are told together. Every place of the board has words
     * for the person too: `aloud` as the persona says it, and the few words the page shows, fitted to their
     * room. Only `said` names a thing by its id, which only a tool says.
     */
    tell(ref, how = {}) {
      const max = Number.isFinite(how.max) && how.max > 0 ? Math.floor(how.max) : TOLD.said;
      const first = typeof ref === "string" ? placeTold(state, ref) : null;
      if (!first) return null;
      const second = typeof how.also === "string" && how.also !== ref ? placeTold(state, how.also) : null;
      if (!second) return { said: clip(first.said, max), short: fitted(first.short, TOLD.short), aloud: clip(first.aloud, max) };
      // Two places have the few words between them: each by its name alone, and the two share the room.
      return { said: clip(`${first.said}; and ${second.said}`, max), short: fitted([...first.name, " and ", ...second.name], TOLD.short), aloud: clip(`${first.aloud}; and ${second.aloud}`, max) };
    },

    words() {
      const texts = [...Object.values(state.items).map((item) => item.text), ...Object.values(state.groups).map((entry) => entry.title), ...(state.ink ?? []).map((entry) => entry.text ?? "")];
      const words = new Set();
      for (const text of texts) {
        for (const word of String(text).toLowerCase().split(/[^\p{L}\p{N}']+/u)) if (word) words.add(word);
      }
      return [...words];
    },

    selection: () => selected,

    select(ref) {
      selected = typeof ref === "string" && !ref.startsWith("region:") && ref !== "all" && resolve(state, ref) ? ref : null;
    },

    undo(steps = 1, how = {}) {
      const by = how.by ?? "persona";
      if (!past.length) return refusal("Nothing to undo on the board.");
      const before = state;
      const undone = [];
      /** @type {{by: Actor, batch: string}[]} */
      const requests = [];
      const warnings = [];
      for (let left = Math.max(1, Math.floor(steps) || 1); left > 0 && past.length; left -= 1) {
        const newest = past[past.length - 1];
        if (by === "persona" && newest.by === "user") {
          if (undone.length) {
            warnings.push("Stopped at a change the user made by hand: ask before undoing it.");
            break;
          }
          // Her own ink she can still take off, by name: her newest five.
          const hers = (state.ink ?? []).filter((entry) => entry.by === "persona").slice(-5).map((entry) => entry.id);
          return refusal("The user changed this by hand after you. Ask before undoing their edit.", hers.length ? `To take off your own ink, rub it out by its id: ${hers.join(", ")}.` : "");
        }
        past = past.slice(0, -1);
        future = [...future, { ...newest, state, tookBack: by === "user" ? "user" : "persona" }];
        state = newest.state;
        undone.push(newest.more ? `${newest.said} (and ${newest.more} more)` : newest.said);
        requests.push({ by: newest.by, batch: newest.batch });
      }
      state = counted(before, state);
      const changed = differing(before, state);
      tell(by, "undo", changed);
      return {
        ok: true,
        said: `Undid ${plural(undone.length, "request")}: ${undone.map((said) => `"${clip(said, 80)}"`).join(", ")}.`,
        steps: undone.length,
        requests,
        warnings,
        changed,
        beats: [beat({ op: "reset", state }, placeOf(changed, before, state), "move", 1, "Undoing")],
      };
    },

    redo(steps = 1, how = {}) {
      const by = how.by ?? "persona";
      if (!future.length) return refusal("Nothing to put back on the board.");
      // What the person took back by hand is theirs to put back.
      const theirs = () => by === "persona" && future[future.length - 1].tookBack === "user";
      if (theirs()) return refusal("The user took that back by hand. Ask before putting it back.");
      const before = state;
      const redone = [];
      const warnings = [];
      for (let left = Math.max(1, Math.floor(steps) || 1); left > 0 && future.length; left -= 1) {
        if (theirs()) {
          warnings.push("Stopped at what the user took back by hand: ask before putting it back.");
          break;
        }
        const { tookBack: _who, ...next } = future[future.length - 1];
        future = future.slice(0, -1);
        past = [...past, { ...next, state }];
        state = next.state;
        redone.push(next.more ? `${next.said} (and ${next.more} more)` : next.said);
      }
      state = counted(before, state);
      const changed = differing(before, state);
      tell("persona", "redo", changed);
      return {
        ok: true,
        said: `Put back ${plural(redone.length, "request")}: ${redone.map((said) => `"${clip(said, 80)}"`).join(", ")}.`,
        steps: redone.length,
        warnings,
        changed,
        beats: [beat({ op: "reset", state }, placeOf(changed, before, state), "move", 1, "Putting back")],
      };
    },

    serialize: () => JSON.stringify(canonical(state)),

    restore(text) {
      let raw;
      try {
        raw = JSON.parse(text);
      } catch {
        return refusal("That is not a saved board: it is not JSON.");
      }
      const made = checked(raw);
      if (!made.ok) return refusal(made.why);
      const before = state;
      state = freeze(made.state);
      past = [];
      future = [];
      const changed = differing(before, state);
      tell("persona", "restore", changed);
      return { ok: true, said: `Restored the board: ${plural(state.order.length, "item")}.`, warnings: [], changed, beats: [] };
    },

    on(type, fn) {
      if (type !== "change") return () => {};
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
  return board;
}
