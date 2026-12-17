# dev-panel

A developer panel for any Nuance app: the transcript, every tool call with its
label, and the raw runtime stream. Opens on `?dev=1`.

## Use it

```js
import { openDevPanelIfAsked } from "@nuance-app-library/dev-panel";

const panel = openDevPanelIfAsked(conversation, { serverLog: true });
// …and when the session ends
panel?.close();
```

`mountDevPanel(conversation, options)` opens it unconditionally. Both return
`{close()}`.

## Files

- `src/record.js` — what was seen, as data.
- `src/index.js` — the panel, and the `?dev=1` helper.
- `src/redact.js` — taking the words out, for an app whose words are private.
  On the package entry, and at `@nuance-app-library/dev-panel/redact`.
- `src/styles.js` — its look.

## How it works

**It knows nothing about any app.** It takes a conversation, listens to the SDK,
and draws what it hears, so it works anywhere — both apps here use it unchanged.

Three tabs:

- **Transcript** — turns with timestamps, built from the runtime's transcript
  fragments. Needs `live_transcript` in the session's overrides.
- **Tool calls** — every call with its time, `callId`, name, **label** and
  arguments, every result the app sent, calls still open highlighted, and a
  running count of calls against answers. The label is the agent's own words for
  what she asked for, and it is the one field an app usually forgets.
- **Runtime** — the raw event stream, filterable by kind, with `*.delta` drafts
  joined per request so each draft she wrote can be read whole.

**What the SDK really offers.** There is no
`conversation.on("agent.text", …)` — no named event subscriptions at all. What
exists is `onChange` for lifecycle, `onEvent` for everything, and `onDataEvent`
for the runtime's data events; `onToolCall` is sugar over `onEvent` filtering
`tool-call`. So this listens to `onEvent` alone.

Results are the exception: the app sends them, so nothing emits them as an
event. The panel wraps `sendToolResult` and restores it on `close()`, which is
why it needs no cooperation from the app.

## Configuration

| Option | Default | What it does |
| --- | --- | --- |
| `container` | `document.body` | Where to put the panel. |
| `serverLog` | off | `true` posts to `/debug`; a string posts elsewhere; a function receives each entry. Batched once a second. |
| `redactText` | off | Replaces every string that could be speech with `[private text]`, in the panel and in what it posts. Enum arguments, ids, codes and results stay. |
| `redactWords` | none | More argument fields of this app's own that hold a person's words — for the one-word answer the rule cannot tell from an enum. |
| `redactResults` | off | Take the words out of what the app sent back too, for an app that quotes the person in a result. |

The `/debug` route in [`token-server`](../token-server) drops everything unless
the server was started with `DEBUG=1`, so leaving `serverLog` on costs nothing.

## An app whose words are private

Some apps carry text nobody else should read. Someone practising a skill
between therapy sessions says things to the agent that must not end up in a
panel on a shared screen, in a server log, or in a screenshot attached to a
pull request — and showing everything is exactly what this panel is for.

`redactText: true` keeps the record and removes the words:

```js
openDevPanelIfAsked(conversation, { serverLog: true, redactText: true });
```

Every transcript line, every draft and every free-text argument is drawn,
queued and posted as `[private text]`. What survives is everything a run is
read from: the event kinds, the tool names, the call ids, every number, every
boolean, all four timings, **the enum arguments**, and **what the app answered
with**. So the panel still says *`start_skill` was called at 12.3s with
`skill: "tipp"` and `step: 2`, answered 900ms later with "card: TIPP step
2/4"* — and nothing about what the person said.

The rule is about where a string came from, not where it sits:

| | |
| --- | --- |
| A **words key** — `text`, `label`, `note`, `answer` and the rest | gone, with everything under it |
| A string that **reads like a code** — no spaces, short | kept: an enum, an id, a stage, a refusal code |
| A string with spaces in it, or a long one | gone: that is prose |
| A **result the app produced** | kept, because the app wrote it |

**Two things it cannot work out on its own.** A one-word free-text answer is
shaped exactly like an enum value, so `{feeling: "hopeless"}` is kept: an app
with words in a field the list does not name passes
`redactWords: ["feeling"]`. And an app that reads the person's own words back
in a result passes `redactResults: true`, which takes results as well.

**Her own `label` for a call goes too.** It is free text she wrote and it can
repeat what she has just been told, which is the thing being protected. The
tool's name and id stay, and those are what a count needs.

**Set it on the server as well.** `createDebugRoute({redactText: true})` in
[`token-server`](../token-server) redacts again on arrival, because that route
accepts a POST from anything that can reach it and should not take a page's
word for it. The two are separate copies of the same rule on purpose.

**Use the same redactor in your own tests**, so what you check is what runs:

```js
import { redactEntry, PRIVATE } from "@nuance-app-library/dev-panel/redact";
```
