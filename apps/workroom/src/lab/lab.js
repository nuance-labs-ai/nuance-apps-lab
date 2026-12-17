/**
 * The lab: a floating panel where the attention model's thresholds and the
 * stage's camera are tuned by hand.
 *
 * The strip chart and the model's reason stay in view above four parts:
 * Trace (what the model last read), Thresholds (a slider for each), Timelines
 * (the labeled calls, graded under the thresholds now in force, to replay)
 * and Camera (the stage's custom properties). The lab decides nothing: it
 * reports what was moved and draws what it is told.
 */
import "./lab.css";

import { readRemark } from "../attention/lexicon.js";
import { defaults, settingsFrom } from "../attention/thresholds.js";
import { clock, createChart } from "./chart.js";
import { CAMERA, REMARKS, atDefault, bySet, cameraFrom, changed, cssNumber, cssValue, grouped, said, snapped, tail, tally, verdict, written } from "./knobs.js";

/** @typedef {import("./contract.js").Lab} Lab */
/** @typedef {import("./contract.js").LabParts} LabParts */
/** @typedef {import("./contract.js").LabFrame} LabFrame */
/** @typedef {import("./knobs.js").Knob} Knob */

/** The persona's name, for the row of the chart that shows when she speaks. */
const PERSONA = "Mira";

const PARTS = Object.freeze([
  { id: "trace", title: "Trace" },
  { id: "thresholds", title: "Thresholds" },
  { id: "timelines", title: "Timelines" },
  { id: "camera", title: "Camera" },
]);

/** While a slider is dragged, the timelines are graded again once it has been still this long. */
const GRADE_AFTER_MS = 90;
/** How many changes of pose the trace lists. */
const FLIPS_KEPT = 8;

const WORK = Object.freeze({ idle: "Idle", running: "Running", held: "Held" });

/** The lab's few pictures, drawn in the text's own colour. */
const ICONS = Object.freeze({
  pass: "M3.5 8.5l3 3 6-7",
  miss: "M4 4l8 8M12 4l-8 8",
  reset: "M4.2 6.2H10a3 3 0 010 6H6.4M4.2 6.2l2.4-2.4M4.2 6.2l2.4 2.4",
  more: "M6 4l4 4-4 4",
});

/**
 * @param {keyof typeof ICONS} name
 * @returns {SVGSVGElement}
 */
function icon(name) {
  const space = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(space, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("lab-icon");
  const path = document.createElementNS(space, "path");
  path.setAttribute("d", ICONS[name]);
  svg.append(path);
  return svg;
}

/**
 * @param {string} tag
 * @param {Record<string, string | boolean | number | null | undefined>} [attrs] `class`, `text`, and attributes; a `false` or
 *   `null` attribute is left off
 * @param {(Node | string | null | undefined)[]} [children]
 * @returns {HTMLElement}
 */
function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === false || value === null || value === undefined) continue;
    if (key === "class") node.className = String(value);
    else if (key === "text") node.textContent = String(value);
    else node.setAttribute(key, value === true ? "" : String(value));
  }
  for (const child of children) if (child !== null && child !== undefined) node.append(child);
  return node;
}

/** A timeline's title with the arrow that opens its reason: the arrow stays on the line of the last word. */
function titled(title) {
  const cut = title.lastIndexOf(" ");
  return [title.slice(0, cut + 1), el("span", { class: "lab-timeline-last" }, [title.slice(cut + 1), icon("more")])];
}

/** Writes text only when it differs, so a value that holds still costs nothing. */
function put(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

/**
 * One knob's row: its label, its value, a slider, and what raising it does.
 *
 * @param {Knob} knob
 * @param {number} value
 * @param {string} id unique on the page
 * @param {(value: number) => void} onMove
 * @returns {{element: HTMLElement, set: (value: number) => void}}
 */
function knobRow(knob, value, id, onMove) {
  const figure = el("span", { class: "lab-knob-figure" });
  const unit = el("span", { class: "lab-knob-unit" });
  const reset = el("button", { type: "button", class: "lab-knob-reset", "aria-label": `Put back the default, ${said(knob.value, knob.unit, knob.step)}`, title: `Default ${said(knob.value, knob.unit, knob.step)}` }, [icon("reset")]);
  const range = /** @type {HTMLInputElement} */ (
    el("input", { type: "range", class: "lab-knob-range", id, min: knob.min, max: knob.max, step: knob.step, "aria-describedby": `${id}-hint` })
  );
  const span = knob.max - knob.min || 1;
  const track = el("div", { class: "lab-knob-track" }, [range]);
  track.style.setProperty("--lab-default", String((knob.value - knob.min) / span));
  const element = el("div", { class: "lab-knob", "data-name": knob.name }, [
    el("label", { class: "lab-knob-label", for: id, text: knob.label }),
    el("output", { class: "lab-knob-value", for: id }, [figure, unit]),
    reset,
    track,
    el("p", { class: "lab-knob-hint", id: `${id}-hint`, text: knob.effect }),
  ]);

  function set(next) {
    const shown = written(next, knob.unit, knob.step);
    put(figure, shown.figure);
    put(unit, shown.unit);
    if (Number(range.value) !== next) range.value = String(next);
    range.setAttribute("aria-valuetext", said(next, knob.unit, knob.step));
    range.style.setProperty("--lab-fill", String((next - knob.min) / span));
    const moved = !atDefault(next, knob);
    element.dataset.changed = String(moved);
    reset.disabled = !moved;
  }

  range.addEventListener("input", () => onMove(snapped(Number(range.value), knob)));
  reset.addEventListener("click", () => onMove(knob.value));
  set(value);
  return { element, set };
}

/**
 * @param {LabParts} parts
 * @returns {Lab}
 */
export function createLab(parts) {
  const { root, room } = parts;
  const timelines = parts.timelines ?? [];
  let settings = settingsFrom(parts.settings);
  let open = false;
  let part = PARTS[0].id;
  /** @type {string | null} */
  let playingId = null;
  let destroyed = false;

  // What the trace last read.
  /** @type {LabFrame | null} */
  let last = null;
  let remark = "";
  /** @type {{t: number, to: string, why: string}[]} */
  let flipped = [];
  /** Counts the changes to the list of flips, so the list is built again only when it has changed. */
  let flipsAt = 0;
  let flipsDrawn = -1;

  // --- The frame of the panel: tabs, the chart and the reason, and the four parts ---

  root.classList.add("lab");
  root.dataset.part = part;
  if (!root.hasAttribute("aria-label") && !root.hasAttribute("aria-labelledby")) root.setAttribute("aria-label", "Lab");
  root.hidden = true;

  const tabs = PARTS.map((each) =>
    el("button", { type: "button", role: "tab", class: "lab-tab", id: `lab-tab-${each.id}`, "data-part": each.id, "aria-controls": `lab-part-${each.id}`, "aria-selected": "false", tabindex: "-1", text: each.title }),
  );
  const tablist = el("div", { class: "segmented lab-tabs", role: "tablist", "aria-label": "The lab's parts" }, tabs);

  const canvas = /** @type {HTMLCanvasElement} */ (el("canvas", { class: "lab-chart", role: "img", "aria-label": "The last 30 seconds of the pose, the pull, the glance, who spoke and the work's steps" }));
  const why = el("p", { class: "lab-why", text: "No call." });
  const live = el("div", { class: "lab-live" }, [canvas, why]);
  const chart = createChart(canvas, { names: { user: "You", agent: PERSONA } });
  chart.limits({ pullUp: settings.pullUp, pullDown: settings.pullDown });

  /** @type {Record<string, HTMLElement>} */
  const panels = {};
  for (const each of PARTS) {
    panels[each.id] = el("section", { class: "lab-part", id: `lab-part-${each.id}`, role: "tabpanel", "aria-labelledby": `lab-tab-${each.id}`, "data-part": each.id, tabindex: "0" });
  }

  // --- Trace --------------------------------------------------------------------

  const tile = (name) => {
    const value = el("dd", { class: "lab-tile-value", text: "–" });
    return { value, element: el("div", { class: "lab-tile" }, [el("dt", { class: "label lab-tile-name", text: name }), value]) };
  };
  const tiles = { pose: tile("Pose"), work: tile("Work"), pull: tile("Pull"), glance: tile("Glance") };
  const heardKind = el("span", { class: "lab-heard-kind", text: REMARKS.none });
  const heardWords = el("p", { class: "lab-heard-words" });
  const flipList = el("ol", { class: "lab-flips" });
  const flipNone = el("p", { class: "lab-empty", text: "The pose has not changed in this call." });
  const swatch = (kind, text) => el("li", { class: "lab-key" }, [el("span", { class: "lab-swatch", "data-kind": kind, "aria-hidden": "true" }), text]);
  panels.trace.append(
    el("dl", { class: "lab-tiles" }, [tiles.pose.element, tiles.work.element, tiles.pull.element, tiles.glance.element]),
    el("ul", { class: "lab-keys", "aria-label": "What the chart's marks mean" }, [swatch("depth", "Depth"), swatch("flat", "Flat"), swatch("held", "Work held"), swatch("flip", "Flip"), swatch("step", "Step")]),
    el("div", { class: "lab-heard" }, [el("h3", { class: "label lab-heading" }, ["Your last remark", heardKind]), heardWords]),
    el("div", { class: "lab-log" }, [el("h3", { class: "label lab-heading", text: "Changes of pose" }), flipNone, flipList]),
  );

  // --- Thresholds ---------------------------------------------------------------

  const tallyLine = () => {
    const pass = el("strong", { class: "lab-tally-pass" });
    const rest = el("span");
    return { pass, rest, element: el("p", { class: "lab-tally" }, [pass, rest]) };
  };
  const cost = tallyLine();
  const costNote = el("p", { class: "lab-note" });
  const thresholdDefaults = el("button", { type: "button", class: "btn lab-defaults", text: "Defaults" });
  /** @type {Record<string, {element: HTMLElement, set: (value: number) => void}>} */
  const thresholdRows = {};
  panels.thresholds.append(el("div", { class: "lab-tools" }, [el("div", { class: "lab-tools-text" }, [cost.element, costNote]), thresholdDefaults]));
  for (const group of grouped()) {
    const rows = group.knobs.map((knob) => {
      const row = knobRow(/** @type {Knob} */ (knob), settings[knob.name], `lab-threshold-${knob.name}`, (value) => moveThreshold(knob.name, value));
      thresholdRows[knob.name] = row;
      return row.element;
    });
    panels.thresholds.append(el("div", { class: "lab-group", "data-group": group.id }, [el("h3", { class: "label lab-heading", text: group.title }), ...rows]));
  }

  // --- Timelines ----------------------------------------------------------------

  const score = tallyLine();
  const scoreNote = el("p", { class: "lab-note" });
  /** @type {Record<string, {element: HTMLElement, mark: HTMLElement, facts: HTMLElement, play: HTMLElement, bar: HTMLElement}>} */
  const timelineRows = {};
  /** @type {{set: string, count: HTMLElement, ids: string[]}[]} */
  const setCounts = [];
  if (timelines.length) {
    panels.timelines.append(el("div", { class: "lab-tools" }, [el("div", { class: "lab-tools-text" }, [score.element, scoreNote])]));
    for (const group of bySet(timelines)) {
      const count = el("span", { class: "lab-set-count" });
      setCounts.push({ set: group.set, count, ids: group.entries.map((entry) => entry.id) });
      const list = el("ul", { class: "lab-timelines" });
      for (const entry of group.entries) {
        const key = `lab-timeline-${entry.id}`;
        const mark = el("span", { class: "lab-mark" });
        const title = el("button", { type: "button", class: "lab-timeline-title", "aria-expanded": "false", "aria-controls": `${key}-why` }, titled(entry.title));
        const facts = el("p", { class: "lab-timeline-facts" });
        const play = el("button", { type: "button", class: "btn lab-play", "aria-pressed": "false", text: "Play" });
        const reason = el("p", { class: "lab-timeline-why", id: `${key}-why`, text: entry.why, hidden: true });
        const bar = el("span", { class: "lab-progress", "aria-hidden": "true" });
        const element = el("li", { class: "lab-timeline", "data-id": entry.id, "data-playing": "false" }, [mark, title, facts, play, reason, bar]);
        title.addEventListener("click", () => {
          reason.hidden = !reason.hidden;
          title.setAttribute("aria-expanded", String(!reason.hidden));
        });
        play.addEventListener("click", () => (playingId === entry.id ? parts.onStop() : parts.onPlay(entry.id)));
        timelineRows[entry.id] = { element, mark, facts, play, bar };
        list.append(element);
      }
      panels.timelines.append(el("div", { class: "lab-set", "data-set": group.set }, [el("h3", { class: "label lab-heading" }, [group.title, count]), list]));
    }
  } else {
    panels.timelines.append(el("p", { class: "lab-empty", text: "No labeled timelines are loaded, so there is nothing to replay or to grade the thresholds against." }));
    cost.element.hidden = true;
  }

  // --- Camera -------------------------------------------------------------------

  // The stylesheet's own values are the defaults: they are read from the room with no override on it.
  for (const knob of CAMERA) room.style.removeProperty(knob.name);
  const sheet = getComputedStyle(room);
  const cameraKnobs = CAMERA.map((knob) => {
    const value = cssNumber(sheet.getPropertyValue(knob.name)) ?? knob.value;
    return { ...knob, value, min: Math.min(knob.min, value), max: Math.max(knob.max, value) };
  });
  /** @type {Record<string, number>} */
  const cameraValues = {};
  /** @type {Record<string, {element: HTMLElement, set: (value: number) => void}>} */
  const cameraRows = {};
  const cameraNote = el("p", { class: "lab-note" });
  const cameraDefaults = el("button", { type: "button", class: "btn lab-defaults", text: "Defaults" });
  panels.camera.append(
    el("div", { class: "lab-tools" }, [el("div", { class: "lab-tools-text" }, [el("p", { class: "lab-tally", text: "The stage's camera" }), cameraNote]), cameraDefaults]),
    el("p", { class: "lab-hint", text: "The camera shows in depth. Hold the stage there with the Stage control while you tune it." }),
  );
  const cameraGroup = el("div", { class: "lab-group" });
  for (const knob of cameraKnobs) {
    const kept = cssNumber(parts.camera?.[knob.name]);
    cameraValues[knob.name] = kept === null ? knob.value : snapped(kept, knob);
    const row = knobRow(knob, cameraValues[knob.name], `lab-camera${knob.name.replace("--stage", "")}`, (value) => moveCamera(knob, value));
    cameraRows[knob.name] = row;
    cameraGroup.append(row.element);
    writeCamera(knob);
  }
  panels.camera.append(cameraGroup);

  root.append(el("h2", { class: "visually-hidden", text: "Lab" }), tablist, live, ...PARTS.map((each) => panels[each.id]));

  // --- Reporting what was moved ---------------------------------------------------

  /** At most one report a frame while a slider is dragged; the last value always gets out. */
  function soon(report) {
    let frame = 0;
    return {
      ask() {
        if (!frame) {
          frame = window.requestAnimationFrame(() => {
            frame = 0;
            if (!destroyed) report();
          });
        }
      },
      drop() {
        if (frame) window.cancelAnimationFrame(frame);
        frame = 0;
      },
    };
  }
  const reportSettings = soon(() => parts.onSettings({ ...settings }));
  const reportCamera = soon(() => parts.onCamera(cameraFrom(cameraValues, cameraKnobs)));

  // --- Grading ------------------------------------------------------------------

  /** @type {Map<string, {ok: boolean, flips: number, maxFlips: number, missMs: number} | null>} */
  const grades = new Map();
  /** @type {number | null} how many pass at the defaults */
  let passAtDefaults = null;
  let stale = true;
  let gradeTimer = 0;

  /** A timeline the page cannot grade is shown as ungraded, and counts as neither a pass nor a miss. */
  function gradeOf(id, under) {
    try {
      return parts.grade(id, { ...under }) ?? null;
    } catch {
      return null;
    }
  }

  function regrade() {
    gradeTimer = 0;
    if (!open) {
      stale = true;
      return;
    }
    stale = false;
    for (const entry of timelines) grades.set(entry.id, gradeOf(entry.id, settings));
    const moved = changed(settings).length;
    if (timelines.length && passAtDefaults === null) {
      const base = moved ? timelines.map((entry) => gradeOf(entry.id, defaults())) : timelines.map((entry) => grades.get(entry.id));
      passAtDefaults = base.filter((grade) => grade?.ok).length;
    }
    drawGrades();
  }

  function gradeSoon() {
    stale = true;
    if (gradeTimer) window.clearTimeout(gradeTimer);
    gradeTimer = window.setTimeout(regrade, GRADE_AFTER_MS);
  }

  function drawGrades() {
    const moved = changed(settings).length;
    const graded = timelines.map((entry) => grades.get(entry.id)).filter(Boolean);
    const { pass, total } = tally(/** @type {{ok: boolean}[]} */ (graded));
    for (const line of [cost, score]) {
      put(line.pass, String(pass));
      put(line.rest, ` of ${total} ${line === cost ? "timelines pass" : "pass"}`);
      line.element.dataset.ok = String(pass === total);
    }
    const count = moved === 0 ? "No threshold changed" : `${moved} ${moved === 1 ? "threshold" : "thresholds"} changed`;
    const base = moved && passAtDefaults !== null ? `${passAtDefaults} pass at the defaults` : "";
    put(costNote, base ? `${count} · ${base}` : count);
    put(scoreNote, moved ? `Under your thresholds${base ? ` · ${base}` : ""}` : "Under the default thresholds");
    thresholdDefaults.disabled = moved === 0;

    for (const group of setCounts) {
      const here = group.ids.map((id) => grades.get(id)).filter(Boolean);
      put(group.count, `${here.filter((grade) => grade.ok).length} of ${here.length}`);
    }
    for (const entry of timelines) {
      const row = timelineRows[entry.id];
      const grade = grades.get(entry.id);
      const state = grade ? (grade.ok ? "pass" : "miss") : "none";
      if (row.element.dataset.grade !== state) {
        row.element.dataset.grade = state;
        row.mark.replaceChildren(...(grade ? [icon(grade.ok ? "pass" : "miss")] : []));
        row.mark.setAttribute("aria-label", grade ? (grade.ok ? "Passes" : "Misses") : "Not graded");
        row.mark.setAttribute("role", "img");
      }
      const length = clock(entry.end);
      if (!grade) {
        put(row.facts, `Not graded · ${length}`);
        continue;
      }
      const words = verdict(grade);
      put(row.facts, [words.flips, words.miss, length].filter(Boolean).join(" · "));
      row.facts.dataset.flips = String(grade.flips > grade.maxFlips);
    }
  }

  // --- Moving things ------------------------------------------------------------

  function moveThreshold(name, value) {
    if (settings[name] === value) return;
    settings = { ...settings, [name]: value };
    thresholdRows[name].set(value);
    chart.limits({ pullUp: settings.pullUp, pullDown: settings.pullDown });
    reportSettings.ask();
    gradeSoon();
    drawMoved();
  }

  /** Whether there is anything for Defaults to put back: known at once, without waiting for the grades. */
  function drawMoved() {
    thresholdDefaults.disabled = changed(settings).length === 0;
  }

  thresholdDefaults.addEventListener("click", () => {
    settings = defaults();
    for (const [name, row] of Object.entries(thresholdRows)) row.set(settings[name]);
    chart.limits({ pullUp: settings.pullUp, pullDown: settings.pullDown });
    reportSettings.ask();
    drawMoved();
    regrade();
  });

  function writeCamera(knob) {
    const value = cameraValues[knob.name];
    if (atDefault(value, knob)) room.style.removeProperty(knob.name);
    else room.style.setProperty(knob.name, cssValue(knob, value));
  }

  function drawCamera() {
    const moved = cameraKnobs.filter((knob) => !atDefault(cameraValues[knob.name], knob)).length;
    put(cameraNote, moved === 0 ? "As the stylesheet has it" : `${moved} ${moved === 1 ? "value" : "values"} changed`);
    cameraDefaults.disabled = moved === 0;
  }

  function moveCamera(knob, value) {
    if (cameraValues[knob.name] === value) return;
    cameraValues[knob.name] = value;
    cameraRows[knob.name].set(value);
    writeCamera(knob);
    drawCamera();
    reportCamera.ask();
  }

  cameraDefaults.addEventListener("click", () => {
    for (const knob of cameraKnobs) {
      cameraValues[knob.name] = knob.value;
      cameraRows[knob.name].set(knob.value);
      room.style.removeProperty(knob.name);
    }
    drawCamera();
    reportCamera.ask();
  });

  // --- The parts' tabs ------------------------------------------------------------

  function show(next) {
    part = next;
    root.dataset.part = next;
    for (const tab of tabs) {
      const on = tab.dataset.part === next;
      tab.setAttribute("aria-selected", String(on));
      tab.tabIndex = on ? 0 : -1;
    }
    for (const each of PARTS) panels[each.id].hidden = each.id !== next;
    drawTrace();
  }

  tablist.addEventListener("click", (event) => {
    const tab = /** @type {HTMLElement} */ (event.target).closest("[role=tab]");
    if (tab) show(/** @type {HTMLElement} */ (tab).dataset.part);
  });
  tablist.addEventListener("keydown", (event) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const index = PARTS.findIndex((each) => each.id === part);
    const next = PARTS[(index + step + PARTS.length) % PARTS.length].id;
    show(next);
    tabs.find((tab) => tab.dataset.part === next)?.focus();
  });

  // --- Drawing what the model last read -------------------------------------------

  function drawTrace() {
    if (!open) return;
    const reading = last?.reading;
    put(why, reading?.why ?? "No call.");
    if (playingId && timelineRows[playingId] && part === "timelines") {
      const entry = timelines.find((each) => each.id === playingId);
      const share = entry && last ? Math.min(1, Math.max(0, last.t / entry.end)) : 0;
      timelineRows[playingId].bar.style.setProperty("--lab-progress", share.toFixed(3));
    }
    if (part !== "trace") return;
    put(tiles.pose.value, reading ? (reading.pose === "depth" ? "Depth" : "Flat") : "–");
    tiles.pose.element.dataset.state = reading?.pose ?? "";
    put(tiles.work.value, reading ? WORK[reading.work] : "–");
    tiles.work.element.dataset.state = reading?.work ?? "";
    put(tiles.pull.value, last ? last.meters.pull.toFixed(2) : "–");
    tiles.pull.element.dataset.state = last && last.meters.pull >= settings.pullUp ? "full" : "";
    put(tiles.glance.value, reading ? `${Math.round(reading.glance * 100)}%` : "–");
    put(heardWords, remark ? tail(remark) : "Nothing heard yet.");
    heardWords.dataset.empty = String(!remark);
    put(heardKind, REMARKS[remark ? readRemark(remark).kind : "none"]);
    if (flipsDrawn !== flipsAt) {
      flipsDrawn = flipsAt;
      flipNone.hidden = flipped.length > 0;
      flipList.replaceChildren(
        ...flipped.map((flip) =>
          el("li", { class: "lab-flip", "data-to": flip.to }, [
            el("span", { class: "lab-flip-time", text: clock(flip.t, true) }),
            el("span", { class: "lab-flip-to", text: flip.to === "depth" ? "Depth" : "Flat" }),
            el("span", { class: "lab-flip-why", text: flip.why }),
          ]),
        ),
      );
    }
  }

  function forget() {
    last = null;
    remark = "";
    flipped = [];
    flipsAt += 1;
  }

  show(part);
  drawCamera();
  drawMoved();

  return {
    frame(frame) {
      if (destroyed) return;
      // Time running backwards is a new call, whether or not the page said so.
      if (frame.signal?.type === "call.start" || (last && frame.t < last.t)) forget();
      if (last && frame.reading.pose !== last.reading.pose) {
        flipped = [{ t: frame.t, to: frame.reading.pose, why: frame.reading.why }, ...flipped].slice(0, FLIPS_KEPT);
        flipsAt += 1;
      }
      if (frame.signal?.type === "user.words" || frame.signal?.type === "user.turn") remark = frame.signal.text;
      last = frame;
      chart.push(frame);
      drawTrace();
    },
    clear() {
      forget();
      chart.clear();
      drawTrace();
    },
    thresholds(next) {
      if (destroyed) return;
      settings = { ...next };
      for (const [name, row] of Object.entries(thresholdRows)) row.set(settings[name]);
      chart.limits({ pullUp: settings.pullUp, pullDown: settings.pullDown });
      drawMoved();
      gradeSoon();
    },
    open(on) {
      open = Boolean(on) && !destroyed;
      root.hidden = !open;
      chart.show(open);
      if (!open) return;
      drawTrace();
      if (stale) regrade();
    },
    playing(id) {
      playingId = id && timelineRows[id] ? id : null;
      for (const [each, row] of Object.entries(timelineRows)) {
        const on = each === playingId;
        row.element.dataset.playing = String(on);
        row.play.setAttribute("aria-pressed", String(on));
        put(row.play, on ? "Stop" : "Play");
        if (!on) row.bar.style.removeProperty("--lab-progress");
      }
      drawTrace();
    },
    destroy() {
      destroyed = true;
      open = false;
      if (gradeTimer) window.clearTimeout(gradeTimer);
      reportSettings.drop();
      reportCamera.drop();
      chart.destroy();
      root.replaceChildren();
      root.classList.remove("lab");
      delete root.dataset.part;
      root.hidden = true;
    },
  };
}
