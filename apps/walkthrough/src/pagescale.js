/**
 * The page drawn larger than it is laid out (src/styles/layout.css, `--page-scale`), for whoever measures.
 *
 * Under the page's scale a browser counts in two kinds of px. A rect (`getBoundingClientRect`,
 * `getClientRects`, an IntersectionObserver's) and a pointer's place are in the window's px, as drawn. A
 * scroll offset, a client or offset size, a computed style and a length written to a style are in the page's
 * own px, as laid out. A length taken from the first kind and given to the second is divided by `drawnBy`.
 */

/**
 * How many of the window's px one px of the page is drawn as, where `node` stands: the page's scale. It is 1
 * with no scale, and in a browser that has no `currentCSSZoom`, which is given none (index.html).
 *
 * @param {Element} [node]
 * @returns {number}
 */
export const drawnBy = (node = document.body) => node?.currentCSSZoom ?? 1;

/** For how many frames after a change of scale a scroller's place is put back. */
const FRAMES = 3;

/**
 * Holds a scroller where it stands over a change of the page's scale. As a browser lays the page out at
 * another scale it may bring a field that holds the caret back into sight (Safari does), a frame after the
 * window's new size is heard and with no change of the scroller's own size to tell that move from the
 * person's. The offset the scroller has when the window is resized is written back on each of the frames
 * that follow.
 *
 * @param {HTMLElement} node the scroller
 * @param {{addEventListener: (type: string, heard: () => void) => void}} [page] the window, which says when
 *   it is resized
 */
export function holdPlace(node, page = globalThis) {
  let by = drawnBy(node);
  page.addEventListener("resize", () => {
    const now = drawnBy(node);
    if (now === by) return;
    by = now;
    const [top, left] = [node.scrollTop, node.scrollLeft];
    let frames = FRAMES;
    const put = () => {
      if (node.scrollTop !== top) node.scrollTop = top;
      if (node.scrollLeft !== left) node.scrollLeft = left;
      if ((frames -= 1) > 0) requestAnimationFrame(put);
    };
    requestAnimationFrame(put);
  });
}
