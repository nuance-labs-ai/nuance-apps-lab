# The Concept Store

A shop's website with a retailer in it. The Concept Store is a made-up
multi-brand clothing shop: a door, brands and departments across the top, a
floor of pieces, a page for each piece, a bag. Mira keeps it. Come in and she
greets you the way a shopkeeper does, then helps as much as you want: she
walks you to a brand's rail, pulls up to six pieces for what you need, looks at
one with you and says what she thinks, puts it in your bag in your size, and
opens checkout. Or she leaves you to look.

**It is a concept, not a shop.** Nothing is sold here, and the page says so
on every screen. The pieces and their photos belong to the brands (Fear of
God, Alo, Stussy, Aime Leon Dore, JJJJound, Taylor Stitch), read from each
brand's own store, and checkout is a filled cart at that brand's store, where
you pay. Mira never takes payment.

English only. Headphones work best.

![The store's front door during a call: Mira greeting from her corner, the brands and departments across the top, and the sample floor below](assets/screenshot.png)

## Run it

```bash
npm install
cp apps/concept-store/.env.example apps/concept-store/.env   # paste your nk_ key
npm run build --workspace @nuance-app-library/concept-store
npm start --workspace @nuance-app-library/concept-store       # http://localhost:8810
```

- `CONCEPT_STORES` names the brands, as `host=Name` pairs
  (`fearofgod.com=Fear of God,stussy.com=Stussy`); `CONCEPT_STORES=sample` is
  a made-up floor of twelve pieces from three invented brands that needs no
  store. A brand has to be a Shopify store that serves its public
  `/products.json`. Prices are read as US dollars.
- `?debug` shows the event log, `?dev=1` the developer panel, and
  `?demo=picks` or `?demo=bag` lay out her picks and a piece's page, or a
  bag, with no call.
- The box in Mira's corner types a turn to her, for a run with no microphone.

## How it works

```
 server starts ──► reads each brand's products.json at once
                   └─ the floor: sixty pieces a brand, dealt a brand at a time, each with a department and an id
 page loads ──► GET /catalog ──► the site
 "Come in · talk to Mira" ──► POST /nuance-live-session
              her prompt:        the store's retailer; greets at the door; the floor in one line
              tool instructions: how to work the floor, the brands and departments, and how to search it

 "show me the Stussy"            ──► walk_to(brand, department, audience)   the floor shows that rail
 "a hoodie under $200, large"    ──► search_store(...) ──► show_pieces(ids, heading)
 a piece opened, "Ask Mira"      ──► look_closer(id) ──► the result carries the piece's photo
 "I'll take it in large"         ──► bag(id, size, in)
 "I'm ready to check out"        ──► checkout() ──► a button a brand: https://<store>/cart/<variant>:1
```

- Nuance Live, through the SDK itself (`src/backend.js` is the seam), minted by
  `createNuanceLiveSessionRoute` with `persona_id: "mira"`. One call at a time,
  low reasoning. `PERSONA` in `src/prompt.js` is the one place she is named.
- **She greets at the door.** A browser plays sound only after a click, so
  the door is a button: "Come in · talk to Mira" starts the call, and her
  prompt has her welcome the customer to the store by name, say what is on
  the floor in a few words, and ask what brings them in.
- **She lets a customer look.** What the customer does on the site (a rail
  walked to, a piece opened, a size tapped, the bag) reaches her as quiet
  notes, and none of them asks her to speak. One button does: "Ask Mira
  about this", on a piece's page.
- **The floor follows her search.** When she searches, the floor
  turns to what it found, then the rest of those departments, under "Mira is
  looking through: …", so the customer sees what she is choosing from. A
  walk, hers or the customer's, puts the floor back.
- **She is heard, not read.** Her words are not shown beside her; the text
  is kept for drivers and screen readers, and shown under `?debug`.
- **An edit, not a catalogue.** Sixty pieces a brand, from the first page of
  its feed, dealt a brand at a time so none fills the front of the shop.
- **The department is the store's, not the brand's** (`DEPARTMENTS` in
  `src/catalog.js`), from a piece's name, then its brand's type. What fits no
  department (a turntable, coffee beans), what is cut for children, and gift
  cards and the like are left off the floor.
- **The floor is searched, never listed.** The tool instructions give the brands
  and departments with their counts, and `search_store`, which the page
  answers: a piece matches when at least half the words are in it, and a
  word in its name counts for more than one in its description.
- **Nothing a visitor sends reaches a prompt.** Both are written from the
  server's own floor. A brand's copy reaches her only in a search
  result, cut to a shape this app wrote, made plain ASCII and marked as
  information. A piece's id comes from its store and handle, so any copy of
  the server means the same piece by it.
- **Checkout is a filled cart at the brand's store.** A piece keeps the
  variant a cart takes for each size in stock. The bag groups by brand, and
  each brand's button is its Shopify cart link. A piece that comes in sizes
  goes in a cart only once a size is chosen (a chip on its page, or said to
  Mira). Her prompt has her refuse a card number, an address or a password,
  and never say an order is placed.
- Six tools, in `src/tools/`: `search_store`, `show_pieces`, `look_closer`,
  `walk_to`, `bag` and `checkout`.

## Checks

A live run opens a real session with your key:

```bash
NUANCE_LIVE_OK=1 node apps/concept-store/scripts/play.mjs --out artifacts/concept-store/play
```

It comes in, waits for her greeting, and plays five turns (a brand's rail,
picks, a piece opened and asked about, the bag, checkout), writing what the
page reported to `run.json` with a screenshot per turn. `--turns FILE` plays
your own, one a line; `tap:6` opens the sixth piece on the floor and `ask`
presses "Ask Mira about this".

## Not yet

- A brand's own vendor names are not shown, except a line the store lists
  (ESSENTIALS at Fear of God).
- A cart takes one of each piece; discounts, shipping, returns and what is
  still in stock are the brand's, at its own store.
- Showing a brand's pieces on anything public is a call for whoever runs
  the app: `CONCEPT_STORES=sample` shows invented brands only.
