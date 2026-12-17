/**
 * Several brands' stores as one concept store: what the site shows and what
 * Mira, its retailer, searches.
 *
 * A Shopify storefront answers `/products.json` with its products.
 * `piecesOf` turns one brand's into pieces in one shape, with a department
 * this store decides, and `buildStore` puts the brands on one floor. No
 * network and no DOM here: `server.mjs` does the fetching, and the page
 * reads `money` from this file too.
 */

/** What the store is called. It is a concept: nothing here is sold by it. */
export const STORE_NAME = "The Concept Store";

/**
 * The brands it carries, by their own store's host, where nobody has said:
 * each one's name, and the lines of its own that a customer knows by name
 * (a store's other vendor names are its own bookkeeping). Each serves a
 * public feed.
 */
export const STORES = Object.freeze({
  "fearofgod.com": Object.freeze({ name: "Fear of God", lines: Object.freeze(["ESSENTIALS"]) }),
  "aloyoga.com": Object.freeze({ name: "Alo", lines: Object.freeze([]) }),
  "stussy.com": Object.freeze({ name: "Stussy", lines: Object.freeze([]) }),
  "aimeleondore.com": Object.freeze({ name: "Aime Leon Dore", lines: Object.freeze([]) }),
  "jjjjound.com": Object.freeze({ name: "JJJJound", lines: Object.freeze([]) }),
  "taylorstitch.com": Object.freeze({ name: "Taylor Stitch", lines: Object.freeze([]) }),
});

/** What names the made-up floor, in place of the stores. */
export const SAMPLE = "sample";

/** The most read of one brand: products of its feed's first page, and pieces kept. A concept store carries an edit, not a catalogue. */
export const BRAND_LIMITS = Object.freeze({ perPage: 250, pieces: 60 });

/**
 * Brands from `CONCEPT_STORES`: `host=Name` pairs, comma-separated
 * (`fearofgod.com=Fear of God,stussy.com=Stussy`), or `sample`. Prices are
 * read as US dollars. Unset or unreadable, the brands are `STORES`.
 *
 * @param {string|undefined} value
 * @returns {Record<string, {name: string, lines: readonly string[]}> | "sample"}
 */
export function storesFrom(value) {
  if (String(value ?? "").trim() === SAMPLE) return SAMPLE;
  const stores = {};
  for (const pair of String(value ?? "").split(",")) {
    const [host, name] = pair.split("=").map((part) => part.trim());
    if (!host || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host.toLowerCase())) continue;
    stores[host.toLowerCase().replace(/^www\./, "")] = { name: plain(name || host, 40), lines: [] };
  }
  return Object.keys(stores).length ? stores : STORES;
}

/** A brand's feed. The host comes from the configured list only. */
export const feedOf = (host) => `https://${host}/products.json?limit=${BRAND_LIMITS.perPage}`;

/**
 * Text a prompt can carry: plain ASCII on one line, bounded. The API refuses
 * a prompt with non-English characters, and a store's copy is full of curly
 * quotes, accents and trademark signs.
 *
 * @param {unknown} value
 * @param {number} most characters
 */
export function plain(value, most = 200) {
  const text = String(value ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "and")
    .replace(/&[a-z#0-9]+;/gi, " ")
    .replace(/[‘’′]/g, "'")
    .replace(/[“”″]/g, '"')
    .replace(/[‐-―]/g, "-")
    .replace(/[™®©]/g, "")
    .normalize("NFKD")
    .replace(/[^\x20-\x7e]/g, "")
    .replace(/[|]/g, "/")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= most) return text;
  const cut = text.slice(0, most);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), most - 40)).trim()}...`;
}

/** A price as the page and Mira say it: `$1,250`, `$89.50`. */
export function money(amount, currency = "USD") {
  return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: Number.isInteger(amount) ? 0 : 2 }).format(amount);
}

/** One product's option values in stock, by the option's name. */
function optionOf(product, name) {
  const at = (product.options ?? []).findIndex((option) => String(option?.name ?? "").toLowerCase() === name);
  if (at < 0) return [];
  const seen = new Map();
  for (const variant of product.variants ?? []) {
    const label = plain(variant?.[`option${at + 1}`], 24);
    if (label) seen.set(label, seen.get(label) === true || variant.available === true);
  }
  return [...seen].map(([label, available]) => ({ label, available }));
}

/** The parts of a product type a store writes as a path: `Women:Bottoms:Pants` is `women`, `bottoms`, `pants`. */
const typePath = (product) => plain(product.product_type, 80).toLowerCase().split(":").map((part) => part.trim()).filter(Boolean);

const AUDIENCES = { women: "women", womens: "women", men: "men", mens: "men", kids: "kids" };

/**
 * Who a product is cut for: `women`, `kids`, `men`, or `` when the store
 * does not say. From the head of its type's path, else its name and tags.
 */
function audienceOf(product) {
  const head = typePath(product)[0];
  if (Object.hasOwn(AUDIENCES, head)) return AUDIENCES[head];
  const said = `${product.title ?? ""} ${(Array.isArray(product.tags) ? product.tags : []).join(" ")}`.toLowerCase();
  if (/women/.test(said)) return "women";
  if (/\bkids?\b/.test(said)) return "kids";
  return /\bmens?\b|gender:\s*mens/.test(said) ? "men" : "";
}

/**
 * A product's name and colour. A store that has a colour option often ends
 * the name with it too (`Puffer Vest - Black` in Black), and one that has
 * none keeps the colour only there (`Carpenter Pant - Tan`): either way the
 * name is `Puffer Vest` and the colour is told apart.
 */
function nameAndColor(product) {
  const title = plain(product.title, 80);
  const option = optionOf(product, "color").map((one) => one.label).join(", ") || optionOf(product, "colour").map((one) => one.label).join(", ");
  const cut = title.lastIndexOf(" - ");
  if (cut <= 0) return { title, color: option };
  const tail = title.slice(cut + 3);
  if (!option) return { title: title.slice(0, cut), color: tail };
  return tail.toLowerCase() === option.toLowerCase() ? { title: title.slice(0, cut), color: option } : { title, color: option };
}

/** A variant's id as a cart link takes it: digits, or "" when the store gave none. */
const variantId = (variant) => (/^\d{1,20}$/.test(String(variant?.id ?? "")) ? String(variant.id) : "");

/** Each size in stock with the variant a cart takes for it: the first in stock. */
function variantsBySize(product, inStock) {
  const at = (product.options ?? []).findIndex((option) => String(option?.name ?? "").toLowerCase() === "size");
  const bySize = {};
  if (at < 0) return bySize;
  for (const variant of inStock) {
    const label = plain(variant?.[`option${at + 1}`], 24);
    const id = variantId(variant);
    if (label && id && !Object.hasOwn(bySize, label)) bySize[label] = id;
  }
  return bySize;
}

/**
 * A store's cart with these variants in it, one of each: Shopify's cart
 * link, which opens that store's own checkout. Null when there is nothing
 * to put in it.
 *
 * @param {string} host the store's host
 * @param {string[]} variants variant ids
 */
export function cartLink(host, variants) {
  const ids = variants.filter((id) => /^\d{1,20}$/.test(id));
  return ids.length ? `https://${host}/cart/${ids.map((id) => `${id}:1`).join(",")}` : null;
}

/**
 * The store's departments, in the order they are tried: a piece is the first
 * whose words are in its name, else in its brand's own type. Brands name
 * their types every which way, so the department is decided here. The order
 * settles a name with two: a denim jacket is outerwear, a sweatpant is
 * bottoms, a cap is an accessory.
 */
export const DEPARTMENTS = Object.freeze([
  ["Outerwear", /\b(jackets?|\w*coats?|parka|bomber|vest|gilet|blazer|anorak|windbreaker|puffer|trench|overshirt|shacket|outerwear)\b/],
  ["Shoes", /\b(sneakers?|shoes?|boots?|loafers?|sandals?|slides?|runners?|trainers?|mules?|clogs?|footwear)\b/],
  ["Accessories", /\b(hats?|caps?|beanies?|bags?|totes?|backpack|scarf|scarves|socks?|belts?|gloves?|wallets?|sunglasses|eyewear|keychain|jewel\w*|necklace|ring|bracelet|accessor\w+|headwear)\b/],
  ["Dresses", /\b(dress(es)?|jumpsuit|bodysuit|romper|onesie|skirts?)\b/],
  ["Bottoms", /\b(pants?|trousers?|jeans?|shorts?|leggings?|sweatpants?|sweatshorts?|joggers?|chinos?|bottoms?|tights?)\b/],
  ["Sweats", /\b(hoodies?|sweatshirts?|crewnecks?|half[- ]zip|quarter[- ]zip|pullovers?|fleece|sweats?)\b/],
  ["Knitwear", /\b(sweaters?|cardigans?|knits?|knitwear|jumpers?|cashmere|merino)\b/],
  ["Tops", /\b(tees?|t-shirts?|shirts?|polos?|tanks?|tops?|henley|bras?|long ?sleeves?|jerseys?|wovens?)\b/],
]);

/** Where a piece is on the floor: its department, or null when its name and type say none (a turntable, coffee beans). */
export function departmentOf(title, type) {
  for (const text of [String(title).toLowerCase(), String(type).toLowerCase()]) {
    for (const [department, words] of DEPARTMENTS) if (words.test(text)) return department;
  }
  return null;
}

/** What is on a brand's site but not on a shop floor: left off. */
const NOT_FOR_SALE = /\b(gift card|e-gift|shipping|warranty|insurance|protection|donation|sample|reward|points|sticker|test)\b/i;

/** A piece's id from its store and its product's handle: `c` and six letters or digits, the same on every server and every read. */
function idOf(key, taken) {
  for (let salt = 0; ; salt += 1) {
    let hash = 0x811c9dc5;
    for (const char of `${key}${salt || ""}`) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193) >>> 0;
    const id = `c${hash.toString(36).padStart(7, "0").slice(-6)}`;
    if (!taken.has(id)) return id;
  }
}

/**
 * One Shopify product as a piece, or null when nothing of it is in stock, it
 * has no price or picture, it belongs to no department, or it is cut for
 * children: the store is an edit for adults.
 */
function pieceOf(product, host, { name: brand, lines }) {
  const variants = (product?.variants ?? []).filter((variant) => variant?.available === true && variant.requires_shipping !== false);
  const prices = variants.map((variant) => Number(variant.price)).filter((price) => Number.isFinite(price) && price >= 5);
  const pictures = (product?.images ?? []).map((image) => String(image?.src ?? "")).filter((src) => /^(https:\/\/|data:image\/)/.test(src));
  const handle = String(product?.handle ?? "");
  if (!prices.length || !pictures.length || !/^[a-z0-9][a-z0-9-_]*$/i.test(handle)) return null;
  const { title, color } = nameAndColor(product);
  const type = plain(product.product_type, 60);
  const department = departmentOf(title, type);
  const audience = audienceOf(product);
  if (!department || audience === "kids" || NOT_FOR_SALE.test(title) || NOT_FOR_SALE.test(type)) return null;
  const sizes = optionOf(product, "size");
  const vendor = plain(product.vendor, 40);
  return {
    key: `${host}/${handle}`,
    title,
    brand,
    // A house's own line (ESSENTIALS at Fear of God) is said with its name.
    line: lines.find((line) => line.toLowerCase() === vendor.toLowerCase()) ?? "",
    department,
    audience,
    color,
    price: Math.min(...prices),
    sizes: sizes.filter((size) => size.available).map((size) => size.label),
    soldOut: sizes.filter((size) => !size.available).map((size) => size.label),
    // What a cart takes: the variant of each size in stock, and the least expensive in stock for a piece with no sizes.
    variants: variantsBySize(product, variants),
    variant: variantId([...variants].sort((a, b) => Number(a.price) - Number(b.price))[0]),
    store: host,
    description: plain(product.body_html, 300),
    image: pictures[0],
    images: pictures.slice(0, 4),
    url: `https://${host}/products/${handle}`,
  };
}

/**
 * One brand's pieces for the floor, in its store's own order, up to
 * `limits.pieces`.
 *
 * @param {string} host the brand's store
 * @param {{name: string, lines: readonly string[]}} brand the brand, as this store says it
 * @param {object[]} products the store's products
 * @param {{pieces: number}} [limits]
 */
export function piecesOf(host, brand, products, limits = BRAND_LIMITS) {
  const found = [];
  for (const product of Array.isArray(products) ? products : []) {
    if (found.length >= limits.pieces) break;
    const piece = pieceOf(product, host, brand);
    if (piece) found.push(piece);
  }
  return found;
}

/**
 * The floor: every brand's pieces, each with its id, dealt one brand at a
 * time so no brand fills the front of the shop.
 *
 * @param {object[][]} brands each brand's pieces, from `piecesOf`
 */
export function buildStore(brands) {
  const taken = new Set();
  const pieces = [];
  const longest = Math.max(0, ...brands.map((brand) => brand.length));
  for (let at = 0; at < longest; at += 1) {
    for (const brand of brands) {
      if (!brand[at]) continue;
      const { key, ...piece } = brand[at];
      const id = idOf(key, taken);
      taken.add(id);
      pieces.push({ id, ...piece });
    }
  }
  return { name: STORE_NAME, pieces };
}

function countBy(pieces, of) {
  const counts = new Map();
  for (const piece of pieces) counts.set(of(piece), (counts.get(of(piece)) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
}

/** The store's brands, and its departments, each with how many pieces, most first. */
export const brandsOf = (store) => countBy(store.pieces, (piece) => piece.brand);
export const departmentsOf = (store) => countBy(store.pieces, (piece) => piece.department);

/** A piece in a few words: "Fear of God ESSENTIALS 90s Hoodie in Washed Iron Grey, $170". */
export function describe(piece) {
  return `${piece.brand}${piece.line ? ` ${piece.line}` : ""} ${piece.title}${piece.color ? ` in ${piece.color}` : ""}, ${money(piece.price)}`;
}

/** One piece as a line for Mira's tools. */
export function floorLine(piece) {
  return [
    piece.id,
    `${piece.brand}${piece.line ? ` (${piece.line})` : ""}`,
    piece.title,
    piece.department,
    piece.audience || "anyone",
    piece.color || "one colour",
    money(piece.price),
    piece.sizes.length ? `in stock: ${piece.sizes.join(", ")}` : "in stock, one size",
    piece.description || "no description",
  ].join(" | ");
}

/** The store in a line: how much there is, from whom, of what, at what prices. */
export function storeSummary(store) {
  const prices = store.pieces.map((piece) => piece.price);
  return [
    `${store.pieces.length.toLocaleString("en-US")} pieces`,
    prices.length ? `, from ${money(Math.min(...prices))} to ${money(Math.max(...prices))}` : "",
    `, from ${brandsOf(store).map(([brand]) => brand).join(", ")}`,
  ].join("");
}
