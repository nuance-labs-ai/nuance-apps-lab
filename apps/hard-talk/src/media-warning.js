/**
 * What the page says about her media.
 *
 * The playback check reports a missing or muted track once, and never takes
 * it back. A check can run before she is really playing, while the SDK has
 * not yet unmuted her. So
 * here a warning stands only until a later check finds her whole: both of her
 * tracks on their elements (`bothOn`), playing and not muted. Then it is
 * withdrawn, and the page says she is connected again. The playback check
 * looks only at tracks already on their elements, so "playing" alone could be
 * her picture while her voice never came.
 *
 * @param {{show: (text: string) => void, withdraw: () => void}} line the page's status line
 */
export function createMediaWarning({ show, withdraw }) {
  let shown = false;
  return {
    /** The playback check found something missing. */
    missing(text) {
      shown = true;
      show(text);
    },
    /**
     * A playback check's result (avatar-media's `verify()`), with `bothOn`:
     * whether both of her tracks are on their elements (its `attach()`).
     */
    checked(result) {
      if (!shown || !result?.bothOn || !result.playing || result.muted) return;
      shown = false;
      withdraw();
    },
  };
}
