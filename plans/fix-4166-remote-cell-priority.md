# fix #4166: priority sort ranks a remote cell by this machine's priority

## Problem

The grid's "priority" order, and any custom grid order with a priority key, ranks a cell by its
directory's `orderPriority`. The priorities are loaded for this machine's directories
(`useGridOrder.ts`, from local cells), but `orderCells` (`gridTabs.ts`) looked every cell up by its
bare cwd. A remote cell's cwd is a path on its host, so a priority set here for the same path
became its rank.

## Fix

`orderCells` hands the comparator `onThisMachine(c.remoteHost, c.cwd)`: a remote cell's directory is
unknown here, so it ranks as unset — the rule the roster row uses for phase and colour (#4164).
`visibleOrdered` goes through `orderCells`, and the priority key is the only one reading `cwd`.

## Verified

- For grids with no remote cell the order is unchanged: the old `orderCells`, copied into a
  throwaway harness, was run beside the new one over generated grids (cells with no host or an empty
  one, mixed directories, priorities and launch cells), and every result matched.
- What stays as a test (`gridTabs.spec.ts`): a remote cell sorts exactly where the same cell with no
  directory would, over generated grids mixing local and remote cells; plus the reported case and an
  empty host still ranking by its directory. Reverting the fix turns both remote cases red.
