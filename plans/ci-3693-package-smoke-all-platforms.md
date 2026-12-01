# ci: run package-smoke on macOS and Windows (#3693)

## Goal

Since #3686 the published package runs `build/` under plain Node. Only `package-smoke` installs the
packed tarball and boots it, and it ran on Linux alone, so a macOS or Windows install was checked by
nothing — the test matrix runs the source through tsx and says nothing about an install.

## Change

- `package-smoke` becomes a matrix over ubuntu, macOS and Windows (`fail-fast: false`), all steps in bash.
- Portable pieces: the Claude CLI stub gets a `claude.cmd` beside the bash script (Windows resolves
  commands through PATHEXT); work happens under `$RUNNER_TEMP`; the tarball is handed to npm as a native
  path; the node-pty `spawn-helper` check uses the running platform's prebuilds directory.
- New assertions on every platform: the install has `build/server/index.js`, no `server/index.ts`
  (which would make the launcher run the source), and no `tsx`.
- The wait for `/` grows, since a Windows runner boots slower.

## Verification

CI is the verification: the job cannot be run for Windows locally. Each leg must pack, install, pass
the three assertions, serve `/`, and spawn a PTY over `/ws`.

## Follow-up: the macOS leg ran out of heap

Its first run failed before booting anything: `npm pack` runs the full build, and `vue-tsc` hit V8's
heap limit on the macOS runner (exit 134), whose smaller memory gives Node a smaller default heap.
The pack step now sets `NODE_OPTIONS=--max-old-space-size=6144`. The macOS test jobs never build,
which is why only this job showed it.
