/**
 * The page's side of making something new, as the page (`../app.js`) wires
 * it in on `/?new` alone: the state (`pending.js`) and the view of the
 * Project tab that draws it (`view.js`), whether the server lets this page
 * start such a call (`GET /make`), and the words the page acts on itself.
 *
 * What the person says is settled (`said`) before her hand-off for it comes
 * (`own`): a phrase whose window stands is acted on at once, the board
 * shows it, the choice goes to the model as typed words (`desk.made`), and
 * her line waits for the hand-off it answers. With none in a moment, she is
 * given it as news; a hand-off that comes later for the same words is told
 * the answer covers it. Typed, the same words take the same path (`typed`).
 *
 * A choice stands on the board while the request that carries it to the model
 * stands: one that fails, or never runs, leaves the decision open again, as
 * the server still has it, and her line for the choice is not given after.
 *
 * From the go-ahead on, the build (`build.js`) holds what the board shows of
 * the work and the builder (`builder.js`) asks the server for it. The build's
 * phrases ("wait", "stop", "carry on", a yes after "Build it?", "no" in the
 * first seconds) are acted on the same way, but her line for each comes only
 * once the server has answered, and answers her hand-off for the words when
 * it comes. On a project this server started the same side draws its Page,
 * Map, Flow and Code (`open`).
 */
import { PAGE_MARK } from "../brain/local.js";
import { PLEDGE_MS } from "../pledge.js";
import { TOLD } from "../desk.js";
import { routeFor } from "../project.js";
import { brokeOf, changedOf, createBuild, firstBuilt, idleOf } from "./build.js";
import { SILENT_MS, createBuilder } from "./builder.js";
import { addressOf } from "./made.js";
import { phonePick } from "./phone.js";
import { asksBack, asksBuild, asksGoBack, asksRetry, asksWhere, buildPhraseOf, downOf, hushOnly, leadsOnly, takesChange, wayOf, wishOf } from "./phrases.js";
import { wordOf } from "./cards.js";
import { stepNamed } from "./words.js";
import { POSITIONS, cardOf, createPending } from "./pending.js";
import { WIDE_BOARD, createView } from "./view.js";
import { BACK_LINES, BUILD_LINES, CLOSED, DOWN, RECORD_LINES, RECORD_TYPED } from "./words.js";
import { closingOf, cutOf, didLine, didOf, keepingOf, storyStands } from "./keeping.js";
import { createKept } from "./kept.js";
import { storyOf } from "./story.js";
import { settledWords } from "../transcript.js";

export { WIDE_BOARD };
const wide = () => (typeof globalThis.matchMedia === "function" ? globalThis.matchMedia(WIDE_BOARD).matches : true);
/** How long a hand-off for a phrase of the build waits on the server's answer before it is closed all the same. */
const UNANSWERED_MS = 8_000;
/** How long words the page acted on are known as answered: a hand-off for them that comes later is covered. */
const ANSWERED_MS = 10_000;
/** Where the board is, as her line for a change of position says it. */
const AT = Object.freeze({ page: "on the page", map: "on the map", flow: "in the flow", code: "in the code" });

/**
 * @param {object} options
 * @param {() => string} options.personaName the persona the page's sentences name
 * @param {() => ({tell: {result: (delegations: string[], line: string) => void}}|null)} options.call the call
 *   that is on
 * @param {() => ({made: (lines: object[], go?: "build"|"carry") => unknown}|null)} options.desk the desk of the call
 *   that is on
 * @param {() => void} options.onCancel the person cancelled the sketch being made: the question at work stops
 * @param {(state: import("./pending.js").State) => void} options.onChange what stands changed
 * @param {() => boolean} [options.opens] whether the name in the row opens the sheet of projects now
 * @param {(control: HTMLElement) => void} [options.onOpen] the person pressed it
 * @param {() => string|null} [options.thread] the call's thread: the go-ahead names it
 * @param {() => boolean} [options.walking] whether a walkthrough plays or stands paused: a bare yes is its, then
 * @param {(state: import("./build.js").State) => void} [options.onBuild] the build changed: the notebook and her
 *   column follow it
 * @param {(project: {id: string, name: string, where: string}) => void} [options.onProject] the server started the
 *   project at the go-ahead: from here the page is that project's
 * @param {(pick: {name: string, clear: () => void}|null) => void} [options.onPick] what was picked on the made page,
 *   by the board's own name for it, or `null` once it is let go: the typed box asks about it
 * @param {typeof globalThis.fetch} [options.fetch]
 * @param {typeof globalThis.setTimeout} [options.setTimeout]
 * @param {typeof globalThis.clearTimeout} [options.clearTimeout]
 * @param {() => number} [options.now]
 */
export function createMaker({
  personaName,
  call,
  desk,
  onCancel,
  onChange,
  opens = () => false,
  onOpen = () => {},
  thread = () => null,
  walking = () => false,
  onBuild = () => {},
  onProject = () => {},
  onPick = () => {},
  fetch = (...request) => globalThis.fetch(...request),
  setTimeout = globalThis.setTimeout,
  clearTimeout = globalThis.clearTimeout,
  now = Date.now,
}) {
  /** The words the page last acted on, her line for them, whether she was given it, and when. */
  let acted = null;
  let timer = null;
  /**
   * The page's own request that carries the person's choice to the model, the card's name, and whether the server has
   * begun its turn (so has taken the choice), until it ends.
   */
  let owed = null;

  /** The made page's address once the page has reached it, whether presses reach the page, and a started project's files. */
  let address = null;
  let reaching = null;
  let trying = false;
  let code = null;

  /**
   * The yes's window is the card's too: once the card Build it is not drawn, a plan put again needs her ask again.
   * `true` when it closed it: that change of the build's draws the board.
   */
  const unask = () => {
    if (build.state.until.goYes === 0 || pending.window().plan) return false;
    build.closeYes();
    return true;
  };
  /** What the project keeps, as last read: the story, the chips from the record, the cut's in and not in. */
  // What it keeps changing is a change of what stands: the board draws it, and a phone is told it.
  const kept = createKept({
    fetch,
    onChange: () => {
      draw();
      onChange(pending.state);
    },
  });
  /** What the view is given beside the two states: the made page's address, Try it, the files, the record. */
  const given = () => ({ address, trying, code, record: kept.state });
  /** The page's own questions that finish a change the call cut off: held to the small leave as a wish is. */
  const finishing = new WeakSet();

  /** The pick last told to the typed box, so it is told once for each change. */
  let toldPick = null;
  /** The thing the last question the person's words started was sent with, picked by them: the one a change is at. */
  let sentWith = null;
  const pending = createPending({
    build: () => build.state,
    backYes: () => now() < build.state.until.backYes,
    onChange(state) {
      if (unask()) return;
      if (state.pick !== toldPick) {
        toldPick = state.pick;
        onPick(state.pick ? { name: state.pick.name, clear: () => pending.letGo() } : null);
      }
      view.show(state, build.state, given());
      onChange(state);
    },
  });
  /** What the foot last asked after a change, a going back or Before: asked again only when that moment changes. */
  let hinted = "";
  /** The foot's ask for the moment the build stands at: once for each moment, until the person speaks. */
  function hint(state) {
    const what = brokeOf(state) ? "broke" : cutAsks() ? "cut" : changedOf(state) ? (state.view === "before" ? "after" : "change") : state.back && state.phase === "built" ? (state.back.how === "bring" ? "change" : "bring") : null;
    const key = JSON.stringify([what, state.account?.step ?? null, state.back?.n ?? null, state.view, state.phase]);
    if (key === hinted) return;
    hinted = key;
    if (what) pending.ask(what);
  }
  /** The phase last drawn: a change that has just ended brings the steps and the files again. */
  let phase = "none";
  /** Questions that wait for a going back to be answered before they say what they carry (`marks`). */
  let afterBack = [];
  /** How long a change's end waits for its page's word before it is shown as it ended, unchecked. */
  let awaited = null;
  const build = createBuild({
    now,
    onChange(state) {
      if (unask()) return;
      const ended = ["starting", "building"].includes(phase) && !["starting", "building"].includes(state.phase);
      const begun = !["starting", "building"].includes(phase) && ["starting", "building"].includes(state.phase);
      phase = state.phase;
      // Work that begins brings the made page into sight: what is written, and its check, are the Page's.
      if (begun && pending.state.position !== "page") pending.turn("page");
      // Once the work opens a file nothing is picked: the page is being written under the pick.
      if (["starting", "building"].includes(state.phase) && pending.state.pointing) pending.aim(false);
      if (!state.backing && afterBack.length > 0) for (const resume of afterBack.splice(0)) resume();
      if (state.awaiting && awaited === null) awaited = setTimeout(() => ((awaited = null), build.settle()), SILENT_MS);
      else if (!state.awaiting && awaited !== null) {
        clearTimeout(awaited);
        awaited = null;
      }
      if (ended && state.project) void refresh();
      if (state.project && state.page && !address) void reach();
      // The call's first change, or a going back, takes the short story down: that change's card stands.
      if (state.sent || ["starting", "building"].includes(state.phase) || state.back) kept.down();
      hint(state);
      view.show(pending.state, state, given());
      onChange(pending.state);
      onBuild(state);
    },
  });
  const builder = createBuilder({
    build,
    thread,
    who: personaName,
    name: () => pending.state.name,
    plan: () => planOf(pending.state),
    ask: (text, go) => desk()?.made([{ who: "person", text, typed: true }], go) ?? null,
    drop: (task) => desk()?.stop(task.id),
    tell: (line, end) => say(line, end),
    onProject,
    fetch,
    setTimeout,
    clearTimeout,
  });
  const view = createView({
    personaName,
    onTurn: (position) => pending.turn(position),
    onChoose: (n) => press({ do: "choose", n }),
    onPoint: (n) => pending.point(n),
    onBuild: () => press({ do: "build" }),
    onCancel,
    opens,
    onOpen,
    build: {
      onWait: () => void builder.hold(),
      onStop: () => void builder.stop(),
      onCarry: () => builder.carry(),
      onRetry: () => builder.retry(),
      onLeave: () => builder.leave(),
      onTry: (on) => {
        trying = on;
        draw();
      },
      onCheck: (check) => builder.checked(check),
      onCode: (path) => void readFile(path),
      onUndo: () => void goBack("undo"),
      onBring: () => void goBack("bring"),
      onSee: (seen) => see(seen),
      onAim: (on) => {
        pending.aim(on);
        if (on && trying) {
          trying = false;
          draw();
        }
      },
      onPicked: (pick) => pending.picked(pick),
      onLetGo: () => letGo(),
      onMend: () => builder.mend(),
      onFinish: () => {
        // A press says nothing to be heard: her line for it is news.
        acted = null;
        finish();
      },
    },
  });

  /** Before or After: Before is a step back, where nothing is picked, so Point goes off with it. */
  function see(view) {
    if (view === "before") pending.aim(false);
    build.see(view);
  }

  /**
   * The person let the pick go: the foot goes back to what the moment asks, or to nothing, never to words heard before
   * the pick.
   */
  function letGo() {
    if (!pending.state.pick) return;
    pending.letGo();
    pending.forget();
    hinted = "";
    hint(build.state);
  }

  /** Go back as the person asked, by a press or a phrase; the steps are read again once the server has answered. */
  async function goBack(back) {
    if (await builder.back(back)) await refresh();
  }

  const draw = () => view.show(pending.state, build.state, given());

  /** The made page's address, once the listener is open. */
  function reach() {
    reaching ??= (async () => {
      const listener = await builder.listen();
      if (!listener) {
        reaching = null;
        return;
      }
      address = addressOf(listener);
      draw();
    })();
    return reaching;
  }

  /** A started project's files, for the Code; one file's text once pressed. */
  async function readFiles() {
    const id = build.state.project?.id;
    if (!id) return;
    try {
      const listed = await (await fetch(routeFor("/code", id), { headers: { [PAGE_MARK.name]: PAGE_MARK.value } })).json();
      code = { files: Array.isArray(listed?.files) ? listed.files.map((file) => ({ path: String(file.path) })) : [], open: code?.open ?? null, text: code?.text ?? null };
      draw();
    } catch {
      // The Code says nothing is written until the files can be read.
    }
  }
  async function readFile(path) {
    const id = build.state.project?.id;
    if (!id || !code) return;
    try {
      const read = await (await fetch(routeFor(`/code?path=${encodeURIComponent(path)}`, id), { headers: { [PAGE_MARK.name]: PAGE_MARK.value } })).json();
      code = { ...code, open: path, text: typeof read?.text === "string" ? read.text : null };
      draw();
    } catch {
      // A file that could not be read is left closed.
    }
  }

  /** How long the page waits before asking a server it lost where the work stands, and how many times it asks. */
  const AGAIN_MS = 5_000;
  const AGAIN_MAX = 60;
  let again = 0;

  /**
   * The steps again, once a change has kept one, and the files with them. A build the page lost the server in the
   * middle of is read back from the steps once the server answers again. Steps read while a turn is at work leave
   * the ways back as they were: a turn that is stopped or writes nothing leaves the card's press as it was.
   */
  async function refresh() {
    const id = build.state.project?.id;
    if (!id) return;
    const lost = () => build.state.phase === "failed" && build.state.refusal?.code === "unreached";
    try {
      const response = await fetch(routeFor("/changes", id), { headers: { [PAGE_MARK.name]: PAGE_MARK.value } });
      if (!response.ok) throw new Error(`the steps answered ${response.status}`);
      const answer = await response.json();
      const steps = Array.isArray(answer?.steps) ? answer.steps : [];
      // While a turn is at work the server lets no press go back: what the presses ask after it is the page's to keep.
      const busy = answer?.busy === true;
      if (lost()) build.load({ project: build.state.project, at: answer?.at ?? null, steps, plan: answer?.plan ?? null, busy, ways: busy ? null : (answer?.ways ?? null) });
      else build.steps({ steps, at: answer?.at ?? null, ways: busy ? null : (answer?.ways ?? null) });
      again = 0;
      void kept.load(id);
    } catch {
      // The Flow keeps what it had; a lost build asks again in a while.
      if (lost() && again < AGAIN_MAX) {
        again += 1;
        setTimeout(() => void refresh(), AGAIN_MS);
      }
      return;
    }
    void readFiles();
  }

  /** The plan the call settled, as a project's first: every thing planned. */
  function planOf(state) {
    if (!state.plan) return null;
    return { things: state.plan.things.map((thing) => ({ ...thing, state: "planned" })), later: [...state.plan.later], settled: [...state.settled], minutes: state.plan.minutes };
  }

  /**
   * Her line for something the build did: under the hand-off for the words that asked it, when that hand-off is
   * waiting; else as news. A line `owed` to the hand-off of the question it ends is given once, by that question's end
   * (`answer`), or under the hand-off for the words that asked it if that one waits first: never as news. One `late`
   * (that question's end did not come for it) is news, unless it was given already.
   */
  function say(line, end = undefined) {
    if (end === "late" && acted?.build && acted.told && acted.line === line) return;
    if (end === "owed") {
      if (acted?.build && !acted.told) {
        clearTimeout(timer);
        acted.line = line;
        if (acted.delegation) {
          acted.told = true;
          call()?.tell.result([acted.delegation], line);
        }
      }
      return;
    }
    if (acted?.build && !acted.told) {
      clearTimeout(timer);
      // The server answers before her hand-off for the words can come: the line waits for it a moment, as a choice's
      // line does (`remember`), and is news after that.
      if (!acted.delegation && !acted.typed) {
        const mine = acted;
        mine.line = line;
        timer = setTimeout(() => {
          if (acted !== mine || mine.told) return;
          mine.told = true;
          call()?.tell.result([], line);
        }, PLEDGE_MS);
        return;
      }
      acted.told = true;
      acted.line = line;
      call()?.tell.result(acted.delegation ? [acted.delegation] : [], line);
      return;
    }
    call()?.tell.result([], line);
  }

  /** Do what a phrase of the build asks. */
  function act(phrase) {
    if (phrase.do === "build") return void builder.go();
    if (phrase.do === "cancel") return void builder.cancel();
    if (phrase.do === "hold") return void builder.hold();
    if (phrase.do === "carry") return builder.carry();
    if (phrase.do === "stop") return void builder.stop();
    if (phrase.do === "where") return builder.where();
    if (phrase.do === "posted") return builder.posted();
    if (phrase.do === "retry") return brokeOf(build.state) ? builder.mend() : builder.retry();
    if (phrase.do === "leave") return builder.leave();
    if (phrase.do === "undo") return void goBack("undo");
    if (phrase.do === "bring") return void goBack("bring");
    if (phrase.do === "before" || phrase.do === "after") return see(phrase.do);
    if (phrase.do === "point") {
      pending.turn("page");
      pending.aim(true);
      trying = false;
      return draw();
    }
    if (phrase.do === "letGo") return letGo();
    if (phrase.do === "try") {
      trying = true;
      pending.aim(false);
      pending.turn("page");
      draw();
    }
    return undefined;
  }

  /**
   * A phrase of the build in `words`, acted on: the foot shows the words, and her line is the builder's, once the
   * server has answered. A take-back with words after it leaves those words to the model.
   *
   * @returns {"answered"|"talk"|null} whether the page answers the hand-off for these words, leaves them to the
   *   model, or found no phrase of the build in them
   */
  function building(words, typed = false) {
    // While her card for going back to a named step stands, "go back" and a yes are its answer, not an undo.
    const going = (pending.window().options ?? []).some((option) => Number.isInteger(option.back));
    const window = build.window({ plan: pending.window().plan, walking: walking() });
    // A phone's board offers none of Point and Before · After: their words are talk there too.
    const phone = !wide();
    const phrase = buildPhraseOf(words, { ...window, picked: Boolean(pending.state.pick), ...(phone ? { compare: false, seeing: false, point: false } : { point: true }), ...(going ? { undo: false, goBack: false } : {}) });
    // The way back's words said again while a going back waits for its answer: asked already, and answered so.
    if (!phrase && build.state.backing && ["undo", "takeBack", "goBack", "bring"].includes(wayOf(words) ?? "")) {
      pending.heard(words);
      clearTimeout(timer);
      acted = { words: words.trim(), line: null, told: true, at: now(), build: true, delegation: null, talk: false, typed };
      return "answered";
    }
    if (!phrase) {
      const asked = keepingOf(words, keepWindow());
      return asked ? keeping(words, asked, typed) : null;
    }
    pending.heard(words);
    clearTimeout(timer);
    const talk = (phrase.do === "cancel" || phrase.do === "stop") && (phrase.rest ?? "") !== "";
    // A take-back with words after it is acted on once, and its words are the model's: her hand-off for them is not
    // the page's to answer.
    acted = { words: words.trim(), line: null, told: talk, at: now(), build: true, delegation: null, talk, typed };
    // Trying the page, pointing, letting go and Before · After ask nothing of anyone: there is no line for them.
    if (["try", "point", "letGo", "before", "after"].includes(phrase.do)) acted.told = true;
    // Before and After are said nothing for; a hand-off for them all the same is answered with what the board shows.
    if (phrase.do === "before" || phrase.do === "after") acted.quiet = BACK_LINES[phrase.do];
    // A hand-off left waiting on an answer the server never gave is closed all the same, after a while.
    const mine = acted;
    timer = setTimeout(() => {
      if (acted !== mine || mine.told) return;
      mine.told = true;
      call()?.tell.result(mine.delegation ? [mine.delegation] : [], TOLD.covered);
    }, UNANSWERED_MS);
    act(phrase);
    return talk ? "talk" : "answered";
  }

  /** Whether the story's sections have anything to say now. */
  const storyHas = () => Boolean(kept.state.facts) && storyOf(kept.state.facts, { now: now() }).sections.length > 0;
  /**
   * Whether the cut's two cards stand: a project whose last step was cut off, in a call, nothing at work and no
   * decision of the call's standing over them.
   */
  const cutAsks = () => build.state.phase === "cut" && pending.state.live && idleOf(build.state) && !pending.window().options;
  /** The windows of the record's phrases now (`keeping.js`). */
  function keepWindow() {
    const state = build.state;
    // A decision of the call's that stands takes its own words: its cards may be named "Keep it".
    const open = Boolean(pending.window().options);
    const story = !open && storyHas() && (pending.state.position === "flow" || storyStands(state, kept.state));
    return {
      started: Boolean(state.project) && (firstBuilt(state) || state.phase === "cut"),
      idle: idleOf(state) && !state.awaiting,
      open,
      story,
      chose: (kept.state.facts?.chose ?? []).length > 0,
      cut: cutAsks(),
      picked: Boolean(pending.state.pick),
    };
  }

  /**
   * A phrase of the record's in `words`, acted on: the foot shows the words, and her line is the page's, under the
   * hand-off for the words when it comes. "keep that" waits for the server's answer; "take it back" for the going back's.
   */
  function keeping(words, asked, typed) {
    pending.heard(words);
    clearTimeout(timer);
    acted = { words: words.trim(), line: null, told: false, at: now(), build: true, delegation: null, talk: false, typed };
    const mine = acted;
    timer = setTimeout(() => {
      if (acted !== mine || mine.told) return;
      mine.told = true;
      call()?.tell.result(mine.delegation ? [mine.delegation] : [], TOLD.covered);
    }, UNANSWERED_MS);
    if (asked.do === "keep") say(RECORD_LINES.keep);
    else if (asked.do === "did") {
      pending.turn("flow");
      say(didLine(didOf(build.state.steps, kept.state.since ?? now()), kept.state.facts));
    } else if (asked.do === "keepThat")
      void kept.keep(words.trim()).then((how) => say(how === "kept" ? RECORD_LINES.keepThat : how === "nothing" ? RECORD_LINES.keepNothing : RECORD_LINES.keepUnsent));
    else if (asked.do === "finish") finish();
    else if (asked.do === "takeBack") void goBack("undo");
    return "answered";
  }

  /**
   * "Finish it", for a step the call cut off: a first build carries on with its plan; a change is the page's own
   * question "Finish {title}.", held to the small leave as a wish on her say-back is.
   */
  function finish() {
    const state = build.state;
    if (state.phase !== "cut") return;
    const cut = cutOf(state, kept.state.facts);
    if (cut.first) return builder.finish();
    const task = desk()?.made([{ who: "person", text: RECORD_TYPED.finish(cut.title), typed: true }]);
    if (!task) return;
    finishing.add(task);
    say(RECORD_LINES.finishing(cut.title));
  }

  /** Whether nothing waits on her or the work: no question at work, no decision open, no line of hers owed. */
  const quiet = () => idleOf(build.state) && !build.state.awaiting && !desk()?.busy && !pending.window().options && !cutAsks() && !(acted && !acted.told) && !kept.state.loading;

  /**
   * Her line for a choice: Next time's carries the day's closing line as one answer, once a call ("Next time. It's on
   * the list. Today you got …").
   */
  function lineFor(done) {
    if (done.line !== RECORD_LINES.nextTime || kept.state.clock.closed || !build.state.project) return done.line;
    const closing = closingOf(kept.state.facts, now(), { next: false });
    if (!closing) return done.line;
    kept.told("closed");
    return `${done.line} ${closing}`;
  }

  /** What a phrase or a press does past the board: the choice goes to the model, as the person's typed words. */
  function follow(done, spoken = "") {
    if (!done.typed) return;
    // A choice heard keeps the person's own words for it, marked as the choice's; a press, a typed choice and
    // "you decide" keep none.
    const words = spoken && done.phrase.do !== "defer" ? [{ who: "person", text: spoken, choice: true }] : [];
    const task = desk()?.made([{ who: "person", text: done.typed, typed: true }, ...words]);
    const { decision } = pending.state;
    owed = task && typeof task === "object" && decision?.chosen ? { task, name: decision.options[decision.chosen - 1].name, taken: false } : null;
  }

  /**
   * The request that carried a choice ended without an answer: the choice is undone, her line for it is kept back,
   * and the same words said again are a choice again. One whose turn the server began has the choice: the decision
   * stays answered, whatever becomes of the turn.
   */
  function unowe() {
    if (!owed || !["failed", "stopped"].includes(owed.task.state)) return;
    const { name, taken } = owed;
    owed = null;
    if (!taken) pending.unchoose(name);
    clearTimeout(timer);
    timer = null;
    acted = null;
  }

  /** The step a chosen card goes back to: a decision's card the model put for a step the person named. */
  function backOf() {
    const { decision } = pending.state;
    const option = decision?.chosen ? decision.options[decision.chosen - 1] : null;
    return Number.isInteger(option?.back) ? option.back : null;
  }

  /**
   * A card chosen that goes back: the page goes back itself, and her line is the going back's, once the server has
   * answered. Then the model is told the choice, and its turn's last line is not hers: a going back the server
   * refused leaves the decision open again.
   */
  async function chooseBack(done, n) {
    const { decision } = pending.state;
    const name = decision.options[decision.chosen - 1].name;
    if (!(await builder.back(n))) {
      pending.unchoose(name);
      return;
    }
    void refresh();
    if (done.typed) builder.note(done.typed);
  }

  /** A press on a card or on Build it: what the phrase would do, and her line as news, since no hand-off waits. */
  function press(phrase) {
    if (!call()) return;
    const done = pending.act(phrase);
    if (!done) return;
    if (done.phrase.do === "build") {
      acted = null;
      return void builder.go();
    }
    if (backOf() !== null) {
      acted = null;
      return void chooseBack(done, backOf());
    }
    follow(done);
    call()?.tell.result([], lineFor(done));
  }

  /** Words the page acted on, kept so that the hand-off for them is answered with her line, once. */
  function remember(words, line) {
    clearTimeout(timer);
    acted = { words, line, told: false, at: now() };
    timer = setTimeout(() => {
      timer = null;
      if (!acted || acted.words !== words || acted.told) return;
      acted.told = true;
      call()?.tell.result([], line);
    }, PLEDGE_MS);
  }

  /** When the page last answered a hand-off for hush words that started nothing: a second for them is covered. */
  let hushedAt = null;

  /** Whether `words` are what the page last acted on, lately enough to be the same words, however the hearing led into them. */
  const same = (words) => acted !== null && settledWords(acted.words) === settledWords(words) && now() - acted.at < ANSWERED_MS;

  /**
   * Whether nothing is at work on a built project: a line of only hush words then asks nothing of anyone. A going back
   * waiting for its answer, or a change waiting for its page's word, is work.
   */
  const still = () => {
    const state = build.state;
    return Boolean(state.project) && firstBuilt(state) && !state.sent && !state.backing && !state.awaiting && !["starting", "building", "held"].includes(state.phase);
  };
  /**
   * Her line for a line of only hush words that starts nothing, `null` when such a line is not the page's now: with
   * nothing at work, that nothing is; while a going back waits, that it was asked already; while a change's page is
   * still to say whether it opened, the stop of a change that had just ended.
   */
  const hushed = () => {
    if (still()) return BUILD_LINES.still;
    const state = build.state;
    if (!state.project || !firstBuilt(state) || state.sent || ["starting", "building", "held"].includes(state.phase)) return null;
    if (state.backing) return TOLD.covered;
    return state.awaiting ? BUILD_LINES.ending : null;
  };

  /**
   * The page's own words for a started project's Map and Page ("how is it put together?", "show me the page"), acted on
   * while nothing is at work and no decision stands: the board turns, and her line says where it is.
   *
   * @param {string} words
   * @returns {string|null} her line; `null` for other words, or these out of their window
   */
  function downs(words) {
    // "Where are we?" with nothing at work, the cut's cards or a decision standing: where the project stands, from the
    // board, never the explaining side's line; the question that stands is said with it.
    if (asksWhere(words) && (still() || cutAsks())) {
      pending.heard(words);
      const state = build.state;
      const steps = state.steps ?? [];
      // The step the project is at: a going back of this call; a change that ended in this call, not listed yet; else
      // the one the steps list where the project is.
      const bare = (title) => String(title ?? "").replace(/^(?:Held|Cut off):\s*/, "").trim();
      const unlisted = Boolean(state.title) && !steps.some((one) => bare(one.title) === bare(state.title));
      const step = state.back ? { kind: "back" } : unlisted ? { kind: "change", title: state.title } : (steps.find((one) => one.n === state.at) ?? steps[0]);
      const stands = cutAsks() ? RECORD_LINES.restCut : cardOf(pending.state, state).kind === "decision" ? RECORD_LINES.restDecision : undefined;
      return RECORD_LINES.rest(wordOf(state), stepNamed(step), stands);
    }
    const asked = downOf(words);
    // The cut's two cards win while they stand: the board stays on their question.
    if (!asked || !still() || cutAsks() || cardOf(pending.state, build.state).kind === "decision") return null;
    const to = asked === "page" ? "page" : "map";
    const moved = pending.state.position !== to;
    pending.heard(words);
    pending.turn(to);
    if (asked === "together") return DOWN.together(build.state.plan?.things ?? []);
    return moved ? `The board is ${AT.page} now.` : `The board is already ${AT.page}.`;
  }

  /**
   * Whether a line of stop words asks for the change whose card stands to be taken back ("Cancel that change.", "I take
   * that back."): it is no hush then, and goes on as words the page did not take, for the model to offer the going back.
   */
  const undoes = (line) => still() && changedOf(build.state) && takesChange(line);

  return {
    pending,
    view,
    /**
     * Ask the server whether this page may start a call; one that cannot be asked is taken as closed. The ask
     * carries the page's mark: a browser that sends no word of where a request comes from (Safari before 16.4,
     * for a GET of its own page's) is known as this page by it.
     */
    async load() {
      try {
        const response = await fetch("/make", { headers: { [PAGE_MARK.name]: PAGE_MARK.value } });
        const answer = await response.json();
        pending.gate(answer?.open === true, typeof answer?.error === "string" ? answer.error : "");
      } catch {
        pending.gate(false, CLOSED.not_here);
      }
      view.show(pending.state);
    },
    /** Whether the board draws the card Build it: a question sent now says so (`card`), and only the go-ahead writes. */
    get card() {
      return pending.window().plan;
    },
    /** Why Start may not start a call here, in the server's sentence; `null` while it may, or has not said. */
    refusal: () => (pending.state.gate && !pending.state.gate.open ? pending.state.gate.why : null),
    /** Draw the view as it stands: once, as the page loads. */
    draw: () => view.show(pending.state),
    /**
     * The call's state. A call that has just been given a new thread starts from a clean board (`fresh`).
     *
     * @param {string} state idle, joining, live or ended
     * @param {boolean} [fresh]
     */
    setCall(state, fresh = false) {
      pending.setLive(state === "live", fresh);
      kept.live(state === "live", now());
      // The cut's question is the page's to put only while a call is on.
      hint(build.state);
    },
    /**
     * The call's clock, each time it is read (`left`, whole seconds; `null` unknown): at two minutes and at one she is
     * told quietly, and the board says so; with under two minutes left and nothing waiting, the day's closing line,
     * once a call.
     *
     * @param {number|null} left
     */
    tick(left) {
      if (left === null || !call() || !pending.state.live) return;
      const { clock } = kept.state;
      if (left <= 60 && !clock.one) {
        kept.told("two");
        kept.told("one");
        call()?.tell.context?.(RECORD_LINES.one);
      } else if (left <= 120 && !clock.two) {
        kept.told("two");
        call()?.tell.context?.(RECORD_LINES.two);
      }
      // The day's closing line ends the call's last exchange: with under a minute left and nothing waiting.
      if (left < 60 && !kept.state.clock.closed && build.state.project && quiet()) {
        const line = closingOf(kept.state.facts, now());
        if (line) {
          kept.told("closed");
          call()?.tell.result([], line);
        }
      }
    },
    /**
     * The titles her opening is to welcome back to: none on a project started here, whose opening the server made
     * from its record and is said as it stands.
     *
     * @param {string[]} titles what the board shows from an earlier call in this tab
     */
    opening(titles) {
      return build.state.project ? [] : titles;
    },
    /** What the project keeps, as the page last read it. */
    get kept() {
      return kept.state;
    },
    /**
     * The person's words, as the call settled them: a phrase of the page's is acted on now.
     *
     * @param {string} words
     */
    said(words) {
      // As the transcript keeps them: a hand-off for these words carries its line, and must be known as the same words.
      const text = settledWords(words);
      if (text === "" || same(text)) return;
      if (building(text)) return;
      const line = downs(text);
      if (line) return void remember(text, line);
      const done = pending.hear(text);
      // Words that are no phrase move the talk on, and a bare yes after them is no go-ahead; fillers alone answer
      // nothing and move nothing.
      if (!done) return void (leadsOnly(text) || build.closeYes());
      if (done.phrase.do === "build") {
        acted = { words: text, line: null, told: false, at: now(), build: true, delegation: null };
        return void builder.go();
      }
      if (backOf() !== null) {
        acted = { words: text, line: null, told: false, at: now(), build: true, delegation: null };
        return void chooseBack(done, backOf());
      }
      follow(done, text);
      remember(text, lineFor(done));
    },
    /**
     * Whether the page answers this hand-off by itself: words it acted on as they were settled, or a phrase it
     * acts on now (`said`), with her line under the hand-off.
     *
     * @param {string[]} said what the person said since the desk last looked
     * @param {string|null} delegation
     * @returns {boolean}
     */
    own(said, delegation) {
      const last = settledWords(said.at(-1) ?? "");
      if (last !== "" && !same(last)) this.said(last);
      // A hand-off with no new words while her line waits is for the words the page acted on as they settled: the
      // page's own request took them from the talk before this hand-off looked.
      if (acted?.talk && last !== "" && same(last)) return false;
      const answers = last === "" ? acted !== null && !acted.told : same(last);
      if (!answers) {
        // A second hand-off with no new words, for words the page has answered already: covered, and the model is not
        // asked about them.
        const answered = (acted?.build && acted.told && !acted.talk && now() - acted.at < ANSWERED_MS) || (hushedAt !== null && now() - hushedAt < ANSWERED_MS);
        if (last === "" && answered) {
          if (delegation) call()?.tell.result([delegation], TOLD.covered);
          return true;
        }
        // Only hush words that start nothing: nothing is sent, and a hand-off of hers for them is told so.
        const hush = said.length > 0 && said.every((line) => hushOnly(line)) && !said.some(undoes) ? hushed() : null;
        if (hush) {
          hushedAt = now();
          if (delegation) call()?.tell.result([delegation], hush);
          return true;
        }
        // Words said while work goes on are asked once it ends: the board shows them as next.
        const working = ["starting", "building"].includes(build.state.phase) || build.state.sent || build.state.backing;
        const wish = working ? wishOf(last) : null;
        if (wish) build.wish(wish);
        return false;
      }
      // A phrase of the build whose line has not come yet: the hand-off waits for it (`say`); one that waits for this
      // hand-off is given under it now. A second hand-off for the same words is covered by the first.
      if (acted.build && !acted.told && acted.delegation && delegation && acted.delegation !== delegation) {
        call()?.tell.result([delegation], TOLD.covered);
        return true;
      }
      if (acted.build && !acted.told) {
        acted.delegation = delegation;
        if (acted.line) {
          clearTimeout(timer);
          acted.told = true;
          call()?.tell.result(delegation ? [delegation] : [], acted.line);
        }
        return true;
      }
      clearTimeout(timer);
      call()?.tell.result(delegation ? [delegation] : [], acted.told ? (acted.quiet ?? TOLD.covered) : acted.line);
      acted.told = true;
      return true;
    },
    /**
     * Typed words: a phrase of the page's is acted on as a spoken one is, and her line is hers to say now.
     *
     * @param {string} words
     * @returns {string|null} her line, when the page answered; `null` for words that are the model's
     */
    typed(words) {
      const way = building(words.trim(), true);
      if (way === "answered") return true;
      if (way === "talk") return null;
      // Only hush words that start nothing: nobody waits on a typed line, and nothing is sent.
      if (hushOnly(words) && !undoes(words) && hushed()) return true;
      const line = downs(words.trim());
      if (line) {
        acted = { words: words.trim(), line, told: true, at: now() };
        return line;
      }
      const done = pending.hear(words);
      // Typed words that are no phrase move the talk on as spoken ones do: a bare yes after them is no go-ahead.
      if (!done) {
        if (!leadsOnly(words)) build.closeYes();
        return null;
      }
      if (done.phrase.do === "build") {
        acted = { words: words.trim(), line: null, told: false, at: now(), build: true, delegation: null };
        void builder.go();
        return true;
      }
      if (backOf() !== null) {
        acted = { words: words.trim(), line: null, told: false, at: now(), build: true, delegation: null, typed: true };
        void chooseBack(done, backOf());
        return true;
      }
      follow(done);
      const said = lineFor(done);
      acted = { words: words.trim(), line: said, told: true, at: now() };
      return said;
    },
    /**
     * A change of position asked by a phrase of the board's ("show me the map", "zoom out"): the view's control
     * moves, and her line says where it is.
     *
     * @param {"map"|"flow"|"code"|"up"|"down"} to
     * @returns {string}
     */
    turn(to) {
      const at = POSITIONS.indexOf(pending.state.position);
      const next = to === "up" ? POSITIONS[Math.max(0, at - 1)] : to === "down" ? POSITIONS[Math.min(POSITIONS.length - 1, at + 1)] : to;
      const moved = next !== pending.state.position;
      pending.turn(next);
      return moved ? `The board is ${AT[next]} now.` : `The board is already ${AT[next]}.`;
    },
    /**
     * One event of a question: the sketch, the brief, a decision and the plan are the view's.
     *
     * @returns {boolean} whether it was making's
     */
    take(event, task = null) {
      if (owed && task === owed.task) owed.taken = true;
      // The build's events are the builder's; the sketch, the brief, a decision and the call's plan are the view's.
      const ours = event.type === "file" || event.type === "change" || event.type === "report" || event.type === "wait" || event.type === "state" || (event.type === "plan" && Array.isArray(event.things) && event.things.length > 0 && event.things.every((thing) => typeof thing.state === "string"));
      if (ours) {
        builder.event(task, event);
        return true;
      }
      // The server starting the page's own question is when her line for carrying on, or trying again, is said.
      if (event.type === "start" && task !== null && task === builder.task) builder.event(task, event);
      return pending.take(event);
    },
    /** A question ended: one that carried the build and changed nothing ends the build there. */
    ended(task, event) {
      builder.ended(task, { ok: event.ok, code: event.code });
      // A question may have changed the record: it is read again.
      if (build.state.project) void kept.load(build.state.project.id);
    },
    /**
     * The person stopped question `id` from the notebook or the board's top edge: a question that carries the build
     * is stopped as Stop on the edge stops it. `true` when it was the build's.
     *
     * @param {string} id
     */
    stops(id) {
      if (builder.task?.id !== id || !(build.state.sent || ["starting", "building", "held"].includes(build.state.phase))) return false;
      void builder.stop();
      return true;
    },
    /**
     * What the build made of a question that ended: `held` or `stopped` for the page's own question it held or
     * stopped, for the notebook to say in its words; `null` for any other.
     *
     * @param {{id: string}} task
     * @returns {"held"|"stopped"|null}
     */
    endedAs(task) {
      return builder.made(task);
    },
    /**
     * Her line for the end of a question: held, for the one that carried a build, until the made page has spoken
     * (`builder.answer`). A question the page held or stopped answers the hand-offs it carried with her line for the
     * hold or the stop, which is then hers once: not given again, under the hand-off for the words that asked it or as
     * news.
     */
    answer(task, line, ok = true) {
      const said = builder.answer(task, line, ok);
      if (!said || typeof said.then !== "function" || builder.made(task) === null) return said;
      return said.then((end) => {
        if (!end || !acted?.build || acted.line !== end) return end;
        // Given already under the hand-off for the words that asked it: the turn's hand-offs are closed with it, and
        // the line is said once.
        if (acted.told && acted.delegation) return null;
        acted.told = true;
        clearTimeout(timer);
        return end;
      });
    },
    /**
     * What a question carries beside its words, read once as it starts (`desk.marks`). On a project whose first build is
     * kept, with nothing at work, the card Build it not standing and no going back waiting, every question the person's
     * words start (never the page's own: a go-ahead, a carry-on, a try again, a mend, a card's choice) is sent the same
     * way, whatever its words: held to the small leave, and at work for the ear until it ends. What the board shows
     * moves only with what the turn does. One started while a going back waits for its answer waits with it, shown as
     * next. The pick goes with any question, once, as the plan's thing or none.
     *
     * @param {{id: string, state: string, go?: string, made?: object[]}} task
     * @param {{who: string, text: string}[]} [lines] what the question carries: the person's last words are shown as
     *   next while it waits
     * @returns {{leave?: "small", pick?: {kind: "page", part: string|null, label: string, text: string}}|null
     *   |Promise<{leave?: "small", pick?: object}|null>}
     */
    marks(task, lines = []) {
      const state = build.state;
      if (((task.go || task.made) && !finishing.has(task)) || !state.project || !firstBuilt(state) || pending.window().plan) return null;
      if (state.backing) {
        const words = [...lines].reverse().find((line) => line.who === "person")?.text ?? "";
        const wish = wishOf(words);
        if (wish) build.wish(wish);
        return new Promise((resolve) => afterBack.push(() => resolve(this.marks(task, lines))));
      }
      if (!idleOf(state)) return null;
      const pick = pending.state.pick;
      const part = pick?.part && (state.plan?.things ?? []).some((thing) => thing.id === pick.part) ? pick.part : null;
      sentWith = part;
      build.send({ target: part });
      builder.adopt(task);
      if (!pick) return { leave: "small" };
      pending.heardWith(pick.name);
      pending.letGo();
      return { leave: "small", pick: { kind: "page", part, label: pick.label, text: pick.text } };
    },
    /**
     * One of the call's events, in the order the call gives them: her reply ending, finished or cut short (`hers`, the
     * words of it heard), is taken before the person's words that settle after it, so a yes said over the end of her
     * ask finds its window open.
     *
     * @param {{type: string, transcript?: string}} event
     * @param {string} [hers]
     */
    hear(event, hers = "") {
      if (event?.type === "session.output_audio.done") this.spoke(hers);
      else if (event?.type === "session.input_transcript.done") this.said(event.transcript);
    },
    /**
     * She ended a reply, or was cut short in it: her ask for the go-ahead in the words she got out opens the twenty
     * seconds of a bare yes, and so does asking whether to try a thing again.
     *
     * @param {string} reply
     */
    spoke(reply) {
      // Her "Build it?" opens the yes's window; any other reply of hers closes it: a yes then is to what she asked last.
      if (asksBuild(reply) && pending.window().plan) build.askedBuild();
      else build.closeYes();
      if ((asksRetry(reply) || asksBack(reply)) && ["missing", "broken"].includes(build.state.phase)) build.askedRetry();
      // Her ask whether to go back to a step the person named opens the yes's window for her pick; any other reply closes it.
      const going = (pending.window().options ?? []).some((option) => Number.isInteger(option.back));
      if (going && asksGoBack(reply)) build.askedBack();
      else build.closeBack();
    },
    /**
     * Open a project this server started: its steps, its plan and where it stands (`GET /changes`), its made page
     * and its files, and its stream of events.
     *
     * @param {{id: string, name: string, where: string}} project
     */
    async open(project) {
      try {
        const answer = await (await fetch(routeFor("/changes", project.id), { headers: { [PAGE_MARK.name]: PAGE_MARK.value } })).json();
        build.load({ project, at: answer?.at ?? null, steps: Array.isArray(answer?.steps) ? answer.steps : [], plan: answer?.plan ?? null, busy: answer?.busy === true, ways: answer?.ways ?? null });
      } catch {
        build.load({ project });
      }
      builder.follow(project.id);
      void kept.load(project.id, { opened: true });
      void readFiles();
    },
    refresh,
    build,
    builder,
    /** The thing the change at work, or the last one, was sent with, picked by the person; `null` for none. */
    get sent() {
      return sentWith;
    },
    /**
     * What the person pressed on a phone's card: a thing of the plan they see becomes the pick on the made page, as a
     * press there makes it, named by the plan and with none of the page's words; `null` lets the pick go. Anything
     * else, or a press while nothing may be picked, is refused and changes nothing.
     *
     * @param {unknown} pick
     * @returns {{ok: true, thing: {id: string, name: string}|null}|{ok: false}}
     */
    point(pick) {
      const held = phonePick(pick, build.state);
      if (!held.ok) return held;
      if (held.thing === null) letGo();
      else pending.picked({ part: held.thing.id, label: "", text: "", box: null, name: held.thing.name });
      return held;
    },
    /**
     * A question ended without an answer: a sketch on its way will not come; `cancelled` when the person stopped
     * it. When it was the request that carried the person's choice, the choice is undone.
     */
    dropped(cancelled = false) {
      pending.dropped(cancelled);
      unowe();
    },
  };
}
