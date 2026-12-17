/**
 * Reading a stream of events: a `text/event-stream` answer whose every
 * `data:` line is one JSON object, as each of the server's streams is
 * written. It asks the server nothing.
 */

/**
 * Splits a `text/event-stream` body into its events as chunks arrive.
 *
 * @param {(event: object) => void} onEvent called with each `data:` line's JSON
 * @returns {{push: (chunk: string) => void}}
 */
export function createEventReader(onEvent) {
  let buffer = "";
  return {
    push(chunk) {
      buffer += chunk;
      let end;
      while ((end = buffer.indexOf("\n\n")) !== -1) {
        const block = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        for (const line of block.split("\n")) {
          if (!line.startsWith("data: ")) continue;
          let event;
          try {
            event = JSON.parse(line.slice(6));
          } catch {
            continue;
          }
          onEvent(event);
        }
      }
    },
  };
}

/**
 * Read an answer's stream of events to its end. Resolves when the server ends the stream, and rejects when the
 * connection breaks or the request is let go.
 *
 * @param {Response} response an answer with a body
 * @param {(event: object) => void} onEvent called with each event as it arrives
 * @param {() => void} [onBytes] called whenever anything arrives, the server's beat between events among it:
 *   the connection is alive
 * @returns {Promise<void>}
 */
export async function readEvents(response, onEvent, onBytes = () => {}) {
  const reader = createEventReader(onEvent);
  const decoder = new TextDecoder();
  const stream = response.body.getReader();
  for (;;) {
    const { done, value } = await stream.read();
    if (done) return;
    onBytes();
    reader.push(decoder.decode(value, { stream: true }));
  }
}
