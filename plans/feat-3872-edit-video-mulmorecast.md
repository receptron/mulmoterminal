# editVideo with mulmorecast: auto-cut, the transcript beside the video, transcribing from the card (#3872)

## What changes

- **Auto-cut.** `editVideo` takes `autoCut: true`. The server runs mulmorecast's `planEdit` on the video (silence, and with a
  transcript the filler words) and the kept parts become the card's clips. Rendering stays with the agent's ffmpeg.
- **The transcript beside the video.** `editVideo` takes `transcriptPath`, a mulmorecast transcript JSON. Its segments,
  split into sentences (a clause at a time once a line runs long), go into the card's data as lines (start, end, text in
  source seconds); the card lists them, marks the one under the play head,
  dims the ones no clip keeps, and plays from a line when it is pressed.
- **Transcribing from the card.** With no transcript, the card offers a button that asks the agent to transcribe. A second
  button asks for an auto-cut. Both send a message, as retouchPhoto's auto-adjust does: the card has no server route.

## Decisions

- mulmorecast is a regular dependency, at 0.2.1, where chaffjs (blog only) is an optional peer (receptron/mulmorecast#85).
- Transcription is NOT run inside the tool call. An hour of audio takes minutes, and the MCP bridge's `fetch` gives up on
  response headers after Node's default of five minutes. The agent runs `mulmorecast transcribe` in its terminal; the
  command, with the bundled mulmorecast's CLI and the workspace's model (`<workspace>/models/ggml-large-v3-turbo.bin`,
  the one voice input uses), is in the result's instructions.
- `buildEditVideoResult` stays pure and synchronous. A new `executeEditVideo(args, deps)` reads the transcript and runs
  `planEdit` through injected functions, then hands their results to it. `server.js` exports that as `execute`.
- `MAX_CLIPS` rises: an auto-cut of an hour-long talk keeps hundreds of parts, and a stored edit over the limit would be
  refused by `isVideoEdit`.
- The transcript is read with a size bound and validated by mulmorecast's `parseTranscriptJson`; only line start, end
  and text reach the card, capped in count and length.
- A failed auto-cut (no ffmpeg, no audio, nothing audible) or an unreadable transcript is said in the message and the card
  is still drawn from what the call gave. The failure's text is bounded: a failed ffmpeg run carries its whole stderr.

## Pure parts, tested on their own

- frame ranges + frame rate -> clips (`autoCutClips`)
- transcript -> card lines (`transcriptLines`)
- a span of the source -> the output time where a clip first plays it, or none when every clip cuts it (`outputTimeOfSpan`)
- the two request texts the buttons send
