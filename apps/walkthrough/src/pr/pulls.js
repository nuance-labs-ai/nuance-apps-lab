/**
 * The page's side of the server's pull-request routes (`PLAN-1A.md` 1.2):
 * whether pull requests are ready for the project, opening one, its card
 * again and whether its head moved, its index a page at a time, a file's
 * hunks, and its code at Before or Now.
 *
 * Every request carries the page's own mark, the server's own project's
 * included: the server answers pull requests to this computer's page alone.
 * Every answer is read through a parser that checks its shape, and an answer
 * of another shape is no answer: the page draws nothing of it.
 *
 * It keeps nothing.
 */
import { PAGE_MARK } from "../brain/local.js";
import { isNumber } from "./number.js";

const isText = (value) => typeof value === "string";
const isCount = (value) => Number.isInteger(value) && value >= 0;
const isFlag = (value) => typeof value === "boolean";
const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const SIDES = ["before", "now"];
const KINDS = ["new", "changed", "moved", "gone"];
const NOTES = ["lock", "binary", "large", "secret", "generated"];

/** Whether an outside thing carries its path from the repository's top, and an inside one carries none. */
const placed = (one) => (one.outside === true ? isText(one.shown) : one.outside === undefined && one.shown === undefined);

const isGroup = (group) =>
  isObject(group) && isText(group.id) && isText(group.name) && isCount(group.files) && isCount(group.in) && isCount(group.out) && isCount(group.unread) && (group.outside === undefined || group.outside === true);

const isRow = (row) =>
  isObject(row) &&
  isText(row.path) &&
  KINDS.includes(row.kind) &&
  isCount(row.in) &&
  isCount(row.out) &&
  isText(row.group) &&
  (row.part === null || isText(row.part)) &&
  isCount(row.hunks) &&
  (row.from === undefined || isText(row.from)) &&
  (row.fromShown === undefined || isText(row.fromShown)) &&
  (row.note === undefined || NOTES.includes(row.note)) &&
  placed(row) &&
  // A file outside the project's folder has no part of the map.
  (row.outside !== true || row.part === null);

const isSide = (side) => isObject(side) && isCount(side.start) && isCount(side.count);
const isHunk = (hunk) => isObject(hunk) && isCount(hunk.n) && isSide(hunk.old) && isSide(hunk.now) && Array.isArray(hunk.out) && hunk.out.every(isText) && Array.isArray(hunk.in) && hunk.in.every(isText);

const isChecks = (checks) => isObject(checks) && ["passed", "failed", "running", "skipped", "cancelled", "total"].every((key) => isCount(checks[key])) && isText(checks.line);

/**
 * A card as the server sends it (1.3), or `null` for one of another shape.
 *
 * @param {unknown} card
 * @returns {object|null}
 */
export function cardOf(card) {
  const ok =
    isObject(card) &&
    isNumber(card.number) &&
    isText(card.title) &&
    isObject(card.author) &&
    isText(card.author.shown) &&
    isText(card.author.first) &&
    isFlag(card.author.bot) &&
    isFlag(card.draft) &&
    isFlag(card.fork) &&
    isObject(card.base) &&
    isText(card.base.branch) &&
    isObject(card.head) &&
    isText(card.head.branch) &&
    isText(card.head.short) &&
    isObject(card.pin) &&
    isText(card.pin.base) &&
    isText(card.pin.head) &&
    isText(card.project) &&
    isCount(card.files) &&
    isCount(card.additions) &&
    isCount(card.deletions) &&
    isCount(card.outside) &&
    card.outside <= card.files &&
    isObject(card.kinds) &&
    KINDS.every((kind) => isCount(card.kinds[kind])) &&
    ["part", "folder"].includes(card.grouping) &&
    Array.isArray(card.groups) &&
    card.groups.every(isGroup) &&
    isObject(card.unread) &&
    NOTES.every((note) => isCount(card.unread[note])) &&
    isChecks(card.checks) &&
    isObject(card.review) &&
    isText(card.review.line) &&
    isCount(card.review.count) &&
    isObject(card.merges) &&
    isText(card.merges.line) &&
    Array.isArray(card.closes) &&
    card.closes.every(isText) &&
    isText(card.body) &&
    isText(card.updated);
  return ok ? card : null;
}

/**
 * A page of the change's index (1.4), or `null`.
 *
 * @param {unknown} page
 */
export function indexOf(page) {
  const ok =
    isObject(page) &&
    isNumber(page.number) &&
    isText(page.head) &&
    isCount(page.files) &&
    isCount(page.outside) &&
    isCount(page.page) &&
    isCount(page.pages) &&
    ["part", "folder"].includes(page.grouping) &&
    Array.isArray(page.groups) &&
    page.groups.every(isGroup) &&
    Array.isArray(page.rows) &&
    page.rows.every(isRow);
  return ok ? page : null;
}

/**
 * A file's hunks (1.4), or `null`.
 *
 * @param {unknown} file
 */
export function hunksOf(file) {
  const ok =
    isObject(file) &&
    isText(file.path) &&
    KINDS.includes(file.kind) &&
    (file.from === undefined || isText(file.from)) &&
    (file.note === undefined || NOTES.includes(file.note)) &&
    placed(file) &&
    Array.isArray(file.hunks) &&
    file.hunks.every(isHunk);
  return ok ? file : null;
}

/**
 * The code of one side of a pull request as `GET /code` with `pr` lists it (1.2), or `null`.
 *
 * @param {unknown} listed
 */
export function listingOf(listed) {
  const isListed = (one) => isObject(one) && isText(one.path) && isCount(one.bytes);
  const ok =
    isObject(listed) &&
    isText(listed.name) &&
    isNumber(listed.pr) &&
    SIDES.includes(listed.at) &&
    isText(listed.head) &&
    Array.isArray(listed.files) &&
    listed.files.every(isListed) &&
    Array.isArray(listed.outside) &&
    listed.outside.every((one) => isListed(one) && isText(one.shown));
  return ok ? listed : null;
}

/**
 * What the server says of whether pull requests are ready for the project: `null` when it says nothing the
 * page shows, which is the answer of a server with pull requests off (and of one that could not be reached).
 *
 * @param {number} status
 * @param {unknown} answer
 * @returns {{ready: true, upstream: boolean} | {ready: false, code: string, why: string} | null}
 */
export function readyOf(status, answer) {
  if (status !== 200 || !isObject(answer)) return null;
  if (answer.ready === true && isFlag(answer.upstream)) return { ready: true, upstream: answer.upstream };
  if (answer.ready === false && isText(answer.code) && isText(answer.why) && answer.code !== "off") return { ready: false, code: answer.code, why: answer.why };
  return null;
}

/**
 * @typedef {{ok: false, status: number, code: string, why: string}} Refused a route's refusal: its status (0
 *   when the server was not reached), its code and its fixed sentence, each empty when it gave none
 */

/**
 * @param {object} [options]
 * @param {typeof globalThis.fetch} [options.fetch]
 * @param {(route: string) => string} [options.route] a route with the page's project named in it (`project.js`'s
 *   `routeFor`): as it was written for the server's own
 * @param {() => string|null} [options.project] the project the page is for, as the body of an opening names it;
 *   `null` for the server's own
 */
export function createPulls({ fetch = (...request) => globalThis.fetch(...request), route: routed = (route) => route, project = () => null } = {}) {
  const marked = (init = {}) => ({ ...init, headers: { ...init.headers, [PAGE_MARK.name]: PAGE_MARK.value } });

  /** Asks a route; answers its status and body, or status 0 when the server was not reached. */
  async function ask(route, init) {
    try {
      const response = await fetch(routed(route), marked(init));
      return { status: response.status, body: await response.json().catch(() => null) };
    } catch {
      return { status: 0, body: null };
    }
  }

  /**
   * Whether the server reads pull requests for this project, and whether it was reached at all: an answer of `null`
   * from a server not reached may be asked again.
   *
   * @returns {Promise<{reached: boolean, ready: ReturnType<typeof readyOf>}>}
   */
  async function asked() {
    const { status, body } = await ask("/prs/ready");
    return { reached: status !== 0, ready: readyOf(status, body) };
  }

  /** A refusal as the server worded it. */
  const refused = ({ status, body }) => ({ ok: false, status, code: isText(body?.code) ? body.code : "", why: isText(body?.error) ? body.error : "" });

  /** An answer through its parser: the parsed thing, or a refusal (one of another shape is a refusal with no words). */
  const through = (answer, parse, pick = (body) => body) => {
    if (answer.status !== 200) return refused(answer);
    const value = parse(pick(answer.body));
    return value ? { ok: true, value } : { ok: false, status: answer.status, code: "", why: "" };
  };

  const query = (fields) =>
    Object.entries(fields)
      .filter(([, value]) => value !== undefined && value !== null)
      .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
      .join("&");

  return {
    /** Whether the server reads pull requests for this project: `null` when the page shows nothing of them. */
    ready: async () => (await asked()).ready,
    asked,
    /**
     * Opens a pull request: the server fetches its change and answers its card.
     *
     * @param {number} number
     * @returns {Promise<{ok: true, card: object} | Refused>}
     */
    async open(number) {
      const answer = await ask("/prs/open", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ project: project(), number: Number(number) }) });
      const read = through(answer, cardOf, (body) => body?.card);
      return read.ok ? { ok: true, card: read.value } : read;
    },
    /**
     * A pull request's card again, when the server has it open, and whether GitHub's head moved since.
     *
     * @param {number} number
     * @returns {Promise<{ok: true, open: false} | {ok: true, open: true, card: object, moved: boolean} | Refused>}
     */
    async card(number) {
      const answer = await ask(`/pr?${query({ pr: number })}`);
      if (answer.status !== 200) return refused(answer);
      if (answer.body?.open === false) return { ok: true, open: false };
      const card = answer.body?.open === true && isFlag(answer.body.moved) ? cardOf(answer.body.card) : null;
      return card ? { ok: true, open: true, card, moved: answer.body.moved } : { ok: false, status: 200, code: "", why: "" };
    },
    /** A page of the change's index, from 1. */
    async page(number, page = 1) {
      const read = through(await ask(`/pr/change?${query({ pr: number, page })}`), indexOf);
      return read.ok ? { ok: true, page: read.value } : read;
    },
    /** A file's hunks, by a row's `path` (one outside the project's folder climbs with `../`). */
    async file(number, path) {
      const read = through(await ask(`/pr/change?${query({ pr: number, path })}`), hunksOf);
      return read.ok ? { ok: true, file: read.value } : read;
    },
    /**
     * A side's code at a pinned head: its listing with no `path`, a file's text with one.
     *
     * @param {number} number
     * @param {string|null} head the pin a walk's stops were made on; `null` for the current one
     * @param {"before"|"now"} side
     * @param {string} [path]
     */
    async read(number, head, side, path) {
      const answer = await ask(`/code?${query({ pr: number, at: side, head, path })}`);
      if (path === undefined) {
        const read = through(answer, listingOf);
        return read.ok ? { ok: true, listing: read.value } : read;
      }
      if (answer.status === 200 && isText(answer.body?.text)) return { ok: true, text: answer.body.text };
      return answer.status === 200 ? { ok: false, status: 200, code: "", why: "" } : refused(answer);
    },
  };
}
