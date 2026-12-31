# Dataset paths of `presentSpreadsheet` (#4413)

`@gui-chat-plugin/spreadsheet` 6.3.0 adds the `data` argument. `data.import`, `data.show.path` and
`data.list` name files, and the package accepts only `artifacts/…`, while the agent is told absolute
paths.

- `server/mcp/spreadsheet-path-args.ts` rewrites the three fields with the helper the other file
  arguments use. A path outside the artifacts root or not in normal form is left for the package to
  refuse, and the root is asked for only when an argument is absolute, as before.
- The root itself is a folder `data.list` can name, so there it becomes `artifacts`; where a file is
  named it is left to be refused.
- `id`, `part` and `cursor` are not paths and are passed on unchanged.
- The spec that walks the package's schema learns the keys `import` and `list`, which it could not see.
- The bump to 6.3.0 is in the same change: the walk is red on 6.3.0 without the rewrite.

Not here: `FileOps.writeIf`. Until this host has it the package refuses `data.import`; `show` and
`list` work.
