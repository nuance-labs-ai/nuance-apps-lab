/**
 * The person's words, carried to the page for something new from the call
 * that asked for it (`next.js`): taken once as the page loads, they are the
 * brief's first line on the board, her opening quotes them, and the call's
 * first question carries them as the person's, so that the model reads them
 * and the brief may quote them. The one owner of whether they are still to
 * be carried.
 */

/**
 * @param {string} words the words taken as the page loaded; `""` for none
 * @returns {{words: string, carry: (task: {id: string}) => {who: "person", text: string, typed: true}[],
 *   ended: (task: {id: string}, ok: boolean) => void, again: () => void}}
 *   `carry` gives the words to the first question that asks for them, and to none after it; `ended` gives them to the
 *   next question when the one that carried them got no answer; `again` gives them to the first question of a new
 *   thread, which has heard nothing
 */
export function createWanted(words) {
  const kept = typeof words === "string" ? words.trim() : "";
  let due = kept !== "";
  let carrying = null;
  return {
    words: kept,
    carry(task) {
      if (!due) return [];
      due = false;
      carrying = task.id;
      return [{ who: "person", text: kept, typed: true }];
    },
    ended(task, ok) {
      if (carrying !== task.id) return;
      carrying = null;
      if (!ok) due = true;
    },
    again() {
      due = kept !== "";
      carrying = null;
    },
  };
}
