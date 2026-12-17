/**
 * The pull request's card on the board: what it is, who made it, how big it
 * is, what GitHub's checks say at a glance, its review and whether it merges,
 * what it closes, and its description in its author's words. In its place,
 * "Fetching the change" while the server reads it, and, on an address that
 * names one not opened here, its number with a button that opens it.
 *
 * Everything other people wrote is drawn as text: no markup of theirs is
 * read, and no image of theirs is loaded. The name is GitHub's, as its page
 * shows it, or the login where there is none: this is the person's own
 * screen.
 *
 * The card's heading is the button that folds it to its first line and opens
 * it again, so that it takes little of the board while the map and the code
 * are looked at.
 */
import { PR, branchLine, sentence, sizeLine } from "./words.js";

/**
 * @typedef {object} Shown what the card's place shows
 * @property {number|null} number the pull request; `null` for none, and the place is hidden
 * @property {"unopened"|"fetching"|"open"} phase
 * @property {object|null} card the server's card (`PLAN-1A.md` 1.3), while `open`
 * @property {boolean} moved whether GitHub's head moved since it was read
 * @property {string} why why the last opening failed, under the Open button
 */

const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/**
 * The lines of a card, top to bottom, each with the class it is drawn with: the plain words, for whoever
 * reads the card without drawing it.
 *
 * @param {object} card
 * @returns {{className: string, text: string}[]}
 */
export function linesOf(card) {
  const line = (className, text) => ({ className, text });
  const lines = [line("pr-size", sizeLine(card))];
  lines.push(line("pr-branch mono", branchLine(card)));
  lines.push(line("pr-checks", sentence(card.checks.line)), line("pr-review", sentence(card.review.line)), line("pr-merges", sentence(card.merges.line)));
  if (card.closes.length > 0) lines.push(line("pr-closes", PR.closes(card.closes)));
  return lines;
}

/**
 * @param {object} options
 * @param {(number: number) => void} options.onOpen the Open button of a pull request not opened here
 * @returns {{node: HTMLElement, draw: (shown: Shown) => void, folded: () => boolean}}
 */
export function createCard({ onOpen }) {
  const node = make("section", "pr-card");
  node.hidden = true;
  node.setAttribute("aria-label", "Pull request");
  let folded = false;
  /** What is drawn now, so that the same state draws nothing again. */
  let drawn = "";
  /** @type {Shown|null} */
  let last = null;

  /** A press of the card's that a draw takes the button from: its new button gets the focus once drawn. */
  let pressed = null;
  /** Whether that press was a pointer's (a click with a count): the focus it gets back then shows no ring. */
  let pointed = false;
  /** Notes a press of the card's button: what it was, and whether a pointer made it. */
  const press = (what, event) => {
    pressed = what;
    pointed = event?.detail > 0;
  };

  function draw(shown) {
    const key = `${JSON.stringify(shown)}|${folded}`;
    if (key === drawn) return;
    drawn = key;
    last = shown;
    drawOf(shown);
    // The heading after a fold; after an Open, the new Open when it failed, the heading when it opened.
    const target = pressed === "fold" || shown.phase === "open" ? node.querySelector(".pr-toggle") : shown.phase === "unopened" ? node.querySelector(".pr-open") : null;
    if (pressed && target) {
      pressed = null;
      target.focus(pointed ? { focusVisible: false } : undefined);
    }
  }

  function drawOf(shown) {
    node.hidden = shown.number === null;
    node.dataset.phase = shown.phase;
    if (shown.number === null) return node.replaceChildren();
    if (shown.phase === "fetching") {
      const line = make("p", "pr-fetching");
      const dot = make("span", "dot on breathes");
      dot.setAttribute("aria-hidden", "true");
      line.append(dot, make("span", "", PR.fetching));
      line.setAttribute("role", "status");
      return node.replaceChildren(line);
    }
    if (shown.phase === "unopened" || !shown.card) {
      const row = make("div", "pr-unopened");
      const open = make("button", "btn pr-open", PR.open);
      open.type = "button";
      open.addEventListener("click", (event) => {
        press("open", event);
        onOpen(shown.number);
      });
      row.append(make("p", "pr-heading", PR.unopened(shown.number)), open);
      const problem = make("p", "pr-problem", shown.why);
      problem.setAttribute("role", "alert");
      return node.replaceChildren(row, problem);
    }
    node.replaceChildren(...cardOf(shown.card, shown.moved));
  }

  /** The card itself: its heading, which folds it, its marks, its lines and the author's words. */
  function cardOf(card, moved) {
    const toggle = make("button", "pr-toggle");
    toggle.type = "button";
    toggle.setAttribute("aria-expanded", String(!folded));
    toggle.append(make("span", "pr-heading", PR.heading(card.number)), make("bdi", "pr-title", card.title));
    toggle.addEventListener("click", (event) => {
      folded = !folded;
      press("fold", event);
      draw(last);
    });
    node.dataset.folded = String(folded);
    const head = make("div", "pr-head");
    head.append(toggle);
    const marks = make("p", "pr-marks");
    if (card.draft) marks.append(make("span", "pill pr-mark", PR.draft));
    if (card.fork) marks.append(make("span", "pill pr-mark", PR.fork));
    marks.append(make("bdi", "pr-author", card.author.shown), make("span", "pr-updated", PR.updated(card.updated)));
    head.append(marks);
    const parts = [head];
    if (moved) {
      const line = make("p", "pr-moved", PR.moved(card.author.first));
      line.setAttribute("role", "status");
      // Opening it again pins the new head: the button is here as the line says so.
      const again = make("button", "btn pr-open", PR.open);
      again.type = "button";
      again.addEventListener("click", (event) => {
        press("open", event);
        onOpen(card.number);
      });
      const row = make("div", "pr-moved-row");
      row.append(line, again);
      parts.push(row);
    }
    if (folded) return parts;
    const body = make("div", "pr-body");
    for (const { className, text } of linesOf(card)) body.append(make("p", className, text));
    const words = make("div", "pr-words");
    words.append(make("p", "label pr-words-label", card.body ? PR.words(card.author.shown) : PR.noBody));
    // The description as it was written, drawn as text: nothing in it is read as markup, and no image loads.
    if (card.body) words.append(make("p", "pr-description", card.body));
    body.append(words);
    parts.push(body);
    return parts;
  }

  return { node, draw, folded: () => folded };
}
