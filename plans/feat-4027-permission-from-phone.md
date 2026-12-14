# feat: answer a permission dialog from the phone (#4027)

## Problem
The phone's number chips reach a Claude permission dialog as a bracketed paste + Enter. The dialog
ignores both, and the text is queued as the NEXT prompt — every tap becomes a stray "1" message once
the dialog closes. AskUserQuestion already has a host-driven answer path (`getOpenQuestion` /
`answerQuestion`); permission dialogs have none.

## Measured (claude 2.1.346, logging hooks, tmux)
- shown: `PreToolUse` (with `tool_use_id`), then `PermissionRequest` ~0.5s later (`tool_name`,
  `tool_input`, `permission_suggestions`; NO `tool_use_id`).
- `Notification(permission_prompt)` ~6s after it is shown, text only.
- approve → `PostToolUse` with the same id. Deny (No) or Esc → **no hook at all**.
- A raw digit key commits the row with that number at once (no Enter); a paste does not.

## Decisions (issue comment)
- Opening is learned from `PermissionRequest`, registered for Claude sessions; it is paired with the
  last recorded call (same tool name and input) to get the `tool_use_id`.
- Closing: approval closes on `PostToolUse`. Deny / Esc send nothing, so the host reads the SCREEN
  right before typing and refuses when the dialog is not there. The existing "anything else typed
  since the dialog opened" guard applies too.
- The phone offers Yes / No only. "No" with a reason is out of scope.

## Host (this PR)
- `server/session/permissionPrompt.ts` (pure): the open dialog from (calls, ask); the digit for Yes / No read
  off the screen; a preview of the call (its command or path, cut at a cap and marked "…" when cut).
  The screen rule is strict and fails closed: the screen must END in one menu whose rows count down
  to 1 ("Yes") and whose last row is the denial ("No" / "No, …"), with exactly one caret, only a
  wrapped label between rows, and only blanks or the "esc" hint under it.
- `PermissionRequest` added to the Claude hook settings. The hook route records the ask and returns
  early, so the event moves no activity flag, newest-event record or tool history (blast radius).
  Any other hook but `Notification` drops the ask.
- `answerPermission` beside `answerQuestion`, sharing its per-session lock and answered-claim. The
  claim is never cleared by a refused answer of either kind (only replaced, or dropped at reap).
  Everything is checked again after the screen is read, which is a screen-only capture (no metadata
  wait): same ask, same running call, not answered, nothing typed, no new dialog.
- A per-session dialog generation, bumped whenever a dialog opens (question or permission): an
  answer started under one dialog stops if another opens, even though that resets the typing count.
- `getOpenQuestion` offers a permission only while it is on screen and not already answered from
  here: a denial and an Esc send no hook.
- Remote host: `getOpenQuestion` also returns `permission`; new command `answerPermission`.

## Phone (mulmoserver, separate PR)
- Parse `permission`, draw a Yes / No card, send `answerPermission`; hide the number chips while it
  is up.

## Deferred
- A background agent's hooks drop the foreground ask, and its calls stop the last-call match; the
  card then disappears (fails closed). `openQuestionOf` has the same last-call limitation, so binding
  dialogs per agent is one follow-up for both kinds.
