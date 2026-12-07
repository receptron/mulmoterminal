# editVideo: an audio waveform on the timeline (#3892, part 2)

Part 1 (#3894) gave the card a simple and a detailed level and editor keys. This part draws the
audio under each clip on the detailed level's timeline, so a cut can be placed on silence by eye.

Decided on #3892: the waveform is computed on the server with ffmpeg and cached beside the video.

## Server

- `GET /api/plugin/editVideo/waveform?videoPath=<absolute path>`:

  | answer | when |
  |---|---|
  | 200, the waveform | ready |
  | 202 `{ state: "working" }` | computing; the first request starts it |
  | 400 | not an absolute path to a regular file |
  | 503 | no `ffmpeg` on this machine and no cache |
  | 422 `{ error }` | the decode failed, for example a video with no audio. Said once; the next request tries again. |

- **Decode.** ffmpeg decodes the audio to mono 16-bit samples on stdout. The samples are read as a
  stream and folded into peaks as they come: the loudest sample per bucket, 25 per second, as
  integers 0 to 100. The whole audio is never held, so an hour-long video costs only its peaks.
  A decode that runs too long is killed.
- **Cache.** `<file name>.waveform.json` beside the video (`talk.mp4.waveform.json`). The extension stays in the
  name, unlike mulmorecast's `<name>.transcript.json`, so `a.mp4` and `a.mov` never share or race for one file.
  It records the video's file name, size and modification time; a video that changed is decoded again,
  and a cache renamed to another video's name is refused. The folder is not recorded: a folder moved or copied
  with its videos keeps their waveforms.
  - A decode belongs to the video as it was when it began. When the video changes during it, the next
    request starts a new decode, and the older one, finishing later, writes nothing. A failure is said
    only for the video it failed on.
  - ffmpeg's process and both of its pipes can fail; the first outcome ends the decode and stops ffmpeg.
  - When the folder cannot be written, the peaks are kept in memory, for a bounded number of
    videos, and the card still gets them.
  - One decode per video at a time.
- The route is never forwarded to a remote host (`remoteRouteCensusLists.ts`), like the
  auto-edit routes: the card plays the video through this machine's file grant.

## Card

- Fetched only at the detailed level, where the timeline is. It is polled while the server
  answers 202. Any failure means no waveform, and the card is otherwise unchanged.
- The peaks are scaled to the loudest in the whole video, so a quiet recording still shows its
  shape.
- Each clip bar draws the part of the source it plays, as an SVG behind its handles. A long clip is
  max-pooled to a bounded number of columns, so a peak is never averaged away.

## Pure parts

- `plugins/editVideo/waveform.ts`: the wire shape and its guard, scaling, a clip's columns, and
  the SVG path.
- `server/backends/media/waveformPeaks.ts`: samples to peaks, chunk by chunk, including a sample
  split across two chunks; and whether a cache is still fresh.
