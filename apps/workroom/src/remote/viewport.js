/**
 * Keeps a tap on a field from zooming the page.
 *
 * The browsers of some phones and tablets zoom the whole page in when a field whose type is under 16 px
 * takes the focus, and do not zoom back: the instruments' tabs and the way back to following are then cut
 * off at both sides. Those same browsers let a person pinch a page whatever its viewport says. So there, and
 * only there, the viewport is told not to scale past 1. Everywhere else it is left as it is, and a pinch
 * zooms as before.
 */

/**
 * @param {{getAttribute: (name: string) => string | null, setAttribute: (name: string, value: string) => void} | null} meta the page's viewport
 * @param {{supports: (property: string, value: string) => boolean}} [css]
 * @returns {boolean} whether the viewport was changed
 */
export function steady(meta, css = globalThis.CSS) {
  // Only the browsers that zoom on focus know this property.
  if (!meta || !css || typeof css.supports !== "function" || !css.supports("-webkit-touch-callout", "none")) return false;
  const content = meta.getAttribute("content") ?? "";
  if (/(^|[,\s])maximum-scale\s*=/.test(content)) return false;
  meta.setAttribute("content", content ? `${content}, maximum-scale=1` : "maximum-scale=1");
  return true;
}
