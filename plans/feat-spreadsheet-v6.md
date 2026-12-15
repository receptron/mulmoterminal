# Adopt @gui-chat-plugin/spreadsheet 6.0.0 (#4071)

6.0.0 was tried in #4068 and held. This change adopts it.

## Decisions

1. **Writes are allowed.** v6 lets `presentSpreadsheet` edit a saved workbook in place (`path` + `edits`)
   and export files under `artifacts/` (`export`, writing over an existing file). The tool stays in the
   `render` group and in `AUTO_ALLOWED_TOOLS` by the owner's decision; `common/toolGroups.ts` records it
   beside the tool, since it no longer meets render's "touches only its own output".
2. **The absolute path the agent is told is accepted back.** The broker rewrites a saved path to absolute
   in the narration (`narration-artifact-paths.ts`), and v6 reads only `artifacts/…`. The broker now
   rewrites the spreadsheet tool's own path arguments (`path`, `xlsx.file`, `export[].file`) back to the
   workspace-relative form before dispatch (`server/mcp/spreadsheet-path-args.ts`, pure). Only this tool:
   others resolve a relative `path` from the cell's directory, where `artifacts/…` names nothing.
   `workspaceRelativeArtifact` moves out of `chartSources.ts` into its own file so both can use it.
3. **The narration spec** accepts v6's `Saved to <absolute> (version <hash>);`, still pinning the whole
   absolute path with a boundary after it, and gains a broker round trip: create, then edit through the
   absolute path the reply named.
4. **MulmoClaude stays on its own version for now.** It reads the same workspace with 5.2.0, so a workbook
   using a v6-only feature (a defined name) shows `#NAME?` there. Old workbooks read the same in both.
   Moving MulmoClaude to v6 is left in #4071.

## Verification

- `yarn format`, `yarn lint`, `yarn typecheck`, `yarn build`, and the specs touching the plugin and broker.
- The broker is on every tool call's path, so a scratch server (`verify-mulmoterminal`) is driven: a
  spreadsheet presented through `/api/mcp/<session>`, rendered in the browser, then edited through the
  absolute path from the reply.
