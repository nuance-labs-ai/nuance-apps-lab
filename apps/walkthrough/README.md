# Walkthrough

Ask how some code works, and get walked through it out loud.

You talk with a persona on a live call. When you ask about the code, the
persona hands the question to a model, **Claude Fable 5.2** unless the server
is told another, which reads the code,
picks the places that carry the answer and sends them back as a walkthrough:
a few stops, each a file, a range of lines and what to say about them, or one
part of the project and the words for it. The board shows the stop, and the
persona explains it aloud before the board moves to the next. You can cut in
at any point, ask about what is lit, point at something of your own and ask
about that, or drop in a file that is not part of the project.

The board is one place seen from three altitudes, and one control, **Map ·
Flow · Code**, moves between them at any moment. The Map is the project's
parts in their larger areas, and how they connect. The Flow is one
walkthrough as a chart of its stops, with what leads to each and where the
code decides. The Code is the files and a file's lines. A walkthrough is one
thing seen at all three: a path across the map, progress down the chart, lit
lines in the code.

The persona is a pair programmer, not a presenter. The two of you share the
board and either drives it: it follows her while she explains, going
somewhere of your own takes it, and one button hands it back. The altitude is
your lens and takes nothing: choose one while she drives, and her stops are
shown from there, with a mark in her violet on the altitude she would have
shown them at. Choose that one and the view is hers again. The page says who
has the board, in words, at every size.

The board can be read in the hand as well. With the call on a large screen
across the room, a phone or a tablet on the same network shows the board
alone, with her stop lit on both, and what you point at there goes with the
next question you ask her. On either screen a map, a chart or a drawing can
be drawn larger and moved about in.

The persona is the voice and the face. The model does the reading. The page
says which model that is, in text beside the persona's picture, because the
persona itself may not: the platform refuses a persona that names the AI
model or company behind it.

![Walkthrough during a call: the persona's picture, a walkthrough on the board, and the lines of the stop being explained lit](assets/screenshot.png)

*A real call, asked about this app's own source: the persona is explaining
the third of five stops of a walkthrough at the Code level, with the lines of
that stop lit.*

If you are new to this code, start with the [reading guide](docs/reading-guide.md), which traces one call end to end, lists the files to read first and defines the app's own words.

## Run it

```bash
npm install                                              # from the repository root
cp apps/walkthrough/.env.example apps/walkthrough/.env   # paste both keys
npm run build --workspace @nuance-app-library/walkthrough
node --env-file=apps/walkthrough/.env apps/walkthrough/server.mjs   # http://localhost:8834
```

A browser and a microphone. The page is drawn and measured in Chromium at
phone, tablet and desktop sizes, and written to load in Safari from 16.0. Without an Anthropic key the
server plays a fixed demo answer in place of the model; the page says "No
model connected: demo answers" and the persona says so aloud: the call, the
hand-off and the walkthrough all work, but nothing is read or explained.
`?dev` in the address prints what the page does in the console.

**Open a project.** Out of the box the page explains its own source, and any
other project on this computer can be opened from it, with nothing
restarted. While no call is on, the project's name in the board's row is a
button ("Walkthrough ⌄"), on the Project tab: it stays at the head of the
row when a file or a part is opened there, with that one's name after it. It
opens a sheet, "Open a project": a field for a folder on this computer
(`~/Documents/my-project`) with Open, the projects opened before under
"Recent", and the git checkouts that stand beside them under "On this
computer". Open, or a press on a row, goes to that project's page,
`/?project=<id>`: its files, its map, its questions. A reload keeps the
project, Back leaves it, and two tabs can be on two projects at once: each
tab's title names its project. A folder the server will not open is said
under the field, in a sentence, and on the board when an address named it.
In a call the name is words: the persona was told which project she
explains. `CODE_ROOT` names the project the server starts on, which is the
one a page shows when its address names none. The sheet is offered only to a
page opened on the computer the server runs on (see "Who may open and read
what"), and `PROJECTS=off` takes it away.

**Show the board on your phone.** The call, the microphone and her picture
stay on this screen; a phone or a tablet on the same network can show the
board alone, with her stop lit. Press "Show on your phone" at the end of the
page's bar. Where the bar is not drawn (one pane at a time, a phone on its
side, and in a call a wide window 800px tall or less) the same button stands
at the end of the board's head, as a phone's outline with those words as its
name. Its sheet lies over the board alone and asks first, every time: what a
phone that is let in can read, and that what it reads crosses your network
as it is. "Show the code" then shows a code to scan with the phone's
camera, as large as the board's height lets it be, and beside it an address
to type with six digits to type after it. Scanned, the code is put in the
field on the phone, and the board opens when the person presses Open the
board there; typed, the same press gives it. Either lets one phone in; "Add
another phone or tablet" shows a new code for the next, up to four. The
sheet lists who is in, each with Remove and with when it was let in, and
Stop showing puts them all out. A phone that was let in and shows the board
no more (it sleeps, its tab was closed) is still let in: the button then
says "Let in, not showing now", the sheet is named for the screens that show
the board, and with four let in the next code lets a phone in in the place
of the one that has shown the board for longest no more. A showing also
ends when this page is closed or reloaded, when the computer leaves that
network, and when no phone has been in touch for half an hour; the sheet
then says why. It does not end with the call. A phone that is put out, or
whose showing ended, is told so and says so in the board's place, with the
way in for a new code. The next showing is at the address the last one had
(the server asks for the same port again), so a phone's page that was left
open takes the new code where it stands, after Stop showing, a reload of
this page or a showing begun from another tab; where the board is at
another address by then, the phone says that it is not shown at this one,
and to scan the new code or type the address the sheet shows. A server that
stops says goodbye to nobody: the phone says that it lost the other screen,
and after twenty seconds what to check, the Wi-Fi and that the board is
still shown; the sheet here says that it cannot reach its server, and of no
phone that it shows the board. A feed that dies without a word is known in
twelve seconds: the server's beat on it is every five.

The phone shows the board and nothing of the conversation: the tabs, the
three altitudes, the files, her stop lit as she says it, that the model is
at work (reading, searching, drawing: not which file, which lines or which
words), and one line over the board that says how the call stands. Her
words, the notebook, attached files, the box to type in and the
walkthrough's buttons stay on this screen. A file attached to a question is
shown here alone: a stop in one is on the phone as a stop in "an attached
file", with a sentence in the file's place, and lines pointed at in it are
pointed at here only. On a phone the stop's card holds two lines of her
words for the stop, and More opens the note, to two fifths of the board at
the most. The phone's board follows her, or
the person looks around ("Stay here", then "Back to Mira"), and nothing done
on it moves the board here. Its diagrams are drawn larger and moved about in
there as they are here, by two fingers and one, and on
a phone the map is the wider board's picture, every link of it, to move
about in. The size a diagram is drawn at is each screen's own, as its scroll
is: nothing of it travels either way. What the person says or types of the
board here ("show me the map", "you drive") moves both. What is pointed at on the phone
is the person's one pick on both screens: it is marked here, the typed box
asks about it, and it goes with the next question asked here. The persona is
told nothing of a second screen, but for one quiet line on a project
started here.

The page the phone opens is a built file: after `npm run build` it is
served; without a build the sheet says that the page has not been built and
what to run. `SHARE=off` takes the button away, and a deployed server has
none. To try it with no phone, start the server with `SHARE_HOST=127.0.0.1`
and open the address the sheet shows in a second window of this computer's
browser, made as narrow as a phone: nothing then listens on your network.

## Environment

| Variable | Required | What it is |
| --- | --- | --- |
| `NUANCE_API_KEY` | yes | A platform API key (`nk_…`), to mint the persona's session. Read by `server.mjs` only. |
| `NUANCE_API_HOST` | no | The API host. Leave it out with a production key. |
| `ANTHROPIC_API_KEY` | for the model | The key the Anthropic SDK calls the model with. Left out, a fixed demo answer plays. |
| `BRAIN_MODEL` | no | The model that does the thinking: `claude-fable-5-2` (the default) or `claude-opus-5-5`. The server does not start with a name it does not know. The page says which model it is under her picture; she is never told. |
| `CODE_ROOT` | no | The server's own project: the directory whose code is explained when the page's address names no project. Defaults to this app's own source. |
| `PROJECTS` | no | `off` stops the page from opening other projects: the server explains its own project and nothing else, to everyone, and says so as it starts. Left out, or written `on`, `true` or `1`, a page on this computer can open folders of it, unless `NODE_ENV` is `production`: a deployed server opens none. Any other word (`false`, `0`, `no`, a misspelling) is read as `off`. |
| `PROJECT_ROOTS` | no | More folders that a project may be opened in, beside your home folder: whole paths, separated by `:` (`;` on Windows). |
| `SHARE` | no | `off` stops the page from showing its board on a phone or a tablet: the page has no button for it, the server opens no second listener, and says so as it starts. Left out, or written `on`, `true` or `1`, a page on this computer can show its board to a phone on the same network, unless `NODE_ENV` is `production`. Any other word is read as `off`. `PROJECTS=off` does not close it. |
| `SHARE_HOST` | no | `127.0.0.1` keeps the second listener on this computer, for trying it with a browser or a simulator there: nothing then listens on your network. The tests and `scripts/shots.mjs` set it. Any other address closes the showing altogether. |
| `CALL_SECONDS` | no | Whole seconds from 60 to 3600: a making call ends after that long at most, ended by the page with the runtime's own words. Off when left out or anything else. It only ever shortens a call. |
| `DATA_ROOT` | no | The folder where the server keeps what it writes. Defaults to `data/` beside `server.mjs`. Neither it nor a folder inside it can be opened as a project. |
| `BRAIN_SPEED` | no | `fast` (the default) asks for the model in fast mode: the same model writing its answer sooner, at twice the price of each token. `standard` asks for neither. A turn that fast mode has no room for (its own rate limit, its capacity, an account that has none) goes on at standard speed, and the server's log says so; the two speeds share no cached prefix, so that turn reads the conversation at full price once. The server does not start with a word it does not know. |
| `BRAIN_FALLBACKS` | no | `off` stops another Claude model from answering a request the model's safety classifiers declined. On by default; the notebook says which model answered. |
| `MAKE` | no | `off` closes the page for something new and all making: no call is started there, nothing is started, written or stopped, no listener is opened for a made page, and the server says so as it starts. Left out, or written `on`, `true` or `1`, a page on this computer can start one, unless `PROJECTS` is off, `NODE_ENV` is `production` or no model is connected. Any other word is read as `off`. |
| `MAKE_ROOT` | no | Where the projects started here are made. Left out, `~/Walkthrough`, made when the first project is started and not before. It must stand where a project may be opened (inside the home folder or a `PROJECT_ROOTS` folder, no dotted part, not Library) and be neither `DATA_ROOT` nor `CODE_ROOT`, nor inside or around either; one that is not closes making, and the server says why as it starts. |
| `PRS` | no | `on` lets this computer's page open and read the pull requests of an opened project's GitHub repository, through `gh` and your own sign-in. Anything else, or left out, is off. Closed with `PROJECTS` off or `NODE_ENV` production. A project that is a folder inside its repository opens them too: its files are named from its folder, and the change's files outside it are shown apart, read only from the server's store. |
| `PR_ROOT` | no | Where the server keeps its copies of pull requests. Left out, `~/Walkthrough pull requests`. It must stand where a project may be opened (inside the home folder or a `PROJECT_ROOTS` folder, no dotted part, not Library), and be none of `DATA_ROOT`, `CODE_ROOT`, `MAKE_ROOT` and the repository that holds the server's own code, nor inside or around any of them; one that is not closes pull requests, and the server says why as it starts. |
| `BRAIN_MAX_TOKENS` | no | The most one request to the model may write, thinking included, in tokens. Defaults to 32000. |
| `HOST` | no | The address the server listens on. Defaults to `127.0.0.1`: this computer alone. Any other address lets other computers reach the page, the code under `CODE_ROOT` and the model on your key, so set `PROJECTS=off` and `SHARE=off` with it. |
| `PORT` | no | Defaults to 8834. |
| `DEBUG` | no | `1` prints what the page reports. |

**What `CODE_ROOT` exposes.** Anyone who can reach the server can read the
files under it, through the page and through the model. In a git checkout
those are the files git tracks or would track, so what the project ignores
stays out. Any other folder is walked, past the usual build and dependency
folders and every folder whose name begins with a dot (but for the few that
projects keep files of their own in: `.github`, `.gitlab`, `.circleci`,
`.devcontainer`, `.husky`, `.storybook`); a git checkout inside it is listed
through git, as it would be opened by itself. Either way `.env` files, keys
and certificates, the files that tools keep passwords and tokens in,
binaries, lock files and files over 400 KB are never listed, and only a
listed file can be read. A link is never a file of the project, and nothing
behind a link is: what it points at may stand outside the directory, or be a
file the project keeps out. Each path is looked at on the disk when it is
listed and again when it is read, so a path git names that leads out of the
checkout, and a folder that became a link since, are not read either. A
project of more than 6,000 files is listed as far as its first 6,000, by
path, and the page says so ("6,000 of 6,500 files"): the rest is read by
neither the page nor the model. Point it only at code you would show whoever
can open the page.

**Who may open and read what.** The server's own project is anyone's who can
reach the server, as above. Every other project is this computer's alone:
only a request from this computer can open a folder, list the projects, or
read a project that was opened. More than the person at this computer can
reach the server (it may be deployed, and any page open in a browser here
can send a request to localhost), so a request counts as this computer's
only when all of these hold:

- its socket's remote address is loopback (`127.0.0.1`, `::1`,
  `::ffff:127.0.0.1`);
- its `Host` header names `localhost`, `127.0.0.1` or `[::1]`, on any port,
  which a page whose name was pointed at this computer cannot say;
- no proxy has marked it as passed on (`Forwarded`, `Via`,
  `X-Forwarded-For` and the rest of that family, `X-Real-IP`,
  `X-Original-…`, `CF-Connecting-IP`, `True-Client-IP`): a proxy or a tunnel
  that runs on this computer sends on what came from elsewhere, and to the
  server its requests come from this computer too;
- what it says of the page that sent it names no other page than this
  server's: its `Origin`, when it sends one, is the origin of the server it
  arrived at, and a request that opens a folder must send it; its
  `Sec-Fetch-Site`, the browser's own word, says `same-origin`; and its
  `Referer` is an address of this server;
- something says that this server's page sent it: that word of the
  browser's, that `Origin`, or the mark the page itself writes on what it
  asks about a project (the header `X-Walkthrough: page`). A browser that
  writes neither of the first two on a `GET` (Safari before 16.4) sends the
  same bare request for a picture or a script on another site's page, and
  such a page cannot write the mark without asking the server first, which
  answers no such asking.

Nothing a request says of itself makes it this computer's when its socket
or its `Host` say otherwise: whoever writes a proxy's mark, the browser's
word or the page's mark on a request gains nothing by it. An address typed
into the browser and a bare `curl` are not the page's, and are told what
everyone is told: add `-H 'X-Walkthrough: page'` to ask as the page does.
Every other request is told the server's own project and nothing more:
`GET /projects` answers `open: false` with no list and no path, and any other
project is a 404. The page itself is sent with
`Content-Security-Policy: frame-ancestors 'self'; frame-src 'self'`, so no
other site can hold it in a frame and have it ask for a project with nobody
looking, and no frame in it loads anything but this server's: a piece on the
board, written into its frame, cannot lead that frame to another site. A
page with no origin of its own (one opened from a file, or a frame another
site has sandboxed) writes `Origin: null`: it may read what anyone may, and
is refused whatever starts a session, asks the model, draws the map, opens
a folder or shows the board (`mayAsk` in `server.mjs`). A request that
names no origin at all is no page's.

A folder may be opened when it stands inside your home folder, or inside a
folder named in `PROJECT_ROOTS`, and is neither of those itself; when no
part of its path from there down begins with a dot, and it is not in the
home folder's `Library`; when it is not the folder the server keeps its own
files in, nor inside it; and when it holds at least one file that the rules
for `CODE_ROOT` list. Links are followed first, so none leads out of those
places. Inside an opened folder the same rules hold as for `CODE_ROOT`, and
no link in it is read. The model and the persona are told a project's name
and the paths inside it, never where the folder is on this computer.

A page that names a project in its address has opened it, and that goes
for a git checkout the sheet lists under "On this computer" that nobody has
opened yet. So a link on another site to this server's page, followed in
the browser's own window, opens the checkout it names, if it is one of
those: whoever wrote the link must know the folder's whole path, the folder
is listed and shown to the person at this computer, and nothing in it is
run.

`PROJECTS=off` closes all of it, and so does `NODE_ENV=production`: a
deployed server opens no project but its own, whatever stands in front of
it. The page `npm run dev` serves reaches the server through Vite's proxy,
which may be told to listen to the network and writes the server's own name
as the `Host`; `vite.config.js` has it mark what it passes on, so that page
shows the server's own project and opens no other.

Two things the rule cannot tell from this computer's own browser, so set
`PROJECTS=off` where either holds, before the port is shared. The first is
anything on this computer that passes requests on to the port and marks
none of them: a proxy that writes `localhost` as the `Host` (nginx's
`proxy_pass` with no headers set, Apache with `ProxyAddHeaders Off`), one
that keeps the `Host` it was given and adds nothing (HAProxy without
`option forwardfor`), or a forward of the port itself (`ssh -L` or `-R`,
`socat`, a TCP tunnel, a port shared from an editor). Whoever is at the far
end of it can write `Host: localhost` and this server's own `Origin`, and is
taken for this computer: they can list the projects, open a folder and read
it. Microsoft's dev tunnels and VS Code's port forwarding write `localhost`
as the `Host` and the `Origin` by default, so nothing but a mark they may
add stands between them and this. The second: on a computer that other
people have accounts on, any of them can reach the port and so open what
you can. Set `SHARE=off` there too: whoever is taken for this computer's
page can begin a showing.

**What leaves this computer.** Three things leave this computer: the call, to
the voice platform; what the model is asked, to the model; and what the board
shows, to a phone you let in. With `PRS` on, a fourth: reads of GitHub by your
own `gh`, each for one of three things: who you are, once as the server starts
(`gh auth status` and `gh api user`); a pull request of a project you opened,
when you open it; and, while its card shows, whether its head has moved, at
most once a minute. Nothing is sent to GitHub, only read, and the server never
holds your token. The model is never told a path under `PR_ROOT`, the
remote's address or a token.

**A phone or a tablet let in.** Nothing of this server listens on the
network. When this computer's own page asks, by a press in its sheet, the
server opens a second listener for that one showing: on the private IPv4
address of this computer that a phone on its network can reach (never a
VPN's; with several, the one this computer's traffic leaves by), on a port
the system gives, and from then on the port the last showing on that
address had, for as long as nothing else has taken it. It serves the phone's page and the built files that page
is made of, held in memory as they were when the showing began, and no
other built file: not the call's script, its stylesheet or her pictures.
Where the phone's page has not been built it listens nowhere, and the page
that asked is told so. Beside the page it serves the way in and, to a phone
let in, the board as this page says it and the files and the map of the
project on this board, by the rules of "What `CODE_ROOT` exposes". It has no
other route: no session, no question, no drawing, no other project, no
list. While the board has a pull request open, the phone's board says "The
pull request is on the main screen", and it is given nothing of it: no stop,
no code at a commit, no card.

A phone is let in by the code on the large screen: six digits, good for
one phone, for five minutes and five wrong tries; twenty wrong tries end the
showing. Four phones are in at the most: with four in, a code lets the next
one in only in the place of one that follows the board no more, the one that
has not for longest, which is put out; four that all follow leave no place.
Scanned, the code is the fragment of the address, which no server
is sent; the phone's page takes it out of the address, puts it in its field
and gives it only when the person presses Open the board, so a link from
another site can neither let that site's reader in nor spend the code's
tries. The page gives the code once for a token of its own, keeps the token
for that tab alone, and sends it in the `Authorization` header: never in an
address. A request is a phone's only when it came to that listener by the
listener's own address, passed on by no proxy, from no other site's page,
with a phone's token, from the address that phone joined from. The phone is
told the project's name, not where it is.

What travels to a phone is what this page tells its own board, as facts:
the call's state and the persona's name, the map, each walkthrough and
drawing as it is made, with the project's own files that a walkthrough's
stops name, as this page read them then, the stop in play, that the model
is at work, in one line, and what is pointed at. Nothing else of the
conversation travels: no caption, no line of the notebook, no transcript,
no thread, no token and no folder's path. None of the model's steps does:
the line says that it is reading a file, searching the code or the web, or
listing files, and not which file, which lines, which words or which site;
what it makes for the board is named, as the board names it. No attached
file does, by name or by text: a stop in one is said as a stop in "an
attached file", its text is left out, the model reading it is "reading a
file", and lines pointed at in it are told to a phone as nothing pointed at
(`src/share/facts.js`). What a stop's own label and note say is the
model's, and is on the board. Nothing of how
either screen looks at the board travels either: the altitude a screen
chose, the tab it has in front, where a pane is scrolled and the size a
diagram is drawn at are that screen's own. One thing comes
back: what is pointed at there, as ids, a path and line numbers, to this
page alone, which holds it to what its own board holds (a part or a link of
the map in force, a stop of a walkthrough on the board, lines a listed file
has) before it reaches the board or the persona. What stands on the shown
board is kept in the server's memory while the showing lasts, and nowhere
else. Everyone else is where they were: the server's own listener is on
127.0.0.1 with every rule above unchanged, a phone's token is nothing there,
and another page of this computer is told nothing of a showing that is on.

The listener is held to what a phone needs. It answers 600 requests a
minute from one address, ten tries at a code, and for one phone twelve
feeds and sixty picks; a request cut short before its body is whole is
answered nothing and spends nothing; a feed that has nothing to say says
that it is still there every five seconds, and a phone that hears nothing
for twelve asks again; a connection that takes nothing of
what is written to it is dropped within a minute and a half; and a board
too large to keep (24 MB of facts) gives up the files' texts that were kept
with its walkthroughs, oldest first. What the page says of its board goes to the server's own
listener, from the page that began the showing alone, by a name only that
page holds. A showing that ends is told to every phone with why (stopped,
removed, the board now shown from another tab, the computer gone from the
network, nobody in touch for half an hour, too many wrong codes); a server
that stops tells nobody, and a phone then finds out by asking. The first
request that reaches the listener by its own address is told to the page
that shows the board, once: its sheet then no longer says that nothing has
reached this computer, whoever is slow to type the code.

**What crosses the network crosses it as it is.** The phone's page is plain
http: no certificate a phone trusts can be had for a private address.
Whoever can read the network's traffic can read what the phone reads, and
take its place, while the board is shown; they get no further than that one
project's listed files and the board. Show the board on a network you
trust, or on your phone's hotspot. A browser gives a page loaded that way
less, so the phone's page keeps no screen awake: the phone sleeps by its own
timer, and the page comes back without a word, saying that it lost the
other screen only when it stays lost for two seconds.

The code is only ever read. Git is run on a folder with whatever the
folder's own configuration would have git run turned off: a program that
watches the files, git's own watcher, and, in a checkout that says it lacks
objects, the program it names to fetch them with. Git fetches nothing and
writes nothing there, so a checkout that came out of an archive is listed
like any other. When you open a pull request, the server fetches its commits
from GitHub, as you, through your own GitHub sign-in, into a store of its own
under `PR_ROOT`. The store borrows your checkout's history: git reads its
objects, and its list of branches when it fetches, and writes nothing there.
What the server keeps goes under `apps/walkthrough/data/`
(or the folder `DATA_ROOT` names), which the repository ignores and which is
never listed as code, though it sits inside this app's own source: the maps
drawn of each project, each project's in a folder of its own, and
`projects.json`, the 24 projects opened last, each with its id, its folder's
path, its name and when it was opened. A project whose folder is gone is
dropped from that list when it is read.

