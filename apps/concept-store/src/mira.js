/**
 * The one place the store's page reaches Mira: her session on Nuance Live,
 * through `./backend.js`. It gives the page the SDK's tool round trip (a
 * result may carry a piece's photo), quiet notes, and the conversation's
 * events as the few the page reads.
 */
import { createSession } from "./backend.js";

/** A picture as the SDK's result part: a base64 `data:` URL of a JPEG. */
const imagePart = (dataUrl) => ({ type: "input_image", image_url: dataUrl });

/**
 * Open the one conversation this page may have. Not
 * connected yet: the page attaches its handlers, then calls `connect()`.
 *
 * @param {object} options
 * @param {string} options.endUserId the anonymous visitor id
 * @param {Function} [options.createConversation] the SDK's factory (tests pass a double)
 * @param {typeof globalThis.fetch} [options.fetch]
 */
export async function createMira({ endUserId, createConversation, fetch }) {
  const session = await createSession({ body: { endUserId }, sdk: { mediaDevices: { cameraEnabled: false } }, createConversation, fetch });

  return {
    /** What the dev panel, the say box and avatar-media are handed. */
    raw: session,
    get id() {
      return session.id ?? null;
    },
    get avatar() {
      return session.avatar;
    },
    connect: () => session.connect(),
    end: () => session.disconnect(),
    /**
     * Answer a call: text, an error she reads, or text with one
     * photo beside it.
     */
    async sendToolResult(callId, output, { photo, isError } = {}) {
      const result = isError ? { error: { message: String(output) } } : photo ? [{ type: "input_text", text: String(output) }, imagePart(photo)] : output;
      await session.sendToolResult(callId, result);
    },
    /**
     * A quiet line of context (`thinking`): she may speak on it or let it
     * pass. `{reply: true}` asks her to speak now.
     */
    async addContext(text, { reply = false } = {}) {
      if (typeof text !== "string" || text.trim() === "") return false;
      await session.append("thinking", text.slice(0, 2000));
      if (reply) await session.sendInterfaceEvent({ type: "response.create" });
      return true;
    },
    /**
     * The conversation's events, as the page uses them: `herWords(text)`,
     * `replyEnded({answer})` (`answer` when the reply followed a tool result), `handedOff()`, `toolCall({callId, name, arguments})`,
     * `speaking(on)`, and `change(event)` for the rest of `onChange`.
     *
     * @returns {() => void} stops listening
     */
    watch(handlers = {}) {
      const call = (name, ...args) => handlers[name]?.(...args);
      const offs = [
        session.onDataEvent?.((envelope) => {
          const { role, text } = envelope?.payload ?? {};
          if (envelope?.kind === "transcript.fragment" && role === "assistant" && typeof text === "string" && text !== "") call("herWords", text);
        }),
        // The interface's own events: the SDK's `onEvent` carries the runtime's instead.
        session.onInterfaceEvent?.((event) => {
          if (event?.type === "session.output_audio.done") call("replyEnded", { answer: typeof event.delegation_id === "string" });
          else if (event?.type === "session.delegation.created") call("handedOff");
        }),
        session.onToolCall?.(({ callId, name, arguments: args }) => call("toolCall", { callId, name, arguments: args ?? {} })),
        session.onChange?.((event) => {
          if (event?.type === "speaking-changed" && event.participant === "avatar") call("speaking", event.isSpeaking === true);
          else call("change", event);
        }),
      ];
      return () => {
        for (const off of offs) if (typeof off === "function") off();
      };
    },
  };
}
