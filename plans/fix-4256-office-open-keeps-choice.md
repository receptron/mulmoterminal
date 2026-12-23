# A document that is still opening leaves the screen to the conversation chosen meanwhile (#4256)

## Problem

Opening a document asks the server several things before a conversation is shown. When another conversation was chosen from the
list of chats in between, the document's conversation still took the screen once the answers came, and what was typed next went to it.
The opening checked after each wait that the workspace was the same, not that the user still wanted the document.

## Change

- `OfficeDocuments.vue` hands `open` the check it already hands `startNew` and `startRequest`: whether the documents are still on
  screen. Choosing a conversation, or any other place, takes them off it.
- `open` (`officeDocuments.ts`) asks it after each wait that comes before a change to the grid: which conversations the document has,
  who holds the last one, and whether anything was said in the one on screen. Once it says no, no conversation is closed, started or
  brought to the screen, and the outcome is `dropped`.

## A conversation already started for the document

The wait for its session comes after it was put on screen. When the user leaves during that wait, the document is still opened in
it: the conversation would otherwise stay empty and about nothing.

Its card must not take the screen either. On the tiled grid, with nothing enlarged, a card that arrives enlarges its cell, which is
meant for an agent's drawing. The route that opens a document now marks the card it publishes (`OPENED_BY_USER`), and the tiled
grid leaves a marked one alone (`mayEnlargeTile`). An enlarged cell still opens its pane for either.

## Left out

A conversation the server calls closed that is resumed during the opening (#4257).
