# feat: one screen for everything waiting on the user (#4225, child 1 of #4224)

## Decisions

- **`GET /api/overview`** answers two lists: the sessions stopped on the user, and a count per project.
  The browser never asks session by session.
- **A session is waiting only while its record holds an open dialog** (`open-dialogs.ts`): opened by the hook that
  announces it, with the agent that is stopped and when, and ended only by what ends that one dialog. The record
  is kept with the session's activity on disk, so a restart loses nothing, and hooks heard before anything
  attaches count. The `waiting` flag and the newest hook are not used: viewing clears the one, any agent's hook
  moves the other.
- **The screen is asked only what no hook reports** (`dismissedDialog.ts`): a permission request typed into since,
  since a denial sends no hook, and a question or a permission for a known call that
  is older than this server process. It can only take a dialog away, and
  only when it was read and shows no menu.
- **Only reported dialogs**: Codex sends no approval hook when started with a prompt, on Windows, or while its
  hook is untrusted, and a hook sent while the server is down is lost. Child 3 (noticing a stall) covers these.
- **Accepted limits**: outside tmux a denied request stays listed until the agent's next event; keys sent through
  another tmux client are not seen; an activity file written by the previous version carries no dialogs, so one
  open across that single upgrade restart is listed only from the next one on.
- **The way to a terminal is the grid's own link** (`/terminals?session=`), which now first gives a cell to that
  session if it has none. It places no other: their cells come with the next visit or the next new session, and says so when this grid cannot show it. Any input meanwhile cancels the jump, and then no cell is placed at all.
- **Sessions that outlived a restart are included** while tmux still holds them. What was typed into their
  dialog is not known, reattached or not, so their question is shown and answered in the terminal.
- **A tmux that cannot be asked is a failed read**, never an empty list.
- **A project is the repository of the session's directory**, so several clones and worktrees of one
  repository are one row. Case is ignored in its name only on forges known to ignore it. A directory with no known remote is its own project.
- **Answers go through `/api/question/:sessionId/answer`**, as every client's do. The screen names itself,
  as the chat does: the terminal is covered, so `questionPaneEnabled`, which is about the pane beside a
  terminal, does not apply. A card can outlast a server restart in a hidden tab, so for this screen the host
  also refuses a question that is not the one open dialog on its record.
- **No client types an answer to a question that is not on the record.** The call of a question can read as
  running after its turn ended or its process was replaced; the record cannot. A question that was never recorded
  is refused as one to answer in the terminal, not as one already answered.
- **Hidden workers are left out**: nobody can open their terminal to answer.
- The toolbar carries the door and the number waiting, on every screen but the office.

## Not here

- A question asked in plain text at the end of a turn, and a startup screen: neither is reported by a hook.
  Children 2 (a tool to ask with) and 3 (noticing a stall) of #4224.
- Remote hosts' sessions: each host answers for its own.
