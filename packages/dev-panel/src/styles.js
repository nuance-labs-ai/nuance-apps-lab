/**
 * The panel's look: dark, compact, and out of the way of whatever the app is.
 * Monospace because most of what it shows is a payload.
 */
export const devPanelStyles = `
/* Addressed by id as well as class on purpose: an app's own theme can style
   every direct child of the body (one app's theme sets position: relative on
   all of them), and that outranks a single class. The panel would then land in
   normal flow below the page — present in the DOM, nowhere on screen. */
/* Along the bottom edge, and shut to a tab until it is wanted.
   Top-right it lay over one game's Character card — the one block a player
   checks most — and there is nothing to read in a panel that hides the game. */
#dev-panel.devp {
  position: fixed; right: 12px; bottom: 10px; z-index: 9999;
  width: 560px; max-width: 46vw; max-height: 46vh;
  display: flex; flex-direction: column; gap: 6px;
  background: rgba(12, 14, 18, .94); color: #cfd6e0;
  border: 1px solid #2a2f3d; border-radius: 10px; padding: 10px;
  font: 11px/1.45 ui-monospace, SFMono-Regular, Menlo, monospace;
  box-shadow: 0 16px 50px rgba(0, 0, 0, .55);
}
/* Shut, it is a tab: its own title bar and nothing else, in the corner of the
   dark table where no block reaches. */
.devp.is-shut > :not(.devp-head) { display: none; }

/* **A narrow screen has no corner to spare.** At 1440 the shut tab sits in
   dead space; at 400 it lies across whatever is at the bottom of the page —
   in one app's screenshots, over the transcript. The page cannot know
   it is there, because the panel is position: fixed.
   So below 600px it docks to the full width of the bottom edge and the page is
   given that much padding to scroll past, which is the only way a fixed
   element stops covering content. */
@media (max-width: 600px) {
  #dev-panel.devp {
    right: 0; left: 0; bottom: 0; width: auto; max-width: none;
    border-radius: 10px 10px 0 0; max-height: 60vh;
  }
  /* Room at the end of the page equal to the shut tab, so the last line of
     content can always be scrolled out from under it. */
  body:has(#dev-panel.devp) { padding-bottom: 3rem; }
}

/* **Out of the picture, for a screenshot.**
   Every driver here photographs the app, and a panel that is z-index: 9999
   is in every one of those pictures — over the content at phone width, and
   across the middle of a full-page shot. ?dev=1&shots=1, or the attribute
   directly, keeps the panel recording and keeps it out of frame. It is not
   display: none: the panel must go on working, it must just not be seen. */
#dev-panel.devp[data-shots="hide"] { visibility: hidden; }
#dev-panel.devp.is-shut { width: auto; max-width: none; padding: 5px 10px; cursor: pointer; }
#dev-panel.devp.is-shut .devp-counts { display: none; }
.devp-head { display: flex; align-items: center; gap: 8px; }
.devp-title { font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: #8b94a0; }
.devp-counts { flex: 1; color: #6b7480; font-size: 10px; }
#dev-panel .devp-mini { font: inherit; width: 22px; height: 18px; line-height: 1; padding: 0; text-transform: none; letter-spacing: 0; box-shadow: none; transform: none; background: #1d2129; color: #cfd6e0; border: 1px solid #2a2f3d; border-radius: 5px; cursor: pointer; }
.devp-tabs { display: flex; gap: 4px; }
#dev-panel .devp-tab { font: inherit; flex: 1; text-transform: none; letter-spacing: 0; box-shadow: none; padding: 4px 6px; background: #14171c; color: #8b94a0; border: 1px solid #2a2f3d; border-radius: 6px; cursor: pointer; }
#dev-panel .devp-tab.is-on { background: rgba(94, 200, 255, .16); border-color: #5ec8ff; color: #e7eaee; }
.devp-filter { font: inherit; background: #0f1216; color: #cfd6e0; border: 1px solid #2a2f3d; border-radius: 6px; padding: 4px 7px; }
.devp-filter[hidden] { display: none; }
.devp-body { overflow-y: auto; display: flex; flex-direction: column; gap: 3px; }
.devp-row { display: flex; gap: 7px; align-items: baseline; padding: 2px 0; border-bottom: 1px solid rgba(42, 47, 61, .5); }
.devp-row.is-open { background: rgba(255, 180, 80, .10); }
.devp-at { color: #4b525c; min-width: 38px; text-align: right; }
.devp-who { min-width: 42px; font-weight: 700; }
.devp-assistant { color: #5ec8ff; }
.devp-user { color: #9ad67f; }
.devp-system { color: #6b7480; }
.devp-name { color: #c9a24a; min-width: 92px; word-break: break-all; }
.devp-what { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; word-break: break-word; }
.devp-label { color: #e7eaee; font-style: italic; }
.devp-args { color: #8b94a0; }
.devp-result { color: #9ad67f; }
.devp-result.is-error { color: #ff8a8a; }
.devp-open { color: #ffb450; }
.devp-timing { color: #6b7480; font-size: 10px; }
.devp-draft { color: #e7eaee; white-space: pre-wrap; }
.devp-section { color: #6b7480; text-transform: uppercase; letter-spacing: .08em; margin-top: 6px; }
`;
