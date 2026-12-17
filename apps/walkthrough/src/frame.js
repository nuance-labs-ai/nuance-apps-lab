/**
 * The document a piece runs in.
 *
 * A page or a drawing the model wrote is shown in a sandboxed frame with no
 * origin of its own (`sandbox="allow-scripts"`), so its scripts cannot reach
 * this page, its session or its storage. The policy written into the
 * document also stops it calling out: no fetch, no forms, no frames, and
 * scripts and styles only inline or from the three library hosts the model
 * is told it may use.
 *
 * The frame is a document of its own, so the page's tokens do not reach it:
 * the few colours it needs are written here as the values those tokens have,
 * each with the token it stands for.
 *
 * What the frame cannot do itself, it tells the page with a message, and the
 * page acts on the one from the frame in front (`board/piece.js`):
 * - `{walkthrough: "link", href}`: a link to a web address was pressed. The
 *   page takes that as a request, not as a press: it opens the address only
 *   for a press of its own
 * - `{walkthrough: "drag"}`: a file is being dragged over the frame
 * - `{walkthrough: "drop"}`: a file was let go in the frame, and not taken
 *
 * A drawing also says how large it is, whichever frame is in front:
 * - `{walkthrough: "size", own, drawn, left, top}`: the drawing's own width
 *   (one unit of it to a px), the width it stands at in the frame, and where
 *   its top left corner stands, as parts of the frame's width and height
 *
 * and, while the keyboard is inside it, the keys that change its size, which
 * its pane cannot hear there:
 * - `{walkthrough: "zoom", way}`: Cmd or Ctrl with = or + (`1`), with −
 *   (`-1`) or with 0 (`0`) was pressed
 *
 * A drawing's frame takes no pointer: the page draws it larger and moves it
 * for the person, and tells the frame of a press, which the frame's document
 * hears from its parent alone:
 * - `{walkthrough: "press", x, y}`: a press at that point of the frame, as
 *   parts of its width and height. What is there is pressed
 */

const LIBRARIES = "https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://unpkg.com";

export const POLICY = [
  "default-src 'none'",
  `script-src 'unsafe-inline' ${LIBRARIES}`,
  `style-src 'unsafe-inline' ${LIBRARIES} https://fonts.googleapis.com`,
  `font-src data: ${LIBRARIES} https://fonts.gstatic.com`,
  "img-src data: blob: https:",
  "media-src data: blob:",
  "connect-src 'none'",
  "frame-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join("; ");

/**
 * A sketch's policy (`kind` "sketch"): nothing from anywhere but the page itself. A sketch is drawn on the page for
 * something new while the person talks, before anything is built, and fetches nothing: no library, no font, no
 * picture from the web, so no address can carry what the page holds away.
 */
export const SKETCH_POLICY = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "font-src data:",
  "img-src data: blob:",
  "media-src data: blob:",
  "connect-src 'none'",
  "frame-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join("; ");

const headed = (policy) => `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="viewport" content="width=device-width, initial-scale=1">`;
const HEAD = headed(POLICY);

/**
 * What every piece does about links and dragged files. A piece has no address of its own, so a link would load
 * something else in its place, or this page inside itself. A link to a place in the piece scrolls there; a link
 * to a web address is handed to the page, which opens it in a new tab; any other link does nothing. A file
 * dragged over the frame would be opened by the browser in the piece's place: the drag is cancelled, and the
 * page is told, without the file.
 */
const TELLS =
  "<script>(function(){" +
  'var tell=function(what,more){parent.postMessage(Object.assign({walkthrough:what},more),"*")};' +
  'addEventListener("click",function(event){' +
  'var link=event.target.closest&&event.target.closest("a");if(!link)return;' +
  'var href=link.getAttribute("href")||link.getAttribute("xlink:href")||"";event.preventDefault();' +
  'if(href.charAt(0)==="#"){var id=href.slice(1);try{id=decodeURIComponent(id)}catch(error){}' +
  "var place=document.getElementById(id);if(place)place.scrollIntoView()}" +
  'else if(/^https?:\\/\\//i.test(href))tell("link",{href:href})},true);' +
  'var files=function(event){return event.dataTransfer&&Array.prototype.indexOf.call(event.dataTransfer.types,"Files")!==-1};' +
  "var told=0;" +
  'addEventListener("dragover",function(event){if(!files(event))return;event.preventDefault();' +
  'if(Date.now()-told>500){told=Date.now();tell("drag")}});' +
  'addEventListener("drop",function(event){if(!files(event))return;event.preventDefault();tell("drop")});' +
  // A press the page saw on a frame that takes no pointer: what stands there is pressed.
  'addEventListener("message",function(event){var told=event.data;' +
  'if(event.source!==parent||!told||told.walkthrough!=="press")return;' +
  "var at=document.elementFromPoint(told.x*innerWidth,told.y*innerHeight);" +
  'if(at)at.dispatchEvent(new MouseEvent("click",{bubbles:true,cancelable:true,view:window}))});' +
  "})()</script>";

/**
 * A drawing sits on a white sheet in both schemes: the model draws for a light ground. In the light scheme the
 * sheet is the whole frame. In the dark scheme the frame takes the board's ground and the drawing sits on a
 * white card, so the board does not turn bright. The drawing is whole in its frame at every size of the
 * frame: the page draws the frame larger for the person, and is told how large the drawing is by itself and
 * how large it stands (the card's own padding left out), as the frame is given a size and each time that
 * changes, so that a narrow board can first show it at its own size.
 */
const SHEET =
  "<style>" +
  "html,body{height:100%;margin:0}" +
  "body{display:grid;place-items:center;box-sizing:border-box;padding:16px;background:#ffffff}" + // --surface-2, light
  "svg{max-width:100%;max-height:100%;width:auto;height:auto}" +
  "@media (prefers-color-scheme:dark){" +
  "body{background:#1f1f25}" + // --surface-2, dark
  "svg{box-sizing:border-box;padding:16px;border-radius:14px;background:#ffffff}}" + // --r-lg; --surface-2, light
  "</style>" +
  '<script>addEventListener("DOMContentLoaded",function(){' +
  'var svg=document.querySelector("svg");if(!svg)return;' +
  'var box=svg.viewBox&&svg.viewBox.baseVal,wide=svg.getAttribute("width")||"";' +
  "var own=box&&box.width?box.width:/^\\d+(\\.\\d+)?(px)?$/.test(wide)?parseFloat(wide):0;" +
  "var say=function(){var at=svg.getBoundingClientRect(),pad=parseFloat(getComputedStyle(svg).paddingLeft)||0;" +
  'parent.postMessage({walkthrough:"size",own:own,drawn:at.width-2*pad,left:(at.left+pad)/innerWidth,top:(at.top+pad)/innerHeight},"*")};' +
  'say();addEventListener("resize",say)' +
  "});" +
  // The size keys, pressed while the keyboard is in the drawing: the page that draws it larger is told.
  'addEventListener("keydown",function(event){if(!(event.metaKey||event.ctrlKey)||event.altKey)return;' +
  'var way={"=":1,"+":1,"-":-1,"_":-1,"\u2212":-1,"0":0}[event.key];if(way===undefined)return;' +
  'event.preventDefault();parent.postMessage({walkthrough:"zoom",way:way},"*")})' +
  "</script>";

/**
 * A sketch says it is the sketch as its document starts, before anything of the model's runs: a frame that loads
 * and has not said so was led to another page (`make/view.js`).
 */
const HELLO = '<script>parent.postMessage({walkthrough:"sketch"},"*")</script>';

/**
 * What a page starts from, for the page's own styles to change: both schemes, the interface's family (and no
 * weight or line height, which would be inherited into every part of every page), room around its content, and
 * links in the tint's text grade, underlined.
 */
const BASE =
  "<style>" +
  ":root{color-scheme:light dark}" +
  "html{font-family:'Helvetica Neue',Helvetica,Arial,sans-serif}" +
  "body{margin:0;padding:24px}" +
  "a{color:#0062cc;text-decoration:underline}" + // --accent-text, light
  "@media (prefers-color-scheme:dark){a{color:#9cc8ff}}" + // --accent-text, dark
  "</style>";

/**
 * @param {"html"|"svg"|"sketch"} kind a sketch is a page, under the sketch's own policy
 * @param {string} content what the model wrote
 * @returns {string} the frame's `srcdoc`
 */
export function documentFor(kind, content) {
  if (kind === "svg") return `${HEAD}${TELLS}${SHEET}${content}`;
  if (kind === "sketch") return `${headed(SKETCH_POLICY)}${HELLO}${TELLS}${BASE}${content.replace(/^\s*<!doctype[^>]*>/i, "")}`;
  // The policy has to come first, so the piece's own doctype is dropped: one that came second would be ignored anyway.
  return `${HEAD}${TELLS}${BASE}${content.replace(/^\s*<!doctype[^>]*>/i, "")}`;
}

const EXTENSIONS = { html: "html", svg: "svg", markdown: "md" };
const LANGUAGES = { javascript: "js", typescript: "ts", python: "py", bash: "sh", shell: "sh", rust: "rs", ruby: "rb", "c++": "cpp", "c#": "cs" };

/** A file name for a piece the person downloads. */
export function fileNameFor(piece) {
  const stem = piece.id.replace(/[^a-z0-9-]/gi, "-") || "piece";
  if (piece.kind !== "code") return `${stem}.${EXTENSIONS[piece.kind] ?? "txt"}`;
  const language = piece.language.toLowerCase();
  const extension = LANGUAGES[language] ?? (/^[a-z0-9]{1,5}$/.test(language) ? language : "txt");
  return `${stem}.${extension}`;
}
