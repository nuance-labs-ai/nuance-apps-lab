# Workroom: a reading guide

This page is for a developer who is new to the code and wants to know how the app uses the Nuance API and what to copy. It does not replace the [README](../README.md), which is the full specification. Every path below is relative to `apps/workroom/` unless it starts with `packages/`.

## What this app is

Workroom is a web page where Mira, a persona with live video and voice, sits beside a work canvas. You ask aloud, or type, and she builds a spreadsheet, slides, a whiteboard drawing or a small code project by calling tools that the page defines and answers. In this guide, as in the README and the code comments, "she" and "her" mean Mira, and "the person" is the human on the call.

The example of using the API is small: one server route that mints a session and declares the tools, and a page that connects through the SDK, answers each tool call and sends her short notes. The rest is the product built around that: drawing each change at a pace you can watch, a stage that turns between two layouts, a set of rules that reads the talk, demos, a tuning panel, a copy of the canvas for a phone, and a pen for pointing.

## One call, end to end

From pressing Start to a cell changing on the sheet while she speaks:

1. **You press Start.** `createPanel` in `src/persona/panel.js` passes the press to `start` in `src/app.js`, which loads `src/session/live.js`, calls `createLiveSession` and then the session's `start`.
2. **The page asks this server for a session.** In `src/session/live.js`, `start` first opens the microphone (`checkMicrophone`), then `mint` sends `POST /nuance-live-session` (the constant `SESSION_ROUTE`) with an opaque visitor id (`endUserId`) and gets back `{token, host}`.
3. **The server mints with the key and declares the tools.** `createHandler` in `server.mjs` builds that route with `createNuanceLiveSessionRoute` from `@nuance-app-library/token-server`. It passes the persona and her prompt (`personality`), her tool instructions (`delegationInstructions`), the step limit (`maxOutputTokens`, from `stepTokens`) and the fifteen tools (`TOOLS` from `src/tools/definitions.js`, checked by `mintedTools`). `NUANCE_API_KEY` stays in the server's environment and is never sent to the page.
4. **The page connects through the SDK.** Back in `start`, the SDK's `createNuanceConversation` (from `@nuancelabs/js-sdk`) is given the token as a function, the minted `host` and `mediaDevices: { cameraEnabled: false }`. Before `connect()` the page subscribes three listeners: `onInterfaceEvent` (handled by `hear`), `onToolCall` (handled by `called`) and `onChange` (handled by `changed`).
5. **She speaks first.** When the interface event `session.started` and the SDK event `avatar-presented` have both arrived, `openIfDue` sends a note that says how the canvas stands, then one `response.create`.
6. **You ask for a table and she calls a tool.** While she talks, a task of hers calls `sheet_write`. The SDK hands the call to `called`, which records it and passes it to `desk.call` with `paced: true`. Meanwhile `createNormalizer` in `src/session/normalize.js` turns the session's events into the page's own signals (`work.start`, `agent.words` and so on).
7. **The desk applies the call to an instrument and answers.** In `src/desk/desk.js`, `call` puts the call in line and `run` hands it to `handle` in `src/instruments/sheet/tools.js`. There `sheetWrite` turns the arguments into ops and applies them to the sheet's model (`createSheet` in `src/instruments/sheet/model.js`). The result carries beats, which `src/desk/performer.js` plays one at a time while the view (`createView` in `src/instruments/sheet/view.js`) draws them: the cells fill in on screen. When the drawing is done, `settle` in `src/session/live.js` sends the answer back with `sendToolResult`.
8. **You change a cell by hand and she is told.** The desk emits `hand`. The listener set up in `start` (`desk.on("hand", …)`) marks a note as due, and as you next speak or type, `sendNoteIfDue` sends `canvasLine` (from `src/prompt.js`) through `quiet`: a `session.thinking.append` event, sent with `sendInterfaceEvent`. She reads it and is not asked to speak.
9. **The call ends.** Your End press runs `end`, which calls `over`; `over` puts the call's end on the bus and calls the SDK's `disconnect()`. An end made by the service arrives as `session.closed` (in `hear`) or as the SDK's `session-ended` (in `changed`) and takes the same path. `ending` chooses the line you are shown.

## Read these files in this order

1. `server.mjs` (about 250 lines). The whole server side of the API use. Look at what is passed at mint time and what is checked before the server listens. Read `createHandler`, `mintedTools` and `stepTokens` first.
2. `src/tools/definitions.js` (about 30 lines). The one list of tools, shared by the server and the page. Read `TOOLS`, then follow one import: `canvas` in `src/desk/tools.js` (about 260 lines) shows a tool as a name, a description and a JSON Schema, next to the function that runs it.
3. `src/prompt.js` (about 280 lines). Every word she is sent. Read it for structure only: `VOICE_PROMPT` is her prompt, `BACKEND_INSTRUCTIONS` is her tool instructions, and functions such as `canvasLine`, `heldLine` and `resumedLine` word the notes sent during a call.
4. `src/session/live.js` (about 1,700 lines). The page side of the API use, mixed with this app's own holds and retries. Use the map below.
5. `src/desk/contract.js` (about 220 lines, types only). What a session gives the desk and gets back. Read the typedefs `Call`, `Answer` and `Desk`.
6. `src/desk/desk.js` (about 2,000 lines). Read the header comment, then `createDesk` and, in the object it returns, `call`; then the inner function `run`. Skip the rest at first.
7. `src/instruments/contract.js` (about 250 lines, types only). What every instrument must provide. Read the typedefs `Instrument`, `Beat`, `ToolSet` and `InstrumentKit`.
8. `src/instruments/sheet/tools.js` (about 400 lines), with `src/instruments/sheet/model.js` and `src/instruments/sheet/view.js` beside it: one instrument end to end. Read `definitions`, `handle` and `sheetWrite`, then `createSheet` in the model and `createView` in the view.
9. `src/app.js` (about 700 lines). The wiring between the session, the desk and the stage. Read `start`, `act` and the listener passed to `bus.on`.

### A map of `src/session/live.js`

Everything of interest is a function inside `createLiveSession`. These are the API seam, in the order to read them:

| Function | What it does |
| --- | --- |
| `createLiveSession` | Builds one session and returns `start`, `end`, `say`, `hold`, `nudge` and `mark`. |
| `mint` | Asks this server for a session: `POST` to `SESSION_ROUTE`. |
| `start` | Microphone, `mint`, the SDK's `createNuanceConversation`, the three subscriptions, `connect()`. |
| `hear` | Receives every interface event (`session.started`, `response.event`, `error`, `session.closed`) and feeds the normalizer. |
| `changed` | Receives the SDK's own events (`state-changed`, `avatar-presented`, `session-ended`). |
| `openIfDue` | Her first turn: one `response.create`. |
| `called`, `settle` | A tool call arrives and goes to `desk.call`; its answer goes back once with `sendToolResult`. |
| `send`, `post`, `quiet` | Everything the page sends her goes through `sendInterfaceEvent`. `quiet` sends a note as `session.thinking.append`. |
| `sendNoteIfDue`, `hold`, `nudge`, `mark` | The four kinds of note: the canvas changed by hand, work is held or resumed, she may ask about stopped work, the person pointed at something. |
| `say` | Typed words: a `response.item.create`, then `ask` sends `response.create`. |
| `end`, `over`, `drop` | Hanging up, an end made by the service, and letting go of the call's parts. |

You can skip the rest on a first read: `resend`, `strand`, `completed`, `lose` and `giveUp` (results that did not go, and steps the session dropped); `askLater`, `askRefused`, `instruct` and `unanswered` (retries for typed words); `tryMic` and `voice` (the microphone gate); `sendMark` and `withTheirWords` (when a pen mark is told); `createHub` and `mountPanel` (the developer panel); `mintProblem`, `connectProblem`, `waiting` and `ending` (the lines shown to the person).

## If you only want one thing, copy this

| You want | File | Function |
| --- | --- | --- |
| To mint a session without the key reaching the browser | `server.mjs`; `src/session/live.js` | `createHandler` on the server, `mint` on the page |
| To declare tools at mint time | `src/tools/definitions.js`; `server.mjs` | `TOOLS`, checked by `mintedTools` and passed as `tools` |
| To receive a tool call and answer it exactly once | `src/session/live.js` | `called` and `settle` (the `open` map holds each call until it is answered or lost) |
| To tell the persona quietly what changed on screen | `src/session/live.js`; `src/prompt.js` | `quiet` and `sendNoteIfDue`; `canvasLine` words the note |

## Glossary

The code and its comments use ordinary words in fixed senses. "Model" in `src/instruments/*/model.js` means an instrument's data, never an AI model.

| Term | Meaning | Where it lives |
| --- | --- | --- |
| she, her | Mira, the persona on the call. Comments also say "the persona". | `NAME` and `PERSONA_ID` in `src/prompt.js` |
| the person, the user | The human on the call. Comments say "the person"; text written for her to read says "the user". | `src/prompt.js` |
| session | One call. A live session is a real call through the SDK; a scripted session plays a demo with nobody on the other end. | `src/session/contract.js` |
| mint | To get a short-lived session token from the API. Only the server does it, with the key. | `server.mjs` |
| task | One piece of work she starts in answer to a request. It runs beside her talk and makes the tool calls. Session events name it by `delegation_id`. | `src/session/normalize.js` |
| step | Two senses. A step of a task is one batch of tool calls written together, before any of their answers is read. The desk's `step` event and the `work.step` signal mean one tool call that ran. | `src/session/live.js`, `src/desk/contract.js` |
| hand off, handed off | She starts a task for a request. The page sees it as the signal `work.start`. | `src/signals/signals.js` |
| the desk | The object between a session and the instruments. It takes each tool call, applies it, paces the drawing and gives back the answer. | `src/desk/desk.js` |
| canvas, surface, front | The canvas is the panel that holds the instruments. The surface is the element they are drawn in. The instrument "in front" is the one whose tab is showing. | `index.html`, `src/desk/desk.js` |
| instrument | One of the four things on the canvas: sheet, slides, board, code. Each is a folder with a model, tools and a view, exported together as a kit. | `src/instruments/` |
| model, view | A model is an instrument's data and the changes it takes (the sheet's cells, the board's shapes), with no DOM. A view is the DOM half: it draws a model and lets the person edit it. | `src/instruments/*/model.js`, `src/instruments/*/view.js` |
| truth, shown | The pair of copies the desk keeps of each instrument's model. `truth` changes the moment a call is applied. `shown` is what the view draws, and catches up beat by beat. | `src/desk/desk.js` |
| op, beat | An op is one change to a model as plain JSON. A beat is one visible step of a change: an op, where her cursor is, and a weight. Also: a short wait (`HAND_BEAT`), and in `remote.mjs` a keep-alive message (`BEAT_MS`). | `src/instruments/contract.js` |
| ref, place | A ref is the text name of a spot on an instrument, as the tools take it (`Sheet1!B2:D8`, `3#title`). A place is one thing that can be set, such as a cell's content or a slide's title. | `src/instruments/contract.js` |
| made, drawn, answered | Three moments of a tool call. Made: applied to `truth`. Drawn: its beats have played on `shown`. Answered: its result has gone back. | `src/desk/desk.js` |
| queue, the line | The queue is the list of beats waiting to be played. The line (`lined`) is the tool calls that have arrived and are not made yet. | `src/desk/performer.js`, `src/desk/desk.js` |
| paced | In a live call each tool call is made when the one before it has been drawn, and answered when it has been drawn itself. | `src/desk/contract.js` |
| hand, by hand | "Her hand" is the persona's cursor on the canvas. "By hand" is the person editing an instrument directly. The desk's `hand` event reports such an edit; the `hands` signal is any press or key of the person's. | `src/desk/cursor.js`, `src/signals/signals.js` |
| hold, release, resume | A hold is the page keeping work back: tool calls wait unanswered and the drawing freezes. A release lets the work resume. A stop is different: it is her own `canvas_stop` call, and ends tasks. | `src/desk/desk.js`, `src/attention/director.js` |
| nudge | When work the person stopped has sat in silence for a while, she is told once that she may ask whether to pick it back up. | `src/session/live.js` |
| quiet line, note | Text the page sends her during a call. She reads it and is not asked to speak. | `quiet` in `src/session/live.js` |
| told | She has been sent a quiet line about something. Flags such as `heldTold` and `lastTold` keep the page from saying it twice. In the desk, `told` is the helper that puts a place into words. | `src/session/live.js`, `src/desk/desk.js` |
| learned | A task has read an instrument in full with `canvas_read`, so its later steps count as knowing what the person changed there. | `src/desk/desk.js` |
| owed | Something that should have gone and did not, kept to send later: a tool result, a quiet line, an answer to typed words (`noteOwed`, `askOwed`). | `src/session/live.js` |
| signal, bus | A signal is one fact about the call in the page's own vocabulary (`user.words`, `work.start`, `call.end`). The bus delivers signals to whoever listens. | `src/signals/signals.js` |
| attention model | Rules and word lists that read the signals and decide the stage's pose and whether work is held. A pure function, not an AI model. | `src/attention/director.js` |
| stage, pose, glance | The stage lays out her panel and the canvas. It has two poses: flat (side by side) and depth (folded back while she works). A glance turns her panel part of the way toward the person. | `src/stage/stage.js` |
| pen | Two pens, both the person's. The vanishing pen draws over the whole page for pointing; its ink fades and changes nothing. The board's pen is a tool on the board whose ink stays. | `src/pen/pen.js`, `src/instruments/board/view.js` |
| ink | Ink that stays is part of the board's model: a line drawn by hand, a ring or a word. Vanishing ink is only ever on screen. | `src/instruments/board/ink.js` |
| ring | Three things: the short-lived ring her cursor puts round a place she shows with `canvas_show`; a ring in ink she draws on the board with `board_put`; a ring the person draws with the vanishing pen. | `src/desk/cursor.js`, `src/instruments/board/ink.js`, `src/desk/read.js` |
| mark, reading | A mark is one or more strokes of the vanishing pen. The desk reads what it lies on (a `Reading`) and she is told in a quiet line. | `src/desk/read.js`, `src/session/live.js` |
| demo, stand-in | A demo is a call played from a script, with no key and no network. A stand-in takes the place of a real part: the scripted voice that answers what you type in a demo, or a fake in a test. | `src/session/demos.js`, `src/session/scripted.js` |
| lab, timeline | The lab is a panel on the page that plots what the attention model decides, with a slider for each of its numbers. A timeline is a labeled list of signals used to grade the model. | `src/lab/`, `src/attention/scenarios/` |
| remote, device, the big screen | The remote is a copy of the canvas on a phone or tablet (a device). The big screen is the page that runs the call. | `remote.mjs`, `src/remote/` |
| the room | Three things, by file: the space the two panels stand in; the SDK's connection ("the room cannot send"); a relay's room that devices join. | `src/stage/stage.css`, `src/session/live.js`, `remote.mjs` |

## The folders

- `server.mjs`: the HTTP server. It mints sessions at `/nuance-live-session`, serves the built page, takes the page's reports at `/debug` and answers `/health`.
- `remote.mjs`: the relay for the remote canvas, on a second port that opens only when you share.
- `index.html`, `remote.html`: the two pages, the main one and the one a device opens.
- `src/app.js`: the page's wiring. It makes the parts and connects them; nothing is decided there.
- `src/prompt.js`: her prompt, her tool instructions and the wording of every note.
- `src/tools/`: one file, the list of tools the session is minted with.
- `src/session/`: the live session, the scripted session and its demos, the normalizer, the microphone gate.
- `src/signals/`: the signal types and the bus.
- `src/desk/`: the desk, its performer and cursor, the canvas's own four tools, the mask every outgoing text passes through (`src/desk/safe.js`), and the reading of pen marks.
- `src/instruments/`: the four instruments (`sheet`, `slides`, `board`, `code`) and the contract they keep.
- `src/attention/`: the attention model, its word lists (`src/attention/lexicon.js`), its numbers (`src/attention/thresholds.js`) and labeled timelines.
- `src/stage/`: the two poses and the motion between them.
- `src/persona/`: her panel and the call's controls.
- `src/pen/`: the vanishing pen.
- `src/lab/`: the tuning panel for the attention model and the stage's camera.
- `src/remote/`: both halves of the remote canvas, the big screen's and the device's.
- `src/styles/`, `src/style.css`: design tokens and page styles. `src/icons/`, `src/stills/`: the page's icon and a still picture of her.
- `scripts/`: tools run by hand: screenshots, browser checks of the pen, scoring of the attention model (`scripts/score.mjs`) and a scripted check of a live call (`scripts/play.mjs`).

## What you can skip at first

None of these is needed to understand how the app uses the API:

- The attention model, the stage and the lab: `src/attention/`, `src/stage/`, `src/lab/`.
- The remote canvas: `remote.mjs`, `remote.html`, `src/remote/`.
- The vanishing pen and the reading of its marks: `src/pen/`, `src/desk/read.js`, `src/desk/plane.js`.
- The demos and the scripted session: `src/session/demos.js`, `src/session/scripted.js`.
- The microphone gate: `src/session/mic.js`.
- The other three instruments, and the sheet's formulas (`src/instruments/sheet/formulas.js`).
- In `src/desk/desk.js`: the bookkeeping that keeps a tool call from writing over what the person changed by hand (`byHand`, `learned`, `crosses`) and the undo trails.
- In the README: everything outside "Run it", "Where the API integration lives", "Tools declared" and "How it is built".
