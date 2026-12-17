/**
 * Tell the server what the page is seeing.
 *
 * It lives beside the developer panel because it is the same job: getting what
 * the browser saw somewhere a person can read it. The panel uses it for its own
 * mirroring, and an app can use it directly for anything the panel does not
 * record.
 *
 * Nothing here decides whether anyone is listening: the page always posts, and
 * the server drops every report unless it was started with `DEBUG=1`. That way
 * switching debugging on is one environment variable on the server and needs no
 * rebuild of the page.
 *
 * What it is for: the failures worth chasing happen in the browser, and nobody
 * is watching the browser. A session where she loses track of what she has
 * already asked for leaves no trace on the server at all. Every `tool.call`
 * and `tool.result`, with the arguments, is the record of what she actually
 * asked for and what she was actually told.
 *
 * Reports are batched, because a dropped-frame sample every second should not
 * be a request every second.
 */

import { stripMedia } from "./media.js";
import { redactEntry } from "./redact.js";

/** How long to let reports gather before sending them. */
const FLUSH_MS = 1000;

/** How often to sample the media elements. */
const MEDIA_MS = 5000;

/**
 * @param {object} [options]
 * @param {string} [options.url]
 * @param {number} [options.flushMs]
 * @param {boolean} [options.redactText] for an app whose words are private:
 *   every string that could be speech is `[private text]` before it is
 *   queued, so nothing leaves the browser carrying it. Off by default.
 * @param {string[]} [options.redactWords] argument fields of this app's own
 *   that hold a person's words. See `redact.js`.
 * @param {boolean} [options.redactResults] take the words out of what the app
 *   sent back as well.
 */
export function createReporter({
  url = "/debug",
  flushMs = FLUSH_MS,
  redactText = false,
  redactWords = [],
  redactResults = false,
} = {}) {
  const started = Date.now();
  let queue = [];
  let flushTimer = null;
  let mediaTimer = null;

  async function flush() {
    flushTimer = null;
    if (queue.length === 0) return;
    const batch = queue;
    queue = [];
    try {
      await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(batch),
        keepalive: true,
      });
    } catch {
      // A debug sink that breaks the page it is debugging is worse than no
      // debug sink. Losing a report is fine.
    }
  }

  function report(kind, data = {}) {
    // `kind` and `at` go last on purpose. Spread first, a field in the data
    // called `kind` would overwrite the event's own kind, and every tool.call
    // and tool.result in the log would look like the panel it carried — exactly
    // the thing the log exists to tell apart.
    // Nothing leaves the browser carrying a picture: an app reporting a
    // runtime event of its own would otherwise put a camera frame in the log.
    // Redacted before it is queued, not before it is sent: a report sitting in
    // the queue is a report a later `flush` will post, and one that never
    // carried the words cannot lose them to a bug in the sending.
    const carried = stripMedia(data);
    const said = redactText ? redactEntry(carried, { words: redactWords, redactResults }) : carried;
    queue.push({ ...said, kind, at: Date.now() - started });
    if (!flushTimer) flushTimer = setTimeout(flush, flushMs);
  }

  /**
   * Sample the media elements until told to stop.
   *
   * Frames and dropped frames are the difference between "she is frozen" and
   * "she was never there", which a status line cannot tell you.
   */
  report.watchMedia = (video, audio) => {
    report.stopWatching();
    const sample = () => {
      const quality = video?.getVideoPlaybackQuality?.();
      report("media", {
        videoWidth: video?.videoWidth ?? 0,
        videoHeight: video?.videoHeight ?? 0,
        videoPaused: video ? video.paused : null,
        frames: quality?.totalVideoFrames ?? null,
        dropped: quality?.droppedVideoFrames ?? null,
        audioAttached: Boolean(audio?.srcObject),
        audioTracks: audio?.srcObject?.getAudioTracks?.().length ?? 0,
        audioPaused: audio ? audio.paused : null,
        audioMuted: audio ? audio.muted : null,
      });
    };
    sample();
    mediaTimer = setInterval(sample, MEDIA_MS);
  };

  report.stopWatching = () => {
    if (mediaTimer !== null) {
      clearInterval(mediaTimer);
      mediaTimer = null;
    }
    flush();
  };

  return report;
}
