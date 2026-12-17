/**
 * A stand-in for Google's sign-in, the Gmail API and the X API, for trying the
 * app's `inbox` end to end without anyone's real accounts. Launch the app with
 * `-personaAccounts http://127.0.0.1:8899`, connect Gmail with any iOS-shaped
 * client ID and X with the keys below, and talk to her: what she sends or posts
 * lands here, never anywhere else.
 *
 *   node test/fake-accounts.mjs            # listens on 127.0.0.1:8899
 *   curl http://127.0.0.1:8899/_outbox     # what was sent and posted
 *
 * It checks what the real services check: the PKCE verifier against its
 * challenge, the Bearer token on Gmail calls, and the OAuth 1.0a signature on
 * every X call, signed with these stand-in keys.
 */
import { createHash, createHmac, randomUUID } from "node:crypto";
import { createServer } from "node:http";

const PORT = Number(process.env.PORT ?? 8899);
export const X_KEYS = {
  consumerKey: "standin-consumer-key",
  consumerSecret: "standin-consumer-secret",
  token: "standin-access-token",
  tokenSecret: "standin-access-secret",
};

const now = Date.now();
const MAIL = [
  {
    id: "m-jordan", threadId: "t-jordan", unread: true, at: now - 40 * 60_000,
    from: "Jordan Lee <jordan@example.com>", subject: "Offsite agenda", messageId: "<m-jordan@example.com>",
    body: "Hi! Here's the agenda for the offsite on Thursday: product review in the morning, then planning after lunch. Does it look right to you?\n\nJordan",
  },
  {
    id: "m-priya", threadId: "t-priya", unread: true, at: now - 2 * 3_600_000,
    from: "Priya Shah <priya@example.com>", subject: "Lunch this week?", messageId: "<m-priya@example.com>",
    body: "Want to grab lunch this week? I'm free Wednesday or Friday.\n\nOn Mon, Nov 16, 2026 at 9:14 AM You <you@example.com> wrote:\n> Let's catch up soon",
  },
];
const POSTS = [
  { id: "1900000000000000001", author_id: "201", text: "@you the offsite deck looks great. Can you share the plan doc?", created_at: new Date(now - 30 * 60_000).toISOString() },
  { id: "1900000000000000002", author_id: "202", text: "@you are you coming to the meetup Thursday? Saving you a seat.", created_at: new Date(now - 3 * 3_600_000).toISOString() },
];
const FOLLOWING = [
  { id: "1900000000000000003", author_id: "203", text: "Fog's rolling in early tonight &amp; the bridge is gone already.", created_at: new Date(now - 10 * 60_000).toISOString() },
];
const USERS = [
  { id: "201", name: "Jordan Lee", username: "jordanlee" },
  { id: "202", name: "Priya Shah", username: "priyashah" },
  { id: "203", name: "SF Weather Watch", username: "sfweather" },
];

const codes = new Map(); // code -> { challenge, clientId, redirect }
const tokens = new Set();
export const outbox = [];

const b64url = (buffer) => Buffer.from(buffer).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const encode = (text) => encodeURIComponent(text).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

function send(res, status, body, headers = {}) {
  res.writeHead(status, { "Content-Type": "application/json", ...headers });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

/** The OAuth 1.0a signature X expects, from the request as it arrived. */
export function signature(method, baseUrl, params, keys = X_KEYS) {
  const pairs = Object.entries(params).map(([k, v]) => [encode(k), encode(v)]).sort(([a, x], [b, y]) => (a === b ? (x < y ? -1 : 1) : a < b ? -1 : 1));
  const base = [method.toUpperCase(), encode(baseUrl), encode(pairs.map(([k, v]) => `${k}=${v}`).join("&"))].join("&");
  return createHmac("sha1", `${encode(keys.consumerSecret)}&${encode(keys.tokenSecret)}`).update(base).digest("base64");
}

function signedByX(req, url) {
  const header = req.headers.authorization ?? "";
  if (!header.startsWith("OAuth ")) return false;
  const oauth = Object.fromEntries([...header.slice(6).matchAll(/(\w+)="([^"]*)"/g)].map(([, k, v]) => [k, decodeURIComponent(v)]));
  if (oauth.oauth_consumer_key !== X_KEYS.consumerKey || oauth.oauth_token !== X_KEYS.token) return false;
  const { oauth_signature: given, ...rest } = oauth;
  const params = { ...Object.fromEntries(url.searchParams), ...rest };
  return given === signature(req.method, `http://${req.headers.host}${url.pathname}`, params);
}

function gmailMessage(mail, format) {
  const headers = [
    { name: "From", value: mail.from }, { name: "Subject", value: mail.subject }, { name: "Message-ID", value: mail.messageId },
  ];
  const message = { id: mail.id, threadId: mail.threadId, snippet: mail.body.split("\n")[0].slice(0, 120), internalDate: String(mail.at), payload: { mimeType: "multipart/alternative", headers } };
  if (format === "full") message.payload.parts = [{ mimeType: "text/plain", body: { data: b64url(mail.body) } }];
  return message;
}

function xPosts(posts) {
  const ids = new Set(posts.map((p) => p.author_id));
  return { data: posts, includes: { users: USERS.filter((u) => ids.has(u.id)) }, meta: { result_count: posts.length } };
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const path = url.pathname;
  console.log(`${req.method} ${path}`);

  // Google's sign-in: straight back to the app with a code.
  if (path === "/o/oauth2/v2/auth") {
    const p = url.searchParams;
    if (!p.get("client_id")?.endsWith(".apps.googleusercontent.com") || p.get("code_challenge_method") !== "S256") return send(res, 400, { error: "invalid_request" });
    const code = `code-${randomUUID()}`;
    codes.set(code, { challenge: p.get("code_challenge"), clientId: p.get("client_id"), redirect: p.get("redirect_uri") });
    res.writeHead(302, { Location: `${p.get("redirect_uri")}?state=${encode(p.get("state") ?? "")}&code=${encode(code)}` });
    return res.end();
  }
  if (path === "/token" && req.method === "POST") {
    const form = new URLSearchParams(await readBody(req));
    if (form.get("grant_type") === "authorization_code") {
      const asked = codes.get(form.get("code"));
      codes.delete(form.get("code"));
      const challenge = b64url(createHash("sha256").update(form.get("code_verifier") ?? "").digest());
      if (!asked || asked.challenge !== challenge || asked.redirect !== form.get("redirect_uri")) return send(res, 400, { error: "invalid_grant", error_description: "Bad code or verifier." });
    } else if (form.get("grant_type") !== "refresh_token" || form.get("refresh_token") !== "standin-refresh") {
      return send(res, 400, { error: "invalid_grant", error_description: "Token has been expired or revoked." });
    }
    const access = `standin-access-${randomUUID()}`;
    tokens.add(access);
    return send(res, 200, { access_token: access, refresh_token: "standin-refresh", expires_in: 3599, token_type: "Bearer" });
  }

  // Gmail.
  if (path.startsWith("/gmail/v1/")) {
    if (!tokens.has((req.headers.authorization ?? "").replace("Bearer ", ""))) return send(res, 401, { error: { code: 401, message: "Invalid Credentials" } });
    if (path === "/gmail/v1/users/me/profile") return send(res, 200, { emailAddress: "you@example.com" });
    if (path === "/gmail/v1/users/me/messages") {
      const unreadOnly = (url.searchParams.get("q") ?? "").includes("is:unread");
      const found = MAIL.filter((m) => !unreadOnly || m.unread).slice(0, Number(url.searchParams.get("maxResults") ?? 10));
      return send(res, 200, { messages: found.map((m) => ({ id: m.id, threadId: m.threadId })), resultSizeEstimate: found.length });
    }
    if (path === "/gmail/v1/users/me/messages/send" && req.method === "POST") {
      const { raw, threadId } = JSON.parse(await readBody(req));
      const email = Buffer.from(raw.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
      const [head, body] = email.split("\r\n\r\n");
      const text = Buffer.from(body ?? "", "base64").toString("utf8");
      outbox.push({ service: "gmail", threadId, head, text, at: new Date().toISOString() });
      console.log(`SENT on Gmail (thread ${threadId}):\n${head}\n\n${text}\n`);
      return send(res, 200, { id: `sent-${outbox.length}`, threadId, labelIds: ["SENT"] });
    }
    const match = path.match(/^\/gmail\/v1\/users\/me\/messages\/([\w-]+)$/);
    const mail = match && MAIL.find((m) => m.id === match[1]);
    if (mail) return send(res, 200, gmailMessage(mail, url.searchParams.get("format")));
    return send(res, 404, { error: { code: 404, message: "Requested entity was not found." } });
  }

  // X.
  if (path.startsWith("/2/")) {
    if (!signedByX(req, url)) return send(res, 401, { title: "Unauthorized", detail: "Unauthorized", status: 401 });
    if (path === "/2/users/me") return send(res, 200, { data: { id: "100", name: "You", username: "you" } });
    if (path === "/2/users/100/mentions") return send(res, 200, xPosts(POSTS));
    if (path === "/2/users/100/timelines/reverse_chronological") return send(res, 200, xPosts(FOLLOWING));
    if (path === "/2/tweets/search/recent") return send(res, 200, xPosts([...POSTS, ...FOLLOWING]));
    if (path === "/2/tweets" && req.method === "POST") {
      const { text, reply } = JSON.parse(await readBody(req));
      const id = String(1_900_000_000_000_000_100n + BigInt(outbox.length));
      outbox.push({ service: "x", text, inReplyTo: reply?.in_reply_to_tweet_id ?? null, id, at: new Date().toISOString() });
      console.log(`POSTED on X${reply ? ` (reply to ${reply.in_reply_to_tweet_id})` : ""}: ${text}\n`);
      return send(res, 201, { data: { id, text } });
    }
    const match = path.match(/^\/2\/tweets\/(\d+)$/);
    const post = match && [...POSTS, ...FOLLOWING].find((p) => p.id === match[1]);
    if (post) { const { data, includes } = xPosts([post]); return send(res, 200, { data: data[0], includes }); }
    return send(res, 404, { title: "Not Found Error", detail: "Could not find tweet.", status: 404 });
  }

  if (path === "/_outbox") return send(res, 200, outbox);
  send(res, 404, { error: "not here" });
});

if (import.meta.url === `file://${process.argv[1]}`) {
  server.listen(PORT, "127.0.0.1", () => console.log(`Stand-in Gmail and X on http://127.0.0.1:${PORT}`));
}
export { server };
