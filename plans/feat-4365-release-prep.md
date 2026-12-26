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
| a published release | done |
| the pull request closed, not merged | the user said "not yet" |
| no pull request, and a newer tag | released by hand |
| anything else | not over: it is waited for while its session runs, and gone on with by a new session when that is gone |

The user closing the session's cell counts as "not yet" too. After either, only what was merged since the start counts for the next one, so the same thing is not
asked twice, also over a restart. An interrupted release is gone on with twice at most.

An open pull request from that branch that this server did not start holds the start back: somebody else prepares one.

## What the session does

The bundled skill `mulmoterminal-release-prep`, in the workspace, for `askUser` and the review tools are there. It works in a worktree of its own. Merging, the tag and the GitHub release
need the user's yes in that session, and it never publishes.

## Left

- The GitHub board and the Overview show no list of releases under way: only the session and its question.
- One release at a time per repository. A repository with several packages is prepared as its own rules say.
