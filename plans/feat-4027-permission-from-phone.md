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
- `common/permissionPrompt.ts` (pure): the open dialog from (calls, ask); the digit for Yes / No read
  off the screen; a one-line summary of the call.
- `PermissionRequest` added to the Claude hook settings. The hook route records the ask and returns
  early, so the event moves no activity flag, newest-event record or tool history (blast radius).
  Any other hook but `Notification` drops the ask.
- `answerPermission` beside `answerQuestion`, sharing its per-session lock and answered-claim.
- Remote host: `getOpenQuestion` also returns `permission`; new command `answerPermission`.

## Phone (mulmoserver, separate PR)
- Parse `permission`, draw a Yes / No card, send `answerPermission`; hide the number chips while it
  is up.
