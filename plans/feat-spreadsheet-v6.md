# Adopt @gui-chat-plugin/spreadsheet 6.0.0 (#4071)

6.0.0 was tried in #4068 and held. This change adopts it.

## Decisions

1. **Writes are allowed.** v6 lets `presentSpreadsheet` edit a saved workbook in place (`path` + `edits`)
   and export files under `artifacts/` (`export`, writing over an existing file). The tool stays in the
   `render` group and in `AUTO_ALLOWED_TOOLS` by the owner's decision; `common/toolGroups.ts` records it
   beside the tool, since it no longer meets render's "touches only its own output".
2. **Absolute paths are accepted back.** v6 reads only `artifacts/…`. Before dispatch the broker turns
   every file argument of `presentSpreadsheet` that is an absolute path under the artifacts root back into
   that form: `path`, `xlsx.file`, `export[].file` and `sheets[].{csv,json,parquet}.file`
   (`server/mcp/spreadsheet-path-args.ts`, pure). A spec walks the package's schema and fails when it gains
   a file field the list lacks. Only this tool: others resolve a relative `path` from the cell's directory,
   where `artifacts/…` names nothing. An absolute path with an empty, `.` or `..` segment or a trailing
   separator is left as it is, so the package refuses it rather than writing a normalised target; `/` counts
   as a separator on Windows. `workspaceRelativeArtifact` moves out of `chartSources.ts` into its own file
   with this rule, so chart sources follow it too.
3. **The reply is not rewritten for this tool.** The broker used to rewrite every `artifacts/…` in a
   reply to an absolute path. v6 replies quote calculated cell values, clip long paths and keep spaces in
   file names, so no reading of the text tells a written file from a cell. For `presentSpreadsheet` the
   package's text is left as it is and one line is appended: the saved workbook's absolute path (from
   `data.sheets`) and what `artifacts/` stands for. Other tools keep the in-place rewrite.
4. **MulmoClaude stays on its own version for now.** It reads the same workspace with 5.2.0, so a workbook
   using a v6-only feature (a defined name) shows `#NAME?` there. Old workbooks read the same in both.
   Moving MulmoClaude to v6 is left in #4071.

## Verification

- `yarn format`, `yarn lint`, `yarn typecheck`, `yarn build`, and the specs touching the plugin and broker.
- The broker is on every tool call's path, so a scratch server (`verify-mulmoterminal`) is driven: a
  spreadsheet presented through `/api/mcp/<session>`, rendered in the browser, then edited through the
  absolute path from the reply.
