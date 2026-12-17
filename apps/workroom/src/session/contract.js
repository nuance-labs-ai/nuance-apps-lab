/**
 * A session: one call with the persona, live or scripted. Types only.
 *
 * Both kinds speak to the rest of the page the same way. They put the call's
 * signals on the bus (`signals/signals.js`), hand the worker's tool calls to
 * the desk and send its answers back, and tell the page what to write in her
 * panel. The page tells a session when to start and end, what the person
 * typed, when the work is held, and when she may ask about work that was
 * stopped.
 */

/** @typedef {import("../signals/signals.js").Bus} Bus */
/** @typedef {import("../desk/contract.js").Desk} Desk */
/** @typedef {import("../desk/contract.js").Reading} Reading */

/**
 * @typedef {"idle" | "connecting" | "live" | "ended" | "problem"} CallState
 */

/**
 * What a session tells the page to show. Every field is optional: a session calls back with what changed.
 * @typedef {object} Showing
 * @property {CallState} [state]
 * @property {string} [status] one line under her name ("Listening", "Working on the sheet")
 * @property {string} [caption] her words in the reply under way; empty when a new reply starts
 * @property {string} [heard] the person's words in the remark under way, and last what a mark of their vanishing pen
 *   was read as: the reading's few words (`Reading.short`), which name the place as a person sees it, with no id
 * @property {boolean} [speaking] she is speaking
 * @property {string} [problem] what went wrong, in words the person can act on
 */

/**
 * @typedef {object} SessionParts what a session is made with
 * @property {Bus} bus where it puts the call's signals
 * @property {Desk} desk where the worker's tool calls go
 * @property {(showing: Showing) => void} show
 * @property {HTMLVideoElement} video her video goes here, muted
 * @property {HTMLAudioElement} audio her voice goes here
 * @property {{mark: (ref: import("../instruments/contract.js").Ref) => Promise<Reading | null>}} [pen]
 *   for a scripted call: the page's vanishing pen. `mark` draws a ring round a place of the instrument in
 *   front, as the demo's own person, at a hand's pace, and resolves with what the page read of it (null when
 *   the place is not on screen). It tells no session: the script that asked is the one that answers.
 */

/**
 * @typedef {object} Session
 * @property {"live" | "scripted"} kind
 * @property {() => Promise<void>} start resolves when the call is live, or when it could not be started
 * @property {() => Promise<void>} end hangs up
 * @property {(text: string) => void} say the person typed this; she is asked to answer it
 * @property {(held: boolean, why: string, kind?: "stop" | "bid" | "talk" | "hands" | null, after?: {goes: boolean, gone: boolean}) => void} hold
 *   The attention model held the work, or the hold is over. `kind` is how the work came to be held: the person
 *   stopped it, asked for her attention, drew her into talk, or took the canvas by hand. It is null when the
 *   hold is over, and `after` then says what became of the work: `goes`, whether any task is under way;
 *   `gone`, whether the work that was held is over because the person gave it up or her own stop ended it.
 *   The session tells the persona, in a quiet line, so she does not narrate work that is standing still, stay
 *   silent about work that has started again, or wait on work that will not. A hold whose kind changes while
 *   it stands is told again, held and with the new kind. A call that ends while the work is held is not told
 *   that it goes on: its open tasks end with it. A line that does not go because the room cannot send is
 *   owed: the newest word on the hold goes when the room is connected again, worded as things then stand.
 * @property {(why: string) => void} [nudge]
 *   Work the person stopped has sat in silence for a while: the persona may ask, once, whether to pick it
 *   back up. The page says so when the attention model does, at most once in a hold.
 * @property {(reading: Reading, how?: {settled?: boolean}) => void} [mark]
 *   The person made a mark with the vanishing pen, and the page read it. Told at each lift of the pen
 *   (`settled: false`) and once more when no stroke has followed for 0.7 s (`settled: true`), with the reading
 *   the mark is left with. The session shows what was read where the page shows what it heard, beside the
 *   person's own words when they speak with it, and tells the persona once for a mark, in a quiet line that
 *   asks for no turn: at once and by itself on a quiet floor with nothing in hand, or with the work held
 *   (she may say what it is); at once, worded as needing no reply, while the person is speaking or has just
 *   been, and worded as late where a task was handed off since they began to speak; with the person's next
 *   words while something of hers is in hand, and as her reply ends while she is speaking (with the person's
 *   words, if those come first): in either case only while the mark is under twenty seconds old and its
 *   instrument is still in front. The same place marked again within twenty seconds of a mark she was told
 *   of is shown and not told again. A mark on a place of the canvas that she was told of is taken back in
 *   one line with the person's next remark, where the mark is over twenty seconds old as that remark begins,
 *   or its instrument is no longer in front; a newer mark on a place that she is told of stands in its
 *   stead, and nothing is taken back after that one's line. A reading of nothing is shown and not told. A
 *   scripted session's stand-in says the reading itself when the floor is free and nothing of hers is in
 *   hand: no task under way, or the work held. It says the reading's words for the person (`aloud`) where
 *   the reading has them, and `said` where it has none; a live session sends the persona `said` and never
 *   `aloud`.
 * @property {() => CallState} state
 */

export {};
