# feat: offer the conversation at the top of a pane's copy-mode history (#3649)

## Problem

With Claude Code in its default TUI (no `tui: fullscreen`), the wheel puts the tmux pane into
copy-mode, which scrolls one line per notch and stops at `history-limit`. Above that, the session's
conversation pane can read every turn from the agent's log, but nothing points there.

## Approach

- **tmux already knows the top.** In copy-mode `#{scroll_position}` reaches `#{history_size}` at the
  top (measured for #3649 on tmux 3.6a). The server already asks `#{pane_in_mode}` after input to the
  pane (`pane-mode-watch.ts`), and wheel reports reach the pane as input, so the same probe asks for
  the two extra fields. No new watcher, no polling.
- The parse is a pure function (`server/infra/process/tmux-pane-mode.ts`). The `paneMode` frame gains
  `atTop`, published when either field changes.
- The browser keeps it beside `inCopyMode` in `connView` and offers the SAME button #3650 added: it
  shows when the agent is scrolled up inside a full-screen app OR the pane is at the top of its
  copy-mode history, and only where the cell says the conversation can be opened.
- Pressing it in copy-mode leaves copy-mode first, so closing the pane returns to a live terminal.
- The copy-mode banner sits at the same spot, so the button moves below it while it is shown.

## Found while driving it: #3650's flag is up for EVERY wheel-up

The browser's xterm sees tmux as the program, and tmux is in the alternate screen asking for the mouse,
so the wheel guard reports — and counts a scroll debt — for any cell, copy-mode included. #3650's
"scrolled up inside the app" is therefore also up for a copy-mode scroll, and its button showed below
the top in the default TUI. So:

- in copy-mode only the copy-mode top counts; the wheel's flag counts only outside copy-mode;
- leaving copy-mode writes the debt off (`applyViewFrame` answers that it left): it was counted
  against tmux's history, which is back at its bottom, and a submit would otherwise pay it to a pane
  that is no longer scrolled;
- the wheel's flag is held for `APP_SCROLL_HOLD_MS` before it counts on its own, because it is up at
  the first notch and the server's copy-mode answer lands a probe later. Without the hold the button
  flashed on every copy-mode scroll. On a heavily loaded host a probe can still take longer than that.

## Decisions

- A button, not "one more notch up opens it": the same control as #3650, so one gesture means one
  thing in both TUIs. Opening without a press would be the surprise #3649's UX notes warn about.
- Esc / typing / reaching the bottom closing the pane are not part of this change.
