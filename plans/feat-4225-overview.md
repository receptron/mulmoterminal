# feat: one screen for everything waiting on the user (#4225, child 1 of #4224)

## Decisions

- **`GET /api/overview`** answers two lists: the sessions stopped on the user, and a count per project.
  The browser never asks session by session.
- **A session is waiting** when a question dialog is open, its newest hook is a permission prompt, or a
  permission request is still open under a subagent's later hooks. After a server restart no hook has been
  heard, so the persisted activity and the tool-call record are read instead. The `waiting` flag alone is
  not used: it is also the unread mark.
- **Sessions that outlived a restart are included** while tmux still holds them. What was typed into their
  dialog is not known, reattached or not, so their question is shown and answered in the terminal.
- **A tmux that cannot be asked is a failed read**, never an empty list.
- **A project is the repository of the session's directory**, so several clones and worktrees of one
  repository are one row. A directory with no known remote is its own project.
- **Answers go through `/api/question/:sessionId/answer`**, as every client's do. The screen names itself,
  as the chat does: the terminal is covered, so `questionPaneEnabled`, which is about the pane beside a
  terminal, does not apply. A card can outlast a server restart in a hidden tab, so for this screen the host
  also refuses a dialog it did not see open or has heard close.
- **Hidden workers are left out**: nobody can open their terminal to answer.
- The toolbar carries the door and the number waiting, on every screen but the office.

## Not here

- A question asked in plain text at the end of a turn, and a startup screen: neither is reported by a hook.
  Children 2 (a tool to ask with) and 3 (noticing a stall) of #4224.
- Remote hosts' sessions: each host answers for its own.
