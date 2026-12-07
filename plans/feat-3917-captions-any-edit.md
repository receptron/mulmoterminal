# feat: captions for every edit the card renders (#3917)

#3910 rendered every edit the card plays, but made captions only for one that keeps the source's clock (every clip in
source order at normal speed); any other edit ended with the captions outcome `retimed`. mulmorecast 0.5.0 (#107)
added `remapTranscriptToSegments(transcript, segments, frameRate)`, which moves the source transcript onto the clock of
a `renderSegments` render: segments in play order, a repeated part said twice, each word timed by the frames the render
made of it. Decided on #3917 (2026-12-07): the remap lives in mulmorecast, and captions are made at every speed the card
allows.

## What changes

- **`mulmorecast` ^0.5.0.**
- **Server** (`server/backends/media/editVideoCaptions.ts`): `RenderedEdit` carries the planned segments the render
  returned instead of their source frame ranges, and the edited transcript is
  `remapTranscriptToSegments(transcript, edit.segments, edit.frameRate)`. For segments in source order the words and
  text are what `remapTranscript` gave (pinned in mulmorecast), so an edit that captioned before captions the same.
- **Render** (`server/backends/media/editVideoRender.ts`): every render goes on to captions; the `retimed` branch goes.
- **`retimed` goes**: the outcome, its guard case, the card's note and its wording in five languages, and
  `followsSource` (nothing else asks it). The status lives in the server's memory and on the wire only, so nothing on
  disk holds the old value.
- Caption-word fixes (#3909) and the publish text (#3911) already follow a render with captions done, so they reach
  these edits with no change of their own.
- Docs (features, feature list, en/ja) and the agent's tool message: captions for every edit with a transcript.

## Not changed

- The dated release guide that described `retimed` (snapshots are not edited).
- What counts as a caption cue or a topic: mulmorecast decides that from the edited transcript, as before.
