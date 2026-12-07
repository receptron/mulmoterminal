# editVideo: fix the captions' words on the card, then burn them again (#3891, part 2)

## What part 1 left

A render from the card makes captions, telops and topic labels with Claude Code and burns them into
`<name>.edited.captioned.mp4`. Their words can only be fixed by hand in `<name>.edited.captions.json`.

## Decisions

- The card lists the words once a render with captions is done and still matches the card's edit: each caption
  with its time, each telop, each topic label. Only the words change; times stay mulmorecast's.
- **Save and burn again** saves through mulmorecast's `saveCaptionsFix` (the same side file `review` writes, so a
  CLI run reads the fix too), then burns the copy again. Burning again calls no model: mulmorecast reuses saved
  words whose transcript, rules and hand telops are unchanged. It runs as the card's render job (step `captions`),
  so it shows, polls and cancels like a render.
- A render of the same edit keeps the hand fixes. Part 1 removed `captions.json` before every caption run; that
  file now stays, and mulmorecast decides from what it was made from: reused when unchanged, set aside (kept
  beside it) and worded again when not. The other caption outputs (the edited transcript, the srt, the captioned
  mp4) are still removed before each run and after a failed one.
- A save mulmorecast refuses says why: the captions were made again since the card read them (`stale`), a render
  holds the file (`rendering`), the file is gone (`missing`), or the fix does not match it (`malformed`).

## How

- Routes (beside the render routes): `GET /api/plugin/editVideo/captions?videoPath=` answers the words to fix of
  the source video's edited copy (`readCaptionsToFix`), or none. `POST` with `{ videoPath, madeFrom, cues, telops,
  topics }` saves (`saveCaptionsFix`) and starts the burn on the render job; the answer is the render status.
- The render job gains `recaption(videoPath)`: only from a `done` render whose captions are done; status goes to
  rendering (step `captions`, the same clips), then done with the new captions outcome. A cancel keeps the
  video and reports the captions cancelled, as in part 1.
- The card: a captions list under the render note (`CaptionWords.vue`), loaded when a done render's captions are
  done and not stale; the button is off while nothing changed or a render runs.

## Not in this part

- Changing caption times, splitting or joining captions.
- The thumbnail and publish-text buttons (parts 3 and 4).
