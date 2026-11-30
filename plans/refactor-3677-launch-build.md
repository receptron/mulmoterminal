# refactor: the package runs build/ under plain Node; tsx becomes a dev dependency (#3677, step 4 of 4)

## Goal

Finish #3677: the published package runs the compiled server and no longer depends on tsx at
runtime, and it ships no `server/` or `common/` TypeScript. A git checkout keeps running its
source through tsx, so a pull still needs no build to take effect (the user's choice).

## Change

- `bin/server-launch.js`: `serverLaunch(pkgDir, hasFile)` picks the tree. If `server/index.ts`
  exists, the source runs through tsx; otherwise `build/server/*.js` runs with no loader. Only a
  checkout has the source, because `files` leaves it out. The launcher uses it for the server and
  for the `init` / `google` subcommands, and `serverNodeArgs` takes the loader args instead of
  hard-coding tsx.
- `package.json`:
  - `files` ships `build/`, and from `server/` only what is read by location (`server/skills/`,
    `server/mcp/bridge.mjs`, `server/fix-pty-perms.js` for postinstall). `common/` and `plugins/` are
    dropped: the server reads the compiled copies in `build/`, and the UI's plugin code is bundled
    into `dist/`.
  - `prepack` also runs the server build.
  - `tsx` moves to devDependencies (same range; `yarn.lock` unchanged).
- Help sources: an npm install points `serverDir` / `commonDir` at `build/server` / `build/common`
  (comments kept, types gone); a checkout keeps the source. The help skill says so.

## Verification

- `yarn pack`, then `yarn add file:<tgz>` into an empty project. The installed package holds no
  `server/index.ts` and no `tsx`. Its launcher booted on a scratch HOME, and these all answered:
  the UI, the help (install `npm`, server dir `build/server`), blueprints, What's new, the
  retouchPhoto tool, the bundled skills, the library index worker, and the storage-measure worker.
  `init` and `google --help` ran from `build/server`.
- The checkout's launcher still runs the source (help reports install `git`, server dir `server`).
- The `package-smoke` CI job installs the `npm pack` tarball and drives the `/ws` PTY path.

## Left as is

`server/skills/faqEntries.ts` still ships inside `server/skills/`. It is a test-only parser that
predates this change. Moving it out of the skills directory is a separate change.

Done since in #3688: it now lives at `test/helpers/faqEntries.ts`, and the package no longer carries it.
