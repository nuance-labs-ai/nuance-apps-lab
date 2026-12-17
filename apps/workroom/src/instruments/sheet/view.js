/**
 * The sheet on the canvas: a grid that draws a model and keeps it drawn, lights
 * what the persona is touching, and lets the person edit by hand when the
 * stage is flat. The only file of the sheet that touches the DOM.
 *
 * Rows are one height and columns have known widths, so a place's box is
 * arithmetic on the model, not a measurement of the page: it stays right while
 * the canvas is turned in depth.
 */

import "./sheet.css";
import { onTwice } from "../twice.js";
import { colName, numeric } from "./formulas.js";
import { LIMITS, axisNumber, cellName, chartData, display, readRef, sayNumber, spellRef, usedBox } from "./model.js";

/** @typedef {import("../contract.js").Beat} Beat */
/** @typedef {import("../contract.js").Hand} Hand */
/** @typedef {import("../contract.js").Instrument} Instrument */
/** @typedef {import("../contract.js").InstrumentView} InstrumentView */
/** @typedef {{c1: number, r1: number, c2: number, r2: number, whole?: "cols" | "rows" | null}} Box */

const SVG = "http://www.w3.org/2000/svg";
/** How long her touch stays lit after she lets go, and how long a formula shows as written, in milliseconds. */
const LINGER = 1400;
const FORMULA = 200;
/** A chart is drawn in when its beat plays; the mark that says so is kept this long, for a beat that arrives before the chart. */
const FRESH = 2000;
/** The most series, and the most slices, a chart draws: one for each colour a chart has. */
const SERIES = 8;
const SLICES = 8;
/** How many empty cells a long text may run on into, and the room a cell keeps either side of its text. */
const SPILL = 8;
const INSET = 8;

const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const draw = (tag, attrs = {}) => {
  const node = document.createElementNS(SVG, tag);
  for (const key of Object.keys(attrs)) node.setAttribute(key, String(attrs[key]));
  return node;
};
const still = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const one = (box) => box.c1 === box.c2 && box.r1 === box.r2 && !box.whole;

// ---- charts --------------------------------------------------------------------

/** A round number at or above `v`, for the top of an axis. */
function ceiling(v) {
  if (!(v > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(v));
  const lead = v / power;
  return (lead <= 1 ? 1 : lead <= 2 ? 2 : lead <= 2.5 ? 2.5 : lead <= 5 ? 5 : 10) * power;
}

const clipText = (text, chars) => (text.length > chars ? `${text.slice(0, Math.max(1, chars - 1))}…` : text);

/** Bars or lines over a shared axis. */
function plot(svg, kind, data, width, height) {
  const series = data.series.slice(0, SERIES);
  const all = [];
  for (const s of series) for (const v of s.values) if (v !== null) all.push(v);
  const top = ceiling(Math.max(0, ...all));
  const bottom = Math.min(0, ...all) < 0 ? -ceiling(-Math.min(0, ...all)) : 0;
  const area = { left: 44, right: width - 6, top: 10, bottom: height - 26 };
  const y = (v) => area.bottom - ((v - bottom) / (top - bottom)) * (area.bottom - area.top);
  const brief = axisNumber(Math.max(top, -bottom));
  for (let i = 0; i <= 4; i += 1) {
    const v = bottom + ((top - bottom) * i) / 4;
    svg.append(draw("line", { class: v === 0 ? "sheet-chart-base" : "sheet-chart-rule", x1: area.left, x2: area.right, y1: y(v), y2: y(v) }));
    const tick = draw("text", { class: "sheet-chart-tick", x: area.left - 6, y: y(v), "text-anchor": "end", "dominant-baseline": "middle" });
    tick.textContent = brief(v);
    svg.append(tick);
  }
  const n = Math.max(1, data.labels.length);
  const band = (area.right - area.left) / n;
  const every = Math.max(1, Math.ceil(44 / band));
  data.labels.forEach((label, i) => {
    if (i % every) return;
    const text = draw("text", { class: "sheet-chart-tick", x: area.left + band * (i + 0.5), y: height - 8, "text-anchor": "middle" });
    text.textContent = clipText(label, Math.max(3, Math.floor((band * every) / 7)));
    svg.append(text);
  });
  if (kind === "line") {
    series.forEach((s, si) => {
      const points = [];
      s.values.forEach((v, i) => {
        if (v !== null) points.push([area.left + band * (i + 0.5), y(v)]);
      });
      if (points.length > 1) svg.append(draw("polyline", { class: `sheet-chart-line sheet-series-${si}`, points: points.map((p) => p.join(",")).join(" "), pathLength: 1 }));
      for (const [px, py] of points) svg.append(draw("circle", { class: `sheet-chart-dot sheet-series-${si}`, cx: px, cy: py, r: 3 }));
    });
    return;
  }
  const group = band * 0.72;
  const bar = Math.min(44, group / Math.max(1, series.length));
  series.forEach((s, si) => {
    s.values.forEach((v, i) => {
      if (v === null) return;
      const x = area.left + band * (i + 0.5) - (bar * series.length) / 2 + bar * si;
      const from = y(Math.max(0, v));
      const to = y(Math.min(0, v));
      const box = { x: x + 0.5, y: from, width: Math.max(1, bar - 1), height: Math.max(1, to - from), rx: Math.min(2, bar / 4) };
      svg.append(draw("rect", { class: `sheet-chart-bar sheet-series-${si}`, ...box, style: `--sheet-i:${i}` }));
    });
  });
}

/** The first series as slices of a round. Answers the slices drawn, for the legend. */
function pie(svg, data, width, height) {
  const values = data.series.length ? data.series[0].values : [];
  let slices = [];
  values.forEach((v, i) => {
    if (v !== null && v > 0) slices.push({ label: data.labels[i] || String(i + 1), value: v });
  });
  if (slices.length > SLICES) {
    const rest = slices.slice(SLICES - 1).reduce((sum, s) => sum + s.value, 0);
    slices = slices.slice(0, SLICES - 1).concat([{ label: "Other", value: rest }]);
  }
  const total = slices.reduce((sum, s) => sum + s.value, 0);
  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.min(width, height) / 2 - 8;
  const round = draw("g", { class: "sheet-chart-round" });
  let turn = -Math.PI / 2;
  slices.forEach((slice, i) => {
    const sweep = (slice.value / total) * Math.PI * 2;
    slice.share = slice.value / total;
    if (slices.length === 1) {
      round.append(draw("circle", { class: `sheet-chart-slice sheet-series-${i % SERIES}`, cx, cy, r: radius }));
      return;
    }
    const x1 = cx + radius * Math.cos(turn);
    const y1 = cy + radius * Math.sin(turn);
    turn += sweep;
    const x2 = cx + radius * Math.cos(turn);
    const y2 = cy + radius * Math.sin(turn);
    const d = `M${cx},${cy} L${x1.toFixed(2)},${y1.toFixed(2)} A${radius},${radius} 0 ${sweep > Math.PI ? 1 : 0} 1 ${x2.toFixed(2)},${y2.toFixed(2)} Z`;
    round.append(draw("path", { class: `sheet-chart-slice sheet-series-${i % SERIES}`, d }));
  });
  svg.append(round);
  return slices;
}

/** One chart's card: its title, its picture and what its colours stand for. */
function chartCard(item, data, width, fresh) {
  const card = make("figure", `sheet-chart${fresh ? " sheet-chart-fresh" : ""}`);
  card.dataset.chart = item.id;
  const caption = make("figcaption", "sheet-chart-title");
  caption.append(make("span", "sheet-chart-name", item.title || `${item.kind[0].toUpperCase()}${item.kind.slice(1)} chart`), make("span", "sheet-chart-of", item.range));
  card.append(caption);
  const height = Math.round(Math.min(230, Math.max(150, width * 0.56)));
  const says = `${item.kind} chart of ${item.range}${item.title ? `: ${item.title}` : ""}`;
  const svg = draw("svg", { class: "sheet-chart-art", viewBox: `0 0 ${width} ${height}`, width, height, role: "img", "aria-label": says });
  const legend = make("ul", "sheet-legend");
  const key = (index, text) => {
    const entry = make("li", "sheet-legend-item");
    entry.append(make("span", `sheet-legend-mark sheet-series-${index % SERIES}`), make("span", "sheet-legend-name", text));
    legend.append(entry);
  };
  const empty = !data.series.some((s) => s.values.some((v) => v !== null));
  if (empty) {
    const text = draw("text", { class: "sheet-chart-tick", x: width / 2, y: height / 2, "text-anchor": "middle" });
    text.textContent = "No numbers in this range yet";
    svg.append(text);
  } else if (item.kind === "pie") {
    for (const [i, slice] of pie(svg, data, width, height).entries()) key(i, `${clipText(slice.label, 18)} ${Math.round(slice.share * 100)}%`);
  } else {
    plot(svg, item.kind, data, width, height);
    if (data.series.length > 1) data.series.slice(0, SERIES).forEach((s, i) => key(i, clipText(s.name, 18)));
  }
  card.append(svg);
  if (legend.children.length) card.append(legend);
  return card;
}

// ---- the view ------------------------------------------------------------------

/** @returns {InstrumentView} */
export function createView() {
  /** @type {HTMLElement | null} */
  let host = null;
  /** @type {Instrument | null} */
  let shown = null;
  /** @type {Hand | null} */
  let hand = null;
  let off = () => {};
  let interactive = false;
  /**
   * Whether the person looks round the sheet for themselves (brings another of its sheets in front, scrolls),
   * as on a copy of the canvas, whether or not they may edit it. Their view is then theirs: her hand is lit
   * where it is and does not scroll the grid or the charts; whoever holds the view asks it to `reveal` her place.
   */
  let looking = false;

  let root, bar, nameBox, line, lookButtons, pane, scroll, table, colgroup, headRow, body, marks, pick, cursor, touch, wash, editor, rail, tabs, note, probe;
  /** @type {ResizeObserver | null} */
  let watcher = null;

  /** The grid's measures, read once from the stylesheet's own. */
  const metrics = { col: 104, row: 28, gutter: 44, head: 28 };
  /** What is built now, so a change redraws only what differs. */
  const built = { sheet: "", cols: 0, widths: "", frozen: 0, tabs: "", charts: "", heads: "" };
  /** @type {HTMLTableCellElement[][]} */
  let cells = [];
  /** @type {string[][]} */
  let faces = [];
  let colX = [];
  let colW = [];

  /** The person's place: the cell that takes typing, and the far corner of a range while it is drawn out. */
  let active = { c: 0, r: 0 };
  let reach = null;
  let dragging = false;
  /** @type {{c: number, r: number, was: string, cancelled: boolean} | null} */
  let editing = null;
  let lineWas = null;
  /** Stops the hearing of double presses on the grid, which also listens to the page. */
  let untwice = () => {};
  /**
   * The sheet the person is filling a cell of, in the cell or through the line: it stays in view, and takes
   * the entry, until the entry is made or let go, whichever sheet the model brings in front meanwhile.
   * @type {string | null}
   */
  let filled = null;
  /** The view's height as it was last drawn: a view that has become shorter is told from one that has not. */
  let tall = 0;

  /** What the persona is touching: her beat, the cells it lit, and text shown in a cell while it is typed. */
  let persona = null;
  const lit = new Set();
  /** The cells she has changed since her last beat: with less motion a whole call lands on one beat, and all of it is lit. */
  let since = [];
  /** @type {Map<string, {text: string, formula: boolean, shown: number, from: number, type: number, until: number, c: number, r: number}>} */
  const typing = new Map();
  let fresh = { id: "", until: 0 };
  /** Text widths, measured once each, to tell a text that fits its cell from one that runs on. */
  let pen = null;
  const measured = new Map();
  let frame = 0;
  let fade = 0;
  let noteTimer = 0;
  let noteText = "";

  const state = () => shown.state();
  const front = () => {
    const now = state();
    const held = filled === null ? null : now.sheets.find((s) => s.name === filled);
    return held || now.sheets.find((s) => s.name === now.front) || now.sheets[0];
  };

  // ---- building ----------------------------------------------------------------

  function build() {
    root = make("div", "sheet-view");
    root.dataset.interactive = "false";
    root.dataset.looking = String(looking);

    bar = make("div", "sheet-bar");
    nameBox = make("output", "sheet-name");
    nameBox.setAttribute("aria-label", "Selected cells");
    line = make("input", "sheet-line");
    line.type = "text";
    line.spellcheck = false;
    line.autocomplete = "off";
    line.setAttribute("aria-label", "The cell's contents");
    const fx = make("span", "sheet-fx", "fx");
    fx.setAttribute("aria-hidden", "true");
    const looks = make("div", "sheet-looks");
    looks.setAttribute("role", "group");
    looks.setAttribute("aria-label", "Format");
    lookButtons = [
      ["bold", "B", "Bold"],
      ["currency", "$", "Show as money"],
      ["percent", "%", "Show as percent"],
    ].map(([look, text, label]) => {
      const button = make("button", `sheet-look sheet-look-${look}`, text);
      button.type = "button";
      button.dataset.look = look;
      button.setAttribute("aria-label", label);
      button.setAttribute("aria-pressed", "false");
      looks.append(button);
      return button;
    });
    bar.append(nameBox, fx, line, looks);

    pane = make("div", "sheet-pane");
    scroll = make("div", "sheet-scroll");
    table = make("table", "sheet-grid");
    colgroup = make("colgroup");
    const head = make("thead");
    headRow = make("tr");
    head.append(headRow);
    body = make("tbody");
    table.append(colgroup, head, body);
    scroll.append(table);
    marks = make("div", "sheet-marks");
    marks.setAttribute("aria-hidden", "true");
    pick = make("div", "sheet-pick");
    cursor = make("div", "sheet-cursor");
    wash = make("div", "sheet-wash");
    touch = make("div", "sheet-touch");
    for (const mark of [pick, cursor, wash, touch]) mark.hidden = true;
    marks.append(pick, cursor, wash, touch);
    editor = make("input", "sheet-edit");
    editor.type = "text";
    editor.spellcheck = false;
    editor.autocomplete = "off";
    editor.hidden = true;
    editor.setAttribute("aria-label", "Edit the cell");
    pane.append(scroll, marks, editor);

    rail = make("aside", "sheet-charts");
    rail.setAttribute("aria-label", "Charts");
    rail.hidden = true;
    const work = make("div", "sheet-work");
    work.append(pane, rail);

    const foot = make("div", "sheet-foot");
    tabs = make("div", "sheet-tabs");
    tabs.setAttribute("role", "tablist");
    tabs.setAttribute("aria-label", "Sheets");
    note = make("p", "sheet-note");
    note.setAttribute("role", "status");
    foot.append(tabs, note);

    probe = make("div", "sheet-probe");
    probe.setAttribute("aria-hidden", "true");
    root.append(bar, work, foot, probe);
  }

  /** The probe's box is sized by the stylesheet's measures, so the arithmetic here and the drawing there agree. */
  function measure() {
    const style = getComputedStyle(probe);
    const read = (name, fallback) => {
      const n = parseFloat(style.getPropertyValue(name));
      return Number.isFinite(n) && n > 0 ? n : fallback;
    };
    metrics.col = read("width", metrics.col);
    metrics.row = read("height", metrics.row);
    metrics.gutter = read("padding-left", metrics.gutter);
    metrics.head = read("padding-top", metrics.head);
  }

  function addRow(r, cols) {
    const tr = make("tr", "sheet-row");
    tr.style.setProperty("--sheet-r", String(r));
    const th = make("th", "sheet-row-head", String(r + 1));
    th.scope = "row";
    tr.append(th);
    const row = [];
    for (let c = 0; c < cols; c += 1) {
      const td = make("td", "sheet-cell");
      tr.append(td);
      row.push(td);
    }
    body.append(tr);
    cells.push(row);
    faces.push(new Array(cols).fill("\nsheet-cell\n0"));
  }

  /** Makes the table the shape of the sheet: its columns, its rows, their widths and the frozen band. */
  function shape(sheet) {
    const turned = built.sheet !== sheet.name;
    if (turned || built.cols !== sheet.columns) {
      colgroup.textContent = "";
      headRow.textContent = "";
      body.textContent = "";
      cells = [];
      faces = [];
      colgroup.append(make("col", "sheet-col-gutter"));
      const corner = make("th", "sheet-corner");
      corner.scope = "col";
      headRow.append(corner);
      for (let c = 0; c < sheet.columns; c += 1) {
        colgroup.append(make("col"));
        const th = make("th", "sheet-col-head", colName(c));
        th.scope = "col";
        headRow.append(th);
      }
      built.cols = sheet.columns;
      built.widths = "";
      built.frozen = 0;
      built.heads = "";
    }
    if (turned) {
      built.sheet = sheet.name;
      lit.clear();
      typing.clear();
      scroll.scrollTop = 0;
      scroll.scrollLeft = 0;
      scroll.setAttribute("aria-label", `${sheet.name}, cells`);
    }
    while (cells.length < sheet.rows) addRow(cells.length, sheet.columns);
    while (cells.length > sheet.rows) {
      body.lastChild.remove();
      cells.pop();
      faces.pop();
    }
    const widths = JSON.stringify(sheet.widths);
    if (widths !== built.widths || !colX.length) {
      built.widths = widths;
      colX = [];
      colW = [];
      let x = metrics.gutter;
      for (let c = 0; c < sheet.columns; c += 1) {
        const w = sheet.widths[colName(c)] || metrics.col;
        colX.push(x);
        colW.push(w);
        colgroup.children[c + 1].style.width = `${w}px`;
        x += w;
      }
      table.style.width = `${x}px`;
    }
    if (built.frozen !== sheet.frozen) {
      const most = Math.min(cells.length, Math.max(built.frozen, sheet.frozen));
      for (let r = 0; r < most; r += 1) {
        const tr = body.children[r];
        tr.classList.toggle("sheet-frozen", r < sheet.frozen);
        tr.classList.toggle("sheet-frozen-last", r === sheet.frozen - 1);
      }
      built.frozen = sheet.frozen;
    }
  }

  // ---- places ------------------------------------------------------------------

  /**
   * A box of cells as it shows in the pane, or null when none of it is in view. Frozen rows stay under the
   * column letters; the rest slides beneath them. `cut` names the sides that run out of view.
   */
  function visible(box) {
    if (!cells.length) return null;
    const c2 = Math.min(box.c2, built.cols - 1);
    const r2 = Math.min(box.r2, cells.length - 1);
    if (box.c1 > c2 || box.r1 > r2) return null;
    const left = colX[box.c1] - scroll.scrollLeft;
    const right = colX[c2] + colW[c2] - scroll.scrollLeft;
    const x1 = Math.max(left, metrics.gutter);
    const x2 = Math.min(right, scroll.clientWidth);
    if (x2 <= x1) return null;
    const band = metrics.head + built.frozen * metrics.row;
    let y1 = Infinity;
    let y2 = -Infinity;
    let cutTop = false;
    let cutBottom = false;
    if (box.r1 < built.frozen) {
      y1 = metrics.head + box.r1 * metrics.row;
      y2 = metrics.head + (Math.min(r2, built.frozen - 1) + 1) * metrics.row;
    }
    if (r2 >= built.frozen) {
      const top = metrics.head + Math.max(box.r1, built.frozen) * metrics.row - scroll.scrollTop;
      const bottom = metrics.head + (r2 + 1) * metrics.row - scroll.scrollTop;
      const a = Math.max(top, band);
      const b = Math.min(bottom, scroll.clientHeight);
      if (b > a) {
        if (y1 === Infinity) cutTop = a > top;
        y1 = Math.min(y1, a);
        y2 = Math.max(y2, b);
        cutBottom = b < bottom;
      }
    }
    if (y2 <= y1) return null;
    const cut = [cutTop ? "top" : "", cutBottom ? "bottom" : "", x1 > left ? "left" : "", x2 < right ? "right" : ""].filter(Boolean).join(" ");
    return { x: x1, y: y1, w: x2 - x1, h: y2 - y1, cut };
  }

  /** Where `node` sits on the page, in layout pixels: untouched by any 3D turn. */
  function laid(node) {
    let x = 0;
    let y = 0;
    for (let at = node; at; at = at.offsetParent) {
      x += at.offsetLeft + (at === node ? 0 : at.clientLeft);
      y += at.offsetTop + (at === node ? 0 : at.clientTop);
    }
    return { x, y };
  }

  /** Where `node` sits in `ancestor`'s own pixels. */
  function within(node, ancestor) {
    const a = laid(node);
    const b = laid(ancestor);
    return { x: a.x - b.x - ancestor.clientLeft, y: a.y - b.y - ancestor.clientTop };
  }

  /** A ref as cells of the sheet in front, a chart, or null. */
  function place(ref) {
    const at = readRef(ref);
    if (at.problem) return null;
    if (at.kind === "chart") return at;
    if (at.sheet !== null && at.sheet.toLowerCase() !== front().name.toLowerCase()) return null;
    return at;
  }

  /** @type {InstrumentView["locate"]} */
  function locate(ref) {
    if (!host || !shown) return null;
    const at = place(ref);
    if (!at) return null;
    if (at.kind === "chart") {
      const card = rail.hidden ? null : rail.querySelector(`[data-chart="${at.id}"]`);
      if (!card) return null;
      const origin = within(rail, host);
      const top = Math.max(0, card.offsetTop - rail.scrollTop);
      const bottom = Math.min(rail.clientHeight, card.offsetTop - rail.scrollTop + card.offsetHeight);
      if (bottom <= top) return null;
      return { x: origin.x + card.offsetLeft, y: origin.y + top, w: card.offsetWidth, h: bottom - top };
    }
    const rect = visible(at);
    if (!rect) return null;
    const origin = within(pane, host);
    return { x: origin.x + rect.x, y: origin.y + rect.y, w: rect.w, h: rect.h };
  }

  /**
   * The place under a point of the host's own pixels, as the tools take it: a cell ("Sheet1!C4"), a whole
   * column under its letter ("Sheet1!C:C"), a whole row under its number ("Sheet1!3:3"), a chart
   * ("Sheet1!chart:ch1"). Null where the view draws no place: the line above the grid, the tabs, the corner,
   * bare rail. It is `locate` turned round, by the same arithmetic, so it holds while the canvas is turned.
   * @type {NonNullable<InstrumentView["at"]>}
   */
  function refAt(point) {
    if (!host || !shown) return null;
    const name = front().name;
    if (!rail.hidden) {
      // A card's offsets are counted from inside the rail's own edge line.
      const origin = within(rail, host);
      const x = point.x - origin.x - rail.clientLeft;
      const y = point.y - origin.y - rail.clientTop;
      if (x >= 0 && y >= 0 && x < rail.clientWidth && y < rail.clientHeight) {
        for (const card of rail.children) {
          const top = card.offsetTop - rail.scrollTop;
          if (x >= card.offsetLeft && x < card.offsetLeft + card.offsetWidth && y >= top && y < top + card.offsetHeight) return `${name}!chart:${card.dataset.chart}`;
        }
        return null;
      }
    }
    const origin = within(pane, host);
    const x = point.x - origin.x;
    const y = point.y - origin.y;
    if (x < 0 || y < 0 || x >= scroll.clientWidth || y >= scroll.clientHeight) return null;
    const band = metrics.head + built.frozen * metrics.row;
    let c = -1;
    if (x >= metrics.gutter) {
      const across = x + scroll.scrollLeft;
      for (let i = 0; i < built.cols && c < 0; i += 1) if (across >= colX[i] && across < colX[i] + colW[i]) c = i;
      if (c < 0) return null;
    }
    let r = -1;
    if (y >= metrics.head) {
      // Frozen rows stay under the letters; the rest slide beneath them.
      r = y < band ? Math.floor((y - metrics.head) / metrics.row) : Math.floor((y - metrics.head + scroll.scrollTop) / metrics.row);
      if (r >= cells.length) return null;
    }
    if (c < 0 && r < 0) return null;
    if (r < 0) return spellRef({ c1: c, r1: 0, c2: c, r2: LIMITS.rows - 1, whole: "cols" }, name);
    if (c < 0) return spellRef({ c1: 0, r1: r, c2: LIMITS.columns - 1, r2: r, whole: "rows" }, name);
    return spellRef({ c1: c, r1: r, c2: c, r2: r }, name);
  }

  /**
   * What a box of the host's own pixels holds: the cells whose middles lie in it and are in view, as one
   * range ("Sheet1!B2:D8"); with no cell's middle in it, the place at its own middle (a cell, a column, a row,
   * a chart, or null). A box whose own middle is on a chart is the chart, though it reach over the cells
   * beside the rail: a ring a hand draws round a chart is wider than the card.
   * @type {NonNullable<InstrumentView["over"]>}
   */
  function refOver(box) {
    if (!host || !shown) return null;
    const middle = refAt({ x: box.x + box.w / 2, y: box.y + box.h / 2 });
    if (middle && middle.includes("!chart:")) return middle;
    const origin = within(pane, host);
    const x1 = box.x - origin.x;
    const x2 = x1 + box.w;
    const y1 = box.y - origin.y;
    const y2 = y1 + box.h;
    const band = metrics.head + built.frozen * metrics.row;
    let c1 = -1;
    let c2 = -1;
    for (let c = 0; c < built.cols; c += 1) {
      const across = colX[c] + colW[c] / 2 - scroll.scrollLeft;
      if (across < metrics.gutter || across >= scroll.clientWidth || across < x1 || across > x2) continue;
      if (c1 < 0) c1 = c;
      c2 = c;
    }
    /** The rows held, in two runs: the frozen ones, which stay under the letters, and the ones that slide beneath them. */
    const kept = { r1: -1, r2: -1 };
    const slid = { r1: -1, r2: -1 };
    for (let r = 0; r < cells.length; r += 1) {
      const down = metrics.head + (r + 0.5) * metrics.row - (r < built.frozen ? 0 : scroll.scrollTop);
      if ((r >= built.frozen && down < band) || down >= scroll.clientHeight || down < y1 || down > y2) continue;
      const run = r < built.frozen ? kept : slid;
      if (run.r1 < 0) run.r1 = r;
      run.r2 = r;
    }
    // A box that reaches from the frozen rows into rows scrolled up to them holds two runs with rows out of
    // sight between: it is read as the rows beneath the band, and never as a range that names rows nobody sees.
    const apart = kept.r1 >= 0 && slid.r1 > kept.r2 + 1;
    const r1 = kept.r1 >= 0 && !apart ? kept.r1 : slid.r1 >= 0 ? slid.r1 : kept.r1;
    const r2 = slid.r2 >= 0 ? slid.r2 : kept.r2;
    if (c1 < 0 || r1 < 0) return middle;
    return spellRef({ c1, r1, c2, r2 }, front().name);
  }

  /**
   * The one place a flat line lies under when its two ends lie under two cells of one row: that row's cells
   * from the one to the other ("Sheet1!A3:E3"), as a hand underlines a run of cells. Null for any other two
   * places: cells of two rows, a chart, a whole column.
   * @type {NonNullable<InstrumentView["between"]>}
   */
  function refBetween(ref, also) {
    const [a, b] = [readRef(ref), readRef(also)];
    const cell = (at) => at.kind === "cells" && !at.whole && at.c1 === at.c2 && at.r1 === at.r2;
    if (!cell(a) || !cell(b) || a.r1 !== b.r1 || (a.sheet ?? "").toLowerCase() !== (b.sheet ?? "").toLowerCase()) return null;
    return spellRef({ c1: Math.min(a.c1, b.c1), r1: a.r1, c2: Math.max(a.c1, b.c1), r2: a.r1 }, a.sheet);
  }

  /** @type {InstrumentView["reveal"]} */
  function reveal(ref) {
    if (!host || !shown) return;
    const at = place(ref);
    if (!at) return;
    if (at.kind === "chart") {
      const card = rail.hidden ? null : rail.querySelector(`[data-chart="${at.id}"]`);
      if (!card) return;
      const top = card.offsetTop - INSET;
      const bottom = card.offsetTop + card.offsetHeight + INSET;
      if (top < rail.scrollTop) rail.scrollTop = top;
      else if (bottom > rail.scrollTop + rail.clientHeight) rail.scrollTop = Math.min(top, bottom - rail.clientHeight);
      return;
    }
    const c2 = Math.min(at.c2, built.cols - 1);
    const r2 = Math.min(at.r2, cells.length - 1);
    // A whole row is already in view across, a whole column down: only the other way is gone to.
    if (at.whole !== "rows" && at.c1 <= c2) {
      const room = scroll.clientWidth - metrics.gutter;
      const x1 = colX[at.c1] - metrics.gutter;
      const x2 = colX[c2] + colW[c2] - metrics.gutter;
      const pad = Math.min(metrics.col, room / 4);
      if (x1 < scroll.scrollLeft) scroll.scrollLeft = Math.max(0, x1 - pad);
      else if (x2 > scroll.scrollLeft + room) scroll.scrollLeft = Math.max(0, Math.min(x1 - pad, x2 + pad - room));
    }
    if (at.whole !== "cols" && r2 >= built.frozen && at.r1 <= r2) {
      const band = metrics.head + built.frozen * metrics.row;
      const room = scroll.clientHeight - band;
      const y1 = Math.max(at.r1, built.frozen) * metrics.row - built.frozen * metrics.row;
      const y2 = (r2 + 1) * metrics.row - built.frozen * metrics.row;
      const pad = Math.min(metrics.row * 2, room / 4);
      if (y1 < scroll.scrollTop) scroll.scrollTop = Math.max(0, y1 - pad);
      else if (y2 > scroll.scrollTop + room) scroll.scrollTop = Math.max(0, Math.min(y1 - pad, y2 + pad - room));
    }
    setMarks();
  }

  // ---- drawing -----------------------------------------------------------------

  /** The person's selection as a box of the sheet in front; one cell when nothing else is chosen. */
  function chosen() {
    if (dragging || reach) {
      const far = reach || active;
      return { c1: Math.min(active.c, far.c), r1: Math.min(active.r, far.r), c2: Math.max(active.c, far.c), r2: Math.max(active.r, far.r), whole: far.whole || null };
    }
    const selected = shown.selection();
    const at = selected ? place(selected) : null;
    if (at && at.kind === "cells") {
      if (active.c < at.c1 || active.c > at.c2 || active.r < at.r1 || active.r > at.r2) active = { c: at.c1, r: at.r1 };
      return at;
    }
    return { c1: active.c, r1: active.r, c2: active.c, r2: active.r, whole: null };
  }

  const litId = (c, r) => r * 64 + c;

  function setMark(mark, rect) {
    mark.hidden = !rect;
    if (!rect) return;
    mark.style.left = `${rect.x}px`;
    mark.style.top = `${rect.y}px`;
    mark.style.width = `${rect.w}px`;
    mark.style.height = `${rect.h}px`;
    mark.dataset.cut = rect.cut;
  }

  /** Puts the selection, the active cell and the persona's ring where their cells are now. */
  function setMarks() {
    if (!shown) return;
    const box = chosen();
    const many = !one(box);
    setMark(pick, many ? visible(box) : null);
    setMark(cursor, visible({ c1: active.c, r1: active.r, c2: active.c, r2: active.r }));
    const hers = persona && persona.at && persona.at.kind === "cells" ? visible(persona.at) : null;
    setMark(touch, hers);
    if (!hers) wash.hidden = true;
    else if (!wash.hidden) setMark(wash, hers);
    if (editing) {
      const rect = visible({ c1: editing.c, r1: editing.r, c2: editing.c, r2: editing.r });
      if (rect) {
        editor.style.left = `${rect.x}px`;
        editor.style.top = `${rect.y}px`;
        editor.style.minWidth = `${rect.w}px`;
        editor.style.height = `${rect.h}px`;
      }
    }
    // The letters and numbers of the chosen columns and rows stand out, to read a place at a glance.
    const heads = `${box.c1}:${box.c2}:${box.r1}:${box.r2}:${cells.length}`;
    if (heads !== built.heads) {
      built.heads = heads;
      for (let c = 0; c < built.cols; c += 1) headRow.children[c + 1].classList.toggle("sheet-head-on", c >= box.c1 && c <= box.c2);
      for (let r = 0; r < cells.length; r += 1) body.children[r].firstChild.classList.toggle("sheet-head-on", r >= box.r1 && r <= box.r2);
    }
  }

  function textWidth(text, bold) {
    const key = `${bold ? "b" : "r"}${text}`;
    let width = measured.get(key);
    if (width === undefined) {
      if (!pen) {
        const style = getComputedStyle(root);
        const ctx = document.createElement("canvas").getContext("2d");
        pen = { ctx, size: style.fontSize, family: style.fontFamily, regular: style.fontWeight, bold: style.getPropertyValue("--w-medium").trim() || "500" };
      }
      if (measured.size > 4000) measured.clear();
      // Where a canvas cannot measure, every text is taken to fit.
      if (pen.ctx) {
        pen.ctx.font = `${bold ? pen.bold : pen.regular} ${pen.size} ${pen.family}`;
        width = pen.ctx.measureText(text).width;
      } else width = 0;
      measured.set(key, width);
    }
    return width;
  }

  function face(cell, key, c, r) {
    const shownText = typing.get(key);
    let text = cell.text;
    let className = "sheet-cell";
    if (shownText) {
      text = shownText.text.slice(0, shownText.shown);
      className += " sheet-typing";
      if (!shownText.formula && cell.kind === "number" && !cell.look.align) className += " sheet-right";
    } else {
      const align = cell.look.align || (cell.kind === "number" ? "right" : cell.kind === "error" || cell.kind === "truth" ? "center" : "left");
      if (align !== "left") className += ` sheet-${align}`;
      if (cell.kind === "error") className += " sheet-error";
    }
    if (cell.look.bold) className += " sheet-bold";
    if (cell.look.italic) className += " sheet-italic";
    if (cell.look.fill && cell.look.fill !== "none") className += ` sheet-fill-${cell.look.fill}`;
    if (cell.look.color && cell.look.color !== "none") className += ` sheet-ink-${cell.look.color}`;
    if (lit.has(litId(c, r))) className += " sheet-lit";
    const runs = !shownText && cell.kind === "text" && !cell.look.align;
    return { text, className, runs, bold: cell.look.bold === true, empty: !shownText && cell.kind === "empty" };
  }

  function drawCells(view) {
    for (let r = 0; r < cells.length; r += 1) {
      const row = cells[r];
      const known = faces[r];
      const made = [];
      for (let c = 0; c < row.length; c += 1) made.push(face(view.cell(c, r), cellName(c, r), c, r));
      for (let c = 0; c < row.length; c += 1) {
        const item = made[c];
        // A text too long for its cell runs on over the empty cells to its right, as far as it needs.
        let room = 0;
        if (item.runs && c + 1 < row.length && made[c + 1].empty) {
          const need = textWidth(item.text, item.bold) + INSET * 2 + 1;
          if (need > colW[c]) {
            room = colW[c];
            for (let k = c + 1; k < row.length && k <= c + SPILL && made[k].empty && room < need; k += 1) room += colW[k];
          }
        }
        const sig = `${item.text}\n${item.className}\n${room}`;
        if (known[c] === sig) continue;
        known[c] = sig;
        if (room) {
          const run = make("span", "sheet-run", item.text);
          run.style.width = `${room - INSET * 2}px`;
          row[c].textContent = "";
          row[c].append(run);
          row[c].className = `${item.className} sheet-runs`;
        } else {
          row[c].textContent = item.text;
          row[c].className = item.className;
        }
      }
    }
  }

  function drawBar(view, box) {
    // While the person is writing in the line it is theirs: what she is at is shown in the grid, not here.
    const hers = persona && persona.at && lineWas === null;
    bar.dataset.by = hers ? "persona" : "user";
    if (hers) {
      nameBox.textContent = persona.ref.slice(persona.ref.lastIndexOf("!") + 1).replace(/^chart:/, "Chart ");
      const single = persona.at.kind === "cells" && one(persona.at);
      const raw = single ? view.cell(persona.at.c1, persona.at.r1).raw : null;
      line.value = persona.written !== null ? persona.written : raw !== null ? String(raw) : persona.label;
      return;
    }
    nameBox.textContent = spellRef(box);
    if (lineWas === null) {
      const raw = view.cell(active.c, active.r).raw;
      line.value = raw === null ? "" : String(raw);
    }
    const look = view.look(active.c, active.r);
    const pressed = { bold: look.bold === true, currency: look.number === "currency", percent: look.number === "percent" };
    for (const button of lookButtons) button.setAttribute("aria-pressed", String(pressed[button.dataset.look]));
  }

  function drawTabs(now) {
    const inFront = front().name;
    const sig = `${inFront}\n${now.sheets.map((s) => s.name).join("\n")}`;
    if (sig === built.tabs) return;
    built.tabs = sig;
    tabs.textContent = "";
    for (const sheet of now.sheets) {
      const tab = make("button", "sheet-tab", sheet.name);
      tab.type = "button";
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-selected", String(sheet.name === inFront));
      tab.dataset.sheet = sheet.name;
      tab.disabled = !(interactive || looking);
      tabs.append(tab);
    }
  }

  function drawCharts(now, sheet) {
    const had = !rail.hidden;
    rail.hidden = sheet.charts.length === 0;
    if (rail.hidden) {
      built.charts = "";
      if (had) rail.textContent = "";
      return;
    }
    const width = Math.max(160, rail.clientWidth - 2 * parseFloat(getComputedStyle(rail).paddingLeft || "0"));
    const datas = sheet.charts.map((item) => chartData(now, sheet.name, item));
    const isFresh = fresh.until > Date.now() ? fresh.id : "";
    const sig = JSON.stringify([sheet.charts, datas, width, isFresh]);
    if (sig !== built.charts) {
      built.charts = sig;
      const kept = rail.scrollTop;
      rail.textContent = "";
      sheet.charts.forEach((item, i) => rail.append(chartCard(item, datas[i], width, item.id === isFresh)));
      rail.scrollTop = kept;
    }
    const hers = persona && persona.at && persona.at.kind === "chart" ? persona.at.id : "";
    for (const card of rail.children) card.classList.toggle("sheet-chart-live", card.dataset.chart === hers);
  }

  /** The sum, average and count of the numbers chosen, when more than one cell is. */
  function tally(view, box) {
    if (one(box)) return "";
    const used = usedBox(view.sheet);
    if (!used) return "";
    let sum = 0;
    let n = 0;
    for (let r = Math.max(box.r1, used.r1); r <= Math.min(box.r2, used.r2); r += 1) {
      for (let c = Math.max(box.c1, used.c1); c <= Math.min(box.c2, used.c2); c += 1) {
        const v = view.value(c, r);
        const x = typeof v === "number" ? v : typeof v === "string" ? numeric(v) : null;
        if (x === null) continue;
        sum += x;
        n += 1;
      }
    }
    if (n < 2) return "";
    return `Sum ${sayNumber(Number(sum.toFixed(6)))} · Average ${sayNumber(Number((sum / n).toFixed(2)))} · Count ${n}`;
  }

  function render() {
    if (!shown || !root) return;
    const now = state();
    const sheet = front();
    const hadRail = !rail.hidden;
    shape(sheet);
    active = { c: Math.min(active.c, sheet.columns - 1), r: Math.min(active.r, sheet.rows - 1) };
    const view = display(now, sheet.name);
    drawCells(view);
    drawTabs(now);
    drawCharts(now, sheet);
    // The rail takes room from the grid as it comes and goes: what is in view is worked out again.
    if (hadRail !== !rail.hidden) built.heads = "";
    const box = chosen();
    drawBar(view, box);
    note.textContent = noteText || tally(view, box);
    note.dataset.kind = noteText ? "said" : "tally";
    setMarks();
  }

  function say(text) {
    noteText = text ? String(text).split("\n")[0] : "";
    clearTimeout(noteTimer);
    if (noteText) {
      noteTimer = setTimeout(() => {
        noteText = "";
        render();
      }, 6000);
    }
  }

  // ---- the persona's touch -----------------------------------------------------

  function tick() {
    frame = 0;
    const now = performance.now();
    let more = false;
    for (const [key, item] of typing) {
      if (now >= item.until) {
        typing.delete(key);
        faces[item.r][item.c] = "";
        continue;
      }
      more = true;
      const count = item.type <= 0 ? item.text.length : Math.max(1, Math.ceil(item.text.length * Math.min(1, (now - item.from) / item.type)));
      if (count !== item.shown) {
        item.shown = count;
        faces[item.r][item.c] = "";
      }
    }
    render();
    if (more) frame = requestAnimationFrame(tick);
  }

  function letGo() {
    persona = null;
    since = [];
    touch.hidden = true;
    wash.hidden = true;
    for (const card of rail.children) card.classList.remove("sheet-chart-live");
    clearTimeout(fade);
    fade = setTimeout(() => {
      lit.clear();
      render();
    }, LINGER);
    render();
  }

  /** @type {InstrumentView["perform"]} */
  function perform(beat, ms) {
    if (!shown || !root) return;
    clearTimeout(fade);
    if (!beat) {
      letGo();
      return;
    }
    const at = place(beat.ref);
    const calm = still();
    persona = { ref: beat.ref, at, kind: beat.kind, label: beat.label || "", written: null };
    marks.dataset.glide = String(!calm && !touch.hidden);
    if (at && at.kind === "chart") {
      if (beat.kind === "draw") {
        fresh = { id: at.id, until: Date.now() + FRESH };
        built.charts = "";
      }
      render();
      if (!looking) reveal(beat.ref);
      return;
    }
    if (!at) {
      render();
      return;
    }
    // What she writes stays lit until she lets go; a change of look or of order passes over its range once.
    const writes = !at.whole && (beat.kind === "type" || beat.kind === "fill" || beat.kind === "draw");
    if (writes) {
      for (const box of since.concat([at])) {
        for (let r = box.r1; r <= box.r2; r += 1) for (let c = box.c1; c <= box.c2; c += 1) lit.add(litId(c, r));
      }
    }
    since = [];
    if (beat.kind === "type" && one(at)) {
      const op = beat.op || {};
      const value = Array.isArray(op.rows) && Array.isArray(op.rows[0]) ? op.rows[0][0] : op.cells && typeof op.cells === "object" ? op.cells[Object.keys(op.cells)[0]] : null;
      if (value !== null && value !== undefined) {
        const text = String(value);
        const formula = text.length > 1 && text[0] === "=";
        persona.written = text;
        // Typed on when there is time to see it; a formula shows as written, then turns into its value.
        const type = calm || ms < 120 ? 0 : Math.min(ms * 0.7, 600);
        const hold = formula ? Math.max(type + FORMULA, FORMULA) : type;
        if (!calm && hold > 0) {
          const from = performance.now();
          typing.set(cellName(at.c1, at.r1), { text, formula, from, type, until: from + hold, c: at.c1, r: at.r1, shown: type > 0 ? 1 : text.length });
          if (!frame) frame = requestAnimationFrame(tick);
        }
      }
    }
    if (!looking) reveal(beat.ref);
    render();
    const rect = writes ? null : visible(at);
    wash.hidden = true;
    if (rect) {
      // Restarted from nothing for each beat, so two beats on one range each show.
      wash.className = "sheet-wash";
      setMark(wash, rect);
      void wash.offsetWidth;
      wash.style.setProperty("--sheet-ms", `${Math.round(Math.min(1200, Math.max(calm ? 150 : 360, ms)))}ms`);
      wash.className = `sheet-wash sheet-wash-${beat.kind === "scan" || beat.kind === "aim" ? "scan" : "fill"}`;
    }
  }

  // ---- by hand -----------------------------------------------------------------

  const keyOf = (at) => cellName(at.c, at.r);

  /** The cell the person is filling, in the cell itself or through the line above the grid; null when they are filling none. */
  const filling = () => (editing ? { c: editing.c, r: editing.r } : lineWas !== null ? active : null);

  /** Makes a change by hand, and says in the foot why one could not be made. */
  function change(op) {
    const result = hand ? hand(op) : null;
    if (result && !result.ok) say(result.why || result.said);
    else if (result && result.warnings.length) say(result.warnings[0]);
    else say("");
    render();
    return result;
  }

  function choose(box) {
    reach = null;
    shown.select(spellRef(box, front().name));
    render();
  }

  function cellFrom(target) {
    const cell = target && target.closest ? target.closest("td, th") : null;
    if (!cell || !table.contains(cell)) return null;
    return { c: cell.cellIndex - 1, r: cell.parentNode.rowIndex - 1 };
  }

  /** The cell, row or column under the pointer as the two ends of a selection. */
  function ends(at) {
    const sheet = front();
    if (at.c < 0 && at.r < 0) return null;
    if (at.r < 0) return { near: { c: at.c, r: 0 }, far: { c: at.c, r: LIMITS.rows - 1, whole: "cols" } };
    if (at.c < 0) return { near: { c: 0, r: at.r }, far: { c: sheet.columns - 1, r: at.r, whole: "rows" } };
    return { near: at, far: at };
  }

  function startEdit(text) {
    if (!interactive || editing) return;
    reveal(keyOf(active));
    const raw = display(state(), front().name).cell(active.c, active.r).raw;
    editing = { c: active.c, r: active.r, was: raw === null ? "" : String(raw), cancelled: false };
    filled = front().name;
    editor.value = text === undefined ? editing.was : text;
    editor.hidden = false;
    setMarks();
    editor.focus({ preventScroll: true });
    editor.setSelectionRange(editor.value.length, editor.value.length);
  }

  function endEdit(keep) {
    if (!editing) return;
    const done = editing;
    editing = null;
    editor.hidden = true;
    const sheet = front().name;
    filled = null;
    if (keep && editor.value !== done.was) change({ op: "set", sheet, cells: { [cellName(done.c, done.r)]: editor.value } });
    else render();
  }

  function step(dc, dr, extend) {
    const sheet = front();
    const from = extend ? reach || active : active;
    const to = { c: Math.min(sheet.columns - 1, Math.max(0, from.c + dc)), r: Math.min(sheet.rows - 1, Math.max(0, from.r + dr)) };
    if (extend) {
      reach = to;
      const box = chosen();
      shown.select(spellRef(box, sheet.name));
      reach = to;
    } else {
      active = to;
      choose({ c1: to.c, r1: to.r, c2: to.c, r2: to.r });
    }
    reveal(keyOf(to));
    render();
  }

  function onPointerDown(event) {
    if (!interactive || event.button !== 0) return;
    const at = cellFrom(event.target);
    const picked = at ? ends(at) : null;
    if (!picked) return;
    if (editing) endEdit(true);
    event.preventDefault();
    scroll.focus({ preventScroll: true });
    if (!event.shiftKey) active = picked.near;
    reach = picked.far;
    dragging = picked.far.whole ? false : true;
    setMarks();
    if (!dragging) choose(chosen());
  }

  function onPointerMove(event) {
    if (!dragging) return;
    const at = cellFrom(document.elementFromPoint(event.clientX, event.clientY));
    if (!at || at.c < 0 || at.r < 0 || (reach && at.c === reach.c && at.r === reach.r)) return;
    reach = at;
    setMarks();
  }

  function onPointerUp() {
    if (!dragging) return;
    dragging = false;
    const box = chosen();
    choose(box);
  }

  function onDoubleClick(event) {
    const at = interactive ? cellFrom(event.target) : null;
    if (at && at.c >= 0 && at.r >= 0) startEdit();
  }

  function onKeyDown(event) {
    if (!interactive || event.target !== scroll) return;
    const command = event.metaKey || event.ctrlKey;
    const moves = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (moves[event.key] && !command) {
      event.preventDefault();
      step(moves[event.key][0], moves[event.key][1], event.shiftKey);
    } else if (event.key === "Enter") {
      event.preventDefault();
      step(0, event.shiftKey ? -1 : 1, false);
    } else if (event.key === "Tab") {
      // At the sheet's edge Tab is left alone, so the keyboard can leave the grid.
      const edge = event.shiftKey ? active.c === 0 : active.c === front().columns - 1;
      if (edge) return;
      event.preventDefault();
      step(event.shiftKey ? -1 : 1, 0, false);
    } else if (event.key === "F2") {
      event.preventDefault();
      startEdit();
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      change({ op: "clear", sheet: front().name, range: spellRef(chosen()) });
    } else if (command && (event.key === "b" || event.key === "B")) {
      event.preventDefault();
      look("bold");
    } else if (command && (event.key === "z" || event.key === "Z")) {
      event.preventDefault();
      change({ op: event.shiftKey ? "redo" : "undo" });
    } else if (!command && !event.altKey && event.key.length === 1) {
      event.preventDefault();
      startEdit(event.key);
    }
  }

  function onEditorKey(event) {
    if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      endEdit(true);
      scroll.focus({ preventScroll: true });
      if (event.key === "Enter") step(0, event.shiftKey ? -1 : 1, false);
      else step(event.shiftKey ? -1 : 1, 0, false);
    } else if (event.key === "Escape") {
      event.preventDefault();
      endEdit(false);
      scroll.focus({ preventScroll: true });
    }
  }

  function onLineKey(event) {
    if (event.key === "Enter") {
      event.preventDefault();
      const value = line.value;
      const was = lineWas;
      lineWas = null;
      const sheet = front().name;
      filled = null;
      if (was !== null && value !== was) change({ op: "set", sheet, cells: { [keyOf(active)]: value } });
      scroll.focus({ preventScroll: true });
      step(0, 1, false);
    } else if (event.key === "Escape") {
      event.preventDefault();
      lineWas = null;
      filled = null;
      scroll.focus({ preventScroll: true });
      render();
    }
  }

  function onLineBlur() {
    if (lineWas === null) return;
    const was = lineWas;
    lineWas = null;
    const sheet = front().name;
    filled = null;
    if (line.value !== was) change({ op: "set", sheet, cells: { [keyOf(active)]: line.value } });
    else render();
  }

  /** The chosen cells as rows of tab-parted text, formulas as written. */
  function copied() {
    const box = chosen();
    const view = display(state(), front().name);
    const used = usedBox(view.sheet) || box;
    const rows = [];
    for (let r = box.r1; r <= Math.min(box.r2, Math.max(box.r1, used.r2)); r += 1) {
      const row = [];
      for (let c = box.c1; c <= Math.min(box.c2, Math.max(box.c1, used.c2)); c += 1) {
        const raw = view.cell(c, r).raw;
        row.push(raw === null ? "" : String(raw));
      }
      rows.push(row.join("\t"));
    }
    return rows.join("\n");
  }

  function onCopy(event) {
    if (!interactive || event.target !== scroll || !event.clipboardData) return;
    event.preventDefault();
    event.clipboardData.setData("text/plain", copied());
    if (event.type === "cut") change({ op: "clear", sheet: front().name, range: spellRef(chosen()) });
  }

  function onPaste(event) {
    if (!interactive || event.target !== scroll || !event.clipboardData) return;
    event.preventDefault();
    const text = event.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n").replace(/\n$/, "");
    if (!text) return;
    const sheet = front();
    // A block that runs past the sheet's edge is cut to fit, and the foot says so.
    const all = text.split("\n").map((row) => row.split("\t"));
    const rows = all.slice(0, LIMITS.rows - active.r).map((row) => row.slice(0, sheet.columns - active.c));
    const width = Math.max(...rows.map((row) => row.length));
    const result = change({ op: "write", sheet: sheet.name, start: keyOf(active), rows });
    if (result && result.ok) {
      choose({ c1: active.c, r1: active.r, c2: active.c + width - 1, r2: active.r + rows.length - 1 });
      if (rows.length < all.length || all.some((row) => row.length > width)) say("Pasted as much as fits on the sheet.");
      render();
    }
  }

  function look(name) {
    if (!interactive) return;
    const now = display(state(), front().name).look(active.c, active.r);
    const range = spellRef(chosen());
    if (name === "bold") change({ op: "format", sheet: front().name, range, bold: now.bold !== true });
    else change({ op: "format", sheet: front().name, range, number: now.number === name ? "general" : name });
    scroll.focus({ preventScroll: true });
  }

  function listen() {
    scroll.addEventListener("pointerdown", onPointerDown);
    scroll.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    untwice = onTwice(scroll, onDoubleClick);
    scroll.addEventListener("keydown", onKeyDown);
    scroll.addEventListener("copy", onCopy);
    scroll.addEventListener("cut", onCopy);
    scroll.addEventListener("paste", onPaste);
    scroll.addEventListener("scroll", () => {
      marks.dataset.glide = "false";
      setMarks();
    });
    editor.addEventListener("keydown", onEditorKey);
    editor.addEventListener("blur", () => endEdit(!(editing && editing.cancelled)));
    line.addEventListener("focus", () => {
      if (!interactive) return;
      // The line may be showing what she is writing: the person's entry starts from their own cell.
      const raw = shown ? display(state(), front().name).cell(active.c, active.r).raw : null;
      line.value = raw === null ? "" : String(raw);
      lineWas = line.value;
      filled = front().name;
      render();
    });
    line.addEventListener("keydown", onLineKey);
    line.addEventListener("blur", onLineBlur);
    for (const button of lookButtons) button.addEventListener("click", () => look(button.dataset.look));
    tabs.addEventListener("click", (event) => {
      const tab = event.target.closest ? event.target.closest("[data-sheet]") : null;
      if ((interactive || looking) && tab && tab.dataset.sheet !== state().front) change({ op: "front", sheet: tab.dataset.sheet });
    });
  }

  /** @type {InstrumentView["setInteractive"]} */
  function setInteractive(on) {
    interactive = Boolean(on);
    if (!root) return;
    root.dataset.interactive = String(interactive);
    if (!interactive) {
      if (editing) {
        editing.cancelled = true;
        endEdit(false);
      }
      lineWas = null;
      filled = null;
      dragging = false;
      if (root.contains(document.activeElement)) document.activeElement.blur();
      scroll.removeAttribute("tabindex");
    } else scroll.tabIndex = 0;
    line.disabled = !interactive;
    for (const button of lookButtons) button.disabled = !interactive;
    for (const tab of tabs.children) tab.disabled = !(interactive || looking);
    render();
  }

  /** @type {NonNullable<InstrumentView["setLooking"]>} */
  function setLooking(on) {
    looking = Boolean(on);
    if (!root) return;
    root.dataset.looking = String(looking);
    for (const tab of tabs.children) tab.disabled = !(interactive || looking);
  }

  return {
    mount(el, model, by) {
      if (root) unmount();
      host = el;
      shown = model;
      hand = by;
      build();
      host.append(root);
      measure();
      listen();
      off = shown.on("change", (event) => {
        if (event.by === "persona") {
          for (const ref of event.changed) {
            const at = place(ref);
            if (at && at.kind === "cells" && !at.whole && since.length < 200) since.push(at);
          }
        }
        render();
      });
      if (typeof ResizeObserver === "function") {
        tall = root.clientHeight;
        watcher = new ResizeObserver(() => {
          built.charts = "";
          built.heads = "";
          render();
          // A view that is not drawn at all (the sheet is not in front) has no height to compare.
          const shorter = root.clientHeight > 0 && root.clientHeight < tall;
          if (root.clientHeight > 0) tall = root.clientHeight;
          // A keyboard has come up over the sheet: the cell being filled is brought into the grid that is left.
          const at = shorter ? filling() : null;
          if (at) reveal(keyOf(at));
        });
        watcher.observe(root);
      }
      setInteractive(interactive);
    },
    unmount,
    locate,
    at: refAt,
    over: refOver,
    between: refBetween,
    reveal,
    setInteractive,
    setLooking,
    perform,
  };

  function unmount() {
    off();
    off = () => {};
    if (watcher) watcher.disconnect();
    watcher = null;
    window.removeEventListener("pointerup", onPointerUp);
    untwice();
    clearTimeout(fade);
    clearTimeout(noteTimer);
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    if (root) root.remove();
    root = null;
    host = null;
    shown = null;
    hand = null;
    persona = null;
    editing = null;
    lineWas = null;
    filled = null;
    since = [];
    lit.clear();
    typing.clear();
    cells = [];
    faces = [];
    colX = [];
    colW = [];
    Object.assign(built, { sheet: "", cols: 0, widths: "", frozen: 0, tabs: "", charts: "", heads: "" });
  }
}
