# feat: WebM video export from animateVector (part 3 of #3715)

## Goal

The last of #3715's three parts: **Save as video (WebM)** on the animateVector card. The same
interpolation (`frameAt`) that draws the preview and the animated SVG draws every frame of the video.

## Shape

| File | Role |
|---|---|
| `videoFrames.ts` (new, pure) | the frames a video of the animation holds (`t` in the animation, `atMs` in the video), when the video ends, its pixel size, and which WebM type the browser can record |
| `webmRecorder.ts` (new) | `recordFrames` drives a `VideoSink` through those frames on a clock (both injected, so it is tested without a browser); `recordWebm` builds the browser sink (canvas + `captureStream(0)` + `MediaRecorder`) and throws `VideoExportUnsupported` when the browser has no way to record WebM |
| `View.vue` | the **Save as video (WebM)** button beside the SVG exports: disabled while recording, shows progress, a localized message on failure, aborts the recording on unmount |
| `drawVector/vectorExport.ts` | `exportFileName` accepts `webm`, so the video is named as the SVG is |
| i18n, docs | five locales; features en / ja |

## Decisions

- **Frames are drawn from the document, not captured from the playing card.** Each frame is
  `toSvg(frameAt(animation, t))` drawn on a canvas, so the video does not depend on the preview's frame
  rate, the tab's focus, or what the user does with the play head while it records.
- **30 frames per second; the first frame at 0 and the last exactly at the duration**, so a
  non-looping animation's final pose is in the video. Between them frames are `1 / fps` apart; the last
  one is held for one frame interval before the recording stops. The loop setting does not change the
  frames: a video file does not loop by itself, the player does.
- **Recording runs in real time.** `MediaRecorder` timestamps a frame when it is pushed
  (`requestFrame` on a `captureStream(0)` track), so each frame is pushed at its own moment measured from
  the start, not after the previous one; a slow decode delays one frame and does not shift the rest. The
  next frame's SVG is decoded while waiting for its moment. A 60-second animation takes a minute to save;
  the button shows the share done.
- **The size is the drawing's own, at most 1920 px on its longer side, rounded to even numbers**
  (encoders want even dimensions).
- **Transparent areas become white**: WebM from `MediaRecorder` carries no alpha everywhere, and black
  would read as part of the picture.
- **Type**: the first of `video/webm;codecs=vp9`, `;codecs=vp8`, `video/webm` the browser can record.
  None (Safari without WebM recording, or no `MediaRecorder` / `captureStream`) shows a localized
  "this browser cannot record WebM" message instead of failing silently.
- **The card writes no file**: the finished Blob goes through the same `download` helper as the SVG
  exports, which revokes its object URL. Unmounting while recording aborts: the recorder is stopped, the
  stream's tracks ended, and no download is made.

## Not verified here

jsdom has no canvas capture or `MediaRecorder`: the browser sink is exercised only for the unsupported
path in specs; the frame loop and the card are driven with fakes. A real browser run is the check left.
