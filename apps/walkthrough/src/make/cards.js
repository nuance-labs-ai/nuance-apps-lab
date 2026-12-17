/**
 * What the board draws of a build, around the made page: the edge (who is
 * building what, how far, what is next, with Wait and Stop; held, grey,
 * with Carry on and Stop; or how it ended), the strip under the made page
 * (the thing being written in the model's ring, the rest dashed), the card
 * under the pane (Built; a decision of the page's own for a thing that
 * didn't show or a page that didn't open; a build the call cut off), and a
 * started project's Flow (its steps) and Code (its files).
 *
 * Each is drawn from the build's state (`build.js`) and keeps only its
 * nodes. What the made page says of itself (a label, a fault's words) is
 * shown as the page's own, set apart, and goes nowhere else.
 */
import { brokeOf, changedOf, countOf, missingOf, sentOnlyOf, settledOf, stripOf, thingNow, writtenOf } from "./build.js";
import { cutOf } from "./keeping.js";
import { dayWord } from "./story.js";
import { BUILD, CHANGE, RECORD } from "./words.js";

const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const button = (className, text, onPress) => {
  const node = make("button", className, text);
  node.type = "button";
  node.addEventListener("click", () => onPress());
  return node;
};
export const lower = (text) => (/^[A-Z][a-z]/.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text);

/** The state word a person can read from across a room: the build's, for the row's pill and the tab. */
export function wordOf(state) {
  const { n, m } = countOf(state.plan);
  // A change ended, its page not yet heard from: it is still being changed, as far as anyone can tell.
  if (state.awaiting) return BUILD.pillChanging;
  if (state.phase === "starting" || state.phase === "building") return state.kind === "change" ? BUILD.pillChanging : BUILD.pillBuilding;
  if (state.phase === "held") return BUILD.pillHeld(n, m);
  // While a change's own card stands, the change is what the page is now; so after a cut settled by its finish.
  if (state.phase === "built") return changedOf(state) || settledOf(state) ? BUILD.pillChanged : BUILD.pillBuilt;
  if (state.phase === "missing") return BUILD.pillMissing;
  if (state.phase === "broken") return BUILD.pillBroken;
  if (state.phase === "cut") return BUILD.pillCut;
  if (state.phase === "failed" && state.refusal?.code === "unreached") return BUILD.pillLost;
  // A project whose first build is kept is built, whatever the last go-ahead came to.
  if (state.project && state.steps?.some((step) => step.kind === "built" || step.kind === "change")) return BUILD.pillBuilt;
  if (state.phase === "stopped" && state.stopped === "held") return BUILD.pillKept(n, m);
  // A project with files kept is never read as a sketch: the pill says what is kept.
  if (writtenOf(state)) return BUILD.pillKept(n, m);
  return "";
}

/**
 * What the edge says, and which presses it has.
 *
 * @param {import("./build.js").State} state
 * @param {string} who the persona's name
 * @returns {{words: string, tone: "work"|"held"|"done"|"caution"|"", presses: ("wait"|"stop"|"carry")[], next: string}|null}
 */
export function edgeOf(state, who) {
  const name = state.project?.name ?? "";
  const { n, m } = countOf(state.plan);
  const next = state.unsent ? BUILD.unsent(state.unsent) : state.wish ? BUILD.next(state.wish) : "";
  if (state.phase === "starting" && !state.project) return { words: BUILD.starting(who, "it"), tone: "work", presses: ["stop"], next };
  if (state.phase === "starting" || state.phase === "building") {
    const now = thingNow(state);
    // A change counts nothing: the plan's things built before it say nothing of how far it is. It names the thing it
    // is at, once that is known: the pick, or the first thing a file of it builds.
    const at = state.kind === "change" ? targetOf(state) : null;
    const words = state.kind === "change" ? BUILD.changing(who, at ? lower(at.name) : name, now ? lower(now.name) : "") : BUILD.building(who, name, n, m, now ? lower(now.name) : "");
    return { words, tone: "work", presses: ["wait", "stop"], next };
  }
  // A change ended, its page not yet heard from: the board waits for its word before it says how the change ended.
  if (state.awaiting) return { words: BUILD.opening, tone: "work", presses: [], next };
  // A turn sent that has opened no file: at work for the ear, in the page's own voice, and nothing else moved.
  if (sentOnlyOf(state)) return { words: BUILD.onIt(who), tone: "work", presses: ["stop"], next };
  if (state.phase === "held") {
    const last = (state.plan?.things ?? []).filter((thing) => thing.state === "building" || thing.state === "built").at(-1);
    return { words: BUILD.held(last ? lower(last.name) : "", n, m), tone: "held", presses: ["carry", "stop"], next };
  }
  if (state.phase === "stopped") {
    const words = state.stopped === "early" || state.stopped === "declined" ? BUILD.stoppedEarly : state.stopped === "held" ? BUILD.stoppedHeld : state.stopped === "heldEarly" ? BUILD.heldEarly : BUILD.stopped;
    return { words, tone: "done", presses: [], next: "" };
  }
  if (state.phase === "refused" || state.phase === "failed") {
    const words = state.refusal?.error || (state.refusal?.code === "unreached" && state.phase === "failed" ? BUILD.lost : BUILD.unreached);
    return { words, tone: "caution", presses: [], next: "" };
  }
  // A going back asked and not answered: the project is at work, and a wish said meanwhile waits as next.
  if (state.backing) return { words: BUILD.goingBack, tone: "work", presses: [], next };
  // A going back the server refused says why, in its own sentence; a change taken back before it began says so.
  if (state.unback) return { words: state.unback.error, tone: "caution", presses: [], next: "" };
  if (state.dropped === "early") return { words: BUILD.stoppedEarly, tone: "done", presses: [], next: "" };
  if (state.dropped === "heldEarly") return { words: BUILD.heldEarly, tone: "done", presses: [], next: "" };
  if (state.dropped === "taken") return { words: BUILD.stoppedBack, tone: "done", presses: [], next: "" };
  return null;
}

/** The thing a change is at, of the plan: the pick's part, or the first thing a file of it builds. */
export const targetOf = (state) => (state.plan?.things ?? []).find((thing) => thing.id === state.target) ?? null;

/** The plan's things by id, named as the plan names them, in its order. */
const namesOf = (state, ids) => (state.plan?.things ?? []).filter((thing) => ids.includes(thing.id)).map((thing) => thing.name);

/**
 * What the Map's things say after a change, by the server's account: New for a thing this change added to the plan,
 * "not said" for one it reached that was not asked for, Changed for one it reached; `null` for the rest.
 *
 * @param {import("./build.js").State} state
 * @returns {Map<string, "added"|"notSaid"|"changed">}
 */
export function badgesOf(state) {
  const badges = new Map();
  if (!changedOf(state)) return badges;
  const had = new Set((state.before?.things ?? []).map((thing) => thing.id));
  for (const id of state.account.reached) badges.set(id, !had.has(id) && state.before ? "added" : state.account.notSaid.includes(id) ? "notSaid" : "changed");
  return badges;
}

/** Whether a change's account lists words people read that the server found in what was written: the wide card. */
export const wideOf = (state) => changedOf(state) && state.account.reads.length > 0;

/** The edge of a build: its words, its presses, and the wish that waits. */
export function createEdge({ onWait, onStop, onCarry }) {
  const node = make("div", "make-build-edge");
  node.hidden = true;
  const line = make("p", "make-build-line");
  const words = make("span", "make-build-words");
  const presses = make("span", "make-build-presses");
  const wait = button("btn quiet small make-press", BUILD.wait, onWait);
  const carry = button("btn quiet small make-press", BUILD.carry, onCarry);
  const stop = button("btn quiet small make-press", BUILD.stop, onStop);
  presses.append(wait, carry, stop);
  line.append(words, presses);
  const next = make("p", "make-build-next");
  node.append(line, next);
  return {
    node,
    /** @param {ReturnType<typeof edgeOf>} said @param {boolean} live a call is on to carry a press */
    show(said, live) {
      node.hidden = said === null;
      if (!said) return;
      node.dataset.tone = said.tone;
      if (words.textContent !== said.words) words.textContent = said.words;
      wait.hidden = !said.presses.includes("wait");
      carry.hidden = !said.presses.includes("carry");
      stop.hidden = !said.presses.includes("stop");
      // Wait and Stop are always there while the work is: a stop needs no call to be heard.
      for (const press of [wait, carry]) press.disabled = !live;
      next.hidden = said.next === "";
      if (next.textContent !== said.next) next.textContent = said.next;
    },
    /** Put the keyboard on the edge's last press (Stop); `false` when none stands. */
    focus() {
      const press = [stop, carry, wait].find((one) => !one.hidden && !node.hidden);
      press?.focus({ preventScroll: true });
      return Boolean(press) && document.activeElement === press;
    },
  };
}

/** The strip under the made page: the plan's things the person sees that are not in yet. */
export function createStrip() {
  const node = make("ul", "make-strip");
  node.hidden = true;
  let drawn = "";
  return {
    node,
    show(state) {
      const items = stripOf(state);
      const said = JSON.stringify(items);
      node.hidden = items.length === 0;
      if (said === drawn) return;
      drawn = said;
      node.replaceChildren(
        ...items.map((item) => {
          const li = make("li", "make-place");
          li.dataset.how = item.how;
          li.dataset.part = item.id;
          const words = item.how === "writing" ? BUILD.writing(item.name) : item.how === "missing" ? BUILD.missing(item.name) : BUILD.waiting(item.name);
          li.append(make("span", "make-place-words", words));
          if (item.how === "writing") li.append(make("span", "make-tag", BUILD.tag));
          return li;
        }),
      );
    },
  };
}

/**
 * The card under the pane while a build stands: Built, a decision of the page's own, or a cut. `null` when the
 * build has no card (at work, held, stopped: the edge says it, and the plan's card stands again).
 */
export function cardKind(state) {
  if (state.awaiting) return null;
  if (state.phase === "built") return "built";
  if (state.phase === "missing" || state.phase === "broken") return "decision";
  if (state.phase === "cut") return "cut";
  return null;
}

/**
 * Draw the build's card.
 *
 * @param {import("./build.js").State} state
 * @param {{who: string, live: boolean, onRetry: () => void, onLeave: () => void, onFinish?: () => void,
 *   facts?: import("./story.js").Facts|null, asking?: boolean}} options `facts`, the record's, say what of a cut step
 *   is in; `asking`, whether the cut's question is the page's to put now (a call is on and no decision stands over it)
 * @returns {HTMLElement}
 */
export function buildCard(state, { who, live, backing = false, onRetry, onLeave, onUndo = () => {}, onBring = () => {}, onMend = () => {}, onFinish = () => {}, facts = null, asking = true }) {
  const kind = cardKind(state);
  // One going back at a time, and none while a turn is at work: the way back's presses wait for its answer.
  const open = live && !backing;
  // A change brought back stands as the change's own card; any other going back, as the going back.
  if (kind === "built" && state.back && !changedOf(state)) return backCard(state, { live: open, onUndo, onBring });
  if (kind === "built" && wideOf(state)) return wideCard(state, { live: open, onUndo });
  if (kind === "built" && changedOf(state)) return changeCard(state, { who, live: open, onUndo });
  if (kind === "built") return builtCard(state, who);
  if (brokeOf(state)) return brokeCard(state, { who, live: open, onUndo, onMend });
  if (kind === "cut") return cutCard(state, { who, live: open, facts, onFinish, onUndo, asking: live && asking });
  const box = make("div", "make-decision make-page-decision");
  const broken = state.phase === "broken";
  const thing = missingOf(state)[0]?.name ?? "";
  box.append(make("p", "make-card-title", BUILD.decision(broken ? BUILD.brokenTopic : BUILD.missingTopic(thing))));
  if (broken && state.check?.ok) box.append(make("p", "make-plan-line", BUILD.blank(state.title || "Build it")));
  else if (broken) {
    box.append(make("p", "make-plan-line", BUILD.broken(state.title || "Build it")));
    const part = faultPart(state);
    box.append(make("p", "make-plan-line", BUILD.fault(part)));
    // The page's own words for its fault: shown as the page's, and nowhere else.
    if (state.check?.fault?.message) {
      const own = make("p", "make-page-says");
      own.append(make("span", "make-page-says-who", `${BUILD.pageSays} `), make("q", "", state.check.fault.message));
      box.append(own);
    }
  }
  const options = make("div", "make-options");
  const cards = [
    { name: BUILD.tryAgain, gets: broken ? BUILD.tryGets("The page") : BUILD.tryGets(thing), costs: BUILD.tryCosts, pick: true, press: onRetry },
    { name: broken ? BUILD.leaveBroken : BUILD.leaveOff(thing), gets: BUILD.leaveGets, costs: broken ? BUILD.leaveBrokenCosts : BUILD.leaveCosts(thing), pick: false, press: onLeave },
  ];
  cards.forEach((card, at) => {
    const press = make("button", "make-option");
    press.type = "button";
    press.dataset.state = "open";
    press.dataset.n = String(at + 1);
    press.disabled = !live;
    const head = make("span", "make-option-head");
    head.append(make("span", "make-num", String(at + 1)), make("span", "make-option-name", card.name));
    if (card.pick) head.append(make("span", "pill make-hers", `${who}'s pick`));
    const gets = make("span", "make-line");
    gets.append(make("strong", "", "You get"), ` · ${card.gets}`);
    const costs = make("span", "make-line");
    costs.append(make("strong", "", "It costs"), ` · ${card.costs}`);
    press.append(head, gets, costs);
    press.addEventListener("click", () => card.press());
    options.append(press);
  });
  box.append(options);
  return box;
}

/** One of the page's two cards for a decision of its own: its number, name, Sam's pick, You get and It costs. */
function option(n, card, who, live) {
  const press = make("button", "make-option");
  press.type = "button";
  press.dataset.state = "open";
  press.dataset.n = String(n);
  press.disabled = !live;
  const head = make("span", "make-option-head");
  head.append(make("span", "make-num", String(n)), make("span", "make-option-name", card.name));
  if (card.pick) head.append(make("span", "pill make-hers", `${who}'s pick`));
  const gets = make("span", "make-line");
  gets.append(make("strong", "", "You get"), ` · ${card.gets}`);
  const costs = make("span", "make-line");
  costs.append(make("strong", "", "It costs"), ` · ${card.costs}`);
  press.append(head, gets, costs);
  press.addEventListener("click", () => card.press());
  return press;
}

/** A line of a change's card: its label, and its words. */
function labelled(label, words, className = "make-plan-line") {
  const p = make("p", className);
  p.append(make("strong", "", label), ` ${words}`);
  return p;
}

/** Reached, and the parts reached that were not said, each as a neutral pill: a status, never a fault. */
function reachedLine(state) {
  const reached = namesOf(state, state.account.reached);
  if (reached.length === 0) return null;
  const notSaid = namesOf(state, state.account.notSaid);
  const p = make("p", "make-plan-line make-reached");
  if (notSaid.length === 0) {
    p.textContent = CHANGE.reached(reached.length);
    return p;
  }
  p.append(CHANGE.reachedSome(reached.length));
  for (const name of notSaid) p.append(" ", make("span", "pill make-not-said", name));
  return p;
}

/** Undo, or Bring it back, under a change's card: a press while a call is on. */
function wayBack(label, live, onPress) {
  const press = button("btn quiet small make-undo", label, onPress);
  press.disabled = !live;
  const row = make("p", "make-ways");
  row.append(press);
  return row;
}

/** The report's Changed / New / Left as it was, and what was checked and not. */
function reportLines(state) {
  const report = state.report;
  const lines = [];
  if (report?.changed?.length) lines.push(labelled(BUILD.changed, `${report.changed.join(" · ")}.`));
  if (report?.added?.length) lines.push(labelled(BUILD.added, `${report.added.join(" · ")}.`));
  if (report?.left?.length) lines.push(labelled(BUILD.left, `${report.left.join(" · ")}.`));
  const check = state.check;
  lines.push(labelled(BUILD.checkedLabel, check ? BUILD.checked(check.drew.length, check.of.length) : BUILD.unchecked, "make-plan-line make-checked"));
  lines.push(labelled(BUILD.notChecked, `${[...(report?.notChecked ?? []), BUILD.uncheckable].join("; ")}.`));
  return lines;
}

/** A change's card: titled with the person's words, what changed, what was checked, how far it reached, Undo. */
function changeCard(state, { live, onUndo }) {
  const box = make("div", "make-built make-changed");
  box.append(make("h4", "make-plan-title", state.title));
  box.append(...reportLines(state));
  const reached = reachedLine(state);
  if (reached) box.append(reached);
  box.append(wayBack(CHANGE.undo, live, onUndo));
  return box;
}

/**
 * A wide change: what people read now, row by row, with the tick only where the server found the row in what was
 * written ("where" is the model's label, shown as it is); what else changed that no row covers; what was left;
 * how far it reached; Undo.
 */
function wideCard(state, { live, onUndo }) {
  const { reads, also } = state.account;
  const box = make("div", "make-built make-wide");
  box.append(make("p", "make-card-title", CHANGE.wide(reads.length)));
  const table = make("table", "make-reads");
  const head = make("tr", "");
  for (const label of [CHANGE.where, CHANGE.was, CHANGE.now, ""]) head.append(make("th", "", label));
  const thead = make("thead", "");
  thead.append(head);
  const body = make("tbody", "");
  for (const row of reads) {
    const tr = make("tr", "");
    tr.dataset.ok = String(row.ok);
    const mark = make("td", "make-read-mark");
    if (row.ok) mark.append(make("span", "make-read-tick", `✓ ${CHANGE.inChange}`));
    else if (row.unread) mark.append(make("span", "make-read-missing", CHANGE.notChecked));
    else mark.append(make("span", "make-read-missing", CHANGE.notFound));
    tr.append(make("td", "make-read-where", row.where), make("td", "make-read-was", `“${row.before}”`), make("td", "make-read-now", `“${row.after}”`), mark);
    body.append(tr);
  }
  table.append(thead, body);
  box.append(table);
  if (reads.some((row) => !row.ok && !row.unread)) box.append(make("p", "make-plan-line make-read-why", CHANGE.notFoundWhy));
  if (reads.some((row) => !row.ok && row.unread)) box.append(make("p", "make-plan-line make-read-why", CHANGE.notCheckedWhy));
  const others = alsoOf(state, also);
  if (others.length === 0) box.append(make("p", "make-plan-line make-also", CHANGE.alsoNone));
  for (const [what, lines] of others) box.append(make("p", "make-plan-line make-also", CHANGE.also(what, lines)));
  if (state.report?.left?.length) box.append(labelled(CHANGE.leftLabel, `${state.report.left.join(" · ")}.`));
  const reached = reachedLine(state);
  if (reached) box.append(reached);
  box.append(wayBack(CHANGE.undo, live, onUndo));
  return box;
}

/**
 * What else a change wrote that no row covers, each way of saying it once with its lines summed: the one thing a group
 * builds, the few it builds ("the times and tomorrow"), or the page's look or workings for a file of no one thing.
 *
 * @returns {[string, number][]}
 */
function alsoOf(state, also) {
  const said = new Map();
  for (const one of also.filter((group) => group.lines > 0)) {
    const ids = one.part ? [one.part] : one.parts;
    const names = namesOf(state, ids).map(lower);
    const what = names.length === 0 ? CHANGE.otherParts : names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
    said.set(what, (said.get(what) ?? 0) + one.lines);
  }
  return [...said];
}

/** After a going back: what was taken back, brought back or gone back to, and the way the other way. */
function backCard(state, { live, onUndo, onBring }) {
  const { how, what, kept } = state.back;
  const box = make("div", "make-built make-back");
  const undone = how === "undo";
  const words = undone ? CHANGE.undone(what) : how === "bring" ? CHANGE.brought(what) : CHANGE.went(what);
  box.append(make("p", "make-plan-line make-back-words", words));
  if (kept.length > 0) box.append(make("p", "make-plan-line make-back-kept", CHANGE.kept));
  // After bringing back, the way the other way is Undo, whatever else the server would let a press ask.
  const bring = how !== "bring" && (state.ways ? state.ways.bring : true);
  box.append(bring ? wayBack(CHANGE.bring, live, onBring) : wayBack(CHANGE.undo, live, onUndo));
  return box;
}

/**
 * A step the call cut off: what of it is in and, for a first build, what is not, kept as a step. At rest she says she
 * asks first thing next call; in a call it is that question, as the page's own decision: Finish it or Take it back.
 */
function cutCard(state, { who, live, facts, onFinish, onUndo, asking }) {
  const cut = cutOf(state, facts);
  const inside = cut.in.map(lower).join(", ");
  const outside = cut.notIn.map(lower).join(", ");
  if (!asking) {
    const box = make("div", "make-cut");
    box.append(make("h4", "make-plan-title", BUILD.cut(cut.title, cut.first)), make("p", "make-plan-line", `${BUILD.cutIn(inside, outside)} ${RECORD.cutAsk(who)}`));
    return box;
  }
  const box = make("div", "make-decision make-page-decision make-cut-ask");
  box.append(make("p", "make-card-title", BUILD.decision(RECORD.cutTopic)), make("p", "make-plan-line", `${BUILD.cut(cut.title, cut.first)} ${BUILD.cutIn(inside, outside)}`));
  const options = make("div", "make-options");
  options.append(
    option(1, { name: RECORD.finish, gets: RECORD.finishGets(cut.first ? "" : cut.title, cut.first), costs: RECORD.finishCosts, pick: cut.pick === 1, press: onFinish }, who, live),
    option(2, { name: RECORD.takeBack, gets: RECORD.takeGets(cut.first ? "" : cut.title, cut.first), costs: RECORD.takeCosts, pick: cut.pick === 2, press: onUndo }, who, live),
  );
  box.append(options);
  return box;
}

/** The page didn't open after a change: why, in the fault's part, and Take it back (her pick) or Mend it. */
function brokeCard(state, { who, live, onUndo, onMend }) {
  const box = make("div", "make-decision make-page-decision make-broke");
  box.append(make("p", "make-card-title", BUILD.decision(BUILD.brokenTopic)));
  // The page's own words for its fault: shown as the page's, and nowhere else.
  if (state.check?.fault?.message) {
    const own = make("p", "make-page-says");
    own.append(make("span", "make-page-says-who", `${BUILD.pageSays} `), make("q", "", state.check.fault.message));
    box.append(own);
  }
  const options = make("div", "make-options");
  options.append(
    option(1, { name: CHANGE.takeBack, gets: CHANGE.takeGets(state.title || ""), costs: CHANGE.takeCosts, pick: true, press: onUndo }, who, live),
    option(2, { name: CHANGE.mend, gets: CHANGE.mendGets, costs: CHANGE.mendCosts, pick: false, press: onMend }, who, live),
  );
  box.append(options);
  return box;
}

/** What the Page says in place of a page that didn't open after a change: the change, and the part the fault is in. */
export function brokeWords(state) {
  const part = faultPart(state);
  const id = (state.plan?.things ?? []).find((thing) => lower(thing.name) === part)?.id;
  const touched = Boolean(id) && (state.account?.reached ?? (state.change?.files ?? []).flatMap((file) => file.things ?? [])).includes(id);
  const reached = state.account?.reached ?? [...new Set((state.change?.files ?? []).flatMap((file) => file.things ?? []))];
  return { title: CHANGE.brokeTitle(state.title || ""), fault: touched ? CHANGE.touched(part, reached.length === 1) : BUILD.fault(part), part: id ?? null };
}

/** The part a fault is in, by the plan's things the faulty file builds; `""` when none is known. */
export function faultPart(state) {
  const file = state.check?.fault?.file;
  if (!file) return "";
  const built = (state.change?.files ?? []).find((one) => one.path === file);
  const id = built?.things?.[0];
  const thing = (state.plan?.things ?? []).find((one) => one.id === id);
  return thing ? lower(thing.name) : "";
}

/** The Built card: what they see, what she settled, exactly what was checked and what was not, and what she needs. */
function builtCard(state, who) {
  const box = make("div", "make-built");
  box.append(make("h4", "make-plan-title", BUILD.built));
  const line = (label, words, className = "make-plan-line") => {
    const p = make("p", className);
    p.append(make("strong", "", label), ` ${words}`);
    return p;
  };
  const report = state.report;
  // With no report of the model's, what they see is what the page said drew.
  const drawn = (state.plan?.things ?? []).filter((thing) => thing.area !== "knows" && thing.state === "built").map((thing) => lower(thing.name));
  const see = report?.see?.length ? report.see : drawn;
  if (see.length) box.append(line(BUILD.see, `${see.join(" · ")}.`));
  if (report?.changed?.length) box.append(line(BUILD.changed, `${report.changed.join(" · ")}.`));
  if (report?.added?.length) box.append(line(BUILD.added, `${report.added.join(" · ")}.`));
  if (report?.left?.length) box.append(line(BUILD.left, `${report.left.join(" · ")}.`));
  const settled = state.plan?.settled ?? [];
  if (settled.length > 0) {
    const p = make("p", "make-plan-line");
    p.append(make("strong", "", `${who} settled`), make("span", "make-say-if-not", " · say if not: "), `${settled.join(" · ")}.`);
    box.append(p);
  }
  // What was checked is what the page said of itself: never "it works".
  const check = state.check;
  const marked = check ? check.of.length : 0;
  box.append(line(BUILD.checkedLabel, check ? BUILD.checked(check.drew.length, marked) : BUILD.unchecked, "make-plan-line make-checked"));
  // What the page's check cannot check is never left unsaid.
  box.append(line(BUILD.notChecked, `${[...(report?.notChecked ?? []), BUILD.uncheckable].join("; ")}.`));
  if (report?.need) {
    const need = make("p", "make-plan-line make-need");
    need.append(make("strong", "", BUILD.need), " ", make("span", "make-need-words", report.need));
    box.append(need);
  }
  return box;
}

/** A step's day as the page's reader says it: "today", "yesterday", the weekday within the week, a date before. */
const dayOf = (at) => dayWord(at, Date.now());

/** A started project's Flow: its steps, the last first, each title and day, the one it stands at marked Now. */
export function drawSteps(node, state) {
  const steps = state.steps ?? [];
  if (steps.length === 0) return node.replaceChildren(make("p", "make-rest make-rest-plain", BUILD.noSteps));
  const list = make("ol", "make-steps");
  for (const step of steps) {
    const item = make("li", "make-step");
    item.dataset.kind = step.kind;
    const title = step.kind === "started" ? BUILD.kinds.started : step.kind === "cut" ? `${BUILD.kinds.cut}: “${String(step.title).replace(/^Cut off: /, "")}”` : step.title;
    item.append(make("span", "make-step-title", title), make("span", "make-step-day", dayOf(step.at)));
    if (step.n !== undefined && ((step.n === state.at && brokeOf(state)) || (state.broke ?? []).includes(step.n))) item.append(make("span", "pill make-step-broke", CHANGE.stepBroke));
    if (step.n !== undefined && step.n === state.at) item.append(make("span", "pill make-step-now", BUILD.now));
    else if (step.kind === "held") item.append(make("span", "pill make-step-kind", BUILD.kinds.held));
    list.append(item);
  }
  node.replaceChildren(list);
}

/**
 * A started project's Code: its files, and one file's text when pressed.
 *
 * @param {HTMLElement} node
 * @param {{files: {path: string}[], open: string|null, text: string|null}} code
 * @param {(path: string) => void} onOpen
 */
export function drawFiles(node, code, onOpen) {
  if (code.files.length === 0) return node.replaceChildren(make("p", "make-rest make-rest-plain", BUILD.noFiles));
  const list = make("ul", "make-files");
  for (const file of code.files) {
    const item = make("li", "");
    const press = button(`make-file${file.path === code.open ? " is-open" : ""}`, file.path, () => onOpen(file.path));
    press.setAttribute("aria-pressed", String(file.path === code.open));
    item.append(press);
    list.append(item);
  }
  const text = make("pre", "make-file-text");
  text.textContent = code.text ?? "";
  text.hidden = code.text === null;
  node.replaceChildren(list, text);
}
