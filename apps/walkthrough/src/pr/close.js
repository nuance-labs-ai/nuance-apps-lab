/**
 * The last stop of a walk of a pull request's change, always of one kind:
 * what its description says next to what the change does, each claim found
 * in the change or not (a claim not found is her partner's reading, and says
 * so); what nothing tested; and Not walked, counted, each group opening to
 * the names of its files, the files outside the project's folder last under
 * their own heading.
 *
 * The claims are the model's reading; what was not tested and what was not
 * walked are the server's counts. Everything is drawn as text.
 */
import { count } from "../names.js";
import { PR, walkedHeading } from "./words.js";

const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/**
 * Not walked's groups as the card lists them: the server's order, the outside entry last whatever it gave,
 * each with its heading, its count and the names of its files (from the repository's top for the outside
 * ones).
 *
 * @param {{groups: {kind: string, note?: string, name: string, count: number, paths: string[], shown?: string[]}[]}} notWalked
 * @returns {{heading: string, count: number, names: string[], outside: boolean}[]}
 */
export function walkedOf(notWalked) {
  const groups = [...notWalked.groups.filter((group) => group.kind !== "outside"), ...notWalked.groups.filter((group) => group.kind === "outside")];
  return groups.map((group) => ({
    heading: walkedHeading(group),
    count: group.count,
    names: group.kind === "outside" && Array.isArray(group.shown) ? group.shown : group.paths,
    outside: group.kind === "outside",
  }));
}

/**
 * The last stop's card.
 *
 * @param {{claims: {text: string, found: boolean}[], untested?: {name: string, files: number}[],
 *   notWalked?: {left: number, groups: object[]}}} stop
 * @returns {HTMLElement}
 */
export function drawClose(stop) {
  const node = make("section", "pr-close");
  node.append(make("p", "label pr-close-title", PR.says));

  const claims = make("div", "pr-claims");
  for (const [found, heading] of [[true, PR.found], [false, PR.notFound]]) {
    const mine = stop.claims.filter((claim) => claim.found === found);
    if (mine.length === 0) continue;
    const column = make("div", `pr-claims-side${found ? "" : " pr-claims-not"}`);
    const list = make("ul", "pr-claim-list");
    for (const claim of mine) {
      const item = make("li", "pr-claim");
      item.append(make("span", "", claim.text));
      // What was not found is her partner's reading of the change, not a fact.
      if (!found) item.append(make("span", "pill pr-reading", PR.reading));
      list.append(item);
    }
    column.append(make("p", "label", heading), list);
    claims.append(column);
  }
  node.append(claims);

  const untested = stop.untested ?? [];
  if (untested.length > 0) {
    const block = make("div", "pr-untested");
    const list = make("ul", "pr-untested-list");
    for (const group of untested) list.append(make("li", "", `${group.name} · ${count(group.files, "file")}`));
    block.append(make("p", "label", PR.untested), list);
    node.append(block);
  }

  if (stop.notWalked) {
    const block = make("div", "pr-walked");
    block.append(make("p", "label pr-walked-title", PR.notWalked(stop.notWalked.left)));
    for (const group of walkedOf(stop.notWalked)) {
      // Each group opens to its names.
      const fold = make("details", `pr-walked-group${group.outside ? " pr-walked-outside" : ""}`);
      const summary = make("summary", "pr-walked-head");
      summary.append(make("span", "pr-walked-name", group.heading), make("span", "count", group.count.toLocaleString("en-US")));
      const names = make("ul", "pr-walked-names mono");
      for (const name of group.names) names.append(make("li", "", name));
      fold.append(summary, names);
      block.append(fold);
    }
    node.append(block);
  }
  return node;
}
