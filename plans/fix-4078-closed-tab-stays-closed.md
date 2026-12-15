# fix: a tab closed while its file is still being read stays closed (#4078 item 1)

## Problem

`useFilesTabs.open` changes the strip only after the file arrived. `close` on a tab that is not in
front edited the strip and nothing else, so a read already out for that tab still landed: the
closed tab came back, and `openedInFront` put it in the place of the tab that was in front.

## Change

Each open the strip starts carries its own `wanted` predicate, and closing a tab turns it false for
every open of that path still on its way (`openTickets` in `useFilesTabs.ts`).

`useOpenFile.load` takes that predicate and asks it at three points: after the departure save,
before adopting (with no await between the last check and `adopt()`, so a close during a departure
save is honoured), and before reporting a failure. A read that is no longer wanted leaves the pane
as a failed read leaves it. When the file being left was typed into while the read was out,
`editsKept` saves it before adopting; that save (`flush(ctx, true)`) leaves `dirty` and the conflict
as they are when it only reached the backup, so a read called off afterwards leaves the buffer
unsaved, and the read that lands clears `dirty` through its adopt as every adopt does. A real save
still clears it, and a read that lands clears the conflict right after adopting, since one raised on the
file being left during the read is not the new file's. (Round 3 restored the mark after the fact instead; round 4 showed that could mark a
saved buffer dirty and miss a later edit, so it was replaced.) Nothing is shared
between opens, so a later click (on the same tab or another) cannot carry off an earlier open's
cancellation, and the strip records nothing for an open whose tab was closed, even when the same
path is on screen again through a reopen.

## History in review

Round 1 let the read land and re-showed the front tab; round 2 used a single shared "pending open"
slot in `useOpenFile` plus a view restore. Both were found wrong by Codex (recovery could fail or be
overtaken; the shared slot was overwritten by a click on the front tab; the restore overwrote newer
state). This version has neither.

## Not here

- The other three items of #4078.
- Pre-existing behaviour that a cancelled read shares with a failed one — the leaving view cleared
  when the read starts, a backup-only departure save marking the buffer clean, `showFront` treating
  an overtaken read as a missing file, tree rename/trash bypassing `close`: #4085.

## Verified (round 3 additions: banked-only save then close; close during the first departure save
reads nothing; close before the answer saves nothing; a reopen landing first keeps its record)

- `test/src/composables/closedTabWhileLoading.spec.ts` (real loader under the real strip): the closed
  tab stays closed; also after a click on the front tab; also when closed during the departure save;
  a failed read after the close reports nothing; a reopen lands; an unrelated close does not cancel.
  Three of these fail on `origin/main`.
- `test/src/composables/useFilesTabs.spec.ts`: the fake loader honours `wanted`.
- Round 4: a Save before the close keeps the buffer clean; a later edit stays unsaved when a Save
  lands before a banked departure save; a media file that lands after a banked departure shows clean.
- Mutations, each turning a test red: closing does not cancel; a close cancels every path; no
  check before adopting; only the last check removed; a cancelled read still reports its failure;
  the banked departure save clearing `dirty` (the round 3 version of the fix fails two tests too); no check after the first departure save; no check before
  `editsKept`; the strip ignoring a closed open.
