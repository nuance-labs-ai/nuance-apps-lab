# Walkthrough: reading guide and glossary

Start here if you are new to this code. The [README](../README.md) is the
specification and stays the reference. This page says which few files show
how the app uses the Nuance API, in what order to read them, and what the
code's own words mean. Every path is from `apps/walkthrough/`.

## What this app is

A person talks with a persona, a live voice-and-video character served by
the Nuance API, and asks how some code works. The persona cannot read code,
so she hands each question to the page. The page asks this app's server,
where the app's own model (a Claude model, which the code calls the brain)
reads the code and answers with a walkthrough: a few stops, each a file, a
range of lines and the words for them. The board lights each stop while the
persona explains it aloud.

"She" and "her", in the code and in this guide, are the persona, Mira. "The person" is the human on the call.

The example of using the API is small: `server.mjs` mints a session,
`src/call.js` connects and talks to the persona, and `src/desk.js` answers
her hand-offs. The rest is the product built around that: the board, the
project's map, the notebook, the board on a phone, making new projects and
reading pull requests.

## One call, end to end

1. **Start.** The person presses Start. `start` in `src/app.js` calls `mint`
   in `src/call.js`, which sends `POST /session` with the visitor's id, the
   persona picked, the thread the page had (or none), the project, and what
   the page can show (`SHOWS`).
2. **Mint.** `session` in `server.mjs` checks the origin (`mayAsk`) and a
   rate limit, then calls `mintSessionToken` from
   `@nuance-app-library/token-server` with `NUANCE_API_KEY`, the persona's
   prompt (`voicePrompt` in `src/prompt.js`) and `SETUP`. `SETUP` declares
   what the persona may do: `delegation: { type: "client" }` (she hands
   requests to the page) and `runtime_tools: { end_call: true }` (she may
   hang up). The server also opens a thread for the brain
   (`threads.resume`). The page gets back `token`, `host`, `persona`,
   `opening` and `brain.thread`. The key never leaves the server.
3. **Connect.** `createCall` in `src/call.js` gives the token and the host to
   `createNuanceConversation` from `@nuancelabs/js-sdk`. Back in `start`,
   the page listens with `conversation.onInterfaceEvent` (handled by
   `onLive`) and `conversation.onChange` (handled by `onChange`), attaches
   her picture and voice (`createAvatarMedia`, `media.listenTo`) and calls
   `conversation.connect()`.
4. **She opens.** When `onChange` sees `avatar-presented`, the call is live.
   `open` in `src/call.js` sends `response.create` with the server's opening
   note as `instructions`, and she greets the person.
5. **Hand-off.** The person asks a question. The persona says she is looking
   and hands the request to the page: the session sends
   `session.delegation.created`. `onLive` gives the delegation's id to
   `handOff` in `src/desk.js`. The person's words arrive as
   `session.input_transcript.delta` and `session.input_transcript.done`, and
   `src/transcript.js` keeps them.
6. **Ask the brain.** The desk first asks whether the page can answer alone
   (`own` in `src/app.js`: "go on", "show me the code"). If not, `pump` in
   `src/desk.js` takes the lines the brain has not read, the attached files
   and what the board shows, and `think` in `src/think.js` sends them as
   `POST /think`.
7. **Stops come back.** `createThinkRoute` in `src/brain/route.js` runs one
   turn of the model (`think` in `src/brain/fable.js`) and streams it back
   as `text/event-stream`: `start`, the turn's own events (`tool`, `walk`
   and the rest, listed in `src/brain/turn.js`), then `say` and `done`, or
   `error`. The model's `walkthrough` tool call is checked by
   `walkFrom` in `src/brain/tools.js` (real files, real lines, words that
   can be said aloud) and reaches the page as a `walk` event with its
   stops. `onTask` in `src/app.js` hands each event to the board and the
   notebook.
8. **Tell the persona.** While the turn runs, the desk may send her a few
   progress notes (`progress` under `tell` in `src/call.js`: a
   `session.thinking.append` that names the delegation). When the turn ends,
   `result` sends the `say` line as `session.commentary.append` with the
   same `delegation_id`. That closes the hand-off, and she says the line in
   her own words. Then `guide.begin` plays the walkthrough. For each stop,
   `src/guide.js` lights it on the board and sends `response.create` with
   the stop's note (`noteFor`) as `instructions`. It reads
   `session.output_transcript.delta` and `session.output_audio.done` to
   know when she has explained the stop, and moves to the next.
9. **End.** The End button calls `hangUp` in `src/app.js`, which calls
   `conversation.disconnect()`. A call that ends by itself (its time is up,
   the network drops, she hangs up) reaches `onChange` as `session-ended`.
   Either way `over` closes the desk and stops her picture and voice. The
   thread stays on the server for a while, so the next call from the same
   page can pick up what the board holds.

## Read these files in this order

| # | File | Size | What to look for | Read first |
| --- | --- | --- | --- | --- |
| 1 | `src/call.js` | 160 lines | The whole session seam. Every event the page sends the persona is written here, and nowhere else. | `mint`, `createCall`, `tell` |
| 2 | `server.mjs` | 530 lines | Only two things matter at first: what the session is minted with, and what the page is sent back. The rest wires the app's other routes. | `SETUP`, `session`, `answer` |
| 3 | `src/prompt.js` | 80 lines | What the persona is told: when to hand off, how to explain a stop, what to do with a quiet note. Also the list of faces. | `voicePrompt`, `openingNote`, `personaFor` |
| 4 | `src/app.js` | 1,850 lines | Do not read it top to bottom. It connects every part of the page. Read only the call's path, in the order given. | `start`, `onChange`, `onLive`, `openDesk`, `hangUp` |
| 5 | `src/desk.js` | 430 lines | How every hand-off gets exactly one answer: a queue, one request at a time, with a hand-off that brings no new words joined to the request it repeats. | `createDesk`, `handOff`, `pump`, `TOLD` |
| 6 | `src/think.js` | 50 lines | The page's side of a streamed answer from your own server. `src/events.js` (about 60 lines) splits the stream into events. | `think`, `createEventReader` |
| 7 | `src/brain/route.js` | 720 lines | The server's side of the same stream. Read the first route only: how a turn's events are sent, and how its last message becomes the `say` line. | `createThinkRoute`, `openStream`, `guarded` |
| 8 | `src/guide.js` | 380 lines | How the board stays in step with her voice. The session does not say which reply answers which note, so the guide reads her reply. | `createGuide`, `noteFor`, `hear` |
| 9 | `src/brain/tools.js` | 1,050 lines | The tools the app's own model may call, and the check that every stop passes before it reaches the board. | `TOOLS`, `walkFrom`, `createTools` |

After those, three more files show what a live call needs beyond the plain
case: `src/pledge.js` (she said she is looking and handed nothing off),
`src/late.js` (an answer that comes long after its hand-off) and
`src/pair.js` (telling her, quietly, where the person went on the board).

## If you only want one thing, copy this

| You want to | Read and copy | In |
| --- | --- | --- |
| Mint a session without the key reaching the browser | `session` and `SETUP` on the server; `mint` on the page | `server.mjs`, `src/call.js` |
| Connect and end a call | `createCall`; then `start`, `onChange` and `hangUp` | `src/call.js`, `src/app.js` |
| Answer a hand-off | The `session.delegation.created` lines of `onLive`; `handOff`; then `result` and `say`, which also deal with a delegation the session no longer has (`invalid_delegation_id`) and a line it will not take (`instructions_refused`) | `src/app.js`, `src/desk.js`, `src/call.js` |
| Tell the persona something quietly, ask her to speak, or stop her | Under `tell`: `context` (an append with no delegation, nothing she has to say), `stop` and `offer` (`response.create` with `instructions`), `hush` (`session.output_audio.interrupt`) | `src/call.js` |

## Glossary

| Term | What it means here | Where it lives |
| --- | --- | --- |
| she, her | The persona on the call, whichever face is picked. The human is "the person", or "they". | `src/prompt.js` |
| the page | The browser app that holds the call. It is also what the persona hands her requests to. | `src/app.js`, `index.html` |
| the brain, the model, her partner | The app's own model: a Claude model that the server runs to read the code and write the answer. It is this app's, not part of the Nuance API. Comments written from the persona's side call it her partner. | `src/brain/`, `src/brain/fable.js` |
| stand-in, live | The stand-in is the fixed demo answer the server gives when it has no key for the model (`hasCredentials`, usually `ANTHROPIC_API_KEY`); the brain's `live` is then false. A call is also "live" once she is on screen. | `src/brain/standin.js`, `server.mjs` |
| hand-off | The persona passing a request to the page: a `session.delegation.created` event, with a delegation id that the answer must name. | `src/call.js`, `src/desk.js` |
| tell, told | What the page sends the persona. `tell` is the set of functions that send it. `TOLD` holds the fixed lines for a request with no answer of its own: it failed, the person stopped it, or an answer she already has covers it ("covered"). | `src/call.js`, `src/desk.js` |
| desk | The queue between the persona and the brain: one request at a time, each reported back under the hand-off it answers. | `src/desk.js` |
| request, question, task | One piece of work for the brain. The page and the notebook say "question", the desk says "request", the types say `Task`. | `src/desk.js` |
| thread | The server's memory of one conversation, for the brain: its history, its project and what its page can show. `POST /session` opens it and every `POST /think` names it. (`src/board/thread.js` is something else: how the board moves between levels.) | `src/brain/threads.js` |
| turn | One run of the model for one request, tool calls included. Also a person's or the persona's turn to speak. | `src/brain/turn.js` |
| walkthrough, walk | The usual answer: a title and an ordered list of stops. Events and types say `walk`. | `src/brain/tools.js` |
| stop | One step of a walkthrough: a file and a range of its lines, or one part of the map, with a label and the words for the persona (`say`). | `src/brain/tools.js`, `src/guide.js` |
| say, lead-in | `say` is the line the server gives the persona when a turn ends. With a walkthrough it is cut to a lead-in: one line, said before the stops. | `src/brain/route.js`, `src/brain/spoken.js` |
| note | Text the page gives the persona: a progress note while the brain works, or the note that asks her to explain one stop. | `src/desk.js`, `src/guide.js` |
| guide | The module that plays a walkthrough one stop at a time, in step with her voice. | `src/guide.js` |
| board | What the person looks at while she talks: a tab for the project, one for each walkthrough and one for each piece. | `src/board.js`, `src/board/` |
| place | The one view of the project on the board, which every walkthrough is laid on. | `src/board/place.js`, `src/board/bearings.js` |
| altitude, lens | How high the place is seen from: Map, Flow or Code. The lens is the person's own choice of altitude; choosing one does not take the board from her. | `src/board/bearings.js`, `src/phrases.js` |
| Map, Flow, Code | The three altitudes: the project's parts and how they connect; one walkthrough as a chart of its stops; the files and a file's lines. | `src/board/atlas.js`, `src/board/flow.js`, `src/board/home.js` |
| map, part, link, area | The project from above: up to fourteen parts, the links between them, and the larger areas the parts belong to. The model draws it; until then a scan of the imports sketches one. | `src/brain/map.js`, `src/brain/scan.js` |
| piece | Anything else the model puts on the board, with its `show` tool: a drawing, a page, notes or code. | `src/board/piece.js` |
| pick | The one thing the person pointed at: a part, a link, a stop or some lines. It goes with their next question. | `src/board/bearings.js` |
| shows, showing | `shows` is what the page can show, said once when it asks for a session (`SHOWS`). `showing` is what the board has in front of the person, sent with each request. | `src/call.js`, `src/desk.js` |
| drive, take, hand back | Who has the board. It follows her while she explains, going somewhere takes it, and a hand-back, pressed or said, returns it. | `src/board/bearings.js`, `src/phrases.js` |
| pair, pairing | What the persona is told of where the person went on the board, and when; and her offer to walk them through it. | `src/pair.js` |
| phrase | A short spoken or typed command that the page answers by itself, with no trip to the model: "show me the code", "I'll drive". | `src/phrases.js` |
| pledge | She said she is looking, so a hand-off is due. If none comes within `PLEDGE_MS`, the desk asks the question for her. | `src/pledge.js` |
| late | An answer told `LATE_MS` or more after its hand-off. On a call where no progress note is told, she may stay silent on it, so the page asks for it as a reply as well. | `src/late.js` |
| stage, composer | The stage is her column: her picture, the call's status, the captions, Start and End. The composer is the person's: the typed box, attached files, the camera preview. | `src/stage.js`, `src/composer.js` |
| notebook | The call written down: each line once it is said, and a block for each question's work. | `src/notebook.js` |
| transcript, captions | The transcript is the conversation as lines, with which of them the brain has read. The captions are the newest words, under her picture. | `src/transcript.js`, `src/captions.js` |
| project, workspace | The code being explained, only ever read. The server's own is `CODE_ROOT`, or this app's source; a page names another as `/?project=<id>`. A workspace is one project's listed files. | `src/project.js`, `src/brain/projects.js`, `src/brain/workspace.js` |
| hand | A phone or a tablet in the hand, which shows the board alone while the call stays on another screen. | `hand.html`, `src/hand.js`, `src/board/hands.js` |
| share, a showing, facts | Showing the board on a hand. The page says what its board is told as facts, and the server passes them on to the devices let in. | `src/share/`, `src/brain/share.js` |
| make, making | Building something new instead of explaining: at `/?new` the person and the persona plan a small project, and the model writes its files. A "making call" and a "started project" belong to this side. | `src/make/`, `src/brain/make/` |

## The folders

| Folder | What is in it |
| --- | --- |
| `server.mjs` | The server: mints sessions, serves the built page, and answers the app's routes (`/session`, `/think`, `/code`, `/map`, `/projects`, `/share`, and those of making and of pull requests). |
| `src/` (its own files) | The page's modules, one job each: the call, the desk, the guide, the stage, the composer, the notebook, the board. `src/app.js` connects them. |
| `src/brain/` | The server's side: the routes, the model's turn, its tools and instructions, the threads, the code it may read, the map, the projects, and what may be said aloud. |
| `src/brain/make/` | The server's side of making: starting a project, the tools that write in it, its history, plan, steps and record, and the listener its made page is opened on. |
| `src/brain/pr/` | The server's side of pull requests: reading one through `gh` and git, its tools, routes and words. |
| `src/board/` | The board's parts: the tabs, the place and its three altitudes, the stop's card, pieces, motion, zoom and the sheets that lie over it. |
| `src/map/` | Where the map's parts, links and words stand, and a walkthrough as a chart, worked out as plain numbers that run in Node as on the page. |
| `src/make/` | The page's side of making: the Project tab at `/?new`, the build, and the lines the page gives the persona for it. |
| `src/pr/` | The page's side of pull requests: the card, the change view and the last stop of such a walkthrough. |
| `src/share/` | What carries the board to a phone: the facts, the ledger that keeps them, the sending side and the following side. |
| `src/hand/` | Parts of the phone's page (`src/hand.js`): her one line over the board, and a started project's panel. |
| `src/styles/` | The stylesheets: tokens, base, controls and layout, then one sheet for each part. |
| `src/icons/`, `src/stills/` | The page's icons, and a still of each persona, shown until her video plays. |
| `scripts/` | `scripts/play.mjs` runs a real call in a headless browser, and only with `NUANCE_LIVE_OK=1`. `scripts/shots.mjs` photographs and measures every state of the page with no call. `scripts/phone.mjs` is the phone's steps for the first. |

## What you can skip at first

None of this is needed to understand how the app uses the API:

- **Making something new**: `src/make/`, `src/brain/make/`, and in `session`
  the lines for `pending` and `building`.
- **Pull requests**: `src/pr/` and `src/brain/pr/`.
- **The board on a phone**: `src/share/`, `src/hand.js`, `src/hand/`,
  `hand.html`, `src/brain/share.js` and `src/qr.js`.
- **How the board is drawn and how it moves**: most of `src/board/`, all of
  `src/map/` and `src/styles/`.
- **The project's map**: `src/brain/map.js`, `src/brain/maps.js`,
  `src/brain/scan.js` and `src/map.js`.
- **Opening other projects, and who may**: `src/brain/projects.js`,
  `src/brain/folder.js`, `src/brain/local.js` and `src/board/opener.js`.
- **In `src/app.js`**: every line that mentions `maker`, `opened`,
  `publisher` or `hands`. They belong to the first three items above.
- **The picture script**: `scripts/shots.mjs`.
