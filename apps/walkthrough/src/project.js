/**
 * The page's project: which project this page is for, and what the server
 * says of the projects it could show instead.
 *
 * A page is for one project, named in its address (`/?project=<id>`); with
 * none there it shows the server's own. The page for something new
 * (`/?new`) names none, and its call is about one not made yet (`PENDING`). This module reads that id once. It
 * names the project in every request made for its code and its map (`fetch`)
 * and in the body that asks for a session (`body`), asks the server which
 * projects there are (`GET /projects`), has it open a folder
 * (`POST /projects`), and writes each project's address, so that no other
 * module writes one by hand.
 *
 * What it asks about the projects, and of a project the address names,
 * carries the page's own mark (`PAGE_MARK`): the server gives a project
 * other than its own to its own page alone, and a browser that says nothing
 * of the page that sent a request leaves the page to say so itself.
 *
 * An address may also name a pull request of the project (`&pr=<n>`). The
 * page writes it there once the pull request is opened, without loading
 * again, and a session it asks for names it from then on.
 *
 * It keeps what the address names, the project and its pull request, and
 * what the server last said, and draws nothing.
 */
import { PAGE_MARK } from "./brain/local.js";
import { isNew } from "./make/address.js";
import { isNumber } from "./pr/number.js";

/** Where the server lists its projects and opens one, and where a project is started at the person's go-ahead. */
const PROJECTS = "/projects";
export const PROJECTS_ROUTE = PROJECTS;
/** What a session for the page for something new names as its project: one not made yet. */
export const PENDING = "pending";

/**
 * A request's settings with the page's mark among its headers.
 *
 * @param {RequestInit & {headers?: Record<string, string>}} [init] its headers, when it has any, as an object
 * @returns {RequestInit}
 */
const marked = (init = {}) => ({ ...init, headers: { ...init.headers, [PAGE_MARK.name]: PAGE_MARK.value } });

/**
 * @typedef {{id: string, name: string, where: string, started?: true}} Project a project as the server names it:
 *   `id` goes in the page's address; `name` is the folder's name; `where` is the folder's path for a person to
 *   read, with the home folder written "~", and empty for a page that may not open projects; `started` for one
 *   this server started, which a making call may change
 *
 * @typedef {object} Listing what the server says of its projects
 * @property {boolean} open whether this page may open another project
 * @property {Project} current the project this page shows
 * @property {Project[]} recent the projects opened before, the last opened first, without `current`
 * @property {Project[]} found other folders on this computer that could be opened, without those in `recent`
 * @property {Project|null} own the server's own project, while the page shows another: the way back to it
 * @property {boolean} missing whether the project the address named is not shown, so that `current` is the
 *   server's own in its place
 * @property {string} error beside `missing`, the server's sentence for why, when it gave one: the folder is
 *   there and may not be opened, or this page may open none. Empty for a project that is gone
 *
 * @typedef {{ok: true, project: Project} | {ok: false, status: number, code: string, error: string}} Opened how
 *   the server answered a folder to open: the project it now is; or the answer's status (0 when the server
 *   was not reached), the server's code for the refusal and its sentence for it, each empty when it gave none
 */

const isProject = (one) => Boolean(one) && typeof one.id === "string" && one.id !== "" && typeof one.name === "string";
const projectOf = (one) => ({ id: one.id, name: one.name, where: typeof one.where === "string" ? one.where : "", ...(one.started === true ? { started: true } : {}) });

/**
 * What the server said of its projects, as the page keeps it: a page that may not open projects is given no
 * list, whatever the answer holds.
 *
 * @param {unknown} answer the body of `GET /projects`
 * @returns {Listing|null} `null` for an answer that names no project; `own` is not the answer's to give
 */
export function listingOf(answer) {
  if (!answer || typeof answer !== "object" || !isProject(answer.current)) return null;
  const open = answer.open === true;
  const list = (rows) => (open && Array.isArray(rows) ? rows.filter(isProject).map(projectOf) : []);
  const missing = answer.missing === true;
  const error = missing && typeof answer.error === "string" ? answer.error : "";
  return { open, current: projectOf(answer.current), recent: list(answer.recent), found: list(answer.found), own: null, missing, error };
}

/**
 * The project an address names.
 *
 * @param {string} search the address's query, as `location.search` gives it
 * @returns {string|null} `null` for an address that names none: the server's own project
 */
export function idIn(search) {
  const id = new URLSearchParams(search).get("project")?.trim();
  return id ? id : null;
}

/**
 * The pull request an address names.
 *
 * @param {string} search the address's query, as `location.search` gives it
 * @returns {number|null} `null` for an address that names none, or names one by anything but its number
 */
export function prIn(search) {
  const pr = new URLSearchParams(search).get("pr")?.trim() ?? "";
  return isNumber(pr) ? Number(pr) : null;
}

/**
 * The address of a project's page: this page's own, with that project named in it and everything else it
 * says (`?dev`) kept. A pull request belongs to its project: the address names one only when it is asked to.
 *
 * @param {{pathname: string, search: string}} here this page's address
 * @param {string|null} id the project; `null` for the server's own, which an address names by naming none
 * @param {number|null} [pr] the pull request of that project the address names
 * @returns {string}
 */
export function addressOf({ pathname, search }, id, pr = null) {
  const params = new URLSearchParams(search);
  params.delete("project");
  params.delete("pr");
  if (id) params.set("project", id);
  if (pr !== null) params.set("pr", String(pr));
  // A word with no value is written as it was typed: `?dev`, not `?dev=`.
  const query = params.toString().replace(/=(?=&|$)/g, "");
  return `${pathname}${query ? `?${query}` : ""}`;
}

/**
 * A route of the server's with the project named in it, before anything else the route says. With no project
 * the route is as it was written.
 *
 * @param {string} route "/code", or "/code?path=…"
 * @param {string|null} id
 * @returns {string}
 */
export function routeFor(route, id) {
  if (id === null) return route;
  const at = route.indexOf("?");
  const [path, rest] = at === -1 ? [route, ""] : [route.slice(0, at), route.slice(at + 1)];
  return `${path}?project=${encodeURIComponent(id)}${rest ? `&${rest}` : ""}`;
}

/**
 * @param {object} [options]
 * @param {{pathname: string, search: string, assign: (address: string) => void}} [options.location] this
 *   page's address, and the way to another
 * @param {{state: unknown, replaceState: (state: unknown, title: string, address: string) => void}} [options.history]
 *   where the address is put right when the project it names is not there
 * @param {typeof globalThis.fetch} [options.fetch]
 * @param {(said: Listing) => void} [options.onChange] the server said which projects there are
 * @returns {{id: string|null, said: () => Listing|null, fetch: (route: string, init?: RequestInit) => Promise<Response>,
 *   body: <Fields extends object>(fields: Fields) => Fields, load: () => Promise<Listing|null>,
 *   open: (path: string) => Promise<Opened>, addressOf: (project: Project) => string,
 *   newAddress: () => string, go: (project: Project) => void}}
 *   `id` is the project the page's requests name, `null` for the server's own. `said` is what the server last
 *   said of its projects, `null` until it has. `fetch` asks the server a route that takes the project
 *   (`/code`, `/map`): on a page that names a project it first waits to hear that the server has it, and the
 *   request carries the page's mark. `body`
 *   is a request's body with the project in it. `load` asks the server which projects there are, once, and
 *   never rejects: it answers `null` when the server could not say. `open` has the server open a folder.
 *   `addressOf` is the address of a project's page, and `go` visits it
 */
export function createProject({ location = globalThis.location, history = globalThis.history, fetch = (...request) => globalThis.fetch(...request), onChange = () => {} } = {}) {
  /** The project named in the address, until the server says it is not there. */
  let id = idIn(location.search);
  /** Whether this is the page for something new, whose call is about no project yet. */
  let fresh = isNew(location.search);
  /** The project this page started at the person's go-ahead: the next call on the page is a making call on it. */
  let adopted = null;
  /** @type {Listing|null} */
  let said = null;
  /** The server's word on the project the address names, and the whole of what it says, each asked for once. */
  let checked = null;
  let asked = null;
  /** The pull request the address names, and whether the page has it opened: a session names only an opened one. */
  let pr = prIn(location.search);
  let opened = false;
  /** Whether the project the requests name is settled: at once on a page that names none. */
  let settled = id === null;

  /** What the server says to a page that names `named`; `null` when it could not say. */
  async function ask(named) {
    try {
      const response = await fetch(routeFor(PROJECTS, named), marked());
      return response.ok ? listingOf(await response.json()) : null;
    } catch {
      return null;
    }
  }

  /**
   * Hear from the server whether the project the address names is there. One that is not is let go: the page
   * shows the server's own, and its address says so. A server that could not say leaves the address's word.
   */
  function check() {
    checked ??= ask(id).then((answer) => {
      const gone = Boolean(answer?.missing) && id !== null;
      if (gone) {
        id = null;
        history.replaceState(history.state ?? null, "", addressOf(location, null));
      }
      settled = true;
      return answer && { ...answer, missing: gone, error: gone ? answer.error : "" };
    });
    return checked;
  }

  async function first() {
    const answer = await check();
    if (!answer) return null;
    // On a page that shows another project, the server's own is what it names to a request that names none.
    const home = id !== null && answer.open ? await ask(null) : null;
    said = { ...answer, own: home && home.current.id !== answer.current.id ? home.current : null };
    onChange(said);
    return said;
  }

  function load() {
    asked ??= first();
    return asked;
  }

  /** The server's own project, as far as the server has said: the one on a page whose address names none. */
  const ownId = () => said?.own?.id ?? (id === null ? said?.current.id : undefined);
  /** The address of a project's page. The server's own project is the one an address names by naming none. */
  const pageOf = (project) => addressOf(location, ownId() === project.id ? null : project.id);

  /** A request's body with the project in it. */
  function bodyOf(fields) {
    if (adopted) return fields.shows ? { ...fields, project: adopted.id, shows: { ...fields.shows, make: true } } : { ...fields, project: adopted.id };
    if (fresh) return { ...fields, project: PENDING };
    if (id === null) return fields;
    return said?.current.started && said.current.id === id && fields.shows ? { ...fields, project: id, shows: { ...fields.shows, make: true } } : { ...fields, project: id };
  }

  return {
    get id() {
      return id;
    },
    /** The pull request the page's address names, `null` for none. */
    get pr() {
      return pr;
    },
    /**
     * The page has a pull request of its project opened: its address names it from now on, without loading
     * again, and the session it asks for carries it.
     *
     * @param {number} number
     */
    withPr(number) {
      pr = number;
      opened = true;
      const params = new URLSearchParams(location.search);
      params.delete("pr");
      params.set("pr", String(number));
      const rest = params.toString().replace(/=(?=&|$)/g, "");
      history.replaceState(history.state ?? null, "", `${location.pathname}?${rest}`);
    },
    said: () => said,
    fetch(route, init) {
      // A request that names no project is sent as it was written.
      const send = () => (id === null ? fetch(route, init) : fetch(routeFor(route, id), marked(init)));
      if (settled) return send();
      // The rest of what the server says of its projects is asked for as well, and nothing waits for it.
      void load();
      return check().then(send);
    },
    // The page for something new asks for a call about the project that is not made yet: the server opens it a
    // making thread (`brain/make/`).
    // A call on a project this server started is a making call: it says so, and the server mints it as one.
    body: (fields) => {
      // A session names a pull request the page has opened, and nothing else.
      const sent = bodyOf(fields);
      return opened && !fresh && !adopted ? { ...sent, pr } : sent;
    },
    /**
     * The page for something new started its project at the person's go-ahead: its address names the project from
     * now on (a reload opens it as started), and the next call on the page is a making call on it. The requests of
     * the call that is on stay as they are: its thread is bound to the project already.
     *
     * @param {Project} started
     */
    adopt(started) {
      if (!fresh || !isProject(started)) return;
      fresh = false;
      adopted = projectOf({ ...started, started: true });
      const params = new URLSearchParams(location.search);
      params.delete("new");
      params.set("project", adopted.id);
      const rest = params.toString().replace(/=(?=&|$)/g, "");
      history.replaceState(history.state ?? null, "", `${location.pathname}?${rest}`);
    },
    load,
    async open(path) {
      let response;
      try {
        response = await fetch(PROJECTS, marked({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path }) }));
      } catch {
        return { ok: false, status: 0, code: "", error: "" };
      }
      const answer = await response.json().catch(() => null);
      if (response.ok && isProject(answer?.project)) return { ok: true, project: projectOf(answer.project) };
      const word = (value) => (typeof value === "string" ? value : "");
      return { ok: false, status: response.status, code: word(answer?.code), error: word(answer?.error) };
    },
    addressOf: pageOf,
    /** The address of the page for something new: this page's own, naming no project and saying `new`. */
    newAddress() {
      const params = new URLSearchParams(location.search);
      params.delete("project");
      params.delete("pr");
      params.delete("new");
      const rest = params.toString().replace(/=(?=&|$)/g, "");
      return `${location.pathname}?new${rest ? `&${rest}` : ""}`;
    },
    go: (project) => location.assign(pageOf(project)),
    /** Visits the page of this project's pull request `number`: one the server has opened. */
    goPr: (number) => location.assign(addressOf(location, id, number)),
  };
}
