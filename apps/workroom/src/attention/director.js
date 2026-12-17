/**
 * The attention model: which pose the stage should be in, from a call's signals.
 *
 * It is a pure reducer. `reduce(state, signal, settings)` takes the state
 * before a signal and gives the state after it, and `read(state)` is what
 * the page acts on. Time passes only through signals (a `tick` a few times a
 * second), so a call can be replayed exactly, in a test or in the lab.
 *
 * How it decides:
 *
 * - The stage is flat until the persona hands work off. It folds back to
 *   depth a beat after her hand-off line, and stays there while the work runs.
 * - A remark made during the work is read by its words. Approval, steering,
 *   thinking aloud and questions about the work leave the stage where it is:
 *   at most the persona glances round, as far as the glance thresholds say
 *   (not at all as they ship). Other talk adds to a pull toward the person
 *   that fades with silence. Talk alone never takes the stage, however long
 *   it runs: the person may be talking to someone else, or to themselves. It
 *   takes the stage when she engages with it: she answers at length or asks
 *   something back, or the person comes back to her answer with more.
 * - A stop is weighed in two steps, because the first is cheap to undo and
 *   the second is not. The moment a stop word is heard the work freezes (and
 *   she looks round, by the share of her glance given to listening). The
 *   stage itself comes forward only when the stop holds: at once for "stop"
 *   and for a bid for her attention; for "wait" when no correction follows
 *   ("wait, make that 12" is steering); and for "hold on" followed by talk,
 *   when she answers that she is stopping, turns to the person, or asks
 *   something back. A "hold on" nobody answers, or that she answers by
 *   getting on with it, was not a stop, and the work goes on.
 * - Working by hand on the canvas for a few seconds takes it too. A press
 *   made while speaking is pointing, and takes nothing.
 * - A bid that says the work may go on ("while that's going, can I ask you
 *   something?") brings the stage forward and leaves the work running behind
 *   the talk; the stage folds back when the talk has been quiet a while.
 * - When the stage is taken the work is held. It resumes on the persona's
 *   word, not the person's alone: "go on", or new steering after a stop, is a
 *   request, and her short go-ahead ("picking it back up") confirms it; an
 *   answer that runs on, or ends in a question, means the talk is not over.
 *   It also resumes when she hands work off that the person has asked for
 *   since the hold and, where talk or hands took the stage, when those have
 *   been quiet a while. A hand-off nobody asked for ends no hold: the
 *   persona hands a stop off too, so that her worker stops.
 * - When the work ends the stage comes back as she reports the result, a
 *   moment into her report, so a one-line bridge to the next task does not
 *   flip it twice.
 */
import { readRemark, readReply, wordsOf } from "./lexicon.js";

/** @typedef {import("../signals/signals.js").Signal} Signal */
/** @typedef {import("./thresholds.js").Settings} Settings */
/** @typedef {import("./lexicon.js").RemarkKind} RemarkKind */
/** @typedef {"flat" | "depth"} Pose */

/**
 * @typedef {object} Reading what the page acts on
 * @property {Pose} pose
 * @property {number} glance 0 to 1: how far the persona's panel alone looks back at the person, in depth
 * @property {"idle" | "running" | "held"} work held: the page keeps tool results back until this changes
 * @property {"weighing" | "stop" | "bid" | "talk" | "hands" | null} held why the work is held: a stop word is
 *   being weighed (the hold may be over in a moment), or the person took the stage, and how
 * @property {string[]} drop tasks that are over because the person gave them up ("scrap that") and then asked
 *   for something else: their waiting calls are to be refused, not run. Named in one reading only, and never
 *   in one in which the work is held: it is the reading that lets the work go.
 * @property {boolean} nudge the stopped work has sat in silence for a while: the persona may ask, once, whether
 *   to pick it back up. True in one reading only.
 * @property {string} why the model's reason, in a sentence
 */

/**
 * @typedef {"idle" | "starting" | "running" | "ending" | "held"} Phase
 * - starting: handed off, the stage has not turned yet
 * - running: the stage has turned to the work
 * - ending: the work is done and she has yet to say so
 * - held: the person took the stage; the work waits
 */

/**
 * @typedef {object} State
 * @property {number} t
 * @property {boolean} call
 * @property {boolean} gated the call has a microphone gate, so its `user.voice` signals say when the person speaks
 * @property {boolean} paced the call's canvas work is answered as it is drawn: a task lasts as long as the work the
 *   person sees, and the steps say how much of it lies ahead
 * @property {number | null} workedAt when the work in hand first changed the canvas. In a paced call it is moved on by
 *   every stretch in which the canvas stood still, so that `busyUntil - workedAt` is the drawing asked for, and no more
 * @property {number | null} busyUntil in a paced call, when the drawing asked for so far will have been played
 * @property {Pose} pose
 * @property {number} poseAt when the pose last changed
 * @property {Phase} phase
 * @property {string[]} tasks the tasks still open
 * @property {number} startedAt when the task that is starting was handed off
 * @property {number | null} turnAt when a starting task turns the stage
 * @property {number | null} endedAt when the last open task ended
 * @property {number | null} flatAt when an ended task brings the stage back
 * @property {"stop" | "bid" | "talk" | "hands" | null} heldBy
 * @property {number} heldAt
 * @property {boolean} abandoned the held work is not to go on beside what is handed off next: the person gave it
 *   up ("scrap that"), or she handed its stop off
 * @property {string | null} gaveUpBy the remark that gave the work up, as far as it was heard: if it goes on to name
 *   a part ("scrap that… last slide"), nothing was given up
 * @property {number | null} gaveUpFrom when that remark began: only its own later words can take the give-up back
 * @property {string | null} stopTask the task she handed the stop itself off as: it is not work that takes the place of any
 * @property {number} readFrom when the remark began that the hold's reading rests on: what she hands off from then on
 *   may show she took its words for a change
 * @property {boolean} leaving the person said they are leaving or stepping away ("I have to run", "that's my phone"): until
 *   she has answered something they say after that, their words may be for someone else
 * @property {boolean} soft the hold was taken on a word that was weighed ("wait", "hold on, …"), not on a plain stop or a bid
 * @property {boolean} reading the hold was taken on the model's own reading of the person's words
 * @property {boolean} read the hold rests on the model's own reading of the person's words, and those are hers to take
 *   for a change: a stop that goes on to ask for something on the canvas, or a bid
 * @property {string[]} fresh the tasks handed off since the remark that took the stage began
 * @property {[string, number, number][]} starts the last few hand-offs: the task, when it was handed off, and when
 *   the line she handed it off in began (the hand-off itself, when she was not speaking)
 * @property {number | null} dueAt when the hand-off was made that the hold now waits on
 * @property {boolean} wanted in this hold the person said go on and she asked something before going: a yes is enough
 * @property {boolean} spoke since the hold, the person has said something that is not a stop or a bid
 * @property {boolean} due since the hold the person has asked for something and she has handed it off: the hold ends when
 *   that task's first call that changes the canvas arrives
 * @property {boolean} handed since a hold taken on a weighed word, she has handed work off as she spoke: her line will say what she took the word for
 * @property {number | null} gaveUpAt when the person last gave the work under way up while steering it ("scrap that, do it by month")
 * @property {string[]} pending tasks that are over because the person gave them up, not yet named to the page
 * @property {boolean} nudged since the hold, the person has said "go on", or steered work they had stopped
 * @property {number | null} resumeBy after "go on": when the stage folds back on the person's word alone
 * @property {boolean} resumeAsked the hold is over; the stage folds back as soon as it may
 * @property {boolean} frozen the work pauses while a stop word is weighed
 * @property {boolean} side the person has her attention and the work runs on behind the talk
 * @property {boolean} sideOff that talk is over: the stage folds back as soon as it may
 * @property {string | null} sideTask a task handed off during that talk: its first change to the canvas ends the talk
 * @property {{id: string, by: "stop" | "bid" | "talk" | "hands", until: number} | null} reopen
 *   the last task ended while the work was held: if it starts again by then, it was not over, and is held as it was
 * @property {number | null} awayAt the person stepped away, saying so, when their remark ended: the stage stays with them until they speak again
 * @property {boolean} stepped a tool call has run since the task that is starting was handed off
 * @property {boolean} nudged1 she has been asked, this hold, to offer to pick the work back up
 * @property {boolean} nudge
 * @property {string[]} drop the tasks the last signal put an end to
 * @property {number} pull the pull toward the person: at `pullUp`, talk takes the stage
 * @property {object} user the person's remark under way, or their last one
 * @property {boolean} user.speaking
 * @property {boolean} user.voiced the remark was opened by the microphone gate
 * @property {boolean} user.own the remark has words of its own: until then it carries the reading of the remark before it
 * @property {number | null} user.priorSince when the remark before it began, while this one has no words of its own
 * @property {number} user.since
 * @property {string} user.text
 * @property {RemarkKind} user.kind
 * @property {boolean} user.hard
 * @property {boolean} user.open a stop word is followed by what could be the opening of a correction
 * @property {boolean} user.abandon the remark gives the work up
 * @property {boolean} user.leave the remark says the person is leaving
 * @property {boolean} user.away the remark says the person is stepping away for a moment
 * @property {boolean} user.mine the remark takes the work for the person's own hands: no change of hers is what it meant
 * @property {boolean} user.fond the remark's words after a soft stop word speak well of how things were: hers to answer
 * @property {boolean} user.bare the remark is a stop word and nothing else
 * @property {boolean} user.unsure the remark reads as a stop only because words that change nothing follow a stop word
 * @property {boolean} user.work the remark asks for something on the canvas, whatever else it is
 * @property {boolean} user.taken while the remark's stop word was being weighed, she handed off work that changed
 *   the canvas: she took its words for a change, and it is weighed no more
 * @property {boolean} user.agrees the remark opens with a yes and takes nothing back
 * @property {boolean} user.closed the remark's stop word ended its sentence
 * @property {boolean} user.named
 * @property {number | null} user.stopAt when a stop word was first heard with nothing after it
 * @property {number | null} user.wordsAt
 * @property {number | null} user.endedAt
 * @property {object} turn the person's turn as the recognizer hears it: one growing text, across pauses in the voice
 * @property {string} turn.text
 * @property {number} turn.pulled what the turn has added to the pull so far, as it is now read
 * @property {boolean} turn.exchange the turn came soon after she answered talk: an exchange, not a remark
 * @property {boolean} turn.closed the turn has been settled: the next words begin a new one
 * @property {object} agent
 * @property {boolean} agent.speaking
 * @property {number} agent.since
 * @property {number | null} agent.endedAt
 * @property {string} agent.text her words so far in the reply under way
 * @property {RemarkKind | null} agent.answering the kind of remark her reply answers, when it answers one
 * @property {boolean} agent.answers her reply began as an answer to a remark, whatever it then hands off
 * @property {boolean} agent.replies her reply began just after the person said something, whatever it was
 * @property {RemarkKind} agent.repliesTo the kind of the remark she began to answer
 * @property {boolean} agent.repliesFirm that remark was a stop, and not one that spoke well of how things were after a soft
 *   word ("wait, no, I liked it")
 * @property {boolean} agent.weighs her reply answers a remark whose stop word is still being weighed: what she says decides it
 * @property {boolean} agent.atWork her reply began beside work that was running or held, and is not a hand-off line
 * @property {boolean} agent.engaged this reply has been counted as her engaging with talk
 * @property {RemarkKind | null} agent.answered the kind of remark her last finished reply answered
 * @property {boolean} agent.drawn her last finished reply drew her into talk: she asked something back, or gave talk a real answer
 * @property {boolean} agent.offered her last reply asked whether to go on ("shall I carry on?")
 * @property {number | null} agent.askedAt when she last asked the person something beside the work, unanswered
 * @property {number | null} handsFrom when the stretch of working by hand began
 * @property {number | null} handsAt the last press or key on the canvas
 * @property {number} handsKeys how many keys were typed in the stretch of working by hand
 * @property {number} glance
 * @property {string} why
 */

/** Words that arrive this long after a remark ended still belong to it: recognition runs behind the voice. */
const LATE_WORDS_MS = 1500;
/** With no microphone gate, a remark ends when its words have stopped coming for this long. */
const WORDS_STALE_MS = 1200;
/** Her reply answers a remark when it starts within this long of the remark's end. */
const ANSWER_WITHIN_MS = 3000;
/** A press this soon after a remark is pointing at what the remark was about. */
const POINTING_MS = 1500;
/** A step that lands this soon after a hold was already on its way. */
const IN_FLIGHT_MS = 2500;
/** How much talk one recognized word stands for: people speak about three words a second. */
const WORD_MS = 333;
/** The pull is never more than this many times what takes the stage, so it never takes long to fade. */
const PULL_CEILING = 1.5;
/** Talk alone fills the pull this far and no further: the rest is hers to give. */
const TALK_CAP = 0.85;
/** A turn must be this many words before it counts as an exchange or a change of subject: "can you…" is not yet talk. */
const TALK_WORDS = 4;
/** A hand-off this soon after the person gave the work up while steering it takes the place of what was under way. */
const GIVE_UP_MS = 8000;
/**
 * With the microphone gate still open, a remark whose words stopped coming this long after `noWordsMs` is over:
 * the gate is hearing the room. Long, because recognized words can arrive in bursts seconds apart.
 */
const WORDS_OVER_MS = 6500;
/** A hand-off this long before her line that says she is stopping is the stop's own. */
const STOP_LEAD_MS = 1000;
/** A task that ended under a hold and starts again within this long was never over. */
const REOPEN_MS = 10000;
/**
 * The canvas's own tools that change nothing on it: a call of one says nothing of how she took the person's
 * words. Bringing something into view is one: it is what is talked about, not work on it.
 */
const IDLE_TOOLS = ["canvas_stop", "canvas_read", "canvas_show"];

const NO_REMARK = Object.freeze({
  speaking: false, voiced: false, own: false, priorSince: null, since: 0, text: "", kind: "none", hard: false, open: false, abandon: false, leave: false, away: false, mine: false, fond: false,
  bare: false, unsure: false, work: false, agrees: false, closed: false, named: false, taken: false, stopAt: null, wordsAt: null, endedAt: null,
});

/** @returns {State} */
export function initial() {
  return {
    t: 0,
    call: false,
    gated: false,
    paced: false,
    workedAt: null,
    busyUntil: null,
    pose: "flat",
    poseAt: 0,
    phase: "idle",
    tasks: [],
    startedAt: 0,
    turnAt: null,
    endedAt: null,
    flatAt: null,
    heldBy: null,
    heldAt: 0,
    abandoned: false,
    gaveUpBy: null,
    gaveUpFrom: null,
    stopTask: null,
    readFrom: 0,
    leaving: false,
    soft: false,
    reading: false,
    read: false,
    fresh: [],
    starts: [],
    wanted: false,
    spoke: false,
    due: false,
    dueAt: null,
    handed: false,
    gaveUpAt: null,
    pending: [],
    nudged: false,
    resumeBy: null,
    resumeAsked: false,
    frozen: false,
    side: false,
    sideOff: false,
    sideTask: null,
    reopen: null,
    awayAt: null,
    stepped: false,
    nudged1: false,
    nudge: false,
    drop: [],
    pull: 0,
    user: { ...NO_REMARK },
    turn: { text: "", pulled: 0, exchange: false, closed: true },
    agent: { speaking: false, since: 0, endedAt: null, text: "", answering: null, answers: false, replies: false, repliesTo: "none", repliesFirm: false, weighs: false, atWork: false, engaged: false, answered: null, drawn: false, offered: false, askedAt: null },
    handsFrom: null,
    handsAt: null,
    handsKeys: 0,
    glance: 0,
    why: "No call.",
  };
}

const working = (s) => s.phase === "starting" || s.phase === "running";
const talk = (kind) => kind === "chat" || kind === "ask";
const forwarding = (kind) => kind === "resume" || kind === "steer";
const stopping = (kind) => kind === "stop" || kind === "stop?" || kind === "bid";
/**
 * Is a remark that took the stage, or was said into a hold, hers to take for a change? A stop only when it
 * goes on to ask for something on the canvas; a bid unless the person is leaving; never one that takes the
 * work for their own hands.
 */
const changeable = (remark) => !remark.mine && (remark.kind === "bid" ? !remark.leave : remark.work);
/** Does a remark say the work may go on: "go on", or a yes? What the yes is to is the caller's to know. */
const goes = (remark) => remark.kind === "resume" || remark.kind === "approve" || (remark.agrees && !stopping(remark.kind));

/** Is the person speaking? A microphone gate that opened on a sound and brought no words is not speech. */
const talking = (s, k) => s.user.speaking && !(s.user.voiced && !s.user.own && s.t - s.user.since > k.noWordsMs);
/** Is the person saying words? A sound that has brought none yet is not that. */
const saying = (s) => s.user.speaking && s.user.own;
/** Has the stage been flat long enough to fold back? */
const rested = (s, k) => s.t - s.poseAt >= k.minFlatMs;
/**
 * Is the person saying something that keeps the stage from folding back to work just handed off? Words about
 * the work do not. Anything else does, for a while: it may be turning into a stop. So does a remark that has
 * no words of its own yet, whatever the one before it was.
 */
const holding = (s, k) =>
  talking(s, k) && !(s.user.own && (s.user.kind === "steer" || s.user.kind === "approve" || s.user.kind === "resume")) && s.t - s.user.since < k.hearOutMs;
/** Is a stretch of working by hand under way on the canvas? */
const handsOn = (s, k) => s.handsFrom !== null && s.handsAt !== null && s.t - s.handsAt <= k.handsGapMs;

/**
 * Is the work in hand worth turning to? Where nothing says how long it will last, a call that has run is
 * enough. In a paced call the steps say how much drawing they bring: she turns when the work, what has been
 * drawn of it and what is still to come, comes to more than a moment's. A change made in a moment is made
 * with the stage as it is.
 */
const lasting = (s, k) => !s.paced || (s.workedAt !== null && s.busyUntil !== null && s.busyUntil - s.workedAt >= k.turnWorkMs);

/**
 * In a paced call the work in hand is measured in drawing. More of it has arrived: the time the canvas stood
 * still since the drawing asked for so far was played (the task's next step was being written) is no work on
 * it, and a task that has drawn nothing yet (its call was refused) begins its work on the canvas now.
 */
function still(s) {
  if (s.busyUntil === null) s.workedAt = s.t;
  else if (s.t > s.busyUntil) {
    s.workedAt += s.t - s.busyUntil;
    s.busyUntil = s.t;
  }
}

/** How much of a remark's words count toward the pull, by what the remark is. */
function shareOf(remark, k) {
  const named = remark.named ? 1 + k.namedBoost : 1;
  if (remark.kind === "chat") return named;
  if (remark.kind === "ask") return k.askShare * named;
  if (remark.kind === "muse") return k.museShare;
  if (remark.kind === "steer") return k.steerShare;
  return 0;
}

/** Do two hearings of a turn open with the same words? The recognizer's settled text differs from its live one in small ways. */
function sameOpening(before, after) {
  const was = wordsOf(before).slice(0, 3);
  return was.length > 0 && was.join(" ") === wordsOf(after).slice(0, was.length).join(" ");
}

/**
 * What a turn is worth in pull, as it is now read. The whole turn is read again as it grows, so later words
 * take back what earlier ones added: "so…" is talk until "…make it blue" follows.
 */
function worthOf(s, remark, k) {
  const words = (remark.words * WORD_MS) / k.speechPullMs;
  // While the work is held, any talk but approval and "go on" keeps the conversation alive.
  if (s.phase === "held") return remark.kind === "approve" || forwarding(remark.kind) ? 0 : words;
  // Talk that already has the stage, beside work the person left running, has nothing more to pull.
  if (!working(s) || s.side) return 0;
  let worth = words * shareOf(remark, k);
  if (talk(remark.kind) && remark.words >= TALK_WORDS) {
    // "By the way" with no steering after it: the talk is going somewhere else.
    if (remark.shift && remark.kind === "chat") worth += k.shiftPull;
    // More talk soon after she answered talk: an exchange, not a remark.
    if (s.turn.exchange) worth += k.exchangePull;
  }
  return worth;
}

function openRemark(s, voiced) {
  const last = s.user;
  // A sound that opens the gate may bring no words. Until it does, the remark before it stands as it was read:
  // her answer to it, and a stop word still weighed in it, are not lost to a cough or to her own voice.
  const kept = voiced && last.own && last.endedAt !== null ? last : NO_REMARK;
  s.user = { ...kept, speaking: true, voiced, own: false, priorSince: kept === last ? last.since : null, since: s.t, endedAt: last.endedAt };
  // A press on the canvas just before speaking was pointing at what the remark is about. Typing was not.
  if (s.handsKeys < 2) s.handsFrom = null;
}

/** The person has her attention, and the work runs on behind the talk. */
function aside(s) {
  s.side = true;
  s.sideOff = false;
  s.sideTask = null;
}

/** A hold that quiet would have ended is the person's stop from here: it waits for their word. */
function stopped(s) {
  s.heldBy = "stop";
  s.nudged = false;
  s.resumeBy = null;
  s.resumeAsked = false;
  s.wanted = false;
}

function closeRemark(s, k) {
  s.user.speaking = false;
  // A sound that brought no words said nothing: the remark before it is as it was.
  if (!s.user.own) {
    if (s.user.priorSince !== null) {
      s.user.since = s.user.priorSince;
      s.user.own = true;
    }
    s.user.priorSince = null;
    return;
  }
  s.user.endedAt = s.t;
  // Whatever she asked, the person has now said something.
  if (s.user.text) s.agent.askedAt = null;
  // The work is done and the remark was a stop word and no more: a "wait" said into her report has the stage back.
  if (s.phase === "ending" && stopping(s.user.kind) && s.user.bare) finish(s);
  // "Stop", said in full with nothing after it, while talk or the person's hands had the stage.
  if (s.phase === "held" && (s.heldBy === "talk" || s.heldBy === "hands") && s.user.kind === "stop?" && s.user.hard) stopped(s);
  // "I'll be right back", said in full: she turns to see the person off.
  if (working(s) && s.user.kind === "side" && s.user.away && !s.side) {
    aside(s);
    s.awayAt = s.t;
  }
  // "Go on", or a bare yes to her offer, said while the work is held: she gets a moment to answer before the
  // stage takes the person's word. A change asked for, with or without a yes before it, waits for her. Not
  // while they are away: the words may be for someone else, and only her answer says they were for her.
  if (s.phase === "held" && s.nudged && (s.user.kind === "resume" || s.user.kind === "approve") && !s.leaving) s.resumeBy = s.t + k.resumeWaitMs;
}

function finish(s) {
  s.phase = "idle";
  s.tasks = [];
  s.workedAt = null;
  s.busyUntil = null;
  s.turnAt = null;
  s.endedAt = null;
  s.flatAt = null;
  s.heldBy = null;
  s.abandoned = false;
  s.gaveUpBy = null;
  s.gaveUpFrom = null;
  s.stopTask = null;
  s.leaving = false;
  s.soft = false;
  s.reading = false;
  s.read = false;
  s.fresh = [];
  s.wanted = false;
  s.spoke = false;
  s.due = false;
  s.dueAt = null;
  s.handed = false;
  s.gaveUpAt = null;
  s.nudged = false;
  s.resumeBy = null;
  s.resumeAsked = false;
  s.frozen = false;
  s.side = false;
  s.sideOff = false;
  s.sideTask = null;
  s.reopen = null;
  s.awayAt = null;
  s.stepped = false;
  s.nudged1 = false;
  s.pull = 0;
}

/**
 * The person takes the stage, and the work is held.
 *
 * @param {State} s
 * @param {"stop" | "bid" | "talk" | "hands"} by
 * @param {Settings} k
 * @param {object} [how]
 * @param {boolean} [how.remark] the person's remark took it: only that remark can give the work up, or say they are leaving
 * @param {boolean} [how.soft] it was taken on a word that was weighed
 * @param {boolean} [how.read] it was taken on the model's reading of the person's words alone
 */
function takeover(s, by, k, { remark = false, soft = false, read = false } = {}) {
  // Work that is already done has nothing to hold: the stage just comes back.
  if (s.phase === "ending") return finish(s);
  s.phase = "held";
  s.heldBy = by;
  s.heldAt = s.t;
  s.abandoned = remark && s.user.abandon;
  s.gaveUpBy = s.abandoned ? s.user.text : null;
  s.gaveUpFrom = s.abandoned ? s.user.since : null;
  s.stopTask = null;
  s.leaving = remark && (s.user.leave || s.user.away);
  s.soft = soft;
  s.reading = read;
  s.read = read && changeable(s.user);
  s.readFrom = s.user.priorSince ?? s.user.since;
  // A hand-off that landed while the remark was still being said is already her answer to it.
  s.fresh = remark ? s.starts.filter(([, at]) => at >= (s.user.priorSince ?? s.user.since)).map(([id]) => id) : [];
  s.wanted = false;
  s.spoke = false;
  s.due = false;
  s.dueAt = null;
  s.handed = false;
  s.gaveUpAt = null;
  s.nudged = false;
  s.resumeBy = null;
  s.resumeAsked = false;
  s.frozen = false;
  s.side = false;
  s.sideOff = false;
  s.sideTask = null;
  s.awayAt = null;
  s.nudged1 = false;
  s.turnAt = null;
  if (by !== "talk") s.pull = Math.max(s.pull, k.pullUp);
}

/**
 * The hold is ending. Work the person gave up is replaced by what she was handed since: it does not go on
 * beside it, and waits to be named to the page. With nothing handed off since, the work given up is all she
 * has to go back to, and it goes on.
 *
 * @returns {boolean} whether work that was given up goes on
 */
function giveUp(s) {
  if (!s.abandoned) return false;
  const since = s.tasks.filter((id) => s.fresh.includes(id) && id !== s.stopTask);
  if (!since.length) return true;
  s.pending.push(...s.tasks.filter((id) => !since.includes(id)));
  s.tasks = since;
  s.user.abandon = false;
  return false;
}

function resume(s) {
  giveUp(s);
  s.gaveUpAt = null;
  s.phase = "running";
  s.heldBy = null;
  s.abandoned = false;
  s.gaveUpBy = null;
  s.gaveUpFrom = null;
  s.stopTask = null;
  s.leaving = false;
  s.soft = false;
  s.reading = false;
  s.read = false;
  s.fresh = [];
  s.wanted = false;
  s.spoke = false;
  s.due = false;
  s.dueAt = null;
  s.handed = false;
  s.nudged = false;
  s.resumeBy = null;
  s.resumeAsked = false;
  s.pull = 0;
  // Touches from before the hold are not the start of a new stretch of working by hand.
  s.handsFrom = null;
  s.handsKeys = 0;
}

/** What a remark's words mean for the work, the moment they are heard. */
function judge(s, k) {
  const { kind, hard } = s.user;
  // Told to go on, or steered, with nothing in hand: a task that then turns out not to have ended is new work.
  if (s.reopen !== null && forwarding(kind)) s.reopen = null;
  if (working(s)) {
    if (kind === "bid") takeover(s, "bid", k, { remark: true, read: true });
    // A stop that leaves no doubt takes the stage at once. One that reads as a stop only because nothing after
    // the stop word changes anything is weighed until the person has finished: the next words may yet be a change.
    else if (kind === "stop" && hard && !s.user.unsure) takeover(s, "stop", k, { remark: true, read: true });
    // Her attention, and the work may go on: the stage comes forward and nothing is held.
    else if (kind === "side" && !(s.user.away && s.user.speaking)) {
      aside(s);
      // Stepping away, once they have said so in full ("…you carry on" may still follow): the stage stays
      // with the person until they are back, however quiet it gets.
      s.awayAt = s.user.away ? s.t : null;
    }
    // Back, and speaking again of something else: the absence is over.
    else if (s.side && s.awayAt !== null && s.user.since > s.awayAt && kind !== "none") {
      s.awayAt = null;
      s.sideOff = forwarding(kind) || kind === "approve";
    }
    // Told to get back to it while the talk has the stage: the stage folds back once she has answered.
    else if (s.side && forwarding(kind)) s.nudged = true;
    // A stop word, or "hold on" and talk: the work freezes while it is weighed (settle, and her answer), unless
    // she has already taken the words for a change.
    else s.frozen = (kind === "stop" || kind === "stop?") && !s.user.taken;
    return;
  }
  if (s.phase === "ending") {
    // A stop word that may yet turn into something else is judged when the remark is over (closeRemark).
    if (kind === "bid" || kind === "stop") finish(s);
    return;
  }
  if (s.phase === "held") {
    // A hand-off after this is one the person asked for when the remark, as it now stands, is not another stop,
    // or is one that goes on to ask for something on the canvas ("hold on, I'd rather have it by region").
    // The remark that took the stage is not such a request: what she does with it shows in her worker's calls.
    if (stopping(kind)) s.spoke = s.user.work && s.user.since > s.heldAt;
    else if (kind !== "none" && kind !== "approve") s.spoke = true;
    // "Go on" pushes the work on; so does steering, when the work was only stopped; so does a yes to what she
    // asked before going on. After a bid or in the middle of talk, words about the work are the conversation
    // itself, and her short answer to them ends nothing.
    const yes = kind === "approve" || (s.user.agrees && !stopping(kind));
    if (kind === "resume" || (kind === "steer" && s.heldBy === "stop") || (yes && (s.agent.offered || s.wanted))) {
      s.nudged = true;
    } else if (stopping(kind)) {
      // Said again while the work waits, a stop takes back any go-ahead, and makes the wait the person's to
      // end. A stop word alone changes nothing else: it may be opening a correction, or a thought.
      if (kind !== "stop?") s.heldBy = kind === "bid" ? "bid" : "stop";
      s.nudged = false;
      s.resumeBy = null;
      s.resumeAsked = false;
      s.wanted = false;
      // A stop said after the hold was taken also takes back what was asked for before it: work handed off
      // by then lets nothing go. What she hands off from here may show she took these words for a change; a
      // stop that asks for nothing on the canvas holds no change, so a hand-off that landed as it was said is
      // no such thing.
      if (s.user.since > s.heldAt) {
        if (s.dueAt === null || s.user.since > s.dueAt || !s.user.work) {
          s.due = false;
          s.dueAt = null;
          s.handed = false;
        }
        // Said again, the stop is the person's to end as the first was, unless it goes on to ask for something
        // on the canvas. A bid she may take for a correction, as she may the first time.
        s.reading = true;
        s.read = changeable(s.user);
        s.readFrom = s.user.since;
      } else if (s.reading) {
        // The remark that took the stage has gone on: it may ask for something now.
        s.read = changeable(s.user);
      }
    } else if (kind !== "approve" && kind !== "none") {
      s.nudged = false;
      s.resumeBy = null;
    }
  }
}

/**
 * @param {State} s
 * @param {string} text the remark as far as it has been heard
 * @param {Settings} k
 * @param {object} [how]
 * @param {boolean} [how.settled] these are the settled words of the remark before a sound that has brought none
 *   of its own: the sound stays wordless
 */
function hear(s, text, k, { settled = false } = {}) {
  const u = s.user;
  const remark = readRemark(text);
  // Its first words: what it carried of the remark before it is put down.
  if (!u.own && !settled) {
    u.own = true;
    u.priorSince = null;
    u.stopAt = null;
    u.taken = false;
  }
  u.text = text;
  u.wordsAt = s.t;
  u.kind = remark.kind;
  u.hard = remark.hard;
  u.open = remark.open;
  u.abandon = remark.abandon;
  u.leave = remark.leave;
  u.away = remark.away;
  u.mine = remark.mine;
  u.fond = remark.fond;
  u.bare = remark.bare;
  u.unsure = remark.unsure;
  u.work = remark.work;
  u.agrees = remark.agrees;
  u.closed = remark.closed;
  // Said at any point while the work waits, giving it up stands; so does leaving. A remark that goes on to
  // name a part ("scrap that… last slide") gave up only that, and takes back nothing an earlier remark gave up.
  if (s.phase === "held" && remark.abandon) {
    if (!s.abandoned || s.gaveUpFrom === u.since) {
      s.gaveUpBy = text;
      s.gaveUpFrom = u.since;
    }
    s.abandoned = true;
  } else if (s.phase === "held" && s.gaveUpBy !== null && s.gaveUpFrom === u.since && sameOpening(s.gaveUpBy, text)) {
    s.abandoned = false;
    s.gaveUpBy = null;
    s.gaveUpFrom = null;
  }
  if (s.phase === "held" && (remark.leave || remark.away)) s.leaving = true;
  // Given up while she works: if the remark goes on to steer, her next hand-off takes the place of the work.
  // A remark still being weighed as a stop is not that: the hold, if it comes, decides what becomes of the work.
  // A remark that goes on to name a part ("start over… on the second table") gave up only that.
  if (working(s) && !stopping(remark.kind)) {
    if (remark.abandon) s.gaveUpAt = s.t;
    else if (s.gaveUpAt !== null && s.gaveUpAt >= u.since) s.gaveUpAt = null;
  }
  u.named = remark.named;
  if (remark.kind === "stop?") {
    if (u.stopAt === null) u.stopAt = s.t;
  } else {
    u.stopAt = null;
  }
  // The turn this belongs to: the same one, when it opens with the same words as what was heard before.
  if (s.turn.closed || !sameOpening(s.turn.text, text)) {
    const a = s.agent;
    const exchange = a.drawn && a.endedAt !== null && u.since - a.endedAt <= k.exchangeWindowMs;
    s.turn = { text, pulled: 0, exchange, closed: false };
  }
  s.turn.text = text;
  const worth = worthOf(s, remark, k);
  // Talk alone fills the pull to a point and no further, unless she has already been drawn into it.
  const ceiling = s.phase === "held" || s.turn.exchange ? k.pullUp * PULL_CEILING : Math.max(s.pull, k.pullUp * TALK_CAP);
  s.pull = Math.min(ceiling, Math.max(0, s.pull + worth - s.turn.pulled));
  s.turn.pulled = worth;
  judge(s, k);
  // "Go on", recognized after the remark had already ended: she gets the same moment to answer it.
  if (s.phase === "held" && s.nudged && (u.kind === "resume" || u.kind === "approve") && !u.speaking && s.resumeBy === null && !s.leaving) s.resumeBy = s.t + k.resumeWaitMs;
}

/** Time passing: remarks go stale, and the pull fades when nobody is talking. */
function elapse(s, dt, k) {
  const u = s.user;
  if (u.speaking && !u.voiced && u.wordsAt !== null && s.t - u.wordsAt > WORDS_STALE_MS) closeRemark(s, k);
  // A gate that stays open after the words have stopped is hearing the room, not the person.
  if (u.speaking && u.voiced && u.own && u.wordsAt !== null && s.t - u.wordsAt > k.noWordsMs + WORDS_OVER_MS) closeRemark(s, k);
  // Her answer to talk is part of the talk: the pull waits for it to end before it fades.
  const a = s.agent;
  const answeringTalk = a.speaking && a.answering !== null && talk(a.answering);
  if (!talking(s, k) && !answeringTalk) {
    s.pull *= Math.exp(-dt / k.decayMs);
    if (s.pull < 0.001) s.pull = 0;
  }
  // An answer to talk that runs on is her engaging with it: a conversation is under way.
  if (answeringTalk && a.atWork && !a.engaged && working(s) && !s.side && s.t - a.since >= k.longAnswerMs) engage(s, k);
}

/** She has engaged with what the person said: by a long answer to talk, or by asking something back. */
function engage(s, k) {
  s.agent.engaged = true;
  s.pull = Math.min(k.pullUp * PULL_CEILING, s.pull + (s.agent.answering === "chat" ? k.exchangePull : k.exchangePull * k.askShare));
}


/** Her reply has ended: what it means for work that is held. */
function replied(s, k, ms) {
  const a = s.agent;
  const reply = readReply(a.text);
  // She answered something the person said after saying they were off: they are back, and talking to her.
  if (a.replies && !s.user.leave && !s.user.away) s.leaving = false;
  const asked = s.nudged || s.resumeBy !== null || s.handed;
  // A line she had begun before the work was held, or before the person said stop again, is not an answer to
  // that: it is the line of what was asked before, and says nothing of going back.
  const hers = a.since >= s.heldAt && !(stopping(s.user.kind) && s.user.own && s.user.since > a.since);
  // Work the person gave up is not what she goes back to on a request for something else: with nothing handed
  // off for it yet, the hold waits for that hand-off, whatever she says meanwhile.
  const empty = s.abandoned && !s.tasks.some((id) => s.fresh.includes(id) && id !== s.stopTask);
  // Her saying that she is going back to it is her word on that work too: the person took the give-up back in
  // words of their own. Her line that takes something on ("on it") is not that.
  // A remark that read as a stop for the soft word it opens with, and went on to speak well of how things
  // were ("wait, no, I liked it"), is hers to answer.
  const back = reply.returns && !reply.stop && a.replies && !a.repliesFirm;
  const waits = empty && !goes(s.user) && !back;
  if (!hers || waits) {
    // Nothing of the hold changes on this line.
  } else if (reply.back && !reply.stop && a.replies && !stopping(a.repliesTo)) {
    // "Picking it back up", said in reply to the person, whose words were not themselves a stop.
    s.resumeAsked = true;
  } else if (back) {
    // "Back to it", said to words that read as a stop only for how they open: she heard them whole.
    s.resumeAsked = true;
  } else if (asked && ms <= k.ackMaxMs && !reply.asks && !reply.stop && !reply.stay) {
    // The person steered or said go on, or she handed work off, and she answered in a breath: she is back at work.
    s.resumeAsked = true;
  } else {
    // She went on talking, or asked something: the conversation is not over. Asked "go on", she may check one
    // thing first ("with the header as it is?"): a yes to that is the go-ahead.
    if (reply.asks && (s.nudged || s.resumeBy !== null)) s.wanted = true;
    s.nudged = false;
    s.resumeBy = null;
    s.handed = false;
  }
  a.offered = reply.offers;
}

/**
 * The hold is over because she has work in hand that the person asked for, or that she took their words to
 * mean: the stage turns to it as it would to any task just handed off. Work the person gave up is not picked
 * up again beside it.
 */
function letGo(s, k) {
  giveUp(s);
  // Work from before the hold that goes on beside the new is in hand still: the canvas it changed is the one
  // she turns back to. With only what was handed off since, the work in hand has changed nothing yet.
  const goesOn = s.tasks.some((id) => !s.fresh.includes(id));
  s.phase = "starting";
  s.heldBy = null;
  s.abandoned = false;
  s.gaveUpBy = null;
  s.gaveUpFrom = null;
  s.stopTask = null;
  s.leaving = false;
  s.soft = false;
  s.reading = false;
  s.read = false;
  s.fresh = [];
  s.wanted = false;
  s.spoke = false;
  s.due = false;
  s.dueAt = null;
  s.handed = false;
  s.nudged = false;
  s.resumeBy = null;
  s.resumeAsked = false;
  s.pull = 0;
  s.startedAt = s.t;
  if (!goesOn) {
    s.workedAt = null;
    s.busyUntil = null;
  }
  // Her line, if she is saying one, is the hand-off line: the stage waits for it as for any other.
  s.turnAt = Math.max(s.agent.speaking ? s.agent.since + k.turnMaxMs : s.t, s.poseAt + k.minFlatMs);
}

/**
 * A call of a task handed off since the hold, and one that changes the canvas: what she has in hand is work.
 */
function evidence(s, k, signal) {
  if (IDLE_TOOLS.includes(signal.tool)) return;
  // Handed off in a line of hers that began after `from`, or with no line: work she was given since then.
  const since = (from) => s.starts.some(([id, , said]) => id === signal.id && said >= from);
  // A stop word is still being weighed, and work she was handed since it was said is already changing the
  // canvas: she took the words for a change, and they are weighed no more. A stop word with nothing after it
  // holds no change: work handed off as it was said was asked for before it.
  if (working(s) && s.frozen && !s.user.bare && since(s.user.priorSince ?? s.user.since)) {
    s.frozen = false;
    s.user.taken = true;
    return;
  }
  if (s.phase !== "held" || !s.fresh.includes(signal.id) || !s.tasks.includes(signal.id)) return;
  if (s.due) {
    letGo(s, k);
    s.stepped = true;
  } else if ((s.heldBy === "stop" || s.heldBy === "bid") && s.read && since(s.readFrom)) {
    // Words the model read as a stop or a bid, and she took for a change: she heard them whole.
    s.resumeAsked = true;
  }
}

/** One signal's own effect. */
function apply(s, signal, k) {
  const u = s.user;
  const a = s.agent;
  switch (signal.type) {
    case "call.end":
      finish(s);
      s.pending = [];
      s.call = false;
      return;

    case "user.voice.start":
      s.gated = true;
      if (u.speaking) u.voiced = true;
      else openRemark(s, true);
      return;

    case "user.voice.end":
      if (u.speaking) closeRemark(s, k);
      return;

    case "user.words": {
      // Words that come just after the gate shut are the end of that remark, when they go on from its words.
      const late = !u.speaking && s.gated && u.endedAt !== null && s.t - u.endedAt <= LATE_WORDS_MS && (!u.text || sameOpening(u.text, signal.text));
      if (!u.speaking && !late) openRemark(s, false);
      hear(s, signal.text, k);
      return;
    }

    case "user.turn": {
      // A settled turn that nobody heard coming is a whole remark: it opens and closes here.
      if (!u.speaking && (u.endedAt === null || !sameOpening(u.text, signal.text))) openRemark(s, false);
      // A sound has the gate open and has brought no words: these are the remark before it, settled.
      hear(s, signal.text, k, { settled: s.user.speaking && !s.user.own && s.user.priorSince !== null && sameOpening(s.user.text, signal.text) });
      if (s.user.speaking && !s.user.voiced) closeRemark(s, k);
      s.turn.closed = true;
      return;
    }

    case "agent.voice.start":
      a.speaking = true;
      a.since = s.t;
      a.text = "";
      a.answering = u.endedAt !== null && u.text && s.t - u.endedAt <= ANSWER_WITHIN_MS && u.kind !== "approve" && u.kind !== "none" ? u.kind : null;
      a.answers = a.answering !== null;
      a.replies = u.endedAt !== null && Boolean(u.text) && s.t - u.endedAt <= ANSWER_WITHIN_MS;
      a.repliesTo = u.kind;
      a.repliesFirm = stopping(u.kind) && !u.fond;
      // A line that opens while a task is starting is its hand-off line, not an answer to talk.
      a.atWork = s.phase === "running" || s.phase === "held";
      a.engaged = false;
      // She answers a "hold on, …" that is being weighed: what she says will decide it. A stop word that
      // stands alone is not hers to decide: its own clock does.
      a.weighs = s.frozen && working(s) && !saying(s) && a.answering !== null && u.kind === "stop";
      // A line that opens after the hand-off is the hand-off line: the stage waits for it, up to a point.
      if (s.phase === "starting") s.turnAt = s.startedAt + k.turnMaxMs;
      // The work is done and she starts to speak: she is telling the person, so the stage comes back into it.
      if (s.phase === "ending" && s.flatAt === null) s.flatAt = s.t + k.presentDelayMs;
      return;

    case "agent.words":
      a.text = a.text ? `${a.text} ${signal.text}` : signal.text;
      // She answers the person by saying she is stopping: the stage follows her, whatever their words were read as.
      // A line that answers no one is her own account of the work ("the chart stopped at Q3").
      // Her waiting on the person ("no rush", "all yours") is that in answer to a stop, a bid, a word being
      // weighed, or their stepping away, unless she says she will keep at it. Said to anything else it is a
      // courtesy, and she is still at work.
      if (working(s) && a.answers && readReply(a.text).stop && (!readReply(a.text).courtesy || a.weighs || stopping(a.repliesTo) || ((u.away || u.leave) && !readReply(a.text).back))) {
        takeover(s, "stop", k, { remark: true });
      }
      // She answers a weighed "hold on" by turning to the person ("go ahead, I'm listening") or by asking them
      // something ("what's wrong?"): it was meant for her.
      else if (working(s) && a.weighs && s.frozen && (readReply(a.text).attends || readReply(a.text).asking)) {
        takeover(s, "stop", k, { remark: true, soft: true, read: true });
      }
      // She answers anything else by inviting them to speak: she has turned to them, and the work runs on
      // behind the talk.
      else if (working(s) && a.answers && !s.side && readReply(a.text).attends) {
        aside(s);
      }
      // In answer to the person, she says she is stopping, while talk or their hands had the stage: the work
      // waits for their word from here, not for quiet.
      if (s.phase === "held" && a.answers && (s.heldBy === "talk" || s.heldBy === "hands") && readReply(a.text).halts) stopped(s);
      // Her line says she is stopping, and a task was handed off as it began: that hand-off is the stop's own.
      // Not one the person had asked for by then.
      // A line that says the work is paused, or that waits on the person, hands off no stop: a look, or what
      // they asked for.
      if (s.phase === "held" && s.stopTask === null && !s.due && readReply(a.text).ends) {
        const own = s.starts.filter(([id, at]) => at >= a.since - STOP_LEAD_MS && s.tasks.includes(id) && s.fresh.includes(id)).pop();
        if (own) {
          s.stopTask = own[0];
          s.abandoned = true;
          s.gaveUpBy = null;
          s.gaveUpFrom = null;
        }
      }
      return;

    case "agent.voice.end": {
      const ms = s.t - a.since;
      if (a.speaking && s.phase === "held") replied(s, k, ms);
      if (a.speaking && working(s)) {
        const reply = readReply(a.text);
        const answered = a.atWork && a.answering !== null && !s.side;
        // She asked something back, whatever the person's words were read as: she is in the conversation now.
        if (answered && reply.asks && !a.engaged) engage(s, k);
        // The person's next remark is part of an exchange when this reply drew her in: she asked something
        // back, or answered talk at length. A line in passing, or a word that she is getting on with it, does not:
        // people talk beside her all the time.
        a.drawn = answered && !reply.back && a.engaged;
        // She said, in a breath, that she is getting on with it: whatever the talk was, it was not for her.
        if (reply.back && !reply.asks && ms <= k.ackMaxMs) s.pull = 0;
        // The talk beside the work is over on her word: "back to it".
        if (s.side && s.awayAt === null && (reply.back || s.nudged) && !reply.asks && ms <= k.ackMaxMs) s.sideOff = true;
        s.nudged = false;
        // She asked the person something in the middle of the work: she faces them while she waits.
        a.askedAt = reply.asks ? s.t : null;
      }
      // Her answer to a weighed "hold on, …" is over, and she did not say she was stopping. A question back means
      // she is waiting on the person; anything else, and she took the words for part of the work.
      if (a.speaking && a.weighs && s.frozen && working(s)) {
        if (readReply(a.text).asks) takeover(s, "stop", k, { remark: true, soft: true, read: true });
        else if (s.user.kind === "stop") s.frozen = false;
      }
      a.weighs = false;
      if (s.phase === "starting" && s.turnAt !== null) s.turnAt = Math.min(s.turnAt, s.t + k.turnAfterLineMs);
      if (s.phase === "ending") {
        // Cut off before the stage came back: what the person is saying decides what happens next.
        if (signal.reason === "interrupted" && s.flatAt !== null && s.t < s.flatAt) s.flatAt = null;
        else if (signal.work) finish(s);
      }
      if (!working(s)) a.drawn = false;
      a.speaking = false;
      a.endedAt = s.t;
      a.answered = a.atWork ? a.answering : null;
      a.answering = null;
      return;
    }

    case "work.start":
      // The line she is saying hands this task off: it answers no talk.
      if (a.speaking) {
        a.atWork = false;
        a.answering = null;
      }
      if (!s.tasks.includes(signal.id)) s.tasks.push(signal.id);
      // A task handed off again is not one the person gave up.
      s.pending = s.pending.filter((id) => id !== signal.id);
      s.starts = [...s.starts.filter(([id, at]) => id !== signal.id && s.t - at <= GIVE_UP_MS), [signal.id, s.t, a.speaking ? Math.min(a.since, s.t) : s.t]];
      if (s.phase === "idle") {
        const again = s.reopen !== null && s.reopen.id === signal.id && s.t <= s.reopen.until ? s.reopen.by : null;
        s.reopen = null;
        s.gaveUpAt = null;
        s.phase = "starting";
        s.stepped = false;
        s.startedAt = s.t;
        s.turnAt = s.t + (a.speaking ? k.turnMaxMs : k.turnDelayMs);
        s.pull = 0;
        // It ended under a hold a moment ago, and was not over: the hold stands as it did.
        if (again) takeover(s, again, k);
      } else if (s.phase === "ending") {
        // She goes straight on to the next task: the stage never left the work.
        s.phase = "running";
        s.endedAt = null;
        s.flatAt = null;
        s.gaveUpAt = null;
      } else if (s.phase === "held") {
        // Her line said she is stopping and the person has asked for nothing since: this is the stop itself.
        const hers = !(s.nudged || s.spoke) && readReply(a.text).ends && (a.speaking || (a.endedAt !== null && s.t - a.endedAt <= ANSWER_WITHIN_MS));
        if (!s.fresh.includes(signal.id)) s.fresh.push(signal.id);
        // The hand-off of the stop itself (she hands a stop off, and says the work is stopping): the
        // work waits as it did. Her `canvas_stop` will end it: it is not picked up again beside what she is handed next.
        if (hers) {
          s.stopTask = signal.id;
          s.abandoned = true;
          s.gaveUpBy = null;
          s.gaveUpFrom = null;
          return;
        }
        // The person has asked for something since they took the stage, and this is it. What it is shows in
        // its first call: one that changes the canvas ends the hold; a look to answer a question does not.
        if (s.nudged || s.spoke) {
          s.due = true;
          s.dueAt = s.t;
          return;
        }
        // Nobody asked: only a word that was merely weighed, and more than a bare stop, is hers to overrule.
        if (!(s.soft && s.read)) return;
        // She hands work off as she answers it: her line says what she took it for ("okay, pausing", or
        // "fixing the header"). With no line, the task's first call does.
        if (a.speaking) s.handed = true;
        else {
          s.due = true;
          s.dueAt = s.t;
        }
      } else {
        // A second task beside the first is her own reading of the last remark: it was about the work. A bare
        // stop word is still weighed: nothing has followed it yet.
        if (u.kind !== "stop?") s.frozen = false;
        // Handed off in the middle of talk beside the work: a look to answer a question, or a change. Its first
        // call says which.
        if (s.side) s.sideTask = signal.id;
        s.pull *= 0.25;
        // "Scrap that, do it by month": the new task takes the place of what was under way.
        if (s.gaveUpAt !== null && s.t - s.gaveUpAt <= GIVE_UP_MS) {
          s.pending.push(...s.tasks.filter((id) => id !== signal.id));
          s.tasks = [signal.id];
          u.abandon = false;
        }
        s.gaveUpAt = null;
      }
      return;

    case "work.step":
      // Her worker called the canvas's own stop: she read the person's words as a stop, whatever they were, and
      // the work handed off before the stop was is over. A task handed off since is new work, asked for after
      // the stop: the stop does not reach it.
      if (signal.tool === "canvas_stop") {
        const at = s.tasks.indexOf(signal.id);
        const since = at < 0 ? [] : s.tasks.slice(at + 1);
        if (working(s) && since.length) {
          // Nothing is held: the old work is over, and the new goes on.
          s.pending.push(...s.tasks.slice(0, at));
          s.tasks = s.tasks.slice(at);
          s.frozen = false;
          return;
        }
        if (working(s)) takeover(s, "stop", k);
        if (s.phase === "held") {
          s.heldBy = "stop";
          s.abandoned = true;
          s.gaveUpBy = null;
          s.gaveUpFrom = null;
          s.soft = false;
          s.reading = false;
          s.read = false;
          for (const id of since) if (!s.fresh.includes(id)) s.fresh.push(id);
          // With nothing handed off since, whatever held the work before, it is now stopped, and any go-ahead
          // that was on its way is off. With new work in hand, the go-ahead is for that.
          if (!since.length) {
            s.handed = false;
            s.wanted = false;
            s.nudged = false;
            s.resumeBy = null;
            s.resumeAsked = false;
            s.due = false;
            s.dueAt = null;
          }
        }
        return;
      }
      // In a paced call a look is no work on the canvas: she has not turned to it for one.
      if (s.paced && IDLE_TOOLS.includes(signal.tool)) return;
      if (!IDLE_TOOLS.includes(signal.tool)) {
        if (s.workedAt === null) s.workedAt = s.t;
        else if (s.paced) still(s);
        if (typeof signal.ahead === "number") s.busyUntil = s.t + Math.max(0, signal.ahead);
      }
      if (s.phase === "held") {
        // A look changes nothing: it is not held work moving.
        if (IDLE_TOOLS.includes(signal.tool)) return;
        // In a call played back from a timeline nothing waits: the step itself is the call.
        evidence(s, k, signal);
        // The work is moving again after the person pushed it on: the hold is over.
        if (s.phase === "held" && s.nudged && s.t - s.heldAt > IN_FLIGHT_MS) s.resumeAsked = true;
      } else if (s.frozen) {
        evidence(s, k, signal);
      }
      s.stepped = true;
      // The task she was handed in the middle of the talk is changing the canvas: she is back at work.
      if (s.side && signal.id === s.sideTask && !IDLE_TOOLS.includes(signal.tool)) s.sideOff = true;
      // A tool is running and her hand-off line is over: she is at work, when the work is more than a moment's.
      if (s.phase === "starting" && !a.speaking && !holding(s, k) && !s.frozen && rested(s, k) && !handsOn(s, k) && lasting(s, k)) s.phase = "running";
      return;

    case "work.ahead":
      // More of the work has arrived than has been made: what is in hand lasts that much longer.
      if (!s.paced || s.workedAt === null) return;
      still(s);
      s.busyUntil = Math.max(s.busyUntil ?? s.t, s.t + Math.max(0, signal.ahead));
      // A tool has run and her hand-off line is over: she is at work, as at a step, now that the work is
      // known to be more than a moment's.
      if (s.phase === "starting" && s.stepped && !a.speaking && !holding(s, k) && !s.frozen && rested(s, k) && !handsOn(s, k) && lasting(s, k)) s.phase = "running";
      return;

    case "work.wait":
      // A call waits behind the hold: what it would do says what she has in hand.
      evidence(s, k, signal);
      return;

    case "work.end":
      s.tasks = s.tasks.filter((id) => id !== signal.id);
      if (s.tasks.length) return;
      if (s.phase === "running" && !s.side) {
        s.phase = "ending";
        s.endedAt = s.t;
        // Already talking when the work ends: she rolls on into the result.
        s.flatAt = a.speaking ? s.t + k.presentDelayMs : null;
      } else if (s.phase !== "ending") {
        // Nothing to turn back from: the stage never turned, or the talk already has it. Work that ends under a
        // hold may yet turn out not to be over: the page can take a step with nothing in it for a task's last.
        // Not when the person had already said go on: then it is work again.
        const by = s.phase === "held" && !s.nudged && s.resumeBy === null && !s.resumeAsked ? s.heldBy : null;
        finish(s);
        if (by) s.reopen = { id: signal.id, by, until: s.t + REOPEN_MS };
      }
      return;

    case "hands":
      // A press on her panel is the plainest bid there is.
      if (signal.where === "persona" && working(s)) return takeover(s, "bid", k);
      if (signal.where !== "canvas") return;
      // A press made while speaking, or just after, points at what the remark is about. A key is typing.
      if (signal.kind === "key" || !(talking(s, k) || (u.endedAt !== null && s.t - u.endedAt <= POINTING_MS))) {
        if (s.handsFrom === null || s.handsAt === null || s.t - s.handsAt > k.handsGapMs) {
          s.handsFrom = s.t;
          s.handsKeys = 0;
        }
        if (signal.kind === "key") s.handsKeys += 1;
      }
      s.handsAt = s.t;
      return;

    default:
  }
}

/**
 * How far her panel looks back at the person, in depth. Two looks are her own: she faces them while a
 * question of hers waits for its answer (for `askWaitMs`), whatever the person does, and she looks round as
 * she speaks, as far as `answerGlance` or `statusGlance` says. The rest is listening, and
 * `listenGlance` is the share of it she gives: the person's voice moves her from her own look toward the
 * listening one by that share, so at 0 it moves her panel neither toward them nor away, and at 1 the
 * listening look stands alone.
 */
function glanceFor(s, k) {
  if (s.pose !== "depth") return 0;
  const u = s.user;
  const a = s.agent;
  // She asked the person something and is waiting for the answer.
  if (a.askedAt !== null && s.t - a.askedAt < k.askWaitMs) return 1;
  const own = a.speaking ? (a.answering ? k.answerGlance : k.statusGlance) : 0;
  const listening = (look) => look * k.listenGlance + own * (1 - k.listenGlance);
  // A word of the person's holds the work: she looks round.
  if (s.frozen) return listening(1);
  if (u.speaking) {
    const spoken = s.t - u.since;
    // A sound turns her head; a sound that brings no words was not for her.
    if (!u.own) return listening(spoken > k.noWordsMs ? 0 : k.glanceOnVoice);
    if (u.kind === "approve") return listening(k.glanceOnVoice * 0.5);
    return listening(k.glanceOnVoice + (1 - k.glanceOnVoice) * Math.min(1, spoken / k.glanceRampMs));
  }
  if (a.speaking) return own;
  // She keeps her eyes on the person a moment after they stop: the look she had, no less than her glance at a
  // first sound and no more than the whole of her share, so that it holds still from one signal to the next.
  if (u.endedAt !== null && u.text && u.kind !== "approve" && s.t - u.endedAt < k.glanceHoldMs) {
    return Math.min(k.listenGlance, Math.max(s.glance, k.glanceOnVoice * k.listenGlance));
  }
  return 0;
}

const REMARK = {
  approve: "Approval: she stays with the work.",
  steer: "Steering: she stays with the work.",
  muse: "Thinking aloud beside the work: she stays with it.",
  ask: "A question about the work: she answers from where she is.",
  chat: "Talk that is not about the work: the pull is filling.",
  resume: "Go on: she already is.",
};

const HELD = {
  stop: "You stopped the work. It waits for you to say go on.",
  bid: "You asked for her attention. The work waits for you to say go on.",
  talk: "The talk took the stage. The work resumes when it has been quiet a while.",
  hands: "Your hands are on the canvas. She goes on when you let go.",
};

function whyFor(s, speaking) {
  if (!s.call) return "No call.";
  if (s.phase === "idle") return "Talking: nothing is being worked on.";
  if (s.frozen) {
    return s.user.kind === "stop?" ? "A stop word: the work pauses a moment to hear what follows." : "\"Hold on\" and more: the work pauses to see whether she takes it as meant for her.";
  }
  if (s.side) return "You have her attention; the work runs on behind the talk.";
  if (s.phase === "starting") return speaking ? "Handed off: hearing you out before turning to the work." : "Handed off: turning to the work.";
  if (s.phase === "ending") return "The work is done: the stage comes back as she tells you.";
  if (s.phase === "held") {
    if (s.resumeAsked) return "Going back to the work.";
    if (s.nudged) return "You pushed the work on: waiting for her go-ahead.";
    return HELD[s.heldBy];
  }
  if (speaking) return s.user.own ? REMARK[s.user.kind] ?? "Working." : "A sound, and no words yet.";
  return "Working.";
}

/** What follows from where things now stand: clocks that ran out, the pose, the glance, the reason. */
function settle(s, k) {
  const u = s.user;
  const speaking = talking(s, k);

  if (s.frozen) {
    if (!working(s)) {
      s.frozen = false;
    } else if (u.kind === "stop?") {
      // A stop word that nothing turned into a correction is a stop, once the person has stopped speaking:
      // while they go on, the next words may still make it one ("no, stop, not that one"). A plain "stop"
      // said mid-sentence is believed after a while all the same, unless a correction has begun.
      const since = u.stopAt === null ? 0 : s.t - u.stopAt;
      if (!saying(s)) {
        if (since >= (u.hard ? k.hardStopMs : k.softStopMs)) takeover(s, "stop", k, { remark: true, soft: !u.hard, read: true });
      } else if (u.hard && !u.open && (u.closed ? since : u.wordsAt === null ? 0 : s.t - u.wordsAt) >= k.stopMidSentenceMs) {
        // A stop word that ended its sentence is counted from when it was said. One still in mid-sentence is
        // counted from the last words heard: while more keep coming, they may yet make it a change.
        takeover(s, "stop", k, { remark: true, read: true });
      }
    } else if (u.kind === "stop" && u.hard) {
      // A stop word and words that change nothing: a stop, once the person has finished saying it.
      if (!saying(s)) takeover(s, "stop", k, { remark: true, read: true });
    } else if (u.kind === "stop") {
      // "Hold on" and more talk: what she answers decides (agent.words, agent.voice.end). Nobody answered: it
      // was not for her.
      // An answer that runs on is her taking it up with the person.
      const answering = s.agent.speaking && s.agent.weighs;
      if (answering && s.t - s.agent.since >= k.longAnswerMs) takeover(s, "stop", k, { remark: true, soft: true, read: true });
      else if (!answering && !saying(s) && u.endedAt !== null && s.t - u.endedAt >= k.confirmWaitMs) s.frozen = false;
    } else {
      s.frozen = false;
    }
  }

  // Working by hand for a while takes the canvas, from her or from the talk that had the stage.
  const byHand = !speaking && handsOn(s, k) && s.handsAt - s.handsFrom >= k.handsSustainMs;
  if (byHand && working(s)) takeover(s, "hands", k);
  if (byHand && s.phase === "held" && s.heldBy === "talk") s.heldBy = "hands";

  // She turns to the work a beat after her hand-off line, once a tool has run. A task that calls no tool in
  // good time is given the benefit of the doubt: the worker is thinking. Not in a paced call, where a task
  // that changes nothing on the canvas is not work on it, and one that changes little is done before she
  // would have turned. The stage does not fold back under the person's hands, or sooner after it came
  // forward than it may.
  if (
    s.phase === "starting" && s.turnAt !== null && s.t >= s.turnAt && !holding(s, k) && !s.frozen && rested(s, k) && !handsOn(s, k) &&
    (s.stepped || (!s.paced && s.t >= s.turnAt + k.stepWaitMs)) && lasting(s, k)
  ) {
    s.phase = "running";
  }
  if (s.phase === "starting" && s.pull >= k.pullUp) takeover(s, "talk", k);
  if (s.phase === "running" && s.pull >= k.pullUp && s.t - s.poseAt >= k.minDepthMs) takeover(s, "talk", k);

  if (s.phase === "ending") {
    const voices = speaking || s.agent.speaking;
    const quietSince = Math.max(s.endedAt ?? 0, u.endedAt ?? 0, s.agent.endedAt ?? 0);
    if (s.flatAt !== null ? s.t >= s.flatAt : !voices && s.t - quietSince >= k.presentWaitMs) finish(s);
  }

  if (s.phase === "held") {
    if (!s.resumeAsked) {
      const answering = s.agent.speaking && s.agent.answering !== null;
      // Quiet is counted from the last word of either of them: her answer is part of the talk.
      const quietFor = s.t - Math.max(u.endedAt ?? 0, s.agent.endedAt ?? 0, s.heldAt);
      if (s.resumeBy !== null && s.t >= s.resumeBy && !s.agent.speaking && !speaking) {
        // "Go on", and she said nothing: the person's word is enough.
        s.resumeAsked = true;
      } else if (s.heldBy === "talk" && !speaking && !s.agent.speaking && !answering && !handsOn(s, k) && s.pull <= k.pullDown && quietFor >= k.quietResumeMs) {
        s.resumeAsked = true;
      } else if (s.heldBy === "hands" && !speaking && !s.agent.speaking && s.handsAt !== null && s.t - Math.max(s.handsAt, u.endedAt ?? 0, s.agent.endedAt ?? 0) >= k.handsIdleMs) {
        // The canvas is hers again once the person's hands, and any words since, have been quiet a while.
        s.resumeAsked = true;
      }
    }
    if (s.resumeAsked && rested(s, k) && !speaking && !handsOn(s, k)) resume(s);
  }

  // Stopped work that has sat in silence: she may ask, once, whether to pick it back up. Not work the person
  // gave up, and not when they have left.
  if (
    s.phase === "held" && (s.heldBy === "stop" || s.heldBy === "bid") && !s.abandoned && !s.leaving && !s.nudged1 && k.nudgeMs > 0 &&
    !speaking && !s.agent.speaking
  ) {
    const quietSince = Math.max(u.endedAt ?? 0, s.agent.endedAt ?? 0, s.heldAt);
    if (s.t - quietSince >= k.nudgeMs) {
      s.nudged1 = true;
      s.nudge = true;
    }
  }

  // Talk beside running work is over, by her word or because it has gone quiet: she turns back to it, once the
  // stage has been with the person long enough.
  if (s.side && working(s) && rested(s, k) && s.awayAt === null && !handsOn(s, k)) {
    const quietSince = Math.max(u.endedAt ?? 0, s.agent.endedAt ?? 0);
    if (s.sideOff || (!speaking && !s.agent.speaking && s.t - quietSince >= k.quietResumeMs)) {
      s.side = false;
      s.sideOff = false;
      s.sideTask = null;
    }
  }

  // Tasks the person gave up are named to the page in the reading that lets the work go, so that their
  // waiting calls are refused and not run.
  if (!s.frozen && s.phase !== "held" && s.pending.length) {
    s.drop = s.pending;
    s.pending = [];
  }

  const pose = (s.phase === "running" || s.phase === "ending") && !s.side ? "depth" : "flat";
  if (pose !== s.pose) {
    s.pose = pose;
    s.poseAt = s.t;
  }
  s.glance = glanceFor(s, k);
  s.why = whyFor(s, talking(s, k));
}

/**
 * The state after a signal.
 *
 * @param {State} state
 * @param {Signal} signal
 * @param {Settings} settings
 * @returns {State}
 */
export function reduce(state, signal, settings) {
  if (signal.type === "call.start") {
    return { ...initial(), call: true, paced: signal.paced === true, t: signal.t, poseAt: signal.t, why: "Talking: nothing is being worked on." };
  }
  if (!state.call) return state;
  const s = {
    ...state, user: { ...state.user }, turn: { ...state.turn }, agent: { ...state.agent }, tasks: state.tasks.slice(), pending: state.pending.slice(),
    fresh: state.fresh.slice(), starts: state.starts.slice(), drop: [], nudge: false,
  };
  const dt = Math.max(0, signal.t - s.t);
  s.t = Math.max(s.t, signal.t);
  elapse(s, dt, settings);
  apply(s, signal, settings);
  settle(s, settings);
  return s;
}

/**
 * @param {State} state
 * @returns {Reading}
 */
export function read(state) {
  const held = state.frozen ? "weighing" : state.phase === "held" ? state.heldBy : null;
  return {
    pose: state.pose,
    glance: state.glance,
    work: held ? "held" : state.phase === "idle" ? "idle" : "running",
    held,
    drop: state.drop,
    nudge: state.nudge,
    why: state.why,
  };
}

/**
 * The model's inner values, for the lab's chart.
 *
 * @param {State} state
 * @returns {{pull: number, glance: number, user: number, agent: number, depth: number, held: number}}
 */
export function meters(state) {
  return {
    pull: state.pull,
    glance: state.glance,
    user: state.user.speaking ? 1 : 0,
    agent: state.agent.speaking ? 1 : 0,
    depth: state.pose === "depth" ? 1 : 0,
    held: state.phase === "held" || state.frozen ? 1 : 0,
  };
}
