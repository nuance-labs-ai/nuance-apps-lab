/**
 * Numbers as digits, however they were written or heard.
 *
 * The person's words and her quote of them write numbers differently:
 * speech recognition hears "95 thousand", she writes "ninety five thousand",
 * the server's transcript "95,000". All three are the same words, so a quote
 * is checked with every number as digits on both sides.
 */
const SMALL = Object.freeze({
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70,
  eighty: 80, ninety: 90,
});
const SCALE = Object.freeze({ thousand: 1_000, million: 1_000_000, billion: 1_000_000_000 });

const isNumberWord = (word) => Object.hasOwn(SMALL, word) || word === "hundred" || Object.hasOwn(SCALE, word);

/**
 * Words in a normalised text (lower case, single spaces) with each number as
 * one run of digits: "ninety five thousand", "95 thousand" and "95k" are all
 * "95000". Two numbers said one after the other stay two ("twenty twenty six"
 * is "20 26"), so no sum is made up from words that were not one number.
 */
export function digitsFor(normalised) {
  const words = String(normalised ?? "").split(" ").filter(Boolean);
  const out = [];
  let total = 0;
  let current = 0;
  let inNumber = false;
  // What the group since the last "hundred" or scale already holds: a tens word, a unit (or teen).
  let tens = false;
  let unit = false;
  const flush = () => {
    if (inNumber) out.push(String(total + current));
    total = 0;
    current = 0;
    inNumber = false;
    tens = false;
    unit = false;
  };
  const small = (value) => {
    const isTens = value >= 20;
    // A word that cannot carry on this number ("twenty" after "twenty") starts the next one.
    if (inNumber && (isTens ? tens || unit : unit)) flush();
    current += value;
    if (isTens) tens = true;
    else unit = true;
    inNumber = true;
  };
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    const parts = word.split("-");
    const next = words[i + 1];
    if (/^\d+k$/.test(word)) {
      flush();
      out.push(String(Number(word.slice(0, -1)) * 1_000));
      continue;
    }
    // Digits that a scale word goes on to multiply: "95 thousand".
    if (/^\d+$/.test(word) && Object.hasOwn(SCALE, next ?? "")) {
      flush();
      current = Number(word);
      inNumber = true;
      unit = true;
      continue;
    }
    if (parts.every(isNumberWord)) {
      for (const part of parts) {
        if (Object.hasOwn(SMALL, part)) small(SMALL[part]);
        else if (part === "hundred") {
          current = (current || 1) * 100;
          inNumber = true;
          tens = false;
          unit = false;
        } else {
          total += (current || 1) * SCALE[part];
          current = 0;
          inNumber = true;
          tens = false;
          unit = false;
        }
      }
      continue;
    }
    // "and" inside a number ("one hundred and five") stays part of it.
    if (inNumber && word === "and" && Object.hasOwn(SMALL, next ?? "")) continue;
    flush();
    out.push(word);
  }
  flush();
  return out.join(" ");
}
