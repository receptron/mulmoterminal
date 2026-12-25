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
| `server/queue/queue-pass.ts` | one pass: start what is next, look at what stopped |
| `server/queue/stopped-looks.ts` | which stopped ones GitHub is asked about in this pass: a few, each seldom |
| `server/queue/issue-queue.ts` | add, drop, list, and the passes one after another |
| `server/queue/issue-queue-on-host.ts` | the same on this server's disk, terminals and GitHub |
| `server/queue/start-claims.ts` | what is saved around a start: claimed, about to run, and what came of it |
| `server/session/user-sessions.ts` | the sessions the user opened as new ones, kept over a restart: only these speak for the user |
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
- **Asked again when its turn has come**: open, no pull request, still from inside (or let through by the user), and the repository
  still has what an implementer needs. Taking it for the start is the cutoff: what changes while its worktree is made is as if it changed right after the start.
- **One name for a repository**, `owner/repo`, whichever way it was written.
- **Saved before it is started**, by the queue and by `startIssueSession` alike. A server that stops in between finds the issue as `starting`. Its session, worktree and branch are
  saved right before the agent is started: when that session runs it is followed, otherwise the issue is held. An issue whose start cannot be saved is not started.
- **The first prompt is saved as sent once it is.** A server that stops before that leaves an agent that may sit at an empty prompt: it keeps its
  place, and the list asks the user to look at its cell. The same is said while the server runs, once the prompt is long overdue: its terminal may
  have gone before it was typed. Sent means written to the terminal; whether the agent took it is not known.
- **Nothing is taken up before the server has its address**, since another server may own the same saved file until then.
- **After a restart** a session that tmux still holds counts as running, though no terminal is attached. One that is gone is judged by its
  PR: merged is done and its cells and worktree go, closed or none is held, and an answer that cannot be read is asked for again.
- **An issue is at work until its implementer was closed.** A merge is written down only when the cells and the worktree were seen to, with what is
  left of them. Until then the issue cannot be started, taken out or forgotten, and a server that stops in between leaves it as one at work: the next one
  finds the merge and does the clean-up again. Reviewers of such an implementer are not known to it: review loops are in memory.
- **An implementer that stopped is not followed again.** Its issue is held, and whoever opens the conversation again does so as the user: it takes no
  place and nobody closes it. A session that comes and goes has no moment at which it is certainly one or the other. Starting it again is the
  server's to do, by the same way in as every start (part 3).
- **An end is saved before anybody is told of it**, so a server that stops in between tells it once, not twice, unless the disk refuses the write.
- **A place is given back once, when the end is written down.** Until then an implementer that is not seen to run keeps it, since it can be opened
  again; from then on it never takes one again. One that is being closed holds its place until that is over only if it was at work until then. The session that started it is told of the end also when the user has opened the conversation meanwhile.
- **Two implementers of one issue are closed one after the other**, for they share its place and its worktree. A reviewer that could not be closed is
  tried again with its implementer. A pull request has one review worktree, which goes with the last reviewer that runs in it. The list goes on saying what was left when the pull request is merged later.
- **An issue nobody can look at does not stand in the way.** While GitHub does not answer it stays in the queue, with that said in the list, and the
  others go first. When GitHub says that there is none, or none this login may see, that counts as a failed start: after a few it is held.
  It is asked once for each start, so that a second silence cannot count as a failure.
- **Only the queue's own tries count.** Who starts an issue directly is told why it failed, and the issue stays as it was.
- **What happened but could not be saved is saved by the next pass**, and once more when the server stops.
- **A session asks as what it was when it asked.** An implementer whose work ends before the answer does not get a helper's say by it.
  What it is at work on is read as the request comes in, after every change asked for before, and once more when the implementers of the server before are known.
- **A worktree that may be taken is not free.** A start by the queue or by `startIssueSession` asks who runs in it, and does not go on when tmux or
  Copilot's sessions cannot tell. That counts as a failed start, so after a few it is the user's to look at. The launcher keeps its old rule, since a user is watching there.
  Right before the start, with the launch's claim held, no agent may be in the worktree at all, a new one included: by where tmux says that each agent's pane was started, and by the
  terminals here. That finds one whose conversation no list has. psmux names no
  directory, so there it goes by the one that was remembered for the session, a shell's too. One that nothing is known of could be anywhere: nothing starts
  until it has ended. It is asked once more as the agent's terminal is registered, with nothing awaited between, since other launches do not wait for this one.
- **What is worked on is the very thing that was asked for.** Issues and pull requests are asked of github.com whatever host `gh` takes by itself, a pull request from a fork is not the
  implementer's, and a worktree is entered, or removed, only while it still is one of that clone, on that issue's branch.
- **A review worktree is made, moved and removed one step at a time.** So a removal and the next reviewer's checkout cannot meet. The next reviewer is put there
  only where nobody works, by the same rule: one that could not be closed keeps it, and so does the
  worktree itself: it is removed only where nobody works.
  Not covered, as before: an agent that the user opens in a folder inside the worktree, for the launcher asks only about the very folder it starts in.
- **A prompt counts as sent only when its terminal was open for all of it.** One that has closed takes what is written to it without a word.
- **A start that could not even be saved says so** in the list, and is tried again by every pass.
- **An open grid gives an implementer the queue starts a cell at once, without moving to it** (`server/session/unplaced-announce.ts`): the user is at
  something else then. Only Claude's start was announced before.
- **No agent is started beside one the server started alone** (`server/session/lone-agents.ts`, `alone-in-dir.ts`, `replaced-in-dir.ts`): the
  server writes down which session it starts alone and where before it starts it, in a file of its own, and asks right before every start of an
  agent. So a cell of one that ended there before is refused, with the reason, while the other works. Until tmux has
  answered for the first time, one that was ever started alone there may still work, so none is started. The same goes
  in the server's own worktrees, reviewers' too, while that file cannot be read; a damaged one is left for the user to repair,
  or to move away once every implementer and reviewer is closed. What cannot be written down is not started. Connecting to one that runs is no start.
  The place belongs to the session, whoever opens it again, and apart from what became of its issue: a session can outlive both. Agents the
  user started are left beside each other.
- **The pull request of a stopped one is looked at now and then**, since the user may finish the work: merged is done, and the list says that nothing was closed.
- **A terminal here is not proof of an agent.** Where tmux can name the agent's own pane, a terminal whose agent has ended counts as over once two
  looks a while apart agree; where it cannot, the terminal counts. An agent whose terminal here was lost still runs, and gets its cell back at boot.
- **An issue's branch and worktree pass from one implementer to the next**, so a start waits until what became of the last one is settled
  and its close is over. A worktree goes only when tmux says that nothing of its session is left, no terminal is open in it, and its own branch is checked out.
  Not closed: a terminal opened in the moment between that check and the removal.
- **The file is read strictly.** One that is not as it is written, or has an issue or a session in it twice, stays where it is, and nothing starts until somebody has looked at it. It is repaired with the
  server stopped: a running one writes what it holds in memory over it.
- **One server for one saved queue.** Servers on other addresses that share the home each keep their own and count their own implementers.
- **An implementer the queue started has no parent.** Nobody is told about it, and no session may close it. A merge closes its cells as before.

## Part 2: the Overview

- `GET /api/overview` carries the issues beside the questions; null when the queue cannot be read, and the questions are shown all the same.
- A held issue is a card among what needs the user, and counts in the toolbar's number. The rest is a list to look at, with nothing to press.
- **A decision is on the issue as it was shown** (`revisionOf`): each of the page's requests names what its card showed, and one made on an older state changes nothing
  and answers 409. The page then reads the list again, where the issue is a card of its own.
- **The start puts it back in the queue as approved**: it still waits for a place, and is asked about again right before it starts. An issue from
  outside that is called something else by then is held again, with the new title. A change to its text alone is not noticed: the implementer reads the issue when it
  starts, and it can be edited after that too.
- **It is offered on every held issue.** Where an implementer had worked on it, a new one goes on in the same worktree: it is told to look at what is there and at
  the pull request first. The old conversation is not opened from here. Which session runs a conversation now, whether another window has it and whether its worktree
  is still the issue's own are each uncertain, and a wrong answer starts a second agent on one conversation or in one worktree.
- **What the last implementer left is kept with the issue until the next one has started** (`earlier`): its worktree, its branch and when it began. As long as that
  worktree exists the next one starts there, on that branch, or not at all. When it is gone, the next one is told the branch, to go on from what was pushed. Its pull
  request is asked about right before the start: a merge ends the issue, and an answer that does not come puts the start off.
- **The user's word lets it into a worktree whose conversation has ended**, which any other start is refused. What somebody has open still refuses it, and
  whether an agent runs there is asked right before the spawn (`requireNoAgentIn`), as is whether the worktree is still the issue's.
- **The run is dropped the moment the next start begins**, so the earlier session, which the user may have opened again, is never taken for the new implementer.
- **A card says when it is not certain that a decision was saved**: a refusal is told apart from an answer that never came. It is offered again
  only once the list could be read after the decision.
- **One at work is a card too when something about it has to be looked at** (`needsUser`): its first prompt may not have been sent, or its cell could
  not be closed. It cannot be taken off the list; the user opens its terminal, or says that all is well, which is saved. That settles the first prompt only when the card
  asked about it.
- `POST /api/issue-queue/start`, `/drop` and `/seen` are the page's own, with the check of the origin that the other writing routes have.

## Left for the next parts

- `mulmoterminal-dispatch-issues` still keeps the list in a conversation. It becomes a way to fill the queue together with the request box (child 4 of #4224).
- Going on by itself with an implementer that a stop of the server cut off, and waking one whose review round was lost with the old server.
- A notice for a starter that runs with no terminal attached waits until somebody opens it.
