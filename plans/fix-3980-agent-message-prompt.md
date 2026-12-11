# Fix #3980: a background agent's hand-back is taken for the user's prompt

## Problem

When a background agent finishes, Claude Code starts a new main turn and hands its report back in
the user channel. MulmoTerminal reads that as a prompt the user typed, so the cell header (and the
AI title, and every surface fed from the header prompt) shows the hand-back instead of the task.

`isInjectedPrompt` (`server/session/transcript/transcript.ts`) is the one rule both paths use to
refuse harness text — the live `UserPromptSubmit` hook (`header-hook.ts`) and the transcript
readers (`userPromptText`). It knows `<task-notification>` (#1384) but not the hand-back.

## Measured (Claude Code 2.1.345, a real turn with one background agent)

The same hand-back arrives in two shapes:

- the `UserPromptSubmit` hook's `prompt` begins `<agent-message from="a4035…">\n[Subagent hand-back] …`;
- the transcript's `type: "user"` record begins
  `Another Claude session sent a message:\n<agent-message from="a4035…">\n[Subagent hand-back] …`
  (`isMeta: true`, `origin.kind: "peer"`, `promptSource` set).

On that transcript, today's readers return the hand-back as the latest prompt AND as the most
meaningful one, and the conversation view counts it as a user turn of its own. So after a restart
the header is seeded with it from the transcript even if the hook path were fixed.

## Change

Teach the shared rule both shapes, keeping the `^\s*` anchor that stops a prompt which merely
mentions a tag from being dropped:

- `<agent-message` joins the tag list;
- the transcript's lead-in sentence `Another Claude session sent a message:` is taken off the start
  of the text before the tag is looked for, with a plain prefix check rather than a wider regex
  (the linter's unsafe-regex rule refuses the optional group). The sentence alone is not refused.

Pinned in `test/support/injectedPrompts.ts`, which both the hook spec and the transcript spec
iterate, with the two measured shapes and near misses (a mid-text mention, the lead-in without the
tag).

## Scope

- The lead-in is Claude Code's wrapper for any message from another session, not only a hand-back,
  so a peer message sent with `SendMessage` is refused the same way. Neither is something the user
  typed, which is what the header and the AI title are for.
- The conversation view stops showing the hand-back as a separate user turn, as it already does
  for `<task-notification>`; the reply that follows folds into the turn before it.
- The prompt history pane reads `~/.claude/history.jsonl`, which holds no hand-back (measured), and
  is unchanged.

## Checked

- The new fixtures fail against the old rule and pass with the fix, on both paths.
- The readers run over a real transcript of a turn with a background agent: the header prompt and
  the conversation turns show only the typed prompts.
- The old and new rule compared over generated inputs (whitespace, lead-in variants, tags): every
  difference is a text that, after the optional lead-in, starts with a listed tag.
- Every user record on this machine that the new rule refuses and the old one did not is a peer
  message (`isMeta`, `promptSource: system`) — none was typed.
