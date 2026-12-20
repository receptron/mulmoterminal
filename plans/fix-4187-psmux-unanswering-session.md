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

- `tmuxHasSession` on psmux asks one more thing after `has-session` passes:
  `display-message -p -t <session> '#{session_name}'` must come back naming the session. A real
  tmux is untouched.
- A server that passes `has-session` and fails that read twice is ended: its pid is read from the
  `.pid` file psmux's server keeps for itself (`<data dir>/<-L name>__<session>.pid`, the data dir
  being `PSMUX_DATA_DIR` or `~/.psmux`), and `taskkill /PID <pid> /T /F` ends it and the agent
  under it, as the reporter did by hand. `taskkill` is run by its absolute path under
  `%SystemRoot%\System32`. Then `has-session` is asked again and its answer returned, so the cell
  resumes its conversation as when a session is truly gone.
- When the pid cannot be read, nothing is ended and the answer is `has-session`'s, as before.
- The rules (what counts as an answer, where the pid file is, how it is read) are pure, in
  `server/infra/process/psmuxUnanswering.ts`.

## Why ending it is the right call

A session whose server answers no read cannot be attached to by anyone, so keeping it only keeps
the cell broken. The conversation is on disk and is resumed. What could go wrong is a LIVE server
that is too slow to answer a trivial read twice (psmux bounds each read itself; the probe is also
capped). Its in-flight turn would be cut short and the cell would resume.

## Not verified here

No Windows machine: the psmux behaviour is from the report and from psmux's source. The issue asks
the reporter to confirm what a live session's `display-message` prints and what the `.pid` file holds.

## Tests

- `test/server/infra/process/psmuxUnanswering.spec.ts`: the rules, both ways.
- `test/server/infra/process/tmux-psmux-unanswering.spec.ts`: psmux mocked: an answering server is
  alive after one read; a silent one is ended with the pid from a real `.pid` file and reads gone;
  an unreadable pid ends nothing; a real tmux is never read.
