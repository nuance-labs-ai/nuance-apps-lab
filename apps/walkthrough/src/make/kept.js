/**
 * What a started project keeps, as the page holds it: the facts the server
 * joins of its record and its steps (`GET /record`), whether the short story
 * stands under the Page, when the call went live, and what of the clock was
 * said in it. The one owner of that state on the page; the maker (`page.js`)
 * moves it, the view draws it. It keeps nothing past the page: the record is
 * the server's, and is read again whenever it may have changed.
 */
import { PAGE_MARK } from "../brain/local.js";
import { routeFor } from "../project.js";

/**
 * @typedef {object} Kept
 * @property {import("./story.js").Facts|null} facts the last facts the server gave, or `null`
 * @property {boolean} loading a read is under way: what it gives may differ
 * @property {boolean} up the short story stands under the Page: from a project's opening again until the call's first
 *   change
 * @property {number|null} since when the call that is on went live
 * @property {{two: boolean, one: boolean, closed: boolean}} clock what of the clock was said in this call
 * @property {"two"|"one"|null} low the board's clock line, once under two minutes
 */

/**
 * @param {object} [options]
 * @param {typeof globalThis.fetch} [options.fetch]
 * @param {(kept: Kept) => void} [options.onChange]
 */
export function createKept({ fetch = (...request) => globalThis.fetch(...request), onChange = () => {} } = {}) {
  /** @type {Kept} */
  let state = { facts: null, loading: false, up: false, since: null, clock: { two: false, one: false, closed: false }, low: null };
  const change = (next) => {
    state = { ...state, ...next };
    onChange(state);
  };
  /** The project whose facts are held, and the newest read asked: an older one that answers late is dropped. */
  let project = null;
  let asked = 0;
  const marked = (init = {}) => ({ ...init, headers: { ...init.headers, [PAGE_MARK.name]: PAGE_MARK.value } });
  /** Facts as the server gave them, or `null` for an answer that is not facts of `id`. */
  const factsOf = (body, id) => (body && typeof body === "object" && body.project?.id === id && Array.isArray(body.built) ? body : null);

  return {
    get state() {
      return state;
    },
    /**
     * Read the facts of project `id` again. A project the server keeps no record of, or a server not reached, leaves
     * the page with none: nothing of an earlier call is drawn or said. The short story stands only on a project opened
     * again (`opened`): in the call whose go-ahead built it, its build's own card stands.
     *
     * @param {string} id
     * @param {{opened?: boolean}} [options]
     */
    async load(id, { opened = false } = {}) {
      if (project !== id || opened) {
        project = id;
        change({ facts: null, up: opened });
      }
      const mine = (asked += 1);
      change({ loading: true });
      let facts = null;
      try {
        const response = await fetch(routeFor("/record", id), marked());
        facts = response.ok ? factsOf(await response.json(), id) : null;
      } catch {
        facts = null;
      }
      if (mine !== asked || project !== id) return;
      change({ facts, loading: false });
    },
    /**
     * "keep that": the newest line she chose becomes the person's, quoted in the words it was said in.
     *
     * @param {string} said the words the page took for it, as heard or typed
     * @returns {Promise<"kept"|"nothing"|"unsent">}
     */
    async keep(said) {
      if (!project) return "nothing";
      const id = project;
      try {
        const response = await fetch("/record", marked({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ project: id, keep: true, said }) }));
        const body = await response.json().catch(() => ({}));
        if (response.status === 200 && factsOf(body, id)) {
          asked += 1;
          change({ facts: body, loading: false });
          return "kept";
        }
        return response.status === 409 ? "nothing" : "unsent";
      } catch {
        return "unsent";
      }
    },
    /** The call's first change, or a going back: the short story gives way to its card. */
    down() {
      if (state.up) change({ up: false });
    },
    /**
     * A call came on, or went. A call that is live starts its clock afresh; one that is over leaves the clock's line.
     *
     * @param {boolean} live
     * @param {number} at
     */
    live(live, at) {
      if (live) change({ since: state.since ?? at, clock: { two: false, one: false, closed: false }, low: null });
      else change({ since: null, low: null });
    },
    /** A part of the clock was said, or the board's line moved. */
    told(part) {
      change({ clock: { ...state.clock, [part]: true }, ...(part === "two" || part === "one" ? { low: state.low === "one" || part === "one" ? "one" : "two" } : {}) });
    },
  };
}
