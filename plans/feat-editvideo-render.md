# editVideo: render the edit from the card (#3893)

Today the card ends with **Send this edit to the agent**, and the agent writes the ffmpeg command. A card
with no agent behind it cannot finish. This adds a **Render** button that writes the edited video itself.

## What mulmorecast 0.2.1 can render, and the decision

- `makeEditedVideo` plans its own cuts (silence, filler words, hand cuts from `<name>.edits.json`); it does
  not take a list of clips, so the card's edit would not be what came out.
- `planEdit` + `renderPlan` render kept ranges with ffmpeg's `select`: the output is always in source order,
  at normal speed, each frame at most once.
- So the card renders an edit only when its clips are **in source order, without overlap, at normal speed**.
  The automatic edit always is. Any other edit (a speed, a clip moved, a part played twice) keeps the button
  off with the reason, and **Send this edit to the agent** stays for it. Decided on #3893.
- Speed, order and repeats are asked for upstream (receptron/mulmorecast#100); the text over the video comes
  later too (receptron/mulmorecast#96).

## How the card's clips become a mulmorecast render

- The parts of the source outside the clips become hand cuts, and silence cutting is turned off
  (`minCut_s` set past any length). `planEdit` then keeps exactly the clips, on the video's frame grid, and
  `renderPlan` renders them, audio loudness-normalised as mulmorecast does.
- `planEdit` needs an audio track; a video without one fails with mulmorecast's message.

## Server

- `POST /api/plugin/editVideo/render` `{ videoPath, clips }` starts a render; `GET …/render?videoPath=` reads
  its status; `POST …/render/cancel` `{ videoPath }` stops it.
- The clips are checked again on the server with the same rule as the card.
- One render per video at a time. The result is `<name>.edited.mp4` beside the source
  (`buildOutputPaths`, as mulmorecast's `video` command names it). ffmpeg writes a partial file beside it,
  moved over the result only when the render succeeds, and removed when it fails or is cancelled.
- Cancel stops the ffmpeg render pass. The analysis pass before it cannot be stopped; a cancel during it
  takes effect when it ends. A render that wrote its file is reported done even when a cancel arrived too
  late to stop it, since the file is there.
- Never forwarded to a remote host, like the other editVideo routes.

## Card

- A **Render** button beside **Send**. Off, with the reason as its title, when the edit cannot be rendered
  or the video has not loaded.
- A line under the toolbar while rendering (with **Cancel**), and when done: the result's path with a copy
  button. When the clips change after a render, the line says the file is of an earlier edit.
- The status is asked again when the card opens, so a render started before is found.

## Pure parts

- `renderable.ts`: whether clips can be rendered, as ranges or the reason, and the cuts outside them.
- `renderStatus.ts`: routes, the wire shapes and their guards.
- `editVideoRenderJob.ts`: the job's states, with the render injected.
