# A launch chosen over another screen brings the grid to the front (#4320)

## Problem

The grid goes on running under a full-screen view, and the launch panel stays open over one. A launch from the panel, a script
picked in the palette and "new terminal beside this one" only placed the cell. The screen in front stayed, and the terminal
started behind it without a word. `openTerminalAt` already goes to the grid for that reason.

## Change

- `showGridAtChoice` in `gridCover.ts` is the one way to bring the grid up at a cell placed or picked. `useNewTerminal`,
  `usePaletteTerminals` and `gridSessionJump` had it written out each.
- A panel launch, a script and "beside this one" use it once their cell is placed. With no room for one, the screen stays.
- A launch that waited (`asked`, #4290) leaves the screen alone when the user has gone elsewhere since the press.
- Only over a screen in front of the grid. The office's chat is the grid itself, so a script picked there stays there.

## Left out

- Text typed in the screen that is left is treated as by every other way of leaving it. A reply half written on the GitHub
  board is lost, as it is when the board is closed.
- A chat that a button starts has its own rule (`placeStartedChat`).
