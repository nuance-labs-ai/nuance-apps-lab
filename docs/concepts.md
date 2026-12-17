# Concepts

How an app in this library talks to a Nuance AI persona. Read this once; every app is the
same shape.

## The shape of every app

```
 Your page                      Your server                     Nuance
 ─────────                      ───────────                     ──────
 POST /nuance-live-session ───▶ mint with the API key ────────▶ POST /session-tokens
                                  interface nuance_live, a delegation      (one conversation)
                                  with your instructions and tools,
                                  end_user_id
 ◀──── {token, expires_at, host} ◀──────────────────────────── st_…
 connect() ─────────────────────────────────────────────────▶ the session
 ◀──────────────────────────────── onToolCall {callId, name, arguments}
 do the work, draw the screen
 sendToolResult(callId, output) ────────────────────────────▶ she reads it; she speaks
 append("thinking", "the timer rang") ──────────────────────▶ quiet context, said when nobody talks
```

Three things make it safe and three things make it work. **Safe**: the API
key never leaves your server; the tools and the instructions are fixed when
the token is minted, so a page cannot change them; the page may say who the
visitor is, and nothing else. **Works**: every tool call is answered, once
and at once; what happens later reaches her as context, so the screen and
her voice stay in step; and a result can carry a picture when she needs to
see something.

## Minting the token

Your server mints a session token with the API key. One token is one
conversation, and it is good for about 60 seconds to start it, so mint when a
conversation is about to start, not in advance.

```js
// server.mjs
import { NUANCE_LIVE_ROUTE, createNuanceLiveSessionRoute } from "@nuance-app-library/token-server";
import { TOOLS } from "./src/tools/index.js";

const PROMPT = "You are Mira, a calm home cook …";
const nuanceLive = createNuanceLiveSessionRoute({
  tools: TOOLS,                                              // fixed here, never by the page
  personality: { system_prompt: PROMPT },                    // who she is, in her voice
  delegationInstructions: PROMPT,                            // what her tools is told, with the tools
});
// in your request handler:
//   if (path === NUANCE_LIVE_ROUTE) return nuanceLive(req, res);   // "/nuance-live-session"
```

`createNuanceLiveSessionRoute` does the rest: it checks the request's origin
against an allow-list, rate-limits each visitor, reads `NUANCE_API_KEY` from
the environment at call time, and sends `POST /session-tokens` a session on
the **Nuance Live interface** (`interface: "nuance_live"`) whose
`interface_setup` carries a **delegation**: a persona that is told your
instructions and holds your tools, and makes the calls while she talks. The
answer to the page is `{token, expires_at, host}`. Upstream error bodies are
not forwarded, and the key is never logged.

**`personality` and `delegationInstructions` may be functions** of the
request, `(req, body) => …`, for a prompt that depends on the visitor: which
recipe they picked, how far they are in a game. Take an id or a number from
the body, check it against a list you control, and write the sentence
yourself. Never interpolate text the page sent: the body is written by
whoever holds the page, and a prompt is instructions.

**`host` is part of the answer** because a token is only good at the
deployment that minted it. Pass it to the SDK with the token.

### Which host

The token server mints against the production API unless `NUANCE_API_HOST`
says otherwise. Each app's `.env.example` lists the variables its server
reads; with a production key you set `NUANCE_API_KEY` and nothing else.

## Declaring tools

A tool is a name, a description and a JSON Schema for its arguments. Her
backend decides when to call a tool from the description and the
conversation, and fills the arguments against your schema before the call
reaches your page. So the description is what it decides from. Say when to
call the tool, not only what it does.

```js
export const TOOLS = Object.freeze([
  {
    name: "show_step",
    description:
      "Shows one step of the recipe on the cook's screen, in large type, and returns that step's exact words. " +
      "Call it before you say any step. Read the returned text; never say quantities from memory.",
    parameters: {
      type: "object",
      properties: { step: { type: "integer", minimum: 1, description: "The step to show, counting from 1." } },
      required: ["step"],
    },
  },
]);
```

| Field | What it is |
| --- | --- |
| `name` | Letters, digits, `_` and `-`, up to 64 characters, unique in the conversation. |
| `description` | When to use the tool and what it does, up to 2,000 characters. |
| `parameters` | A JSON Schema whose `type` is `"object"`. Give each property a `description`; use `enum`, `minimum` and `maximum` where they apply. Keep fields flat: strings, numbers, booleans, arrays of those. |

A conversation has up to 16 tools. A tool the API cannot accept is refused
when the token is minted, with a 422.

Keep a tool's definition and its handler together in `src/tools/`,
with no DOM and no network in them. The handler takes a call's `arguments`
and returns `{output, isError}`. It never throws on a bad call; it answers
with `isError` so the persona can recover.

## The call and result loop

In the browser, open the conversation with a token *function* and the host,
subscribe to tool calls before `connect()`, and answer every call.

```js
import { createNuanceConversation } from "@nuancelabs/js-sdk";

const minted = await mint();                              // POST /nuance-live-session: {token, host}
const conversation = createNuanceConversation({
  token: async () => minted.token,                        // called as the conversation starts
  host: minted.host,
  mediaDevices: { cameraEnabled: false },
});
conversation.onToolCall(async (call) => {
  const result = handle(call);                            // {output, isError} from src/tools/
  await conversation.sendToolResult(call.callId, result.isError ? { error: { message: result.output } } : result.output);
});
conversation.onChange((event) => {
  if (event.type === "tracks-changed" || event.type === "avatar-ready") media.attach();   // her picture and voice
});
await conversation.connect();
```

**`token` is an async function, not a token.** The SDK calls it when it
starts a conversation. Handing it a string is a mistake no unit test catches:
it shows only when the page runs in a browser.

Each call has a `callId`, the tool's `name` and its `arguments` (parsed; the
JSON she wrote is `argumentsJson`). Answer every call with its
`callId`, once:

- **Text or JSON.** `output` is a string, or an object she reads as JSON.
  Send what she needs and say how much more there is.
- **Errors.** `{error: {message}}` says what went wrong. She can tell the
  person, or try again with other arguments. Never leave a bad call
  unanswered.
- **Pictures.** Result parts: `[{type: "input_text", text}, {type:
  "input_image", image_url: "data:image/jpeg;base64,…"}]`, up to four images,
  for her to look at: a photographed page, a slide, the board as the player
  left it. Keep one result under about 15 KiB so it goes as one packet.
- **At once.** Calls made together are answered together: she takes the results together: the SDK sends
  them once each call of the step has a result, and only then does the task
  go on. A result held back for later keeps the step open, and her next
  calls with it, so answer with what is known now.

**What happens later is context, not a result.** `conversation.append("thinking",
text)` adds a line she reads without taking a turn: a timer rang, the person
ticked a step, a card was closed. She says it when she and the person are
both quiet. To make her speak on it now, send one
`sendInterfaceEvent({type: "response.create"})` after the line.

**Her picture and her voice** arrive as tracks: `tracks-changed` says they
exist, `avatar-ready` says she is in view, and both can still be null on the
first event that looks ready. `packages/avatar-media` attaches them on every
event that might mean they exist, and tells you when they never come.

## What the page still owns

The SDK carries the session; three small things stay with the page, and
every app here keeps them in one file, `src/backend.js`, so nothing else in
the page knows the wire:

- **Her first turn.** The SDK says `avatar-presented` when she is in view and
  leaves the first word to the page: send one `response.create` then, once
  per session, and she opens. An app whose page speaks first (a case card
  she reads, a resumed job) sends it later instead.
- **The transcript.** Her words and the person's arrive as the session's
  `session.output_transcript.delta` and `session.input_transcript.delta`
  events on `onInterfaceEvent`; the seam reads them into the fragments
  `packages/live-transcript` ingests, for captions and a log.
- **A typed turn.** A user message (`response.item.create` with an
  `input_text` part) followed by `response.create`, for a say box or a
  tapped choice.

`apps/concept-store/src/backend.js` is that file in its plainest form;
`apps/hard-talk/src/persona-session.js` is the same seam under a page that reads both
sides' words. Copy either.

## Where to go next

- `packages/token-server/README.md`: the mint in full, and why each rule is
  there.
- Any app's `src/tools/`: a tool's definition and handler, together.
