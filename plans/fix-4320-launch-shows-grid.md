# A launch chosen over another screen brings the grid to the front (#4320)

## Problem

The grid goes on running under a full-screen view, and the launch panel stays open over one. A launch from the panel, a script
picked in the palette and "new terminal beside this one" only placed the cell. The screen in front stayed, and the terminal
started behind it without a word. `openTerminalAt` already goes to the grid for that reason.

## Change

- `showGridAtChoice` in `gridCover.ts` is the one way to bring the grid up at a cell placed or picked. `useNewTerminal`,
  `usePaletteTerminals` and `gridSessionJump` had it written out each.
- A panel launch, a script and "beside this one" use it once their cell is placed. With no room for one, the screen stays.
- A launch that waited (`asked`, #4290) leaves the screen alone when the user has gone elsewhere since the press. Typing in the
  terminal beside a collection counts too, for these launches only (`stillWaitingFor`): a chat asked for there comes into the
  pane that terminal is in, so its own rule does not count it. A field inside a plugin's shadow root (the forms of a collection
  or of accounting) is found through the event's path, for every launch and chat that waits.
- On the tiles such a launch still turns to the page of its cell, as a cell on another page would never start, but does not ask
  for the keyboard.
- A remote cell has no terminal until its host answers. The grid coming to the front leaves the keyboard free for it, instead of
  giving it back to the tile that had it before (`awaited`).
- What is typed to a cell on the GitHub board is kept by session (`boardReplyState.ts`), with the state of its send, as the
  board goes with every screen that comes in front of it.
- Only over a screen in front of the grid. The office's chat is the grid itself, so a script picked there stays there.

## Left out

- A form open in a collection or in accounting goes with its screen, as with every other way of leaving it. Those forms belong
  to the shared packages. The file editor saves as it is left, and the screens in `FullScreenOverlay` are only hidden.
- A chat that a button starts has its own rule (`placeStartedChat`).
