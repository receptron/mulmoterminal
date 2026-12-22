# feat: how long each CI check alone kept PRs waiting (#4206)

Follow-up to [`feat-4204-bottleneck-report.md`](feat-4204-bottleneck-report.md).

## Goal

Say whether checks are slow or start late, and what speeding one up could save. How often it finished last does not: the next one may have finished
moments earlier.

## Shape

`ci.mjs`, pure, beside the other modules of the skill. `figures.mjs` only passes it the turns.

- Every `ci` turn is cut wherever a check of the newest commit of that moment starts or ends. A piece in which one
  name was running belongs to that name; one with none or several belongs to nobody. So the pieces add up to the
  turn, and what is given to checks can never exceed it.
- `checks[].aloneHours` / `alonePrs` by name; `ci.groups` by the name without its last `(…)`, alone while only its
  members run; `ci.cancelled` for cancelled runs.
- `medianMinutesToStart` / `p90MinutesToStart` by name and for all; `ci.hours` for how the turn was spent; `ci.mergedWithUnfinishedChecks`; `lastCommit` in the detail file.

## Decisions

- **How a turn is decided is untouched.** The pieces only divide the `ci` turns there already are.
- **By name, not by run.** Two runs of one name at once are that name alone, since a faster check is faster in both.
- **Over PRs, as every other hour here.** Two stacked PRs waiting on one commit are two waits. Cancelled runs are
  counted once per commit, as `runs` is.
- **An upper limit while the other jobs start when they did, and all hold the merge back.** Which checks are required is not in the
  figures, and one that is not hides what a required one beside it could save. A job others wait for, through `needs` or for its runner, can save
  more when it was the last thing they waited for: they start earlier too. GitHub does not give either relation with the checks, so `SKILL.md` sends the agent to the
  workflow file and the runs.
- **A check none of whose runs passed or failed is listed when a PR waited for it alone**: one that hangs is what this is for.
- **A check GitHub gives no start for has no hours alone**, not 0: nobody can tell whether a PR waited for it.
- **The time to start is counted from the creation of the check's suite**, asked for in the same query. Against the date REST
  gives for each job, it is right to within seconds for a job that `needs` nothing. The alternatives are worse: the commit can be
  dated long before its push, and the earliest start on the commit is wrong for anything set off later, such as by an edited title.
  It errs one way, too long: for a job that `needs` others, for a re-run (the suite keeps the date of the first attempt), and
  for a workflow held for approval. GraphQL tells none of these apart, so it is named the time to start, not a queue.
- **A cancelled run is left out of it**, for the same reason: GitHub dates the start of one that never got a runner at its creation.
  One that passed or failed within a second is in.
- **The `ci` turn is split at the start of the last check to finish**, on the last commit of the turn. What a newer push, a
  merge or the end of the period cut off is neither, and is given apart. Of the time before, the part in which nothing ran at all
  is given too, since a short closing job that `needs` the others is no reason to blame them for time in which none of them ran.
- **A long queue with nothing running is not in the `ci` turn**, because a turn joins only short gaps. The time to start
  still has it. Changing that is changing how a turn is decided.
- **A failure after the merge is not counted.** A re-run keeps the date of its first attempt, so a check that was pending at the
  merge and one run again after it look the same.
- **A queued check is in no figure of a check**, also when GitHub gives it a start. Its turn needs a start, made up at the end of the
  period when there is none.
- **Time beside a cancelled run belongs to no check.** One that never got a runner looks as if it ran, and speeding it up saves nothing.
  Nor does time beside a run that went on after a past period: it may have been cancelled since, and the report must not look.
- **A merge is counted over a check with a start only.** Nothing says when a check without one began to wait.
- **The facts per PR hold the last commit's checks**, so the agent need not ask GitHub for them again.

## Not here

Flaky tests, cost, and any change to the turns.
