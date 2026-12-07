# editVideo: mulmorecast's own remapTranscript (#3912)

mulmorecast 0.4.0 exports `remapTranscript` (receptron/mulmorecast#101), so the copy in
`server/backends/media/editedTranscript.ts` goes and the captions step imports it from the package.

- Proof of sameness: the copy and the exported function were run side by side over generated transcripts and kept
  ranges (four frame rates, English and Japanese words, empty segments and ranges), under several seeds, with deep
  equality; the comparison was checked to fail on two deliberately broken copies (word middle, Latin joining).
- What stays: the generated-input property spec, now `test/server/backends/media/remapTranscript.spec.ts`, run against
  the package as the contract this host relies on.
- `renderSegments` (also new in 0.4.0) is not used here; rendering any edit is a separate change.
