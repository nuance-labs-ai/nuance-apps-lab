/**
 * The shop floor's state and what each tool call does to it: a search (the
 * floor turns to what it found), where on the floor the customer is, Mira's picks, the piece whose page is open
 * (and the size chosen), and the bag. The page draws `view()` and sends each
 * `output` back; a bad call is answered with `isError`, never thrown. No
 * Nuance imports, no network and no DOM.
 */
import { cartLink, describe, floorLine, money } from "../catalog.js";
import { PICKS_MOST } from "./definitions.js";

/** The most pieces one search returns. */
export const SEARCH_MOST = 12;

/** Words that say nothing about a piece. */
const FILLER = new Set(["for", "the", "and", "with", "in", "of", "to", "an", "on", "my", "me", "something", "some"]);

/** Words of a search, lower-cased, without filler or a plural's last s: "wool coats for the rain" is `wool`, `coat`, `rain`. */
const wordsOf = (text) =>
  String(text ?? "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 1 && !FILLER.has(word))
    .map((word) => (word.length > 3 && word.endsWith("s") ? word.slice(0, -1) : word));

/** Whether one of a piece's words answers a search word: it starts with it, or holds it when the word is long enough to mean something ("coat" in "overcoat"). */
const answers = (word) => (one) => one.startsWith(word) || (word.length >= 4 && one.includes(word));

/** Whether a piece is on the part of the floor named: a brand, a department, who it is for. `men` takes unmarked pieces too. */
function onFloor(piece, { brand, department, audience } = {}) {
  const wantBrand = wordsOf(brand).join(" ");
  const wantDepartment = String(department ?? "").trim().toLowerCase();
  if (wantBrand && wordsOf(piece.brand).join(" ") !== wantBrand && wordsOf(piece.line).join(" ") !== wantBrand) return false;
  if (wantDepartment && wantDepartment !== "any" && piece.department.toLowerCase() !== wantDepartment) return false;
  if (audience === "women") return piece.audience === "women";
  return audience !== "men" || piece.audience !== "women";
}

/**
 * The pieces that match a search, best first. A piece matches when at least
 * half of `query`'s words are somewhere in it, since a customer's words are
 * more than any one brand wrote down. Those with more of the words come
 * first, then a word in the name counts for more than one in the
 * description. Ties keep the floor's order.
 *
 * @param {object[]} pieces
 * @param {{query?: string, department?: string, brand?: string, audience?: string, max_price?: number, size?: string}} asked
 */
export function search(pieces, { query, max_price: most, size, ...floor } = {}) {
  const words = wordsOf(query);
  const wantSize = String(size ?? "").trim().toLowerCase();
  const found = [];
  for (const [at, piece] of pieces.entries()) {
    if (!onFloor(piece, floor)) continue;
    if (Number.isFinite(most) && most > 0 && piece.price > most) continue;
    if (wantSize && !piece.sizes.some((one) => one.toLowerCase() === wantSize)) continue;
    const name = wordsOf(`${piece.title} ${piece.color}`);
    const rest = wordsOf(`${piece.brand} ${piece.line} ${piece.department} ${piece.audience} ${piece.description}`);
    let score = 0;
    let matched = 0;
    for (const word of words) {
      const hit = name.some(answers(word)) ? 3 : rest.some(answers(word)) ? 1 : 0;
      score += hit;
      if (hit > 0) matched += 1;
    }
    if (matched * 2 >= words.length) found.push({ piece, matched, score, at });
  }
  return found.sort((a, b) => b.matched - a.matched || b.score - a.score || a.at - b.at).map((one) => one.piece);
}

/**
 * @param {{pieces: object[]}} store
 */
export function createFloor(store) {
  const byId = new Map(store.pieces.map((piece) => [piece.id, piece]));
  /** Where on the floor the customer is: a brand, a department, who for ("" for all). */
  let where = { brand: "", department: "", audience: "" };
  /**
   * What Mira's last search turned the floor to: the pieces it found, then
   * the rest of their departments, so the customer sees what she is looking
   * through. Null when the floor is where the customer or a walk left it.
   *
   * @type {{words: string, ids: string[]} | null}
   */
  let looking = null;
  /** @type {{heading: string, ids: string[]} | null} */
  let picks = null;
  /** The piece whose page is open, and the size chosen on it ("" for none yet). */
  let open = null;
  let openSize = "";
  /** The bag, oldest first: id to the size chosen ("" for none yet). */
  const bag = new Map();
  /** Whether the bag is open on the customer's screen. */
  let bagOpen = false;

  const unknown = (id) => ({ output: `There is no piece ${String(id).slice(0, 20)} in the store. Use an id from a search result.`, isError: true });
  const find = (id) => byId.get(String(id ?? "").trim().toLowerCase());
  const stock = (piece) => (piece.sizes.length ? `In stock: ${piece.sizes.join(", ")}.` : "In stock, one size.");
  /** One of a piece's sizes in stock by name, whatever its case; "" when it has none by that name. */
  const sizeOf = (piece, name) => piece.sizes.find((size) => size.toLowerCase() === String(name ?? "").trim().toLowerCase()) ?? "";
  /** A brand or department as the store writes it, from however it was asked for; "" when the store has none like it. */
  const named = (asked, of) => {
    const want = wordsOf(asked).join(" ");
    return want ? (store.pieces.map(of).find((value) => value && wordsOf(value).join(" ") === want) ?? "") : "";
  };
  const bagLine = () => {
    if (!bag.size) return "The bag is empty.";
    const lines = [...bag].map(([id, size]) => `${id} ${describe(byId.get(id))}${size ? `, size ${size}` : ""}`);
    return `The bag has ${lines.join("; ")}. Total ${money([...bag.keys()].reduce((sum, id) => sum + byId.get(id).price, 0))}.`;
  };
  /**
   * The bag as carts, one a brand's store, in the order the brands were
   * first bagged: a link to that store's cart with the bagged pieces in it,
   * in the sizes chosen. A piece that comes in sizes and has none chosen
   * cannot go in a cart, and is named instead.
   */
  const carts = () => {
    const stores = new Map();
    for (const [id, size] of bag) {
      const piece = byId.get(id);
      const cart = stores.get(piece.store) ?? { brand: piece.brand, store: piece.store, variants: [], count: 0, total: 0, unsized: [] };
      const variant = piece.sizes.length ? (piece.variants?.[size] ?? "") : (piece.variant ?? "");
      if (variant) {
        cart.variants.push(variant);
        cart.count += 1;
        cart.total += piece.price;
      } else {
        cart.unsized.push(piece);
      }
      stores.set(piece.store, cart);
    }
    return [...stores.values()].map(({ variants, ...cart }) => ({ ...cart, url: cartLink(cart.store, variants) }));
  };
  const whereLine = () => [where.audience && `${where.audience}'s`, where.brand, where.department].filter(Boolean).join(" ") || "the whole floor";

  const tools = {
    search_store(asked) {
      const found = search(store.pieces, asked);
      if (!found.length) return { output: "No piece in the store matches that. Try other words, another department or brand, or a higher price." };
      // The floor follows her: the department of her best find (every department found, when she listed by
      // department or brand alone), with what she found first and the rest of it after, for whoever she searched for.
      const words = String(asked?.query ?? "").trim();
      const departments = new Set(words ? [found[0].department] : found.map((piece) => piece.department));
      const first = found.filter((piece) => departments.has(piece.department));
      const alike = store.pieces.filter((piece) => departments.has(piece.department) && !first.includes(piece) && onFloor(piece, { audience: asked?.audience }));
      looking = { words: (words || [...departments].join(", ")).slice(0, 60), ids: [...first, ...alike].map((piece) => piece.id) };
      where = { brand: "", department: "", audience: "" };
      const lines = found.slice(0, SEARCH_MOST).map(floorLine);
      return { output: `${found.length} ${found.length === 1 ? "piece matches" : "pieces match"}${found.length > SEARCH_MOST ? `; the ${SEARCH_MOST} closest` : ""}, closest first, as id | brand | name | department | for | colour | price | sizes in stock | the brand's description:\n${lines.join("\n")}` };
    },
    show_pieces({ ids, heading }) {
      const asked = [...new Set((Array.isArray(ids) ? ids : []).map((id) => String(id).trim().toLowerCase()))];
      if (!asked.length) return { output: `Name one to ${PICKS_MOST} piece ids to show.`, isError: true };
      const missing = asked.find((id) => !byId.has(id));
      if (missing) return unknown(missing);
      picks = { heading: String(heading ?? "").trim().slice(0, 60) || "Mira's picks", ids: asked.slice(0, PICKS_MOST) };
      open = null;
      bagOpen = false;
      return { output: `On the customer's screen now, under "${picks.heading}": ${picks.ids.map((id) => `${id} ${describe(byId.get(id))}. ${stock(byId.get(id))}`).join(" ")}` };
    },
    look_closer({ id }) {
      const piece = find(id);
      if (!piece) return unknown(id);
      open = piece.id;
      openSize = bag.get(piece.id) ?? "";
      bagOpen = false;
      return {
        output: `${piece.id}'s page is open on the customer's screen: ${describe(piece)}, ${piece.department}. ${stock(piece)}${piece.soldOut.length ? ` Sold out: ${piece.soldOut.join(", ")}.` : ""} The brand says: ${piece.description || "nothing more."}`,
        photo: piece.id,
      };
    },
    walk_to({ brand, department, audience }) {
      const to = { brand: named(brand, (piece) => piece.brand), department: named(department === "any" ? "" : department, (piece) => piece.department), audience: ["men", "women"].includes(audience) ? audience : "" };
      if (String(brand ?? "").trim() && !to.brand) return { output: `The store does not carry "${String(brand).slice(0, 40)}". It carries: ${[...new Set(store.pieces.map((piece) => piece.brand))].join(", ")}.`, isError: true };
      const there = store.pieces.filter((piece) => onFloor(piece, to));
      if (!there.length) return { output: `There is nothing in that part of the store. Try a brand or a department on its own.`, isError: true };
      where = to;
      looking = null;
      open = null;
      bagOpen = false;
      return { output: `The customer is now looking at ${whereLine()}: ${there.length} ${there.length === 1 ? "piece" : "pieces"}, from ${money(Math.min(...there.map((piece) => piece.price)))} to ${money(Math.max(...there.map((piece) => piece.price)))}. Search it to say what is there.` };
    },
    bag({ id, size, in: keep }) {
      const piece = find(id);
      if (!piece) return unknown(id);
      const asked = String(size ?? "").trim();
      const chosen = sizeOf(piece, asked);
      if (keep !== false && asked && !chosen) {
        return { output: `${piece.title} is not in stock in size "${asked.slice(0, 20)}". In stock: ${piece.sizes.join(", ") || "one size"}.`, isError: true };
      }
      if (keep === false) bag.delete(piece.id);
      else bag.set(piece.id, chosen || bag.get(piece.id) || "");
      const needs = keep !== false && piece.sizes.length && !bag.get(piece.id) ? ` It needs a size before checkout: ask which (in stock: ${piece.sizes.join(", ")}), then call bag again with it.` : "";
      return { output: `${keep === false ? "Taken out of" : "Put in"} the bag: ${describe(piece)}${keep !== false && bag.get(piece.id) ? `, size ${bag.get(piece.id)}` : ""}.${needs} ${bagLine()}` };
    },
    checkout() {
      const ready = carts();
      if (!ready.length) return { output: "The bag is empty, so there is nothing to check out. Put a piece in it first.", isError: true };
      const unsized = ready.flatMap((cart) => cart.unsized);
      const filled = ready.filter((cart) => cart.url);
      const waiting = unsized.length ? ` These need a size before they can go in a cart: ${unsized.map((piece) => `${piece.id} ${describe(piece)} (in stock: ${piece.sizes.join(", ")})`).join("; ")}. Ask the customer their size, then call bag with it.` : "";
      bagOpen = true;
      open = null;
      if (!filled.length) return { output: `The bag is open on the customer's screen, but no checkout button is showing yet: no piece in it has a size chosen.${waiting}`, isError: true };
      return { output: `The bag is open on the customer's screen with a checkout button for each brand: ${filled.map((cart) => `${cart.brand} (${cart.count} ${cart.count === 1 ? "piece" : "pieces"}, ${money(cart.total)})`).join("; ")}. Each opens that brand's own store in a new tab with those pieces already in the cart. The customer presses the button and pays there; nothing is bought until they do.${waiting}` };
    },
  };

  return {
    piece: (id) => find(id) ?? null,
    /**
     * Run one tool call.
     *
     * @returns {{output: string, isError?: boolean, photo?: string}} `photo`
     *   names the piece whose picture should ride beside the result.
     */
    run(name, args) {
      const tool = Object.hasOwn(tools, name) ? tools[name] : null;
      if (!tool) return { output: `There is no tool ${String(name).slice(0, 40)}.`, isError: true };
      return tool(args && typeof args === "object" ? args : {});
    },
    /** The customer opened a piece's page themself. Returns the note Mira is given, or null. */
    openPiece(id) {
      const piece = find(id);
      if (!piece) return null;
      open = piece.id;
      openSize = bag.get(piece.id) ?? "";
      bagOpen = false;
      return `The customer opened a piece's page themself: ${describe(piece)} (id ${piece.id}; never say the id aloud). ${stock(piece)}`;
    },
    closePiece() {
      open = null;
      openSize = "";
    },
    /** The customer chose a size on the open piece's page. Returns the note Mira is given, or null. */
    pickSize(name) {
      const piece = open ? byId.get(open) : null;
      const chosen = piece ? sizeOf(piece, name) : "";
      if (!chosen) return null;
      openSize = chosen;
      if (bag.has(piece.id)) bag.set(piece.id, chosen);
      return `The customer chose size ${chosen} for ${describe(piece)} (id ${piece.id}).`;
    },
    /** The customer put a piece in the bag, or took it out, themself, in the size chosen on its page. Returns the note Mira is given, or null. */
    toggleBag(id) {
      const piece = find(id);
      if (!piece) return null;
      const keep = !bag.has(piece.id);
      const size = open === piece.id ? openSize : "";
      if (keep) bag.set(piece.id, size);
      else bag.delete(piece.id);
      return `The customer ${keep ? "put" : "took"} ${describe(piece)}${keep && size ? `, size ${size},` : ""} ${keep ? "in" : "out of"} their bag themself. ${bagLine()}`;
    },
    /** The customer walked to a part of the floor themself. Returns the note Mira is given. */
    walk({ brand = "", department = "", audience = "" } = {}) {
      where = { brand: named(brand, (piece) => piece.brand), department: named(department, (piece) => piece.department), audience: ["men", "women"].includes(audience) ? audience : "" };
      looking = null;
      open = null;
      bagOpen = false;
      return `The customer is browsing ${whereLine()} themself.`;
    },
    setBagOpen(on) {
      bagOpen = on === true;
      if (bagOpen) open = null;
    },
    /** What the page draws. */
    view() {
      const bagged = [...bag.keys()].map((id) => byId.get(id));
      return {
        where: { ...where },
        looking: looking ? looking.words : null,
        floor: looking ? looking.ids.map((id) => byId.get(id)) : store.pieces.filter((piece) => onFloor(piece, where)),
        picks: picks ? { heading: picks.heading, pieces: picks.ids.map((id) => byId.get(id)) } : null,
        open: open ? { piece: byId.get(open), size: openSize } : null,
        bag: bagged.map((piece) => ({ piece, size: bag.get(piece.id) })),
        total: bagged.reduce((sum, piece) => sum + piece.price, 0),
        inBag: (id) => bag.has(id),
        carts: carts(),
        bagOpen,
      };
    },
  };
}
