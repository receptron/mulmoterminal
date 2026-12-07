# fix: an open AskUserQuestion keeps the width hold off, through a background agent's hooks (#3918)

## Problem

#3898 ends the width hold while a dialog is open, judged by `waiting` under the dialog label or by
the newest hook event being `Notification`. A background agent's hook moves both off the dialog
while the question still waits, so the hold resumes and an enlarge keeps the old width (#3848).

## Change

- `server/session/activity/open-questions.ts` (pure): the AskUserQuestion dialogs a session has
  open, by `tool_use_id`. Opened by the question's own `PreToolUse`; closed by its own
  `PostToolUse` / `PostToolUseFailure`, or by `Stop` / `StopFailure` / `UserPromptSubmit`, or by
  `SessionStart` (a `/clear` sends it without a Stop). It returns
  the same set when nothing changed, so the caller can tell a move by identity.
- `registry.openQuestions` holds it; the hook route updates it as the hook ARRIVES, beside the
  newest event, and reports a move of either through `noteHookEventMoved`, which now also carries
  whether a question was open before. Reap forgets it.
- `holdsWidth(activity, newestHookEvent, questionOpen)` does not hold while one is open.
  `holdsWidthNow(id)` in `lifecycle.ts` reads all three from the registry, for the resize path and
  the lifecycle.

## Decisions

- Keyed by `tool_use_id`, the same signal the question pane (#1679) uses to know the dialog closed.
  A background agent's tool calls carry other ids, so none of them can close it.
- The turn's end clears every open question, so a lost `PostToolUse` cannot keep the hold off past
  the turn.
- A permission dialog has no open/close pair in the hooks, so it keeps the #3898 behaviour.
- Claude only: copilot's and cursor's hooks name their own tools, never `AskUserQuestion`, so no
  question opens there, as with the question pane (#1679). Their behaviour is unchanged.

## Verification

- Specs for the tracker, the hold rule, the route (a background hook leaves the question open), and
  the lifecycle (the hold stays ended through a background hook and resumes after the answer).
- Breaking the tracker, or dropping the open question from the rule, turns specs red.
