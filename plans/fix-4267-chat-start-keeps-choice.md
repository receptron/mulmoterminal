# A chat that is still starting leaves the screen to what the user chose meanwhile (#4267)

## Problem

Starting a chat from Help, a Settings skill or a collection waits for the server to start a session. When the session came, the
chat took the screen, whatever the user had gone to in between: another conversation was replaced, and another screen was left.

## When the user has gone elsewhere

`onScreen.ts` notes the screen as the user first presses something after asking, and compares it once the chat is ready.

- The screen is its address, what the grid shows (the enlarged cell, or the page of the tiles), the collection and the record open in
  a pane or in the browser, and the chat picked in a collection's pane. `viewNow` is the one list of these.
- It also changes by itself: the office picks a conversation once the config has loaded, a drawing enlarges its cell, a page closes
  up. So what it became before the first press is not a choice. A click with no press, as assistive tools send, and the browser's
  back button count as presses. So does a record that a custom view's frame reports, whose own presses the page does not hear.
- A chat asked for this way that was shown meanwhile counts too. Of two started one after the other, the first to be ready is shown
  and stays, also on the tiles, where both are on the page: the user can be typing in it.

A collection's action asks the host for its prompt before it starts its chat, and the plugin hands over the prompt alone.
`pressedFor.ts` keeps where the user was, and which project and collection it was, from the press.

## What happens then

- The chat is placed `aside`: it gets its cell, and the enlarged cell, the page, the screen and the keyboard stay. Its canvas is not
  opened.
- A collection's pane keeps the chat the user turned to in it, and the one beside a record they opened. The grid behind it stays too. A tab that took over
  from one that ended is not a choice.

## Who shows the chat

Only the page that asked for it. The grid also looks for sessions without a cell, and could find this one first and show it. The
launcher now asks the server for `reveal: false`, so that search gives it a cell quietly, and `useStartedChats.ts` shows that cell when
the launcher's own request comes. The card put in the canvas while the chat starts no longer enlarges a tile either. On sorted tiles the
quiet cell can move another terminal onto the page, and that one leaves the keyboard alone too.

Opening the canvas can wait for a file to be saved. It is dropped when the user has gone elsewhere, or
another cell has been enlarged, by then.

## Left out

- Picking something inside a screen (a row in the Library, a card on the GitHub board, a record the collection's own table opens) is
  not seen as going elsewhere. Each screen keeps that to itself.
- Help that is ready before the config has loaded can lose the office to the conversation the office picks then. That was so before.
- Start on an issue and the skill evaluation's draft place their chats themselves, and still show them when they are ready.
- On the tiled grid, moving to another tile of the same page is not seen as going elsewhere.
- On tiles sorted by status or priority, a new chat's page is worked out from the manual order, so it can be on a page not shown.
  That was so before.
