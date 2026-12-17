/**
 * The page's side of `POST /think`: send one request for the brain, and read
 * its events as they stream back (`brain/route.js` says what they are).
 */
import { createEventReader } from "./events.js";

/** What splits this stream into its events, as it splits the server's others. */
export { createEventReader };

/** A request the server would not run, with its HTTP status. */
export class ThinkRefused extends Error {
  constructor(status, message) {
    super(message);
    this.name = "ThinkRefused";
    this.status = status;
  }
}

/**
 * Run one request. Resolves when the stream ends; the caller learns how it
 * went from the `done` or `error` event. Rejects when the server refuses the
 * request, or when `signal` stops it.
 *
 * @param {object} options
 * @param {object} options.body `{thread, source, lines, attachments, showing, effort}`
 * @param {(event: object) => void} options.onEvent
 * @param {AbortSignal} [options.signal]
 * @param {typeof globalThis.fetch} [options.fetch]
 */
export async function think({ body, onEvent, signal, fetch: fetchImpl = globalThis.fetch }) {
  const response = await fetchImpl("/think", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok || !response.body) {
    const answer = await response.json().catch(() => ({}));
    throw new ThinkRefused(response.status, answer.error ?? "the server could not take the request");
  }
  const reader = createEventReader(onEvent);
  const decoder = new TextDecoder();
  const stream = response.body.getReader();
  for (;;) {
    const { done, value } = await stream.read();
    if (done) break;
    reader.push(decoder.decode(value, { stream: true }));
  }
}
