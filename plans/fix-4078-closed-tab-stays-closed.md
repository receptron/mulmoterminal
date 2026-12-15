# fix: a tab closed while its file is still being read stays closed (#4078 item 1)

## Problem

`useFilesTabs.open` changes the strip only after the file arrived. `close` on a tab that is not in
front edits the strip and nothing else, so a read already out for that tab still lands: the closed
tab comes back, and `openedInFront` puts it in the place of the tab that was in front.

## Change

- `close` records, per path, when its tab was last closed (a count of closes).
- `open` notes that count before its read. When the read lands for a path whose tab was closed
  after that, the strip is left alone and the strip's own front is put back on screen
  (`showFront`), or the pane is emptied when no tab is left.

The read itself is not cancelled: `useOpenFile` has no cancel that leaves the buffer intact, and
the read already saved the file being left, as any open does. The cost is one more read of the
front tab.

## Not here

The other three items of #4078 (a folder named `~` or `C:`, the host read after the wait, the test
gaps) are separate changes.

## Verified

`test/src/composables/useFilesTabs.spec.ts`, "a tab closed while its file is still being read":
two of its four tests fail on `origin/main` and all pass with the change.
