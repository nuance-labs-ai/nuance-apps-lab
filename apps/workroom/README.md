# Workroom

Mira, an AI persona with live video and voice, sits beside a work canvas and
works it while you talk. The canvas holds four instruments: a sheet, slides,
a board and a small code project with a preview. You direct by voice or by
typing; she calls the instruments' tools, and the page plays each
change out so the work reads as her doing it.

![Workroom during a call: Mira on the left, saying what she made, and beside her the four slides she has just written](assets/screenshot.png)

The page has two poses. Flat is an ordinary page: you and she talk, or you
work the canvas by hand. In depth both panels fold back and the canvas turns
to her: she is working, and you watch and steer. The canvas takes your hand
in either pose, since a quick fix beside her is steering too; working on it
for a few seconds brings the stage flat. An attention model reads the call (who is
speaking, what was said, what the work is doing) and decides which pose the
stage is in and whether the work is held while you two talk.

It is built for a 32-inch desktop screen first, and for a laptop window.

If you are new to the code, start with the [reading guide](docs/reading-guide.md).

## Run it

```bash
npm install                                        # from the repository root
cp apps/workroom/.env.example apps/workroom/.env   # paste your nk_… key
npm run build --workspace @nuance-app-library/workroom
npm start --workspace @nuance-app-library/workroom # http://localhost:8866
```

Node 22 or later, and a desktop Chromium browser with a microphone. There is
no camera: the page never asks for one. `?dev=1` opens the developer panel.

**Without a key** the page loads and every demo plays: pick one in the list
beside Start. The server says so as it
starts (`NUANCE_API_KEY is not set: the page will load, but no session can
start.`), `/nuance-live-session` answers 503 with `{"error": "no API key is
configured"}`, and Start on a live call tells you "Calls aren't set up here
yet. The page's API key needs checking."

**Which host.** With no `NUANCE_API_HOST` the server mints on the production
API, `https://api.nuancelabs.ai`, which is where a production key is good.
Set the key and nothing else.

While editing, `npm run dev --workspace @nuance-app-library/workroom` serves
the page with hot reload on http://localhost:8867 and sends the server's
routes to `server.mjs` on 8866, so run both.

The picker beside Start chooses the call: a live one, or a demo. The Stage
control holds a pose by hand; Auto follows the attention model. The Lab
button opens the model's trace and thresholds. The Remote button puts a copy
of the canvas on a phone or tablet, to read and to work on by hand. The Vanishing pen button, and the key V, take up
a pen for pointing while you talk, whose ink goes by itself; the Board has a
pen of its own, whose ink stays.

A live call holds the account's one conversation at a time, and lasts at most
about ten minutes.

## Environment

| Variable | Required | What it is |
| --- | --- | --- |
| `NUANCE_API_KEY` | for a live call | A platform API key (`nk_…`). Read by `server.mjs` only; never reaches the browser. Without it the page loads and the demos play. |
| `NUANCE_API_HOST` | no | The API host. Leave it out with a production key. |
| `NUANCE_PROFILE` | no | A profile name, if you were given one. It is not sent while the mint names a persona, which this one does: a persona runs on its own. |
| `NUANCE_LIVE_MODEL` | no | The model named on the session's delegation, where the instrument calls are made. Left out, the token server's default. |
| `WORKROOM_EFFORT` | no | How much thought goes into each step of a task: `none`, `minimal`, `low` (the default), `medium`, `high`. The thinking is written inside the step limit, so a higher one leaves less of a step for its calls. |
| `WORKROOM_STEP_TOKENS` | no | The most that may be written in one step of a task, the thinking included: a whole number from 3500 to 5000, 4000 by default. |
| `NUANCE_ALLOWED_ORIGINS` | no | Other origins that may ask this server for a session, comma-separated. Local ports are allowed outside production. |
| `PORT`, `HOST` | no | Default to 8866 on 127.0.0.1. |
| `WORKROOM_REMOTE_PORT` | no | Where the remote canvas listens on the network once it is shared: 8868 by default. Nothing listens there before. |
| `DEBUG` | no | `1` prints every tool call, result, hold, nudge and problem the page reports. |

## Where the API integration lives

Four places, if you are lifting the call into a page of your own:

- **The token is minted in `server.mjs`**: `createHandler` builds the route
  with the token server's `createNuanceLiveSessionRoute` (the persona, her
  prompt, her tool instructions, the tools, the step limit) and serves it at
  `POST /nuance-live-session`. The key is read there and nowhere else.
- **The page connects in `src/session/live.js`**: `mint()` asks this server
  for `{token, host}`, and `start()` hands both to the SDK's
  `createNuanceConversation` (the token as a function), subscribes with
  `onToolCall`, and calls `connect()`.
- **The tools are defined in `src/tools/definitions.js`**, which lists the
  canvas's own four (`src/desk/tools.js`) and each instrument's
  (`src/instruments/<name>/tools.js`): a name, a description and a JSON
  Schema each. The server mints with that list.
- **A call is answered in `src/session/live.js`**: `called()` hands it to
  the desk (`desk.call` in `src/desk/desk.js`, which runs the instrument's
  handler) and sends what comes back with `sendToolResult`. What happens
  later reaches her as a quiet note (`quiet()`, a `session.thinking.append`),
  and her first turn is one `response.create`.

`src/session/live.js` also holds the holds, the nudges and the pacing of
this app, so it is long; the four functions above are the part every app
needs. `src/prompt.js` has every word she is sent.

## Tools declared

Fifteen function tools, minted into a `responses` delegation with several
calls allowed in a step. A session runs at most sixteen, and `server.mjs`
refuses to start with more, with a name the persona's own tools take, or with
two that share a name. The mint takes a tool at its top level as a type, a
name, a description and parameters and nothing else; the hints (read-only,
safe to repeat) go with the delegation's copy, and the token server's route
leaves them out of the top-level one.

| Tool | What the page does |
| --- | --- |
| `canvas_show` | Brings an instrument to the front, and a place on it into view. |
| `canvas_read` | Answers with one instrument as compact text. |
| `canvas_undo` | Takes back the last request's changes, or puts them back. |
| `canvas_stop` | Stops the work on the canvas. |
| `sheet_write` | Writes values and formulas: a block of cells, single cells, or both. |
| `sheet_format` | Changes how cells look over a range, a column or a row. |
| `sheet_edit` | Changes the sheet's structure: rows and columns, sort, fill, clear, freeze. |
| `slides_write` | Sets one slide: layout, title, bullets, picture placeholder, notes. |
| `slides_edit` | Moves, deletes or duplicates a slide, or sets the deck's theme. |
| `board_arrange` | Puts a group of items on the board and lays them out. |
| `board_put` | Adds or changes one item, or one arrow between two; or draws in ink a ring round a thing, or a word beside a line. |
| `board_change` | Recolours, moves or removes several items together; rubs ink out. |
| `code_write` | Creates or replaces one whole file of the project. |
| `code_patch` | Replaces an exact piece of text in one file. |
| `code_run` | Reloads the preview and reports what it printed. |

The list is `src/tools/definitions.js`: the canvas's own four from
`src/desk/tools.js`, then each instrument's from
`src/instruments/<name>/tools.js`. The models and tools hold no DOM, network
or SDK import.

## Known limits

A request to make something can occasionally fail on the service's side, more
often when a tool takes many values or lists, as the sheet's do. Mira says it
didn't go through and usually tries again; if she doesn't, ask her again. An
app that needs every request to land can run the tool calls on its own model,
as the Walkthrough app does (`delegation: { type: "client" }` in its
`server.mjs`).

## Credits

Built by Nuance Labs on the Nuance SDK (`@nuancelabs/js-sdk`).
