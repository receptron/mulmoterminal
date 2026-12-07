# feat: the card renders every edit it can show (#3893)

#3903 and #3908 rendered an edit only when its clips were in source order at normal speed: mulmorecast's
`planEdit` + `renderPlan` render kept ranges with `select`. receptron/mulmorecast#100 added `renderSegments`
(0.4.0), which renders `{ start_s, end_s, speed }[]` in the order given, repeats and speed included, with no
silence analysis, and renders a video with no audio track. Decided on #3893 (2026-12-07): every edit renders
here; captions are made only for an edit that keeps the source's clock.

## What changes

- **`plugins/editVideo/renderable.ts`** (pure) becomes `renderableSegments(clips)`: the clips as segments in
  play order, a clip that starts where the one before ended at the same speed joined into it (a split the user
  made is not a cut, so it gets no fade at the join). Only an empty edit is refused. `followsSource(segments)`
  says whether the render keeps the source's clock: every segment at normal speed, each starting at or after
  the one before ends.
- **Server**: `renderVideo` calls `renderSegments` with the cancel signal, into the partial file beside the
  result; the text pass and the rename are as before. The kept frame ranges for captions are the planned
  segments' source ranges.
- **Captions**: only when `followsSource`. Otherwise the outcome is `{ state: "retimed" }`, and the card says
  the edit plays parts faster, slower, moved or twice, so the transcript cannot be moved onto it. Caption files
  of the replaced video are removed either way (already done before the rename).
- **UI**: the render button is off only for an empty edit; the `speed` / `order` reasons and their wording go.
- Docs (features, feature list, en/ja) and the agent's tool message: every edit renders, a silent video too;
  captions only for an edit in source order at normal speed.

## Not changed

- `server/backends/media/editedTranscript.ts` stays a copy of mulmorecast's rule. 0.4.0 exports
  `remapTranscript` (#102); switching to it is its own change.
- Captions for a retimed edit: a follow-up (the transcript would be split per segment and scaled by speed).
