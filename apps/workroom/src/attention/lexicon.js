/**
 * How the attention model reads a remark: a few plain word lists, and the
 * reading made from them. The lists are data so they can be edited and
 * tested; nothing here knows about time or the stage.
 */

/**
 * @typedef {"none" | "approve" | "steer" | "muse" | "ask" | "chat" | "resume" | "side" | "bid" | "stop" | "stop?"} RemarkKind
 * - none: no words yet
 * - approve: a noise of approval or a continuer ("nice", "mm-hm")
 * - steer: a change to the work under way ("make that column blue", "also add Q3")
 * - muse: thinking aloud beside the work, asking for nothing ("hmm, maybe the story goes first, I guess")
 * - ask: a question about the work ("why that colour?")
 * - chat: words that are about something else, or that the lists cannot place
 * - resume: go on with the work ("okay, go on")
 * - side: a bid for her attention that leaves the work running ("while that's going, can I ask you something?")
 * - bid: a bid for her whole attention ("can we talk about the budget itself?"), or leaving ("I have to run")
 * - stop: stop working
 * - stop?: a stop word with nothing after it yet: it may still turn into steering ("wait, make that 12")
 *
 * Steering and "go on" push the work forward: the model calls those two forwarding remarks.
 */

/**
 * @typedef {object} Remark
 * @property {RemarkKind} kind
 * @property {boolean} hard when kind is stop or stop?: the word leaves no doubt ("stop", "cancel"), unlike "wait"
 * @property {boolean} named the remark opens with her name
 * @property {boolean} shift the remark marks a change of subject ("by the way")
 * @property {boolean} abandon the remark gives the work up ("scrap that", "forget it"): what it stopped is not to be picked up again
 * @property {boolean} leave when kind is bid: the person is leaving ("I have to run")
 * @property {boolean} away when kind is side: the person is stepping away for a moment ("I'll be right back")
 * @property {boolean} mine the person takes the work for their own hands ("I'll do that one myself"): nothing she changes can be what they meant
 * @property {boolean} fond the words after a soft stop word speak well of how things are or were ("wait, no, I liked it"):
 *   it may be taking something back, and is hers to answer
 * @property {boolean} open when kind is stop?: the word or two after the stop could be opening a correction ("stop, not…")
 * @property {boolean} bare the remark is a stop word and nothing else: it cannot be taken for anything but a stop
 * @property {boolean} unsure when kind is stop: it reads as one only because the words after the stop word change nothing so far
 * @property {boolean} work when the remark has a stop word: it goes on to ask for something on the canvas
 * @property {boolean} agrees the remark opens with a yes and takes nothing back ("yeah, as it is")
 * @property {boolean} closed the remark's stop word ends its sentence ("Let's not. Leave that…"): what follows is another sentence
 * @property {number} words how many words it has
 */

export const LEXICON = Object.freeze({
  /** Stop words that leave no doubt. */
  hardStop: [
    "stop", "stop that", "stop there", "stop it", "pause that", "pause it", "that's enough", "enough for now",
    "time out", "quit it", "quit that", "let's not", "lets not", "leave that for now", "leave it for now",
    "let's leave it there", "lets leave it there", "leave it there", "that's plenty", "that'll do", "that will do",
    "halt", "abort", "freeze", "drop it", "cancel that", "cancel this", "cancel it", "forget it", "forget that",
    "forget the whole", "don't bother", "scrap that", "scrap this", "scrap it", "scrap the whole", "bin it", "bin this",
    "throw that away", "throw it out", "start over", "start again", "leave it alone", "leave that alone", "leave this alone",
    "wasn't asking you to", "didn't ask you to", "not asking you to", "didn't mean for you to", "can you not", "could you not",
    "pencils down", "abandon ship", "knock it off", "cut it out", "hands off", "call it a day", "call it there", "call it for today",
    "start from scratch", "don't touch that", "don't touch it", "don't touch anything",
    "get rid of it", "get rid of this", "get rid of that", "get rid of the whole", "get rid of everything", "get rid of all of it",
  ],
  /** Stop words that as often open a correction: "wait, make that 12". */
  softStop: [
    "wait", "hold on", "hang on", "hold up", "hold it", "pause", "just a second", "just a sec", "just a moment",
    "just a minute", "just one second", "give me a second", "give me a sec", "give me a moment", "give me a minute",
    "give me one second", "i need a second", "i need a moment", "i need a minute", "bear with me", "hold off",
    "mind waiting", "mind pausing", "mind stopping", "mind holding", "park this", "park that", "park it", "put a pin in",
  ],
  /** A length of time is a stop word only where the remark opens with it: "one second", not "make it one second longer". */
  moment: ["one second", "one sec", "one moment", "one minute", "a second", "a sec", "a moment", "two seconds"],
  /** Before a stop word or a go-ahead, these turn it round: "don't stop", "no need to wait", "don't continue". */
  refuse: [
    "don't", "dont", "do not", "no need to", "don't have to", "do not have to", "never", "not going to", "won't", "wouldn't",
    "needn't", "not ready for you to", "not ready to", "didn't say", "did not say", "never said", "not saying", "wasn't saying",
  ],
  /** Before a stop word, these make it a thing on the canvas: "a cancel button", "the wait time", "a two second pause". */
  article: ["a", "an", "the", "another", "second", "your", "my", "its", "each", "every", "some"],
  /** After a stop word, these make it a thing on the canvas: "stop sign", "pause button". */
  thing: ["button", "buttons", "sign", "icon", "time", "times", "screen", "light", "watch", "word", "state", "list", "page", "menu", "label", "link"],
  /** Before a stop word, these say who or what stops, and it is not her: "I'll wait", "it can wait", "I can't wait to…". */
  theirs: [
    "i'll", "i will", "it can", "that can", "they can", "he can", "she can", "can't", "cannot", "couldn't", "did it", "does it",
    "did you", "did she", "didn't", "doesn't", "it would", "would not",
  ],
  /** After these, "to stop" is still said to her: "I want you to stop". After anything else it is not: "nobody told you to stop". */
  bidden: [
    "want you to", "need you to", "like you to", "you need to", "you have to", "you've got to", "we need to", "we have to",
    "time to", "ask you to", "asking you to", "i told you to",
  ],
  /** What she is asked to stop, when it is how she talks and not her work: "you can stop apologizing". */
  manner: ["apologizing", "apologising", "saying", "talking", "asking", "repeating", "explaining", "interrupting", "narrating", "calling"],
  /** Asking for more time while the work waits: not a change to it, and not a go-ahead. */
  linger: [
    "not yet", "not ready", "more time", "keep it paused", "leave it paused", "stay paused", "keep it there", "keep it on hold",
    "leave it on hold", "keep waiting", "do nothing", "take a break", "still thinking", "still reading", "still looking",
    "don't do any more", "do no more", "do nothing more", "nothing more for now", "no more for now",
  ],
  /** Of those, the orders to do nothing: they leave no doubt, with or without a stop word. */
  still: [
    "do nothing", "don't do any more", "do no more", "do nothing more", "nothing more for now", "no more for now",
    "keep it paused", "leave it paused", "stay paused", "keep it on hold", "leave it on hold", "keep waiting",
  ],
  /** Stop words that are also plain verbs. With something on the canvas as their object they are a change to it: "freeze the top row". */
  verbs: ["stop", "pause", "freeze", "halt"],
  /** What such a verb's object opens with. */
  determiner: ["the", "this", "that", "these", "those", "my", "our", "a", "an", "all"],
  /** After a determiner, these are the work itself and not a thing on the canvas: "stop the work", "stop all of it", "stop this right now". */
  whole: ["work", "working", "job", "task", "thing", "whole", "lot", "of", "right", "now", "please", "for", "immediately", "at", "and", "i", "we", "you", "is", "was", "it's"],
  /** Words that open a sentence after a comma without being anyone's name. */
  plain: ["i'm", "i'll", "i'd", "i've"],
  /** Things that play. "Stop the animation", "pause the video": a change to the canvas. */
  plays: [
    "animation", "animations", "video", "music", "sound", "audio", "timer", "slideshow", "transition", "transitions",
    "loop", "recording", "clip", "song", "playback", "autoplay", "scrolling", "carousel", "countdown",
  ],
  /** After a bare "stop" or "pause", these name a place to stop at: "stop at June", "pause after the title". */
  stopAt: ["at", "after", "before", "when", "once", "until", "on"],
  /** Words that give the work up: after them, what was stopped is not picked up again beside new work. */
  abandon: [
    "scrap that", "scrap this", "scrap it", "scrap the whole", "start over", "start again", "start from scratch", "from scratch", "throw that away",
    "throw it out", "bin it", "bin this", "this isn't it", "that's not it", "can we back up", "let's back up", "lets back up",
    "different approach", "try something else", "forget it", "forget that", "forget the whole", "cancel that", "cancel this",
    "cancel it", "don't bother", "drop it", "abort", "wasn't asking you to", "didn't ask you to", "not asking you to",
    "didn't mean for you to", "get rid of it", "get rid of this", "get rid of that", "get rid of the whole",
    "get rid of everything", "get rid of all of it",
  ],
  /** Of those, the ones that give up all of it, even when a new request follows: "scrap that, do it by month". */
  entire: [
    "scrap that", "scrap this", "scrap it", "scrap the whole", "start over", "start again", "start from scratch", "from scratch", "throw that away",
    "throw it out", "bin it", "bin this", "different approach", "try something else", "this isn't it", "that's not it",
    "get rid of it", "get rid of this", "get rid of that", "get rid of the whole", "get rid of everything", "get rid of all of it",
  ],
  /** What the canvas is made of. Named right after a give-up, it is that part which is given up, not the work: "cancel that last column". */
  parts: [
    "column", "columns", "row", "rows", "cell", "cells", "sheet", "table", "total", "totals", "chart", "graph", "header", "headers",
    "slide", "slides", "deck", "title", "subtitle", "bullet", "bullets", "heading", "text", "shape", "box", "circle", "arrow",
    "note", "notes", "sticky", "layout", "board", "function", "file", "files", "variable", "line", "lines", "button", "buttons",
    "code", "margin", "margins", "padding", "border", "section", "list", "tab", "tabs", "label", "labels", "logo", "image",
    "picture", "photo", "photos", "legend", "axis", "bar", "bars", "background", "appendix", "formula", "font", "one",
  ],
  /** Pieces of the work that are not parts of the canvas. Named after a give-up, they are what is given up: "forget that last change". */
  piece: [
    "change", "changes", "bit", "bits", "part", "parts", "piece", "pieces", "paragraph", "paragraphs",
    "sentence", "sentences", "word", "words", "edit", "edits", "step", "steps", "version", "entry", "entries", "item", "items",
    "colour", "color", "colours", "colors", "number", "numbers", "value", "values", "name", "names",
  ],
  /** Which one of several: said after a give-up, a piece is being pointed at. "Scrap that last bit". */
  ordinal: ["last", "previous", "first", "second", "third", "next", "other", "extra", "top", "bottom", "final", "latest", "newest"],
  /** A wish for how it was: after a give-up, it is one change that is taken back. "Cancel that, it was better before". */
  undoing: [
    "better before", "as it was", "how it was", "the way it was", "as they were", "how they were", "the way they were",
    "like before", "like it was", "back the way",
  ],
  /** Words that lead from a give-up into what is wanted in its place: "scrap that and…", "forget it, just…". */
  leads: ["and", "but", "then", "just", "instead", "i", "i'd", "we", "let's", "lets", "please", "now", "so"],
  /** A wish, where an order might stand: "scrap that, I want bullet points". */
  wish: ["want", "need", "prefer", "rather", "like", "have"],
  /** The person takes a piece of the work for their own hands: she is to leave it. */
  mine: [
    "i'll do that one myself", "i'll do this one myself", "i'll do that myself", "i'll do this myself", "i'll do it myself",
    "do that one myself", "do it myself", "i'll take it from here", "i'll take over", "let me take over", "leave that one to me",
    "leave this one to me", "leave it to me", "leave that to me", "leave this to me",
  ],
  /** After a stop word, a tag that makes it a request of her: "give me a minute, would you?" */
  tag: ["would you", "will you", "could you", "can you", "won't you", "if you would", "if you could", "if you don't mind"],
  /** Taking back what was just asked for: the work goes on as it was. "Move it… no, leave it." */
  retract: ["leave it", "leave that", "never mind", "nevermind", "scratch that", "ignore that"],
  /** A bid with one of these is for later, not now: "when you're done, I want to talk about churn". */
  later: [
    "when you're done", "when you are done", "once you're done", "once you are done", "when that's done", "when that is done",
    "once that's done", "once that is done", "when you finish", "once you finish", "after that", "after this", "afterwards", "later",
  ],
  /** Asking what she thinks. With her name it is a bid for a conversation; without, she turns to answer and the work runs on. */
  opinion: [
    "honest opinion", "your opinion", "your honest", "what do you think", "what you think", "what's your take",
    "what is your take", "your take", "your thoughts", "your view", "level with me", "do you agree",
    "what would you do", "what do you make of",
  ],
  /** Bids for her whole attention. */
  bid: [
    "can we talk", "let's talk", "lets talk", "i want to talk", "i need to talk", "talk to me", "talk about something",
    "listen to me", "look at me", "can i ask you something", "i have a question for you", "question for you",
    "i wanted to ask you", "i want to ask you", "before you go on", "before you continue", "before you go any further",
    "before you do any more", "before you do anything else", "before you do anything more", "before you carry on",
    "check something with you", "check a couple of things with you", "check a few things with you", "run something by you",
    "run something past you",
    "let's step back", "lets step back", "can we step back", "step back for a second", "i'm having second thoughts",
    "can we discuss", "let's discuss", "lets discuss", "i want to discuss", "we should talk", "we need to talk",
    "change of plan", "change of plans",
    "can you help me with something else", "let's rethink", "lets rethink", "i want to rethink", "rethink the whole",
    "full attention", "focus on me", "i need your advice", "talk it through", "talk this through", "talk it over",
    "talk this over", "rather talk", "just talk",
    // Doubt about the work itself, and stops that have no stop word in them.
    "do we even", "should we even", "do we really", "is this even", "is it even", "why are we even", "this isn't it",
    "that's not it", "this isn't working", "this is wrong", "can we back up", "let's back up", "lets back up",
    "back up a second", "take a step back", "not what i wanted", "not what i meant",
  ],
  /** How a remark opens when it calls for her: "listen, …". */
  hail: ["listen", "hey listen", "look up"],
  /** Calls for her attention, wherever they stand. She turns to the person; whether the work stops is hers to say. */
  attend: [
    "eyes up", "eyes on me", "eyes over here", "come back to me", "be straight with me", "be honest with me", "level with me",
    "a word about", "have a word", "a real conversation", "a proper conversation", "undivided attention",
  ],
  /** A moment of her time. With a word that addresses her, and no change asked for, it is a call for her attention. */
  spare: ["a second", "a sec", "a minute", "a moment", "one moment", "one second", "one sec", "for a bit"],
  /** Words that address her as a person and not her hands. "Me" does only after a word that turns her to the person. */
  address: ["you", "your", "here", "to me", "with me", "at me", "on me"],
  /** Words that say a remark beside the work is put to her. */
  put: ["you", "your", "you'd", "you'll", "you're", "yourself", "ask", "question", "chat", "word", "tell"],
  /** Her going back that waits on something: "I'll get back to it when you're ready". */
  pending: ["when", "once", "after", "later", "until", "if"],
  /** What the canvas is called. "Not the slides.": what follows is about something else. */
  canvas: ["sheet", "spreadsheet", "slide", "slides", "deck", "board", "code", "page", "canvas", "table", "chart", "formatting", "layout"],
  /** Words of praise. A short remark with one, that asks for nothing, is approval. */
  praise: [
    "perfect", "great", "good", "better", "nice", "lovely", "amazing", "beautiful", "brilliant", "clever", "gorgeous", "love",
    "like", "argue", "with you",
  ],
  /** Leaving for good: she turns to the person for the goodbye, whatever else the remark says. */
  leave: [
    "i have to run", "i have to go", "i need to go", "i need to run", "i've got to go", "i've got to run", "gotta go",
    "gotta run", "got to go", "got to run", "gotta jump", "heading out", "pick this up later", "pick it up later",
    "continue later", "continue this later", "continue tomorrow", "finish this later", "come back to this",
    "let's stop here", "lets stop here", "let us stop here", "stop here for", "that's all for now", "that's it for now",
    "that's it for me", "that's it for today", "that's all for today", "call it a day", "enough for today", "see you tomorrow",
    "jump on another call", "jump on a call", "hop on a call", "head out", "have to drop", "need to drop",
    "got to drop", "gotta drop", "have to hop", "signing off", "done for the day", "done for today",
  ],
  /** The work may go on: with a bid or talk after them, the person wants her attention and not her hands. */
  aside: [
    "while that's going", "while that is going", "while that runs", "while that's running", "while that is running",
    "while that finishes up", "while that finishes", "while you do that", "while you're doing that", "while you are doing that",
    "while you're on that", "while you work", "while you're working", "while you are working", "while it's working",
    "while it is working", "while i have you", "as you're working", "as you are working", "as that's going",
    "in the meantime", "meanwhile", "keep going but", "keep working but", "keep at it but", "keep doing that but",
    "carry on with that and", "don't stop but", "don't pause but", "no need to stop", "you don't need to stop",
    "you don't have to stop", "without stopping", "let that run", "you can keep going", "you can keep working",
    "you can carry on", "you can continue",
  ],
  /** How a clause opens when it says the work may go on, whatever comes after: "while you finish the table, …". */
  beside: ["while you", "while you're", "while that", "while that's", "while it", "while it's", "as you're", "as that's"],
  /** Stepping away for a moment. She turns to see the person off, and the work runs on until they are back. */
  away: [
    "be right back", "i'll be back", "back in a", "back in two", "back in five", "back in ten", "got to get that", "have to get that",
    "need to get that", "got to get this", "have to get this", "need to get this", "got to take this", "have to take this",
    "need to take this", "step away", "stepping away",
  ],
  /** Said with it, stepping away is not for her to mark: "you carry on, I'll be right back", "no rush". */
  leaveTo: ["no rush", "take your time", "you carry on", "carry on without me"],
  /** Where the clause after a "while you…" has ended and what the person wants begins. */
  clause: ["i", "i'd", "i'm", "i've", "let", "let's", "lets", "tell", "talk", "we", "you"],
  /** Marks of a change of subject. With steering after them they are a preface; without, the talk is going elsewhere. */
  shift: ["by the way", "on another note", "different topic", "something else entirely", "unrelated", "changing the subject", "off topic", "random question", "anyway"],
  /** Go on with the work. */
  resume: [
    "go on", "go ahead", "continue", "carry on", "keep going", "keep at it", "back to it", "back to work", "as you were",
    "resume", "finish up", "proceed", "pick it back up", "pick it up again", "where were we", "you can continue",
    "you can go on", "keep working", "get back to it", "i'm back", "crack on", "get going again", "start it back up",
    "what you were doing", "you can start again", "you can start", "off you go", "good to go", "unpause",
    "start it up again", "start back up", "please do", "finish it off", "finish off", "go on with the rest", "go on with it",
    "carry on with the rest", "carry on with it",
  ],
  /** Go on, when the remark ends there: "yes, do it". With more after it, it is an order: "do it by month instead". */
  consent: ["do it", "do that", "go for it", "finish it", "finish that"],
  /** Words a remark may trail off with. They carry nothing. */
  trail: ["please", "then", "now", "okay", "ok", "thanks"],
  /** Words that change the work: the verbs of an edit, and what the instruments are made of. */
  steer: [
    "make", "change", "use", "add", "remove", "delete", "move", "swap", "rename", "set", "put", "try", "switch", "replace",
    "increase", "decrease", "raise", "lower", "round", "sort", "split", "merge", "group", "duplicate", "copy", "insert",
    "highlight", "bold", "align", "center", "centre", "centered", "centred", "resize", "shrink", "widen", "fix", "update",
    "undo", "redo", "keep", "nudge", "tighten", "loosen",
    "bigger", "smaller", "larger", "wider", "narrower", "taller", "shorter", "bolder", "lighter", "darker", "brighter",
    "thicker", "thinner", "warmer", "cooler", "instead", "also", "too", "as well", "plus", "another", "more", "less", "fewer",
    "column", "columns", "row", "rows", "cell", "cells", "sheet", "spreadsheet", "table", "total", "totals", "sum",
    "average", "formula", "chart", "graph", "header", "headers", "slide", "slides", "deck", "title", "subtitle", "bullet",
    "bullets", "heading", "font", "text", "color", "colour", "colors", "colours", "blue", "red", "green", "yellow",
    "orange", "purple", "pink", "grey", "gray", "black", "white", "shape", "box", "circle", "arrow", "note", "sticky",
    "layout", "board", "function", "file", "variable", "line", "lines", "button", "code", "margin", "margins", "padding",
    "border", "spacing", "background", "gridlines", "legend", "axis", "bar", "bars", "tab", "tabs", "list", "appendix",
    "euros", "dollars", "pounds", "percent", "percentage", "currency", "decimal", "decimals",
    "quarter", "quarters", "q1", "q2", "q3", "q4", "half", "double", "twice", "hundred", "thousand", "million",
    "first", "then", "next", "afterwards", "finally", "notes", "shapes", "boxes", "arrows", "files", "functions",
    "buttons", "titles", "charts", "tables", "sheets", "labels", "label", "logo", "image", "picture", "photo", "photos",
  ],
  /** The verbs of an edit. A remark that opens with one, or goes on with one after a stop word, changes the work. */
  edit: [
    "make", "change", "use", "add", "remove", "delete", "move", "swap", "rename", "set", "put", "try", "switch", "replace",
    "increase", "decrease", "raise", "lower", "round", "sort", "split", "merge", "group", "duplicate", "copy", "insert",
    "highlight", "bold", "align", "center", "centre", "resize", "shrink", "widen", "fix", "update", "undo", "redo", "keep",
    "do", "go", "take", "drop", "show", "hide", "write", "call", "give", "nudge", "tighten", "lose", "kill", "ditch", "wrap",
    "ease", "tweak", "bump", "trim", "crop", "flip", "rotate", "indent", "soften", "sharpen", "simplify", "shorten", "lengthen",
    "extend", "expand", "collapse", "reorder", "restore", "revert", "reset", "clear", "fill", "format", "underline", "start",
    "build", "create", "draw", "rebuild", "rewrite", "rework", "convert", "generate",
  ],
  /** Marks of a correction: "not that one", "it should be 12", "I meant the header", "a little to the right". */
  correct: [
    "not that", "not this", "not the", "not those", "not these", "not it", "instead", "should be", "make that", "i meant",
    "the other", "not there", "not here", "to the right", "to the left", "to the top", "to the bottom", "the one below", "the one above", "below it",
    "above it", "the same for", "the same as", "the second", "the third", "the last one", "the first one", "the next one",
    "how it was",
  ],
  /** How a correction opens, before it has said what to change: "stop, not…", "wait, the…". */
  opening: ["not", "the", "that", "this", "these", "those", "it", "its", "just", "only", "with", "in", "on", "to"],
  /** Words between a stop word and what the person goes on to say. They carry nothing. */
  filler: [
    "a second", "a sec", "a minute", "a moment", "for a second", "for a sec", "for a moment", "for a minute", "one second",
    "one sec", "one moment", "one minute", "right there", "please", "sorry", "no", "actually", "um", "uh", "okay", "ok", "so",
    "now", "there", "wait", "mira",
  ],
  /** Marks of thinking aloud. A remark that opens or closes with one, or has two, is the person talking to themselves beside the work. */
  muse: [
    "i'm thinking", "i am thinking", "i think", "i guess", "i wonder", "i suppose", "i'm not sure", "i am not sure",
    "i don't know if", "i don't know", "i'm just wondering", "just wondering", "thinking out loud", "i hadn't thought",
    "maybe", "perhaps", "probably", "hmm", "hm", "huh", "not sure", "let me think", "let me see", "let's see", "lets see",
    "what if", "kind of", "sort of", "we'll see", "eh", "dunno", "i dunno", "talking to myself", "not talking to you",
    "wasn't talking to you", "don't mind me", "ignore me",
  ],
  /** A statement that says how a thing should be is an order, however it is hedged: "I think that should be centered". */
  prescribe: ["should be", "needs to be", "need to be", "has to be", "have to be", "ought to be"],
  /** Approval that turns round in the same breath is not approval: "yeah no", "okay not now". */
  turn: ["no", "not", "don't", "nope", "nah", "never", "but", "isn't", "wasn't"],
  /** Noises of approval and continuers. */
  approve: [
    "mm-hm", "mm hm", "mm-hmm", "mm hmm", "mhm", "mhmm", "mmhmm", "mm", "uh-huh", "uh huh", "yeah", "yep", "yes", "yup", "ok", "okay", "right", "sure",
    "nice", "cool", "great", "good", "perfect", "lovely", "love it", "love that", "looks good", "looks great",
    "that looks good", "that's good", "that's great", "that's nice", "that's perfect", "that's better", "much better",
    "thanks", "thank you", "wow", "oh", "ooh", "ah", "i see", "got it", "exactly", "awesome", "neat", "sweet", "fine",
    "alright", "all right", "there we go", "there you go", "that works", "that's it", "good job", "well done", "beautiful",
    "oh nice", "oh cool", "very nice", "so far so good", "that's exactly what i wanted", "exactly what i wanted",
    "i like that", "i like it", "not bad", "not bad at all",
  ],
  /** How a question opens. */
  ask: [
    "why", "why'd", "what", "what's", "how", "how's", "which", "where", "where's", "when", "who", "who's", "is", "are", "was",
    "did", "does", "do", "can", "could", "will", "would", "should",
  ],
  /** After "do", these make it a question: "do you…". Without one it is an order: "do the same for the next one". */
  subject: ["you", "we", "i", "they"],
  /** Questions that ask for a change: "can you make it blue". */
  modal: ["can", "could", "would", "will"],
  /** Words that point at the canvas: with them, a question is about the work. */
  point: ["this", "that", "these", "those", "it", "it's", "that's", "here", "there", "one"],
  /** The names she answers to. */
  names: ["mira"],
  /** Words a remark opens with that carry nothing. */
  particle: ["so", "well", "okay", "ok", "and", "but", "oh", "yeah", "right", "like", "um", "uh", "now", "then", "please", "alright", "actually", "also", "no", "hey", "sorry"],
  /** In her own words, how a clause opens when she is going back to the work. */
  herBackOpens: [
    "back to", "picking", "pick up where", "jumping back", "let me pick", "let me get back", "getting back", "resuming",
    "continuing", "carrying on", "on it", "right back to",
  ],
  /** Her promises to go back to it, wherever in the clause they stand. */
  herBack: [
    "i'll continue", "i will continue", "i'll carry on", "i'll resume", "i'll keep going", "i'll go ahead", "i'll finish",
    "i'll pick it up", "i'll pick up", "i'll get back to", "back to it", "back to work", "picking it back up",
    "picking that back up", "pick up where i left off", "keep going here", "finishing up", "going on with", "jumping back in",
    "i'll keep at it", "i'll keep working", "i'll keep on",
    "and keep going", "and carry on", "and continue", "then keep going", "then carry on", "then continue",
  ],
  /** What she offers when she asks whether to go on: "shall I carry on?". */
  herOffer: ["carry on", "keep going", "continue", "go on", "go ahead", "pick it back up", "pick this back up", "pick that back up", "finish"],
  /** In her own words, how a clause opens when she is stopping. */
  herStopOpens: [
    "stopping", "stopped", "pausing", "paused", "cancelled", "canceled", "scrapping", "scrapped", "holding off", "holding here",
    "holding", "hands off", "okay stopping", "okay stopped", "okay paused", "okay pausing",
  ],
  /** Of those, the openings that say the work is over and not waiting: what she hands off as she says one is the stop itself. */
  herEnds: ["stopping", "stopped", "cancelling", "canceling", "cancelled", "canceled", "scrapping", "scrapped"],
  /** Her saying that she is stopping, wherever in the clause it stands. */
  herStop: [
    "i'll stop", "i will stop", "i've stopped", "i have stopped", "i'll pause", "i've paused", "i'll hold", "holding off",
    "hold off", "i'll wait", "on hold", "okay stopping", "okay stopped", "okay paused", "okay pausing",
    // Setting the work down.
    "set it aside", "set that aside", "put it aside", "put that aside", "i'm pausing", "i'm stopping", "i'll stay put",
    "i'll leave it there", "still stopped", "still paused", "still on hold", "staying paused", "stays paused",
  ],
  /**
   * Her waiting on the person, and giving them the canvas. In answer to a stop, a bid or a word being weighed it
   * says she has stopped; said to anything else it is a courtesy, and she is still at work.
   */
  herWaits: [
    "i'll be here", "i'll be right here", "take your time", "whenever you're ready", "just say when", "say the word",
    "until you say", "until you're ready", "until you are ready", "no rush", "no hurry",
    "it's yours", "it's all yours", "all yours", "over to you",
  ],
  /** In her own words, how a clause opens when she is asking the person something. */
  herAsks: [
    "what", "what's", "why", "how", "how's", "which", "where", "who", "is", "are", "am", "was", "do", "did", "does", "should",
    "shall", "would", "want", "anything", "something",
  ],
  /** In her own words, how a clause opens when she turns to the person and invites them to speak. */
  herAttends: [
    "go ahead", "go on", "i'm listening", "i'm all ears", "all ears", "i'm here", "eyes on you", "tell me", "what's on your mind",
    "what's up", "what is it", "fire away", "shoot",
  ],
  /** In her own words: she is leaving things as they are. Said about held work, it is not a go-ahead. */
  herStay: [
    "i'll leave it", "i'll leave that", "i have left", "i've left", "leaving it", "stays as it is", "stay as they are",
    "as it is", "where it is", "will be here when", "i won't touch", "leave that alone",
  ],
});

const NUMBER = /^[0-9]/;
/**
 * The whole work thrown out, in the words people use for it: "scrap everything", "bin the lot", "throw it all
 * away". Only where nothing follows, or a word that leads into what is wanted instead: "delete everything in
 * column B" is a change.
 */
const TOSSED = new RegExp(
  " (?:scrap|bin|ditch|trash|toss|chuck|forget|drop|throw|get rid of) (?:it all|everything|all of it|all of that|all of this|the lot|the whole lot|the whole thing)(?: out| away)?" +
    "(?= (?:(?:and|but|then|just|instead|please|now|okay|ok|let's|lets) |$))",
);
/** Every word of the fillers: what may stand between a stop word and the end of its sentence. */
const FILLERS = new Set(LEXICON.filler.flatMap((filler) => filler.split(" ")));
/** A remark is this many words before it can be read as talk meant for her beside the work. */
const ENOUGH = 4;
/** With no punctuation to end it, a "while you…" clause runs at most this many words past its verb. */
const BESIDE = 3;

/**
 * A remark's words: lower case, without punctuation.
 *
 * @param {string} text
 * @returns {string[]}
 */
export function wordsOf(text) {
  return String(text ?? "")
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[^a-z0-9'\- ]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function has(line, phrases) {
  return phrases.some((phrase) => line.includes(` ${phrase} `));
}

/** A padded line without the phrases of a list: the longest are taken out first. */
function without(line, phrases) {
  let rest = line;
  for (const phrase of [...phrases].sort((a, b) => b.length - a.length)) {
    // One at a time: said twice running ("enough, enough"), the two share the space between them.
    while (rest.includes(` ${phrase} `)) rest = rest.replace(` ${phrase} `, " ");
  }
  return rest;
}

/** A padded line without the words of a list that it opens with. */
function past(line, phrases) {
  let rest = line;
  for (let stripped = true; stripped; ) {
    stripped = false;
    for (const phrase of phrases) {
      if (rest.startsWith(` ${phrase} `)) {
        rest = rest.slice(phrase.length + 1);
        stripped = true;
      }
    }
  }
  return rest;
}

/**
 * Is a phrase, where it stands in a padded line, said to her? Not when a word before it turns it round
 * ("don't stop"), when it is a thing on the canvas ("a cancel button", "the wait time"), or when it is
 * about someone or something else ("I'll wait", "the music should stop").
 *
 * @returns {"meant" | "refused" | "other"}
 */
function standing(line, at, phrase) {
  const before = line.slice(0, at);
  const after = line.slice(at + phrase.length).trim().split(" ")[0] ?? "";
  if (LEXICON.refuse.some((word) => before.endsWith(` ${word} `))) return "refused";
  if (LEXICON.article.some((word) => before.endsWith(` ${word} `)) || LEXICON.thing.includes(after)) return "other";
  if (LEXICON.theirs.some((word) => before.endsWith(` ${word} `))) return "other";
  // "You should stop" and "we should stop" are said to her; "the video should stop at ten seconds" is not.
  if (before.endsWith(" should ") && !before.endsWith(" you should ") && !before.endsWith(" we should ")) return "other";
  // "Hold on to that thought.", "stop me if this is silly", "stop by my desk".
  if (phrase === "hold on" && after === "to") return "other";
  if (phrase === "stop" && (after === "me" || after === "by")) return "other";
  // "Abort should be the label on the red button": the word is what the sentence is about.
  if ((LEXICON.verbs.includes(phrase) || phrase === "abort") && ["should", "needs", "must", "ought"].includes(after)) return "other";
  // "Add the totals and then stop": a stop that is part of the plan, not a stop now.
  if (before.endsWith(" then ")) return "other";
  // "Nobody told you to stop", "is it supposed to pause there", "I need to stop drinking so much coffee".
  if (before.endsWith(" to ") && !LEXICON.bidden.some((words) => before.endsWith(` ${words} `))) return "other";
  // "You can start again": the work may begin again.
  if ((phrase === "start again" || phrase === "start over") && before.endsWith(" can ")) return "other";
  return "meant";
}

/**
 * Where the phrases of a list stand in a padded line: the one that is meant and ends last, and whether one
 * was refused.
 *
 * @returns {{end: number, phrase: string, refused: boolean, other: boolean}} `end` is a count of characters, -1 when
 *   none is meant; `other`: one stood for a thing on the canvas, or for someone else's stopping
 */
function lastMeant(line, phrases) {
  const found = { end: -1, phrase: "", refused: false, other: false };
  for (const phrase of phrases) {
    for (let at = line.indexOf(` ${phrase} `); at >= 0; at = line.indexOf(` ${phrase} `, at + 1)) {
      const how = standing(line, at + 1, phrase);
      if (how === "refused") found.refused = true;
      if (how === "other") found.other = true;
      if (how !== "meant") continue;
      const end = at + phrase.length + 1;
      // Of two phrases that end at one place, the longer is the one that was said: "stop that", not "stop".
      if (end > found.end || (end === found.end && phrase.length > found.phrase.length)) {
        found.end = end;
        found.phrase = phrase;
      }
    }
  }
  return found;
}

/**
 * Does a padded line tell her to go on, and is a go-ahead in it refused ("don't continue")?
 *
 * @returns {{found: boolean, refused: boolean}}
 */
function goAhead(line) {
  const plain = lastMeant(line, LEXICON.resume);
  const told = { found: plain.end >= 0, refused: plain.refused };
  let tail = line;
  for (let stripped = true; stripped; ) {
    stripped = false;
    for (const word of LEXICON.trail) {
      if (tail.endsWith(` ${word} `) && tail.trim() !== word) {
        tail = tail.slice(0, tail.length - word.length - 1);
        stripped = true;
      }
    }
  }
  for (const phrase of LEXICON.consent) {
    if (!tail.endsWith(` ${phrase} `)) continue;
    const how = standing(tail, tail.length - phrase.length - 1, phrase);
    if (how === "meant") told.found = true;
    if (how === "refused") told.refused = true;
  }
  return told;
}

/**
 * Does a remark call for her in words that address her? A moment of her time and a word for her ("I need you one
 * moment", "come back to me a second"); needing or wanting her ("I need your eyes on something"); asking leave
 * to ask her ("can I ask you a real thing").
 *
 * @param {string} line the remark's words, padded
 * @param {string[]} said its words without fillers
 */
function calls(line, said) {
  for (const phrase of LEXICON.spare) {
    const at = line.indexOf(` ${phrase} `);
    if (at < 0) continue;
    // "A second ago", "for a second there", "in a minute" are about time, not about her.
    const after = line.slice(at + phrase.length + 2).split(" ")[0];
    if (after === "ago" || after === "there" || line.slice(0, at).endsWith(" in")) continue;
    if (has(line, LEXICON.address)) return true;
  }
  if (/ (?:need|want|get|have|borrow) (?:you(?! to)|your) /.test(line)) return true;
  return / (?:can|may|could) i ask you (?!to )/.test(line);
}

/** "Not the slides.", "it's not a spreadsheet thing": the person says what follows is not about the canvas. */
function elsewhere(text) {
  const canvas = LEXICON.canvas.join("|");
  return new RegExp(`\\bnot (?:a |the |about the |for the |about |for )?(?:${canvas})(?: thing| stuff)?\\s*(?:[.?!]|$)`, "i").test(text);
}

/** How many of a remark's words change the work: the list's words, and numbers. */
function steering(words) {
  let count = 0;
  for (const word of words) if (NUMBER.test(word) || LEXICON.steer.includes(word)) count += 1;
  return count;
}

const wordsIn = (line) => line.trim().split(" ").filter(Boolean);

/** Do these words open a question? "Do the same for the next one" is an order; "do you…" asks. */
function asks(words) {
  if (!LEXICON.ask.includes(words[0])) return false;
  return words[0] !== "do" || LEXICON.subject.includes(words[1] ?? "");
}

/**
 * Reads a remark made while the persona is working, or while the work is held.
 *
 * @param {string} text the recognized words so far
 * @returns {Remark}
 */
export function readRemark(text) {
  let words = wordsOf(text);
  let named = false;
  if (LEXICON.names.includes(words[0])) {
    named = true;
    words = words.slice(1);
  }
  if (words.length > 1 && LEXICON.names.includes(words[words.length - 1])) {
    named = true;
    words = words.slice(0, -1);
  }
  const count = words.length;
  const none = { kind: "none", hard: false, named, shift: false, abandon: false, leave: false, away: false, mine: false, fond: false, open: false, bare: false, unsure: false, work: false, agrees: false, closed: false, words: 0 };
  if (!count) return /** @type {Remark} */ (none);

  // What says the work may go on is set aside before anything is looked for: "don't stop, but…", and the
  // clause a "while you…" opens, up to where it ends or, unpunctuated, a few words on.
  const whole = ` ${words.join(" ")} `;
  let line = whole;
  let aside = false;
  /** The remark says somewhere that the work may go on, wherever in it that stands. */
  let running = false;
  for (const phrase of [...LEXICON.aside].sort((a, b) => b.length - a.length)) {
    for (let at = line.indexOf(` ${phrase} `); at >= 0; at = line.indexOf(` ${phrase} `)) {
      const before = line.slice(0, at).trim();
      const after = line.slice(at + phrase.length + 1).trim();
      running = true;
      line = `${line.slice(0, at)} ${after} `.replace(/ +/g, " ");
      // It leads into something said to her, or is all the remark says. Closing a remark about something else
      // ("I'll answer some emails while you do that"), it asks nothing of her.
      if (after || !before) aside = true;
    }
  }
  for (const mark of LEXICON.beside) {
    const at = line.indexOf(` ${mark} `);
    if (at < 0) continue;
    const rest = wordsIn(line.slice(at + 1));
    const opens = wordsOf(mark).length;
    // Where the clause is punctuated it ends there. Where it is not, it runs past its verb to the first word
    // that opens what the person wants: a question, an order, "I…".
    const spoken = new RegExp(`\\b${mark}\\b[^,.;?!]*`, "i").exec(String(text));
    const punctuated = spoken && /[,.;?!]/.test(String(text).charAt(spoken.index + spoken[0].length));
    let length = punctuated ? wordsOf(spoken[0]).length : Math.min(rest.length, opens + 1);
    if (!punctuated) {
      while (length < rest.length && length < opens + BESIDE + 1 && !LEXICON.ask.includes(rest[length]) && !LEXICON.edit.includes(rest[length]) && !LEXICON.clause.includes(rest[length])) length += 1;
    }
    // "I'm going to answer some emails while you do that": the clause closes the remark, and asks nothing of her.
    if (length >= rest.length) continue;
    line = `${line.slice(0, at)} ${rest.slice(length).join(" ")} `.replace(/ +/g, " ");
    aside = true;
  }
  line = line.replace(TOSSED, " scrap the whole thing");
  const shift = has(line, LEXICON.shift);
  // Giving the work up. Not when what is given up is named as a part or a piece of it ("cancel that last
  // column", "forget that last change"), or wished back as it was ("cancel that, it was better before"). After
  // words that throw the work out, what follows may instead be what is wanted in its place ("scrap that, make
  // it a table", "start over with a blank sheet"): then all of it is given up, whatever that goes on to name.
  const gives = lastMeant(line, LEXICON.abandon);
  const follow = gives.end >= 0 ? wordsIn(line.slice(gives.end)) : [];
  let led = 0;
  while (led < follow.length && LEXICON.leads.includes(follow[led])) led += 1;
  const wanted = follow[led] ?? "";
  const thrown = /^(?:scrap|bin|throw|start|get rid) /.test(`${gives.phrase} `);
  const replaced = thrown && follow.length > 0 && (LEXICON.edit.includes(wanted) || LEXICON.wish.includes(wanted) || (gives.phrase.startsWith("start") && wanted === "with"));
  // "The whole thing", "all of it": nothing is singled out. "The whole first slide" is one thing.
  const all = (gives.phrase.endsWith(" whole") || ["whole", "everything", "all"].includes(follow[0] ?? "")) && !follow.slice(0, 3).some((word) => LEXICON.ordinal.includes(word));
  // "That thing in the corner" is one thing; "this thing", with nothing after it, is the work.
  const pointed =
    !all &&
    follow.slice(0, 4).some((word, i) => LEXICON.parts.includes(word) || LEXICON.piece.includes(word) || LEXICON.ordinal.includes(word) || (word === "thing" && i < follow.length - 1));
  const part = gives.end >= 0 && !replaced && (pointed || has(` ${follow.join(" ")} `, LEXICON.undoing));
  const abandon = gives.end >= 0 && !part;
  /** @returns {Remark} */
  let work = false;
  let closed = false;
  const agrees = LEXICON.approve.includes(words[0]) && !words.some((word) => LEXICON.turn.includes(word));
  const remark = (kind, hard = false, open = false) => ({ kind, hard, named, shift, abandon, leave: false, away: false, mine: false, fond: false, open, bare: false, unsure: false, work, agrees, closed, words: count });
  // An aside with nothing after it is a go-ahead: "no need to stop", "you can keep going now".
  if (!line.trim() || (aside && !without(line, [...LEXICON.particle, ...LEXICON.trail]).trim())) return remark("resume");
  // More time, asked for while the work waits or runs: "one more minute", "give me a bit longer", "not yet".
  if (
    / (?:more|another) (?:minute|minutes|min|mins|second|seconds|sec|secs|moment|moments) /.test(line) || / (?:bit|little|while|much) longer /.test(line) ||
    has(line, LEXICON.linger)
  ) {
    // With a stop word beside it ("hold on, not yet"), or as an order to do nothing, it leaves no doubt.
    return remark("stop", has(line, LEXICON.still) || lastMeant(line, [...LEXICON.hardStop, ...LEXICON.softStop]).end >= 0);
  }

  // A stop word, and what follows the last of them: nothing yet, a correction, or more talk.
  const cue = lastMeant(line, [...LEXICON.hardStop, ...LEXICON.softStop]);
  // A length of time is a stop word where the remark opens with it.
  const start = past(line, LEXICON.particle);
  for (const moment of LEXICON.moment) {
    if (!start.startsWith(` ${moment} `)) continue;
    const end = line.length - start.length + moment.length + 1;
    if (end > cue.end) {
      cue.end = end;
      cue.phrase = moment;
    }
  }
  // "Leave the sheet alone", "leave the code for a sec": whatever is named, it is to be left.
  const alone = / leave (?:the |my |this |that |those |these )?[a-z0-9'-]+ (alone|for a sec|for a second|for a minute|for a moment|for a bit|a sec|a second|a minute) /.exec(line);
  let cueAt = cue.end - cue.phrase.length;
  if (alone && alone.index + alone[0].length - 1 >= cue.end) {
    cue.end = alone.index + alone[0].length - 1;
    cue.phrase = "leave it alone";
    cueAt = alone.index + 1;
  }
  if (cue.end >= 0) {
    const before = line.slice(0, cueAt);
    // A change that follows a stop word gives up the work under way only when the words give up all of it.
    const change = () => ({ ...remark("steer"), abandon: abandon && LEXICON.entire.includes(gives.phrase) });
    let rest = past(` ${line.slice(cue.end).trim()} `, LEXICON.filler);
    // Does the stop word end its sentence, as it was heard? Then it is whole, whatever sentence comes next.
    const heard = String(text).replace(/[‘’]/g, "'");
    const key = alone && cue.phrase === "leave it alone" ? alone[1] : cue.phrase;
    const where = heard.toLowerCase().lastIndexOf(key);
    const tail = where < 0 ? "" : heard.slice(where + key.length);
    for (const token of tail.match(/[A-Za-z0-9'-]+|[.!?]/g) ?? []) {
      if (/[.!?]/.test(token)) closed = true;
      if (closed || !FILLERS.has(token.toLowerCase())) break;
    }
    // "Give me a minute, would you?": a tag that ends the sentence makes the stop a request, and whole.
    const tag = LEXICON.tag.find((each) => rest.startsWith(` ${each} `));
    const tagged = tag !== undefined && new RegExp(`^[\\s,]*${tag}\\s*[.!?]`, "i").test(tail);
    if (tagged) {
      rest = rest.slice(tag.length + 1);
      closed = true;
    }
    // A request made of her leaves no doubt: "could you give me a minute", "can you hold on".
    const requested = tagged || LEXICON.modal.some((word) => before.endsWith(` ${word} you `) || before.endsWith(` ${word} you just `));
    const hard = LEXICON.hardStop.includes(cue.phrase) || requested;
    const after = wordsIn(rest);
    // "Could you give me a minute?", "can you leave the code for a sec?": asked of her, and whole.
    if (!after.length && requested && !LEXICON.verbs.includes(cue.phrase)) return remark("stop", true);
    // "Pencils down for a sec", "leave the sheet alone for a minute": a plain stop, and a moment asked for with it.
    if (!after.length && LEXICON.hardStop.includes(cue.phrase) && LEXICON.spare.some((phrase) => ` ${line.slice(cue.end).trim()} `.includes(` ${phrase} `))) {
      return remark("stop", true);
    }
    if (!after.length) return { ...remark("stop?", hard), bare: true };
    // What follows the stop word asks for something on the canvas: "hold on, I'd rather have it by region".
    work = steering(after) > 0 || has(rest, LEXICON.correct) || after.includes("rather") || (after.some((word) => LEXICON.edit.includes(word)) && after.some((word) => LEXICON.point.includes(word)));
    // "Cancel that last column", "scrap that second chart": the words that would give the work up name a part
    // of it. That part is what goes: a change, and nothing is stopped.
    if (part && cue.phrase === gives.phrase) return change();
    // "Scrap that and give me a timeline by month": thrown out and replaced in one breath. The work changes,
    // and what was under way is given up.
    if (replaced && cue.phrase === gives.phrase) return change();
    // "Stop it, you two": said to others in the room.
    if (cue.phrase.split(" ").length <= 3 && after[0] === "you" && ["two", "three", "guys", "both", "lot"].includes(after[1] ?? "")) return remark("chat");
    // "Let's not talk about last quarter", "that's enough about my weekend": the talk is what ends, not the work.
    if (cue.phrase.endsWith(" not") && ["talk", "get", "go", "dwell", "worry", "think", "argue", "discuss", "bring"].includes(after[0])) return remark("chat");
    if (cue.phrase.includes("enough") && after[0] === "about") return remark("chat");
    // "Stop it, Biscuit": said to someone else in the room.
    const called = where < 0 ? null : /^,\s*([A-Z][a-z']+)\b/.exec(heard.slice(where + key.length));
    if (called && !LEXICON.names.includes(called[1].toLowerCase()) && !LEXICON.plain.includes(called[1].toLowerCase())) return remark("chat");
    // "Oh, stop it, that looks amazing", "that'll do nicely": praise.
    if ((cue.phrase === "stop it" || cue.phrase === "that'll do" || cue.phrase === "that will do") && after.some((word) => LEXICON.praise.includes(word) || word === "nicely" || word === "fine")) {
      return remark("approve");
    }
    // "Part of me wants to rip it all up and start again, but, eh": giving the work up, as a thought.
    if (LEXICON.abandon.includes(cue.phrase) && LEXICON.muse.some((phrase) => line.endsWith(` ${phrase} `))) return remark("muse");
    if (has(rest, LEXICON.mine)) return { ...remark("stop", true), mine: true };
    if (has(rest, LEXICON.bid) || has(rest, LEXICON.leave)) return remark("stop", true);
    // "I wasn't asking you to make anything": what follows is what was not asked for.
    if (cue.phrase.endsWith(" to")) return remark("stop", true);
    // "Wait, before you fill in pricing…": stop before going on.
    if (rest.startsWith(" before you ")) return remark("stop", true);
    // "Hands off the totals for a minute", "pencils down for a sec": a moment asked for with it leaves no doubt.
    if (LEXICON.spare.some((phrase) => rest.includes(` ${phrase} `))) return remark("stop", true);
    // "Let's not do this": the work itself is what is refused.
    if (cue.phrase.endsWith(" not") && after[0] === "do" && LEXICON.point.includes(after[1] ?? "")) return remark("stop", true);
    if (goAhead(rest).found) return remark("resume");
    // "Stop at June", "pause the video", "stop it from repeating": a place to stop at, or a change to the canvas.
    if (cue.phrase === "stop" && after[0].length > 4 && after[0].endsWith("ing")) {
      // "You can stop apologizing": how she talks, not her work.
      if (LEXICON.manner.includes(after[0])) return remark("chat");
      // "Stop rounding the numbers": a rule for the work. "Stop working", "stop doing that" are stops.
      if (after.length >= 2 && !["working", "doing", "going"].includes(after[0]) && !LEXICON.point.includes(after[1]) && !LEXICON.whole.includes(after[1])) return change();
    }
    // "That'll do for the header, now the footer": that part is done, and the work goes on.
    if (["that'll do", "that will do", "that's plenty", "that's enough"].includes(cue.phrase) && after[0] === "for" && steering(after.slice(1, 4)) > 0) return change();
    // "Stop it wrapping onto two lines": a rule for the work.
    if (["stop it", "stop that", "stop this"].includes(cue.phrase) && after[0].length > 4 && after[0].endsWith("ing") && !["working", "doing", "going"].includes(after[0])) return change();
    if (LEXICON.verbs.includes(cue.phrase) || cue.phrase === "stop it") {
      if (LEXICON.stopAt.includes(after[0]) || after.includes("from")) return change();
      if (after.slice(0, 3).some((word) => LEXICON.plays.includes(word))) return change();
      // "Freeze the top row so it stays put": the verb has something on the canvas as its object.
      if (LEXICON.verbs.includes(cue.phrase) && LEXICON.determiner.includes(after[0]) && after.length >= 2 && !LEXICON.whole.includes(after[1])) return change();
    }
    if (asks(after)) {
      // "Hold on, can we…": a question that has only just opened may yet be a bid ("…talk about the budget").
      if (!hard && after.length <= 2) return remark("stop?", false, true);
      // "Wait, can you make the bars thicker": steering in a question's clothes.
      if (!hard && LEXICON.modal.includes(after[0]) && after[1] !== "i" && steering(after) > 0) return change();
      // "Stop. Why are there more invoices than payments?": stop, and answer me. After a softer word it is
      // only a question: "wait, is that column fully loaded?"
      if (hard) return remark("stop", true);
      return remark(steering(after) > 0 || after.some((word) => LEXICON.point.includes(word)) ? "ask" : "chat");
    }
    // "Wait, make that 12", "no stop, not that one": a correction to the work.
    if (LEXICON.edit.includes(after[0]) || has(rest, LEXICON.correct) || after.some((word) => NUMBER.test(word)) || steering(after) >= 2) {
      return change();
    }
    // Words after the stop that change nothing: one or two may be the start of a correction; more is a stop.
    // Said to her by name, it leaves no doubt whom it was for: "hang on, Mira, bear with me".
    const hers = hard || LEXICON.names.some((name) => line.includes(` ${name} `));
    // "Wait, no, I liked it", "no wait, it was fine": after a soft word, words that speak well of how it was.
    const fond = !hard && after.some((word) => LEXICON.praise.includes(word) || ["liked", "loved", "fine", "right", "okay", "ok"].includes(word));
    if (after.length > 2) return { ...remark("stop", hers), unsure: !closed, fond };
    return { ...remark("stop?", hers, LEXICON.opening.includes(after[0])), fond };
  }

  const said = wordsIn(without(line, LEXICON.filler.filter((filler) => filler.includes(" "))));
  const steer = steering(said);
  const pointing = said.some((word) => LEXICON.point.includes(word));
  const opening = past(line, LEXICON.particle);
  const lead = wordsIn(opening);
  const asking = asks(lead);

  // A stop word that was refused and little else: "please don't stop", "no no, don't stop on my account".
  if (cue.refused && count <= 8 && steer === 0) return remark("resume");
  // "Enough, enough.": nothing but the word.
  if (line.includes(" enough ") && !without(without(line, ["enough"]), LEXICON.particle).trim()) return { ...remark("stop?", true), bare: true };
  // A go-ahead that was refused is a stop, unless the remark goes on to say what to do instead.
  const going = goAhead(line);
  if (going.refused && !going.found && steer < 2 && !has(line, LEXICON.correct)) return remark("stop");

  // "I'll do that one myself", "leave that one to me", "I'll do the formulas myself": the canvas is wanted,
  // and her hands off it.
  if (has(line, LEXICON.mine) || / i'll do (?:[a-z0-9'-]+ ){1,3}myself /.test(line)) return { ...remark("bid"), mine: true };
  // Taking back what was just asked for is about the work, and stops nothing.
  if (has(line, LEXICON.retract)) return remark("steer");

  // A bid, or talk, that says the work may go on asks for her attention and not her hands.
  if (has(line, LEXICON.leave)) return { ...remark("bid"), leave: true };
  // "That's my oven, I've got to get that": she turns to see the person off, and the work runs on. Told to carry
  // on, she does, and the stage stays with the work.
  if (has(line, LEXICON.away) && !going.found && !aside && !has(whole, LEXICON.leaveTo)) return { ...remark("side"), away: true };
  const opinion = has(line, LEXICON.opinion);
  // "I'd like to go over the plan with you": something the person wants to do with her, and no change asked for.
  const together = line.includes(" with you ") && LEXICON.clause.includes(lead[0]) && steer === 0;
  // "Can I run an idea by you", "let me run this past you".
  const sounding = / run (?:[a-z0-9'-]+ ){1,3}(?:by|past) you /.test(line);
  const bids = has(line, LEXICON.bid) || sounding || (named && opinion) || together || LEXICON.hail.some((phrase) => opening.startsWith(` ${phrase} `));
  if (bids) {
    // "When you're done, I want to talk about churn": for later. What else the remark says is read as usual.
    if (has(line, LEXICON.later)) return remark(steer > 0 ? "steer" : "muse");
    // "Don't stop, I just want to run something past you", "keep going, can I ask you something": the work is
    // told to go on before she is asked for.
    // "Quick question for you while you work": so is one that says it after.
    const onward = running || cue.refused || LEXICON.resume.some((phrase) => opening.startsWith(` ${phrase} `));
    return remark(aside || onward ? "side" : "bid");
  }
  // Asked what she thinks, with no change asked for: she turns to answer, and the work runs on behind the talk.
  const order = (LEXICON.edit.includes(lead[0]) && !asking) || (LEXICON.modal.includes(lead[0]) && lead[1] !== "i" && steer > 0);
  if (opinion && !order) return remark("side");
  // A call for her, in words that address her and ask for no change: "I need you one moment", "eyes up here a
  // second", "can I ask you a real thing", "not the slides." She turns to the person and the work runs on;
  // whether it stops is hers to say.
  if (!order && ((steer === 0 && calls(line, said)) || elsewhere(String(text)))) return remark("side");
  // "Be honest, is this any good?" asks her; "I'll be honest, I'm exhausted" does not.
  if (!order && (has(line, LEXICON.attend) || opening.startsWith(" be honest "))) return remark("side");
  // A go-ahead: in a long remark, only where the remark ends on it ("okay, you can go back to it"), and never
  // in a question, whatever go-ahead its words spell ("why did you do that").
  const closes = [...LEXICON.resume, ...LEXICON.consent].some((phrase) => line.endsWith(` ${phrase} `));
  if (going.found && (wordsIn(line).length <= 6 || closes) && (!asking || line.includes(" where were we "))) return remark("resume");

  // Approval is short and made of nothing else.
  if (count <= 5 && !without(line, LEXICON.approve).trim()) return remark("approve");
  // "No, no, that's perfect", "oh, that's so much better": praise, and nothing asked.
  if (
    count <= 8 && steer <= 1 && !asking && !String(text).trim().endsWith("?") && said.some((word) => LEXICON.praise.includes(word)) &&
    !has(line, LEXICON.muse) && !has(line, LEXICON.correct)
  ) {
    return remark("approve");
  }
  // "Yeah, same": three words or fewer that open with approval, change nothing, ask nothing and take nothing back.
  if (
    count <= 3 && LEXICON.approve.includes(words[0]) && steer === 0 && !LEXICON.ask.includes(words[1] ?? "") &&
    !words.some((word) => LEXICON.turn.includes(word)) && !has(line, LEXICON.muse)
  ) {
    return remark("approve");
  }

  // "Let me finish reading first": something the person will do themselves.
  if (lead[0] === "let" && lead[1] === "me") return remark("muse");
  // Thinking aloud: hedges, and no request. Checked before questions: "hmm, is that right? I guess so" asks no one.
  const hedges = LEXICON.muse.reduce((sum, phrase) => sum + (line.split(` ${phrase} `).length - 1), 0);
  if (hedges > 0 && !without(without(line, LEXICON.muse), LEXICON.particle).trim()) return remark("muse");
  const opensMusing = LEXICON.muse.some((phrase) => opening.startsWith(` ${phrase} `));
  const endsMusing = LEXICON.muse.some((phrase) => line.endsWith(` ${phrase} `));
  // A hedge and then an order is still an order: "maybe make the header blue", "I think that should be centered".
  const orders = LEXICON.edit.includes(wordsIn(past(opening, LEXICON.muse))[0]) || has(line, LEXICON.prescribe);
  if ((hedges >= 2 || opensMusing || endsMusing) && !orders) return remark("muse");

  // A question is known by how it opens, once the particles before it are set aside: "okay, um, can you add…".
  if (asking) {
    // "Can you make it blue" is steering in a question's clothes; "why that colour?" is about the work.
    if (steer > 0 && LEXICON.modal.includes(lead[0]) && lead[1] !== "i") return remark("steer");
    // Beside the work, a question that has taken shape and asks for no change is for her: "…can I pick your brain?"
    if (aside && steer === 0 && lead.length >= ENOUGH) return remark("side");
    return remark(steer > 0 || pointing ? "ask" : "chat");
  }
  // A remark that opens with the verb of an edit changes the work: "now do the same for the second table".
  if (LEXICON.edit.includes(lead[0])) return remark("steer");
  if (has(line, LEXICON.correct)) return remark("steer");
  // What ends on a question mark asks, whatever words of the canvas it has: "the first slide?"
  if (String(text).trim().endsWith("?")) return remark(steer > 0 || pointing ? "ask" : "chat");
  // A stop word that stood for a thing on the canvas: "the music should stop when the slide ends".
  if (cue.other && (steer > 0 || said.some((word) => LEXICON.plays.includes(word)))) return remark("steer");
  if (steer >= 2 || steer / said.length >= 0.2 || (steer >= 1 && pointing)) return remark("steer");
  // Talk beside the work is for her when it is put to her: "keep working, I just want to pick your brain".
  // "You don't need to stop every time I talk" asks nothing of her.
  return remark(aside && said.some((word) => LEXICON.put.includes(word)) ? "side" : "chat");
}

/**
 * @typedef {object} Reply what the persona's own words say about the work
 * @property {boolean} back she is going back to it ("picking it back up"); never her inviting the person to speak ("go ahead")
 * @property {boolean} returns she is going back to the work that was under way ("back to it"), in words that are
 *   not those of taking something on ("on it", "I'll add the totals")
 * @property {boolean} offers she asks whether to go on ("shall I carry on?")
 * @property {boolean} stop she is stopping ("okay, paused"), or waiting on the person ("no rush")
 * @property {boolean} halts she says outright that she is stopping: a clause of hers opens with it ("okay, paused")
 * @property {boolean} ends she says the work is over, not waiting: "okay, stopping", "stopped", "scrapped"
 * @property {boolean} courtesy her only word of stopping is one of waiting on the person ("no rush", "all yours")
 * @property {boolean} stay she is leaving things as they are ("leaving it where it is")
 * @property {boolean} attends she turns to the person and invites them to speak ("go ahead, I'm listening")
 * @property {boolean} asks her reply ends on a question: she is waiting on the person
 * @property {boolean} asking one of her clauses opens as a question does: known before the reply has ended
 */

/**
 * Reads one of the persona's replies.
 *
 * @param {string} text her words so far in the reply
 * @returns {Reply}
 */
export function readReply(text) {
  const raw = String(text ?? "").trim();
  const line = ` ${wordsOf(raw).join(" ")} `;
  // Her words are read a clause at a time: what a clause opens with says what she is doing.
  const clauses = raw.split(/[.!?;,:\u2014]+/).map((clause) => ` ${wordsOf(clause).join(" ")} `).filter((clause) => clause.trim());
  const opens = (phrases) => clauses.some((clause) => phrases.some((phrase) => clause.startsWith(` ${phrase} `) || clause.startsWith(` okay ${phrase} `) || clause.startsWith(` sure ${phrase} `)));
  const asks = raw.endsWith("?");
  // "I won't go back to it until you say": a going-back that is refused, a word or two before it, is a wait.
  const back = lastMeant(line, LEXICON.herBack);
  const before = back.end < 0 ? [] : wordsIn(line.slice(0, back.end - back.phrase.length)).slice(-3);
  if (before.some((word) => LEXICON.refuse.includes(word))) back.refused = true;
  // "I'll get back to the table when you're ready": in the clause where she says it, it waits on the person.
  // "I'll add the totals next": saying what she will do on the canvas is her going back to it.
  const will = clauses.some((clause) => {
    const said = wordsIn(past(clause, ["okay", "sure", "great", "right", "good", "and", "then", "so"]));
    const verb = said[0] === "i'll" ? 1 : said[0] === "let" && said[1] === "me" ? 2 : -1;
    // The verb of an edit, and something on the canvas after it: "I'll keep out of your way" is neither.
    return verb > 0 && LEXICON.edit.includes(said[verb] ?? "") && steering(said.slice(verb + 1)) > 0 && !said.some((word) => LEXICON.pending.includes(word));
  });
  const going = clauses.filter((clause) => [...LEXICON.herBackOpens, ...LEXICON.herBack].some((phrase) => clause.includes(` ${phrase} `)));
  const waits = going.length > 0 && going.every((clause) => wordsIn(clause).some((word) => LEXICON.pending.includes(word)));
  // "I've paused the animation on slide two" is something she did on the canvas, not her stopping.
  // Nor is her saying, in the same clause, that nothing is: "nothing's on hold".
  const says = (phrases) =>
    clauses.some((clause) =>
      phrases.some((phrase) => {
        const at = clause.indexOf(` ${phrase} `);
        if (at < 0) return false;
        if (wordsIn(clause.slice(0, at)).some((word) => ["nothing", "nothing's", "not", "isn't", "wasn't", "never"].includes(word))) return false;
        const next = wordsIn(clause.slice(at + phrase.length + 1)).slice(0, 3);
        return !next.includes("from") && !next.some((word) => LEXICON.plays.includes(word));
      }),
    );
  const halts = opens(LEXICON.herStopOpens);
  const stop = halts || says(LEXICON.herStop) || back.refused || waits;
  const patient = says(LEXICON.herWaits);
  return {
    back: !asks && !back.refused && !waits && (opens(LEXICON.herBackOpens) || back.end >= 0 || will),
    returns: !asks && !back.refused && !waits && (opens(LEXICON.herBackOpens.filter((phrase) => phrase !== "on it")) || back.end >= 0),
    offers: asks && has(line, LEXICON.herOffer),
    stop: stop || patient,
    halts,
    ends: opens(LEXICON.herEnds) || says(LEXICON.herEnds.map((word) => `i'm ${word}`)) || says(["i'll stop", "i will stop", "i've stopped", "i have stopped"]),
    courtesy: patient && !stop,
    stay: has(line, LEXICON.herStay),
    attends: opens(LEXICON.herAttends) && !has(line, ["i'll go ahead", "i'll go on"]),
    asks,
    asking: asks || opens(LEXICON.herAsks),
  };
}
