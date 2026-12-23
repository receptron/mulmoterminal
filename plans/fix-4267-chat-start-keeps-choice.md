# A chat that is still starting leaves the screen to what the user chose meanwhile (#4267)

## Problem

Starting a chat from Help, a Settings skill or a collection waits for the server to start a session. When the session came, the
chat took the screen, whatever the user had gone to in between: another conversation was replaced, and another screen was left.

## Change

- `startCollectionChat` notes where the user is before it asks (`onScreen.ts`): the screen, the enlarged cell and the page.
- When the chat is ready and any of these has changed, it is placed `aside`: it gets its cell, and the enlarged cell, the page, the
  screen and the keyboard stay. `insertCellUnrevealed` already adds a cell this way for a worker started in the background.
- Its canvas is not opened then. A card in it is reported on the cell like any other that was not seen.
- A collection's pane keeps the chat the user turned to in it while the new one was starting. The new one is a tab beside it.

## Two chats started one after the other

The first to be ready is shown. The second finds the screen changed and is placed aside: the user can be typing in the first.

## Left out

- Start on an issue and the skill evaluation's draft place their chats themselves, and still show them when they are ready.
- On the tiled grid, moving to another tile of the same page is not seen as going elsewhere.
