# fix: a save started while the next file is read (#4101)

Follow-up to #4096 (review round 12, F29 and F30).

## Problem

#4096 keeps the file being left on screen, with its banner, until the next file's read lands. A save
started from it in that window — Save, Cmd/Ctrl+S, Overwrite, or anything that saves first (Preview,
Canvas, insert selection) — could answer after the next file landed, where `save` dropped it by path,
or before, where its error stayed over the next file.

## Rule (stated as what is permitted)

A read may replace the buffer only while no save the reader asked for is out, and none has failed
since the read began. It is asked again after every wait, right before the buffer is replaced (a save
can start, and answer, while the departure's own write is out). A save that conflicted or failed
calls the read off, and its banner or error stays on the file it was about, which is still on screen.

- A save that lands lets the read continue, so the file the reader clicked still opens.
- A later save that lands does not undo an earlier one that failed: the read stays called off.
- A read that fails after an asked save failed does not replace that save's error.
- `save`'s answer is dropped only when its file is no longer on screen (closed, torn down). It no
  longer drops on a read merely STARTED meanwhile: no read replaces the buffer while a save is out.

`ctx.asked` holds the number of asked saves that failed and the one out (`saving` says whether one
is). Departure and close writes (`flush`) are not asked saves.

A first attempt called the read off as soon as a save started; that dropped the reader's click on
the next file even when the save went through.

Out of scope (agreed): races that need a second click inside one request's round trip and lose no
text are review notes, not blockers. Close still wins over a save started during its own departure
write (pre-existing; the backup holds the text).

## Tests that changed

Two tests pinned the old rule, "the next file lands and the save's answer is dropped":

- `outsideGrantRaces.spec.ts` "does not hand a save of the file being left …": the next file now
  waits for the save; the test releases the save before awaiting the open, and asserts the file
  being left is still shown in between.
- `filesPanePreviewSave.spec.ts`: a Preview save's conflict now keeps its file open with the banner,
  and Overwrite writes that file.
- `closedTabWhileLoading.spec.ts`: the conflict raised by a save asked for during the read now keeps
  the file being left on screen with its banner (the F29 case).

## New tests

`test/src/composables/openFileAskedSaves.spec.ts`: a save asked for during the read failing or
conflicting in either order against the read; a save already out when the next file is asked for
(opens once it lands, stays with the error when it fails); a conflict followed by a successful retry;
the read and the save both failing; a save started during the departure's own write, in either
order; no further write once an asked save failed. Pane (F30): Overwrite is disabled while a save
is held, and enabled after the 409.
