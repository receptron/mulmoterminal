---
title: From a GitHub issue to a running agent in one click
nav_title: GitHub
layout: default
parent: Terminals and agents
grand_parent: English
nav_order: 4
description: See every registered repository's open PRs and issues in one full-screen cross-repo view.
---

# GitHub — cross-repo PRs & Issues
{: .no_toc }

- TOC
{:toc}

**See open Pull Requests and Issues across several repositories on one screen.** Which repo has
something waiting for review, whether CI is red — all at a glance, without hopping between sessions.
You choose which repos show up by **registering** them (just a list of `owner/repo`).

- A **full-screen view** from the toolbar's **Pull requests** button (the GitHub mark).
- Shows **both open PRs and Issues**, grouped **per repository**.
- Data comes through the **GitHub CLI (`gh`)** — it **uses your `gh` login**, so no token is stored in the app.

The **▶** on an issue row goes one step further: it creates a worktree for that issue and starts an
agent in it, in one click.

![The GitHub view: open PRs grouped by repository on top, Issues below, and a ▶ button at the right end of each issue row (Japanese UI)](../images/github-view-ja.png)

## Reading the screen

From the top of the screenshot down:

| Where | What it is |
|---|---|
| **Top line** | The title "GitHub pull requests & issues" and the **↻ (reload)** button. The **✕** at the far right closes the view (so does Esc) |
| **Start issues in** | The agent (Claude, Codex, …) that **▶** starts. Picking anything but Claude puts an amber warning under it ([why](#start-from-issue)) |
| **PR list** | One heading per registered repository (`owner/repo` and a count), with its open PRs below. A repo with none says "No open PRs" |
| **ISSUES** | The same, for open issues |
| **● at the left of a row** | The PR's CI state (green = passing / red = failing / amber = running / dim = no checks) |
| **Right side of a row** | Author and last update (e.g. `isamu · 5h ago`) |
| **▶ on an issue row** | Start work on this issue: make a worktree and start an agent in it as a grid cell |

Clicking the row itself (its number or title) **opens it on GitHub in a new browser tab**.

## Getting started in three steps

1. **Run `gh auth login` on the machine running the server** — the view runs the GitHub CLI (`gh`)
   behind the scenes. The app holds no token; it uses your `gh` login as it is.
2. **Register the repositories you want to see** — type an `owner/repo` into
   **Settings → Pull request repos** and add it. [Details](#register)
3. **Click the GitHub mark (Pull requests) in the grid's toolbar** — the button appears once at least
   one repository is registered, among the grid's own controls shown while the grid is on screen.

From there, [the ▶ on an issue row](#start-from-issue) starts the work.

---

## 1. Register the repos you want to see {#register}

The view shows the repos you **register**. (One exception: while a terminal is open in a clone of
a GitHub repo you have not registered, that repo shows too, tagged **not registered** — in [the
lists](#read-the-view) and on [the board](#board).)

There are two ways to register one. A repo added in Settings takes effect **immediately**, with no
restart.

### From the Settings modal (recommended)

1. Open **Settings → Pull request repos**.
2. Type an **`owner/repo`** (e.g. `receptron/mulmoterminal`) and click **Add**.
3. Added repos are listed; remove any with its **✕**.

> The format is `owner/repo` only (no spaces, paths, or `https://…`). The value is passed straight
> to `gh --repo`, so only a bare `owner/repo` slug is valid.

### By editing the config file

Add to **`prRepos`** (an array of `"owner/repo"` strings) in `~/.mulmoterminal/config.json`:

```json
{
  "prRepos": ["acme/web", "acme/api"]
}
```

After a hand edit, press **Settings → Reload config file** or restart the server to apply it.

GitLab projects can be listed too. → [Using GitLab](#gitlab)

→ See [Configuration](config.html) for the full key list.

## 2. Open the view and read it {#read-the-view}

- A **Pull requests** section on top, an **Issues** section below. Both are grouped **per repository**
  (an `owner/repo` heading with a count).
- Only **open** items are shown. Order is your registration order (repos) and whatever `gh` returns (items).
- A GitHub repo you have not registered shows too while a terminal is open in a clone of it (on any branch), after the registered ones and tagged **not registered**. One `gh` cannot read is left out with no error, and it leaves on the next read after its last terminal closes. The command palette's PR / issue entries include it as well, a little later, since the palette keeps what it read for a few minutes.
- **Clicking a row opens it on GitHub in a new tab** (nothing opens in-app).
- **↻ (Reload)** at the top re-fetches. **There is no auto-refresh** — it loads once when you open the
  view, then only on Reload.

### What a PR row shows

| Element | Meaning |
|---|---|
| **● CI dot** | green = checks passing / red = failing / amber = running / dim = no checks |
| **#number · title** | the PR number and title |
| **draft** | shown for draft PRs |
| **approved / changes requested / review required** | review state |
| **author · relative time** | e.g. `alice · 2h ago` (last updated) |

An Issue row shows **#number · title · author · relative time**, plus a **▶ start** button on the
right — see below.

> Up to **100 PRs / 20 Issues per repo**. Beyond that, a "there are more" note appears with a link to GitHub.

## 3. Start work on an issue from its row {#start-from-issue}

The **▶** button at the end of an issue row does the whole setup in one click:

1. reads the issue (title and body),
2. creates a **`issue/<number>-<slug>` worktree** in your clone of that repo, forked from a freshly
   fetched `origin/<base>`,
3. starts **Claude** in that worktree as a grid cell, with the issue **already typed into the input
   box** — and **not sent**. You read it, edit it if you like, and press Enter yourself.

**Choosing the agent.** The **Start issues in** menu above the list picks which agent that is — Claude
by default (or your `defaultAgent`), remembered in this browser. For Claude or Codex with
[accounts](config.html#accounts) configured, an **Account** menu beside it picks the login. An agent that is
not installed here is listed but disabled. **Every agent but Claude runs the issue text as soon as it
starts** — it has no input box to leave a draft in — and all but Codex also approve their own tools,
so the view keeps a warning on screen while one of them is picked. An issue that already has a
session resumes it as the agent and login it was started with, whatever the menu says.

Because the branch carries the issue number, everything downstream follows without being told again:
the ⧉ Open PR button writes `Fixes #<number>` into the PR body, and the header's work-item chip, the
issue work comment and the merge-time auto-close all read the same number.

**If you keep several clones of one repo**, the button asks which one the first time and remembers
your answer (`repoDirs` in the config); after that it is one click. **If you have no clone of that
repo**, the button is disabled and says so — add your clone to the launcher's saved directories
(`cwdPresets`) to enable it.

**Pressing it again for the same issue does not make a second worktree.** One issue has one
worktree: the existing one opens, along with the session left in it if there is one. If that
session is still open in another terminal, nothing happens and the button says so — the same
[one-session-per-worktree rule](worktree.html#one-session) as everywhere else.

> The issue body is text written by whoever opened the issue, which is often not you. That is why it
> is left in the input box rather than sent: the Enter is yours. A **resumed** session gets nothing
> typed into it — it already has a conversation of its own.

## The board (experimental) {#board}

**Open the board (experimental)**, above the list, opens a board with one card per piece of work in
the columns **To do / Implementing / In review / Ready (QA) / Merged**. A card carries the issue, the
PR that closes it, the branch, and the terminals open on that branch.

**Only work with an open terminal**, in the board's header, is **on from the start**. While it is on,
only the cards with a terminal open are shown, and columns and repositories with no card are hidden (a repository with a terminal on its default branch stays, for its row — see below).
A merged card still shows while a terminal is left on it, so you notice what is left to tidy. Turn it
off to see everything, the unstarted issues included. This browser remembers the choice.

- A terminal open in a clone of a GitHub repository you have not added under **Pull request repos** shows too (when `gh` can read that repository; otherwise it is left out with no error), with that repository tagged **not registered**. It is listed after the registered ones, only while the switch is on, and leaves with its last terminal.
- A terminal on the default branch (`main` and so on, when GitHub tells the board which it is), or on no branch at all, is on no card: it shows in a row above that repository's columns, grouped by branch.
- A terminal you close leaves its card at once. One you open shows a few seconds later, when the board reads itself again — wherever it was opened, the phone included.
- A terminal whose browser went away stays on its card while the server still runs it, until it is reaped.
- GitHub repositories only.

## Insights {#insights}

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

### Bottleneck report {#bottleneck-report}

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

## Using GitLab {#gitlab}

An entry may also name its host — `"gitlab.com/group/project"`. **GitLab projects are read too**,
with `glab` in the same role `gh` plays for GitHub: the list, starting work from an issue, work
comments, and opening a merge request all work. GitLab groups nest, so
`gitlab.com/group/sub/project` is fine. A bare `owner/repo` still means github.com, so nothing you
already have changes.

An entry on any OTHER host shows a row naming that host, rather than silently contributing nothing.

One difference worth knowing: a GitLab row's CI dot is usually blank, because GitLab's
merge-request list carries no pipeline status and reading it costs one call per merge request. A
cell watching a single branch does read it, so the phase pill in the cockpit is accurate.

### A GitLab of your own (self-hosted)

`gitlab.example.com` cannot be recognised from its address — nothing in the name says whether that
host runs GitLab, Gitea or a wiki. So you say so once, in the same file:

```json
{
  "gitlabHosts": ["gitlab.example.com"],
  "prRepos": ["gitlab.example.com/group/project"]
}
```

You can also add the host without editing the file: **Settings → GitHub and GitLab → Self-hosted GitLab**,
which takes effect at once, with no restart.

A declared host then behaves **exactly like gitlab.com**: the list, starting work from an issue,
work comments, and opening a merge request. Two things it needs:

1. **`glab` logged in to that host** — `glab auth login --hostname gitlab.example.com`. This app
   stores no token of its own; it runs your `glab`, the same arrangement as `gh`.
2. **Reload config file** in Settings, or a server restart, after editing `config.json` by hand —
   the same as `prRepos` written by hand. (Adding the host in Settings needs neither.)

Until the host is declared, its row says so and names the key to add. Not covered yet: a port in
the host name (`gitlab.example.com:8443`), an http-only instance, and GitHub Enterprise.

## Good to know

- The app stores no token — it works with **your `gh` login**.
- The list of repositories comes only from your own config on the server, never from the page.
- If one repo fails to load, only that repo shows an error; the others still load.

## If nothing shows up

- **No GitHub mark in the toolbar** → no repository is registered yet, or a view other than the grid is on screen.
- **"No repositories configured…"** → nothing registered yet. Add `owner/repo` under **Settings → Pull request repos**.
- **"gh not found…"** → install the GitHub CLI and run `gh auth login`.
- **One repo errors** → check the spelling (`owner/repo`) and your **`gh` access** to it (private repos need permission).
- **A PR you just opened is missing** → there's no auto-refresh, so hit **↻ Reload**. Still missing? Confirm it's open and the `owner/repo` is right.
- **Counts are capped** → the limits are 100 PRs / 20 Issues per repo; see the rest via the GitHub links.

---

← [Feature reference](features.html) / [Configuration](config.html) / [English guide index](index.html)
