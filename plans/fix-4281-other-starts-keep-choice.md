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
- A session placed behind the board is not shown, so it does not stop an earlier chat from being shown. `viewNow` in `onScreen.ts`
  leaves out what the grid shows while another screen covers it.
- An issue whose session is there already is opened again rather than started. Placed aside, it leaves the enlarged cell and the page,
  also when it is opened again in the cell it has. Where that cell is the enlarged one, it stays enlarged.
- On the tiles that cell can be on a page not shown, where its terminal starts only once the user turns to it. It is placed as a
  cell that goes on with its session, not as one opening it, so a close that comes before that wins even when the page did not hear
  of it. An earlier close is taken back by the server when it finds the session (`issue-work-routes.ts`).

## Not needed

The grid's search for sessions without a cell shows what it finds unless the server was asked for `reveal: false`. It does not
find the ones started here: their routes do not mark the session as being without a cell (`markUnplacedSession`). One the phone or
another agent started for the same issue can be marked, and is shown on that mark, as before.

## Left out

- What #4267 left out: picking something inside a screen (#4284), another tile of the same page (#4282).
- A session that comes to sorted tiles can move the tile in use to the next page.
- A start whose session finds the grid full is reported as done.
- The palette, a restored layout, the launch form and sending to another terminal wait too, and place or jump in their own ways.
- A session that is opened again in the enlarged cell after the user went to that cell does not take the keyboard.
