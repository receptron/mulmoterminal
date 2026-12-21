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

  Otherwise it takes the session's connect turn (`server/routes/session-connects.ts`) and, in that
  turn:
  - does nothing if this process holds a pty for the session;
  - does nothing if the wrong-agent survivor guard finds another agent's session, leaving that to
    admission to refuse. The guard is the existing one, handed an asynchronous `has-session`
    for both of its asks, so this step does not block the event loop on tmux;
  - otherwise runs `tmuxReclaimUnansweringSession`.

  If a reclaim ran and the client left meanwhile, the connection stops there. When the step has
  nothing to do it returns no promise at all, so a real tmux connection reaches its workspace check
  without an await, as on main.
- The step and the spawn take the connect turn separately, so a second connection can end the
  server after the first has read it as alive and before the first is placed. Admission, inside
  the spawn turn, asks `serverEndedSinceResolving` first. A connection whose session's server was
  ended after it read it is closed, and its client reconnects and decides again for a server that
  is gone.
- `tmuxHasSession` is unchanged and still only asks. Close, terminate, reap, the pty exit handler,
  scheduled sweeps and blueprint recovery never end a session. An earlier version of this change
  ended servers from inside `tmuxHasSession`, which let an old pty's exit end its replacement and
  froze the event loop while it probed. A later one reclaimed inside admission, after resolution,
  so every decision above had already been made for an attach.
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
  5. The `.pid` file is read again and must be unchanged, so a server that was replaced during the
     probes is not touched.
  6. Windows is asked the pid's creation time now (PowerShell,
     `(Get-Process -Id <pid>).StartTime.ToFileTimeUtc()`), and it must equal the recorded one, so
     a reused pid is not ended. This is the identity check psmux's own `kill-server` makes.
  7. The cell must still be connected. One that left no longer needs the server gone.
  8. `taskkill /PID <pid> /T /F` ends the server and the agent under it, as the reporter did by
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
  by that connect resuming the session. Every await in admission has this race today; the close
  route does not take the session's connect turn. The reclaim lengthens that window only on psmux:
  by its reads, and for a silent server also by the identity check and `taskkill`.
- PowerShell checks the identity and `taskkill` ends the pid in a second process, so a pid that
  ends and is reused in between would be ended. The gap is two process starts.
- Another MulmoTerminal on the same home shares the tmux namespace, so it can reclaim a session
  that the first one holds a pty for. It does so only after two silent reads.
- The survivor guard and the reclaim each ask `has-session`. If the guard's ask fails once and the
  reclaim's succeeds, the guard has not checked whose session it is. The report shows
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
  of its steps.
- `test/server/infra/process/tmux-psmux-unanswering.spec.ts`: the wiring. Exact commands, absolute
  tool paths, timeouts, a cell that left, an invalid id, a real tmux, a psmux before 3.3.8, and a
  `tmuxHasSession` that probes nothing.
- `test/server/infra/process/psmux-capture-boundary.spec.ts`: through the real `spawnCaptureAsync`,
  a child our timeout ended is never silence, whatever it printed.
- `test/server/routes/ws-psmux-reclaim.spec.ts`:
  - the step runs after the guard, inside the connect turn, one connect at a time;
  - it runs never for a refused or already-held session;
  - a cell that leaves during the reclaim is told to the reclaim and stops;
  - every agent handler runs it right after accepting, before its workspace check, with no await
    when there is nothing to do;
  - a connection that read the server before another ended it is closed at admission, and every
    connect turn goes through admission.
- `test/server/session/reaping/survivor-guard-probe.spec.ts`: a guard handed an asynchronous
  probe asks only it, before and after the evidence; one without asks the synchronous probe.
- `test/server/routes/ws-restart-reattach.spec.ts`: through the real handlers, a reconnect that
  ends the server resumes codex's rollout, refuses a gone workspace and reserves the worktree env.
  A survivor the reclaim finds answering still attaches as before. Of two concurrent reconnects,
  the one overtaken by the other's reclaim is closed, and only the other spawns, resuming.
