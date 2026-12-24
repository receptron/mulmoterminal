# A new chat is on the page the tiles turn to (#4283)

## Problem

`insertCellAfter` turns to the page of a cell's place in the manual order. With the tiles sorted, the cell can be on another page, so
the grid turned to one without the new chat.

## Fix

`placeChat` in `GridView.vue` goes through `showCell`, which pages by the order on screen, for every chat it places in view. A
reopened session and one opened from the full-grid bar did so already, so the option that asked for it (`turnsPage`) is gone.

Every terminal of the page it turns to takes the keyboard as it mounts, so a chat in front is given it afterwards, as a session
resumed from the launch panel is.

A chat placed aside still leaves the page as it is.

## Limit

The order is the one known at that moment. A folder whose `orderPriority` has not been read yet can move the chat afterwards.
