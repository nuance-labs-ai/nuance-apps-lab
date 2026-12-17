/**
 * A pull request's number, as the server takes one and an address writes one: digits, with no zero first,
 * at most seven of them.
 */
const NUMBER = /^[1-9][0-9]{0,6}$/;

/**
 * Whether `value` is written as a pull request's number.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export const isNumber = (value) => (typeof value === "string" || typeof value === "number") && NUMBER.test(String(value));
