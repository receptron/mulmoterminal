# #4059 — the right pane's preview redraws when its file is rewritten, and media keeps its place

## Problem

The server's one-second watch on an open file (`server/files/documentWatch.ts`, #2136) was used
for Markdown only: `docChannel` in `src/composables/useOpenFile.ts` returned null for anything
else. An HTML page, picture, PDF, video or sound a script rendered again was noticed only by
Claude's write hook (Claude's own Write/Edit) or the slow periodic check. And once noticed, the
new `?v=` on the `<video>` / `<audio>` `src` made the browser start the medium over, paused.

## Change

- `common/previewFileScope.ts` (pure, shared): a `preview` scope covering what the pane shows as
  other than text and no plugin scope already follows — pictures, PDF, video, sound, SVG, CSV/TSV,
  JSON — and `liveFileScope(path, isMarkdown)`, which picks the scope an open file's changes are
  announced under: markdown, html, preview, or none.
- Server: the `preview` scope joins `PLUGIN_FILE_SCOPES` (`server/backends/files/fileChange.ts`).
  That list decides both what a publish reaches and which channels a subscription may start a
  watcher for, so the existing containment, cap and subscribe-only-while-open rules apply as they
  are. HTML already had a scope (`html`); the pane now subscribes to it too.
- Pane: `docChannel` asks `liveFileScope`, so every previewed file on this machine gets a channel.
  A remote cell's file still has none (this server watches its own disk).
- `FilesMediaView.vue`: when `src` changes to a new version of the same file
  (`isNewVersionOfSameFile`, in `src/components/mediaResume.ts`), the time and play state are read
  before the DOM takes the new `src`, and put back on `loadedmetadata` — clamped to the new length.
  Another file starts from the beginning, as before.

## Not here

- An HTML page's scroll position: the preview is a sandboxed, opaque-origin frame, so the pane
  cannot read or set it.
- Files on a remote host, and files not open in the pane.
- A workbook's JSON now also publishes on the preview channel. Nothing subscribes there unless the
  file is open in the pane as JSON, so it costs a message to no one otherwise.
