# fix: type-check each project in its own vue-tsc run (#3941)

## Problem

`npm publish` of 15.24.0 stopped in `prepack`: `vue-tsc -b` ran out of Node's default heap. CI had
been given `NODE_OPTIONS=--max-old-space-size=6144` for its typecheck and build steps, but a local
`yarn typecheck`, `yarn build` or `npm publish` had no such setting.

## Cause

One `vue-tsc -b` checks the five projects the root `tsconfig.json` references in one process and
keeps the earlier projects' memory while it checks the later ones. Each project alone needs much
less, and plain `tsc` needs as much as `vue-tsc` on the projects it can check, so this is the single
process, not vue-tsc. Measure with `/usr/bin/time -l` around `npx vue-tsc -b --force` and around one
`npx vue-tsc -b tsconfig.<project>.json --force`.

## Fix

- `typecheck` is five `vue-tsc -b tsconfig.<project>.json` runs joined with `&&`. `build` and
  `prepack` run `npm run typecheck` first, not `yarn typecheck`: `npm pack` and `npm publish` run
  `prepack`, and npm is there wherever node is, yarn not always.
- The heap settings on CI's typecheck and build steps (ubuntu and the Windows daily) are removed.
  `package-smoke`'s is kept, on every platform that job runs on: it was added for its macOS leg, whose
  smaller memory gives Node a smaller default heap, and whether any leg can now do without it was not
  measured.

## What differs from one `vue-tsc -b`

- The run stops at the first project with errors; the later projects are not checked in that run.
- Arguments after `yarn typecheck` reach only the last run.
- The project list is written twice, in `tsconfig.json` and in the script.
  `test/scripts/typecheck-projects.spec.ts` fails when the two differ.

## Not chosen

- A script that reads the list from `tsconfig.json`: one list, but a new file to maintain.
- `node --max-old-space-size=6144` in the scripts: no change in behaviour, but the peak stays where it
  was and the number has to be raised as the projects grow.
