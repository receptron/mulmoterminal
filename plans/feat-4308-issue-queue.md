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
  saved right before the agent is started: when that session runs it is followed, otherwise it is gone on with (part 3). An issue whose start cannot be saved is not started.
- **The first prompt is saved as sent once it is.** A server that stops before that leaves an agent that may sit at an empty prompt: it keeps its
  place, and the list asks the user to look at its cell. The same is said while the server runs, once the prompt is long overdue: its terminal may
  have gone before it was typed. Sent means written to the terminal; whether the agent took it is not known.
- **Nothing is taken up before the server has its address**, since another server may own the same saved file until then.
- **After a restart** a session that tmux still holds counts as running, though no terminal is attached. One that is gone is judged by its
  PR: merged is done and its cells and worktree go, closed is held, none or an open one is gone on with (part 3), and an answer that cannot be read is asked for again.
- **An issue is at work until its implementer was closed.** A merge is written down only when the cells and the worktree were seen to, with what is
  left of them. Until then the issue cannot be started, taken out or forgotten, and a server that stops in between leaves it as one at work: the next one
  finds the merge and does the clean-up again. Reviewers of such an implementer are not known to it: review loops are in memory until part 4.
- **An implementer that stopped is not followed again.** Its issue is held, and whoever opens the conversation again does so as the user: it takes no
  place and nobody closes it, until the user has the queue go on with it (part 3). A session that comes and goes has no moment at which it is certainly one or the other.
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
  starts, and it can be edited after that too. The approval is for the queue alone: another session that asks to start such an issue directly is told that the queue will. An
  approved issue that GitHub shows in another repository by then is held as moved, with no start on its card; one that is closed as well is done.
- **It is offered only where certainly nobody has worked on the issue** (`isStartOffered`): for the reasons that come up before an implementer is started, not by what
  a record that was cut short still says. Where an implementer had begun, the card names the branch and worktree it had last, which
  may be gone by now. Going on with such work is part 3.
- **The run is dropped the moment a new implementer is started** (going on with interrupted work keeps it, see part 3), so the earlier session, which the user may have opened again, is never taken for the new implementer.
- **A card says when it is not certain that a decision was saved**: a refusal is told apart from an answer that never came. It is offered again
  only once the list could be read after the decision. That is kept apart from the card (`issueDecisions.ts`), which goes and comes back with the page.
- **When the issues alone cannot be read, those of the last time stay shown**, with that said.
- **One at work is a card too when something about it has to be looked at** (`needsUser`): its first prompt may not have been sent, or its cell could
  not be closed. It cannot be taken off the list; the user opens its terminal, or says that all is well, which is saved. That settles the first prompt only when the card
  asked about it.
- `POST /api/issue-queue/start`, `/drop` and `/seen` are the page's own, with the check of the origin that the other writing routes have.

## Part 3: going on with interrupted work

- **The same session goes on**, not a new implementer: its conversation is resumed in the worktree and on the branch it had, so its pull request, the session that
  started it and what it had decided stay as they are, and nothing has to be handed over. Where its conversation is gone, a new one under the same session gets the same words. But Claude refuses an id whose conversation was cleared: that is held, with the reason.
- **It is told the whole task again** (`goOnSeed`), with the word to look at what is there first: it may never have had its first prompt.
- **An issue that is queued with a run is one to go on with** (`isToGoOn`). That is the only new state: the run is kept through every failure, and a server that stops in the middle finds the same again.
- **By itself after a stop of the server**: one that ran, or was being started, when the last server stopped and does not run when this one first looks. One that ends while the
  server runs may have been closed by the user, so it is held, and gone on with at their press. A cell closed in the moment before the server stops cannot be told from one that went down with it.
- **A start by the queue that had not come to an agent is made again.** The run is saved before any agent is started, so without one nobody has begun. One that a session had asked for
  is held as before (`isByQueue`): what was saved does not say who is to be told of it.
- **Its pull request is looked at first.** One that ended meanwhile is settled by the queue itself: what is left is closed, its starter is told, and the issue is noted last, so that a server that stops in the middle does it again. The watch never gets one that is not there: that would take a place, and take a session the user opens then for the implementer. The time from which one is followed is from before that look.
- **Never beside another**: its worktree has to be that branch's still, and nobody else at work in it. Nothing of its own old session may be left either: a shell beside the agent would get the prompt.
- **What was interrupted by itself is told of when it is not gone on with**, once and in one place (`tellStarter`): its pull request ended, going on failed or was tried too often, GitHub never answered, the user opened its session first or took it out of the queue. Only the pass gives it up, so nothing else can end it without a word: its starter may have nothing else left that would wake it.
- **What GitHub said of its pull request counts all the same**: merged is done and closed is held as closed, with the cell left open, so there is no button that would start the work again.
- **A session that was opened again before its turn came is the user's** (`openedAgain`), as one that is opened while its issue is held: neither followed nor typed into. It may be on another branch, lack the
  review tools, or have the user typing in it. The issue is held with that reason. A page that only shows its cell again waits (part 5).
- **A pull request that GitHub does not answer for** keeps the work waiting, for a computer that has just started may not be connected. After a long while it is given up like one that was interrupted too often.
- **A worktree stays while the work of any implementer that is not done is in it**, also when the one that is closed had another session.
- **No line of MulmoTerminal's own is typed before its first prompt**: a review it had asked for may come back just then, or its starter may write. The one sender behind all of them (`sendToSession`) refuses until then. That is kept by session, not by terminal, for the agent and its input box outlive a terminal that is lost.
- **A session that ended is not closed by the one that started it** unless the user says so: its worktree is what the work goes on in.
- **Nothing of it is closed while it is about to go on**: `closeIssueSession` is refused then, going on waits for a close under way, and a notice of the earlier end that was not delivered yet is dropped.
- **Only so many times by itself** (`MAX_TIMES_GONE_ON`): work that takes the computer down would do so for ever. Then its starter is told that it ended, and it is held for the user, whose press starts the count again.
- **No other start on such an issue**: `startIssueSession` is told that the queue goes on with it.
- Not offered for a pull request that was closed without merging: somebody decided that.

## Part 4: reviews go on after a restart of the server

An implementer waits for its review with its turn ended. The loop was in memory only, so after a restart nobody waited for the reviewer's answer, and a new request was refused, for the old reviewer was still at work in the review worktree.

- **The loops are saved** (`review-loops-kept.ts`), one file for each address like the queue, whenever a round goes to the reviewer, ends, is told of, or a loop is over. Written after the fact: what cannot be saved is lost at a restart, as all of it was before.
- **A round is awaited again by what was sent**, which is how its answer is known anyway. An answer given while no server ran is found the same way, also when the reviewer has ended since.
- **How a round ended is kept until the author was told**, for that can take as long as the author is busy or has no terminal here.
- **An author that ended takes its loop along**, with its reviewer and worktree: the rule of a running server. An implementer the queue goes on with is told to ask again (`goOnSeed`), and any review of its session is ended before it starts, for it may have ended only after the reviews were taken up.
- **The reviews are taken up before the queue does anything**: they go by which implementers have ended, and the queue starts those again under the same session. Until then the queue answers that it cannot tell which sessions run, so nothing is started or closed either.
- **A reviewer that did not run on is taken off its loop**, for the user may have opened its session again: it is not addressed, moved or closed any more, and its worktree stays for the next reviewer of the pull request. Its review is read in its comment on the pull request.
- **Two moments are as they are for every session**: a dialog that opened while no server ran is not on record, and an agent that names its conversation itself (Codex) and was started a second before the stop has no name on record. The round then ends with its time limit, or as one whose reviewer is gone.
- **The author may be told twice** when the server stops while the line is on its way, or of a reviewer held on the user, once by each server. The line says what to check first, so a second one does no harm; one that is lost would leave the work standing still.
- **A request that was not typed yet is no round**: a reviewer started for it gets it only once it is ready. When the server stops before that, the next one closes that reviewer and has its author ask again.
- **A round ends in one step**: it is counted, awaited no more and to be told, all in one save. The author's line is written only as it is typed, so it names no reviewer that has ended by then.
- **Only an agent whose own pane tmux holds has run on.** A shell that is left of it has not.
- **An ended reviewer is offered to no page.** For a review that goes on without it, that it is not to be is written before the review stops naming it; when that write fails, the page may open it, as with every mark of that kind. Until it is known who runs on, the grid is not told of the reviewers that were saved.
- **A session that was opened again is a new agent**, the author too, whether that was before the reviews were taken up or later: its review ends, for the one that asked for it is gone. A server goes on with the reviews it was asked for itself, as before, but saves which of their sessions were opened again, for the next one.
- **A reviewer from before a restart is closed only while it is alone in its session** (`tmuxAgentPaneAlone`), asked at the very moment of the close, for a close ends the whole session: a pane or window beside it, a shell left after it, an agent opened there since, and one that tmux says nothing of may be the user's. Neither that session nor the worktree is touched then, and it is named as not closed. A close that is forced closes it all the same. psmux cannot tell whose pane is left, so on Windows such a reviewer is never closed by itself while its session is there.
- **While tmux does not answer**, a reviewer with no terminal here is neither sent to, spoken of nor offered to a page.
- **A file that cannot be written anew is moved aside too**, and written once more when the server stops.
- **A file that cannot be read is moved aside**, for the sessions in it can change hands before a server reads it. When it cannot be moved either, it is left as it is, and nothing is saved until the next start.
- **Nothing is decided before tmux has said which sessions run**: until then both would look gone. A request is refused for that moment.
- A reviewer still being started when the server stops is not known afterwards, as before.

## Left for the next parts

- `mulmoterminal-dispatch-issues` still keeps the list in a conversation. It becomes a way to fill the queue together with the request box (child 4 of #4224).
- A notice for a starter that runs with no terminal attached waits until somebody opens it.

## Part 5: a page does not come before the queue

- **A page that only shows a session again waits** (`onceBack`) while the queue is about to go on in it: after a restart of the computer an open page would otherwise resume the
  session first, and the work would be the user's although nobody had opened anything.
- **What the user opens is not kept waiting.** The page says which of the two it is (`opening`, `continues`, from #4216). An older page says neither and is let in as before.
- **There is no time limit**, for each way out of the queue ends the wait, as long as tmux answers: it goes on, it is held, its pull request had ended, or it is given up because GitHub never answers. The cell
  says what it waits for.
- **What is typed into the waiting cell is dropped** (`keepOnly`); the size of the page is kept. The keys would reach the agent as it starts, before its prompt to go on.
- **Before the queue has seen which sessions run** (`mayComeBack`) one that was at work counts as one that may come back.
- When the queue cannot be read the cell opens as before.
