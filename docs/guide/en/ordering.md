---
title: Cell order — attention first, manual, or project priority
nav_title: Cell order
layout: default
parent: Essentials
grand_parent: English
nav_order: 3
description: How MulmoTerminal orders the terminals (cells) in its grid. The three orders, your own orders (gridOrders), giving each project a rank (orderPriority), and how the launcher's chips and worktrees follow it.
---

# Cell order
{: .no_toc }

The terminals (cells) in the grid can be ordered three ways. With several agents running at once, knowing
where each one sits saves you hunting for it.

1. TOC
{:toc}

## Switching the order {#switch}

Press the ordering button just right of **+** (new terminal) in the toolbar. A menu of the three orders
opens, with the current one checked; the button's icon also shows the current one.

![The ordering menu: Attention first, Manual, Project priority](../images/ordering-menu-en.png)

| In the menu | How cells are ordered | Good for |
|---|---|---|
| **Attention first** | Cells that need you come first | Running many agents and noticing at once when one calls |
| **Manual** | The way you arranged them | Deciding where each one lives and keeping it there |
| **Project priority** | By the rank you gave each project (directory), lowest first | Keeping projects in the same order every time |

It starts on **Manual**. The order you pick is saved with the grid's layout.

You can also switch from the command palette, or bind keys (`order-auto`, `order-manual`,
`order-priority` → [Keyboard shortcuts](config.html#keymap)).

Orders you define yourself are listed under these three ([Your own orders](#custom)).

## Attention first {#attention}

Cells are ordered by what they are doing:

1. waiting for your input or permission
2. finished their work
3. doing nothing
4. working — including a cell whose turn ended with work still running in the background

Empty cells, where nothing has been started yet, always come last.

- Cells in the same state keep their **Manual** order. Only the cell whose state changed moves; the others
  stay put.
- A page holds 9 cells, but the order is worked out across all pages. A cell on page 3 that calls you
  moves ahead of every cell that does not need you, so it comes up toward page 1.
- The terminal you are using is not moved to another page. Sorted onto one, it stays at the edge of the
  page you are on, in the place of one other cell, until you go to another page or pick another order.
  Once you use another terminal, it moves with the next sort. The other cells are sorted as usual. This holds for every order except **Manual**.
- In this order you cannot move cells by hand (the move buttons are hidden).

## Manual {#manual}

Cells stay where you put them.

- **Grid**: the **‹** and **›** buttons on each cell's header move it one place left or right.
- **Enlarged list (the roster)**: drag a row by its header, or use the move items in the row's **⋮** menu.

Switching to another order does not lose your arrangement; switch back to **Manual** and it returns.

## Project priority {#priority}

Cells are ordered by the rank each project (directory) has, **lowest first**, so projects always come in
the same order.

### Giving a project a rank {#set-rank}

Three ways, all writing the same value:

**Reorder them all at once**: **Settings** (the gear at the top right) → **Sort order** lists the launcher's
directories in the order the launcher shows them (all but the workspace chip, which always comes first), each with its rank, grouped by the thousand (0 – 999,
2000 – 2999, …). The arrows swap a row with its neighbour inside its group, so only those two directories
change and the gaps you left stay where they are. Two directories that share a rank cannot be told
apart by swapping, so there the moved one takes the free number beside them instead; with no free
number there, the arrow is off. To move a row to another group, or to give a directory
without a rank one, pick the group from the row's menu: it goes to the end of that group, at its last rank
plus 10 (or, when that would run past the group's end, the highest free number above its last rank; with
none free, the group cannot take it). A rank is written to whichever file already holds it, or to `.mulmoterminal.local.json` (this
machine only) when neither does.

**One directory at a time**: **Settings** → **Directory settings**, open the directory, and type a number
into **Grid priority** under **Change here**.

**In a file**: write it in the directory's `.mulmoterminal.json` (→ [Per-project settings](config.html#per-dir)):

```json
{ "orderPriority": 10 }
```

### The rules {#rules}

- **A smaller number comes first.** Negative numbers work (`-1` comes before `0`).
- **Directories without a rank come after the ranked ones.** Giving one project a rank does not move the
  others.
- **Equal ranks keep their Manual order.**
- The rank belongs to the **directory**. Two cells opened in the same directory share it.
- Empty cells come last here too.

Leaving gaps — 10, 20, 30 — makes it easy to slot a project in between later.

## Your own orders {#custom}

When none of the three fits — say, cells that are working at the top, and below them whatever finished
or is waiting for you, most recent first — you can define an order yourself. Each one you define is
listed in the ordering menu and the command palette, under the three built-in ones.

There is no control for this in Settings. Ask the **`mulmoterminal-dirs`** skill in a cell
("put working cells first, then the newest finished"); it writes `gridOrders` in
`~/.mulmoterminal/config.json`. Then reload the tab and pick the new order from the menu. Written by
hand, it looks like this:

```json
"gridOrders": [
  {
    "id": "working-first",
    "label": "Working first, newest finished",
    "keys": [
      { "by": "status", "rank": [["working"], ["blocked", "done"], ["idle"]] },
      { "by": "statusChangedAt", "newest": true }
    ]
  }
]
```

An order is a list of keys, compared in turn. Cells that no key tells apart stay in the order you
arranged them, and empty cells are always last.

| Key | Orders cells by |
|---|---|
| `status` | Their state: `working` (including work left running in the background), `blocked` (waiting for your answer), `done` (finished), `idle`. Each inner list is one rank, so `["blocked", "done"]` puts the two together. A state you leave out comes after the listed ones |
| `statusChangedAt` | When they reached their current state, newest first (`"newest": false` for oldest first). Working cells are never moved by it: they keep the order you arranged, so the grid does not jump with every step an agent takes. The time is kept when MulmoTerminal restarts, so the order comes back as it was (only the most recent idle times are kept, so a cell left idle far longer than the rest may come back as unknown) |
| `priority` | Their project's rank, as in [Project priority](#priority) |

- `id` is lowercase letters, digits, `-` and `_` (up to 32). The grid remembers your choice by it, so
  change the `label` freely but keep the `id`.
- An entry with a mistake in it is left out of the menu, without an error. If an order does not
  appear, check its spelling.
- If you delete the order you are using, the cells stay where you arranged them, and the menu says
  the order is no longer in `gridOrders`. Putting it back brings the order back.

## The launcher's chips follow the same rank {#launcher-chips}

The directory chips on the new-terminal screen are ordered by the same rank, **whatever order the grid is
on**. The workspace chip always comes first; directories without a rank come after the ranked ones, in the
order you last launched them.

Without ranks the chips move every time you launch something; ranks keep them in order.

## A worktree sits after its project {#worktree}

A [worktree](worktree.html) cut from a project gets **the project's rank plus one**, so it sorts after the
project instead of at the end. If another project already has that number, Manual order decides between
the two. If the project has no rank, neither does the worktree.

The rank comes with the settings MulmoTerminal copies into a new worktree, and that copy is not always
made — for example when the repository does not gitignore its local settings file. The conditions are in
[Worktrees inherit this file](config.html#worktree-inherit).

## When cells are not where you expect {#troubleshooting}

- **You gave a rank but the grid did not change**: the grid uses ranks only while the order is
  **Project priority**. Check the ordering button. (The launcher's chips use ranks whatever the order.)
- **You are not sure the rank is in effect**: **Settings** → **Directory settings** shows each directory's
  values in effect and the file each came from (→ [When a setting does not take effect](config.html#dir-settings-preview)).
- **You cannot move a cell**: the move buttons and dragging work only in **Manual**.
- **Cells move by themselves**: in **Attention first** a cell moves whenever its state changes. Choose
  **Manual** to stop that.
