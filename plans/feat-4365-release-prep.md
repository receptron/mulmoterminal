# The next release is prepared by itself (#4365, child 5 of #4224)

A repository that declares `release` in its `.mulmoterminal.json` gets its next release prepared when enough has gathered. The user is asked on the
Overview whether it goes out, and does only what nobody else can: say yes, and publish.

## What the server does

- **`server/release/release-rules.ts`** decides, from facts alone: `start`, `goOn` or `wait`.
- **Time for one**: `afterPrs` pull requests merged into the default branch since the last version tag, or `afterDays` days since then with at least one.
  A repository without any release has no day to count from, so only the number counts.
- **The queue goes first**: while it has work on the repository nothing starts, until twice `afterPrs` have gathered. A queue that never empties would put a release off for good.
- **`server/release/release-facts.ts`** asks GitHub once per repository and look. Only a login that may push there prepares anything.
- **`server/release/release-watch.ts`** keeps one record per repository, written down before the session is started.

## How it knows what became of one

From GitHub, not from what an agent reports. Every release is prepared on one branch, `mulmoterminal/release-prep`:

| What GitHub shows since the start | What it means |
|---|---|
| the pull request open | not over, whatever else was released meanwhile |
| the pull request closed, not merged | the user said "not yet" |
| a release of the commit the pull request was merged as, a pre-release too, or any release after that | done |
| no pull request, its session gone, and a newer tag or release | released by hand |
| anything else | not over |

One that is not over is waited for while its session runs, and gone on with by a new session when that is gone. The old session is closed for good first, with its question, so that there are never two. The same is done with the session of the release before, when the next one begins. After three
sessions there is one a day, for Claude may be waiting at its login.

The user closing the session's cell counts as "not yet" too. Its pull request stays open, and the next session takes it up. From when on changes count for the next one is written down when a
release is first seen over: the time of the answer, not of the start.

An open pull request from that branch that this server did not start holds the start back: somebody else prepares one.

## What the session does

The bundled skill `mulmoterminal-release-prep`, in the workspace, for `askUser` and the review tools are there. It works in a worktree of its own. Merging, the tag and the GitHub release
need the user's yes in that session, and it never publishes.

## Left

- The GitHub board and the Overview show no list of releases under way: only the session and its question.
- One release at a time per repository. A repository with several packages is prepared as its own rules say.
