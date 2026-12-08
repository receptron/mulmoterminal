# Fix the thumbnail's catch line on the card (#3891, after part 4)

## Goal

Under a finished thumbnail, the card shows its catch line in a box to fix. Saving the fix draws the same frame again
with the fixed line, without asking Claude Code, and the fix lands in `<name>.edited.thumbnail.json` through
mulmorecast's `saveCatchLineFix`, so mulmorecast's own runs keep it too.

## Decisions

- **The fix rides on the thumbnail start, not on a route of its own.** `POST /api/plugin/editVideo/thumbnail` takes
  `catchLine: { madeFrom, catchLine }` or `regenerate: true` beside `videoPath` (`ThumbnailAsked`, read by
  `thumbnailAskedOf`; both at once, or a shape it cannot read, is a 400). The save then runs inside the thumbnail job,
  before mulmorecast draws: nothing can come between the save and the drawing, a render stops it through the render
  gate as it stops any thumbnail run, and a second start meanwhile gets the running status. A separate fix route would
  have needed its own lock against both.
- The shared output job takes an optional `Asked` (`OutputJobTools<Done, Asked>`, `OutputJobs<Done, Asked>`,
  `mountOutputJobRoutes(…, asked?)`, `outputJobClient<Done, Asked>`, `useOutputJob<Done, Asked>`). The publish text
  takes nothing, as before.
- **Make it again asks Claude Code for a new line** (`regenerate: true`). Without it mulmorecast would reuse a fixed
  line, so the button would only redraw. The first **Make a thumbnail** asks nothing, so a line fixed by mulmorecast's
  `review` is used.
- `ThumbnailMade` carries `madeFrom` and `maxChars`, read with `readCatchLineToFix` after the drawing, so the card
  needs no read route. A refused save (`stale`, over the limit) ends the run as `failed` with mulmorecast's message.
- The card counts the line by character and collapses runs of spaces, as mulmorecast does, and offers the save only
  for a line that differs, is not blank and fits. No `maxlength`: it counts UTF-16 units.
- Drawing a fixed line does not need `claude`: `missingCommands` takes what is asked, and leaves `claude` out for a
  `catchLine` start.
- While the card's own fixed-line run works, it says it is drawing the fixed line, not that Claude Code is writing.
- `targetOf` moved from the captions fix to `editVideoTextFixTarget.ts`, shared by both.

## Not in this change

A fix that outlives a server restart on the card: the status is in memory, so after a restart the card offers the
fix once a thumbnail is made again.
