# A shell cell's whole output as text (#782)

## Problem

A shell runs in tmux where it is installed. tmux keeps the scrollback, and the browser's terminal
holds only the screen. A drag therefore selects only what is on screen, and there is nothing for a scrollbar to show. An
agent's earlier output is read in the conversation pane; a shell has no such place.

## Change

A button in the second header row of a shell or launcher cell opens everything the terminal still
holds, as text, in a dialog with ordinary selection and **Copy all**.

- `GET /api/terminal/:sessionId/history` reads the pane's history and screen with `capture-pane -J`.
- Without tmux the answer is `text: null`, and the dialog shows the browser's own buffer, which then
  has all of the scrollback.

## Key decisions

- **Not the drag handed to tmux.** The maintainer chose this over it: the mouse in the terminal keeps
  working as it does now. The missing scrollbar and the drag that does not auto-scroll stay.
- **A tmux that does not answer is an error**, not a fall back to the browser's buffer: that holds one
  screen, which would read as the whole output.
- **Wrapped lines are joined**, so a long line pastes as one.
- **Its own output limit.** Node ends a child that prints more than its default, and a full history
  can be larger than that.
- **Not on a remote cell**: the route is not forwarded, like the other terminal reads.

## Verification

- Specs for the route, the rule that picks the source, the button and the dialog.
- The app on scratch homes in Chromium and WebKit with a real tmux, and in Chromium without tmux.
- Not exercised: psmux on Windows, and Safari itself.
