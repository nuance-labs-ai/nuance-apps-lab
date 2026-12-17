/**
 * The one script of the app's own that the listener adds to each HTML page
 * it serves of a made project (`listener.js`). It runs in the made page,
 * before the page's own scripts, and tells the board that framed it, and
 * nothing else, what it found once the page has loaded: whether it opened
 * with no script failing, the first fault and the file it was in, and which
 * marked places (`data-part`) drew something. What it reports with (the
 * frame's parent, the timer, the page's styles and marked places) it takes as
 * it starts, before any script of the page's runs, so that a page that
 * writes over `window.parent` or `setTimeout` does not silence it. It is
 * still the page's word: a page can post a message like it, and can change
 * what its elements say of themselves, so the board takes it as a hint.
 * Opened in a tab of its own, the page tells nobody.
 *
 * It answers the board's ask, and only the board's, what stands at a point
 * of the page: the marked thing there (`data-part`, `data-label`), its text
 * cut to 80 characters, and its box. The board takes that as the page's word
 * too: its label and text are the made page's own. It answers too where
 * marked things and words stand (`boxes`): the board draws its own marks over
 * the frame from them, and the page is never asked to draw anything. When
 * the page moves on its own (its script scrolls it, content comes, a part
 * moves), it says so (`moved`), so that the board asks again.
 *
 * Written for every browser the board runs in, Safari 16 among them.
 */

/**
 * The script, for a page served on its listener and framed by the server's own page at `boards`.
 *
 * @param {string[]} boards the origins of the board that may hear it: the server's own page, by each local name
 * @returns {string}
 */
export function checkScript(boards) {
  return `(function () {
  "use strict";
  var BOARDS = ${JSON.stringify(boards)};
  var PART = /^[a-z0-9][a-z0-9-]{0,39}$/;
  var DRAWN = "svg,canvas,img,video,picture,path,rect,circle,ellipse,line,polyline,polygon,text,use,image";
  var SHAPES = "path,rect,circle,ellipse,line,polyline,polygon,text,use,image";
  // Taken now, before the page's own scripts can write over them.
  var up = window.parent;
  var framed = up !== window;
  var later = window.setTimeout;
  var styleOf = window.getComputedStyle;
  var marked = document.querySelectorAll.bind(document, "[data-part]");
  var scrollBy = window.scrollBy.bind(window);
  var scrollTo = window.scrollTo ? window.scrollTo.bind(window) : null;
  var root = document.documentElement || null;
  var Resize = window.ResizeObserver || null;
  var Mutation = window.MutationObserver || null;
  /** Scroll as the board asks, at once: a page's smooth scrolling would answer where things stood before. */
  function now(scroll, x, y) {
    var style = root && root.style;
    var was = style ? style.scrollBehavior : "";
    if (style) style.scrollBehavior = "auto";
    try {
      scroll(x, y);
    } finally {
      if (style) style.scrollBehavior = was;
    }
  }
  /** Where the board asks an earlier step to open (its address's "at=x,y"): where the page now stands. */
  var place = (function () {
    var found = /[?&]at=([0-9]{1,6}),([0-9]{1,6})(?:&|$)/.exec(String((window.location && window.location.search) || ""));
    return found ? { x: Number(found[1]), y: Number(found[2]) } : null;
  })();
  function arrive() {
    if (framed && place && scrollTo) now(scrollTo, place.x, place.y);
  }
  var atPoint = document.elementFromPoint ? document.elementFromPoint.bind(document) : null;
  var walker = document.createTreeWalker ? document.createTreeWalker.bind(document) : null;
  var range = document.createRange ? document.createRange.bind(document) : null;
  var fault = null;
  /** The project's path of an address of this page's own, or null. */
  function fileOf(address) {
    try {
      var url = new URL(address, location.href);
      if (url.origin !== location.origin) return null;
      // An earlier step's file is the project's path below its ".step/<n>/".
      var path = decodeURIComponent(url.pathname.split("/").slice(2).join("/")).replace(/^[.]step[/][0-9]+[/]/, "");
      return path || "index.html";
    } catch (error) {
      return null;
    }
  }
  addEventListener("error", function (event) {
    if (fault) return;
    var target = event.target;
    if (target && target !== window && (target.src || target.href)) {
      fault = { message: "A file did not load.", file: fileOf(target.src || target.href) };
    } else {
      fault = { message: String(event.message || "A script failed.").slice(0, 200), file: event.filename ? fileOf(event.filename) : null, line: event.lineno || null };
    }
  }, true);
  addEventListener("unhandledrejection", function (event) {
    if (fault) return;
    var reason = event.reason;
    fault = { message: String((reason && reason.message) || reason || "A promise failed.").slice(0, 200), file: null };
  });
  /** Whether a marked place drew something a person could see. */
  function drew(element) {
    var box = element.getBoundingClientRect();
    if (!(box.width > 0 && box.height > 0)) return false;
    var style = styleOf(element);
    if (style.visibility === "hidden" || style.display === "none" || Number(style.opacity) === 0) return false;
    var name = element.tagName.toLowerCase();
    // A drawing with nothing drawn in it is a box and no more; a picture, one that loaded.
    if (name === "svg") return element.querySelector(SHAPES) !== null;
    if (name === "img") return element.complete === true && element.naturalWidth > 0;
    if (name === "canvas" || name === "video") return true;
    return (element.textContent || "").trim() !== "" || element.querySelector(DRAWN) !== null;
  }
  function parts() {
    var found = [];
    var at = {};
    var places = marked();
    for (var i = 0; i < places.length; i += 1) {
      var id = places[i].getAttribute("data-part");
      if (!PART.test(id)) continue;
      var shown = drew(places[i]);
      if (at[id] !== undefined) {
        found[at[id]].drew = found[at[id]].drew || shown;
        continue;
      }
      at[id] = found.length;
      found.push({ id: id, label: (places[i].getAttribute("data-label") || "").slice(0, 80), drew: shown });
    }
    return found;
  }
  function tell() {
    if (!framed) return;
    var message = { source: "walkthrough-made", type: "check", ok: fault === null, parts: parts() };
    if (fault) message.fault = fault;
    for (var i = 0; i < BOARDS.length; i += 1) {
      try {
        up.postMessage(message, BOARDS[i]);
      } catch (error) {
        // Another origin than this board's: nothing is told there.
      }
    }
  }
  function settle() {
    later.call(window, tell, 600);
  }
  /** Text as one short line. */
  function short(text) {
    return String(text || "").replace(/\\s+/g, " ").trim().slice(0, 80);
  }
  /** What stands at a point of the page: the nearest marked thing, its text and its box. */
  function pointAt(x, y) {
    var found = atPoint ? atPoint(x, y) : null;
    var marked = found;
    while (marked && !(marked.getAttribute && PART.test(marked.getAttribute("data-part") || ""))) marked = marked.parentElement || null;
    var shown = marked || found;
    var box = shown && shown.getBoundingClientRect ? shown.getBoundingClientRect() : null;
    return {
      part: marked ? marked.getAttribute("data-part") : null,
      label: marked ? short(marked.getAttribute("data-label")) : "",
      text: shown ? short(shown.textContent) : "",
      box: box ? { x: Math.round(box.left || 0), y: Math.round(box.top || 0), width: Math.round(box.width || 0), height: Math.round(box.height || 0) } : null,
    };
  }
  function answer(ask, x, y) {
    var found = pointAt(x, y);
    var message = { source: "walkthrough-made", type: "point", ask: ask, part: found.part, label: found.label, text: found.text, box: found.box };
    for (var i = 0; i < BOARDS.length; i += 1) {
      try {
        up.postMessage(message, BOARDS[i]);
      } catch (error) {
        // Another origin than this board's: nothing is told there.
      }
    }
  }
  /** A box as the board is told it, in the page's own pixels. */
  function boxOf(box) {
    return { x: Math.round(box.left || 0), y: Math.round(box.top || 0), width: Math.round(box.width || 0), height: Math.round(box.height || 0) };
  }
  var BOXES_MAX = 32;
  /** Whether a text node stands inside the marked thing named part (anywhere, for none). */
  function inside(node, part) {
    if (!part) return true;
    for (var at = node.parentNode; at && at.nodeType === 1; at = at.parentNode) {
      if (at.getAttribute("data-part") === part) return true;
    }
    return false;
  }
  /**
   * Where each marked thing named stands, and each word or words named in the page's text, case aside: each only inside
   * the marked thing within names for it, when it names one.
   */
  function boxesOf(ids, words, within) {
    var parts = {};
    var count = 0;
    var places = marked();
    for (var i = 0; i < places.length && count < BOXES_MAX; i += 1) {
      var id = places[i].getAttribute("data-part");
      if (ids.indexOf(id) === -1) continue;
      var box = places[i].getBoundingClientRect();
      if (!(box.width > 0 && box.height > 0)) continue;
      (parts[id] = parts[id] || []).push(boxOf(box));
      count += 1;
    }
    var found = [];
    for (var w = 0; w < words.length && walker && range; w += 1) {
      var needle = words[w].toLowerCase();
      var boxes = [];
      var texts = walker(document.body || document.documentElement, 4);
      for (var node = texts.nextNode(); node && count < BOXES_MAX; node = texts.nextNode()) {
        if (!inside(node, within[w])) continue;
        var hay = String(node.nodeValue || "").toLowerCase();
        var at = hay.indexOf(needle);
        while (at !== -1 && count < BOXES_MAX) {
          var cut = range();
          cut.setStart(node, at);
          cut.setEnd(node, at + needle.length);
          var rects = cut.getClientRects();
          for (var r = 0; r < rects.length && count < BOXES_MAX; r += 1) {
            if (rects[r].width > 0 && rects[r].height > 0) {
              boxes.push(boxOf(rects[r]));
              count += 1;
            }
          }
          at = hay.indexOf(needle, at + needle.length);
        }
      }
      found.push(boxes);
    }
    return { parts: parts, words: found };
  }
  function tellBoxes(ask, ids, words, within) {
    var found = boxesOf(ids, words, within);
    var message = { source: "walkthrough-made", type: "boxes", ask: ask, parts: found.parts, words: found.words, scroll: { x: Math.round(window.pageXOffset || 0), y: Math.round(window.pageYOffset || 0) } };
    for (var i = 0; i < BOARDS.length; i += 1) {
      try {
        up.postMessage(message, BOARDS[i]);
      } catch (error) {
        // Another origin than this board's: nothing is told there.
      }
    }
  }
  // The board scrolls the page while its cover keeps presses from it, and asks what stands at a point: only the board
  // that framed it, at one of its origins.
  addEventListener("message", function (event) {
    var data = event.data;
    if (!framed || event.source !== up || !data || data.source !== "walkthrough-board") return;
    if (data.type === "point") {
      if (BOARDS.indexOf(event.origin) === -1) return;
      var px = Number(data.x);
      var py = Number(data.y);
      if (!isFinite(px) || !isFinite(py) || typeof data.ask !== "string" || data.ask.length > 40) return;
      answer(data.ask, px, py);
      return;
    }
    if (data.type === "boxes") {
      if (BOARDS.indexOf(event.origin) === -1 || typeof data.ask !== "string" || data.ask.length > 40) return;
      var ids = [].concat(data.parts || []).filter(function (id) { return typeof id === "string" && PART.test(id); }).slice(0, 16);
      var words = [].concat(data.words || []).filter(function (one) { return typeof one === "string" && one.trim() !== ""; }).map(function (one) { return one.trim().slice(0, 80); }).slice(0, 8);
      var within = [].concat(data.within || []).slice(0, 8).map(function (id) { return typeof id === "string" && PART.test(id) ? id : ""; });
      tellBoxes(data.ask, ids, words, within);
      return;
    }
    if (data.type !== "scroll") return;
    var dx = Number(data.dx);
    var dy = Number(data.dy);
    if (!isFinite(dx) || !isFinite(dy)) return;
    now(scrollBy, Math.max(-4000, Math.min(4000, dx)), Math.max(-4000, Math.min(4000, dy)));
  });
  /**
   * The page moved on its own (its script scrolled it, content came, a part moved): the board is told once a run of such
   * moves has passed, and asks again where things stand.
   */
  var MOVED_MS = 120;
  var owed = false;
  function moved() {
    if (!framed || owed) return;
    owed = true;
    later.call(window, function () {
      owed = false;
      for (var i = 0; i < BOARDS.length; i += 1) {
        try {
          up.postMessage({ source: "walkthrough-made", type: "moved" }, BOARDS[i]);
        } catch (error) {
          // Another origin than this board's: nothing is told there.
        }
      }
    }, MOVED_MS);
  }
  addEventListener("scroll", moved, true);
  function watch() {
    var body = document.body;
    if (!framed || !body) return;
    if (Resize) new Resize(moved).observe(body);
    if (Mutation) new Mutation(moved).observe(body, { subtree: true, childList: true, attributes: true, characterData: true });
  }
  // An earlier step opens at the place it was asked for: as soon as its body is there, and again once it has loaded.
  if (document.readyState === "complete") {
    arrive();
    watch();
    settle();
  } else {
    addEventListener("DOMContentLoaded", arrive);
    addEventListener("load", function () {
      arrive();
      watch();
      settle();
    });
  }
})();
`;
}
