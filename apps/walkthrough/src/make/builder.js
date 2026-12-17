/**
 * The build's side of the server, as the page asks it: the go-ahead (the
 * project started with the sketch's name and the call's thread, then the
 * build as a question of the page's own), the take-back in its first seconds, wait, carry on and stop (`POST
 * /changes`), the project's stream of events (`GET /changes/events`), the
 * made page's listener (`POST /listener`), and what the page's check said
 * relayed to the plan (`POST /changes {drew, of}`).
 *
 * It holds no state of the build's: that is `build.js`'s, which it moves as
 * the server answers. Her line for anything that changes the work is given
 * only once the server has answered: a stop she announces is a stop that
 * happened. Every line goes through `tell`, never a sentence of the server's
 * or the made page's own.
 */
import { PAGE_MARK } from "../brain/local.js";
import { createEventReader } from "../events.js";
import { PROJECTS_ROUTE, routeFor } from "../project.js";
import { brokeOf, countOf, missingOf, sentOnlyOf, thingLast, thingNext, thingNow } from "./build.js";
import { lower, targetOf } from "./cards.js";
import { BACK_LINES, BUILD, BUILD_LINES, BUILD_TYPED, CHANGE_TYPED } from "./words.js";

/** How long the page waits for the made page to say it opened before her report is given all the same. */
export const SILENT_MS = 6_000;
/** How long a held or stopped question's hand-offs wait for her line for it before they are closed all the same. */
const STOP_MS = 8_000;
/** How long after the made page first opens her line for it waits: a build that ends by then has its report say it. */
const OPENS_MS = 2_000;
/** The things the person sees that are in, by name: what a built page shows. */
const seenIn = (state) => (state.plan?.things ?? []).filter((thing) => thing.area !== "knows" && thing.state === "built").map((thing) => thing.name);
/** How a question ended, as the desk set it on the task. */
const code = (task) => (task?.state === "stopped" ? "stopped" : "failed");
/** The project's name rule, as the server holds it (`brain/make/start.js`). */
const NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;
const DIGITS = /(?:\d\D*){7}/;

/**
 * @param {object} options
 * @param {ReturnType<import("./build.js").createBuild>} options.build
 * @param {() => string|null} options.thread the call's thread
 * @param {() => string} options.name the sketch's name, for the folder
 * @param {() => object|null} options.plan the plan the call settled, as the project's first (every thing planned)
 * @param {(text: string, go?: "build"|"carry") => ({id: string, state: string}|null)} options.ask sends words to
 *   the model as the person's, typed: a question of the page's own (`desk.made`), marked as its go-ahead or its
 *   carry-on (`go`)
 * @param {(task: {id: string}) => void} options.drop stops a question the page asked, wherever it stands
 * @param {(line: string, end?: "owed"|"late") => void} options.tell gives her a line to say; `owed` for the line of a
 *   hold or a stop that the question at work answers its hand-off with as it ends (`answer`), which is then not news;
 *   `late` for that line once the question's end has not come for it in a while: news, unless it was given already
 * @param {(project: {id: string, name: string, where: string}) => void} [options.onProject] the server started the
 *   project: the page's address names it from now on
 * @param {() => string} [options.who] the persona's name, as the edge says it
 * @param {typeof globalThis.fetch} [options.fetch]
 * @param {typeof globalThis.setTimeout} [options.setTimeout]
 * @param {typeof globalThis.clearTimeout} [options.clearTimeout]
 */
export function createBuilder({ build, thread, name, plan, ask, drop, tell, onProject = () => {}, who = () => "Mira", fetch = (...request) => globalThis.fetch(...request), setTimeout = globalThis.setTimeout, clearTimeout = globalThis.clearTimeout }) {
  /** The question that carries the change at work, and the line she is given once the server starts it. */
  let task = null;
  let onStart = null;
  /** Every question the page asked for the build: one a later one took over from has no line of its own left. */
  const asked = new WeakSet();
  /** The call's thread the project is known to be bound to: the go-ahead's, or one the server said is (`started`). */
  let bound = null;
  /** A hold whose line waits for its end to land, and a stop said while it lands. */
  let holdLine = false;
  let stopAfterHold = false;
  /** A stop this page asked: a stop it did not ask is news for her. */
  let stopAsked = false;
  /** What the page asked of the question at work and the server has not answered yet: its end may come first. */
  let asking = null;
  /**
   * Questions the page held or stopped, with which: her line for each was the page's, and the question's own last
   * line is not.
   */
  const quiet = new WeakMap();
  /**
   * The line a held or stopped question's hand-offs are answered with: hers for the hold or the stop, once the server
   * has answered it. A turn that ends held or stopped answers every hand-off it carried with it, never with a line for
   * a question covered; `claimed` once its end waits for the line, `late` once it stopped waiting, and the line is then
   * news.
   */
  const endings = new WeakMap();
  const hush = (how) => {
    if (!task) return;
    quiet.set(task, how);
    if (!endings.has(task)) {
      let resolve = () => {};
      const promise = new Promise((done) => (resolve = done));
      endings.set(task, { promise, resolve, late: false, claimed: false });
    }
  };
  /** Nothing was held or stopped after all: the question's own last line stands. */
  const unhush = () => {
    if (!task) return;
    quiet.delete(task);
    endings.get(task)?.resolve(null);
    endings.delete(task);
  };
  /**
   * Her line for the end of the question at work, held or stopped: given once. A question that carries a hand-off of
   * hers and is still running answers it with the line as it ends (`answer`), so the line is not news; else it is.
   */
  const toldEnd = (line) => {
    const end = task ? endings.get(task) : null;
    end?.resolve(line);
    // Owed while the question runs, or once its end is already waiting for the line (its stream ended first).
    const owed = Boolean(end) && !end.late && (task.state === "running" || end.claimed) && (task.delegations?.length ?? 0) > 0;
    tell(line, owed ? "owed" : undefined);
    // A turn whose end does not come in a while leaves the line to be news.
    if (owed)
      setTimeout(() => {
        if (end.claimed) return;
        end.late = true;
        tell(line, "late");
      }, STOP_MS);
  };
  /** A question sent on her say-back that has begun no change yet: its own last line stands, as any question's. */
  let sentOnly = null;
  /** The served count of the check whose plan the server gave back: her last line waits for it. */
  let relayed = -1;
  /** The check last relayed, so the same word is not sent twice. */
  let sent = null;
  /** Her line for the made page opening, given a moment after it opens unless the change has ended by then. */
  let opening = null;
  /** The project's stream, while the page follows it. */
  let following = null;
  /** Whether the first opening of the made page in this change was told her. */
  let opened = false;
  /** Waiting for the made page's word before her report: resolves with the check, or `null` after a while. */
  let waiting = null;
  /** The listener's answer, once asked: `{url, origin, path}`. */
  let listener = null;

  const marked = (init = {}) => ({ ...init, headers: { ...init.headers, [PAGE_MARK.name]: PAGE_MARK.value } });
  const post = (route, body) => fetch(route, marked({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
  const answerOf = async (response) => ({ status: response.status, body: await response.json().catch(() => ({})) });
  const project = () => build.state.project;

  /** Follow the project's own stream: every tab's word of its changes, files, plan and waits. */
  function follow(id) {
    if (following?.id === id) return;
    following?.stop.abort();
    const stop = new AbortController();
    following = { id, stop, open: false };
    const mine = following;
    const reader = createEventReader((event) => {
      mine.open = true;
      took(event, "project");
    });
    void (async () => {
      try {
        const response = await fetch(routeFor("/changes/events", id), marked({ signal: stop.signal }));
        if (!response.ok || !response.body) throw new Error(`the project's stream answered ${response.status}`);
        const decoder = new TextDecoder();
        const stream = response.body.getReader();
        for (;;) {
          const { done, value } = await stream.read();
          if (done) break;
          reader.push(decoder.decode(value, { stream: true }));
        }
      } catch {
        // The stream is gone: the question's own stream carries every event from here.
      } finally {
        if (following === mine) following = null;
      }
    })();
  }

  /** An event of the project's stream or of the question's: the project's own events come from one stream only. */
  function took(event, from) {
    const owned = event.type === "state" || event.type === "plan" || event.type === "wait" || (event.type === "change") || (event.type === "file" && (event.op === "done" || event.op === "failed"));
    if (owned && from === "question" && following?.open) return null;
    const was = build.state.phase;
    const news = build.take(event);
    if (!news) return null;
    const { state } = build;
    if (news.landed.length > 0 && state.posted && state.phase === "building") for (const thing of news.landed) tell(BUILD_LINES.landed(thing));
    if (news.ended === "written") void relay();
    if (news.ended && news.ended !== "written") resolveWait(null);
    if (news.ended) landed(news.ended, was);
    return news;
  }

  /**
   * A change's end landed: a hold's line names what it held after, a stop said while the hold landed is a stop of
   * a held build, and a stop this page did not ask (another tab's) is news for her.
   */
  function landed(how, was) {
    if (how === "held" && stopAfterHold) {
      stopAfterHold = false;
      holdLine = false;
      build.stopHeld();
      toldEnd(BUILD_LINES.stoppedHeld);
      return;
    }
    if (how === "held" && holdLine) {
      holdLine = false;
      toldEnd(BUILD_LINES.hold(thingLast(build.state)?.name ?? ""));
      return;
    }
    holdLine = false;
    stopAfterHold = false;
    // A stop this page did not ask (another tab's) ends the question at work all the same: her line answers it.
    if (how === "stopped" && !stopAsked && ["starting", "building", "held"].includes(was) && !quiet.has(task)) hush("stopped");
    if (how === "stopped" && !stopAsked && ["starting", "building", "held"].includes(was)) toldEnd(build.state.kind === "change" ? BUILD_LINES.stoppedChange : BUILD_LINES.stopped);
    stopAsked = false;
  }

  /** The page's check, relayed to the plan, once for each word; then the report waits no more. */
  async function relay() {
    const { check } = build.state;
    const id = project()?.id;
    if (!check || !id || !["built", "missing", "broken"].includes(build.state.phase)) return;
    const word = JSON.stringify([id, check.drew, check.of]);
    if (word === sent) {
      relayed = check.served ?? relayed;
      resolveWait(check);
      return;
    }
    sent = word;
    try {
      const answer = await answerOf(await post("/changes", { project: id, drew: check.drew, of: check.of }));
      if (answer.status === 200 && answer.body?.plan) build.take({ type: "plan", ...answer.body.plan });
    } catch {
      // The plan moves with the next check.
      sent = null;
    } finally {
      // Her report waits for the plan the check moved: a thing that didn't show is hers to own.
      relayed = check.served ?? relayed;
      resolveWait(check);
    }
  }

  function resolveWait(check) {
    if (!waiting) return;
    const { resolve, timer } = waiting;
    waiting = null;
    clearTimeout(timer);
    resolve(check);
  }

  /** Send words to the model as a question of the page's own, and say `line` once the server starts it. */
  function send(text, line = null, go = undefined) {
    task = ask(text, go);
    if (task) asked.add(task);
    onStart = line;
    return task;
  }

  /** Start the project with the sketch's name, then the build. */
  async function start() {
    const named = name();
    if (!NAME.test(named) || DIGITS.test(named)) {
      build.refused("bad_name", "A project's name is made of small letters, digits and dashes, 40 at most, like tide-times.");
      tell(BUILD_LINES.badName);
      return false;
    }
    let answer;
    try {
      answer = await answerOf(await post(PROJECTS_ROUTE, { start: named, thread: thread() }));
    } catch {
      build.refused("unreached", BUILD.unreached);
      tell(BUILD_LINES.refused);
      return false;
    }
    if (answer.status === 200 && answer.body?.project) {
      bound = thread();
      build.started(answer.body.project, plan());
      follow(answer.body.project.id);
      onProject(answer.body.project);
      return true;
    }
    const code = typeof answer.body?.code === "string" ? answer.body.code : "failed";
    // A go-ahead sent twice: the other starts the project, and this one carries on with it.
    if (code === "started" && project()) {
      bound = thread();
      return true;
    }
    build.refused(code, typeof answer.body?.error === "string" ? answer.body.error : BUILD.unreached);
    tell(code === "taken" ? BUILD_LINES.taken(named) : code === "bad_name" ? BUILD_LINES.badName : BUILD_LINES.refused);
    return false;
  }

  /**
   * Whether this call's thread writes in the project: the go-ahead's own thread does; a later call's is asked of the
   * server, which answers a thread bound to it `started`. A thread bound to nothing is refused, and nothing is
   * started for it.
   */
  async function bind() {
    const now = thread();
    if (now !== null && now === bound) return true;
    let answer;
    try {
      answer = await answerOf(await post(PROJECTS_ROUTE, { start: project().name, thread: now }));
    } catch {
      build.refused("unreached", BUILD.unreached);
      tell(BUILD_LINES.refused);
      return false;
    }
    if (answer.status === 409 && answer.body?.code === "started") {
      bound = now;
      return true;
    }
    build.refused("unbound", BUILD.unbound(project().name));
    tell(BUILD_LINES.unbound);
    return false;
  }

  /**
   * POST /changes {cancel}: the server's word, `stopping`, `holding`, `ending` (the end is under way, and how it ends
   * is `ends`), `idle`, or `null` when it could not be asked.
   */
  let ends = null;
  async function cancel(takeBack) {
    const id = project()?.id;
    if (!id) return "idle";
    try {
      const answer = await answerOf(await post("/changes", { project: id, cancel: true, takeBack }));
      if (answer.status === 200 && typeof answer.body?.ending === "string") {
        ends = answer.body.ending;
        return "ending";
      }
      if (answer.status === 200) return answer.body?.stopping ? "stopping" : answer.body?.holding ? "holding" : "idle";
      return answer.status === 409 ? "idle" : null;
    } catch {
      return null;
    }
  }

  /**
   * Her line for a stop the server answered: chosen by what happened, never by the words that caught it. Nothing was
   * written: it stopped before anything was; something was: it is taken back.
   */
  function stopLine() {
    const { state } = build;
    if (state.dropped === "early" || (state.phase === "stopped" && state.stopped === "early")) return BUILD_LINES.cancelled;
    return state.kind === "change" ? BUILD_LINES.stoppedChange : BUILD_LINES.stopped;
  }

  /** A hold before anything was written: the board goes back to what the change found, and her line says which. */
  function heldEarly() {
    build.answered("heldEarly");
    toldEnd(build.state.phase === "stopped" ? BUILD_LINES.heldEarly : BUILD_LINES.heldBack);
  }

  /** Whether the page's own question for the change is still the page's: queued, or not yet begun on the server. */
  const ownWaiting = () => Boolean(task && ["queued", "running"].includes(task.state) && !begunNow());

  /**
   * Whether the turn at work has begun its change: a turn sent that has opened no file has not, whatever the change
   * before it left on the board.
   */
  const begunNow = () => {
    const { state } = build;
    if (sentOnlyOf(state)) return false;
    return Boolean(state.change?.begun || state.change?.arriving || (state.change?.written ?? 0) > 0);
  };

  /** The question at work that has not reached the server, if it is still the page's to stop. */
  function dropOwn() {
    if (!task || !["queued", "running"].includes(task.state)) return false;
    drop(task);
    return true;
  }

  return {
    /** The project's stream, for a page opened on a started project. */
    follow,
    /**
     * The person's go-ahead: the project started (once), and the build sent as a question. Her line once the
     * server has answered: the one said once in a project's life, then "Building.".
     */
    async go() {
      if (["starting", "building"].includes(build.state.phase)) return;
      const first = !build.state.project;
      build.go();
      opened = false;
      if (!project() && !(await start())) return;
      if (!["starting", "building"].includes(build.state.phase)) return;
      if (!project()) return;
      // A later call on the project writes only once the server says its thread is bound to it.
      if (!first && !(await bind())) return;
      if (!["starting", "building"].includes(build.state.phase)) return;
      follow(project().id);
      const once = !build.state.told;
      build.told();
      tell(once ? BUILD_LINES.first(project().name) : BUILD_LINES.again);
      send(BUILD_TYPED.build, null, "build");
    },
    /**
     * "No…" or "wait…" in the first seconds: the go-ahead is taken back before anything is written. The rest of
     * the line is the model's, as the person's next words.
     */
    async cancel() {
      stopAsked = true;
      hush("stopped");
      const how = await cancel(true);
      if (how === "stopping") build.answered("stopping");
      else if (how === "idle" || (how === null && ownWaiting() && task.state === "queued")) {
        dropOwn();
        build.answered("early");
      } else {
        stopAsked = false;
        if (how === null) {
          build.unsent("stop");
          tell(BUILD_LINES.unsent);
        } else if (how === "ending") tell(BUILD_LINES.ending);
        unhush();
        return;
      }
      toldEnd(stopLine());
    },
    /** "Wait": the file being written finishes, and the change ends there, kept. */
    async hold() {
      if (build.state.phase === "held") return;
      // The page's own question has not reached the work yet: nothing is written, and nothing is to be held.
      if (ownWaiting() && task.state === "queued") {
        hush("held");
        dropOwn();
        heldEarly();
        return;
      }
      asking = "held";
      hush("held");
      const how = await cancel(false);
      asking = null;
      if (how === "holding") {
        // The held end landed before the server's answer: what it held after is said now.
        if (build.state.phase === "held" && !build.state.holding) {
          toldEnd(BUILD_LINES.hold(thingLast(build.state)?.name ?? ""));
          return;
        }
        if (!begunNow()) {
          heldEarly();
          return;
        }
        build.answered("holding");
        // What it holds after is said once the end lands: the thing the server's state shows in last.
        holdLine = true;
      } else if (how === "ending") {
        if (ends === "held") holdLine = true;
        else {
          unhush();
          tell(BUILD_LINES.ending);
        }
      } else if (how === "stopping") {
        build.answered("stopping");
      } else if (how === "idle") {
        if (ownWaiting() && dropOwn()) {
          heldEarly();
        } else {
          unhush();
          tell(BUILD_LINES.idle);
        }
      } else {
        unhush();
        build.unsent("hold");
        tell(BUILD_LINES.unsent);
      }
    },
    /** "Carry on", from a hold: a new turn on the plan as it stands. */
    carry() {
      if (build.state.phase !== "held") return;
      holdLine = false;
      stopAfterHold = false;
      const next = (build.state.plan?.things ?? []).find((thing) => thing.state === "planned");
      build.go("build");
      build.started(project(), null);
      send(BUILD_TYPED.carry, BUILD_LINES.carry(next?.name ?? ""), "carry");
    },
    /** "Finish it", for a first build the call cut off: a new turn on the plan as it stands, as after a hold. */
    finish() {
      if (build.state.phase !== "cut") return;
      const next = (build.state.plan?.things ?? []).find((thing) => thing.state === "planned");
      build.go("build");
      build.started(project(), null);
      send(BUILD_TYPED.carry, BUILD_LINES.carry(next?.name ?? ""), "carry");
    },
    /** "Stop": the change at work taken back whole; a hold ends where it stands. */
    async stop() {
      if (build.state.phase === "held") {
        // A hold whose end has not landed: the stop is the held build's once it does.
        if (build.state.holding) {
          stopAfterHold = true;
          return;
        }
        build.stopHeld();
        tell(BUILD_LINES.stoppedHeld);
        return;
      }
      stopAsked = true;
      asking = "stopped";
      hush("stopped");
      const how = await cancel(true);
      asking = null;
      if (how === "stopping") build.answered("stopping");
      else if (how === "ending") {
        stopAsked = false;
        if (ends === "held") stopAfterHold = true;
        else {
          unhush();
          tell(BUILD_LINES.ending);
        }
        return;
      } else if (how === "idle") {
        dropOwn();
        build.answered("early");
      } else if (how === null && ownWaiting() && task.state === "queued") {
        // Not sent anywhere yet: the page drops it, and nothing was written.
        dropOwn();
        build.answered("early");
      } else {
        // The server could not be asked: nothing is said to be stopped, and the press stays.
        stopAsked = false;
        unhush();
        build.unsent("stop");
        tell(BUILD_LINES.unsent);
        return;
      }
      toldEnd(stopLine());
    },
    /**
     * A change sent on her say-back (`page.js` marks the question as it starts): it is the change at work from here,
     * for the ten seconds of a "no" and for a stop, though the server has not begun it.
     *
     * @param {{id: string, state: string}} from
     */
    adopt(from) {
      task = from;
      asked.add(from);
      onStart = null;
      sentOnly = from;
      opened = false;
    },
    /**
     * Go back: undo, bring it back, or to step `n` (`POST /changes {back}`). Her line once the server has answered.
     *
     * @param {"undo"|"bring"|number} back
     * @returns {Promise<boolean>} whether the server went back
     */
    async back(back) {
      const id = project()?.id;
      // One going back at a time: a second press or phrase while one is asked asks nothing, and says nothing.
      if (!id || build.state.backing) return false;
      let answer;
      build.backing(true);
      try {
        answer = await answerOf(await post("/changes", { project: id, back }));
      } catch {
        build.backing(false);
        build.unbacked("unreached", BUILD.unreached);
        tell(BACK_LINES.refused("unreached"));
        return false;
      }
      build.backing(false);
      if (answer.status !== 200 || !answer.body?.back) {
        const code = typeof answer.body?.code === "string" ? answer.body.code : "failed";
        build.unbacked(code, typeof answer.body?.error === "string" ? answer.body.error : BUILD.unreached);
        tell(BACK_LINES.refused(code));
        return false;
      }
      const went = answer.body.back;
      build.back(went, { at: answer.body.at ?? null, plan: answer.body.plan ?? null });
      const what = build.state.back?.what ?? "";
      const kept = Array.isArray(went.kept) && went.kept.length > 0;
      tell(went.how === "bring" ? BACK_LINES.brought(what) : went.how === "to" ? BACK_LINES.went(what, kept) : BACK_LINES.undone(what, kept));
      return true;
    },
    /**
     * Words the model is sent as the person's, typed, whose turn's last line is not hers to say: the page has said
     * what happened already (a card that went back, chosen).
     *
     * @param {string} text
     */
    note(text) {
      const sent = ask(text);
      if (sent) asked.add(sent);
      return sent;
    },
    /** "Mend it", for a page that didn't open after a change: a new turn on it, as the page's own question. */
    mend() {
      const { title, account } = build.state;
      build.go("change", { mending: { title, reached: account?.reached ?? [] } });
      build.started(project(), null);
      send(CHANGE_TYPED.mend(title), BACK_LINES.mend);
    },
    /**
     * "Where are we?": from the change's own events. A change, or a turn that has opened no file, counts nothing: it
     * is answered with the edge's own words.
     */
    where() {
      const { state } = build;
      if (sentOnlyOf(state)) return tell(BUILD_LINES.whereOnIt(who()));
      if (state.kind === "change" && ["starting", "building"].includes(state.phase)) {
        const at = targetOf(state);
        return tell(BUILD_LINES.whereChanging(who(), at ? lower(at.name) : (state.project?.name ?? "it")));
      }
      const { n, m } = countOf(build.state.plan);
      if (build.state.phase === "held") return tell(BUILD_LINES.whereHeld(n, m, thingLast(build.state)?.name ?? ""));
      return tell(BUILD_LINES.where(n, m, thingNow(build.state)?.name ?? "", thingNext(build.state)?.name ?? ""));
    },
    /** "Keep me posted": a line as each thing lands. */
    posted() {
      build.post();
      tell(BUILD_LINES.posted);
    },
    /** "Try again", for a thing that didn't show or a page that didn't open. */
    retry() {
      const missing = missingOf(build.state);
      const thing = missing[0]?.name ?? "";
      build.go(build.state.kind, { retrying: missing.map((one) => one.id) });
      build.started(project(), null);
      send(BUILD_TYPED.retry(thing), BUILD_LINES.retry(thing));
    },
    /** "Leave it off for now". */
    leave() {
      build.leave();
      tell(BUILD_LINES.leave);
    },
    /**
     * An event of a question: the page's own question carries the build's events; the project's stream carries
     * the ones every tab hears, and those are taken from it while it is open.
     */
    event(from, event) {
      // A change the model began on a question that was not the page's own (a wish said after the build) is the
      // change at work from here: her last line for it waits for the made page too.
      if (from && from !== task && ((event.type === "change" && event.op === "begin") || (event.type === "file" && event.op === "open"))) {
        task = from;
        asked.add(from);
      }
      if (from && from === sentOnly && ((event.type === "change" && event.op === "begin") || (event.type === "file" && event.op === "open"))) sentOnly = null;
      if (from === task && event.type === "start" && onStart) {
        tell(onStart);
        onStart = null;
      }
      return took(event, "question");
    },
    /** A question ended: one that carried the build and changed nothing ends the build. */
    ended(from, { ok, code }) {
      if (from !== task) return;
      // The work was begun and the question broke off: the page has lost the server, and says so.
      if (!ok && code !== "stopped" && build.state.change?.begun && ["starting", "building", "held"].includes(build.state.phase)) {
        build.lost();
        return;
      }
      build.over({ ok, code });
    },
    /**
     * What the made page's check said, as the board took it. The first time a page opens in a build she is told
     * what it opens with; once the change has ended, it moves the plan.
     *
     * @param {import("./build.js").Check} check
     */
    checked(check) {
      build.checked(check);
      const { state } = build;
      // Once in a build, of the page as the last file left it, and only while the build goes on a moment after:
      // a build that ends then has its report say it.
      if (state.phase === "building" && state.kind === "build" && !opened && check.ok && state.check?.served === state.served) {
        opened = true;
        clearTimeout(opening);
        opening = setTimeout(() => {
          const now = build.state;
          if (now.phase !== "building") return;
          const things = (now.plan?.things ?? []).filter((thing) => thing.state !== "planned" && check.drew.includes(thing.id)).map((thing) => thing.name);
          tell(BUILD_LINES.opens(things, thingNow(now)?.name ?? ""));
        }, OPENS_MS);
      }
      void relay();
    },
    /**
     * Her final line for a question, held until the made page has said it opened when the question carried the
     * build: her report then, or the page's own line for what did not show. A held or stopped build has had its
     * line already. `null` says nothing.
     *
     * @param {{id: string}} from
     * @param {string} line
     * @returns {Promise<string|null>|string|null}
     */
    answer(from, line, ok = true) {
      if (quiet.has(from)) {
        const end = (from.delegations?.length ?? 0) > 0 ? endings.get(from) : null;
        // Her line for the hold or the stop, once the server has answered it; one it never answered leaves the hand-off
        // covered, and the line comes as news if it comes later.
        // A line already given as news, its end having come too late for it: the hand-offs are covered by it.
        if (end?.late) return null;
        if (end) end.claimed = true;
        return end
          ? Promise.race([
              end.promise,
              new Promise((resolve) =>
                setTimeout(() => {
                  end.late = true;
                  resolve(null);
                }, STOP_MS),
              ),
            ])
          : null;
      }
      // A question sent on her say-back that began no change was a question: its own line, as any question's.
      if (from === sentOnly) {
        sentOnly = null;
        return line;
      }
      if (from !== task) return asked.has(from) ? null : line;
      const decide = () => {
        const { state } = build;
        if (["stopped", "held"].includes(state.phase)) return null;
        // The page lost the server mid-build: hers is the page's line, never the desk's.
        if (state.phase === "failed" && state.refusal?.code === "unreached") return BUILD_LINES.lost;
        if (!ok) return null;
        if (state.phase === "broken") return brokeOf(state) ? BACK_LINES.broke : state.check?.ok ? BUILD_LINES.blank : BUILD_LINES.broken;
        if (state.phase === "missing") {
          build.askedRetry();
          const things = (state.plan?.things ?? []).filter((thing) => thing.state === "built" && thing.area !== "knows").map((thing) => thing.name);
          return BUILD_LINES.missing(things, missingOf(state)[0]?.name ?? "");
        }
        // A change's own last line is hers, report or none: the page's line for a build is for a build.
        if (state.phase === "built") return !state.check ? BUILD_LINES.silent : state.report || (state.kind === "change" && line) ? line : BUILD_LINES.built(seenIn(state));
        return line;
      };
      if (!ok) {
        // A question of the page's that ended without an answer: the page has said what happened, or says it now.
        if (code(from) !== "stopped" && build.state.change?.begun && ["starting", "building", "held"].includes(build.state.phase)) build.lost();
        return decide();
      }
      const { phase, check, change } = build.state;
      const over = ["built", "missing", "broken"].includes(phase);
      // A change still open, or over with no plan back yet for the page's last word: her report waits for both, a
      // while at most.
      if ((over && (!check || relayed !== check.served)) || (["starting", "building"].includes(phase) && change?.begun)) {
        return new Promise((resolve) => {
          waiting = { resolve: () => resolve(decide()), timer: setTimeout(() => resolveWait(null), SILENT_MS) };
        });
      }
      return decide();
    },
    /** Ask for the made page's listener: its address. */
    async listen() {
      const id = project()?.id;
      if (!id) return null;
      if (listener?.project === id) return listener;
      try {
        const answer = await answerOf(await post("/listener", { project: id }));
        if (answer.status !== 200 || typeof answer.body?.url !== "string") return null;
        listener = { project: id, ...answer.body };
        return listener;
      } catch {
        return null;
      }
    },
    /** Let go of everything that streams: the page is closing, or another project is in its place. */
    close() {
      following?.stop.abort();
      following = null;
      resolveWait(null);
    },
    get task() {
      return task;
    },
    /** What the page has asked of the question at work, before the server answered: `held`, `stopped` or `null`. */
    get asking() {
      return asking;
    },
    /**
     * What the page made of question `from`: `held` or `stopped` when it held or stopped it, `null` otherwise.
     *
     * @param {{id: string}} from
     * @returns {"held"|"stopped"|null}
     */
    made(from) {
      return quiet.get(from) ?? null;
    },
  };
}
