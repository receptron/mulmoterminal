# feat: editVideo — a video timeline card that plays the edit (part 1 of #3716)

## Goal

The first of #3716's three parts: the document of a video edit (the clips kept, in order, and timed text
over them), a card whose player plays that edit — skipping what is cut, at each clip's speed, with the
text drawn over the picture — the agent's tool, and the `mulmoterminal-video-edit` skill showing its plan
as this card before it renders. Trimming, splitting and reordering on the timeline are part 2; editing the
timed text on the card is part 3.

## Shape

A local plugin, `plugins/editVideo/`, laid out as `composeLayers` is:

| File | Role |
|---|---|
| `edit.ts` (pure) | the document: a video path, clips `{ start, end, speed }` in source seconds and play order, timed text `{ text, start, end, position }` in output seconds; the reader that clamps, fills and drops (and says what it dropped); the stored-card guard |
| `timeline.ts` (pure) | the edit's length, an output time to (clip, source time) and back, the text on screen at an output time, and the player's next step when the source passes a clip's end |
| `videoPath.ts` (pure) | the path check: absolute or `~/`, a video type the card can play (MP4, WebM, MOV), bounded length |
| `videoSource.ts` | the video's URL through the one-file grant, as `retouchPhoto` loads a photo |
| `execute.ts`, `toolDefinition.ts`, `index.ts`, `server.js`, `definition.js`, `identity.ts`, `editData.ts` | the tool, as the other plugins |
| `View.vue`, i18n, `style.css` | the player: play / pause, a slider over the edit's time, the text over the picture, and the clips and text listed |

## Decisions

- **Tool name `editVideo`**, one card per `videoPath` (as `retouchPhoto` keys a card by its photo).
- **Times**: a clip's `start` / `end` are seconds in the source; a text's `start` / `end` are seconds on the
  edited timeline, so a text stays with what the viewer sees, whatever was cut before it. Overlapping clips
  are allowed: they are played in the order given.
- **Limits**: 200 clips, 200 texts, 500 characters a text, times 0..86400 s, speed 0.25..4 (default 1),
  position top / middle / bottom (default bottom). Out of range is clamped; a clip or text whose end is not
  after its start, or a text with no words, is dropped and named in the result's message.
- **A call that cannot show a card is narrate-only**: a path that is not an absolute video path, or no
  usable clip (the card has nothing to play; the agent knows the video's length from ffprobe, so the whole
  video is one clip `0..duration`).
- **The player follows the clip, not the source time**: overlapping or reordered clips make a source time
  ambiguous, so the card keeps the index of the clip playing, and when the source passes that clip's end
  (on `timeupdate` and every animation frame) seeks to the next clip's start and sets its speed. The source
  ending early counts as the clip ending.
- **Timed text is HTML over the video**, escaped by Vue, so what the card shows is what the ASS file the
  skill writes will draw at the same output times.
- **The card writes nothing and runs nothing**: rendering stays with the agent and ffmpeg. No `viewState` and
  no hand-back yet — they arrive with the editing in part 2. (Later changed: the card renders an edit in source
  order at normal speed itself, #3893, [`feat-editvideo-render.md`](feat-editvideo-render.md).)
