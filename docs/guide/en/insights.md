---
title: Insights — how a repository is doing, and what holds it up
nav_title: Insights and bottlenecks
layout: default
parent: Terminals and agents
grand_parent: English
nav_order: 12
description: See how a repository has been developed, month by month, and let an agent find where the time goes, which checks are slow and where the bugs gather. Only the findings you pick become issues. How to open it, how to read it, and how things are counted.
---

# Insights — how a repository is doing, and what holds it up
{: .no_toc }

"Merging seems to take longer lately." "CI fails a lot." These screens let you **check that in numbers, and do something about it**. There are two.

| | What it tells | When to use it |
|---|---|---|
| **Insights** | What happened since the first issue and PR, in charts per month | You want the overall trend |
| **Bottleneck report** | What took the time in the last 30 days, where bugs gather and what is worth fixing | You want to decide what to do next |

For a repository on GitHub there is nothing to set up once `gh` is signed in.

1. TOC
{:toc}

## Opening it {#open}

1. Press the **GitHub mark** in the toolbar. When it is not there, [register a repository](github.html#register) first.
2. Press **Insights** above the list and pick a repository. The first read of a large one takes a few minutes.
3. When something catches your eye, press **Bottleneck report** at the top.

![A repository's Insights: numbers such as issues, PRs and the time to merge at the top, charts per month below](../images/v17.2.0-insights.png)

## Reading it, by example {#read}

| What you want to know | Where to look |
|---|---|
| Does merging take longer than it did? | The **PR open to merge** chart. The median is the usual length, the 90th percentile that of the slow ones |
| Is it all repairs by now? | Merged PRs by reason: the share of fixes |
| Do releases break things? | Compare bugs and regressions with deploys, in the same months |
| Can CI be trusted? | The CI failure rate. When the line of the default branch is high, things fail after they are merged |

With few items, one month moves a lot. See whether it goes on for several.

When you want to know why, press **Bottleneck report**. An agent reads the pull requests and the CI runs and explains what it found, with what
speaks against it. Then it asks which findings to file as issues. **Nothing is filed before you pick.** After the repair, ask "did #123 help?" and
it reads the same figure again.

Issues made this way can go on from the [Overview](overview.html).

## The numbers, and how they are counted {#insights}

**Insights**, above the list, opens a dashboard of how a repository has been developed since its
first issue and PR. Pick a repository (the ones this view shows, plus any you opened before), and
it reads that repository from GitHub through your `gh` login. The first read of a large repository
takes a few minutes, mostly its CI runs (see below). After that, issues, PRs and CI runs
are read from where the last read stopped, while the deploys are read whole each time — a few
requests for npm or releases, one per hundred tags. Opening a repository again within ten minutes of
its last read shows what is stored without reading GitHub again; **Refresh** (the circular arrow)
reads new activity at any time.

- **Tiles**: issues and PRs (open / merged), the median time from opening to close or merge, bug
  issues and fix PRs, regressions, deploys, and the CI failure rate of pushes to the default
  branch and of pull requests.
- **Charts per month**: issues and PRs opened, closed and merged; time to close / merge (median
  and 90th percentile, in hours or days depending on the repository); review threads,
  changes-requested reviews and comments per merged PR; merged PRs per issue they close; merged PRs
  by reason; bugs and regressions; deploys; the CI failure rate of the same two lines; and, over all time, bug issues by severity label. **Period**
  narrows the monthly charts to the last 12 or 24 months, ending this month. **Show as table**, on
  each chart, shows its numbers as a table.
- **Bottleneck report**, at the top, starts an agent on this repository's last 30 days
  ([below](#bottleneck-report)).
- **How things are counted**: the reason for a change is its PR title prefix (`feat:`, `fix:`,
  `refactor:`, `docs:`, `chore:`, the rest as Other). A bug is an issue labelled `bug` or titled
  `fix:` / `bug:`; a fix PR is one titled `fix:`; severity is the `major` / `normal` / `minor` label.
  A regression is one labelled `regression`, or a bug or fix PR whose text mentions a regression
  (for a fix PR, the text of an issue it closes counts too), so that count is an estimate. Labelling future regressions `regression` makes it closer, though a
  bug whose text mentions a regression still counts. Only the first 100
  labels and closing links of an issue or PR are read; when one has more, the view says so above
  the charts.
- **Deploys** are counted from the first source the repository has: npm publishes, when the root
  `package.json` names a public package whose npm entry names this repository; else GitHub
  releases (drafts left out); else tags. The tile says which. If a source cannot be read, the
  refresh fails and the last count stays, rather than counting the next source instead.
- **CI failure rate** counts the runs of every workflow, in two lines: pushes to the default branch,
  and pull requests. A failure is a run that failed, timed out or could not start; cancelled,
  skipped and unfinished runs are left out of both the failures and the runs. Scheduled and
  manual runs, and pushes to other branches, are on neither line. GitHub lists at most 1000 runs
  for one date, so runs are read one day at a time (in smaller time slices on a busier day): a
  repository with years of runs takes several refreshes to read them all, and each one says how
  far it got. A day is read again until a week has passed, since a run can be re-run. A few runs
  of a pull request from a fork are not returned by GitHub's date filter, so they are not
  counted.
- **Where the data lives**: `~/.mulmoterminal/repo-stats/<owner>__<repo>.json`, one file per
  repository. It holds each issue's and PR's number, title, state, labels, dates and counts, and
  the date of each deploy, and each day's CI runs counted by result; not their bodies, comments or authors. Every six hours the server brings each stored repository up
  to date by itself (switch it off under Settings → Sessions → *Refresh repository insights*); a
  repository you never opened is not read.
- GitHub repositories only.

## What the bottleneck report tells {#bottleneck-report}

Open a repository's Insights and press **Bottleneck report**. A new cell opens in the workspace and
the bundled `mulmoterminal-repo-report` skill goes to work; a busy repository takes a minute or two
to read. You can also ask any agent, for example "what is the bottleneck of owner/repo?". It works on
any github.com repository your `gh` login can read, with nothing to set up in it.

What it answers:

- **Where the time goes** while a pull request is open: CI, the author's turn, a reviewer's turn, or
  waiting to be merged. Given both added up over pull requests and as time on the clock, since ten
  pull requests waiting through one night are still one night.
- **Whose turn it is**, and what is stuck right now. A review nobody was asked for shows as nobody's.
  Before calling a stuck pull request ready to merge, the agent checks whether it still needs a review or has conflicts.
- **Which checks** are slow, fail often, or keep pull requests waiting on their own. A check that finishes last may
  hold nothing up, because the next one finished moments earlier. So the report counts the time in which only that
  check was still running. That is the most that making it faster can save, unless other jobs wait for it or for its runner,
  or a check running beside it does not hold back the merge.
  Jobs with names such as `test (ubuntu, 1)` and `test (ubuntu, 2)` are also counted together. Cancelled runs are shown
  with their minutes. Some outside CI services tell GitHub only the result and not when they started; the report then
  says that their time cannot be seen.
- **Whether checks are slow or start late**: how long each check took to start after its workflow was set off, and how
  much of the CI time had passed before the check that finished last started. A late start can be a queue for runners, a job
  that waits for others (`needs`), a re-run or a wait for approval. The figures cannot tell these apart, so the
  agent looks at the workflow file and the runs.
- **Where the bugs gather**: the files whose changes are fixes more often than the rest of the
  repository, and whether fixes there are more common in the week after a new feature than in the week before. Documentation, tests and
  translations are left out, so this says little about a repository made of texts.
- **Which pull requests had to be repaired afterwards**, and which fixes did not hold. For each fix or revert, the report looks up who
  last wrote the lines it replaced. When a pull request merged at most 21 days earlier wrote at least a fifth of them, the fix is listed
  under it (under the one with the most lines, if there are several), and a fix of a fix shows as a chain. That is the order things happened in, not proof of a cause: the agent opens the pull requests and says
  whether the first one brought the bug in. A fix that only adds lines, or changes only comments or very short lines (`i++`), names nobody; the report says how many there were. Dependency updates titled like `fix(deps)` are left out, and
  only the pull requests with the most fixes are listed.
- **Which files change together**: pairs of source files that are in the same pull requests more often than
  chance easily explains by our estimate, those in different folders first, with the fixes that touched only one of the two. A pair is a question to check in
  the code, not a defect: the agent looks whether one really has to follow the other. Pull requests of very many
  files are left out, and the report says how many.

The figures are computed by a program; the agent explains them, says what speaks against each finding,
and asks which to file as issues. Nothing is filed before you pick. Each issue names the figure to read
again, so later you can ask "did #123 help?".

If Claude Code on this machine opened the pull requests, the report also separates the time spent
waiting for **your** answers, and lists the short one-line replies you typed again and again while those
pull requests were open. Those conversations are
read by a program on this machine and only the totals and those short replies reach the agent. They are
never put in an issue.

A pull request counts as a fix when its title starts with `fix`, `bug`, `bugfix` or `hotfix`, or when it or an
issue it closes has a `bug` label. The agent checks whether the repository marks its fixes that way, and says so
in the report when it does not.

## More {#more}

- [GitHub — cross-repo PRs & Issues](github.html)
- [Work from the Overview alone](overview.html)
