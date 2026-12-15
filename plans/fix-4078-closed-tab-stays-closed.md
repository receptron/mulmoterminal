# fix: a tab closed while its file is still being read stays closed (#4078 item 1)

## Problem

`useFilesTabs.open` changes the strip only after the file arrived. `close` on a tab that is not in
front edited the strip and nothing else, so a read already out for that tab still landed: the
closed tab came back, and `openedInFront` put it in the place of the tab that was in front.

## Change

The strip now owns a real cancellation:

- `useOpenFile` keeps the one open the user asked for that has not landed (`opening`), and exposes
  `cancelOpen(path)`. A cancelled open neither adopts its file nor publishes a failure, and the
  view it cleared for the file being left (Preview, preview scroll, error, conflict banner,
  dir-config report) is put back.
- `useFilesTabs.close` on a tab that is not in front calls `file.cancelOpen(path)` before editing
  the strip. An open of any other path is left alone; a later open of the same path is a new open
  and lands.

The first version of this change let the read land and then re-showed the front tab; review found
that recovery could fail, be overtaken by another open, or lose the front tab's view, so it was
replaced by the cancellation above.

## Not here

The other three items of #4078.

## Verified

- `test/src/composables/cancelOpen.spec.ts` drives the real loader: a cancelled open leaves the file
  and its Preview on screen, reports no failure, does not touch another path's open, and lets a
  later open of the same path land.
- `test/src/composables/useFilesTabs.spec.ts`, "a tab closed while its file is still being read":
  the fake loader models one pending open per request, as the real one does.
- Mutations, each turning at least one of those tests red: a cancel that does nothing, a cancel
  that does not restore the view, a cancelled open that still reports its failure, a tab close
  that does not cancel, a cancel that matches any path.
