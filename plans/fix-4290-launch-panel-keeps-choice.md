# A launch from the panel leaves the terminal enlarged meanwhile (#4290)

## Problem

A launch from the panel can wait: for a new worktree, for the tool switches to be carried into a worktree, for the typed directory
to be checked, or for a new worktree on a remote host. The cell came up enlarged after that, over a terminal the user had enlarged in the meantime.

## Fix

The launch forms take the screen as it was at the press (`onScreenNow`) and pass it with `start` and `resume`. When the user has
gone elsewhere since and a terminal is enlarged, the cell is placed behind it: it starts there, and the enlarged terminal, the page
and the keyboard stay. The panel closes as before.

`src/composables/useLaunchPlacement.ts` decides it, moved out of `GridView.vue` with the empty launch cell's removal.

## Kept as it is

- **On the tiles** the page still turns to the cell. A cell on a page not shown is not mounted, so what was asked for would never
  start.
- The empty launch cell stays when it is the one enlarged during the wait.
- A cell's own launch form is unchanged.
- The palette, a restored layout and the other ways in are not planned (see the triage on the issue).
