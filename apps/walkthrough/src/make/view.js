/**
 * The Project tab on the page for something new: what the person and the
 * builder make together, at four positions of one control, Page · Map ·
 * Flow · Code. The Page is the sketch (or, before one, the rest sentence or
 * the blank sheet headed by the person's words); the Map is the plan, in
 * its two areas; the Flow and the Code have nothing until a project is
 * started.
 *
 * Over the pane stand the row (the control, the name for now and the pill
 * that says what the Page is) and the brief's chips; the edge says a sketch
 * is being made, with Cancel. Under the pane stands one card, the decision
 * or the plan's Build it, and the foot says what was heard or what can be
 * said.
 *
 * From the go-ahead on it draws the build (`build.js`) beside it: the made
 * page in place of the sketch, the thing being written ringed on the Page
 * and the Map, the build's edge and pill, its card in place of the plan's,
 * and for a started project its steps at the Flow and its files at the Code
 * (`cards.js`, `made.js`).
 *
 * It draws what `pending.js` and `build.js` hold and keeps nothing of its
 * own but the nodes and what each last showed, and the boxes the made page
 * last reported. A change of position is the travel's (`travel.js`): the Page
 * closes into its part's card on the Map and opens out of it, any other
 * change fades the one out and the other in, and a page that asks for less
 * motion cuts. While Point is on, Names beside it draws the parts' names over
 * the made page (`names.js`), which owns whether it is on.
 */
import { documentFor } from "../frame.js";
import { createSegmented } from "../segmented.js";
import { brokeOf, changedOf, filesOf, thingNow, writtenOf } from "./build.js";
import { badgesOf, brokeWords, buildCard, createEdge, createStrip, drawFiles, drawSteps, edgeOf, targetOf, wideOf, wordOf } from "./cards.js";
import { createMade } from "./made.js";
import { createNames } from "./names.js";
import { POSITIONS, cardOf, footOf } from "./pending.js";
import { createTravel } from "./travel.js";
import { BUILD, CHANGE, RECORD, WORDS } from "./words.js";
import { chipsOf, storyStands } from "./keeping.js";
import { storyOf } from "./story.js";
import { drawStory } from "./storyview.js";

/** A board wider and taller than a phone's: there Point, Names and Before · After are offered (`styles/make.css`). */
export const WIDE_BOARD = "(min-width: 600.1px) and (min-height: 500.1px)";
const roomy = () => (typeof globalThis.matchMedia === "function" ? globalThis.matchMedia(WIDE_BOARD).matches : true);

const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
/** Write `text` into `node` only when it differs, so nothing that reads the page hears the same words again. */
const put = (node, text) => {
  if (node.textContent !== text) node.textContent = text;
};
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const quoted = (text) => `“${text}”`;
/** The most marks drawn over the made page, as the contract's answer holds at most. */
const MARKS_MAX = 32;
/** How long a frame that loaded again is given to say it is the sketch, in milliseconds. */
const HELLO_MS = 600;
/** The line said once in a project's life, on the plan's card before its first go-ahead. */
const BUILD_WHERE = (who, name) => `${who} writes only in ~/Walkthrough/${name}. The page she makes runs only here. Every step can be taken back.`;

/** The mark of a name that opens something under it, as the place's row draws it. */
function chevron() {
  const space = "http://www.w3.org/2000/svg";
  const mark = document.createElementNS(space, "svg");
  mark.setAttribute("class", "where-open-mark");
  mark.setAttribute("viewBox", "0 0 12 12");
  mark.setAttribute("aria-hidden", "true");
  const line = document.createElementNS(space, "path");
  line.setAttribute("d", "M3 4.5l3 3 3-3");
  mark.append(line);
  return mark;
}

/**
 * @param {object} options
 * @param {() => string} options.personaName the persona the page's sentences name
 * @param {(position: string) => void} options.onTurn the person moved the control
 * @param {(n: number) => void} options.onChoose the person pressed a card of the open decision, from 1
 * @param {(n: number|null) => void} options.onPoint the person points at a card, or at none
 * @param {() => void} options.onBuild the person pressed Build it
 * @param {() => void} options.onCancel the person pressed Cancel on the sketch being made
 * @param {() => boolean} [options.opens] whether the name in the row opens the sheet of projects now
 * @param {(control: HTMLElement) => void} [options.onOpen] the person pressed it
 * @param {{onWait: () => void, onStop: () => void, onCarry: () => void, onRetry: () => void, onLeave: () => void,
 *   onTry: (on: boolean) => void, onCheck: (check: import("./build.js").Check) => void, onCode: (path: string) => void,
 *   onUndo?: () => void, onBring?: () => void, onSee?: (view: "before"|"after") => void, onAim?: (on: boolean) => void,
 *   onPicked?: (pick: import("./pending.js").Pick) => void, onLetGo?: () => void, onMend?: () => void}} [options.build]
 *   the presses and the made page's word, once a build stands
 * @returns {{node: HTMLElement, note: () => string, show: (state: import("./pending.js").State) => void,
 *   settle: () => void, busy: () => boolean}} `note` is what the Project tab says under its name; `settle`
 *   ends a move where it was going, and `busy` says whether one runs
 */
export function createView({ personaName, onTurn, onChoose, onPoint, onBuild, onCancel, opens = () => false, onOpen = () => {}, build: on = null }) {
  const presses = { onWait() {}, onStop() {}, onCarry() {}, onRetry() {}, onLeave() {}, onTry() {}, onCheck() {}, onCode() {}, onUndo() {}, onBring() {}, onSee() {}, onAim() {}, onPicked() {}, onLetGo() {}, onMend() {}, onFinish() {}, ...(on ?? {}) };
  // ───────────── the row ─────────────

  const control = make("div", "segmented small altitude make-control");
  control.setAttribute("role", "radiogroup");
  control.setAttribute("aria-label", "What the board shows");
  const radios = Object.fromEntries(
    POSITIONS.map((position) => {
      const radio = make("button", "", capital(position));
      radio.type = "button";
      radio.setAttribute("role", "radio");
      radio.setAttribute("aria-checked", String(position === "page"));
      radio.dataset.position = position;
      return [position, radio];
    }),
  );
  control.append(...Object.values(radios));
  const segmented = createSegmented({ group: control, onPick: (radio) => onTurn(radio.dataset.position) });

  const name = make("span", "where-name");
  const openName = make("span", "where-name");
  const opener = make("button", "where-open");
  opener.type = "button";
  opener.hidden = true;
  opener.setAttribute("aria-haspopup", "dialog");
  opener.setAttribute("aria-expanded", "false");
  opener.append(openName, chevron());
  opener.addEventListener("click", () => onOpen(opener));
  const where = make("p", "where");
  where.append(opener, name);
  const pill = make("span", "pill make-pill");
  pill.hidden = true;
  // On the made page: Try it lets presses reach it; Open in a tab opens the address the frame has.
  const tryIt = make("button", "btn quiet small make-try", BUILD.tryIt);
  tryIt.type = "button";
  tryIt.hidden = true;
  tryIt.setAttribute("aria-pressed", "false");
  tryIt.addEventListener("click", () => presses.onTry(tryIt.getAttribute("aria-pressed") !== "true"));
  const openTab = make("a", "make-open-tab", BUILD.openTab);
  openTab.target = "_blank";
  openTab.rel = "noopener noreferrer";
  openTab.hidden = true;
  // Point: a press on the made page picks what stands there. Before · After: the step before a change, or the page now.
  const point = make("button", "btn quiet small make-point", CHANGE.point);
  point.type = "button";
  point.hidden = true;
  point.setAttribute("aria-pressed", "false");
  point.addEventListener("click", () => presses.onAim(point.getAttribute("aria-pressed") !== "true"));
  // With Point on, the arrow keys pick the plan's marked things in turn, as a press on each would.
  point.setAttribute("aria-keyshortcuts", "ArrowRight ArrowLeft ArrowDown ArrowUp");
  point.title = CHANGE.pointKeys;
  point.addEventListener("keydown", (event) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step || point.getAttribute("aria-pressed") !== "true") return;
    event.preventDefault();
    void pickNext(step);
  });
  const compare = make("span", "make-compare");
  compare.hidden = true;
  const oneBack = make("span", "make-one-back", CHANGE.oneBack);
  const seeBefore = make("button", "btn quiet small make-see", CHANGE.before);
  const seeAfter = make("button", "btn quiet small make-see", CHANGE.after);
  for (const [press, view] of [[seeBefore, "before"], [seeAfter, "after"]]) {
    press.type = "button";
    press.dataset.view = view;
    press.addEventListener("click", () => presses.onSee(view));
  }
  compare.append(oneBack, seeBefore, seeAfter);
  const row = make("div", "place-row make-row");
  // Names stands beside Point, and is shown only while Point is on (`names.js`).
  const names = createNames({ ask: (type, what) => made.ask(type, what), hold: (parts) => hold(parts), size: () => ({ width: made.frame.clientWidth, height: made.frame.clientHeight }), room: roomy });
  // Where the stylesheet hides the press, no name is left drawn that the person could not take off.
  if (typeof globalThis.matchMedia === "function") globalThis.matchMedia(WIDE_BOARD).addEventListener?.("change", () => names.fit());
  row.append(control, where, compare, point, names.press, tryIt, openTab, pill);

  const chips = make("ul", "make-chips");
  chips.setAttribute("aria-label", "The brief");
  chips.hidden = true;

  const edge = make("p", "make-edge");
  edge.hidden = true;
  const edgeWords = make("span", "make-edge-words", WORDS.sketching);
  const cancel = make("button", "btn text small make-cancel", "Cancel");
  cancel.type = "button";
  cancel.addEventListener("click", () => onCancel());
  edge.append(edgeWords, cancel);
  const buildEdge = createEdge({ onWait: () => presses.onWait(), onStop: () => presses.onStop(), onCarry: () => presses.onCarry() });
  // The call's clock between two minutes and one: on the board as well as told to her. A live region that stands
  // empty, so that its words are announced as they come; under a minute the stage's own notice says it alone.
  const clock = make("p", "make-clock");
  clock.setAttribute("role", "status");

  // ───────────── the pane ─────────────

  const views = Object.fromEntries(
    POSITIONS.map((position) => {
      const view = make("section", "make-view");
      view.dataset.view = position;
      view.hidden = position !== "page";
      view.setAttribute("aria-label", capital(position));
      return [position, view];
    }),
  );
  const pane = make("div", "make-pane");
  pane.append(...Object.values(views));

  // The Page: the hatched ground, and on it the rest sentence, the blank sheet, or the sketch in its frame.
  const ground = make("div", "make-ground");
  views.page.append(ground);
  const rest = make("p", "make-rest");
  const sheet = make("div", "make-sheet");
  const asked = make("p", "make-asked");
  const blank = make("div", "make-blank");
  const coming = make("p", "make-coming", WORDS.coming);
  blank.append(coming);
  sheet.append(asked, blank, make("div", "make-blank make-blank-low"));
  const frame = make("iframe", "make-frame");
  // A sketch runs where it can reach nothing: no origin of its own, and a policy that fetches nothing
  // (`../frame.js`). The page's own policy keeps the frame from loading another page; should one load all the
  // same, the sketch is taken off the board (`watch`).
  frame.setAttribute("sandbox", "allow-scripts");
  frame.setAttribute("referrerpolicy", "no-referrer");
  frame.title = "The sketch";
  const framed = make("div", "make-framed");
  framed.append(frame);
  // The made page, from its listener, and under it the places not in yet.
  const madeAway = make("p", "make-rest make-away");
  const again = make("button", "btn small make-again", BUILD.openAgain);
  again.type = "button";
  madeAway.append(`${BUILD.away} `, again);
  madeAway.hidden = true;
  const made = createMade({
    title: "The page",
    onCheck: (check) => presses.onCheck(check),
    onAway: () => {
      madeAway.hidden = false;
    },
    // A press on the Page while it moves is aimed at where it is drawn, not where the page stands: it picks nothing.
    onPress: (at) => void (travel.busy() || pickAt(at)),
    onMoved: () => {
      // What the page reported of where things stand is of the page before it moved.
      held.clear();
      void remark(true);
      names.moved();
    },
  });
  made.lay(names.layer);
  // A page that didn't open after a change: its two sentences in a red-edged box, never the last good page faded.
  const broke = make("div", "make-broke-box");
  broke.setAttribute("role", "group");
  const brokeTitle = make("p", "make-broke-title");
  const brokeFault = make("p", "make-broke-fault");
  broke.append(brokeTitle, brokeFault);
  broke.hidden = true;
  again.addEventListener("click", () => {
    madeAway.hidden = true;
    drawn.served = -1;
    if (last) drawPage(last);
  });
  const strip = createStrip();
  const madeBox = make("div", "make-made-box");
  madeBox.append(made.node, broke, madeAway, strip.node);
  madeBox.hidden = true;
  ground.append(rest, sheet, framed, madeBox);

  // The Map: the plan's things in their two areas, or nothing planned yet. The Flow and the Code: nothing yet.
  const mapRest = make("p", "make-rest make-rest-plain", WORDS.restMap);
  const areas = make("div", "make-areas");
  views.map.append(mapRest, areas);
  // The Flow of a started project: the story so far above its steps.
  const flowBox = make("div", "make-flow");
  const storyBox = make("div", "make-flow-story");
  const stepsBox = make("div", "make-flow-steps");
  stepsBox.append(make("p", "make-rest make-rest-plain", WORDS.restFlow));
  flowBox.append(storyBox, stepsBox);
  views.flow.append(flowBox);
  const codeBox = make("div", "make-code");
  codeBox.append(make("p", "make-rest make-rest-plain", WORDS.restCode));
  views.code.append(codeBox);

  // ───────────── under the pane ─────────────

  const card = make("div", "make-card");
  card.hidden = true;
  // What was picked on the made page goes with what is said next: said under the pane, with the way to let it go.
  const picking = make("p", "make-picking");
  picking.hidden = true;
  const pickingWords = make("span", "make-picking-words");
  const letGo = make("button", "btn quiet small make-let-go", CHANGE.letGo);
  letGo.type = "button";
  letGo.addEventListener("click", () => {
    const had = document.activeElement === letGo;
    presses.onLetGo();
    // The press is gone with the pick: the keyboard goes back to Point, where a pick is made.
    if (had && !point.hidden) point.focus({ preventScroll: true });
  });
  picking.append(pickingWords, letGo);
  const foot = make("p", "make-foot");
  foot.hidden = true;
  foot.setAttribute("role", "status");
  // Where the build stands, said to assistive technology once each time it changes: the state word, and the edge's
  // words with it; a thing that didn't show, a page that didn't open, and work that stopped short, as an alert.
  const told = make("p", "visually-hidden make-told");
  told.setAttribute("role", "status");
  const alarm = make("p", "visually-hidden make-alarm");
  alarm.setAttribute("role", "alert");

  const node = make("div", "make");
  node.dataset.position = "page";
  node.append(row, chips, edge, buildEdge.node, clock, pane, picking, card, foot, told, alarm);

  // ───────────── drawing ─────────────

  /** What each part last drew, so that nothing is drawn again for no change. */
  const drawn = { position: "page", sketch: 0, chips: "", card: "", areas: "", served: -1, step: null, broke: false, flow: "", story: "", code: "", foot: "", told: "", marks: "", picking: "", revealed: "", seeing: "", toldBack: "" };
  /** The state last shown, and the build's beside it, with what the page gave for it (the made page's address, a started project's files). */
  let last = null;
  let built = null;
  let extra = {};
  /** The frame's loads and its documents' words that they are the sketch, since its sketch was written; and the sketch that led it away, if one did. */
  let loads = 0;
  let hellos = 0;
  let escaped = 0;
  /** The frame showed something that is not its sketch: it is taken off the board. */
  function takeOff() {
    if (escaped === drawn.sketch) return;
    escaped = drawn.sketch;
    frame.srcdoc = documentFor("sketch", "");
    if (last) drawPage(last);
  }
  // Each document of a sketch says it is the sketch as it starts (`documentFor("sketch")`), and each loads once: a
  // load that no word answers, in a moment either side of it, was the frame led to another page. A frame moved and
  // loaded again says so again, and stays.
  globalThis.addEventListener?.("message", (event) => {
    if (event.source === frame.contentWindow && event.data?.walkthrough === "sketch") hellos += 1;
  });
  frame.addEventListener("load", () => {
    if (drawn.sketch === 0 || escaped === drawn.sketch) return;
    loads += 1;
    const [sketch, load] = [drawn.sketch, loads];
    setTimeout(() => {
      if (drawn.sketch === sketch && loads >= load && hellos < load) takeOff();
    }, HELLO_MS);
  });
  /** The last box the made page reported for each part, in the frame's own px, until the page moves. */
  const held = new Map();
  /** Keep what an answer of the made page says of where parts stand. */
  const hold = (parts) => {
    for (const [id, boxes] of Object.entries(parts ?? {})) if (boxes?.[0]) held.set(id, boxes[0]);
  };
  const travel = createTravel({
    pane,
    views,
    card: (part) => [...views.map.querySelectorAll(".make-thing")].find((item) => item.dataset.part === part) ?? null,
    spot(part) {
      const mark = last?.pick?.part === part ? [...made.node.querySelectorAll(".make-mark")].find((one) => one.dataset.tone === "picked") : null;
      if (mark) return { node: mark };
      if (held.has(part)) return { box: held.get(part) };
      return last?.pick?.part === part && last.pick.box ? { box: last.pick.box } : null;
    },
    frame: () => made.frame,
  });

  /**
   * What the Page shows that a move between it and the Map may be about: the made page's parts, where it is drawn. A
   * page that didn't open, a first build's or a change's, has nothing drawn to close.
   */
  function seenOn(state) {
    const drawnOn = madeOn() && built.phase !== "broken" && Boolean(made.url) && made.node.dataset.away !== "true";
    const size = [made.frame.clientWidth, made.frame.clientHeight];
    return {
      pick: state.pick?.part ?? null,
      things: drawnOn ? (built.plan?.things ?? []) : [],
      drew: built?.check?.drew ?? null,
      held,
      middle: size[0] > 0 && size[1] > 0 ? { x: size[0] / 2, y: size[1] / 2 } : null,
    };
  }

  /** Bring `to` in place of the position on screen, by the reading taken before anything was drawn for it. */
  function go(to, reading) {
    const from = drawn.position;
    if (from === to) return;
    drawn.position = to;
    node.dataset.position = to;
    // The keyboard in the position that goes (the made page's frame, a card) is put on the control's new position.
    const keyed = views[from]?.contains(document.activeElement) ?? false;
    segmented.check(radios[to]);
    if (keyed) radios[to].focus({ preventScroll: true });
    travel.arrive(reading ?? travel.leave(from, to, seenOn(last)));
    // A check the made page gave while out of sight measured nothing: it is asked again now that it is drawn.
    if (to === "page") made.seen();
  }

  function drawRow(state) {
    const live = state.live;
    const now = state.sketching?.name || state.name;
    // At rest, where another project may be opened, the row's name is the way to the sheet that opens one.
    const pressed = !live && opens();
    opener.hidden = !pressed;
    // A started project is named for itself, on the way to the sheet as anywhere.
    const named = built?.project?.name ?? WORDS.tab;
    put(openName, named);
    opener.setAttribute("aria-label", `Open a project. On the board: ${named}`);
    name.hidden = pressed && (now === "" || Boolean(built?.project));
    put(name, now);
    const building = built && (built.phase !== "none" || writtenOf(built)) ? wordOf(built) : "";
    const words = building || (state.sketch ? WORDS.sketch(state.sketch.n) : now ? WORDS.nameNow : "");
    pill.hidden = words === "";
    pill.classList.toggle("make-pill-sketch", !building && Boolean(state.sketch));
    pill.dataset.state = building ? built.phase : "";
    put(pill, words);
    if (built?.project) put(name, built.project.name);
    const page = madeOn();
    const broken = Boolean(built) && brokeOf(built);
    tryIt.hidden = !page || broken || !["built", "missing", "broken", "cut", "none"].includes(built.phase);
    openTab.hidden = (tryIt.hidden && !broken) || !made.url || !page;
    if (made.url && openTab.getAttribute("href") !== made.url) openTab.href = made.url;
    tryIt.setAttribute("aria-pressed", String(extra.trying === true));
    // Point stands beside Try it on a finished page; Before · After while a change's card stands, the pill hidden
    // while Before is on.
    const comparing = page && Boolean(built) && changedOf(built);
    const before = comparing && built.view === "before";
    // Nothing is picked on Before: its page is a step back, and what is said next changes the page now.
    point.hidden = tryIt.hidden || before;
    point.setAttribute("aria-pressed", String(state.pointing === true && !extra.trying && !before));
    compare.hidden = !comparing;
    oneBack.hidden = !before;
    put(oneBack, before && (built.broke ?? []).includes(built.account.step - 1) ? CHANGE.oneBackBroke : CHANGE.oneBack);
    // A row that holds Point and Before · After beside the rest takes a second line rather than drop a press.
    row.dataset.crowded = String(comparing || !point.hidden);
    seeBefore.setAttribute("aria-pressed", String(before));
    seeAfter.setAttribute("aria-pressed", String(comparing && !before));
    if (before) pill.hidden = true;
  }

  function drawChips(state) {
    const { decision } = state;
    const decided = [...state.decided, ...(decision && decision.chosen !== null ? [{ name: decision.options[decision.chosen - 1].name, who: decision.who }] : [])];
    // On a project opened again the record's lines stand too, a changed one with its old words struck.
    const facts = built?.project ? (extra.record?.facts ?? null) : null;
    const said = JSON.stringify([state.brief, decided, personaName(), facts]);
    if (said === drawn.chips) return;
    drawn.chips = said;
    // What the person decided stands in their brief; what she chose when told to stands apart, as hers.
    const items = chipsOf({ brief: state.brief, decided, facts, now: Date.now(), persona: personaName() }).map(chip);
    chips.replaceChildren(...items);
    chips.hidden = items.length === 0;
  }

  /** One chip of the brief: its kind, the person's words, and the words they replaced, struck, with the day. */
  function chip({ kind, words, tone, was, changed }) {
    const item = make("li", `make-chip${tone ? ` make-chip-${tone}` : ""}`);
    item.append(make("span", "make-chip-kind", kind), make("span", "make-chip-words", words));
    // A strike is not read aloud: the old words are said as old words.
    if (was) item.append(make("span", "visually-hidden", "was "), make("s", "make-chip-was", was), ...(changed ? [make("span", "make-chip-changed", changed)] : []));
    return item;
  }

  function drawPage(state) {
    const closed = state.gate && !state.gate.open;
    // A sketch is written into its frame once: each new one is a new page.
    if (state.sketch && state.sketch.n !== drawn.sketch) {
      drawn.sketch = state.sketch.n;
      loads = 0;
      hellos = 0;
      frame.srcdoc = documentFor("sketch", state.sketch.content);
      frame.title = WORDS.sketch(state.sketch.n);
    }
    // The made page takes the sketch's place once the project has one, at the address the page reached; once files are
    // kept the sketch is never the state of things, and the made page's place stands while its address is asked.
    const page = madeOn();
    const kept = !page && writtenOf(built ?? {});
    madeBox.hidden = !page && !kept;
    if (kept) strip.show(built);
    if (page) {
      const step = changedOf(built) && built.view === "before" && Number.isInteger(built.account.step) ? built.account.step - 1 : null;
      if (built.served !== drawn.served || !made.url || step !== drawn.step) {
        drawn.served = built.served;
        drawn.step = step;
        made.show(extra.address, built.served, step);
      }
      made.trying(extra.trying === true);
      made.point(state.pointing === true && !extra.trying && !(changedOf(built) && built.view === "before"));
      strip.show(built);
      // A page that didn't open after a change: the box says so in place of the frame.
      const broken = brokeOf(built);
      broke.hidden = !broken;
      made.node.hidden = broken;
      // The box is no taller than its sentences, and the pane no taller than the box: the card stands under it.
      node.dataset.broke = String(broken);
      if (broken) {
        const words = brokeWords(built);
        put(brokeTitle, words.title);
        put(brokeFault, words.fault);
      } else if (drawn.broke) made.seen();
      drawn.broke = broken;
      void remark();
    } else if (made.url) made.clear();
    ground.dataset.building = String(Boolean(built && ["starting", "building"].includes(built.phase) && !page));
    const away = state.sketch !== null && escaped === state.sketch.n;
    // With no sketch yet, one that will not come leaves the person's words on the sheet, and says so.
    const missed = !state.sketch && !state.sketching && state.missed !== null;
    const mode = page || kept ? "made" : state.sketch && !away ? "sketch" : state.sketching || missed ? "sketching" : "rest";
    ground.dataset.mode = mode;
    rest.hidden = mode !== "rest";
    sheet.hidden = mode !== "sketching";
    sheet.dataset.missed = String(missed);
    framed.hidden = mode !== "sketch";
    put(rest, closed ? state.gate.why : away ? WORDS.escaped(personaName()) : state.live ? WORDS.restLive(personaName()) : WORDS.restPage(personaName()));
    rest.dataset.tone = closed || away ? "caution" : "";
    const words = state.sketching?.words ?? (missed ? state.missed.words : "");
    if (state.sketching || missed) put(asked, quoted(words || "…"));
    put(coming, missed ? WORDS.missed[state.missed.why] : WORDS.coming);
  }

  function drawMap(state) {
    // Once the project is started its plan is the server's, each thing in its state: the map is never drawn anew.
    const plan = built?.project && built.plan ? built.plan : state.plan;
    // The thing being written in a build; in a change, the thing it is at.
    const at = built && ["starting", "building"].includes(built.phase) && built.kind === "change" ? targetOf(built) : null;
    const now = built ? (thingNow(built) ?? at) : null;
    const badges = built ? badgesOf(built) : new Map();
    const picked = state.pick?.part ?? null;
    const failed = built && brokeOf(built) ? brokeWords(built).part : null;
    const said = JSON.stringify([plan, now?.id ?? null, [...badges], picked, failed]);
    if (said === drawn.areas) return;
    drawn.areas = said;
    mapRest.hidden = Boolean(plan);
    areas.hidden = !plan;
    if (!plan) return areas.replaceChildren();
    areas.replaceChildren(
      ...[
        ["see", WORDS.areaSee],
        ["knows", WORDS.areaKnows],
      ].flatMap(([area, title]) => {
        const things = plan.things.filter((thing) => thing.area === area);
        if (things.length === 0) return [];
        const box = make("section", "make-area");
        box.append(make("h4", "make-area-title", title));
        const list = make("ul", "make-things");
        for (const thing of things) {
          const item = make("li", "make-thing");
          item.dataset.part = thing.id;
          const state = thing.state ?? "planned";
          item.dataset.state = now?.id === thing.id ? "now" : failed === thing.id ? "missing" : state;
          if (picked === thing.id) item.dataset.picked = "true";
          const badge = badges.get(thing.id);
          const word = now?.id === thing.id ? (at ? CHANGE.changing : BUILD.nowWriting) : failed === thing.id ? BUILD.pillBroken : thing.state ? BUILD.states[state] : WORDS.planned;
          item.append(make("span", "make-thing-name", thing.name), make("span", "make-thing-says", thing.says));
          if (badge) {
            const pill = make("span", "pill make-planned make-badge", badge === "added" ? CHANGE.added : badge === "notSaid" ? CHANGE.notSaid : CHANGE.changed);
            pill.dataset.badge = badge;
            item.dataset.badge = badge;
            item.append(pill);
          } else item.append(make("span", "make-planned", word));
          list.append(item);
        }
        box.append(list);
        return [box];
      }),
    );
  }

  /** The decision's card: its topic, its numbered cards with her pick, and the line for what is not here. */
  function decisionCard(decision, live) {
    const box = make("div", "make-decision");
    box.append(make("p", "make-card-title", WORDS.decision(decision.topic)));
    const options = make("div", "make-options");
    decision.options.forEach((option, at) => {
      const n = at + 1;
      const state = decision.chosen === null ? "open" : decision.chosen === n ? "chosen" : "faded";
      const button = make("button", "make-option");
      button.type = "button";
      button.dataset.state = state;
      button.dataset.n = String(n);
      button.setAttribute("aria-pressed", String(state === "chosen"));
      // A card is a press while the decision is open in a call; at rest it is to read. Once it is answered it
      // keeps the keyboard where it was, and says it can be pressed no more.
      button.disabled = !live;
      if (decision.chosen !== null) button.setAttribute("aria-disabled", "true");
      const head = make("span", "make-option-head");
      head.append(make("span", "make-num", String(n)), make("span", "make-option-name", option.name));
      const hers = decision.chosen === n && decision.who === "sam" ? WORDS.herChoice(personaName()) : decision.pick === n ? WORDS.hersPick(personaName()) : "";
      if (hers) head.append(make("span", "pill make-hers", hers));
      const gets = make("span", "make-line");
      gets.append(make("strong", "", WORDS.gets), ` · ${option.gets}`);
      const costs = make("span", "make-line");
      costs.append(make("strong", "", WORDS.costs), ` · ${option.costs}`);
      button.append(head, gets, costs);
      button.addEventListener("click", () => {
        if (button.getAttribute("aria-disabled") !== "true") onChoose(n);
      });
      for (const way of ["pointerenter", "focus"]) button.addEventListener(way, () => onPoint(n));
      for (const way of ["pointerleave", "blur"]) button.addEventListener(way, () => onPoint(null));
      options.append(button);
    });
    box.append(options);
    if (decision.notHere) box.append(make("p", "make-not-here", `${WORDS.notHere(decision.notHere.thing)} ${decision.notHere.why} ${WORDS.keptFor(decision.notHere.word)}`));
    return box;
  }

  /** The plan's card: what they'll have and what waits, what she settled, and Build it. */
  function planCard(state) {
    const box = make("div", "make-plan");
    const words = make("div", "make-plan-words");
    words.append(make("h4", "make-plan-title", WORDS.build));
    const have = make("p", "make-plan-line");
    have.append(make("strong", "", WORDS.have), ` · ${state.plan.things.map((thing) => thing.name.toLowerCase()).join(" · ")}.`);
    if (state.plan.later.length > 0) have.append(" ", make("span", "make-later", `${WORDS.later} ${state.plan.later.join(", ")}.`));
    words.append(have);
    if (state.settled.length > 0) {
      const settled = make("p", "make-plan-line");
      settled.append(make("strong", "", WORDS.settled(personaName())), make("span", "make-say-if-not", ` ${WORDS.sayIfNot} `), `${state.settled.join(" · ")}.`);
      words.append(settled);
    }
    // The line said once in a project's life, until its first go-ahead.
    if (built && !built.project && state.name) words.append(make("p", "make-plan-where", BUILD_WHERE(personaName(), state.name)));
    const build = make("button", "btn make-build", WORDS.build);
    build.type = "button";
    build.disabled = !state.live;
    build.addEventListener("click", () => onBuild());
    box.append(words, build);
    return box;
  }

  function drawCard(state) {
    // Which card stands is `cardOf`'s, which says the go-ahead's window by the same rule: while a build is at work or
    // held, the edge says where it stands, and no card is pressed.
    const { kind, own } = cardOf(state, built);
    const story = storyNow();
    // The Flow holds the whole story: the short one is never drawn under it as well.
    if (own && kind === "built" && state.position !== "flow" && storyStands(built, extra.record, story.sections.length > 0)) return drawStoryCard(story);
    if (own) return drawBuildCard(state, kind);
    if (kind === "plan" && !state.plan) state = { ...state, plan: { things: built.plan.things, later: built.plan.later, minutes: built.plan.minutes }, settled: built.plan.settled ?? [] };
    const said = JSON.stringify([kind, kind === "decision" ? { ...state.decision, pointed: null } : null, kind === "plan" ? [state.plan, state.settled] : null, state.live, personaName()]);
    if (said === drawn.card) return;
    // The card is drawn again: a press on it that held the keyboard keeps it on the card it pressed.
    const held = card.contains(document.activeElement) ? document.activeElement.dataset?.n ?? "build" : null;
    drawn.card = said;
    card.dataset.kind = kind;
    node.dataset.card = kind;
    card.hidden = kind === "";
    wide(false);
    card.replaceChildren(...(kind === "decision" ? [decisionCard(state.decision, state.live)] : kind === "plan" ? [planCard(state)] : []));
    // The card a press of it asked away (Mend it: the change at work): the keyboard goes to the edge's Stop.
    if (refocus && kind === "") refocus = !buildEdge.focus();
    if (held) (held === "build" ? card.querySelector(".make-build") : [...card.querySelectorAll(".make-option")].find((one) => one.dataset.n === held))?.focus({ preventScroll: true });
  }

  /** The story so far as it stands now, from the record's facts; none without them. */
  function storyNow() {
    const facts = built?.project ? (extra.record?.facts ?? null) : null;
    return facts ? storyOf(facts, { now: Date.now() }) : { title: "", sections: [] };
  }

  /** The short story so far, the card under the Page on a project opened again, until the call's first change. */
  function drawStoryCard(story) {
    const said = JSON.stringify(["story", story]);
    if (said === drawn.card) return;
    drawn.card = said;
    card.dataset.kind = "story";
    node.dataset.card = "story";
    card.hidden = false;
    wide(false);
    drawStory(card, story, { short: true });
  }

  /** The build's own card in place of the plan's: Built, a decision of the page's, or a cut. */
  function drawBuildCard(state, kind) {
    const facts = kind === "cut" ? (extra.record?.facts ?? null) : null;
    const said = JSON.stringify([kind, built.phase, built.kind, built.report, built.check, built.plan, built.cut, built.title, built.account, built.back, built.ways, built.page, built.backing, built.sent, state.live, personaName(), facts?.cut ?? null, built.at]);
    if (said === drawn.card) return;
    drawn.card = said;
    card.dataset.kind = kind;
    node.dataset.card = kind;
    card.hidden = false;
    wide(kind === "built" && wideOf(built));
    // A press on the card that drew it again keeps the keyboard on the card: on the press that replaced it, or its title.
    const held = refocus || card.contains(document.activeElement);
    card.replaceChildren(buildCard(built, { who: personaName(), live: state.live, backing: built.backing === true || built.sent === true, onRetry: () => presses.onRetry(), onLeave: () => presses.onLeave(), onUndo: pressed(presses.onUndo), onBring: pressed(presses.onBring), onMend: pressed(presses.onMend), onFinish: pressed(presses.onFinish), facts }));
    if (held) refocus = !focusCard();
  }

  /**
   * A wide change's card takes half the board at most and scrolls inside itself (`styles/make.css`): it is a region the
   * keyboard can reach and scroll, named for what it holds.
   */
  function wide(on) {
    card.dataset.wide = String(on);
    if (on) {
      card.setAttribute("tabindex", "0");
      card.setAttribute("role", "region");
      card.setAttribute("aria-label", CHANGE.wideCard);
    } else {
      card.removeAttribute("tabindex");
      card.removeAttribute("role");
      card.removeAttribute("aria-label");
    }
  }

  /** A press on the card whose answer draws it again: the keyboard is kept on the card, or on the edge once it goes. */
  let refocus = false;
  const pressed = (press) => () => {
    refocus = true;
    press();
  };
  /** Put the keyboard on the card's press, else its title; `false` when the card has nothing to hold it. */
  function focusCard() {
    const press = [...card.querySelectorAll(".make-undo, .make-option, .make-build")].find((one) => !one.disabled);
    const title = card.querySelector(".make-plan-title, .make-card-title, .make-back-words");
    const to = press ?? title;
    if (!to || card.hidden) return false;
    if (to === title) to.setAttribute("tabindex", "-1");
    to.focus({ preventScroll: true });
    return document.activeElement === to;
  }

  function drawFoot(state) {
    // While a build stands the foot says only what was heard: what can be said is on the edge and the card. A decision
    // of the call's that stands over a finished project is asked as one is before a build.
    const card = cardOf(state, built);
    const asked = card.kind === "decision" && !card.own;
    if (built && built.phase !== "none" && !["stopped", "refused", "failed"].includes(built.phase) && !asked && ["choice", "build"].includes(state.asking)) state = { ...state, asking: null };
    const said = footOf(state);
    // The foot is a live region: words that have not changed are not drawn again, or they are read out again.
    const key = JSON.stringify(said);
    if (key === drawn.foot) return;
    drawn.foot = key;
    foot.hidden = said === null;
    foot.dataset.kind = said?.kind ?? "";
    if (!said) return foot.replaceChildren();
    const dot = make("span", "make-dot");
    dot.setAttribute("aria-hidden", "true");
    if (said.kind === "say") {
      const asks = { choice: WORDS.sayChoice(said.count), build: WORDS.sayBuild, point: CHANGE.sayPoint, pick: CHANGE.sayAbout(said.thing ?? ""), change: CHANGE.sayChanged, after: CHANGE.sayAfter, bring: CHANGE.sayBring, broke: CHANGE.sayBroke, cut: RECORD.sayCut };
      foot.replaceChildren(dot, make("span", "make-say-words", asks[said.what] ?? WORDS.sayBuild));
      return;
    }
    if (said.kind === "pressed") {
      foot.replaceChildren(dot, make("span", "make-pressed", WORDS.pressed(said.chosen)));
      return;
    }
    const words = make("strong", "make-heard-words", quoted(said.words));
    foot.replaceChildren(dot, `${WORDS.heard} `, words, ...(said.chosen ? [` · ${WORDS.chosen(said.chosen)}`] : []), ...(said.thing ? [` · ${CHANGE.withThing(said.thing)}`] : []));
  }

  /** The line under the pane while a pick goes with what is said next, with Let go. */
  function drawPicking(state) {
    const name = state.pick && madeOn() ? state.pick.name : "";
    picking.hidden = name === "";
    if (name !== drawn.picking) {
      drawn.picking = name;
      put(pickingWords, name ? CHANGE.goes(name) : "");
    }
  }

  /** What stands where the person pressed with Point on, named by the board: the plan's thing, or a spot. */
  async function pickAt(at) {
    const answer = await made.ask("point", { x: Math.round(at.x), y: Math.round(at.y) });
    if (!answer || answer.type !== "point") return;
    if (answer.part && answer.box) held.set(answer.part, answer.box);
    const thing = (built?.plan?.things ?? []).find((one) => one.id === answer.part);
    presses.onPicked({ part: answer.part, label: answer.label, text: answer.text, box: answer.box, name: thing?.name ?? CHANGE.spot });
  }

  /**
   * The marks the board draws over the made page now: the change's ring on the thing it is at, the pick in teal, a
   * change's green outline on what it reached, or a wide change's line under each word people read that changed.
   * Nothing over Before.
   */
  function marksOf(state) {
    if (!built || !madeOn() || brokeOf(built)) return null;
    if (changedOf(built) && built.view === "before") return null;
    if (["starting", "building"].includes(built.phase) && built.kind === "change") {
      const at = targetOf(built);
      return at && at.area !== "knows" ? { tone: "ring", label: CHANGE.changing, parts: [at.id], words: [] } : null;
    }
    // A thing picked by the keyboard, or under a short frame, is brought into sight as a change's outline is.
    if (state.pick) return state.pick.part ? { tone: "picked", label: CHANGE.picked, parts: [state.pick.part], words: [], reveal: true } : { tone: "picked", label: CHANGE.picked, box: state.pick.box, parts: [], words: [] };
    if (!changedOf(built)) return null;
    const seen = new Set((built.plan?.things ?? []).filter((thing) => thing.area !== "knows").map((thing) => thing.id));
    // Each word people read that changed is looked for only in the thing the server found it in.
    if (wideOf(built)) {
      const rows = built.account.reads.filter((row) => row.ok).slice(0, 8);
      return { tone: "line", label: "", parts: [], words: rows.map((row) => row.after), within: rows.map((row) => (row.part && seen.has(row.part) ? row.part : "")), reveal: true };
    }
    const parts = built.account.reached.filter((id) => seen.has(id));
    return parts.length > 0 ? { tone: "changed", label: CHANGE.changed, parts, words: [], reveal: true } : null;
  }

  /** Ask the page where the marks' things and words stand now, and draw them; the last ask wins. */
  let marking = 0;
  async function remark(moved = false) {
    const want = last ? marksOf(last) : null;
    const key = JSON.stringify([want, built?.served ?? -1, drawn.step]);
    if (!moved && key === drawn.marks) return;
    drawn.marks = key;
    const mine = (marking += 1);
    if (!want) return made.marks([]);
    if (want.box) return made.marks([{ tone: want.tone, label: want.label, box: want.box }]);
    made.marks([]);
    const answer = await made.ask("boxes", { parts: want.parts, words: want.words, ...(want.within ? { within: want.within } : {}) });
    if (answer?.type === "boxes") hold(answer.parts);
    if (mine !== marking || !answer || answer.type !== "boxes") return;
    const boxes = [...want.parts.flatMap((id) => (answer.parts[id] ?? []).slice(0, 1)), ...answer.words.flat()].slice(0, MARKS_MAX);
    made.marks(boxes.map((box, at) => ({ tone: want.tone, label: at === 0 ? want.label : "", box })));
    // The first thing a change reached, or the thing picked, not wholly in the frame's sight is scrolled into it once
    // for each step and each page loaded for it (a brought-back change loads its page again, at its top), by the least
    // scroll.
    const [first] = boxes;
    const once = JSON.stringify([built?.account?.step ?? null, want.tone, want.parts, made.spoke]);
    if (want.reveal && first && drawn.revealed !== once) {
      drawn.revealed = once;
      made.reveal(first);
    }
  }

  /** Pick the plan's next marked thing the person sees, from the keyboard: the board asks where it stands, then what. */
  async function pickNext(step) {
    const things = (built?.plan?.things ?? []).filter((thing) => thing.area !== "knows").slice(0, 16);
    if (things.length === 0) return;
    const found = await made.ask("boxes", { parts: things.map((thing) => thing.id), words: [] });
    if (found?.type === "boxes") hold(found.parts);
    const placed = things.filter((thing) => (found?.parts?.[thing.id] ?? []).length > 0);
    if (placed.length === 0) return;
    const now = placed.findIndex((thing) => thing.id === last?.pick?.part);
    const next = placed[(now + step + placed.length) % placed.length] ?? placed[0];
    const box = found.parts[next.id][0];
    await pickAt({ x: box.x + Math.min(box.width / 2, 24), y: box.y + Math.min(box.height / 2, 24) });
  }

  /**
   * Pieces said as one announcement, each sentence once, with one stop between them: a piece that ends with its own
   * stop or "…" takes no other.
   */
  function sentences(pieces) {
    const seen = new Set();
    let said = "";
    for (const piece of pieces.map((one) => one.trim()).filter(Boolean)) {
      const bare = piece.replace(/[.!?]+$/, "").toLowerCase();
      if (seen.has(bare)) continue;
      seen.add(bare);
      said = said === "" ? piece : `${said}${/[.!?…]$/.test(said) ? " " : ". "}${piece}`;
    }
    return said;
  }

  /** Say where the build stands, once for each change of it: the state word and the edge's words. */
  function announce(working) {
    const word = built && built.phase !== "none" ? wordOf(built) : "";
    // A going back, and Before or After, are said as they come: the pill says the page is built through them all.
    // A going back's sentence is said once, as it comes: what is said later is the state, never that event again.
    const backKey = built?.back ? JSON.stringify([built.back.n, built.back.how]) : "";
    const back = built?.back && built.phase === "built" && backKey !== drawn.toldBack ? CHANGE.told[built.back.how]?.(built.back.what) ?? "" : "";
    const seeing = built && changedOf(built) ? built.view : "";
    // A turn stopped or held is said by the edge's words for it, once, in place of the last going back's sentence.
    const ended = Boolean(built && (built.dropped || built.phase === "stopped") && working?.tone === "done");
    const said = sentences([seeing === "before" ? CHANGE.told.before : seeing === "after" && drawn.seeing === "before" ? CHANGE.told.after : ended ? word : back || word, working?.words ?? ""]);
    // "Going back…" is said only while a going back waits for its answer: its end is a change of what is said.
    const key = JSON.stringify([built?.phase ?? "none", word, working?.tone === "caution" || ended ? working.words : "", built?.back?.n ?? null, built?.back?.how ?? null, seeing, built?.backing === true]);
    drawn.seeing = seeing;
    if (key === drawn.told) return;
    drawn.told = key;
    if (back) drawn.toldBack = backKey;
    const bad = built && (["missing", "broken", "failed"].includes(built.phase) || working?.tone === "caution");
    told.textContent = bad ? "" : said;
    alarm.textContent = bad ? said : "";
  }

  /** Whether the made page is on the Page: the project has one, and the page knows where to open it. */
  function madeOn() {
    return Boolean(built?.project && built.page && extra.address && !(built.phase === "stopped" && !built.page));
  }

  /** A started project's Flow and Code. */
  function drawStarted() {
    const steps = JSON.stringify([built?.steps ?? [], built?.at ?? null, Boolean(built) && brokeOf(built)]);
    if (built?.project && steps !== drawn.flow) {
      drawn.flow = steps;
      drawSteps(stepsBox, built);
    }
    // The whole story so far, above the steps.
    const story = built?.project ? storyNow() : null;
    const told = JSON.stringify(story);
    if (told !== drawn.story) {
      drawn.story = told;
      drawStory(storyBox, story);
    }
    // Until the files are read, or when none came back, a project with files kept lists those its steps kept.
    const read = extra.code && (extra.code.files.length > 0 || !writtenOf(built ?? {})) ? extra.code : built?.project && writtenOf(built) ? { files: filesOf(built), open: extra.code?.open ?? null, text: extra.code?.text ?? null } : null;
    const code = JSON.stringify(read);
    if (read && code !== drawn.code) {
      drawn.code = code;
      drawFiles(codeBox, read, (path) => presses.onCode(path));
    }
  }

  /**
   * @param {import("./pending.js").State} state
   * @param {import("./build.js").State|null} [build] the build, once the person has gone ahead or the project is started
   * @param {{address?: {url: string, origin: string}|null, trying?: boolean, code?: {files: {path: string}[], open: string|null, text: string|null}|null, record?: import("./kept.js").Kept|null}} [given]
   *   `record` is what the project keeps, as the page last read it
   */
  function show(state, build = built, given = extra) {
    built = build;
    extra = given;
    last = state;
    // Where the move's part stands in the position that is left, read before anything is drawn anew.
    const reading = state.position === drawn.position ? null : travel.leave(drawn.position, state.position, seenOn(state));
    node.dataset.live = String(state.live);
    drawRow(state);
    drawChips(state);
    const working = edgeOf(built ?? { phase: "none", plan: null }, personaName());
    // The keyboard on the edge's Wait or Stop when the edge goes is put on what stands next, never left to the page.
    const keyed = buildEdge.node.contains(document.activeElement) || (owed !== null && document.activeElement === owed);
    edge.hidden = !state.sketching || working !== null;
    cancel.hidden = !state.live;
    buildEdge.show(working, state.live);
    const clockSays = state.live && extra.record?.low === "two" ? RECORD.clock : "";
    if (clock.textContent !== clockSays) clock.textContent = clockSays;
    announce(working);
    drawStarted();
    drawPage(state);
    // Names is offered while Point is shown and on, over the page now (a new file served, Before or After, is another),
    // and never over a page that didn't open, a first build's as a change's.
    names.show({ offered: madeOn() && built?.phase !== "broken" && !point.hidden && point.getAttribute("aria-pressed") === "true", away: state.position !== "page", things: built?.plan?.things ?? [], key: JSON.stringify([built?.served ?? -1, drawn.step]) });
    drawMap(state);
    drawCard(state);
    drawPicking(state);
    drawFoot(state);
    go(state.position, reading);
    if (keyed) keep();
  }

  /**
   * The edge held the keyboard: on a press of it still drawn it stays; else it goes to the edge's last press, the
   * card's first press or its title, or the control's position.
   */
  function keep() {
    const on = document.activeElement;
    if (buildEdge.node.contains(on) && !on.hidden && !buildEdge.node.hidden) return;
    owed = null;
    if (buildEdge.focus() || focusCard()) return;
    // No press stands yet (the page is still to say it opened): the control holds it until the card comes.
    owed = radios[drawn.position];
    owed.focus({ preventScroll: true });
  }
  /** The control holding the keyboard for a card still to come, until the person moves it. */
  let owed = null;

  return {
    node,
    note: () => (built && wordOf(built) ? wordOf(built) : last?.sketch ? WORDS.tabSketched : WORDS.tab),
    show,
    settle: () => travel.settle(),
    busy: () => travel.busy(),
  };
}
