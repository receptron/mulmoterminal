# retouchPhoto: show the open file's path, and give the card more structure (#3886)

## Why

The card did not say which file is open. The name sat in the toolbar's row as a flex item with
`min-width: 0`, so on a narrow card the buttons squeezed it to nothing, and the folder was only in a
tooltip. The rest of the card read flat: a run of bare icons, slider rows spread across the panel,
and changed values that looked the same as untouched ones.

## What changes (retouchPhoto only)

The shared `plugins/editorKit/kit.css` is left alone; four other editor cards use it. The retouch
card adds `rp-root` to its root, and its own rules live in `plugins/retouchPhoto/style.css`.

1. **Path row** (`PathBar.vue`) above the toolbar: the folder muted, the file name bold, a copy
   button for the whole path (a failed copy is logged, the card does not change). A long folder loses
   its START to the ellipsis: the folder span is `direction: rtl` with the path inside a `bdi dir="ltr"`.
   `pathParts()` (`cardDisplay.ts`) cuts the path at the last `/` or `\`.
2. **Toolbar**: dividers between ask the agent / view / history / hand back; the save sits at the far
   end. Auto and Send show a word next to the icon from 520px of card width (container query on
   `ek-root`), hidden from assistive tech since the button's name is already its `ek-sr` text.
   Auto is tinted with the accent as the card's one agent action.
3. **Slider rows**: the track is capped so name, track and value stay close; a value away from
   neutral is in the accent colour, its name in the text colour. A double-click on a slider's name, or
   Delete / Backspace on the focused slider (no modifier; `isResetKey`), returns that slider to neutral
   as one undo step (`sliderResets.ts`) (nothing is recorded if it is already neutral or
   the photo has not loaded).
4. **Group headings** (`GroupHeading.vue`) in the text colour with a badge counting the changed
   sliders in the group (`changedInGroup()`); for Orientation it counts the three orientation
   sliders, not the quarter turns or flips, which have their own buttons.

## Tests

- `test/plugins/retouchPhoto/cardDisplay.spec.ts` — `pathParts`, `countChanged`, `changedInGroup`.
- `test/plugins/retouchPhoto/View.display.spec.ts` — the path row, copying, the changed marks and
  counts, the double-click reset and its undo, the toolbar words.
