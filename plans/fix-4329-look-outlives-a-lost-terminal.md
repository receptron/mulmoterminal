# A session that lost its terminal is still tied to its conversation (#4329)

## Problem

codex and Antigravity make their own conversation id, and the server learns it from the terminal the agent was started in. When
that terminal is lost (the tmux client dies, the agent goes on in tmux) before the id was known, the session was never tied to
its conversation: its answers could not be read, and it could not be resumed.

A terminal that is open looks for a conversation that appears. Letting that go on without the terminal is wrong, whatever it asks
before it writes: the one that appears may be another session's in the same directory, which was opened and closed between two
looks, or which this server has never opened. What is recorded stays.

## Change

- `server/session/pty/lost-terminals.ts` notes a terminal as lost in one place: where its exit was decided as "tmux still
  holds the session". A new terminal of the session takes the note away. A close never makes one.
- Without its terminal, a session's conversation is taken only from what the agent itself shows:
  - codex keeps its rollout open for writing for as long as it runs. `codex-lost-rollout.ts` asks, every ten seconds, which one
    is open under the agent's own pane, until there is one, the pane is gone, or the session has a terminal again. A codex that
    the user runs in a shell beside the agent is not under that pane. A scheduled run still takes only a rollout that begins with
    its own prompt.
  - Antigravity's hook names its conversation. A hook of a session that lost its terminal was dropped; it is taken now, for as
    long as tmux was last seen to hold the session.
- What the hook of such a session locks is let go of once the session is over, with the next terminal that is lost.

## Not changed

- What happens while the terminal is open, and what a session does when it is opened again.
- Muse. It writes its sessions to one index for the machine, and whether it shows which one is its own is not known.
- Antigravity where its hooks do not run, and codex on Windows, where the open files of a process cannot be listed.
- A second Antigravity that the user runs in the same tmux session has the session's id too. Prompted before the first one was,
  its hook is taken for the session's, with a terminal or without.
- Turns of a codex session without a terminal are not followed: opening it again does that, from the mapping.

## Checks

Specs for codex: a rollout that is open at once and one that comes later, an agent that ended, a session closed, one opened again
before and during the question, a rollout that is another session's, and a survivor lost while its start still waits. Specs for
the hook of a lost and of an ended session. The question to tmux was tried on a real tmux with a shell beside the agent.
