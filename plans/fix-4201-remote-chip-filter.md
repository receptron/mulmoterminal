# fix #4201: filter the remote launch form's directory chips, and order its rows as the local form

## Problem

The local launch form (`CellLaunchForm.vue`) puts a filter box above its directory chips once there are
`PRESET_FILTER_MIN_CHIPS` of them (#4190). The remote host form (`RemoteLaunchForm.vue`) lists the same
kind of chips with no filter. Its rows are also in another order (directory input first), so switching
host in the launch panel moves every row.

## Change

1. The filter state and its two handlers (query read on `input` so IME typing narrows per key; Escape
   empties a non-empty box and stops there so the panel does not close) move out of `CellLaunchForm.vue`
   into `src/composables/usePresetChipFilter.ts`. Both forms use it, so threshold, matching, IME and
   Escape cannot drift apart.
2. `RemoteLaunchForm.vue` gets the filter row, the no-match line and its status region, reusing the local
   form's strings. The row always carries `pr-8`: this form always has its close button.
3. The remote form is a `<form>`, so Enter in the filter box would submit it and start a cell in the
   prefilled directory. Enter there is held back unless an IME composition is open.
4. The directory input moves to just above the start button: filter, chips, agents, directory, start.

## Tests

- `test/src/components/remoteLaunchChipFilter.spec.ts`: threshold, narrowing, IME, Escape, no-match line,
  Enter not starting, row order, close-button padding.
- The local form's existing filter specs keep covering the composable through `CellLaunchForm`.
