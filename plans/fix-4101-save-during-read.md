# fix: a save started while the next file is read (#4101)

Follow-up to #4096 (review round 12, F29 and F30).

## Problem

#4096 keeps the file being left on screen, with its banner, until the next file's read lands. A save
started from it in that window — Save, Cmd/Ctrl+S, Overwrite, or anything that saves first (Preview,
Canvas, insert selection) — could answer after the next file landed, where `save` dropped it by path,
or before, where its error stayed over the next file.

## Rule (stated as what is permitted)

A read may replace the buffer only once every save the reader asked for since that read started has
answered, and only if it landed. A save that conflicted or failed calls the read off, and its banner
or error stays on the file it was about, which is still on screen.

- A save that lands lets the read continue, so the file the reader clicked still opens.
- A save started BEFORE the read is not waited on: the file asked for after it is the reader's latest
  choice, and leaving still saves or backs up the buffer.
- Saves run one at a time (`saving`), so the latest one is the only one that can be out.

`ctx.asked` holds the count of asked saves and the latest one's outcome. Departure and close writes
(`flush`) are not asked saves and are not counted.

This replaced a first attempt that called the read off as soon as a save started; that silently
dropped the reader's click on the next file even when the save went through.

## Tests that changed

Two tests pinned the old rule, "the next file lands and the save's answer is dropped":

- `outsideGrantRaces.spec.ts` "does not hand a save of the file being left …": the next file now
  waits for the save; the test releases the save before awaiting the open, and asserts the file
  being left is still shown in between.
- `closedTabWhileLoading.spec.ts`: the conflict raised by a save asked for during the read now keeps
  the file being left on screen with its banner (the F29 case).

## New tests

- composable: banner up, next file's read held, Overwrite with the write answering 500 or 409, in
  either order relative to the read. The file stays, with the error or banner.
- composable: a file asked for after a save started still opens, whether that save lands or fails.
- pane (F30): Overwrite is disabled while a save is held, and enabled after the 409.
