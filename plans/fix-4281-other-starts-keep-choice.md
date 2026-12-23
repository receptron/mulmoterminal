# Sessions started from an issue, the Library or a skill evaluation leave the screen too (#4281)

## Problem

#4267 made a chat that is still starting leave the screen to what the user chose meanwhile, in `useChatLauncher.ts`. Start on an
issue, promoting or tidying in the Library, and drafting the tasks of a skill evaluation call `placeSpawnedChat` themselves after
waiting for the server, so they still took the screen.

Starting from the GitHub board stays on the board, but it had the fault as well: once the user had left the board and enlarged a
conversation, the new cell replaced it.

## Fix

- `placeStartedChat.ts` is the one place that decides: the session is shown where the user still is where they asked, and is placed
  `aside` otherwise. The launcher and the three starts call it. Each notes the screen (`onScreenNow`) before its wait.
- A session placed behind the board is not shown, so it does not stop an earlier chat from being shown.
- An issue whose session is there already is opened again rather than started. Placed aside, it leaves the enlarged cell and the page,
  also when it is opened again in the cell it has. Where that cell is the enlarged one, it stays enlarged.

## Not needed

The grid's search for sessions without a cell shows what it finds unless the server was asked for `reveal: false`. It cannot find
these: their routes do not mark the session as being without a cell (`markUnplacedSession`).

## Left out

- What #4267 left out: picking something inside a screen (#4284), another tile of the same page (#4282).
- A session that is opened again in the enlarged cell after the user went to that cell does not take the keyboard.
