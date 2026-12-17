/**
 * "The story so far" drawn from its one shape (`story.js` `storyOf`): whole
 * at the Project tab's Flow, above the steps, and short as the card under
 * the Page on a project opened again (every section but THE BRIEF, which the
 * chips over the Page say, and three lines a section at most). A line in
 * quotation marks is the person's own; a changed brief line keeps its old
 * words struck under it.
 */

/** The most lines a section of the short story shows. */
const SHORT_LINES = 3;

const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/**
 * The story's sections as drawn: whole, or short.
 *
 * @param {{title: string, sections: import("./story.js").Section[]}} story
 * @param {boolean} short
 */
export function sectionsOf(story, short) {
  if (!short) return story.sections;
  return story.sections.filter((section) => section.key !== "brief").map((section) => ({ ...section, lines: section.lines.slice(-SHORT_LINES) }));
}

/**
 * Draw `story` into `node`, whole or short; nothing at all when it has nothing to say.
 *
 * @param {HTMLElement} node
 * @param {{title: string, sections: import("./story.js").Section[]}|null} story
 * @param {{short?: boolean}} [options]
 */
export function drawStory(node, story, { short = false } = {}) {
  const sections = story ? sectionsOf(story, short) : [];
  if (sections.length === 0) return node.replaceChildren();
  const box = make("section", `make-story${short ? " make-story-short" : ""}`);
  box.append(make("h4", "make-plan-title make-story-title", story.title));
  for (const section of sections) {
    const part = make("div", "make-story-part");
    part.dataset.key = section.key;
    part.append(make("p", "make-story-head", section.head));
    const list = make("ul", "make-story-lines");
    for (const line of section.lines) {
      const item = make("li", "make-story-line");
      if (line.label) item.append(make("span", "make-story-label", `${line.label}:`), " ");
      item.append(make(line.quoted ? "q" : "span", "make-story-words", line.text));
      if (line.why) item.append(" ", make("span", "make-story-why", line.why));
      if (line.said) item.append(" ", make("span", "make-story-said", line.said));
      if (line.was) {
        const was = make("span", "make-story-was");
        // A strike is not read aloud: the old words are said as old words.
        was.append(make("span", "visually-hidden", "was "), make("s", "", `“${line.was}”`), ...(line.changed ? [" ", make("span", "make-story-changed", line.changed)] : []));
        item.append(" ", was);
      }
      list.append(item);
    }
    part.append(list);
    if (section.foot) part.append(make("p", "make-story-foot", section.foot));
    box.append(part);
  }
  node.replaceChildren(box);
}
