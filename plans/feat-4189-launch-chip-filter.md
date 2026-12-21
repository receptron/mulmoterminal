# feat: filter the recent-directory chips as you type (#4189)

The launch form lists every directory launched in before as a chip, ordered by `orderPriority`.
Past a few rows, finding one means reading every label.

## Decisions

- **When the box shows**: from `PRESET_FILTER_MIN_CHIPS` chips, the workspace chip included. Chips
  sit several to a line, so the bar is higher than the resume list's `RESUME_FILTER_MIN_ROWS`.
- **What it matches**: every space-separated word must appear in the chip's label OR its path, in
  any order, ignoring case, as plain text. The path is matched (unlike the resume list, which
  matches only what the row shows) because the path is on the chip's hover, and a parent folder's
  name is what tells two clones with the same basename apart.
- **Separators**: `\` and `/` are the same character for matching, so one query reaches a Windows
  path.
- **Per key, IME included**: the box is read on `input`, not through `v-model`, which waits for an
  IME composition to end.
- **Escape**: in a non-empty box it empties the box and stops there, so the launch panel's
  window-level Escape does not close the panel. In an empty box it falls through and closes the
  panel as before. Ignored while composing.
- **Nothing matches**: a one-line message in place of the chips.
- **Lifetime**: the query lives as long as the form. A chip list that shrinks under the minimum is
  shown whole, since its box is gone.

## Change

Pure `filterPresetChips` in `src/components/presetFilter.ts`, used by `CellLaunchForm.vue`. Three
strings in the five locale bundles.

## Left out

Keyboard navigation from the box into the chips; launching the single remaining chip on Enter.
