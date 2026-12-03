# perf: start git, gh and glab on a thread of their own (#3801, suggestion 3)

## Problem

Starting a process blocks the thread that asks for it until the OS has created it. On the reporter's
Windows machine under load that took 0.6-1.2 s per process, and the server started all of its git
processes on the main thread, the same thread that relays keystrokes to the pty. So input waited
behind the git-status polls while the server itself used almost no CPU.

## Change

- `server/git/run-tool-worker.ts`: a worker thread that runs `runTool` for the messages it receives
  and answers with the result. It says `ready` once it is up.
- `server/git/run-tool-off-loop.ts`: `runToolOffLoop`, the same contract as `runTool`, sending the run
  to that thread when it is enabled. An abort becomes a `cancel` message.
- `git()` (`worktrees.ts`) and `spawnCollect` (gh, glab) call `runToolOffLoop`. Every git, gh and
  glab call goes through one of the two.
- `server/index.ts` enables it at start. Nothing else does, so the specs that mock
  `node:child_process` keep running in-thread.
- `server/git/tool-worker-protocol.ts`: the message shapes and their guards; each side checks what
  crossed the thread.
- `workerExecArgv` moved from the library client to `server/infra/process/worker-exec-argv.ts`, now
  that two workers use it (unchanged, its spec moved with it).

## When the thread fails

- It never comes up (`ready` never arrives): the runs it was given were never read, so they run
  here, and every run after that does too. A warning goes to the server log once.
- It fails after coming up: a run may have been in progress, and a git command can write, so it is
  NOT repeated. It is answered `spawn-error` (no result came back), and the next run starts a fresh
  thread.

## Not covered

- Other process starts on the main thread: the heat watch's `ps`, tmux, the pty itself.

## Verification

- `test/server/git/run-tool-off-loop.spec.ts`:
  - a differential check over seeded generated children (exit codes, multibyte output, stderr,
    env, cwd, a missing binary, a NUL argument, output past the limit), each run both in-thread and
    on the thread, whole results compared;
  - real git in and out of a repository;
  - a concurrent burst;
  - the deadline, an abort mid-run, and an abort before the start;
  - a thread that never starts (runs here, and stays here);
  - a thread that dies during a run (spawn-error, and the run is not repeated).
- `test/server/git/tool-worker-protocol.spec.ts`: the guards, both directions.
- Mutations: always running here; ignoring a cancel; repeating runs after the thread was up; no
  fallback when it never starts; dropping `env` — each fails the spec.
- `scripts/measure-spawn-lag.ts`: starts bursts of `git status` both ways and prints how long the
  main thread was blocked. On a loaded Mac, the main-thread burst blocked the loop for the whole
  start of the burst, and the tool-thread burst did not. Run it on the slow machine to see the
  difference there.
- Started from the compiled `build/` under plain Node and from source under tsx: the thread comes up
  in both. A scratch server answered `/api/git-status` correctly with no warning in its log.
