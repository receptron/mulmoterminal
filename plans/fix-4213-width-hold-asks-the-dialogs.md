# What waits on a dialog asks the dialogs on record, not the newest hook (#4213)

## Problem

A cell keeps its width during a turn, so that the reply being written is not redrawn. It must not while the turn is stopped on a
dialog: the user has to read it (#3848, #3895). A permission prompt was known only from the newest hook, and a background agent's
hooks move that on while the prompt stays on screen. From then on a new width waited again, and the choices stayed cut.

The same newest hook told the chat's send, the chat's view of a question and a covered terminal whether a dialog is open.

## Decision

Since #4225 every open dialog is on record (`Activity.dialogs`), each closed by the hooks of the agent that opened it. So:

- the width is held in a turn with no dialog on record. `waiting` is not asked: every hook that raises it for a dialog puts one on
  record too, and it stays set after the answer until the turn ends. `open-questions.ts`, which kept the same for AskUserQuestion
  alone, is gone;
- the hook route reports each time that record changes, and one that opened ends the hold;
- the chat's send, `GET /api/question/:id` and a terminal that gets covered ask `waitsOnDialog`, as the review loop and the watches
  do since #4263: the record, then the screen, and the newest hook only where nothing is on record.

## What changes besides

- The hold ends as the prompt opens (`PermissionRequest`), not at the notification that follows.
- A permission stays on record until the call it was for has ended. A new width is not held during that call.
- Claude Code reports neither an Escape nor a No. The record stays until the next prompt, and the width is not held: that turn is
  over. What types there reads the screen, and no longer takes such a prompt for an open one.
- A terminal that gets covered is marked as waiting a moment later, since the screen may have to be read. Not if it is back in view,
  marked by the user, or gone by then.

## Not covered

- A dialog told only by a notification that names no kind, while another is on record: the end of that other one ends the wait. Real
  permission prompts also send `PermissionRequest`, and are on record by themselves.
