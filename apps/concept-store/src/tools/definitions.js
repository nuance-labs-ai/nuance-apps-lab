/**
 * The retailer's six tools, as minted. Mira calls them; the page
 * runs them (`handlers.js`).
 */
import { DEPARTMENTS } from "../catalog.js";

/** The most pieces Mira's picks hold. */
export const PICKS_MOST = 6;

const PIECE_ID = { type: "string", description: "A piece's id from a search result, such as c3k9x2a." };
const AUDIENCE = { type: "string", enum: ["any", "men", "women"], description: "Who the piece is cut for. 'men' also returns pieces a brand does not mark." };
const DEPARTMENT = { type: "string", enum: ["any", ...DEPARTMENTS.map(([name]) => name)], description: "The department of the store." };

export const TOOLS = Object.freeze([
  {
    type: "function",
    name: "search_store",
    description:
      "Searches the store and returns up to twelve matching pieces with their ids, brands, prices, sizes in stock and the brand's description. The floor on the customer's screen turns to what the search found and pieces like them. Always search before show_pieces: only pieces a search returned exist.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Words a matching piece should have: a garment, a fabric, a colour ('grey hoodie', 'wool overcoat'). A piece need not have every word: the closest come first. Leave empty to list by department or brand alone." },
        department: DEPARTMENT,
        brand: { type: "string", description: "A brand the store carries, as your instructions name it. Leave empty for any." },
        audience: AUDIENCE,
        max_price: { type: "number", description: "The most it may cost, in US dollars. 0 for no limit." },
        size: { type: "string", description: "A size that must be in stock, as the brand writes it (M, 32, 10). Leave empty for any." },
      },
      required: ["query"],
    },
  },
  {
    type: "function",
    name: "show_pieces",
    description:
      "Puts up to six pieces on the customer's screen as Mira's picks, in the order given: a spread to choose from, or an outfit. Call it whenever you recommend or compare pieces, before you answer.",
    parameters: {
      type: "object",
      properties: {
        ids: { type: "array", items: PIECE_ID, minItems: 1, maxItems: PICKS_MOST, description: "One to six piece ids, best pick first." },
        heading: { type: "string", description: "A few words for the heading over the picks, such as 'For a rainy commute'." },
      },
      required: ["ids", "heading"],
    },
  },
  {
    type: "function",
    name: "look_closer",
    description:
      "Opens one piece's own page on the customer's screen and returns its photo and full details. Call it before Mira describes how a piece looks, so it comes from the photo and not from the name.",
    parameters: { type: "object", properties: { id: PIECE_ID }, required: ["id"] },
  },
  {
    type: "function",
    name: "walk_to",
    description:
      "Takes the customer to a part of the store: a brand's rail, a department, or both. The floor on their screen shows only that. Call it when they ask to see a brand or a kind of thing ('show me the Stussy', 'where are the jackets'). Leave everything empty for the whole floor.",
    parameters: {
      type: "object",
      properties: {
        brand: { type: "string", description: "A brand the store carries. Leave empty for every brand." },
        department: DEPARTMENT,
        audience: AUDIENCE,
      },
    },
  },
  {
    type: "function",
    name: "bag",
    description: "Puts a piece in the customer's bag, in their size, or takes it out. Only when the customer asks to buy, take, keep or drop a piece, or names the size of one already in the bag.",
    parameters: {
      type: "object",
      properties: {
        id: PIECE_ID,
        size: { type: "string", description: "The size they want, exactly as the store names it (M, 32). Leave empty if they have not said." },
        in: { type: "boolean", description: "true to put it in the bag, false to take it out." },
      },
      required: ["id", "in"],
    },
  },
  {
    type: "function",
    name: "checkout",
    description:
      "Opens the customer's bag with a checkout button for each brand in it. A button opens that brand's own store with the customer's pieces already in the cart, where they pay. Call it when the customer says they are ready to buy or check out. It takes no arguments.",
    parameters: { type: "object", properties: {} },
  },
]);
