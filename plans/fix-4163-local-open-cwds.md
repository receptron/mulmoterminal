# fix #4163: a remote cell's directory tints a local launch chip

## Problem

The launch panel tints a preset chip as running when a cell already runs in that directory. The
list (`openCwds` in `GridView.vue`) was built from every launched cell, remote ones included. A
remote cell's cwd is a path on its host, while the chips are this machine's directories, so a
shared path layout made a local chip look in use with nothing running here. `openSessionIds`
beside it was narrowed to local cells in #4160; this list was not.

## Fix

`localOpenCwds(cells)` in `localSessionCell.ts`, beside `localSessionIds`: the cwd of every
launched cell on this machine, in order. `openCwds` is that.

Scope: the other places that collect cell directories already read `localCells`, or are the
roster cleanup's in-use set, where an extra key only keeps an entry, never adds one.

## Tests

- `localSessionCell.spec.ts`: each case in both directions, order and repeats kept, and a
  generated comparison with the filter it replaced on grids with no remote cell.
- `GridView.spec.ts`: a remote cell's directory is not in the list the grid hands on. It fails on
  `main`.
