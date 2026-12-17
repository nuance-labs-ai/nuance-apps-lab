/**
 * The model's side of each conversation: its history, its view of the code,
 * what its page can show, and the count of what it has put on the board.
 *
 * A thread is opened when a session is minted and named by an id only that
 * page holds. It belongs to one project from then on: the code it reads and
 * the maps it has a part in are that project's, whatever else this server
 * explains. It lives in this process's memory and is gone on restart, which
 * suits a call that lasts minutes.
 */
import { randomUUID } from "node:crypto";

import { createPending } from "./make/pending.js";
import { createSite } from "./make/site.js";
import { pullOf } from "./pr/thread.js";
import { createShelf } from "./workspace.js";

/**
 * The project of a call on the page for something new, before anything is made: no files, nothing to read,
 * and no map.
 */
export const PENDING = Object.freeze({
  code: Object.freeze({ name: "something new", files: async () => [], read: async () => null, search: async () => [] }),
  maps: null,
});

/**
 * @typedef {{map: boolean}} Shows what a page can show above a file and its lines. With `map`: the project's
 *   map, a walkthrough's stops on its parts, and a walkthrough's flow with its branches. A thread's tools and
 *   instructions are made for what its page shows, and stay as they are for as long as it lasts
 */

/** A page that shows the code alone. */
const CODE_ALONE = Object.freeze({ map: false });

/**
 * What a page says it can show, as it asks for a session: only what it says outright.
 *
 * @param {unknown} raw the request's `shows`
 * @returns {Shows}
 */
export function showsFrom(raw) {
  return { map: raw !== null && typeof raw === "object" && raw.map === true };
}

/**
 * @typedef {object} Project the code a thread explains, and the maps kept of it
 * @property {import("./workspace.js").Workspace} code
 * @property {ReturnType<import("./maps.js").createMaps>|null} maps `null` where no map is kept
 */

/**
 * @typedef {object} Thread
 * @property {string} id
 * @property {{id: string, name: string}} persona who the person is talking to
 * @property {Readonly<Shows>} shows what its page can show, fixed when it is opened
 * @property {Project} project the project it belongs to, fixed when it is opened
 * @property {object[]} messages the model's history, appended to and never edited
 * @property {ReturnType<typeof createShelf>} shelf its project's code, with the files this person dropped
 * @property {ReturnType<import("./maps.js").createMaps>|null} maps its project's maps, for a thread whose page
 *   shows the map: the one in force is told to its model and holds its walkthroughs' stops, its model's drawings
 *   are kept there, and its questions wait for a drawing under way. `null` for a thread whose page shows the code
 *   alone, which has no part in them, and in a project that keeps none
 * @property {{put: (name: string) => number, walks: Map<string, number>, map: object|null}} board counts the
 *   versions of each thing on the board, keeps how many stops each walkthrough has, and holds the drawn map the
 *   model was last told of
 * @property {Pulls|null} pulls only on a thread of this computer's page on a project whose pull requests can be opened:
 *   which repository, the one open as its call started, the one it has open now and what it has read of it
 * @property {ReturnType<typeof createPending>} [making] only on a making thread (`make`, `build`): what its call
 *   has settled so far, kept here and nowhere else
 * @property {ReturnType<typeof createSite>} [site] only on a making thread: the started project it writes in, once
 *   there is one, and what its model read there
 * @property {boolean} busy a turn is running
 * @property {number} turns turns finished
 * @property {number} touched when it was last used, in ms
 */

/** @typedef {import("./pr/thread.js").Pull} Pulls a thread's pull requests, whose one owner is `pr/thread.js` */

/** A line a making thread's call kept, into the record of the project it is bound to; nothing before one is. */
function keepIn(thread, fact) {
  thread.site?.place?.record?.take(fact, thread.persona.name).catch(() => {});
}

/**
 * @param {object} options
 * @param {import("./workspace.js").Workspace} options.workspace the code a thread explains, unless it is opened for
 *   another project
 * @param {ReturnType<import("./maps.js").createMaps>|null} [options.maps] the maps kept of that code
 * @param {number} [options.ttlMs] how long an unused thread is kept
 * @param {number} [options.max] the most threads kept; the oldest goes first
 * @param {() => number} [options.now]
 */
export function createThreads({ workspace, maps = null, ttlMs = 45 * 60_000, max = 200, now = Date.now }) {
  /** @type {Map<string, Thread>} */
  const threads = new Map();
  /** @type {Project} The project of a thread that is opened for no other. */
  const own = Object.freeze({ code: workspace, maps });

  function sweep() {
    const cutoff = now() - ttlMs;
    for (const [id, thread] of threads) {
      if (thread.touched < cutoff && !thread.busy) threads.delete(id);
    }
    while (threads.size >= max) {
      const oldest = [...threads.values()].filter((thread) => !thread.busy).sort((a, b) => a.touched - b.touched)[0];
      if (!oldest) break;
      threads.delete(oldest.id);
    }
  }

  /**
   * A new thread for a conversation with `persona`, on a page that shows `shows`, about `project`.
   *
   * @param {{id: string, name: string}} persona
   * @param {Shows} [shows]
   * @param {Project} [project]
   * @param {{repo: {owner: string, name: string}, start: number|null}|null} [pulls] `threadPulls`' answer
   * @returns {Thread}
   */
  function open(persona, shows = CODE_ALONE, project = own, pulls = null) {
    sweep();
    const versions = new Map();
    const map = shows.map === true;
    /** @type {Thread} */
    const thread = {
      id: randomUUID(),
      persona,
      shows: Object.freeze({ map }),
      project,
      messages: [],
      shelf: createShelf(project.code),
      maps: map ? project.maps : null,
      pulls: pullOf(pulls),
      board: {
        walks: new Map(),
        map: null,
        put(name) {
          const version = (versions.get(name) ?? 0) + 1;
          versions.set(name, version);
          return version;
        },
      },
      busy: false,
      turns: 0,
      touched: now(),
    };
    threads.set(thread.id, thread);
    return thread;
  }

  /** The thread with this id, or `null` once it is gone. */
  function get(id) {
    const thread = typeof id === "string" ? threads.get(id) : undefined;
    if (!thread) return null;
    thread.touched = now();
    return thread;
  }

  return {
    open,
    get,
    /**
     * The thread for a session: the one the page had, so that the model remembers the board, when it is with
     * the same persona, about the same project, for a page that shows the same and with no turn running;
     * otherwise a new one.
     *
     * @param {object} session
     * @param {unknown} session.thread the id of the thread the page had, if it had one
     * @param {{id: string, name: string}} session.persona
     * @param {Shows} session.shows what the page can show
     * @param {Project} [session.project] the project the page is on
     * @param {{repo: {owner: string, name: string}, start: number|null}|null} [session.pulls] whether it is a thread of
     *   pull requests, and the one open on its page (`threadPulls`)
     * @returns {Thread}
     */
    resume({ thread: id, persona, shows, project = own, pulls = null }) {
      const earlier = get(id);
      // A project is the code it reads: whoever names the same code names the same project. A making thread is never
      // an explaining session's: it has the builder's instructions and tools. Its tools and instructions are those
      // of pull requests or not, for as long as it lasts.
      const same =
        earlier !== null &&
        !earlier.making &&
        earlier.persona.id === persona.id &&
        earlier.project.code === project.code &&
        earlier.shows.map === shows.map &&
        Boolean(earlier.pulls) === Boolean(pulls) &&
        (earlier.pulls?.start ?? null) === (pulls?.start ?? null) &&
        !earlier.busy;
      return same ? earlier : open(persona, shows, project, pulls);
    },
    /**
     * The thread of a call on the page for something new: the one the page had, when it is such a thread with
     * the same persona and no turn running; otherwise a new one. It belongs to no project, since none is made
     * yet: its code is empty, it keeps no map, and it carries what the call has settled so far (`making`).
     *
     * @param {object} session
     * @param {unknown} session.thread the id of the thread the page had, if it had one
     * @param {{id: string, name: string}} session.persona
     * @returns {Thread & {making: ReturnType<typeof createPending>}}
     */
    make({ thread: id, persona }) {
      const earlier = get(id);
      if (earlier?.making && earlier.site.place === null && earlier.persona.id === persona.id && !earlier.busy) return earlier;
      const thread = open(persona, CODE_ALONE, PENDING);
      // Before the go-ahead the call's lines are its own; from it on, the project's record keeps each as it is kept.
      thread.making = createPending({ keep: (fact) => keepIn(thread, fact) });
      thread.site = createSite();
      return thread;
    },
    /**
     * The making thread of a call on a project this server started: the one the page had, when it is such a thread
     * of the same persona on the same project with no turn running; otherwise a new one, which writes there from
     * its first turn.
     *
     * @param {object} session
     * @param {unknown} session.thread
     * @param {{id: string, name: string}} session.persona
     * @param {import("./make/site.js").Place} session.place
     * @returns {Thread & {making: ReturnType<typeof createPending>, site: ReturnType<typeof createSite>}}
     */
    build({ thread: id, persona, place }) {
      const earlier = get(id);
      if (earlier?.making && earlier.site.place?.mark.id === place.mark.id && earlier.persona.id === persona.id && !earlier.busy) return earlier;
      const thread = open(persona, CODE_ALONE, place.project);
      thread.making = createPending({ started: true, keep: (fact) => keepIn(thread, fact) });
      thread.site = createSite(place);
      return thread;
    },
    get size() {
      return threads.size;
    },
  };
}
