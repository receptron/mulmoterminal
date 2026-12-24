# A full grid: a start reports success with no cell (#4289)

## Problem

A session started from an issue, the Library, a skill evaluation or a chat button gets no cell when the grid is full.
`placeStartedChat` answers `false` then, and its callers do not say so: the skill evaluation even pointed at a cell that is not there.

## Fix

One bar over every screen (`NoCellBar.vue`), not a sentence per page. A page's own sentence is lost when the user leaves it or picks
something else, and the way back differs: the board drops its Start button once the issue has a worktree, and the Library does not list
conversations in temporary directories.

- `placeStartedChat` keeps what the grid refused (`chatsWithoutCell.ts`), so every start through it is covered.
- **Open** (`openWithoutCell.ts`) places the same sessions again, in the order the grid refused them, as many as there is room for. It
  is off while the grid is full.
- Each is asked about first, and opened only when the server shows it is there to go on with: nothing has it open, and it runs, or it
  is an issue's session found to reopen (`resumedIn`) whose directory lists its conversation. Attaching to one another window has would
  take it away, and one that is not there would be replaced by an empty session. The bar says why the others were not opened; those that
  could not be checked stay, as does one its directory does not list (the list is capped, and codex, antigravity and muse save a
  conversation under an id of their own), as does one that ended while the others were asked about.
- The check and the attach are two requests, as everywhere a session is opened (launcher, command palette, Library): another window can
  attach in between, and is then told its session went on here.
- Opening turns a sorted grid to the page the session is on, which is not where it was inserted. Other starts keep their page.
- One that gets a cell any other way is forgotten, and Dismiss forgets them all. A chat started from a collection is listed in that
  collection's pane once it has a cell.
- The bar is over every screen, and hidden while a modal dialog is where the user can answer it (`dialogInReach.ts`). Asked of what is
  on the screen, not of a list of places where one is out of sight: a dialog can stay open in a parked cell, in the grid behind another
  screen, or in a closed screen.

Judged after the start, not before: the grid can fill up, or get room, during the wait.

## Left out

- Giving these sessions a cell by themselves. The mark for a session without a cell (`markUnplacedSession`) can do it quietly
  (`reveal: false`), on the next visit to the grid, new session or reconnect; closing a terminal alone does not trigger it. Chat button
  sessions carry that mark already.
- Keeping the list over a reload of the page.
