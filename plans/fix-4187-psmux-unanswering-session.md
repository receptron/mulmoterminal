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

- One new step, on the way in: every terminal connection that names a session it does not
  already hold goes through `admitRequestedSession` (`server/routes/ws-admit.ts`), which calls
  `tmuxReclaimUnansweringSession` before anything asks whether the session exists. A run terminal
  names none.
- `tmuxHasSession` is unchanged and still only asks. Close, terminate, reap, the pty exit handler,
  scheduled sweeps and blueprint recovery never end a session through it. An earlier version of
  this change ended servers from inside `tmuxHasSession`, which let an old pty's exit end its
  replacement and froze the event loop for up to the whole probe budget.
- The reclaim (`server/infra/process/psmuxReclaim.ts`, IO injected) runs only on psmux and only
  for a session id that matches `SESSION_ID_RE`. Connects that arrive together share one attempt.
  It is asynchronous throughout. In order:
  1. `has-session`; gone means nothing to do.
  2. The session's `.pid` file is read (`<PSMUX_DATA_DIR or ~/.psmux>/<-L name>__<session>.pid`).
  3. `display-message -p -t <session> '#{session_name}'`, up to twice. The session's name means
     it answers. Silence is either nothing at exit 0 (psmux 3.4.0, from the report) or psmux's own
     lost-reply error (later versions retry a lost reply once and then fail with it). Anything else
     (another name, an error, our client's own timeout) is inconclusive and ends nothing.
  4. Two silent reads, and the `.pid` file must hold `pid:creation_filetime`. psmux itself
     refuses to force-kill on a bare pid, and so does this.
  5. The `.pid` file is read again and must be unchanged, so a server that was replaced during the
     probes is not touched.
  6. Windows is asked the pid's creation time now (PowerShell,
     `(Get-Process -Id <pid>).StartTime.ToFileTimeUtc()`), and it must equal the recorded one, so
     a reused pid is not ended. This is the identity check psmux's own `kill-server` makes.
  7. `taskkill /PID <pid> /T /F` ends the server and the agent under it, as the reporter did by
     hand. PowerShell and `taskkill` run by absolute path under `%SystemRoot%\System32`.
  Every outcome is logged.
- Then the connection carries on as before. With the server gone, `has-session` says so, and
  the cell resumes its conversation.

## Why ending it is the right call

A session whose server answers no read cannot be attached to by anyone, so keeping it only keeps
the cell broken. The conversation is on disk and is resumed. What could go wrong is a LIVE server
that is too slow to answer two reads in a row. psmux bounds each read itself (a few seconds); the
probe's own timeout is longer than that, so it is psmux, not this code, that decides what silence
is. Such a server's in-flight turn would be cut short and the cell would resume.

The step runs only when a cell connects to a session no pty in this process holds, which is
exactly when the cell would otherwise attach to that server.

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
  tool paths, timeouts, the shared attempt, an invalid id, a real tmux, and a `tmuxHasSession`
  that probes nothing.
- `test/server/routes/ws-admit-reclaim.spec.ts`: the reclaim runs before the existence check, and
  never for a fresh or already-held session. No connection handler calls the workspace refusal
  directly with a session id.
