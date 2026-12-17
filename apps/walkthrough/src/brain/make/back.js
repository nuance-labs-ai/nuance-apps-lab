/**
 * What a going back the person asked for is, on the history as it stands:
 * which step's files the new step has, which step was last, and its title,
 * written so that a person reading the project's history in a terminal
 * understands it. Or why there is none, as a refusal the page shows.
 *
 * Nothing is thrown away: every going back is a new step.
 *
 * - undo: the files of the last step's parent. A going back can be undone
 *   too: undoing "Undid: X" brings X back, undoing "Brought back: X" takes it
 *   back again. The first step, "Started", has nothing before it; a commit
 *   made outside the server is not undone by "undo".
 * - bring: straight after an undo or a going back to a step, the files of
 *   the step that was last before it.
 * - to n: the files of step `n`, any step of the server's but the one the
 *   project is at, titled by the step those files are from (a going back
 *   named by the step it went to).
 *
 * Pure: the steps and the history in, the way back out. Its owner is the
 * project's bench (`change.js`), which makes the step.
 */

/** The ways back a request may ask for: `undo`, `bring`, or a step's number. */
export const WAYS = Object.freeze(["undo", "bring"]);

/** Each refusal of a going back, as the page shows it. */
export const REFUSED = Object.freeze({
  busy: { status: 409, error: "Something is being built or changed now. Stop it first, or let it finish." },
  nothing_before: { status: 409, error: "There is nothing before the start to go back to." },
  no_bring: { status: 409, error: "There is nothing to bring back: that comes straight after going back." },
  outside: { status: 409, error: "The last step was made outside Walkthrough. Go back to a step by its number." },
  at_step: { status: 409, error: "The project is at that step already." },
  unkept: { status: 409, error: "A file saved by hand here is not text, so it can't be kept as a step. Move it out of the project or save it as text, then go back." },
  no_step: { status: 404, error: "There is no such step." },
  failed: { status: 500, error: "Couldn't go back. What was put back is kept as a step before the next change." },
});

/** The title of a going back, from what it does and what it does it to. */
export const titleOf = (how, what) => (how === "undo" ? `Undid: ${what}` : how === "bring" ? `Brought back: ${what}` : `Went back to: ${what}`);

/**
 * @typedef {object} Way a going back, before it is made
 * @property {"undo"|"bring"|"to"} how what it does for the person: takes back, brings back, goes to a step
 * @property {string} commit the commit whose files the new step has
 * @property {number|null} to that commit's step, `null` for a commit the server did not make
 * @property {string} what what it takes back, brings back or goes to, as its title names it
 * @property {string} title
 */

/**
 * Whether `back` is a way back a request may ask for.
 *
 * @param {unknown} back
 */
export const isWay = (back) => WAYS.includes(back) || (Number.isInteger(back) && back > 0 && back < 1_000_000);

/**
 * The way back `back` asks for, on the history as it is.
 *
 * @param {"undo"|"bring"|number} back
 * @param {import("./steps.js").Step[]} steps the server's steps, the first first
 * @param {{commit: string}[]} logged the history from HEAD, the last first (`git.log()`)
 * @returns {{ok: true, way: Way}|{ok: false, code: keyof typeof REFUSED}}
 */
export function wayBack(back, steps, logged) {
  const no = (code) => ({ ok: false, code });
  const byCommit = (commit) => steps.find((step) => step.commit === commit) ?? null;
  const head = logged[0];
  const last = head ? byCommit(head.commit) : null;
  const way = (how, commit, what) => ({ ok: true, way: { how, commit, to: byCommit(commit)?.n ?? null, what, title: titleOf(how, what) } });
  if (back === "undo") {
    if (!last) return no("outside");
    if (last.kind === "started" || !logged[1]) return no("nothing_before");
    // A going back undone is the other way round: what it took back comes back, what it brought back goes again.
    if (last.kind === "back" && last.back?.how === "undo") return way("bring", logged[1].commit, last.back.what);
    if (last.kind === "back" && last.back?.how === "bring") return way("undo", logged[1].commit, last.back.what);
    return way("undo", logged[1].commit, last.title);
  }
  if (back === "bring") {
    if (!last || last.kind !== "back" || last.back?.how === "bring") return no("no_bring");
    const from = steps.find((step) => step.n === last.back?.from);
    if (!from || !logged.some((one) => one.commit === from.commit)) return no("no_bring");
    return way("bring", from.commit, last.back.how === "undo" ? last.back.what : from.title);
  }
  const step = steps.find((one) => one.n === back);
  if (!step || !logged.some((one) => one.commit === step.commit)) return no("no_step");
  if (head && step.commit === head.commit) return no("at_step");
  return way("to", step.commit, sourceOf(step, steps).title);
}

/**
 * The step whose files `step` has: itself, or, for a going back, the step it went to, followed through every going
 * back between. A title names that step, so goings back do not nest in the history's lines.
 *
 * @param {import("./steps.js").Step} step
 * @param {import("./steps.js").Step[]} steps
 */
function sourceOf(step, steps) {
  let at = step;
  for (let hops = 0; at.kind === "back" && Number.isInteger(at.back?.to) && hops < steps.length; hops += 1) {
    const next = steps.find((one) => one.n === at.back.to);
    if (!next) break;
    at = next;
  }
  return at;
}
