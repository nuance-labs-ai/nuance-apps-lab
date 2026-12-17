# token-server

Mints Nuance session tokens from your own server, with the defaults that keep
your API key and your quota out of other people's hands. **Reference code, not a
package to depend on** — read it, copy what you need, change what does not fit.

## Use it

```js
import { createSessionTokenRoute } from "@nuance-app-library/token-server";

const sessionToken = createSessionTokenRoute({
  tools: [myTool],                                 // fixed here, not by the page
  personality: { system_prompt: "You are …" },
  // profile: "the-profile-you-were-given",         // optional; else NUANCE_PROFILE, else none
});
// then, in your server: if (req.url === "/session-token") return sessionToken(req, res);
```

`mintSessionToken` is there if you want to make the request yourself. No
dependencies beyond Node.

## A personality that depends on the request

`personality` may also be a function, `(req, body) => personality`, for a
prompt that changes with the visitor: their progress in a game, which lesson
they are on.

```js
const WORDS = new Set(["mug", "kettle", "spoon"]);

createSessionTokenRoute({
  tools,
  personality: (req, body) => {
    // Validate a small typed object: a number against a range, a word against
    // your own list. Then write the sentence yourself.
    const guesses = Number(body?.progress?.guesses);
    if (!Number.isInteger(guesses) || guesses < 0 || guesses > 8) throw new Error("bad progress");
    const last = WORDS.has(body?.progress?.last) ? body.progress.last : null;
    return {
      system_prompt:
        `${BASE_PROMPT}\n\nThey are ${guesses} guesses in` +
        (last ? `, and last guessed "${last}".` : "."),
    };
  },
});
```

> **Never interpolate what the page sent into the prompt.** The body is
> written by whoever is holding the page, and a prompt is instructions. Take
> numbers and check their range; take words and look them up in a list you
> control; drop everything else. The sentence is yours to write, from the
> values that survived.

The function runs on the server, after the origin check. Its return value is
checked with `isPersonality` — a plain object whose `system_prompt` and
`persona_id` are strings. **It must be synchronous**: an `async` function returns
a Promise, which is refused rather than minted as an empty personality.

Name a persona as `persona_id`. A personality that names `face_id`, as an
object or from a function, is refused with a `503` before anything reaches the
API; `persona_id` takes the same ids. A mint that
names a persona sends no profile: the persona runs on its own.

If the function throws, or returns anything else, the route answers a flat
`400 {"error": "this request's personality could not be built"}`. The message
is the same for both, so a caller probing the route learns nothing from the
difference, and it never echoes the body. What actually went wrong goes to the
server's log, for the operator.

## Files

- `src/mint.js` — the `POST /session-tokens` call, and what its errors may say.
- `src/route.js` — the handler: method, origin, body, rate limit, mint.
- `src/origins.js` — the allow-list, the dev port range, and why a missing `Origin` is allowed. **The origin is worked out per request**, so `NUANCE_ALLOWED_ORIGINS` set after a route was built is honoured, and a server told `PORT=0` is not refused by its own page: outside production, the port a request arrived on is allowed on both spellings of local.
- `src/limit.js` — a fixed-window counter per visitor.
- `src/nuance-live.js` — the **Nuance Live** mint: the same session, minted
  on the Nuance Live interface with its delegation set up, for a page that
  speaks that wire. `createNuanceLiveSessionRoute` is one more route an app
  may mount beside the plain one; the mint above is unchanged by it.
  Every app runs on the SDK itself, and this route is the one a page mints at.
- `src/debug.js` — `POST /debug`, where the page reports what it is seeing. Off
  unless `DEBUG=1`. Not part of the token story.
- `src/redact.js` — taking the words out of a report, for an app whose words
  are private.
- `src/static.js` — serving a built page. Not part of the token story.

## How it works

**Your API key must never reach a browser** — anyone holding it can start
conversations on your account until your quota runs out. The browser gets a
session token instead: one conversation, about 60 seconds to start it.

**The settings are fixed when the token is minted**, so a page cannot change the
personality or the tools. Let the page send them and anyone can point your agent
at their own tools, on your bill.

The only thing a page may say is who the visitor is.

| Rule | Why |
| --- | --- |
| The page's `tools`, `personality` and host are ignored | They are the whole point of minting server-side. |
| An unlisted origin is refused | Another site's JavaScript calling your route spends your quota. That request always carries `Origin`. |
| A rate limit per visitor | One page left open in a loop can burn a quota in a minute. |
| The key is read from the environment only, never logged or echoed | A key in a log file is a leaked key. |
| Upstream error bodies are not forwarded | They are written for the key's owner, not a stranger's devtools. |

**A request with no `Origin` is allowed**, deliberately: a browser on someone
else's page always sends one, so its absence means the caller is not a web page.
Pass `requireOrigin: true` if only your own page should reach the route.

**The token's lifetime is not yours to set.** `POST /session-tokens` takes
exactly `personality`, `tools`, `session_overrides` and `end_user_id` — none of
them a lifetime. Mint when a conversation is about to start, not in advance.

**`tools` is a top-level field, not an override.** The API takes it beside
`personality`, and the runtime does not read `session_overrides.tools`. A
session minted that way is not refused: it opens, it runs, and the agent never
calls a tool. This package sends tools at the top level and drops a `tools` key
found in `sessionOverrides` rather than forwarding it, so that shape cannot be
written here by accident.

**The route answers `{token, expires_at, host}`.** The host is there because a
token is only good at the deployment that minted it, and the SDK has a default
host of its own — so a page holding a token from another deployment and saying
nothing is told `Not authenticated`. Your server is the only thing that knows
which host it used, so it says. It is a public hostname, not a secret.

## Configuration

| Variable | Default | What it does |
| --- | --- | --- |
| `NUANCE_API_KEY` | — | Required, read at call time. |
| `NUANCE_API_HOST` | `https://api.nuancelabs.ai` | Where the API is. A key is only good at the deployment that issued it, so set this wherever the key is set. |
| `NUANCE_PROFILE` | none | A profile name, if you were given one. Unset, no profile is sent and the session runs on whatever the deployment picks; `none` says so explicitly. |
| `NUANCE_ALLOWED_ORIGINS` | localhost | Comma-separated. Localhost is dropped when `NODE_ENV=production`. |

Per app, `createSessionTokenRoute({apiHost, profile})` wins over both
environment variables. The host and the profile each have one place they are
set — the two environment variables, or the two route options — so switching is
one edit, not a hunt. The defaults themselves are `apiHostDefault()` and
`profileDefault()` in `src/mint.js`. A key is only good at the deployment that
issued it, so set the host wherever you set the key.

**A profile, if you send one, is honoured for some keys and silently ignored for
others.** A profile pins a configuration by name; it never changes once made,
so a result recorded against one keeps its meaning. A deployment that gives
you one gives you its name. It rides in
`session_overrides`, and the API keeps a caller's overrides only for keys it
allows to pin one; for any other key they are dropped — not refused, dropped,
with nothing said back — leaving the session on the deployment's own profile.
Nothing in the mint's answer tells you which happened. What does: `POST
/conversation` echoes the overrides it kept, so a session whose profile survived
comes back with `session_overrides.profile` set and one whose profile was dropped
comes back with `{}`. Tools do not have this problem: they are a top-level field
of the request, and survive for every caller.

**The development allow-list is `http://localhost` and `http://127.0.0.1` on
5173 (vite) and on 8787–8799**, the block the apps here run their own servers
on. A range spares each new app from passing `origins` itself to be allowed a
token on its own page. It is localhost only, and it is dropped entirely when
`NODE_ENV=production`.

The rate limit is per process and forgets on restart: behind several instances
each counts separately, so put the real limit in Redis or in front of the app.

## The debug route, and an app whose words are private

`createDebugRoute()` is a `POST /debug` handler for the page to report what it
is seeing. It **drops everything unless `DEBUG=1`**, because what it writes to
your log is whatever the page sent — which in a real session means a visitor's
words.

Some apps carry text nobody should read even while debugging. Someone
practising a skill between therapy sessions is the case this was added for.

```js
const debug = createDebugRoute({ name: "practice", redactText: true });
```

Every string in a report that could be something somebody said is then written
as `[private text]`. The kind, the tool name, the call ids, every number, every
boolean, the timings, **the enum arguments** and **what the app answered with**
stay, so a run can still be read out of the log and what a person said cannot.

**This does not trust the page.** The page should redact before it posts —
`redactText` on [`dev-panel`](../dev-panel) does that — and this redacts again
on arrival, because the route accepts a POST from anything that can reach it.
The two are separate copies of one rule, for the same reason `debug.js` keeps
its own copy of the data-URL stripper rather than importing the panel's.

| Option | Default | What it does |
| --- | --- | --- |
| `enabled` | `DEBUG=1` | Whether anything is logged at all. |
| `log` | `console` | Where lines go. |
| `name` | `"app"` | The prefix, so two apps are told apart. |
| `redactText` | off | Every string that could be speech becomes `[private text]`; enums, ids, codes and results stay. |
| `redactWords` | none | More argument fields of this app's own that hold a person's words. |
| `redactResults` | off | Take the words out of what the app sent back too. |
