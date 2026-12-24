# A launch that waited leaves the keyboard in the terminal used last (#4326)

## Problem

A launch from the panel can wait, for its folder to be checked or a worktree to be made. Typing in another tile meanwhile keeps
the keyboard there. Typing in the tile used last did not: `inAnotherTile` leaves that tile out, as a chat asked for with a button
may have been asked for from it. An enlarged terminal was left out too, and the new one was enlarged in its place.

## Change

The panel is outside every terminal, so for its launches typing in any cell since the launch was asked for is going there.
`typesInCell` says so, and only `stillWaitingFor`, the rule for panel launches, asks it.

- On the tiles the new terminal comes up without the keyboard.
- Behind an enlarged terminal it starts without being shown, as when another terminal was enlarged meanwhile.
- As with every other tile, clicking into the terminal is enough: the first key would otherwise still go to the new one.

## Left out

- A chat started with a button keeps its own rule (`stillOnScreen`).
- On the tiles the grid still turns to the page of the new cell, which would never start on a page not shown. When that is
  another page, the terminal typed in leaves the screen with the page it is on.
