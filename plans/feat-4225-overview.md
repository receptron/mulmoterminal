# feat: one screen for everything waiting on the user (#4225, child 1 of #4224)

## Decisions

- **`GET /api/overview`** answers two lists: the sessions stopped on the user, and a count per project.
  The browser never asks session by session.
- **A session is waiting** when a question dialog is open or its newest hook is a permission prompt. After
  a server restart no hook has been heard, so the persisted activity is read instead. The `waiting` flag
  alone is not used: it is also the unread mark.
- **Sessions that outlived a restart are included** while tmux still holds them. This process has no PTY
  to type into for them, so their question is shown and answered in the terminal.
- **A project is the repository of the session's directory**, so several clones and worktrees of one
  repository are one row. A directory with no known remote is its own project.
- **Answers go through `/api/question/:sessionId/answer`**, as every client's do. The screen names itself
  as the chat surface: the terminal is covered, so `questionPaneEnabled`, which is about the pane beside a
  terminal, does not apply.
- **Hidden workers are left out**: nobody can open their terminal to answer.
- The toolbar carries the door and the number waiting, on every screen.

## Not here

- A question asked in plain text at the end of a turn, and a startup screen: neither is reported by a hook.
  Children 2 (a tool to ask with) and 3 (noticing a stall) of #4224.
- Remote hosts' sessions: each host answers for its own.
