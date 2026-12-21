# fix #4192: "Unreadable block" rows in the transcript pane

## Symptom

The conversation-history pane shows more and more blocks headed "Unreadable block" /
読めないブロック, each with dimmed italic text under it.

## Cause

Two format changes in recent Claude Code transcripts, both reaching `renderRecord` in
`server/session/transcript/transcript-view.ts`:

1. `api-request-blob` records: Claude Code's copy of the API request (system prompt,
   `<system-reminder>`s, CLAUDE.md, skill bodies), with `message.role` of user / system / assistant.
   `renderRecord` renders any record that has a `message`, and takes the speaker from `record.type`,
   so these became `unknown` rows whose text is the system prompt.
2. `mcp_tool_use` / `mcp_tool_result` content blocks, which `renderBlock` did not know, so they
   rendered as `[unknown block: mcp_tool_use]`.

Turn boundaries were not affected: `turnOpeningPrompt` already requires `type === "user"`.

## Fix

- `renderRecord` skips `api-request-blob` **by name**. Not an allow-list of user/assistant: the
  file's rule is that an unrecognised format change stays visible, so any other new record type
  still renders as `unknown`.
- A message the user types while Claude is working is written as an `attachment` record
  (`attachment.type: "queued_command"`, `commandMode: "prompt"`, `origin.kind: "human"`), and its only
  other copy is inside the request blob. Skipping the blob alone hid it, so these attachments now render
  as the user's row. Task notifications and peer messages share the attachment type and stay hidden.
- `mcp_tool_use` shares the `tool_use` branch (name only, unknown row when the name is missing);
  `mcp_tool_result` shares the `tool_result` branch (same head-of-output cap).

## Verification

- Specs in `test/server/session/transcript/transcript-view.spec.ts`; the new ones fail against the
  previous `transcript-view.ts` and pass with the fix.
- Rendering every record of recent real transcripts through `renderRecord` yields no `unknown` rows
  other than pre-existing ones (an `image` block).
- Over real transcripts with queued messages, each human queued prompt inside the kept turns is shown
  exactly as many times as it was sent.

## Left out

Other readers that look for `tool_use` (`transcript.ts` tool names / activity, the library memory
source) ignore `mcp_tool_use`. They omit it rather than show garbage, so they are not part of this
fix.
