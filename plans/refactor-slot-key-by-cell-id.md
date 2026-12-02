# refactor: a cell's terminal connection is filed under the cell's id (#3672, stage 2 of 3)

## Why

Stage 1 gave every cell an `id` made once and stored with the grid. This stage files the cell's
terminal connection under `cell-<id>` instead of `cell-<uid>`, where `uid` is the position the grid
assigns again on every read. A connection outlives the component that drew it, so a key that can
move to another cell hands that cell a terminal that is not its own.

## Change

- `src/components/cellSlotKey.ts` (pure): `cellSlotKey(id)`, `cellIdOfSlotKey`, and the two lookups
  between a cell's number and its key over the grid's cells (`slotKeyOfUid`, `uidOfSlotKey`).
- `TerminalCell` and `LauncherCell` take a `cellId` prop and file their terminal under it. Every
  other place that built `cell-<uid>` asks the grid for the cell's key: `TerminalGrid`, `GridView`
  (close, placing a new cell next to another, mark-unread, office's number check), the palette
  (`PaletteTerminals.currentSlotKey` replaces `current`, which only tests read), the grid jumps and
  the prompt source.
- Labels that showed a cell by its number (`codex #4`, `#3 · claude · ~/dir`) read it out of the key
  before. The key no longer holds it, so the grid registers a lookup (`src/composables/cellSlotNumbers.ts`)
  and the labels ask it.
- `markUnreadSlot` in `markUnreadKey.ts` turns the mark-unread aim into the slot the mark goes down,
  which also keeps `GridView.vue` under the file-length limit.

## Left for stage 3

The three guards that exist only because the key was positional still run, now mostly with nothing
to catch: the reconnect on a session mismatch in `attach` (and its comment, which still describes
positional keys), terminating the slot when a cell closes, and `freeCellNumbers`. Stage 3 removes
each with the spec that pins it.

## Tests

- `test/src/components/cellSlotKey.spec.ts`: both directions, keys that are not a cell's, and a
  cell keeping its key through a read that numbers it again.
- `test/src/composables/cellSlotNumbers.spec.ts`: no grid, a grid, and an earlier grid's withdrawal.
- `test/src/components/markUnreadKey.spec.ts`: the slot, a closed socket, a cell no longer there.
- Specs asserting keys now derive them from the cell's id. `terminalCellRestart.spec.ts` uses an id
  unlike the cell's number and checks the number-based key answers nothing, so keying a cell by its
  number again fails it.
- Real app: a Shell cell, a marker typed, the page reloaded: the cell keeps its id and session, no
  new tmux session starts, and the terminal shows the marker.

## Stage 3, as done

- **`freeCellNumbers` is removed**, with `pastTakenUids`, `UidTaken` and the `taken` argument of the
  office placements (`enterOffice`, `newOfficeChat`, `openOfficeChat`, `bindOfficeGrid`,
  `useOfficeCell`). After stage 2 the grid's `taken(uid)` was `liveSlot(slotKeyOfUid(cells, uid))`,
  and it was only ever asked about `nextUid`, which no cell holds, so it always answered false. That
  rests on one invariant, now pinned with generated inputs: every cell's number is below `nextUid`
  across inserts, closes, office chats, sessions and re-reads (`test/src/components/gridNextUid.spec.ts`;
  breaking `nextUid` in the re-read or in an insert fails it).
- **The other two guards stay**, with their comments rewritten to the reason that is still true:
  - terminating the slot when a cell closes: without it the closed cell's socket stays open and its
    PTY reads as attached forever (never reaped, refused for resume). That has nothing to do with
    the key;
  - the reconnect on a session mismatch in `attach`: a new cell can no longer meet another cell's
    slot (a restored or offered cell gets a new id, so a new slot), but the same cell can remount
    asking for a session its live slot is not running, and reconnecting is the right answer to that
    whatever caused it. Not proved unreachable, so not removed.
