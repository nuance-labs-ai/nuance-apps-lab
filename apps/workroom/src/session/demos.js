/**
 * The demos: calls written out as small programs, played by a scripted
 * session. Each one is a realistic piece of work with the remarks around it
 * that the stage has to read correctly: steering, a correction, a stop, a
 * question that needs her attention, hands on the canvas, a mark of the
 * vanishing pen, a line drawn on the board.
 *
 * What is said here goes through the same attention model as a live call, so
 * a line's wording matters: it is read, not staged.
 */

/** @typedef {import("./scripted.js").Demo} Demo */
/** @typedef {import("./scripted.js").Play} Play */

const INDEX_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Join the list</title>
    <link rel="stylesheet" href="style.css" />
  </head>
  <body>
    <main class="card">
      <h1>Join the list</h1>
      <p>One email a month. No noise.</p>
      <form id="join" novalidate>
        <label for="email">Email</label>
        <input id="email" type="email" placeholder="you@example.com" autocomplete="email" />
        <p id="problem" role="alert"></p>
        <button type="submit">Sign up</button>
      </form>
      <p id="thanks" hidden>You're on the list.</p>
    </main>
    <script src="app.js"></script>
  </body>
</html>
`;

const STYLE_CSS = `body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  font: 16px/1.5 system-ui, sans-serif;
  background: #f4f1f6;
  color: #1c1c22;
}

.card {
  width: min(360px, 90vw);
  padding: 32px;
  border-radius: 14px;
  background: #ffffff;
  border: 1px solid #e5e5ea;
}

h1 {
  margin: 0 0 4px;
  font-size: 24px;
}

label {
  display: block;
  margin-top: 16px;
  font-size: 13px;
}

input {
  width: 100%;
  box-sizing: border-box;
  margin-top: 4px;
  padding: 10px 12px;
  border: 1px solid #c7c7cc;
  border-radius: 10px;
  font: inherit;
}

button {
  width: 100%;
  margin-top: 16px;
  padding: 10px 12px;
  border: 0;
  border-radius: 10px;
  background: #0062cc;
  color: #ffffff;
  font: inherit;
  font-weight: 500;
}

#problem {
  min-height: 20px;
  margin: 4px 0 0;
  color: #c0362c;
  font-size: 13px;
}
`;

const APP_JS = `const form = document.getElementById("join");
const email = document.getElementById("email");
const problem = document.getElementById("problem");
const thanks = document.getElementById("thanks");

function looksLikeEmail(text) {
  return /^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$/.test(text.trim());
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!looksLikeEmail(email.value)) {
    problem.textContent = "That doesn't look like an email address.";
    email.focus();
    return;
  }
  problem.textContent = "";
  form.hidden = true;
  thanks.hidden = false;
  console.log("signed up");
});

console.log("ready");
`;

/**
 * A step as a task makes one in a live call: every call of it at once.
 *
 * @param {import("./scripted.js").Work} work
 * @param {[string, Record<string, unknown>][]} calls
 * @returns {Promise<string[]>}
 */
const together = (work, calls) => Promise.all(calls.map(([name, args]) => work.call(name, args)));

/** The longest the demo's person waits to hear of a task before they go on. */
const PATIENCE = 16000;

/**
 * Her report of a task, said a moment after the task has ended. Kept when it has been said, or, when the work
 * is held up, after a while: the demo's person does not wait for ever to say what they say next.
 *
 * @param {Play} play
 * @param {Promise<void>} task
 * @param {string} work the script's name of the task
 * @param {string} text
 * @returns {Promise<void>}
 */
function told(play, task, work, text) {
  const said = task.then(() => play.wait(350)).then(() => play.agent(text, { work }));
  return Promise.race([said, play.wait(PATIENCE)]);
}

/** @type {readonly Demo[]} */
export const DEMOS = Object.freeze([
  {
    id: "budget",
    title: "A budget, steered and stopped",
    about: "A sheet built in front of you. Approval, steering and a correction leave her at work; \"hold on, can we talk\" brings her to you, and \"go on\" sends her back.",
    /** @param {Play} play */
    async run(play) {
      await play.wait(900);
      await play.agent("Hi. What are we making today?");
      await play.wait(700);
      await play.user("Can you build me a budget for the team offsite, by quarter?");
      await play.wait(500);

      const said = play.agent("On it. I'll set it up in the sheet.");
      // The worker takes its time between steps, as one that reasons before each does: the task is still
      // running when the person stops it.
      const budget = play.task("budget", async (work) => {
        await work.think(900);
        await work.call("sheet_write", { start: "A1", rows: ["Offsite budget | Q1 | Q2 | Q3 | Q4 | Total"] });
        await work.call("sheet_write", { start: "A2", rows: ["Venue", "Travel", "Catering", "Workshops", "Total"] });
        await work.think(3800);
        await work.call("sheet_write", {
          start: "B2",
          rows: ["4200 | 4200 | 5100 | 5100", "10000 | 6400 | 9300 | 8150", "3600 | 3600 | 4500 | 4500", "1500 | 3000 | 1500 | 3000"],
        });
        work.note("Quarter figures are in");
        await work.think(4000);
        await work.call("sheet_write", {
          start: "F2",
          rows: ["=SUM(B2:E2)", "=SUM(B3:E3)", "=SUM(B4:E4)", "=SUM(B5:E5)"],
        });
        await work.think(4000);
        await work.call("sheet_write", { start: "B6", rows: ["=SUM(B2:B5) | =SUM(C2:C5) | =SUM(D2:D5) | =SUM(E2:E5) | =SUM(F2:F5)"] });
        await work.think(4000);
        await work.call("sheet_format", { range: "A1:F1", bold: true });
        await work.call("sheet_format", { range: "A6:F6", bold: true });
        await work.think(4000);
        await work.call("sheet_format", { range: "B2:F6", number: "currency", decimals: 0 });
        await work.think(4600);
        await work.call("sheet_format", { range: "A:A", width: 180 });
        await work.think(4200);
        await work.call("sheet_edit", { action: "chart", at: "A1:E5", kind: "bar", name: "Offsite spend by quarter" });
        work.note("Chart added");
        await work.think(3200);
        await work.call("sheet_edit", { action: "freeze", at: "1" });
      });
      await said;

      await play.wait(2600);
      await play.user("Nice.");

      await play.wait(1200);
      await play.user("Make the header row blue.");
      await play.wait(450);
      const blue = play.agent("Blue header, sure.");
      play.task("header", async (work) => {
        await work.think(700);
        await work.call("sheet_format", { range: "A1:F1", fill: "blue" });
      });
      await blue;

      await play.wait(1400);
      await play.user("Wait, make travel in Q1 twelve thousand, not ten.");
      await play.wait(450);
      const fix = play.agent("Twelve thousand, got it.");
      play.task("travel", async (work) => {
        await work.think(700);
        await work.call("sheet_write", { set: ["B3=12000"] });
      });
      await fix;

      await play.wait(1200);
      await play.user("Hold on, can we talk about the catering number? It looks high to me.");
      await play.wait(600);
      await play.agent("Okay, paused. It does look high. It assumes three meals a day for forty people. Want me to cut it to two?");
      await play.wait(900);
      await play.user("Yes, two is plenty.");
      await play.wait(500);
      await play.agent("Two it is. Shall I carry on?");
      await play.wait(700);
      await play.user("Yeah, go on.");
      await play.wait(450);
      const back = play.agent("Back to it.");
      play.task("catering", async (work) => {
        await work.think(900);
        await work.call("sheet_write", { start: "B4", rows: ["2400 | 2400 | 3000 | 3000"] });
      });
      await back;

      await budget;
      await play.wait(500);
      await play.agent("Done. The offsite comes to about seventy-four thousand for the year, and travel is the biggest line.", { work: "budget" });
    },
  },

  {
    id: "deck",
    title: "A deck, with a question on the side",
    about: "Slides built while you think aloud. \"While that's going, can I ask you something?\" brings her to you and leaves the work running; when the talk goes quiet she turns back to it.",
    /** @param {Play} play */
    async run(play) {
      await play.wait(900);
      await play.user("Can you draft a six slide deck for Thursday's kickoff?");
      await play.wait(500);
      const said = play.agent("On it.");
      const deck = play.task("deck", async (work) => {
        await work.think(900);
        await work.call("slides_write", { slide: 1, layout: "title", title: "Kickoff", subtitle: "Where we are, and what happens next" });
        await work.think(2600);
        await work.call("slides_write", {
          slide: 2,
          layout: "quote",
          title: "“It used to take us a week. Now it takes an afternoon.”",
          subtitle: "A customer, last month",
        });
        await work.think(3000);
        await work.call("slides_write", { slide: 3, layout: "big_number", title: "38%", subtitle: "More teams using it every week than in the spring" });
        await work.think(3200);
        await work.call("slides_write", {
          slide: 4,
          layout: "two_columns",
          title: "The next three months",
          bullets: ["Faster first run", "Sharing by link", "A plan for teams"],
          right: ["Fewer steps to a result", "Nothing to install", "Seats, roles and billing"],
        });
        await work.think(3600);
        await work.call("slides_write", {
          slide: 5,
          layout: "bullets",
          title: "What we need from you",
          bullets: ["One owner for each of the three", "A demo every second Friday", "Say early when a date slips"],
        });
        await work.think(4200);
        await work.call("slides_write", { slide: 1, notes: "Open with the customer story on the next slide, then the number." });
        await work.think(6200);
        await work.call("slides_write", { slide: 3, notes: "Say where the number comes from: weekly active teams, spring against now." });
        await work.think(6200);
        await work.call("slides_write", { slide: 6, layout: "section", title: "Questions", subtitle: "And what you would change" });
        await work.think(6200);
        await work.call("slides_edit", { action: "theme", theme: "warm" });
        work.note("Theme set");
        await work.think(6200);
        await work.call("slides_write", { slide: 5, notes: "Close on the three asks, one breath each." });
        await work.think(5000);
        await work.call("canvas_show", { instrument: "slides", target: "1" });
      });
      await said;

      await play.wait(1800);
      await play.user("So I'm thinking we open with the customer story, or hmm, maybe the number first, I guess people remember stories.");
      await play.wait(500);
      await play.agent("Story first works. I'll lead with it.");

      await play.wait(1200);
      await play.user("Hey, while that's going, can I ask you something unrelated?");
      await play.wait(500);
      await play.agent("Of course. What is it?");
      await play.wait(700);
      await play.user("How would you explain technical debt to someone in finance?");
      await play.wait(600);
      await play.agent("I'd call it a loan. You ship faster now, and you pay interest on every change until you pay it down.");
      await play.wait(800);
      await play.user("Ha, a loan. I'm stealing that.");

      await deck;
      await play.wait(500);
      await play.agent("The deck's ready. Story, the number, the plan, and what we need from the room.", { work: "deck" });
    },
  },

  {
    id: "page",
    title: "A sign-up page, and your hands on it",
    about: "Code written and run in the preview. When you start editing by hand she gives you the canvas, and takes it back when you let go.",
    /** @param {Play} play */
    async run(play) {
      await play.wait(900);
      await play.user("Build me a simple sign-up page with an email field.");
      await play.wait(500);
      const said = play.agent("On it. Three small files.");
      const page = play.task("page", async (work) => {
        // The page is written last: the preview then finds the two files it asks for.
        await work.think(900);
        await work.call("code_write", { path: "style.css", content: STYLE_CSS });
        await work.think(2600);
        await work.call("code_write", { path: "app.js", content: APP_JS });
        await work.think(2600);
        await work.call("code_write", { path: "index.html", content: INDEX_HTML });
        await work.think(2200);
        await work.call("code_run", {});
        work.note("The page loads and prints ready");
        await work.think(3400);
        await work.call("code_patch", { path: "index.html", find: "One email a month. No noise.", replace: "One email a month. Leave whenever you like." });
        await work.think(3400);
        await work.call("code_patch", { path: "style.css", find: "background: #0062cc;", replace: "background: #1e7f36;" });
        await work.think(3400);
        await work.call("code_patch", { path: "app.js", find: "That doesn't look like an email address.", replace: "Check the address and try again." });
        await work.think(3000);
        await work.call("code_run", {});
      });
      await said;

      await play.wait(4200);
      await play.user("Is this going to take long?");
      await play.wait(500);
      await play.agent("A few more seconds.");

      // The person reaches over and works on the canvas for a while.
      await play.wait(1200);
      for (let touch = 0; touch < 9; touch += 1) {
        await play.hands("canvas", touch < 2 ? "pointer" : "key");
        await play.wait(520);
      }
      // She gives the canvas up in words that stop nothing: the hold is the hands' own, and lets go with them.
      await play.agent("Go ahead.");

      await page;
      await play.wait(500);
      await play.agent("Done. The page checks the address before it signs anyone up, and the preview is live.", { work: "page" });
    },
  },
  {
    id: "diagram",
    title: "A diagram, to look round",
    about: "A release drawn on the board as a flow, with the ideas and the roadmap that feed it. Move and zoom your own view while she draws: her work goes on, and the place she shows you at the end is brought into it.",
    /** @param {Play} play */
    async run(play) {
      await play.wait(900);
      await play.agent("Hi. What shall we lay out?");
      await play.wait(700);
      await play.user("Can you draw how a release goes out, and where the ideas for it come from?");
      await play.wait(500);
      const said = play.agent("On it. A flow, with the ideas above it.");
      const drawing = play.task("diagram", async (work) => {
        await work.think(900);
        await work.call("board_arrange", { group: "launch", layout: "flow", kind: "rect", title: "How a release goes out", at: "bottom_left", color: "blue", items: ["Research", "Design", "Build", "Test", "Ship"] });
        await work.think(1600);
        await work.call("board_put", { id: "ready", kind: "diamond", text: "Ready to ship?", x: 1310, y: 860, color: "orange" });
        await work.think(700);
        await work.call("board_put", { id: "a-ready", kind: "arrow", from: "launch-5", to: "ready", text: "if green" });
        await work.think(2200);
        await work.call("board_arrange", {
          group: "ideas",
          layout: "grid",
          title: "Ideas for the autumn release",
          at: "top_left",
          items: ["Faster onboarding", "Fewer support tickets", "A new pricing page", "Mobile app for field teams", "Search that finds things", "Lower churn in trials", "A referral loop", "Exports that finish in seconds"],
        });
        await work.think(2400);
        await work.call("board_arrange", {
          group: "roadmap",
          layout: "columns",
          kind: "card",
          title: "Roadmap",
          color: "teal",
          at: "top_right",
          items: ["Now: Rework the first-run tour", "Now: Cut export time in half", "Next: Pricing page test", "Next: Referral invitations", "Later: Mobile beta", "Later: Search rebuild"],
        });
        await work.think(1500);
        await work.call("board_put", { id: "a-feeds", kind: "arrow", from: "ideas-8", to: "roadmap-2" });
        await work.think(1800);
        await work.call("canvas_show", { instrument: "board", target: "ready", note: "The one decision" });
      });
      await said;

      await play.wait(5200);
      await play.user("Nice, keep going.");

      await drawing;
      await play.wait(500);
      await play.agent("Done. The flow runs along the bottom, and the one decision in it is the last step: ready to ship, or not.", { work: "diagram" });
    },
  },
  {
    id: "replay",
    title: "A live call's requests, at its own pace",
    about: "Requests from a real call, with the steps she took and the time before each. Each change is made when the one before it has been drawn, as in a live call: the stage turns for work that lasts and stays for a look or a quick change, and a stop leaves the rest of a step unmade.",
    paced: true,
    /** @param {Play} play */
    async run(play) {
      await play.wait(900);
      await play.agent("Hi, I'm Mira. Tell me what to make and I'll build it on the canvas.");
      await play.wait(700);

      // A table, its formats and its chart in one step of five calls: the stage turns with the first of them.
      await play.user("Build a revenue table with four quarters and a total row. Then chart it.");
      await play.wait(90);
      const first = play.agent("On it, a revenue table and a chart.");
      const revenue = play.task("revenue", async (work) => {
        await work.think(2380);
        await together(work, [
          ["sheet_write", { start: "A1", rows: ["Quarter | Revenue", "Q1 | 120000", "Q2 | 145000", "Q3 | 132000", "Q4 | 178000", "Total | =SUM(B2:B5)"] }],
          ["sheet_format", { range: "A1:B1", bold: true, fill: "blue" }],
          ["sheet_format", { range: "A6:B6", bold: true }],
          ["sheet_format", { range: "B2:B6", number: "currency", decimals: 0 }],
          ["sheet_edit", { action: "chart", at: "A1:B5", kind: "bar", name: "Revenue by quarter" }],
        ]);
        await work.think(630);
      });
      await first;
      await told(play, revenue, "revenue", "Table's up with four quarters, a total row and a bar chart next to it.");

      // A look, then the table, then its formats: three steps, with approval said in the middle of them.
      await play.wait(1600);
      await play.user("Now build a second table below it with next year's forecast by quarter.");
      await play.wait(90);
      const second = play.agent("On it, next year's forecast below.");
      const forecast = play.task("forecast", async (work) => {
        await work.think(980);
        await work.call("canvas_read", { instrument: "sheet", detail: "full" });
        await work.think(1080);
        await work.call("sheet_write", { start: "A8", rows: ["Quarter | Next year", "Q1 | 138000", "Q2 | 161000", "Q3 | 152000", "Q4 | 204000", "Total | =SUM(B9:B12)"] });
        await work.think(550);
        await together(work, [
          ["sheet_format", { range: "A8:B8", bold: true, fill: "blue" }],
          ["sheet_format", { range: "A13:B13", bold: true }],
          ["sheet_format", { range: "B9:B13", number: "currency", decimals: 0 }],
        ]);
        await work.think(420);
      });
      await second;
      await play.wait(500);
      await play.user("Mm-hmm.");
      await told(play, forecast, "forecast", "Next year's forecast is in below the first table, and it comes to six hundred and fifty-five thousand.");

      // One format, drawn in half a second: the stage stays where it is.
      await play.wait(1500);
      await play.user("Use dollars.");
      await play.wait(90);
      const third = play.agent("On it, prices as dollars.");
      const dollars = play.task("dollars", async (work) => {
        await work.think(630);
        await work.call("canvas_read", { instrument: "sheet", detail: "full" });
        await work.think(1110);
        await work.call("sheet_format", { range: "B2:B13", number: "currency", decimals: 2 });
        await work.think(290);
      });
      await third;
      await told(play, dollars, "dollars", "All the money columns are in dollars now, two decimals, totals included.");

      // A third table, stopped as its header is made bold: the three changes behind that one in the step are
      // never made, and her own stop ends the task.
      await play.wait(1500);
      await play.user("Build a small table of five products with prices and a total.");
      await play.wait(90);
      const fourth = play.agent("On it, five products.");
      /** Kept when the task sends the step that finishes the table. */
      let finishing = () => {};
      const sent = new Promise((resolve) => (finishing = () => resolve()));
      play.task("products", async (work) => {
        await work.think(670);
        await work.call("canvas_read", { instrument: "sheet", detail: "outline" });
        await work.think(540);
        await work.call("canvas_read", { instrument: "sheet", detail: "full", target: "A1:B13" });
        await work.think(810);
        await work.call("sheet_write", { start: "D1", rows: ["Product | Price", "Ash Coaster | 9.5", "Brook Vase | 28", "Clover Tin | 15.25", "Drift Mat | 36", "Ember Jar | 21.5", "Total | =SUM(E2:E6)"] });
        await work.think(710);
        finishing();
        await together(work, [
          ["sheet_format", { range: "D1:E1", bold: true, fill: "blue" }],
          ["sheet_format", { range: "D7:E7", bold: true }],
          ["sheet_format", { range: "E2:E7", number: "currency", decimals: 2 }],
          ["sheet_format", { range: "D:D", width: 150 }],
        ]);
        await work.think(300);
      });
      await fourth;
      // Said as that step begins, or after a while if the work never got that far.
      await Promise.race([sent, play.wait(PATIENCE)]);
      await play.user("Stop.");
      await play.wait(250);
      const stopping = play.agent("Okay, stopping.");
      play.task("stop", async (work) => {
        await work.think(620);
        await work.call("canvas_stop", {});
        await work.think(380);
      });
      await stopping;

      // Work her own stop ended is handed off again: it looks first, and makes what the stop left unmade.
      // A change that had been made before the stop changes nothing when it is made again.
      await play.wait(1800);
      await play.user("Okay, go on.");
      await play.wait(250);
      const back = play.agent("Back to it.");
      const rest = play.task("rest", async (work) => {
        await work.think(830);
        await work.call("canvas_read", { instrument: "sheet", detail: "full" });
        await work.think(1100);
        await together(work, [
          ["sheet_format", { range: "D7:E7", bold: true }],
          ["sheet_format", { range: "E2:E7", number: "currency", decimals: 2 }],
          ["sheet_format", { range: "D:D", width: 150 }],
          ["sheet_edit", { action: "chart", at: "D1:E6", kind: "bar", name: "Prices" }],
        ]);
        await work.think(300);
      });
      await back;
      await told(play, rest, "rest", "The product table is finished, with a chart of its own: five items, a hundred and ten dollars and twenty-five cents in all.");

      // A question: she only reads the sheet, and the stage does not turn.
      await play.wait(1500);
      await play.user("Tell me what you built.");
      await play.wait(90);
      const look = play.task("look", async (work) => {
        await work.think(630);
        await work.call("canvas_read", { instrument: "sheet", detail: "full" });
        await work.think(700);
      });
      await told(play, look, "look", "Three tables: this year's revenue with a chart, next year's forecast below it, and five products beside them, all in dollars.");
    },
  },
  {
    id: "pen",
    title: "A pen that vanishes, and a board to draw on",
    about: "Ring a figure and she says what it is; ring a row and say make this bold. Then the board: your line, her flow, her ring and her word.",
    /** @param {Play} play */
    async run(play) {
      await play.wait(900);
      await play.agent("Hi. What are we looking at today?");
      await play.wait(700);
      await play.user("Put the offsite budget on the sheet, four lines by quarter.");
      await play.wait(500);
      const said = play.agent("On it. Four lines, by quarter.");
      const budget = play.task("budget", async (work) => {
        await work.think(900);
        await work.call("sheet_write", {
          start: "A1",
          rows: ["Offsite | Q1 | Q2 | Q3 | Q4", "Venue | 4200 | 4200 | 5100 | 5100", "Catering | 3600 | 3600 | 4500 | 4500", "Travel | 10000 | 9300 | 6400 | 8150", "Workshops | 1500 | 3000 | 1500 | 3000"],
        });
        await work.think(2600);
        await work.call("sheet_format", { range: "A1:E1", bold: true });
        await work.think(2600);
        await work.call("sheet_format", { range: "B2:E5", number: "currency", decimals: 0 });
      });
      await said;
      await budget;
      await play.wait(500);
      await play.agent("Done. Four lines by quarter, and travel is the biggest.", { work: "budget" });

      // 1. The vanishing pen on the sheet, nothing said with it: she says what it is. (C4 is travel in Q2.)
      //    Where another instrument is in front (the demo played again, her calls on the sheet changing
      //    nothing and so bringing nothing forward), the person brings the Sheet in front first.
      await play.wait(1400);
      await play.front("sheet");
      await play.mark("Sheet1!C4");
      await play.wait(500);
      await play.agent("That's travel in the second quarter: nine thousand three hundred.");

      // 2. The pen meaning "this" in a request.
      await play.wait(1200);
      await play.mark("Sheet1!A3:E3");
      await play.wait(900);
      await play.user("Make this bold.");
      await play.wait(450);
      const bold = play.agent("On it, the catering row.");
      const row = play.task("bold", async (work) => {
        await work.think(2400);
        await work.call("sheet_format", { range: "A3:E3", bold: true });
      });
      await bold;
      await row;
      await play.wait(400);
      await play.agent("Catering is bold now.", { work: "bold" });

      // 3. The Board, and the person's own line on it, with the board's pen. The points are kept inside what an
      //    empty board shows at the smallest window (876 by 517 at 1280 by 800): the person draws where they see.
      await play.wait(1200);
      await play.front("board");
      await play.wait(800);
      await play.draw({ op: "ink", points: "120,400 330,385 560,410 800,390", color: "none" });
      await play.wait(600);

      // 4. She is asked for a flow, and draws it.
      await play.user("Draw how we get there, in three steps.");
      await play.wait(500);
      const on = play.agent("On it. Three steps.");
      const flow = play.task("flow", async (work) => {
        await work.think(900);
        await work.call("board_arrange", { group: "steps", layout: "flow", kind: "rect", at: "center", items: ["Book the venue", "Send the agenda", "Trim travel"] });
        await work.think(2600);
      });
      await on;
      await flow;
      await play.wait(400);
      await play.agent("There: book the venue, send the agenda, trim travel.", { work: "flow" });

      // 5. Her ring and her word, each drawn under her cursor.
      await play.wait(1200);
      await play.user("Ring the agenda, and put a word by my line: by Friday.");
      await play.wait(500);
      const sure = play.agent("On it, a ring and a word.");
      const drawing = play.task("ring", async (work) => {
        await work.think(900);
        await work.call("board_put", { id: "ring1", kind: "ring", to: "steps-2" });
        await work.think(2200);
        await work.call("board_put", { id: "when", kind: "word", text: "by Friday", to: "ink-1" });
        await work.think(1200);
      });
      await sure;
      await drawing;
      await play.wait(400);
      await play.agent("Ringed, and it says by Friday beside your line.", { work: "ring" });

      // 6. The vanishing pen on the board.
      await play.wait(1400);
      await play.mark("steps-3");
      await play.wait(500);
      await play.agent("That's the last step: trim travel.");
    },
  },
]);
