/**
 * The desk: the persona's console. It holds the instruments, runs the
 * worker's tool calls on them, and plays each change out on the canvas so the
 * work reads as her doing it. Types only.
 *
 * A session (live or scripted) gives the desk calls and is given answers. The
 * page tells the desk when the work is held and when it may go on. Nothing
 * else reaches an instrument.
 */

/** @typedef {import("../instruments/contract.js").InstrumentId} InstrumentId */
/** @typedef {import("../instruments/contract.js").InstrumentKit} InstrumentKit */
/** @typedef {import("../instruments/contract.js").FunctionTool} FunctionTool */
/** @typedef {import("../instruments/contract.js").Ref} Ref */

/**
 * A tool call, as a session hands it over.
 * @typedef {object} Call
 * @property {string} id the call's id, unique in the session
 * @property {string} task the task it belongs to (the delegation's id)
 * @property {string} name the tool
 * @property {string | Record<string, unknown>} arguments as the worker wrote them: JSON text, or already an object
 * @property {boolean} [paced] for a worker that makes every call of a step at once and would have finished
 *   before the person saw anything. A paced call that changes the canvas stands in line: it is made when the
 *   call before it has been drawn, and answered when its own change has been drawn, so the task lasts as long
 *   as the work the person watches, the canvas never holds more than they have seen made, and her stop
 *   leaves the rest of a step unmade. A refusal is answered as the call's turn comes. A look or a show is
 *   answered at once, unless a call of its own task stands in line or is being drawn: then it waits its turn
 *   behind it. `canvas_stop` never waits.
 * @property {string | number} [step] the caller's name for the step the call belongs to: calls of one task
 *   with one name were written together, before any of their answers was read. Left out, calls of one task
 *   that arrive within 50 ms of one another are taken for one step.
 */

/**
 * What goes back for a call.
 * @typedef {object} Answer
 * @property {string} output plain text for a call that went through; the refusal's message otherwise
 * @property {boolean} isError
 * @property {boolean} [byHand] true when the call was refused for the person's own change by hand to its
 *   instrument: nothing went wrong with the work
 */

/**
 * One tool call that ran, for the page's signals and the canvas bar.
 * @typedef {object} Step
 * @property {string} task
 * @property {InstrumentId} instrument the instrument it ran on (`canvas_*` tools name the one they touched)
 * @property {string} tool
 * @property {string} said one line on what changed
 * @property {boolean} ok
 * @property {number} [ahead] for a paced call: how long the drawing still to come, this call's among it, would
 *   take at its own pace, in milliseconds. What stands in line unmade is counted as it would be drawn if it
 *   were made now.
 */

/**
 * What the persona's hand is doing on the canvas right now, for the cursor and the canvas bar.
 * @typedef {object} Activity
 * @property {InstrumentId} instrument
 * @property {"persona" | "user"} by
 * @property {string} task
 * @property {"start" | "beat" | "end"} phase
 * @property {Ref} [ref]
 * @property {import("../instruments/contract.js").Beat["kind"]} [kind] what the beat does there
 * @property {string} [label]
 * @property {number} ms how long this beat lasts on screen
 * @property {number} queued beats still waiting
 */

/**
 * The canvas's surface as it is seen at one moment, through the stage's camera: a flat thing fixed by its
 * four corners as they are drawn.
 * @typedef {object} Plane
 * @property {number} w the surface's own width, in its layout pixels
 * @property {number} h its height
 * @property {(point: {x: number, y: number}) => {x: number, y: number}} at
 *   a point of the window as a place of the surface, in the surface's own pixels (outside 0..w, 0..h when
 *   the point is off it)
 * @property {(place: {x: number, y: number}) => {x: number, y: number}} seen a place of the surface as a point of the window
 */

/**
 * What a mark of the vanishing pen was read as.
 * @typedef {object} Reading
 * @property {"canvas" | "persona" | "nothing"} on where the mark lies: on a place of the canvas, on her panel, on neither
 * @property {InstrumentId} [instrument] for a mark on the canvas: the instrument in front
 * @property {Ref} [ref] the place, as `canvas_show` and `canvas_read` take it ("Sheet1!C4", "ideas-3", "3#title");
 *   masked: what in a name reads as a number to call leaves as [number hidden]
 * @property {Ref} [also] a second place: the other end of a line drawn from one thing to another; masked
 * @property {string} [takes] the place in the fields the instrument's write tools take, where the ref itself is
 *   not that ("slide 3, title"); masked. What a note names for her tools is `takes`, or the ref (and `also`)
 * @property {string} said the place and what it holds, in the instrument's own words, one line, masked
 * @property {string} short a few words that show the person what was read, as the page says a place to them
 *   ("C4: $9,300", "shape: Trim travel", "her ring round Send the age…", "app.js, line 3"): what kind of thing
 *   it is and what it says, whose it is, and what it goes round, lies under or joins by that thing's own
 *   words; no id and no ref in them, and for a place the instrument has no words for, "a place on the board".
 *   Masked, at most 28 characters. Where the instrument's words were too long it is a thing's own words that
 *   it cut; where the mask made them too long, what stands for the number is the shorter "[number]" ("her
 *   word: call [number]"). Those of a place with no `aloud` are said to the person as well as shown, and
 *   are one text cut at its end ("rows 2 to 4 and columns B t…", "row 2 and H2: [number hidde…"). They are
 *   shown and never sent: no note to the persona is made from them. Two places may share
 *   them, so a place is known for another by `ref` and `also`, never by these
 * @property {string} [aloud] the place as the persona would say it to the person, where the instrument has such
 *   words (`Instrument.tell`): no id and no ref in it ("my ring round the shape that says Send the agenda"),
 *   one line, masked as `said` is. Left out where `said` and `short` can be said to the person as they are.
 *   No note to the persona is made from it
 */

/**
 * @typedef {object} Desk
 * @property {readonly FunctionTool[]} tools every tool the session is minted with: the instruments' and the canvas's own
 * @property {(call: Call) => Promise<Answer>} call
 *   Runs one call. The answer comes at once when the work is running: the change is made to the instrument's
 *   truth and its performance is queued. While the work is held the call waits, unanswered and unapplied, and
 *   is run when the work is released, or refused when its task is dropped. Three kinds of call never wait:
 *   `canvas_stop` runs at once, stops every task under way that was not handed off after the task calling it,
 *   and each call the hold kept waiting for one of those is answered at once with the stopped refusal, in
 *   arrival order; `canvas_read` runs at once, since a look changes nothing;
 *   and a call of a task that is already stopped is refused at once. The hold stands until `release`.
 *   A call written without knowing what the person changed by hand on its instrument is tried, when it runs,
 *   hold or no hold: it is made on a copy of the instrument as it stands and on a copy of it as it would
 *   stand without their changes, and the two are read place by place (the instrument's `places`). It is
 *   refused (`byHand`), with the places of theirs in the instrument's own words and a word to read the
 *   instrument first, when it would change a place they changed that still stands or that a task which knew
 *   has built on, change a place it was not written to change, or not come out as it was written to;
 *   otherwise it is run, and its answer names the places of theirs, once. A task knows an instrument as it
 *   stood when the task was handed off and at each `canvas_read` of that instrument with `detail: "full"`;
 *   an outline, a look at another instrument, a refusal and a note are not seeing what they set. What it
 *   learns counts from the step it writes next. Never rejects.
 * @property {(by?: string | null) => void} hold
 *   the work is held: the performance freezes where it is and calls wait. `by` is what holds it, as the page
 *   reads it, and may be said again as it changes while the hold stands. `canvas_show` runs through a hold as
 *   a look does, and what it shows comes into view at once; held by the person's `"hands"`, it waits, so
 *   that nothing is brought in front of what they are working on.
 * @property {(how?: {drop?: string[]}) => void} release
 *   the work may go on. Tasks named in `drop` are over: their waiting calls are refused ("stopped by the
 *   person") and their unplayed beats are played out at once.
 * @property {(task: string) => void} finish a task ended: what is left of its performance plays out quickly
 * @property {(tasks: string[]) => void} stop these tasks are over, whether or not they have made a call yet: what
 *   waits for them is refused, and so is every call they make later
 * @property {(ids: string[]) => void} withdraw calls their caller no longer wants, by `id`: one that still
 *   waits, with held work or in line, is not made. One that is made already is drawn as it would have been.
 * @property {() => void} forget a new call starts: no task is open or stopped any more, and its tasks' changes
 *   are undo steps of their own, whatever the tasks are named
 * @property {(task: string) => void} handed a task was handed off. The order tells the canvas's stop which work it
 *   reaches: the tasks handed off before the one that calls it, not those handed off since
 * @property {() => boolean} held
 * @property {(id: InstrumentId) => void} show brings an instrument's tab to the front
 * @property {() => InstrumentId} front
 * @property {(event: Event) => boolean} looking whether a press or a key on the canvas only moves the person's
 *   view of an instrument (a diagram moved or zoomed) and changes nothing on it: looking, as choosing a tab is
 * @property {(on: boolean) => void} setInteractive whether the person may edit by hand. On from the start, and the
 *   page leaves it on in both poses: working by hand while she works is how the person takes the canvas.
 * @property {(max?: number) => string} brief the canvas in a few lines, for a quiet note to the persona
 * @property {() => string[]} words the words now on the canvas, for telling talk about the work from other talk
 * @property {(type: "step", fn: (step: Step) => void) => () => void} on a call ran
 * @property {(type: "wait", fn: (wait: {task: string, tool: string}) => void) => () => void} on a call arrived while the work is held, and waits
 * @property {(type: "ahead", fn: (ahead: {task: string, ahead: number}) => void) => () => void} on in a paced call, a call
 *   that changes the canvas arrived and stands in line behind one being drawn: how long the drawing still to
 *   come would take, in milliseconds
 * @property {(type: "activity", fn: (activity: Activity) => void) => () => void} on the persona's hand moved
 * @property {(type: "hand", fn: (edit: {instrument: InstrumentId, said: string, changed: boolean, ended?: string[]}) => void) => () => void} on the
 *   person edited by hand. `changed` says whether anything on the instrument is other than it was (the same
 *   value entered again changes nothing). `ended` names the tasks whose work the edit took back: each is over
 * @property {(type: "drawn", fn: (drawn: {instrument: InstrumentId}) => void) => () => void} on what is drawn of an
 *   instrument changed, by her performance or by the person's hand: for a copy of the canvas kept elsewhere
 * @property {(type: "front", fn: (front: {instrument: InstrumentId}) => void) => () => void} on another instrument
 *   came to the front
 * @property {(type: "shown", fn: (shown: {instrument: InstrumentId, ref: Ref, note: string}) => void) => () => void} on she
 *   rang a place for the person, with the words she put beside it
 * @property {(id: InstrumentId) => string | null} drawn an instrument as it is drawn now, in the text its own
 *   `restore` reads; null for an instrument the desk does not have
 * @property {(id: InstrumentId, op: import("../instruments/contract.js").Op, how?: {aside?: boolean, fits?: (drawn: string) => boolean}) => import("../instruments/contract.js").OpResult} hand
 *   a change by the person's hand that did not come through the instrument's own view (it was made on a copy
 *   of the canvas on another device): made as a view's own would be, with everything that follows from one.
 *   With `aside: true` it is made away from this screen: the desk hands `aside: true` to the instrument's
 *   `apply` (and to its `undo` and `redo`) as part of how the change is made, on what is true and on what is
 *   drawn. An instrument that keeps a sheet, slide or file in front then leaves in front what is there. Of
 *   the instruments' models only the code's says `aside` in its change event as well: its view runs nothing
 *   for such a change and says that the preview is behind. With `fits`, the change is kept only if `fits`
 *   will have the instrument as the change leaves it drawn (the text its `restore` reads): one it will not
 *   have is taken back at once by the opposite step (undo for a change and for a redo, redo for an undo) and
 *   refused. It is no hand on the canvas (no `hand` event, no beat), and is left as a step taken back, which
 *   Redo at this screen puts back. Where the opposite step would not leave the instrument exactly as it
 *   stood, nothing is taken back and the change stands. Never throws: a change that cannot be made is a
 *   refusal
 * @property {() => Plane | null} plane the surface as it is drawn at this moment; null when it has no size
 * @property {(ref: Ref) => {x: number, y: number, w: number, h: number} | null} locate
 *   a ref's box on the surface, on the instrument in front, as it is drawn now; null when it is not on screen
 * @property {(strokes: {x: number, y: number}[][]) => Reading} read
 *   reads a mark of the vanishing pen: its strokes in the surface's own pixels, in the order they were drawn.
 *   One stroke that comes back to its start is a ring, read by what is inside it (its box drawn in a little:
 *   by 12 pixels or 15% of its shorter side, whichever is less; and where the ring then stands well off what
 *   that holds at an end and hardly off it above and below, by the part of it the ring stands evenly off: a
 *   loose ring round one row is the row); one flat stroke is a line under a thing,
 *   read as that thing; any other single stroke is read by the two things its ends lie on, or the one; a
 *   dot, or several strokes, by what stands at their middle. The words are the instrument's own, from what
 *   is true, and pass the mask, its words for the person (`aloud`) among them. A place its instrument has no
 *   words for is said by its ref, and to the person as "a place on the board". A mark on no place is
 *   `on: "nothing"`. Never throws.
 * @property {(id: InstrumentId, op: import("../instruments/contract.js").Op, how?: {ms?: number}) => Promise<import("../instruments/contract.js").OpResult>} sketch
 *   a change by the person's hand for a script (a demo's person), seen being made: handed to the instrument's
 *   view to play and then make (`sketch`) where the view can, and made at once (`hand`) where it cannot or
 *   is not there. The desk reads nothing of the op. Everything of a hand follows from it. Never rejects.
 * @property {() => void} destroy
 */

/**
 * @typedef {object} DeskParts what `createDesk` is given
 * @property {InstrumentKit[]} kits the instruments, in tab order
 * @property {HTMLElement} tabs where the instruments' tabs go (a `role="tablist"` element)
 * @property {HTMLElement} surface where the instruments are drawn; the persona's cursor is drawn over it
 * @property {HTMLElement} work the canvas bar's line on what the worker is doing
 * @property {{now: () => number, wait: (ms: number) => Promise<void>}} [clock] time, so tests can own it
 * @property {() => boolean} [still] true when motion should be skipped
 */

export {};
