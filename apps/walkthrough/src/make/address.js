/**
 * Whether this page is the page for something new: its address says `?new`
 * (`/?new`, or `/?new&dev`). Read once, here, so no other module reads the
 * address for it.
 */

/**
 * @param {string} search the address's query, as `location.search` gives it
 * @returns {boolean}
 */
export const isNew = (search) => new URLSearchParams(search).has("new");
