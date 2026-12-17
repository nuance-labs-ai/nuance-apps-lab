# Hard Talk

Practise a hard conversation out loud. Pick one of four: ask for a raise,
return a faulty item, say no to a friend, or give hard feedback. Pick Gentle or
Tough. Mira, one of the API's own personas, plays the other person, and the
meter shows how hard they push back. When you ask "how did I do?", she steps
out of the role and gives a debrief that quotes your own words. She sits in an
office, out of focus behind her as a camera focused on her would see it. Built
on the public API only: `personality.persona_id` and
`personality.system_prompt`, the green screen (`greenScreen`), two tools
through `onToolCall` / `sendToolResult`, the conversation's events
(`onChange`), and `endUserId`. No memory and no session overrides.

![A rehearsal under way: Mira playing Dana, your manager, on the left; on the right the meter of how hard she pushes back, and what was said](assets/screenshot.png)

## Run it

```bash
npm install                                            # from the repository root
cp apps/hard-talk/.env.example apps/hard-talk/.env     # paste your nk_… key
npm run build --workspace @nuance-app-library/hard-talk
node --env-file=apps/hard-talk/.env apps/hard-talk/server.mjs   # http://127.0.0.1:8820
```

`?demo=1` plays a scripted rehearsal with no key and no network. `?dev=1` opens
the developer panel. The page runs on Nuance Live through the SDK itself
(`@nuancelabs/js-sdk`, at the version `package.json` pins) and one mint route, `/nuance-live-session`; there
is no other path.

## Environment

| Variable | Required | What it is |
| --- | --- | --- |
| `NUANCE_API_KEY` | yes | A platform API key (`nk_…`). Read by `server.mjs` only; never reaches the browser. |
| `NUANCE_API_HOST` | no | The API host. Leave it out with a production key. |
| `PORT` | no | Defaults to 8820. |

## Tools declared

| Tool | What the page does |
| --- | --- |
| `set_scene` | Moves the mood meter (mood, tension 0-10) and adds a beat to the list. |
| `show_debrief` | Draws the debrief. Each quote is checked against the person's turns (`user.turn.ended`); a quote they never said is marked as paraphrase, and the result tells her which. |

The handlers, the prompt and the scenarios live in `src/tools/` (`tools.js`,
`prompt.js`, `scenarios.js`, `talk.js`, `lifecycle.js`, `quotes.js`), pure. The page sends only a scenario
id and a level id; the server looks both up and builds the prompt itself.

## How it is built

- `server.mjs` serves the page and mints the Nuance Live session at
  `/nuance-live-session`: her persona (`src/tools/persona.js`, the one place
  her id and her name are), the prompt and the two tools, with her
  delegation carrying the same tools.
- `src/backdrop.js` sets her in her office. The page asks for her over the key
  green (`greenScreen`), and a WebGL canvas keys her out with the green-screen package's
  keyer (its threshold and spill rule, as a shader), at her video's full size,
  over the office photograph, and wraps a little of the room's light over her
  edge. Nothing of hers is drawn until a frame of hers proves green; a
  deployment that does not offer the green screen, or frames that are not
  over it, give her video as it comes, on its own backdrop. The office
  (`src/assets/office.webp`) is a stock office photograph
  with a lens blur in it (`scripts/office.mjs`: a disc of 8 px in the
  photograph's own pixels, in linear light, its highlights blooming); her
  still (`src/assets/mira.webp`) is one of her own frames, keyed by the same
  keyer (`scripts/still.mjs`).
- `src/backend.js` is the one seam to a voice backend: it mints there and
  hands the page the SDK's conversation, plus what the SDK leaves to the
  page (her first turn, the words as transcript fragments, a typed turn). The token is minted on the Nuance Live interface with a delegation carrying the tools; her tool calls arrive on `onToolCall` and are answered with `sendToolResult`, what happens later reaches her with `append("thinking")`, and her first turn is one `response.create` on `avatar-presented`. `src/persona-session.js` gives the page one object over it:
  the words as `talk`, the ends in this page's words, and the same object over
  the scripted demo.
- `src/app.js` runs the picker, the scene and the debrief; `src/view.js` draws
  them; `src/share-card.js` draws the result card.
- `src/ends.js`: the end of a rehearsal, in this page's words.
- `src/theme.css`: the look, in Cupertino 7 (the Dyad design system v4: iOS 7
  flatness, Helvetica Neue at 300 for reading and 500 for controls, hairlines
  instead of shadows, tinted fills, the iOS easing curve) with olive as its one
  tint, where the system has blue, and a trace of olive in its greys. Red is
  the recording dot and End, amber a caution, green their own words, gold in
  between, violet her voice. Light and dark follow the OS; the continuous
  corner is drawn where the browser can (`corner-shape`). Her still stands in
  her office until her video plays; the frame takes her video's own shape and
  never crops her, and only its top edge carries chips (who she is playing,
  the clock). The
  status line, her words and the one button sit under her, with the cards on
  her right; on a phone she is on top and the button is fixed in thumb reach.
  The page's state is on `body[data-state]` (`idle`, `connecting`, `live`).
  Motion moves only `transform` and `opacity`: ease-out for what enters,
  springs (CSS `linear()`, Apple-style bounce 0.15 and 0.3) for the Gentle and
  Tough thumb, the picked card's dots and the meter knob, a press that lands in
  90 ms and lets go in 220 ms, and a halo that breathes while she is on her
  way. With reduced motion only fades remain.

At the end, "Save the result card" draws a PNG in the page (canvas, no server):
the scenario, the outcome, her headline and the push-back path. On a phone
it opens the share sheet, where Save Image puts it in Photos; elsewhere it
downloads. The person's own words go on the card only when they tick the box.

During a rehearsal, "Ask now" sends "How did I do?" as a typed turn, for anyone
who would rather tap than say it; it shows only when a typed turn can go.

Stable ids: `#toggle`, `#status`, `#picker`, `#pick-<scenario>`,
`#level-gentle`, `#level-tough`, `#scene`, `#mood`, `#meter-fill`, `#beats`,
`#debrief`, `#share-quote`, `#share-btn`, `#transcript`, `#captions`,
`#say-text`, `#say-send`, `#still`, `#office`, `#keyed`, `#ask-debrief`,
`#transcript-card`. How her frame is drawn is `#stage[data-key]`: `checking`
until a frame of hers says whether it is over the green, `green` once it is,
`plain` when it is not, `still` while the GPU has taken the canvas back (her
still stands in until the browser restores it); none when the start did not
ask. Her video itself shows only with none or `plain`.

## Checks

```bash
node apps/hard-talk/scripts/check.mjs      # 390 px and 1440 px, light and dark, speed, result card
```

## Credits

Built by Nuance Labs on the Nuance SDK (`@nuancelabs/js-sdk`). The scenarios
are written for this app. The office photograph is a stock picture under a
licence that allows commercial use without attribution. Type: Helvetica Neue where the system has it, and
Hanken Grotesk (SIL Open Font License, served by Google Fonts) where it does not.
Third-party notices for the whole library are in the root `CREDITS.md`.
