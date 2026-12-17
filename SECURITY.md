# Security

## Reporting a vulnerability

If you find a security problem in this repository, email
**security@nuancelabs.ai**
rather than opening a public issue. Say which app or package, how to
reproduce it, and what it exposes. We will acknowledge within five business
days and tell you what we plan to do.

Problems in the Nuance platform itself, as opposed to this example code, go
to the same address.

## No secrets, ever

- Never commit an API key. Every app reads its key from a `.env` file that
  git ignores; `.env.example` shows the shape with the value blank.
- The key lives on the server only. The browser receives a short-lived
  session token minted by `server.mjs`, never the key, and the mint never
  logs or echoes it.
- Pull requests must contain no keys, tokens, cookies or personal data, in
  code, tests or screenshots. Test fixtures use obviously fake values
  (`nk_test`, `st_fake`) and hosts that do not resolve. A pull request that
  carries a real-looking secret is closed, and the secret is treated as
  leaked.
- A `.env` file or a key file that reached a commit must be rotated at once;
  removing it from history is not enough.
