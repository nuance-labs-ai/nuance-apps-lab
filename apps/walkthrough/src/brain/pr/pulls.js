/**
 * The pull requests this server has opened: the one owner of each, of the commits it is pinned to, and of what was
 * read of it. The routes, the page's Open button and the model's `open_pull_request` all open through `open`, and
 * read through the rest.
 *
 * Opening one reads it with gh, fetches its head and its base's tip into the store, works out its merge base, and
 * reads its change and GitHub's checks of its head; it is then pinned to that head. A head already pinned is not
 * fetched again. Each pin keeps the base it was read with, the project's folder in its repository as it was then,
 * and its change, so that what was shown of an earlier pin is read the same way after a newer one.
 *
 * Whether a project's pull requests can be opened (`ready`) is asked of settings, its remotes and what gh said as
 * the server started: it runs no gh and no network.
 */
import { ROOM_MIN, roomAt } from "../make/start.js";
import { commonDir, prefixOf } from "../workspace.js";
import { briefOf, cardOf } from "./brief.js";
import { changeOf, fileOf, notWalkedOf, pageOf } from "./change.js";
import { workspaceAt } from "./commit.js";
import { GhError } from "./gh.js";
import { topOf } from "./paths.js";
import { StoreError, createStore } from "./git.js";
import { repoOf } from "./repo.js";
import { SAID, checksOf, count, personOf } from "./words.js";

/** How often a pull request's head is asked for, at most. */
const MOVED_MS = 60_000;

/**
 * @typedef {{ok: true, repo: {owner: string, name: string}, upstream: boolean}
 *   | {ok: false, code: "off"|"no_root"|"not_github"|"no_gh"|"signed_out"|"unclear", why: string}} Ready
 * @typedef {{base: string, head: string, baseTip: string, prefix: string, map: object, change: import("./change.js").Change}} Pin
 *   `map` is the map its change was grouped by
 * @typedef {object} Opened
 * @property {number} number
 * @property {{owner: string, name: string}} repo
 * @property {{id: string, name: string}} project
 * @property {string} prefix the latest open's
 * @property {Pin} pin the latest open's
 * @property {Map<string, Pin>} pins every pin of this number, by its head
 * @property {{first: string, shown: string, bot: boolean}} author
 * @property {object} card
 * @property {import("./change.js").Change} change the latest open's
 * @property {object} view gh's fields, never sent anywhere
 */

/**
 * @param {object} options
 * @param {string|null} options.closed why pull requests are off (`root.js`'s `closedBy`), or `null`
 * @param {{ok: true, root: string}|{ok: false, why: string}|null} options.root `rootFrom`'s answer
 * @param {ReturnType<import("./gh.js").createGh>|null} options.gh
 * @param {{protocol: "https"|"file", base: string}} options.origin the store's one fetch
 * @param {string} options.home the person's real home, for gh alone
 * @param {{known: () => Promise<string[]>}} options.projects
 * @param {{log?: Function, error?: Function}} [options.log]
 * @param {() => number} [options.now]
 * @param {(path: string) => Promise<number>} [options.room]
 */
export async function createPulls({ closed, root: given, gh, origin, home, projects, log = console, now = Date.now, room = roomAt }) {
  /** Every folder no store may lie in: each known project, its repository's top, and its common git folder. */
  async function known() {
    const folders = [];
    for (const path of await projects.known()) {
      const prefix = await prefixOf(path);
      folders.push(path, topOf(path, prefix));
      const common = await commonDir(path);
      if (common) folders.push(common);
    }
    return [...new Set(folders)];
  }

  const made = closed === null && given?.ok && gh ? createStore({ root: given.root, origin, gh: gh.path, home, known, log }) : null;
  /** `PR_ROOT`, once it and gh's folder are made behind the store's guard; or why they are not. */
  let root = given;
  if (made) {
    try {
      await made.begin();
      await made.own();
    } catch (error) {
      // Whatever goes wrong here closes pull requests, with the startup line to say so: the server starts all the same.
      if (!(error instanceof StoreError)) {
        log?.error?.(`pr store: not made ready: ${error instanceof Error ? error.message : String(error)}`);
        root = { ok: false, why: "PR_ROOT could not be made ready" };
      } else {
        const inProject = error.detail === "the store would be inside a project";
        root = { ok: false, why: inProject ? "PR_ROOT is inside a project this server keeps" : "PR_ROOT is not a folder of its own" };
      }
    }
  }
  const store = root?.ok ? made : null;

  /** What gh said as the server started: who it reads as, or why it reads nothing. */
  let facts = null;
  if (closed === null && root?.ok && gh) {
    try {
      await gh.auth();
      facts = await gh.user();
    } catch (error) {
      facts = error instanceof GhError ? error : new GhError("unclear");
    }
  }
  const line = (() => {
    if (closed === null && root?.ok && facts?.login) return `Pull requests: reading through gh as ${facts.login}.`;
    if (closed !== null) return closed === "PRS is not on" ? null : `Pull requests: not read here: ${closed}.`;
    if (!root?.ok) return `Pull requests: not read here: ${root?.why}.`;
    if (!gh) return `Pull requests: not read here: ${SAID.noGh}`;
    return `Pull requests: not read here: ${facts.sentence}`;
  })();

  /** The common git folders of the known checkouts of `repo`, the opened project's first, each once. */
  async function borrowOf(project, repo) {
    const paths = [project.path, ...(await projects.known()).filter((path) => path !== project.path)];
    const found = [];
    for (const path of paths) {
      const named = await repoOf({ path });
      if (!named.ok || named.repo.owner !== repo.owner || named.repo.name !== repo.name) continue;
      const common = await commonDir(path);
      if (common && !found.includes(common)) found.push(common);
    }
    return found;
  }

  /** @type {Map<string, Opened>} by project id and number */
  const opened = new Map();
  /** The opens under way, by the same key: two opens of one pull request share one fetch. */
  const opening = new Map();
  /** When each pull request's head was last asked for, and what it said. */
  const asked = new Map();
  /** The workspaces of each pin and side. */
  const sides = new WeakMap();
  const keyOf = (project, number) => `${project.id}#${number}`;

  /** @returns {Promise<Ready>} */
  async function ready(project) {
    if (closed !== null) return { ok: false, code: "off", why: SAID.off };
    if (!root?.ok) return { ok: false, code: "no_root", why: `${root?.why}.` };
    const repo = await repoOf(project);
    if (!repo.ok) return repo;
    if (!gh || facts?.code === "no_gh") return { ok: false, code: "no_gh", why: SAID.noGh };
    if (facts?.code === "signed_out") return { ok: false, code: "signed_out", why: SAID.notSignedIn };
    if (facts instanceof GhError) return { ok: false, code: "unclear", why: facts.sentence };
    return repo;
  }

  const failed = (status, code, why) => ({ ok: false, status, code, why });

  /** Read a pull request whole and pin it. */
  async function read(project, number, repo) {
    const view = await gh.view(repo, number);
    const prefix = await prefixOf(project.path);
    if (prefix === null) throw new StoreError("git gives no prefix for the project");
    const key = keyOf(project, number);
    const earlier = opened.get(key);
    const handle = store.of(repo);
    await store.begin();
    const fetch = async () => {
      if ((await room(root.root)) < ROOM_MIN) throw new StoreError("no room", "room");
      await handle.prepare(await borrowOf(project, repo));
      await handle.fetch(number, view.baseRefOid);
    };
    // A head already pinned, with the base GitHub names now, is read from its pin: the refs name only the last fetch.
    const map = (await project.maps.standing()).map;
    const kept = earlier?.pins.get(view.headRefOid);
    const known = kept && kept.baseTip === view.baseRefOid && (await handle.has(kept.head)) && (await handle.has(kept.base)) ? kept : null;
    const held = known && known.prefix === prefix && known.map === map ? known : null;
    let fetched = false;
    if (!known) {
      await fetch();
      fetched = true;
    }
    /** The pin's commits, from the refs just fetched or from a pin already held, and the change between them. */
    const attempt = async () => {
      const head = known?.head ?? (await handle.commit(number, "head"));
      const tip = known?.baseTip ?? (await handle.commit(number, "base-tip"));
      if (!head || !tip) throw new StoreError("the fetched refs are not there");
      const base = known?.base ?? (await handle.mergeBase(tip, head));
      if (!base) throw new StoreError("no merge base");
      const change = await changeOf({ store: handle, base, head, map, prefix, name: project.name });
      return { head, tip, base, change };
    };
    let pinned;
    if (held) pinned = { head: held.head, tip: held.baseTip, base: held.base, change: held.change };
    else {
      try {
        pinned = await attempt();
      } catch (error) {
        // An object the store borrowed may have gone from the checkout: it is fetched again, once.
        if (!(error instanceof StoreError) || fetched || known) throw error;
        await fetch();
        pinned = await attempt();
      }
    }
    const { head, tip, base, change } = pinned;
    // The card waits for GitHub's checks alone; its list of files is only counted in the log, when it comes.
    const checks = Promise.all([gh.runs(repo, head), gh.statuses(repo, head)]);
    if (!held) {
      gh.files(repo, number).then(
        (files) => files.length !== change.totals.files && log?.log?.(`pr ${number}: GitHub lists ${count(files.length, "file")}, the change read here has ${change.totals.files}`),
        (error) => log?.log?.(`pr ${number}: GitHub's list of files was not read: ${error instanceof GhError ? error.code : "unclear"}`),
      );
    }
    const [runs, statuses] = await checks;
    const pin = held ?? { base, head, baseTip: tip, prefix, map, change };
    const card = cardOf({ number, view, change, checks: checksOf(runs, statuses), pin, project: project.name, now: now() });
    const pins = earlier?.pins ?? new Map();
    pins.set(head, pin);
    const { first, shown, bot } = personOf(view.author);
    /** @type {Opened} */
    const one = { number, repo, project: { id: project.id, name: project.name }, prefix, pin, pins, author: { first, shown, bot }, card, change, view };
    opened.set(key, one);
    asked.delete(key);
    return one;
  }

  return {
    closed,
    line,
    ready,
    /**
     * Open a pull request of a project: the one way it is opened, by the page or by the model.
     *
     * @returns {Promise<{ok: true, opened: Opened}|{ok: false, status: number, code: string, why: string}>}
     */
    async open(project, number) {
      const said = await ready(project);
      if (!said.ok) return failed(said.code === "off" ? 404 : 409, said.code, said.why);
      const key = keyOf(project, number);
      if (!opening.has(key)) {
        const under = read(project, number, said.repo).finally(() => opening.delete(key));
        opening.set(key, under);
      }
      try {
        return { ok: true, opened: await opening.get(key) };
      } catch (error) {
        if (error instanceof GhError) return failed(502, error.code, error.sentence);
        if (error instanceof StoreError && error.code === "room") return failed(507, "room", SAID.room);
        log?.error?.(`pr ${number} could not be read: ${error instanceof StoreError ? error.detail : error instanceof Error ? error.message : String(error)}`);
        return failed(502, "store", SAID.store);
      }
    },
    /** @returns {Opened|null} the pull request as this process opened it last */
    opened: (project, number) => opened.get(keyOf(project, number)) ?? null,
    /** Whether the pull request's head has moved since it was pinned: gh is asked at most once a minute. */
    async moved(project, number) {
      const one = opened.get(keyOf(project, number));
      if (!one) return false;
      const key = keyOf(project, number);
      const last = asked.get(key);
      if (last && now() - last.at < MOVED_MS) return last.moved;
      // Kept before gh answers: asks that come meanwhile share this one.
      const moved = gh.head(one.repo, number).then(
        (head) => head !== one.pin.head,
        (error) => {
          log?.log?.(`pr ${number}: its head was not read: ${error instanceof GhError ? error.code : "unclear"}`);
          return false;
        },
      );
      asked.set(key, { at: now(), moved });
      return moved;
    },
    /**
     * One side of a pin as a workspace: Before is its merge base, Now its head; `head` names an earlier pin.
     *
     * @returns {import("./commit.js").At|null} `null` for a head that is no pin of this pull request
     */
    at(one, side, head) {
      const pin = one.pins.get(head ?? one.pin.head);
      if (!pin) return null;
      const kept = sides.get(pin) ?? {};
      sides.set(pin, kept);
      if (!kept[side]) {
        const handle = store.of(one.repo);
        kept[side] = workspaceAt({ git: handle.reader(), grep: handle.grep, commit: side === "before" ? pin.base : pin.head, change: pin.change, prefix: pin.prefix, name: one.project.name });
      }
      return kept[side];
    },
    page: (one, page) => pageOf(one.change, { number: one.number, head: one.pin.head }, page),
    file: (one, path) => fileOf(one.change, path),
    notWalked: (one, walked) => notWalkedOf(one.change, walked),
    brief: (one) => briefOf({ number: one.number, view: one.view, change: one.change, card: one.card, now: now() }),
  };
}

/**
 * Whether a thread is one of pull requests, and the one open on its page as it starts: only for this computer's
 * page, on a project whose pull requests are ready.
 *
 * @param {{ready: Ready, local: boolean, pr: unknown, opened: (number: number) => boolean}} options
 * @returns {{repo: {owner: string, name: string}, start: number|null}|null}
 */
export function threadPulls({ ready, local, pr, opened }) {
  if (!ready?.ok || !local) return null;
  const start = Number.isInteger(pr) && pr >= 1 && pr <= 9_999_999 && opened(pr) ? pr : null;
  return { repo: ready.repo, start };
}
