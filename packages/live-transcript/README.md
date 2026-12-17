# live-transcript

Collects the words of a session into lines a page can show: the persona's
words in a caption strip, and a history of both speakers under it.

## Use it

The session's events carry the words a few at a time:
`session.output_transcript.delta` for the persona and
`session.input_transcript.delta` for the person. Hand each one to the
transcript as a fragment:

```js
import { createTranscript } from "@nuance-app-library/live-transcript";

const transcript = createTranscript();
const fragment = (role, text) => ({ kind: "transcript.fragment", category: "transcript", payload: { role, text } });

function onSessionEvent(event) {
  if (event.type === "session.output_transcript.delta") show(fragment("assistant", event.delta));
  else if (event.type === "session.input_transcript.delta") show(fragment("user", event.delta));
}

function show(event) {
  const taken = transcript.ingest(event);
  if (!taken) return;                       // not transcript text
  draw(taken.line, taken.started);          // started: a new line, or the same one growing
  caption(transcript.latestFrom("assistant")?.text);
}
```

`apps/concept-store/src/backend.js` does exactly this.

## Reading notes out of a line yourself

The runtime writes its own notes into the transcript — `(User Connected)`, the
one saying the camera is off — and they are the runtime talking to her, not
part of the conversation. `createTranscript` strips them for you. An app
collecting lines its own way can use the same two functions:

```js
import { isOnlyNote, withoutNotes, KNOWN_NOTES } from "@nuance-app-library/live-transcript";

if (isOnlyNote(text)) return;        // the whole line is a note: drop it
draw(withoutNotes(text));            // a note with real words after it
```

## Files

- `src/index.js` — the whole thing: `ingest`, `lines`, `current`, `latestFrom`, `clear`, and the note helpers.
- `src/notes.js` — `KNOWN_NOTES`, `isOnlyNote`, `withoutNotes`, all re-exported from the entry.

## How it works

**A fragment is part of a line, not a line.** Fragments from one speaker arrive
in order and are joined into one line; a change of speaker, or a pause, starts
a new one.
Showing each fragment separately gives you speech chopped into pieces, which
is the one thing this module is for.

## Configuration

| Option | Default | What it does |
| --- | --- | --- |
| `keep` | `50` | How many finished lines to remember, so a long session does not grow without limit. |
