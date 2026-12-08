# fix: type-check each project in its own process (#3941)

## Problem

`npm publish` of 15.24.0 stopped in `prepack`: `vue-tsc -b` ran out of Node's default heap. CI had
been given `NODE_OPTIONS=--max-old-space-size=6144` for its typecheck and build steps, but a local
`yarn typecheck`, `yarn build` or `npm publish` had no such setting.

## Cause

`vue-tsc -b` checks the five projects the root `tsconfig.json` references in one process and keeps
the earlier projects' memory while it checks the later ones. Each project alone needs much less than
the run over all five, and plain `tsc` needs as much as `vue-tsc` on the projects it can check, so
this is the single process, not vue-tsc. Measure with `/usr/bin/time -l` around
`npx vue-tsc -b --force` and around `node scripts/typecheck.mjs --force`.

## Fix

- `scripts/typecheck.mjs` runs `vue-tsc -b <project>` for each referenced project, one process each,
  in order. Every project is checked even after one fails, as `-b` did, and the run fails if any did.
  Extra arguments go to every run.
- `scripts/typecheck-projects.mjs` (pure) reads the project list from the parsed root tsconfig, so
  adding a project there is still all it takes. It refuses a missing, empty or malformed list rather
  than checking nothing and passing.
- `typecheck`, `build` and `prepack` call the script.
- The heap settings on CI's typecheck and build steps (ubuntu and the Windows daily) are removed.
  `package-smoke`'s is kept: it runs on the macOS runner, whose smaller memory gives Node a smaller
  default heap.

## Tests

`test/scripts/typecheck-projects.spec.ts`: the list in both directions, the repo's five projects, and
that the three scripts call the per-project check rather than one `vue-tsc -b`.
