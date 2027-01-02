---
title: Feature reference — parallel terminals, worktrees, cost, phone
nav_title: Feature reference
layout: default
parent: Essentials
grand_parent: English
nav_order: 6
description: "Every MulmoTerminal feature: parallel terminals, the cockpit roster, git worktrees, the GUI panel, phone push, and Claude Code / Codex support."
---

# Feature reference
{: .no_toc }

MulmoTerminal — a browser terminal for parallel coding agents — organized by the **four pillars** (Supervise / See / Automate & investigate / Extend). For how to use them, see [Basics](basics.html) and [Scenarios](scenarios.html).

- TOC
{:toc}

---

## 1. Supervise — a cockpit for parallel agents

| Feature | Description |
|---|---|
| Parallel terminals | Up to **9 cells** per page; overflow adds a new **page (tab)**. Cells can be ordered so the ones that need you come first ([Cell order](ordering.html)) |
| Status colors + sound | Working (blue) / **awaiting input (amber)** / **done, review it (green ring)** / idle. Know you've been "called" without watching |
| Cockpit roster | While zoomed with **Expand**, a **one-row-per-session text list** beside the terminal (directory, AI summary, prompt, latest reply, status word). Click a row to swap; **Show list roster / Show thumbnail strip** toggles the thumbnail filmstrip |
| Keyboard: switch the enlarged terminal | While zoomed, bound keys walk the enlargement along the on-screen order. **Opt-in — nothing is bound by default**; add a `keymap` to `config.json` ([config](config.html#keymap)) |
| Rate-limit gauge | The **5h / 7d** windows your Claude (and Codex) subscription shares across every session, always visible in the grid header. Shown only once an agent reports; hover for when each window resets. When several tools are on the row, each set of figures carries its tool's mark. **When it cannot be shown, it says why** — no `claude` on PATH, an account with no windows (API-key billing), a check waiting on Claude Code's trust prompt (run `claude` once in the check's own folder, `~/.mulmoterminal/probe`, and accept it), or one that got no answer and is retrying. A reading it can no longer vouch for is dropped rather than drawn as current. With [a second subscription](accounts.html) configured (beta), each account's windows sit beside the default login's, named with the account |
| Machine load | The **load average** of the machine your sessions run on, beside those windows, as a **percentage of its cores** — `load 334%` is a 20-core machine with 66.8 runnable processes. 100% means every core has work queued and starting another agent slows the ones already running (amber); 200% means everything is waiting for a core (red). Hover for the raw 1 / 5 / 15-minute figures, the core count and the multiplier (`3.3x`). Refreshed every 10 seconds. A host that keeps no load average — Windows — shows nothing rather than 0%. Switch it off in Settings under **Grid header read-outs** |
| Search box | Off by default. Switch on **Search box** in Settings under **Grid header read-outs** and the middle of the top bar shows, on every screen, a search box that opens the command palette — the same palette the Commands button and its key open |
| Add / close / reorder cells | **New terminal**, each cell's close button, and in **Manual** order the **‹** / **›** buttons on its header. The order is **Attention first**, **Manual** or **Project priority** → [Cell order](ordering.html) |
| Set a terminal aside | The bed button (a person asleep) in a cell's header **sinks it** — the tile, its filmstrip thumbnail and its roster row all fade, and the flame of a busy session stops moving. It stays **connected and keeps its whole history**, so there is no need to `/clear` a cell just to quiet it down. Survives a reload. **Enlarging it keeps it faded**, so you can read a set-aside session without waking it. **Typing into it wakes it**; clicking or scrolling to read it does not. A cell that **stops for a permission prompt comes back to full strength on its own**; a merely finished turn does not |
| Seven kinds of notification sound | Besides finished and input-waiting: a Run cell succeeding or failing, a session exiting, a PR going red, and a hidden background worker that ended without finishing. **Only the first two are on by default**; the rest are opt-in ([config](config.html#sounds)) |
| Worktree isolation | Git worktrees so many agents can run on the same repo without colliding (→ [Worktrees](worktree.html)) |
| Session persistence (tmux) | If tmux is available, each session runs inside tmux and **reconnects** across reloads and server restarts |
| Layout copy | Which cells the grid shows is kept in the browser, and a copy goes to `~/.mulmoterminal/grid-layout.json`. A browser that comes up without its own (a full disk, a cleared profile, the app opened at another address) shows a bar at the bottom — **Restore** opens those cells again, resuming each session from its conversation; **Dismiss** starts from the empty grid. Cells another tab is showing are left out. With two tabs of one browser open, a save in one keeps the cells the other has opened or closed since, so a reload shows the cells open in both. Each tab shows the other's new cells only after a reload |
| Link to a cell | `/terminals?host=<id>&session=<id>` brings forward a cell **this browser's grid already holds** — enlarged when the grid is zoomed, its page shown otherwise. With a cell order other than **Manual**, that page follows the cell through reorders until you click, type, scroll, paste or drop a file anywhere, the cells change, or a file or app preview is open. `host` is a `remoteHosts` id; leave it out for this machine. `?host=<id>` alone goes to that host's first cell. A session MulmoTerminal started on this machine that is still waiting for its cell gets it from the link, if the grid has room, and only that one. Any other link naming a cell the grid does not hold — or the right session on the wrong host — opens nothing and says so. Showing a cell does exactly what paging to it would, reconnecting its terminal included. The two keys leave the address at once, so a reload or **Back** does not jump again |
| Phone companion (RemoteHost) | **Web Push to your phone** on finished / input-waiting turns, plus **watch, reply, and start a new terminal** from the phone — with your own one-tap chips (→ [From your phone](phone.html)) |

## 2. See — what each agent is doing and where

| Feature | Description |
|---|---|
| That agent's current work | The header shows "what it's doing right now" |
| Session note | Your own one line about **what a cell is for** — everything else in the header is what the agent said, which stops telling cells apart once several are open. The pencil beside the header text opens a box (Enter saves, Esc cancels); while a note is set it replaces the header line, and the title it displaced moves to the tooltip. The note is also the session's name in the launcher's session list and on the phone. Kept per session: close the cell, restart the server, resume that session and it comes back |
| Conversation name | The name you give a Claude conversation with `/rename` is its name here too — on the cell header, the roster row, the launcher's resume list, the command palette and its recently-closed entries. Your own session note still comes first, and the name it displaces moves to the tooltip. Renaming replaces it, `/rename` with nothing after it removes it, and a `/clear`ed conversation starts without one. An Antigravity conversation's name shows the same way: the one you give it with `/rename`, or until then the title agy writes for it after its first reply. So does a Codex conversation's: the name from `/rename`, or until then the one Codex gives it itself. A new name for a Codex conversation reaches the cell header within a few seconds |
| Git status chip | `⎇ branch ●changes ↑ahead ↓behind`, always shown |
| PR phase / work phase | Each roster row badges the branch's **PR state** (draft / CI fail / changes / ready / merged …) and the work phase (planning / editing) |
| Model / context size | e.g. `Opus · ctx 35%` — the active model and how full the context is. Click the chip to show the tokens left instead (`ctx 130k left`); the choice applies to every cell and is remembered in this browser, and the tooltip carries both readings |
| Activity timeline | Tool-call history (Bash / Read / Edit …) shown newest-first in a modal — in the cell header's **History** menu, with the prompts and conversation panes below |
| Prompts pane | The prompts **you** sent this session, newest first, in a pane beside the cell (or to the right of the tiled grid) — the mirror of the timeline above (what the agent ran vs. what you asked for). Read-only, keeps up while left open, Claude and Codex |
| Conversation pane | The session's **conversation as turns**, beside the enlarged terminal (the expand button covers the terminal; [a setting](config.html#conversation-pane-covers-terminal) opens it that way) — read from the agent's own transcript, not the screen, so you can read what has already scrolled off. **Scroll up to walk back to the first turn**, a page at a time. Also reached from the terminal: scrolled to the top of the cell's history (or back inside a full-screen agent), a button **Earlier messages in the conversation view** opens it. A frame per speaker (you / the agent, named), the reply as **rendered markdown** (a **link to a file opens in the right pane**, as the path clicked in the terminal would; a web link still opens a browser tab), and the tool traffic **folded to one line** saying what ran. A snapshot with a reload, not a live tail. Claude, Codex, Cursor, Copilot, Grok, Antigravity, Muse |
| Chat view | The chat button on a **Claude** cell's header (the one agent that reports, in every session, being stuck on a dialog; the others keep the terminal, since a message could land in an approval prompt the chat hides) shows the session as a **chat over the terminal**: the conversation above, a message box below. The same session — the terminal stays connected underneath, and **Terminal** puts it back. It **follows the running turn** (re-read about every 1.5 s; a reply appears a message at a time). **Enter sends**, Shift+Enter adds a line, and an IME's confirming Enter does not send. The message is typed by the host, which refuses it while the session is waiting on a dialog (it stays in the box); for that reason the chat is offered on this machine's cells, not a remote host's. **Stop** sends Escape and then Ctrl-C (to empty Claude's input box) and shows the turn as stopped, without confirming that it stopped — check the terminal if it matters. A draft survives going to the terminal and back. An AskUserQuestion is answered with buttons above the message box, whatever `questionPaneEnabled` says; a permission prompt or anything else that exists only as a screen opens as a framed window onto the terminal over the chat, labelled **Answer here**, and closes once answered (a line under the chat still offers **Open terminal**); while a new session starts, the same window shows its start, labelled **Session start**. Shows the newest page only — older turns are in the Conversation pane. Remembered per cell |
| MulmoOffice | A **mode** that uses the app without the terminals. The name at the top left of the toolbar (**MulmoTerminal** / **MulmoOffice**) switches it, and switching to MulmoOffice this way opens **Documents** every time. `npx mulmoterminal@latest --office` and the `/office` address open it too, starting from Documents, Collections or the chat by what there is. In MulmoOffice the left of the toolbar lists two places in words, **Documents** and **Collections**, then **Chats**; the right end is the same in both modes. **Chats** is a menu: **New chat** first, then the earlier conversations; choosing one shows the app as **one chat with the agent** (the workspace's Claude cell in the chat view). A new chat also starts from **Make something new** in Documents. Documents and Collections each offer **examples to start from** (minutes, a report, an estimate, a summary table, a presentation; customers, tasks, expenses, inquiries): choosing one goes to the chat with the request written in the message box, to change and send. An empty place shows them as cards; a place with things in it shows one row of names, which the × puts away to a single **Show examples** button, remembered by the browser. A chat nothing has been said in shows the document examples as cards while its message box is empty, with a **Choose a file** button. A file dropped on an office chat, or chosen, is copied into the workspace (`data/attachments/`, the original untouched), and the chat then offers what to do with it by its kind: a chart or a summary of the figures for a spreadsheet, a summary or a report for a document, a summary or a new deck for slides, a description for an image. A `.pptx` is also saved as a PDF beside it when [LibreOffice](https://www.libreoffice.org/) is installed and can convert it, and the agent is given the PDF; when no PDF could be made (LibreOffice missing, or the conversion failed) the chat says so and the agent gets the `.pptx` itself. Choosing one puts the request, naming the file, in the message box, after anything already typed there. **Collections** opened here stays MulmoOffice, without the doors to feeds, the wiki and files. The first time in, it starts from Documents when there are some, from Collections when there are only those, and from Documents when there is neither; when neither has anything and a list could not be read, it stays in Chat. It never moves someone who has already started typing or clicking. What the agent makes in an office chat — a document, a spreadsheet, a deck — is kept under **Documents**: opening one goes back to the conversation about it that is still open — brought to the front when it is on screen, resumed in a cell of its own when it is not — and starts a new one, from the note the last one left, once that conversation has closed: a conversation closes when nothing has been written in it for 12 hours or its record passes 2 MB, never in the middle of a reply, and is decided when the document is opened; versions are recorded as you or the agent change it, and a change you make is told to the agent with your next message. The clock button on a row lists the versions kept (when, and whether you or the agent made it); **Restore** puts one back in the file as the newest version, so the one it replaces can be gone back to too, and the agent is told with your next message. The bin at the end of a row takes a document off the list after asking: its saved versions go, its file stays in the workspace. The grid and the office share one set of cells; each keeps its own view, and the office returns to the chat it showed last. When the chat on screen closes, another one takes its place, and with none left a new one starts |
| Copy the last code block | A cell-header button puts the **last fenced block of the latest reply** on the clipboard, taken from the agent's own transcript rather than the screen — so no line wrapping or leading spaces come with it and it pastes cleanly into Discord / Slack / email. Where the browser blocks clipboard access (any address that is not https or localhost, i.e. from your phone) it shows the block selected for copying by hand instead |
| Cost (estimated) | Approximate **session / today / this month** cost in settings |
| Worktree diff badge | Shows the amount of change on a worktree cell; click for the diff panel (→ [the diff badge](worktree.html#diff-badge)) |
| GUI panel | Renders diagrams, forms, images, and documents — plus HTML, **video/slides (MulmoCast)**, collections, and accounting — from the agent's tool calls (Claude / Codex both supported). Scenes Claude Code writes as Remotion components need packages you install: [MulmoCast videos](mulmocast.html#remotion) |
| Clickable file paths | A **file path an agent prints** in the terminal becomes a link, and what it opens depends on the file type → [clicking a file path](#file-links) |
| Cross-repo PRs / Issues view | All registered repos' **open PRs and issues** in the toolbar's full-screen Pull requests view |
| Wiki / Collections / Accounting / Files | In-app views: a Wiki (with a graph view), collections, accounting (opened from the top row of the Collections screen), and a **file explorer + editor** |
| Work from a collection | A chat started from a collection card runs **under the collection** instead of taking the screen to the grid. It is the same terminal either way — whichever view you have open drives it → [working from a collection](#collection-chat) |
| Summary when it hands back | A Claude session ends its reply with **what was asked, what it achieved, and what it left** whenever it finishes or stops to ask. Coming back to a cell later, that is the current state without scrolling back |
| See why a setting isn't working | Settings' **Directory settings** shows what each directory's `.mulmoterminal.json` actually puts in force, which file it came from, and **the keys dropped or never read** ([config](config.html#dir-settings-preview)) |
| Update notice | When a new version ships, the header shows an **update badge**; click it for the update command that fits your install (npm / git clone) |
| Question pane (opt-in) | When a Claude session stops to ask you something, its choices appear as **buttons in a pane** beside the enlarged terminal → [answering a question from the pane](#question-pane) |
| Stacked right panes | The right pane shows one pane at a time, but the panes you open **stack**: closing the one on top shows the one it covered (open the conversation over Files, close it, and Files is back). Opening a pane that is already in the stack moves it to the top. The stack survives a reload |

### Working from a collection
{: #collection-chat }

Pressing a collection's card action or a template starts a chat **in a pane under the collection**,
so you stay where you were instead of being taken to the grid.

It is not a copy. The chat is an ordinary grid cell, and the pane borrows it: whichever view you
have open is the one you type into, and switching between them keeps the scrollback, the input line
and everything else exactly as you left it. There is no "move it back" button because it never
left.

![The Errands collection listing three records, with a terminal in a pane below it: a tab strip naming two chats — one with an amber dot, waiting — a line of what the shown one is doing, and the cell's own header and terminal underneath](../images/collection-chat-pane.png)

- **Several chats per collection.** Asking a second thing while the first is still working adds a
  tab. Each tab carries a dot in the grid's own colours — amber when the agent is waiting on you,
  grey while it works — and the one you are looking at shows a line of what it is doing.
- **The Collections button counts them**, so a chat running behind that door is visible from the
  grid.
- **Under the collection or beside it.** The button at the right of the tab strip moves the
  terminal between the two: under it when the collection is a list you are scanning, beside it when
  you are reading one record and talking about it. The choice is remembered, and each position keeps
  its own size.

  ![The same Errands collection with the chat docked to the right instead: the records keep the left two thirds of the window and the terminal runs full height down the right, answering which errand is due first](../images/collection-chat-pane-side.png)

- **Drag the divider** to give the terminal more or less room; the size is remembered per position.
  Arrow keys work on it too — up and down under the collection, left and right beside it.
- **Closing** is the cell's own power button, in the pane or in the grid —
  the same terminal, so the same button.
- **A reload keeps them.** The chats are grid cells and survive it anyway; the collection they
  belong to is remembered alongside.

### Answering a question from the pane
{: #question-pane }

A Claude session that stops to ask something puts a dialog in the terminal that you answer with the
arrow keys. Turn on **Settings → Terminal keys → Question pane** and the same choices also appear as
buttons beside the enlarged terminal.

![Settings, Terminal keys — the Question pane checkbox beside Copy on select](../images/question-pane-setting.png)

The pane opens by itself on the enlarged cell the moment the question arrives, and closes as soon as
it is answered, showing again whichever pane it covered. A question that arrives while its cell is tiled opens when you enlarge that cell —
there is no button for it, because there is nothing to open when nothing is being asked.

![A three-part question: the terminal on the left still showing its own dialog, the pane on the right offering the same choices as buttons with a Send button](../images/question-pane.png)

**The dialog does not go away, and the pane does not replace it.** Picking here presses the arrow
keys and Enter in the real dialog on the left, so whichever end you answer at wins and someone who
prefers the keyboard notices no difference. That is also why the pane can only offer what the
dialog's own list holds: **Chat about this** stays in the terminal.

**Answering in your own words** works when there is a single question and it takes one answer: a
text box appears under the buttons, and what you write goes into the dialog's own **Type something**
row. It is not offered for several questions at once, or for a multi-select one — the keystrokes
would stop somewhere that is not an answer.

- **Claude sessions only.** The choices arrive on Claude Code's own hooks, so a codex or shell cell
  never opens the pane.
- **One question is answered by the click.** Ask several at once — as the screenshot does — and each
  gets its own group, multi-select questions take as many as you like, and **Send** goes when every
  question has an answer.
- Off unless you turn it on: it lets a pane type into your terminal, which is not something to
  arrive by default.

### Clicking a file path
{: #file-links }

A file path an agent prints in the terminal becomes a link. Windows paths with `\` (`C:\work\a.ts`)
work too, and so does a path with a space in a folder name when it is inside quotes, backticks or
brackets, as in `Read(/Users/me/My Docs/a.md)`.

**The Files pane takes the click first.** When the pane is beside the terminal that printed the path
— beside an enlarged cell, or beside the tile on the tiled grid — the file opens there: an image as a
picture, a PDF in a frame, a video or audio file in a player, an HTML page in its Preview, text in the
editor. On the tiled grid the pane opens beside that tile if it is not there yet. To send tiled-grid
clicks to the places below instead, turn off **Clicked paths open the pane** in
**Settings → Terminal keys**.

**Otherwise it opens by file type:**

| File | Opens as |
|---|---|
| `.md` | rendered, in a new tab |
| `.json` | indented, in a new tab |
| `.gatecrasher/policy.json` | a [gatecrasher](https://github.com/receptron/gatecrasher) access policy as its who-can-do-what table, in a new tab |
| `.csv` / `.tsv` | a table, in a new tab |
| `.html` | the rendered page, in a new tab |
| source code, `.txt` | the app's **Files** view, ready to edit |
| images, PDF, video | as they are |
| anything a tab cannot show (`.xlsx`, `.zip`, a `Makefile`) | the **Files** view, which offers **Open in OS** instead of a download |

The new tabs for Markdown, JSON and tables have a toolbar that switches to the file's source and
copies either.

- **A line number after the path** — `src/a.ts:42`, `:42:7`, or tsc's `(12,5)` — opens the file as
  text at that line in the Files pane or view. Images, PDFs, video and audio still open as themselves,
  and a new tab ignores the line.
- **Right-click the path** for a menu: open in the pane, open in a new tab, open in the Files view,
  show it in the OS file manager (Finder, Explorer) with the file selected, or copy the absolute path.
  **Show in folder** works for a file outside the working directory too, and is how a file the agent
  wrote gets dragged into an upload form or a chat.
- **A file outside the session's working directory** opens too. Markdown, JSON, a table or source
  opens in the Files pane on its own: the tree stays where it is, an arrow before the name marks it as
  outside, and it is saved to its own folder. An HTML page, SVG, image, PDF, video or audio file outside
  opens there too, shown through a one-file link (so an image beside such a page does not load); with
  no pane to take the click, it opens in a new tab.
- **The files the agent's last reply names** are listed in a strip at the top of the Files pane:
  links and paths from that reply, only the ones that exist, each by its file name (hover for the full
  path); with none it says so. Nothing opens by itself; click one to open it as if you had clicked that path in the terminal.
  The list is read again when the agent finishes a turn, and from the refresh button at its end (Grok
  and Muse report no turn end, so for them use the button). Local cells only.

The full list: [what a clicked path opens](https://github.com/receptron/mulmoterminal#clicking-a-file-path).

### Editing files beside a terminal

Click the directory path in a cell's second header row and pick **Browse files in the app**. The
file explorer + editor opens beside the terminal (to the right of the grid when the cell is tiled),
rooted at that cell's directory and unable to reach above it. Drag the divider to resize, or focus it and use
←/→, Home, End. It works in both zoomed layouts, follows the enlargement as you move between
terminals, and remembers **whether it was open, how wide, which file you had open, and which
folders you had expanded** — so **a page reload puts the file back**. That restore is handed out
once per directory, so a second terminal in the same repository still starts on its own empty tree.

**More than one file, as tabs.** A plain click replaces the file you are on. **Cmd+click** a file
(Ctrl+click on Windows and Linux), or pick **Open in a new tab** from its right-click menu, to keep
both: a row of tabs appears under the header. A path clicked in a terminal works the same way:
Cmd+click (Ctrl+click) opens it in a new tab instead of replacing the one in front. Switching tabs saves the file you leave, and each tab
comes back where you were in it. The tree follows the tab in front, opening its folders. Close a
tab with its **×**, a middle click, or **Delete**.

**New, rename and delete from the tree.** A row's right-click menu ends with **New file…** and
**New folder…** (in that folder, or beside a file), **Rename…**, and **Move to Trash**. A renamed
file keeps its tab under the new name; a trashed one's tab closes. Delete goes to the system Trash
(macOS, and the freedesktop Trash on Linux), so nothing is gone for good: on Linux the file manager
restores it, and on macOS you drag it back out of the Trash (Finder's Put Back does not know where it
came from). Where the Trash is not known
(Windows), there is no delete in the menu. Everything stays inside the pane's folder: a link that
points outside is renamed or trashed as a link, and nothing is made through it.

**The tree shows what git sees.** In a git repository, changed files are marked as in VS Code —
`M` modified, `A` added, `U` untracked, `R` renamed — and a folder holding changes gets a dot, so you
can see where an agent has been writing without opening every folder. In the editor, a bar beside
each line marks what changed since the last commit (green new, amber changed, a notch where lines
went); **Changes** in the header shows the removed lines in place too. **History** lists the earlier
versions kept of the file — taken when it is opened here, when a change on disk reloads it, and before
a save replaces it; the newest few — and each can be
**compared** (the marks are then drawn against that version, with a banner saying so) or **restored**
(the text becomes that version as an edit you can undo; unsaved edits are kept as a version first). A file an agent rewrote without it ever being open here has no version from before.

The same editor also opens full-screen from the toolbar's **Files** button.

**Copy the whole file.** The copy button in the header (the two-sheets icon) puts the file's text on the clipboard — what the editor holds, unsaved edits included — and says so with its line count and first line. A selection you drag with the mouse across the line numbers copies the numbers rather than the text, so use this button for the whole file.

**Download a file.** The download button in the header, or **Download** on a file's right-click menu, saves the file to the device the app is open on. Use it when the file is on another machine: a remote host's cell, or the desktop while you have the app open on a phone. What is saved is the file on disk, so save first to include an edit. It is for files under the pane's folder, not for whole folders, and that folder must be the workspace or one a session is open in.

**The Preview in a tab of its own.** The open-in-new button in the header (an arrow leaving a box) opens the file's Preview in a new browser tab. It is there for Markdown, JSON, CSV/TSV and a gatecrasher policy, and what opens is the same document a clicked path opens: the rendering with a toolbar that switches to the file's source and copies either. On an HTML page or an SVG it opens the file itself, sandboxed as in the Preview. The tab shows the file as saved, so save first to see an edit there. A file in a remote host's cell has the button too, except for an HTML page.

**Recently opened files.** The clock button in the header lists the files opened in this folder, newest first, with the one open now marked — so a file whose tab you closed is one click away. The list is kept in this browser, per folder, across reloads. It is not **History**, which lists earlier versions of the one file that is open.

**The editor colours the language it is showing.** Markdown, JS/TS and JSON are always ready;
HTML (including `.vue`, `.svelte` and `.astro`), CSS/SCSS, YAML, XML/SVG, Python, Rust, Go,
Java/Kotlin, C/C++/Objective-C, PHP and SQL are fetched the first time you open one — so such a
file may appear as plain text for a moment before the colours arrive. Anything else stays plain.

![The Files view with a .vue file open — the file tree on the left, and the editor colouring imports, types and strings](../images/editor-syntax-highlight.png)

**An outline of a Markdown file.** The **Outline** button (the list icon) in the header lists the file's headings, indented by level — in the editor, the one you are reading is marked — and picking one puts it at the top: the line in the editor, or the heading in the Preview. Headings inside code fences, HTML comments and the front matter are not listed, nor are headings inside quotes or lists.

**Editor and Preview side by side.** For a Markdown file, the button beside **Preview** (the split icon) shows the editor on the left and the Preview on the right. As you scroll the editor, the Preview follows the heading you are under — by heading, not by line, so within a section the two scroll on their own. The Preview shows the file as saved: an edit reaches it on the next save. Press the button again to go back to the editor alone. With the **Canvas** view on, the same button puts the editor beside the Canvas view instead; it shows the saved file too, and redraws when you save. A MulmoScript in the Canvas view also redraws when something outside the app rewrites the file — an editor, git, or the agent — while an edit you make in the view itself does not redraw it under you.

**HTML pages, images, PDFs, video and audio open in the pane.** An `.html` file gets a **Preview** that shows the page
itself (sandboxed: its scripts run but cannot fetch; images beside it load for a page in the cell's
folder, a relative stylesheet or script does not), and a link in it to another site (`http://`, `https://`) opens in a new browser tab; an `.svg` previews as its picture; a PNG, JPEG, GIF or WebP shows as the image; a PDF shows in a frame, and a video or audio file plays
with the browser's controls (seeking works whatever its size). A text file too large to edit still
offers **Open in OS**; an HTML page that large shows in its Preview alone, with no editor, wherever its Preview can load.
A `.csv` or `.tsv` previews as a table in the app's colours, and a `.json` as indented JSON. Clicking such a path in a terminal
opens it here, drawn, when the pane is up.

**Hand the selected lines to the agent.** The **@** button in the header (or the `files-insert-selection` key) puts the selected lines at the prompt of the terminal beside the pane as `@src/a.ts#L10-20` — the form Claude Code's IDE integration uses. Nothing is sent, so you can go on to say what to do with them. With nothing selected — or in Preview — it inserts the file alone. Unsaved edits are saved first, so the line numbers match the file the agent reads. It is Claude Code's form; another agent sees it as plain text.

**Canvas shows the open file inside the pane.** For a Markdown, HTML, MulmoScript or ShapeScript (`.shape`) file, **Canvas** in the pane's header (or **Open in the Canvas** on a row) switches the file to the view the Canvas draws it with, with the tree still beside it (a `.json` counts as a MulmoScript only when its top level has a `$mulmocast` key; any other JSON keeps the editor and its Preview); press **Canvas** again to go back to the editor. Unsaved edits are saved first. Nothing is added to the cell's own Canvas. Only in the pane beside a cell — the full-screen file view keeps Preview.

**A folder as a gallery.** Right-click a folder and choose **Open as gallery** to see its pictures (SVG too), videos, sounds and PDFs at once, in name order. Only that folder's own files are shown, not its subfolders, and a large folder shows a page at a time with **Show more**. Videos and sounds play inside their tile, one at a time. Click a tile (or its name) to see it large: **←** / **→** move through the folder, **Esc** goes back to the grid and **Esc** again closes the gallery. Opening a file closes it too.

**A file in an app.** Right-click a photo (JPEG, PNG, WebP, AVIF, GIF or BMP) and choose **Open in retouchPhoto**: the photo retouch opens on that cell's Canvas with the photo, without asking the agent. Right-click a video (MP4, WebM or MOV) and choose **Open in editVideo** to start a video edit from the whole video, as one clip the length of the file. The entry appears only in the pane beside a cell, and only for an app that says it opens that kind of file and that the cell can use.

**The same, from the preview.** Click a photo to preview it and an **Open in retouchPhoto** button sits next to **Open in OS** under the picture; every app that opens the file gets one, under the same conditions as the right-click entry (a cell beside the pane, a file on this machine).

**With no file open, the file area shows a folder.** At first it is the pane's own folder; click a folder in the tree and it shows that one (a click while a file is open is remembered and shown when the last tab closes). **List** shows each entry with its size: a folder row shows that folder and opens the tree down to it, where its row is highlighted as the open file's is, a file row opens the file (**Cmd**/**Ctrl**+click opens it in a tab of its own). **Gallery** shows the pictures, videos, sounds and PDFs as tiles, like **Open as gallery** but in place, so **Esc** does not close it. The choice is kept in this browser. **Include subfolders** also reads the folders a few levels below, up to a limit and skipping dot-folders and `node_modules`, each under its own heading; in the large view **←** / **→** walk across all of them. **Up one folder** goes to the folder above, and the header's reload button reads the folder again.

**Edit a video by asking.** Ask the agent to cut a part out, join clips, change the speed, even out or replace the sound, make it vertical, add subtitles made from what is said, or put a title or a name on screen; the bundled `mulmoterminal-video-edit` skill carries the procedure. It uses `ffmpeg` (`brew install ffmpeg`), and for subtitles from speech `whisper-cli` (`brew install whisper-cpp`) with a model — the one voice input downloads is reused, and the agent asks before downloading one. The original is never changed: the result is a new file beside it, opened in this pane, with the subtitles (`.srt`) and on-screen text (`.ass`) beside it for you to edit and have drawn on again. The speech is transcribed on this machine.

**Decide a plan on a page.** Ask the agent for a plan you can look at — "plan this as HTML", "mock up the options" — and the bundled `mulmoterminal-html-plan` skill lays it out as a page in this pane: what is settled, what it assumed, and each open choice as mockups or controls you can try. Pick, adjust and type notes on the page, then press its Send button: the decisions reach the agent as your next message, and a short "Sent to the conversation" appears. A page the agent opened from a file rather than writing for this, or a second press within a few seconds, shows a bar above the page with exactly what will be sent instead; you can edit it there, and it is sent only when you press **Send** in that bar. If the terminal cannot take the text, it stays in that bar with the reason. Reloading the page drops anything that was waiting to be sent.

**The agent can ask you for a decision.** With the Canvas tools (the `render` group), which a Claude or Codex cell has from the start, `askUser` puts a question on the Overview with its background, what each choice leads to and the one it recommends, so you can answer without reading the terminal. The answer is typed in as your next message: [Asking you to decide](pane-tools.html#asking-you-to-decide-askuser).

**The agent can show you a file, or ask you to check its work.** With the Canvas tools on (the `render` group), an agent has two tools for your terminal's right pane. `showInPane` opens a file in the Files pane in a given view (editor, Preview, Canvas view, or the editor beside the Canvas view) and at a given line. `requestCheck` puts a checklist over the terminal: each item can open its file in one click, you mark it **OK** or **NG** with a note, and **Send** types the results into the terminal as your next message, so the agent can fix what was NG. A cell that is not on screen keeps the request until you enlarge it; with nothing enlarged, the cell is enlarged for you, and goes back to the tiles when the pane and the checklist are closed. Paths stay inside the terminal's directory. What each tool does, how to turn it on and what to ask for: [The agent drives your right pane](pane-tools.html).

**The agent can put a spreadsheet and charts on the Canvas.** With the Canvas tools on, `presentSpreadsheet` shows a spreadsheet with real formulas: change a cell and everything that depends on it recalculates, and the change is saved to a file the agent can read back. Several sheets, number formats, and **Excel** download. `presentChart` draws charts (line, bar, scatter, pie and more) with a **PNG** download. Since the agent has a shell, it can build them from a CSV, your git history or a command's output. The functions the sheet has, the limits, and what to ask for: [Spreadsheets, charts and data analysis in conversation](spreadsheet.html).

**The agent can retouch a photo with you.** Ask it to correct or adjust a photo and give the path; it looks at the picture, chooses values for the light (exposure, brilliance, highlights, shadows, contrast, brightness, black point, white point) the colour (saturation, temperature, tint, vibrance, and split toning: a tint for the shadows and one for the highlights, with a balance), the detail (sharpness, definition, noise reduction) and the effects (vignette with its midpoint and roundness, tilt-shift with its position, width and angle, fade, grain) — and, if the photo is on its side, the horizon is tilted or the verticals lean in, a quarter turn, an angle to level it or a perspective correction — and `retouchPhoto` shows the photo on the Canvas with them applied. Pick a look from the **Filters** row — each thumbnail shows this photo in that look — and set its **Intensity**; a filter is laid over your sliders, so they still work on top of it. Fine-tune with the sliders (a level grid appears while the **Straighten** or a perspective slider is selected, to line edges up against, and dashed lines mark the sharp band while a **Tilt-shift** slider is; the photo is enlarged just enough that the frame shows no blank corner, which trims its edges; **Rotate left** / **Rotate right** turn it a quarter, **Flip horizontal** / **Flip vertical** mirror it, and **Crop** shows a box: drag its middle or press the arrow keys to move it, drag a corner or press Shift with an arrow key to resize it; the ratio is free, original, square, 4:5, 3:2, 16:9 or 9:16), the agent can also adjust just part of the photo — darken the sky, lift a face — with masks (a gradient or an ellipse, each with its own light and colour values), and you can too: **Add gradient**, **Add ellipse** or **Add brush** under **Masks** (a brush is painted on the photo with the pointer, with a **Brush size**, a **Softness** and **Erase** to take paint away), select a mask to drag its handles on the photo (a gradient's two ends; an ellipse's centre, its width handle, which also turns it, and its height handle; the arrow keys move a focused handle) and to set its own sliders, its feather, its name, **Invert** or **Delete mask** — **Show masks** tints where they reach, only the selected one while one is selected; press **Auto** to have the agent choose every value afresh — the card measures the photo (brightness, clipped shadows and highlights, colour cast, saturation) and sends that with the request, and the agent explains each change in the card's note — press **Show the original** to compare (press again to return), press **Send these values to the agent** to let it continue from yours, and **Save as JPEG** to download the full-size result. The original file is never changed. The **Vertical perspective** and **Horizontal perspective** sliders straighten converging lines (a building shot from below, a document shot at an angle). The card shows the open photo's folder and file name above its buttons, with a button that copies the path; each group's heading counts the sliders changed in it, a changed value is highlighted, and double-clicking a slider's name, or pressing Delete or Backspace on the slider, puts it back to neutral (one step to undo). Generated edits are not there yet.

**The agent can lay out an image from layers.** Ask for a poster, a banner or a cover and it calls `composeLayers` with the whole document: the canvas size and background, and the layers bottom first, each with a box, a rotation and an opacity — photos (from a path, filling their box, fitted inside it or stretched, with an optional crop), text (font, size, weight, colour, alignment; lines wrap at the box's width), shapes (rectangle with rounded corners, ellipse or line, with a fill and an outline) and fills (a colour, or a linear or radial gradient). The Canvas shows the result; **Save as PNG** keeps a transparent background, **Save as JPEG** puts it on white, and **2x size** doubles the export. You can also arrange it yourself: press a layer on the picture (or pick it under **Layers**, listed top first) and drag it to move it, drag a corner to resize it (Shift keeps its proportions) or the round handle above it to turn it (Shift snaps to 15 degrees); the arrow keys do the same on a focused handle. In the list, drag a row to reorder, use **Bring forward** / **Send backward**, show or hide and lock a layer, **Duplicate** or **Delete layer**; **Properties** has the selected layer's name, position, size, rotation and opacity, and its own fields (text, font, size, weight, alignment and colour; shape, fill and outline; a colour or a gradient; how a photo fills its box). A locked layer cannot be picked or changed until it is unlocked. **Send this to the agent** hands it what you made, and it continues from there — it addresses each layer by its name; **Back to the agent's version** undoes your changes. Every layer has a **Blend** mode (multiply, screen, overlay, soft light and the other modes a canvas has), and a photo layer has its own light and colour sliders — the ones `retouchPhoto` has — with **Reset** to clear them; the agent can set both too.

**The agent can draw in vectors.** Ask for an icon, a logo, a simple illustration or a diagram and it calls `drawVector` with the whole drawing: a view box, a background, and named objects bottom first — paths (points with curve handles, open or closed), rectangles with rounded corners, ellipses, lines, polygons and stars, text, and groups — each with a fill, an outline (width, colour, dashes, caps and joins), an opacity and a place, turn and scale. The Canvas shows the drawing; press an object to select it, drag it to move it, drag a corner to scale it (Shift keeps its proportions) or the round handle to turn it (Shift snaps to 15 degrees); the arrow keys do the same on a focused handle. **Save as SVG** saves the drawing as shown, **Save as PNG** draws it at the width you give. **Send this to the agent** hands it what you changed, and it continues from there, addressing each object by its name; **Back to the agent's version** undoes your changes. With a path selected, **Edit points** shows its points and curve handles: drag a point (its handles come with it) or a handle (the opposite one stays in line; Alt moves it alone), nudge with the arrow keys, **Delete point**, and **Close path** / **Open path**. The **Pen** draws a new path, or adds to the selected open one: click to add a point, drag before releasing to pull out a curve, click the first point to close the shape; Enter or **Done** finishes. **Objects** lists the drawing top first, groups opened out: pick an object there (Shift adds it to the selection) — including one inside a group — show or hide it, lock it, and **Move up** / **Move down** in its stack. **Fill and outline** sets the selected object's name, opacity, fill (or none), outline colour (or none), width, dashes, line ends and corners. Shift-press objects on the drawing (or Shift-pick them in the list) to select several; with two or more, the align buttons line them up on their left, centre, right, top, middle or bottom, and with three or more they can be spaced evenly across or up and down.

**The agent can animate a drawing.** Ask for a moving logo, an animated icon or a short piece of motion graphics and it calls `animateVector`: the same drawing `drawVector` takes, a length in seconds, and keyframes per object for where it is, how it turns and scales and how opaque it is, each moving to the next with its own easing (linear, ease in, ease out, ease in and out, or hold). The Canvas plays it; pause it, drag the time slider to any moment, turn **Loop** on or off, **Save as animated SVG** (one file that plays in a browser) or **Save this frame as SVG**. Under the picture, the **Timeline** has a row per object with its keyframes: drag along the ruler to scrub, drag a keyframe (or press the arrow keys on it) to retime it, pick an object and **Add keyframe** at the play head (it holds the values there, so the motion does not change until you move it), and set the selected keyframe's time, its easing to the next one, or **Delete keyframe**. **Send this to the agent** hands it what you changed; **Back to the agent's version** undoes it. **Save as video (WebM)** records the animation as a video in the browser, frame by frame from the same keyframes, at 30 frames a second and at most 1920 pixels on its longer side; it takes as long as the animation plays, the button shows how far it has got, and transparent areas come out white. Browsers that cannot record WebM (older Safari) say so instead.

**The agent shows a video edit before rendering it.** When you ask the agent to cut, join, speed up or caption a video, it first calls `editVideo` with its plan: the video's path, the parts it keeps in the order they play (each with its start and end in the video and a speed), and the text it puts over them (subtitles and titles, each with a start and end on the edited video and a place: top, middle or bottom). The Canvas plays the plan from the original file — what is cut is skipped, each part plays at its speed, and the text appears over the picture at its times — with a play button, a time slider over the edited video, and the parts and text listed (press one to play from there). Under the player a timeline shows each part as a bar as long as it plays: drag a bar's ends to trim it (or focus an end and use the arrow keys), and pick a part to move it earlier or later (also with the arrow keys on the bar) or delete it; **Split at the play head** cuts the part under the play head in two. Under it the text is listed for editing: change the words, type a start and an end (seconds on the edited video, applied when you leave the field), move a text to start at the play head keeping its length, place it top, middle or bottom, play from it, or delete it; **Add text at** puts a new one at the play head. A text left starting after the edit ends (when a part it sat over is cut) stays, marked as not seen, until you move it. Your changes stay with the card; **Send this edit to the agent** hands the whole plan back, text included, and **Back to the agent's version** undoes them. Nothing is written: once the plan is right, the agent renders the new file with ffmpeg, exactly as sent.

**A talk can be cut for you: silences and filler words.** Beside the player the card lists what is said in the video, a sentence a line (split at a comma when a sentence runs long). The line being played is highlighted, lines the edit cuts are struck through, and pressing a line plays from it. A video opened with **Open in editVideo** is edited for you as soon as the card opens, with no agent involved: MulmoTerminal transcribes it on this machine (with whisper.cpp, writing `<name>.transcript.json` beside it, with the model voice input uses in the workspace's `models` folder) and cuts it with [mulmorecast](https://github.com/receptron/mulmorecast): silent and too-quiet parts, and the filler words ("um", "えー"). The card says which step is running — a long video takes minutes — and how much was kept when it is done. The first time, it asks to download the speech model (about 1.6 GB, shared with voice input). Then correct it on the card: each line has a button to cut the part it covers or put it back, and a button to fix its text, which is saved into the transcript (so the next cut reads the fix). **Transcribe and cut** starts the same job on a card without a transcript, and the cut button cuts again from the transcript it has. A card you have already changed is never re-edited when it opens again.

**The card renders the edit itself.** The film button beside **Send this edit to the agent** (**Render this edit to a new video**) writes the edited video beside the original as `<name>.edited.mp4`, with mulmorecast and ffmpeg on this machine, no agent involved; the original is never changed. The card says it is rendering (with **Stop**), then shows the new file's path with a button to copy it; when you change the edit afterwards it says the file is of an earlier edit. A render goes on when the card is closed, and a card opened again shows it. Every edit the card plays renders here: parts sped up or slowed down, moved, or played twice too, and a video with no sound. The text over the video is burned in at its times and places, in white on a dark box as the card shows it.

**Captions and topic labels follow the render.** When a render from the card finishes, mulmorecast makes captions for the edited video and burns them into a copy, `<name>.edited.captioned.mp4`, with a short label of the topic being talked about at the top and a few highlighted phrases (the copy is made from the edited video, so the card's own text is in it too); the captions are also written as `<name>.edited.srt`. They are made from the transcript the card made (**Transcribe and cut**), moved onto the edited video's time, and their wording is tidied by Claude Code (`claude -p`) on this machine. The card says which step runs, then shows the captioned copy's path beside the rendered one. Every edit gets captions, parts sped up, slowed down, moved or played twice included: each part's words come where the edit plays it, a part played twice says them twice, and a faster part's captions go by faster. The edited video is kept whatever happens to the captions; the edited transcript, srt and captioned copy left from an earlier render, or half made by this one, are removed (the caption words in `<name>.edited.captions.json` stay, so a fix you made survives), and the card says why there are none: the video has no transcript yet, `claude` is not installed, or Claude Code stopped (its own message is shown, such as a usage limit). Under the paths, the card lists the captions' words, each caption with its time, then the highlighted phrases and the topic labels. Change any of them and press **Save and burn again**: the words are saved into `<name>.edited.captions.json`, the same file mulmorecast's own review page writes, and the copy is burned again with them, without asking Claude Code again. The times stay as they are. A later render of the same edit keeps your words; a render of a different edit makes new ones and keeps your old words in a file beside them. If the captions were made again after the card read them, or a render is running, the card says so and nothing is saved.

**The publish text, when you ask for it.** Under the caption words, **Write the publish text with Claude Code** has Claude Code (`claude -p`) on this machine write, from the edited video's transcript, title ideas, a description with chapters at the edited video's times, and tags, as `<name>.edited.youtube.md` beside the video (mulmorecast writes it, and only once the answer passed its checks). It is the same step as `mulmorecast publish`: if you made shorts of the edited video with mulmorecast, their text is written to `<name>.edited.shorts.md` too, and a shorts text with no shorts list beside it is removed. The card shows the YouTube text. The button is there once a render of the card's edit has its captions, since that is what leaves the transcript it reads. While it writes, the card says so and offers **Stop**; when done it shows the text to copy and the file's path, and **Write it again** asks for a new one. If the edit changes after that, the card says the text is of an earlier edit. Without `claude`, the card says so and writes nothing.

**A thumbnail, when you ask for it.** Under the publish text, **Make a thumbnail with Claude Code** has Claude Code write a short catch line from the edited video's transcript, then mulmorecast picks a frame near the moments the line is about and burns the line in, as `<name>.edited.thumbnail.jpg` (1280x720) beside the video, with its choice in `<name>.edited.thumbnail.json`. No face is looked for, so the line goes at the bottom of the whole frame. The button is there once a render of the card's edit has its captions. While it works, the card says so and offers **Stop**; when done it shows the picture, the file's path and the catch line in a box to fix: change it and press **Draw it with this line**, and the same frame is drawn again with your line, without asking Claude Code. The fix is saved in `<name>.edited.thumbnail.json` the way mulmorecast's `review` saves one, so the next thumbnail made here, or by a mulmorecast run, keeps it until the transcript changes. **Make it again with a new line** asks Claude Code for a new line, and mulmorecast keeps the fixed one aside in `<name>.edited.thumbnail.old.json`. If the edit changes after that, the card says the thumbnail is of an earlier edit. Without `claude`, `ffmpeg` or `ffprobe`, the card says which is missing; drawing a fixed line needs only `ffmpeg` and `ffprobe`.

**Two levels: just checking, or editing by hand.** The card opens at the simple level. It shows the player, what is said and the automatic edit's progress, plus undo, **Back to the agent's version** and **Send this edit to the agent**. That is all it takes to check and correct an edit the card made for you. The switch in the toolbar (**Show every editing control**) adds the hand-editing tools: the clip buttons, the timeline, the list of parts, the text over the video, and in / out marks. The card remembers the choice in this browser. Keys work at both levels while the card has focus and you are not typing in a field:

| Key | Does |
|---|---|
| Space | play / pause |
| J / K / L | play backward / stop / play forward; press again to go faster (2x, 4x) |
| Left / Right | one frame back / forward |
| I / O | mark in / mark out at the play head |
| Delete / Backspace | cut the marked part (undo brings it back) |

Playing backward moves the play head back on each screen refresh, since the browser cannot play a video backward, so the picture is jumpy. Cutting a marked part takes out only that place in the edit, even when the same part of the video plays somewhere else too.

At the detailed level each bar of the timeline also draws the sound of the part it plays, so a cut can go where the talking stops. The waveform is computed once per video with ffmpeg and kept beside it as `<video file name>.waveform.json` (`talk.mp4.waveform.json`); the first time takes a moment for a long video, and the bars show without it until it is ready. A video with no sound, or a machine with no ffmpeg, simply shows no waveform.

**A Markdown file can be read in Preview.** Relative images are shown, a YAML front matter block
is left out, and external links open in a new browser tab. A link to another file (`./b.md`,
`../README.md`) opens it in a new tab of the pane — in Preview when it is Markdown; a link that
climbs above the pane's folder says so instead. A ` ```mermaid ` fence is drawn as a diagram,
with its code folded under it (open **Diagram source** to see or copy it), and `$…$` / `$$…$$`
maths is typeset, in the full-screen view too. A code block is coloured for its language (the
editor's languages — JavaScript/TypeScript, Python, JSON, CSS, HTML, YAML, XML, Rust, Go, Java,
C/C++, PHP, SQL, Markdown; others stay plain). The small copy button at a block's top right copies
the block as the file has it — read from the file, not from the page — and a notice at the bottom
shows its first line and line count. A Markdown file controls how its Preview looks, so check that
first line before pasting. A block holding characters you cannot see (invisible, control or
direction-changing ones) opens in a dialog of the app's own instead, with each written out as
`<U+…>`, and so does every block where the browser will not let the app write to the clipboard.

**Editing is safe against the agent working in the same directory.**

| What happens | Why |
|---|---|
| **Leaving an open file saves it** — switching files, switching to **Preview**, moving the zoom, closing the pane, navigating away, closing the tab | The editor sits beside a terminal you are working in; a `Discard unsaved changes?` dialog would interrupt that flow every time the enlargement moved |
| A save is **refused (409)** if the file changed on disk since you opened it | An agent rewriting the file you have open is normal here. A banner then offers to reload the disk's copy or to overwrite deliberately |
| Opening a file, and replacing one, keep **three generations** under `~/.mulmoterminal/backups/` | Not asking is only defensible if what a save replaced can be fetched back. Outside the project, so no `.bak` reaches `git status` or the agent |
| If neither the save nor the backup can be written, nothing moves on | With no copy anywhere, walking away is the one outcome that loses what you typed |
| A file that changes on disk is picked up **without waiting for your save** — instantly from Claude's write hook, within about a second for a previewed file (Markdown, HTML, pictures, PDF, video, sound, SVG, CSV/TSV, JSON) under the workspace or a terminal's directory on this machine, and within 30 seconds otherwise. A video or sound carries on from where it was. Unsaved edits on a file that has grown past the edit cap are warned about by the save instead | A clean buffer just takes the new content, so the pane reads as a live view; a dirty one raises the banner instead of choosing for you. The poll is what covers Codex, git, builds and other editors |

Two gaps are worth knowing: closing the **full-screen** view outright cannot keep the buffer if
the backup store is also failing, and on tab close the browser caps the request at **64 KB**,
so a very large unsaved buffer may not get out.

## 3. Automate & investigate

| Feature | Description |
|---|---|
| File attach | **Drag & drop** a file onto the terminal, or use **Insert a file path** in the path menu to pick one in the OS dialog — the **absolute path is inserted** |
| Screenshot paste | **Paste an image** straight into the terminal: it is saved where a dropped file goes and its **absolute path is inserted**. Saves the trip through a file — a screenshot never has to be written somewhere and picked back up. PNG / JPEG / GIF / WebP; pasting text is unchanged |
| Script execution | Run a command from that directory's `script.json`. From a running session's **Run** menu it launches in **a spare cell next door**, so the conversation isn't interrupted (an empty cell's launcher runs it in place) |
| Skill menu (**Run a skill in the current session**) | Lists the skills available in that directory (`.claude/skills`); picking one runs its `/<slug>` **in the current session**. Working-dir skills show first; narrow the list with `skills` in `.mulmoterminal.json` |
| Scheduled skills | Add `schedule: daily 09:00` (UTC) or `schedule: interval 30m` (`s` / `m` / `h`) to a `SKILL.md`'s frontmatter (which also needs a `description:`; the skill's folder name may use only letters, digits, `-` and `_`, and must start with a letter or digit), and the skill runs on its own — by default as a new Claude chat sending `/<slug>`. The shortest interval is `10s`. The scheduler checks once a minute, so an interval shorter than a minute runs at most once a minute on each running MulmoTerminal or MulmoClaude. A skill in your user skills (`~/.claude/skills`, or `$CLAUDE_CONFIG_DIR/skills` when that is set) or in the workspace's `.claude/skills` runs in the workspace (the workspace's wins a name); a skill in a saved project's `.claude/skills` runs in that project. They appear on **More features** → **Automations**. Edits are picked up at the next check, made every minute. A run missed while MulmoTerminal was not running is not made up. When MulmoClaude uses the same workspace, the two run each window once between them, not once each. `agent:` may name `claude` (the default), `codex` or `antigravity`; a `codex` skill runs as a new Codex chat that is told to read the skill's `SKILL.md` and follow it. Nobody is there to approve anything, so a Codex run never stops to ask: a command its sandbox does not allow fails instead. Of the turns that end, a Codex run counts as failed only when it was interrupted (Codex records a turn that ends in an error the same way as one that succeeds); a run that could not start, or whose end was not seen before its session was cleaned up, also counts as failed. The run is tied only to the Codex conversation that starts with the exact text it typed, which ends with the run's own id, so another Codex chat in the same folder is not counted as its result (unless that chat began with a copy of the same text). A Codex chat you start yourself in the same folder at the same moment can still pick up the run's conversation as its own; the run is then counted as failed. A run whose hidden terminal connection drops before it ends is counted as failed once its session has been cleaned up, even if it finishes after a reconnect — as long as MulmoTerminal has not restarted in between. An `antigravity` skill runs as a new Antigravity chat that is told the same thing, and like every Antigravity session here it approves its own tool calls (`--dangerously-skip-permissions`), with nobody watching, so schedule only skills whose instructions you trust. Antigravity asks whether to trust a folder the first time it starts there, and nobody would answer, so open Antigravity in the folder once and trust it before scheduling (a subfolder of a trusted folder is asked again). The run learns its turn ended from MulmoTerminal's entry in the folder's `.agents/hooks.json`, which MulmoTerminal adds itself, and takes only the end of the Antigravity turn that answered the exact text it sent, which ends with the run's own id (so a later prompt typed into that chat does not count as the run's result, unless it is a copy of that exact text). Before starting, it refuses the run (counted as failed) when the folder no longer exists or Antigravity does not trust it, its tool settings could not be read within 30 seconds, the text it would send is longer than 4096 bytes, the hooks entry is not there after writing it, the hooks file is not a plain file or not valid JSON, another entry has a shape Antigravity rejects the whole file for, or MulmoTerminal is running on Windows. If Antigravity ignores the file for a reason MulmoTerminal does not check, the run is counted as failed when its session is cleaned up — as long as MulmoTerminal has not restarted in between. `roleId:` is MulmoClaude's and is not used here. A skill switched off in Claude's settings (`skillOverrides`) is not run |
| Library | Every Claude conversation on this machine, searchable, ready to resume — and Claude Code's memory, instruction files and settings beside it → [the Library](#library) |
| Skills viewer | **More features** → **Skills** (also from the command palette and the `screen-skills` action). **This machine** lists the skills in `~/.claude/skills`, each enabled plugin and the `.claude/skills` of each folder a terminal ran in, in three columns with search, and reads a `SKILL.md`; a folder skill that overrides yours is marked. Each skill shows how many Claude conversations used it (or **unused**), and the selected one when it was last used — counted from the Library's index, over the conversations the Library lists (not `claude -p` / SDK runs or temp-directory runs). A user skill and a folder skill of the same name run under one name, so they show the same count. A skill with test tasks also shows its mark — **helps**, **makes worse**, **no difference**, **no verdict**, or **not measured** — and **Needs attention** narrows the list to the ones that do not help, are not measured, or are used in conversations but have no tasks yet. **Does it help?** under a skill measures whether it actually helps: it drafts small test tasks with the bundled `mulmoterminal-skill-eval` skill, runs each with and without the skill in an empty folder (`claude -p`, `haiku` by default) and gives a verdict, pass rates and the cost per pass; **Improve and measure** writes an improved `SKILL.md` from the latest measurement and measures it, **Adopt** replaces the current `SKILL.md` with it (keeping the old text), and **Find the cheapest model** finds the cheapest model the skill is enough on. Step by step, with what it costs → [Skill evaluation](skill-eval.html). **Edit** changes one of your own or a folder's `SKILL.md` in place (`⌘Enter` saves, `Esc` cancels; refused if it changed since it was opened); plugin skills and the ones MulmoTerminal ships are read only. **skills.sh** searches the public directory and shows a skill you do not have yet — its `SKILL.md`, every file it brings and the ones that can run code — before you install it. Nothing is installed from here (copy the `npx skills add …` line and run it yourself); your search words go to skills.sh only when you press **Search** |
| Screen tabs | While a full-screen screen is open (Library, Skills, Rooms, Files, Wiki, …), a row of tabs under the toolbar lists every screen opened since the page loaded. The grid has no tab: the toolbar's **Terminals** button goes back to it. Collections and Feeds keep one tab for their index, and each collection or feed you open gets a tab of its own right after it, named with its title and icon. A tab goes back to its screen as it was left; its **×** forgets it (the next tab, or the grid, comes to the front). The screens are kept after the first open, so switching does not read everything again. The `screen-toggle` key goes between the last screen and the grid |
| Mulmo menu (**Show a deck from this directory**) | Lists this project's mulmoScript **decks** and shows the picked one in the **Canvas** beside the cell. A viewer: nothing is typed into the session and the agent is not asked, so it costs no tokens. Two named sources and no search — the workspace's `artifacts/stories`, plus the paths you list in `decks` in `.mulmoterminal.json`. Works in any directory, wherever the deck itself lives; a deck you can see in the file tree is reachable from its **Open in the Canvas** too, as long as the pane knows the directory it is rooted at (it shows that path in its header) |
| Git actions | One click from a worktree cell: **commit (ask Claude) / push / Open PR** |
| Copy & paste | **`copyOnSelect`** copies the moment you finish selecting (off by default), and copy / paste can be bound to keys (`keymap`). Both are opt-in, because a bound key stops reaching the program inside the terminal ([config](config.html#copy-on-select)) |
| Summarize output (AI) | Pass terminal output to `claude -p` and summarize **errors / warnings / cause / how to fix** |
| Copy as prompt | Copy command + directory + summary + follow-up and paste it into any session |
| Cross-terminal talk | **Bring another terminal's last turn** brings another cell's last turn into this one; **Bring everything since last time** (list icon) brings every exchange since the last relay to this directory; **Exchange** does an **automatic round-trip** — send, wait for the other agent's answer, bring it back (great for Claude ↔ Codex mutual review) |
| Plain shell | The launcher's **Shell** toggle runs your OS default shell (`$SHELL`) in the chosen directory as a **persistent terminal** — nothing to install, nothing to configure |
| Filter the resume list | Once the launcher's **or resume here** list is long, a **Filter by title** box sits above it: a conversation stays listed when every word you typed is in its title, in any order. The box empties when you change the directory or the agent |
| Launch commands | Start any other interactive command (`codex`, `htop`, …) as a **persistent terminal** |
| Voice input | Dictate into the prompt via microphone transcription. Settings picks **the language you dictate in** (per browser) — your browser's, per-clip detection, or a fixed one; speaking a language the mic isn't expecting comes back **translated** into the one it is |
| MCP servers | Join your own HTTP MCP servers to sessions via the MCP SERVERS setting |
| `/mulmoterminal-bug-report` | Something looks broken? The bundled skill hears the symptom, checks whether it is actually configuration or by design (reading your real config and version), searches the existing issues, and only then helps you file one — with the environment collected and secrets masked |
| `/mulmoterminal-issue-to-merge` | Name an issue and the agent takes it to merge: it asks only what the issue leaves open, implements it on a branch, opens a PR, has another agent session review it round by round (`requestReview` — MulmoTerminal sends each round, waits, and types the result back), fixes what the reviewer finds, and merges once the repository's declared condition is met. Who reviews and when a PR is mergeable come from the repository's `review` setting ([config](config.html#dir-review)); run it from a workspace cell running Claude, Codex or Copilot, which has the review tools (a project cell does not). → [Issue to merge](issue-to-merge.html) |
| `/mulmoterminal-dispatch-issues` | Name several issues and the agent hands each to an implementer of its own (`startIssueSession`): each gets the issue's worktree and a cell and runs `/mulmoterminal-issue-to-merge`, up to `maxIssueSessions` at once ([config](config.html#max-issue-sessions)). MulmoTerminal tells the dispatching session when each one is merged, closed, ended or waiting for you, and it starts the next issue as a place frees. A merged or closed one has its cells and worktree closed for it; the dispatcher closes one that ended with `closeIssueSession`. Answer each implementer's questions in its own cell. Run it from a workspace cell running Claude, Codex or Copilot. → [Issue to merge](issue-to-merge.html#several-issues). For a list that outlives the cell and a restart, ask an agent to put the issues in the **issue queue** instead → [The queue](issue-to-merge.html#queue) |
| `/mulmoterminal-release-prep` | Prepare the next release: read every change since the last one, choose the version, write the changelog and what else the repository asks for, open a pull request and have it reviewed, then ask you on the [Overview](issue-to-merge.html) whether it goes out. Publishing is left to you, unless a workflow of the repository does it. MulmoTerminal starts it by itself for a repository that declares `release` → [Releases](config.html#dir-release) |
| `/mulmoterminal-request` | Splits what you want done into issues and puts them in the issue queue. The box on the Overview starts it: [Say what you want done](issue-to-merge.html#request) |
| `/mulmoterminal-review` | What a reviewer in that loop follows by default: one complete round per request — every finding with its severity, every other place the same mistake appears and the smallest fix — answering correctness, concurrency, security, blast radius, compatibility, tests and the PR's claims one by one, then a verdict line naming the head, posted on the PR. A repository can name its own skill instead (`review.skill`, [config](config.html#dir-review)) |
| `/mulmoterminal-help` / the toolbar's help icon | Ask anything about MulmoTerminal — what it can do, how a feature or a part of the screen works, how to set something up, what is new in your version and in the latest one — answered from the shipped guide, changelog and source, with the place each fact was checked. The icon next to the gear opens it in one press; it changes nothing |

![A cell header with the Mulmo dropdown open beside the Skill menu, listing two decks — one declared by the project, one from the workspace's stories directory](../images/mulmo-menu.png)

### The Library
{: #library }

Open it from **More features** → **Library**, or from a Claude cell's **History** menu →
**Open in Library** to land on that conversation.

**Conversations.** Every Claude conversation on this machine, newest first: the title, then project ·
branch · PRs · when. Runs from `claude -p`, the SDK and temp directories are left out.

- Type to search the text and titles (`/` jumps to the search, arrows move). Pick one to read it.
- **Resume** (`Enter`) opens it in a terminal in the directory where it ran.
- The **⋯** menu pins a conversation to the top or renames it. This is kept in
  `~/.mulmoterminal/library/marks.json`; the conversation's own file is not touched.
- PR numbers under the title open the PR. The GitHub view puts a Library button beside each PR a
  conversation made.
- **Changed files** under a conversation lists the files it edited with Claude Code's edit tools,
  with a diff of the whole change or of one turn (read only; changes made through a script or the
  shell are not listed).

**Promote a conversation.** **⋯** → **Promote to** turns it into a memory, a `CLAUDE.md` rule (you
pick which one), a plan under `plans/`, an issue or a skill. A Claude cell opens in plan mode in the
conversation's directory and runs the bundled `mulmoterminal-library` skill. It shows exactly what it
would write and writes nothing until you approve. Before drafting a rule, it asks whether the code's
structure, a type, a lint or CI check, or a test could enforce it instead. If one could, it offers an
issue or a plan for that check first, and keeps the rule to what the check cannot hold.

{: .note }
> **Approve the plan with "Yes, manually approve edits".** With the auto-mode option Claude Code
> lists first, a write into `~/.claude` (a memory, a skill, the global `CLAUDE.md`) can be refused.
> The same goes for the tidy-up and **Repeats** cells below. Every file the skill changes is backed up
> first under `~/.mulmoterminal/library/backups/`, and it tells you how to put each one back.

**Memory** (beside **Conversations**) lists Claude Code's auto memory by project.

- Each project heading shows how full `MEMORY.md` is against what Claude Code loads (200 lines /
  25,000 bytes). A memory reads as Markdown, and its `[[name]]` links open the memory they name.
- **Written in**, under a memory's title, opens the conversation that last wrote it.
- What can be tidied is marked with a dot and counted above the list (**Show** narrows to it): a
  memory missing from `MEMORY.md`, missing frontmatter, a `[[link]]` to no memory, a file it names
  that is gone, an index that is missing, overfull or points at a missing file, or a memory of the
  same name in another work copy of the same repository (same `origin` remote). For that last one the
  reader says which copies hold the same text, and for one that differs offers **Add its text here**
  and **Write this text there** (with **Undo**).
- **Ask for a tidy-up of this project's memory** (on each project heading) opens Claude in plan mode
  with the `mulmoterminal-library` skill. It proposes merging duplicates, removing memories the code
  shows no longer hold, fixing what was found and moving standing rules to a `CLAUDE.md` or a skill,
  and writes nothing until you approve.
- **Edit** (`Enter`) changes a memory's text in place (`⌘Enter` saves, `Esc` cancels). The save is
  refused if the file changed on disk since you opened it, and you are warned if a session is running
  in that project.
- **⋯** → **Move to Trash** moves a memory and its lines in `MEMORY.md` to the system Trash. **Undo**
  in the notice puts both back.
- **⋯** → **Merge into another memory** opens another memory of the same project with this one's text
  added at its end. Saving writes it, trashes this one, and points every `[[link]]` to this memory at
  the one kept — except links inside code, and links by a name another memory also has. The editor
  says how many links before you save. Nothing is written if either memory changed since you opened
  it, or if a link cannot be rewritten exactly (for example in a file with mixed line endings, or one
  that is not valid UTF-8); the merge stops and names the file. **Undo** puts it all back, except in a
  memory changed since.

**Tools** picks a directory a conversation ran in and lists the instruction files Claude Code loads
there, in order — the managed `CLAUDE.md`, yours and `~/.claude/rules`, each `CLAUDE.md` /
`.claude/CLAUDE.md` / `CLAUDE.local.md` from the root down, the project's `.claude/rules`, their
`@path` imports, or `AGENTS.md` where no `CLAUDE.md` applies. Each one can be read beside the list,
with the paths it names that do not exist. Above them, **Settings, laid over each other** shows the
permission rules, environment variables, hooks and other keys in effect there, each naming the
`settings.json` that set it. All read only.

**Repeats** lists instructions you typed 3 times or more, in 2 conversations or more, in the last 90
days (from `~/.claude/history.jsonl`). Slash commands, `!` lines, pastes, automated runs and
sessions with a single typed prompt are left out, and short instructions that are alike in one
project are counted together. **Make a rule** or **Make a skill** opens Claude in plan mode with the `mulmoterminal-library`
skill, which proposes it and writes nothing until you approve.

**Storage** shows how much disk each entry of `~/.claude` takes and, under `projects/`, each project,
largest first, with the ones from temp directories marked. It is measured in the background, again
after an hour or on **Measure again**, and it shows what `cleanupPeriodDays` is set to. Nothing is
removed from here.

The search index is `~/.mulmoterminal/library/index.db`, built in the background the first time you
open the Library. It is safe to delete; it is rebuilt. Do not delete `marks.json` beside it — it holds
your pins and names.

## 4. Extend — a DSL to fit you

| Feature | Description |
|---|---|
| Header action buttons | Add `input` (send text) / `open` (URL, file manager, in-app views, file picker, new terminal, PR) / `shell` (run a command) via `buttons`, with `${variables}` and `when` conditions |
| Header display chips | Reorder / hide built-in chips plus custom chips via `chips` (→ [Header reference](header-reference.html#chips)) |
| Name badge / colors | Per-directory name and per-element colors in `.mulmoterminal.json` |
| Launchers / cwd presets / PR repos | Extend launch commands, working-directory suggestions, and cross-repo PR targets in settings |
| Themes | Midnight / Nord / Daylight / Solarized Light / Okamoto Taro / Pink |
| Terminal font size | Adjustable in settings (per browser), or pinned per directory with `fontSize` in `.mulmoterminal.json` |
| Terminal scroll speed | Adjustable in settings (per browser, 0.25x-3x) — one control for both a shell's scrollback and a full-screen app like Claude Code; turn it down if a Mac trackpad swipe scrolls past what you were reading |
| Select more than one screen of a shell's output | A drag in the terminal reaches only the lines on screen, because tmux keeps the rest. In a shell or launcher cell, press **Open the whole output as text** in the cell's second header row: everything the terminal still holds opens in a window, where you select across any number of lines, or press **Copy all**. A line the terminal wrapped is copied as one line. Not offered on a cell that runs on a remote host |
| Leave history view | A shell or Codex cell that is scrolled back with the wheel (or dragged) is in tmux's **copy-mode**, where keys move through the history instead of reaching the program. The cell says so with a **"Viewing history" banner** and a **Back to input** button (`q` works too). If the banner covers what you are reading, untick **Show the "Viewing history" banner** in Settings under Terminal scroll speed; it is per browser and `q` still leaves. Leaving sends nothing to the program |
| Return to the latest on send | Pressing Enter (or a send button) takes a scrolled-up terminal back to the bottom, the way an ordinary terminal does. A shell already behaves this way; a full-screen agent like Claude Code keeps its own scroll position, so this unwinds exactly the scrolling you did. On by default, switchable in settings (per browser) |
| Terminal font | `fontFamily` in the global config, or per directory. The default includes CJK fonts, so Japanese text is shown in a proper font without setting anything |

> **Do nothing and it works as before** — buttons/chips/colors only take effect for what you add, and the default look is unchanged.
> For details, see [Configuration](config.html).

---

Next: [Configuration](config.html)
