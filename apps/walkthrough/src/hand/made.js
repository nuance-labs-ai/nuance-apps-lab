/**
 * A project started here, on a phone's board: the Project tab's own panel,
 * as the making view is on the computer's. Its control is the same, Page ·
 * Map · Flow · Code. At the Page the made page's things stand as cards (the
 * made page itself is not here), each named and described as the plan has
 * it, with a tick once its files are written and a badge after a change; at
 * the Map the plan; at the Flow the steps; and the Code stays on the
 * computer. A press on a card, or on a thing of the plan the person sees,
 * is the one pick: nothing here writes, starts, stops, undoes or goes ahead.
 *
 * It draws what it is told (`../make/phone.js` wrote it on the computer)
 * and keeps only where its control is.
 */
import { drawSteps } from "../make/cards.js";
import { drawStory } from "../make/storyview.js";
import { PHONE } from "../make/phone.js";
import { BUILD, CHANGE, WORDS } from "../make/words.js";
import { createSegmented } from "../segmented.js";

const POSITIONS = ["page", "map", "flow", "code"];
const capital = (word) => word.charAt(0).toUpperCase() + word.slice(1);
const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
/** A badge's words. */
const BADGES = Object.freeze({ being: PHONE.being, changed: PHONE.changed, new: PHONE.added });

/**
 * @param {object} options
 * @param {(pick: {kind: "thing", id: string}|null) => void} options.onPick a thing pressed, or the picked one
 *   pressed again to let it go
 * @returns {{node: HTMLElement, note: () => string, show: (made: object|null, pick: object|null) => void,
 *   position: () => string}}
 */
export function createMade({ onPick }) {
  const node = make("div", "hand-made");
  const control = make("div", "segmented small altitude hand-made-control");
  control.setAttribute("role", "radiogroup");
  control.setAttribute("aria-label", "What the board shows");
  const radios = Object.fromEntries(
    POSITIONS.map((position) => {
      const radio = make("button", "", capital(position));
      radio.type = "button";
      radio.setAttribute("role", "radio");
      radio.setAttribute("aria-checked", String(position === "page"));
      radio.dataset.position = position;
      return [position, radio];
    }),
  );
  control.append(...Object.values(radios));
  const panes = Object.fromEntries(POSITIONS.map((position) => [position, make("section", `hand-made-pane hand-made-${position}`)]));
  for (const position of POSITIONS) panes[position].hidden = position !== "page";
  const cards = make("ul", "hand-cards");
  const foot = make("p", "hand-made-foot", PHONE.foot);
  panes.page.append(cards, foot);
  const story = make("div", "hand-made-story");
  const steps = make("div", "hand-made-steps");
  panes.flow.append(story, steps);
  panes.code.append(make("p", "hand-made-rest", PHONE.code));
  node.append(control, ...Object.values(panes));

  let position = "page";
  let made = null;
  let pick = null;
  let drawn = "";
  createSegmented({
    group: control,
    onPick(radio) {
      position = radio.dataset.position;
      for (const one of POSITIONS) panes[one].hidden = one !== position;
      node.dataset.position = position;
    },
  });
  node.dataset.position = position;

  /** The picked thing's id: a spot on the made page is no thing here. */
  const pickedId = () => (pick?.kind === "thing" && typeof pick.id === "string" ? pick.id : null);

  /** A thing as a press: its name, its line, its tick or state, its badge. */
  function thingPress(thing, className) {
    const press = make("button", className);
    press.type = "button";
    press.dataset.part = thing.id;
    press.dataset.state = thing.state;
    const picked = pickedId() === thing.id;
    press.setAttribute("aria-pressed", String(picked));
    if (picked) press.dataset.picked = "true";
    if (!made.pickable) press.setAttribute("aria-disabled", "true");
    const head = make("span", "hand-card-head");
    head.append(make("span", "hand-card-name", thing.name));
    if (thing.tick) {
      const tick = make("span", "hand-card-tick", "✓");
      tick.setAttribute("role", "img");
      tick.setAttribute("aria-label", BUILD.states[thing.state] ?? BUILD.states.built);
      head.append(tick);
    } else if (thing.state === "missing") head.append(make("span", "hand-card-state", BUILD.states.missing));
    press.append(head, make("span", "hand-card-says", thing.says));
    if (thing.badge && BADGES[thing.badge]) {
      const badge = make("span", "pill hand-card-badge", BADGES[thing.badge]);
      badge.dataset.badge = thing.badge;
      press.dataset.badge = thing.badge;
      press.append(badge);
    }
    press.addEventListener("click", () => {
      if (!made?.pickable) return;
      onPick(pickedId() === thing.id ? null : { kind: "thing", id: thing.id });
    });
    return press;
  }

  function draw() {
    const key = JSON.stringify([made, pickedId()]);
    if (key === drawn) return;
    drawn = key;
    // A card that has the focus is drawn anew: the focus goes to the same thing's card in the same pane.
    const had = node.contains(document.activeElement) ? document.activeElement : null;
    const again = had?.dataset?.part ? { part: had.dataset.part, map: had.classList.contains("hand-thing") } : null;
    redraw();
    if (!again) return;
    const heir = [...(again.map ? panes.map : cards).querySelectorAll(".hand-card")].find((one) => one.dataset.part === again.part);
    heir?.focus({ preventScroll: true });
  }

  /** Draw the cards, the Map and the Flow from what was last told. */
  function redraw() {
    if (!made) {
      cards.replaceChildren();
      story.replaceChildren();
      steps.replaceChildren();
      panes.map.replaceChildren();
      return;
    }
    const byId = new Map(made.things.map((thing) => [thing.id, thing]));
    const ordered = made.order.map((id) => byId.get(id)).filter((thing) => thing && thing.area === "see");
    cards.replaceChildren(
      ...ordered.map((thing) => {
        const item = make("li", "hand-card-item");
        item.append(thingPress(thing, "hand-card"));
        return item;
      }),
    );
    if (ordered.length === 0) cards.replaceChildren(make("li", "hand-made-rest", WORDS.restMap));
    // The Map: the plan, what the person sees and what it knows, as the computer's Map has it.
    const areas = [
      ["see", WORDS.areaSee],
      ["knows", WORDS.areaKnows],
    ].flatMap(([area, title]) => {
      const things = made.things.filter((thing) => thing.area === area);
      if (things.length === 0) return [];
      const box = make("section", "hand-made-area");
      box.append(make("h4", "hand-made-area-title", title));
      const list = make("ul", "hand-cards");
      for (const thing of things) {
        const item = make("li", "hand-card-item");
        if (area === "see") item.append(thingPress(thing, "hand-card hand-thing"));
        else {
          const still = make("div", "hand-card hand-thing");
          still.dataset.state = thing.state;
          still.append(make("span", "hand-card-name", thing.name), make("span", "hand-card-says", thing.says));
          item.append(still);
        }
        list.append(item);
      }
      box.append(list);
      return [box];
    });
    panes.map.replaceChildren(...(areas.length > 0 ? areas : [make("p", "hand-made-rest", WORDS.restMap)]));
    // The story so far above the steps, whole, as the computer's Flow has it.
    drawStory(story, made.story ?? null);
    drawSteps(steps, { steps: made.steps, at: made.now, broke: made.broke, phase: "none" });
  }

  return {
    node,
    note: () => made?.word || capital(position),
    position: () => position,
    show(given, picked) {
      made = given ?? null;
      pick = picked ?? null;
      draw();
    },
  };
}
