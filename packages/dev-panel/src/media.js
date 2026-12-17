/**
 * Keeping pictures out of a debug record.
 *
 * The runtime sends a user's transcript fragment carrying
 * `image_url: "data:image/jpeg;base64,…"`, which is a frame from the person's
 * camera. The recorder keeps each data event's payload, the panel draws part
 * of it, and an app mirroring what the recorder keeps posts it to `/debug`,
 * where the server writes it to stdout.
 *
 * No single link in that chain is wrong on its own; the leak is what the chain
 * does end to end. So the pictures come out here, in the one module both the
 * recorder and the reporter pass their payloads through.
 *
 * What is kept is the *fact* of the picture: `[image jpeg 42KB]`, and
 * `has_image` beside it. That is what a debug record needs. The picture is
 * what it does not.
 *
 * **Dimensions are not read.** Getting them means base64-decoding the frame and
 * walking JPEG markers, on every event, in the browser, in the middle of a
 * session. The size in kilobytes answers "was there a frame, and roughly how
 * big" without any of that, and this code has to be obviously correct more than
 * it has to be informative.
 */

/** A `data:` URL, anywhere in a string. */
const DATA_URL = /data:([a-z]+)\/([a-z0-9.+-]+)?(;[a-z0-9-]+=[^;,]*)*(;base64)?,[^\s"']*/gi;

/** Keys that hold media whatever they contain. */
const MEDIA_KEYS = new Set([
  "image_url",
  "imageUrl",
  "image",
  "audio_url",
  "audioUrl",
  "video_url",
  "videoUrl",
  "frame",
  "thumbnail",
]);

/** A media key holding a string this long is a payload, not a link. */
const PAYLOAD = 256;

/** Kilobytes a data URL's body comes to, decoded. */
function kilobytes(url) {
  const comma = url.indexOf(",");
  const body = comma === -1 ? "" : url.slice(comma + 1);
  // base64 carries 3 bytes in every 4 characters. Near enough for a log line.
  const bytes = /;base64/i.test(url) ? Math.floor((body.length * 3) / 4) : body.length;
  return Math.max(1, Math.round(bytes / 1024));
}

/**
 * What a data URL becomes in a record: `[image jpeg 42KB]`.
 *
 * @param {string} url
 */
export function describeDataUrl(url) {
  const [, type = "data", subtype = ""] = /data:([a-z]+)\/([a-z0-9.+-]+)?/i.exec(url) ?? [];
  const named = subtype ? `${type} ${subtype}` : type;
  return `[${named} ${kilobytes(url)}KB]`;
}

/** Every data URL in a string, replaced by what it was. */
function stripString(value) {
  if (!value.includes("data:")) return value;
  return value.replace(DATA_URL, (match) => describeDataUrl(match));
}

/**
 * A copy of `value` with every picture replaced by a description of it.
 *
 * Cycles are survived: a runtime event is not promised to be a tree.
 *
 * @param {unknown} value
 * @param {WeakSet} [seen]
 */
export function stripMedia(value, seen = new WeakSet()) {
  if (typeof value === "string") return stripString(value);
  if (value === null || typeof value !== "object") return value;

  if (seen.has(value)) return "[circular]";
  seen.add(value);

  if (Array.isArray(value)) return value.map((item) => stripMedia(item, seen));

  const out = {};
  for (const [key, held] of Object.entries(value)) {
    if (MEDIA_KEYS.has(key) && typeof held === "string" && held.length > 0) {
      // A data URL says what it was; a long remote URL is a payload by another
      // route; a short one is a link worth keeping.
      out[key] = held.includes("data:")
        ? stripString(held)
        : held.length > PAYLOAD
          ? "[image]"
          : held;
      continue;
    }
    out[key] = stripMedia(held, seen);
  }
  return out;
}
