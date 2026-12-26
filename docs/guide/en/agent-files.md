---
title: See the files an agent made — the last reply, outputs, live previews
nav_title: See the files an agent made
layout: default
parent: Terminals and agents
grand_parent: English
nav_order: 11
description: Open the pages, pictures, tables and videos an agent made beside its terminal, without looking for them. The files its last reply names, the Outputs button, clicking a file name, previews that follow each rewrite, and downloads. Which to use when, and what to do when a file is not there.
---

# See the files an agent made
{: .no_toc }

When an agent says "Done, have a look at `out/summary.html`", you need not go looking for the folder.
**It opens right beside the terminal.** There are three ways.

| When | Use |
|---|---|
| You want a file the reply just named | [From the last reply](#last-reply) |
| You want the finished things, later, in one place | [The Outputs button](#outputs) |
| You see a file name on the screen | [Click the name](#click) |

1. TOC
{:toc}

## From the last reply {#last-reply}

![The pane on the right, with "From the last reply" and three file names at its top, and the contents of the chosen summary.html below](../images/agent-files-reply-en.png)

There is nothing to set up.

1. Enlarge the cell. When the last reply names files, its header shows a **paper clip and a number**.
2. Press it: the Files pane opens on the right. **From the last reply**, at its top, lists the files the reply names.
3. Press one, and it opens below.

- Only files that the reply names and that exist are listed. Rest the mouse on a name to see where it is.
- Each time the agent's turn ends, the list changes to the new reply's. Nothing opens by itself.
- Grok and Muse do not report the end of a turn: press the **circular arrow** at the right to read the reply again.
- Not in cells of a remote host.

## The Outputs button {#outputs}

When finished things go into fixed folders, the newest files in them are always one press away, in the header.
Name the folders **once per project**.

Write them in the project's `.mulmoterminal.json`, or enter them under **Settings → Directory settings**.

```json
{ "outputs": ["out", "reports"] }
```

![The Outputs button in a cell's header, opened to its list of the newest files](../images/v17.0.0-outputs-menu.png)

- The header gets a button with a **picture icon** (Outputs). It lists the files, newest first, and the one you pick opens beside the cell.
- The button carries a **dot** when there is a file newer than what you last saw.
- It lists the files directly in those folders, not those in folders inside them. Name such a folder too when you need it.
- A folder may be missing until the first file is made.
- Not in cells of a remote host.

Tell the agent "put finished things into `out`", and they gather there.

## Click the name {#click}

File names in the terminal can be clicked. In an enlarged cell the file opens in the Files pane beside it, which opens by itself when it is closed.

- **Cmd+click** (Ctrl+click on Windows and Linux) keeps the file you have open and uses a new tab.
- With a line number, as in `src/a.ts:42`, it opens at that line.
- **Right-click** to show it in its folder, or to copy its path.
- Files outside the project open too.

How each kind opens is listed under [Clicking a file path](features.html#file-links).

## What you can do with an open file {#pane}

| Kind | What you see |
|---|---|
| An HTML page | The finished page |
| Pictures, PDF | As they are |
| Video, sound | A player |
| Text, such as Markdown, CSV and source code | The contents, which you can also edit and save |
| Word, Excel | Not shown. **Open in OS** opens them in their own app |

- **When it is made again, what you see changes too.** The pane reads the file again when the agent rewrites it. Video and sound go on from where you
  were. Ask for a larger heading, and watch it change beside the terminal.
- **Download** is a button in the header (for files inside the project), for when MulmoTerminal runs on another machine or you have it open on a phone.

## When it is not there {#troubleshooting}

| What you see | What to do |
|---|---|
| "From the last reply" says "none" | The reply does not name a file. Ask "Where did you put it? Write the path" |
| There is no paper clip | The cell is not enlarged, or you have seen these files in the pane already. **Browse files in the app**, in the menu of the path, opens the pane too |
| There is no Outputs button | `outputs` is not set, or not written right. See whether **Settings → Directory settings** lists it after "Dropped as invalid" or "Not settings this app reads" |
| A file is not in the list of outputs | It is in a folder inside the folder, its name begins with `.`, or 30 newer files come before it |
| No outputs in a new worktree | `outputs` in `.mulmoterminal.local.json` is not carried over. Write it in `.mulmoterminal.json` and commit that |

## More {#more}

- [Setting up the Outputs menu](config.html#outputs)
- [The Files pane and its tools](pane-tools.html): an agent opens a file to show you
- [Feature reference](features.html)
