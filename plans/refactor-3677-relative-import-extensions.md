# refactor: relative imports plain Node ESM can resolve (#3677, step 1)

## Goal

#3677 compiles the server to JS and drops `tsx` at runtime. Plain Node ESM does not add an
extension to a relative specifier, so `import { x } from "./foo"` that works under `tsx` fails with
`ERR_MODULE_NOT_FOUND` once compiled. This step removes those specifiers from the code that will be
compiled and stops new ones.

## Scope

- `server/` and `common/`, excluding `*.spec.ts` (never compiled or shipped).
- Every extensionless relative import there gets `.js`, matching the rest of both trees.
- `plugins/` is left for the step that converts its entry points (`definition.js` / `server.js`
  import `.ts` directly), since its fix depends on where the compiled output goes.

## Guard

`test/server/nodeEsmImportSpecifiers.spec.ts` scans the shipped sources with
`ts.preProcessFile` (static imports, re-exports, dynamic `import()`, side-effect imports) and
fails on a relative specifier not ending in `.js` / `.mjs` / `.cjs` / `.json`. A `.ts` specifier
also fails: the compiled tree has no `.ts` beside it. The rule is the pure function in
`test/helpers/extensionlessImports.ts`, covered both ways in the same spec.

## Not in this step

Choosing the compiler and output location, the file-position-relative paths, the two workers
(`library-worker.ts` / `storage-worker.ts` plus `workerExecArgv`), the plugin entry points, and
removing `tsx` from `dependencies`. The inventory is in the issue comment.
