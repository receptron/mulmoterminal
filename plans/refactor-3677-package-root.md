# refactor: reach package files through one package-root resolver (#3677, step 2 of 4)

## Goal

#3677 compiles `server/`, `common/` and `bin/` into `build/` with the same layout (decided in the
issue). Code that finds the package's own files by climbing `..` from `import.meta` counts
directories from its own file, so the same module compiled one level deeper points one level off.
This step makes every such path independent of where the module sits, with no change when running
from source.

## Change

- `server/infra/fs/find-package-root.ts`: pure walk upward to the nearest directory whose
  `package.json` is named `mulmoterminal`; the reader is injected. Throws when none is found.
- `server/infra/fs/package-root.ts`: `PACKAGE_ROOT` from this module's own location, and
  `packagePath(...)`.
- Routed through it: blueprints, `docs/guide` (What's new), the help route's package dir,
  `plugins/`, the bundled skills, `server/mcp/bridge.mjs`, the update check's install root and
  `package.json`, and the UI's `dist/`. `mountAppRoutes` now takes `distDir` instead of a
  `clientDir` it climbed out of.

## Left as is

- `createRequire(import.meta.url)` for resolving installed packages (mermaid): node_modules lookup
  walks upward, so it works from either depth.
- The two workers' `new URL("./x-worker.ts", import.meta.url)`: siblings stay siblings when
  compiled. Their `.ts` name and `--import tsx` are the next step.

## Verification

- Behaviour preservation: each old expression, evaluated at its original file location, compared
  with the new `packagePath` value in a throwaway harness; every pair is identical.
- Guard: `test/server/packageRootPaths.spec.ts` walks the AST of every shipped source in `server/`,
  `common/` and `bin/` (`.ts`, `.js`, `.mjs`) and permits only depth-independent `import.meta`
  forms: `createRequire(import.meta.url)` unless called on the spot with `../`,
  `import.meta.resolve("<package>")`, and `new URL("./sibling", import.meta.url)`. Anything else is
  reported, including an alias such as `const m = import.meta`. Exempt: the resolver itself and the
  two CLI launchers (`bin/mulmoterminal.js`, `bin/stop.js`), which run from `bin/` and which the
  spec pins as imported by no shipped source. It also covers `findPackageRoot` in both directions,
  with fixtures made absolute through `path.resolve` so they hold on Windows.

## Carried to the next step

`bin/agent-install-guides.js` (imported by the server) loads `./agent-install-guides.json` through
`createRequire`. The guard permits that, but the build has to copy the JSON next to the compiled
module, since `tsc` emits only what it compiles.
