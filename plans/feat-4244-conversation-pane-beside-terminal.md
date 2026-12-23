# The conversation pane opens beside the terminal (#4244)

## Problem

The conversation pane was the one right pane that took the terminal's place on opening, with no
setting. It is mostly opened to be read against the terminal: the terminal's rendering is broken, a
wide table did not draw as one, a command is to be copied, or earlier turns are read while typing.

## Decision

- It opens beside the terminal, as every other pane does. The expand button still covers the terminal.
- `conversationPaneCoversTerminal: true` keeps the old behaviour. Off by default, with a checkbox in
  Settings → Terminal keys.
- One rule, `arrivesOverTerminal` in `src/composables/conversationPaneCover.ts`, answers for both
  places that decided it in `TerminalGrid.vue`: a pane coming on screen (`setRightPane`), and a
  conversation asked for on a cell the zoom is still moving to (`conversationAskedOnArrival`).
- Changing the setting applies from the next opening; a pane already on screen is left as it is.

## Not done

- Remembering the last width mode: a conversation expanded once would then cover the terminal the
  next time, which is what was asked to stop.
- The Chat view, which is drawn over the terminal by design.
