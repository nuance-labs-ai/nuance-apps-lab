/**
 * Motion that says why something changed. Much of this page changes on its own, because she did something
 * (a reading of the other person's mood, her debrief), so each change moves from where it came from: a card
 * grows out of the choice that started it, the card it replaces lifts away, what it pushes aside slides
 * rather than jumps, and a card that changed under the person's eyes glows once at its edge.
 *
 * Transform and opacity only, on the system's iOS curve (a slight settle for the meter's physical knob, in
 * the stylesheet). With motion turned down, every one of these is a short fade, or nothing.
 */

/** Whether the person has asked for less motion. */
export const calm = () => globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

/** The system's curve (theme.css --ease). */
export const EASE = "cubic-bezier(0.32, 0.72, 0, 1)";

const can = (node) => typeof node?.animate === "function";

/** A rect worth moving from: laid out, and at least partly on screen. */
export function visibleRect(node) {
  if (!node || node.hidden || typeof node.getBoundingClientRect !== "function") return null;
  const rect = node.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return null;
  if (rect.bottom <= 0 || rect.top >= globalThis.innerHeight || rect.right <= 0 || rect.left >= globalThis.innerWidth) return null;
  return rect;
}

/** Fade and rise into place, after `delay` ms; with motion turned down, a fade. */
export function riseIn(node, { delay = 0, distance = 12, duration = 320 } = {}) {
  if (!can(node)) return;
  const frames = calm() ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: `translateY(${distance}px)` }, { opacity: 1, transform: "none" }];
  node.animate(frames, { duration: calm() ? 160 : duration, delay: calm() ? 0 : delay, easing: EASE, fill: "backwards" });
}

/** Rise in one after another, in reading order. */
export function stagger(nodes, { step = 45, from = 0, ...options } = {}) {
  [...nodes].forEach((node, i) => riseIn(node, { ...options, delay: from + i * step }));
}

/**
 * Grow `node` out of `from`, the rect of what started it: the card travels and scales from there to its own
 * place, and what is on it fades in once it is most of the way there (the iOS zoom from a tile into its page).
 * Without a rect to start from, it rises in.
 */
export function growFrom(node, from, { duration = 480 } = {}) {
  if (!can(node)) return;
  const to = visibleRect(node);
  if (!from || !to || calm()) return riseIn(node);
  const dx = from.left - to.left;
  const dy = from.top - to.top;
  const sx = from.width / to.width;
  const sy = from.height / to.height;
  node.animate(
    [
      { transformOrigin: "0 0", transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` },
      { transformOrigin: "0 0", transform: "none" },
    ],
    { duration, easing: EASE },
  );
  for (const child of node.children) {
    child.animate([{ opacity: 0 }, { opacity: 0, offset: 0.4 }, { opacity: 1 }], { duration, easing: "linear" });
  }
}

/**
 * Swap one card for another in the same place: the one leaving lifts away while the one arriving rises in.
 * The browser's view transition takes the leaving card as a picture, so nothing is copied into the page, and
 * the rest of the page (her video too) stays live. `show` only flips which card is shown: what the cards say
 * is set before, since her next change can come in the same moment and must find the page already updated.
 * Without view transitions, with motion turned down, or on a phone (where the cards pass under the fixed bar,
 * and a transition's pictures are drawn above everything), the swap is immediate and the new card rises in.
 */
export function swap(show, { out, into }) {
  const transitions = typeof document.startViewTransition === "function";
  const phone = globalThis.matchMedia?.("(max-width: 899px)").matches === true;
  if (calm() || !transitions || phone || !visibleRect(out)) {
    show();
    riseIn(into, { distance: 20, duration: 380 });
    return;
  }
  out.style.viewTransitionName = "card-out";
  const transition = document.startViewTransition(() => {
    out.style.viewTransitionName = "";
    show();
    into.style.viewTransitionName = "card-in";
  });
  const clear = () => (into.style.viewTransitionName = "");
  transition.finished.then(clear, clear);
}

/**
 * Where these nodes are now, so `slideFrom` can move them from there after the layout changes: what an
 * arriving card pushes aside slides to its new place instead of jumping.
 */
export const places = (nodes) => new Map(nodes.filter(Boolean).map((node) => [node, visibleRect(node)]));

export function slideFrom(before, { duration = 320 } = {}) {
  if (calm()) return;
  for (const [node, was] of before) {
    const now = visibleRect(node);
    if (!was || !now || !can(node)) continue;
    const dy = was.top - now.top;
    if (Math.abs(dy) < 2) continue;
    node.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration, easing: EASE });
  }
}

/**
 * A card that changed because of her glows once at its edge, in the colour of what changed (the stylesheet
 * draws the ring on the card's ::after from --pulse).
 */
export function pulse(node, color) {
  if (!can(node)) return;
  node.style.setProperty("--pulse", color);
  try {
    node.animate([{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 0 }], { duration: 900, easing: "ease-out", pseudoElement: "::after" });
  } catch {
    // A browser that cannot animate a pseudo-element shows the change without the glow.
  }
}

/** Slide in from the side it is read from: a badge or a mark arriving beside words already there. */
export function slideIn(node, { distance = -8, duration = 220 } = {}) {
  if (!can(node)) return;
  const frames = calm() ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: `translateX(${distance}px)` }, { opacity: 1, transform: "none" }];
  node.animate(frames, { duration, easing: EASE });
}

/** Words that changed in place settle in: a short fade, and a small rise unless motion is turned down. */
export function settle(node) {
  if (!can(node)) return;
  const frames = calm() ? [{ opacity: 0.25 }, { opacity: 1 }] : [{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }];
  node.animate(frames, { duration: 240, easing: EASE });
}
