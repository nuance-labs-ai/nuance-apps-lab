# avatar-media

Puts the persona's picture and voice onto the page, keeps them attached, and
tells the app when they never arrive.

## Use it

```js
import { createAvatarMedia } from "@nuance-app-library/avatar-media";

const media = createAvatarMedia({
  getAvatar: () => conversation?.avatar,   // a getter: the tracks appear later
  video,                                   // a muted <video playsinline>
  audio,                                   // an <audio autoplay>
  onMissing: (missing) => say(`Connected, but ${missing.join(" and ")} never arrived.`),
});

// Once the conversation exists.
media.listenTo(conversation);
```

Call `media.reset()` when the session ends, so the next one attaches again.

`listenTo` is the usual way in. It attaches on every event that can mean a
track now exists (`TRACK_EVENTS`), starts the checks below when the session
is live, and stops them when the call leaves `connected`.

## What it does

- **Attaches when the tracks exist.** Both tracks can still be null when
  `avatar-ready` fires, so the module tries on every track event. A track is
  attached once; a replaced or ended track is attached again.
- **Waits through a queue.** While a session is queued, `media.waiting` is
  what to show:

  ```js
  const { waiting, seconds, position, estimatedWaitSeconds, preparing } = media.waiting;
  ```

  `position`, `estimatedWaitSeconds` and `preparing` come from the SDK's
  `queue-changed` event and are `null` (or `false`) until it has sent one.
- **Reports missing media.** If a track has not arrived `timeoutMs` after the
  session is live, `onMissing` is called with what is missing:
  `"her picture"`, `"her voice"` or both.
- **Checks playback.** `media.verify()` checks that each attached element is
  really playing (`playingLive(element)`), retries on a growing delay, and
  then calls `onMissing` with a second argument, `{why, muted, playing}`. A
  muted `<video>` is not a problem; a muted `<audio>` is reported and not
  retried.
- **Does not throw into the SDK.** A throw from `getAvatar()`, from
  `track.attach(element)` or from your `onMissing` handler is caught and
  written to `log`, so calling `media.attach()` or `media.verify()` from an
  SDK handler is safe.

## Configuration

| Option | Default | What it does |
| --- | --- | --- |
| `getAvatar` | required | Returns the conversation's avatar. Read afresh on each call. |
| `video`, `audio` | required | The elements to attach to. |
| `onMissing` | none | Called with the names of what is missing or not playing, and `{why, muted, playing}`. |
| `isConnected` | none | Given one, nothing reads the avatar until it returns true. |
| `log` | `console.warn` | Where a caught error is written. |
| `timeoutMs` | `60000` (`MEDIA_TIMEOUT_MS`) | How long after the session is live before a track counts as missing. |
| `waitingTimeoutMs` | `300000` (`WAITING_TIMEOUT_MS`) | How long a session may wait in the queue before `onMissing` is called. |
| `retries` | `[250, 500, 1000, 2000, 4000]` (`RETRY_MS`) | The delays, in milliseconds, between playback checks. |

`media.attached` is `{video, audio}`: whether each element has a track.
`media.warned` is whether `onMissing` has been called this session.

## Files

- `src/index.js`: the whole package. It imports
  [`safari-support`](../safari-support), so an app that loads this package
  also runs on Safari 16.
