/**
 * The facts of a board: what a board is told, written down so that another
 * board can be told the same.
 *
 * The call's page tells its board what the model made, what the guide is
 * doing, which map is in force and how the call stands (`../board.js`).
 * `shared` stands between the page and that board: each such telling goes
 * through as it did, and is said as a fact. `createTeller` is the other end:
 * on a phone or a tablet it tells a board each fact it is given, by the
 * method the fact was read from.
 *
 * A fact that is a state has a `key`, and the newest of a key is all that is
 * kept of it (`ledger.js`): a board that begins late is told the newest of
 * each. A fact that is a move has none, and is told only as it happens.
 *
 *   {type: "call", key: "call", live, joining, ended, persona, model}
 *   {type: "map", key: "map", map, standing: {drawn, current, making}, why}
 *   {type: "draft", key: "draft:<call>", of: "walk"|"board", call, nth, title?, labels?, id?, kind?, language?}
 *   {type: "walk", op: "done", key: "walk:<id>", drops, call, id, title, stops, version, nth}
 *   {type: "board", op: "done", key: "piece:<id>@<n>", drops, call, id, title, kind, language, content, version, nth}
 *   {type: "walk"|"board", op: "failed", drops, call, cancelled}
 *   {type: "walk", op: "go", id, stop}
 *   {type: "texts", key: "texts:<id>", id, texts: {<path>: <text>}}
 *   {type: "stop", id, at, quiet}
 *   {type: "guide", key: "guide", walk: <id>|null, at, phase, why, heard: number[]}
 *   {type: "heard", key: "heard:<id>", id, at, heard: number[], ended}
 *   {type: "busy", key: "busy", on}
 *   {type: "work", key: "work", line: string|null, who, waiting}
 *   {type: "drawing", key: "drawing", line: string|null, who}
 *   {type: "notice", key: "notice:<name>", name, text: string|null, kind}
 *   {type: "pick", key: "pick", pick}
 *   {type: "pick", pick}
 *   {type: "front", key: "front", tab, altitude}
 *   {type: "move", do: "map"|"altitude"|"take"|"handBack", to}
 *   {type: "clear", resets: true, drops}
 *   {type: "made", key: "made", made: {name, word, line, things, order, steps, now, broke, pickable, story}|null}
 *   {type: "pr", key: "pr", on, line, drops?}
 *
 * `nth` is the place of a thing's tab among the tabs, counted as they came.
 * `drops` names the keys that stand no longer once the fact is taken. The
 * second `pick` is the pick as it stands, said again to whoever follows: a
 * pick from a phone was not taken, and that phone shows it still.
 *
 * On a project started here the board's Project tab is the making view, and
 * a phone is told it as one fact, `made` (`../make/phone.js` writes its
 * body): the plan's things with their states, ticks and badges, the cards'
 * order, the steps, and the one line of the work. Its pick is a thing of the
 * plan, `{kind: "thing", id}` (`id` `null` for a spot on the made page),
 * which the board's own place does not hold.
 *
 * Nothing of the conversation is a fact: not what was said, not the
 * notebook, not what the model read, looked for or thought, not what was
 * attached to a question. So the line of the model's work is said without
 * what the model works on (`work`), and a file the person attached is said
 * by no name and with none of its text: a stop in one names the path that
 * names no file (`../dropped.js`), its text is left out of `texts`, and
 * lines pointed at in it are pointed at on the call's screen alone. What is
 * written of a drawing or a page while it is being made stays with the page
 * that makes it.
 *
 * Nothing of a pull request is a fact either, while one is open on the
 * call's board: not its card, not a walk of its change (a stop on one of its
 * sides, or its last stop), not the text of its code at a commit. A phone
 * would carry them over plain http. It is told only that one is open (`pr`),
 * and its board says the pull request is on the main screen.
 */
import { ATTACHED, droppedName } from "../dropped.js";

/** The notices of the board's top edge that another board is told: the ones about the model and a question. */
const NOTICES = ["model", "question"];

/** Everything a cleared board lets go of. The call and the map stay: they are not the conversation's. */
const CLEARED = ["draft:", "walk:", "piece:", "texts:", "heard:", "guide", "front", "busy", "work", "drawing", "notice:question", "pick"];

/**
 * The order facts are told in when they did not come one by one, as they happened: what stands is told before
 * what is said of it.
 */
const RANK = { clear: 0, call: 1, map: 2, made: 2, pr: 2, draft: 3, walk: 3, board: 3, texts: 4, heard: 5, guide: 6, busy: 7, work: 7, drawing: 7, notice: 7, pick: 8, front: 9, stop: 9, move: 9 };

/**
 * Facts in the order a board that holds none of them is told them: what stands before what is said of it, and
 * what has a tab in the order the tabs came.
 *
 * @param {object[]} facts in the order the ledger gave them
 * @returns {object[]}
 */
export function inOrder(facts) {
  const rank = (fact) => RANK[fact.type] ?? 9;
  const tab = (fact) => (rank(fact) === RANK.walk && Number.isFinite(fact.nth) ? fact.nth : Infinity);
  return facts
    .map((fact, at) => ({ fact, at }))
    .sort((a, b) => rank(a.fact) - rank(b.fact) || (tab(a.fact) === tab(b.fact) ? 0 : tab(a.fact) - tab(b.fact)) || a.at - b.at)
    .map(({ fact }) => fact);
}

/** Whether a path is of a file the person attached to a question: its name and its text stay where it was attached. */
const attached = (path) => typeof path === "string" && droppedName(path) !== null;

/** A pick as another board is told it: lines of an attached file are pointed at on the call's screen alone. */
const pointed = (pick) => (pick?.kind === "lines" && attached(pick.path) ? null : (pick ?? null));

/** Whether a walk's stops are of a pull request's change: one lights a side of it, or is its last stop. */
const ofPull = (stops) => Array.isArray(stops) && stops.some((stop) => Boolean(stop?.side) || stop?.kind === "close");
/** A stop as another board is told it: one in an attached file is said by the path that names no file. */
const stopSaid = (stop) => (attached(stop?.path) ? { ...stop, path: ATTACHED } : stop);

/**
 * The facts the page says itself, of what it keeps beside its board.
 */
export const facts = Object.freeze({
  /**
   * The text of each file of the project that a walkthrough's stops name, as the page keeps it: another board
   * lights the lines the model read, whatever becomes of the file. A file the person attached is not among
   * them.
   *
   * @param {{id: string, texts?: Map<string, string>}} walk
   */
  texts: (walk) => {
    // The code of a pull request at a commit stays on this computer's screen.
    // A side's text is kept under its side and its path (`../pr/stops.js`).
    const sides = new Set(walk.stops?.filter((stop) => stop.side).map((stop) => `${stop.side}:${stop.path}`) ?? []);
    return { type: "texts", key: `texts:${walk.id}`, id: walk.id, texts: Object.fromEntries([...(walk.texts ?? [])].filter(([key]) => !attached(key) && !sides.has(key))) };
  },
  /** What the person points at for their next question, on whichever screen they pointed. */
  pick: (pick) => ({ type: "pick", key: "pick", pick: pointed(pick) }),
  /** The pick as it stands, said again: what a phone pointed at was not taken, and the phone shows it still. */
  pickAgain: (pick) => ({ type: "pick", pick: pointed(pick) }),
  /**
   * The tab the page's board has in front, and the altitude it is seen from: where a board that begins to be
   * told opens while the persona has no walkthrough in hand.
   *
   * @param {{tab: string, altitude: string}} front
   */
  front: ({ tab, altitude }) => ({ type: "front", key: "front", tab, altitude }),
  /**
   * What the person said or typed of the board: an altitude, that they take it, that they hand it back. It is
   * their move, on every board they have.
   *
   * @param {{do: "altitude"|"take"|"handBack", to?: string}} phrase
   */
  move: (phrase) => ({ type: "move", do: phrase.do, to: phrase.to ?? null }),
  /**
   * A started project as a phone's board shows it (`../make/phone.js`), or `null` for none.
   *
   * @param {object|null} made
   */
  made: (made) => ({ type: "made", key: "made", made: made ?? null }),
});

/**
 * The board the page tells, saying each telling as a fact.
 *
 * @template Board
 * @param {Board} board from `createBoard`
 * @param {(fact: object) => unknown} say takes a fact as it happens (`publish.js`)
 * @param {{persona: () => string, model: () => string}} names the names the page's sentences use: the persona
 *   of the call, and the model as the page names it, empty while it names none
 * @returns {Board} the same board: `handle`, `showStop`, `setGuide`, `setMap`, `showMap`, `setLive`, `named`,
 *   `busy`, `work`, `drawing`, `notice` and `clear` are said as they are done. `work` takes one field more
 *   than the board's own: `plain`, the sentence as another board is told it
 */
export function shared(board, say, { persona, model }) {
  /** What is being made, by the call that makes it: the whole of what its draft events have said. */
  const drafts = new Map();
  /** How many versions of each piece went up. */
  const versions = new Map();
  /** The place of each finished thing's tab among the tabs, by the tab's key, and how many tabs have come. */
  const places = new Map();
  let tabs = 0;
  /** Whether a pull request is open on the board, and the walks of its change, which no other board is told of. */
  let pulled = false;
  let pulledLine = "";
  const withheld = new Set();
  /** What the guide last said it was doing, and the walkthrough it was last said to be on, by id. */
  let guide = null;
  let guided = null;
  /** How the call stands; `ended` once one has been live here and none is on or on its way. */
  const call = { live: false, joining: false, ended: false };
  let wasLive = false;
  const sayCall = () => say({ type: "call", key: "call", ...call, persona: persona(), model: model() });
  const sayHeard = (id) => {
    const progress = id ? board.progress(id) : null;
    if (progress) say({ type: "heard", key: `heard:${id}`, id, ...progress });
  };
  /**
   * Say what the guide is doing, with what the board worked out of the walkthrough it is on: which of its
   * stops are heard. A board told both works nothing out, so it cannot come to another answer. The guide is
   * said to be on a walkthrough only while the board holds that very one: one made again since is another,
   * which the guide is not on.
   */
  const sayGuide = () => {
    const now = guide?.walk && board.walk(guide.walk.id) === guide.walk ? guide.walk.id : null;
    if (now) say({ type: "guide", key: "guide", walk: now, at: guide.at, phase: guide.phase, why: guide.why ?? null, heard: board.progress(now)?.heard ?? [] });
    else say({ type: "guide", key: "guide", walk: null, at: 0, phase: "idle", why: null, heard: [] });
    if (guided && guided !== now) sayHeard(guided);
    sayHeard(now);
    guided = now;
  };

  return {
    ...board,
    handle(event) {
      const { type, op, call: by } = event;
      if (op === "open") {
        drafts.set(by, { type: "draft", key: `draft:${by}`, of: type, call: by, nth: (tabs += 1) });
        say(drafts.get(by));
      } else if (op === "draft" && drafts.has(by)) {
        const next = { ...drafts.get(by) };
        // What is written of a drawing or a page while it is made stays on this page. While a pull request is open, a
        // walk's title and labels are its words, and stay too.
        const named = !(pulled && type === "walk");
        for (const field of ["title", "id", "kind", "language"]) if (typeof event[field] === "string" && (named || field !== "title")) next[field] = event[field];
        if (named && Array.isArray(event.labels)) next.labels = event.labels;
        drafts.set(by, next);
        say(next);
      } else if (op === "failed") {
        drafts.delete(by);
        say({ type, op, drops: [`draft:${by}`], call: by, cancelled: event.cancelled === true });
      } else if (op === "done" && type === "walk" && ofPull(event.stops)) {
        // A walk of a pull request's change is not said: what was said of its draft goes.
        withheld.add(event.id);
        drafts.delete(by);
        say({ type: "pr", key: "pr", on: pulled, line: pulledLine, drops: [`draft:${by}`] });
      } else if (op === "done") {
        const tab = type === "walk" ? `walk:${event.id}` : `piece:${event.id}`;
        // A thing made again keeps its tab's place; a new one has the place its draft took.
        const nth = places.get(tab) ?? drafts.get(by)?.nth ?? (tabs += 1);
        places.set(tab, nth);
        drafts.delete(by);
        const { id, title, version } = event;
        if (type === "walk") {
          // A walkthrough made again starts over: what was kept of the one before it goes.
          say({ type, op, key: `walk:${id}`, drops: [`draft:${by}`, `texts:${id}`, `heard:${id}`], call: by, id, title, stops: Array.isArray(event.stops) ? event.stops.map(stopSaid) : event.stops, version, nth });
        } else {
          const n = (versions.get(id) ?? 0) + 1;
          versions.set(id, n);
          say({ type, op, key: `piece:${id}@${n}`, drops: [`draft:${by}`], call: by, id, title, kind: event.kind, language: event.language, content: event.content, version, nth });
        }
      } else if (op === "go") say({ type, op, id: event.id, stop: event.stop });
      const out = board.handle(event);
      // A walkthrough the guide was on has been made again: the guide is on none the board holds.
      if (op === "done" && type === "walk" && guided === event.id) sayGuide();
      return out;
    },
    showStop(walk, at, quiet = false) {
      if (!withheld.has(walk.id)) say({ type: "stop", id: walk.id, at, quiet: quiet === true });
      board.showStop(walk, at, quiet);
      // The stop a walkthrough was last shown at is part of what stands of it.
      sayHeard(walk.id);
    },
    setGuide(state) {
      board.setGuide(state);
      guide = state;
      sayGuide();
    },
    setMap(map, how, why) {
      say({ type: "map", key: "map", map, standing: { drawn: Boolean(how.drawn), current: how.current !== false, making: Boolean(how.making) }, why: why ?? "loaded" });
      return board.setMap(map, how, why);
    },
    showMap() {
      say({ type: "move", do: "map", to: null });
      return board.showMap();
    },
    setLive(on, joining = false) {
      wasLive = wasLive || on === true;
      call.live = on === true;
      call.joining = joining === true;
      call.ended = wasLive && !call.live && !call.joining;
      sayCall();
      return board.setLive(on, joining);
    },
    named() {
      sayCall();
      return board.named();
    },
    busy(working) {
      say({ type: "busy", key: "busy", on: Boolean(working) });
      return board.busy(working);
    },
    work(state) {
      // Another board is told that the model is at work, and not on what: the sentence that names nothing it
      // reads or looks for, where the page gives one.
      say({ type: "work", key: "work", line: state?.plain ?? state?.line ?? null, who: state?.who ?? "", waiting: state?.waiting === true });
      return board.work(state);
    },
    drawing(state) {
      say({ type: "drawing", key: "drawing", line: state?.line ?? null, who: state?.who ?? "" });
      return board.drawing(state);
    },
    notice(name, text, kind) {
      if (NOTICES.includes(name)) say({ type: "notice", key: `notice:${name}`, name, text: text ?? null, kind: kind ?? "info" });
      return board.notice(name, text, kind);
    },
    /**
     * Whether a pull request is open on the board: another board is told only that, and the line it says
     * meanwhile.
     *
     * @param {boolean} on
     * @param {string} line what another board says while one is open
     */
    pulled(on, line) {
      if (pulled === Boolean(on)) return;
      pulled = Boolean(on);
      pulledLine = pulled ? line : "";
      say({ type: "pr", key: "pr", on: pulled, line: pulledLine });
    },
    clear() {
      drafts.clear();
      versions.clear();
      withheld.clear();
      places.clear();
      tabs = 0;
      guide = null;
      guided = null;
      say({ type: "clear", resets: true, drops: CLEARED });
      return board.clear();
    },
  };
}

/**
 * @typedef {{live: boolean, joining: boolean, ended: boolean, persona: string, model: string}} Call how the
 *   call stands on the screen that holds it: on, on its way, or over after one was on; who explains; and the
 *   model as that page names it, empty while it names none
 */

/**
 * Tells a board the facts of another: the board of a phone or a tablet, which follows the one the call's page
 * tells. Her stop never takes the screen there: the guide's own moves bring no tab to the front, and what is
 * finished does. A board that begins to be told, or begins again, opens where she is: on her walkthrough with
 * the board following it when she has one in hand, and otherwise on the tab and at the altitude the other
 * board has in front.
 *
 * @param {ReturnType<typeof import("../board.js").createBoard>} board
 * @param {object} [hears]
 * @param {(call: Call) => void} [hears.onCall] how the call stands, and the names the board's sentences use,
 *   before the board is told of either
 * @param {(made: object|null) => void} [hears.onMade] a started project as the other board shows it, or `null`
 *   once there is none
 * @returns {{take: (batch: Partial<import("./follow.js").Batch>) => void, telling: boolean,
 *   front: () => {tab: string, altitude: string}|null, pick: () => object|null, map: () => object|null}}
 *   `take` tells the board a batch of facts: one that is `fresh` lets go of everything first; the `gone` keys
 *   are taken back; one that came `late` is told as what stands, in the order a board that holds nothing
 *   needs. `telling` is whether the board is being told now: what it does then is nobody's press here.
 *   `front` is what the other board has in front, `pick` what is pointed at as it last said, and `map` the
 *   map in force there: each `null` for none
 */
export function createTeller(board, { onCall = () => {}, onMade = () => {} } = {}) {
  /** The drafts this board was told of, by the call that makes each: which kind it is. */
  const drafts = new Map();
  /** The map in force, for the names of the parts a walkthrough's stops are on. */
  let map = null;
  let front = null;
  let pick = null;
  let telling = false;
  /** The walkthrough the guide was last said to be on, by id, and the phase it was said to be in. */
  let guided = { walk: null, phase: "idle" };

  /**
   * A walkthrough's stops, each stop on a part with the part's name beside it, as the map in force names it
   * when the walkthrough arrives: the name stays if a later map lacks the part.
   */
  const named = (stops) => stops.map((stop) => (typeof stop.path === "string" ? { ...stop } : { ...stop, partName: map?.parts?.find((part) => part.id === stop.part)?.name ?? stop.partName ?? "" }));

  function tell(fact, late) {
    switch (fact.type) {
      case "call":
        onCall({ live: fact.live === true, joining: fact.joining === true, ended: fact.ended === true, persona: String(fact.persona ?? ""), model: String(fact.model ?? "") });
        board.setLive(fact.live === true, fact.joining === true);
        board.named();
        return;
      case "map":
        map = fact.map ?? null;
        // A map that stood before this board was told of it is no news here.
        board.setMap(map, fact.standing ?? {}, late ? "loaded" : fact.why);
        return;
      case "draft":
        if (!drafts.has(fact.call)) {
          drafts.set(fact.call, fact.of);
          board.handle({ type: fact.of, op: "open", call: fact.call });
        }
        board.handle({ type: fact.of, op: "draft", call: fact.call, title: fact.title, labels: fact.labels, id: fact.id, kind: fact.kind, language: fact.language });
        return;
      case "walk":
      case "board": {
        if (fact.op === "done" || fact.op === "failed") drafts.delete(fact.call);
        const { type, op, call, id, title, version } = fact;
        if (op === "done" && type === "walk") board.handle({ type, op, call, id, title, stops: named(fact.stops ?? []), version });
        else if (op === "done") board.handle({ type, op, call, id, title, kind: fact.kind, language: fact.language, content: fact.content, version });
        else if (op === "failed") board.handle({ type, op, call, cancelled: fact.cancelled === true });
        else if (op === "go") board.handle({ type, op, id, stop: fact.stop });
        return;
      }
      case "texts": {
        const walk = board.walk(fact.id);
        if (!walk) return;
        walk.texts = new Map(Object.entries(fact.texts ?? {}));
        board.named();
        return;
      }
      case "stop": {
        const walk = board.walk(fact.id);
        if (walk) board.showStop(walk, fact.at, true);
        return;
      }
      case "guide": {
        const walk = fact.walk ? board.walk(fact.walk) : null;
        guided = { walk: walk ? fact.walk : null, phase: walk ? fact.phase : "idle" };
        board.setGuide(walk ? { walk, at: fact.at, phase: fact.phase, why: fact.why ?? null, heard: fact.heard ?? [] } : { walk: null, at: 0, phase: "idle", why: null });
        return;
      }
      case "heard":
        board.recall(fact.id, { at: fact.at, heard: fact.heard ?? [], ended: fact.ended === true });
        return;
      case "busy":
        board.busy(fact.on === true);
        return;
      case "work":
        board.work(fact.line ? { line: fact.line, who: fact.who, waiting: fact.waiting === true } : null);
        return;
      case "drawing":
        board.drawing(fact.line ? { line: fact.line, who: fact.who } : null);
        return;
      case "notice":
        if (NOTICES.includes(fact.name)) board.notice(fact.name, fact.text ?? null, fact.kind);
        return;
      case "pick":
        pick = fact.pick ?? null;
        // A thing of a started project is no pick of the place's: the panel of the project shows it.
        board.place.pick(pick?.kind === "thing" ? null : pick, "page");
        return;
      case "made":
        onMade(fact.made ?? null);
        return;
      case "pr":
        // Nothing of a pull request comes here: the board says where it is.
        board.notice("pr", fact.on === true && typeof fact.line === "string" && fact.line ? fact.line : null, "info");
        return;
      case "front":
        front = { tab: fact.tab, altitude: fact.altitude };
        return;
      case "move":
        // The page's own move (a map drawn inside a question comes forward), or the person's, said or typed.
        if (fact.do === "map") board.showMap();
        else if (fact.do === "altitude") board.place.turn(fact.to, "person");
        else if (fact.do === "take") board.place.take();
        else if (fact.do === "handBack") {
          const hers = board.behind();
          if (hers) board.follow(hers.id);
          else board.place.handBack();
        }
        return;
      case "clear":
        drafts.clear();
        front = null;
        pick = null;
        guided = { walk: null, phase: "idle" };
        board.clear();
        return;
      default:
    }
  }

  /** Take back what stood under a key that stands no longer. */
  function untell(key) {
    if (key.startsWith("draft:")) {
      const call = key.slice(6);
      const of = drafts.get(call);
      drafts.delete(call);
      // It went while this board was not listening: nobody here is told why.
      if (of) board.handle({ type: of, op: "failed", call, cancelled: true });
    } else if (key.startsWith("notice:")) board.notice(key.slice(7), null);
    else if (key === "work") board.work(null);
    else if (key === "drawing") board.drawing(null);
    else if (key === "busy") board.busy(false);
    else if (key === "pick") tell({ type: "pick", pick: null }, true);
    else if (key === "made") onMade(null);
  }

  /** Go to where she is: her walkthrough, with the board following it; with none in hand, what the other board has in front. */
  function arrive() {
    const hers = board.playing()?.walk ?? board.behind();
    if (hers) board.follow(hers.id);
    else if (front) board.bring(front);
  }

  /** Let go of everything this board was told: what it is told next is all that stands. */
  function letGo() {
    for (const name of NOTICES) board.notice(name, null);
    board.work(null);
    board.drawing(null);
    board.busy(false);
    onMade(null);
    tell({ type: "clear" }, true);
  }

  return {
    take({ facts: told = [], fresh = false, late = false, gone = [] }) {
      telling = true;
      try {
        if (fresh) letGo();
        for (const fact of late ? inOrder(told) : told) tell(fact, late);
        // What went while this board was not listening is taken back once what took its place is told: a
        // draft that was finished has become its tab by then, and one that was not is dropped.
        for (const key of gone) untell(key);
        if (fresh) arrive();
        // A board that was away while she played missed the stops that took the pane with them, and finds
        // her paused: where it follows her, her stop is seen from where it is shown. One the person was
        // looking around on stays where they left it.
        else if (late && guided.phase === "paused" && board.front().tab === `walk:${guided.walk}` && !board.place.state().taken) board.place.handBack();
      } finally {
        telling = false;
      }
    },
    get telling() {
      return telling;
    },
    front: () => front,
    pick: () => pick,
    map: () => map,
  };
}
