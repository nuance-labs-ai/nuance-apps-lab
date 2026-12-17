/**
 * The handful of built-ins an old iPhone does not have, added back.
 *
 * **Importing this module installs them.** That is the point: an app does not
 * have to remember to call anything, and a package that can start a session
 * imports it once at the top. Nothing else in the library has a side effect
 * on import, so this comment is the warning.
 *
 * ## Why there is anything to add back
 *
 * An old browser fails in two ways. One is syntax it cannot parse, such as a
 * regex lookbehind: a parse error, which no polyfill can mend. This package
 * is the other half of the same problem: code that parses perfectly well and
 * then calls a function the browser does not have.
 *
 * The SDK calls `Promise.withResolvers()` twice: the first is how it waits for
 * an answer, the second how it waits to be admitted. Safari did not have it
 * until 17.4. On an iPhone older than that, both throw a TypeError in the
 * middle of connecting, and because the SDK path is the one every app takes,
 * every app fails the same way: she never arrives, and the page gives no
 * reason.
 *
 * ## What is here, and nothing else
 *
 * Only what the apps and the SDK use and an old Safari lacks:
 *
 * | | First in Safari | Where it is used |
 * | --- | --- | --- |
 * | `Promise.withResolvers` | 17.4 | the SDK, so every app |
 * | `Array.prototype.findLast` | 16.4 | hard-talk |
 * | `Array.prototype.findLastIndex` | 16.4 | hard-talk |
 *
 * Deliberately NOT here, because Safari 16.0 already has them and a polyfill
 * would be dead weight people later mistake for a requirement:
 * `structuredClone` and `Object.hasOwn` (both 15.4), `.at()` (15.4),
 * `.replaceAll()` (13.1).
 *
 * Deliberately NOT here although a scan suggests it: `Set.prototype.union`.
 * The single hit is `this.union(…)` inside three.js, which is `Box3`'s own
 * method and has nothing to do with Set. Polyfilling Set's set-methods
 * correctly is fiddly, and nothing here needs them.
 *
 * ## The rules each one follows
 *
 * - **Guarded.** It installs only when the browser does not have it, so a
 *   current browser runs its own, faster, spec-exact version.
 * - **Idempotent.** Importing twice, or calling `installSafariPolyfills()`
 *   again, changes nothing.
 * - **Non-enumerable.** A prototype method added with plain assignment shows
 *   up in `for…in` over an array and in anything that walks keys, which has
 *   broken real pages. These are defined the way the engine defines its own.
 * - **It reports what it did**, so a test can assert it rather than assume.
 */

/**
 * `Promise.withResolvers()` — Safari 17.4.
 *
 * Returns the promise together with the two functions that settle it: what
 * `let resolve; const p = new Promise((r) => { resolve = r; })` does by
 * hand.
 *
 * `this` rather than `Promise` on purpose: the spec builds the promise with
 * whatever constructor the method was called on, so a subclass gets its own
 * kind back. It costs one word to be right about.
 */
function installWithResolvers() {
  if (typeof Promise.withResolvers === "function") return false;

  Object.defineProperty(Promise, "withResolvers", {
    value: function withResolvers() {
      let resolve;
      let reject;
      const promise = new this((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    },
    writable: true,
    enumerable: false,
    configurable: true,
  });

  return true;
}

/**
 * `Array.prototype.findLast` and `findLastIndex` — Safari 16.4.
 *
 * The same search as `find` and `findIndex`, from the other end.
 *
 * Written against the spec's shape rather than as `[...this].reverse().find(…)`,
 * which would differ in three ways that matter: it visits holes in a sparse
 * array (the spec does too, as `undefined`), it reads `length` once at the
 * start, and it passes the real index to the predicate rather than a
 * reversed one. The third is the one that silently gives wrong answers.
 */
function installFindLast() {
  const needsFind = typeof Array.prototype.findLast !== "function";
  const needsIndex = typeof Array.prototype.findLastIndex !== "function";
  if (!needsFind && !needsIndex) return [];

  function findLastIndex(predicate, thisArg) {
    if (typeof predicate !== "function") {
      throw new TypeError(`${String(predicate)} is not a function`);
    }
    const list = Object(this);
    for (let index = list.length - 1; index >= 0; index -= 1) {
      const value = list[index];
      if (predicate.call(thisArg, value, index, list)) return index;
    }
    return -1;
  }

  function findLast(predicate, thisArg) {
    const at = findLastIndex.call(this, predicate, thisArg);
    return at === -1 ? undefined : Object(this)[at];
  }

  const define = (name, value) =>
    Object.defineProperty(Array.prototype, name, {
      value,
      writable: true,
      enumerable: false,
      configurable: true,
    });

  /*
   * The two shipped in Safari together, so in practice both are missing or
   * neither is. They are still reported separately: the returned list is
   * what a test and the live page read to see what this browser actually
   * needed, and a list that names something it did not add is a small lie
   * in exactly the place somebody would go looking for the truth.
   */
  const added = [];
  if (needsFind) {
    define("findLast", findLast);
    added.push("Array.prototype.findLast");
  }
  if (needsIndex) {
    define("findLastIndex", findLastIndex);
    added.push("Array.prototype.findLastIndex");
  }

  return added;
}

/**
 * Install everything missing, and say what was installed.
 *
 * Returns the names it added, so a test can check the real behaviour instead
 * of trusting that importing the file did something. On a current browser
 * that is an empty array, which is the healthy answer.
 */
export function installSafariPolyfills() {
  const added = [];
  if (installWithResolvers()) added.push("Promise.withResolvers");
  added.push(...installFindLast());
  return added;
}

/**
 * A string the built bundle can be searched for, and a global that proves it
 * at run time.
 *
 * A check can look for this in each app's built page. An app can depend on
 * this package, never import it, and ship a bundle without the polyfills —
 * the dependency would look like a fix while changing nothing. The marker is
 * how a check tells the difference.
 *
 * **It has to survive both minification and tree shaking.** Minification
 * keeps string literals, so that half is free. Tree shaking is not: an
 * exported constant nobody imports is exactly what a bundler drops, and a
 * check would then report every app as missing the polyfill it does have.
 * So the string is written onto `globalThis` by the side-effecting line
 * below, which keeps it, and which also lets a page be asked at run time
 * whether the polyfill is really there rather than inferring it.
 */
export const SAFARI_SUPPORT_MARKER = "nuance-app-library/safari-support@1";

/* The side effect this module exists for. See the warning at the top. */
export const installed = installSafariPolyfills();

globalThis.__nuanceSafariSupport = { marker: SAFARI_SUPPORT_MARKER, installed };
