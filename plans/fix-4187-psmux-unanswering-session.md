# fix: a psmux session whose server no longer answers is ended, so the cell can start again (#4187)

## The defect

On Windows with psmux, after a long sleep a cell's psmux server can stay running and keep
accepting connections while answering nothing. psmux's own `has-session` treats an accepted
connection with no reply as "session likely exists" and exits 0 (`src/main.rs`, the
`has-session` arm: `// Fallback: connection succeeded so session likely exists`, still on
psmux master). `tmuxHasSession` trusted that answer, so `resolveClaudeSession` kept the id,
`new-session -A` tried to attach rather than create, and the attach failed with
`psmux: can't find session`. A restart of MulmoTerminal asked the same question and failed the
same way.

## The change

- One new step, `reclaimBeforeResolving` (`server/routes/ws-psmux-reclaim.ts`), is the first thing
  every agent connection does after accepting the socket. It runs before the workspace check and
  before the session is resolved. Anything that reads tmux liveness after it therefore sees a
  server it ended as gone, and makes a cold start's decisions:
  - a workspace that no longer exists is refused, rather than letting an attach-only exception
    start the agent in the default workspace;
  - codex resumes its known rollout, where an attach passes none;
  - a configured launcher runs its own command rather than a shell;
  - the worktree env is reserved for the fresh agent.

  A run terminal never gets there.
- The step does nothing when:
  - the cell names no session;
  - tmux is not psmux 3.3.8 or later, the first psmux that reads the `=` in `=mt-…:`;
  - or the id is not well formed.

  Otherwise it does nothing if this process holds a pty for the session, and runs
  `tmuxReclaimUnansweringSession` if not. If a reclaim ran and the client left meanwhile, the
  connection stops there. When the step has nothing to do it returns no promise at all, so a real
  tmux connection reaches its workspace check without an await, as on main.
- The wrong-agent survivor guard is asked only for a server about to be ended, after the two silent
  reads and before the identity checks. A healthy server therefore costs no evidence walk. Another agent's session is left alone,
  for admission to refuse as before. The guard is the existing one, handed an asynchronous
  `has-session` for both of its asks. Without one it answers exactly as on main, with no await.
- On psmux, connections to one requested session are mounted one at a time
  (`onePerPsmuxSession`), from the reclaim to placement or refusal. So a connection that read the
  server as alive is placed before another may end it, and no decision is made for a server that is
  gone by the time it is acted on. The socket is accepted before it waits, and acceptance is once
  per socket, so the frames it is sent while waiting are kept. A connection whose socket closed
  while it waited gives its turn up without probing. A real tmux, a fresh cell and the run
  terminal are not held.
- `tmuxHasSession` is unchanged and still only asks. Close, terminate, reap, the pty exit handler,
  scheduled sweeps and blueprint recovery never end a session. An earlier version of this change
  ended servers from inside `tmuxHasSession`, which let an old pty's exit end its replacement and
  froze the event loop while it probed. A later one reclaimed inside admission, after resolution,
  so every decision above had already been made for an attach. Another let two connections to one
  session take turns separately, so one could end the server between the other's read and its
  placement.
- The reclaim (`server/infra/process/psmuxReclaim.ts`, IO injected) runs asynchronously. In order:
  1. `has-session`; gone means nothing to do.
  2. The session's `.pid` file is read (`<PSMUX_DATA_DIR or ~/.psmux>/<-L name>__<session>.pid`).
  3. `display-message -p -t <session> '#{session_name}'`, up to twice. The session's name means
     it answers. Silence is a client that COMPLETED and heard nothing. On psmux 3.4.0 (from the
     report) that is no output at all at exit 0. On later versions it is psmux's own lost-reply
     error, `no reply from server`, which its client builds for an empty reply.
     Everything else is inconclusive and ends nothing:
     - another name, or any other error;
     - an io timeout, whose wording is the OS's and the locale's;
     - our own client's timeout, which `spawnCaptureAsync` now reports as `timedOut`.
  4. Two silent reads, and the `.pid` file must hold `pid:creation_filetime`. psmux itself
     refuses to force-kill on a bare pid, and so does this.
  5. The cell must still be connected, and the wrong-agent guard must let it through. One that
     left no longer needs the server gone, and another agent's session is not this cell's. The
     guard can wait on tmux and on the disk, so it comes before the identity checks below, never
     between them and the end.
  6. The `.pid` file is read again and must be unchanged, so a server that was replaced during the
     probes or the guard is not touched.
  7. Windows is asked the pid's creation time now (PowerShell,
     `(Get-Process -Id <pid>).StartTime.ToFileTimeUtc()`), and it must equal the recorded one, so
     a reused pid is not ended. This is the identity check psmux's own `kill-server` makes.
  8. The cell must still be connected, asked without waiting.
  9. `taskkill /PID <pid> /T /F` ends the server and the agent under it, as the reporter did by
     hand. PowerShell and `taskkill` run by absolute path under `%SystemRoot%\System32`.
  Each outcome past the reads is logged.

## Why ending it is the right call

A session whose server answers no read cannot be attached to by anyone, so keeping it only keeps
the cell broken. The conversation is on disk and is resumed. What could go wrong is a LIVE server
that is too slow to answer two reads in a row. psmux bounds each read itself (a few seconds); the
probe's own timeout is longer than that, so it is psmux, not this code, that decides what silence
is. Such a server's in-flight turn would be cut short and the cell would resume.

The step runs only when a cell connects to a session no pty in this process holds, which is
exactly when the cell would otherwise attach to that server.

## Known and accepted

- A close of the same session that lands while a connect is being admitted can still be followed
  by that connect resuming the session (the close route is not held with connections). Every await in admission has this race today; the close
  route does not take the session's connect turn. The reclaim lengthens that window only on psmux:
  by its reads, and for a silent server also by the identity check and `taskkill`.
- PowerShell checks the identity and `taskkill` ends the pid in a second process, so a pid that
  ends and is reused in between would be ended. The gap is two process starts.
- Another MulmoTerminal on the same home shares the tmux namespace, so it can reclaim a session
  that the first one holds a pty for. It does so only after two silent reads.
- The survivor guard and the reclaim each ask `has-session`. If the guard's ask fails once and the
  reclaim's reads went silent, the guard has not checked whose session it is. The report shows
  `has-session` succeeding steadily against the broken server, not alternating.
- None of the psmux reads has been run on Windows here. A healthy server answering the exact
  `display-message` with its name is what the reporter is asked to confirm.

## Not verified here

No Windows machine. The psmux behaviour comes from the report and from psmux's source; the
`.pid` format and the creation-time check come from that source too. These are unverified:

- that PowerShell's `StartTime.ToFileTimeUtc()` equals what psmux records;
- the exact lost-reply error text a newer psmux prints.

Each of them failing means nothing is ended, so the cell stays as broken as before. The issue
asks the reporter to confirm what a live session's `display-message` prints and what the `.pid`
file holds.

## Tests

- `test/server/infra/process/psmuxUnanswering.spec.ts`: the rules, both ways. Covers the read
  verdict, the pid record, the creation-time comparison, and pid-file names that could leave the
  data dir.
- `test/server/infra/process/psmuxReclaim.spec.ts`: every outcome of the reclaim, and the order
  of its steps. An asynchronous authorization that refuses, one still pending, a cell that leaves
  during it, and a pid reused or a server replaced during it all end nothing. A cell that has
  already left is not authorized or identity-checked at all.
- `test/server/infra/process/tmux-psmux-unanswering.spec.ts`: the wiring. Exact commands, absolute
  tool paths, timeouts, a cell that left, an invalid id, a real tmux, a psmux before 3.3.8, and a
  `tmuxHasSession` that probes nothing.
- `test/server/infra/process/psmux-capture-boundary.spec.ts`: through the real `spawnCaptureAsync`,
  a child our timeout ended is never silence, whatever it printed.
- `test/server/routes/ws-psmux-reclaim.spec.ts`:
  - the guard is asked, through the asynchronous probe, only before ending, and never for a
    healthy server or a cell that left;
  - a second connection to one psmux session starts only once the first is placed, and was
    accepted while it waited; one that closed while it waited never starts;
  - a cell that leaves while the guard runs ends nothing;
  - nothing is held or awaited on a real tmux, for a fresh cell, or for a session held here;
  - every agent handler reclaims first and is mounted through `onePerPsmuxSession`, and every
    connect turn goes through admission.
- `test/server/session/reaping/survivor-guard-probe.spec.ts`: a guard handed an asynchronous
  probe asks only it, before and after the evidence; one without asks the synchronous probe and
  settles without suspending.
- `test/server/routes/ws-restart-reattach.spec.ts`: through the real handlers, a reconnect that
  ends the server resumes codex's rollout, refuses a gone workspace and reserves the worktree env.
  A survivor the reclaim finds answering still attaches as before. Of two concurrent reconnects as
  mounted, the second reclaims only after the first is placed, then resumes. A cell opened from the
  wrong agent ends nothing and is refused.
