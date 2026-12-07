# feat: the card's render burns in its text over the video (#3893)

#3903 rendered the card's clips but not its text. Decided on #3893 (2026-12-07): the card burns its own
text items in itself, with ffmpeg's `ass` filter, after mulmorecast's pass. mulmorecast 0.3.0's
`renderFinalVersion` is not used: its hand telops are `{ at_s, text }` (no end, no position) and it also
burns in captions, telops and topic labels its text model generates. Speed, order and repeats still wait
for receptron/mulmorecast#100.

## What changes

- **The card sends its text** with the clips. The render status carries both, so a finished file whose
  text no longer matches the card is marked as from an earlier edit, as a clip change already is.
- **Pure `cardTextAss(texts, size)`** (`plugins/editVideo/cardTextAss.ts`) builds the ASS document:
  one style per position (top / middle / bottom, 5% in from the edge, as the card places them), white
  text on a translucent black box like the card's overlay, font size a share of the video height,
  times in centiseconds on the edited timeline. Texts sharing a place are stacked in the card's order:
  one event per place per stretch in which the same texts are on screen, one text per line. Left to
  libass's own collision handling they stack too, but at the bottom the later one goes ABOVE the
  earlier, the reverse of the card's overlay (measured).
- **Escaping, measured on libass** (ffmpeg 7.1.1): `{...}` is read as styling and `\N` / `\h` as line
  break / hard space, and `\\` is NOT a backslash escape (it renders two). So `{` / `}` become `\{` /
  `\}`, every `\` is followed by U+2060 (an invisible word joiner, which stops it starting a sequence),
  and a real newline becomes `\N`.
- **Font**: `sans-serif`, resolved by libass's font provider with glyph fallback; measured to render
  Japanese, Korean and Chinese on macOS. Not a Mac-only name.
- **Server**: the render route reads `texts` with the same reader as the tool call. With text, the
  mulmorecast pass writes a partial file, a second ffmpeg pass (`ass=`, run with its working directory
  in a temp dir so the filter argument holds no path to escape) burns the text into a second partial
  file, and only that is renamed over the result. Cancel stops either pass; every partial file and the
  temp dir are removed on failure or cancel. Without text the path is as before.
- **Captions (#3905)** run after this, on the file that holds the card's text, so the captioned copy
  carries both. The card's bottom text and mulmorecast's captions can share the bottom of the frame.

## Not changed

- Speed / reordered / repeated clips: still refused (422), still sent to the agent.
- No dependency change: the text pass is plain ffmpeg, beside the mulmorecast 0.3.0 that #3905 brought in.
