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
  confirmed at spawn. A mapped session's argv carries its conversation and the spawn confirms it whether or
  not the pty reattached, so a pane that dies at either check starts on the conversation being confirmed (this assumes the resume opened that conversation: agy is reported to start a
  fresh one when the target is missing, which nothing here checks). A scheduled run binds only the turn its seed started, and only while its
  completion hook is registered: once that is consumed (the run ended) or lost (a restart), nothing can
  tell its turns from a child's, so none binds and no watcher runs for it (`turnIsOwn`). A survivor of
  a restart with no mapping has no completion hook either, so the scheduled-run log decides: the spawn
  reads it from disk synchronously (another server on this home may have marked a run since boot) and
  takes ONE answer from it. Not scheduled → its hooks bind, and where hooks are not expected the watcher runs. Scheduled,
  or the log unreadable → neither, for that pty's life (a later reattach decides again), unless a
  still-registered completion hook establishes the turn's ownership; a hook from it is refused, not queued.
- **A mapping is not rewritten for its directory alone**: a reattach can carry the default workspace
  rather than the one the surviving agy runs in.
- **Where hooks are not expected to run** (Windows; a hooks file agy would reject) the timing watcher
  runs as before. Readiness is a prediction made at spawn: agy re-reads the file each turn, so a file
  repaired later still posts hooks. So the watcher stops, and its later find is dropped, once the
  session's own hook has confirmed a conversation; a hook replacing the watcher's guess gives that
  guess's claim back — but only while the pty that made the guess is live: any later spawn that opens
  or adopts the recorded mapping (a reattach, a cold resume, the argv fallback) confirms it, guess or
  not, so a later hook can no longer correct it. The watcher is bound to the pty it started for (a reconnect can reuse the
  session id) and re-checks cancellation after each wait. A dropped find gives its claim back unless
  another session holds it: a live hook confirmed it, or another session's recorded mapping names it
  (a reaped session keeps its record).
- The rules are pure functions (`antigravity-attribution.ts`); the live lock dies with the session at
  reap.

## Scope

- Only the attribution of a session's conversation. Not changed: the scheduled run's outcome, which
  already comes from its own Stop (#4047).

## Known limits

- Attribution is held within one server process. Several servers sharing a home share the append-only
  log, and one sees another's records only when it re-reads it: an agy reconnect re-reads it before
  resolving, and a waiting watcher stops once its session gains a mapping that way. Beyond that the
  shared log is not reconciled: a correction written during a connection's own admission is missed,
  a session this server recorded itself keeps its own answer over a later record from another
  server (the refresh protects every local write, as before this change), a conversation another
  server recorded for a DIFFERENT session is not claimed when read in, so a watcher waiting here can
  still take it, and a conversation claimed for a guess another server later corrected stays claimed
  until restart.

- A session whose hooks file is in place but whose agy does not run hooks (an agy too old to) gets no
  mapping, so no cold resume. The same holds for a tmux survivor whose agy was started by a server on
  another port: its hook posts to that port (unverified), so the reattaching server hears nothing. Before, it got a mapping that could be another cell's.
- Where hooks do not run, two sessions racing each other are attributed by timing, as before. That
  includes a hook-less session racing a hooked one: the watcher can take the hooked session's new
  directory before its hook arrives, and both then map to it.
- A tmux reattach records the directory the reconnect asked for, which can be the default workspace
  rather than the one the surviving agy runs in. For a survivor with no mapping yet that directory
  is what its first hook records, and what readiness is read from. This is the same `entry.cwd` every
  directory-MCP agent records on a reattach, and it was already what the watcher recorded before.
- The hook route trusts `x-mt-session` as every agent's hooks do. A browser cannot send it (a
  custom header needs a CORS preflight the server does not answer), and a local process as the same
  user can write the mapping log itself.
- If a session's own first hook is lost (the post fails) and a child agy's arrives first, the child's
  conversation is locked in.
