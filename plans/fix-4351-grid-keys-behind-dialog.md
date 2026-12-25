# A grid shortcut runs on the terminals behind an open dialog (#4351)

## Cause

`gridHasKeyboard()` in `GridView.vue` listed the surfaces that take the keyboard: Settings and the launch panel. A dialog
opened from a cell or from the app (timeline, whole output, code block to copy, What's new) was never on the list.

## Fix

- `pageDialogInReach()` in `dialogInReach.ts`: whether an `aria-modal` dialog is on the screen now. `useGridKeys` asks it for each
  key and each command palette pick, so a dialog added later is covered without being listed.
- The confirmation for closing a worktree is `aria-modal` too but covers one cell. It says so with `data-covers="cell"` and
  leaves the other cells their keys, as before.
- The look is taken when the key arrives, not kept: focus can be anywhere, including on the page after a click.

## Not changed

- The app's own keys (the command palette, the toolbar's operations) still run over a dialog, as they do over Settings.
- The launch panel and Settings keep their own state checks.
