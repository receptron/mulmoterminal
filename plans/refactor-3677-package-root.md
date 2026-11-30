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
- Guard: `test/server/packageRootPaths.spec.ts` permits only `createRequire(import.meta.url)` and
  a sibling `new URL("./x", import.meta.url)` in shipped sources (outside the resolver itself) and
  reports any other `import.meta` use. It covers `findPackageRoot` in both directions, with
  fixtures made absolute through `path.resolve` so they hold on Windows.
