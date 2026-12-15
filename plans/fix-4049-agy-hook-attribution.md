# fix(antigravity): map a session to the conversation its own hooks report (#4049)

## The defect

A fresh agy session learns its conversation id by timing (`watchForAntigravitySession`): it takes
the only new, unclaimed directory under agy's machine-wide `brain/`. Measured on agy 1.5.30:

- agy creates `brain/<id>/` only when the first prompt arrives, not at launch (an idle `agy` for 20s
  created nothing). So an interactive cell with no seed can wait for minutes before its directory
  exists.
- The `conversationId` in the `PreInvocation` and `Stop` hook payloads is that directory's name.

So with two cells open, if the later one is used first, the earlier one's watcher sees exactly one
new directory and claims it. Both cells then point at each other's conversation: the wrong
transcript, reply, title and resume target. Interactive cells, background chats and scheduled runs
all go through the same spawner.

## The fix

- **Where the directory's hooks run, the hooks decide and the watcher does not run.** Whether they run
  is read at spawn: not Windows, and `.agents/hooks.json` carries our current hook after the sync
  (`antigravityHooksReadiness`). The session's first accepted hook (the first `PreInvocation` of a
  turn, or a `Stop`) names the conversation under our `x-mt-session`; it is claimed and recorded
  (`antigravity-hook-binding.ts`).
- **The first answer is locked.** A later hook naming another conversation is ignored: an agy started
  from inside the session inherits its session id, and its hooks come after the session's own first
  one. A resumed session, and a tmux reattach to a session whose conversation is already mapped, are
  confirmed at spawn. A scheduled run binds only the turn its seed started (`sessionOwnsTurn`).
- **A mapping is not rewritten for its directory alone**: a reattach can carry the default workspace
  rather than the one the surviving agy runs in.
- **Where hooks do not run** (Windows; a hooks file agy would reject) the timing watcher runs as
  before, now bound to the pty it started for (a reconnect can reuse the session id) and re-checking
  cancellation after each wait. A cancelled answer gives its claim back.
- The rules are pure functions (`antigravity-attribution.ts`); the live lock dies with the session at
  reap.

## Scope

- Only the attribution of a session's conversation. Not changed: the scheduled run's outcome, which
  already comes from its own Stop (#4047).

## Known limits

- A session whose hooks file is in place but whose agy does not run hooks (an agy too old to) gets no
  mapping, so no cold resume. Before, it got a mapping that could be another cell's.
- Where hooks do not run, two sessions racing each other are attributed by timing, as before.
- If a session's own first hook is lost (the post fails) and a child agy's arrives first, the child's
  conversation is locked in.
