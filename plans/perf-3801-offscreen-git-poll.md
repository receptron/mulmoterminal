# perf: no git-status reads from a cell whose header draws no git chip (#3801, suggestion 1)

## Problem

Enlarging a cell (the cockpit roster or the filmstrip) turns every other cell into a thumbnail. A
thumbnail's header is `CockpitHeader`, which has no git chip, yet each of those cells kept asking
`/api/git-status` every 10 s. Every read is a git process on the server, which is what #3801 is
about on a loaded Windows machine.

## Change

- `useGitStatus(cwd, hidden)` takes an optional `hidden` ref. While it is true:
  - the mount read and the poll tick send nothing;
  - a forced `refresh()` (a turn ended) sends nothing but is remembered.
- When `hidden` turns false, one read is sent, forced if a refresh was asked for meanwhile, so a
  turn that ended while the cell was a thumbnail still shows its changes.
- Two places draw the chip, and both pass the condition that already hides it:
  - `TerminalCell` (agent session cells) passes `filmstrip` (`isThumbnail`: some other cell is
    enlarged), the condition that swaps its header for `CockpitHeader`.
  - `Terminal.vue` draws the chip in its own header for launcher (shell) and command cells, and
    passes `hideHeader`, which a thumbnail sets and which removes that header.
- A cwd change still reads while hidden (rare, and keeps the next view right).

## Not covered

- Cells under a deactivated grid (another top tab open) still poll while the browser tab is visible.
- The single view never hides its header, so it polls as before.

## Verification

- `test/src/composables/useGitStatus.spec.ts`: no read while hidden; one on coming back; ticking
  stops when hidden; a refresh while hidden becomes a forced read on return, once; a refresh while
  shown reads at once.
- Mutations: removing the tick guard, dropping the held forced flag, and not reading on return
  each fail the spec.
- Real app (scratch server, two shell cells in two repos, requests counted in the browser over
  31 s): tiled, both repos were read; with one cell enlarged, only the enlarged one was; restoring
  read the other at once. The first run showed both still read while enlarged, which is how the
  `Terminal.vue` path (shell cells) was found. Agent cells (`TerminalCell`) were not driven: no agent
  can be started under a scratch HOME, so that path rests on the unit spec.
