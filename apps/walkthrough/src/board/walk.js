/**
 * What stands under the board's pane while a walkthrough is laid on it, at
 * every altitude: the stop's card, with the words written for the stop, and
 * the foot, with the buttons that move through the walkthrough, the line
 * that says what it is doing, and the line that says who has the board.
 *
 * Both are drawn from the view they are given and decide nothing: a press is
 * passed on, and the next view says what came of it. They change only what
 * changed, so the focus and a note the person opened stay where they are.
 *
 * The card shows the stop in play, or at a walkthrough's end its last stop,
 * ticked. While the person has picked another stop it shows that one, in
 * their colour, with the way to have it explained; the line in the foot goes
 * on saying where the walkthrough is.
 *
 * A walkthrough's own words are here too: the line beside the buttons, where
 * a stop is, a stop's name for whoever cannot see it, and the walkthrough as
 * Markdown, to keep.
 */
import { lineRange } from "../code.js";
import { fileLabels, flowOf, placesOf } from "../map/flow.js";
import { lower } from "../names.js";
import { drawClose } from "../pr/close.js";
import { PR } from "../pr/words.js";

// The file each stop names is read where the chart reads it; it is given out from here too, with a
// walkthrough's other words.
export { fileLabels };

/** @typedef {import("../guide.js").Walk} Walk */
/** @typedef {import("./place.js").View} View */

const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const button = (className, text, onClick) => {
  const node = make("button", className, text);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
};
/** Write `text` into `node` only when it differs, so nothing that reads the page hears the same words again. */
const put = (node, text) => {
  if (node.textContent !== text) node.textContent = text;
};
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
/** Words as a sentence: with a full stop, unless they end a sentence already. */
const closed = (text) => (/[.!?…]$/.test(text) ? text : `${text}.`);

/** The words of a state line that point at the stop's own words: a board with no room to show those leaves these out. */
const HERE = ", so read it here";
/** What a stop to read adds for whoever has the time: a board with room for one line leaves it out. */
const REST = " The board moves on by itself. Pause to take your time.";
/** The same on a board apart from the call, which has no Pause to press. */
const REST_APART = " The board moves on by itself.";

/** What the guide is doing at a stop, said after the stop's count. */
const DOING = {
  "lead-in": (name) => `${name} is about to start`,
  asked: (name) => `${name} is coming to it`,
  telling: (name) => `${name} is explaining`,
  reading: (name, last) => `${name} isn't saying this one aloud${HERE}.${last ? "" : REST}`,
  paused: () => "paused · say “go on” or press Resume",
  idle: () => "the end",
};

/** Why the guide paused, for a guide that says why. */
const PAUSED = {
  pressed: () => "Paused: you pressed Pause",
  "cut-in": () => "Paused: you cut in",
  typed: () => "Paused: you typed a question",
  long: (name) => `Paused: ${name} spoke for a long time. Press Resume to go on`,
  ended: () => "Paused: the call ended",
};

/**
 * What a board apart from the call says in place of the words that name a button it does not have: the
 * walkthrough's buttons are the call's, and what moves it from there is said aloud.
 */
const SAID_APART = {
  paused: () => "paused · say “go on”",
  long: (name) => `Paused: ${name} spoke for a long time. Say “go on”`,
  reading: (name, last) => `${name} isn't saying this one aloud${HERE}.${last ? "" : REST_APART}`,
};

/** The words of a clause that stand in elements of their own, for the stylesheet to leave out where a board has no room for what they say. */
const APART = [
  [HERE, "transport-here"],
  [REST, "transport-rest"],
  [REST_APART, "transport-rest"],
];

/** Write a clause of the state line into `node`, only when it differs, with the words of `APART` set apart. */
function clause(node, text) {
  if (node.textContent === text) return;
  let parts = [text];
  for (const [words, name] of APART) {
    parts = parts.flatMap((part) => {
      const at = typeof part === "string" ? part.indexOf(words) : -1;
      return at === -1 ? [part] : [part.slice(0, at), make("span", name, words), part.slice(at + words.length)];
    });
  }
  node.replaceChildren(...parts.filter((part) => part !== ""));
}

/** The main button's faces: what it says, by what a press would do. */
const FACES = { pause: "Pause", resume: "Resume", explain: "Explain from here", over: "Start over" };

/**
 * What the line beside the buttons says a walkthrough is doing.
 *
 * @param {object} given
 * @param {string} given.phase the guide's phase, or `apart` for a walkthrough the guide is not playing
 * @param {string} [given.why] why the guide paused, when it says: `pressed`, `cut-in`, `typed`, `long` or
 *   `ended`
 * @param {boolean} [given.elsewhere] whether the guide is playing another walkthrough, for one it is not on
 * @param {number} given.at the stop, counted from 0
 * @param {number} given.of how many stops there are
 * @param {string} given.name the persona's name
 * @param {boolean} [given.apart] the line is on a board apart from the call, which has none of the
 *   walkthrough's buttons: it names none
 * @returns {{count: string, doing: string}} the stop's count, which comes first, and what follows it; `doing`
 *   is empty when there is nothing to add
 */
export function stateLine({ phase, why, elsewhere = false, at, of, name, apart = false }) {
  const count = `Stop ${at + 1} of ${of}`;
  if (apart && phase === "paused" && !["cut-in", "typed", "ended"].includes(why)) return { count, doing: SAID_APART[why === "long" ? "long" : "paused"](name) };
  if (apart && phase === "reading") return { count, doing: SAID_APART.reading(name, at === of - 1) };
  if (phase === "paused" && PAUSED[why]) return { count, doing: PAUSED[why](name) };
  if (phase === "apart") return { count, doing: elsewhere ? `${name} is explaining another walkthrough` : "" };
  return { count, doing: DOING[phase]?.(name, at === of - 1) ?? "" };
}

/**
 * Who has the board, as the foot says it, and what its one button would do. While the persona plays the
 * walkthrough one of the two drives; with nothing playing there is a line only once the person has gone
 * somewhere that is not the stop. The persona drives whichever altitude the board is seen from: an altitude
 * the person chose changes nothing here.
 *
 * @param {object} given
 * @param {"persona"|"person"|null} given.driver who drives while the walkthrough plays; `null` while nothing plays
 * @param {boolean} given.taken whether the person has the board
 * @param {number} given.at the walkthrough's stop, counted from 0
 * @param {string} given.name the persona's name
 * @param {boolean} [given.apart] the line is on a board apart from the call. Nobody drives there, and nothing
 *   is taken from her: the board follows her, or the person looks around
 * @returns {{who: "persona"|"person", says: string, act: "take"|"back", label: string, brief: string}|null}
 *   whose ink the line wears, its words, and what the button does and says, in full (`label`) and in the few
 *   words a short board has room for (`brief`): the button's words shorten there, so that who has the board
 *   stays said. `null` when there is no line
 */
export function driverLine({ driver, taken, at, name, apart = false }) {
  if (apart && driver === "persona") return { who: "persona", says: `Following ${name}`, act: "take", label: "Stay here", brief: "Stay" };
  if (apart && driver === "person") return { who: "person", says: "You're looking around", act: "back", label: `Back to ${name}`, brief: "Back" };
  if (driver === "persona") return { who: "persona", says: `${name} is driving`, act: "take", label: "Take the board", brief: "Take it" };
  if (driver === "person") return { who: "person", says: "You're driving", act: "back", label: `Hand back to ${name}`, brief: "Hand back" };
  return taken ? { who: "person", says: "You're looking around", act: "back", label: `Back to stop ${at + 1}`, brief: "Back" } : null;
}

/**
 * How the stop a card shows stands, which is what its disc says: `picked` for a stop the person picked that is
 * not the stop in play; else the stop's own state in the walkthrough's trace. A walkthrough that has ended
 * has no stop in play, so its last stop is `heard`, or `coming` if it was passed and never explained.
 *
 * @param {{picked: boolean, look: number}} shown the stop the card shows (`cardStop`)
 * @param {{steps: ("coming"|"current"|"heard")[]}|null} [trace] the walkthrough's trace; without one the stop
 *   is taken to be in play
 * @returns {"picked"|"current"|"heard"|"coming"}
 */
export function cardState({ picked, look }, trace = null) {
  return picked ? "picked" : (trace?.steps?.[look] ?? "current");
}

/**
 * The stop the card shows: the stop in play, or the stop the person picked while that is another stop of the
 * walkthrough laid on.
 *
 * @param {Walk} walk
 * @param {number} at the walkthrough's stop, counted from 0
 * @param {import("./place.js").Pick|null} pick
 * @returns {{look: number, picked: boolean}} the stop, counted from 0, and whether it is the person's pick
 */
export function cardStop(walk, at, pick) {
  const chosen = pick?.kind === "stop" && pick.walk === walk.id && pick.stop - 1 !== at && walk.stops[pick.stop - 1] !== undefined;
  return chosen ? { look: pick.stop - 1, picked: true } : { look: at, picked: false };
}

/**
 * The part a stop on the map is about, as the page can name it: by the map in force, or, for a part that
 * map lacks, by the name kept beside the stop (`partName`) when the walkthrough was put on the board.
 *
 * @param {{part?: string, partName?: string}} stop
 * @param {{parts?: {id: string, name: string}[]}|null} map the map in force
 * @returns {{name: string, here: boolean}} `name` is empty when nothing names the part; `here` says the map
 *   in force has it, or that there is no map to say otherwise
 */
function partOn(stop, map) {
  const parts = Array.isArray(map?.parts) ? map.parts : null;
  const part = parts?.find((one) => one?.id === stop.part);
  return { name: part?.name ?? (typeof stop.partName === "string" ? stop.partName : ""), here: Boolean(part) || parts === null };
}

/**
 * Where a stop is, as its card says it: "desk.js · lines 200–212" for a stop in a file ("save.js · Before ·
 * lines 12–14" on a side of a pull request); for a stop on the map "The brain · on the map", or "The brain ·
 * on the map as it was then" for a part the map in force lacks; for the last stop of a walk of a pull
 * request's change, what that stop is.
 *
 * @param {Walk} walk
 * @param {number} at the stop, counted from 0
 * @param {object|null} [map] the map in force
 * @returns {string}
 */
export function whereOf(walk, at, map = null) {
  const stop = walk.stops[at];
  // The last stop of a walk of a pull request's change is in no file and on no part.
  if (stop.kind === "close") return stop.notWalked ? PR.notWalked(stop.notWalked.left) : "";
  const side = stop.side ? `${stop.side === "before" ? PR.before : PR.now} · ` : "";
  if (typeof stop.path === "string") return `${fileLabels(walk.stops)[at]} · ${side}${lineRange(stop.start, stop.end)}`;
  const { name, here } = partOn(stop, map);
  const on = here ? "on the map" : "on the map as it was then";
  return name ? `${name} · ${on}` : capital(on);
}

/**
 * A stop in full, for whoever cannot see it: "Stop 2 of 6: The desk takes it. desk.js, lines 200 to 212." or
 * "Stop 4 of 6: The brain runs a turn. On the map, the brain."
 *
 * @param {Walk} walk
 * @param {number} at the stop, counted from 0
 * @param {object|null} [map] the map in force
 * @returns {string}
 */
export function stopName(walk, at, map = null) {
  const stop = walk.stops[at];
  const head = closed(`Stop ${at + 1} of ${walk.stops.length}: ${stop.label}`);
  if (typeof stop.path === "string") return `${head} ${fileLabels(walk.stops)[at]}, ${lineRange(stop.start, stop.end, " to ")}.`;
  if (stop.kind === "close") return head;
  const { name, here } = partOn(stop, map);
  return `${head} ${here ? "On the map" : "On an earlier map"}${name ? `, ${lower(name)}` : ""}.`;
}

/** A list in words: "3", "3 and 4", "2, 3 and 4". */
const listed = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);
/** A condition as part of a sentence: without the full stop it may end in. */
const bare = (when) => when.replace(/\.+$/, "");

/**
 * A stop as a step of the walkthrough's flow, in full, for whoever cannot see the chart: the stop
 * (`stopName`); for a stop in a file, the part of the map that holds it; what it decides, when it is a
 * decision; and what it comes after, when that is not simply the stop before it. "Stop 2 of 6: The desk finds
 * the question. desk.js, lines 234 to 236. In the desk. A decision: if the question is running, stop 3; if it
 * is still waiting, stop 4."
 *
 * @param {Walk} walk
 * @param {number} at the stop, counted from 0
 * @param {object|null} [map] the map in force
 * @returns {string}
 */
export function stepName(walk, at, map = null) {
  const { steps, links } = flowOf(walk.stops);
  const number = at + 1;
  const said = [stopName(walk, at, map)];
  const held = typeof walk.stops[at].path === "string" ? placesOf(walk.stops, map)[at] : null;
  const part = held === null ? null : map.parts.find((one) => one.id === held);
  if (part?.name) said.push(`In ${lower(part.name)}.`);
  if (steps[at].kind === "decision") {
    const ways = links.filter((move) => move.from === number).map((move) => (move.when ? `${bare(move.when)}, stop ${move.to}` : `otherwise stop ${move.to}`));
    said.push(`A decision: ${ways.join("; ")}.`);
  }
  // A stop that follows the one before it says nothing of it, unless it does so on a condition that no
  // decision has said.
  const leads = links.filter((move) => move.to === number);
  const follows = leads.length === 1 && leads[0].from === number - 1 && (leads[0].when === null || steps[number - 2].kind === "decision");
  if (leads.length > 0 && !follows) {
    const plain = leads.every((move) => move.when === null);
    const after = plain ? `stop${leads.length > 1 ? "s" : ""} ${listed(leads.map((move) => move.from))}` : leads.map((move) => `stop ${move.from}${move.when ? ` ${bare(move.when)}` : ""}`).join(", and after ");
    said.push(`Comes after ${after}.`);
  }
  return said.join(" ");
}

/**
 * A walkthrough as Markdown, to keep: its title, then each stop's label, where it is (its file and lines, or
 * the part of the map it is on) and its words.
 *
 * @param {Walk} walk
 * @param {object|null} [map] the map in force, for the names of the parts its stops are on
 * @returns {string}
 */
export function asMarkdown(walk, map = null) {
  const parts = [`# ${walk.title}`];
  for (const [index, stop] of walk.stops.entries()) {
    const { name } = typeof stop.path === "string" ? { name: "" } : partOn(stop, map);
    const where = typeof stop.path === "string" ? `\`${stop.path}\`, ${lineRange(stop.start, stop.end)}` : name ? `${name}, on the map` : "On the map";
    parts.push(`## ${index + 1}. ${stop.label}`, where, stop.say);
  }
  return `${parts.join("\n\n")}\n`;
}

/**
 * The name of the file a walkthrough is saved as, from its title.
 *
 * @param {Walk} walk
 * @returns {string}
 */
export function markdownName(walk) {
  const words = walk.title.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return `${words.join("-").slice(0, 60).replace(/-$/, "") || "walkthrough"}.md`;
}

/**
 * @param {object} options
 * @param {(() => string)|string} options.personaName the persona's name, read each time the foot is drawn
 * @param {(what: "back"|"next"|"pause"|"play"|"over") => void} options.onTransport the person pressed one of
 *   the foot's buttons: Previous, Next, Pause, Resume or Explain from here (`play`), or Start over
 * @param {(at: number) => void} [options.onStop] the person asked for the stop they picked to be explained,
 *   or shown where no call is on; `at` counts from 0
 * @param {() => void} [options.onTake] the person pressed Take the board
 * @param {() => void} [options.onHandBack] the person pressed Hand back, or Back to the stop
 * @param {() => void} [options.onForget] the person let the picked stop go, from its card
 * @param {() => void} [options.onLost] the keyboard was on a button of the foot's that is gone, and none of
 *   the walkthrough's own is drawn to take it
 * @param {boolean} [options.apart] the foot is on a board apart from the call: the buttons that move the
 *   walkthrough are the call's and are not drawn, a picked stop is shown and never explained from here, and
 *   the lines say who the board follows
 * @returns {{card: HTMLElement, foot: HTMLElement, show: (view: View) => void}} `card` is the stop's card
 *   and `foot` the row under it, for the place to put under its pane; `show` draws both for a view that has
 *   a walkthrough laid on, changing only what changed. Beside what a `View` holds it reads `view.why`, why
 *   the guide paused, and `view.elsewhere`, whether the guide is playing another walkthrough; both may be
 *   left out
 */
export function createFoot({ personaName, onTransport, onStop = () => {}, onTake = () => {}, onHandBack = () => {}, onForget = () => {}, onLost = () => {}, apart = false }) {
  const named = () => (typeof personaName === "function" ? personaName() : String(personaName ?? ""));
  /** What is drawn: the walkthrough, the stop the card shows and whether it is the person's pick, and the stop and phase the foot is at. */
  let drawn = { walk: null, look: -1, chosen: false, at: -1, phase: "" };

  // ───────────── the stop's card ─────────────

  const badge = make("span", "stop-n");
  badge.setAttribute("aria-hidden", "true");
  const label = make("span", "telling-label");
  const where = make("span", "telling-where");
  // What a picked stop's card adds: that it goes with the next question, the way to let it go, and the way
  // to have it explained.
  const pill = make("span", "pill code-pick", "Goes with your next question");
  const lose = button("btn text icon telling-forget", "✕", () => onForget());
  lose.setAttribute("aria-label", "Forget this stop");
  const explain = button("btn text small telling-explain", "", () => drawn.chosen && onStop(drawn.look));
  const tools = make("div", "telling-tools");
  tools.append(pill, lose, explain);
  tools.hidden = true;
  const more = button("btn text small telling-more", "More", () => open(card.dataset.open !== "true"));
  more.setAttribute("aria-expanded", "false");
  const head = make("div", "telling-head");
  head.append(badge, label, where, tools, more);
  const words = make("p", "telling-words");
  words.setAttribute("role", "group");
  // The last stop of a walk of a pull request's change: what it says and what it does, under its words.
  const closing = make("div", "telling-close");
  closing.hidden = true;
  const card = make("div", "telling");
  card.append(head, words, closing);

  // ───────────── the foot ─────────────

  const previous = button("btn quiet", "Previous", () => previous.getAttribute("aria-disabled") !== "true" && onTransport("back"));
  previous.setAttribute("aria-label", "Previous stop");
  const next = button("btn quiet", "Next", () => next.getAttribute("aria-disabled") !== "true" && onTransport("next"));
  next.setAttribute("aria-label", "Next stop");
  const play = button("btn transport-main", "", () => onTransport(play.dataset.face === "pause" ? "pause" : play.dataset.face === "over" ? "over" : "play"));
  const transport = make("div", "transport");
  transport.append(previous, play, next);
  transport.hidden = apart;
  const stateCount = make("span", "transport-count count");
  const stateDoing = make("span", "transport-doing");
  // The stylesheet shows this in place of what the guide is doing while no call is on.
  const stateOff = make("span", "transport-off");
  clause(stateOff, ` · no call is on${HERE}`);
  const state = make("p", "transport-state");
  state.append(stateCount, stateDoing, stateOff);
  // Who has the board, in the role's own ink, and the one button that changes it. The button holds its words
  // twice, in full and in brief, and the stylesheet shows one: a short board has room for the brief ones.
  const who = make("span", "driver-who");
  const act = button("btn text small driver-act", "", () => (driver.dataset.act === "take" ? onTake() : onHandBack()));
  const actFull = make("span", "driver-full");
  const actBrief = make("span", "driver-brief");
  act.append(actFull, actBrief);
  const driver = make("div", "driver");
  driver.append(who, act);
  driver.hidden = true;
  // What a screen reader is told: a new stop, a pause, a stop to read and the end, each once. Not the step from
  // "coming to it" to "explaining", which would be said over the persona.
  const news = make("p", "visually-hidden");
  news.setAttribute("role", "status");
  const foot = make("div", "place-foot");
  foot.append(transport, state, driver, news);

  /**
   * Give the keyboard's focus to the walkthrough's main button, or to Next where no call is on and that button
   * is not drawn. Where neither is, it is handed on.
   */
  function refocus() {
    const own = [play, next].find((one) => one.getClientRects().length > 0);
    if (own) own.focus({ preventScroll: true });
    else onLost();
  }

  /** Open the stop's note in full, or fold it back to its first lines. */
  function open(on) {
    if (on) card.dataset.open = "true";
    else delete card.dataset.open;
    put(more, on ? "Less" : "More");
    more.setAttribute("aria-expanded", String(on));
    if (!on) words.scrollTop = 0;
    fit();
  }

  /**
   * What the note's size asks for: the button that opens it when it is cut, or folded away whole to give its
   * room to the map (and the one that folds it back once the person opened it), and a place in the Tab order
   * while it scrolls.
   */
  function fit() {
    const style = getComputedStyle(words);
    const scrolls = style.overflowY === "auto";
    const folded = style.display === "none";
    const cut = words.scrollHeight > words.clientHeight + 1;
    more.hidden = !(cut || folded || card.dataset.open === "true");
    if (scrolls && cut) words.tabIndex = 0;
    else words.removeAttribute("tabindex");
  }
  new ResizeObserver(fit).observe(words);

  function show(view) {
    const { walk } = view;
    if (!walk || walk.stops.length === 0) return;
    const of = walk.stops.length;
    const at = Math.min(Math.max(view.at ?? 0, 0), of - 1);
    const phase = view.phase ?? "apart";
    const map = view.map ?? null;
    const name = named();
    const { look, picked } = cardStop(walk, at, view.pick ?? null);
    const stands = cardState({ look, picked }, view.trace ?? null);
    const stop = walk.stops[look];
    const moved = walk !== drawn.walk || at !== drawn.at;
    const turned = moved || phase !== drawn.phase;
    const looked = walk !== drawn.walk || look !== drawn.look;
    drawn = { walk, look, chosen: picked, at, phase };

    // The stylesheet reads the phase from both; a walkthrough the guide is not on is drawn as a paused one,
    // its note open.
    card.dataset.phase = foot.dataset.phase = phase === "apart" ? "paused" : phase;

    // ── the card ──
    if (picked) card.dataset.picked = "true";
    else delete card.dataset.picked;
    // The picked stop's buttons go with the pick: the focus one of them held goes to the walkthrough's own.
    const orphaned = !picked && tools.contains(document.activeElement);
    tools.hidden = !picked;
    pill.hidden = !view.live;
    put(explain, view.live && !apart ? "Explain from here" : "Show this stop");
    words.setAttribute("aria-label", stands === "current" ? `What ${name} is saying` : `What ${name} says at stop ${look + 1}`);
    // The disc is the chart's: the number of the stop in play or picked, and a tick for a stop that is heard
    // with nothing in play, as at the walkthrough's end.
    card.dataset.state = stands;
    put(badge, stands === "heard" ? "✓" : String(look + 1));
    put(label, stop.label);
    // A part's name is read from the map in force, so it follows a map that changes under the stop.
    // The last stop's count stands once, as its Not walked heading.
    put(where, stop.kind === "close" ? "" : whereOf(walk, look, map));
    // A file and its lines are set in the code's face; a part of the map is in the page's own.
    where.classList.toggle("telling-part", typeof stop.path !== "string");
    put(words, stop.say);
    const closes = stop.kind === "close" && Array.isArray(stop.claims);
    if (closes && closing.dataset.for !== `${walk.id}:${look}`) closing.replaceChildren(drawClose(stop));
    closing.dataset.for = closes ? `${walk.id}:${look}` : "";
    if (!closes) closing.replaceChildren();
    closing.hidden = !closes;
    if (closes) card.dataset.close = "true";
    else delete card.dataset.close;
    if (looked) {
      words.scrollTop = 0;
      open(false);
    } else fit();

    // ── the foot ──
    // The main button takes the face of what a press would do, told by an attribute and never by its text. It
    // is filled only where a press takes the walkthrough on: Pause and Start over are quiet.
    const face = phase === "apart" ? "explain" : phase === "paused" ? "resume" : phase === "idle" ? "over" : "pause";
    if (play.dataset.face !== face) {
      play.dataset.face = face;
      play.textContent = FACES[face];
      play.classList.toggle("quiet", face === "pause" || face === "over");
    }
    const { count, doing } = stateLine({ phase, why: view.why ?? undefined, elsewhere: view.elsewhere === true, at, of, name, apart });
    put(stateCount, count);
    clause(stateDoing, doing ? ` · ${doing}` : "");
    // At an end the button stays where the focus may be, and only says it cannot be pressed.
    previous.setAttribute("aria-disabled", String(at === 0));
    next.setAttribute("aria-disabled", String(at === of - 1));

    const line = driverLine({ driver: view.driver ?? null, taken: view.taken === true, at, name, apart });
    // The line's button goes with the line, and its focus the same way.
    if (orphaned || (!line && driver.contains(document.activeElement))) refocus();
    driver.hidden = !line;
    if (line) {
      who.dataset.who = line.who;
      put(who, line.says);
      driver.dataset.act = line.act;
      put(actFull, line.label);
      put(actBrief, line.brief);
      // The stylesheet gives the line the place of a clause only where there is a line.
      foot.dataset.driver = line.who;
    } else delete foot.dataset.driver;

    if (moved && phase !== "reading") news.replaceChildren(stopName(walk, at, map));
    else if (turned && phase === "reading") news.replaceChildren(`${count}. ${doing} ${walk.stops[at].say}`);
    else if (turned && phase === "paused") news.replaceChildren(`${count}, paused.`);
    else if (turned && phase === "idle") news.replaceChildren(`${count}, the end.`);
  }

  return { card, foot, show };
}
