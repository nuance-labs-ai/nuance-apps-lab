# safari-support

Adds the few JavaScript built-ins that Safari 16 does not have, so the apps
run on an older iPhone.

You do not need to call anything. `@nuance-app-library/avatar-media` imports
this package, so any app that shows the persona already has it loaded before
a session opens. To load it on its own:

```js
import "@nuance-app-library/safari-support";
```

## What it adds

| Built-in | First in Safari |
| --- | --- |
| `Promise.withResolvers` | 17.4 |
| `Array.prototype.findLast` | 16.4 |
| `Array.prototype.findLastIndex` | 16.4 |

Each one is installed only when the browser does not have it, and is defined
non-enumerable, the way the browser defines its own. Importing the package
twice changes nothing.

## What it exports

- `installSafariPolyfills()` installs whatever is missing and returns the
  names it added. It runs once on import.
- `installed` is the list from that first run. On a current browser it is
  empty.
- `SAFARI_SUPPORT_MARKER` is the string `"nuance-app-library/safari-support@1"`.

The module also sets a global, to check from a page's console that it loaded:

```js
globalThis.__nuanceSafariSupport
// → { marker: "nuance-app-library/safari-support@1", installed: [...] }
```

## Files

- `src/index.js`: the whole package, with no dependencies.
