# fix: a launch over another screen keeps what was being typed there (#4325)

Since #4320 every launch over another screen brings the grid to the front, and a form open on that screen is lost with it.

## Decision

- The screen stays once anything was entered in it since it was opened, or an embedded page in it had the keyboard. A note says
  that the terminal opened in the grid behind it.
- The screen is judged, not its fields: a plugin's view replaces its inputs, an embedded page reports nothing, and a saved value
  looks like an unsaved one. So it is sometimes too careful, after a search or a saved form. Then the note shows where the
  terminal is, and nothing is lost.
- A screen that is only hidden when it is closed (Skills, the Library, ...) is no exception: it can still drop an edit when it is
  opened again. Coming back to it, it stays too.
- What is remembered is the outermost element of the screen, beside the grid in `App.vue`: it goes with the screen, or is hidden
  with it. A field in it can go while the screen and what is in it stay.
- What is typed in the grid, the launch panel, the palette or a terminal does not count, nor a reply on the GitHub board, which
  is kept (`boardReplyState.ts`). A change made only by pressing buttons does not count either.
- A launch that waited while something was entered stays behind as before, and now says so with the same note.

## Where

- `src/composables/leavingScreen.ts` holds the rule, `launchedBehind.ts` the note, shown by `LaunchedBehindNotice.vue`.
- Entered is an `input` event, or a character typed in a field: a date sends no `input` until it is whole.
- The editor of a file takes Enter, Delete and a paste itself, with no `input` event, so `useOpenFile.ts` tells of its edits.
- `showOverScreenInFront` in `useLaunchPlacement.ts` asks it: every launch of the panel, a script, and "new terminal beside this
  one" go through there. Going to a terminal that is already open does not ask.
