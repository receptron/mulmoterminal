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
| `server/session/started-sessions.ts` | which sessions another one started, kept over a restart: they do not speak for the user |
| `server/infra/fs/saved-map.ts` | records on disk by key, changed one at a time; taken out of the ask store, which uses it now |

- **Who may add.** The user's own terminal: any open issue. The implementer of a running item: only an issue created after the work
  on its own issue began, with that issue recorded as where it came from. Another session a session started: nothing.
- **Written from outside** (`author_association` other than owner, member or collaborator): held for the user, whoever adds it.
- **One limit.** `createIssueStarter` is shared by `startIssueSession` and the queue, so both count against `maxIssueSessions`, and
  one issue cannot be started by both at once.
- **What `startIssueSession` starts is recorded too**, with its parent, so it is followed after a restart and may queue what it finds.
- **Nothing starts before the implementers of the server before are known.** Both ways to start wait for it, and are refused while
  tmux does not say what runs. The sweep of idle sessions spares them, also at boot.
- **Asked again right before a start**: open, no pull request, still from inside (or let through by the user), and the repository
  still has what an implementer needs.
- **One name for a repository**, `owner/repo`, whichever way it was written.
- **Saved before it is started**, by the queue and by `startIssueSession` alike. A server that stops in between finds the issue as `starting` and holds it: an agent may be in its
  worktree. An issue whose start cannot be saved is not started.
- **After a restart** a session that tmux still holds counts as running, though no terminal is attached. One that is gone is judged by its
  PR: merged is done and its cells and worktree go, closed or none is held, and an answer that cannot be read is asked for again at the next pass.
- **An implementer the queue started has no parent.** Nobody is told about it, and no session may close it. A merge closes its cells as before.

## Left for the next parts

- The Overview's part, with a held issue's start and drop.
- Starting a stopped implementer again, and waking one whose review round was lost with the old server. An issue held because its
  session ended, whose PR is merged later by hand, stays held until then.
- A notice for a starter that runs with no terminal attached waits until somebody opens it.
- An issue's title and the user's approval of an outsider's issue are saved already; the Overview shows and sets them.
