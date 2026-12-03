# Muse: read the last turn (#3375, the last agent of #3368)

## Goal

`sessionLastTurn` answers for a muse cell, so Bring that turn here, Exchange and Round table carry
its last completed exchange instead of nothing. The conversation view (row 25) is not in this PR.

## The record shape, measured

On a live muse 1.4.25 session in a scratch directory, three turns: a preamble turn ("say what you
will do, read two files, answer"), a step-by-step turn with commentaries and a shell command, and a
turn cancelled with Esc while the model was thinking. The log is the `session.jsonl` that
`session-index.db` names in `session_log_path`.

- Everything a turn says is a `runtime.session` record with payload `{kind: "run", run_id, event}`.
  Task bookkeeping is `{kind: "task", run_id, event}` with the SAME run id and overlapping event
  kinds (`started`, `completed`), so only `kind: "run"` is read.
- `started.prompt` is the text the user typed, with nothing injected.
- `assistant_message_committed.text` is each message. A preamble carries `phase: "commentary"` and is
  followed by `assistant_tool_calls_committed` in the same run. The final answer has no phase, and no
  tool calls follow it.
- `terminal.terminal` is `completed` or `cancelled` (`reason: "cancelled during model step"`).
- A model step writes `model_request_configured` with the full instructions (~100 KB), so a turn of a
  few steps is a few hundred KB. The 4 MB tail holds dozens of steps; a turn longer than that keeps
  its answer with a null prompt.

## Decisions

- Group by `run_id`; a run counts only when it ended `completed` and its last message is an answer.
  A running or cancelled run falls back to the previous complete one, as the other readers do.
- A message is an answer when muse did not label it `commentary` (absent or `final_answer`; any
  other phase is not trusted) and no tool calls follow it in the run (a missing or empty `tool_calls`
  is no calls, as `hasToolList` rules for the other agents; any other value counts as calls).
- The log is looked up by id AND `workspace_root` (`museSessionLogPathInCwd`): the index is
  machine-wide, and the id comes off a request.
- The session key goes through `museConversations`, with the key as the fallback, as the badges do.

## Not in this PR

- Letting a muse session be asked and waited on (`liveTurnReader`) and offered as a reviewer
  (`REVIEWER_AGENTS`). Both now have a reader to poll; enabling them is a behaviour change of its own.
- A subagent turn was not measured (each probe turn costs subscription allowance).
- The conversation view for muse (#3375's second half).
