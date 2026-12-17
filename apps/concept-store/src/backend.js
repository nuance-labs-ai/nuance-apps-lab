/**
 * The one seam to a voice backend: the SDK's conversation on Nuance Live.
 *
 * `createSession({body, sdk})` mints at this server's `/nuance-live-session`
 * (Nuance Live, with a delegation carrying the app's tools) and
 * returns the SDK's conversation. The SDK (0.35) speaks Nuance Live itself:
 * her tool calls arrive on `onToolCall` and are answered with
 * `sendToolResult`, which holds the results of calls made together until each has one;
 * `avatar-ready` fires when she is in view. What the page needs beyond that
 * is added here, in `withLiveSurface`.
 */
import { createNuanceConversation } from "@nuancelabs/js-sdk";

/** Where this server mints a Nuance Live session. */
export const SESSION_ROUTE = "/nuance-live-session";

/**
 * Mint a session on this server. `onAnswer` sees the response (for a header
 * the server sends beside the token).
 */
export async function mint(body = {}, { route = SESSION_ROUTE, fetch: fetchImpl = globalThis.fetch, onAnswer } = {}) {
  const response = await fetchImpl(route, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  onAnswer?.(response);
  const minted = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(minted.error ?? "the server could not start a session");
  return minted;
}

/**
 * This start's session. Not connected yet: the page attaches its handlers,
 * then calls `connect()`.
 *
 * @param {object} options
 * @param {object} [options.body] what the mint is told, e.g. `{endUserId}`
 * @param {object} [options.sdk] the rest of `createNuanceConversation`'s options (media, the session limit)
 * @param {(response: Response) => void} [options.onMinted] sees the mint's response
 * @param {typeof globalThis.fetch} [options.fetch]
 * @param {Function} [options.createConversation] the SDK's factory (tests pass a double)
 */
export async function createSession({ body = {}, sdk = {}, onMinted, fetch: fetchImpl, createConversation = createNuanceConversation } = {}) {
  const minted = await mint(body, { fetch: fetchImpl, onAnswer: onMinted });
  const conversation = createConversation({
    // One token, spent once: the SDK asks for it as the conversation starts.
    token: async () => minted.token,
    // The host has to be passed: the SDK defaults to production, and a token
    // minted elsewhere is refused there. Our server says which it minted against.
    ...(minted.host ? { host: minted.host } : {}),
    ...sdk,
    // The camera stays off unless the page said otherwise: a consent rule.
    mediaDevices: { cameraEnabled: false, ...(sdk.mediaDevices ?? {}) },
  });
  return withLiveSurface(conversation);
}

/** A Nuance Live transcript fragment, the shape `@nuance-app-library/live-transcript` ingests. */
const fragment = (role, text) => ({ kind: "transcript.fragment", category: "transcript", payload: { role, text } });

/**
 * The SDK's conversation, with what this page needs on Nuance Live and the
 * SDK leaves to the page:
 *
 * - **She speaks first.** The SDK says `avatar-presented` when she is in view
 *   and leaves the first turn to the page, so one `response.create` goes then.
 * - `onDataEvent`: her words and the person's, as transcript fragments.
 * - `sendText` / `canSendText`: a typed turn, for the say box.
 * - `onEvent`: every session event, for the developer panel.
 */
export function withLiveSurface(conversation) {
  if (typeof conversation.onInterfaceEvent !== "function") return conversation;
  let opened = false;
  conversation.onChange((event) => {
    if (event?.type === "session-ended") opened = false;
    if (event?.type !== "avatar-presented" || opened) return;
    opened = true;
    conversation.sendInterfaceEvent({ type: "response.create" }).catch(() => {});
  });
  // The words come as the interface's transcript deltas, read here into the
  // fragments `@nuance-app-library/live-transcript` ingests. The SDK's own
  // data events (the runtime's, on a topic of their own) still pass through,
  // less any transcript of theirs, so no line is heard twice.
  const ownData = typeof conversation.onDataEvent === "function" ? conversation.onDataEvent.bind(conversation) : null;
  conversation.onDataEvent = (fn) => {
    const stops = [
      conversation.onInterfaceEvent((event) => {
        if (event?.type === "session.output_transcript.delta") fn(fragment("assistant", String(event.delta ?? "")));
        else if (event?.type === "session.input_transcript.delta") fn(fragment("user", String(event.delta ?? "")));
      }),
      ownData?.((event) => (event?.kind === "transcript.fragment" ? undefined : fn(event))),
    ];
    return () => stops.forEach((stop) => stop?.());
  };
  conversation.onEvent ??= (fn) => conversation.onInterfaceEvent(fn);
  conversation.canSendText ??= () => conversation.state === "connected";
  conversation.sendText ??= async (text) => {
    if (typeof text !== "string" || text.trim() === "") return false;
    await conversation.sendInterfaceEvent({ type: "response.item.create", item: { type: "message", role: "user", content: [{ type: "input_text", text }] } });
    await conversation.sendInterfaceEvent({ type: "response.create" });
    return true;
  };
  return conversation;
}
