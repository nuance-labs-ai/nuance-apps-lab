/**
 * A started project as a phone's board is told it, and what a phone may
 * point at in it. The made page does not reach a phone: its things stand
 * there as cards, named and described as the plan names and describes them,
 * in the order the made page draws them. What crosses is the plan's names
 * and lines, the things' states, ticks and badges, the steps' titles and the
 * pick: nothing of a file, no folder's place, no listener's address and
 * nothing the made page says of itself (its labels, its text, its faults).
 *
 * Pure: the page (`../app.js`) gives it the maker's state, and says what it
 * returns as one fact (`../share/facts.js`).
 */
import { badgesOf, lower, wordOf } from "./cards.js";
import { changedOf, firstBuilt, idleOf, plainTitle } from "./build.js";
import { BUILD, CHANGE, speakable } from "./words.js";

/** Every word a phone's board says of a started project, and the one line she is given of it. */
export const PHONE = Object.freeze({
  building: (who, name) => `${who} is building ${name}`,
  changing: (who, thing) => `${who} is changing ${thing}`,
  being: "Picked · being changed",
  changed: CHANGE.changed,
  added: CHANGE.added,
  foot: "The page itself opens on the computer.",
  code: "The code opens on the computer.",
  /** Her quiet news: what the person picked on the phone, by the plan's name for it. */
  picked: (thing) => `${thing}, picked on the phone.`,
  /** A step whose title names a file, after its head ("Undid: a change"). */
  aChange: "a change",
});

/** The extensions of the files a made project holds, by which a word is a file's name ("tides.json"). */
const EXTENSIONS = "html?|css|[mc]?js|jsx|tsx?|json|md|txt|csv|tsv|svg|png|jpe?g|gif|webp|ico|py|sh|ya?ml|toml|xml|lock|wasm|mp3|mp4|wav|pdf|ics";
/**
 * A file's name or a path in words: a word with a file's extension, a path's head ("/", "~/", "./", "../"), two
 * slashes in one word, or a backslash. A slash between two words ("24/7", "and/or") and a stop inside one ("e.g.",
 * "St.Ives") are words.
 */
const PATHED = new RegExp(`\\b[\\w-]+\\.(?:${EXTENSIONS})\\b|(?:^|\\s)(?:~|\\.{1,2})?/|\\S/\\S*/|\\\\`, "i");

/**
 * A step's title as a phone is told it: the plan's and the person's words; one that names a file or a path, and every
 * change made outside (its title is a commit's), by what it is.
 *
 * @param {{title?: string, kind?: string}} step
 * @returns {string}
 */
function stepTitle(step) {
  if (step.kind === "outside") return BUILD.kinds.outside;
  const title = plainTitle(step.title);
  if (!PATHED.test(title)) return title;
  const head = /^((?:(?:Undid|Brought back|Went back to|Mended|Cut off|Held):\s*)+)/.exec(title)?.[1] ?? "";
  return head ? `${head}${PHONE.aChange}` : (BUILD.kinds[step.kind] ?? BUILD.kinds.change);
}

/** The plan's things the person sees: the only ones drawn on the made page, and the only cards. */
const seen = (plan) => (plan?.things ?? []).filter((thing) => thing.area !== "knows");

/**
 * The cards' order: the made page's own, as its check last gave it, kept to things of the plan the person sees; then
 * the rest of those, in the plan's order. Before any check, the plan's.
 *
 * @param {import("./build.js").State} build
 * @returns {string[]}
 */
export function orderOf(build) {
  const ids = seen(build.plan).map((thing) => thing.id);
  const drawn = (Array.isArray(build.check?.of) ? build.check.of : []).filter((id, at, all) => ids.includes(id) && all.indexOf(id) === at);
  return [...drawn, ...ids.filter((id) => !drawn.includes(id))];
}

/** Whether a phone's press may be the pick now: a page is built and shown as it is, and nothing is at work on it. */
export const pickableOf = (build) => Boolean(build.project) && build.page && firstBuilt(build) && idleOf(build) && !build.awaiting && !(changedOf(build) && build.view === "before");

/**
 * "The story so far" as a phone is told it: its sections as the computer draws them (heads, lines, the person's quoted
 * words, day words), with any line that holds a file's name or a path left out; `null` when it has nothing.
 *
 * @param {{title: string, sections: import("./story.js").Section[]}|null} story `story.js` `storyOf`
 * @returns {{title: string, sections: import("./story.js").Section[]}|null}
 */
export function storyFor(story) {
  const fields = ["text", "label", "said", "changed", "was", "why"];
  const sections = (story?.sections ?? [])
    .map((section) => ({
      key: String(section.key),
      head: String(section.head),
      lines: section.lines
        // A day's BUILT line names its things and changes one after another: one that names a file is left out of it.
        .map((line) => (section.key !== "built" || typeof line.text !== "string" ? line : { ...line, text: line.text.split(", ").filter((one) => !PATHED.test(one)).join(", ") }))
        .filter((line) => line.text !== "" && fields.every((field) => line[field] === undefined || !PATHED.test(String(line[field]))))
        .map((line) => Object.fromEntries([...fields.filter((field) => typeof line[field] === "string").map((field) => [field, line[field]]), ...(line.quoted ? [["quoted", true]] : [])])),
      ...(typeof section.foot === "string" ? { foot: section.foot } : {}),
    }))
    .filter((section) => section.lines.length > 0);
  return sections.length > 0 ? { title: String(story.title), sections } : null;
}

/**
 * What a phone's board is told of a started project: the fact's body (`facts.made`).
 *
 * @param {object} given
 * @param {import("./build.js").State} given.build
 * @param {string} given.who the persona's name
 * @param {string|null} [given.sent] the thing the change at work was sent with, picked by the person
 * @param {{title: string, sections: object[]}|null} [given.story] the story so far, as `storyOf` gives it
 * @returns {object|null} `null` while no project is started
 */
export function phoneOf({ build, who, sent = null, story = null }) {
  if (!build?.project) return null;
  const working = ["starting", "building"].includes(build.phase) || build.awaiting;
  const changing = working && build.kind === "change";
  const target = changing ? ((build.plan?.things ?? []).find((thing) => thing.id === build.target) ?? null) : null;
  const badges = badgesOf(build);
  const things = (build.plan?.things ?? []).map((thing) => {
    const state = ["planned", "building", "built", "missing"].includes(thing.state) ? thing.state : "planned";
    const badge = target && target.id === thing.id && sent === thing.id ? "being" : badges.has(thing.id) ? (badges.get(thing.id) === "added" ? "new" : "changed") : null;
    return { id: thing.id, name: String(thing.name ?? ""), says: String(thing.says ?? ""), area: thing.area === "knows" ? "knows" : "see", state, tick: state === "building" || state === "built", badge };
  });
  const line = !working ? null : changing ? PHONE.changing(who, target ? lower(target.name) : build.project.name) : PHONE.building(who, build.project.name);
  const steps = (build.steps ?? []).filter((step) => step && Number.isInteger(step.n)).map((step) => ({ n: step.n, title: stepTitle(step), kind: String(step.kind ?? ""), at: step.at ?? null }));
  const broke = [...(build.broke ?? [])];
  if (build.phase === "broken" && Number.isInteger(build.at) && !broke.includes(build.at)) broke.push(build.at);
  return { name: build.project.name, word: wordOf(build), line, things, order: orderOf(build), steps, now: Number.isInteger(build.at) ? build.at : null, broke, pickable: pickableOf(build), story: storyFor(story) };
}

/**
 * The maker's pick as every board is told it: a thing of the plan by its id, a spot on the made page as a thing with
 * no id, or `null`.
 *
 * @param {{part?: string|null}|null} pick the pick on the made page (`pending.state.pick`)
 * @returns {{kind: "thing", id: string|null}|null}
 */
export const pickOf = (pick) => (pick ? { kind: "thing", id: typeof pick.part === "string" && pick.part !== "" ? pick.part : null } : null);

/**
 * A phone's pick, held to the started project: a thing the person sees, of the plan, while a press may pick it.
 *
 * @param {unknown} pick what the phone sent
 * @param {import("./build.js").State} build
 * @returns {{ok: true, thing: {id: string, name: string}|null}|{ok: false}} `thing` `null` lets the pick go
 */
export function phonePick(pick, build) {
  if (pick === null) return { ok: true, thing: null };
  if (!pick || pick.kind !== "thing" || typeof pick.id !== "string" || !pickableOf(build)) return { ok: false };
  const thing = seen(build.plan).find((one) => one.id === pick.id);
  return thing ? { ok: true, thing: { id: thing.id, name: thing.name } } : { ok: false };
}

/** Her quiet line for a thing picked on the phone, or `null` when its name may not be said. */
export function pickedLine(name) {
  const thing = lower(String(name ?? "").trim());
  return thing !== "" && speakable(thing) ? PHONE.picked(thing) : null;
}

/** How long a pick on the phone stands before she is told of it: of a burst of picks only the last is told. */
export const QUIET_MS = 600;

/**
 * Her quiet line for picks made on the phone: told once a pick has stood for `holdMs`, and not again for the thing
 * she was last told of in the same call. A pick let go before then is told nothing. Its one owner of what she was
 * last told.
 *
 * @param {object} options
 * @param {() => object|null} options.live the call that is on and may be told, `null` for none
 * @param {(line: string) => void} options.tell tells her the line quietly
 * @param {number} [options.holdMs]
 * @param {typeof setTimeout} [options.setTimeout]
 * @param {typeof clearTimeout} [options.clearTimeout]
 * @returns {{picked: (thing: {id: string, name: string}|null) => void}}
 */
export function createQuiet({ live, tell, holdMs = QUIET_MS, setTimeout: later = globalThis.setTimeout, clearTimeout: cancel = globalThis.clearTimeout }) {
  let waiting = null;
  /** The call she was last told in, and of which thing. */
  let last = { call: null, id: null };
  return {
    picked(thing) {
      cancel(waiting);
      waiting = null;
      if (!thing || live() === null) return;
      waiting = later(() => {
        waiting = null;
        const call = live();
        const line = pickedLine(thing.name);
        if (call === null || line === null || (last.call === call && last.id === thing.id)) return;
        last = { call, id: thing.id };
        tell(line);
      }, holdMs);
    },
  };
}

/** The facts of an explaining board that name a project's files and folders: its map, and the drawing of it. */
const FILED = Object.freeze(["map", "drawing"]);

/**
 * What a phone is told while the page is on a project started here: everything the board says but its map of files
 * and its drawing, whose parts name every file and folder (a phone's map is the plan, in `made`). `close` says both
 * again as none, for a map told before the page knew the project was started.
 *
 * @param {(fact: object) => unknown} say what is told to phones (`../share/publish.js`)
 * @param {() => boolean} started whether the page is on a project started here
 * @returns {{say: (fact: object) => void, close: () => void}}
 */
export function fence(say, started) {
  return {
    say(fact) {
      if (!(started() && FILED.includes(fact?.type))) say(fact);
    },
    close() {
      say({ type: "map", key: "map", map: null, standing: { drawn: false, current: true, making: false }, why: "loaded" });
      say({ type: "drawing", key: "drawing", line: null, who: "" });
    },
  };
}
