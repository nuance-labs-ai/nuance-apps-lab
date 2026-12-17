# Nuance app library

Example apps, and the shared code they are built on, for building voice and video apps on
[Nuance](https://www.nuancelabs.ai), where an AI persona talks with someone on
a live call and calls your app's tools mid-conversation. Each app is a
reference built to be read and copied, and runs from source in about ten
minutes with your own key. Try the live demos at
[demo.nuancelabs.ai](https://demo.nuancelabs.ai), get an API key on the
[developer platform](https://platform.nuancelabs.ai/sign-in), and read the API docs at
[docs.nuancelabs.ai](https://docs.nuancelabs.ai).

## The apps

<!-- apps:start -->
<table>
<tr>
<td width="33%" valign="top"><a href="apps/concept-store/"><img src="apps/concept-store/assets/screenshot.png" alt="The Concept Store" width="100%"></a><br><b><a href="apps/concept-store/">The Concept Store</a></b><br>A shop's website with Mira as its retailer: she greets you at the door, finds pieces with you, and fills your bag</td>
<td width="33%" valign="top"><a href="apps/hard-talk/"><img src="apps/hard-talk/assets/screenshot.png" alt="Hard Talk" width="100%"></a><br><b><a href="apps/hard-talk/">Hard Talk</a></b><br>Rehearse a hard conversation out loud: Mira plays the other person, then debriefs you in your own words</td>
<td width="33%" valign="top"><a href="apps/walkthrough/"><img src="apps/walkthrough/assets/screenshot.png" alt="Walkthrough" width="100%"></a><br><b><a href="apps/walkthrough/">Walkthrough</a></b><br>Ask how some code works, and a persona walks you through it aloud on a board</td>
</tr>
<tr>
<td width="33%" valign="top"><a href="apps/workroom/"><img src="apps/workroom/assets/screenshot.png" alt="Workroom" width="100%"></a><br><b><a href="apps/workroom/">Workroom</a></b><br>Workroom: a persona works a canvas of instruments beside you, on a stage that turns to the work and back to you</td>
<td width="33%" valign="top"><a href="apps/assistant/"><img src="apps/assistant/assets/screenshot.png" alt="Mira, the iPhone's assistant" width="100%"></a><br><b><a href="apps/assistant/">Mira, the iPhone's assistant</a></b><br>Press the iPhone's Action button and Mira's live face floats over the Home Screen, with her call in the Dynamic Island</td>
</tr>
</table>
<!-- apps:end -->

Each app is a folder with its own README (how to run it, what it declares,
how it is built, its checks), a `src/` you can read top to bottom, its tools
in its own `src/tools/` (the definitions and the handlers, next
to the page that uses them), and a `server.mjs` that mints the session token
so your key never reaches the browser.

## Quickstart

You need Node 22, Chrome or another recent browser, and a Nuance API key
(`nk_…`).

```bash
git clone https://github.com/nuance-labs-ai/nuance-apps-lab.git && cd nuance-apps-lab
cp apps/concept-store/.env.example apps/concept-store/.env     # paste your nk_… key into NUANCE_API_KEY
npm install && npm run build --workspace @nuance-app-library/concept-store
node --env-file=apps/concept-store/.env apps/concept-store/server.mjs   # then open http://localhost:8810
```

Press **Come in · talk to Mira**, allow the microphone, and tell her what you
are shopping for. The web apps run the same way: copy the app's `.env.example`, build it,
start its `server.mjs`. Walkthrough also needs a key for the model that reads the code
(`ANTHROPIC_API_KEY`), and the iPhone assistant is built in Xcode; each app's README says how.

## Key concepts

- **The key stays on your server.** Your page never sees the API key. It asks
  your server for a session token, and your server mints one with the key.
- **Tools are declared at mint time.** The server names the tools (name,
  description, JSON Schema) when it mints the token, on the Nuance Live
  interface with a delegation that carries your instructions and tools. The
  page cannot add or change them, so nobody can point the persona at their own tools
  on your account.
- **The call and result loop.** The persona calls a tool; your page gets
  `{callId, name, arguments}` through `conversation.onToolCall`, does the
  work, and answers with `conversation.sendToolResult(callId, output)`. Every
  call gets exactly one answer, at once: an `{error: {message}}` when the call
  is bad, result parts when she needs to see a picture.
- **What happens later is context.** `conversation.append("thinking", text)`
  tells her quietly what just happened on screen (a timer rang, a card was
  closed) without taking a turn; she says it when nobody is talking.
- **The SDK speaks Nuance Live itself.** `createNuanceConversation` from
  `@nuancelabs/js-sdk` carries the session, her face and voice on its tracks
  and her tool calls. Each app keeps the few things the page still owns
  (her first turn, the transcript, a typed turn) in one file: `src/backend.js`
  in most apps, `src/persona-session.js` in hard-talk.

The whole story, with code, is in [docs/concepts.md](docs/concepts.md).

## What the apps show

Each row is something you can build with the API, and the place in an app where you can read it working.

### Tool calling

| What you can do | Where to read it |
|---|---|
| **Give the persona tools.** She calls the tools you define, such as searching the store or changing the scene | Every app. Start with `apps/concept-store/src/tools/` and `apps/concept-store/server.mjs` |
| **Show her a picture.** A tool returns an image and she describes what she sees | `apps/concept-store/src/mira.js` (the `look_closer` tool); `apps/assistant/ios/Assistant/Live/Wire.swift` |
| **Answer a tool call without making her speak** (`reply: false`) | `apps/hard-talk/src/app.js` (the `set_scene` tool) |

### Steering the conversation

| What you can do | Where to read it |
|---|---|
| **Make her speak first**, or say one thing on cue (`response.create`) | `apps/concept-store/src/backend.js`; `apps/walkthrough/src/call.js` |
| **Let people type to her** and have her answer aloud | `apps/concept-store/src/backend.js`, `apps/hard-talk/src/backend.js` |
| **Tell her what the person just did on screen**, such as closing a card, without interrupting the conversation (`append("thinking", …)`) | `apps/concept-store/src/mira.js` |
| **Let her hang up** after her goodbye (`end_call`) | `apps/walkthrough/server.mjs`, `apps/assistant/agent/agent.js` |

### Her picture and words on your page

| What you can do | Where to read it |
|---|---|
| **Put your own background behind her.** Her video comes on a green screen, and the page sets her in a scene of its own | `apps/hard-talk/src/persona-session.js` asks for it (`greenScreen: true`); `apps/hard-talk/src/backdrop.js` puts her in an office, and falls back when it is not offered |
| **Show live captions** of her words and the person's | `packages/live-transcript`, used in `apps/concept-store/src/backend.js` and `apps/hard-talk/src/persona-session.js` |

### Building and debugging

| What you can do | Where to read it |
|---|---|
| **Use your own AI model for the thinking.** She is the face and the voice, and another model works out each answer | `apps/walkthrough/server.mjs` (`delegation: { type: "client" }`) and `apps/walkthrough/src/call.js` |
| **Build a native iPhone app**, with no browser | `apps/assistant/ios/Assistant/Live/LiveSession.swift` |
| **Debug a call.** A panel of the transcript, every tool call and result, and raw events (`?dev=1`) | `packages/dev-panel`, in Concept Store, hard-talk and Workroom |

## Known limits

A tool request can occasionally fail on our side, more often when a tool takes
many values or lists. Mira says it didn't go through and usually tries again;
if she doesn't, ask her again. If your app needs every request to land, run
the tool calls on your own model: `apps/walkthrough` shows how
(`delegation: { type: "client" }` in `apps/walkthrough/server.mjs`). And tell
us what you hit, in an issue.

## The packages

Reference code the apps share. Read it, copy what you need, depend on it only
inside this repository.

| Package | What it does |
|---|---|
| `packages/token-server` | Mints session tokens from your server: tools and personality fixed at mint, origin check, rate limit, the key never logged. `createNuanceLiveSessionRoute` for Nuance Live, `createSessionTokenRoute` for a plain session. |
| `packages/avatar-media` | Gets the persona's picture and voice onto the page, waits through a queue, and says something when they never arrive. |
| `packages/live-transcript` | Her words and the person's, from the session's events, for captions. |
| `packages/dev-panel` | `?dev=1`: a panel showing the transcript, every tool call and result, and raw events. |
| `packages/say-box` | A typed-turn box for sessions that accept typed text. |
| `packages/green-screen` | The persona over a green screen: takes the green out of her video, and tells whether a frame really is over the green. |
| `packages/safari-support` | What older Safari needs to run the pages. |
| `packages/live-driver` | Starts and stops a session safely from a script that drives a page, as the apps' `scripts/play.mjs` do. |

## Build

```bash
npm run build     # builds every app's page
```

## Contributing

Pull requests are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md) for the
folder shape and the conventions. Security problems go to the
address in [SECURITY.md](SECURITY.md), not to a public issue.

## License

Apache-2.0; see [LICENSE](LICENSE) and [NOTICE](NOTICE). Third-party material is credited in [CREDITS.md](CREDITS.md).
