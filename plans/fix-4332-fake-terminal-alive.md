# The fake terminal of the specs is a process that exists (#4332)

`fakePty()` in `test/helpers/fakePtyEntry.ts` claimed process id 1. `isTerminalOpen` asks the system whether the
terminal's process is alive, and Windows has no process 1, so a spec that types through `typingOnHost` found no
terminal there and failed on Windows only.

- The fake carries `process.pid`: the test's own process, alive on every platform for as long as the test runs.
- `permissionPane.spec.ts` wrote that id down a second time, as the client its tmux reports. It now takes it from the fake.
- `isTerminalOpen` is not changed. It is right that a terminal whose process is gone takes nothing.
- Other specs have fakes of their own with id 1. They do not reach a check that the process is alive, so they stay.
