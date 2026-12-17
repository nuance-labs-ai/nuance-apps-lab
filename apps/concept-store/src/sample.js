/**
 * A made-up floor, for running the store with no brand to read:
 * `CONCEPT_STORES=sample`. Three invented brands with four pieces each, in
 * the shape of a Shopify feed's products, so they go through `piecesOf` like
 * a real brand's. Each picture is drawn here as an SVG swatch.
 */

/** A flat drawing of a garment in one colour, as a data URL. */
function swatch(fill, trim, kind) {
  const shapes = {
    coat: `<path d="M170 110 L240 150 L310 110 L400 170 L372 330 L340 318 L340 560 L140 560 L140 318 L108 330 L80 170 Z" fill="${fill}"/><path d="M240 150 L240 560" stroke="${trim}" stroke-width="6"/>`,
    top: `<path d="M170 130 L240 165 L310 130 L400 190 L372 300 L335 285 L335 470 L145 470 L145 285 L108 300 L80 190 Z" fill="${fill}"/><path d="M190 135 Q240 190 290 135" fill="none" stroke="${trim}" stroke-width="8"/>`,
    pants: `<path d="M150 110 L330 110 L350 560 L262 560 L240 250 L218 560 L130 560 Z" fill="${fill}"/><path d="M150 138 L330 138" stroke="${trim}" stroke-width="6"/>`,
    cap: `<path d="M120 360 Q240 150 360 360 Z" fill="${fill}"/><path d="M110 360 Q270 400 420 372 L420 392 Q270 424 110 384 Z" fill="${trim}"/>`,
  };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 640"><rect width="480" height="640" fill="#eceae5"/>${shapes[kind]}</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/** The next made-up variant id. */
let nextVariant = 5000;

function product(handle, title, type, color, price, sizes, inStock, body, fill, trim, kind) {
  return {
    handle,
    title,
    vendor: "",
    product_type: type,
    tags: [],
    body_html: `<p>${body}</p>`,
    options: sizes.length ? [{ name: "Color" }, { name: "Size" }] : [{ name: "Color" }],
    variants: (sizes.length ? sizes : [""]).map((size) => ({ id: (nextVariant += 1), option1: color, option2: size || null, price: price.toFixed(2), available: size ? inStock.includes(size) : true, requires_shipping: true })),
    images: [{ src: swatch(fill, trim, kind) }],
  };
}

const SIZES = ["S", "M", "L", "XL"];

/** The sample's brands, as `[host, name, products]`. Their links go nowhere. */
export const SAMPLE_BRANDS = Object.freeze([
  [
    "northline.invalid",
    "Northline",
    [
      product("field-jacket", "Waxed Field Jacket", "Outerwear", "Olive", 320, SIZES, ["S", "M", "L"], "A waxed cotton field jacket with four patch pockets and a corduroy collar. Sheds light rain. Boxy fit, hits at the hip.", "#5b6240", "#2f3320", "coat"),
      product("wool-overcoat", "Double-Faced Wool Overcoat", "Outerwear", "Charcoal", 780, SIZES, ["M", "L", "XL"], "An unlined overcoat in double-faced wool, cut long and relaxed with dropped shoulders. Knee length.", "#3c3d42", "#1d1e21", "coat"),
      product("oxford-shirt", "Heavy Oxford Shirt", "Shirts", "White", 140, SIZES, ["S", "M", "L", "XL"], "A button-down in heavy cotton oxford that softens with every wash. Cut straight with a locker loop.", "#f4f1ea", "#b9b3a6", "top"),
      product("pleated-trouser", "Pleated Wool Trouser", "Trousers", "Graphite", 260, ["30", "32", "34", "36"], ["30", "32", "36"], "A double-pleated trouser in midweight wool with a high rise and a full, tapering leg.", "#4a4b50", "#26272a", "pants"),
    ],
  ],
  [
    "slowcoast.invalid",
    "Slow Coast",
    [
      product("heavy-hoodie", "Heavyweight Hoodie", "Fleece", "Heather Grey", 150, SIZES, ["S", "M", "L", "XL"], "A hoodie in 16oz brushed-back fleece with a double-layer hood and no drawcord. Roomy, cropped at the hem.", "#b5b5b3", "#7f7f7d", "top"),
      product("logo-tee", "Sunfade Graphic Tee", "Tees", "Washed Black", 55, SIZES, ["M", "L"], "A boxy tee in garment-dyed jersey with a small chest print, washed to look ten summers old.", "#2f2e2c", "#8f897c", "top"),
      product("work-pant", "Canvas Work Pant", "Pants", "Tobacco", 135, ["30", "32", "34", "36"], ["30", "32", "34"], "A loose carpenter pant in 12oz cotton canvas with a hammer loop and double knees.", "#8a5f38", "#55381f", "pants"),
      product("six-panel-cap", "Six-Panel Cap", "Headwear", "Navy", 45, [], [], "An unstructured cap in washed cotton twill with a curved brim and a brass buckle.", "#27365a", "#141d33", "cap"),
    ],
  ],
  [
    "stillform.invalid",
    "Stillform",
    [
      product("womens-rib-tank", "Womens Rib Tank", "Women:Tops:Tanks", "Bone", 48, SIZES, ["S", "M", "L"], "A fitted tank in soft ribbed modal with a high neck. Layers under anything.", "#e6dfd0", "#b9b09b", "top"),
      product("womens-flare-legging", "Womens Flare Legging", "Women:Bottoms:Leggings", "Black", 98, SIZES, ["S", "M"], "A high-waist legging in sculpting stretch with a soft flare from the knee. Squat-proof.", "#1c1b1a", "#4a4947", "pants"),
      product("womens-wool-coat", "Womens Belted Wool Coat", "Women:Outerwear:Coats", "Camel", 420, SIZES, ["S", "M", "L"], "A wrap coat in brushed wool blend with a shawl collar and a tie belt. Falls to mid calf.", "#b98b55", "#7a5a34", "coat"),
      product("mens-track-jacket", "Mens Tech Track Jacket", "Men:Outerwear:Jackets", "Slate", 128, SIZES, ["M", "L", "XL"], "A light track jacket in four-way stretch with a stand collar and zip pockets. Packs small.", "#5f6b77", "#39424b", "coat"),
    ],
  ],
]);
