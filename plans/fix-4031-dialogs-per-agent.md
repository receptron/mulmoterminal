# fix: a dialog survives a background subagent's tool calls (#4031)

## Problem
The host finds the open dialog from a session's LAST recorded tool call: an AskUserQuestion
(`openQuestionOf`) or the call a `PermissionRequest` was about (`openPermissionOf`). A subagent's
`PreToolUse` lands in the same record, so while the main agent waits on a dialog, the subagent's next
call becomes "the last call" and the dialog reads as closed. The phone card and the pane's buttons
disappear; the PC can still answer. Separately, the recorded permission ask is dropped on EVERY
non-Notification hook, a subagent's included.

## Reproduced (issue comment, host `main` @ 096e525)
A subagent ran `sleep 4` ×15 while the main agent showed AskUserQuestion. `GET /api/question/<id>`
read the question as open, then `null` from the first subagent call that followed it, until the
answer. The record carried no field naming the agent.

## Decisions (issue comment)
- Fix it, by splitting hooks on `agent_id` (option 1). A call with no `agent_id` is the main agent's,
  which also covers every call recorded before this change.
- Reproduce first: done, above.

## Change
- Hooks carry `agent_id` only inside a subagent (`subagentIdOf`). `toolHookRecord` copies it onto the
  call as `agentId`, and the tool-call store keeps it. Absent, never `undefined`, for the main agent.
- `lastCallOf(calls, agentId?)`: one agent's latest call. `openQuestionOf` reads the main agent's;
  `openPermissionOf` reads the asking agent's.
- The `PermissionRequest` ask records its `agentId`. `askOutlivedBy` drops it only on a hook from
  that same agent (still never on the dialog's own `Notification`).
- Only the main agent's AskUserQuestion is published live (`offerQuestion` / `closeQuestion`); a
  subagent's would otherwise take over the main question's typing watch.
- The tool-call history cap skips each agent's latest call while it runs (`overflowIndexes`), so a
  subagent making more calls than the cap during a wait cannot evict the dialog's call.

## Kept as is
- The permission answer's screen check right before a key is sent (#4027) is unchanged; it is still
  the last word on whether that dialog is there.
- A subagent's own question is not offered: only the main agent's AskUserQuestion is a dialog here.
- A main-agent question interrupted with no close is still offered until the main agent's next call,
  as before without a subagent; a subagent's calls no longer end it early.
