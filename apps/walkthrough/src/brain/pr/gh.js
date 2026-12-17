/**
 * GitHub, read through the person's own `gh`: the rows of one fixed table and nothing else, each a read.
 *
 * Every argument list is formed by a row of `TABLE` from values checked here, and gh is started by its whole path,
 * never by a shell, in its own empty folder, with an environment made for it: the person's real home, since gh
 * finds the sign-in only there, and nothing of the server's keys. One call at a time for a repository. The server's
 * log gets each argument list, and never what gh printed: gh's words are matched to one fixed sentence and dropped.
 *
 * Git's credential helper, `auth git-credential`, is no row here: git alone starts it, as the store's fetch's helper
 * (`git.js`), so the server never holds the token.
 */
import { execFile } from "node:child_process";

import { SHAPES, isRepo } from "./repo.js";
import { SAID } from "./words.js";

/** The fields one pull request is read with. Its files are read from the store, never from here. */
export const VIEW = [
  "number", "title", "author", "isDraft", "isCrossRepository", "baseRefName", "baseRefOid", "headRefName", "headRefOid",
  "changedFiles", "additions", "deletions", "closingIssuesReferences", "mergeable", "mergeStateStatus", "reviewDecision",
  "latestReviews", "reviewRequests", "maintainerCanModify", "body", "updatedAt",
].join(",");

/**
 * @typedef {{owner: string, name: string}} Repo
 * @typedef {{repo?: Repo, number?: number, sha?: string}} Values what a row is formed from, each checked first
 * @typedef {{argv: (values: Values) => string[], timeout: number}} Row
 */

const slug = ({ owner, name }) => `${owner}/${name}`;

/** @type {Readonly<Record<string, Row>>} every argument list gh is ever given */
export const TABLE = Object.freeze({
  auth: { argv: () => ["auth", "status", "--hostname", "github.com"], timeout: 20_000 },
  user: { argv: () => ["api", "user"], timeout: 20_000 },
  view: { argv: ({ repo, number }) => ["pr", "view", String(number), "-R", slug(repo), "--json", VIEW], timeout: 20_000 },
  head: { argv: ({ repo, number }) => ["pr", "view", String(number), "-R", slug(repo), "--json", "headRefOid"], timeout: 20_000 },
  files: { argv: ({ repo, number }) => ["api", "--paginate", "--slurp", `repos/${slug(repo)}/pulls/${number}/files?per_page=100`], timeout: 60_000 },
  runs: { argv: ({ repo, sha }) => ["api", "--paginate", "--slurp", `repos/${slug(repo)}/commits/${sha}/check-runs?per_page=100`], timeout: 60_000 },
  statuses: { argv: ({ repo, sha }) => ["api", `repos/${slug(repo)}/commits/${sha}/status`], timeout: 20_000 },
});

/** The most gh may print for one call. */
const OUT_MAX = 8_000_000;

/** What each code is said with. */
const SENTENCES = Object.freeze({
  no_gh: SAID.noGh,
  too_long: SAID.tooLong,
  signed_out: SAID.notSignedIn,
  slow_down: SAID.slowDown,
  unknown_pr: SAID.unknownPr,
  not_shown: SAID.notShown,
  unclear: SAID.unclear,
});

/** gh did not answer: `code` says why, and `sentence` is the fixed sentence anyone may be given. */
export class GhError extends Error {
  /** @param {keyof typeof SENTENCES} code */
  constructor(code) {
    super(SENTENCES[code]);
    this.name = "GhError";
    this.code = code;
    this.sentence = SENTENCES[code];
  }
}

/** Why a run failed, from what killed it, its exit code and what it printed on its error stream. */
function failureOf(error, stderr) {
  if (error.code === "ENOENT" || error.code === "EACCES") return "no_gh";
  if (error.killed) return "too_long";
  const said = String(stderr ?? "");
  if (error.code === 4 || /not logged in|gh auth login|HTTP 401|authentication required/i.test(said)) return "signed_out";
  if (/rate limit|HTTP 429/i.test(said)) return "slow_down";
  if (/Could not resolve to a PullRequest|no pull requests? found|pulls\/\d+.*HTTP 404|HTTP 404.*pulls\/\d+/i.test(said)) return "unknown_pr";
  if (/Could not resolve to a Repository|HTTP 404/i.test(said)) return "not_shown";
  return "unclear";
}

/** Whether the values a row is formed from are what they say. */
function checked({ repo, number, sha }) {
  if (repo !== undefined && !isRepo(repo)) return false;
  if (number !== undefined && !SHAPES.number.test(String(number))) return false;
  return sha === undefined || SHAPES.sha.test(String(sha));
}

/**
 * @param {object} options
 * @param {string} options.path gh's whole path, as `findGh` found it
 * @param {string} options.home the person's real home folder: gh finds the sign-in only there
 * @param {string} options.cwd gh's own empty folder (`PR_ROOT/gh`)
 * @param {{log?: Function}} [options.log]
 * @param {typeof execFile} [options.exec]
 */
export function createGh({ path, home, cwd, log = console, exec = execFile }) {
  const env = {
    PATH: process.env.PATH ?? "/usr/bin:/bin",
    HOME: home,
    GH_PROMPT_DISABLED: "1",
    GH_NO_UPDATE_NOTIFIER: "1",
    GH_NO_EXTENSION_UPDATE_NOTIFIER: "1",
    GH_PAGER: "cat",
    NO_COLOR: "1",
  };
  /** The last call of each chain: one for each repository, and one for the sign-in. */
  const chains = new Map();

  /** One run of one row: what gh printed, as JSON; or a `GhError`. */
  function once(name, values) {
    const row = TABLE[name];
    if (!checked(values)) return Promise.reject(new GhError("unclear"));
    const argv = row.argv(values);
    log?.log?.(`pr gh: ${argv.join(" ")}`);
    return new Promise((resolve, reject) => {
      exec(path, argv, { cwd, env, timeout: row.timeout, maxBuffer: OUT_MAX, killSignal: "SIGKILL", encoding: "utf8" }, (error, stdout, stderr) => {
        const fail = (code) => {
          log?.log?.(`pr gh failed: ${name} exit ${error?.signal ?? error?.code ?? 0} → ${code}`);
          reject(new GhError(code));
        };
        if (error) return fail(failureOf(error, stderr));
        const text = String(stdout ?? "");
        if (name === "auth") return resolve(null);
        try {
          resolve(JSON.parse(text));
        } catch {
          fail("unclear");
        }
      });
    });
  }

  /** Run a row after the last call of its chain, whether that one answered or not. */
  function queued(chain, name, values) {
    const last = chains.get(chain) ?? Promise.resolve();
    const next = last.then(() => once(name, values));
    const settled = next.catch(() => {});
    chains.set(chain, settled);
    settled.then(() => chains.get(chain) === settled && chains.delete(chain));
    return next;
  }

  const ofRepo = (name, values) => queued(slug(values.repo ?? {}), name, values);
  /** An answer that should be a list, or `unclear`. */
  const list = (value) => (Array.isArray(value) ? value : Promise.reject(new GhError("unclear")));

  return {
    path,
    /** Whether gh is signed in to github.com. */
    auth: () => queued("", "auth", {}).then(() => undefined),
    /** @returns {Promise<{login: string}>} the account gh reads as */
    user: () =>
      queued("", "user", {}).then((user) => (typeof user?.login === "string" ? { login: user.login } : Promise.reject(new GhError("unclear")))),
    /** @returns {Promise<object>} one pull request's fields (`VIEW`) */
    view: (repo, number) => ofRepo("view", { repo, number }).then((view) => (view && typeof view === "object" ? view : Promise.reject(new GhError("unclear")))),
    /** @returns {Promise<string>} the commit the pull request's branch is at now */
    head: (repo, number) => ofRepo("head", { repo, number }).then((view) => (SHAPES.sha.test(String(view?.headRefOid)) ? view.headRefOid : Promise.reject(new GhError("unclear")))),
    /** @returns {Promise<object[]>} GitHub's list of the pull request's files, every page */
    files: (repo, number) => ofRepo("files", { repo, number }).then(list).then((pages) => pages.flat()),
    /** @returns {Promise<object[]>} the check runs of a commit, every page */
    runs: (repo, sha) =>
      ofRepo("runs", { repo, sha })
        .then(list)
        .then((pages) => pages.flatMap((page) => (Array.isArray(page?.check_runs) ? page.check_runs : []))),
    /** @returns {Promise<{state: string, total_count: number, statuses: object[]}>} the statuses of a commit */
    statuses: (repo, sha) => ofRepo("statuses", { repo, sha }),
  };
}
