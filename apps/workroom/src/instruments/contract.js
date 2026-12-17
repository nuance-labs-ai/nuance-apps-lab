/**
 * The contract every instrument keeps, and what the desk asks of each one.
 * Types only: no DOM, no network, no SDK import.
 *
 * An instrument is three things in three files of its own folder:
 *
 *   model.js   the instrument's state and the changes it takes, as plain data
 *   tools.js   the persona's tools on it: their definitions, and what a call does to a model
 *   view.js    the DOM half: draws a model, lets the person edit it by hand
 *
 * The desk keeps a pair of models of each instrument. `truth` changes the moment a
 * tool call arrives, so its result goes straight back to the worker. `shown`
 * is what the view draws: it catches up beat by beat as the desk's performer
 * plays the change, so the work reads as the persona doing it. When nothing
 * is waiting to be played, the two are equal.
 */

/** @typedef {"sheet" | "slides" | "board" | "code"} InstrumentId */
/** @typedef {"persona" | "user"} Actor */

/**
 * A place on an instrument, as text the worker, the tools and the cursor all use:
 *   sheet   "Sheet1!B2:D8", "C:C", "3:3", "chart:ch1"
 *   slides  "3", "3#title", "3#bullets.2", "3#notes"
 *   board   "ideas-3", "group:ideas", "region:top_left"
 *   code    "app.js", "app.js:10-24", "preview", "console"
 * @typedef {string} Ref
 */

/**
 * One change, as plain JSON. Each instrument has its own vocabulary
 * (`{op: "write", start, rows}`, `{op: "set_slide", slide, title}` …).
 * A tool turns a call's arguments into ops; a hand edit makes ops too.
 * @typedef {{op: string, [key: string]: unknown}} Op
 */

/**
 * One visible step of a change. Applying a result's beats in order to a model
 * gives the same state as applying its op whole.
 * @typedef {object} Beat
 * @property {Op} op applied to the shown model when the beat plays
 * @property {Ref} ref where the persona's cursor is for this beat
 * @property {"aim" | "type" | "fill" | "style" | "place" | "draw" | "trace" | "move" | "remove" | "scan" | "reload"} kind
 *   "trace" is a line drawn along its length: the view grows it over the beat's time on its own frames and
 *   says "moved" at each. From the "aim" beat that puts such a thing there until the view is next told a beat
 *   that is not a "trace" of the same thing, or that she let go (`perform(null)`), `locate(ref)` answers the
 *   line's end as it is drawn, as a box of no size: also through its last part and after its last frame.
 *   Whoever draws her cursor puts it there at each "moved" with no glide. Only a view that emits "moved" is
 *   sent one.
 * @property {number} weight its share of the change's time on screen (cells, characters, items)
 * @property {string} label a few words for the canvas bar: "Filling A1:C4"
 */

/**
 * What `apply` answers. Never thrown: a change that cannot be made is
 * `ok: false` with a reason the worker can act on.
 * @typedef {object} OpResult
 * @property {boolean} ok
 * @property {string} said one line: "Wrote 4 rows by 3 columns at Sheet1!A1:C4."
 * @property {string[]} warnings formula errors, clamped values, cells left out
 * @property {Ref[]} changed what is different now
 * @property {number} [steps] from `undo` and `redo`: how many requests were taken back or put back
 * @property {{by: Actor, batch: string}[]} [requests] from `undo`: who made each request that was taken back,
 *   and the batch it was made under, newest first
 * @property {Beat[]} beats how to perform it; empty for a read or a refusal
 * @property {string} [why] when not ok: the reason, and how to fix it
 */

/**
 * @typedef {object} Instrument the model: no DOM
 * @property {InstrumentId} id
 * @property {() => object} state the whole state, plain JSON, never mutated in place
 * @property {() => Record<string, string | number | boolean>} [places]
 *   each thing a person or a call sets, under a name of its own, with its value: a cell's content, a cell's
 *   look, a slide's title, a file's text. The desk reads them to try a call against what the person
 *   changed by hand, and names them to the worker. What only says where someone is looking (the sheet, slide or file in front, what
 *   the preview last reported, which board item lies in front) and what follows from other places (the rows a
 *   sheet shows) is left out. An instrument that tells none has every value of its state taken as a place.
 * @property {(place: string) => string} [named]
 *   one of `places`' names in a worker's words, as the tools take it: a cell, a slide by the number it stands
 *   at now, a board item by its id, a file by its path. Several places may share one wording. Left out, the
 *   desk says the name as it is.
 * @property {(op: Op, how?: {by?: Actor, batch?: string, aside?: boolean}) => OpResult} apply
 *   checks, clamps and applies one op; ops with the same `batch` are one undo step. A change made `aside`
 *   is made by a hand that is not at this screen (a device's): what is in front here (the sheet, the slide,
 *   the file) stays in front for as long as it is there, so that whoever is at work here is not taken from
 *   it. The board keeps nothing in front; there such a hand says what an item is (`kind`) only as it adds
 *   one, and a put by hand (`by: "user"`) for an item that is gone is refused in a person's words.
 * @property {(how?: {detail?: "outline" | "full", target?: Ref, max?: number}) => string} snapshot
 *   the instrument as compact text for the worker, at most `max` characters (default 6,000)
 * @property {(max?: number) => string} brief one or two lines for a note to the persona (default 300 characters)
 * @property {(ref: Ref, how?: {also?: Ref, max?: number}) => {said: string, short: string, takes?: string, aloud?: string} | null} [tell]
 *   a place in words, for a mark the person made on it. `said`: what the place is and what it holds, one line
 *   of at most `max` characters (default 160), for a note to the persona. `short`: a few words for the line
 *   that shows the person what was read, at most 28 characters: the place as the page says it to them, by
 *   what kind of thing it is and what it says ("shape: Trim travel", "chart: Offsite spend by qua…"), whose
 *   it is ("her ring", "your line": the page speaks, so never "my"), and what it goes round, lies under or
 *   joins by that thing's own words ("her ring round Send the age…"); a thing with no words by its kind and
 *   where it lies ("empty note, bottom left"); no id of the instrument's and no ref as the tools spell one.
 *   They are fitted, not cut blind: where they are too long it is a thing's own words that give way, and the
 *   kind, whose it is and the small words stay whole (src/instruments/few.js). `takes`: the place in the fields this
 *   instrument's own write tools take, in plain words ("slide 3, title", "app.js, 10 to 24", "chart ch1"),
 *   with none of < > ` * #; left out where the ref itself is what those tools take (a cell, a range, a board
 *   id). `aloud`: the place as the persona would say it to the person, one line of at most `max` characters:
 *   no id of the instrument's and no ref as the tools spell one ("the shape that says Trim travel",
 *   "lines 3 to 8 of app.js"); what is hers "my" and what is the person's "your" ("my ring", "your line");
 *   and what the place goes round, lies under, joins or stands beside by what kind of thing that is and what
 *   it says, or where it lies when it says nothing. Left out where `said` can be said to the person as it
 *   is and `short` too (a cell that holds no formula, a slide's title): whoever speaks to the person says
 *   `aloud` where it is there, and those two where it is not. `also` is a second place of the same mark (a line drawn from one
 *   thing to another, or under several); `takes` then names both, and `aloud` says both. Null for a ref
 *   that names nothing on the instrument now. Of `said` and `takes`, no text holds the words "ring" or
 *   "line" before a figure: the mask reads them as a number to call (src/desk/safe.js). `aloud` and `short`
 *   say "ring" and "line" as a person does, and are no word to the persona: a figure after them is hidden
 *   only where a thing's own words hold one that could be dialled. Where a place has no `aloud`, its `short`
 *   is said to the person as well as shown: there it is one text, cut at its end where it is too long ("rows
 *   2 to 4 and columns B t…", a file whose path is over 28 characters).
 * @property {() => string[]} words the words now on the instrument, lower case, for telling talk about the work from other talk
 * @property {() => Ref | null} selection what the person has selected
 * @property {(ref: Ref | null) => void} select
 * @property {(steps?: number, how?: {by?: Actor, aside?: boolean}) => OpResult} undo
 *   the persona's undo refuses when the newest step is the person's. Made `aside`, it leaves in front what
 *   is in front, as a change made aside does
 * @property {(steps?: number, how?: {by?: Actor, aside?: boolean}) => OpResult} redo
 *   puts back what was last taken back. The persona puts back only what she took back herself: what the
 *   person took back by hand is theirs to put back. Made `aside`, it leaves in front what is in front
 * @property {() => string} serialize JSON text, versioned (`v`)
 * @property {(text: string, how?: {aside?: boolean}) => OpResult} restore never throws on bad text. The
 *   whole state is taken from the text, what is in front included, with or without `aside`: `aside` only
 *   says that what the text holds was made away from this screen, for a model whose change event says so
 * @property {(type: "change", fn: (event: {by: Actor, batch: string, changed: Ref[], aside?: true}) => void) => () => void} on
 *   `aside` is in the event of a change, an undo, a redo or a restore that was made aside, on a model whose
 *   view does something for a change made at this screen that it must not do for one made away from it: the
 *   code's model says it, and its view then runs nothing. The sheet's and the slides' models take `aside`
 *   and do not say it: their events are `{by, batch, changed}` whoever made the change
 */

/**
 * A tool as the session is minted with it.
 * @typedef {object} FunctionTool
 * @property {"function"} type
 * @property {string} name
 * @property {string} description
 * @property {object} parameters a JSON Schema whose root is an object, kept flat
 * @property {object} [annotations]
 */

/**
 * What a tool call comes to.
 * @typedef {object} ToolAnswer
 * @property {string} output what goes back to the worker: plain text for a call that went through
 * @property {boolean} isError true for a refusal; `output` is then the refusal's message
 * @property {OpResult[]} results what changed, in order, for the performer to play; empty for a read or a refusal
 */

/**
 * What an instrument's `tools.js` exports as `tools`.
 * @typedef {object} ToolSet
 * @property {readonly FunctionTool[]} definitions
 * @property {(name: string, args: Record<string, unknown>, model: Instrument, how: {batch: string}) => ToolAnswer} handle
 *   runs one of the definitions on a model. Never throws: a bad call is answered with `isError`.
 */

/**
 * What an instrument's `view.js` exports as `createView()`.
 * @typedef {object} InstrumentView
 * @property {(el: HTMLElement, shown: Instrument, hand: Hand) => void} mount draws the model into `el` and keeps it drawn
 * @property {() => void} unmount
 * @property {(ref: Ref) => {x: number, y: number, w: number, h: number} | null} locate
 *   a ref's box in `el`'s own pixels, before any 3D transform, as it is drawn at this moment; null when it is
 *   not on screen
 * @property {(point: {x: number, y: number}) => Ref | null} [at]
 *   the place under a point of `el`'s own pixels (the pixels `locate` answers in), as the tools take it; null
 *   where the view draws no place. `locate` turned round: from layout or arithmetic, never from a projected
 *   rectangle, so it holds while the canvas is turned in depth.
 * @property {(box: {x: number, y: number, w: number, h: number}) => Ref | null} [over]
 *   what a box of `el`'s own pixels holds, as one ref: a range for the cells or lines whose middles lie in it
 *   and are in view, a group for all of a group's items, one item or one line of ink; with nothing whose
 *   middle lies in it, the place at its own middle. A view without `at` and `over` is read as its instrument
 *   and no place.
 * @property {(ref: Ref, also: Ref) => Ref | null} [between]
 *   the one place a flat line lies under when its two ends lie under these two, where the view takes them as
 *   the ends of one run (the sheet: two cells of one row are that row's cells from the one to the other); null
 *   for any other two, and a view without it never joins two places.
 * @property {(op: Op, how?: {ms?: number}) => Promise<OpResult>} [sketch]
 *   plays a change by hand for a script (a demo's person) before making it: the board's view draws a line of
 *   ink along the op's points over `ms` (900 by default; at once with less motion asked for), then hands the
 *   op over as a drag with its pen up does. It ends on a timer at its time and is drawn on frames while
 *   frames come: with no frame (a tab behind another) the line is whole at the end. Resolves with the
 *   change's result. Only the board's view has it.
 * @property {(ref: Ref) => boolean} [has] whether a place is on the instrument now, in the person's sight or
 *   out of it. With `locate` it tells a place that is out of their sight from one that is not there yet (a
 *   slide, a file or an item she is about to make): her cursor is not drawn for the first and keeps its place
 *   for the second. Left out (only the board's view has it), whoever holds the view says what a place
 *   `locate` cannot find is taken for. Where the view is kept on her place (the desk, and a copy of the
 *   canvas held in the hand while its person follows) it is taken for one that is not there yet, and her
 *   cursor keeps its place. On a copy whose person looks round for themselves it is taken for one out of
 *   their sight, and her cursor is not drawn until the place is.
 * @property {(ref: Ref, how?: {shown?: boolean}) => void} reveal scrolls a ref into view. `shown` is true for a
 *   place she is showing the person. A view the person has moved for themselves (a board moved or zoomed) gives
 *   way to that, and may leave her other work where it is.
 * @property {(event: Event) => boolean} [looking] whether a press or a key that landed in the view only moves
 *   the person's view of the instrument and changes nothing on it. Such a press is not their hands on the
 *   work. Left out, every press and key in the view is taken for work.
 * @property {(on: boolean) => void} setInteractive whether the person may edit by hand
 * @property {(on: boolean) => void} [setLooking] whether the person looks round the instrument for themselves,
 *   as on a copy of the canvas held in the hand, whether or not they may edit it: bring another sheet, slide
 *   or file in front, scroll, open what is folded away. What they bring in front is asked of the hand as the
 *   instrument's own change (sheet `{op: "front", sheet}`, slides `{op: "show", slide}`, code
 *   `{op: "show", path}`), so that whoever holds the view knows their place. While it is on, `perform` lights
 *   what she touches and moves nothing of the person's view (no scroll, no other sheet, slide or file in
 *   front, nothing unfolded): whoever holds the view calls `reveal` to bring her place into view. A view
 *   without it is still wherever it may not be edited.
 * @property {(beat: Beat | null, ms: number) => void} perform
 *   told as each beat begins (and `null` when the persona lets go), so the view can light what she is touching.
 *   Under `setLooking(true)` it lights her touch and does not move the view.
 * @property {(type: "moved", fn: () => void) => () => void} [on]
 *   an event a view may emit. `"moved"`: the person's view of the instrument has moved in a way a scroll of
 *   `el`, or of something in it, does not tell of (a camera of the view's own moved or zoomed, by hand, by a
 *   button or a key, or to a place she shows). It is told once for a move made at once and with each frame
 *   of a move that travels, the last frame included; `locate` then answers where each place is drawn at that
 *   moment. Whoever draws over the view (her cursor, the ring round a place she shows) places it again then.
 *   Answers how to stop listening. A view whose places move only as it scrolls leaves it out.
 */

/**
 * How a view makes a change by hand. The desk plays out whatever the persona
 * still had waiting, then applies the op to both models as the person's.
 * `{op: "undo", own: true}` takes back the person's own newest step and no work of hers: where the newest
 * step on the instrument is the persona's, nothing is changed and the answer is a refusal whose `why` says so.
 * @typedef {(op: Op) => OpResult} Hand
 */

/**
 * What each instrument's `index.js` exports as its default: everything the
 * desk needs to put the instrument on the canvas.
 * @typedef {object} InstrumentKit
 * @property {InstrumentId} id
 * @property {string} title what its tab says: "Sheet"
 * @property {() => Instrument} create a fresh, empty model
 * @property {ToolSet} tools
 * @property {() => Promise<InstrumentView>} view loads the DOM half; only ever called in a browser
 */

export {};
