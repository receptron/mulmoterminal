# A chat that has just started leaves the keyboard where the user types (#4282)

## Problem

`stillOnScreen` in `src/composables/onScreen.ts` compares what is on screen. Going to another tile of the same page changes none of
that, so the new chat took the keyboard from it. The same holds for a text field of another screen: a reply being typed on a board
card went away with the board (from the triage of #4284).

## Fix

`src/composables/typingPlace.ts` notes where the user goes to type: the last tile, and every text field outside the tiles. Only what
follows from something they do counts: the keyboard moving right after a press or a key, or typing itself. Once that is another place
than at the first press after asking, the chat is placed aside, as for any other choice.

A field that was left still counts while it holds what the user wrote in it, so a reply is not lost by pressing a button beside it or
by going to another field. Which inputs are text fields is a list of the types that are, not of the ones that are not.

## Not counted, on purpose

- Pressing beside the tiles, or in the tile typed in before: the user may only be waiting for the chat.
- A button, a checkbox, or a terminal in a collection's pane.
- A terminal that takes the keyboard by itself, such as a remote one connecting late.
- What is picked inside another screen without typing (#4284, not planned).

## Consequence

On a full page the chat goes to another page, which is not turned to while the user types.
