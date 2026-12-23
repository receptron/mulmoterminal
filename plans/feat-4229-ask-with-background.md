# A question a person can answer without reading the terminal (#4229, child 2 of #4224)

An agent's question reaches the Overview as one short line and its options. The background is in the
terminal's conversation. This adds a tool that asks with the background, what each option leads to, a
recommendation and, when it helps, a figure.

## The tool

`askUser`, in the `render` group, so a claude or codex cell of any project has it without a switch.

| Argument | |
|---|---|
| `decision` | what to decide, one sentence |
| `background` | why it has to be decided, for someone who has not read the conversation |
| `options` | two or more, each a `label` and the `consequence` of choosing it |
| `recommended`, `reason` | which option, by its label, and why |
| `figure` | optional: Mermaid source and a `caption` that says the same in words |

A call that lacks one of these is refused with the sentence saying which, so the agent can ask again.

It returns at once and tells the agent to finish its turn. The answer is the user's next message, as with
`requestCheck`. One question per session: a second call replaces the first.

The description says when not to use it: what the agent can decide itself, what the code answers, and the
permission to use a tool. `AskUserQuestion` stays as it is, and both are listed on the Overview.

## States

| State | On the Overview |
|---|---|
| open | the question, answerable |
| sending | "sending" |
| delivered | gone |
| not delivered | the question again, with the reason and the words the user wrote |
| unknown | the server stopped, the terminal closed, or the Enter was withheld, while sending: "it may have arrived", with the way to the terminal; answering again takes a click of its own first, so that the second click of a double-click is none |

- The server owns the state, on disk, one file under `~/.mulmoterminal` for each address, so that two servers sharing a
  home never write over each other's. It is written before the first key is
  typed, so a stop in the middle reads back as unknown and is never sent again by itself.
- An answer names the question's id and how many answers had been tried when its user saw it. The server takes it
  only while both still hold, in the same step that saves it as being sent. So a second answer, from another tab or a
  double click, is refused, and so is one given before its user could see that the last may have arrived.
- A question that goes gives its place on the screen to the next, and a figure or a text that changes moves the buttons
  below it. So a press of the pointer counts only once nothing in the list has changed for half a second, judged by when
  the button went down. Before that it does nothing, even on what did not move. The keyboard's always counts, since it
  presses what has the focus.
- Once an answer may have arrived, the question says so until it is answered or put away, though a later one did not.
- Questions that cannot be read now are not written over: nothing is asked or listed until they can. A file that is
  no JSON is set aside.
- It is typed with the chat's sender: the user asked for this send, and a draft in the box would be submitted
  in front of it. Never into a shell, nor into a terminal that has taken the agent's place meanwhile, nor over a
  dialog the Overview shows as open, nor while tmux keeps the keys (copy-mode) or the user has
  split the terminal, where they may go to a shell. A lone pane is known as the agent's by its
  start command, except on psmux, which has no exit recorder. The Enter is also withheld when anything else was typed
  after the paste through this server; input from another tmux client in that moment is not seen. It counts as
  delivered only if the terminal is still open a moment after the Enter, since a failed write is reported to nobody.
  The terminal is the one attached when the answer arrived. All of it is asked right before the paste and again before the Enter.
- A session with no terminal attached (it survived a restart and no cell has taken it) is "not delivered": the
  card says so and leads to the grid, which attaches a session still waiting for a cell. One that has ended is resumed
  from an empty cell, and the card says that too.
- A question stays unless its session is known to be over: a page says that it is closing it, another session closes
  it, its agent ends by itself, or a Blueprint ends its step. Anything else keeps it, since a question dropped by
  mistake is a decision nobody is asked for, and one kept by mistake can be put away.
- It belongs to the conversation that asked, and is saved with it. While Claude Code is in another one in the same
  terminal (`/clear`, `/resume`) it is neither shown nor answerable, and an answer on its way is stopped before the
  paste, and before the Enter. Nothing is deleted for it. A fork
  or a restart goes on with the same conversation, and so does going back to the session's first one; going back to a
  later one counts as another, and its question stays hidden. Which one the session is in is the transcript mark's to
  say: where that could not be written, a restarted server takes the session for being in its first.
- An answer is typed only into an agent that this server started. One that another server sharing the home has started
  since tells that one of its dialogs and conversations. The tmux session keeps the port it was started with.
- tmux judges once more in the step that writes: the pane is the agent's, alone, and takes keys. Only its word that it wrote
  counts, and that is not a word that the agent has read it.
- It is written to the agent's pane by name and not through this server's tmux client. A popup or a prompt over the pane
  takes what the client is given, and tmux tells of neither. The other senders still go through the client (#4228).
- "Known" is tmux answering without the session. While it holds the session or does not answer, the question stays,
  and the next start asks again about each session recorded as closed. With no tmux installed, a session is only its
  terminal here.
- Putting it away is one conditional deletion, never a send, and says so when it fails. It tells the agent nothing. The agent has finished its turn, so none waits, and a message would submit
  whatever is in its input box, such as an answer that was typed and never sent.

## The figure

Drawn by Mermaid in its strict mode and shown as an image (`<img>` with the SVG as its
data). An image runs no script, follows no link and loads nothing, whatever the SVG holds. When it cannot be
drawn the caption stands in its place, and the rest of the card does not depend on it.

All other text is shown as text, not as Markdown.

## Steps

1. `common/askUser.ts`: arguments, wire shape, the answer's one line. Pure.
2. The state machine and its file. Pure rules apart from the file.
3. The tool, its routes, delivery, and the end of a session.
4. The Overview lists it with the others, longest wait first.
5. The card and the figure, in five languages.
6. The guide, in both languages.

## Not here

- Starting other work while it waits (child 3).
- Questions from agents that are not handed `render` at spawn: they have it where their folder switched it on.
