/**
 * A line as plain words, for comparing what was said with a phrase or a name. It imports nothing: comparing words
 * reaches no table of phrases and none of her instructions.
 */

/** What was said as plain words: small letters, no punctuation, no apostrophes, single spaces. */
export const plain = (text) =>
  String(text ?? "")
    .toLowerCase()
    .replace(/[‘’'`]/g, "")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
