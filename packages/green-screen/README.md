# green-screen

The persona's video can come over a pure green background, so a page can put
a scene of its own behind her. This package is the code for that: asking is
one SDK option, and the rest is taking the green out and knowing when it is
safe to.

```js
import { createGreenWatch, frameKind, greenScreenRefused, keyFrame } from "@nuance-app-library/green-screen";
```

- **Ask for it.** Create the conversation with the SDK's `greenScreen: true`.
  A deployment that does not offer it answers HTTP 400
  `green_screen_not_offered`; `greenScreenRefused(error)` recognises that, so
  the page can start again without it.
- **Check the frames.** Asking is not getting: `frameKind(data, width, height)`
  says whether one frame is `"green"` or `"ordinary"`, and `createGreenWatch()`
  reads frames until it is sure, or gives up after twelve seconds.
- **Take the green out.** `keyFrame(data)` clears the green from a frame's
  RGBA pixels in place; `keyAlpha(r, g, b)` is the rule for one pixel, to use
  in a shader.

`apps/hard-talk/src/backdrop.js` is the worked example: it keys her on the GPU
and sets her in front of an office.

All of it is in `src/views.js`, with no dependencies.
