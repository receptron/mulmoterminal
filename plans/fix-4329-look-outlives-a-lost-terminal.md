# The look for a conversation outlives a lost terminal (#4329)

## Problem

codex, Antigravity and Muse make their own conversation id, and the server looks for it from the terminal the agent was
started in. When that terminal is lost (the tmux client dies, the agent goes on in tmux) before the id was found, the look
stopped, and the session was never tied to its conversation: its answers could not be read, and it could not be resumed.

Letting the look go on "while the agent runs" is wrong: that also holds for a moment after an ordinary close, and in that
moment the old look can take the conversation of the next session in the same directory, for good.

## Change

- `server/session/pty/lost-terminals.ts` notes a terminal as lost in one place: where its exit was decided as "tmux still
  holds the session". A new terminal of the session takes the note away. A close never makes one.
- `server/session/conversation-look.ts` has the two questions every look asks, by its own terminal:
  - `mayLookFor`, each round: the terminal is open here, or it was lost and no look at the sessions has missed its agent since.
  - `mayRecordFor`, right before the conversation is written down: the terminal is open here, or it was lost and tmux says at
    that moment that it holds the agent. It is synchronous, so nothing changes between the answer and the write.
- codex, Antigravity and Muse ask both. A find that may not be recorded is given back, so the session it belongs to can take it,
  and the look starts again after a while: tmux may only have been too slow to answer.
- `mayGuessFor`: a look that knows a conversation only by when it appeared ends, without its terminal, as soon as another session
  of the same agent works where it looks. It would take that one's conversation otherwise, which it could not before this change.
  codex told apart by its first prompt, or by the file it holds open, does not guess.
- A session can be opened again while its look goes on. Muse is started with what was found by then, not with what was known when
  the opening began.
- Muse asked by the session id, so a look went on in a terminal put in its place. It asks by its own terminal now.
- Where Antigravity's hooks run, the hook names the conversation and there is no look. A hook of a session that lost its
  terminal was dropped; it is taken now, while tmux holds the agent, as it names the session's own conversation.

## Not changed

- How long Muse and Antigravity look, and the rule that an ambiguous find is not taken.
- Turns of a codex session without a terminal are not followed: opening it again does that, from the mapping.

## Checks

Specs for each agent: a lost terminal, an agent that ended after it, an ordinary close with a new session right after, a
replaced terminal, one that is lost while its start still waits, and another session beside it.
