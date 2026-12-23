# Text sent to a session goes to that session, whatever is over its pane (#4228)

## Problem

The server types into a session through its own tmux client. tmux gives a client's input to whatever that client shows:
a popup, the command prompt, or another session it was switched to. So a chat message, a board reply, text from the
phone, or the answer to a question or permission dialog can run somewhere else, and is reported as sent.
No format of tmux tells of a popup, so it cannot be checked for.

## Decision

`write` in `server/session/write-to-session.ts`, which every one of these goes through, names the session's pane instead
(`tmuxTypeToAgent`; `tmuxTypeIntoSession` for a shell's cell and what the phone types into the pane it shows). One run of tmux checks the pane, writes, and says that it wrote (`tmux-typing.ts`). Two things
tmux did for a client's input are asked for there:

- a paste gets its marks only for a program that asked for them. A plain shell would print them;
- a cursor key takes the form the program asked for.

What tmux does with a client's KEYS is left out on purpose: its prefix and key tables, and typing into several panes at once
(`synchronize-panes`).

| Case | Before | Now |
|---|---|---|
| a popup, a prompt or another session in our client | goes there | goes to the session |
| history shown (copy-mode), a message | tmux takes it as its own keys, and it is lost | history closes, and the message arrives |
| history shown, a question's answer | lost | arrives, and history stays |
| split terminal | the pane the user is on | the agent's, while it is the current one; the phone: the pane the user is on |
| input switched off, program ended, no session | reported as sent | reported as not sent |
| no tmux, psmux | through the pty | the same |

History closes for a message because tmux decides about the marks by the screen it shows, and history never asked for them.
Without them a line break in the message would submit the first half.

### Three outcomes

A write is `written`, `refused` or `unsure`. `refused` needs evidence: tmux said so, reached no server, or never started. The last is one that tmux did not reliably confirm, mostly because it did not answer in
time: the keys may have arrived.
Nothing types them again by itself:

- a message says that it may be in the input box already. Its Enter is still pressed, as it was before:
  left there, the text would go out with the next message. An Enter that is not confirmed says the same, for every sender;
- a question or permission that may have got a key counts as answered from here, and is finished in the terminal;
- a shared app's watch drops that notice;
- a write that was refused counts as nothing typed, so an open dialog can still be answered;
- Stop says that it may not have arrived. One whose request the chat has given up before its turn is not typed,
  and its Ctrl-C is left out once the user has typed into the terminal;
- a review round that may have been submitted runs, and its reply is counted;
- the box is not emptied again, and a Ctrl-C counts as pressed.

### A dialog that is open

A message ends in an Enter, which answers whatever dialog is open. A dialog can be out of sight behind history or a popup, where a
message now reaches the agent, so the senders on this host ask before the paste and again before the Enter:

- a permission request or a form on the session's record that the screen does not show to be gone refuses a message. A question keeps
  the check each sender had: one closed with Esc stays on the record;
- the dedicated answers to a question or a permission are typed by their own writers, not by this;
- the phone is not asked: it shows the program's own screen, dialog included, and types into what it shows;
- a delivery that was refused, for a dialog or another pane in front, is tried again. One that may be in the box is not.

### The phone

It types to the agent as the agent reads it (the box emptied, the user's submit key) while the agent's pane is the current one. With
another pane in front it types the bare text and a plain Enter there: a Ctrl-C or an Escape would mean something else to a shell.

### What stays, and what to know

- The `askUser` answer keeps its stricter writer: the agent's pane, alone, in no mode.
- A permission answer keeps its check of the client beside the write. It reads the screen first, and refuses more than it has to.
- The user's own keys in the browser go through the client: they mean what the client shows. Those still on their way
  there can be overtaken by a message sent at that very moment.
- Not moved: the prompt a new session starts with (`draft-injection.ts`), typed as the terminal opens.
- The current pane is looked up for each write, so a user who changes panes between a message and its Enter parts the two, as before.
- Two senders' messages can still be submitted as one: #4264.
- In a split terminal, what is meant for the agent is typed only while its pane is the current one, and refused otherwise: it would
  run in a shell of the user's. The agent's pane is known by the exit recorder it is started by, so a shell left when the agent has
  ended gets nothing either. A session from before the recorder (12.1) has to be restarted for these. The phone shows the current
  pane and types there.
- A message closes history, so the browser is told that the pane left copy-mode (its banner, and its paste marks). When tmux cannot
  say whether the program asked for the marks, it is asked again a few times.
- psmux stays as it was: whether it writes to a named pane was never tried.

## Tests

On a real tmux with its own absolute socket: the marks, the cursor keys, history shown, split, and each refusal.
With tmux replaced: each outcome, which writer takes which way, and what each sender makes of it. In the app: a chat message and a dialog's answer with a popup open.
