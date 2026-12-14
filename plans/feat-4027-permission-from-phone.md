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
  The screen rule matches the dialog's LAYOUT and WHOLE labels and hint lines as claude draws them
  (the measured bash dialog and the edit dialog's rows), never prefixes. Each row sits in the
  dialog's columns (" ❯ 1. Yes", "   2. No") under the question line claude asks right above row 1
  ("Do you want to proceed?" / "Do you want to make this edit to <file>?"), which must match the
  recorded ask (Edit/MultiEdit match the base name of file_path, Bash matches the proceed frame; every other tool is refused); no row
  repeats and at most one path row is offered; the
  path is one unbroken token; row 1 "Yes"; middle rows from a fixed set, plus the
  one variable row "Yes, and always allow access to <path> from this project", whose only accepted
  wrap is its fixed ending carried by whole words onto ONE line at exactly the label's six spaces (a wrapped
  path cannot be told from output, so that dialog fails closed); the last row "No" or "No, and tell Claude what to do differently (esc)";
  under it only blanks and at most one measured hint line; one caret (❯ or ›) in the whole menu.
  Any other shape, a future version's included, fails closed.
- `PermissionRequest` added to the Claude hook settings. The hook route records the ask and returns
  early, so the event moves no activity flag, newest-event record or tool history (blast radius).
  Any other hook but `Notification` drops the ask.
  AskUserQuestion fires `PermissionRequest` too; that one is ignored, since the question's own
  watch already covers its dialog and taking the watch over would refuse every answer to it.
- `answerPermission` beside `answerQuestion`, sharing its per-session lock and answered-claim. The
  claim is never cleared by a refused answer of either kind (only replaced, or dropped at reap).
  The screen is tmux's capture of the live pane, visible rows only (`server/session/permissionPane.ts`).
  A session with no PTY here, or not on tmux, offers no card and refuses an answer: replaying
  recorded output at the current size is not the screen (a resize reflows it). So does a session
  whose tmux client (our PTY) has been switched to another session: a digit through it would answer
  that session. A pane keys cannot reach (a tmux mode, input disabled with `select-pane -d`, our
  client read-only, or a tmux prefix pending on it) or one tmux cannot read fails the read, so a poll fails (the phone retries) and an
  answer refuses. The read runs without blocking the server; right before the key, a synchronous
  check with a short time bound confirms keys still reach the pane.
  Only two dialogs are answered, each in its measured shape, and matched against the recorded ask:
  Bash (heading "Bash command", the call's recorded `description` word-wrapped onto at most three
  lines, then the command on ONE line between two identical dashed rules at least 20 cells wide,
  exactly the recorded command; middle rows only the path row and auto mode) and Edit/MultiEdit (middle row only "allow all edits"; "make this edit to <name>?", name = the
  file's base name; a backslash separates only in a Windows "C:\\" path). Every other tool, and a wrapped or multi-line command, fails closed and is
  answered at the PC. The rule lists what is accepted rather than what is refused, on purpose.
  Known limits, left to the person at the PC: panes with `synchronize-panes` on receive the digit
  together; a second client attached to the session can change the pane or press Esc between
  the read and the key; and tmux client state set at the PC and left open (a command prompt, or a
  client-local active pane via the `active-pane` client flag) can take the digit, since the key goes
  through our client. Binding delivery to the captured pane (`send-keys -t <pane_id>`) would close
  that class and is the next step if it matters.
  The typing watch records WHICH dialog it is for, so a permission opening cannot hand a question's
  answer a fresh zero, nor the reverse. The record is read again after it, and only then is
  everything judged, synchronously beside the write: same ask, same running call, not answered,
  nothing typed, no new dialog.
- A per-session dialog generation, bumped whenever a dialog opens (question or permission): an
  answer started under one dialog stops if another opens, even though that resets the typing count.
- `getOpenQuestion` offers a permission only when an answer would be accepted, judged the same way
  as the answer: a denial and an Esc send no hook.
- Remote host: `getOpenQuestion` also returns `permission`; new command `answerPermission`.

## Phone (mulmoserver, separate PR)
- Parse `permission`, draw a Yes / No card, send `answerPermission`; hide the number chips while it
  is up.

## Deferred
- A background agent's hooks drop the foreground ask, and its calls stop the last-call match; the
  card then disappears (fails closed). `openQuestionOf` has the same last-call limitation, so binding
  dialogs per agent is one follow-up for both kinds.
