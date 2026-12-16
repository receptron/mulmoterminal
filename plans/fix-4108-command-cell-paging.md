# fix #4108 — a command cell survives a page turn

## Problem

In the tiled grid only the current page is mounted. A command cell (a `script.json` script or a
header `run:"shell"` button) handed its terminal no `persist-key`, so its slot was ephemeral: the
unmount of a page turn released it, the socket closed, and the server's `/ws/run` close handler
killed the command's process group. Showing the page again mounted a fresh cell whose new socket
spawned the command again. So leaving the page stopped a running command, and coming back ran it a
second time.

## Rule

A command cell's terminal lives as long as the CELL, not as long as its component: the same
lifetime launcher and agent cells already have.

## Change

- `CommandCell` is given the cell's id and files its terminal under `cellSlotKey(id)` with
  `persist-key`, as `LauncherCell` does. An unmount detaches; the process keeps running.
- Whether the command finished is kept on the slot (`ConnViewState.commandExited`), set by the exit
  or error frame and cleared by the next connect, and `CommandCell` reads it instead of a component
  `ref`. A remount therefore shows "Run again" for a command that ended while the page was away.
- `attach` reconnects, instead of reusing, a live slot whose command differs from the one the view
  asks for. The decision, session rule included, is `slotMismatch` (`src/composables/slotMismatch.ts`);
  its session half was compared against `main`'s expression over every combination before the move. A launch cell is torn down before it shows its form, so this should
  not occur; it is the guard that keeps a stale socket from being shown under the wrong command.
- Closing is unchanged: `GridView.onClose` already terminates `cellSlotKey(cell.id)` when it is live,
  and it is the only path that removes a command cell (the server's close notice drops session cells
  only; the empty-cell closes never touch an occupied one). The grid itself is mounted directly under
  `App.vue` beneath its overlays, so leaving it for another screen does not unmount it.

## Not covered

- A command that ends while its page is away plays no sound and no confetti: those belong to the
  mounted cell's `onExit`, and a detached slot has no handlers. Before this change the command was
  killed instead, so nothing is lost.
- A reload still drops command cells (they are not persisted) and so ends their commands, as before.
