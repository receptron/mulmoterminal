# A launch that waited leaves the keyboard in the terminal used last (#4326)

## Problem

A launch from the panel can wait for a folder check or a new worktree. When the user goes back to the terminal used last and types
there meanwhile, the new terminal takes the keyboard as it starts, and the rest of the text goes to it. Any other tile keeps the
keyboard since #4320.

`inAnotherTile` in `typingPlace.ts` leaves out the tile in use at the first press. That is right for a chat started by a button,
which can be in that very tile. For the panel the keyboard was in the panel, so going to any terminal afterwards is a choice.

## Change

- `typesInTile` tells whether a tile was gone to since, whichever it is. `stillWaitingFor`, which only launches from the panel
  use, counts it next to the terminal beside a collection.
- On the tiles the new terminal starts beside it, without the keyboard. Behind an enlarged terminal it starts unseen, as it does
  when that one was enlarged during the wait (#4290).
- The launch form of an empty tile does not count: that tile closes for the new terminal.

## Left out

- The new terminal's page is turned to, as a cell on another page would not start. A terminal typed in that is on the page before
  goes out of sight, as with any other tile (#4320). The new terminal does not get the keyboard then either.
- Chats started by a button keep their rule.
