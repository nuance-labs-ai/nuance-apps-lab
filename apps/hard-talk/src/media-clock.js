/**
 * When the page starts timing her tracks: avatar-media's `watch()`, which
 * says her voice or picture never arrived when one is still missing 10 s on.
 *
 * On the SDK, `connect()` resolving means her session is up, so the clock
 * starts there. On Nuance Live the room is up before she is: the library's
 * client gives a start 20 s to show a sign of life, and tries once more if it
 * shows none. Timed from `connect()`, a silent first attempt reads as missing
 * media at 10 s while the client is still waiting on it. So there the clock
 * starts at the attempt's first sign of life, and a retry starts that wait
 * again.
 */

/** Her session's signs of life, as the client counts them: its first packet, her track, or the SDK's readiness. */
const SIGNS_OF_LIFE = new Set(["session-created", "track", "avatar-ready"]);

/**
 * @param {{watch: () => void, reset: () => void}} media the page's avatar-media
 * @param {string} backend `nuance-live` or `nuance`
 */
export function createMediaClock(media, backend) {
  const fromConnect = backend !== "nuance-live";
  let connected = false;
  let live = false;
  const start = () => {
    if (connected && (fromConnect || live)) media.watch();
  };
  return {
    /** `connect()` resolved. */
    connected() {
      connected = true;
      start();
    },
    /** A change from her session: a sign of life starts the clock, and a retry starts the wait again. */
    saw(event) {
      if (event?.type === "start-retrying") {
        // The attempt the client put down took its tracks with it.
        live = false;
        media.reset();
        start();
      } else if (SIGNS_OF_LIFE.has(event?.type)) {
        live = true;
        start();
      }
    },
  };
}
