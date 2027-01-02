# fix: Backspace deletes the text selected in Claude's prompt (#4427)

Selecting text in Claude Code's prompt and pressing Backspace removed the character before the cursor.
The highlight is the browser's (#729 keeps every drag a text selection), so Claude never heard of it.

## Decision

Keep the drag a browser selection. On Backspace / Delete, report it to Claude as a mouse drag around
the key. This is the shape the wheel (#737) and clicks (#845) already have: the browser owns the
selection, and the app is handed only the gesture it needs.

Measured against Claude Code 2.1.358 in an isolated tmux:

- **Order: press, motion, key, release.** With the release first, Claude copies the selection and the
  clipboard is replaced by the deleted text. With the key first, nothing is copied.
- **Only inside the input box.** With a selection in the conversation Claude copies it on the keypress
  itself, whatever follows, so no order avoids it. The box is the rows between the borders around the
  cursor; if they are not found, the key behaves as before.
- **Gate on mode 1003.** tmux (`mouse on`) asks for 1000/1002 for every pane, and a drag reported to a
  pane that wants none enters copy-mode. 1003 reaches the browser only when the program asked for it.

## Not changed

- Claude's default renderer, which MulmoTerminal picks when the user chose none (#2808). It takes no
  mouse input, so there is nothing to report to.
- Typing over a selection, and word deletion (Alt+Backspace) on one.
- Other agents: none was measured.
- `isClaudeTarget` is false for a grid cell (`devTerminal`), so this uses `runsClaude` instead. That also
  means `terminalSubmit` does not reach grid cells, which a spec pins; it is a separate question.

## Rejected

- Reporting every drag: undoes #729.
- Arrow keys and repeated Backspace: counts characters from the screen, and a miscount deletes text
  the user did not select.
