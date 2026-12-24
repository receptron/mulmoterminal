# A chat that has just started leaves the keyboard where the user types (#4282)

## Problem

`stillOnScreen` in `src/composables/onScreen.ts` compares what is on screen. Going to another tile of the same page changes none of
that, so the new chat took the keyboard from it. The same holds for a text field of another screen: a reply being typed on a board
card went away with the board (from the triage of #4284).

## Fix

Where the user types is compared too: the tile last typed in, or the text field in use on a screen that is not the grid. Once that is
another one than at the first press after asking, the chat is placed aside, as for any other choice.

## Not counted, on purpose

- Pressing beside the tiles, or in the tile typed in before: the user may only be waiting for the chat.
- A button, a checkbox, or a terminal in a collection's pane.
- What is picked inside another screen without typing (#4284, not planned).

## Consequence

On a full page the chat goes to another page, which is not turned to while the user types.
