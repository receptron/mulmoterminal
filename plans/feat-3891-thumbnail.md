# The editVideo card makes a thumbnail (#3891, part 4)

## Goal

Under the publish text, a button has Claude Code write a catch line and mulmorecast burn it into a frame of the edited
video, as `<name>.edited.thumbnail.jpg`. The card shows the picture, the catch line and the path. Decided on #3891: the
thumbnail starts from its own button, and the face-detection packages are not added to MulmoTerminal.

## Approach

- mulmorecast 0.6.0 (receptron/mulmorecast#105, #109) takes `faces: "none"` on `makeThumbnailFor`, so no face package
  is needed. `server/backends/media/editVideoThumbnail.ts` calls it on the edited video, cancellable through `runUntil`.
- The thumbnail job is the publish text job (#3911) with another tool, so the job is now shared:
  - `plugins/editVideo/outputJobStatus.ts`: `OutputJobStatus<Done>` and its guard; the running state is `working`
    (it was `writing` for the publish text, which only this app's card and server read).
  - `server/backends/media/editVideoOutputJob.ts` (was `editVideoPublishTextJob.ts`): `createOutputJobs(tools)` with
    the same rules: blocked while the video renders or when its last render has no captions, `unavailable` naming the
    missing commands, one job per video, cancel by `AbortSignal`, `clips` recorded so the card can say it is stale.
  - `editVideoOutputRoutes.ts` mounts start / status / cancel for a job; `outputJobClient.ts` and `useOutputJob.ts`
    are the card's side; `outputJobMessage.ts` picks the status message key both cards use.
- `Thumbnail.vue` asks for a file grant of the picture each time a thumbnail is finished, so a remade picture at the
  same path is not shown from the cache.
- A render replaces the edited video and transcript the output jobs read, so `editVideoRenderGate.ts` makes the render
  route stop the video's output jobs and wait for them before it starts; while it waits it counts as rendering, so no
  output job starts in between. This race was already there for the publish text. Stop during the wait cancels the
  render before it begins (the video keeps its last render), unless another render is asked for before the wait ends,
  which then takes its place. The captions fix offers and takes nothing during the wait, as during a render: every
  route that reads the render state reads it through the gate.
- The new routes are local only, like the publish text's (remote route census updated).

## Not in this change

Fixing the catch line on the card (mulmorecast's `readCatchLineToFix` / `saveCatchLineFix`), as captions were fixed in
#3909. It is the next part.
