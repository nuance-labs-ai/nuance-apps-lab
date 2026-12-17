# Working in this repository with a coding agent

This file is for an agent (Claude Code, Codex, Cursor or similar) asked to
read these apps, change one, or make a new one. A person reads
[README.md](README.md) first; an agent reads this.

## What this is

Example apps for the Nuance API. In every app, a Nuance AI persona talks with
someone over a live video call, and when she needs something only the app
can do she calls a tool the app declared. The page runs the tool and sends
the result back while she is still speaking. The API's own documentation is
at <https://docs.nuancelabs.ai>; read its Quickstart and Tools pages before
changing how any app talks to the API.

## The shape of every app

```
apps/<name>/
  README.md        what it is, Run it, Environment, Tools declared
  server.mjs       serves the page and mints the session token (the key never reaches the browser)
  src/backend.js   the one file that touches the SDK: connect, her first turn, the transcript, a typed turn (src/persona-session.js in hard-talk, src/call.js in walkthrough, src/session/live.js in workroom)
  src/prompt.js    her persona prompt and her tool instructions, fixed at mint (src/tools/prompt.js in hard-talk)
  src/tools/       each tool's definition and its handler, next to the page that uses them
  src/app.js       the page
  .env.example     every variable the app reads, with NUANCE_API_KEY first
```

Concept Store and hard-talk follow this shape most closely, and the larger
apps (walkthrough, workroom) spread the same parts over more files; the iPhone assistant (`apps/assistant`) is a
Swift app with a small token server, and its README says how it is laid out.
Read an app top to bottom in that order. `docs/concepts.md` explains the
loop with code.

## The rules that matter most

1. **The key stays on the server.** `server.mjs` mints a session token with
   `createNuanceLiveSessionRoute` from `packages/token-server`; the page asks
   that route and never sees `NUANCE_API_KEY`. Never interpolate anything the
   page sent into a prompt.
2. **Tools are declared at mint.** Name, description and JSON Schema go in the
   mint, with the persona prompt and the tool instructions. The page cannot
   add tools later.
3. **Every call gets one answer, at once.** `conversation.onToolCall` gives
   the page `{callId, name, arguments}`; the page answers with
   `conversation.sendToolResult(callId, output)`. A bad call is answered with
   `{error: {message}}`, never thrown. A tool that only changes the page
   passes `{reply: false}` so she does not take a turn over it.
4. **The page owns the state; she narrates it.** Keep the game, lesson or
   session as a state machine in the page or on the server. Write each tool
   result as the facts and the next line she should say. Things that happen
   later (a timer rang, a card closed) go to her with
   `conversation.append("thinking", text)`.
5. **Say it the way the docs say it.** The persona calls your tools; your
   page runs them. Use the API documentation's words for things in prompts,
   comments and READMEs.

## Run an app

```bash
cp apps/<name>/.env.example apps/<name>/.env   # paste your nk_… key into NUANCE_API_KEY
npm install
npm run build --workspace <the "name" in apps/<name>/package.json>
node --env-file=apps/<name>/.env apps/<name>/server.mjs
```

The README of each app says which port it serves. Allow the microphone and
press the page's start button.

## Make a new app

Copy the app that is closest to what you want (concept-store for tools that change
a screen and a site with a bag and checkout, hard-talk for a page that reads
both sides' words and sets her over its own background, walkthrough for a page
that answers her requests with its own model, workroom for a persona who works
a canvas beside the call, assistant for a native iPhone app).
Keep the shape above. Then:

1. Write `README.md` in the shared shape before anything else, so the tools
   and the environment are decided on paper.
2. Put each tool's definition and handler in `src/tools/`, with no DOM and no
   network in them.
3. Build it, then play it: a session with your own key, start to
   finish, on a laptop and on a phone.

See [CONTRIBUTING.md](CONTRIBUTING.md) for conventions.

## Build

```bash
npm run build              # every workspace
```

A change is not done until it builds and the app has been played once.
