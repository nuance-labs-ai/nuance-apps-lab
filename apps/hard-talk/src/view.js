/**
 * Draws the screen from what the handlers returned. No state of its own beyond
 * the DOM: every function takes what it draws.
 */
import { growFrom, places, pulse, riseIn, settle, slideFrom, stagger, swap, visibleRect } from "./motion.js";
import { LEVELS, PERSONA, SCENARIOS } from "./tools/index.js";

const NAME = PERSONA.name;

export { calm } from "./motion.js";

const el = (id) => document.getElementById(id);

/** A short settle when words in place change, so the eye sees that they did. */
const refresh = settle;

/** What sits below the cards that come and go in the side column, and slides when one arrives or leaves. */
const below = () => places([el("transcript-card")]);

const MOOD_WORDS = Object.freeze({
  open: "Open",
  calm: "Calm",
  guarded: "Guarded",
  annoyed: "Annoyed",
  defensive: "Defensive",
  softening: "Softening",
  convinced: "Convinced",
});

export const OUTCOME_WORDS = Object.freeze({
  got_it: "Got it",
  partway: "Partway there",
  not_yet: "Not yet",
});

/**
 * Arrow keys move the pick within a radio group, and Tab enters the group at
 * the picked one: the keyboard pattern people expect of radios.
 */
function rove(group, buttons, pickAt) {
  group.addEventListener("keydown", (event) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    const at = buttons.indexOf(document.activeElement);
    if (!step || at === -1) return;
    event.preventDefault();
    const next = (at + step + buttons.length) % buttons.length;
    pickAt(next);
    buttons[next].focus();
  });
}

/**
 * Each conversation's mark, a small figure in dots on a 28-unit square: steps up for a raise, an arrow that
 * turns back for a return, a cross for a no, a speech bubble for feedback. No ring: a ring of dots reads as
 * something loading.
 */
const GLYPHS = Object.freeze({
  raise: [[4, 23], [9, 23], [9, 18], [14, 18], [14, 13], [19, 13], [19, 8], [24, 8]],
  refund: [[4, 9], [8, 5], [8, 13], [12, 9], [17, 9], [21, 11], [23, 16], [20, 21], [14, 22], [8, 22]],
  "say-no": [[6, 6], [10, 10], [14, 14], [18, 18], [22, 22], [22, 6], [18, 10], [10, 18], [6, 22]],
  feedback: [[5, 6], [11, 6], [17, 6], [23, 6], [23, 12], [23, 18], [17, 18], [11, 18], [5, 18], [5, 12], [8, 24]],
});

function glyph(id) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 28 28");
  svg.setAttribute("class", "glyph");
  svg.setAttribute("aria-hidden", "true");
  for (const [i, [cx, cy]] of (GLYPHS[id] ?? GLYPHS.feedback).entries()) {
    const dot = document.createElementNS(ns, "circle");
    // Its place in the pop that runs when the card is picked.
    dot.style.setProperty("--i", String(i));
    dot.setAttribute("cx", String(cx));
    dot.setAttribute("cy", String(cy));
    dot.setAttribute("r", "2");
    dot.setAttribute("fill", "currentColor");
    svg.append(dot);
  }
  return svg;
}

/** Mark the picked button in a radio group, and make it the one Tab lands on. */
function mark(buttons, isPicked) {
  for (const button of buttons) {
    const picked = isPicked(button);
    button.setAttribute("aria-checked", String(picked));
    button.tabIndex = picked ? 0 : -1;
  }
}

/** The scenario cards and the level switch, with the current pick marked. */
export function drawPicker({ scenario, level }, onPick) {
  const box = el("scenarios");
  const levels = Object.keys(LEVELS).map((id) => el(`level-${id}`));
  if (box.childElementCount === 0) {
    for (const one of Object.values(SCENARIOS)) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "scenario";
      button.id = `pick-${one.id}`;
      button.setAttribute("role", "radio");
      button.dataset.scenario = one.id;
      // One sentence in two tones: the conversation in ink, the situation in grey.
      const say = document.createElement("span");
      say.className = "say";
      const title = document.createElement("b");
      title.textContent = `${one.title}.`;
      say.append(title, ` ${one.blurb}`);
      const foot = document.createElement("span");
      foot.className = "foot";
      const who = document.createElement("span");
      who.className = "who";
      who.textContent = `${one.other} · ${one.plate}`;
      foot.append(glyph(one.id), who);
      button.append(say, foot);
      button.addEventListener("click", () => onPick({ scenario: one.id }));
      box.append(button);
    }
    for (const button of levels) button.addEventListener("click", () => onPick({ level: button.dataset.level }));
    const cards = [...box.children];
    rove(box, cards, (at) => onPick({ scenario: cards[at].dataset.scenario }));
    rove(levels[0].parentElement, levels, (at) => onPick({ level: levels[at].dataset.level }));
  }
  mark([...box.children], (button) => button.dataset.scenario === scenario);
  mark(levels, (button) => button.dataset.level === level);
  // The thumb slides to the picked half.
  levels[0].parentElement.dataset.level = level;
  const blurb = el("level-blurb");
  if (blurb.textContent !== LEVELS[level].blurb) {
    const first = blurb.textContent === "";
    blurb.textContent = LEVELS[level].blurb;
    if (!first) refresh(blurb);
  }
}

/** The chip on her frame: who she is right now. */
function plate(name, role) {
  if (el("plate-name").textContent === name && el("plate-role").textContent === role) return;
  el("plate-name").textContent = name;
  el("plate-role").textContent = role;
  refresh(el("nameplate"));
}

/** Where the picked conversation's card is now: where its scene will grow from, read before anything moves. */
export const pickedRect = ({ scenario }) => visibleRect(el(`pick-${scenario}`));

/** Swap the picker for the scene card when a rehearsal starts; it grows out of the card the person picked (`from`). */
export function openScene({ scenario, level }, from = null) {
  const s = SCENARIOS[scenario];
  el("picker").hidden = true;
  el("debrief").hidden = true;
  el("scene").hidden = false;
  growFrom(el("scene"), from);
  el("scene-title").textContent = `${s.title} · ${LEVELS[level].title}`;
  el("scene-who").textContent = s.role.split(",")[0];
  el("scene-role").textContent = s.plate;
  plate(`${NAME} as ${s.other}`, s.plate);
  el("beats").replaceChildren();
  el("last-tip").hidden = true;
  drawMood({ mood: "calm", tension: 5, beat: null });
  // No reading until she gives one: a neutral badge and no knob on the meter.
  el("mood").dataset.mood = "waiting";
  el("mood").textContent = "Waiting…";
  el("meter").dataset.reading = "none";
  el("meter").setAttribute("aria-valuenow", "5");
  el("meter").setAttribute("aria-valuetext", "No reading yet");
}

/**
 * A second run in the same session: the meter comes back, with an empty path, she is in the role again, and
 * the first run's tip (`tip`) is there to try.
 */
export function reopenScene({ scenario }, tip = null) {
  const s = SCENARIOS[scenario];
  const moved = below();
  el("beats").replaceChildren();
  plate(`${NAME} as ${s.other}`, s.plate);
  const last = el("last-tip");
  last.hidden = !tip;
  last.textContent = tip ? `This time, try: ${tip}` : "";
  swap(
    () => {
      el("debrief").hidden = true;
      el("scene").hidden = false;
      if (tip) riseIn(last, { delay: 220 });
      slideFrom(moved);
    },
    { out: el("debrief"), into: el("scene") },
  );
}

/** She has stepped out of the role for the debrief: her frame says it is she who speaks. */
export function stepOut() {
  plate(NAME, "your rehearsal partner");
}

/** Back to the picker when a rehearsal ends; a debrief, if any, stays. */
export function closeScene() {
  const from = visibleRect(el("scene"));
  el("scene").hidden = true;
  el("picker").hidden = false;
  plate(NAME, "your rehearsal partner");
  const picked = el("scenarios").querySelector('[aria-checked="true"]');
  if (from && picked) growFrom(picked, from, { duration: 420 });
}

/** How hard they push back, as the meter's three colours: agree, in between, push. */
const band = (tension) => (tension <= 3 ? "agree" : tension <= 6 ? "mid" : "push");

/**
 * One mood reading: the meter, the badge, and a beat in the list; with `other` (who she plays), it is also
 * said to a screen reader.
 */
export function drawMood({ mood, tension, beat }, { other = null } = {}) {
  const badge = el("mood");
  const word = MOOD_WORDS[mood] ?? mood;
  const changed = badge.textContent !== word;
  badge.dataset.mood = mood;
  badge.dataset.band = band(tension);
  badge.textContent = word;
  // Only a reading of hers moves anything: the placeholder a new scene starts with arrives quietly.
  if (other) {
    if (changed) settle(badge);
    pulse(el("scene"), `var(--${{ agree: "green-line", mid: "gold", push: "amber" }[band(tension)]})`);
  }
  // The stylesheet moves the knob from this, on a spring.
  const meter = el("meter");
  meter.style.setProperty("--tension", String(tension));
  meter.dataset.reading = "yes";
  meter.setAttribute("aria-valuenow", String(tension));
  meter.setAttribute("aria-valuetext", `${MOOD_WORDS[mood] ?? mood}, ${tension} of 10`);
  if (other) el("mood-news").textContent = `${other} is ${(MOOD_WORDS[mood] ?? mood).toLowerCase()}${beat ? `: ${beat}` : ""}.`;
  // A new beat makes the card taller: what is under it slides down rather than jumps.
  const moved = beat ? below() : null;
  if (beat) {
    const item = document.createElement("li");
    item.dataset.mood = mood;
    item.dataset.band = band(tension);
    const word = document.createElement("b");
    word.textContent = MOOD_WORDS[mood] ?? mood;
    const text = document.createElement("span");
    text.textContent = beat;
    item.append(word, text);
    el("beats").append(item);
    slideFrom(moved);
  }
}

/** A quote of theirs, tagged as their words or a paraphrase; `said` for a line to change, which is not praised. */
function quoteNode(one, { said = false } = {}) {
  const node = document.createElement("span");
  node.className = `quote ${one.heard ? "heard" : "paraphrase"}${said ? " said" : ""}`;
  node.textContent = `“${one.quote}”`;
  return node;
}

/** The debrief card. */
export function drawDebrief(card) {
  const moved = below();
  const outcome = el("outcome");
  outcome.dataset.outcome = card.outcome;
  outcome.textContent = OUTCOME_WORDS[card.outcome];
  el("heard-count").textContent = card.quotes > 0 ? `${card.heard} of ${card.quotes} quotes are your exact words` : "";
  el("headline").textContent = card.headline;
  el("went-well").replaceChildren(
    ...card.wentWell.map((one) => {
      const item = document.createElement("li");
      if (one.quote) item.append(quoteNode(one));
      const why = document.createElement("span");
      why.className = "why";
      why.textContent = one.why;
      item.append(why);
      return item;
    }),
  );
  el("try-next").replaceChildren(
    ...card.tryNext.map((one) => {
      const item = document.createElement("li");
      if (one.quote) item.append(quoteNode(one, { said: true }));
      const tip = document.createElement("span");
      tip.textContent = one.tip;
      item.append(tip);
      return item;
    }),
  );
  // What it says is set; now the scene lifts away and the debrief rises in its place, a section at a time.
  const debrief = el("debrief");
  swap(
    () => {
      el("scene").hidden = true;
      debrief.hidden = false;
      stagger(debrief.querySelectorAll(":scope > .debrief-head, #headline, :scope > .share, :scope > .label, #went-well > li, #try-next > li"), { from: 120, step: 55, distance: 8 });
      slideFrom(moved);
    },
    { out: el("scene"), into: debrief },
  );
}

/**
 * Her ground from her own backdrop: where a short window makes her frame wider than her video, the sides
 * carry on her video's edges instead of meeting them at a seam. Read from two small strips of one frame.
 */
export function matchGround(video) {
  const w = video.videoWidth;
  const h = video.videoHeight;
  if (!w || !h) return;
  const canvas = document.createElement("canvas");
  canvas.width = 2;
  canvas.height = 2;
  const ctx = canvas.getContext("2d");
  // Averaged over each strip, not sampled at one point of it: noise in her backdrop does not tint the ground.
  ctx.imageSmoothingQuality = "high";
  const strip = Math.max(1, Math.round(w * 0.02));
  try {
    // Each strip scaled to one pixel: the top tenth of each edge, and the band at three fifths, above her shoulders.
    for (const [x, col] of [[0, 0], [w - strip, 1]]) {
      ctx.drawImage(video, x, 0, strip, Math.round(h * 0.1), col, 0, 1, 1);
      ctx.drawImage(video, x, Math.round(h * 0.55), strip, Math.round(h * 0.1), col, 1, 1, 1);
    }
    const px = ctx.getImageData(0, 0, 2, 2).data;
    const mix = (row) => `rgb(${[0, 1, 2].map((c) => Math.round((px[row * 8 + c] + px[row * 8 + 4 + c]) / 2)).join(" ")})`;
    el("stage").style.setProperty("--her-ground", `linear-gradient(180deg, ${mix(0)} 5%, ${mix(1)} 60%)`);
  } catch {
    // A frame the page may not read keeps the default ground.
  }
}

/** Back to the ground her still was made for. */
export function clearGround() {
  el("stage").style.removeProperty("--her-ground");
}

/** A line as a person would write it: without the stray punctuation speech recognition sometimes puts first. */
export const tidy = (text) => String(text ?? "").replace(/^[\s.,;:!?…-]+/, "");

/**
 * The transcript: lines of {who: "you"|"them", text}. `herName(n)` names her line after the person's n-th
 * turn (hers, or the character she plays). Her turn cut off by theirs reads as cut off.
 */
export function drawTranscript(lines, herName) {
  const box = el("transcript");
  const shown = lines.map((line) => ({ ...line, text: tidy(line.text) })).filter((line) => line.text !== "");
  const before = box.childElementCount;
  let yours = 0;
  box.replaceChildren(
    ...shown.map((line, i) => {
      const row = document.createElement("div");
      row.className = `line ${line.who}`;
      const who = document.createElement("span");
      who.className = "who";
      if (line.who === "you") yours += 1;
      who.textContent = line.who === "you" ? "You" : herName(yours);
      const text = document.createElement("span");
      const cutOff = line.who === "them" && shown[i + 1]?.who === "you" && !/[.!?…"”)]$/.test(line.text);
      text.textContent = cutOff ? `${line.text.replace(/[\s,;:–-]+$/, "")}…` : line.text;
      row.append(who, text);
      return row;
    }),
  );
  box.scrollTop = box.scrollHeight;
  const card = el("transcript-card");
  const appearing = card.hidden && shown.length > 0;
  card.hidden = shown.length === 0;
  if (appearing) riseIn(card);
  else if (before > 0) for (const row of [...box.children].slice(before)) riseIn(row, { distance: 6, duration: 240 });
}
