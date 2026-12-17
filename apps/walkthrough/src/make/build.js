/**
 * A project's build, as the page holds it: from the person's go-ahead on,
 * the one owner of what the board shows of the work. The project once it is
 * started, its plan with each thing's state (the server's, never redrawn),
 * the change at work and the files it wrote, how the change ended, what the
 * made page's check said, the steps, the wish that waits, and the moments a
 * phrase of the build answers (`windows`).
 *
 * Pure: the page (`page.js`) gives it the server's events and what the
 * builder heard back (`builder.js`); the view draws what it holds through
 * the functions below, which say what each surface says. It keeps nothing
 * past the page.
 *
 * The server's events come in any order the two streams give them: a plan
 * before or after the file that moved it, the report before or after the
 * change's end, the check before or after the plan it moves. Each is taken
 * as it comes, and what the board shows is worked out from all of them.
 */

/** How long a bare yes is a go-ahead after she asks, and how long "no" or "wait" takes a go-ahead back. */
export const YES_MS = 20_000;
export const CANCEL_MS = 10_000;

/**
 * @typedef {{id: string, name: string, says: string, area: "see"|"knows", state: "planned"|"building"|"built"|"missing"}} Thing
 * @typedef {{things: Thing[], later: string[], settled: string[], minutes: number}} Plan
 * @typedef {{ok: boolean, drew: string[], of: string[], fault: {message: string, file: string|null, line?: number|null}|null, served?: number}} Check
 *   what the made page said of itself, as the board heard it: the page's own word; `served`, how many files had
 *   landed when it spoke
 * @typedef {"none"|"starting"|"refused"|"building"|"held"|"stopped"|"built"|"missing"|"broken"|"cut"|"failed"} Phase
 *
 * @typedef {object} State
 * @property {Phase} phase
 * @property {"build"|"change"} kind the project's first build, or a later change
 * @property {{id: string, name: string, where: string}|null} project
 * @property {Plan|null} plan
 * @property {Plan|null} before the plan as the change found it: a stop puts it back
 * @property {{n: number|null, arriving: boolean, begun: boolean, files: {path: string, kind: string, things: string[]}[], written: number}|null} change
 * @property {string} title the change's step title, once it ended
 * @property {object|null} report
 * @property {Check|null} check
 * @property {object[]} steps the project's steps, the last first, as `GET /changes` gives them
 * @property {number|null} at the step the project stands at
 * @property {string|null} wish words said during the build, which wait to be asked next
 * @property {{code: string, error: string}|null} refusal why the go-ahead or the change came to nothing
 * @property {"early"|"taken"|"held"|"heldEarly"|"declined"|null} stopped how a stop ended it: before anything was
 *   written, taken back, while held, held before anything was written, or declined by the model
 * @property {{title: string, in: string[], out: string[]}|null} cut
 * @property {boolean} told whether the line said once in a project's life was said
 * @property {boolean} posted "keep me posted"
 * @property {number} served how many times a file landed: the frame loads the page again on each
 * @property {boolean} page whether the project has a page to open (an HTML file is written)
 * @property {{goYes: number, cancel: number, failedYes: number, backYes: number}} until when each window closes
 * @property {boolean} holding the server holds the change, and its end has not landed yet
 * @property {number|null} ending the change whose held end is still to land, once a carry on has moved past it
 * @property {{phase: Phase, check: Check|null, report: object|null, title: string, cut: object|null}|null} prior where a
 *   later change found the project: a stop puts it back, and so does a turn that began no change
 * @property {"hold"|"stop"|null} unsent a wait or a stop that could not reach the server
 * @property {string[]} retrying the things a try again writes again
 * @property {boolean} kept a change that wrote has ended on this page: whatever comes next is a change
 * @property {{plan: Plan|null, change: object|null, title: string, check: Check|null}|null} resume where a held build
 *   stood when it was carried on, or another turn began on it: a turn that writes nothing ends there again. It lasts
 *   only while that turn is at work: a change's end, or a change begun from anything but a hold, clears it
 * @property {boolean} sent a turn the person's words started is at work for the ear, from the moment it is sent until it
 *   ends: a stop, a wait and the ten seconds of a "no" are its. What the board shows moves only once it opens a file
 * @property {string|null} target the thing a change is at: the pick's part, else the first thing a file of it builds
 * @property {Account|null} account the server's account of the change that ended last, while its card stands
 * @property {"early"|"heldEarly"|"taken"|null} dropped a change on a finished project was stopped, or held, before
 *   anything of it was written; or stopped, and what it wrote taken back (`taken`): by what was written, never by the
 *   words that stopped it
 * @property {Back|null} back the last going back, while its card stands
 * @property {{undo: boolean, bring: boolean}|null} ways what a press may ask of the way back now, as the server said
 * @property {{code: string, error: string}|null} unback why the last going back was refused, in the server's sentence
 * @property {"after"|"before"} view what the made page's frame shows after a change: the page now, or one step back
 * @property {boolean} restart the project was gone back to its start: the next go-ahead is a first build again
 * @property {{title: string, reached: string[]}|null} mending the change a mend at work mends: its parts were asked for
 * @property {boolean} backing a going back is asked and not answered: no other is asked meanwhile
 * @property {number[]} broke the steps a change made whose page didn't open, as this page saw them
 * @property {boolean} awaiting a change ended written and its page has not said yet whether it opened: how it ended is
 *   not shown until it does, or a while has passed (`settle`)
 *
 * @typedef {{reached: string[], notSaid: string[], reads: {where: string, before: string, after: string, ok: boolean}[],
 *   also: {part: string|null, parts: string[], lines: number}[], step: number|null}} Account the server's account of a
 *   change (`CORE-3.md` section 6), and the step it made
 * @typedef {{n: number, to: number|null, from: number|null, how: "undo"|"bring"|"to", title: string, what: string,
 *   kept: string[]}} Back a going back as the server answered it: `what` is the title without its head ("Undid: ")
 */

const fresh = () => ({
  phase: "none",
  kind: "build",
  project: null,
  plan: null,
  before: null,
  change: null,
  title: "",
  report: null,
  check: null,
  steps: [],
  at: null,
  wish: null,
  refusal: null,
  stopped: null,
  cut: null,
  told: false,
  posted: false,
  served: 0,
  page: false,
  until: { goYes: 0, cancel: 0, failedYes: 0, backYes: 0 },
  holding: false,
  ending: null,
  prior: null,
  unsent: null,
  retrying: [],
  kept: false,
  resume: null,
  sent: false,
  target: null,
  account: null,
  dropped: null,
  back: null,
  ways: null,
  unback: null,
  view: "after",
  restart: false,
  mending: null,
  backing: false,
  broke: [],
  awaiting: false,
});

const isHtml = (path) => typeof path === "string" && /\.html?$/i.test(path);
// A plan is plain data: a copy through JSON, as old browsers have no structuredClone.
const copy = (plan) => (plan ? JSON.parse(JSON.stringify(plan)) : null);
/** The server's account of a change, as its end or its step gives it. */
export function accountOf(given) {
  const ids = (list) => (Array.isArray(list) ? list.filter((id) => typeof id === "string") : []);
  const reads = (Array.isArray(given.reads) ? given.reads : []).filter((row) => row && typeof row.where === "string").map((row) => ({ where: row.where, before: String(row.before ?? ""), after: String(row.after ?? ""), ok: row.ok === true, unread: row.ok !== true && row.unread === true, part: typeof row.part === "string" ? row.part : null }));
  const also = (Array.isArray(given.also) ? given.also : []).filter((one) => one && Number.isInteger(one.lines)).map((one) => ({ part: typeof one.part === "string" ? one.part : null, parts: ids(one.parts), lines: one.lines }));
  return { reached: ids(given.reached), notSaid: ids(given.notSaid), reads, also, step: Number.isInteger(given.step) ? given.step : Number.isInteger(given.n) ? given.n : null };
}

/** The things the person sees: only those are drawn on the made page. */
const seen = (plan) => (plan?.things ?? []).filter((thing) => thing.area !== "knows");

/** How many of the plan's things are in (a file that builds each landed, and it did not fail to show), of all. */
export function countOf(plan) {
  const things = plan?.things ?? [];
  return { n: things.filter((thing) => thing.state === "building" || thing.state === "built").length, m: things.length };
}

/** The things still to write while a build is at work, in the order the person sees them: a try again's first. */
function toWrite(state) {
  const things = state.plan?.things ?? [];
  const again = things.filter((thing) => (state.retrying ?? []).includes(thing.id) && thing.state !== "building" && thing.state !== "built");
  return [...again, ...things.filter((thing) => thing.state === "planned" && !again.includes(thing))];
}

/** The thing being written while a build is at work: the first still to write. */
export function thingNow(state) {
  if (state.phase !== "building" && state.phase !== "starting") return null;
  return toWrite(state)[0] ?? null;
}

/** The thing after it. */
export function thingNext(state) {
  if (!thingNow(state)) return null;
  return toWrite(state)[1] ?? null;
}

/**
 * Whether the project has files kept: a step that kept files, or a page written that stands. From then on nothing on
 * the board says nothing is written, and the sketch is never its state.
 */
export const writtenOf = (state) => Boolean(state.project) && (state.page || (state.steps ?? []).some((step) => (step.files ?? []).length > 0));

/** The files the project's steps kept, by path, as the last step left them: what the Code lists until it has read them. */
export function filesOf(state) {
  const files = new Map();
  for (const step of [...(state.steps ?? [])].reverse()) {
    for (const file of step.files ?? []) {
      if (file.from) files.delete(file.from);
      if (file.kind === "gone") files.delete(file.path);
      else files.set(file.path, { path: file.path });
    }
  }
  return [...files.values()];
}

/**
 * Whether the project's first build was kept as built: every go-ahead after it is a change. A project gone back to its
 * start is built anew.
 */
export const firstBuilt = (state) => !state.restart && (state.kept || state.steps.some((step) => step.kind === "built" || step.kind === "change"));

/**
 * A step's title with no stop or comma before its first word, nor after a going back's or a mend's head: the hearing's
 * stop, in titles made before the server cleaned it, is never shown or said.
 */
export const plainTitle = (title) => String(title ?? "").replace(/^((?:(?:Undid|Brought back|Went back to|Mended|Cut off|Held):\s*)*)\s*[.,;:!?…][\s.,;:!?…]*/u, "$1");
/** The steps as the page shows them: each title plain. */
const plainSteps = (steps) => steps.map((step) => (step && typeof step.title === "string" ? { ...step, title: plainTitle(step.title) } : step));

/** A going back's title without its head: what was taken back, brought back or gone back to; a cut one keeps its "…". */
export const whatOf = (title) =>
  plainTitle(title)
    .replace(/^(?:Undid|Brought back|Went back to):\s*/, "")
    .replace(/^Went back to:\s*/, "going back to ")
    // A mend's title read as a sentence: "the mend of add the moon", never two titles joined by colons.
    .replace(/^(?:Mended:\s*)+(\S?)/, (_, first) => `the mend of ${first.toLowerCase()}`)
    .replace(/,? (?:and|in place of) your own edits$/, "")
    .replace(/[\s.!?,;:…]+$/, (end) => (end.includes("…") ? "…" : ""));

/** Whether nothing is at work on the project: no turn sent, no change begun, held or being started, no going back asked. */
export const idleOf = (state) => Boolean(state.project) && !state.sent && !state.backing && !["starting", "building", "held"].includes(state.phase) && !(state.phase === "failed" && state.refusal?.code === "unreached");

/** Whether a turn was sent and has opened no file yet: the board shows what it showed before it, and the edge Stop. */
export const sentOnlyOf = (state) => state.sent && !["starting", "building", "held"].includes(state.phase);

/**
 * Whether a change's own card stands: a change that ended written on a built project, with the server's account.
 * Before · After and their phrases stand exactly while it does.
 */
/**
 * Whether the step the project stands at is the empty step a finishing turn kept to settle a cut (its files are the cut
 * step's): it reads as the change it finished.
 */
export function settledOf(state) {
  const [last, cut] = (state.steps ?? []).filter((step) => step.kind !== "outside");
  return state.phase === "built" && !state.awaiting && !state.back && last?.kind === "change" && (last.files ?? []).length === 0 && cut?.kind === "cut" && (state.at === null || state.at === last.n);
}
export const changedOf = (state) => state.phase === "built" && state.kind === "change" && state.account !== null && state.page && !state.awaiting;

/** Whether the page didn't open after a change: its card is Take it back / Mend it, and the page is not shown. */
export const brokeOf = (state) => state.phase === "broken" && state.kind === "change" && firstBuilt(state);

/** The last thing in: where a hold stands. */
export function thingLast(state) {
  const things = (state.plan?.things ?? []).filter((thing) => thing.state !== "planned");
  return things.at(-1) ?? null;
}

/** The things the check found missing. */
export const missingOf = (state) => (state.plan?.things ?? []).filter((thing) => thing.state === "missing");

/**
 * The made page's places the person sees that are not in, for the strip under the frame: the one being written,
 * those waiting, and those that didn't show.
 *
 * @returns {{id: string, name: string, how: "writing"|"waiting"|"missing"}[]}
 */
export function stripOf(state) {
  if (!["starting", "building", "held", "missing"].includes(state.phase)) return [];
  const now = thingNow(state);
  const running = state.phase === "starting" || state.phase === "building";
  const again = (thing) => running && (state.retrying ?? []).includes(thing.id);
  return seen(state.plan)
    .filter((thing) => thing.state === "planned" || thing.state === "missing")
    .map((thing) => ({ id: thing.id, name: thing.name, how: thing === now ? "writing" : thing.state === "missing" && !again(thing) ? "missing" : "waiting" }));
}

/** The notebook's block of the build: what was written, and what is being written. */
export function notebookOf(state) {
  if (!state.project || !["building", "held", "built", "missing", "broken", "cut"].includes(state.phase)) return [];
  const lines = (state.plan?.things ?? []).filter((thing) => thing.state !== "planned").map((thing) => ({ thing: thing.name, how: "wrote" }));
  const now = thingNow(state);
  if (now) lines.push({ thing: now.name, how: "writing" });
  const next = (state.plan?.things ?? []).find((thing) => thing.state === "planned");
  if (state.phase === "held" && next) lines.push({ thing: next.name, how: "held" });
  return lines;
}

/**
 * @param {object} [options]
 * @param {(state: State) => void} [options.onChange]
 * @param {() => number} [options.now]
 */
export function createBuild({ onChange = () => {}, now = Date.now } = {}) {
  /** @type {State} */
  let state = fresh();
  const change = (next) => {
    state = { ...state, ...next };
    onChange(state);
  };
  const until = (next) => ({ ...state.until, ...next });

  /** Where the build stands once its change is over and the page has, or has not, spoken. */
  function settled() {
    if (!["built", "missing", "broken"].includes(state.phase)) return state.phase;
    // A page that opened and drew nothing the person sees has not opened for them.
    if (state.check && (!state.check.ok || (state.check.drew.length === 0 && seen(state.plan).length > 0))) return "broken";
    return missingOf(state).length > 0 ? "missing" : "built";
  }

  /**
   * A change that began with no go-ahead of the page's: a wish said after the build, which the model took up. It is
   * shown as the build was, with the same edge and card.
   */
  const changing = () =>
    ["starting", "building"].includes(state.phase) || !state.project || state.holding
      ? {}
      : { phase: "building", kind: firstBuilt(state) ? "change" : "build", before: copy(state.plan), prior: priorOf(), resume: resumeOf(), report: null, check: null, wish: null, stopped: null, cut: null, refusal: null, change: null, title: "", unsent: null, retrying: [], sent: state.sent, account: null, dropped: null, back: null, unback: null, view: "after", awaiting: false, target: state.sent ? state.target : null };

  /** Where a change finds a held build: a turn on it that writes nothing comes back to the hold. */
  const resumeOf = () => (state.phase === "held" ? { plan: copy(state.plan), change: state.change, title: state.title, check: state.check } : null);

  /** The page lost the server in a build: nothing it knows says where the work stands until the server answers. */
  const lostNow = () => state.phase === "failed" && state.refusal?.code === "unreached";
  /**
   * Where a change finds a finished project (built, a thing that didn't show, cut off) or a build the page lost: a
   * stop of the change, or a turn that begins none, puts it back; a lost one stays lost until the server answers.
   */
  const priorOf = () =>
    ["built", "missing", "broken", "cut"].includes(state.phase) || lostNow()
      ? { phase: state.phase, check: state.check, report: state.report, title: state.title, cut: state.cut, refusal: state.refusal, account: state.account, back: state.back }
      : null;

  /**
   * A change stopped and taken back: the project as the change found it, the frame loaded again on what was put back
   * (not for a turn that opened nothing). The edge says what happened: nothing was written, or what was is taken back.
   */
  const putBack = (held = false) => {
    const opened = !(state.sent && !state.change?.begun && !state.change?.written);
    const written = (state.change?.written ?? 0) > 0;
    change({ ...state.prior, plan: copy(state.before) ?? state.plan, change: null, holding: false, ending: null, prior: null, stopped: null, unsent: null, retrying: [], served: state.served + (opened ? 1 : 0), sent: false, dropped: written ? "taken" : held ? "heldEarly" : "early", until: until({ cancel: 0 }) });
  };

  /** Whether a page stands once the change at work is taken back: one an earlier step kept. */
  const pageKept = () => state.steps.some((step) => (step.files ?? []).some((file) => isHtml(file.path) && file.kind !== "gone"));

  /** How a change's end is taken. */
  function ended(event) {
    const things = state.plan?.things ?? [];
    const base = { change: state.change ? { ...state.change, arriving: false } : null, title: typeof event.title === "string" ? plainTitle(event.title) : state.title, until: until({ cancel: 0 }), holding: false, ending: null, unsent: null, resume: null, sent: false };
    // The held end of a change a carry on has moved past: the build at work is the new one.
    if (state.ending !== null && event.n === state.ending && ["starting", "building"].includes(state.phase)) return change({ ending: null, holding: false });
    // A stop said while the hold was ending: the held step stays, and the board says so.
    if (event.kind === "held" && state.phase === "stopped" && state.stopped === "held") return change({ ...base });
    if (event.failed) return change({ ...base, phase: "failed", refusal: { code: "failed", error: event.failed } });
    if (event.kind === "stopped" && state.prior) return putBack();
    // A turn stopped before it opened a file, its end landing before the stop's answer: nothing moved, nothing was written.
    if (event.kind === "stopped" && sentOnlyOf(state)) return change({ ...base, title: state.title, target: null, dropped: "early" });
    // A change the page put back when the server answered its stop: the files are back now, and the frame loads them.
    if (event.kind === "stopped" && !["starting", "building", "held", "stopped"].includes(state.phase)) return change({ ...base, title: state.title, change: null, served: state.served + 1 });
    // How much the stop took back is the end's to say: the files it put back.
    if (event.kind === "stopped") return change({ ...base, phase: "stopped", stopped: (event.files ?? []).length > 0 ? "taken" : "early", plan: copy(state.before) ?? state.plan, page: pageKept() });
    if (event.kind === "declined") return change({ ...base, phase: "stopped", stopped: "declined", plan: copy(state.before) ?? state.plan, page: pageKept() });
    if (event.kind === "held") return change({ ...base, phase: "held" });
    // A change the call's end cut with nothing of it kept is no cut: the project stands as the change found it.
    if (event.kind === "cut" && event.step === null && state.prior) {
      const opened = (state.change?.written ?? 0) > 0;
      return change({ ...base, ...state.prior, plan: copy(state.before) ?? state.plan, change: null, served: state.served + (opened ? 1 : 0) });
    }
    if (event.kind === "cut") {
      // What a change wrote is what its files built; a first build's is the plan's things that are in.
      const ids = new Set((state.change?.files ?? []).flatMap((file) => file.things ?? []));
      const inside = state.kind === "change" ? things.filter((one) => ids.has(one.id)) : things.filter((one) => one.state !== "planned");
      const outside = state.kind === "change" ? [] : things.filter((one) => one.state === "planned");
      return change({ ...base, phase: "cut", cut: { title: base.title, in: inside.map((one) => one.name), out: outside.map((one) => one.name) } });
    }
    // A check the page gave after the last file landed is of the page as the change left it, and stands. A change
    // that wrote nothing (a held build closed) loads the page again, so that it says it opened.
    const empty = (event.files ?? []).length === 0 && !state.change?.written;
    const given = Array.isArray(event.reached) ? accountOf(event) : null;
    // A mend was asked for every part the change it mends reached: none of those is "not said".
    const account = given && state.mending ? { ...given, notSaid: given.notSaid.filter((id) => !state.mending.reached.includes(id)) } : given;
    const check = !empty && state.check && state.check.served === state.served ? state.check : null;
    // A change's page that has not said whether it opened: how the change ended waits for its word.
    const awaiting = state.kind === "change" && state.page && check === null && firstBuilt({ ...state, kept: true });
    // A change that made a step can be undone, and there is nothing to bring back after it.
    const ways = Number.isInteger(event.step) ? { ways: { undo: true, bring: false } } : {};
    change({ ...base, ...ways, mending: null, phase: "built", kept: true, restart: false, account, view: "after", check, served: empty ? state.served + 1 : state.served, awaiting });
    change({ phase: settled() });
    noteBroke();
  }

  /** A change whose page didn't open is kept as such by its step: Before and the Flow say so of it later. */
  function noteBroke() {
    const step = state.account?.step;
    if (state.phase === "broken" && state.kind === "change" && Number.isInteger(step) && !state.broke.includes(step)) change({ broke: [...state.broke, step] });
  }

  return {
    get state() {
      return state;
    },
    /**
     * The person's go-ahead was taken: for the project's first build, or a change on a started project. The ten
     * seconds of a take-back begin.
     *
     * @param {"build"|"change"} [kind]
     */
    go(kind = state.project && firstBuilt(state) ? "change" : "build", { retrying = [], mending = null } = {}) {
      state = { ...state, target: null };
      const ending = state.holding ? (state.change?.n ?? null) : null;
      change({ phase: "starting", kind, resume: resumeOf(), refusal: null, stopped: null, cut: null, wish: null, report: null, check: null, change: null, before: copy(state.plan), prior: priorOf(), holding: false, ending, unsent: null, retrying, mending, sent: false, account: null, dropped: null, back: null, unback: null, view: "after", awaiting: false, until: until({ goYes: 0, failedYes: 0, cancel: now() + CANCEL_MS }) });
    },
    /**
     * A turn the person's words started was sent, held to the small leave: it is at work for the ear from here, and the
     * ten seconds of a "no" begin. Nothing the board shows moves until the turn opens a file (`take`); a turn that opens
     * none leaves it as it was. `target` is the thing it is at, when the person picked one.
     *
     * @param {{target?: string|null}} [sent]
     */
    send({ target = null } = {}) {
      change({ sent: true, target, wish: null, dropped: null, unback: null, until: until({ cancel: now() + CANCEL_MS, goYes: 0 }) });
    },
    /**
     * The server went back (`POST /changes {back}`, or the project's stream): the project has the files and the plan
     * of the step it went to, as a new step. A going back to the start leaves the project as just started.
     *
     * @param {{n: number, to: number|null, from: number|null, how: string, title: string, kept?: string[]}} back
     * @param {{at?: number|null, plan?: Plan|null}} [with]
     */
    back(back, { at = null, plan = null } = {}) {
      if (state.back?.n === back.n && state.at === (at ?? state.at)) return;
      const next = plan ? copy(plan) : state.plan;
      const start = (next?.things ?? []).length > 0 && next.things.every((thing) => thing.state === "planned");
      // A change brought back stands again as after the change itself: its account, title and report, with Before one
      // step back (the step its undo made).
      const brought = back.how === "bring" ? (state.steps ?? []).find((step) => step.n === back.to && step.kind === "change" && step.account) : null;
      change({
        phase: start ? "none" : "built",
        kind: start ? "build" : "change",
        restart: start,
        page: start ? false : state.page,
        plan: next,
        before: copy(next),
        at: at ?? state.at,
        back: { n: back.n, to: back.to ?? null, from: back.from ?? null, how: back.how, title: plainTitle(back.title), what: whatOf(back.title), kept: Array.isArray(back.kept) ? back.kept : [] },
        account: brought && !start ? accountOf({ ...brought.account, step: back.n }) : null,
        report: brought && !start ? (brought.report ?? null) : null,
        title: brought && !start ? plainTitle(brought.title) : state.title,
        check: null,
        stopped: null,
        refusal: null,
        cut: null,
        dropped: null,
        unback: null,
        view: "after",
        awaiting: false,
        served: state.served + 1,
        // Until the server says again what a press may ask, a going back can be brought back, and a bringing back not.
        ways: { undo: true, bring: back.how !== "bring" },
      });
    },
    /** The page has not said whether it opened after a while: the change is shown as it ended, unchecked. */
    settle() {
      if (state.awaiting) change({ awaiting: false });
    },
    /** A going back is asked (`true`) or answered: while one is asked, no other is, by a press or by words. */
    backing(on) {
      if (state.backing !== on) change({ backing: on });
    },
    /** A going back was refused, in the server's code and sentence: the edge says it, and nothing moved. */
    unbacked(code, error) {
      change({ unback: { code, error } });
    },
    /** What a press may ask of the way back now, as the server said (`GET /changes`'s `ways`). */
    ways(ways) {
      change({ ways: ways ? { undo: ways.undo === true, bring: ways.bring === true } : null });
    },
    /** Before (one step back) or After (the page now), while a change's card stands. */
    see(view) {
      if (view !== state.view && (view === "after" || changedOf(state))) change({ view });
    },
    /**
     * The server started the project (or had it started already): the build goes on.
     *
     * @param {{id: string, name: string, where: string}} project
     * @param {Plan|null} plan the plan the call settled, every thing planned, until the server's own arrives
     */
    started(project, plan) {
      change({ project, plan: state.plan ?? copy(plan), before: state.before ?? copy(plan), phase: state.phase === "starting" ? "building" : state.phase });
    },
    /** The go-ahead or the change was refused, in the server's code and sentence. */
    refused(code, error) {
      change({ phase: "refused", refusal: { code, error }, until: until({ cancel: 0 }) });
    },
    /** The first-go-ahead line was given: never again in this project's life on this page. */
    told() {
      if (!state.told) change({ told: true });
    },
    /**
     * The server answered a stop or a hold of the change at work (`stopping`, `holding`), or said nothing is at
     * work (`idle`); or the page stopped its own question before it reached the server (`early`).
     *
     * `holding` shows the hold at once: the end that keeps it lands a moment later. `heldEarly` is a hold the
     * server took before anything was written: nothing is kept, and the board goes back to what the change found (a
     * finished project with its card, or the hold it carried on from); with nothing to go back to, the plan stands
     * to be built.
     *
     * @param {"stopping"|"holding"|"heldEarly"|"idle"|"early"} how
     */
    answered(how) {
      // The turn's end landed before the server's answer to the stop or the hold: the board already shows how it ended.
      if (how !== "early" && !state.sent && !["starting", "building", "held"].includes(state.phase)) return undefined;
      if (how === "holding" && state.phase === "held" && !state.holding) return undefined;
      // A turn that opened no file: the board stays as it was, and the edge says it stopped, or held, before anything.
      if (sentOnlyOf(state) && ["early", "stopping", "heldEarly"].includes(how)) return change({ sent: false, target: null, unsent: null, dropped: how === "heldEarly" ? "heldEarly" : "early", until: until({ cancel: 0 }) });
      if ((how === "early" || how === "stopping" || how === "heldEarly") && state.prior) return putBack(how === "heldEarly");
      if (how === "heldEarly" && state.resume) return change({ ...state.resume, phase: "held", report: null, resume: null, unsent: null, until: until({ cancel: 0 }) });
      if (how === "early") return change({ phase: "stopped", stopped: "early", plan: copy(state.before) ?? state.plan, change: null, page: pageKept(), unsent: null, until: until({ cancel: 0 }) });
      if (how === "stopping") {
        const early = !state.change || state.change.written === 0;
        return change({ phase: "stopped", stopped: early ? "early" : "taken", plan: copy(state.before) ?? state.plan, page: pageKept(), unsent: null, until: until({ cancel: 0 }) });
      }
      if (how === "heldEarly") return change({ phase: "stopped", stopped: "heldEarly", plan: copy(state.before) ?? state.plan, change: null, page: pageKept(), unsent: null, until: until({ cancel: 0 }) });
      if (how === "holding") return change({ phase: "held", holding: true, unsent: null, until: until({ cancel: 0 }) });
      return undefined;
    },
    /** A wait or a stop the server could not be asked: the board says so, and the presses stay. */
    unsent(what) {
      change({ unsent: what });
    },
    /** The page lost the server while a change was at work: nothing it knows says where the work stands. */
    lost() {
      if (["starting", "building", "held"].includes(state.phase)) change({ phase: "failed", holding: false, refusal: { code: "unreached", error: "" }, until: until({ cancel: 0 }) });
    },
    /** "Stop" while held: nothing is at work, and what was held stays as its step. */
    stopHeld() {
      if (state.phase === "held") change({ phase: "stopped", stopped: "held", unsent: null });
    },
    /**
     * The question that carried the change ended: with no change at all, the build comes to nothing; a change on a
     * finished project (built, or a thing that didn't show) leaves it as it was, with its card; a carry-on comes back to
     * the hold it carried on from, its step, Carry on and Stop; whether the model only talked or failed.
     */
    over({ ok, code }) {
      if (!["starting", "building"].includes(state.phase)) {
        if (state.sent) change({ sent: false, target: null, until: until({ cancel: 0 }) });
        return;
      }
      if (state.change?.begun) return;
      if (state.prior) return change({ ...state.prior, plan: copy(state.before) ?? state.plan, change: null, prior: null, resume: null, sent: false, until: until({ cancel: 0 }) });
      if (state.resume) return change({ ...state.resume, phase: "held", report: null, resume: null, until: until({ cancel: 0 }) });
      if (!ok && code === "stopped") return change({ phase: "stopped", stopped: "early", plan: copy(state.before) ?? state.plan, until: until({ cancel: 0 }) });
      change({ phase: ok ? "none" : "failed", refusal: ok ? null : { code: code ?? "failed", error: "" }, until: until({ cancel: 0 }) });
    },
    /** Words said during a build that wait for it to end: shown as next. */
    wish(words) {
      change({ wish: words || null });
    },
    /** "Keep me posted". */
    post() {
      change({ posted: true });
    },
    /** She asked "Build it?": a bare yes is a go-ahead for twenty seconds. */
    askedBuild() {
      change({ until: until({ goYes: now() + YES_MS }) });
    },
    /** She said something else since: a bare yes is no go-ahead any more. */
    closeYes() {
      if (state.until.goYes !== 0) change({ until: until({ goYes: 0 }) });
    },
    /**
     * She asked whether to go back to a step the person named (her pick on the card that goes back): a bare yes takes
     * it for twenty seconds, and only until she says anything else (`closeBack`).
     */
    askedBack() {
      change({ until: until({ backYes: now() + YES_MS }) });
    },
    /** She said something else since: a bare yes goes back to no step. */
    closeBack() {
      if (state.until.backYes !== 0) change({ until: until({ backYes: 0 }) });
    },
    /** She asked whether to try a thing again: a bare yes is its first card for twenty seconds. */
    askedRetry() {
      change({ until: until({ failedYes: now() + YES_MS }) });
    },
    /** The person left the thing that didn't show off for now: the decision is answered, the page stands built. */
    leave() {
      if (state.phase === "missing" || state.phase === "broken") change({ phase: "built", until: until({ failedYes: 0 }) });
    },
    /**
     * What the made page's check said, as the board took it (the page's own word): `drew` and `of` are its marked
     * places.
     *
     * @param {Check} check
     */
    checked(check) {
      change({ check: { ...check, served: state.served }, awaiting: false });
      change({ phase: settled() });
      noteBroke();
    },
    /**
     * A started project as the server has it (`GET /changes`): its steps, where it stands, its plan, and whether a
     * change is at work. A page opened again starts here.
     */
    load({ project, at = null, steps: given = [], plan = null, busy = false, ways = null }) {
      const steps = plainSteps(given);
      const last = steps.find((step) => step.kind !== "outside") ?? null;
      const page = steps.some((step) => (step.files ?? []).some((file) => isHtml(file.path) && file.kind !== "gone"));
      const told = steps.some((step) => step.kind !== "started");
      const phase = busy ? "building" : !last || last.kind === "started" ? "none" : last.kind === "held" ? "held" : last.kind === "cut" ? "cut" : "built";
      // A cut read back from its step says what it was; what of it is in, the step's files show at the Code.
      // A first build cut off: what of the plan is in, and what is not, as the plan the step kept says.
      const first = !steps.some((step) => step.kind === "built" || step.kind === "change");
      const things = plan?.things ?? [];
      const cut =
        phase === "cut"
          ? {
              title: String(last.title ?? "").replace(/^Cut off: /, ""),
              in: first ? things.filter((thing) => thing.state !== "planned").map((thing) => thing.name) : [],
              out: first ? things.filter((thing) => thing.state === "planned").map((thing) => thing.name) : [],
            }
          : null;
      const account = phase === "built" && last?.kind === "change" && last.account ? accountOf({ ...last.account, step: last.n }) : null;
      change({ project, at, steps, plan: copy(plan), before: copy(plan), phase, page, told, cut, title: plainTitle(last?.title), report: last?.report ?? null, kind: first ? "build" : "change", holding: false, ending: null, unsent: null, account, ...(ways ? { ways: { undo: ways.undo === true, bring: ways.bring === true } } : {}) });
    },
    /** The steps again, as `GET /changes` gives them, with what a press may ask of the way back now. */
    steps({ steps = [], at = null, ways = null }) {
      change({ steps: plainSteps(steps), at, ...(ways ? { ways: { undo: ways.undo === true, bring: ways.bring === true } } : {}) });
    },
    /**
     * One of the server's events of making: from the question's stream (`file` arriving, `report`) or the
     * project's (`state`, `change`, `file` done or failed, `plan`, `wait`).
     *
     * @param {object} event
     * @returns {{landed: string[], page: boolean, ended: string|null}|null} what of it is news for her: the things
     *   that are in now that were not, whether the page can first be opened, and how a change ended; `null` for an
     *   event that is not a build's
     */
    take(event) {
      const news = { landed: [], page: false, ended: null };
      if (event.type === "state") {
        if (event.plan) change({ plan: copy(event.plan) });
        return news;
      }
      if (event.type === "plan" && Array.isArray(event.things) && event.things.every((thing) => typeof thing.state === "string")) {
        const was = new Map((state.plan?.things ?? []).map((thing) => [thing.id, thing.state]));
        news.landed = event.things.filter((thing) => thing.state !== "planned" && thing.state !== "missing" && (was.get(thing.id) ?? "planned") === "planned").map((thing) => thing.name);
        change({ plan: { things: event.things.map((thing) => ({ ...thing })), later: event.later ?? [], settled: event.settled ?? [], minutes: event.minutes ?? 0 } });
        change({ phase: settled() });
        return news;
      }
      if (event.type === "change" && event.op === "begin") {
        change(changing());
        change({ phase: state.phase === "starting" ? "building" : state.phase, change: { n: event.n ?? null, arriving: state.change?.arriving ?? false, begun: true, files: state.change?.files ?? [], written: state.change?.written ?? 0 } });
        return news;
      }
      if (event.type === "change" && event.op === "back" && Number.isInteger(event.n)) {
        this.back(event);
        return news;
      }
      if (event.type === "change" && event.op === "end") {
        ended(event);
        news.ended = event.failed ? "failed" : event.kind;
        return news;
      }
      if (event.type === "file") {
        const now = state.change ?? { n: null, arriving: false, begun: false, files: [], written: 0 };
        if (event.op === "open" || event.op === "draft") {
          if (!now.arriving) {
            const begun = changing();
            change({ ...begun, change: { ...(begun.phase ? { n: null, begun: false, files: [], written: 0 } : now), arriving: true }, phase: (begun.phase ?? state.phase) === "starting" ? "building" : (begun.phase ?? state.phase) });
          }
          return news;
        }
        if (event.op === "failed") {
          change({ change: { ...now, arriving: false } });
          return news;
        }
        if (event.op === "done") {
          const first = !state.page && isHtml(event.path) && event.kind !== "gone";
          news.page = first;
          const things = Array.isArray(event.things) ? event.things : [];
        change({ change: { ...now, arriving: false, begun: true, written: now.written + 1, files: [...now.files.filter((file) => file.path !== event.path), { path: event.path, kind: event.kind, things }] }, served: state.served + 1, page: state.page || first, phase: state.phase === "starting" ? "building" : state.phase, target: state.target ?? things.find((id) => (state.plan?.things ?? []).some((thing) => thing.id === id && thing.area !== "knows")) ?? null, until: until({ cancel: 0 }) });
          return news;
        }
        return news;
      }
      if (event.type === "report") {
        change({ report: { see: event.see ?? [], changed: event.changed ?? [], added: event.added ?? [], left: event.left ?? [], notChecked: event.notChecked ?? [], ...(event.need ? { need: event.need } : {}) } });
        return news;
      }
      if (event.type === "wait") return news;
      return null;
    },
    /**
     * The windows of the build's phrases at this moment (`phrases.js`). `plan` is whether the plan's card stands
     * (the go-ahead's), `walking` whether a walkthrough plays or stands paused.
     *
     * @param {{plan?: boolean, walking?: boolean}} [stands]
     * @returns {import("./phrases.js").BuildWindow}
     */
    window({ plan = false, walking = false } = {}) {
      const at = now();
      // A turn sent is at work for the ear before it opens a file: its stop and wait are heard.
      const running = state.phase === "starting" || state.phase === "building" || state.sent;
      const idle = ["none", "refused", "stopped", "failed"].includes(state.phase);
      const failed = state.phase === "missing" || state.phase === "broken";
      const still = idleOf(state) && !state.backing;
      const undo = still && (state.ways ? state.ways.undo : (state.steps ?? []).length > 1);
      return {
        goYes: at < state.until.goYes && plan && idle && !walking,
        // A turn that opened no file has written nothing, whatever the change before it wrote.
        cancel: at < state.until.cancel && running && (sentOnlyOf(state) || (state.change?.written ?? 0) === 0),
        undo,
        goBack: undo && !walking,
        bring: still && state.ways?.bring === true,
        compare: changedOf(state),
        seeing: changedOf(state) && state.view === "before",
        broke: brokeOf(state),
        running,
        held: state.phase === "held",
        failed,
        failedYes: failed && at < state.until.failedYes,
        page: state.page && ["built", "missing", "broken", "held", "cut", "building"].includes(state.phase),
      };
    },
    /** A new call on the same page: what the call held goes, the project stays. */
    reset() {
      change({ ...fresh(), project: state.project, plan: state.plan, steps: state.steps, at: state.at, page: state.page, told: state.told, phase: state.project ? state.phase : "none", cut: state.cut, check: state.check, report: state.report, title: state.title, account: state.account, back: state.back, ways: state.ways, restart: state.restart, broke: state.broke, ...(state.account || state.back ? { kind: state.kind } : {}) });
    },
  };
}
