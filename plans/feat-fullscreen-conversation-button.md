# feat: a button from a scrolled-up full-screen agent to its conversation (#3650)

## Problem

Claude Code with `"tui": "fullscreen"` takes the wheel itself: tmux never enters copy-mode and knows
nothing about the scroll position. Reaching far back is slow (one line per notch), and the
conversation pane — which reads the whole session from its transcript — is only reachable from the
History menu, which nobody thinks of mid-scroll.

Automatic hand-over at the top was ruled out in #3650: the top can only be guessed from the screen
not changing, which misfires at the start of a gesture and never fires during a running turn.

## Approach

- **The signal is the existing scroll debt.** `guardMouseWheel` already counts the notches it
  reported to an alt-buffer app that asked for the mouse, clamped at zero, so that a submit can put
  the app back at its bottom (#1546). "Owes more than zero" is "the user is scrolled up inside the
  app". `createScrollDebt` reports when that crosses zero, and nothing else is added to the wheel.
- The flag rides `connView` beside `inCopyMode`, so the view binds to it the same way the copy-mode
  banner does.
- `Terminal.vue` draws a small button over the terminal while the flag is up AND the cell says the
  conversation can be opened. Pressing it asks the grid for the conversation pane through the
  existing `openPaneFor(uid, "transcript")`, which already gives the conversation the takeover and
  opens it at the newest turn.
- **Not offered while the collection pane holds the cell**: the right pane lives in the grid, behind
  that overlay, so the button would do nothing visible. The grid decides this (`placementOf`), with
  `panesAllowedOn` for the remote cases, and hands the cell one boolean.

## Decisions

- Only `TerminalCell`. Launcher and command cells have no conversation pane.
- The debt over-counts a wheel past the app's top (the app stops, the count does not), so the button
  can stay up for a few notches after the user is back at the bottom. Accepted: the alternative is
  reading the screen, which is what #3650 decided against.
- A resize clears the flag while the app is still scrolled up: tmux re-sends its mouse modes as a
  reset followed by a set, and the reset already writes the debt off (#1547). The button then fails
  to show, never shows wrongly. Fixed separately in #3653, since it changes #1547's rule.
- Going back is the pane's own close button. Esc / typing / reaching the bottom closing the pane is
  shared with #3649 and is not done here.

## Out of scope

- #3649 (default TUI, tmux copy-mode top detection).
- Opening the conversation from the collection pane.
