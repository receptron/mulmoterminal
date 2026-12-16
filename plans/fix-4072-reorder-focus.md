# fix: a cell a sort brings onto the page takes keyboard focus (#4072)

## Problem

A tiled page renders only its own cells, so a cell entering the page mounts, and `attach` in
`src/composables/useTerminalConnections.ts` focused every terminal it attached. A mount is not always
the user's doing. In a sorted grid, a status push or a late directory priority reorders the cells,
and the one brought onto the page took the keyboard. The next key the user typed went to a terminal
they never chose.

## Decision

A mounting terminal takes focus unless the user is typing somewhere else: another terminal, or a
text field. The user chose this over two alternatives:

- marking every mount the user asked for, which would need every such action to mark its cell;
- taking focus only from the page body, which a page turn by mouse would break (focus stays on the
  page button).

The rule is pure (`src/composables/attachFocusRule.ts`). It reads facts about the focused element,
gathered from the DOM by `src/composables/attachFocus.ts`.

- It takes focus from nothing, the page body, a button, a link, a select, or an input that holds no
  text (checkbox, range, and so on).
- It leaves focus in another terminal's input, a textarea, an editable element, or a text input.
- It takes focus back from its own input, which a remount refocuses.

The one-time hold for an unrevealed worker (#4046) is still consumed by the attach it was set for,
whatever the rule decides.

## Cost

A mount the user asked for while focus is in a text field elsewhere does not take focus either. The
launch panel's Enter is not affected: the browser run below shows the new terminal focused.

## Verified in a running app

On a scratch server (`verify-mulmoterminal`), read from the page's `document.activeElement`:

- a shell started from the cell's Go button: the new terminal has focus;
- a shell started by Enter in the launch panel's directory field: the new terminal has focus, for
  each of ten launches, including the one that opened a second page;
- clicking a page number, both from a terminal and from the page: a terminal on the new page has
  focus.

Not exercised there: the reorder itself. It needs agent cells that report working or waiting, and
the skill rules out starting an agent on a scratch server. A shell started in a second browser
context is placed by that context, so this page never adopts it. The reorder case is covered by the
attach test with another terminal or a text field holding focus.

## Tests

- `test/src/composables/attachFocusRule.spec.ts`: the rule, both directions, each input type.
- `test/src/composables/useTerminalConnections.spec.ts`: the real attach with another terminal, a
  text field, or a button holding focus, and the hold consumed even when typing elsewhere already
  kept focus.
