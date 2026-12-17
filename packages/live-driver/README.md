# live-driver

Starts and stops a session from a script that drives an app in a headless
browser. An app's session button both starts and stops, so these functions
read the button's state first and never press it on a page that is not live.

## Use it

```js
import { startOrFail, stopIfLive } from "@nuance-app-library/live-driver";

await startOrFail(page, {
  // The default believes the button. Pass a better test if the app has one.
  started: async () => page.evaluate(() => (document.querySelector("#video")?.videoWidth ?? 0) > 0),
  say: (line) => console.log(line),
});

// …drive the app…

// In a finally. Presses nothing unless there is a session to end.
await stopIfLive(page, { say: (line) => console.log(line) });
```

Both work with a Playwright or a Puppeteer page: all they need is `evaluate`
and `click`.

## What it exports

| | |
| --- | --- |
| `startOrFail(page, options)` | Clicks the button once, waits for a session, and throws as soon as the start has failed. |
| `stopIfLive(page, options)` | Clicks only if a session is up. Resolves to whether it clicked. |
| `isLive(page, options)` | Whether a session is up. |
| `stateFrom(shown)` | The state of a button, from `{dataState, label}`: `"idle"`, `"connecting"`, `"live"` or `"unknown"`. |
| `userFrameCount(events)` | How many frames of the user's camera reached the session. |
| `DEFAULT_BUTTON` | `"#toggle,#start"` |
| `DEFAULT_STATUS` | `"#status"` |
| `ARM_AFTER_MS` | `5000` |

## How it reads the button

1. The button's `data-state` attribute, when the app sets one: `live`,
   `connecting` or `idle`.
2. Otherwise its label: a label containing the word "stop" is live, an empty
   label is unknown, and anything else is idle.

A button that is not recognisably live is left alone.

## Options

| Option | Default | For | What it does |
| --- | --- | --- | --- |
| `button` | `DEFAULT_BUTTON` | all three | The session button's selector. |
| `say` | does nothing | `startOrFail`, `stopIfLive` | Receives a line for each thing it did. |
| `status` | `DEFAULT_STATUS` | `startOrFail` | Where the page says what it is doing, quoted in the error when a start fails. |
| `started` | the button's state | `startOrFail` | An async function that returns true once the session is really up. |
| `timeoutMs` | `120000` | `startOrFail` | The longest to wait for a session. |
| `pollMs` | `1000` | `startOrFail` | How often to look. |
| `armAfterMs` | `ARM_AFTER_MS` | `startOrFail` | How long the page has to react to the click before an idle button counts as a failed start. |

## Counting camera frames

```js
import { userFrameCount } from "@nuance-app-library/live-driver";

const frames = userFrameCount(collected);
```

`userFrameCount` takes the `transcript.fragment` payloads a script collected
(bare, wrapped in `{payload}`, or as a `/debug` log records them) and counts
the ones that carry a picture. Pictures with the role `system`, `assistant`
or `agent` are not the user's and are left out; every other picture counts.
Fragments that share an id count once. Anything that is not an array counts
as zero.

## Files

- `src/index.js`: the whole package, with no dependencies.
