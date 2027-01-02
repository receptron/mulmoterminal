---
title: Feature list — everything MulmoTerminal does today
nav_title: Feature list
layout: default
parent: Essentials
grand_parent: English
nav_order: 7
as_of: 18.3.1
description: "What MulmoTerminal can do today, briefly, grouped by area."
---

# Feature list
{: .no_toc }

What MulmoTerminal can do today, briefly, grouped by area. For how to use something, follow the "More"
links in each section; for fixes and the history of a change, see the
[ChangeLog](https://github.com/receptron/mulmoterminal/blob/main/docs/ChangeLog.md).

- TOC
{:toc}

## Grid and cells

More: [Basics](basics.html) · [Cell order](ordering.html)

### Seeing and arranging
- Agents and shells sit side by side as cells (terminals) on one screen; 9 cells a page, then the next page
- Each cell's state shows as a colour: waiting for input (amber), done (green), working (blue, planning and implementing told apart), idle. Work an agent left running in the background keeps the cell working; a server left running does not. The toolbar counts them across all pages, and the browser tab's icon shows the state too
- Order cells by "Attention first", "Manual" or "Project priority", or by orders of your own (`gridOrders`: by state, by when a cell reached it, by project rank), listed in the same menu and kept across a restart; a project's rank also orders the launcher's chips, and Settings → Sort order reorders the ranks with up/down arrows, group by group, without renumbering
- Click a cell's header to enlarge it; the others line up as a list (the roster) or a strip of thumbnails. The divider moves by dragging or with keys, and keeps its width after a reload
- The roster summarises every session in a line or more; it can show headers only (Settings, Waiting rows), shrink idle rows to one line, or fold into a thin strip of status marks
- A small flame on a working session shows how hard it works (low, blue, or a moving red one for many agents or high CPU), with the number of busy agents; an hourglass marks one that has reported nothing for 10 minutes
- A stove above the roster has one burner per project, as hot as its busiest session, outlined while one waits for you, with its number of sessions; click it to go there, or fold it to a line
- A ⋮ menu on roster rows and thumbnails: unread or read, move, set aside (dimmed), close
- Headers and lists show the session's AI-given name, the conversation's name in Claude Code, Codex or Antigravity (/rename), and a one-line note of your own
- Full-screen screens (Library, Skills, Rooms, Files, …) open over the grid, with a row of tabs for the screens opened; each collection and feed opened gets a tab of its own
- A screen opened before comes back with its search text, selection and scroll as you left them
- A link (`/terminals?host=…&session=…`) brings forward a cell the grid already holds, without starting anything
- The toolbar's More features menu gathers Rooms, Blueprints, Worklog and the like, hiding what is not set up

### Starting and closing
- Start from the launch screen — it opens at the right edge from any view, and from a header's + — by choosing an agent and a directory. Chips carry the directory's colour and show when it is running. Directories used before appear as chips, and from eight chips a box filters them by name or path as you type, on a remote host's launch form too; the OS folder picker, `~` and subdirectory suggestions work too. A folder that does not exist can be created on the spot, with `git init` if you like. A deleted directory is dropped from the chips; one that is only unreachable, like an unplugged drive, is hidden until it returns
- Resume a past conversation in that directory from the launch screen; a long list can be filtered by words, and a running conversation nobody is attached to can be stopped there
- The first chip is always the workspace, and sessions started there are marked WORKSPACE; the OS shell opens with no setup
- Run a configured program (a shell, codex, …) as a resident terminal
- Sessions started on the server — from the phone, by a scheduled task — also become cells; background work sessions are listed apart, and one that stopped midway shows failed
- A cell whose agent ends on its own closes, and **Reopen** in the command palette brings it back beside the current one, conversation resumed. A failed launch, a lost connection, a crash and a worktree cell stay, with the reason, and an agent that left no exit record is not taken for a clean exit
- Closing or reloading the tab while terminals run asks first
- The grid's layout is also kept on the server; a grid that opens empty offers the last terminals back

### Inside a cell
- Drop a file on a terminal to save it and insert its path; images can be pasted
- Voice input: speech from the microphone is transcribed into the prompt, in the language you choose
- Copy the last code block of the latest reply, unindented, with one button
- Open everything a shell still holds as plain text, to select across any number of lines or copy it all
- An AI summary and explanation of a command's output, copyable as a prompt
- In tmux copy mode, a "Viewing history" banner with a way back to input; at the top of the history (or scrolled back inside a full-screen agent) a button opens the conversation pane to read further back
- Terminals keep running while you switch views, and reconnect with their history when you come back
- The header's path is a menu: open the folder, view files, new terminal, this directory's settings, and the repository, issues, PRs and Actions on GitHub or GitLab; beside it, the repository's open issue and PR counts, and the npm logo linking to the package when the folder is a package published on npm
- A project can name the folders its results land in (`outputs`); the cell header's Outputs menu lists the newest files there, with a dot when a new one arrives
- Each cell has its own side pane; panes stack, and closing one shows the one below
- A Claude cell shows the name other Claude Code sessions use for it, copyable with a click
- A Claude cell can show its session as a chat over the terminal: send, stop a turn and answer its questions there, and go back to the terminal with one button, scroll up for the earlier turns; a permission prompt or other screen the chat cannot draw opens in a framed window over it

## Agents

More: [Which coding agent](agents.html) · [Several $200 plans](token-rotation.html) · [Installed plugins](installed-plugins.html)

### Agents you can run
- Claude Code, Codex, Antigravity, Grok, Muse, GitHub Copilot CLI and Cursor CLI run in cells, each able to resume; which of them drive the status dots and sounds differs by agent. The picker and roster mark each agent
- An agent that is not installed is greyed out in the picker, with the reason and a link to install it
- Choose a default agent; the app starts without Claude Code too
- Add your own launch command as a custom agent (resume and cost display still work); add and remove custom agents, accounts and backends in Settings → Models and backends (a backend's URL and key are checked)
- Pick a provider and model per session; run Claude Code on local Ollama models (claude-ollama)
- Restart just the agent, keeping the cell, directory and conversation
- When Claude Code is too old for auto-approve mode, the cell says so and how to update
- While Codex waits for approval, the cell shows Needs input with a sound and a push notification

### Several subscriptions
- Run a cell on another subscription (account), chosen on the launch screen (beta)
- Token rotation: new sessions start on the subscription with the most weekly room per hour until its reset, and move to another, same conversation, as one nears its limit
- The cell's header names the subscription in use; click it to switch, same conversation
- Keep a share of a subscription's weekly limit out of rotation

### GUI tools
- A workspace cell gets the whole set of GUI tools (canvas, sheets, charts, …) however it was started
- Your claude.ai connectors and your own MCP servers work in workspace cells; a project cell (Muse included) gets the tools enabled for its directory — the launch form names each tool group with a line on what it lets the agent do and which folders want it — and a Claude or Codex cell always has the Canvas (render) tools
- An agent can start a session with only some of the tools
- Install gui-chat-protocol plugins from npm, a GitHub release (by `github:owner/repo` or the address the browser shows; a private one with `GITHUB_TOKEN`) or a local `.tgz` — `mulmoterminal plugin add`, or Settings → Installed plugins (check first, then install) — into the workspace ledger MulmoClaude reads too; the agent calls their tools and their results are drawn on the Canvas. A change is picked up without a restart: new cells, an open page and a running Claude Code all follow it
- **Make a plugin** in Settings → Installed plugins starts an agent that asks what the tool should do, builds it from the template, installs it and tries it with you, and on request hands it to other people as a GitHub release or on npm

### Skills
- The Skills screen lists and searches your skills, plugin skills and each folder's, and edits yours and the folder's in place
- How many conversations used each skill, and when it was last used
- **Does it help?** runs test tasks with and without the skill and gives pass rates, cost and a verdict; tasks can be drafted from recent conversations
- Write an improved SKILL.md from a measurement, measure it and adopt it; find the cheapest model the skill is enough on
- A verdict mark on each skill, and a filter for the ones that do not help or are not measured
- Look inside a skill from the public skills.sh directory before installing it (nothing is installed)

## Conversations, Library, cells together

More: [Conversations](conversation.html)

### Reading a conversation
- The conversation pane shows a session's exchange as Markdown beside the terminal (or over it, a setting), back to the start; a link to a file in a reply opens as that path clicked in the terminal would
- The prompts pane lists the prompts you sent, newest first
- The activity timeline lists tool calls
- Answer Claude's multiple-choice questions (AskUserQuestion) with buttons
- Claude ends each reply with a summary of what was asked and what came of it (can be turned off)
- Every code block in rendered Markdown has a button that copies it exactly

### Library
- Every Claude conversation on this machine, newest first: search the full text, read, and resume it where it ran — without taking over one open elsewhere
- Pin and rename conversations; open one from a PR it made
- See the files a conversation edited, as a diff of the whole conversation or of one turn
- Promote a conversation to a memory, a CLAUDE.md rule, a plan, an issue or a skill. Before a rule, it asks whether a check or a test could hold it instead. Nothing is written until you approve
- **Repeats** lists instructions you typed again and again, to turn into a rule or a skill
- **Memory** reads Claude Code's auto memory by project; edit, trash or merge a memory, see which ones can be tidied, and ask for a tidy-up plan
- Find the same memory in other work copies of a repository and bring the copies into one
- **Tools** shows the instruction files Claude Code loads in a directory and the settings.json files laid over each other
- **Storage** shows the disk used by ~/.claude and by each project

### Cells together
- Pull a neighbouring terminal's last exchange into this cell and continue; or ask it one question and bring the answer back
- Send or bring the last exchange, or everything since last time, to another agent on the same repository
- Round table: up to 5 cells talk in a ring for a set number of rounds
- Rooms: keep a conversation as an append-only record, read and written from the screen, an API or a CLI
- An agent can start another session, type into it and wait for its reply; a background session can be started without finished-turn alerts and without moving your view
- Decisions a session made are recorded in the workspace to read later

## Phone and notifications

More: [From your phone](phone.html) · [Notifications](notifications.html)

### Notifications
- Different sounds for done and for waiting for input, per directory if you like
- Web Push to the phone, for the moments you choose (done, waiting for permission)
- The toolbar says when the browser has muted sound, and a missed notification leaves a ring on the status dot
- The toolbar shows the connection to the phone

### From the phone
- See a terminal's screen and type into it; tap a suggested next prompt or one of your own snippets
- Read a conversation back from the start, and answer Claude's questions on a card and its permission dialogs
- The terminal list shows names taken from the conversation, project icons, and the issue and PR each is on, with a link to GitHub
- List issues and start work from one; open a new terminal in the directory you are looking at
- Close a session you are done with; its cell on the computer goes too
- List and read past sessions in a directory
- List and open the files a project chose (md, html, pdf, images)
- Connect several machines to one Google account and pick one on the phone; offline machines can be removed, and long-unused ones expire
- See skills and feeds and start a conversation (sending waits while offline)
- Run a Python job a remote bot sent, only after you check it on screen and type y

## Files

More: [Feature reference](features.html)

### Viewing
- A file pane (tree and editor) beside an enlarged cell, or full-screen; it lists the files the cell's last reply named, and the enlarged cell's header shows their count
- Each kind shown as it should be: Markdown, HTML, SVG, images, PDF, video, audio, JSON, CSV / TSV as a table; a link to another site in a Markdown or HTML preview opens in a new browser tab
- A gatecrasher access policy (`.gatecrasher/policy.json`) as a who-can-do-what table, with its undecided cells and its errors and warnings; a review checks a pull request against it
- The Markdown preview follows the theme's colours, typesets maths, draws mermaid diagrams, and sits beside the editor following its headings
- Jump to a heading from the outline
- A folder as a list or a gallery; video and audio play in the gallery
- Open a Markdown, JSON or table preview in a tab of its own, switch between rendered and source, and copy either; open a CSV or TSV as a spreadsheet copy, leaving the file unchanged
- A file the browser cannot show opens in the OS's default app

### Finding and opening
- Click a path printed in a terminal to open it, at the line for `path:line`; right-click to choose how it opens, or to show it in the OS file manager (Finder, Explorer); a page, picture, PDF or media file outside the cell's folder opens in the right pane too, and an HTML page too large to edit still shows as a preview
- Fuzzy search by file name, and regular-expression search inside files
- Several files in tabs, and recently opened files to open again
- The tree follows the file in front and colours files by git status
- In the tree: new file or folder, rename, move to Trash, show in the OS's folder, insert the path into the terminal
- Download a file to the device the app is open on, from a remote host's cell or on a phone too
- Open a photo in the photo retouch, or a video in the video edit, on the Canvas: right-click it in the tree, or use the button under its preview
- The header's @ puts a file's line range into the prompt

### Editing
- The editor highlights many languages and saves when you leave a file; copy the whole open file, unsaved edits included
- A file changed on disk is reloaded if untouched; if you are editing, you are told and the save is stopped
- A preview (HTML, picture, PDF, video, sound) redraws soon after it is rewritten, and a video or sound carries on from where it was
- Changes since HEAD beside the line numbers, with an inline diff
- A list of saved versions to compare or restore; replaced files are kept three generations back
- What you were looking at (editor or preview, position, tree) is remembered per cell and directory

### With the agent
- The agent opens a file in the side pane, choosing the view and the line
- The agent puts up a checklist, and your OK / NG and notes come back as your next message; closing it unsent is reported too
- A bundled skill edits video with ffmpeg (cuts, joins, subtitles and more), showing its plan on the Canvas first, in the same dark editor: the card plays the edit from the original, and you trim, split, reorder and delete clips and edit and retime the text before it is rendered; a video picked in the file tree starts as one clip of its whole length. Beside the player the card lists what is said, a sentence a line, playing from a line when it is pressed and striking out what the edit cuts; a video opened from the file tree is transcribed on this machine (whisper.cpp) and its silences and filler words cut (mulmorecast) on its own, in the background, and you correct the result there: cut a line's part or put it back, and fix a line's text in the transcript. The card opens simple (player, transcript, finishing) and a switch adds the hand-editing tools; Space, J / K / L, frame steps and in / out marks work as in a video editor, and the timeline draws each clip's waveform. Its film button renders any edit, sped-up, moved and repeated parts included, to `<name>.edited.mp4` beside the original, with the card's text burned in, without an agent, then burns captions, topic labels and highlighted phrases into `<name>.edited.captioned.mp4` from the card's transcript (wording by Claude Code), whose words you fix on the card and burn again without the model; a button has Claude Code write the publish text (title ideas, a description with chapters, tags) from the edited transcript, to copy; another makes a thumbnail, a frame with a catch line Claude Code wrote, shown on the card, whose line you fix there and draw again without the model

## Git, worktrees and PRs

More: [Worktrees](worktree.html) · [GitHub](github.html)

### Git and worktrees
- Every cell's header shows the branch, uncommitted changes and ahead / behind
- Start a worktree from an issue (branch `issue/<n>-<slug>`) and open an agent with the issue as its draft; the same issue reuses what exists
- One agent per worktree
- A new worktree inherits the project's settings, with colours shifted a little, and sorts right after the project
- Separate dev-server ports or database names per worktree
- A merged PR is announced, with a choice to keep or remove the worktree
- On macOS, worktree folders are left out of Time Machine and Spotlight

### PRs and issues
- **Pull requests & Issues** shows the PRs and issues of several repositories together, and starts work with the agent and account you choose
- **Open PR** creates the PR, adding `Fixes #n` for work started from an issue
- The header shows the PR in progress and the issue it closes; the roster shows each PR's stage (draft, CI failing, ready, …)
- Comment on the issue when work starts and when it merges; when it cannot, the header says why and how to fix it
- GitHub board (experimental): each piece of work's issue, PR and terminals on one card, in columns by stage, with the review verdict and whether it can merge
- Insights: a GitHub repository's development since its first issue and PR — issue and PR counts, time to close and merge, review comments, reasons for change, bugs and regressions, deploys and the CI failure rate — as tiles and monthly charts, kept up to date in the background, each repository in a tab of its own
- Bottleneck report: from Insights, an agent works out what a repository waits for, whose turn it is, which checks are slow, where bugs gather and which pull requests had to be repaired afterwards, and files the findings you pick as issues
- GitLab (self-hosted too) merge requests and issues

### The Overview
- One screen lists what every project waits for you to answer, longest wait first; Claude's questions are answered there, and a permission prompt opens its terminal
- An agent can ask you for a decision with its background, what each choice leads to and its recommendation, so you need not read the terminal
- Write what you want done in your own words: it is split into issues and each is worked on to the merge

### Reviews and handing out issues
- A repository can write down its review rules (reviewers, round limit, LGTMs needed), and an agent runs the review one round at a time
- A bundled skill takes an issue through implementation and review to the merge; a reviewer's findings need evidence
- Hand several issues to implementers, each in its own worktree
- An issue queue kept on the server starts the next issue as a place comes free, and goes on with work and reviews after a restart; an issue written from outside the repository waits for your approval
- The next release is prepared by itself once enough was merged, and you are asked whether it goes out (off until a project declares it)

## Command palette and keyboard

More: [Configuration](config.html#keymap)

- The command palette finds and runs every action, described; it also goes to screens, terminals, files, settings, PRs and issues, and past conversations
- A leading symbol narrows it: `>` actions, `@` terminals, `/` file names, `#` text in files, `?` the list
- Frequent and recent items come first; add aliases and favourites. Tab offers run, favourite and copy-the-key; a search box can sit in the toolbar
- Switch theme, language, sound, view and cell order from the palette
- Each cell action has one name, reachable from a header button, a key or the palette
- Bind keys by pressing them in Settings; two-key sequences work, and bindings that cannot work on macOS are flagged
- Keys that open screens (Library, Skills, Processes, Usage, …) and one that goes back and forth to the last screen; keys also move between the grid's cells
- Small settings such as copy on select, and Enter jumping back to the latest output after scrolling up
- Focus mode goes full screen and hands Cmd/Ctrl+W, T, N and the like to the app's keys where it can
- Set the prefix key of the app's own tmux (off by default, so Ctrl+B reaches the agent)

## Settings and appearance

More: [Configuration](config.html)

### The Settings screen
- Global settings and per-directory settings can both be changed on screen; config.json can be reloaded without a restart
- A button beside each setting starts the skill that writes it through conversation
- The help icon opens a help desk that answers from the guide and the changelog
- Settings → Help has a Feature list tab that shows this page in the app (the English page in Korean and Chinese)
- The running version, and a notice when an update is out, with the exact command to update

### Per project
- `.mulmoterminal.json` sets a directory's name, icon, colours, theme, font, text size, rank in the cell order, model, sounds and more
- **Directory settings** shows the values in effect, where each came from and which keys were ignored, and changes them in place; saving `.mulmoterminal.json` in Files applies it at once, with key suggestions and errors
- Overrides for one work copy only go in `.mulmoterminal.local.json`
- A repository's repo.json declares its name, icon and colour, and one colour makes the cell's palette
- A faint background image behind a directory's terminals

### Appearance
- Pick a built-in theme or make your own palette, down to the terminal's 16 colours; the Markdown, HTML, form, MulmoScript and collection views on the Canvas take its colours too
- Add, remove and reorder the header's chips and buttons; group buttons into folders
- Header colours per state
- Pin often-used collections to the toolbar
- Playful touches (confetti, Playful effects: eleven built-in pictures, among them a bathhouse tub boiling under an ukiyo-e mural and a steam locomotive), with your own images and videos if you like

## Canvas, collections and shared apps

More: [From a collection](from-collection.html) · [MulmoCast videos](mulmocast.html) · [Spreadsheets and charts](spreadsheet.html) · [Shared apps](shared-apps.html)

### Canvas
- Documents, HTML pages, charts, sheets, 3D models and more that the agent made appear on the canvas beside the cell; formulas are drawn in documents, inside mermaid diagrams too; a link to another site in an HTML page opens in a new browser tab
- Open Markdown, HTML and MulmoScript files on the canvas without an agent
- Edit a document on the canvas inside its card, and draft what you changed into the cell\'s input box as a diff with its Chat button (not sent)
- Open any app (a GUI tool or an installed plugin) for any cell, whatever tools its folder switched on: name it and the agent opens it, press **Apps** on the canvas (or **Apps on the Canvas** in the command palette) to fill in its form yourself, or run `mulmoterminal app` from a shell
- Turn a plan into a canvas page whose choices come back as your next message
- Retouch a photo with the agent, in a dark editor with its controls in tabs: light, colour, detail and effects sliders (folding groups, with the photo kept in view), filters, straighten, rotate, flip, perspective and crop, masks (gradient, ellipse or a painted brush) for part of the photo, and Auto, where the agent decides from the card's measurements; the card shows the open file's path, marks the sliders you changed, and puts one back with a double-click; the original is kept and the result saved as JPEG
- Lay out an image from layers (photos, text, shapes, fills), in the same dark editor: the agent builds it, you move, resize, turn, reorder and edit layers on the card, with a blend mode per layer and light and colour adjustments per photo, and export PNG or JPEG
- Draw in vectors (paths, shapes, text, groups), in the same dark editor: the agent draws named objects; you move, scale and turn them, edit a path's points, draw with a pen, pick objects from a tree, duplicate and delete them, set fill and outline, align and distribute, and save SVG or PNG
- Animate a vector drawing with keyframes, in the same dark editor: the card plays it, you retime and add keyframes on a timeline, and save an animated SVG, a single frame, or a WebM video
- Every editor undoes and redoes your changes: the toolbar's buttons, Cmd/Ctrl+Z, and Shift+Cmd/Ctrl+Z or Ctrl+Y

### Sheets and charts
- A sheet with formulas that recalculates as you edit and saves to Excel; it has many functions for statistics, forecasts and classification, and can hold your own; it opens Excel and CSV files as sheets, and has find and replace, undo, sheet tabs you add and reorder, merged cells, styles and conditional formats, and pivot tables; the agent can edit a saved workbook in place and export it as `.xlsx`, `.ods`, `.csv` or `.json`
- Charts drawn from a sheet's range redraw when the sheet changes; maps, box plots, word clouds, 3D and more
- Keep a CSV as data with a description of its columns, for agents in other conversations to use too
- A bundled skill turns CSV or Excel into summary statistics, tables and charts, and answers questions about the data
- The agent brings in outside data with its source credited: Japanese government statistics from e-Stat, a Japanese company's annual securities report from EDINET, its public record from gBizINFO and its registered facts from the corporate-number service, Bank of Japan and FRED time series, and a US-listed company's annual figures from SEC EDGAR; it searches, you pick the table or report, and it opens as a sheet; the API keys (and SEC EDGAR's contact address) are entered in Settings and kept in a file of their own
- A bundled guide skill for someone new to analysis turns a worry into a question the data can answer, and explains the result with a check for over-claiming

### 3D and sound
- Build ShapeScript 3D models, with surface patterns written as small functions, clouds, mist, water, wind and sound effects (on screen only), and export them (USDZ, GLB, STL); publish to a public gallery
- Assemble solid models of parts, with an inspection report and STEP, STL and drawings
- Write short jingles and sound effects, played with a waveform; save as MIDI

### MulmoCast
- Open a MulmoScript on the canvas and edit any beat; changes redraw at once
- The header's menu lists the project's decks and shows them on the canvas
- Write a scene as a Remotion animation

### Collections, feeds and the wiki
- List collections and start a conversation from one; it runs beside the collection
- A per-cell pane lists the directory's collections, with done notifications and live updates
- Bring in collections from the registry in Discover; read feeds and the wiki
- Accounting (the books) opens from the collections screen too
- Work with Google Calendar from collections and conversations
- Gather the development log of several work copies into the wiki (worklog)

### Shared apps
- Publish a collection as an app others use, with a view per kind of visitor and an entrance of its own
- Templates: forms, polls, question box, tally, booking, scheduling and more
- A collection can cap how many entries it ever takes; once full, more are refused, and its pages can show how many places are left, in the author's preview too
- Choose what visitors see; people are told apart without showing emails, and cannot be followed across apps
- Set the public page's colours, banner and social card; visitors can make a copy for themselves

## Blueprints (experimental)

More: [Blueprints](blueprints.html)

- A full-screen flow that interviews you, writes a spec, and builds step by step with checks, with Claude Code
- Build on a base: local (Express, SQLite, Vue), Firebase, Cloudflare or Supabase, ending with a security check
- Build an app from a collection (from-collection), styled like the collection
- Document work: write, polish, review, compare, summarize, verify, glossary, house style; findings carry quotes
- Tidy an existing repository through PRs
- A step's questions come with choices, costs and a recommendation; a failed step is retried
- Try an example with a sample document
- Builds grouped as waiting for you, in progress and done
- Install packs from a registry

## Cost and load

More: [Feature reference](features.html)

- A cell's header shows the model, context used and total tokens; a click switches the context chip between how full it is and the tokens left
- The toolbar shows Claude's and Codex's usage limits (5 hours, 7 days) per account; set the interval or turn it off
- **Usage** looks back over recent weeks: spend, conversations and PRs by week, project and agent, with a breakdown by model and tokens
- **Processes** shows each session's processes to stop them, and worktrees that can be removed
- The machine's load in the toolbar, and how late the server itself answered when that reaches half a second (on Windows too)
- Estimated cost for the session, today and this month in Settings

## Running, operations and languages

More: [Getting started](getting-started.html)

- MulmoOffice: a mode that uses the app without the terminals, switched by the name at the top left of the toolbar; its places are Documents and Collections, with a Chats menu (new chat, earlier chats) that shows one chat with the agent, and it is entered at Documents every time from that name, while the `/office` address starts from Documents, Collections or the chat by what there is. Both places offer examples of work to start from (minutes, an estimate, a customer list and so on), which put a request in the chat's message box to change and send: cards in an empty place, one row that can be put away otherwise; a chat nothing has been said in shows the document examples while its message box is empty. A file dropped on an office chat, or chosen with its button, is copied into the workspace, and the chat offers what to do with it by its kind (a chart from a spreadsheet, a summary of a document, a new deck from slides and so on), and a `.pptx` also as a PDF when LibreOffice is installed and can convert it. Documents holds what the agent made, kept with its versions, opened into the conversation about it that is still open (resumed when it is off screen) or, once that has closed after a long pause or grown large, a new one that starts from the note the last one left, gone back to at any version kept, or taken off the list; the conversation under a collection is a chat there too; a tab for each conversation about a document, named after the document, switches between them and closes one; `--office` or the `/office` address opens straight into it
- Start with `npx mulmoterminal` (it reads the `.env` where you run it); `init` checks the setup and prepares config.json, an old Node stops with how to update, and a broken npx cache is spotted with the command to clear it
- With tmux, terminals survive a server crash or restart (psmux on Windows)
- A crashed server is brought back by the launcher and the browser reconnects
- Stop the server from Settings or with `mulmoterminal stop`
- Starting a second copy asks first
- The server listens on this machine only by default, and can be opened wider
- Terminals left idle are closed automatically; terminals left from an earlier server can be listed and stopped
- Scheduled built-in tasks (feed refresh, calendar sync) catch up on what they missed while stopped, and can be switched off
- A skill runs on its own when its `SKILL.md` says when (`schedule:` a daily UTC time or an interval), as a new Claude, Codex or Antigravity chat, in the workspace or in its saved project
- **Automations** lists everything that runs on a schedule (built-in tasks, `tasks.json` tasks, scheduled skills) with its schedule, last run and result, next run and failures, in your time zone
- With MulmoClaude on the same workspace, a scheduled task or skill runs once per window between the two, not once in each
- Languages: English, Japanese, Chinese (Simplified and Traditional), Korean
- After an update, **What's new** opens the new version's guide; every release and its guide can be listed
- A bundled skill checks your settings and existing issues before filing a bug
- Experimental: run the server on another machine and connect over SSH
