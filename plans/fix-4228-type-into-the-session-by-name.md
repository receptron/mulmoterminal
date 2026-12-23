# Text sent to a session goes to that session, whatever is over its pane (#4228)

## Problem

The server types into a session through its own tmux client. tmux gives a client's input to whatever that client shows:
a popup, the command prompt, or another session it was switched to. So a chat message, a board reply, text from the
phone, or the answer to a question or permission dialog can run somewhere else, and is reported as sent.
No format of tmux tells of a popup, so it cannot be checked for.

## Decision

`write` in `server/session/write-to-session.ts`, which every one of these goes through, names the session's pane instead
(`tmuxTypeIntoSession`). What tmux did for a client's input is kept:

- a paste gets its marks only for a program that asked for them. A plain shell would print them;
- the Ctrl-C that empties Claude's box, sent in one chunk with the paste, is written first and on its own;
- a cursor key takes the form the program asked for.

| Case | Before | Now |
|---|---|---|
| a popup, a prompt or another session in our client | goes there | goes to the session |
| scrolled back (copy-mode) | tmux takes it as its own keys, and it is lost | reaches the program |
| split terminal | the pane the user is on | the same |
| input switched off, program ended, no session, tmux does not answer | reported as sent | reported as not sent |
| no tmux, psmux | through the pty | the same |

- The `askUser` answer keeps its stricter writer: the agent's pane, alone, in no mode.
- A permission answer keeps its check of the client beside the write. It reads the screen first, and refuses more than it has to.
- The user's own keys in the browser go through the client: they mean what the client shows.
- Not moved: the prompt a new session starts with (`draft-injection.ts`), typed as the terminal opens. A cell just opened
  shows nothing over its pane.
- psmux stays as it was: whether it writes to a named pane was never tried.

## Tests

On a real tmux with its own absolute socket: the marks, the cursor keys, scrolled back, split, and each refusal.
With tmux replaced: which writer takes which way. In the app: a chat message and a dialog's answer with a popup open.
