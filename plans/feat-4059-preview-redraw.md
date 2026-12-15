# #4059 — the right pane's preview redraws when its file is rewritten, and media keeps its place

## Problem

The pane subscribed to the server's per-file watch (`server/files/documentWatch.ts`, #2136) only for
Markdown: its `docChannel` in `src/composables/useOpenFile.ts` returned null for anything else. An
HTML page, picture, PDF, video or sound a script rendered again was noticed only by Claude's write
hook (Claude's own Write/Edit) or the periodic check. Over the edit cap it was not noticed at all:
the version route answered 413 with nothing to compare, so a large render never redrew. And once
noticed, the new `?v=` on a `<video>` / `<audio>` `src` made the browser start the medium over, paused.

## Change

- `common/previewFileScope.ts` (pure, shared): `liveFileScope(path)` picks the scope an open file's
  changes come on — `markdown` for every name the editor reads as Markdown (`MARKDOWN_FILE_NAME`:
  md, markdown, mdx), `html` for `HTML_FILE_NAME` (`common/filesPage.ts`), and a new `preview` scope
  for pictures, PDF, video, sound, SVG, CSV/TSV and JSON. The server's matchers use the same names,
  so every channel the pane subscribes to is one a watcher can start for.
- Server: `preview` joins `PLUGIN_FILE_SCOPES` (`server/backends/files/fileChange.ts`), the one list
  that decides both what a publish reaches and which channels may start a watcher — containment, the
  watcher cap and watch-only-while-subscribed apply as they are.
- Over the edit cap, both 413s (`/text`, `/version`) carry a `revision` from the file's stat
  (`server/files/statRevision.ts`, prefixed so it never equals a hash) — nothing is read. The pane
  reads it where it read a version (`src/composables/diskRevision.ts`), puts it on a media or large
  page URL, and compares it on each check. A server that sends none reads as null: a file opened over
  the cap then compares equal and is not redrawn, and a hashed file growing past the cap is reloaded
  once. A dirty buffer gets no early banner from a 413; its save's 409 raises it.
- A check that arrives while a re-read is out is not dropped: it is asked again once that read lands
  (`missedCheck` in `useOpenFile.ts`), since the read may have fetched the bytes before the change.
- `FilesMediaView.vue` + `src/components/mediaResume.ts` (pure): on a new version of the SAME file,
  the time and play state are read before the DOM takes the new `src` (a `pre` watcher) and put back
  on `loadedmetadata`, clamped to the new length; it plays on only if it was playing and is not at
  the end. A second new version before the first loaded keeps the first snapshot; another file
  forgets it.

## Not here

- An HTML page's scroll position: the preview is a sandboxed, opaque-origin frame.
- Files outside the served directories, and on a remote host: still the periodic check (the resume
  itself applies whenever a new version arrives, however it was noticed).
- A workbook's JSON now also publishes on the preview channel; nothing subscribes there unless the
  file is open in the pane.
