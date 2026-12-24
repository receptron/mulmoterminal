# Text sent to a session goes to that session, whatever is over its pane (#4228)

## Problem

The server types into a session through its own tmux client. tmux gives a client's input to whatever that client shows:
a popup, the command prompt, or another session it was switched to. So a chat message, a board reply, text from the
phone, or the answer to a question or permission dialog can run somewhere else, and is reported as sent.
No format of tmux tells of a popup, so it cannot be checked for.

## Decision

The writers in `server/session/write-to-session.ts`, one of which each of these goes through, name the session's pane instead
(`tmuxTypeToAgent`; `tmuxTypeIntoSession` for a shell's cell; `tmuxTypeBesideAgent` for the phone, below). One run of tmux checks the pane, writes, and says that it wrote (`tmux-typing.ts`). Two things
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
| input switched off, program ended, no session | reported as sent | reported as not sent, or as unsure |
| no tmux, psmux | through the pty | the same way, after the same new checks for a dialog or a startup screen |

History closes for a message because tmux decides about the marks by the screen it shows, and history never asked for them.
Without them a line break in the message would submit the first half.

### Three outcomes

A write is `written`, `refused` or `unsure`. `refused` needs evidence: tmux said so, reached no server, or never started. `unsure` is one that tmux did not reliably confirm, mostly because it did not answer in
time: the keys may have arrived.
Nothing types them again by itself:

- a message says that it may be in the input box already. Its Enter is still pressed, as it was before:
  left there, the text would go out with the next message. An Enter that is not confirmed says the same, for every sender;
- a question or permission that may have got a key counts as answered from here, and is finished in the terminal;
- a shared app's watch drops that notice;
- a write that was refused counts as nothing typed, so an open dialog can still be answered;
- Stop says that it may not have arrived. One whose request the chat has given up before its turn is not typed,
  and its Ctrl-C is left out once the user has typed into the terminal;
- a review round that may have been submitted runs, and its reply is counted, unless the review was ended meanwhile;
- the box is not emptied again, and a Ctrl-C counts as pressed.

### A dialog that is open

A message ends in an Enter, which answers whatever dialog is open. A dialog can be out of sight behind history or a popup, where a
message now reaches the agent, so the senders on this host ask before the paste and again before the Enter:

- any dialog on the session's record, a subagent's too, refuses a message unless the screen shows it to be gone, which only an input box where the menu
  was does: a menu that a low window cuts off, or a draft that reads like a choice, leaves it open. Only the agent's own
  pane has a say, asked in the run that captures it and in a short time: another pane's screen, or none, leaves the dialog open. So
  does a session from before the recorder, whose pane cannot be told;
- an `askUser` answer has a check of its own, which ends with whether anything was typed since its text. Nothing may be asked after it;
- the dedicated answers to a question or a permission are typed by their own writers, not by this;
- a question is answered from outside the terminal only while it is the one dialog on record: the keys now reach the program behind
  history, where another agent's dialog may be the one that takes them;
- a question that a restart of the server left open is answered in its terminal only: what was typed into it before was not counted,
  so its cursor may be on any row, and nothing here can tell whether the user sees it;
- a session whose agent may still show a screen of its start takes nothing but the user's own typing: Claude until its first hook
  (a login, folder trust), Antigravity in a folder that its settings do not trust, until its first hook, or the
  user's Enter once the screen is seen to be gone, since that Enter may have gone to a popup: an input box for Claude, the folder
  trusted for Antigravity. An Antigravity attached to in such a folder is held whether or not its session carries the mark: one
  started by an older version has none. The
  other agents say nothing of such a screen, so for them nothing is held;
- what the host sends by itself carries its reason, asked again right before the paste, after everything that takes time;
- the phone is not asked: it shows the program's own screen, dialog included, and types into what it shows;
- a delivery that was refused, for a dialog or another pane in front, is tried again. One that may be in the box is not: a board
  reply says that it is there, and a review round runs, since its request goes out with the Enter that is still to come;
- what the host sends by itself is looked at again right before the paste: a watch waits if the user has begun to type meanwhile, and
  the notice that a reviewer waits for the user is dropped once the user has answered it or its round has ended. It goes by the
  dialogs on record and by the screen, not by the newest hook, which a background agent moves on and an Escape does not;
- the line that allows a merge gives the whole command, with the head that was reviewed.

### The phone

It types to the agent as the agent reads it (the box emptied, the user's submit key) while the agent's pane is the current one. With
another pane in front it types the bare text and a plain Enter there: a Ctrl-C or an Escape would mean something else to a shell.
The same run of tmux that types makes sure that the pane is not the agent's, so a write that failed for another reason is reported.

### What stays, and what to know

- What is asked before a write is of the agent that runs then (not for the phone, which types into what it shows). One started again under the same id in the meantime gets neither
  the text nor the Enter of a text that was typed before. What the host sends by itself is offered to it again, with every check
  repeated: the same id is the same conversation, resumed, and it still waits for that review's result.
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
  say whether the program asked for the marks, it is asked again a few times, and at the next key. A browser whose client was switched to another
  session is told nothing of this one, and is told at the first key after it is back.
- tmux moves a session's own time of use only for a client's keys, and a session unused for days is ended. So a write by name
  leaves its time on the session (`@mulmoterminal_typed`), which outlives this server, and the later of the two counts.
- A chat message or an answer that nothing came back for may have been typed: the browser says to look, not that it was not
  sent. So does one whose answer was cut short, and a reply from the board. A message or a reply whose sender hung up is not typed
  any more; one already in the box gets its Enter.
- What comes back late for an answer is applied to its own question only: the next one may be on the screen by then.
- psmux stays as it was: whether it writes to a named pane was never tried.

## Tests

On a real tmux with its own absolute socket: the marks, the cursor keys, history shown, split, and each refusal.
With tmux replaced: each outcome, which writer takes which way, and what each sender makes of it. In the app: a chat message and a dialog's answer with a popup open.

What the checks before a write do not know (keys typed through a client switched to another session, the dialogs of an agent another server started) is as on `main` and is #4277.
