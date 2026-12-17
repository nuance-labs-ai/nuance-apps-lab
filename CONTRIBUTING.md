# Contributing

Thank you for reading this far. This repository is example code: the point of
every change is that a developer can read it and copy it. Keep that in mind
when you write.

## Install and build

```bash
npm install                 # once, at the repository root; links the workspaces
npm run build               # builds every web app's page into its public/
```

The iPhone assistant (`apps/assistant`) is built in Xcode; its README says how.

A pull request that touches an app should build, and the app should have been
played once with your own key.

## Adding an app

An app is one folder under `apps/`:

```
apps/<name>/
  README.md          the shape below
  package.json       name @nuance-app-library/<name>; depend on @nuancelabs/js-sdk at an EXACT version
  .env.example       every variable the server reads, with a comment each
  server.mjs         configuration only: the tools, the personality, the routes
  index.html         the page
  vite.config.js     outDir public/, a free port, the token route proxied to server.mjs
  src/app.js         opens the session, answers the calls, draws the page
  src/tools/         the tool definitions and their handlers, no DOM, no network
  assets/            pictures the README shows (assets/screenshot.png first), if you have any
```

The README opens with the title, one paragraph and the screenshot, then
**Run it**, **Environment** (a table of every variable) and **Tools declared**
(a table). `apps/hard-talk/README.md` is a good one to copy.

`src/tools/` is the part worth reading first in every app, so keep it pure: a
tool's definition (`{name, description, parameters}`), a handler that takes a
call's `arguments` and returns `{output, isError}`. The app decides *how* to answer a call; the
tools decide *what* the answer is. Tools live with their app, never in a
shared folder: copy what you need from another app's `src/tools/` rather than
importing it.

## Conventions

- **Answer every tool call**, exactly once, with its `callId`. A bad call gets
  an error result (`{error: {message}}`) that says what to do instead; never
  silence, never a throw.
- **The key stays server-side.** The page asks `server.mjs` for a session
  token; the server reads `NUANCE_API_KEY` from the environment, mints, and
  never logs or echoes the key. The page's `tools` and `personality` are
  ignored by the mint; only the server decides them.
- **Never put page text into the prompt.** Take an id or a number from the
  page, check it against a list you control, and write the sentence yourself.
- **Pin the SDK to an exact version**, not a range, in the app's
  `package.json`. A bump is its own pull request.
- **Attach both of the persona's tracks** through `packages/avatar-media`, on every
  event that might mean they exist, never once on a single event.
- **No secrets in the repository**, not even in examples: use
  obviously fake values (`nk_test`, `st_fake`) and hosts that do not resolve
  (`https://api.example.invalid`).
- Plain JavaScript, ES modules, Node 22, no build step for packages. Comments
  say why, not what.

## Pull requests

- One change per pull request, and it builds.
- Pull requests here are not merged in place. A maintainer may bring a change
  into the maintainers' repository and review it there; it then arrives in
  this repository with a later snapshot commit, with you credited as
  co-author, and the pull request is closed with a note.

## Reporting a problem

Open an issue with what you did, what you expected, what happened, the app
and the browser, and the console output. A security problem goes to the
address in [SECURITY.md](SECURITY.md) instead.
