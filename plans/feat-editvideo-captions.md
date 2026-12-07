# editVideo: captions and topic labels after the card's render (#3891, part 1)

## Decisions (on #3891)

- Captions and topic labels run on their own; the thumbnail and the publish text each have a button (later parts).
- The only text model is Claude Code (`claude -p`, mulmorecast's built-in). Without `claude`, the video still
  renders and the card says captions need it. No provider setting.
- mulmorecast 0.3.0 makes captions from the **edited** video's transcript and burns them into a copy in the same
  call. Captions therefore follow the card's render, not the cut: when a render from the card finishes, captions
  and topic labels are made for it. Fixing their words on the card is part 2.

## How

- mulmorecast is upgraded to 0.3.0.
- After the render writes `<name>.edited.mp4`, the source transcript (`<name>.transcript.json`) is moved onto
  the edited video's clock and written as `<name>.edited.transcript.json`. The rule is mulmorecast's
  `remapTranscript`: a word is kept when its middle was kept, its edges are clamped to the kept piece, and a
  segment's text is rebuilt from its kept words. mulmorecast does not export that function
  (receptron/mulmorecast#101), so a copy lives here. It was run beside mulmorecast's own over generated input
  (identical results) in a scratch harness; the repo's lint refuses importing the package's internal file, so the
  spec keeps the property instead: the kept words are exactly those whose middle lies in a kept range, in order,
  inside the edited duration. The copy goes once #101 exports the function.
- `makeCaptionsFor({ inputPath: <name>.edited.mp4 })` then writes `<name>.edited.srt`, `<name>.edited.captions.json`
  and `<name>.edited.captioned.mp4`, with mulmorecast's built-in toolkit run through a runner that a cancel stops
  (including `claude`, whose prompt goes to stdin).
- The captions are an outcome of the render, not a separate job. The edited video is already written when they
  start, so a render whose captions fail, are cancelled, lack `claude`, or have no transcript is still **done**,
  and the card says what happened to the captions. The caption files beside the edited video (its transcript, srt
  and captioned mp4; `captions.json` stays since part 2, see `feat-editvideo-captions-fix.md`) are removed before the step and again when it fails or is cancelled, so none is
  ever of another edit or half made.
- While rendering, the status says which step runs: the video, then the captions.

## Not in this part

- Fixing caption, telop and topic wording on the card (`readCaptionsToFix` / `saveCaptionsFix`), then burning again.
- The card's own text items (`TimedText`) are not burned in; mulmorecast's captions are.
- Thumbnail and publish text buttons.
