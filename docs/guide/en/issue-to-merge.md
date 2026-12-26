---
title: Hand an issue to agents and get it merged — implement, review in another session, merge
nav_title: Issue to merge
layout: default
parent: Terminals and agents
grand_parent: English
nav_order: 3
description: Name a GitHub issue, or several, and agents take each one to merge — an implementer in its own worktree, a reviewer in another session, rounds until the repository's merge condition holds. What to set up, what you will see, when you are needed, and how it cleans up.
---

# Hand an issue to agents and get it merged
{: .no_toc }

Name a GitHub issue and an agent takes it to merge: it reads the issue, asks only what the issue
leaves open, implements it on the issue's branch, opens a PR, has **another agent in another
session** review it round by round, fixes what the review finds, and merges once your repository's
merge condition holds. Name several and they run side by side, each in its own worktree and cell.

You stay in charge of two things: **the rules** (who reviews, how many LGTMs, written once in the
repository) and **the questions** (an agent that needs a decision asks you in its own cell). The rest —
the rounds, the counting, the cleanup — MulmoTerminal runs.

1. TOC
{:toc}

## What happens {#what-happens}

Three kinds of session take part, each a cell you can see:

| Who | What it does | Where it runs |
|---|---|---|
| **Dispatcher** (only when you hand over several issues) | Starts an implementer per issue, keeps the queue, starts the next when one finishes, tells you when one needs you. Never implements or merges. | The workspace cell you typed the command in |
| **Implementer** (the author) | Reads the issue, asks what is open, implements, opens the PR, runs the review rounds, fixes, merges. | Its own cell, in the issue's own [worktree](worktree.html) |
| **Reviewer** | Reviews one round at a time and posts its verdict on the PR. Never edits or merges. | Its own cell, in a worktree of the PR's head under `~/.mulmoterminal/review-worktrees/` — never the author's checkout |

The loop for one issue:

```
issue ──▶ implementer: questions → implement → PR
                │
                ▼
        review round  ──▶ reviewer: one round → REVIEW VERDICT on the PR
                ▲                         │
                │ CHANGES REQUESTED       │ LGTM on the newest push + CI passed
                └──── fix and push ◀──────┤
                                          ▼
                                implementer merges → MulmoTerminal closes the
                                reviewer, the implementer and its worktree
                                (kept if it holds uncommitted or unpushed work)
```

**MulmoTerminal, not the agents, keeps the score.** It sends each round to the reviewer, reads the
verdict line back, re-reads the PR's head and CI, and types the outcome into the author — including
whether the merge condition is met. An agent cannot talk itself past the round limit or count an
LGTM given to an older push.

## Before you start {#setup}

### 1. Declare how the repository is reviewed

Put a `review` key in `.mulmoterminal.json` at the root of the repository's clone. Nothing reviews
until it is there.

```json
{ "review": {} }
```

That takes every default: **codex** reviews, at most **10** rounds, **1** LGTM on the newest push
(plus every CI check passing) makes the PR mergeable, and the reviewer follows the bundled
`mulmoterminal-review` skill. Change any of them:

```json
{ "review": { "reviewer": "claude", "maxRounds": 5, "requiredLgtm": 2 } }
```

A wrong field (an agent this app does not run, a number out of range, a misspelt name) makes the
**whole key** ignored rather than quietly picking a reviewer. Check it in **Settings → Directory
settings**: a valid one shows as a **Review** row, a broken one is listed as *ignored*.
Every field → [How this repository's PRs are reviewed](config.html#dir-review).

### 2. Run it from a workspace cell

The issue and review tools this uses are given only to a session with MulmoTerminal's whole tool
set: a cell in the [workspace](glossary.html#workspace) running
**Claude, Codex or Copilot**. A cell in a project directory does not have them, and the skill will
say so and stop.

The repository's clone can sit anywhere on disk, but it has to be one of the launcher's saved directories
(`cwdPresets`): that is where MulmoTerminal looks for the repository, both to read its `review` key and to
cut an implementer's worktree. With several clones of one repository, `repoDirs` says which one is used
→ [Every key](config.html#all-keys).

### 3. `gh` must be signed in

The implementer reads the issue, pushes and opens the PR with `gh` and `git`; the reviewer reads and
comments on the PR with `gh`. Run `gh auth status` once in a terminal; if it is not signed in,
`gh auth login`.

### 4. (Optional) How many at once

At most **2** implementers run at a time, across every repository on the machine. To change it, set
`maxIssueSessions` (1–8) in `~/.mulmoterminal/config.json`:

```json
{ "maxIssueSessions": 3 }
```

→ [How many issues run at once](config.html#max-issue-sessions)

## Hand over one issue {#one-issue}

In a workspace cell, type:

```
/mulmoterminal-issue-to-merge receptron/mulmoterminal#123
```

An issue URL works too, and a bare number works when the repository is clear. The session you typed
it in becomes the implementer:

1. It reads the issue, the repository's own rules (`CLAUDE.md`, `AGENTS.md`, `CONTRIBUTING.md` —
   these win over the skill's defaults) and the review settings.
2. It sorts what it needs into *settled*, *assumed* and *open*, and **asks you only the open ones**,
   with its assumptions in the same message so you can correct them. Nothing open — it says what it
   assumed and goes on.
3. It branches from an up-to-date default branch, implements, runs the repository's checks, and opens
   the PR.
4. It asks MulmoTerminal for a review round. A reviewer cell appears; you can watch it work.
5. Each round ends with a line typed into the implementer, starting `[requestReview]`: the verdict,
   the rounds left, and what to do next. On changes requested it fixes every real finding in one
   push and asks for the next round.
6. When the line says **Merge condition met**, it checks the head has not moved and CI still passes,
   merges with the repository's merge method (a merge commit if none is set), closes the reviewer,
   and reports the PR, the rounds it took and what the reviewer found.

## Hand over several issues {#several-issues}

In a workspace cell, type:

```
/mulmoterminal-dispatch-issues receptron/mulmoterminal#12 #15 #18
```

That session becomes the **dispatcher**:

1. It checks each repository declares `review`, and asks you before going on if one does not.
2. It starts implementers for the issues **in the order you gave them**, up to the limit. Each gets
   the issue's worktree (branch `issue/<number>-<title>`) and its own cell, and runs exactly the
   one-issue flow above.
3. It tells you which issue runs in which cell, which are queued — and that **each implementer asks
   its questions in its own cell: answer them there**.
4. It then waits. It does not poll; MulmoTerminal types a `[startIssueSession]` line into it whenever
   something happens, and it acts on each:

| The line says | The dispatcher |
|---|---|
| its PR was **merged** | Starts the next queued issue. MulmoTerminal has already closed that implementer and its reviewer, and removed its worktree unless it held uncommitted or unpushed work. |
| its PR was **closed** without merging | Tells you, and anything kept (a worktree with uncommitted or unpushed work). Starts the next one, but does not retry that issue unless you ask. |
| its **session ended** | Tells you, and starts the next one. You go on with it from its card on the [Overview](#queue), or say that it is to be closed. |
| it is **waiting for the user** | Tells you which issue and which cell. It never answers for you. |

The agent is `claude` unless you name another — "use codex for the implementers" in the same message
works. Implementers can be **claude, codex or copilot**; the reviewer is whatever the repository
declares, independently.

When the queue is empty and every implementer has finished, the dispatcher reports one line per issue:
the PR and how it ended.

## Say what you want done {#request}

For a first walk through it, with pictures, see [Work from the Overview alone](overview.html).

You need no issue and no terminal for it. Open the **Overview** and write under **What would you like done?** as you
would say it: one thing or many, for any of your projects. Press **Send**.

- MulmoTerminal starts a Claude session in the workspace, in a cell of its own, and you stay where you are. It looks
  whether an issue asks for the same already, splits what you wrote into issues, files them on GitHub and puts them in the
  [issue queue](#queue), which takes each one to merge.
- What is really yours to decide is asked on the same page, with a recommendation. The rest it settles itself, and writes
  it into the issue.
- The issues appear in the list on the Overview. They are filed one after another: close the session's cell only when it has listed them all and asks nothing.
- Only repositories on GitHub that are among your directory presets are worked on, with the same [setup](#setup) as for a single issue.
  Remember that issues in a public repository can be read by anybody.
- What you wrote stays in the box until Claude has said that it took it. When the page says that Claude was not ready, look at its cell: in a folder that is new to it, Claude
  first asks whether you trust it. Answer there, then send again. When the page says that it is not certain, look
  whether issues appear, and at the cell: when Claude shows a login or another question there and what you wrote is nowhere in the conversation, it is lost to it, so answer and send again.

## Leave issues to the queue {#queue}

A dispatcher keeps its list in its own conversation, so the list ends with that cell. The **issue queue** is
kept by MulmoTerminal itself, saved on disk. In a workspace cell, say it in your own words:

```
Put receptron/mulmoterminal#12 and #15 in the issue queue
```

- Whenever a place is free (`maxIssueSessions`, counted together with a dispatcher's), MulmoTerminal starts
  the next issue in its own cell. Nothing is typed into the cell you asked from, and you can close it.
- After a restart of MulmoTerminal or of the computer it goes on: an implementer that still runs is followed again, one whose
  PR was merged meanwhile counts as done, and one that went down with it is started again in its own conversation, worktree and branch, and told to go
  on from where it stopped. It waits for a place like any other. After three times you are asked first. A page that is still open shows its cell again, with a line that says it waits for that; what you type there meanwhile is not passed on.
  When you open the session yourself before that (**Restart the agent** in the menu of its cell), it is left to you: a card says so. Go on there yourself, or close that cell and press **Go on with the work**, which is there unless its PR was merged or closed meanwhile.
- The **Overview** lists what is worked on, what is next and what was done last, for every project together. An issue that
  needs your word is a card at the top, with your questions.
- When it is not certain that an implementer had its first prompt, such a card says so: MulmoTerminal stopped or lost the cell before it was typed, or the agent took too long to be ready for it.
  Look at its cell: when the prompt sits unsent in the input box, send it; when it is nowhere in the conversation, give it the whole text that the card shows, which names its branch and how its PR is followed; when the agent has it, leave it at that. For work that was interrupted, what counts is the prompt to go on, not the one from before.
- Or ask *what is in the issue queue* to see every issue as `queued`, `starting`, `running`, `held` or `done`, and *take #15 out
  of the queue* for one that is not being worked on.

**What starts by itself is only what you asked for, and what came out of it.** An implementer may queue an issue
it filed itself during its work, as long as MulmoTerminal started it; one that is older than that work is refused. An issue written by somebody outside
the repository is **held** until you decide, whoever queues it. Its card on the Overview says so: press **Start work on it** or **Take it off the list**.
The start puts it back in the queue with your approval, and it begins once a place is free. When its title is changed before that, you are asked again.
You can also ask an agent in a terminal you opened to start it with `startIssueSession`: that is tried at once, and refused when no place is free.

An issue is also held, with the reason, when it could not be started several times in a row, when its PR was closed
without merging, or when its session ended before the merge while MulmoTerminal ran, as when you close its cell. The card says which. When an
implementer may have worked on it, the card names the branch and the worktree it had last. When its session ended, press **Go on with the work**: the same conversation is
opened again, told to go on, and followed to merge. That fails when its worktree was tidied away; the card then says so.
The repository needs the same [setup](#setup) as for a single issue; the queue refuses one without it.

**Nobody is told about an implementer the queue started**, since no session stands behind it. It asks its questions in
its own cell. When its session ended before the merge, the issue is held for you: press **Go on with the work** on its card. You can also open that conversation again and go on yourself (if only a shell is left in it, close that first): it is
your own terminal from then on, so it takes no place, nothing closes it, and you may have to review and merge yourself.
A codex implementer reopened in its own cell [keeps its permissions](#codex), and asks for no approval.
The list sees within some minutes that the PR was merged.

## What you will see {#what-you-see}

**Cells.** The dispatcher's cell, one implementer cell per running issue (its header shows the issue's
worktree), and a reviewer cell per PR under review. They are ordinary cells — enlarge one to watch,
type into one to answer.

![Three cells: the dispatcher (top left) has started a codex implementer for #3499, the implementer (right) has opened PR #3501 and asked for a review, and the reviewer (bottom) is reading the PR in its own review worktree](../images/issue-to-merge-run-cells.png)

**Lines typed into a session.** MulmoTerminal reports by typing a line into the session that asked.
What a dispatcher receives when a PR is merged looks like this:

```
[startIssueSession] receptron/mulmoterminal#3462 (session 3dac0f08-…): its PR #3463 was merged;
start the next issue if one is left and a place is free. Closed implementer session
3dac0f08-…. Removed its worktree …/3462-readme-… and local branch issue/3462-readme-… (the remote
branch stays).
```

An author receives the same kind of line after each review round. Here round 1 of #3501 asked for a change, the implementer pushed a fix, and round 2 passed:

![The reviewer (bottom) has rewritten its verdict from CHANGES REQUESTED to REVIEW VERDICT: LGTM for the new head and posted it on the PR, and the implementer (right) has received the round 2 requestReview line saying to merge once every CI check passes](../images/issue-to-merge-run-verdict.png)

**The GitHub board.** On the [GitHub board](github.html), a PR's card counts the verdicts posted on it
(**Verdict 2: LGTM**, or *for an older push* when the newest push has not been reviewed yet), and is
marked **Ready to merge** when the repository's required LGTMs are on the newest push, CI passed and the
PR is not a draft — the same rule the review rounds use, plus the draft check.

![A board card for issue #3499 and its PR #3501, marked Ready to merge beside Verdict 3: LGTM. "Newest push not reviewed yet" refers to GitHub's own review approvals, which this loop does not use](../images/issue-to-merge-board-card.png)

**The PR itself.** Every round's verdict is a comment on the PR, opening with
`REVIEW VERDICT: LGTM (head <sha>)` or `REVIEW VERDICT: CHANGES REQUESTED (head <sha>)`, followed by the
findings. The PR is the record a human reads afterwards.

To have the next release prepared too, once enough of this has been merged, see [Releases that are prepared by themselves](config.html#dir-release).

## When you are needed {#when-needed}

- **A question.** An implementer asks in its own cell, with a choice dialog where it has one. When a
  dispatcher started it, the dispatcher is told, and tells you which cell.
- **A permission prompt.** A claude or copilot implementer stops on the same prompts it would in a cell
  you opened. A reviewer stopped mid-round is reported to the author once (and again after a restart of the server), with its cell; the round
  goes on by itself once you answer. A codex implementer or reviewer started this way never stops on
  one — see [below](#codex).
- **The round limit.** Past `maxRounds`, MulmoTerminal refuses another round, and the implementer stops and asks.
- **The same finding twice**, or a finding that needs a decision the issue did not make — it stops
  and asks.
- **A hook or permission rule blocks the merge.** It reports it and waits; it does not route around it.

Nothing here merges on its own judgement alone: the merge needs your repository's condition on the
exact head being merged.

## Codex as implementer or reviewer {#codex}

A codex session MulmoTerminal starts for this — an implementer the dispatcher or the queue started, or a reviewer
started for a review round — runs unattended. Its sandbox stays on, widened only where the job needs it:

- **Network**, because it talks to GitHub with `gh`.
- **The worktree's git metadata** in the clone it was cut from (its own git directory and the shared
  objects, refs and logs), so an implementer can commit and push. Never the clone's `config` or hooks,
  and none at all in a clone with `extensions.worktreeConfig` on.
- **No approval prompts.** What the sandbox refuses comes back to codex as a failure, and it carries on.

These permissions are kept when its cell is reopened after codex has exited and the conversation is resumed.
A codex cell you open yourself — or one started from the **▶** on an issue in the [GitHub
view](github.html#start-from-issue) or on its board — keeps your own sandbox and approval settings.

## With no browser open {#no-browser}

An implementer that the dispatcher or the queue started, and a reviewer MulmoTerminal started, go on with no browser
open, also while one of them waits for the other, for CI or for your answer. A reviewer goes on for as long as its
implementer does. After the server restarts, the implementers are followed again, and so are their reviews: the round under
way goes on, and its result reaches the implementer as if nothing had happened. When the reviewer ended without an answer,
the implementer is told, and asks for a new one. An implementer that has no cell open here after the restart gets its line
once a page shows its cell; for a reviewer without one, the next round is refused until its cell was opened. A reviewer you named yourself is an ordinary cell.

The cell you type in is an ordinary one: with no browser open it is ended some time after its turn ends. For the
dispatcher that means nothing starts the next issue. If you run a single issue from it, that cell is the
implementer: keep the browser open, or hand the issue to a dispatcher.

## Cleaning up {#cleanup}

When an implementer's PR is **merged or closed**, MulmoTerminal closes, in order: its reviewer (cell and
review worktree), its own cell, then its local worktree and local branch. The **remote branch stays**,
so the PR still leads to it. A review worktree in which something else of yours is open, a shell for example, stays. A reviewer that had ended before a restart of the server is left alone, with its review worktree, and so is one from before the restart that has another pane or window open beside it. On Windows (psmux) that goes for every reviewer from before a restart, for MulmoTerminal cannot tell there whether it still runs or only your shell is left: close its cell yourself. A worktree with uncommitted changes or commits no remote has is **kept**,
and the line says so.

An implementer whose session **ended on its own** is left as it is, since its work can go on. The session that started it closes it when you
say so — no other session may. One you have opened again meanwhile is yours, and stays open. It will not close an implementer that is still at work unless forced, and a
dispatcher forces it only when you say so.

The dispatcher's own cell stays open when it is done; close it like any other.

## When it does not go as expected {#troubleshooting}

| What you see | Why, and what to do |
|---|---|
| A start is refused: the repository has no clone configured here | Its clone is not among the launcher's saved directories. Add it there (see [above](#setup)). |
| "I don't have the review tools" | The command ran in a project cell. Run it from a workspace cell. |
| It stops at the review step asking about settings | The repository has no valid `review` key. Add `"review": {}`, or check Settings → Directory settings for *ignored*. |
| A start is refused for the limit, and nothing of yours is running | Other sessions on this machine hold the places. Wait, raise `maxIssueSessions`, or ask the dispatcher to try again later. |
| A start is refused: the issue already has a session | That issue's worktree has a conversation, running or stopped. Open it again and go on there. If only a shell is left in it, close that first. |
| A review is refused: the reviewer's terminal was lost | The reviewer still runs, but nothing can be typed into it. Open its cell, then have the review asked for again. |
| A worktree is kept though the PR was merged | Something is not on a remote, another branch is checked out in it, or a terminal is open in it. Remove it yourself when you are done there. |
| The reviewer cell sits on a prompt | Answer it there; the round continues by itself. |
| The queue says only a terminal the user opened may do that | The cell was started by an agent, or was open before the update. Open a new terminal and ask there. |
| A start is refused: the last implementer is being settled | It has just ended and is being looked at or closed. Try again in a moment. |
| Nothing starts, and the answer names a file called `issue-queue-…` | If it says that the saved queue could not be read, or is not as MulmoTerminal writes it: stop MulmoTerminal, repair the file, or move it away to start with an empty queue, and start it again. If it could not be written, leave the file where it is, and see to the free space and the permissions of its folder. Then ask for the queue: what waits goes on by itself, one that is held after three failed starts has to be started by you, and anything that was refused has to be asked for again. |
| A start is refused, and the answer names a file called `lone-agents-…` | MulmoTerminal keeps in it which agents it started, so that no two work in one worktree. Repair it. If you cannot, close every implementer and reviewer that still runs first, and only then move the file away: without it, a stopped agent could be started again beside one that works. |
| The round count reset | The count is kept over a restart of the server for as long as the implementer goes on running. After a restart of the computer, or when the implementer had ended, it starts again. |
| A codex implementer cannot reach GitHub or commit | It was opened by hand, or it is the cell you typed the command in. Only implementers that the dispatcher or the queue starts get the permissions described [above](#codex). |

## Tools, for the curious {#tools}

The skills drive these; you never call them yourself. They are offered to a workspace session.

| Tool | What it does |
|---|---|
| `reviewSettings { repo }` | The repository's declared reviewer, skill, round limit and LGTMs needed. |
| `requestReview { repo, pr }` | Runs one review round; starts or reuses the declared reviewer. Returns at once; the outcome is typed in later. |
| `endReview { repo, pr }` | Closes the reviewer and removes its worktree, after the merge. |
| `startIssueSession { repo, issue, agent }` | Starts an implementer in the issue's worktree, up to `maxIssueSessions`. |
| `closeIssueSession { session, force? }` | Closes an implementer the caller started. |
| `manageIssueQueue { action, repo, issue, agent }` | Adds an issue to the [issue queue](#queue), lists it, or drops one that is not being worked on. |
| `sendToSession` / `waitForSessionReply` | Message a session you started, and read its answer. |

The skills themselves: `mulmoterminal-issue-to-merge` (the implementer), `mulmoterminal-dispatch-issues`
(the dispatcher) and `mulmoterminal-review` (the reviewer's default), bundled and copied to your skills
folder at startup. → [Feature reference](features.html#3-automate--investigate)
