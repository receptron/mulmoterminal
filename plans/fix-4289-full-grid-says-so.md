# A full grid: a start reports success with no cell (#4289)

## Problem

A session started from an issue, the Library, a skill evaluation or a chat button gets no cell when the grid is full.
`placeStartedChat` answers `false` then, and its callers do not say so: the skill evaluation even pointed at a cell that is not there.

## Fix

One bar over every screen (`NoCellBar.vue`), not a sentence per page. A page's own sentence is lost when the user leaves it or picks
something else, and the way back differs: the board drops its Start button once the issue has a worktree, and the Library does not list
conversations in temporary directories.

- `placeStartedChat` keeps what the grid refused (`chatsWithoutCell.ts`), so every start through it is covered.
- **Open** places the same sessions again, in the order they were started, as many as there is room for. It is off while the grid is full.
- A kept session is opened as one the user reopens (`resumedIn`): it can have ended by then, and its conversation is found only from the
  directory it ran in. So the promote, tidy and skill evaluation routes answer with that directory too.
- One that gets a cell any other way is forgotten, and Dismiss forgets them all.

Judged after the start, not before: the grid can fill up, or get room, during the wait.

## Left out

- Giving these sessions a cell by themselves. The mark for a session without a cell (`markUnplacedSession`) can do it quietly
  (`reveal: false`), on the next visit to the grid, new session or reconnect; closing a terminal alone does not trigger it. Chat button
  sessions carry that mark already.
- Keeping the list over a reload of the page.
