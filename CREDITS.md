# Credits

## Type

[`apps/hard-talk`](apps/hard-talk) is set in Helvetica Neue where the system
has it, and otherwise in
[Hanken Grotesk](https://fonts.google.com/specimen/Hanken+Grotesk), served by
Google Fonts under the SIL Open Font License 1.1.

## Pictures

The office photograph behind Mira in `apps/hard-talk` is a stock picture under
a licence that allows commercial use without attribution, blurred by
`apps/hard-talk/scripts/office.mjs`. Her still is one of her own frames.

## Store data

[`apps/concept-store`](apps/concept-store) reads a Shopify store's public
`/products.json` when you point it at one. The pieces, their photographs and
their descriptions belong to that store. The app ships with a made-up floor
(`sample`) that needs no store.

## Code

[`apps/walkthrough`](apps/walkthrough) calls the Claude API through
`@anthropic-ai/sdk` (MIT). Everything else here is the library's own, under
the licence in [LICENSE](LICENSE).
