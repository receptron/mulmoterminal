# The issue queue (#4308, child 3 of #4224): part 1

## Problem

What comes next after an issue is known only to the agent that dispatched them, in its conversation. The implementers are in a
map in memory: after a restart nobody follows them, though they still run in tmux. Nothing records why an issue may be worked on.

## What it does

The server keeps the queue on its own disk (`issue-queue-<port>.json`) and works it off.

| File | Holds |
|---|---|
| `common/issueQueue.ts` | one issue of the queue, as it is saved |
| `server/queue/queue-rules.ts` | what may enter, and what becomes of an issue. Pure |
| `server/queue/queue-pass.ts` | one pass: settle what ended, follow what runs, start what is next |
| `server/queue/issue-queue.ts` | add, drop, list, and the passes one after another |
| `server/queue/issue-queue-on-host.ts` | the same on this server's disk, terminals and GitHub |
| `server/queue/start-claims.ts` | what is saved around a start: claimed, about to run, and what came of it |
| `server/session/user-sessions.ts` | the sessions the user opened as new ones, kept over a restart: only these speak for the user |
| `server/session/work-session.ts` | the session that a stopped conversation, opened from a list, is followed by |
| `server/session/agents-at-work.ts` | which sessions' agents run, with or without a terminal here |
| `server/git/clone-to-work-in.ts` | the clone work starts in, with its origin read again |
| `server/infra/fs/saved-map.ts` | records on disk by key, changed one at a time; taken out of the ask store, which uses it now |

- **Who may add.** A terminal the user opened: any open issue. It is noted when it is opened, so one that is not known is refused rather than believed: a cell from before the update, or a resumed conversation, has to ask from a new terminal. The implementer of a running item: only an issue created after the work
  on its own issue began, with that issue recorded as where it came from. Any other session: nothing. Such a session may still start an implementer directly on an open issue from inside, but not on one that is held.
- **Written from outside** (`author_association` other than owner, member or collaborator): held for the user, whoever adds it.
- **One limit.** `createIssueStarter` is shared by `startIssueSession` and the queue, so both count against `maxIssueSessions`, and
  one issue cannot be started by both at once.
- **What `startIssueSession` starts is recorded too**, with its parent, so it is followed after a restart and may queue what it finds.
- **Nothing starts before the implementers of the server before are known.** Both ways to start wait for it, and are refused while
  tmux does not say what runs. The sweep of idle sessions spares them, also at boot.
- **Asked again right before a start**: open, no pull request, still from inside (or let through by the user), and the repository
  still has what an implementer needs.
- **One name for a repository**, `owner/repo`, whichever way it was written.
- **Saved before it is started**, by the queue and by `startIssueSession` alike. A server that stops in between finds the issue as `starting`. Its session, worktree and branch are
  saved right before the agent is started: when that session runs it is followed, otherwise the issue is held. An issue whose start cannot be saved is not started.
- **The first prompt is saved as sent once it is.** A server that stops before that leaves an agent that may sit at an empty prompt: it keeps its
  place, and the list asks the user to look at its cell. Sent means written to the terminal; whether the agent took it is not known.
- **Nothing is taken up before the server has its address**, since another server may own the same saved file until then.
- **After a restart** a session that tmux still holds counts as running, though no terminal is attached. One that is gone is judged by its
  PR: merged is done and its cells and worktree go, closed or none is held, and an answer that cannot be read is asked for again at the next pass.
- **An implementer that ended and is opened again is followed again**, as the same one: its end is taken back, unless it is being closed.
  A codex conversation opened from a list goes on under the session its work is followed by.
- **An end counts only while it stands.** What is saved is settled by an end only if the same implementer is still over when that is written, asked
  again after GitHub answered. One that is closed because it had ended is looked at once more right before its cell is closed, and kept when it runs.
- **A clean-up is saved as pending together with the end that caused it**, and as over once the cells and the worktree were seen to. A server that stops
  in between leaves it to the next one, which takes that end back and decides anew from the pull request: it cleans up and tells the starter, or follows one that
  was opened again. Reviewers of such an implementer are not known to the next server: review loops are in memory.
- **A terminal here is not proof of an agent.** Where tmux can name the agent's own pane, a terminal whose agent has ended counts as over once two
  looks a while apart agree; where it cannot, the terminal counts. An agent whose terminal here was lost still runs, and gets its cell back at boot.
- **An issue's branch and worktree pass from one implementer to the next**, so a start waits until what became of the last one is settled
  and its close is over. A worktree goes only when tmux says that nothing of its session is left, no terminal is open in it, and its own branch is checked out.
  Not closed: a terminal opened in the moment between that check and the removal.
- **The file is read strictly.** One that is not as it is written stays where it is, and nothing starts until somebody has looked at it. It is repaired with the
  server stopped: a running one writes what it holds in memory over it.
- **One server for one saved queue.** Servers on other addresses that share the home each keep their own and count their own implementers.
- **An implementer the queue started has no parent.** Nobody is told about it, and no session may close it. A merge closes its cells as before.

## Part 2: the Overview

- `GET /api/overview` carries the issues beside the questions; null when the queue cannot be read, and the questions are shown all the same.
- A held issue is a card among what needs the user, and counts in the toolbar's number. The rest is a list to look at, with nothing to press.
- **The start puts it back in the queue as approved**: it still waits for a place, and is asked about again right before it starts.
- **It is offered only where nothing was worked on yet** (`canStartHeld`): an outsider's, one that could not be started, one whose start was
  interrupted. The others have a session with their work in it, which the user opens.
- **One at work is a card too when something about it has to be looked at** (`needsUser`): its first prompt may not have been sent, or its cell could
  not be closed. It cannot be taken off the list; the user opens its terminal, or says that all is well, which is saved.
- `POST /api/issue-queue/start`, `/drop` and `/seen` are the page's own, with the check of the origin that the other writing routes have. An issue that
  has moved on meanwhile answers 409, and the page reads the list again.

## Left for the next parts

- `mulmoterminal-dispatch-issues` still keeps the list in a conversation. It becomes a way to fill the queue together with the request box (child 4 of #4224).
- Starting a stopped implementer again, and waking one whose review round was lost with the old server. An issue held because its
  session ended, whose PR is merged later by hand, stays held until then.
- A notice for a starter that runs with no terminal attached waits until somebody opens it.
