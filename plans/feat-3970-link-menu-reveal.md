# feat: "Show in folder" on a printed path's right-click menu (#3970)

## Problem

Handing a file the agent produced to another app (an upload form, a chat) means showing it in the
OS file manager. The Files tree offers "Show in folder" (#2039), but a path printed in the terminal
does not: its menu (#3238) has pane / tab / Files view / copy. Getting there took four steps, and a
file outside the cell's directory has no tree row at all, so it could not be reached that way.

## Change

- `TerminalLinkMenu.vue` gains a fifth item, **Show in folder**, between "Open in the Files view"
  and "Copy the path". It posts the path's absolute spelling (`absolutePathOf`, the same string
  "Copy the path" gives) to the existing `POST /api/files/reveal`, through `askTheMachine` as the
  tree does. A failure (including the remote-server decline) is said in the menu's notice.
- Offered only for a cell on this machine (`host === null`), like the tab and the Files view: a
  remote cell's path names a file on its host (#3506).
- One label for files and folders. The menu does not know which a path is without asking the
  disk; the route already opens a folder as itself and selects a file in its parent.
- `/api/files/reveal` expands a leading `~` (`~`, `~/…`, `~\…`) to the server's home before the
  absolute-path check. The browser does not know the home directory, and Claude Code prints
  `~/…` paths. Only this route: `/api/open-dir` and `/api/files/open` are unchanged.
  The flag-safety invariant (no argument derived from the path starts with `-`) holds: an
  expanded path is absolute, and any other `~` spelling stays relative and is refused.

## Tests

- `reveal.spec.ts`: `~/…` is revealed under the injected home; `~user/…` is still a 400.
- `TerminalLinkMenu.spec.ts`: the item is offered on a local cell, absent on a remote one, posts
  the absolute path, and shows the server's error in the notice.
