# fix: a new terminal width reaches the pty only once it stops changing (#2943, the drag half)

## What happened

Every width change the pty sees costs a Claude cell one more copy of its screen in the tmux history
(Claude Code repaints on SIGWINCH without clearing scrollback). The browser fitted and sent a
`resize` frame on every ResizeObserver delivery, so dragging the window edge handed the pty every
intermediate width.

## Change

Ported from the fix measured in the fork (highfar-projects/mulmoterminal#4), adapted to this repo:

- `src/composables/ptyWidthSettle.ts` (pure rule plus a small sender): a frame for a new WIDTH waits
  for a trailing 150ms settle; a height-only change and a same-size re-send go at once (the re-send
  is the server's `tmux-size-sync` repair path); going back to the width already sent cancels the
  pending one; a new socket and a released slot drop it.
- `useTerminalConnections.ts` routes the fit's frame and the socket's first frame through it.
  xterm itself is still fitted at once.

Adaptations: the sender puts the frame on the socket itself (given the slot's socket, or null for
a released slot) instead of a callback into the connection module; the spec stubs `WebSocket` with
`vi.stubGlobal` and types the hoisted list instead of casting; code comments do not name the issue.

`useTerminalConnections.ts` sat at the file-length limit (`max-lines`, 600 code lines), so the
copy-on-select wiring (`SELECTION_SETTLE_MS`, `wireCopyOnSelect`) moved unchanged to
`src/composables/terminalCopyOnSelect.ts`. The block was diffed against `main` and is identical
apart from `export`.

## Not covered

A single width change (enlarging or restoring a cell, a tile change) still costs one copy each.
That is the other half of #2943 and is not addressed here.

## Verification

- `test/src/composables/ptyWidthSettle.spec.ts`: the rule, and the frames that reach the socket.
- Real app: a scratch server, a Shell cell, the viewport dragged 1400 -> 900 px in 10px steps,
  tmux's `window_width` sampled throughout. `main` passes through every intermediate width; this
  branch goes to the final width directly, with an extra step only when the drag pauses longer
  than the settle time.
