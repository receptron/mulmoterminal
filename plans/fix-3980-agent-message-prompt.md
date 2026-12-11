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

The two shapes are handled at different layers, because only one of them is text nobody's turn
starts with:

- The hook's shape joins the injected-prompt rule: `<agent-message` is added to the tag list of
  `isInjectedPrompt`. Nothing in a transcript starts with that tag (the transcript writes the
  lead-in first), so the rule's other readers — turn boundaries above all — see no change.
- The transcript's shape keeps OPENING a turn. #3546 decided that a message from another session
  opens a turn (`turn-boundary.ts`), and the conversation view, the last turn `sendToSession` /
  `waitForSessionReply` read, the work phase and the prompt-history fallback all rest on that.
  Only the latest-prompt trail (`foldPromptTrail`: the header seeded after a restart and the
  summary's `lastPrompt`) skips it, through `isPeerMessage`: the lead-in sentence followed by an
  `<agent-message` tag. The sentence alone does not count.

The first version of this PR refused the transcript shape in `isInjectedPrompt` too. Review found
the transcript view then drew the hand-back as a user row inside the PREVIOUS turn, and it also
reversed #3546 for every real peer message, which the existing tests missed because their fixture
carries the lead-in without the tag.

## Scope

- A peer message sent with `SendMessage` has the same shape as a hand-back, so it is skipped by
  the latest-prompt trail too. It still opens its own turn everywhere else, as before.
- The conversation view and the transcript view are unchanged: the hand-back still shows as the
  text that opens its turn, as it did before this change.
- The prompt history pane reads `~/.claude/history.jsonl`, which holds no hand-back (measured); its
  transcript fallback is unchanged.

## Checked

- The hook shape is in the shared fixture list both the hook spec and the transcript spec iterate.
- `isPeerMessage` is pinned both ways: the measured record and leading whitespace; the lead-in
  alone, the tag alone, a mid-text mention, a lowercased lead-in, another tag after the lead-in,
  and a longer tag name (`<agent-messageX>`, `<agent-message-draft>`). Both checks end the tag name
  at whitespace or `>`, so a longer name is not taken for the harness's tag.
- A peer message in Claude Code's real shape still opens a turn (conversation turns, last turn,
  transcript view) and is not the latest prompt (latest, meaningful, summary).
- Each part broken on purpose fails a test: dropping the trail skip, dropping the tag, and
  refusing the peer message as injected (the first version).
- The readers run over a real transcript of a turn with a background agent: the latest prompt is
  the typed one, and the turns are as before.
