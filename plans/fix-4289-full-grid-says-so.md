# A full grid: a start reports success with no cell (#4289)

## Problem

A session started from an issue, the Library or a skill evaluation gets no cell when the grid is full. `placeStartedChat` answers
`false` then, and none of the callers read it: the skill evaluation even pointed at a cell that is not there.

## Fix

Each start reads the answer and says, where it already says why a start failed, that the session is running without a terminal and how
to get to it:

- an issue: close a terminal and press Start again. The server finds the session in the issue's worktree and, as nobody holds it,
  answers `resumed`, which gives it a cell.
- the Library and the skill evaluation: close a terminal and resume the conversation from the Library.

`startIssueWork` still answers `true`: the work did start, and the board has to be read again to show it.

Judged after the start, not before: the grid can fill up during the wait.

## Left out

- Giving these sessions a cell by themselves once there is room. That needs the mark for a session without a cell
  (`markUnplacedSession`), and the grid shows what it finds by that mark, so a start could take the screen from what the user went to
  (#4281).
- Chats started by `useChatLauncher.ts` (collections, Settings skills, help): their sessions carry that mark, so the grid takes them
  when it has room.
