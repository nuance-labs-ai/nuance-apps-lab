/**
 * A rate limit, in memory.
 *
 * Minting is not free: every token can start a conversation, and conversations
 * cost money and capacity. Without a limit, one page left open in a loop — or
 * one person with a script — can spend an account's quota in a minute.
 *
 * **This is per process and it forgets everything on restart.** That is fine
 * for one server and for reading as an example. Behind more than one instance,
 * or behind an autoscaler, each instance counts separately, so put the real
 * limit in Redis or in front of the app. Keeping it honest and obvious here
 * beats a half-built distributed limiter nobody trusts.
 */

/**
 * A fixed-window counter.
 *
 * Fixed windows, not a sliding log, because the point is to stop runaway
 * spending, not to be exact at the boundary. The worst case is twice the
 * allowance across two adjacent windows, which is a price worth paying for
 * one integer per visitor.
 *
 * @param {object} [options]
 * @param {number} [options.perWindow] how many mints one visitor may have
 * @param {number} [options.windowMs] how long a window lasts
 * @param {() => number} [options.now] injectable clock, for tests
 */
export function createRateLimit({
  perWindow = 5,
  windowMs = 60_000,
  now = Date.now,
} = {}) {
  /** @type {Map<string, {count: number, resets: number}>} */
  const seen = new Map();

  /** Drop expired entries so an open process does not grow without bound. */
  function sweep(at) {
    for (const [key, entry] of seen) {
      if (entry.resets <= at) seen.delete(key);
    }
  }

  return {
    /**
     * Count one attempt.
     *
     * @param {string} key who is asking: an end-user id, or an address
     * @returns {{allowed: boolean, remaining: number, retryAfterSeconds: number}}
     */
    take(key) {
      const at = now();
      // Sweeping on write keeps this to one pass and no timers, which matters
      // because a timer would hold the process open.
      if (seen.size > 1000) sweep(at);

      const entry = seen.get(key);
      if (!entry || entry.resets <= at) {
        seen.set(key, { count: 1, resets: at + windowMs });
        return { allowed: true, remaining: perWindow - 1, retryAfterSeconds: 0 };
      }
      if (entry.count >= perWindow) {
        return {
          allowed: false,
          remaining: 0,
          retryAfterSeconds: Math.max(1, Math.ceil((entry.resets - at) / 1000)),
        };
      }
      entry.count += 1;
      return {
        allowed: true,
        remaining: perWindow - entry.count,
        retryAfterSeconds: 0,
      };
    },

    /** How many visitors are being counted. For tests and for a health page. */
    size: () => seen.size,
  };
}

/**
 * Who to count against.
 *
 * The end-user id if the app has one, because that is the actual person and
 * it survives a changing address. Otherwise the socket's address — and
 * `x-forwarded-for` only when you have told it to trust a proxy, since anyone
 * can send that header and a limiter that believes it is no limiter at all.
 *
 * @param {import("node:http").IncomingMessage} req
 * @param {string|undefined} endUserId
 * @param {{trustProxy?: boolean}} [options]
 */
export function visitorKey(req, endUserId, { trustProxy = false } = {}) {
  if (endUserId) return `user:${endUserId}`;
  if (trustProxy) {
    const forwarded = req.headers["x-forwarded-for"];
    const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)
      ?.split(",")[0]
      ?.trim();
    if (first) return `ip:${first}`;
  }
  return `ip:${req.socket?.remoteAddress ?? "unknown"}`;
}
